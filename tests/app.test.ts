import { expect, test } from 'vitest'
import { createApp } from '../server/app.ts'
import type { Group } from '../server/app.ts'

async function setup() {
  const { app } = createApp(':memory:')
  const send = (path: string, body: unknown) => app.request(path, { method: 'POST', body: JSON.stringify(body) })
  const make = async () =>
    (await (await send('/api/groups', { name: 'Trip', currency: 'EGP', members: ['Nour', 'Karim', 'Salma'] })).json()) as Group
  return { app, send, make, group: await make() }
}

const everyone = { 1: 1, 2: 1, 3: 1 }

test('works out who pays whom', async () => {
  const { send, group } = await setup()
  const url = `/api/groups/${group.key}/expenses`
  await send(url, { title: 'Hotel', amount: 90000, payer: 1, weights: everyone })
  const after = (await (await send(url, { title: 'Dinner', amount: 30000, payer: 2, weights: everyone })).json()) as Group
  expect(after.members.map((m) => m.balance)).toEqual([50000, -10000, -40000])
  expect(after.transfers).toEqual([{ from: 3, to: 1, amount: 40000 }, { from: 2, to: 1, amount: 10000 }])
})

test('removing an expense undoes it', async () => {
  const { app, send, group } = await setup()
  await send(`/api/groups/${group.key}/expenses`, { title: 'Taxi', amount: 1000, payer: 1, weights: everyone })
  const after = (await (await app.request(`/api/groups/${group.key}/expenses/1`, { method: 'DELETE' })).json()) as Group
  expect(after).toMatchObject({ expenses: [], transfers: [] })
})

test('one group cannot touch another', async () => {
  const { app, send, make, group } = await setup()
  const other = await make()
  await send(`/api/groups/${group.key}/expenses`, { title: 'Taxi', amount: 1000, payer: 1, weights: everyone })
  expect((await app.request(`/api/groups/${other.key}/expenses/1`, { method: 'DELETE' })).status).toBe(404)
  const response = await send(`/api/groups/${other.key}/expenses`, { title: 'x', amount: 5, payer: 1, weights: { 1: 1 } })
  expect(response.status).toBe(400)
})

test.each([
  [{ amount: 0 }], [{ amount: 10.5 }], [{ amount: '100' }], [{ title: '' }], [{ payer: 9 }],
  [{ weights: {} }], [{ weights: { 1: -1 } }], [{ weights: { 1: 1.5 } }], [{ weights: { 9: 1 } }],
])('refuses %o', async (change) => {
  const { send, group } = await setup()
  const body = { title: 'Taxi', amount: 1000, payer: 1, weights: everyone, ...change }
  expect((await send(`/api/groups/${group.key}/expenses`, body)).status).toBe(400)
})
