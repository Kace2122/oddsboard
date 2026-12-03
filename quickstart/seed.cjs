// Seed OddsBoard's featured markets on Solana devnet, from the builder
// wallet created by the quickstart (./devnet-wallet.json).
//
//   node seed.cjs
//
// Creates 6 binary markets (25 mUSDC liquidity each) and writes their PDAs
// to ../app/src/lib/seedMarkets.ts (featured order) + seed-markets.json.
// Devnet only — test money, no real value. The builder wallet is the
// authority of these markets and resolves them after they end.

const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient, decodeName } = require("@pm-amm/sdk");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = "./devnet-wallet.json";

const MARKETS = [
  {
    name: "Will SOL close above $75 on Dec 9, 2026?",
    durationSecs: 6 * 86400,
    initialPriceBps: 5000,
    depositUsdc: 25,
  },
  {
    name: "Will BTC top $100,000 by Dec 31, 2026?",
    durationSecs: 7 * 86400,
    initialPriceBps: 5000,
    depositUsdc: 25,
  },
  {
    name: "Will a prediction-market app win the Solana Perps hackathon?",
    durationSecs: 7 * 86400,
    initialPriceBps: 5000,
    depositUsdc: 25,
  },
  {
    name: "Will ETH close above $3,500 on Dec 9, 2026?",
    durationSecs: 6 * 86400,
    initialPriceBps: 5000,
    depositUsdc: 25,
  },
  {
    name: "Will SOL set a new all-time high in 2026?",
    durationSecs: 7 * 86400,
    initialPriceBps: 4000,
    depositUsdc: 25,
  },
  {
    name: "Demo: will this 2-hour market resolve YES?",
    durationSecs: 2 * 3600,
    initialPriceBps: 5000,
    depositUsdc: 25,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Poll-based confirmation. The VM's egress proxy breaks websocket
// subscriptions (wss), so Anchor's 30s sendAndConfirm often throws
// TransactionExpiredTimeoutError even when the tx lands — poll the
// signature status instead of trusting the throw.
async function confirmSig(conn, sig, timeoutMs = 120_000) {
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

// createMarket that survives the egress confirm-timeout: if the SDK throws
// after the tx landed, find the market by name + authority instead of
// creating a duplicate.
async function createMarketResilient(client, conn, kp, m) {
  try {
    return await client.send.createMarket(m);
  } catch (e) {
    const sig = e && e.signature;
    if (!sig) throw e;
    console.log(`createMarket confirm timed out (${m.name}) — polling ${sig.slice(0, 12)}…`);
    await confirmSig(conn, sig);
    const all = await client.fetchAllMarkets(443);
    const hit = all.find(
      ({ account }) =>
        decodeName(account.name) === m.name &&
        account.authority.equals(kp.publicKey),
    );
    if (!hit) throw new Error(`market ${m.name} tx confirmed but market not found`);
    console.log(`recovered ${m.name} → ${hit.publicKey.toBase58()}`);
    return { marketId: Number(hit.account.marketId), marketPda: hit.publicKey.toBase58(), signature: sig };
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
    Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))),
  );
  console.log(`wallet  ${kp.publicKey.toBase58()}`);

  const needUsdc = MARKETS.reduce((s, m) => s + m.depositUsdc, 0);
  if ((await usdcBalance(conn, kp.publicKey)) < needUsdc) {
    console.log("claiming 1,000 mUSDC from the faucet…");
    const res = await fetch(`${APP}/api/faucet`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: kp.publicKey.toBase58() }),
    });
    const body = await res.json();
    if (!res.ok) {
      console.error(`faucet ${res.status}: ${body.error}`);
      process.exit(1);
    }
    await confirmSig(conn, body.signature);
    if (body.sol) console.log(`faucet also sent ${body.sol} devnet SOL`);
  }

  let sol = await conn.getBalance(kp.publicKey);
  if (sol < 0.05 * LAMPORTS_PER_SOL) {
    console.log(
      `WARNING: only ${(sol / LAMPORTS_PER_SOL).toFixed(3)} SOL — creates may fail on fees. ` +
        `Public devnet airdrop is closed (410); get SOL from https://faucet.solana.com first, then re-run.`,
    );
  }
  console.log(
    `balance ${(sol / LAMPORTS_PER_SOL).toFixed(3)} SOL · ${await usdcBalance(conn, kp.publicKey)} mUSDC`,
  );

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const seeded = [];
  for (const m of MARKETS) {
    const { marketId, marketPda } = await createMarketResilient(client, conn, kp, m);
    console.log(`created [${marketId}] ${m.name} → ${marketPda}`);
    seeded.push({ pda: marketPda, name: m.name, marketId });
    await sleep(1500); // be gentle with the public devnet RPC
  }

  const ts =
    `// Featured markets, seeded on devnet by the builder wallet (see\n` +
    `// ../quickstart/seed.cjs). The app also discovers every other market on the\n` +
    `// program, so this list is only for featured ordering — it is NOT the full\n` +
    `// market list. Generated by seed.cjs; do not hand-edit PDAs.\n` +
    `export interface SeedMarket {\n  pda: string;\n  name: string;\n}\n\n` +
    `export const SEED_MARKETS: SeedMarket[] = ${JSON.stringify(
      seeded.map(({ pda, name }) => ({ pda, name })),
      null,
      2,
    )};\n`;
  fs.writeFileSync(
    path.join(__dirname, "..", "app", "src", "lib", "seedMarkets.ts"),
    ts,
  );
  fs.writeFileSync(
    path.join(__dirname, "seed-markets.json"),
    JSON.stringify(seeded, null, 2),
  );
  console.log(`\nwrote ${seeded.length} markets to app/src/lib/seedMarkets.ts`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
