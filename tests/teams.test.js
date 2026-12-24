const assert = require('node:assert/strict');
const { test } = require('node:test');
const teams = require('../js/teams');

const input = {
  title: 'Sample team decision',
  claim: 'The sample release ships.',
  resolveBy: '2030-06-30',
  members: 'Alex, Sam, Jordan',
};

function fixture(fields = {}) {
  const store = teams.parseTeamStore(null);
  const id = teams.createDecision(store, { ...input, ...fields });
  return { store, id, summary: () => teams.managerSummary(store).decisions[0] };
}

function submitAll(store, id) {
  teams.submitForecast(store, id, { member: 'Alex', probability: 78, note: 'Sample private note not for export.' });
  teams.submitForecast(store, id, { member: 'Sam', probability: 12 });
  teams.submitForecast(store, id, { member: 'Jordan', probability: 60 });
}

test('seals all numbers and private notes until the roster is complete, then shows only sorted probabilities', () => {
  const { store, id, summary } = fixture();
  assert.equal(summary().forecast, null);
  teams.submitForecast(store, id, { member: 'Alex', probability: 78, note: 'Sample private note.' });
  teams.submitForecast(store, id, { member: 'Jordan', probability: 60 });
  assert.deepEqual(summary().roster, [
    { label: 'Alex', submitted: true }, { label: 'Sam', submitted: false }, { label: 'Jordan', submitted: true },
  ]);
  assert.equal(summary().submittedCount, 2);
  assert.equal(summary().forecast, null);
  assert(!JSON.stringify(summary()).includes('Sample private note.'));
  assert.throws(() => teams.submitForecast(store, id, { member: 'Alex', probability: 100 }), /already submitted/);
  assert.throws(() => teams.submitForecast(store, id, { member: 'Outside roster', probability: 100 }), /roster/);
  assert.throws(() => teams.resolveDecision(store, id, { outcome: 'yes', note: 'Sample review' }), /every roster member/);
  teams.submitForecast(store, id, { member: 'Sam', probability: 12 });
  assert.deepEqual(summary().forecast, { mean: 50, median: 60, min: 12, max: 78, probabilities: [12, 60, 78] });
  assert.deepEqual(store.decisions[0].privateNotes, ['Sample private note.']);
  assert(!JSON.stringify(summary()).includes('Sample private note.'));
  assert.deepEqual(teams.managerSummary(teams.parseTeamStore(JSON.stringify(store))), teams.managerSummary(store));
});

test('validates team fields and probabilities including binary endpoints', () => {
  const empty = teams.parseTeamStore(null);
  assert.deepEqual(teams.managerSummary(empty), { schemaVersion: 1, decisions: [] });
  assert.throws(() => teams.parseTeamStore('{"schemaVersion":1,"decisions":[{}]}'), /invalid format/);
  assert.throws(() => fixture({ members: 'Alex' }), /distinct member labels/);
  assert.throws(() => fixture({ members: 'Alex, alex' }), /distinct member labels/);
  assert.throws(() => fixture({ resolveBy: '2030-02-30' }), /valid resolution date/);
  const { store, id, summary } = fixture({ members: 'Alex, Sam' });
  for (const probability of [-1, 100.5, 101, NaN, '50']) {
    assert.throws(() => teams.submitForecast(store, id, { member: 'Alex', probability }), /whole probability/);
  }
  teams.submitForecast(store, id, { member: 'Alex', probability: 0 });
  teams.submitForecast(store, id, { member: 'Sam', probability: 100 });
  assert.deepEqual(summary().forecast, { mean: 50, median: 50, min: 0, max: 100, probabilities: [0, 100] });
});

test('adds, edits and removes assumptions and records Open, Held and Broke', () => {
  const { store, id, summary } = fixture();
  assert.deepEqual(summary().assumptions, []);
  assert.throws(() => teams.addAssumption(store, id, ' '), /shared assumption/);
  const assumption = teams.addAssumption(store, id, 'Sample vendor delivers the API');
  const obsolete = teams.addAssumption(store, id, 'Sample obsolete assumption');
  assert.deepEqual(summary().assumptions[0], { id: assumption, text: 'Sample vendor delivers the API', status: 'open' });
  assert.throws(() => teams.updateAssumption(store, id, assumption, { text: 'Example', status: 'unknown' }), /valid status/);
  const text = 'Sample vendor delivers the API by Q2';
  teams.updateAssumption(store, id, assumption, { text, status: 'held' });
  assert.deepEqual(summary().assumptions[0], { id: assumption, text, status: 'held' });
  teams.updateAssumption(store, id, assumption, { text, status: 'broke' });
  assert.equal(summary().assumptions[0].status, 'broke');
  teams.removeAssumption(store, id, obsolete);
  assert.equal(summary().assumptions.length, 1);
  assert.throws(() => teams.removeAssumption(store, id, obsolete), /not found/);
});

test('scores the team mean, excludes private notes and named metrics, and leaves ambiguous outcomes unscored', () => {
  const { store, id, summary } = fixture();
  const assumption = teams.addAssumption(store, id, 'Sample dependency ships');
  submitAll(store, id);
  assert.throws(() => teams.resolveDecision(store, id, { outcome: 'yes', note: 'Sample review' }), /Held or Broke/);
  teams.updateAssumption(store, id, assumption, { text: 'Sample dependency ships', status: 'held' });
  assert.throws(() => teams.resolveDecision(store, id, { outcome: 'yes', note: ' ' }), /review note/);
  teams.resolveDecision(store, id, { outcome: 'yes', note: 'Sample shared review' });
  const decision = summary();
  const { resolvedAt, ...metrics } = decision.resolution;
  assert(Number.isFinite(Date.parse(resolvedAt)));
  assert.deepEqual(metrics, {
    outcome: 'yes', note: 'Sample shared review', actualPercent: 100,
    teamBrierScore: 0.25, meanMinusActualPercentagePoints: -50,
  });
  assert.deepEqual(decision.roster, input.members.split(', ').map(label => ({ label, submitted: true })));
  assert(!/individual|privateNotes|ranking|Sample private note/.test(JSON.stringify(decision)));
  assert.throws(() => teams.submitForecast(store, id, { member: 'Alex', probability: 0 }), /already resolved/);
  assert.throws(() => teams.addAssumption(store, id, 'Sample late assumption'), /already resolved/);
  const another = fixture();
  submitAll(another.store, another.id);
  teams.resolveDecision(another.store, another.id, { outcome: 'ambiguous', note: 'Sample unclear outcome.' });
  assert.equal(another.summary().resolution.teamBrierScore, null);
  assert.equal(another.summary().resolution.meanMinusActualPercentagePoints, null);
  const no = fixture();
  submitAll(no.store, no.id);
  teams.resolveDecision(no.store, no.id, { outcome: 'no', note: 'Sample negative outcome.' });
  assert.equal(no.summary().resolution.actualPercent, 0);
  assert.equal(no.summary().resolution.meanMinusActualPercentagePoints, 50);
});
