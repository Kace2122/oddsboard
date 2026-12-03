// Read-path smoke test: proves the app's market discovery, pricing and
// quoting work against LIVE devnet state — no SOL, no signing, no faucet.
// Uses only @pm-amm/sdk/math (the same functions the quickstart uses).
//   node smoke-read.cjs
// Exit 0 = reads + quotes OK; exit 1 = read path broken.
const fs = require("fs");
const { Connection, Keypair, PublicKey } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const scale = lLast > 0 ? lEff / lLast : 0;
  const x = i80f48ToNumber(m.reserveYes) * scale;
  const y = i80f48ToNumber(m.reserveNo) * scale;
  const winner = m.winningSide === 1 ? "yes" : m.winningSide === 2 ? "no" : null;
  const price = winner ? (winner === "yes" ? 1 : 0) : priceFromReserves(x, y, lEff);
  return { x, y, lEff, price, secondsLeft: Math.max(endTs - now, 0), resolved: m.resolved, winner };
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  // Read-only client: any keypair works, nothing is signed.
  const kp = Keypair.generate();
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const programAccounts = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [{ dataSize: 443 }],
  });
  console.log(`program accounts (size 443): ${programAccounts.length}`);

  const pdas = programAccounts.map((a) => a.pubkey);
  const accounts = await client.program.account.market.fetchMultiple(pdas);
  let live = 0;
  let quoted = false;
  for (let i = 0; i < accounts.length; i++) {
    const m = accounts[i];
    if (!m) continue;
    const s = marketState(m);
    const name = Array.isArray(m.name)
      ? Buffer.from(m.name).toString("utf8").replace(/\0+$/, "")
      : String(m.name ?? pdas[i].toBase58().slice(0, 8));
    console.log(
      `- ${name} | YES ${(s.price * 100).toFixed(1)}% | ${s.secondsLeft}s left | ` +
        `resolved=${s.resolved} winner=${s.winner ?? "-"} | pool~${((s.x + s.y) / 1e6).toFixed(1)} mUSDC`,
    );
    if (!s.resolved && s.secondsLeft > 0) {
      live++;
      if (!quoted) {
        // Quickstart's quote pattern: estimateSwapOutput on 98% of input
        // (2% fee comes off the USDC leg), 1% slippage on top.
        const { output } = estimateSwapOutput(s.x, s.y, s.lEff, 5_000_000 * 0.98, "yes");
        console.log(
          `  quote 5 mUSDC -> YES: ~${(output / 1e6).toFixed(4)} YES (fee-unaware estimate, minOut ${(output * 0.99) | 0})`,
        );
        quoted = true;
      }
    }
  }
  console.log(`live markets: ${live} / ${accounts.length}`);
  if (fs.existsSync("./devnet-wallet.json")) {
    const bkp = Keypair.fromSecretKey(
      Uint8Array.from(JSON.parse(fs.readFileSync("./devnet-wallet.json", "utf8"))),
    );
    console.log(
      `builder wallet ${bkp.publicKey.toBase58()} SOL=${(await conn.getBalance(bkp.publicKey)) / 1e9}`,
    );
  }
}

main().catch((e) => {
  console.error(`SMOKE FAILED: ${e.message}`);
  process.exit(1);
});
