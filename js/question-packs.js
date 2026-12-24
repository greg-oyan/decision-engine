(function(root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./practice'), require('../data/question-packs/other-side-enemy.json'));
  } else {
    root.DecisionQuestionPacks = factory(root.practiceQuestions);
  }
})(globalThis, function(practiceQuestions, pendingPack) {
  'use strict';

  const approved = 'approved';
  const pending = "proposed / pending Greg's approval";
  const basics = {
    id: 'calibration-basics',
    title: 'Calibration basics',
    description: 'Eight verified questions from NASA and the U.S. National Archives.',
    status: approved,
    questions: practiceQuestions,
  };
  const slug = value => typeof value === 'string' && /^[a-z0-9-]{1,64}$/.test(value);
  const text = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

  function validSource(url) {
    if (!text(url, 500)) return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
    } catch {
      return false;
    }
  }

  function validDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(date + 'T00:00:00Z');
    return !Number.isNaN(+parsed) && parsed.toISOString().slice(0, 10) === date;
  }

  function validateQuestionPack(pack) {
    if (!pack || !slug(pack.id) || !text(pack.title, 160) || !text(pack.description, 500) ||
        ![approved, pending].includes(pack.status) ||
        (pack.id === 'other-side-enemy' && pack.status !== pending) ||
        !Array.isArray(pack.questions) || pack.questions.length < 1 || pack.questions.length > 30) return false;
    const ids = new Set();
    return pack.questions.every(question => {
      if (!question || !slug(question.id) || ids.has(question.id) || !text(question.prompt, 600) ||
          typeof question.yes !== 'boolean' || !text(question.explanation, 1000) ||
          !text(question.source, 200) || !validSource(question.url) || !validDate(question.date)) return false;
      ids.add(question.id);
      return true;
    });
  }

  function listQuestionPacks({ showPending = false } = {}) {
    return showPending && pendingPack ? [basics, pendingPack] : [basics];
  }

  async function loadPendingQuestionPack() {
    if (pendingPack) return pendingPack;
    const response = await fetch('data/question-packs/other-side-enemy.json');
    if (!response.ok) throw new Error('Preview pack unavailable.');
    const pack = await response.json();
    if (!validateQuestionPack(pack) || pack.status !== pending) throw new Error('Invalid preview pack.');
    return pack;
  }

  return { listQuestionPacks, loadPendingQuestionPack, validateQuestionPack };
});
