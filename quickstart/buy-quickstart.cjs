// Buy YES on the already-created Quickstart market (created ~17:52 WIB by
// index.cjs, 1h duration, authority = builder wallet). Proves the app's
// swap path end-to-end with the real SDK. Poll-confirm is used because the
// VM's egress breaks wss.
//   node buy-quickstart.cjs
const fs = require("fs");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient, decodeName } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  return { x, y, lEff, price: priceFromReserves(x, y, lEff), secondsLeft: Math.max(endTs - now, 0) };
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync("./devnet-wallet.json", "utf8"))),
  );
  console.log(`wallet ${kp.publicKey.toBase58()} SOL=${(await conn.getBalance(kp.publicKey)) / 1e9}`);
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const all = await client.fetchAllMarkets(443);
  const hit = all.find(
    ({ account }) =>
      account.authority.equals(kp.publicKey) && decodeName(account.name).startsWith("Quickstart"),
  );
  if (!hit) throw new Error("Quickstart market not found");
  const market = hit.publicKey;
  const m0 = hit.account;
  const s0 = marketState(m0);
  console.log(`market ${market.toBase58()} "${decodeName(m0.name)}" YES ${(s0.price * 100).toFixed(1)}% ${s0.secondsLeft}s left`);

  const amountIn = 2_000_000;
  const { output } = estimateSwapOutput(s0.x, s0.y, s0.lEff, amountIn * 0.98, "yes");
  console.log(`quote 2 mUSDC -> YES ~${(output / 1e6).toFixed(4)} (minOut ${Math.floor(output * 0.99)})`);
  let sig;
  try {
    sig = await client.send.swap(market, "usdcToYes", amountIn, Math.floor(output * 0.99));
    console.log(`swap returned sig ${sig}`);
  } catch (e) {
    if (!e.signature) throw e;
    sig = e.signature;
    console.log(`(confirm timed out — polling ${sig.slice(0, 12)}…)`);
  }
  await confirmSig(conn, sig);
  console.log(`swap confirmed: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  await sleep(2000);
  const m1 = await client.fetchMarket(market);
  const yesAta = getAssociatedTokenAddressSync(client.yesMint(market), kp.publicKey);
  const yesBal = (await conn.getTokenAccountBalance(yesAta)).value.uiAmountString;
  console.log(`YES balance now ${yesBal} · YES price ${(marketState(m1).price * 100).toFixed(1)}%`);
  console.log(`SOL left ${(await conn.getBalance(kp.publicKey)) / 1e9}`);
  console.log("SWAP PROOF OK");
}

main().catch((e) => {
  console.error("BUY FAILED:", e.message);
  process.exit(1);
});
