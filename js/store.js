/**
 * Decision Friction Engine - Store Module
 * LocalStorage CRUD operations with schema versioning.
 */

/**
 * Generate a unique, sortable ID
 */
function generateId() {
  var hex = Math.floor(Math.random() * 0xffff).toString(16).padStart(4, '0');
  return 'df_' + Date.now() + '_' + hex;
}

/**
 * Initialize or load the store from LocalStorage
 */
function initStore() {
  try {
    var raw = localStorage.getItem(CONSTANTS.storageKey);
    if (raw === null) return getBackup() ? null : resetStore();

    var data = parseStore(raw);
    if (data.schemaVersion < CONSTANTS.schemaVersion) {
      data = migrateSchema(data);
      persistStore(data);
    }
    return data;
  } catch {
    return null;
  }
}

function isProbability(value) {
  return Number.isInteger(value) && value >= 0 && value <= 100;
}

function parseStore(raw) {
  var data = JSON.parse(raw);
  if (!data || ![1, CONSTANTS.schemaVersion].includes(data.schemaVersion) || !Array.isArray(data.entries)) {
    throw new Error('Unsupported decision journal format.');
  }
  var ids = new Set();
  if (!data.entries.every(function(entry) {
    if (!isDecision(entry, data.schemaVersion) || ids.has(entry.id)) return false;
    ids.add(entry.id);
    return true;
  })) throw new Error('Invalid decision journal entries.');
  return data;
}

function isDecision(entry, version) {
  var isText = function(value) { return typeof value === 'string'; };
  var isTime = function(value) { return isText(value) && Number.isFinite(Date.parse(value)); };
  var isList = function(value) { return Array.isArray(value) && value.every(isText); };
  if (!entry || !isText(entry.id) || !/^[\w-]+$/.test(entry.id) ||
      !isText(entry.title) || !isText(entry.claim) ||
      !CONSTANTS.categories.some(function(category) { return category.value === entry.category; }) ||
      !isText(entry.resolveBy) || !/^\d{4,}-\d{2}-\d{2}$/.test(entry.resolveBy) ||
      !isProbability(entry.forecastProbability) ||
      !(isProbability(entry.forecastConfidence) || (version === 2 && entry.entryMode === 'quick' && entry.forecastConfidence === null)) ||
      !isList(entry.assumptions) || !isList(entry.counterfactuals) ||
      !entry.baseRate || !(entry.baseRate.estimate === null || Number.isFinite(entry.baseRate.estimate)) ||
      !isText(entry.baseRate.reasoning) || !entry.incentives ||
      !isText(entry.incentives.stakeholders) || !isText(entry.incentives.whoBenefitsIfWrong) ||
      !isText(entry.evidenceToChangeMind) || !isTime(entry.createdAt) || !isTime(entry.updatedAt) ||
      typeof entry.archived !== 'boolean' || !['open', 'resolved'].includes(entry.status)) return false;

  var resolution = entry.resolution;
  if (entry.status === 'open' ? resolution !== null :
      !resolution || !CONSTANTS.outcomes.some(function(outcome) { return outcome.value === resolution.outcome; }) ||
      !isTime(resolution.resolvedAt) || !isText(resolution.notes) ||
      (['occurred', 'did_not_occur'].includes(resolution.outcome)
        ? !(Number.isFinite(resolution.brierScore) && resolution.brierScore >= 0 && resolution.brierScore <= 1)
        : resolution.brierScore !== null)) return false;

  if (version === 1) return true;
  return ['full', 'quick'].includes(entry.entryMode) &&
    Array.isArray(entry.forecastHistory) && entry.forecastHistory.length > 0 &&
    entry.forecastHistory.every(function(item) {
      return item && isProbability(item.probability) && isTime(item.timestamp) && isText(item.note);
    }) && entry.forecastHistory[entry.forecastHistory.length - 1].probability === entry.forecastProbability;
}

function migrateSchema(data) {
  if (data.schemaVersion !== 1) return data;
  return {
    ...data,
    schemaVersion: CONSTANTS.schemaVersion,
    entries: data.entries.map(function(entry) {
      return {
        ...entry,
        entryMode: 'full',
        forecastHistory: [{ probability: entry.forecastProbability, timestamp: entry.createdAt, note: '' }]
      };
    })
  };
}

/**
 * Write store to LocalStorage
 */
