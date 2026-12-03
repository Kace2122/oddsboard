# OddsBoard — one-tap prediction markets on Solana

**Solana Perps & Prediction Markets hackathon entry (light entry, devnet).**
Solo build, Dec 3–8 2026. Submissions close Tue 8 Dec 16:00 ET (Wed 9 Dec 04:00 WIB).

- **Live demo:** https://kace2122.github.io/oddsboard/
- **Demo video (2m24s):** https://kace2122.github.io/oddsboard/oddsboard-demo.mp4
- **Repo:** https://github.com/Kace2122/oddsboard

## What it is

Prediction markets on Solana today need a wallet extension, devnet setup and
test funds before your first trade. OddsBoard removes all of that:

1. Open the link — a burner wallet is created in your browser and funded with
   1,000 test mUSDC automatically (pm-AMM faucet).
2. Pick a live YES/NO market.
3. Buy YES or NO in one tap, at an exact on-chain quote.
4. Win and claim: 1 winning token = 1 mUSDC. Or create your own market in
   30 seconds (you become its authority and resolve it).

## Why the pm-AMM is the core (not a side feature)

Every trade in OddsBoard executes on-chain against the $PREDICT pm-AMM
program (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, devnet + mainnet),
via the official TypeScript SDK (`@pm-amm/sdk`) and the kit's exact-quote
helpers. There is no mock pricing anywhere: prices come from the pm-AMM
curve (Paradigm, 2024 — uniform LVR, liquidity concentrated near 50% and
withdrawn at the extremes), quotes reproduce the program's swap math
including the 2% fee, and every swap is checked on-chain for solvency.

Why pm-AMM instead of an order book, LMSR or constant-product pool: outcome
tokens get more volatile near 50% and near expiry, and a constant-product
pool bleeds LPs unevenly there; the pm-AMM keeps expected losses uniform
across prices, and the dynamic version withdraws liquidity as expiry nears
so LPs end with about half their wealth in expectation instead of losing
everything. That is what makes one-tap markets with real liquidity possible
for questions between friends, live events and crypto prices — the markets
OddsBoard is built for.

## Stack

- Frontend only — **no custom on-chain program**. Vite + React + TypeScript.
- `@pm-amm/sdk` (program client + pricing math), `@solana/web3.js`,
  `@anchor-lang/core`, `@solana/spl-token`, `bs58`, `buffer`.
