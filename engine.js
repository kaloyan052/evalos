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
   * Parses loosely formatted currency / signed numeric strings from TradingView or MT5 exports.
   * Handles "$1,250.50", "(450.00)", "-1 050.50", EU decimal commas, unicode minus, and "1.50R".
   */
  function parseNumberLoose(raw) {
    if (raw === null || raw === undefined) return NaN;
    let s = String(raw).trim();
    if (!s) return NaN;

    let neg = false;
    const parenMatch = s.match(/^\((.*)\)$/);
    if (parenMatch) {
      neg = true;
      s = parenMatch[1].trim();
    }

    s = s.replace(/[\u2212\u2013\u2014]/g, "-");
    s = s.replace(/[$€£¥]/g, "");
    s = s.replace(/\b(USD|EUR|GBP|CHF|JPY|AUD|CAD|USDT)\b/gi, "");
    s = s.replace(/R$/i, "");
    s = s.replace(/[\s\u00a0]+/g, "");
    if (!s || s === "-" || s === "+") return NaN;

    const hasComma = s.indexOf(",") !== -1;
    const hasDot = s.indexOf(".") !== -1;
    if (hasComma && hasDot) {
      if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
        // European format: 1.234,56
        s = s.replace(/\./g, "").replace(",", ".");
      } else {
        // US format: 1,234.56
        s = s.replace(/,/g, "");
      }
    } else if (hasComma) {
      if (/^[+-]?\d{1,3}(,\d{3})+$/.test(s)) {
        s = s.replace(/,/g, "");
      } else if (/^[+-]?\d+,\d{1,4}$/.test(s)) {
        s = s.replace(",", ".");
      } else {
        s = s.replace(/,/g, "");
      }
    }

    const num = Number(s);
    if (!Number.isFinite(num)) return NaN;
    return neg ? -Math.abs(num) : num;
  }

  /**
   * RFC-4180 aware single CSV line parser supporting quoted fields and escaped quotes.
   */
  function parseCsvLine(line, delimiter) {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < line.length && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function detectDelimiter(lines) {
    const candidates = [",", "\t", ";"];
    let bestDelim = ",";
    let bestScore = -1;
    const sample = lines.slice(0, Math.min(8, lines.length));
    for (let d = 0; d < candidates.length; d++) {
      const delim = candidates[d];
      let total = 0;
      for (let i = 0; i < sample.length; i++) {
        total += parseCsvLine(sample[i], delim).length - 1;
      }
      if (total > bestScore) {
        bestScore = total;
        bestDelim = delim;
      }
    }
    return bestDelim;
  }

  function decodeHtmlEntities(str) {
    return String(str || "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&#x27;/gi, "'");
  }

  function stripHtmlTags(str) {
    return decodeHtmlEntities(String(str || "").replace(/<[^>]+>/g, " "))
      .replace(/[\s\u00a0]+/g, " ")
      .trim();
  }

  /**
   * Extracts logical header + row tables from an MT5 HTML report (zero DOM dependency).
   */
  function extractHtmlTables(htmlText) {
    const tables = [];
    const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    const cellRe = /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let current = null;
    let sectionTitle = "";
    let trMatch;

    while ((trMatch = trRe.exec(htmlText)) !== null) {
      const rowHtml = trMatch[1];
      const cells = [];
      let maxColspan = 1;
      let cellMatch;
      cellRe.lastIndex = 0;
      while ((cellMatch = cellRe.exec(rowHtml)) !== null) {
        const attrs = cellMatch[2] || "";
        if (/class\s*=\s*["'][^"']*\bhidden\b[^"']*["']/i.test(attrs)) continue;
        const csMatch = attrs.match(/colspan\s*=\s*["']?(\d+)/i);
        const cs = csMatch ? Number(csMatch[1]) : 1;
        if (cs > maxColspan) maxColspan = cs;
        cells.push(stripHtmlTags(cellMatch[3]));
      }
      if (!cells.length) continue;

      const joined = cells.join(" ").trim();
      if (cells.length <= 2 && maxColspan >= 3) {
        if (/\b(positions|deals|orders|closed\s+transactions)\b/i.test(joined)) {
          sectionTitle = joined.toLowerCase();
          current = null;
        }
        continue;
      }

      const lowerCells = cells.map((c) => c.toLowerCase().trim());
      const hasProfitCol = lowerCells.some((c) => /^profit(\s*\(.*\))?$/.test(c));
      const hasMetaCol = lowerCells.some((c) =>
        /^(commission|comm|swap|symbol|item|volume|type|time|deal|position|ticket|order)$/.test(c)
      );

      if (cells.length >= 4 && hasProfitCol && hasMetaCol) {
        current = {
          title: sectionTitle,
          headers: cells,
          rows: []
        };
        tables.push(current);
        continue;
      }

      if (current && maxColspan < 3) {
        current.rows.push(cells);
      }
    }

    return tables;
  }

  function findHeaderIndex(lowerHeaders, regex) {
    for (let i = 0; i < lowerHeaders.length; i++) {
      if (regex.test(lowerHeaders[i])) return i;
    }
    return -1;
  }

  /**
   * Extracts closed-trade net PnL (Profit + Commission + Fee + Swap) from MT5 rows.
   * Skips balance, deposit, withdrawal, credit, summary, and entry-only ("in") rows.
   */
  function extractMt5PnlRows(headers, rows) {
    const lower = headers.map((h) => String(h || "").trim().toLowerCase());
    const profitIdx = findHeaderIndex(lower, /^profit(\s*(\(.*\)|usd|eur|gbp|\$|€))?$/);
    if (profitIdx < 0) return { pnls: [], skipped: 0 };

    const commIdx = findHeaderIndex(lower, /^(commission|comm)(\s*\(.*\))?$/);
    const feeIdx = findHeaderIndex(lower, /^fee(\s*\(.*\))?$/);
    const swapIdx = findHeaderIndex(lower, /^(swap|swaps|storage)(\s*\(.*\))?$/);
    const typeIdx = findHeaderIndex(lower, /^(type|action|side)$/);
    const dirIdx = findHeaderIndex(lower, /^(direction|entry)$/);
    const symbolIdx = findHeaderIndex(lower, /^(symbol|item|instrument)$/);
    const commentIdx = findHeaderIndex(lower, /^comment$/);

    let hasOutDirection = false;
    if (dirIdx >= 0) {
      for (let i = 0; i < rows.length; i++) {
        const d = String(rows[i][dirIdx] || "").trim().toLowerCase();
        if (/\bout\b/.test(d)) {
          hasOutDirection = true;
          break;
        }
      }
    }

    const nonTradeTypeRe =
      /\b(balance|deposit|withdrawal|credit|bonus|charge|correction|interest|dividend|tax|rebate|transfer|so\s*compensation)\b/i;
    const summaryRowRe =
      /^(total|totals|summary|balance|closed\s*p\/l|floating\s*p\/l|gross\s*profit|net\s*profit|deposit|withdrawal)\b/i;

    const pnls = [];
    let skipped = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length <= profitIdx) {
        skipped++;
        continue;
      }

      const firstCell = String(row[0] || "").trim();
      const secondCell = String(row[1] || "").trim();
      if (summaryRowRe.test(firstCell) || summaryRowRe.test(secondCell)) {
        skipped++;
        continue;
      }

      const typeVal = typeIdx >= 0 ? String(row[typeIdx] || "").trim() : "";
      const commentVal = commentIdx >= 0 ? String(row[commentIdx] || "").trim() : "";
      if (nonTradeTypeRe.test(typeVal) || (typeVal === "" && nonTradeTypeRe.test(commentVal))) {
        skipped++;
        continue;
      }

      if (hasOutDirection && dirIdx >= 0) {
        const dirVal = String(row[dirIdx] || "").trim().toLowerCase();
        if (dirVal === "in" || dirVal === "") {
          skipped++;
          continue;
        }
      }

      if (symbolIdx >= 0 && !String(row[symbolIdx] || "").trim() && !/\b(buy|sell)\b/i.test(typeVal)) {
        skipped++;
        continue;
      }

      const profit = parseNumberLoose(row[profitIdx]);
      if (!Number.isFinite(profit)) {
        skipped++;
        continue;
      }
      const comm = commIdx >= 0 ? parseNumberLoose(row[commIdx]) : 0;
      const fee = feeIdx >= 0 ? parseNumberLoose(row[feeIdx]) : 0;
      const swap = swapIdx >= 0 ? parseNumberLoose(row[swapIdx]) : 0;

      const net =
        profit +
        (Number.isFinite(comm) ? comm : 0) +
        (Number.isFinite(fee) ? fee : 0) +
        (Number.isFinite(swap) ? swap : 0);
      pnls.push(net);
    }

    return { pnls, skipped };
  }

  /**
   * Builds final trade stats + unshuffled single-path drawdown from an R-multiple series.
   */
  function finalizeParsedStatement(trades, meta, riskPctForBaseline) {
    if (trades.length < 5) {
      return {
        valid: false,
        format: meta.format,
        formatLabel: meta.formatLabel,
        trades,
        count: trades.length,
        meanR: 0,
        stdR: 0,
        winRatePct: 0,
        avgWinR: 0,
        avgLossR: 0,
        payoffRatio: 0,
        inferredOneRiskUsd: meta.inferredOneRiskUsd,
        usedOneRiskUsd: meta.usedOneRiskUsd,
        oneRiskSource: meta.oneRiskSource,
        skippedRows: meta.skippedRows || 0,
        singlePathMaxDDPct: 0,
        error: "Detected " + meta.formatLabel + ", but found only " + trades.length + " closed trades (need at least 5)."
      };
    }

    let sum = 0;
    let sumSq = 0;
    let wins = 0;
    let winSum = 0;
    let losses = 0;
    let lossAbsSum = 0;

    for (let i = 0; i < trades.length; i++) {
      const r = trades[i];
      sum += r;
      sumSq += r * r;
      if (r > 0) {
        wins++;
        winSum += r;
      } else if (r < 0) {
        losses++;
        lossAbsSum += Math.abs(r);
      }
    }

    const meanR = sum / trades.length;
    const variance = Math.max(0, sumSq / trades.length - meanR * meanR);
    const stdR = Math.sqrt(variance);
    const winRatePct = (wins / trades.length) * 100;
    const avgWinR = wins > 0 ? winSum / wins : 0;
    const avgLossR = losses > 0 ? lossAbsSum / losses : 0;
    const payoffRatio = avgLossR > 0 ? avgWinR / avgLossR : avgWinR;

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
      format: meta.format,
      formatLabel: meta.formatLabel,
      trades,
      count: trades.length,
      meanR,
      stdR,
      winRatePct,
      avgWinR,
      avgLossR,
      payoffRatio,
      inferredOneRiskUsd: meta.inferredOneRiskUsd,
      usedOneRiskUsd: meta.usedOneRiskUsd,
      oneRiskSource: meta.oneRiskSource,
      skippedRows: meta.skippedRows || 0,
      singlePathMaxDDPct: maxDdPct,
      error: null
    };
  }

  function convertUsdPnlsToR(usdPnls, oneRiskUsdOverride) {
    const lossAbs = usdPnls.filter((v) => v < 0).map((v) => Math.abs(v)).sort((a, b) => a - b);
    let inferred = 0;
    if (lossAbs.length > 0) {
      inferred = quantile(lossAbs, 0.5);
    } else {
      const nonZero = usdPnls.map((v) => Math.abs(v)).filter((v) => v > 0).sort((a, b) => a - b);
      inferred = nonZero.length > 0 ? quantile(nonZero, 0.5) : 100;
    }
    if (!Number.isFinite(inferred) || inferred <= 0) inferred = 100;

    const manual = Number(oneRiskUsdOverride);
    const useManual = Number.isFinite(manual) && manual > 0;
    const used = useManual ? manual : inferred;
    const trades = usdPnls.map((v) => clamp(v / used, -25, 50));

    return {
      trades,
      inferredOneRiskUsd: inferred,
      usedOneRiskUsd: used,
      oneRiskSource: useManual ? "user" : "inferred"
    };
  }

  /**
   * Universal 100% client-side trade statement auto-parser.
   * Auto-detects:
   *  1) MetaTrader 5 (MT5) HTML Report
   *  2) MetaTrader 5 (MT5) Deal/History CSV
   *  3) TradingView Strategy Tester "List of Trades" CSV (deduplicates entry+exit pairs)
   *  4) Plain R-multiples list / CSV
   */
  function parseTradeStatement(rawText, options) {
    const opts = options || {};
    const riskPctForBaseline = opts.riskPctForBaseline !== undefined ? opts.riskPctForBaseline : 1.0;
    const oneRiskUsd = opts.oneRiskUsd;

    const text = String(rawText || "").replace(/^\uFEFF/, "").trim();
    if (!text) {
      return {
        valid: false,
        format: "empty",
        formatLabel: "No Statement",
        trades: [],
        count: 0,
        meanR: 0,
        stdR: 0,
        winRatePct: 0,
        avgWinR: 0,
        avgLossR: 0,
        payoffRatio: 0,
        inferredOneRiskUsd: null,
        usedOneRiskUsd: null,
        oneRiskSource: "native_r",
        skippedRows: 0,
        singlePathMaxDDPct: 0,
        error: "Upload a statement or paste trade data."
      };
    }

    // 1. MT5 HTML Export detection
    if (/<(table|tr|td|th)\b/i.test(text)) {
      const tables = extractHtmlTables(text);
      if (tables.length > 0) {
        // Prefer Positions / Closed Transactions over Deals to prevent double counting in full reports
        let best = null;
        for (let i = 0; i < tables.length; i++) {
          const t = tables[i];
          const res = extractMt5PnlRows(t.headers, t.rows);
          const isPositions = /positions|closed\s+transactions/i.test(t.title);
          if (!best || (isPositions && res.pnls.length > 0 && !best.isPositions) || (best.pnls.length === 0 && res.pnls.length > 0)) {
            best = { pnls: res.pnls, skipped: res.skipped, isPositions };
          }
        }
        if (best && best.pnls.length > 0) {
          const conv = convertUsdPnlsToR(best.pnls, oneRiskUsd);
          return finalizeParsedStatement(
            conv.trades,
            {
              format: "mt5_html",
              formatLabel: "MT5 History",
              inferredOneRiskUsd: conv.inferredOneRiskUsd,
              usedOneRiskUsd: conv.usedOneRiskUsd,
              oneRiskSource: conv.oneRiskSource,
              skippedRows: best.skipped
            },
            riskPctForBaseline
          );
        }
      }
    }

    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    if (!lines.length) {
      return {
        valid: false,
        format: "empty",
        formatLabel: "No Statement",
        trades: [],
        count: 0,
        error: "Upload a statement or paste trade data."
      };
    }

    const delim = detectDelimiter(lines);

    // Search first 6 lines for a TradingView or MT5 CSV header
    let headerIdx = -1;
    let detectedFormat = null;
    let headerCells = null;

    const tvPnlColRe = /^(net\s*(p&?l|profit)|p&?l|profit)(\s+(usd|eur|gbp|usdt|\$|€))?$/i;
    for (let i = 0; i < Math.min(6, lines.length); i++) {
      const cells = parseCsvLine(lines[i], delim);
      if (cells.length < 2) continue;
      const lower = cells.map((c) => c.toLowerCase().trim());

      const hasMt5Profit = lower.some((c) => /^profit(\s*\(.*\))?$/.test(c));
      const hasCommOrSwap = lower.some((c) => /^(commission|comm|swap|swaps|storage)(\s*\(.*\))?$/.test(c));
      const hasMt5Id = lower.some((c) => /^(deal|ticket|position|order)$/.test(c));

      if (hasMt5Profit && (hasCommOrSwap || hasMt5Id)) {
        headerIdx = i;
        detectedFormat = "mt5_csv";
        headerCells = cells;
        break;
      }

      const pnlColIdx = findHeaderIndex(lower, tvPnlColRe);
      const hasTvType = lower.some((c) => /^type$/.test(c));
      const hasTvCue = lower.some((c) =>
        /^(trade\s*#|signal|cum\.\s*profit|cumulative\s*p&?l|run-up|drawdown|contracts|position\s*size|profit\s*usd|net\s*(p&?l|profit)\s*usd|p&?l\s*usd)/i.test(c)
      );

      if (pnlColIdx >= 0 && (hasTvType || hasTvCue)) {
        headerIdx = i;
        detectedFormat = "tradingview_csv";
        headerCells = cells;
        break;
      }
    }

    // 2. MT5 CSV parsing
    if (detectedFormat === "mt5_csv" && headerIdx >= 0) {
      const dataRows = [];
      for (let i = headerIdx + 1; i < lines.length; i++) {
        dataRows.push(parseCsvLine(lines[i], delim));
      }
      const mt5Res = extractMt5PnlRows(headerCells, dataRows);
      const conv = convertUsdPnlsToR(mt5Res.pnls, oneRiskUsd);
      return finalizeParsedStatement(
        conv.trades,
        {
          format: "mt5_csv",
          formatLabel: "MT5 History",
          inferredOneRiskUsd: conv.inferredOneRiskUsd,
          usedOneRiskUsd: conv.usedOneRiskUsd,
          oneRiskSource: conv.oneRiskSource,
          skippedRows: mt5Res.skipped
        },
        riskPctForBaseline
      );
    }

    // 3. TradingView Strategy Tester CSV parsing (exit/closed rows only to avoid entry+exit double counting)
    if (detectedFormat === "tradingview_csv" && headerIdx >= 0) {
      const lower = headerCells.map((c) => c.toLowerCase().trim());
      let pnlIdx = findHeaderIndex(lower, /^(net\s*(p&?l|profit)|p&?l|profit)\s+(usd|eur|gbp|usdt|\$|€)$/i);
      if (pnlIdx < 0) pnlIdx = findHeaderIndex(lower, tvPnlColRe);
      const typeIdx = findHeaderIndex(lower, /^type$/);

      const dataRows = [];
      for (let i = headerIdx + 1; i < lines.length; i++) {
        dataRows.push(parseCsvLine(lines[i], delim));
      }

      let hasExitRows = false;
      if (typeIdx >= 0) {
        for (let i = 0; i < dataRows.length; i++) {
          const t = String(dataRows[i][typeIdx] || "").trim();
          if (/^(exit|close)\b/i.test(t)) {
            hasExitRows = true;
            break;
          }
        }
      }

      const usdPnls = [];
      let skipped = 0;
      for (let i = 0; i < dataRows.length; i++) {
        const row = dataRows[i];
        if (!row || row.length <= pnlIdx) {
          skipped++;
          continue;
        }
        if (typeIdx >= 0) {
          const typeVal = String(row[typeIdx] || "").trim();
          if (hasExitRows) {
            if (!/^(exit|close)\b/i.test(typeVal)) {
              skipped++;
              continue;
            }
          } else if (/^(entry|open)\b/i.test(typeVal)) {
            skipped++;
            continue;
          }
        }
        const pnl = parseNumberLoose(row[pnlIdx]);
        if (!Number.isFinite(pnl)) {
          skipped++;
          continue;
        }
        usdPnls.push(pnl);
      }

      const conv = convertUsdPnlsToR(usdPnls, oneRiskUsd);
      return finalizeParsedStatement(
        conv.trades,
        {
          format: "tradingview_csv",
          formatLabel: "TradingView CSV",
          inferredOneRiskUsd: conv.inferredOneRiskUsd,
          usedOneRiskUsd: conv.usedOneRiskUsd,
          oneRiskSource: conv.oneRiskSource,
          skippedRows: skipped
        },
        riskPctForBaseline
      );
    }

    // 4. Plain R-Multiples list / CSV (existing behavior preserved)
    const trades = [];
    let skipped = 0;
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(/[,\t;]+/).map((s) => s.trim()).filter(Boolean);
      if (!parts.length) continue;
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
      } else {
        skipped++;
      }
    }

    return finalizeParsedStatement(
      trades,
      {
        format: "raw_r",
        formatLabel: "Raw R-Multiples",
        inferredOneRiskUsd: null,
        usedOneRiskUsd: null,
        oneRiskSource: "native_r",
        skippedRows: skipped
      },
      riskPctForBaseline
    );
  }

  /**
   * Backward-compatible wrapper around parseTradeStatement.
   */
  function parseRMultiplesCsv(rawText, riskPctForBaseline, oneRiskUsd) {
    return parseTradeStatement(rawText, { riskPctForBaseline, oneRiskUsd });
  }

  /**
   * Generates a synthetic R-multiple sample sequence for CSV demo presets.
   * Strictly generic parametric statistical draws (no proprietary rules).
   */
  function generateSyntheticCsvPreset(kind, count, seed) {
    if (kind === "tv_csv") {
      return generateTradingViewSampleCsv(count || 160, seed || 20261209);
    }
    if (kind === "mt5_csv") {
      return generateMt5SampleCsv(count || 160, seed || 20261210);
    }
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
   * Generates a realistic synthetic TradingView Strategy Tester "List of Trades" CSV.
   * Includes paired Entry + Exit rows with repeated Profit USD to exercise deduplication.
   */
  function generateTradingViewSampleCsv(count, seed) {
    const rng = createRng(seed || 20261209);
    const n = count || 160;
    const baseRiskUsd = 500;
    const rows = [
      "Trade #,Type,Date/Time,Signal,Price USD,Position size (qty),Profit USD,Profit %,Cum. Profit USD"
    ];
    let cumProfit = 0;
    const startMs = Date.UTC(2025, 0, 6, 14, 30, 0);

    for (let i = 1; i <= n; i++) {
      const isLong = rng() < 0.52;
      const isWin = rng() < 0.44;
      const jitter = (rng() - 0.5) * 0.22;
      const rVal = isWin ? Math.max(0.35, 1.58 + jitter) : Math.min(-0.45, -1.0 + jitter * 0.4);
      const pnl = Math.round(rVal * baseRiskUsd * 100) / 100;
      const pct = ((pnl / 100000) * 100).toFixed(2);
      cumProfit = Math.round((cumProfit + pnl) * 100) / 100;

      const entryTime = new Date(startMs + i * 24 * 3600 * 1000);
      const exitTime = new Date(entryTime.getTime() + 90 * 60 * 1000);
      const fmtDt = (d) => d.toISOString().slice(0, 16).replace("T", " ");
      const entryPx = (20000 + (rng() - 0.5) * 800).toFixed(2);
      const exitPx = (Number(entryPx) + (isLong ? 1 : -1) * (pnl / 20)).toFixed(2);

      const entryType = isLong ? "Entry Long" : "Entry Short";
      const exitType = isLong ? "Exit Long" : "Exit Short";
      const signalIn = isLong ? "Long Setup" : "Short Setup";
      const signalOut = isWin ? "Take Profit" : "Stop Loss";

      rows.push(
        [i, entryType, fmtDt(entryTime), signalIn, entryPx, 1, pnl.toFixed(2), pct, cumProfit.toFixed(2)].join(",")
      );
      rows.push(
        [i, exitType, fmtDt(exitTime), signalOut, exitPx, 1, pnl.toFixed(2), pct, cumProfit.toFixed(2)].join(",")
      );
    }
    return rows.join("\n");
  }

  /**
   * Generates a realistic synthetic MetaTrader 5 (MT5) Deal History CSV.
   * Includes initial balance deposit, entry "in" deals, closed "out" deals with Commission + Swap.
   */
  function generateMt5SampleCsv(count, seed) {
    const rng = createRng(seed || 20261210);
    const n = count || 160;
    const baseRiskUsd = 500;
    const rows = [
      "Time,Deal,Symbol,Type,Direction,Volume,Price,Order,Commission,Fee,Swap,Profit,Balance,Comment"
    ];
    let balance = 100000;
    let dealId = 10001;
    const startMs = Date.UTC(2025, 0, 6, 9, 0, 0);
    const fmtMt5 = (ms) =>
      new Date(ms).toISOString().slice(0, 19).replace("T", " ").replace(/-/g, ".");

    rows.push(
      [fmtMt5(startMs - 3600000), dealId++, "", "balance", "", "", "", "", "0.00", "0.00", "0.00", "100000.00", "100000.00", "Initial Deposit"].join(",")
    );

    for (let i = 1; i <= n; i++) {
      const isBuy = rng() < 0.5;
      const isWin = rng() < 0.43;
      const jitter = (rng() - 0.5) * 0.20;
      const rVal = isWin ? Math.max(0.35, 1.64 + jitter) : Math.min(-0.45, -1.0 + jitter * 0.35);
      const commission = -7.0;
      const swap = i % 4 === 0 ? -4.5 : 0.0;
      const grossProfit = Math.round((rVal * baseRiskUsd - commission - swap) * 100) / 100;
      const net = grossProfit + commission + swap;
      balance = Math.round((balance + net) * 100) / 100;

      const tIn = startMs + i * 24 * 3600 * 1000;
      const tOut = tIn + 75 * 60 * 1000;
      const px = (1.0850 + (rng() - 0.5) * 0.04).toFixed(5);
      const orderId = 50000 + i;

      rows.push(
        [
          fmtMt5(tIn), dealId++, "EURUSD", isBuy ? "buy" : "sell", "in", "1.00", px,
          orderId, "0.00", "0.00", "0.00", "0.00", (balance - net).toFixed(2), ""
        ].join(",")
      );
      rows.push(
        [
          fmtMt5(tOut), dealId++, "EURUSD", isBuy ? "sell" : "buy", "out", "1.00", px,
          orderId, commission.toFixed(2), "0.00", swap.toFixed(2), grossProfit.toFixed(2),
          balance.toFixed(2), isWin ? "[tp]" : "[sl]"
        ].join(",")
      );
    }
    return rows.join("\n");
  }

  /**
   * UTF-8 safe base64url helpers (Browser + Node CommonJS).
   */
  function toBase64Url(str) {
    let b64;
    if (typeof Buffer !== "undefined") {
      b64 = Buffer.from(str, "utf8").toString("base64");
    } else {
      b64 = btoa(unescape(encodeURIComponent(str)));
    }
    return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }

  function fromBase64Url(b64url) {
    let b64 = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4 !== 0) b64 += "=";
    if (typeof Buffer !== "undefined") {
      return Buffer.from(b64, "base64").toString("utf8");
    }
    return decodeURIComponent(escape(atob(b64)));
  }

  function roundDec(val, decimals) {
    const f = Math.pow(10, decimals);
    return Math.round(Number(val) * f) / f;
  }

  /**
   * Encodes active EvalOS simulation configuration into a compact shareable URL hash (#cfg=...).
   */
  function encodeConfigToHash(state) {
    const s = state || {};
    const presetId = FIRM_PRESETS[s.presetId] ? s.presetId : "ftmo_1step_100k";
    const preset = FIRM_PRESETS[presetId];

    const payload = {
      v: 1,
      p: presetId,
      er: roundDec(s.evalRiskPct !== undefined ? s.evalRiskPct : preset.defaultEvalRiskPct, 2),
      fp: roundDec(s.fundedRiskPrePct !== undefined ? s.fundedRiskPrePct : preset.defaultFundedPrePct, 2),
      fq: roundDec(s.fundedRiskPostPct !== undefined ? s.fundedRiskPostPct : preset.defaultFundedPostPct, 2),
      td: clamp(Math.round(Number(s.maxTradesPerDay !== undefined ? s.maxTradesPerDay : preset.defaultMaxTradesPerDay)), 1, 20),
      m: s.mode === "csv" ? "csv" : "parametric",
      me: roundDec(s.meanEdge !== undefined ? s.meanEdge : 0.08, 4),
      wr: roundDec(s.winRatePct !== undefined ? s.winRatePct : 43.2, 2),
      rr: roundDec(s.payoffRR !== undefined ? s.payoffRR : 1.5, 2),
      ty: clamp(Math.round(Number(s.tradesPerYear !== undefined ? s.tradesPerYear : 250)), 20, 2000),
      np: clamp(Math.round(Number(s.numPaths !== undefined ? s.numPaths : 2000)), 100, 10000),
      bl: clamp(Math.round(Number(s.blockLength !== undefined ? s.blockLength : 5)), 1, 50),
      sd: (Number(s.seed !== undefined ? s.seed : 20261209) >>> 0)
    };

    if (Number.isFinite(Number(s.oneRiskUsd)) && Number(s.oneRiskUsd) > 0) {
      payload.r1 = roundDec(s.oneRiskUsd, 2);
    }

    // Store custom rule overrides only when they differ from the preset
    if (s.accountSize !== undefined && Number(s.accountSize) !== preset.accountSize) {
      payload.as = Number(s.accountSize);
    }
    if (s.ddType !== undefined && s.ddType !== preset.ddType) {
      payload.dt = s.ddType === "EOD_TRAILING" ? "E" : "S";
    }
    if (s.step1TargetPct !== undefined && Number(s.step1TargetPct) !== preset.step1TargetPct) {
      payload.t1 = roundDec(s.step1TargetPct, 2);
    }
    if (s.step2TargetPct !== undefined && Number(s.step2TargetPct) !== preset.step2TargetPct) {
      payload.t2 = roundDec(s.step2TargetPct, 2);
    }
    if (s.dailyLossPct !== undefined && Number(s.dailyLossPct) !== preset.dailyLossPct) {
      payload.dl = roundDec(s.dailyLossPct, 2);
    }
    if (s.maxDdPct !== undefined && Number(s.maxDdPct) !== preset.maxDdPct) {
      payload.md = roundDec(s.maxDdPct, 2);
    }
    if (s.bestDayCapPct !== undefined && Number(s.bestDayCapPct) !== preset.bestDayCapPct) {
      payload.bc = roundDec(s.bestDayCapPct, 2);
    }
    if (s.profitSplitPct !== undefined && Number(s.profitSplitPct) !== preset.profitSplitPct) {
      payload.ps = roundDec(s.profitSplitPct, 2);
    }
    if (s.feeAmount !== undefined && Number(s.feeAmount) !== preset.feeAmount) {
      payload.fa = roundDec(s.feeAmount, 2);
    }
    if (s.feeCurrency !== undefined && s.feeCurrency !== preset.feeCurrency) {
      payload.fc = s.feeCurrency === "USD" ? "USD" : "EUR";
    }
    if (s.billingType !== undefined && s.billingType !== preset.billingType) {
      payload.bt = s.billingType === "MONTHLY_SUB" ? "M" : "O";
    }
    if (s.payoutTargetPct !== undefined && Number(s.payoutTargetPct) !== preset.payoutTargetPct) {
      payload.pt = roundDec(s.payoutTargetPct, 2);
    }
    if (s.fxUsdPerEur !== undefined && Math.abs(Number(s.fxUsdPerEur) - 1.08) > 1e-6) {
      payload.fx = roundDec(s.fxUsdPerEur, 4);
    }

    return "#cfg=" + toBase64Url(JSON.stringify(payload));
  }

  /**
   * Decodes a shareable URL hash (#cfg=...) back into a normalized EvalOS config state.
   * Returns null safely if hash is missing or malformed.
   */
  function decodeConfigFromHash(hash) {
    if (!hash || typeof hash !== "string") return null;
    const match = hash.match(/(?:^|#|&)cfg=([A-Za-z0-9_-]+)/);
    if (!match) return null;

    let obj;
    try {
      const json = fromBase64Url(match[1]);
      obj = JSON.parse(json);
    } catch (_err) {
      return null;
    }

    if (!obj || typeof obj !== "object" || obj.v !== 1) return null;
    const presetId = FIRM_PRESETS[obj.p] ? obj.p : "ftmo_1step_100k";
    const preset = FIRM_PRESETS[presetId];

    return {
      presetId,
      accountSize: obj.as !== undefined ? clamp(Number(obj.as), 1000, 10000000) : preset.accountSize,
      ddType: obj.dt !== undefined ? (obj.dt === "E" ? "EOD_TRAILING" : "STATIC") : preset.ddType,
      step1TargetPct: obj.t1 !== undefined ? clamp(Number(obj.t1), 0.5, 50) : preset.step1TargetPct,
      step2TargetPct: obj.t2 !== undefined ? clamp(Number(obj.t2), 0, 50) : preset.step2TargetPct,
      dailyLossPct: obj.dl !== undefined ? clamp(Number(obj.dl), 0, 50) : preset.dailyLossPct,
      maxDdPct: obj.md !== undefined ? clamp(Number(obj.md), 0.5, 50) : preset.maxDdPct,
      bestDayCapPct: obj.bc !== undefined ? clamp(Number(obj.bc), 0, 100) : preset.bestDayCapPct,
      profitSplitPct: obj.ps !== undefined ? clamp(Number(obj.ps), 10, 100) : preset.profitSplitPct,
      feeAmount: obj.fa !== undefined ? clamp(Number(obj.fa), 0, 50000) : preset.feeAmount,
      feeCurrency: obj.fc !== undefined ? (obj.fc === "USD" ? "USD" : "EUR") : preset.feeCurrency,
      billingType: obj.bt !== undefined ? (obj.bt === "M" ? "MONTHLY_SUB" : "ONE_TIME") : preset.billingType,
      payoutTargetPct: obj.pt !== undefined ? clamp(Number(obj.pt), 0.5, 50) : preset.payoutTargetPct,
      fxUsdPerEur: obj.fx !== undefined ? clamp(Number(obj.fx), 0.5, 2.0) : 1.08,

      evalRiskPct: obj.er !== undefined ? clamp(Number(obj.er), 0.1, 15) : preset.defaultEvalRiskPct,
      fundedRiskPrePct: obj.fp !== undefined ? clamp(Number(obj.fp), 0.1, 15) : preset.defaultFundedPrePct,
      fundedRiskPostPct: obj.fq !== undefined ? clamp(Number(obj.fq), 0.1, 15) : preset.defaultFundedPostPct,
      maxTradesPerDay: obj.td !== undefined ? clamp(Math.round(Number(obj.td)), 1, 20) : preset.defaultMaxTradesPerDay,

      mode: obj.m === "csv" ? "csv" : "parametric",
      meanEdge: obj.me !== undefined ? clamp(Number(obj.me), -0.95, 5.0) : 0.08,
      winRatePct: obj.wr !== undefined ? clamp(Number(obj.wr), 1, 99) : 43.2,
      payoffRR: obj.rr !== undefined ? clamp(Number(obj.rr), 0.2, 10) : 1.5,
      tradesPerYear: obj.ty !== undefined ? clamp(Math.round(Number(obj.ty)), 20, 2000) : 250,
      numPaths: obj.np !== undefined ? clamp(Math.round(Number(obj.np)), 100, 10000) : 2000,
      blockLength: obj.bl !== undefined ? clamp(Math.round(Number(obj.bl)), 1, 50) : 5,
      seed: obj.sd !== undefined ? (Number(obj.sd) >>> 0) : 20261209,
      oneRiskUsd: obj.r1 !== undefined && Number(obj.r1) > 0 ? Number(obj.r1) : null
    };
  }

  /**
   * Formats a compact plain-text X / Reddit summary card from a simulation result.
   */
  function formatShareSummary(result, presetName, liveUrl) {
    const cfg = result.config;
    const f = result.funnel;
    const dd = result.drawdownReality;
    const c = result.campaign24m;
    const url = liveUrl || "https://kaloyan052.github.io/evalos/";

    const fmtEur = (val, signed) => {
      const r = Math.round(val);
      const abs = Math.abs(r).toLocaleString("en-US");
      if (r < 0) return "-EUR " + abs;
      if (signed && r > 0) return "+EUR " + abs;
      return "EUR " + abs;
    };

    const edgeVal = result.effectiveMeanEdge;
    const edgeStr = (edgeVal >= 0 ? "+" : "") + edgeVal.toFixed(3) + "R/tr";
    let sourceDesc;
    if (cfg.mode === "csv" && result.csvParsed && result.csvParsed.valid) {
      sourceDesc =
        result.csvParsed.formatLabel +
        ", N=" + result.csvParsed.count +
        ", WR " + result.csvParsed.winRatePct.toFixed(1) + "%" +
        ", Payoff " + result.csvParsed.payoffRatio.toFixed(2) + "R";
    } else {
      sourceDesc =
        "WR " + cfg.winRatePct.toFixed(1) + "%" +
        ", Payoff " + cfg.payoffRR.toFixed(2) + "R" +
        ", " + cfg.tradesPerYear + " tr/yr";
    }

    const lines = [
      "EvalOS Prop-EV Simulation | " + (presetName || "Custom Prop Rules"),
      "Sizing: " + cfg.evalRiskPct.toFixed(2) + "% Eval / " +
        cfg.fundedRiskPrePct.toFixed(2) + "% Pre / " +
        cfg.fundedRiskPostPct.toFixed(2) + "% Post (" + cfg.maxTradesPerDay + "/day)",
      "Edge: " + edgeStr + " (" + sourceDesc + " · " + cfg.numPaths.toLocaleString("en-US") + " MC paths)",
      "Drawdown Reality: Backtest " + dd.singlePathDD.toFixed(1) + "% -> MC p50 " +
        dd.p50.toFixed(1) + "% | p95 " + dd.p95.toFixed(1) + "%",
      "Survival: P(Pass) " + f.step2PassPct.toFixed(1) + "% | P(1st Payout) " + f.firstPayoutPct.toFixed(1) + "%",
      "24m Net EV: " + fmtEur(c.asymmetric.netEvEur, true) + " (Asym) vs " +
        fmtEur(c.symmetricSlow.netEvEur, true) + " (Sym) | Delta: " +
        fmtEur(c.evAdvantageEur, true),
      "Run yours (100% browser): " + url
    ];
    return lines.join("\n");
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
      csvText: rawConfig.csvText || "",
      oneRiskUsd:
        rawConfig.oneRiskUsd !== undefined &&
        rawConfig.oneRiskUsd !== null &&
        rawConfig.oneRiskUsd !== "" &&
        Number(rawConfig.oneRiskUsd) > 0
          ? Number(rawConfig.oneRiskUsd)
          : null
    };

    let csvParsed = null;
    let dist = resolveDistribution(cfg.meanEdge, cfg.winRatePct, cfg.payoffRR);
    let effectiveMeanEdge = dist.meanEdge;
    let effectivePayoffRR = cfg.payoffRR;

    if (cfg.mode === "csv") {
      csvParsed = parseTradeStatement(cfg.csvText, {
        riskPctForBaseline: cfg.evalRiskPct,
        oneRiskUsd: cfg.oneRiskUsd
      });
      if (csvParsed.valid) {
        effectiveMeanEdge = csvParsed.meanR;
        if (csvParsed.payoffRatio > 0) effectivePayoffRR = csvParsed.payoffRatio;
      } else {
        // Fallback smoothly if CSV text is invalid/empty
        cfg.mode = "parametric";
      }
    }

    const diagnostics = evaluateDiagnostics({
      ...cfg,
      payoffRR: effectivePayoffRR,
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
    parseNumberLoose,
    parseTradeStatement,
    parseRMultiplesCsv,
    generateSyntheticCsvPreset,
    generateTradingViewSampleCsv,
    generateMt5SampleCsv,
    encodeConfigToHash,
    decodeConfigFromHash,
    formatShareSummary,
    evaluateDiagnostics,
    simulateDeterministicStage,
    runSimulation
  };
});
