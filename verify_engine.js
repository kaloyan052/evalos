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

// 7. TradingView CSV parsing (entry+exit row dedup, USD->R conversion, inferred vs manual 1R)
check("TradingView CSV parser deduplicates entry/exit rows and converts USD to R", () => {
  const tvCsv = [
    'Trade #,Type,Date/Time,Signal,Price USD,Contracts,Profit USD,Profit %,Cum. Profit USD',
    '1,Entry Long,2025-01-02 10:00,Long,20000,1,"1,000.00",1.00,"1,000.00"',
    '1,Exit Long,2025-01-02 11:00,TP,20050,1,"1,000.00",1.00,"1,000.00"',
    '2,Entry Short,2025-01-03 10:00,Short,20100,1,-500.00,-0.50,500.00',
    '2,Exit Short,2025-01-03 11:00,SL,20125,1,-500.00,-0.50,500.00',
    '3,Entry Long,2025-01-04 10:00,Long,20150,1,-400.00,-0.40,100.00',
    '3,Exit Long,2025-01-04 11:00,SL,20130,1,-400.00,-0.40,100.00',
    '4,Entry Long,2025-01-05 10:00,Long,20120,1,750.00,0.75,850.00',
    '4,Exit Long,2025-01-05 11:00,TP,20157,1,750.00,0.75,850.00',
    '5,Entry Short,2025-01-06 10:00,Short,20200,1,-600.00,-0.60,250.00',
    '5,Exit Short,2025-01-06 11:00,SL,20230,1,-600.00,-0.60,250.00',
    '6,Entry Long,2025-01-07 10:00,Long,20210,1,900.00,0.90,"1,150.00"',
    '6,Exit Long,2025-01-07 11:00,TP,20255,1,900.00,0.90,"1,150.00"'
  ].join("\n");

  // Median of losses [400, 500, 600] = 500
  const parsedAuto = Engine.parseTradeStatement(tvCsv, { riskPctForBaseline: 1.0 });
  assert.equal(parsedAuto.valid, true);
  assert.equal(parsedAuto.format, "tradingview_csv");
  assert.equal(parsedAuto.formatLabel, "TradingView CSV");
  assert.equal(parsedAuto.count, 6, "Must deduplicate 12 entry+exit rows into 6 closed trades");
  assert.equal(parsedAuto.skippedRows, 6);
  assert.equal(parsedAuto.inferredOneRiskUsd, 500);
  assert.equal(parsedAuto.usedOneRiskUsd, 500);
  assert.equal(parsedAuto.oneRiskSource, "inferred");
  assert.ok(Math.abs(parsedAuto.trades[0] - 2.0) < 1e-9);
  assert.ok(Math.abs(parsedAuto.trades[1] - (-1.0)) < 1e-9);
  assert.ok(Math.abs(parsedAuto.trades[2] - (-0.8)) < 1e-9);
  assert.ok(Math.abs(parsedAuto.trades[3] - 1.5) < 1e-9);
  assert.ok(Math.abs(parsedAuto.trades[4] - (-1.2)) < 1e-9);
  assert.ok(Math.abs(parsedAuto.trades[5] - 1.8) < 1e-9);
  assert.ok(Math.abs(parsedAuto.winRatePct - 50.0) < 1e-9);
  // Avg win = (2 + 1.5 + 1.8)/3 = 1.7666..., Avg loss = (1 + 0.8 + 1.2)/3 = 1.0
  assert.ok(Math.abs(parsedAuto.payoffRatio - (5.3 / 3)) < 1e-6);

  // User-configured 1R Risk ($) = $250 doubles R-multiples
  const parsedManual = Engine.parseTradeStatement(tvCsv, {
    riskPctForBaseline: 1.0,
    oneRiskUsd: 250
  });
  assert.equal(parsedManual.valid, true);
  assert.equal(parsedManual.oneRiskSource, "user");
  assert.equal(parsedManual.usedOneRiskUsd, 250);
  assert.equal(parsedManual.inferredOneRiskUsd, 500);
  assert.ok(Math.abs(parsedManual.trades[0] - 4.0) < 1e-9);
  assert.ok(Math.abs(parsedManual.trades[1] - (-2.0)) < 1e-9);

  // Alternate TradingView header ("Net P&L USD")
  const tvNetPnlCsv = tvCsv.replace("Profit USD", "Net P&L USD");
  const parsedAltTv = Engine.parseTradeStatement(tvNetPnlCsv, { riskPctForBaseline: 1.0 });
  assert.equal(parsedAltTv.valid, true);
  assert.equal(parsedAltTv.format, "tradingview_csv");
  assert.equal(parsedAltTv.count, 6);
  assert.equal(parsedAltTv.inferredOneRiskUsd, 500);

  // Sample generator smoke test
  const tvDemo = Engine.generateTradingViewSampleCsv(160, 20261209);
  const tvDemoParsed = Engine.parseTradeStatement(tvDemo, { riskPctForBaseline: 2.0 });
  assert.equal(tvDemoParsed.valid, true);
  assert.equal(tvDemoParsed.format, "tradingview_csv");
  assert.equal(tvDemoParsed.count, 160);
  assert.equal(tvDemoParsed.skippedRows, 160);
  assert.ok(tvDemoParsed.inferredOneRiskUsd > 350 && tvDemoParsed.inferredOneRiskUsd < 650);
});

