# EvalOS v1.1

Standalone, zero-build interactive web terminal for prop-firm evaluation simulation, universal client-side trade statement import, block-bootstrap drawdown reality modeling, and asymmetric sizing analysis.

- **Live Terminal:** https://kaloyan052.github.io/evalos/
- **Companion Verification Toolkit:** https://github.com/kaloyan052/prereg-quant

![EvalOS v1.1 Live Dark-Mode Terminal](assets/evalos_v11_live.png)

## Quickstart

Run locally without any build tools or package installation:

```bash
cd prop_eur2k_lab/ventures/evalos_mvp
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser, or open `index.html` directly from your file explorer.

## Architecture

- `index.html` — Institutional dark terminal layout (`#090B0E` obsidian canvas, universal statement dropzone, permalink/summary share bar, KPI strip, Canvas visual panels).
- `styles.css` — Hairline grid system, serif/mono typographic contrast, emerald (`#10B981`) and coral (`#EF4444`) risk signaling.
- `engine.js` — Zero-dependency UMD simulation module (`EvalOSEngine`) running Mulberry32 PRNG, universal client-side TradingView/MT5/R-CSV parser, base64url `#cfg=` permalink codec, circular block-bootstrap resampling, static vs. EOD-trailing drawdown state machines, best-day consistency caps, daily loss limits, and 24-month multi-attempt campaign EV comparisons.
- `app.js` — Reactive state binding, drag-and-drop/file-picker ingestion (UTF-8 & UTF-16LE), URL `#cfg=` auto-hydration, clipboard share link & X/Reddit summary cards, high-DPI Canvas rendering with hover inspection, and live warning banners.
- `verify_engine.js` & `verify_engine.py` — Automated mathematical invariant, statement parser, permalink round-trip, syntax, line-ending, and safety verification suite.

## Core Capabilities

1. **Universal Trade Statement Auto-Parser (100% Client-Side)**:
   - Drag-and-drop file upload or direct paste with zero server calls — your trade history never leaves your browser.
   - **TradingView Strategy Tester CSV**: Auto-detects `Profit USD` / `Net P&L USD` / `P&L USD` / `Profit` + `Type`, filters to closed exit rows only (preventing entry+exit double-counting), and converts USD PnL to R-multiples via user-configurable `1R Risk ($)` or inferred median losing trade.
   - **MetaTrader 5 (MT5) Deal/History CSV & HTML**: Auto-detects `Profit`, `Commission`, `Fee`, and `Swap` columns/table cells, sums net trade PnL (`Profit + Commission + Swap`), skips `balance` / `deposit` / `credit` / entry-only rows, and normalizes to R-multiples.
   - **Plain R-Multiples List / CSV**: Direct single-column or `date,R` input preserved alongside 1-click **Sample TradingView CSV** and **Sample MT5 CSV** demos.
2. **Shareable Permalinks & Social Summary Cards**:
   - **Copy Share Link**: Encodes firm preset, rule overrides, asymmetric sizing, edge parameters, simulation paths, and block length into a compact `#cfg=...` URL hash that auto-hydrates on load (without embedding raw statement rows).
   - **Copy X / Reddit Summary**: Generates a compact plain-text stats card comparing Backtest vs. MC `p50`/`p95` Drawdown, `P(Pass)`, `P(1st Payout)`, and 24-month Asymmetric vs. Symmetric Net EV delta.
3. **Editable Firm Presets & Asymmetric Risk Controls**:
   - FTMO 1-Step 100K, FTMO 2-Step 100K, BrightFunded 2-Step Bright 100K, Fintokei Pro 100K, and Generic 50K Futures EOD Trailing.
   - Separate risk controls for Evaluation, Pre-1st-Payout Funded, and Post-1st-Payout Funded stages, plus Max Trades/Day, Mean Edge, Win Rate, Payoff R:R, Trades/Year, Simulation Paths (500–5,000), and Block Length.
4. **Interactive Visuals & Diagnostics**:
   - Monte Carlo Evaluation Path Fan Chart (passing vs. breached trajectories with target and drawdown rails)
   - Drawdown Reality Histogram (`Single Path DD`, `p50 Typical Reshuffled DD`, `p95 Worst-5% DD`, and `Firm Max DD Limit`)
   - Attempt -> Step 1 -> Step 2 -> 1st Payout -> 2nd+ Payout Survival Funnel
   - 24-Month Cumulative Net EUR EV Comparison (Asymmetric Fast-Eval / Defensive-Funded vs. Symmetric Slow Sizing)
   - Fee per `$1,000` of Max Drawdown efficiency badge and live rule-violation warning banners

## Verification

Run the automated test suite (requires Python 3 and Node.js):

```bash
python prop_eur2k_lab/ventures/evalos_mvp/verify_engine.py
```

Or run the Node unit and invariant suite directly:

```bash
node prop_eur2k_lab/ventures/evalos_mvp/verify_engine.js
```
