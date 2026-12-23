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