// 8. MT5 CSV & HTML parsing (Profit + Commission + Swap, skipping Balance & in rows)
check("MT5 CSV & HTML parser sums Profit+Commission+Swap and skips Balance/entry rows", () => {
  const mt5Csv = [
    "Time,Deal,Symbol,Type,Direction,Volume,Price,Order,Commission,Swap,Profit,Balance,Comment",
    "2025.01.01 00:00:00,1,,balance,,,,,,0.00,100000.00,100000.00,Initial Deposit",
    "2025.01.02 09:00:00,2,EURUSD,buy,in,1.00,1.0800,101,0.00,0.00,0.00,100000.00,",
    "2025.01.02 10:00:00,3,EURUSD,sell,out,1.00,1.0880,101,-10.00,-5.00,815.00,100800.00,[tp]",
    "2025.01.03 09:00:00,4,EURUSD,sell,in,1.00,1.0900,102,0.00,0.00,0.00,100800.00,",
    "2025.01.03 10:00:00,5,EURUSD,buy,out,1.00,1.0940,102,-10.00,0.00,-390.00,100400.00,[sl]",
    "2025.01.04 10:00:00,6,EURUSD,sell,out,1.00,1.0960,103,-8.00,-2.00,-490.00,99900.00,[sl]",
    "2025.01.05 10:00:00,7,EURUSD,buy,out,1.00,1.0840,104,-10.00,0.00,1 010.00,100900.00,[tp]",
    "2025.01.06 10:00:00,8,EURUSD,sell,out,1.00,1.0910,105,-5.00,-5.00,-590.00,100300.00,[sl]",
    "2025.01.07 00:00:00,9,,balance,,,,,,0.00,-2000.00,98300.00,Withdrawal"
  ].join("\n");

  // Net PnLs: +800, -400, -500, +1000, -600 -> median loss = 500
  const parsedCsv = Engine.parseTradeStatement(mt5Csv, { riskPctForBaseline: 1.0 });
  assert.equal(parsedCsv.valid, true);
  assert.equal(parsedCsv.format, "mt5_csv");
  assert.equal(parsedCsv.formatLabel, "MT5 History");
  assert.equal(parsedCsv.count, 5);
  assert.equal(parsedCsv.inferredOneRiskUsd, 500);
  assert.ok(Math.abs(parsedCsv.trades[0] - 1.6) < 1e-9);
  assert.ok(Math.abs(parsedCsv.trades[1] - (-0.8)) < 1e-9);
  assert.ok(Math.abs(parsedCsv.trades[2] - (-1.0)) < 1e-9);
  assert.ok(Math.abs(parsedCsv.trades[3] - 2.0) < 1e-9);
  assert.ok(Math.abs(parsedCsv.trades[4] - (-1.2)) < 1e-9);

  // MT5 HTML report with Positions + Deals (must pick Positions and not double-count, skip balance & totals)
  const mt5Html = [
    "<!DOCTYPE html><html><body><table>",
    '<tr><th colspan="10"><b>Positions</b></th></tr>',
    "<tr><th>Time</th><th>Position</th><th>Symbol</th><th>Type</th><th>Volume</th><th>Price</th><th>Commission</th><th>Swap</th><th>Profit</th></tr>",
    "<tr><td>2025.01.01 00:00</td><td>1</td><td></td><td>balance</td><td></td><td></td><td>0.00</td><td>0.00</td><td>100 000.00</td></tr>",
    "<tr><td>2025.01.02 10:00</td><td>10</td><td>XAUUSD</td><td>buy</td><td>1.00</td><td>2650.0</td><td>-10.00</td><td>-5.00</td><td>815.00</td></tr>",
    "<tr><td>2025.01.03 10:00</td><td>11</td><td>XAUUSD</td><td>sell</td><td>1.00</td><td>2660.0</td><td>-10.00</td><td>0.00</td><td>-390.00</td></tr>",
    "<tr><td>2025.01.04 10:00</td><td>12</td><td>XAUUSD</td><td>buy</td><td>1.00</td><td>2640.0</td><td>-8.00</td><td>-2.00</td><td>-490.00</td></tr>",
    "<tr><td>2025.01.05 10:00</td><td>13</td><td>XAUUSD</td><td>sell</td><td>1.00</td><td>2630.0</td><td>-10.00</td><td>0.00</td><td>1&nbsp;010.00</td></tr>",
    "<tr><td>2025.01.06 10:00</td><td>14</td><td>XAUUSD</td><td>buy</td><td>1.00</td><td>2620.0</td><td>-5.00</td><td>-5.00</td><td>-590.00</td></tr>",
    '<tr><td colspan="8">Total</td><td>300.00</td></tr>',
    '<tr><th colspan="10"><b>Deals</b></th></tr>',
    "<tr><th>Time</th><th>Deal</th><th>Symbol</th><th>Type</th><th>Direction</th><th>Volume</th><th>Commission</th><th>Swap</th><th>Profit</th></tr>",
    "<tr><td>2025.01.02 10:00</td><td>20</td><td>XAUUSD</td><td>sell</td><td>out</td><td>1.00</td><td>-10.00</td><td>-5.00</td><td>815.00</td></tr>",
    "</table></body></html>"
  ].join("\n");

  const parsedHtml = Engine.parseTradeStatement(mt5Html, { riskPctForBaseline: 1.0 });
  assert.equal(parsedHtml.valid, true);
  assert.equal(parsedHtml.format, "mt5_html");
  assert.equal(parsedHtml.formatLabel, "MT5 History");
  assert.equal(parsedHtml.count, 5, "Must parse 5 Positions without double-counting Deals or Balance");
  assert.equal(parsedHtml.inferredOneRiskUsd, 500);
  assert.ok(Math.abs(parsedHtml.trades[3] - 2.0) < 1e-9);

  // Sample generator smoke test
  const mt5Demo = Engine.generateMt5SampleCsv(160, 20261210);
  const mt5DemoParsed = Engine.parseTradeStatement(mt5Demo, { riskPctForBaseline: 2.0 });
  assert.equal(mt5DemoParsed.valid, true);
  assert.equal(mt5DemoParsed.format, "mt5_csv");
  assert.equal(mt5DemoParsed.count, 160);
  assert.ok(mt5DemoParsed.inferredOneRiskUsd > 350 && mt5DemoParsed.inferredOneRiskUsd < 650);
});

