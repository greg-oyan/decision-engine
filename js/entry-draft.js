function initEntryDraft() {
  const key = 'dfe_entry_draft';
  const byId = id => document.getElementById(id);
  const view = byId('view-new-entry');
  const controls = Array.from(view.querySelectorAll('input[id], textarea[id], select[id]'));
  const rows = { assumptions: 'Assumption', counterfactuals: 'Failure mode' };
  const status = byId('entryDraftStatus');
  let sample = { quick: false, full: false };
  const defaults = JSON.stringify(snapshot());
  const examples = {
    feature: {
      title: 'Sample: Ship an onboarding feature',
      claim: 'Our team will ship the revised onboarding flow within 30 days.',
      probability: 65, days: 30, category: 'work',
      assumptions: ['The scope stays fixed.', 'Reviewers are available.', 'Testing finishes before release.'],
      counterfactuals: ['Review uncovers a blocker.', 'A dependency misses its delivery date.'],
      stakeholders: 'The team building and reviewing the feature.',
      beneficiary: 'A team proposing a smaller release.',
      evidence: 'A release blocker with no owner or planned fix.',
    },
    contractor: {
      title: 'Sample: Contractor milestone',
      claim: 'The contractor will deliver the first agreed milestone within 45 days without a scope change.',
      probability: 70, days: 45, category: 'work',
      assumptions: ['The milestone is agreed before work starts.', 'Access is granted on time.', 'Reviewers are available.'],
      counterfactuals: ['Access takes longer than planned.', 'The milestone turns out to need more work.'],
      stakeholders: 'The contractor and the person reviewing the work.',
      beneficiary: 'The team proposing a narrower milestone.',
      evidence: 'The contractor flags a dependency the team cannot meet.',
    },
    study: {
      title: 'Sample: Study goal',
      claim: 'I will complete 20 focused study sessions in the next 30 days.',
      probability: 60, days: 30, category: 'other',
      assumptions: ['I can reserve study time.', 'I have the materials I need.', 'I can track completed sessions.'],
      counterfactuals: ['Other commitments displace study time.', 'I cannot access the materials.'],
      stakeholders: 'Me and anyone sharing my schedule.',
      beneficiary: 'Other commitments competing for that time.',
      evidence: 'My calendar can no longer fit enough sessions.',
    },
  };

  function snapshot() {
    return {
      fields: Object.fromEntries(controls.map(control => [control.id, control.value])),
      rows: Object.fromEntries(Object.keys(rows).map(id => [
        id, Array.from(byId(id).querySelectorAll('input'), input => input.value),
      ])),
      full: byId('goDeeper').getAttribute('aria-pressed') === 'true',
      sample,
    };
  }

  function announce(message) {
    if (status.textContent !== message) status.textContent = message;
  }

  function setSample(quick, full) {
    sample = { quick, full };
    byId('entrySampleStatus').textContent = quick || full ? 'Sample loaded — edit to make it yours or save to try the flow' : '';
  }

  function refreshSliders() {
    for (const id of ['quickProbability', 'forecastProbability', 'forecastConfidence', 'baseRateEstimate']) {
      byId(id).dispatchEvent(new Event('input'));
    }
  }

  function writeRows(id, values) {
    const container = byId(id);
    container.replaceChildren();
    const rules = CONSTANTS.validation[id];
    const count = Math.min(rules.maxItems, Math.max(rules.minItems, values.length));
    for (let i = 0; i < count; i++) addDynamicRow(id, rows[id]).value = values[i] || '';
  }

  function save(message, failure = 'Draft not saved — browser storage is unavailable.') {
    const draft = snapshot();
    // Switching forms without typing anything is not a draft.
    const empty = JSON.stringify({ ...draft, full: true }) === defaults;
    try {
      if (empty) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(draft));
      announce(message || (empty ? 'Not saved yet' : 'Draft saved'));
    } catch {
      announce(failure);
    }
  }

  function restore() {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return;
      const draft = JSON.parse(raw);
      if (!draft?.fields || !draft.rows || typeof draft.full !== 'boolean' ||
          !controls.every(({ id }) => typeof draft.fields[id] === 'string') ||
          !Object.keys(rows).every(id => Array.isArray(draft.rows[id]) && draft.rows[id].every(value => typeof value === 'string'))) {
        throw new Error('Invalid entry draft.');
      }
      for (const control of controls) control.value = draft.fields[control.id];
      for (const id of Object.keys(rows)) writeRows(id, draft.rows[id]);
      setFullFormOpen(draft.full, false);
      setSample(draft.sample === true || draft.sample?.quick === true,
        draft.sample === true || draft.sample?.full === true);
      refreshSliders();
      announce('Draft saved');
    } catch {
      announce('Couldn’t restore the draft from this browser.');
    }
  }

  function resetQuick() {
    byId('quickEntryForm').reset();
    byId('quickProbabilityValue').value = '50%';
  }

  function markSaved(mode) {
    if (mode === 'quick') {
      resetQuick();
      setSample(false, sample.full);
    } else {
      clearForm();
      setSample(sample.quick, false);
    }
    save('Saved to journal', 'Saved to journal; couldn’t update the local draft.');
  }

  restore();
  view.addEventListener('input', event => {
    if (event.target.matches('input, textarea, select')) save();
  });
  byId('clearEntryDraft').addEventListener('click', () => {
    resetQuick();
    clearForm();
    setSample(false, false);
    save('Not saved yet', 'Couldn’t clear the saved draft from this browser.');
    byId(byId('goDeeper').getAttribute('aria-pressed') === 'true' ? 'entryTitle' : 'quickClaim').focus();
  });
  for (const button of view.querySelectorAll('[data-entry-sample]')) {
    button.addEventListener('click', () => {
      const example = examples[button.dataset.entrySample];
      const date = new Date();
      date.setDate(date.getDate() + example.days);
      const due = formatInputDate(date);
      const claim = 'Sample: ' + example.claim;
      resetQuick();
      clearForm();
      for (const [id, value] of Object.entries({
        quickClaim: claim, quickProbability: example.probability, quickResolveBy: due,
        entryTitle: example.title, entryClaim: claim, entryCategory: example.category,
        forecastProbability: example.probability, resolveBy: due, stakeholders: example.stakeholders,
        whoBenefitsIfWrong: example.beneficiary, evidenceToChangeMind: example.evidence,
      })) byId(id).value = value;
      writeRows('assumptions', example.assumptions);
      writeRows('counterfactuals', example.counterfactuals);
      refreshSliders();
      setSample(true, true);
      save();
    });
  }
  return { save, markSaved };
}
