import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Group } from '../server/app.ts'

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).catch(() => null)
  if (!response) throw new Error('Can’t reach the server. Try again.')
  const data = await response.json()
  if (!response.ok) throw new Error(data.error)
  return data
}

/** "12.5" to 1250, read as text so no rounding error can creep in. */
export function toMinor(text: string): number | null {
  const match = /^(\d{1,8})(?:[.,](\d{1,2}))?$/.exec(text.trim())
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null
}

export function App() {
  const [key, setKey] = useState(location.hash.slice(1))
  useEffect(() => {
    const update = () => setKey(location.hash.slice(1))
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return key ? <GroupPage key={key} groupKey={key} /> : <NewGroup />
}

function NewGroup() {
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      const group = await api<Group>('/api/groups', 'POST', {
        name: form.get('name'),
        currency: form.get('currency'),
        members: String(form.get('members')).split(/[\n,،]/),
      })
      location.hash = group.key
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <main className="new">
      <h1>Share costs without the maths</h1>
      <form onSubmit={submit}>
        <label>Group name<input name="name" required maxLength={60} placeholder="Weekend in Siwa" /></label>
        <label>People, separated by commas<textarea name="members" required rows={2} placeholder="Nour, Karim, Salma" /></label>
        <label>Currency
          <select name="currency">
            {['EGP', 'SAR', 'AED', 'USD', 'EUR', 'GBP'].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <button>Create group</button>
        <p role="alert">{error}</p>
      </form>
    </main>
  )
}

function GroupPage({ groupKey }: { groupKey: string }) {
  const [group, setGroup] = useState<Group | null>(null)
  const [weights, setWeights] = useState<Record<number, number>>({})
  const [error, setError] = useState('')
  const path = `/api/groups/${groupKey}`

  useEffect(() => {
    api<Group>(path).then(
      (g) => {
        setGroup(g)
        setWeights(Object.fromEntries(g.members.map((m) => [m.id, 1])))
      },
      (e: Error) => setError(e.message),
    )
  }, [path])

  if (!group) return <main><p role="alert">{error || 'Loading'}</p><a href="#">Start a new group</a></main>

  const name = (id: number) => group.members.find((m) => m.id === id)!.name
  const money = (amount: number) =>
    new Intl.NumberFormat('en', { style: 'currency', currency: group.currency, currencyDisplay: 'code' }).format(amount / 100)

  async function change(action: () => Promise<Group>) {
    try {
      setGroup(await action())
      setError('')
      return true
    } catch (e) {
      setError((e as Error).message)
      return false
    }
  }

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const amount = toMinor(String(fields.get('amount')))
    if (amount === null) return setError('Enter an amount such as 120 or 99.50.')
    const added = await change(() =>
      api<Group>(`${path}/expenses`, 'POST', { title: fields.get('title'), amount, payer: Number(fields.get('payer')), weights }),
    )
    if (added) form.reset()
  }

  return (
    <main className="group">
      <h1>{group.name}</h1>
      <section className="settle">
        <h2>{group.transfers.length ? 'To settle up' : 'Everyone is even'}</h2>
        {group.transfers.map((t) => (
          <p key={`${t.from}-${t.to}`}><span>{name(t.from)} pays {name(t.to)}</span><b>{money(t.amount)}</b></p>
        ))}
      </section>

      <div className="columns">
        <section>
          <h2>Add an expense</h2>
          <form onSubmit={addExpense}>
            <label>What for<input name="title" required maxLength={80} /></label>
            <label>Amount in {group.currency}<input name="amount" required inputMode="decimal" /></label>
            <label>Paid by
              <select name="payer">{group.members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
            </label>
            <fieldset>
              <legend>Shares</legend>
              {group.members.map((m) => (
                <div key={m.id} className="share">
                  <span>{m.name}</span>
                  <button type="button" aria-label={`Fewer shares for ${m.name}`} disabled={!weights[m.id]}
                    onClick={() => setWeights({ ...weights, [m.id]: weights[m.id]! - 1 })}>−</button>
                  <output>{weights[m.id]}</output>
                  <button type="button" aria-label={`More shares for ${m.name}`} disabled={weights[m.id]! >= 100}
                    onClick={() => setWeights({ ...weights, [m.id]: weights[m.id]! + 1 })}>+</button>
                </div>
              ))}
            </fieldset>
            <button className="add">Add expense</button>
            <p role="alert">{error}</p>
          </form>
        </section>

        <section>
          <h2>Balances</h2>
          <ul className="balances">
            {group.members.map((m) => (
              <li key={m.id}>
                <span>{m.name}</span>
                <b className={m.balance < 0 ? 'owes' : ''}>
                  {m.balance === 0 ? 'Even' : m.balance > 0 ? `Gets ${money(m.balance)}` : `Owes ${money(-m.balance)}`}
                </b>
              </li>
            ))}
          </ul>
          <h2>Expenses</h2>
          {group.expenses.length === 0 && <p>Nothing yet. Add the first one.</p>}
          <ul>
            {group.expenses.map((e) => (
              <li key={e.id}>
                <span>{e.title}<small>{name(e.payer)} paid, shared by {e.shares.length}</small></span>
                <span className="right"><b>{money(e.amount)}</b>
                  <button className="remove" onClick={() => change(() => api<Group>(`${path}/expenses/${e.id}`, 'DELETE'))}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  )
}
