# OddsBoard — verification log (3 Dec 2026, ~18:12 WIB)

What was proven, with receipts. Everything below ran against Solana
devnet with the real pm-AMM program
`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` and mock USDC
`3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`.

## 1. Build — PASS

- `npm run typecheck` (`tsc --noEmit`): clean, 0 errors.
- `npm run build` (vite 5.4.21): 287 modules, dist 699 KB JS, built in ~5s.
- Production bundle serves HTTP 200 (index + JS asset, python http.server
  on :4173, since stopped). Seeded PDAs present in the bundle (grep: 1 hit
  each for `9enuMfi7…` and `C2zCV4SP…`).
- Two real bugs found by verification and fixed:
  - Market names are `number[]` on-chain, not strings — the board rendered
    byte arrays. Fixed with the SDK's `decodeName`.
  - `quoteSwap`'s `avgPrice` is out/in (tokens per USDC), not the price per
    token — the panel showed "1950¢ per YES". Fixed to 100/avgPrice on buys.

## 2. Read path — PASS (live devnet)

- `quickstart/smoke-read.cjs`: `getProgramAccounts` (dataSize 443) returned
  **4,642–4,646 markets**; prices/pools real, e.g. "MSFTx above $500 at Dec 4
  21:00 UTC?" YES 79.5%, pool ~69.4 mUSDC; "US BTC ETFs net inflow
  positive?" YES 50.0%, pool ~36.3 mUSDC.
- `quickstart/smoke-quote.cjs` (the app's exact helper code — `marketState`
  + `quoteSwap` + `minOutput`, bundled with esbuild): `fetchAllMarkets`
  returned 4,646 markets, **809 live**. Top live: "SOL > $73 on Dec 3 20:00
  UTC" YES 4.9%. Buy 5 mUSDC → YES out 97.5247, fee 0.1000, minOut
  96549456; buy 5 → NO out 5.1512; sell 1 YES → 0.0478 USDC. All 3
  directions quote correctly.

## 3. Faucet — OUTAGE then RECOVERED, SOL drip now PAUSED

- ~17:35–17:50 WIB: `POST pm-amm-devnet.vercel.app/api/faucet` HTTP 500 for
  every wallet (verified with 2 fresh wallets): "Simulation failed…
  account (0) with insufficient funds for rent."
- ~17:50 WIB: recovered. Builder wallet `6fH6LtwFM8mF343YnzC3mjTVGz1jWwN9YnZ3c2NebE9L`
  claimed 1,000 mUSDC + 0.2 SOL —
  tx `2vT8TDoxPX4zR1x5WjrAzwy3VLx6UjU7vzz2FAxp3E7crGq85uPhuthGqLd9c7Bw57hcN2EUrVe5vhc9WsaZzYrF`.
- Later claims return `"sol": 0, "solSkipped": "reserve"` — the faucet is
  preserving its SOL reserve and no longer drips SOL.
- Public RPC airdrop closed: `410 Gone: The RPC faucet is closed on this
  cluster`. solfaucet.com wraps the same closed RPC airdrop. Only remaining
  SOL source: faucet.solana.com (browser + captcha).
- Builder wallet now: **0.003889375 SOL, ~800 mUSDC** (after 7 market
  creates + 1 swap).

## 4. Create market — PASS (on-chain)

- Quickstart market "Quickstart 2026-12-03T10:53"
  (`EfM97iefEL4DYEnCMETVJ1vUEABzyPvpVxy6ShfDbiiw`), 1h, 50 mUSDC deposit:
  tx `38xuWJmNYJrwxjFzfJwuVEBB5wX2Zu3M6hpkzeswhVdcwNKZ2HUkyzmYXBQmPu7erjxBhCPmmRi5YK9tTFqWySZs`,
  **finalized, slot 529000300, err null** — verified via
  `getSignatureStatuses` + `getTransaction`.
