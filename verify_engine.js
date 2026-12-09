"use strict";

const assert = require("assert/strict");
const Engine = require("./engine.js");

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("PASS:", name);
}

// 1. Preset definitions and Fee per $1K Max DD math
check("All 5 firm presets and Fee/$1K Max DD calculations", () => {
  const expected = {
    ftmo_1step_100k: 39.9,
    ftmo_2step_100k: 54.0,
    brightfunded_2step_100k: 65.625,
    fintokei_pro_100k: 45.0,
    futures_50k_eod: 75.0
  };
  const keys = Object.keys(expected);
  assert.equal(Object.keys(Engine.FIRM_PRESETS).length, 5);
  for (const k of keys) {
    const p = Engine.FIRM_PRESETS[k];
    assert.ok(p, "Missing preset " + k);
    const diag = Engine.evaluateDiagnostics({
      ...p,
      evalRiskPct: p.defaultEvalRiskPct,
      fundedRiskPrePct: p.defaultFundedPrePct,
      fundedRiskPostPct: p.defaultFundedPostPct,
      maxTradesPerDay: p.defaultMaxTradesPerDay,
      payoffRR: 1.5,
      fxUsdPerEur: 1.08,
      effectiveMeanEdge: 0.08
    });
    assert.ok(
      Math.abs(diag.feePer1kMaxDd - expected[k]) < 1e-6,
      `${k}: expected ${expected[k]}, got ${diag.feePer1kMaxDd}`
    );
  }
});

// 2. Zero-edge pass rate sanity & edge monotonicity
check("Zero-edge barrier sanity (~50% symmetric static, <50% trailing+cap) & edge monotonicity", () => {
  const symZero = Engine.runSimulation({
    accountSize: 100000,
    step1TargetPct: 10,
    step2TargetPct: 0,
    dailyLossPct: 0,
    maxDdPct: 10,
    ddType: "STATIC",
    bestDayCapPct: 0,
    feeAmount: 399,
    feeCurrency: "EUR",
    billingType: "ONE_TIME",
    profitSplitPct: 80,
    payoutTargetPct: 5,
    evalRiskPct: 1.0,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.0,
    maxTradesPerDay: 1,
    mode: "parametric",
    meanEdge: 0.0,
    winRatePct: 50.0,
    payoffRR: 1.0,
    tradesPerYear: 400,
    numPaths: 1500,
    blockLength: 5,
    seed: 101
  });
  assert.ok(
    symZero.funnel.step1PassPct >= 44 && symZero.funnel.step1PassPct <= 56,
    `Expected ~50% zero-edge symmetric barrier pass rate, got ${symZero.funnel.step1PassPct.toFixed(2)}%`
  );

  const ftmoNeg = Engine.runSimulation({
    ...Engine.FIRM_PRESETS.ftmo_1step_100k,
    evalRiskPct: 2.0,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.25,
    maxTradesPerDay: 1,
    mode: "parametric",
    meanEdge: -0.25,
    payoffRR: 1.5,
    tradesPerYear: 250,
    numPaths: 800,
    blockLength: 5,
    seed: 202
  });
  const ftmoZero = Engine.runSimulation({
    ...Engine.FIRM_PRESETS.ftmo_1step_100k,
    evalRiskPct: 2.0,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.25,
    maxTradesPerDay: 1,
    mode: "parametric",
    meanEdge: 0.0,
    payoffRR: 1.5,
    tradesPerYear: 250,
    numPaths: 800,
    blockLength: 5,
    seed: 202
  });
  const ftmoPos = Engine.runSimulation({
    ...Engine.FIRM_PRESETS.ftmo_1step_100k,
    evalRiskPct: 2.0,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.25,
    maxTradesPerDay: 1,
    mode: "parametric",
    meanEdge: 0.08,
    payoffRR: 1.5,
    tradesPerYear: 250,
    numPaths: 800,
    blockLength: 5,
    seed: 202
  });

  assert.ok(
    ftmoZero.funnel.step1PassPct < 50,
    `Expected <50% pass on trailing+cap at zero edge, got ${ftmoZero.funnel.step1PassPct.toFixed(2)}%`
  );
  assert.ok(
    ftmoNeg.campaign24m.asymmetric.netEvEur < 0,
    `Expected strictly negative 24m Net EV at -0.25R, got ${ftmoNeg.campaign24m.asymmetric.netEvEur}`
  );
  assert.ok(
    ftmoPos.campaign24m.asymmetric.netEvEur > ftmoZero.campaign24m.asymmetric.netEvEur &&
      ftmoZero.campaign24m.asymmetric.netEvEur > ftmoNeg.campaign24m.asymmetric.netEvEur,
    "Expected strict monotonicity: EV(+0.08R) > EV(0.00R) > EV(-0.25R)"
  );
});

