(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DecisionTeams = factory();
})(globalThis, function() {
  'use strict';

  const schemaVersion = 1;
  const assumptionStatuses = ['open', 'held', 'broke'];
  const outcomes = ['yes', 'no', 'ambiguous'];
  const maxMembers = 50;
  const isText = (value, max) => typeof value === 'string' && value.length <= max;
  const hasText = (value, max) => isText(value, max) && value.trim().length > 0;
  const isProbability = value => Number.isInteger(value) && value >= 0 && value <= 100;
  const newId = () => crypto.getRandomValues(new Uint32Array(4)).join('-');

  function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const parsed = new Date(value + 'T00:00:00Z');
    return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value;
  }

  function validMembers(members) {
    return Array.isArray(members) && members.length >= 2 && members.length <= maxMembers &&
      members.every(label => hasText(label, 80)) && new Set(members.map(label => label.toLowerCase())).size === members.length;
  }

  function validAssumption(item) {
    return item && hasText(item.id, 80) && hasText(item.text, 300) && assumptionStatuses.includes(item.status);
  }

  function validDecision(decision) {
    if (!decision || !hasText(decision.id, 80) || !hasText(decision.title, 200) ||
        !hasText(decision.claim, 500) || !validDate(decision.resolveBy) || !validMembers(decision.members) ||
        !Array.isArray(decision.submitted) || !decision.submitted.every(label => decision.members.includes(label)) ||
        new Set(decision.submitted).size !== decision.submitted.length ||
        !Array.isArray(decision.probabilities) || decision.probabilities.length !== decision.submitted.length ||
        !decision.probabilities.every(isProbability) || !Array.isArray(decision.privateNotes) ||
        decision.privateNotes.length > decision.submitted.length || !decision.privateNotes.every(note => hasText(note, 1000)) ||
        !Array.isArray(decision.assumptions) || !decision.assumptions.every(validAssumption) ||
        new Set(decision.assumptions.map(item => item.id)).size !== decision.assumptions.length) return false;
    const review = decision.resolution;
    return review === null || (review && decision.submitted.length === decision.members.length &&
      decision.assumptions.every(item => item.status !== 'open') && outcomes.includes(review.outcome) &&
      hasText(review.note, 1500) && typeof review.resolvedAt === 'string' && Number.isFinite(Date.parse(review.resolvedAt)));
  }

  function parseTeamStore(raw) {
    if (raw === null) return { schemaVersion, decisions: [] };
    const data = JSON.parse(raw);
    if (!data || data.schemaVersion !== schemaVersion || !Array.isArray(data.decisions) ||
        !data.decisions.every(validDecision) || new Set(data.decisions.map(decision => decision.id)).size !== data.decisions.length) {
      throw new Error('Team data has an invalid format.');
    }
    return data;
  }

  function createDecision(data, input) {
    const title = input.title.trim();
    const claim = input.claim.trim();
    const members = input.members.split(',').map(label => label.trim()).filter(Boolean);
    if (!hasText(title, 200) || !hasText(claim, 500) || !validDate(input.resolveBy)) {
      throw new Error('Enter a title, a measurable claim, and a valid resolution date.');
    }
    if (!validMembers(members)) throw new Error('Enter 2–50 distinct member labels, separated by commas (80 characters per label).');
    const decision = {
      id: newId(), title, claim, resolveBy: input.resolveBy, members, submitted: [], probabilities: [],
      privateNotes: [], assumptions: [], resolution: null,
    };
    data.decisions.push(decision);
    return decision.id;
  }

  function requireOpenDecision(data, id) {
    const decision = data.decisions.find(item => item.id === id);
    if (!decision) throw new Error('Team decision not found.');
    if (decision.resolution) throw new Error('This team decision is already resolved.');
    return decision;
  }

  function submitForecast(data, id, { member, probability, note = '' }) {
    const decision = requireOpenDecision(data, id);
    if (!decision.members.includes(member)) throw new Error('Select a member from the roster.');
    if (decision.submitted.includes(member)) throw new Error('That roster member has already submitted a forecast.');
    if (!isProbability(probability) || !isText(note, 1000)) throw new Error('Enter a whole probability from 0% to 100% and a note of at most 1,000 characters.');
    decision.submitted.push(member);
    decision.submitted.sort();
    decision.probabilities.push(probability);
    decision.probabilities.sort((a, b) => a - b);
    if (note.trim()) {
      decision.privateNotes.push(note.trim());
      decision.privateNotes.sort();
    }
  }

  function addAssumption(data, decisionId, text) {
    const decision = requireOpenDecision(data, decisionId);
    if (!hasText(text, 300)) throw new Error('Enter a shared assumption up to 300 characters.');
    const id = newId();
    decision.assumptions.push({ id, text: text.trim(), status: 'open' });
    return id;
  }

  function updateAssumption(data, decisionId, id, { text, status }) {
    const decision = requireOpenDecision(data, decisionId);
    const assumption = decision.assumptions.find(item => item.id === id);
    if (!assumption) throw new Error('Shared assumption not found.');
    if (!hasText(text, 300) || !assumptionStatuses.includes(status)) throw new Error('Enter assumption text and choose a valid status.');
    assumption.text = text.trim();
    assumption.status = status;
  }

  function removeAssumption(data, decisionId, id) {
    const decision = requireOpenDecision(data, decisionId);
    const index = decision.assumptions.findIndex(item => item.id === id);
    if (index === -1) throw new Error('Shared assumption not found.');
    decision.assumptions.splice(index, 1);
  }

  function groupForecast(decision) {
    if (decision.submitted.length !== decision.members.length) return null;
    const probabilities = [...decision.probabilities].sort((a, b) => a - b);
    const count = probabilities.length;
    const middle = Math.floor(count / 2);
    return {
      mean: probabilities.reduce((total, value) => total + value, 0) / count,
      median: count % 2 ? probabilities[middle] : (probabilities[middle - 1] + probabilities[middle]) / 2,
      min: probabilities[0],
      max: probabilities[count - 1],
      probabilities,
    };
  }

  function resolveDecision(data, id, { outcome, note }) {
    const decision = requireOpenDecision(data, id);
    if (decision.submitted.length !== decision.members.length) throw new Error('Wait until every roster member submits before resolving.');
    if (decision.assumptions.some(item => item.status === 'open')) throw new Error('Mark each shared assumption Held or Broke before resolving.');
    if (!outcomes.includes(outcome) || !hasText(note, 1500)) throw new Error('Choose an actual outcome and write a shared review note.');
    decision.resolution = { outcome, note: note.trim(), resolvedAt: new Date().toISOString() };
  }

  function describeDecision(decision) {
    const { id, title, claim, resolveBy } = decision;
    const forecast = groupForecast(decision);
    let resolution = null;
    if (decision.resolution) {
      const { outcome, note, resolvedAt } = decision.resolution;
      const actualPercent = outcome === 'ambiguous' ? null : outcome === 'yes' ? 100 : 0;
      const gap = actualPercent === null ? null : forecast.mean - actualPercent;
      resolution = {
        outcome, note, resolvedAt, actualPercent,
        teamBrierScore: gap === null ? null : (gap / 100) ** 2,
        meanMinusActualPercentagePoints: gap,
      };
    }
    return {
      id, title, claim, resolveBy, status: resolution ? 'resolved' : 'open',
      submittedCount: decision.submitted.length,
      roster: decision.members.map(label => ({ label, submitted: decision.submitted.includes(label) })),
      forecast,
      assumptions: decision.assumptions.map(({ id, text, status }) => ({ id, text, status })),
      resolution,
    };
  }

  function managerSummary(data) {
    return { schemaVersion, decisions: data.decisions.map(describeDecision) };
  }

  return {
    parseTeamStore, createDecision, submitForecast, addAssumption, updateAssumption, removeAssumption,
    resolveDecision, managerSummary,
  };
});
