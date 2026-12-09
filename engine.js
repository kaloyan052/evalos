/**
 * EvalOS Monte Carlo Prop-EV & Asymmetric Sizing Engine
 * Standalone, zero-dependency UMD module (Browser global + Node CommonJS).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.EvalOSEngine = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const FIRM_PRESETS = {
    ftmo_1step_100k: {
      id: "ftmo_1step_100k",
      name: "FTMO 1-Step 100K",
      shortName: "FTMO 1-Step",
      accountSize: 100000,
      step1TargetPct: 10,
      step2TargetPct: 0,
      dailyLossPct: 3,
      maxDdPct: 10,
      ddType: "EOD_TRAILING",
      bestDayCapPct: 50,
      feeAmount: 399,
      feeCurrency: "EUR",
      billingType: "ONE_TIME",
      profitSplitPct: 90,
      payoutTargetPct: 5,
      defaultEvalRiskPct: 2.0,
      defaultFundedPrePct: 1.0,
      defaultFundedPostPct: 1.25,
      defaultMaxTradesPerDay: 1,
      notes: "10% target, 3% daily loss, 10% EOD trailing DD, 50% best-day cap."
    },
    ftmo_2step_100k: {
      id: "ftmo_2step_100k",
      name: "FTMO 2-Step 100K",
      shortName: "FTMO 2-Step",
      accountSize: 100000,
      step1TargetPct: 10,
      step2TargetPct: 5,
      dailyLossPct: 5,
      maxDdPct: 10,
      ddType: "STATIC",
      bestDayCapPct: 0,
      feeAmount: 540,
      feeCurrency: "EUR",
      billingType: "ONE_TIME",
      profitSplitPct: 80,
      payoutTargetPct: 5,
      defaultEvalRiskPct: 2.0,
      defaultFundedPrePct: 1.0,
      defaultFundedPostPct: 1.25,
      defaultMaxTradesPerDay: 2,
      notes: "10% + 5% targets, 5% daily loss, 10% static DD."
    },
    brightfunded_2step_100k: {
      id: "brightfunded_2step_100k",
      name: "BrightFunded 2-Step Bright 100K",
      shortName: "BrightFunded 100K",
      accountSize: 100000,
      step1TargetPct: 8,
      step2TargetPct: 5,
      dailyLossPct: 4,
      maxDdPct: 8,
      ddType: "STATIC",
      bestDayCapPct: 0,
      feeAmount: 525,
      feeCurrency: "EUR",
      billingType: "ONE_TIME",
      profitSplitPct: 80,
      payoutTargetPct: 4,
      defaultEvalRiskPct: 1.75,
      defaultFundedPrePct: 1.0,
      defaultFundedPostPct: 1.25,
      defaultMaxTradesPerDay: 2,
      notes: "8% + 5% targets, 4% daily loss, 8% static DD."
    },
    fintokei_pro_100k: {
      id: "fintokei_pro_100k",
      name: "Fintokei Pro 100K",
      shortName: "Fintokei Pro",
      accountSize: 100000,
      step1TargetPct: 8,
      step2TargetPct: 5,
      dailyLossPct: 5,
      maxDdPct: 10,
      ddType: "STATIC",
      bestDayCapPct: 0,
      feeAmount: 450,
      feeCurrency: "EUR",
      billingType: "ONE_TIME",
      profitSplitPct: 80,
      payoutTargetPct: 4,
      defaultEvalRiskPct: 2.0,
      defaultFundedPrePct: 1.0,
      defaultFundedPostPct: 1.25,
      defaultMaxTradesPerDay: 2,
      notes: "8% + 5% targets, 5% daily loss, 10% static DD."
    },
    futures_50k_eod: {
      id: "futures_50k_eod",
      name: "Generic 50K Futures EOD Trailing",
      shortName: "50K Futures EOD",
      accountSize: 50000,
      step1TargetPct: 6,
      step2TargetPct: 0,
      dailyLossPct: 0,
      maxDdPct: 4,
      ddType: "EOD_TRAILING",
      bestDayCapPct: 0,
      feeAmount: 150,
      feeCurrency: "USD",
      billingType: "MONTHLY_SUB",
      profitSplitPct: 90,
      payoutTargetPct: 4,
      defaultEvalRiskPct: 1.0,
      defaultFundedPrePct: 0.6,
      defaultFundedPostPct: 0.8,
      defaultMaxTradesPerDay: 2,
      notes: "$3,000 (6%) target, $2,000 (4%) EOD trailing DD, $150/mo subscription."
    }
  };

  /**
   * Deterministic Mulberry32 PRNG.
   */
  function createRng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s += 0x6D2B79F5;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function quantile(sortedArr, q) {
    if (!sortedArr.length) return 0;
    const pos = clamp(q, 0, 1) * (sortedArr.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sortedArr[lo];
    return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (pos - lo);
  }

  /**
   * Resolves consistent win probability given meanEdge, winRate, and payoffRR.
   * Preserves +payoffRR on wins and -1.0R on losses while honoring meanEdge.
   */
  function resolveDistribution(meanEdge, winRatePct, payoffRR) {
    const rr = Math.max(0.2, Number(payoffRR) || 1.5);
    let p = clamp((Number(winRatePct) || 40) / 100, 0.01, 0.99);
    const edgeProvided = meanEdge !== undefined && meanEdge !== null && !Number.isNaN(Number(meanEdge));
    if (edgeProvided) {
      const targetEdge = clamp(Number(meanEdge), -0.95, rr - 0.02);
      const impliedEdge = p * rr - (1 - p);
      if (Math.abs(impliedEdge - targetEdge) > 1e-6) {
        p = clamp((targetEdge + 1) / (rr + 1), 0.01, 0.99);
      }
    }
    const realizedEdge = p * rr - (1 - p);
    return { p, rr, meanEdge: realizedEdge };
  }

  /**
   * Parses pasted R-multiple trade CSV/text into an array of R-multiples.
   * Supports single-column R values, "date,r" pairs, or header rows.
   */
  function parseRMultiplesCsv(rawText, riskPctForBaseline) {
    const text = String(rawText || "").trim();
    if (!text) {
      return { valid: false, trades: [], count: 0, error: "Paste R-multiples or CSV rows." };
    }
    const lines = text.split(/\r?\n/);
    const trades = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith("#")) continue;
      const parts = line.split(/[,\t;]+/).map((s) => s.trim()).filter(Boolean);
      if (!parts.length) continue;
      // Pick last numeric token on the line (handles "2024-01-03, 1.45" or "1.45")
      let num = NaN;
      for (let j = parts.length - 1; j >= 0; j--) {
        const cleaned = parts[j].replace(/R$/i, "");
        const parsed = Number(cleaned);
        if (cleaned !== "" && Number.isFinite(parsed)) {
          num = parsed;
          break;
        }
      }
      if (Number.isFinite(num)) {
        trades.push(clamp(num, -25, 50));
      }
    }
    if (trades.length < 5) {
      return {
        valid: false,
        trades,
        count: trades.length,
        error: "Provide at least 5 numeric R-multiple values."
      };
    }

    let sum = 0;
    let sumSq = 0;
    let wins = 0;
    for (let i = 0; i < trades.length; i++) {
      const r = trades[i];
      sum += r;
      sumSq += r * r;
      if (r > 0) wins++;
    }
    const meanR = sum / trades.length;
    const variance = Math.max(0, sumSq / trades.length - meanR * meanR);
    const stdR = Math.sqrt(variance);
    const winRatePct = (wins / trades.length) * 100;

    // Exact unshuffled historical peak-to-trough max drawdown % at riskPctForBaseline
    const risk = Math.max(0.01, Number(riskPctForBaseline) || 1.0);
    let eq = 0;
    let peak = 0;
    let maxDdPct = 0;
    for (let i = 0; i < trades.length; i++) {
      eq += trades[i] * risk;
      if (eq > peak) peak = eq;
      const dd = peak - eq;
      if (dd > maxDdPct) maxDdPct = dd;
    }

    return {
      valid: true,
      trades,
      count: trades.length,
      meanR,
      stdR,
      winRatePct,
      singlePathMaxDDPct: maxDdPct,
      error: null
    };
  }

  /**
   * Generates a synthetic R-multiple sample sequence for CSV demo presets.
   * Strictly generic parametric statistical draws (no proprietary rules).
   */
  function generateSyntheticCsvPreset(kind, count, seed) {
    const rng = createRng(seed || 20261209);
    const n = count || 240;
    const rows = ["trade_idx,r_multiple"];
    let p = 0.43;
    let rr = 1.55;
    if (kind === "breakout") {
      p = 0.36;
      rr = 2.15;
    } else if (kind === "zero_edge") {
      p = 0.40;
      rr = 1.50;
    }
    for (let i = 1; i <= n; i++) {
      // Slight realistic outcome jitter around base win/loss
      const isWin = rng() < p;
      const jitter = (rng() - 0.5) * 0.25;
      const r = isWin ? Math.max(0.15, rr + jitter) : Math.min(-0.25, -1.0 + jitter * 0.6);
      rows.push(i + "," + r.toFixed(2));
    }
    return rows.join("\n");
  }

  /**
   * Computes Fee per $1,000 of Max Drawdown and live risk/rule warnings.
   */
  function evaluateDiagnostics(config) {
    const maxDdDollars = (config.accountSize * config.maxDdPct) / 100;
    const feePer1kMaxDd = maxDdDollars > 0 ? config.feeAmount / (maxDdDollars / 1000) : 0;
    const fx = Math.max(0.5, Number(config.fxUsdPerEur) || 1.08);
    const feeEur = config.feeCurrency === "EUR" ? config.feeAmount : config.feeAmount / fx;
    const feeEurPer1kMaxDd = maxDdDollars > 0 ? feeEur / (maxDdDollars / 1000) : 0;

    const warnings = [];
    const maxIntradayLossPct = config.evalRiskPct * config.maxTradesPerDay;

    if (config.dailyLossPct > 0 && maxIntradayLossPct >= config.dailyLossPct - 1e-9) {
      warnings.push({
        level: "critical",
        code: "DAILY_LIMIT_BREACH_RISK",
        title: "Daily Loss Limit Exposure",
        message:
          "Eval Risk (" + config.evalRiskPct.toFixed(2) + "%) x Max Trades/Day (" +
          config.maxTradesPerDay + ") = " + maxIntradayLossPct.toFixed(2) +
          "% max intraday loss, meeting or exceeding the " +
          config.dailyLossPct.toFixed(2) + "% daily loss limit."
      });
    }

    if (config.bestDayCapPct > 0 && config.step1TargetPct > 0) {
      const capFrac = config.bestDayCapPct / 100;
      const capLimitPct = config.step1TargetPct * capFrac;
      const singleWinPct = config.evalRiskPct * config.payoffRR;
      const maxDayWinPct = singleWinPct * config.maxTradesPerDay;
      if (singleWinPct > capLimitPct + 1e-9) {
        warnings.push({
          level: "warning",
          code: "BEST_DAY_CAP_BINDS_SINGLE",
          title: "Consistency Cap Binds on Single Win",
          message:
            "A single winning trade (+" + singleWinPct.toFixed(2) +
            "%) exceeds " + config.bestDayCapPct.toFixed(0) + "% of the " +
            config.step1TargetPct.toFixed(1) + "% target (" + capLimitPct.toFixed(2) +
            "%), dynamically raising your required profit target."
        });
      } else if (maxDayWinPct > capLimitPct + 1e-9) {
        warnings.push({
          level: "warning",
          code: "BEST_DAY_CAP_BINDS_DAY",
          title: "Consistency Cap Binds on Multi-Win Day",
          message:
            "A full " + config.maxTradesPerDay + "-win day (+" + maxDayWinPct.toFixed(2) +
            "%) exceeds the " + capLimitPct.toFixed(2) +
            "% best-day cap, extending the required target."
        });
      }
    }

    if (config.maxDdPct > 0 && config.evalRiskPct > config.maxDdPct * 0.45) {
      warnings.push({
        level: "critical",
        code: "EXTREME_RUIN_RISK",
        title: "Extreme Ruin Sizing",
        message:
          "Eval Risk (" + config.evalRiskPct.toFixed(2) +
          "%) allows barely 2 losses before hitting the " +
          config.maxDdPct.toFixed(2) + "% max drawdown floor."
      });
    }

    if (config.effectiveMeanEdge <= 0) {
      warnings.push({
        level: "warning",
        code: "NON_POSITIVE_EDGE",
        title: "Zero or Negative Expectancy",
        message:
          "Mean Edge (" + config.effectiveMeanEdge.toFixed(3) +
          " R/trade) is <= 0. Real-world spread/slippage drag and firm anti-gambling rules make zero-edge trading unviable despite theoretical knock-out option convexity."
      });
    }

    if (config.ddType === "EOD_TRAILING" && config.fundedRiskPrePct > config.evalRiskPct * 0.85 && config.evalRiskPct > 1.2) {
      warnings.push({
        level: "info",
        code: "TRAILING_FUNDED_TRAP",
        title: "Symmetric Funded Risk on EOD Trailing",
        message:
          "Pre-1st-Payout funded risk (" + config.fundedRiskPrePct.toFixed(2) +
          "%) is high relative to eval risk; defensive pre-payout sizing improves 1st-payout survival."
      });
    }

    return {
      maxDdDollars,
      feePer1kMaxDd,
      feeEur,
      feeEurPer1kMaxDd,
      warnings
    };
  }

  /**
   * Simulates a single prop stage (Step 1, Step 2, or Funded) over a trade stream.
   * Uses a trade provider callback or direct R-array slice.
   * Exposed for both full Monte Carlo and deterministic unit testing.
   */
  function simulateDeterministicStage(rSeries, opts) {
    const riskPct = Number(opts.riskPct) || 1.0;
    const targetPct = Number(opts.targetPct) || 10.0;
    const dailyLossPct = Number(opts.dailyLossPct) || 0;
    const maxDdPct = Number(opts.maxDdPct) || 10.0;
    const ddType = opts.ddType === "EOD_TRAILING" ? "EOD_TRAILING" : "STATIC";
    const bestDayCapPct = Number(opts.bestDayCapPct) || 0;
    const maxTradesPerDay = Math.max(1, Math.round(Number(opts.maxTradesPerDay) || 1));

    let equity = 0;
    let eodHighWatermark = 0;
    let ddFloor = -maxDdPct;
    let bestDayProfit = 0;
    let dayStartEquity = 0;
    let tradesInDay = 0;
    const curve = [0];

    for (let i = 0; i < rSeries.length; i++) {
      if (tradesInDay === 0) {
        dayStartEquity = equity;
      }
      equity += rSeries[i] * riskPct;
      tradesInDay++;
      curve.push(equity);

      // 1. Intraday Daily Loss Check
      const dailyPnl = equity - dayStartEquity;
      if (dailyLossPct > 0 && dailyPnl <= -dailyLossPct + 1e-9) {
        return { status: "FAIL_DAILY", trades: i + 1, finalEquity: equity, ddFloor, curve };
      }

      // 2. Max Drawdown Check (STATIC or current EOD_TRAILING floor)
      if (equity <= ddFloor + 1e-9) {
        return { status: "FAIL_DD", trades: i + 1, finalEquity: equity, ddFloor, curve };
      }

      // 3. Target & Consistency Cap Check
      const tentativeBestDay = Math.max(bestDayProfit, Math.max(0, dailyPnl));
      const effectiveTarget =
        bestDayCapPct > 0
          ? Math.max(targetPct, tentativeBestDay / (bestDayCapPct / 100))
          : targetPct;

      if (equity >= effectiveTarget - 1e-9) {
        return {
          status: "PASS",
          trades: i + 1,
          finalEquity: equity,
          effectiveTarget,
          ddFloor,
          curve
        };
      }

      // 4. End-of-Day update
      if (tradesInDay === maxTradesPerDay) {
        if (dailyPnl > bestDayProfit) bestDayProfit = dailyPnl;
        if (equity > eodHighWatermark) {
          eodHighWatermark = equity;
          if (ddType === "EOD_TRAILING") {
            ddFloor = eodHighWatermark - maxDdPct;
          }
        }
        tradesInDay = 0;
      }
    }

    return { status: "TIMEOUT", trades: rSeries.length, finalEquity: equity, ddFloor, curve };
  }

  /**
   * Builds a block-bootstrapped or parametric R-multiple sequence of length `len`.
   */
  function sampleRSequence(len, mode, dist, csvTrades, blockLength, rng, outArr) {
    if (mode === "csv" && csvTrades && csvTrades.length >= 5) {
      const m = csvTrades.length;
      const blk = clamp(Math.round(blockLength || 5), 1, m);
      let idx = 0;
      while (idx < len) {
        const start = Math.floor(rng() * m);
        for (let b = 0; b < blk && idx < len; b++) {
          outArr[idx++] = csvTrades[(start + b) % m];
        }
      }
    } else {
      const p = dist.p;
      const rr = dist.rr;
      for (let i = 0; i < len; i++) {
        outArr[i] = rng() < p ? rr : -1.0;
      }
    }
  }

  /**
   * Runs one full 24-month multi-attempt prop campaign on a given R-sequence `rSeq`.
   * Returns monthly cumulative net EUR snapshots [m=0..23], plus attempt #1 funnel flags.
   */
  function runCampaignOnSequence(rSeq, cfg, sizing, monthlyNetOut) {
    const horizonMonths = 24;
    const totalTrades = rSeq.length;
    const tradesPerMonth = totalTrades / horizonMonths;
    const maxTradesPerDay = cfg.maxTradesPerDay;
    const dailyLossPct = cfg.dailyLossPct;
    const maxDdPct = cfg.maxDdPct;
    const isTrailing = cfg.ddType === "EOD_TRAILING";
    const bestDayCapPct = cfg.bestDayCapPct;
    const hasStep2 = cfg.step2TargetPct > 0;

    const fx = cfg.fxUsdPerEur;
    const feeEur = cfg.feeCurrency === "EUR" ? cfg.feeAmount : cfg.feeAmount / fx;
    const isMonthlySub = cfg.billingType === "MONTHLY_SUB";

    // Stage constants
    let stage = 1; // 1 = Step1, 2 = Step2, 3 = Funded
    let riskPct = sizing.evalRiskPct;
    let equity = 0;
    let eodHighWatermark = 0;
    let ddFloor = -maxDdPct;
    let bestDayProfit = 0;
    let dayStartEquity = 0;
    let tradesInDay = 0;
    let payoutsInAttempt = 0;

    let cumFeesEur = 0;
    let cumPayoutsEur = 0;

    // Attempt #1 funnel tracking
    let attemptIndex = 1;
    let a1Step1Pass = false;
    let a1Step2Pass = false;
    let a1FirstPayout = false;
    let a1SecondPayout = false;
    let a1Finished = false;
    let a1EvalTradesToPass = -1;
    let a1EvalTrades = 0;

    // Initial fee for attempt 1
    cumFeesEur += feeEur;
    let nextMonthIdx = 0;
    let nextSubTrade = tradesPerMonth; // for monthly subscription renewal while in Eval

    for (let t = 0; t < totalTrades; t++) {
      if (isMonthlySub && stage < 3 && t >= nextSubTrade) {
        cumFeesEur += feeEur;
        nextSubTrade += tradesPerMonth;
      }

      if (tradesInDay === 0) {
        dayStartEquity = equity;
      }

      equity += rSeq[t] * riskPct;
      tradesInDay++;
      if (attemptIndex === 1 && stage < 3) {
        a1EvalTrades++;
      }

      const dailyPnl = equity - dayStartEquity;
      const breachedDaily = dailyLossPct > 0 && dailyPnl <= -dailyLossPct + 1e-9;
      const breachedDd = equity <= ddFloor + 1e-9;

      if (breachedDaily || breachedDd) {
        if (attemptIndex === 1) {
          a1Finished = true;
        }
        // Reset to new Step 1 attempt
        attemptIndex++;
        stage = 1;
        riskPct = sizing.evalRiskPct;
        equity = 0;
        eodHighWatermark = 0;
        ddFloor = -maxDdPct;
        bestDayProfit = 0;
        tradesInDay = 0;
        payoutsInAttempt = 0;
        cumFeesEur += feeEur;
        nextSubTrade = t + tradesPerMonth;
      } else {
        if (stage === 1 || stage === 2) {
          const target = stage === 1 ? cfg.step1TargetPct : cfg.step2TargetPct;
          const tentativeBest = Math.max(bestDayProfit, Math.max(0, dailyPnl));
          const effTarget =
            bestDayCapPct > 0
              ? Math.max(target, tentativeBest / (bestDayCapPct / 100))
              : target;

          if (equity >= effTarget - 1e-9) {
            if (stage === 1) {
              if (attemptIndex === 1 && !a1Finished) a1Step1Pass = true;
              if (hasStep2) {
                stage = 2;
                riskPct = sizing.evalRiskPct;
                equity = 0;
                eodHighWatermark = 0;
                ddFloor = -maxDdPct;
                bestDayProfit = 0;
                tradesInDay = 0;
              } else {
                if (attemptIndex === 1 && !a1Finished) {
                  a1Step2Pass = true;
                  a1EvalTradesToPass = a1EvalTrades;
                }
                stage = 3;
                payoutsInAttempt = 0;
                riskPct = sizing.fundedRiskPrePct;
                equity = 0;
                eodHighWatermark = 0;
                ddFloor = -maxDdPct;
                bestDayProfit = 0;
                tradesInDay = 0;
              }
            } else {
              // Step 2 passed -> Funded
              if (attemptIndex === 1 && !a1Finished) {
                a1Step2Pass = true;
                a1EvalTradesToPass = a1EvalTrades;
              }
              stage = 3;
              payoutsInAttempt = 0;
              riskPct = sizing.fundedRiskPrePct;
              equity = 0;
              eodHighWatermark = 0;
              ddFloor = -maxDdPct;
              bestDayProfit = 0;
              tradesInDay = 0;
            }
          }
        } else {
          // Funded stage
          const minPostEquity = isTrailing
            ? Math.max(0, ddFloor + Math.min(maxDdPct * 0.5, sizing.fundedRiskPostPct * 4))
            : 0;
          const withdrawablePct = equity - minPostEquity;
          if (withdrawablePct >= cfg.payoutTargetPct - 1e-9) {
            const grossUsd = (withdrawablePct / 100) * cfg.accountSize * (cfg.profitSplitPct / 100);
            cumPayoutsEur += grossUsd / fx;
            payoutsInAttempt++;
            if (attemptIndex === 1 && !a1Finished) {
              if (payoutsInAttempt === 1) a1FirstPayout = true;
              if (payoutsInAttempt >= 2) a1SecondPayout = true;
            }
            // Withdraw profit above retained buffer; EOD trailing floor remains safely below equity
            equity = minPostEquity;
            if (isTrailing) {
              eodHighWatermark = Math.min(equity, eodHighWatermark);
            }
            riskPct = sizing.fundedRiskPostPct;
            tradesInDay = 0;
          }
        }

        // End of day update if still active in day
        if (tradesInDay === maxTradesPerDay) {
          if (dailyPnl > bestDayProfit) bestDayProfit = dailyPnl;
          if (equity > eodHighWatermark) {
            eodHighWatermark = equity;
            if (isTrailing) {
              // In funded stage, EOD trailing locks at 0% (initial balance) once buffer reached
              const newFloor =
                stage === 3 ? Math.min(0, eodHighWatermark - maxDdPct) : eodHighWatermark - maxDdPct;
              if (newFloor > ddFloor) ddFloor = newFloor;
            }
          }
          tradesInDay = 0;
        }
      }

      // Record monthly net EV snapshot
      while (nextMonthIdx < horizonMonths && t + 1 >= Math.round((nextMonthIdx + 1) * tradesPerMonth)) {
        monthlyNetOut[nextMonthIdx] += cumPayoutsEur - cumFeesEur;
        nextMonthIdx++;
      }
    }

    while (nextMonthIdx < horizonMonths) {
      monthlyNetOut[nextMonthIdx] += cumPayoutsEur - cumFeesEur;
      nextMonthIdx++;
    }

    return {
      netEur: cumPayoutsEur - cumFeesEur,
      feesEur: cumFeesEur,
      payoutsEur: cumPayoutsEur,
      a1Step1Pass,
      a1Step2Pass,
      a1FirstPayout,
      a1SecondPayout,
      a1EvalTradesToPass
    };
  }

  /**
   * Traces a single Eval Step 1 visual trajectory for the Monte Carlo Fan Chart.
   */
  function traceEvalFanPath(rSeq, cfg, evalRiskPct, maxSteps) {
    const limit = Math.min(rSeq.length, maxSteps);
    const pts = [0];
    let equity = 0;
    let eodHighWatermark = 0;
    let ddFloor = -cfg.maxDdPct;
    let bestDayProfit = 0;
    let dayStartEquity = 0;
    let tradesInDay = 0;
    let outcome = "OPEN";

    for (let i = 0; i < limit; i++) {
      if (tradesInDay === 0) dayStartEquity = equity;
      equity += rSeq[i] * evalRiskPct;
      tradesInDay++;
      pts.push(equity);

      const dailyPnl = equity - dayStartEquity;
      if (cfg.dailyLossPct > 0 && dailyPnl <= -cfg.dailyLossPct + 1e-9) {
        outcome = "FAIL";
        break;
      }
      if (equity <= ddFloor + 1e-9) {
        outcome = "FAIL";
        break;
      }
      const tentativeBest = Math.max(bestDayProfit, Math.max(0, dailyPnl));
      const effTarget =
        cfg.bestDayCapPct > 0
          ? Math.max(cfg.step1TargetPct, tentativeBest / (cfg.bestDayCapPct / 100))
          : cfg.step1TargetPct;
      if (equity >= effTarget - 1e-9) {
        outcome = "PASS";
        break;
      }
      if (tradesInDay === cfg.maxTradesPerDay) {
        if (dailyPnl > bestDayProfit) bestDayProfit = dailyPnl;
        if (equity > eodHighWatermark) {
          eodHighWatermark = equity;
          if (cfg.ddType === "EOD_TRAILING") {
            ddFloor = eodHighWatermark - cfg.maxDdPct;
          }
        }
        tradesInDay = 0;
      }
    }
    return { pts, outcome };
  }

  /**
   * Main full-simulation entry point.
   */
  function runSimulation(rawConfig) {
    const cfg = {
      accountSize: Math.max(1000, Number(rawConfig.accountSize) || 100000),
      step1TargetPct: Math.max(0.5, Number(rawConfig.step1TargetPct) || 10),
      step2TargetPct: Math.max(0, Number(rawConfig.step2TargetPct) || 0),
      dailyLossPct: Math.max(0, Number(rawConfig.dailyLossPct) || 0),
      maxDdPct: Math.max(0.5, Number(rawConfig.maxDdPct) || 10),
      ddType: rawConfig.ddType === "EOD_TRAILING" ? "EOD_TRAILING" : "STATIC",
      bestDayCapPct: clamp(Number(rawConfig.bestDayCapPct) || 0, 0, 100),
      feeAmount: Math.max(0, Number(rawConfig.feeAmount) || 0),
      feeCurrency: rawConfig.feeCurrency === "USD" ? "USD" : "EUR",
      billingType: rawConfig.billingType === "MONTHLY_SUB" ? "MONTHLY_SUB" : "ONE_TIME",
      profitSplitPct: clamp(Number(rawConfig.profitSplitPct) || 80, 10, 100),
      payoutTargetPct: Math.max(0.5, Number(rawConfig.payoutTargetPct) || 5),
      fxUsdPerEur: Math.max(0.5, Number(rawConfig.fxUsdPerEur) || 1.08),

      evalRiskPct: clamp(Number(rawConfig.evalRiskPct) || 1.0, 0.1, 15),
      fundedRiskPrePct: clamp(Number(rawConfig.fundedRiskPrePct) || 1.0, 0.1, 15),
      fundedRiskPostPct: clamp(Number(rawConfig.fundedRiskPostPct) || 1.0, 0.1, 15),
      maxTradesPerDay: clamp(Math.round(Number(rawConfig.maxTradesPerDay) || 1), 1, 20),

      mode: rawConfig.mode === "csv" ? "csv" : "parametric",
      meanEdge: rawConfig.meanEdge !== undefined ? Number(rawConfig.meanEdge) : 0.08,
      winRatePct: clamp(Number(rawConfig.winRatePct) || 43.2, 1, 99),
      payoffRR: clamp(Number(rawConfig.payoffRR) || 1.5, 0.2, 10),
      tradesPerYear: clamp(Math.round(Number(rawConfig.tradesPerYear) || 250), 20, 2000),
      numPaths: clamp(Math.round(Number(rawConfig.numPaths) || 2000), 100, 10000),
      blockLength: clamp(Math.round(Number(rawConfig.blockLength) || 5), 1, 50),
      seed: (Number(rawConfig.seed) || 42) >>> 0,
      csvText: rawConfig.csvText || ""
    };

    let csvParsed = null;
    let dist = resolveDistribution(cfg.meanEdge, cfg.winRatePct, cfg.payoffRR);
    let effectiveMeanEdge = dist.meanEdge;

    if (cfg.mode === "csv") {
      csvParsed = parseRMultiplesCsv(cfg.csvText, cfg.evalRiskPct);
      if (csvParsed.valid) {
        effectiveMeanEdge = csvParsed.meanR;
      } else {
        // Fallback smoothly if CSV text is invalid/empty
        cfg.mode = "parametric";
      }
    }

    const diagnostics = evaluateDiagnostics({
      ...cfg,
      effectiveMeanEdge
    });

    const rng = createRng(cfg.seed);
    const horizonTrades = Math.max(40, cfg.tradesPerYear * 2);
    const ddHorizonTrades =
      cfg.mode === "csv" && csvParsed && csvParsed.valid
        ? csvParsed.trades.length
        : cfg.tradesPerYear;

    const rSeq = new Float64Array(horizonTrades);
    const ddValues = new Float64Array(cfg.numPaths);

    // Asymmetric sizing vs Symmetric Slow sizing (uniform min of configured stages)
    const symRisk = Math.min(cfg.evalRiskPct, cfg.fundedRiskPrePct, cfg.fundedRiskPostPct);
    const asymSizing = {
      evalRiskPct: cfg.evalRiskPct,
      fundedRiskPrePct: cfg.fundedRiskPrePct,
      fundedRiskPostPct: cfg.fundedRiskPostPct
    };
    const symSizing = {
      evalRiskPct: symRisk,
      fundedRiskPrePct: symRisk,
      fundedRiskPostPct: symRisk
    };

    const asymMonthlySums = new Float64Array(24);
    const symMonthlySums = new Float64Array(24);

    let asymNetSum = 0;
    let asymFeesSum = 0;
    let asymPayoutsSum = 0;
    let asymPosCount = 0;

    let symNetSum = 0;
    let symFeesSum = 0;
    let symPayoutsSum = 0;
    let symPosCount = 0;

    let step1Passes = 0;
    let step2Passes = 0;
    let firstPayouts = 0;
    let secondPayouts = 0;
    let symStep2Passes = 0;
    let symFirstPayouts = 0;
    const evalPassTrades = [];

    const maxFanPaths = Math.min(140, cfg.numPaths);
    const fanStride = Math.max(1, Math.floor(cfg.numPaths / maxFanPaths));
    const fanMaxSteps = Math.min(horizonTrades, Math.max(60, Math.round(cfg.tradesPerYear * 0.8)));
    const fanPaths = [];

    // Also compute a single unshuffled baseline path DD in parametric mode
    let baselineSinglePathDD = 0;
    if (cfg.mode === "csv" && csvParsed && csvParsed.valid) {
      baselineSinglePathDD = csvParsed.singlePathMaxDDPct;
    }

    for (let p = 0; p < cfg.numPaths; p++) {
      sampleRSequence(
        horizonTrades,
        cfg.mode,
        dist,
        csvParsed ? csvParsed.trades : null,
        cfg.blockLength,
        rng,
        rSeq
      );

      // Unconstrained peak-to-trough max drawdown % over 1y / ledger length at evalRiskPct
      let eq = 0;
      let peak = 0;
      let maxDd = 0;
      for (let i = 0; i < ddHorizonTrades; i++) {
        eq += rSeq[i] * cfg.evalRiskPct;
        if (eq > peak) peak = eq;
        const dd = peak - eq;
        if (dd > maxDd) maxDd = dd;
      }
      ddValues[p] = maxDd;
      if (p === 0 && cfg.mode !== "csv") {
        baselineSinglePathDD = maxDd;
      }

      if (p % fanStride === 0 && fanPaths.length < maxFanPaths) {
        fanPaths.push(traceEvalFanPath(rSeq, cfg, cfg.evalRiskPct, fanMaxSteps));
      }

      const resA = runCampaignOnSequence(rSeq, cfg, asymSizing, asymMonthlySums);
      asymNetSum += resA.netEur;
      asymFeesSum += resA.feesEur;
      asymPayoutsSum += resA.payoutsEur;
      if (resA.netEur > 0) asymPosCount++;
      if (resA.a1Step1Pass) step1Passes++;
      if (resA.a1Step2Pass) step2Passes++;
      if (resA.a1FirstPayout) firstPayouts++;
      if (resA.a1SecondPayout) secondPayouts++;
      if (resA.a1EvalTradesToPass > 0) evalPassTrades.push(resA.a1EvalTradesToPass);

      const resS = runCampaignOnSequence(rSeq, cfg, symSizing, symMonthlySums);
      symNetSum += resS.netEur;
      symFeesSum += resS.feesEur;
      symPayoutsSum += resS.payoutsEur;
      if (resS.netEur > 0) symPosCount++;
      if (resS.a1Step2Pass) symStep2Passes++;
      if (resS.a1FirstPayout) symFirstPayouts++;
    }

    const sortedDd = Array.from(ddValues).sort((a, b) => a - b);
    const ddP50 = quantile(sortedDd, 0.5);
    const ddP95 = quantile(sortedDd, 0.95);
    const ddP99 = quantile(sortedDd, 0.99);
    const ddBreachProbPct =
      (sortedDd.filter((d) => d >= cfg.maxDdPct).length / cfg.numPaths) * 100;

    // Build 24 histogram bins up to max(ddP99 * 1.15, cfg.maxDdPct * 1.25)
    const histMax = Math.max(ddP99 * 1.12, cfg.maxDdPct * 1.25, baselineSinglePathDD * 1.1, 5);
    const numBins = 24;
    const binWidth = histMax / numBins;
    const histBins = new Array(numBins).fill(0);
    for (let i = 0; i < sortedDd.length; i++) {
      const b = Math.min(numBins - 1, Math.floor(sortedDd[i] / binWidth));
      histBins[b]++;
    }

    evalPassTrades.sort((a, b) => a - b);
    const medianTradesToPass = evalPassTrades.length ? quantile(evalPassTrades, 0.5) : 0;

    const asymMonthlyCurve = [];
    const symMonthlyCurve = [];
    for (let m = 0; m < 24; m++) {
      asymMonthlyCurve.push(asymMonthlySums[m] / cfg.numPaths);
      symMonthlyCurve.push(symMonthlySums[m] / cfg.numPaths);
    }

    const n = cfg.numPaths;
    const evalPassRatePct = (step2Passes / n) * 100;
    const firstPayoutRatePct = (firstPayouts / n) * 100;

    return {
      config: cfg,
      effectiveMeanEdge,
      csvParsed,
      diagnostics,
      funnel: {
        startPct: 100,
        step1PassPct: (step1Passes / n) * 100,
        step2PassPct: evalPassRatePct,
        firstPayoutPct: firstPayoutRatePct,
        secondPayoutPct: (secondPayouts / n) * 100,
        expectedAttemptsToEvalPass: evalPassRatePct > 0 ? 100 / evalPassRatePct : Infinity,
        expectedAttemptsToFirstPayout: firstPayoutRatePct > 0 ? 100 / firstPayoutRatePct : Infinity,
        medianTradesToPass,
        medianDaysToPass:
          medianTradesToPass > 0
            ? (medianTradesToPass * 252) / cfg.tradesPerYear
            : 0
      },
      drawdownReality: {
        singlePathDD: baselineSinglePathDD,
        p50: ddP50,
        p95: ddP95,
        p99: ddP99,
        breachProbPct: ddBreachProbPct,
        histBins,
        binWidth,
        histMax
      },
      campaign24m: {
        asymmetric: {
          label:
            "Asymmetric (" +
            cfg.evalRiskPct.toFixed(2) + "% / " +
            cfg.fundedRiskPrePct.toFixed(2) + "% / " +
            cfg.fundedRiskPostPct.toFixed(2) + "%)",
          netEvEur: asymNetSum / n,
          meanFeesEur: asymFeesSum / n,
          meanPayoutsEur: asymPayoutsSum / n,
          probPositivePct: (asymPosCount / n) * 100,
          monthlyCurve: asymMonthlyCurve
        },
        symmetricSlow: {
          label: "Symmetric Slow (" + symRisk.toFixed(2) + "% uniform)",
          riskPct: symRisk,
          netEvEur: symNetSum / n,
          meanFeesEur: symFeesSum / n,
          meanPayoutsEur: symPayoutsSum / n,
          probPositivePct: (symPosCount / n) * 100,
          evalPassPct: (symStep2Passes / n) * 100,
          firstPayoutPct: (symFirstPayouts / n) * 100,
          monthlyCurve: symMonthlyCurve
        },
        evAdvantageEur: (asymNetSum - symNetSum) / n
      },
      fanChart: {
        paths: fanPaths,
        maxSteps: fanMaxSteps,
        targetPct: cfg.step1TargetPct,
        maxDdPct: cfg.maxDdPct,
        ddType: cfg.ddType
      }
    };
  }

  return {
    FIRM_PRESETS,
    createRng,
    resolveDistribution,
    parseRMultiplesCsv,
    generateSyntheticCsvPreset,
    evaluateDiagnostics,
    simulateDeterministicStage,
    runSimulation
  };
});
