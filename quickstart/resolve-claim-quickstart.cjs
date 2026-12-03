// Resolve + claim the Quickstart market after it expires.
// The market "Quickstart 2026-12-03T10:53" (EfM97iefEL4DYEnCMETVJ1vUEABzyPvpVxy6ShfDbiiw)
// ends ~18:52 WIB 3 Dec 2026. The builder wallet is its authority and holds
// 3.866501 YES from the 2 mUSDC swap (tx EtUqbkZoyxbr…).
// Run AFTER 18:52 WIB:  node resolve-claim-quickstart.cjs
// Resolves YES, claims winnings (1 YES = 1 mUSDC), claims LP residuals.
const fs = require("fs");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");

const RPC = "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const MARKET = new PublicKey("EfM97iefEL4DYEnCMETVJ1vUEABzyPvpVxy6ShfDbiiw");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ex = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

async function confirmSig(conn, sig, timeoutMs = 180_000) {
  const t0 = Date.now();
  for (;;) {
    const st = await conn.getSignatureStatuses([sig]);
    const v = st.value[0];
    if (v && (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized")) {
      if (v.err) throw new Error(`tx failed: ${JSON.stringify(v.err)}`);
      return v;
    }
    if (Date.now() - t0 > timeoutMs) throw new Error(`tx ${sig} not confirmed`);
    await sleep(3000);
  }
}

async function sendWithPoll(fn, conn) {
  try {
    const r = await fn();
    const sig = typeof r === "string" ? r : r.signature;
    if (sig) await confirmSig(conn, sig);
    return sig;
  } catch (e) {
    if (e && e.signature) {
      console.log(`  (confirm timed out — polling ${e.signature.slice(0, 12)}…)`);
      await confirmSig(conn, e.signature);
      return e.signature;
    }
    throw e;
  }
}

async function usdcBalance(conn, owner) {
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  try {
    return Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  } catch {
    return 0;
  }
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync("./devnet-wallet.json", "utf8"))),
  );
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const m = await client.fetchMarket(MARKET);
  if (!m) throw new Error("market not found");
  const now = Math.floor(Date.now() / 1000);
  if (m.endTs.toNumber() > now) {
    console.log(`market ends in ${m.endTs.toNumber() - now}s — run this after expiry.`);
    process.exit(2);
  }
  if (m.resolved) console.log("already resolved — claiming only.");
  console.log(`mUSDC before: ${await usdcBalance(conn, kp.publicKey)}`);

  if (!m.resolved) {
    console.log("resolving YES…");
    const sig = await sendWithPoll(() => client.send.resolveMarket(MARKET, "yes"), conn);
    console.log(`  resolve ${sig}\n  ${ex(sig)}`);
  }
  console.log("claiming winnings…");
  const sigC = await sendWithPoll(() => client.send.claimWinnings(MARKET), conn);
  console.log(`  claim ${sigC}\n  ${ex(sigC)}`);
  console.log("claiming LP residuals…");
  try {
    const sigL = await sendWithPoll(() => client.send.claimLpResiduals(MARKET), conn);
    console.log(`  lp claim ${sigL}\n  ${ex(sigL)}`);
  } catch (e) {
    console.log(`  lp claim failed (non-fatal): ${e.message.split("\n")[0]}`);
  }
  await sleep(3000);
  console.log(`mUSDC after: ${await usdcBalance(conn, kp.publicKey)}`);
  console.log("RESOLVE+CLAIM OK");
  process.exit(0);
}

main().catch((e) => {
  console.error("FAILED:", e.message);
  process.exit(1);
});