function persistStore(data) {
  var raw = JSON.stringify(data);
  var oldBackup = localStorage.getItem(CONSTANTS.backupKey);
  localStorage.setItem(CONSTANTS.backupKey, raw);
  try {
    localStorage.setItem(CONSTANTS.storageKey, raw);
  } catch (error) {
    if (oldBackup === null) localStorage.removeItem(CONSTANTS.backupKey);
    else localStorage.setItem(CONSTANTS.backupKey, oldBackup);
    throw error;
  }
}

function requireStore() {
  var data = initStore();
  if (!data) throw new Error('Could not open the decision journal.');
  return data;
}

function resetStore() {
  var data = { schemaVersion: CONSTANTS.schemaVersion, entries: [] };
  persistStore(data);
  return data;
}

function getBackup() {
  try {
    return migrateSchema(parseStore(localStorage.getItem(CONSTANTS.backupKey)));
  } catch {
    return null;
  }
}

function restoreBackup() {
  var backup = getBackup();
  if (!backup) return null;
  persistStore(backup);
  return backup;
}

function importDecisions(data) {
  var imported = migrateSchema(data);
  var current = requireStore();
  var ids = new Set(current.entries.map(function(entry) { return entry.id; }));
  var additions = imported.entries.filter(function(entry) { return !ids.has(entry.id); });
  if (additions.length) {
    current.entries = additions.concat(current.entries);
    persistStore(current);
  }
  return { added: additions.length, skipped: imported.entries.length - additions.length };
}

/**
 * Get all entries (returns a copy)
 */
function getAllEntries() {
  var data = requireStore();
  return data.entries;
}

/**
 * Get a single entry by ID
 */
function getEntry(id) {
  var entries = getAllEntries();
  return entries.find(function(e) { return e.id === id; }) || null;
}

/**
 * Save a new entry. Stamps id, timestamps, status, archived flag.
 * Returns the saved entry.
 */
function saveEntry(entry) {
  var data = requireStore();
  var now = new Date().toISOString();

  entry.id = generateId();
  entry.createdAt = now;
  entry.updatedAt = now;
  entry.status = 'open';
  entry.archived = false;
  entry.resolution = null;
  entry.entryMode = entry.entryMode || 'full';
  entry.forecastHistory = [{ probability: entry.forecastProbability, timestamp: now, note: '' }];

  data.entries.unshift(entry);
  persistStore(data);
  return entry;
}

/**
 * Update fields on an existing entry (shallow merge).
 */
function updateEntry(id, updates) {
  var data = requireStore();
  var index = data.entries.findIndex(function(e) { return e.id === id; });
  if (index === -1) return null;

  var entry = data.entries[index];
  for (var key in updates) {
    if (updates.hasOwnProperty(key)) {
      entry[key] = updates[key];
    }
  }
  entry.updatedAt = new Date().toISOString();

  persistStore(data);
  return entry;
}

function updateForecast(id, probability, note) {
  if (!isProbability(probability)) return null;
  var data = requireStore();
  var entry = data.entries.find(function(item) { return item.id === id; });
  if (!entry || entry.status !== 'open' || entry.archived) return null;

  var timestamp = new Date().toISOString();
  entry.forecastProbability = probability;
  entry.updatedAt = timestamp;
  entry.forecastHistory.push({ probability: probability, timestamp: timestamp, note: note || '' });
  persistStore(data);
  return entry;
}

/**
 * Resolve an entry. Computes Brier score for binary outcomes.
 */
function resolveEntry(id, outcome, notes) {
  var data = requireStore();
  var index = data.entries.findIndex(function(e) { return e.id === id; });
  if (index === -1) return null;

  var entry = data.entries[index];
  var brierScore = null;

  if (outcome === 'occurred' || outcome === 'did_not_occur') {
    var actual = outcome === 'occurred' ? 1 : 0;
    var forecast = entry.forecastProbability / 100;
    brierScore = Math.pow(forecast - actual, 2);
  }

  entry.status = 'resolved';
  entry.updatedAt = new Date().toISOString();
  entry.resolution = {
    outcome: outcome,
    notes: notes || '',
    resolvedAt: new Date().toISOString(),
    brierScore: brierScore
  };

  persistStore(data);
  return entry;
}

/**
 * Archive an entry (soft delete)
 */
function archiveEntry(id) {
  return updateEntry(id, { archived: true });
}

/**
 * Unarchive an entry
 */
function unarchiveEntry(id) {
  return updateEntry(id, { archived: false });
}
