# OddsBoard — submission packet (Solana Perps & Prediction Markets)

Prepared 3 Dec 2026 ~18:40 WIB. Submission itself needs a signed-in
browser session on hackathons.solana.com (register, then Submit Project).
Edits are allowed until submissions close Tue 8 Dec 16:00 ET (9 Dec 04:00 WIB).

## Links (all live and verified)

- **Live demo:** https://kace2122.github.io/oddsboard/
- **Demo video (2m24s):** https://kace2122.github.io/oddsboard/oddsboard-demo.mp4
- **Public repo:** https://github.com/Kace2122/oddsboard

## Suggested submission text

**Title:** OddsBoard — one-tap prediction markets on Solana

**Tagline:** Open the link, get test funds, trade YES/NO in one tap —
priced by the $PREDICT pm-AMM.

**Description:**
Prediction markets on Solana today need a wallet extension, devnet setup
and test funds before your first trade. OddsBoard removes all of that:
open the link and a burner wallet is created in your browser and funded
with 1,000 test mUSDC automatically; pick a live YES/NO market; buy YES
or NO in one tap at an exact on-chain quote; win and claim (1 winning
token = 1 mUSDC); or create your own market in 30 seconds — you become
its authority and resolve it.

The pm-AMM is the core of the product, not a side feature. Every trade
executes on-chain against the $PREDICT pm-AMM program
(GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y, devnet) via the official
TypeScript SDK and the kit's exact-quote helpers — there is no mock
pricing anywhere. Prices come from the pm-AMM curve, quotes reproduce
the program's swap math including the 2% fee, and every swap is checked
on-chain for solvency. Why the pm-AMM instead of an order book, LMSR or
constant-product pool: outcome tokens get more volatile near 50% and
near expiry, and a constant-product pool bleeds LPs unevenly there; the
pm-AMM keeps expected losses uniform across prices, and the dynamic
version withdraws liquidity as expiry nears — that is what makes
one-tap markets with real liquidity possible for questions between
friends, live events and crypto prices.

**What works end to end (all verified live on devnet, receipts in the
repo's VERIFICATION-2026-12-03.md):**
- Read path: fetchAllMarkets returned 4,646 markets, 809 live, with real
  prices and pools.
- Quote path: the app's exact helper code verified on a live market in
  all 3 directions (5 mUSDC → ~97.5 YES, fee 0.1).
- Market creation on-chain (tx 38xuWJmNYJrwxjFzfJwuVEBB5wX2Zu3M6hpkzeswhVdcwNKZ2HUkyzmYXBQmPu7erjxBhCPmmRi5YK9tTFqWySZs,
  finalized slot 529000300).
- Swap proven on-chain: bought 3.866501 YES for 2 mUSDC on the Quickstart
  market, YES price moved 50.0% → 51.4% (tx
  EtUqbkZoyxbr3RmKGCiqCE3ohXzh1JQKRnFuyUrJoL2NFYogdRSj3znZ5gMg1EdHZFY4EaE45zR5td5NRU2Nm5x).
  Quote matched on-chain exactly.
- 6 featured markets seeded on devnet (25 mUSDC each): SOL >$75 Dec 9,
  BTC >$100k Dec 31, ETH >$3,500 Dec 9, SOL new ATH 2026, a hackathon
  market, and a 2-hour demo market.
- Resolve + claim proof: the Quickstart market ends ~18:52 WIB 3 Dec;
  the resolve + claim script runs after expiry (see repo README status).
  Add the tx hash to the submission once it lands.

**Stack:** frontend only — no custom on-chain program. Vite + React +
TypeScript, @pm-amm/sdk, @solana/web3.js. Solana devnet only, test
money, no real funds.

**Known limitations (disclosed in the app footer, not hidden):**
resolution is by the market creator (centralized, no oracle/dispute
yet), single-key upgrade authority, no third-party audit.

**Team:** solo — Kace2122 (GitHub). Everything submitted was built
during the hackathon (Dec 3–8, 2026); the pm-AMM kit files are copied
verbatim from predict-pm-amm.dev and credited in-file.

## Bounties to select

- Main track ($50,000 pool, Solana Foundation).
- Sponsor bounty: **Best use of the pm-AMM by PREDICT — Spark $1,000**
  (investment, not a grant). Eligibility met: pm-AMM is core, public
  repo + short demo video above. Traction is honestly zero users so far
  (built Dec 3, devnet only) — the demo and on-chain receipts are the
  evidence; do not overclaim traction.

## Checklist for the submitter

- [ ] Register / sign in on hackathons.solana.com (GitHub account
      Kace2122; if sign-in needs kace, stop and ask — never ask him to
      do login steps unless the submission cannot proceed otherwise).
- [ ] Submit Project with the three links above + the description.
- [ ] Select the PREDICT sponsor bounty as well as the main track.
- [ ] Record the submission receipt/ID back in this file + daily log.
- [ ] After the ~18:55 WIB resolve+claim run, edit the submission to
      add the resolve/claim tx hash (edits allowed until close).