// 3. Risk scaling monotonicity & daily loss cliff
check("Risk scaling monotonicity (drift dominance vs speed + daily-loss warning cliff)", () => {
  const base = {
    accountSize: 100000,
    step1TargetPct: 10,
    step2TargetPct: 0,
    dailyLossPct: 0,
    maxDdPct: 10,
    ddType: "STATIC",
    bestDayCapPct: 0,
    feeAmount: 400,
    feeCurrency: "EUR",
    billingType: "ONE_TIME",
    profitSplitPct: 80,
    payoutTargetPct: 5,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.0,
    maxTradesPerDay: 1,
    mode: "parametric",
    meanEdge: 0.10,
    winRatePct: 44.0,
    payoffRR: 1.5,
    tradesPerYear: 400,
    numPaths: 1200,
    blockLength: 5,
    seed: 303
  };
  const lowRisk = Engine.runSimulation({ ...base, evalRiskPct: 0.5 });
  const highRisk = Engine.runSimulation({ ...base, evalRiskPct: 3.0 });

  assert.ok(
    lowRisk.funnel.step1PassPct > highRisk.funnel.step1PassPct,
    `Expected lower risk (${lowRisk.funnel.step1PassPct.toFixed(1)}%) > higher risk (${highRisk.funnel.step1PassPct.toFixed(1)}%) pass rate under positive drift`
  );
  assert.ok(
    highRisk.funnel.medianTradesToPass < lowRisk.funnel.medianTradesToPass,
    `Expected higher risk (${highRisk.funnel.medianTradesToPass}) faster to pass than lower risk (${lowRisk.funnel.medianTradesToPass})`
  );

  // Daily loss cliff
  const safeDaily = Engine.runSimulation({
    ...Engine.FIRM_PRESETS.ftmo_1step_100k,
    evalRiskPct: 1.25,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.0,
    maxTradesPerDay: 2,
    meanEdge: 0.08,
    winRatePct: 43.2,
    payoffRR: 1.5,
    tradesPerYear: 250,
    numPaths: 800,
    seed: 404
  });
  const breachDaily = Engine.runSimulation({
    ...Engine.FIRM_PRESETS.ftmo_1step_100k,
    evalRiskPct: 1.60,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.0,
    maxTradesPerDay: 2,
    meanEdge: 0.08,
    winRatePct: 43.2,
    payoffRR: 1.5,
    tradesPerYear: 250,
    numPaths: 800,
    seed: 404
  });

  assert.ok(
    !safeDaily.diagnostics.warnings.some((w) => w.code === "DAILY_LIMIT_BREACH_RISK"),
    "Safe sizing should not trigger DAILY_LIMIT_BREACH_RISK"
  );
  assert.ok(
    breachDaily.diagnostics.warnings.some((w) => w.code === "DAILY_LIMIT_BREACH_RISK"),
    "1.60% x 2 = 3.20% >= 3.0% must trigger DAILY_LIMIT_BREACH_RISK"
  );
  assert.ok(
    safeDaily.funnel.step1PassPct > breachDaily.funnel.step1PassPct,
    `Daily limit cliff should drop pass rate (${safeDaily.funnel.step1PassPct.toFixed(1)}% -> ${breachDaily.funnel.step1PassPct.toFixed(1)}%)`
  );
});

// 4. Trailing vs Static drawdown deterministic verification
check("EOD Trailing vs Static drawdown & intraday watermark invariance", () => {
  const seq = [5, -11]; // Day 1: +5%, Day 2: -11% (net -6%)
  const staticRes = Engine.simulateDeterministicStage(seq, {
    riskPct: 1.0,
    targetPct: 10,
    dailyLossPct: 0,
    maxDdPct: 10,
    ddType: "STATIC",
    bestDayCapPct: 0,
    maxTradesPerDay: 1
  });
  const trailRes = Engine.simulateDeterministicStage(seq, {
    riskPct: 1.0,
    targetPct: 10,
    dailyLossPct: 0,
    maxDdPct: 10,
    ddType: "EOD_TRAILING",
    bestDayCapPct: 0,
    maxTradesPerDay: 1
  });

  assert.equal(staticRes.status, "TIMEOUT");
  assert.equal(trailRes.status, "FAIL_DD");
  assert.equal(trailRes.ddFloor, -5);

  // Intraday peak [+4, -4] on Day 1 must NOT raise EOD trailing floor
  const intradaySeq = [4, -4, -3]; // Day 1 ends 0%, Day 2 ends -3% (> -5% floor)
  const intradayTrail = Engine.simulateDeterministicStage(intradaySeq, {
    riskPct: 1.0,
    targetPct: 10,
    dailyLossPct: 0,
    maxDdPct: 5,
    ddType: "EOD_TRAILING",
    bestDayCapPct: 0,
    maxTradesPerDay: 2
  });
  assert.equal(intradayTrail.status, "TIMEOUT");
  assert.equal(intradayTrail.ddFloor, -5);
});

