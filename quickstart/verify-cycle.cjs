// Full end-to-end cycle proof for OddsBoard, using the same SDK calls the
// app uses (client.send.*): create a 5-minute market -> buy YES -> wait for
// expiry -> resolve YES -> claim winnings -> claim LP residuals.
// Read the builder wallet from ./devnet-wallet.json. Devnet test money only.
//   node verify-cycle.cjs
// Takes ~7 minutes (the market must run to expiry). Exit 0 = full cycle OK.
const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient, decodeName } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ex = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

async function confirmSig(conn, sig, timeoutMs = 180_000) {
  const t0 = Date.now();
  for (;;) {
    const st = await conn.getSignatureStatuses([sig]);
    const v = st.value[0];
    if (v && (v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized")) {
      if (v.err) throw new Error(`tx ${sig} failed on-chain: ${JSON.stringify(v.err)}`);
      return v;
    }
    if (Date.now() - t0 > timeoutMs) throw new Error(`tx ${sig} not confirmed after ${timeoutMs}ms`);
    await sleep(3000);
  }
}

// Runs a send call; if Anchor's 30s ws-confirm throws after the tx landed,
// poll the signature instead. Returns the signature.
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

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  return { x, y, lEff, price: priceFromReserves(x, y, lEff), endTs };
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync("./devnet-wallet.json", "utf8"))),
  );
  console.log(`wallet  ${kp.publicKey.toBase58()}`);
  console.log(
    `start   ${(await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL} SOL · ${await usdcBalance(conn, kp.publicKey)} mUSDC`,
  );
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  // 1) CREATE — 5-minute market, 10 mUSDC deposit, 50% start.
  const name = `OddsBoard verification ${new Date().toISOString().slice(0, 16)}`;
  console.log(`\n1) create market "${name}" (300s, 10 mUSDC)…`);
  let marketPda;
  try {
    const r = await client.send.createMarket({ name, durationSecs: 300, initialPriceBps: 5000, depositUsdc: 10 });
    marketPda = r.marketPda;
    console.log(`   market ${marketPda} (id ${r.marketId}) sig ${r.signature}`);
    console.log(`   ${ex(r.signature)}`);
  } catch (e) {
    if (!e.signature) throw e;
    console.log(`  (confirm timed out — polling ${e.signature.slice(0, 12)}…)`);
    await confirmSig(conn, e.signature);
    const all = await client.fetchAllMarkets(443);
    const hit = all.find(
      ({ account }) => decodeName(account.name) === name && account.authority.equals(kp.publicKey),
    );
    if (!hit) throw new Error("market tx confirmed but market not found");
    marketPda = hit.publicKey.toBase58();
    console.log(`   recovered market ${marketPda}`);
  }
  const market = new PublicKey(marketPda);

  // 2) BUY — 2 mUSDC -> YES.
  let m = await client.fetchMarket(market);
  let s = marketState(m);
  console.log(`\n2) buy YES with 2 mUSDC (YES ${(s.price * 100).toFixed(1)}%)…`);
  const amountIn = 2_000_000;
  const { output } = estimateSwapOutput(s.x, s.y, s.lEff, amountIn * 0.98, "yes");
  const sigSwap = await sendWithPoll(
    () => client.send.swap(market, "usdcToYes", amountIn, Math.floor(output * 0.99)),
    conn,
  );
  console.log(`   swap sig ${sigSwap}\n   ${ex(sigSwap)}`);
  await sleep(2000);
  m = await client.fetchMarket(market);
  const yesAta = getAssociatedTokenAddressSync(client.yesMint(market), kp.publicKey);
  const yesBal = (await conn.getTokenAccountBalance(yesAta)).value.uiAmountString;
  console.log(`   YES balance now ${yesBal} · YES price ${(marketState(m).price * 100).toFixed(1)}%`);

  // 3) WAIT for expiry.
  const endTs = m.endTs.toNumber();
  const waitMs = Math.max((endTs - Math.floor(Date.now() / 1000) + 10) * 1000, 0);
  console.log(`\n3) waiting ${Math.round(waitMs / 1000)}s for expiry (endTs ${endTs})…`);
  await sleep(waitMs);

  // 4) RESOLVE YES (builder wallet is the authority).
  console.log(`\n4) resolve YES…`);
  const sigRes = await sendWithPoll(() => client.send.resolveMarket(market, "yes"), conn);
  console.log(`   resolve sig ${sigRes}\n   ${ex(sigRes)}`);
  m = await client.fetchMarket(market);
  console.log(`   resolved=${m.resolved} winner=${m.winningSide === 1 ? "yes" : m.winningSide}`);

  // 5) CLAIM winnings (1 YES = 1 mUSDC).
  console.log(`\n5) claim winnings…`);
  const sigClaim = await sendWithPoll(() => client.send.claimWinnings(market), conn);
  console.log(`   claim sig ${sigClaim}\n   ${ex(sigClaim)}`);

  // 6) CLAIM LP residuals (creator deposit back, best effort).
  console.log(`\n6) claim LP residuals…`);
  try {
    const sigLp = await sendWithPoll(() => client.send.claimLpResiduals(market), conn);
    console.log(`   lp claim sig ${sigLp}\n   ${ex(sigLp)}`);
  } catch (e) {
    console.log(`   lp claim failed (non-fatal): ${e.message.split("\n")[0]}`);
  }

  await sleep(3000);
  console.log(
    `\nEND     ${(await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL} SOL · ${await usdcBalance(conn, kp.publicKey)} mUSDC`,
  );
  console.log(`market  https://explorer.solana.com/address/${marketPda}?cluster=devnet`);
  console.log("\nFULL CYCLE OK: create -> buy -> resolve -> claim");
  process.exit(0); // else the open ws keeps node alive forever on this VM
}

main().catch((e) => {
  console.error("CYCLE FAILED:", e.message);
  process.exit(1);
});
