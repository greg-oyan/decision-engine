const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const analytics = vm.createContext({});
for (const file of ['constants.js', 'analytics.js']) {
  vm.runInContext(readFileSync(path.join(__dirname, '../js', file), 'utf8'), analytics, { filename: file });
}

test('Brier scores reward correct confident binary forecasts', () => {
  assert.equal(analytics.computeBrierScore(100, 'occurred'), 0);
  assert.equal(analytics.computeBrierScore(100, 'did_not_occur'), 1);
  assert.equal(analytics.computeBrierScore(50, 'occurred'), 0.25);
});

test('summary and bins do not infer calibration from empty or nonbinary outcomes', () => {
  assert.equal(analytics.getSummaryStats([]).avgBrier, null);
  const partial = [{ status: 'resolved', forecastProbability: 80, resolution: { outcome: 'partially', brierScore: null } }];
  const stats = analytics.getSummaryStats(partial);
  assert.equal(stats.resolved, 1);
  assert.equal(stats.binaryResolved, 0);
  assert.equal(stats.avgBrier, null);
  assert.ok(analytics.getCalibrationBins(partial).every(bin => bin.count === 0 && bin.hitRate === null));
});

test('the last calibration bin includes 100% forecasts', () => {
  const entries = [{ status: 'resolved', forecastProbability: 100, resolution: { outcome: 'occurred', brierScore: 0 } }];
  const bin = analytics.getCalibrationBins(entries).at(-1);
  assert.equal(bin.count, 1);
  assert.equal(bin.hitRate, 100);
  assert.equal(bin.avgForecast, 100);
  assert.equal(bin.gap, 0);
});

test('Wilson intervals are wide for small samples and bounded at the extremes', () => {
  assert.equal(analytics.wilsonInterval(0, 0), null);
  const balanced = analytics.wilsonInterval(1, 2);
  assert.equal(Math.round(balanced.low), 9);
  assert.equal(Math.round(balanced.high), 91);
  const allYes = analytics.wilsonInterval(5, 5);
  assert.equal(Math.round(allYes.low), 57);
  assert.equal(Math.round(allYes.high), 100);
  assert.equal(Math.round(analytics.wilsonInterval(0, 5).low), 0);
});

test('Brier standard error uses sample variance and needs at least two scores', () => {
  assert.equal(analytics.brierStandardError([]), null);
  assert.equal(analytics.brierStandardError([0.25]), null);
  assert.equal(analytics.brierStandardError([0.25, 0.25]), 0);
  assert.equal(analytics.brierStandardError([0, 1]), 0.5);
});
