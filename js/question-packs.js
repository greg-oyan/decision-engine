(function(root, factory) {
  const files = ['harder-than-they-look.json', 'other-side-enemy.json'];
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./practice'), files.map(file => require('../data/question-packs/' + file)));
  } else {
    root.DecisionQuestionPacks = factory(root.practiceQuestions, null, files);
  }
})(globalThis, function(practiceQuestions, bundled, files) {
  'use strict';

  const approved = 'approved';
  const basics = {
    id: 'calibration-basics',
    title: 'Space and history warm-up',
    description: 'Eight easier questions from NASA and the U.S. National Archives.',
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
        pack.status !== approved ||
        !Array.isArray(pack.questions) || pack.questions.length < 1 || pack.questions.length > 30) return false;
    const ids = new Set();
    return pack.questions.every(question => {
      if (!question || !slug(question.id) || ids.has(question.id) || !text(question.prompt, 600) ||
          typeof question.yes !== 'boolean' || !text(question.explanation, 1000) ||
          !text(question.source, 200) || !validSource(question.url) ||
          (question.date !== undefined && !validDate(question.date))) return false;
      ids.add(question.id);
      return true;
    });
  }

  let packs = [...(bundled || []), basics];

  function listQuestionPacks() {
    return packs;
  }

  // In the browser the larger packs are data files. A pack that cannot load is left out.
  async function loadQuestionPacks() {
    if (bundled) return packs;
    const loaded = await Promise.all(files.map(async file => {
      try {
        const response = await fetch('data/question-packs/' + file);
        const pack = response.ok && await response.json();
        return validateQuestionPack(pack) ? [pack] : [];
      } catch {
        return [];
      }
    }));
    packs = [...loaded.flat(), basics];
    return packs;
  }

  return { listQuestionPacks, loadQuestionPacks, validateQuestionPack };
});
