import { useCallback, useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import type { MarketAccount, SwapDirection } from "@pm-amm/sdk";
import { decodeName } from "@pm-amm/sdk";
import { DEVNET } from "./lib/burner";
import { useBurnerWallet } from "./lib/useBurnerWallet";
import { marketState, minOutput, quoteSwap } from "./lib/pm-amm-helpers";
import { SEED_MARKETS } from "./lib/seedMarkets";

const PROGRAM_ID = DEVNET.programId;
const USDC_MINT = DEVNET.usdcMint;
const POLL_MS = 30_000;
// Devnet holds thousands of junk test markets (4,642 at last count). The
// board shows live markets only, biggest pools first, capped.
const MAX_LIVE = 24;
const MAX_RESOLVED = 6;
const SOLSCAN = "https://solscan.io/account";

type LoadedMarket = { pda: PublicKey; m: MarketAccount };

function fmtLeft(seconds: number): string {
  if (seconds <= 0) return "ended";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}

function shortAddr(a: string): string {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

function rawToHuman(raw: number): number {
  return raw / 1_000_000;
}

export default function App() {
  const burner = useBurnerWallet({ storageKey: "oddsboard-burner" });
  const { client, connection, publicKey, balances, status, error } = burner;

  const [markets, setMarkets] = useState<LoadedMarket[]>([]);
  const [marketsLoading, setMarketsLoading] = useState(true);
  const [marketsError, setMarketsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [amount, setAmount] = useState("5");
  const [direction, setDirection] = useState<"yes" | "no">("yes");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [positions, setPositions] = useState<Record<string, { yes: number; no: number }>>({});
  const [createName, setCreateName] = useState("");
  const [createDuration, setCreateDuration] = useState(86400);
  const [createPrice, setCreatePrice] = useState(50);
  const [createDeposit, setCreateDeposit] = useState("25");

  // Load markets with the SDK's own scan (returns {publicKey, account}).
  // Devnet holds thousands of junk test markets, so the board is capped:
  // live markets by pool size, plus a few recently resolved ones (so the
  // claim flow stays reachable). Seeded markets sort first.
  const loadAll = useCallback(async () => {
    if (!client) return;
    setMarketsError(null);
    try {
      const all = await client.fetchAllMarkets(443);
      const seedOrder = new Map(
        SEED_MARKETS.map((s, i) => [s.pda, i]),
      );
      const scored = all.map(({ publicKey: pda, account: m }) => ({
        pda,
        m,
        s: marketState(m),
      }));
      const live = scored
        .filter((x) => !x.s.resolved && x.s.secondsLeft > 0)
        .sort((a, b) => {
          const ia = seedOrder.get(a.pda.toBase58()) ?? 999;
          const ib = seedOrder.get(b.pda.toBase58()) ?? 999;
          if (ia !== ib) return ia - ib;
          return b.s.x + b.s.y - (a.s.x + a.s.y);
        })
        .slice(0, MAX_LIVE);
      const resolved = scored
        .filter((x) => x.s.resolved)
        .sort((a, b) => b.m.endTs.toNumber() - a.m.endTs.toNumber())
        .slice(0, MAX_RESOLVED);
      const list = [...live, ...resolved].map(({ pda, m }) => ({ pda, m }));
      setMarkets(list);
      setSelected((prev) => prev ?? list[0]?.pda.toBase58() ?? null);
    } catch (e) {
      setMarketsError(e instanceof Error ? e.message : String(e));
    } finally {
      setMarketsLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Poll markets every 20s; pause while the tab is hidden (devnet RPC 429s).
  useEffect(() => {
    if (!client) return;
    const id = setInterval(() => {
      if (!document.hidden) void loadAll();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [client, loadAll]);

  // Positions: YES/NO token balances for every listed market.
  const loadPositions = useCallback(async () => {
    if (!client || !publicKey || markets.length === 0) return;
    const out: Record<string, { yes: number; no: number }> = {};
    await Promise.all(
      markets.map(async ({ pda }) => {
        const key = pda.toBase58();
        try {
          const yesMint = client.yesMint(pda);
          const noMint = client.noMint(pda);
          const [y, n] = await Promise.all([
            connection
              .getTokenAccountBalance(
                getAssociatedTokenAddressSync(yesMint, publicKey),
              )
              .then((b) => Number(b.value.amount ?? 0))
              .catch(() => 0),
            connection
              .getTokenAccountBalance(
                getAssociatedTokenAddressSync(noMint, publicKey),
              )
              .then((b) => Number(b.value.amount ?? 0))
              .catch(() => 0),
          ]);
          out[key] = { yes: y, no: n };
        } catch {
          out[key] = { yes: 0, no: 0 };
        }
      }),
    );
    setPositions(out);
  }, [client, connection, markets, publicKey]);

  useEffect(() => {
    void loadPositions();
  }, [loadPositions]);

  const selectedMarket = useMemo(
    () => markets.find((x) => x.pda.toBase58() === selected) ?? null,
    [markets, selected],
  );

  const selState = useMemo(
    () => (selectedMarket ? marketState(selectedMarket.m) : null),
    [selectedMarket],
  );

  const amountRaw = Math.round((Number(amount) || 0) * 1_000_000);
  const quote = useMemo(() => {
    if (!selectedMarket || !selState || amountRaw <= 0) return null;
    try {
      return quoteSwap(
        selectedMarket.m,
        direction === "yes" ? "usdcToYes" : "usdcToNo",
        amountRaw,
      );
    } catch {
      return null;
    }
  }, [selectedMarket, selState, amountRaw, direction]);

  async function withBusy(label: string, fn: () => Promise<string>) {
    setBusy(label);
    setNotice(null);
    try {
      const msg = await fn();
      setNotice({ kind: "ok", text: msg });
      await burner.refresh();
      await loadAll();
      await loadPositions();
    } catch (e) {
      setNotice({
        kind: "err",
        text: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusy(null);
    }
  }

  async function buy() {
    if (!client || !selectedMarket || !quote) return;
    const dir: SwapDirection = direction === "yes" ? "usdcToYes" : "usdcToNo";
    await withBusy("buy", async () => {
      const sig = await client.send.swap(
        selectedMarket.pda,
        dir,
        amountRaw,
        minOutput(quote),
      );
      return `Bought ~${rawToHuman(quote.out).toFixed(2)} ${direction.toUpperCase()} for ${amount} mUSDC. Tx ${sig.slice(0, 12)}…`;
    });
  }

  async function sell(side: "yes" | "no") {
    if (!client || !selectedMarket) return;
    const pos = positions[selectedMarket.pda.toBase58()];
    const held = side === "yes" ? pos?.yes ?? 0 : pos?.no ?? 0;
    if (held <= 0) return;
    const dir: SwapDirection = side === "yes" ? "yesToUsdc" : "noToUsdc";
    await withBusy(`sell-${side}`, async () => {
      const q = quoteSwap(selectedMarket.m, dir, held);
      const sig = await client.send.swap(
        selectedMarket.pda,
        dir,
        held,
        minOutput(q),
      );
      return `Sold ${rawToHuman(held).toFixed(2)} ${side.toUpperCase()} for ~${rawToHuman(q.out).toFixed(2)} mUSDC. Tx ${sig.slice(0, 12)}…`;
    });
  }

  async function claim() {
    if (!client || !selectedMarket) return;
    await withBusy("claim", async () => {
      const sig = await client.send.claimWinnings(selectedMarket.pda);
      return `Winnings claimed (1 mUSDC per winning token). Tx ${sig.slice(0, 12)}…`;
    });
  }

  async function resolve(side: "yes" | "no") {
    if (!client || !selectedMarket) return;
    await withBusy("resolve", async () => {
      const sig = await client.send.resolveMarket(selectedMarket.pda, side);
      return `Market resolved ${side.toUpperCase()}. Tx ${sig.slice(0, 12)}…`;
    });
  }

  async function createMarket() {
    if (!client || !createName.trim()) return;
    await withBusy("create", async () => {
      const { marketPda } = await client.send.createMarket({
        name: createName.trim().slice(0, 64),
        durationSecs: createDuration,
        initialPriceBps: createPrice * 100,
        depositUsdc: Number(createDeposit) || 25,
      });
      setCreateName("");
      return `Market created: ${marketPda}. You are its authority — resolve it after it ends.`;
    });
  }

  const selPos = selectedMarket
    ? positions[selectedMarket.pda.toBase58()]
    : undefined;
  const isAuthority =
    !!selectedMarket &&
    !!publicKey &&
    selectedMarket.m.authority.equals(publicKey);
  const canClaim =
    !!selState?.resolved &&
    !!selState.winner &&
    !!selPos &&
    (selState.winner === "yes" ? selPos.yes > 0 : selPos.no > 0);

  return (
    <div className="wrap">
      <header className="top">
        <div className="brand">
          <h1>
            Odds<span>Board</span>
          </h1>
          <p>
            One-tap prediction markets on Solana — priced by the $PREDICT
            pm-AMM. No wallet extension, no sign-up: open, get test funds,
            trade.
          </p>
          <p style={{ marginTop: 6 }}>
            <span className="badge devnet">Solana devnet</span>{" "}
            <span className="badge">pm-AMM core</span>{" "}
            <span className="badge">test money only</span>
          </p>
        </div>
        <div className="wallet">
          <div className="row">
            <span className="label">Wallet</span>
            <span className="mono addr">
              {publicKey ? shortAddr(publicKey.toBase58()) : "…"}
            </span>
          </div>
          <div className="row">
            <span className="label">Status</span>
            <span>{status === "ready" ? "ready" : status}</span>
          </div>
          <div className="row">
            <span className="label">Balance</span>
            <span className="mono">
              {balances
                ? `${balances.sol.toFixed(3)} SOL · ${balances.usdc.toFixed(0)} mUSDC`
                : "…"}
            </span>
          </div>
          {error && (
            <div className="error" style={{ margin: "8px 0 0" }}>
              {error}
            </div>
          )}
          <div className="actions">
            <button
              className="small"
              disabled={status !== "ready" || !publicKey}
              onClick={() => void burner.refresh()}
            >
              Refresh
            </button>
            <button
              className="small"
              onClick={() => {
                const k = burner.exportKey();
                if (k) void navigator.clipboard?.writeText(k);
              }}
            >
              Copy wallet key
            </button>
            <button
              className="small"
              onClick={() => burner.reset()}
              title="Burn this burner and start over with a fresh funded wallet"
            >
              New wallet
            </button>
          </div>
          <details style={{ marginTop: 8 }}>
            <summary
              style={{ fontSize: 12, color: "var(--muted)", cursor: "pointer" }}
            >
              Already have a funded devnet wallet? Import its key
            </summary>
            <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
              <input
                type="text"
                placeholder="Base58 secret key (devnet only)"
                id="import-key"
                style={{ flex: 1, minWidth: 0 }}
              />
              <button
                className="small"
                onClick={() => {
                  const el = document.getElementById(
                    "import-key",
                  ) as HTMLInputElement | null;
                  const v = el?.value ?? "";
                  if (!v.trim()) return;
                  try {
                    burner.importKey(v);
                    setNotice({
                      kind: "ok",
                      text: "Wallet imported. Funding status will refresh.",
                    });
                  } catch {
                    setNotice({
                      kind: "err",
                      text: "That key does not look like a valid base58 secret key.",
                    });
                  }
                }}
              >
                Import
              </button>
            </div>
          </details>
          <div style={{ marginTop: 6, fontSize: 11, color: "var(--muted)" }}>
            Burner key lives in this browser only (localStorage). Devnet only
            — never use it with real funds.
          </div>
        </div>
      </header>

      <div className="howto">
        <div className="step">
          <b>1. Get funded</b>Your burner wallet is created in-browser and
          topped up with 1,000 test mUSDC automatically.
        </div>
        <div className="step">
          <b>2. Pick a market</b>Live YES/NO markets, priced by the pm-AMM
          curve — not an order book.
        </div>
        <div className="step">
          <b>3. Trade in one tap</b>Buy YES or NO with an exact on-chain
          quote. 2% fee, split to the creator and the protocol.
        </div>
        <div className="step">
          <b>4. Win &amp; claim</b>1 winning token = 1 mUSDC at settlement.
          Create your own market in 30 seconds.
        </div>
      </div>

      {notice && (
        <div className={notice.kind === "ok" ? "success" : "error"}>
          {notice.text}
        </div>
      )}

      <h2>Live markets</h2>
      {marketsLoading && <p style={{ color: "var(--muted)" }}>Loading markets from devnet…</p>}
      {marketsError && <div className="error">{marketsError}</div>}
      {!marketsLoading && markets.length === 0 && (
        <p style={{ color: "var(--muted)" }}>
          No markets found on devnet right now — create the first one below.
        </p>
      )}
      <div className="grid">
        {markets.map(({ pda, m }) => {
          const s = marketState(m);
          const pos = positions[pda.toBase58()];
          const key = pda.toBase58();
          return (
            <button
              key={key}
              className={`card ${selected === key ? "selected" : ""}`}
              onClick={() => setSelected(key)}
            >
              <h3>{decodeName(m.name)}</h3>
              <div className="price">
                {s.resolved ? (
                  <>
                    {s.winner === "yes" ? "YES won" : "NO won"}{" "}
                    <small>· resolved</small>
                  </>
                ) : (
                  <>
                    {(s.price * 100).toFixed(1)}%{" "}
                    <small>YES · {fmtLeft(s.secondsLeft)}</small>
                  </>
                )}
              </div>
              <div className="meta">
                <span>
                  pool ~{((s.x + s.y) / 1_000_000).toFixed(0)} mUSDC
                </span>
                <span>
                  {s.expired && !s.resolved ? "ended · unresloved" : ""}
                </span>
              </div>
              {pos && (pos.yes > 0 || pos.no > 0) && (
                <div className="pos">
                  You hold:{" "}
                  <span className="yes-text">
                    {rawToHuman(pos.yes).toFixed(2)} YES
                  </span>{" "}
                  ·{" "}
                  <span className="no-text">
                    {rawToHuman(pos.no).toFixed(2)} NO
                  </span>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {selectedMarket && selState && (
        <div className="panel">
          <h3>{decodeName(selectedMarket.m.name)}</h3>
          <p className="sub">
            YES {(selState.price * 100).toFixed(1)}% ·{" "}
            {fmtLeft(selState.secondsLeft)} · pool ~
            {((selState.x + selState.y) / 1_000_000).toFixed(0)} mUSDC ·{" "}
            <a
              href={`${SOLSCAN}/${selectedMarket.pda.toBase58()}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
            >
              view on Solscan
            </a>
          </p>

          {selState.resolved ? (
            <div>
              <p>
                Resolved:{" "}
                <b
                  className={
                    selState.winner === "yes" ? "yes-text" : "no-text"
                  }
                >
                  {selState.winner?.toUpperCase()} won
                </b>{" "}
                — 1 winning token = 1 mUSDC.
              </p>
              {canClaim && (
                <button
                  className="primary"
                  disabled={busy === "claim"}
                  onClick={() => void claim()}
                >
                  {busy === "claim" ? "Claiming…" : "Claim winnings"}
                </button>
              )}
              {!canClaim && (
                <p style={{ color: "var(--muted)", fontSize: 13 }}>
                  You hold no winning tokens in this market.
                </p>
              )}
            </div>
          ) : selState.expired ? (
            <div>
              <p>This market has ended and is awaiting resolution.</p>
              {isAuthority ? (
                <div className="trade-row">
                  <span style={{ fontSize: 13, color: "var(--muted)" }}>
                    You created this market — resolve it:
                  </span>
                  <button
                    className="yes"
                    disabled={busy === "resolve"}
                    onClick={() => void resolve("yes")}
                  >
                    Resolve YES
                  </button>
                  <button
                    className="no"
                    disabled={busy === "resolve"}
                    onClick={() => void resolve("no")}
                  >
                    Resolve NO
                  </button>
                </div>
              ) : (
                <p style={{ color: "var(--muted)", fontSize: 13 }}>
                  Only the market creator can resolve it.
                </p>
              )}
            </div>
          ) : (
            <div>
              <div className="trade-row">
                <div className="dir-toggle">
                  <button
                    className={direction === "yes" ? "on-yes" : ""}
                    onClick={() => setDirection("yes")}
                  >
                    YES
                  </button>
                  <button
                    className={direction === "no" ? "on-no" : ""}
                    onClick={() => setDirection("no")}
                  >
                    NO
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-label="Amount in mUSDC"
                />
                <span style={{ color: "var(--muted)", fontSize: 13 }}>
                  mUSDC
                </span>
                {[1, 5, 10, 25].map((n) => (
                  <button
                    key={n}
                    className="small"
                    onClick={() => setAmount(String(n))}
                  >
                    {n}
                  </button>
                ))}
              </div>

              {quote && (
                <div className="quote">
                  <div className="row">
                    <span className="label">You receive (est.)</span>
                    <span className="mono">
                      ~{rawToHuman(quote.out).toFixed(2)}{" "}
                      {direction.toUpperCase()}
                    </span>
                  </div>
                  <div className="row">
                    <span className="label">Avg price</span>
                    <span className="mono">
                      {/* Buy-only panel. avgPrice = out/in (tokens per
                          USDC), so the price per token in cents is
                          100 / avgPrice. */}
                      {(100 / quote.avgPrice).toFixed(1)}¢ per{" "}
                      {direction.toUpperCase()}
                    </span>
                  </div>
                  <div className="row">
                    <span className="label">Fee (2%)</span>
                    <span className="mono">
                      {rawToHuman(quote.fee).toFixed(2)} mUSDC
                    </span>
                  </div>
                  <div className="row">
                    <span className="label">Quote</span>
                    <span>exact pm-AMM quote, 1% slippage bound</span>
                  </div>
                </div>
              )}

              <div className="trade-row">
                <button
                  className={direction === "yes" ? "yes" : "no"}
                  disabled={
                    !client ||
                    !quote ||
                    busy === "buy" ||
                    status !== "ready" ||
                    amountRaw <= 0
                  }
                  onClick={() => void buy()}
                >
                  {busy === "buy"
                    ? "Trading…"
                    : `Buy ${direction.toUpperCase()} — ${amount || 0} mUSDC`}
                </button>
                {selPos && selPos.yes > 0 && (
                  <button
                    className="small"
                    disabled={busy === "sell-yes"}
                    onClick={() => void sell("yes")}
                  >
                    Sell all YES ({rawToHuman(selPos.yes).toFixed(2)})
                  </button>
                )}
                {selPos && selPos.no > 0 && (
                  <button
                    className="small"
                    disabled={busy === "sell-no"}
                    onClick={() => void sell("no")}
                  >
                    Sell all NO ({rawToHuman(selPos.no).toFixed(2)})
                  </button>
                )}
              </div>
              <p style={{ color: "var(--muted)", fontSize: 12 }}>
                Swap executes on-chain against the pm-AMM program (
                <span className="mono">{shortAddr(PROGRAM_ID.toBase58())}</span>
                ). YES↔NO swaps are free; the 2% fee applies to the mUSDC leg
                only.
              </p>
            </div>
          )}
        </div>
      )}

      <h2>Create a market</h2>
      <div className="panel">
        <form
          className="create"
          onSubmit={(e) => {
            e.preventDefault();
            void createMarket();
          }}
        >
          <label>
            Question (YES / NO)
            <input
              type="text"
              maxLength={64}
              placeholder="e.g. Will SOL close above $75 on Dec 9?"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
            />
          </label>
          <div className="range-row">
            <label>
              Duration
              <select
                value={createDuration}
                onChange={(e) => setCreateDuration(Number(e.target.value))}
              >
                <option value={3600}>1 hour</option>
                <option value={21600}>6 hours</option>
                <option value={86400}>1 day</option>
                <option value={604800}>7 days</option>
              </select>
            </label>
            <label>
              Starting YES price
              <span className="range-row">
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={createPrice}
                  onChange={(e) => setCreatePrice(Number(e.target.value))}
                />
                <b>{createPrice}%</b>
              </span>
            </label>
            <label>
              Your liquidity (mUSDC)
              <select
                value={createDeposit}
                onChange={(e) => setCreateDeposit(e.target.value)}
              >
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
                <option value="100">100</option>
              </select>
            </label>
          </div>
          <div>
            <button
              type="submit"
              className="primary"
              disabled={
                !client ||
                !createName.trim() ||
                busy === "create" ||
                status !== "ready"
              }
            >
              {busy === "create" ? "Creating…" : "Create market"}
            </button>
          </div>
          <p style={{ color: "var(--muted)", fontSize: 12, margin: 0 }}>
            You become the market authority and resolve it after it ends.
            Half of every swap fee in your market goes to you as creator.
          </p>
        </form>
      </div>

      <h2>Why the pm-AMM</h2>
      <div className="why">
        <div className="item">
          <b>Built for outcome tokens</b>A YES token that pays $1 or $0 gets
          more volatile near 50% and near expiry. Constant-product pools bleed
          LPs unevenly there; the pm-AMM (Paradigm, 2024) keeps expected
          losses uniform across prices.
        </div>
        <div className="item">
          <b>Liquidity that survives expiry</b>The dynamic pm-AMM withdraws
          liquidity as expiry nears, so LPs end with about half their wealth
          in expectation instead of losing everything.
        </div>
        <div className="item">
          <b>Solvent by construction</b>Every swap is checked on-chain: the
          vault must always cover every outstanding winning token. 1 winning
          token = 1 USDC, no fee.
        </div>
      </div>

      <footer>
        OddsBoard — Solana Perps &amp; Prediction Markets hackathon entry
        (light entry, devnet). Built on the open-source pm-AMM: program{" "}
        <span className="mono">{PROGRAM_ID.toBase58()}</span> · mUSDC{" "}
        <span className="mono">{USDC_MINT.toBase58()}</span> ·{" "}
        <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">
          predict-pm-amm.dev
        </a>{" "}
        ·{" "}
        <a
          href="https://github.com/sparkfun-labs/pm-amm"
          target="_blank"
          rel="noreferrer"
        >
          github.com/sparkfun-labs/pm-amm
        </a>
        . Devnet only — test money, no real value. Resolution is by the
        market creator (centralized, no oracle yet) and the program is
        unaudited — the same limitations the pm-AMM docs disclose.
      </footer>
    </div>
  );
}
