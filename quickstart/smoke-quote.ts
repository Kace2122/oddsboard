// Verifies the EXACT quote path the OddsBoard app uses (kit helper
// pm-amm-helpers.ts: marketState + quoteSwap + minOutput) against a LIVE
// devnet market. Read-only: no SOL, no signing.
//   npx esbuild smoke-quote.ts --bundle --platform=node --format=cjs --outfile=smoke-quote.cjs && node smoke-quote.cjs
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { PmAmmClient, decodeName } from "@pm-amm/sdk";
import {
  marketState,
  quoteSwap,
  minOutput,
} from "../app/src/lib/pm-amm-helpers";

const RPC = "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = Keypair.generate();
  const provider = new AnchorProvider(conn, new Wallet(kp), {
    commitment: "confirmed",
  });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const all = await client.fetchAllMarkets(443);
  console.log(`fetchAllMarkets: ${all.length} markets`);
  const live = all
    .map(({ publicKey: pda, account: m }) => ({ pda, m, s: marketState(m) }))
    .filter((x) => !x.s.resolved && x.s.secondsLeft > 0)
    .sort((a, b) => b.s.x + b.s.y - (a.s.x + a.s.y));
  console.log(`live markets: ${live.length}`);
  const top = live[0];
  if (!top) {
    console.log("no live market to quote — read path OK, nothing quotable");
    return;
  }
  console.log(`top live: ${decodeName(top.m.name)} | YES ${(top.s.price * 100).toFixed(1)}%`);
  const buyYes = quoteSwap(top.m, "usdcToYes", 5_000_000);
  console.log(
    `buy 5 mUSDC -> YES: out=${(buyYes.out / 1e6).toFixed(4)} fee=${(buyYes.fee / 1e6).toFixed(4)} avg=${(buyYes.avgPrice * 100).toFixed(1)}c minOut=${minOutput(buyYes)}`,
  );
  const buyNo = quoteSwap(top.m, "usdcToNo", 5_000_000);
  console.log(
    `buy 5 mUSDC -> NO: out=${(buyNo.out / 1e6).toFixed(4)} fee=${(buyNo.fee / 1e6).toFixed(4)} avg=${(buyNo.avgPrice * 100).toFixed(1)}c minOut=${minOutput(buyNo)}`,
  );
  const sellYes = quoteSwap(top.m, "yesToUsdc", 1_000_000);
  console.log(
    `sell 1 YES -> USDC: out=${(sellYes.out / 1e6).toFixed(4)} fee=${(sellYes.fee / 1e6).toFixed(4)}`,
  );
  console.log("QUOTE PATH OK (helper quoteSwap, all 3 directions)");
}

main().catch((e) => {
  console.error(`SMOKE FAILED: ${e.message}`);
  process.exit(1);
});
