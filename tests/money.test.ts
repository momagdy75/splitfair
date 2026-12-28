import { expect, test } from 'vitest'
import { settle, split } from '../server/money.ts'

// A small seeded generator keeps the random tests repeatable.
function random(seed: number) {
  return (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed % max
  }
}

test('leftover units go to someone instead of vanishing', () => {
  expect(split(100, [1, 1, 1])).toEqual([34, 33, 33])
  expect(split(1000, [2, 1])).toEqual([667, 333])
  expect(split(1, [1, 1, 1])).toEqual([1, 0, 0])
})

test('parts always add up, and nobody is off by a whole unit', () => {
  const next = random(1)
  for (let round = 0; round < 2000; round++) {
    const amount = next(1_000_000_000)
    const weights = Array.from({ length: 1 + next(12) }, () => 1 + next(100))
    const total = weights.reduce((a, b) => a + b)
    const parts = split(amount, weights)
    expect(parts.reduce((a, b) => a + b)).toBe(amount)
    parts.forEach((part, i) => expect(Math.abs(part - (amount * weights[i]!) / total)).toBeLessThan(1.001))
  }
})

test('refuses amounts that are not whole units', () => {
  expect(() => split(0.5, [1])).toThrow(RangeError)
  expect(() => split(10, [0, 0])).toThrow(RangeError)
})

test('settling clears every balance in at most n - 1 transfers', () => {
  const next = random(2)
  for (let round = 0; round < 500; round++) {
    const size = 2 + next(15)
    const amounts = Array.from({ length: size - 1 }, () => next(20001) - 10000)
    amounts.push(-amounts.reduce((a, b) => a + b, 0))
    const balances = new Map(amounts.map((amount, id) => [id, amount]))
    const transfers = settle(balances)
    expect(transfers.length).toBeLessThan(size)
    for (const { from, to, amount } of transfers) {
      expect(amount).toBeGreaterThan(0)
      balances.set(from, balances.get(from)! + amount)
      balances.set(to, balances.get(to)! - amount)
    }
    expect([...balances.values()].every((b) => b === 0)).toBe(true)
  }
})
