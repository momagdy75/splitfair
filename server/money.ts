/**
 * All amounts are whole minor units (piastres, cents), never decimals like 0.1 that
 * computers can't store exactly.
 */

/**
 * Splits an amount by weight so that the parts always add up to it. Everyone gets their
 * exact share rounded down, then the leftover units go to those who lost most by rounding.
 */
export function split(amount: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0)
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError('amount must be a whole number')
  if (total <= 0 || weights.some((w) => !Number.isSafeInteger(w) || w < 0)) throw new RangeError('bad weights')
  // BigInt, because amount * weight can pass the largest exact number.
  const shares = weights.map((weight, index) => {
    const product = BigInt(amount) * BigInt(weight)
    return { index, part: Number(product / BigInt(total)), rest: Number(product % BigInt(total)) }
  })
  let left = amount - shares.reduce((sum, s) => sum + s.part, 0)
  for (const share of [...shares].sort((a, b) => b.rest - a.rest || a.index - b.index)) {
    if (left-- <= 0) break
    share.part++
  }
  return shares.map((s) => s.part)
}

export interface Transfer {
  from: number
  to: number
  amount: number
}

/**
 * Turns balances into repayments: the largest debt goes to the largest credit until
 * everyone is at zero. This needs at most n - 1 transfers. The true minimum is an
 * NP-hard problem, and this is close enough for people sharing a trip.
 */
export function settle(balances: Map<number, number>): Transfer[] {
  const open = [...balances].map(([id, amount]) => ({ id, amount })).filter((b) => b.amount !== 0)
  if (open.reduce((sum, b) => sum + b.amount, 0) !== 0) throw new Error('balances must add up to zero')
  const transfers: Transfer[] = []
  while (open.length > 1) {
    open.sort((a, b) => a.amount - b.amount || a.id - b.id)
    const debtor = open[0]!
    const creditor = open.at(-1)!
    const amount = Math.min(-debtor.amount, creditor.amount)
    transfers.push({ from: debtor.id, to: creditor.id, amount })
    debtor.amount += amount
    creditor.amount -= amount
    for (let i = open.length - 1; i >= 0; i--) if (open[i]!.amount === 0) open.splice(i, 1)
  }
  return transfers
}