- Burner-wallet kit + exact-quote helpers from
  [predict-pm-amm.dev/hackathon.md](https://predict-pm-amm.dev/hackathon.md)
  (copied into `app/src/lib/`, credited in-file).
- Solana devnet only. Public devnet RPC for reads; no keys, no real money.

## Run it

```bash
cd app
npm install
npm run dev      # http://localhost:5173
npm run build    # production build (vite)
```

Seed featured markets from the builder wallet (devnet test funds required):

```bash
cd quickstart
npm install
node index.cjs   # quickstart: funds wallet, creates 1 market, buys YES
node seed.cjs    # 6 featured markets -> app/src/lib/seedMarkets.ts
```

## Status (3 Dec 2026, 17:55 WIB)

- [x] Rules + pm-AMM docs read; product = one-tap pm-AMM terminal
- [x] App built (market board, one-tap trade with exact quotes, create
      market, positions, sell, claim, resolve)
- [x] `tsc --noEmit` clean, `vite build` passes (287 modules, 699 KB JS),
      production bundle serves HTTP 200 (index + JS asset verified)
- [x] Read path verified live: `fetchAllMarkets` returned **4,646 markets,
      809 live** on devnet; names decode correctly; prices/pools real
      (e.g. "MSFTx above $500 at Dec 4 21:00 UTC?" YES 79.5%, pool
      ~69.4 mUSDC)
- [x] Quote path verified live with the app's exact helper code
      (`marketState` + `quoteSwap` + `minOutput`, all 3 directions):
      5 mUSDC → ~97.5 YES on a 4.9% market, fee 0.1, minOut enforced
- [x] Faucet recovered ~17:50 WIB (was 500 for all wallets ~17:35–17:50);
      builder wallet funded 1,000 mUSDC + 0.2 SOL
      (tx `2vT8TDoxPX4zR1x5WjrAzwy3VLx6UjU7vzz2FAxp3E7crGq85uPhuthGqLd9c7Bw57hcN2EUrVe5vhc9WsaZzYrF`)
- [x] First market created on-chain by the builder wallet (tx
      `38xuWJmNYJrwxjFzfJwuVEBB5wX2Zu3M6hpkzeswhVdcwNKZ2HUkyzmYXBQmPu7erjxBhCPmmRi5YK9tTFqWySZs`,
      finalized slot 529000300) — note: the SDK's 30s confirm threw a
      timeout even though the tx landed (VM egress breaks wss; see below)
- [x] **Swap proven on-chain** (~18:05 WIB): bought **3.866501 YES for
      2 mUSDC** on the Quickstart market
      (`EfM97iefEL4DYEnCMETVJ1vUEABzyPvpVxy6ShfDbiiw`), YES price moved
      50.0% → 51.4%, tx
      `EtUqbkZoyxbr3RmKGCiqCE3ohXzh1JQKRnFuyUrJoL2NFYogdRSj3znZ5gMg1EdHZFY4EaE45zR5td5NRU2Nm5x`
      (script `quickstart/buy-quickstart.cjs`)
- [x] **6 featured markets seeded** (~17:59 WIB, `seed.cjs` +
      `seed-markets.json`): SOL >$75 Dec 9, BTC >$100k Dec 31, "prediction
      app wins hackathon", ETH >$3,500 Dec 9, SOL new ATH 2026, 2-hour
      demo market — 25 mUSDC each, builder wallet is authority; PDAs in
      `app/src/lib/seedMarkets.ts` and in the production bundle (verified
      by grep); app rebuilt + typecheck clean after seeding
- [ ] Resolve + claim proof — the Quickstart market ends **~18:52 WIB**;
      script ready: `cd quickstart && node resolve-claim-quickstart.cjs`
      (resolves YES, claims winnings + LP residuals; needs ~0.002 SOL,
      builder has 0.0039). A full 5-min create→buy→resolve→claim cycle
      script also exists (`verify-cycle.cjs`) but needs ~0.02 SOL the
      builder no longer has — run it after a fresh SOL top-up (see below)
- [x] Deployed to GitHub Pages: https://kace2122.github.io/oddsboard/
      (HTTP 200 verified, JS + CSS assets load; app mounts and renders
      live markets in a headless browser against the deployed URL)
- [x] Demo video recorded (2m24s, 1280x800): live board with 6 seeded
      markets + real devnet markets, SOL market opened, trade panel with
      exact pm-AMM quote (~9.25 YES for 5 mUSDC, 54.0¢ avg, 2% fee) —
      https://kace2122.github.io/oddsboard/oddsboard-demo.mp4
- [x] Repo pushed public to GitHub: https://github.com/Kace2122/oddsboard
      (main + gh-pages branches; devnet wallet key never committed)
- [ ] Submitted on hackathons.solana.com (needs a signed-in browser
      session — submission packet prepared, see SUBMISSION.md)

## Environment quirks (verified, not app bugs)

- **pm-AMM faucet outage (~17:35–17:50 WIB 3 Dec):** `POST
  .../api/faucet` returned HTTP 500 "insufficient funds for rent" for
  every wallet, including brand-new ones. Recovered on its own; the
  builder wallet then claimed 1,000 mUSDC + 0.2 SOL. **But the SOL drip
  is now paused:** later claims return `"sol": 0, "solSkipped":
  "reserve"` — the faucet is preserving its SOL reserve. Builder wallet
  has **0.0039 SOL left** (800 mUSDC). That covers resolve + claim on the
  Quickstart market (~0.002 SOL) but NOT a fresh market creation
  (~0.01–0.02 SOL rent). If the drip stays paused, the only SOL source
  is faucet.solana.com (browser + captcha) — 1 devnet SOL to
  `6fH6LtwFM8mF343YnzC3mjTVGz1jWwN9YnZ3c2NebE9L` unblocks everything.
- **Public devnet airdrop is closed** (`410 Gone: The RPC faucet is closed
  on this cluster`) — the only SOL source is the pm-AMM faucet or
  faucet.solana.com (browser + captcha).
- **wss is broken through this VM's egress proxy**, so Anchor's
  `sendAndConfirm` (30s) throws `TransactionExpiredTimeoutError` even
  when the transaction lands and finalizes. All verification scripts
  poll `getSignatureStatuses` instead of trusting the throw. This is a
  VM-network artifact — a judge's normal browser has working wss, so the
  app's trades confirm normally for them.
- **Devnet is crowded:** 4,646 markets on the program (was ~46 in the kit
  docs). The board caps at 24 live markets by pool size + 6 recently
  resolved, polls every 30s, and sorts seeded markets first.

## Honest ceiling

- Light entry in a 1-week window, ~1,115 registrants. The main-track top 6
  pay $7,100–$9,900; a frontend-only terminal with no on-chain traction
  yet is a long shot for the main track.
- The realistic prize is the $1,000 PREDICT sponsor bounty (a $1,000
  **investment**, not a grant, + support to raise up to $25k on Backable) —
  and that bounty weights **real on-chain traction on the pm-AMM** heaviest:
  users, trades, volume, fees. OddsBoard is built exactly for that (one-tap
  onboarding exists to bring users), but it has zero users today, and
  traction cannot be manufactured in the remaining days without real
  distribution.
- Devnet-only demo: judges trade with test money. That matches the kit's
  own submission guidance ("a working app anyone can open and use, on
  devnet, ideally with burner wallets"), but it is weaker than a mainnet
  product with real volume.
- Known limitations (same as the pm-AMM docs disclose): resolution is by
  the market creator (centralized, no oracle/dispute yet), single-key
  upgrade authority, no third-party audit. The app states these in its
  footer instead of hiding them.

## Files

- `app/` — the Vite + React app (the submission).
- `app/src/lib/burner.ts`, `useBurnerWallet.ts`, `pm-amm-helpers.ts` —
  pm-AMM kit files, copied verbatim from predict-pm-amm.dev.
- `quickstart/` — builder wallet + `index.cjs` (kit quickstart),
  `seed.cjs` (featured markets), `smoke-read.cjs` (read-path verification).
- Builder wallet: `quickstart/devnet-wallet.json` — **devnet only, gitignored,
  never reuse on mainnet, never publish the secret key.**