// 9. Share-link hash encode/decode round-trip invariance & X/Reddit summary card
check("Share-link #cfg= hash round-trip invariance and X/Reddit summary formatter", () => {
  const inputState = {
    presetId: "brightfunded_2step_100k",
    accountSize: 200000,
    ddType: "EOD_TRAILING",
    step1TargetPct: 9.5,
    step2TargetPct: 4.5,
    dailyLossPct: 4.0,
    maxDdPct: 9.0,
    bestDayCapPct: 40,
    profitSplitPct: 85,
    feeAmount: 899,
    feeCurrency: "USD",
    billingType: "ONE_TIME",
    payoutTargetPct: 4.5,
    fxUsdPerEur: 1.12,
    evalRiskPct: 2.25,
    fundedRiskPrePct: 0.9,
    fundedRiskPostPct: 1.35,
    maxTradesPerDay: 2,
    mode: "parametric",
    meanEdge: 0.115,
    winRatePct: 45.5,
    payoffRR: 1.45,
    tradesPerYear: 320,
    numPaths: 2500,
    blockLength: 7,
    seed: 987654,
    oneRiskUsd: 450
  };

  const hash = Engine.encodeConfigToHash(inputState);
  assert.ok(hash.startsWith("#cfg="), "Encoded hash must start with #cfg=");
  assert.ok(hash.length < 400, "Encoded hash must stay compact");

  const decoded = Engine.decodeConfigFromHash(hash);
  assert.ok(decoded, "Decoded config must not be null");
  assert.equal(decoded.presetId, inputState.presetId);
  assert.equal(decoded.accountSize, inputState.accountSize);
  assert.equal(decoded.ddType, inputState.ddType);
  assert.equal(decoded.step1TargetPct, inputState.step1TargetPct);
  assert.equal(decoded.step2TargetPct, inputState.step2TargetPct);
  assert.equal(decoded.dailyLossPct, inputState.dailyLossPct);
  assert.equal(decoded.maxDdPct, inputState.maxDdPct);
  assert.equal(decoded.bestDayCapPct, inputState.bestDayCapPct);
  assert.equal(decoded.profitSplitPct, inputState.profitSplitPct);
  assert.equal(decoded.feeAmount, inputState.feeAmount);
  assert.equal(decoded.feeCurrency, inputState.feeCurrency);
  assert.equal(decoded.billingType, inputState.billingType);
  assert.equal(decoded.payoutTargetPct, inputState.payoutTargetPct);
  assert.equal(decoded.fxUsdPerEur, inputState.fxUsdPerEur);
  assert.equal(decoded.evalRiskPct, inputState.evalRiskPct);
  assert.equal(decoded.fundedRiskPrePct, inputState.fundedRiskPrePct);
  assert.equal(decoded.fundedRiskPostPct, inputState.fundedRiskPostPct);
  assert.equal(decoded.maxTradesPerDay, inputState.maxTradesPerDay);
  assert.equal(decoded.mode, inputState.mode);
  assert.equal(decoded.meanEdge, inputState.meanEdge);
  assert.equal(decoded.winRatePct, inputState.winRatePct);
  assert.equal(decoded.payoffRR, inputState.payoffRR);
  assert.equal(decoded.tradesPerYear, inputState.tradesPerYear);
  assert.equal(decoded.numPaths, inputState.numPaths);
  assert.equal(decoded.blockLength, inputState.blockLength);
  assert.equal(decoded.seed, inputState.seed);
  assert.equal(decoded.oneRiskUsd, inputState.oneRiskUsd);

  // Second round-trip invariance (encode(decode(hash)) === hash)
  const reEncoded = Engine.encodeConfigToHash(decoded);
  assert.equal(reEncoded, hash, "Re-encoded hash must be byte-identical");

  // Full URL decoding and malformed hash resilience
  const fromFullUrl = Engine.decodeConfigFromHash("https://kaloyan052.github.io/evalos/" + hash);
  assert.equal(fromFullUrl.presetId, inputState.presetId);
  assert.equal(Engine.decodeConfigFromHash(""), null);
  assert.equal(Engine.decodeConfigFromHash("#cfg=%%%invalid%%%"), null);
  assert.equal(Engine.decodeConfigFromHash("#other=123"), null);

  // X / Reddit summary card check
  const simRes = Engine.runSimulation({ ...decoded, numPaths: 500 });
  const card = Engine.formatShareSummary(simRes, "BrightFunded 100K", "https://kaloyan052.github.io/evalos/");
  assert.ok(card.includes("BrightFunded 100K"), "Summary must include firm name");
  assert.ok(card.includes("2.25% Eval"), "Summary must include eval risk");
  assert.ok(card.includes("MC p50") && card.includes("p95"), "Summary must include MC p50/p95 DD");
  assert.ok(card.includes("P(Pass)") && card.includes("P(1st Payout)"), "Summary must include survival probs");
  assert.ok(card.includes("Delta:"), "Summary must include Asym vs Sym EV delta");
  assert.ok(card.includes("https://kaloyan052.github.io/evalos/"), "Summary must include live URL");
});

console.log(`ALL ${passed} ENGINE INVARIANT CHECKS PASSED`);
