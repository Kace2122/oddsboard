// Top up the builder wallet with devnet SOL via a fresh faucet wallet.
// The faucet gives 0.2 SOL per wallet per hour; the builder already used
// its claim, so claim with a fresh wallet and transfer 0.15 SOL over.
//   node topup.cjs
const fs = require("fs");
const {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  LAMPORTS_PER_SOL,
} = require("@solana/web3.js");

const RPC = "https://api.devnet.solana.com";
const BUILDER = new PublicKey("6fH6LtwFM8mF343YnzC3mjTVGz1jWwN9YnZ3c2NebE9L");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function confirmSig(conn, sig, timeoutMs = 120_000) {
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

async function main() {
  const conn = new Connection(RPC, "confirmed");
  console.log(`builder SOL before: ${(await conn.getBalance(BUILDER)) / LAMPORTS_PER_SOL}`);
  const kp = Keypair.generate();
  console.log(`faucet wallet: ${kp.publicKey.toBase58()}`);
  const res = await fetch("https://pm-amm-devnet.vercel.app/api/faucet", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: kp.publicKey.toBase58() }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`faucet ${res.status}: ${JSON.stringify(body).slice(0, 200)}`);
  console.log(`faucet ok: ${body.amount} mUSDC + ${body.sol} SOL`);
  await confirmSig(conn, body.signature);
  const { blockhash } = await conn.getLatestBlockhash();
  const tx = new Transaction({
    recentBlockhash: blockhash,
    feePayer: kp.publicKey,
  }).add(
    SystemProgram.transfer({
      fromPubkey: kp.publicKey,
      toPubkey: BUILDER,
      lamports: Math.floor(0.15 * LAMPORTS_PER_SOL),
    }),
  );
  tx.sign(kp);
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
  await confirmSig(conn, sig);
  console.log(`transferred 0.15 SOL, sig ${sig}`);
  console.log(`builder SOL after: ${(await conn.getBalance(BUILDER)) / LAMPORTS_PER_SOL}`);
}

main().catch((e) => {
  console.error("TOPUP FAILED:", e.message);
  process.exit(1);
});