// 5. Best-day consistency cap rule
check("Best-day 50% consistency cap blocks single-day spike pass and allows compliant path", () => {
  const spike = Engine.simulateDeterministicStage([8, 2], {
    riskPct: 1.0,
    targetPct: 10,
    dailyLossPct: 0,
    maxDdPct: 10,
    ddType: "EOD_TRAILING",
    bestDayCapPct: 50,
    maxTradesPerDay: 1
  });
  assert.equal(spike.status, "TIMEOUT");

  const compliant = Engine.simulateDeterministicStage([4, 4, 2], {
    riskPct: 1.0,
    targetPct: 10,
    dailyLossPct: 0,
    maxDdPct: 10,
    ddType: "EOD_TRAILING",
    bestDayCapPct: 50,
    maxTradesPerDay: 1
  });
  assert.equal(compliant.status, "PASS");
});

// 6. Funnel ordering, Drawdown Reality quantiles, CSV mode & all-preset smoke test
check("Funnel monotonicity, DD quantiles, CSV block-bootstrap, and 5-preset smoke test", () => {
  const csvSample = Engine.generateSyntheticCsvPreset("trend", 200, 999);
  const parsed = Engine.parseRMultiplesCsv(csvSample, 1.0);
  assert.equal(parsed.valid, true);
  assert.equal(parsed.count, 200);
  assert.ok(parsed.singlePathMaxDDPct > 0);

  const csvSim = Engine.runSimulation({
    ...Engine.FIRM_PRESETS.ftmo_2step_100k,
    evalRiskPct: 2.0,
    fundedRiskPrePct: 1.0,
    fundedRiskPostPct: 1.25,
    maxTradesPerDay: 2,
    mode: "csv",
    csvText: csvSample,
    tradesPerYear: 250,
    numPaths: 600,
    blockLength: 5,
    seed: 777
  });

  const f = csvSim.funnel;
  assert.ok(f.startPct >= f.step1PassPct);
  assert.ok(f.step1PassPct >= f.step2PassPct);
  assert.ok(f.step2PassPct >= f.firstPayoutPct);
  assert.ok(f.firstPayoutPct >= f.secondPayoutPct);
  assert.ok(f.secondPayoutPct >= 0);

  const dd = csvSim.drawdownReality;
  assert.ok(dd.p99 >= dd.p95 && dd.p95 >= dd.p50 && dd.p50 >= 0);
  const totalBinCount = dd.histBins.reduce((a, b) => a + b, 0);
  assert.equal(totalBinCount, 600);
  assert.equal(csvSim.campaign24m.asymmetric.monthlyCurve.length, 24);
  assert.equal(csvSim.campaign24m.symmetricSlow.monthlyCurve.length, 24);

  // Smoke run every preset
  for (const id of Object.keys(Engine.FIRM_PRESETS)) {
    const p = Engine.FIRM_PRESETS[id];
    const r = Engine.runSimulation({
      ...p,
      evalRiskPct: p.defaultEvalRiskPct,
      fundedRiskPrePct: p.defaultFundedPrePct,
      fundedRiskPostPct: p.defaultFundedPostPct,
      maxTradesPerDay: p.defaultMaxTradesPerDay,
      meanEdge: 0.08,
      winRatePct: 43.2,
      payoffRR: 1.5,
      tradesPerYear: 250,
      numPaths: 500,
      blockLength: 5,
      seed: 1234
    });
    assert.ok(Number.isFinite(r.campaign24m.asymmetric.netEvEur), id + " NaN netEv");
    assert.ok(Number.isFinite(r.campaign24m.symmetricSlow.netEvEur), id + " NaN symEv");
  }
});

console.log(`ALL ${passed} ENGINE INVARIANT CHECKS PASSED`);