- 6 featured markets seeded (~17:59 WIB), 25 mUSDC each, PDAs in
  `quickstart/seed-markets.json` and `app/src/lib/seedMarkets.ts`:
  - SOL >$75 Dec 9 → `9enuMfi7VUAetRGZF8E9pxDhis89UoHSJiS3NyEaDGA5`
  - BTC >$100k Dec 31 → `EtDdcRc4pHUFdSF8t15QfVxruaVU8RHd5FSpHQddiLBa`
  - Prediction app wins hackathon → `B4sPyvohUEqn9QNSE4uG54SdwvxTWS4iD3QKUsjuJbDp`
  - ETH >$3,500 Dec 9 → `3b8sjy128QNzgs8pzbyg5xZqpQZYbbGjnHJ12ajd2xhJ`
  - SOL new ATH 2026 → `BARRii9AdgoasGNZv3hd2Hk66UG4kqUF8h2hvg8G1CH9`
  - 2-hour demo market → `C2zCV4SPbCw5bFetXAu7ZW3rPT2JYezrZR9crRBWknjo`

## 5. Swap — PASS (on-chain)

- `quickstart/buy-quickstart.cjs`: bought **3.866501 YES for 2 mUSDC** on
  the Quickstart market; YES price moved 50.0% → 51.4%.
- Tx `EtUqbkZoyxbr3RmKGCiqCE3ohXzh1JQKRnFuyUrJoL2NFYogdRSj3znZ5gMg1EdHZFY4EaE45zR5td5NRU2Nm5x`
  — https://explorer.solana.com/tx/EtUqbkZoyxbr3RmKGCiqCE3ohXzh1JQKRnFuyUrJoL2NFYogdRSj3znZ5gMg1EdHZFY4EaE45zR5td5NRU2Nm5x?cluster=devnet
- Quote matched on-chain exactly (3.8665 predicted, 3.866501 received).

## 6. Resolve + claim — PENDING (market expiry ~18:52 WIB)

- Quickstart market ends ~18:52 WIB 3 Dec. Builder holds 3.866501 YES and
  is the market authority.
- Script ready: `cd quickstart && node resolve-claim-quickstart.cjs`
  (resolves YES, claims winnings, claims LP residuals; needs ~0.002 SOL,
  builder has 0.0039).
- Full 5-minute create→buy→resolve→claim script exists
  (`quickstart/verify-cycle.cjs`) but needs ~0.02 SOL the builder no longer
  has — run after a SOL top-up (faucet.solana.com, 1 devnet SOL to the
  builder wallet).

## 7. Environment quirks (VM, not app bugs)

- wss is broken through the VM egress proxy: Anchor's `sendAndConfirm`
  (30s) throws `TransactionExpiredTimeoutError` even when the tx lands and
  finalizes (seen twice: createMarket + swap). All scripts poll
  `getSignatureStatuses` instead of trusting the throw. A judge's normal
  browser has working wss.
- Node scripts do not exit on their own after using `@solana/web3.js`
  (open ws keeps the event loop alive) — scripts now call `process.exit(0)`
  explicitly; `seed.cjs` had to be killed after writing its files.
- Devnet is crowded: 4,646 markets (kit docs said ~46). The app caps the
  board at 24 live markets by pool size + 6 recently resolved, polls every
  30s, seeded markets first.
- `pkill -f "<pattern>"` self-matches the calling shell when the pattern
  appears in the command string — kill by PID instead.

## Files

- `~/workspace/hackathons/solana-perps-01/` — workdir
  - `app/` — Vite + React app (the submission)
  - `app/src/lib/seedMarkets.ts` — 6 seeded PDAs (generated, do not hand-edit)
  - `quickstart/` — `index.cjs` (kit quickstart), `seed.cjs`,
    `smoke-read.cjs`, `smoke-quote.ts`, `buy-quickstart.cjs`,
    `resolve-claim-quickstart.cjs`, `verify-cycle.cjs`, `topup.cjs`,
    `airdrop.cjs`, `seed-markets.json`, `devnet-wallet.json` (DEVNET ONLY,
    gitignored, never reuse on mainnet)
  - `README.md` — product + status + quirks
  - `VERIFICATION-2026-12-03.md` — this file
