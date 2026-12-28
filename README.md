# Splitfair

Keeps track of who paid for what in a group, then says who should pay whom.

![Splitfair showing a trip with three expenses and three repayments](docs/group.png)

Create a group and share its private link. Each person can have more than one share, which helps when a couple counts as two.

## Why the numbers always add up

Split 100 three ways and a piastre goes missing, unless you decide who gets it. Splitfair:

- stores whole piastres or cents, never decimals
- rounds every share down, then gives the leftover units to those who lost most by rounding
- works out balances from the expenses each time, so they can't drift

Tests run 2,000 random splits and check that each one adds up exactly.

## Fewer repayments

Instead of everyone paying everyone, the largest debt goes to the largest credit until all balances are zero. That takes at most one transfer fewer than there are people. The true minimum is a hard problem in general, so this is close rather than perfect, and the code says so.

Tests settle 500 random groups and check that everyone ends at exactly zero.

## Run it

```bash
npm install
npm run build
npm start          # http://localhost:3000
```

For development, run `npm run dev:server` and `npm run dev:web` in two terminals. `npm test` runs the tests. Node 22.18 or later is needed, because the server uses built-in SQLite and runs TypeScript directly.

## Limits

Anyone with the group's link can edit it. A group uses one currency, and people can't be added after it is created.

Built with TypeScript, Hono, React and SQLite. MIT licensed.
