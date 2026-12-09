(function () {
  "use strict";

  const Engine = window.EvalOSEngine;
  if (!Engine) {
    throw new Error("EvalOSEngine failed to load.");
  }

  const LIVE_URL = "https://kaloyan052.github.io/evalos/";

  const state = {
    presetId: "ftmo_1step_100k",
    mode: "parametric",
    meanEdge: 0.08,
    winRatePct: 43.2,
    payoffRR: 1.5,
    tradesPerYear: 250,
    numPaths: 2000,
    blockLength: 5,
    seed: 20261209,
    oneRiskUsd: null,
    csvText: Engine.generateSyntheticCsvPreset("trend", 240, 20261209),
    lastResult: null,
    debounceTimer: null,
    toastTimer: null
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  const els = {
    presetBtns: Array.from(document.querySelectorAll(".preset-btn")),
    modeTabs: Array.from(document.querySelectorAll(".mode-tab")),
    csvSampleBtns: Array.from(document.querySelectorAll("[data-csv-sample]")),
    warningRail: $("warningRail"),
    activePresetName: $("activePresetName"),
    headerFeePer1k: $("headerFeePer1k"),
    btnCopyShareLink: $("btnCopyShareLink"),
    btnCopySummary: $("btnCopySummary"),
    btnResample: $("btnResample"),
    btnResetPreset: $("btnResetPreset"),
    toastNotice: $("toastNotice"),

    // Firm rules
    ruleAccountSize: $("ruleAccountSize"),
    ruleDdType: $("ruleDdType"),
    ruleStep1Target: $("ruleStep1Target"),
    ruleStep2Target: $("ruleStep2Target"),
    ruleDailyLoss: $("ruleDailyLoss"),
    ruleMaxDd: $("ruleMaxDd"),
    ruleBestDayCap: $("ruleBestDayCap"),
    ruleProfitSplit: $("ruleProfitSplit"),
    ruleFeeAmount: $("ruleFeeAmount"),
    ruleBillingCombo: $("ruleBillingCombo"),
    rulePayoutTarget: $("rulePayoutTarget"),
    ruleFxRate: $("ruleFxRate"),

    // Asymmetric sizing
    sliderEvalRisk: $("sliderEvalRisk"),
    sliderFundedPre: $("sliderFundedPre"),
    sliderFundedPost: $("sliderFundedPost"),
    sliderMaxTradesDay: $("sliderMaxTradesDay"),
    valEvalRisk: $("valEvalRisk"),
    valFundedPre: $("valFundedPre"),
    valFundedPost: $("valFundedPost"),
    valMaxTradesDay: $("valMaxTradesDay"),
    sizingSummaryMeta: $("sizingSummaryMeta"),

    // Strategy edge / Universal Statement Importer
    parametricControls: $("parametricControls"),
    csvControls: $("csvControls"),
    statementDropzone: $("statementDropzone"),
    statementFileInput: $("statementFileInput"),
    statementFileName: $("statementFileName"),
    inputOneRiskUsd: $("inputOneRiskUsd"),
    btnClearOneRisk: $("btnClearOneRisk"),
    oneRiskHint: $("oneRiskHint"),
    parsedSummaryCard: $("parsedSummaryCard"),
    parsedBadgeRow: $("parsedBadgeRow"),
    parsedFormatBadge: $("parsedFormatBadge"),
    parsedMetaChip: $("parsedMetaChip"),
    sliderMeanEdge: $("sliderMeanEdge"),
    sliderWinRate: $("sliderWinRate"),
    sliderPayoffRR: $("sliderPayoffRR"),
    sliderTradesYear: $("sliderTradesYear"),
    sliderTradesYearCsv: $("sliderTradesYearCsv"),
    valMeanEdge: $("valMeanEdge"),
    valWinRate: $("valWinRate"),
    valPayoffRR: $("valPayoffRR"),
    valTradesYear: $("valTradesYear"),
    valTradesYearCsv: $("valTradesYearCsv"),
    csvTextarea: $("csvTextarea"),
    csvStatsReadout: $("csvStatsReadout"),

    // MC settings
    sliderNumPaths: $("sliderNumPaths"),
    sliderBlockLength: $("sliderBlockLength"),
    valNumPaths: $("valNumPaths"),
    valBlockLength: $("valBlockLength"),
    simRuntimeMeta: $("simRuntimeMeta"),

    // KPIs
    kpiEvalPass: $("kpiEvalPass"),
    kpiEvalPassSub: $("kpiEvalPassSub"),
    kpiFirstPayout: $("kpiFirstPayout"),
    kpiFirstPayoutSub: $("kpiFirstPayoutSub"),
    kpiNetEv: $("kpiNetEv"),
    kpiNetEvSub: $("kpiNetEvSub"),
    kpiFeeEff: $("kpiFeeEff"),
    kpiFeeEffSub: $("kpiFeeEffSub"),

    // Visuals
    fanCanvas: $("fanCanvas"),
    fanTooltip: $("fanTooltip"),
    histCanvas: $("histCanvas"),
    histTooltip: $("histTooltip"),
    ddRealityPills: $("ddRealityPills"),
    funnelContainer: $("funnelContainer"),
    evCanvas: $("evCanvas"),
    evTooltip: $("evTooltip"),
    comparisonTableBody: $("comparisonTableBody")
  };

  function fmtEur(val, showSign) {
    const rounded = Math.round(val);
    const abs = Math.abs(rounded).toLocaleString("en-US");
    if (rounded < 0) return "-EUR " + abs;
    if (showSign && rounded > 0) return "+EUR " + abs;
    return "EUR " + abs;
  }

  function showToast(message) {
    els.toastNotice.textContent = message;
    els.toastNotice.classList.remove("hidden");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      els.toastNotice.classList.add("hidden");
    }, 2600);
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } finally {
      document.body.removeChild(ta);
    }
    return Promise.resolve();
  }

  function setMode(mode) {
    state.mode = mode === "csv" ? "csv" : "parametric";
    els.modeTabs.forEach((t) => t.classList.toggle("active", t.dataset.mode === state.mode));
    els.parametricControls.classList.toggle("hidden", state.mode !== "parametric");
    els.csvControls.classList.toggle("hidden", state.mode !== "csv");
  }

  function applyDecodedConfig(cfg) {
    if (!cfg) return;
    applyPreset(cfg.presetId);

    els.ruleAccountSize.value = cfg.accountSize;
    els.ruleDdType.value = cfg.ddType;
    els.ruleStep1Target.value = cfg.step1TargetPct;
    els.ruleStep2Target.value = cfg.step2TargetPct;
    els.ruleDailyLoss.value = cfg.dailyLossPct;
    els.ruleMaxDd.value = cfg.maxDdPct;
    els.ruleBestDayCap.value = cfg.bestDayCapPct;
    els.ruleProfitSplit.value = cfg.profitSplitPct;
    els.ruleFeeAmount.value = cfg.feeAmount;
    els.ruleBillingCombo.value = cfg.feeCurrency + "_" + cfg.billingType;
    els.rulePayoutTarget.value = cfg.payoutTargetPct;
    els.ruleFxRate.value = cfg.fxUsdPerEur;

    els.sliderEvalRisk.value = cfg.evalRiskPct;
    els.sliderFundedPre.value = cfg.fundedRiskPrePct;
    els.sliderFundedPost.value = cfg.fundedRiskPostPct;
    els.sliderMaxTradesDay.value = cfg.maxTradesPerDay;

    state.meanEdge = cfg.meanEdge;
    state.winRatePct = cfg.winRatePct;
    state.payoffRR = cfg.payoffRR;
    els.sliderMeanEdge.value = Math.max(-0.15, Math.min(0.4, cfg.meanEdge)).toFixed(3);
    els.sliderWinRate.value = cfg.winRatePct.toFixed(1);
    els.sliderPayoffRR.value = cfg.payoffRR.toFixed(2);
    els.sliderTradesYear.value = cfg.tradesPerYear;
    els.sliderTradesYearCsv.value = cfg.tradesPerYear;

    els.sliderNumPaths.value = cfg.numPaths;
    els.sliderBlockLength.value = cfg.blockLength;
    state.seed = cfg.seed;

    state.oneRiskUsd = cfg.oneRiskUsd || null;
    els.inputOneRiskUsd.value = cfg.oneRiskUsd ? String(cfg.oneRiskUsd) : "";

    setMode(cfg.mode);
    syncReadouts();
  }

  function readUploadedStatementFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      const buf = reader.result;
      let text = "";
      if (buf instanceof ArrayBuffer) {
        const bytes = new Uint8Array(buf);
        let encoding = "utf-8";
        if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
          encoding = "utf-16le";
        } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
          encoding = "utf-16be";
        }
        try {
          text = new TextDecoder(encoding).decode(bytes);
        } catch (_err) {
          text = new TextDecoder("utf-8").decode(bytes);
        }
      } else {
        text = String(buf || "");
      }

      els.csvTextarea.value = text;
      els.statementFileName.textContent = "Loaded: " + file.name + " (client-side only)";
      setMode("csv");
      runAndRender();
      showToast("Parsed " + file.name + " locally");
    };
    reader.readAsArrayBuffer(file);
  }

  function applyPreset(presetId) {
    const p = Engine.FIRM_PRESETS[presetId];
    if (!p) return;
    state.presetId = presetId;
    els.activePresetName.textContent = p.name;

    els.presetBtns.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.preset === presetId);
    });

    els.ruleAccountSize.value = p.accountSize;
    els.ruleDdType.value = p.ddType;
    els.ruleStep1Target.value = p.step1TargetPct;
    els.ruleStep2Target.value = p.step2TargetPct;
    els.ruleDailyLoss.value = p.dailyLossPct;
    els.ruleMaxDd.value = p.maxDdPct;
    els.ruleBestDayCap.value = p.bestDayCapPct;
    els.ruleProfitSplit.value = p.profitSplitPct;
    els.ruleFeeAmount.value = p.feeAmount;
    els.ruleBillingCombo.value = p.feeCurrency + "_" + p.billingType;
    els.rulePayoutTarget.value = p.payoutTargetPct;
    if (!els.ruleFxRate.value) els.ruleFxRate.value = "1.08";

    els.sliderEvalRisk.value = p.defaultEvalRiskPct;
    els.sliderFundedPre.value = p.defaultFundedPrePct;
    els.sliderFundedPost.value = p.defaultFundedPostPct;
    els.sliderMaxTradesDay.value = p.defaultMaxTradesPerDay;

    syncReadouts();
  }

  function syncEdgeFromWinOrRR() {
    const p = Number(els.sliderWinRate.value) / 100;
    const rr = Number(els.sliderPayoffRR.value);
    const edge = p * rr - (1 - p);
    const clampedEdge = Math.max(-0.15, Math.min(0.4, edge));
    state.winRatePct = p * 100;
    state.payoffRR = rr;
    state.meanEdge = edge;
    els.sliderMeanEdge.value = clampedEdge.toFixed(3);
  }

  function syncWinRateFromEdge() {
    const edge = Number(els.sliderMeanEdge.value);
    let rr = Number(els.sliderPayoffRR.value);
    if (edge >= rr - 0.05) {
      rr = Math.min(4.0, edge + 0.35);
      els.sliderPayoffRR.value = rr.toFixed(2);
    }
    const p = Math.max(0.05, Math.min(0.95, (edge + 1) / (rr + 1)));
    state.meanEdge = edge;
    state.payoffRR = rr;
    state.winRatePct = p * 100;
    els.sliderWinRate.value = state.winRatePct.toFixed(1);
  }

  function syncReadouts() {
    const evalR = Number(els.sliderEvalRisk.value);
    const preR = Number(els.sliderFundedPre.value);
    const postR = Number(els.sliderFundedPost.value);
    const maxTd = Number(els.sliderMaxTradesDay.value);

    els.valEvalRisk.textContent = evalR.toFixed(2) + "%";
    els.valFundedPre.textContent = preR.toFixed(2) + "%";
    els.valFundedPost.textContent = postR.toFixed(2) + "%";
    els.valMaxTradesDay.textContent = String(maxTd);
    els.sizingSummaryMeta.textContent =
      evalR.toFixed(2) + "% / " + preR.toFixed(2) + "% / " + postR.toFixed(2) + "%";

    const edge = state.meanEdge;
    els.valMeanEdge.textContent = (edge >= 0 ? "+" : "") + edge.toFixed(3) + "R";
    els.valWinRate.textContent = Number(els.sliderWinRate.value).toFixed(1) + "%";
    els.valPayoffRR.textContent = Number(els.sliderPayoffRR.value).toFixed(2) + "R";

    const tpy = Number(els.sliderTradesYear.value);
    els.valTradesYear.textContent = String(tpy);
    els.valTradesYearCsv.textContent = String(els.sliderTradesYearCsv.value);

    els.valNumPaths.textContent = Number(els.sliderNumPaths.value).toLocaleString("en-US");
    const blk = Number(els.sliderBlockLength.value);
    els.valBlockLength.textContent = blk + (blk === 1 ? " trade" : " trades");
  }

  function gatherConfig() {
    const billingParts = (els.ruleBillingCombo.value || "EUR_ONE_TIME").split("_");
    const feeCurrency = billingParts[0] === "USD" ? "USD" : "EUR";
    const billingType = billingParts.slice(1).join("_") === "MONTHLY_SUB" ? "MONTHLY_SUB" : "ONE_TIME";

    const tpy =
      state.mode === "csv"
        ? Number(els.sliderTradesYearCsv.value)
        : Number(els.sliderTradesYear.value);

    const rawOneRisk = els.inputOneRiskUsd.value.trim();
    const oneRiskUsd = rawOneRisk !== "" && Number(rawOneRisk) > 0 ? Number(rawOneRisk) : null;

    return {
      presetId: state.presetId,
      accountSize: Number(els.ruleAccountSize.value),
      ddType: els.ruleDdType.value,
      step1TargetPct: Number(els.ruleStep1Target.value),
      step2TargetPct: Number(els.ruleStep2Target.value),
      dailyLossPct: Number(els.ruleDailyLoss.value),
      maxDdPct: Number(els.ruleMaxDd.value),
      bestDayCapPct: Number(els.ruleBestDayCap.value),
      profitSplitPct: Number(els.ruleProfitSplit.value),
      feeAmount: Number(els.ruleFeeAmount.value),
      feeCurrency,
      billingType,
      payoutTargetPct: Number(els.rulePayoutTarget.value),
      fxUsdPerEur: Number(els.ruleFxRate.value),

      evalRiskPct: Number(els.sliderEvalRisk.value),
      fundedRiskPrePct: Number(els.sliderFundedPre.value),
      fundedRiskPostPct: Number(els.sliderFundedPost.value),
      maxTradesPerDay: Number(els.sliderMaxTradesDay.value),

      mode: state.mode,
      meanEdge: state.meanEdge,
      winRatePct: Number(els.sliderWinRate.value),
      payoffRR: Number(els.sliderPayoffRR.value),
      tradesPerYear: tpy,
      numPaths: Number(els.sliderNumPaths.value),
      blockLength: Number(els.sliderBlockLength.value),
      seed: state.seed,
      oneRiskUsd,
      csvText: els.csvTextarea.value
    };
  }

  function renderWarnings(diagnostics) {
    const rail = els.warningRail;
    rail.innerHTML = "";
    diagnostics.warnings.forEach((w) => {
      const div = document.createElement("div");
      div.className = "warning-banner " + w.level;
      const t = document.createElement("span");
      t.className = "warning-title";
      t.textContent = w.title;
      const m = document.createElement("span");
      m.className = "warning-msg";
      m.textContent = w.message;
      div.appendChild(t);
      div.appendChild(m);
      rail.appendChild(div);
    });
  }

  function renderCsvStats(res) {
    if (state.mode !== "csv") return;
    const rawOneRisk = els.inputOneRiskUsd.value.trim();
    const oneRiskUsd = rawOneRisk !== "" && Number(rawOneRisk) > 0 ? Number(rawOneRisk) : null;
    const parsed = Engine.parseTradeStatement(els.csvTextarea.value, {
      riskPctForBaseline: res.config.evalRiskPct,
      oneRiskUsd
    });

    let badgeCls = "format-badge mono";
    if (!parsed.valid) {
      badgeCls += " err";
      els.parsedFormatBadge.className = badgeCls;
      els.parsedFormatBadge.textContent = parsed.formatLabel || "Parse Error";
      els.parsedMetaChip.textContent = parsed.count + " trades";
      els.oneRiskHint.textContent = "Auto (median loss)";
      els.csvStatsReadout.textContent = parsed.error + " (Falling back to parametric until valid.)";
      return;
    }

    if (parsed.format === "tradingview_csv") badgeCls += " tv";
    else if (parsed.format === "mt5_csv" || parsed.format === "mt5_html") badgeCls += " mt5";
    else badgeCls += " raw";

    els.parsedFormatBadge.className = badgeCls;
    els.parsedFormatBadge.textContent = parsed.formatLabel;

    let metaText = parsed.count + " trades";
    if (parsed.skippedRows > 0) {
      if (parsed.format === "tradingview_csv") {
        metaText += " · " + parsed.skippedRows + " entry rows deduped";
      } else if (parsed.format === "mt5_csv" || parsed.format === "mt5_html") {
        metaText += " · " + parsed.skippedRows + " non-close rows skipped";
      }
    }
    els.parsedMetaChip.textContent = metaText;

    let riskLabel = "1R Native";
    if (parsed.usedOneRiskUsd !== null) {
      const usedStr = "$" + Math.round(parsed.usedOneRiskUsd).toLocaleString("en-US");
      const infStr = "$" + Math.round(parsed.inferredOneRiskUsd).toLocaleString("en-US");
      riskLabel = "1R " + usedStr + (parsed.oneRiskSource === "user" ? " (manual)" : " (inferred)");
      els.oneRiskHint.textContent =
        parsed.oneRiskSource === "user"
          ? "Manual " + usedStr + " · inferred " + infStr
          : "Inferred " + infStr + " median loss";
    } else {
      els.oneRiskHint.textContent = "Native R-multiples";
    }

    els.csvStatsReadout.textContent =
      riskLabel +
      " | Mean " + (parsed.meanR >= 0 ? "+" : "") + parsed.meanR.toFixed(3) + "R" +
      " | WR " + parsed.winRatePct.toFixed(1) + "%" +
      " | Payoff " + parsed.payoffRatio.toFixed(2) + "R" +
      " | Raw DD " + parsed.singlePathMaxDDPct.toFixed(1) + "%";
  }

  function renderKpis(res) {
    const f = res.funnel;
    const c = res.campaign24m;
    const d = res.diagnostics;

    els.kpiEvalPass.textContent = f.step2PassPct.toFixed(1) + "%";
    els.kpiEvalPass.className =
      "kpi-value mono " + (f.step2PassPct >= 30 ? "positive" : f.step2PassPct < 15 ? "negative" : "");
    els.kpiEvalPassSub.textContent =
      res.config.step2TargetPct > 0
        ? "S1 " + f.step1PassPct.toFixed(1) + "% · Med pass " + Math.round(f.medianDaysToPass) + "d"
        : "1-Step · Med pass " + (f.medianDaysToPass > 0 ? Math.round(f.medianDaysToPass) + "d" : "—");

    els.kpiFirstPayout.textContent = f.firstPayoutPct.toFixed(1) + "%";
    els.kpiFirstPayout.className =
      "kpi-value mono " + (f.firstPayoutPct >= 20 ? "positive" : f.firstPayoutPct < 10 ? "negative" : "");
    const attText = Number.isFinite(f.expectedAttemptsToFirstPayout)
      ? f.expectedAttemptsToFirstPayout.toFixed(2) + " attempts / 1st payout"
      : "No payout paths";
    els.kpiFirstPayoutSub.textContent = attText;

    const netEv = c.asymmetric.netEvEur;
    const deltaEv = c.evAdvantageEur;
    els.kpiNetEv.textContent = fmtEur(netEv, true);
    els.kpiNetEv.className = "kpi-value mono " + (netEv > 0 ? "positive" : "negative");
    els.kpiNetEvSub.textContent =
      "vs Sym Slow: " + fmtEur(deltaEv, true) + " · P(>0) " + c.asymmetric.probPositivePct.toFixed(0) + "%";

    const curr = res.config.feeCurrency === "USD" ? "$" : "EUR ";
    const suffix = res.config.billingType === "MONTHLY_SUB" ? "/mo" : "";
    const badgeStr = curr + d.feePer1kMaxDd.toFixed(2) + suffix;
    els.headerFeePer1k.textContent = badgeStr;
    els.kpiFeeEff.textContent = badgeStr;
    const expFeeToPayout = Number.isFinite(f.expectedAttemptsToFirstPayout)
      ? fmtEur(f.expectedAttemptsToFirstPayout * d.feeEur, false)
      : "—";
    els.kpiFeeEffSub.textContent =
      "Max DD $" + Math.round(d.maxDdDollars).toLocaleString("en-US") + " · Exp fee " + expFeeToPayout;
  }

  function renderFunnel(res) {
    const f = res.funnel;
    const rows = [
      { label: "Attempt Start", pct: 100 },
      { label: "Step 1 Passed", pct: f.step1PassPct }
    ];
    if (res.config.step2TargetPct > 0) {
      rows.push({ label: "Step 2 Passed", pct: f.step2PassPct });
    }
    rows.push({ label: "1st Payout Reached", pct: f.firstPayoutPct });
    rows.push({ label: "2nd+ Payouts", pct: f.secondPayoutPct });

    els.funnelContainer.innerHTML = "";
    rows.forEach((r) => {
      const rowEl = document.createElement("div");
      rowEl.className = "funnel-row";

      const lbl = document.createElement("span");
      lbl.className = "funnel-label";
      lbl.textContent = r.label;

      const track = document.createElement("div");
      track.className = "funnel-track";
      const fill = document.createElement("div");
      fill.className = "funnel-fill";
      fill.style.width = Math.max(0, Math.min(100, r.pct)).toFixed(1) + "%";
      track.appendChild(fill);

      const val = document.createElement("span");
      val.className = "funnel-val mono";
      val.textContent = r.pct.toFixed(1) + "%";

      rowEl.appendChild(lbl);
      rowEl.appendChild(track);
      rowEl.appendChild(val);
      els.funnelContainer.appendChild(rowEl);
    });
  }

  function renderComparisonTable(res) {
    const a = res.campaign24m.asymmetric;
    const s = res.campaign24m.symmetricSlow;
    const rows = [
      { name: a.label, data: a },
      { name: s.label, data: s }
    ];
    els.comparisonTableBody.innerHTML = "";
    rows.forEach((r) => {
      const tr = document.createElement("tr");
      const netCls = r.data.netEvEur >= 0 ? "pos" : "neg";
      tr.innerHTML =
        "<td>" + r.name + "</td>" +
        '<td class="' + netCls + '">' + fmtEur(r.data.netEvEur, true) + "</td>" +
        "<td>" + r.data.probPositivePct.toFixed(1) + "%</td>" +
        "<td>" + fmtEur(r.data.meanFeesEur, false) + "</td>" +
        "<td>" + fmtEur(r.data.meanPayoutsEur, false) + "</td>";
      els.comparisonTableBody.appendChild(tr);
    });
  }

  // Canvas Setup Helper
  function prepCanvas(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(140, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function drawFanChart(res, hoverX) {
    const { ctx, w, h } = prepCanvas(els.fanCanvas);
    const pad = { top: 18, right: 56, bottom: 26, left: 46 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;

    const fan = res.fanChart;
    const target = fan.targetPct;
    const maxDd = fan.maxDdPct;
    const yMin = -maxDd * 1.12;
    const yMax = Math.max(target * 1.15, target + 2);

    const xScale = (step) => pad.left + (step / fan.maxSteps) * pw;
    const yScale = (val) => pad.top + ((yMax - val) / (yMax - yMin)) * ph;

    // Grid & Y labels
    ctx.strokeStyle = "#1B222C";
    ctx.lineWidth = 1;
    ctx.font = "11px Consolas, monospace";
    ctx.fillStyle = "#707D8C";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    const ticks = [-maxDd, -maxDd * 0.5, 0, target * 0.5, target];
    ticks.forEach((tk) => {
      const y = yScale(tk);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + pw, y);
      ctx.stroke();
      ctx.fillText((tk > 0 ? "+" : "") + tk.toFixed(1) + "%", pad.left - 6, y);
    });

    // Zero baseline
    ctx.strokeStyle = "#2C3747";
    ctx.beginPath();
    ctx.moveTo(pad.left, yScale(0));
    ctx.lineTo(pad.left + pw, yScale(0));
    ctx.stroke();

    // Draw individual paths (breached -> open -> passing for crisp layering)
    const order = ["OPEN", "FAIL", "PASS"];
    order.forEach((kind) => {
      if (kind === "PASS") ctx.strokeStyle = "rgba(16, 185, 129, 0.30)";
      else if (kind === "FAIL") ctx.strokeStyle = "rgba(239, 68, 68, 0.24)";
      else ctx.strokeStyle = "rgba(112, 125, 140, 0.22)";
      ctx.lineWidth = 1.1;

      for (let i = 0; i < fan.paths.length; i++) {
        const p = fan.paths[i];
        if (p.outcome !== kind) continue;
        ctx.beginPath();
        for (let s = 0; s < p.pts.length; s++) {
          const x = xScale(s);
          const y = yScale(Math.max(yMin, Math.min(yMax, p.pts[s])));
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    });

    // Median equity trajectory across fan sample (carrying terminal state forward)
    const medianPts = [];
    for (let s = 0; s <= fan.maxSteps; s++) {
      const vals = [];
      for (let i = 0; i < fan.paths.length; i++) {
        const pts = fan.paths[i].pts;
        vals.push(s < pts.length ? pts[s] : pts[pts.length - 1]);
      }
      vals.sort((a, b) => a - b);
      medianPts.push(vals.length ? vals[Math.floor(vals.length / 2)] : 0);
    }

    ctx.strokeStyle = "#E7EDF4";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let s = 0; s < medianPts.length; s++) {
      const x = xScale(s);
      const y = yScale(Math.max(yMin, Math.min(yMax, medianPts[s])));
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Target & Drawdown Rails
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "#10B981";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(pad.left, yScale(target));
    ctx.lineTo(pad.left + pw, yScale(target));
    ctx.stroke();

    ctx.strokeStyle = "#EF4444";
    ctx.beginPath();
    ctx.moveTo(pad.left, yScale(-maxDd));
    ctx.lineTo(pad.left + pw, yScale(-maxDd));
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = "left";
    ctx.fillStyle = "#10B981";
    ctx.fillText("+" + target.toFixed(1) + "%", pad.left + pw + 5, yScale(target));
    ctx.fillStyle = "#EF4444";
    ctx.fillText("-" + maxDd.toFixed(1) + "%", pad.left + pw + 5, yScale(-maxDd));

    // X axis labels
    ctx.fillStyle = "#707D8C";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
      const step = Math.round(f * fan.maxSteps);
      ctx.fillText("T" + step, xScale(step), pad.top + ph + 7);
    });

    // Hover crosshair
    if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + pw) {
      const step = Math.max(0, Math.min(fan.maxSteps, Math.round(((hoverX - pad.left) / pw) * fan.maxSteps)));
      const cx = xScale(step);
      ctx.strokeStyle = "rgba(231, 237, 244, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, pad.top);
      ctx.lineTo(cx, pad.top + ph);
      ctx.stroke();

      const medVal = medianPts[step] || 0;
      els.fanTooltip.textContent =
        "Trade #" + step + " | Median: " + (medVal >= 0 ? "+" : "") + medVal.toFixed(2) + "%";
      els.fanTooltip.classList.remove("hidden");
      els.fanTooltip.style.left = Math.min(w - 175, Math.max(8, cx + 8)) + "px";
      els.fanTooltip.style.top = "10px";
    } else {
      els.fanTooltip.classList.add("hidden");
    }
  }

  function drawHistogram(res, hoverX) {
    const { ctx, w, h } = prepCanvas(els.histCanvas);
    const pad = { top: 28, right: 16, bottom: 26, left: 42 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;

    const dd = res.drawdownReality;
    const bins = dd.histBins;
    const maxCount = Math.max(1, ...bins);
    const barW = pw / bins.length;
    const maxDdLimit = res.config.maxDdPct;

    // Pills header
    els.ddRealityPills.innerHTML =
      '<span class="dd-pill hist">Single: ' + dd.singlePathDD.toFixed(1) + "%</span>" +
      '<span class="dd-pill p50">p50: ' + dd.p50.toFixed(1) + "%</span>" +
      '<span class="dd-pill p95">p95: ' + dd.p95.toFixed(1) + "%</span>";

    // Horizontal grid
    ctx.strokeStyle = "#1B222C";
    ctx.lineWidth = 1;
    ctx.font = "10.5px Consolas, monospace";
    ctx.fillStyle = "#707D8C";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    [0, 0.5, 1].forEach((frac) => {
      const y = pad.top + ph * (1 - frac);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + pw, y);
      ctx.stroke();
      const pctOfPaths = ((frac * maxCount) / res.config.numPaths) * 100;
      ctx.fillText(pctOfPaths.toFixed(0) + "%", pad.left - 5, y);
    });

    // Bars
    for (let i = 0; i < bins.length; i++) {
      const binMid = (i + 0.5) * dd.binWidth;
      const barH = (bins[i] / maxCount) * ph;
      const x = pad.left + i * barW + 1;
      const y = pad.top + ph - barH;
      ctx.fillStyle = binMid >= maxDdLimit ? "rgba(239, 68, 68, 0.65)" : "rgba(16, 185, 129, 0.55)";
      ctx.fillRect(x, y, Math.max(1, barW - 2), barH);
    }

    const xVal = (val) => pad.left + Math.min(1, Math.max(0, val / dd.histMax)) * pw;

    // Vertical reference lines
    const markers = [
      { val: dd.singlePathDD, color: "#60A5FA", label: "Single", dash: false },
      { val: dd.p50, color: "#F59E0B", label: "p50", dash: false },
      { val: dd.p95, color: "#EF4444", label: "p95", dash: false },
      { val: maxDdLimit, color: "#EF4444", label: "Limit", dash: true }
    ];

    markers.forEach((m, idx) => {
      const x = xVal(m.val);
      ctx.save();
      if (m.dash) ctx.setLineDash([4, 3]);
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + ph);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = m.color;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const yOffset = idx % 2 === 0 ? pad.top - 12 : pad.top - 2;
      ctx.fillText(m.label + " " + m.val.toFixed(1) + "%", Math.max(pad.left + 28, Math.min(w - 30, x)), yOffset);
    });

    // X ticks
    ctx.fillStyle = "#707D8C";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
      const v = f * dd.histMax;
      ctx.fillText(v.toFixed(0) + "%", pad.left + f * pw, pad.top + ph + 7);
    });

    // Hover bar tooltip
    if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + pw) {
      const idx = Math.min(bins.length - 1, Math.max(0, Math.floor((hoverX - pad.left) / barW)));
      const lo = idx * dd.binWidth;
      const hi = (idx + 1) * dd.binWidth;
      const cnt = bins[idx];
      const pct = (cnt / res.config.numPaths) * 100;
      els.histTooltip.textContent =
        "DD " + lo.toFixed(1) + "-" + hi.toFixed(1) + "% | " + cnt + " paths (" + pct.toFixed(1) + "%)";
      els.histTooltip.classList.remove("hidden");
      els.histTooltip.style.left = Math.min(w - 190, Math.max(8, hoverX + 8)) + "px";
      els.histTooltip.style.top = "34px";
    } else {
      els.histTooltip.classList.add("hidden");
    }
  }

  function drawEvChart(res, hoverX) {
    const { ctx, w, h } = prepCanvas(els.evCanvas);
    const pad = { top: 14, right: 14, bottom: 24, left: 58 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;

    const asym = res.campaign24m.asymmetric.monthlyCurve;
    const sym = res.campaign24m.symmetricSlow.monthlyCurve;
    const allVals = [0, ...asym, ...sym];
    let yMin = Math.min(...allVals);
    let yMax = Math.max(...allVals);
    if (Math.abs(yMax - yMin) < 100) {
      yMax += 500;
      yMin -= 500;
    } else {
      const span = yMax - yMin;
      yMax += span * 0.1;
      yMin -= span * 0.1;
    }

    const xScale = (m) => pad.left + (m / 24) * pw;
    const yScale = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * ph;

    // Grid & Y labels
    ctx.strokeStyle = "#1B222C";
    ctx.lineWidth = 1;
    ctx.font = "10.5px Consolas, monospace";
    ctx.fillStyle = "#707D8C";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    [yMin, (yMin + yMax) / 2, yMax].forEach((v) => {
      const y = yScale(v);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + pw, y);
      ctx.stroke();
      const kStr = Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + "k" : Math.round(v).toString();
      ctx.fillText("€" + kStr, pad.left - 6, y);
    });

    // Zero line if inside range
    if (yMin < 0 && yMax > 0) {
      ctx.strokeStyle = "#334155";
      ctx.beginPath();
      ctx.moveTo(pad.left, yScale(0));
      ctx.lineTo(pad.left + pw, yScale(0));
      ctx.stroke();
    }

    // Symmetric curve (dashed amber)
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "#F59E0B";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(xScale(0), yScale(-res.diagnostics.feeEur));
    for (let m = 0; m < 24; m++) {
      ctx.lineTo(xScale(m + 1), yScale(sym[m]));
    }
    ctx.stroke();
    ctx.restore();

    // Asymmetric curve (solid emerald)
    ctx.strokeStyle = "#10B981";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(xScale(0), yScale(-res.diagnostics.feeEur));
    for (let m = 0; m < 24; m++) {
      ctx.lineTo(xScale(m + 1), yScale(asym[m]));
    }
    ctx.stroke();

    // X ticks
    ctx.fillStyle = "#707D8C";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    [0, 6, 12, 18, 24].forEach((m) => {
      ctx.fillText("M" + m, xScale(m), pad.top + ph + 6);
    });

    if (hoverX !== null && hoverX >= pad.left && hoverX <= pad.left + pw) {
      const m = Math.max(1, Math.min(24, Math.round(((hoverX - pad.left) / pw) * 24)));
      const cx = xScale(m);
      ctx.strokeStyle = "rgba(231, 237, 244, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, pad.top);
      ctx.lineTo(cx, pad.top + ph);
      ctx.stroke();

      const aVal = asym[m - 1];
      const sVal = sym[m - 1];
      els.evTooltip.textContent =
        "M" + m + " | Asym: " + fmtEur(aVal, true) + " | Sym: " + fmtEur(sVal, true);
      els.evTooltip.classList.remove("hidden");
      els.evTooltip.style.left = Math.min(w - 230, Math.max(8, cx - 80)) + "px";
      els.evTooltip.style.top = "8px";
    } else {
      els.evTooltip.classList.add("hidden");
    }
  }

  function renderAll(res) {
    renderWarnings(res.diagnostics);
    renderCsvStats(res);
    renderKpis(res);
    renderFunnel(res);
    renderComparisonTable(res);
    drawFanChart(res, null);
    drawHistogram(res, null);
    drawEvChart(res, null);
  }

  function runAndRender() {
    const t0 = performance.now();
    const cfg = gatherConfig();
    const res = Engine.runSimulation(cfg);
    const dt = performance.now() - t0;
    state.lastResult = res;
    els.simRuntimeMeta.textContent =
      cfg.numPaths.toLocaleString("en-US") + " paths · " + dt.toFixed(0) + " ms";
    renderAll(res);
  }

  function scheduleRun() {
    syncReadouts();
    if (state.debounceTimer) clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(runAndRender, 28);
  }

  function wireEvents() {
    els.presetBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        applyPreset(btn.dataset.preset);
        runAndRender();
      });
    });

    els.btnResetPreset.addEventListener("click", () => {
      applyPreset(state.presetId);
      runAndRender();
    });

    els.btnResample.addEventListener("click", () => {
      state.seed = (state.seed + 7919) >>> 0;
      runAndRender();
    });

    els.btnCopyShareLink.addEventListener("click", () => {
      const cfg = gatherConfig();
      const shareState = { ...cfg };
      // Never embed private statement rows in URL; encode effective statistical edge cleanly
      if (shareState.mode === "csv" && state.lastResult && state.lastResult.csvParsed && state.lastResult.csvParsed.valid) {
        const p = state.lastResult.csvParsed;
        shareState.mode = "parametric";
        shareState.meanEdge = p.meanR;
        shareState.winRatePct = p.winRatePct;
        shareState.payoffRR = p.payoffRatio > 0 ? p.payoffRatio : shareState.payoffRR;
      }
      const hash = Engine.encodeConfigToHash(shareState);
      const isWeb = window.location.protocol === "http:" || window.location.protocol === "https:";
      const shareUrl = isWeb
        ? window.location.origin + window.location.pathname + hash
        : LIVE_URL + hash;
      if (isWeb && window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState(null, "", hash);
      }
      copyToClipboard(shareUrl).then(() => {
        showToast("Share link copied to clipboard");
      });
    });

    els.btnCopySummary.addEventListener("click", () => {
      if (!state.lastResult) return;
      const summary = Engine.formatShareSummary(
        state.lastResult,
        els.activePresetName.textContent,
        LIVE_URL
      );
      copyToClipboard(summary).then(() => {
        showToast("X / Reddit summary copied");
      });
    });

    // Firm rules inputs
    [
      els.ruleAccountSize,
      els.ruleDdType,
      els.ruleStep1Target,
      els.ruleStep2Target,
      els.ruleDailyLoss,
      els.ruleMaxDd,
      els.ruleBestDayCap,
      els.ruleProfitSplit,
      els.ruleFeeAmount,
      els.ruleBillingCombo,
      els.rulePayoutTarget,
      els.ruleFxRate
    ].forEach((input) => {
      input.addEventListener("change", scheduleRun);
      input.addEventListener("input", scheduleRun);
    });

    // Asymmetric & MC sliders
    [
      els.sliderEvalRisk,
      els.sliderFundedPre,
      els.sliderFundedPost,
      els.sliderMaxTradesDay,
      els.sliderTradesYear,
      els.sliderTradesYearCsv,
      els.sliderNumPaths,
      els.sliderBlockLength
    ].forEach((sl) => {
      sl.addEventListener("input", scheduleRun);
    });

    // Bidirectional parametric edge sync
    els.sliderMeanEdge.addEventListener("input", () => {
      syncWinRateFromEdge();
      scheduleRun();
    });
    els.sliderWinRate.addEventListener("input", () => {
      syncEdgeFromWinOrRR();
      scheduleRun();
    });
    els.sliderPayoffRR.addEventListener("input", () => {
      syncEdgeFromWinOrRR();
      scheduleRun();
    });

    // Mode tabs
    els.modeTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        setMode(tab.dataset.mode);
        runAndRender();
      });
    });

    // Drag-and-drop & file picker for Universal Statement Importer
    els.statementDropzone.addEventListener("click", () => {
      els.statementFileInput.click();
    });
    els.statementDropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        els.statementFileInput.click();
      }
    });
    els.statementFileInput.addEventListener("change", (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) readUploadedStatementFile(f);
      e.target.value = "";
    });
    ["dragenter", "dragover"].forEach((ev) => {
      els.statementDropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.statementDropzone.classList.add("drag-over");
      });
    });
    ["dragleave", "drop"].forEach((ev) => {
      els.statementDropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.statementDropzone.classList.remove("drag-over");
      });
    });
    els.statementDropzone.addEventListener("drop", (e) => {
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) readUploadedStatementFile(f);
    });

    // 1R Risk ($) manual override & Auto reset
    els.inputOneRiskUsd.addEventListener("input", scheduleRun);
    els.inputOneRiskUsd.addEventListener("change", scheduleRun);
    els.btnClearOneRisk.addEventListener("click", () => {
      els.inputOneRiskUsd.value = "";
      state.oneRiskUsd = null;
      runAndRender();
    });

    // CSV textarea & sample presets
    els.csvTextarea.value = state.csvText;
    els.csvTextarea.addEventListener("input", scheduleRun);
    els.csvSampleBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const sampleKind = btn.dataset.csvSample;
        const count = sampleKind === "tv_csv" || sampleKind === "mt5_csv" ? 160 : 240;
        els.csvTextarea.value = Engine.generateSyntheticCsvPreset(
          sampleKind,
          count,
          sampleKind === "mt5_csv" ? 20261210 : 20261209
        );
        els.inputOneRiskUsd.value = "";
        state.oneRiskUsd = null;
        if (sampleKind === "tv_csv") {
          els.statementFileName.textContent = "Demo loaded: TradingView List of Trades CSV (160 trades)";
        } else if (sampleKind === "mt5_csv") {
          els.statementFileName.textContent = "Demo loaded: MetaTrader 5 Deal History CSV (160 trades)";
        } else {
          els.statementFileName.textContent = "Drop TradingView CSV, MT5 CSV/HTML, or R-CSV — or click to browse";
        }
        setMode("csv");
        runAndRender();
      });
    });

    // Live hashchange support for pasted permalink configs
    window.addEventListener("hashchange", () => {
      const decoded = Engine.decodeConfigFromHash(window.location.hash);
      if (decoded) {
        applyDecodedConfig(decoded);
        runAndRender();
        showToast("Loaded configuration from share link");
      }
    });

    // Canvas hover interactivity
    function bindHover(canvas, drawFn) {
      canvas.addEventListener("mousemove", (e) => {
        if (!state.lastResult) return;
        const rect = canvas.getBoundingClientRect();
        drawFn(state.lastResult, e.clientX - rect.left);
      });
      canvas.addEventListener("mouseleave", () => {
        if (!state.lastResult) return;
        drawFn(state.lastResult, null);
      });
    }

    bindHover(els.fanCanvas, drawFanChart);
    bindHover(els.histCanvas, drawHistogram);
    bindHover(els.evCanvas, drawEvChart);

    window.addEventListener("resize", () => {
      if (state.lastResult) renderAll(state.lastResult);
    });
  }

  // Init (hydrate from #cfg= permalink if present)
  const initialHashConfig = Engine.decodeConfigFromHash(window.location.hash);
  if (initialHashConfig) {
    applyDecodedConfig(initialHashConfig);
  } else {
    applyPreset("ftmo_1step_100k");
    syncEdgeFromWinOrRR();
    syncReadouts();
  }
  wireEvents();
  runAndRender();
})();
