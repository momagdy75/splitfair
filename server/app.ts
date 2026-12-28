import { randomBytes } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { Hono } from 'hono'
import { settle, split } from './money.ts'
import type { Transfer } from './money.ts'

export interface Member { id: number; name: string; balance: number }
export interface Expense {
  id: number
  title: string
  amount: number
  payer: number
  shares: { member: number; amount: number }[]
}
export interface Group {
  key: string
  name: string
  currency: string
  members: Member[]
  expenses: Expense[]
  transfers: Transfer[]
}

export const currencies = ['EGP', 'SAR', 'AED', 'USD', 'EUR', 'GBP']
const MAX_AMOUNT = 1_000_000_000

export function createApp(database: string) {
  const db = new DatabaseSync(database)
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, currency TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES groups(id), name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES groups(id), title TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0), payer INTEGER NOT NULL REFERENCES members(id)
    );
    CREATE TABLE IF NOT EXISTS shares (
      expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
      member_id INTEGER NOT NULL REFERENCES members(id), amount INTEGER NOT NULL,
      PRIMARY KEY (expense_id, member_id)
    );
  `)
  const app = new Hono()

  function transaction<T>(work: () => T): T {
    db.exec('BEGIN')
    try {
      const result = work()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function find(key: string): { id: number; key: string; name: string; currency: string } | undefined {
    return db.prepare('SELECT id, key, name, currency FROM groups WHERE key = ?').get(key) as never
  }

  function load(key: string): Group | null {
    const group = find(key)
    if (!group) return null
    const members = db.prepare('SELECT id, name FROM members WHERE group_id = ? ORDER BY id').all(group.id) as unknown as {
      id: number
      name: string
    }[]
    const rows = db
      .prepare('SELECT id, title, amount, payer FROM expenses WHERE group_id = ? ORDER BY id DESC')
      .all(group.id) as unknown as Omit<Expense, 'shares'>[]
    const shares = db.prepare('SELECT member_id AS member, amount FROM shares WHERE expense_id = ? ORDER BY member_id')
    const expenses = rows.map((row) => ({ ...row, shares: shares.all(row.id) as unknown as Expense['shares'] }))

    // Balances are always worked out from the expenses, so they can't drift from them.
    const balances = new Map(members.map((m) => [m.id, 0]))
    const add = (id: number, amount: number) => balances.set(id, balances.get(id)! + amount)
    for (const expense of expenses) {
      add(expense.payer, expense.amount)
      for (const share of expense.shares) add(share.member, -share.amount)
    }
    return {
      key: group.key, name: group.name, currency: group.currency,
      members: members.map((m) => ({ ...m, balance: balances.get(m.id)! })),
      expenses,
      transfers: settle(balances),
    }
  }

  app.post('/api/groups', async (c) => {
    const body = await c.req.json<Record<string, unknown> | null>().catch(() => null)
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    const members = Array.isArray(body?.members)
      ? body.members.filter((m): m is string => typeof m === 'string').map((m) => m.trim()).filter(Boolean)
      : []
    const currency = String(body?.currency)
    if (!name || name.length > 60) return c.json({ error: 'Give the group a name.' }, 400)
    if (members.length < 2 || members.length > 30) return c.json({ error: 'Add between 2 and 30 people.' }, 400)
    if (new Set(members).size < members.length) return c.json({ error: 'Two people have the same name.' }, 400)
    if (!currencies.includes(currency)) return c.json({ error: 'Choose a currency.' }, 400)
    const key = randomBytes(12).toString('base64url')
    transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO groups (key, name, currency) VALUES (?, ?, ?)').run(key, name, currency)
      const insert = db.prepare('INSERT INTO members (group_id, name) VALUES (?, ?)')
      for (const member of members) insert.run(lastInsertRowid, member)
    })
    return c.json(load(key), 201)
  })

  app.get('/api/groups/:key', (c) => {
    const group = load(c.req.param('key'))
    return group ? c.json(group) : c.json({ error: 'This group doesn’t exist.' }, 404)
  })

  app.post('/api/groups/:key/expenses', async (c) => {
    const group = load(c.req.param('key'))
    if (!group) return c.json({ error: 'This group doesn’t exist.' }, 404)
    const body = await c.req.json<Record<string, unknown> | null>().catch(() => null)
    const title = typeof body?.title === 'string' ? body.title.trim() : ''
    const amount = body?.amount
    const payer = body?.payer
    const weights = Object.entries((body?.weights ?? {}) as Record<string, unknown>).map(([id, w]) => [Number(id), Number(w)] as const)
    const known = new Set(group.members.map((m) => m.id))
    if (!title || title.length > 80) return c.json({ error: 'Say what it was for.' }, 400)
    if (!Number.isSafeInteger(amount) || (amount as number) <= 0 || (amount as number) > MAX_AMOUNT) {
      return c.json({ error: 'Enter an amount above zero.' }, 400)
    }
    if (!known.has(payer as number)) return c.json({ error: 'Choose who paid.' }, 400)
    const sharing = weights.filter(([, weight]) => weight !== 0)
    if (!sharing.length || sharing.some(([id, w]) => !known.has(id) || !Number.isInteger(w) || w < 0 || w > 100)) {
      return c.json({ error: 'Choose who shares this.' }, 400)
    }
    const parts = split(amount as number, sharing.map(([, weight]) => weight))
    transaction(() => {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO expenses (group_id, title, amount, payer) VALUES (?, ?, ?, ?)')
        .run(find(group.key)!.id, title, amount as number, payer as number)
      const insert = db.prepare('INSERT INTO shares VALUES (?, ?, ?)')
      sharing.forEach(([id], index) => insert.run(lastInsertRowid, id, parts[index]!))
    })
    return c.json(load(group.key), 201)
  })

  app.delete('/api/groups/:key/expenses/:id', (c) => {
    const group = find(c.req.param('key'))
    const gone = group && db.prepare('DELETE FROM expenses WHERE id = ? AND group_id = ?').run(Number(c.req.param('id')), group.id)
    return gone?.changes ? c.json(load(c.req.param('key'))) : c.json({ error: 'That expense is already gone.' }, 404)
  })

  return { app, db }
}
