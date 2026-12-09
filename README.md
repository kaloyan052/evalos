# EvalOS — Prop-Firm Monte Carlo & Drawdown Sizing Studio

- **Live Demo:** [https://kaloyan052.github.io/evalos/](https://kaloyan052.github.io/evalos/)
- **Companion Verification Kernel:** [github.com/kaloyan052/prereg-quant](https://github.com/kaloyan052/prereg-quant)


Standalone, zero-build interactive web terminal for prop-firm evaluation simulation, block-bootstrap drawdown reality modeling, and asymmetric sizing analysis.

## Quickstart

Run locally without any build tools or package installation:

```bash
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser, or open `index.html` directly from your file explorer.

## Architecture

- `index.html` — Institutional dark terminal layout (`#090B0E` obsidian canvas, semantic controls, KPI strip, Canvas visual panels).
- `styles.css` — Hairline grid system, serif/mono typographic contrast, emerald (`#10B981`) and coral (`#EF4444`) risk signaling.
- `engine.js` — Zero-dependency UMD simulation module (`EvalOSEngine`) running Mulberry32 PRNG, circular block-bootstrap resampling, static vs. EOD-trailing drawdown state machines, best-day consistency caps, daily loss limits, and 24-month multi-attempt campaign EV comparisons.
- `app.js` — Reactive state binding, bidirectional parametric edge synchronization, high-DPI Canvas rendering with hover inspection, and live warning banners.
- `verify_engine.js` & `verify_engine.py` — Automated mathematical invariant, syntax, line-ending, and safety verification suite.

## Core Capabilities

1. **Editable Firm Presets**: FTMO 1-Step 100K, FTMO 2-Step 100K, BrightFunded 2-Step Bright 100K, Fintokei Pro 100K, and Generic 50K Futures EOD Trailing.
2. **Asymmetric Risk Controls**: Separate sizing for Evaluation, Pre-1st-Payout Funded, and Post-1st-Payout Funded stages, plus Max Trades/Day, Mean Edge, Win Rate, Payoff R:R, Trades/Year, Simulation Paths (500–5,000), Block Length, and optional R-Multiple CSV ledger paste mode.
3. **Interactive Visuals & Diagnostics**:
   - Monte Carlo Evaluation Path Fan Chart (passing vs. breached trajectories with target and drawdown rails)
   - Drawdown Reality Histogram (`Single Path DD`, `p50 Typical Reshuffled DD`, `p95 Worst-5% DD`, and `Firm Max DD Limit`)
   - Attempt -> Step 1 -> Step 2 -> 1st Payout -> 2nd+ Payout Survival Funnel
   - 24-Month Cumulative Net EUR EV Comparison (Asymmetric Fast-Eval / Defensive-Funded vs. Symmetric Slow Sizing)
   - Fee per `$1,000` of Max Drawdown efficiency badge and live rule-violation warning banners

## Verification

Run the automated test suite (requires Python 3 and Node.js):

```bash
python verify_engine.py
```

Or run the Node math invariant suite directly:

```bash
node verify_engine.js
```
