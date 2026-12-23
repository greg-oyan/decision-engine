const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const fixture = require('./fixtures/store-v1.json');

function setup(initial) {
  const records = new Map(Object.entries(initial));
  const store = vm.createContext({
    localStorage: {
      getItem: key => records.has(key) ? records.get(key) : null,
      setItem: (key, value) => records.set(key, value),
      removeItem: key => records.delete(key),
    },
  });
  for (const file of ['constants.js', 'store.js']) {
    vm.runInContext(readFileSync(path.join(__dirname, '../js', file), 'utf8'), store, { filename: file });
  }
  return { records, store };
}

test('v1 migration preserves every stored field and creates an identical automatic backup', () => {
  const { records, store } = setup({ dfEngine: JSON.stringify(fixture) });
  assert.equal(store.initStore().schemaVersion, 2);
  const migrated = JSON.parse(records.get('dfEngine'));
  for (const [i, entry] of migrated.entries.entries()) {
    const { forecastHistory, entryMode, ...legacy } = entry;
    assert.deepEqual(legacy, fixture.entries[i]);
    assert.equal(entryMode, 'full');
    assert.deepEqual(forecastHistory, [{
      probability: legacy.forecastProbability, timestamp: legacy.createdAt, note: '',
    }]);
  }
  assert.equal(records.get('dfEngine_backup'), records.get('dfEngine'));
  assert.equal(store.initStore().schemaVersion, 2);
});

test('a corrupt journal is preserved until explicit restore from a valid backup', () => {
  const original = '{broken';
  const { records, store } = setup({ dfEngine: original, dfEngine_backup: JSON.stringify(fixture) });
  assert.equal(store.initStore(), null);
  assert.equal(records.get('dfEngine'), original);
  assert.equal(store.getBackup().schemaVersion, 2);
  assert.equal(store.restoreBackup().entries.length, 2);
  assert.equal(records.get('dfEngine_backup'), records.get('dfEngine'));
});

test('invalid and unsupported imports fail validation and leave both copies untouched', () => {
  const { records, store } = setup({});
  store.initStore();
  const raw = records.get('dfEngine');
  for (const bad of ['{}', '{"schemaVersion":3,"entries":[]}', '{"schemaVersion":2,"entries":[{}]}']) {
    assert.throws(() => store.parseStore(bad));
  }
  assert.equal(records.get('dfEngine'), raw);
  assert.equal(records.get('dfEngine_backup'), raw);
});
