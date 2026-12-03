// Airdrop devnet SOL to the builder wallet, then re-run the quickstart.
// The faucet's mUSDC claim fails on a brand-new wallet with 0 SOL
// ("insufficient funds for rent"), so SOL must land first.
const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(fs.readFileSync("./devnet-wallet.json", "utf8"))),
  );
  console.log(`wallet ${kp.publicKey.toBase58()}`);
  console.log(`SOL before: ${(await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL}`);
  try {
    const sig = await conn.requestAirdrop(kp.publicKey, 1 * LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
    console.log(`airdrop ok: ${sig}`);
  } catch (e) {
    console.error(`airdrop failed: ${e.message.split("\n")[0]}`);
    process.exit(1);
  }
  console.log(`SOL after: ${(await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
