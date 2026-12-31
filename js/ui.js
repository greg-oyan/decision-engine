/**
 * Decision Friction Engine - UI Module
 * DOM rendering, view routing, event handlers, validation.
 */

var currentView = 'new-entry';
var currentDetailId = null;
var currentTooltipTrigger = null;
var renderTeams;
var entryDraft;

// Debounce helper
function debounce(func, wait) {
  var timeout;
  return function() {
    var args = arguments;
    var context = this;
    clearTimeout(timeout);
    timeout = setTimeout(function() { func.apply(context, args); }, wait);
  };
}

// ============================================
// Tab Switching
// ============================================

function switchTab(tabName) {
  currentView = tabName;
  hideAllTooltips();

  document.querySelectorAll('.tab-btn').forEach(function(btn) {
    var active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  document.querySelectorAll('.view').forEach(function(view) {
    view.classList.toggle('hidden', view.id !== 'view-' + tabName);
  });

  if (tabName === 'entries') {
    hideDetail();
  } else if (tabName === 'analytics') {
    renderAnalytics();
  } else if (tabName === 'practice') {
    renderPractice();
  } else if (tabName === 'teams') {
    renderTeams();
  }
}

// ============================================
// New Entry Form
// ============================================

function initForm() {
  var probSlider = document.getElementById('forecastProbability');
  var probValue = document.getElementById('probValue');
  var probLabel = document.getElementById('probLabel');

  probSlider.addEventListener('input', function() {
    var val = parseInt(probSlider.value, 10);
    probValue.textContent = val + '%';
    probLabel.textContent = getProbabilityLabel(val);
  });

  var confSlider = document.getElementById('forecastConfidence');
  var confValue = document.getElementById('confValue');
  var confLabel = document.getElementById('confLabel');

  confSlider.addEventListener('input', function() {
    var val = parseInt(confSlider.value, 10);
    confValue.textContent = val + '%';
    confLabel.textContent = getConfidenceLabel(val);
  });

  document.getElementById('addAssumption').addEventListener('click', function() {
    var input = addDynamicRow('assumptions', 'Assumption');
    if (input) {
      input.focus();
      entryDraft.save();
    }
  });
  document.getElementById('addCounterfactual').addEventListener('click', function() {
    var input = addDynamicRow('counterfactuals', 'Failure mode');
    if (input) {
      input.focus();
      entryDraft.save();
    }
  });

  // Set min date to today
  var minDate = formatInputDate(new Date());
  document.getElementById('resolveBy').min = minDate;
  document.getElementById('quickResolveBy').min = minDate;

  document.getElementById('saveEntry').addEventListener('click', handleSaveEntry);
  document.getElementById('quickEntryForm').addEventListener('submit', handleQuickSave);
  document.getElementById('quickProbability').addEventListener('input', function(event) {
    document.getElementById('quickProbabilityValue').value = event.target.value + '%';
  });
  document.getElementById('quickClaim').addEventListener('input', function() {
    clearValidationErrors();
  });
  document.getElementById('goDeeper').addEventListener('click', function() { switchEntryMode(true); });
  document.getElementById('quickMode').addEventListener('click', function() { switchEntryMode(false); });
  probSlider.addEventListener('input', renderBaseRateGap);
  document.getElementById('baseRateEstimate').addEventListener('input', renderBaseRateGap);
  setFullFormOpen(true, false);
}

function formatInputDate(date) {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' +
    String(date.getDate()).padStart(2, '0');
}

// One form at a time. The full form is the point of the app, so it is what opens.
function setFullFormOpen(open, focus = true) {
  document.getElementById('goDeeper').setAttribute('aria-pressed', String(open));
  document.getElementById('quickMode').setAttribute('aria-pressed', String(!open));
  document.getElementById('fullEntryForm').classList.toggle('hidden', !open);
  document.getElementById('quickEntryCard').classList.toggle('hidden', open);
  document.getElementById(open ? 'fullEntryForm' : 'quickEntryForm').append(document.getElementById('entryDraftControls'));
  if (focus) document.getElementById(open ? 'entryTitle' : 'quickClaim').focus();
}

function switchEntryMode(open) {
  if ((document.getElementById('goDeeper').getAttribute('aria-pressed') === 'true') === open) return;
  // Carry over what has been typed, without overwriting anything.
  [['quickClaim', 'entryClaim', ''], ['quickResolveBy', 'resolveBy', ''], ['quickProbability', 'forecastProbability', '50']].forEach(function(pair) {
    var from = document.getElementById(pair[open ? 0 : 1]);
    var to = document.getElementById(pair[open ? 1 : 0]);
    if (to.value === pair[2] && from.value !== pair[2]) {
      to.value = from.value;
      to.dispatchEvent(new Event('input'));
    }
  });
  setFullFormOpen(open);
  entryDraft.save();
}

function renderBaseRateGap() {
  var raw = document.getElementById('baseRateEstimate').value;
  var note = document.getElementById('baseRateGap');
  var base = Number(raw);
  var forecast = Number(document.getElementById('forecastProbability').value);
  var gap = Math.abs(forecast - base);
  var show = raw !== '' && isProbability(base) && gap >= 15;
  note.classList.toggle('hidden', !show);
  note.textContent = show ? 'You said ' + forecast + '%. Your own base rate is ' + base + '%. What makes this one ' + gap +
    ' points ' + (forecast > base ? 'more' : 'less') + ' likely than usual? If you can’t say, move the forecast.' : '';
}

function handleQuickSave(event) {
  event.preventDefault();
  var claimInput = document.getElementById('quickClaim');
  var claim = claimInput.value.trim();
  if (!claim) {
    showFieldError('quickClaim', 'Describe the outcome you expect.');
    claimInput.focus();
    return;
  }

  var entry = {
    entryMode: 'quick',
    title: truncate(claim, 80),
    claim: claim,
    category: 'other',
    resolveBy: document.getElementById('quickResolveBy').value,
    forecastProbability: Number(document.getElementById('quickProbability').value),
    forecastConfidence: null,
    assumptions: [],
    counterfactuals: [],
    baseRate: { estimate: null, reasoning: '' },
    incentives: { stakeholders: '', whoBenefitsIfWrong: '' },
    evidenceToChangeMind: ''
  };
  if (!withStorage(function() { return saveEntry(entry); })) return;
  showSavedDecision('quick');
}

function addDynamicRow(containerId, placeholder) {
  var container = document.getElementById(containerId);
  var rows = container.querySelectorAll('.dynamic-row');
  var rules = containerId === 'assumptions' ? CONSTANTS.validation.assumptions : CONSTANTS.validation.counterfactuals;

  if (rows.length >= rules.maxItems) return;

  var row = document.createElement('div');
  row.className = 'dynamic-row';
  row.innerHTML =
    '<input type="text" maxlength="' + rules.itemMaxLength + '">' +
    '<button type="button" class="btn-remove-row">\u00d7</button>';

  row.querySelector('.btn-remove-row').addEventListener('click', function() {
    var next = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    labelRows();
    next.querySelector('input').focus();
    entryDraft.save();
  });

  container.appendChild(row);
  labelRows();
  return row.querySelector('input');

  function labelRows() {
    var currentRows = container.querySelectorAll('.dynamic-row');
    currentRows.forEach(function(currentRow, i) {
      var name = placeholder + ' ' + (i + 1);
      var input = currentRow.querySelector('input');
      var remove = currentRow.querySelector('.btn-remove-row');
      input.placeholder = name;
      input.setAttribute('aria-label', name);
      remove.setAttribute('aria-label', 'Remove ' + name.toLowerCase());
      remove.disabled = currentRows.length <= rules.minItems;
    });
  }
}

function clearForm() {
  document.getElementById('entryTitle').value = '';
  document.getElementById('entryClaim').value = '';
  document.getElementById('entryCategory').value = '';
  document.getElementById('resolveBy').value = '';
  document.getElementById('forecastProbability').value = 50;
  document.getElementById('forecastConfidence').value = 50;

  document.getElementById('probValue').textContent = '50%';
  document.getElementById('probLabel').textContent = getProbabilityLabel(50);
  document.getElementById('confValue').textContent = '50%';
  document.getElementById('confLabel').textContent = getConfidenceLabel(50);

  // Reset assumptions to 3 empty
  var assContainer = document.getElementById('assumptions');
  assContainer.innerHTML = '';
  for (var i = 0; i < 3; i++) addDynamicRow('assumptions', 'Assumption');

  // Reset counterfactuals to 2 empty
  var cfContainer = document.getElementById('counterfactuals');
  cfContainer.innerHTML = '';
  for (var j = 0; j < 2; j++) addDynamicRow('counterfactuals', 'Failure mode');

  document.getElementById('baseRateEstimate').value = '';
  renderBaseRateGap();
  document.getElementById('baseRateReasoning').value = '';
  document.getElementById('stakeholders').value = '';
  document.getElementById('whoBenefitsIfWrong').value = '';
  document.getElementById('evidenceToChangeMind').value = '';

  clearValidationErrors();
}

// ============================================
// Form Validation
// ============================================

function clearValidationErrors() {
  document.querySelectorAll('.field-error').forEach(function(el) { el.textContent = ''; });
  document.querySelectorAll('.input-error').forEach(function(el) {
    el.classList.remove('input-error');
    var input = el.matches('input, textarea, select') ? el : el.querySelector('input');
    if (input) {
      input.removeAttribute('aria-invalid');
      input.removeAttribute('aria-describedby');
    }
  });
}

function showFieldError(fieldId, message) {
  var errorEl = document.getElementById(fieldId + '-error');
  if (errorEl) errorEl.textContent = message;
  var inputEl = document.getElementById(fieldId);
  if (inputEl) {
    inputEl.classList.add('input-error');
    var input = inputEl.matches('input, textarea, select') ? inputEl : inputEl.querySelector('input');
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', errorEl.id);
    }
  }
}

function getDynamicRowValues(containerId) {
  var container = document.getElementById(containerId);
  var inputs = container.querySelectorAll('.dynamic-row input');
  return Array.from(inputs).map(function(input) { return input.value.trim(); }).filter(function(v) { return v.length > 0; });
}

function validateForm() {
  clearValidationErrors();
  var valid = true;

  var title = document.getElementById('entryTitle').value.trim();
  if (!title) { showFieldError('entryTitle', 'Title is required.'); valid = false; }
  else if (title.length > 200) { showFieldError('entryTitle', 'Max 200 characters.'); valid = false; }

  var claim = document.getElementById('entryClaim').value.trim();
  if (!claim) { showFieldError('entryClaim', 'Claim is required.'); valid = false; }
  else if (claim.length > 500) { showFieldError('entryClaim', 'Max 500 characters.'); valid = false; }

  var category = document.getElementById('entryCategory').value;
  if (!category) { showFieldError('entryCategory', 'Select a category.'); valid = false; }

  var resolveBy = document.getElementById('resolveBy').value;
  if (!resolveBy) { showFieldError('resolveBy', 'Resolve date is required.'); valid = false; }

  var assumptions = getDynamicRowValues('assumptions');
  if (assumptions.length < CONSTANTS.validation.assumptions.minItems) {
    showFieldError('assumptions', 'At least ' + CONSTANTS.validation.assumptions.minItems + ' assumptions required (with text).');
    valid = false;
  }

  var counterfactuals = getDynamicRowValues('counterfactuals');
  if (counterfactuals.length < CONSTANTS.validation.counterfactuals.minItems) {
    showFieldError('counterfactuals', 'At least ' + CONSTANTS.validation.counterfactuals.minItems + ' failure modes required (with text).');
    valid = false;
  }

  var stakeholders = document.getElementById('stakeholders').value.trim();
  if (!stakeholders) { showFieldError('stakeholders', 'Required.'); valid = false; }

  var whoBenefits = document.getElementById('whoBenefitsIfWrong').value.trim();
  if (!whoBenefits) { showFieldError('whoBenefitsIfWrong', 'Required.'); valid = false; }

  var evidence = document.getElementById('evidenceToChangeMind').value.trim();
  if (!evidence) { showFieldError('evidenceToChangeMind', 'Required.'); valid = false; }

  if (!valid) {
    document.querySelector('[aria-invalid="true"]').focus();
  }

  return valid;
}

function handleSaveEntry() {
  if (!validateForm()) return;

  var baseEst = document.getElementById('baseRateEstimate').value;

  var entry = {
    title: document.getElementById('entryTitle').value.trim(),
    claim: document.getElementById('entryClaim').value.trim(),
    category: document.getElementById('entryCategory').value,
    resolveBy: document.getElementById('resolveBy').value,
    forecastProbability: parseInt(document.getElementById('forecastProbability').value, 10),
    forecastConfidence: parseInt(document.getElementById('forecastConfidence').value, 10),
    assumptions: getDynamicRowValues('assumptions'),
    counterfactuals: getDynamicRowValues('counterfactuals'),
    baseRate: {
      estimate: baseEst !== '' ? parseInt(baseEst, 10) : null,
      reasoning: document.getElementById('baseRateReasoning').value.trim()
    },
    incentives: {
      stakeholders: document.getElementById('stakeholders').value.trim(),
      whoBenefitsIfWrong: document.getElementById('whoBenefitsIfWrong').value.trim()
    },
    evidenceToChangeMind: document.getElementById('evidenceToChangeMind').value.trim()
  };

  if (!withStorage(function() { return saveEntry(entry); })) return;
  showSavedDecision('full');
}

function showSavedDecision(mode) {
  entryDraft.markSaved(mode);
  showToast('Decision saved.');
  switchTab('entries');
  document.querySelector('.tab-btn[data-tab="entries"]').focus();
}

// ============================================
// Toast Notification
// ============================================

function showToast(message) {
  var existing = document.querySelector('.toast');
  if (existing) existing.remove();

  var toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(function() { toast.classList.add('show'); }, 10);
  setTimeout(function() {
    toast.classList.remove('show');
    setTimeout(function() { toast.remove(); }, 300);
  }, 2500);
}

function showArchiveToast(id) {
  document.querySelector('.toast')?.remove();
  var toast = document.createElement('div');
  toast.className = 'toast show archive-toast';
  var message = document.createElement('p');
  message.setAttribute('role', 'status');
  var undo = document.createElement('button');
  undo.type = 'button';
  undo.className = 'btn btn-secondary';
  undo.textContent = 'Undo';
  var dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'btn btn-secondary';
  dismiss.textContent = 'Dismiss';
  dismiss.setAttribute('aria-label', 'Dismiss archive notification');
  toast.append(message, undo, dismiss);
  document.getElementById('archiveNotice').append(toast);
  message.textContent = 'Decision archived.';
  undo.focus();
  dismiss.addEventListener('click', function() {
    toast.remove();
    focusJournal();
  });
  undo.addEventListener('click', function() {
    var restored = withStorage(function() { return unarchiveEntry(id); });
    if (!restored) return;
    if (currentDetailId === id) renderDetail(restored);
    else if (!currentDetailId) renderEntryList();
    showToast('Decision unarchived.');
    focusJournal(id);
  });
}

function focusJournal(id) {
  if (currentDetailId) {
    document.querySelector('#entryDetailContent h3').focus();
    return;
  }
  var entry = id && document.querySelector('.entry-card[data-id="' + CSS.escape(id) + '"] .entry-card-link');
  (entry || document.getElementById('statusFilter')).focus();
}

function recordDecision() {
  switchTab('new-entry');
  document.getElementById(document.getElementById('fullEntryForm').classList.contains('hidden') ? 'quickClaim' : 'entryTitle').focus();
}

// ============================================
// Entry List View
// ============================================

function renderEntryList() {
  var entries = withStorage(getAllEntries);
  var container = document.getElementById('entryListContent');
  document.getElementById('entriesEmpty').classList.toggle('hidden', !entries || entries.length > 0);
  if (!entries || entries.length === 0) {
    container.replaceChildren();
    return;
  }
  var searchTerm = (document.getElementById('searchInput').value || '').toLowerCase().trim();
  var categoryFilter = document.getElementById('categoryFilter').value;
  var statusFilter = document.getElementById('statusFilter').value;

  var filtered = entries;

  // Status filter
  if (statusFilter === 'open') {
    filtered = filtered.filter(function(e) { return e.status === 'open' && !e.archived; });
  } else if (statusFilter === 'resolved') {
    filtered = filtered.filter(function(e) { return e.status === 'resolved' && !e.archived; });
  } else if (statusFilter === 'archived') {
    filtered = filtered.filter(function(e) { return e.archived; });
  } else {
    // "all" = non-archived
    filtered = filtered.filter(function(e) { return !e.archived; });
  }

  // Category filter
  if (categoryFilter) {
    filtered = filtered.filter(function(e) { return e.category === categoryFilter; });
  }

  // Search
  if (searchTerm) {
    filtered = filtered.filter(function(e) {
      return e.title.toLowerCase().indexOf(searchTerm) !== -1 ||
        e.claim.toLowerCase().indexOf(searchTerm) !== -1;
    });
  }

  if (filtered.length === 0) {
    container.innerHTML = '<p class="empty-state">No decisions match your filters.</p>';
    return;
  }

  var html = '';
  for (var i = 0; i < filtered.length; i++) {
    var entry = filtered[i];
    var catObj = CONSTANTS.categories.find(function(c) { return c.value === entry.category; });
    var categoryLabel = catObj ? catObj.label : entry.category;
    var dueDate = formatDate(entry.resolveBy);
    var isOverdue = entry.status === 'open' && !entry.archived && new Date(entry.resolveBy + 'T23:59:59') < new Date();

    var statusBadge = '';
    if (entry.archived) {
      statusBadge = '<span class="badge badge-archived">Archived</span>';
    } else if (entry.status === 'resolved' && entry.resolution) {
      var outcomeObj = CONSTANTS.outcomes.find(function(o) { return o.value === entry.resolution.outcome; });
      var outcomeLabel = outcomeObj ? outcomeObj.label : '';
      statusBadge = '<span class="badge badge-resolved">' + outcomeLabel;
      if (entry.resolution.brierScore !== null) {
        statusBadge += ' \u00b7 Brier ' + entry.resolution.brierScore.toFixed(2);
      }
      statusBadge += '</span>';
    } else {
      statusBadge = '<span class="badge badge-open">Open</span>';
      if (isOverdue) {
        statusBadge += ' <span class="badge badge-overdue">Overdue</span>';
      }
    }

    html +=
      '<div class="entry-card" data-id="' + entry.id + '">' +
        '<div class="entry-card-header">' +
          '<h3 class="entry-card-title"><button type="button" class="entry-card-link">' + escapeHtml(entry.title) + '</button></h3>' +
          '<div class="entry-card-badges">' + statusBadge + '</div>' +
        '</div>' +
        '<div class="entry-card-meta">' +
          '<span>' + categoryLabel + '</span>' +
          '<span class="meta-sep">\u00b7</span>' +
          '<span>Due ' + dueDate + '</span>' +
          '<span class="meta-sep">\u00b7</span>' +
          '<span>' + entry.forecastProbability + '% forecast</span>' +
        '</div>' +
        '<p class="entry-card-claim">' + escapeHtml(truncate(entry.claim, 120)) + '</p>' +
      '</div>';
  }

  container.innerHTML = html;

  container.querySelectorAll('.entry-card').forEach(function(card) {
    card.addEventListener('click', function() { showDetail(card.dataset.id); });
  });
}

// ============================================
// Detail View
// ============================================

function showDetail(id) {
  currentDetailId = id;
  var entry = withStorage(function() { return getEntry(id); });
  if (!entry) return;

  document.getElementById('entryDetail').classList.remove('hidden');
  document.getElementById('entryListContainer').classList.add('hidden');

  renderDetail(entry);
  document.querySelector('#entryDetailContent h3').focus();
}

function hideDetail() {
  document.getElementById('entryDetail').classList.add('hidden');
  document.getElementById('entryListContainer').classList.remove('hidden');
  document.getElementById('resolveFormContainer').classList.add('hidden');
  document.getElementById('forecastFormContainer').classList.add('hidden');
  currentDetailId = null;

  renderEntryList();
}

function renderDetail(entry) {
  var container = document.getElementById('entryDetailContent');
  var catObj = CONSTANTS.categories.find(function(c) { return c.value === entry.category; });
  var categoryLabel = catObj ? catObj.label : entry.category;
  var isOverdue = entry.status === 'open' && !entry.archived && new Date(entry.resolveBy + 'T23:59:59') < new Date();

  var statusBadge = '';
  if (entry.archived) {
    statusBadge = '<span class="badge badge-archived">Archived</span>';
  } else if (entry.status === 'resolved' && entry.resolution) {
    var outcomeObj = CONSTANTS.outcomes.find(function(o) { return o.value === entry.resolution.outcome; });
    statusBadge = '<span class="badge badge-resolved">' + (outcomeObj ? outcomeObj.label : '') + '</span>';
  } else {
    statusBadge = '<span class="badge badge-open">Open</span>';
    if (isOverdue) statusBadge += ' <span class="badge badge-overdue">Overdue</span>';
  }

  var html =
    '<div class="detail-header">' +
      '<h3 tabindex="-1">' + escapeHtml(entry.title) + '</h3>' +
      '<div>' + statusBadge + '</div>' +
    '</div>' +

    '<div class="detail-section">' +
      '<h4>Claim</h4>' +
      '<p>' + escapeHtml(entry.claim) + '</p>' +
    '</div>' +

    '<div class="detail-meta">' +
      '<div class="detail-meta-item"><span class="detail-meta-label">Category</span><span>' + categoryLabel + '</span></div>' +
      '<div class="detail-meta-item"><span class="detail-meta-label">Resolve by</span><span>' + formatDate(entry.resolveBy) + '</span></div>' +
      '<div class="detail-meta-item"><span class="detail-meta-label">Forecast</span><span>' + entry.forecastProbability + '% \u2014 ' + getProbabilityLabel(entry.forecastProbability) + '</span></div>' +
      (entry.forecastConfidence === null ? '' :
        '<div class="detail-meta-item"><span class="detail-meta-label">Confidence</span><span>' + entry.forecastConfidence + '% \u2014 ' + getConfidenceLabel(entry.forecastConfidence) + '</span></div>') +
    '</div>';

  html += '<section class="detail-section" aria-labelledby="forecastHistoryHeading">' +
    '<h4 id="forecastHistoryHeading">Forecast history</h4><ol class="forecast-history">';
  entry.forecastHistory.slice().reverse().forEach(function(item) {
    html += '<li><strong>' + item.probability + '%</strong> · ' + formatDateTime(item.timestamp) +
      (item.note ? '<p>' + escapeHtml(item.note) + '</p>' : '') + '</li>';
  });
  html += '</ol></section>';

  if (entry.entryMode === 'full') html += renderFullDecision(entry);

  // Resolution
  if (entry.status === 'resolved' && entry.resolution) {
    var rOutcome = CONSTANTS.outcomes.find(function(o) { return o.value === entry.resolution.outcome; });
    html += '<div class="detail-section detail-resolution"><h4>Resolution</h4>';
    html += '<p><strong>Outcome:</strong> ' + (rOutcome ? rOutcome.label : '') + '</p>';
    if (entry.resolution.brierScore !== null) {
      html += '<p><strong>Brier score:</strong> ' + entry.resolution.brierScore.toFixed(4) + '</p>';
    }
    if (entry.resolution.notes) {
      html += '<p><strong>Notes:</strong> ' + escapeHtml(entry.resolution.notes) + '</p>';
    }
    html += '<p class="detail-timestamp">Resolved ' + formatDateTime(entry.resolution.resolvedAt) + '</p>';
    html += '</div>';
  }

  // Timestamps
  html += '<div class="detail-timestamps">';
  html += '<span>Created ' + formatDateTime(entry.createdAt) + '</span>';
  if (entry.updatedAt !== entry.createdAt) {
    html += ' \u00b7 <span>Updated ' + formatDateTime(entry.updatedAt) + '</span>';
  }
  html += '</div>';

  container.innerHTML = html;

  // Action buttons
  var actionsContainer = document.getElementById('entryDetailActions');
  var actionsHtml = '';

  if (entry.status === 'open' && !entry.archived) {
    actionsHtml += '<button id="btnResolve" class="btn btn-primary">Resolve</button>' +
      '<button id="btnUpdateForecast" class="btn btn-secondary" aria-controls="forecastFormContainer" aria-expanded="false">Update forecast</button>';
  }

  if (entry.archived) {
    actionsHtml += '<button id="btnUnarchive" class="btn btn-secondary">Unarchive</button>';
  } else {
    actionsHtml += '<button id="btnArchive" class="btn btn-secondary">Archive</button>';
  }

  actionsContainer.innerHTML = actionsHtml;

  // Wire buttons
  var btnResolve = document.getElementById('btnResolve');
  if (btnResolve) {
    btnResolve.addEventListener('click', function() {
      closeForecastForm();
      showResolveForm(entry);
    });
    document.getElementById('btnUpdateForecast').addEventListener('click', function() { showForecastForm(entry); });
  }

  var btnArchive = document.getElementById('btnArchive');
  if (btnArchive) {
    btnArchive.addEventListener('click', function() {
      if (!withStorage(function() { return archiveEntry(entry.id); })) return;
      hideDetail();
      showArchiveToast(entry.id);
    });
  }

  var btnUnarchive = document.getElementById('btnUnarchive');
  if (btnUnarchive) {
    btnUnarchive.addEventListener('click', function() {
      var restored = withStorage(function() { return unarchiveEntry(entry.id); });
      if (!restored) return;
      showToast('Decision unarchived.');
      renderDetail(restored);
      document.querySelector('#entryDetailContent h3').focus();
    });
  }
}

function renderFullDecision(entry) {
  var html = '';
  // Base rate
  if (entry.baseRate && (entry.baseRate.estimate !== null || entry.baseRate.reasoning)) {
    html += '<div class="detail-section"><h4>Base Rate</h4>';
    if (entry.baseRate.estimate !== null) {
      html += '<p><strong>' + entry.baseRate.estimate + '%</strong>';
      if (entry.baseRate.reasoning) html += ' \u2014 ' + escapeHtml(entry.baseRate.reasoning);
      html += '</p>';
    } else if (entry.baseRate.reasoning) {
      html += '<p>' + escapeHtml(entry.baseRate.reasoning) + '</p>';
    }
    html += '</div>';
  }

  // Assumptions
  html += '<div class="detail-section"><h4>Assumptions</h4><ul>';
  for (var a = 0; a < entry.assumptions.length; a++) {
    html += '<li>' + escapeHtml(entry.assumptions[a]) + '</li>';
  }
  html += '</ul></div>';

  // Counterfactuals
  html += '<div class="detail-section"><h4>Failure Modes</h4><ul>';
  for (var c = 0; c < entry.counterfactuals.length; c++) {
    html += '<li>' + escapeHtml(entry.counterfactuals[c]) + '</li>';
  }
  html += '</ul></div>';

  // Incentives
  html += '<div class="detail-section"><h4>Incentives</h4>';
  html += '<p><strong>Stakeholders:</strong> ' + escapeHtml(entry.incentives.stakeholders) + '</p>';
  html += '<p><strong>Who benefits if I\'m wrong:</strong> ' + escapeHtml(entry.incentives.whoBenefitsIfWrong) + '</p>';
  html += '</div>';

  // Evidence
  html += '<div class="detail-section"><h4>What Would Change My Mind</h4>';
  html += '<p>' + escapeHtml(entry.evidenceToChangeMind) + '</p>';
  html += '</div>';

  return html;
}

function closeForecastForm() {
  document.getElementById('forecastFormContainer').classList.add('hidden');
  var toggle = document.getElementById('btnUpdateForecast');
  if (toggle) toggle.setAttribute('aria-expanded', 'false');
}

function showForecastForm(entry) {
  document.getElementById('resolveFormContainer').classList.add('hidden');
  var container = document.getElementById('forecastFormContainer');
  var toggle = document.getElementById('btnUpdateForecast');
  if (!container.classList.contains('hidden')) {
    closeForecastForm();
    return;
  }
  container.classList.remove('hidden');
  toggle.setAttribute('aria-expanded', 'true');
  var form = document.getElementById('forecastForm');
  form.reset();
  var probability = document.getElementById('updatedProbability');
  probability.value = entry.forecastProbability;
  probability.focus();
  document.getElementById('cancelForecast').onclick = function() {
    closeForecastForm();
    toggle.focus();
  };
  form.onsubmit = function(event) {
    event.preventDefault();
    var note = document.getElementById('forecastNote').value.trim();
    var updated = withStorage(function() { return updateForecast(entry.id, Number(probability.value), note); });
    if (!updated) return;
    closeForecastForm();
    renderDetail(updated);
    document.querySelector('#entryDetailContent h3').focus();
  };
}

// ============================================
// Resolve Flow
// ============================================

function showResolveForm(entry) {
  var resolveContainer = document.getElementById('resolveFormContainer');
  resolveContainer.classList.remove('hidden');

  var html =
    '<div class="card resolve-form">' +
      '<h3>Resolve: ' + escapeHtml(entry.title) + '</h3>' +
      '<p class="resolve-reminder">Your forecast was <strong>' + entry.forecastProbability + '%</strong> (' + getProbabilityLabel(entry.forecastProbability) + ')</p>' +

      '<fieldset class="form-group" aria-describedby="resolveOutcome-error">' +
        '<legend>Outcome</legend>' +
        '<div class="outcome-options">';

  for (var i = 0; i < CONSTANTS.outcomes.length; i++) {
    var oc = CONSTANTS.outcomes[i];
    html +=
      '<label class="outcome-option">' +
        '<input type="radio" name="resolveOutcome" value="' + oc.value + '">' +
        '<span class="outcome-label">' + oc.label + '</span>' +
      '</label>';
  }

  html +=
        '</div>' +
        '<span class="field-error" id="resolveOutcome-error" role="alert"></span>' +
      '</fieldset>' +

      '<div class="form-group">' +
        '<label for="resolveNotes">Notes (optional)</label>' +
        '<textarea id="resolveNotes" rows="3" placeholder="What happened? What did you learn?"></textarea>' +
      '</div>' +

      '<div class="brier-preview hidden" id="brierPreview" role="status"></div>' +

      '<div class="resolve-actions">' +
        '<button id="confirmResolve" class="btn btn-primary">Confirm Resolution</button>' +
        '<button id="cancelResolve" class="btn btn-secondary">Cancel</button>' +
      '</div>' +
    '</div>';

  resolveContainer.innerHTML = html;

  // Live Brier preview
  var radios = resolveContainer.querySelectorAll('input[name="resolveOutcome"]');
  radios[0].focus();
  radios.forEach(function(radio) {
    radio.addEventListener('change', function() {
      document.getElementById('resolveOutcome-error').textContent = '';
      var outcome = radio.value;
      var preview = document.getElementById('brierPreview');

      if (outcome === 'occurred' || outcome === 'did_not_occur') {
        var score = computeBrierScore(entry.forecastProbability, outcome);
        preview.innerHTML = '<strong>Brier score:</strong> ' + score.toFixed(4) +
          ' <span class="brier-hint">(0 = perfect, 1 = maximally wrong)</span>';
        preview.classList.remove('hidden');
      } else {
        preview.innerHTML = '<em>No Brier score for partial/unknown outcomes.</em>';
        preview.classList.remove('hidden');
      }
    });
  });

  // Confirm
  document.getElementById('confirmResolve').addEventListener('click', function() {
    var selected = resolveContainer.querySelector('input[name="resolveOutcome"]:checked');
    if (!selected) {
      document.getElementById('resolveOutcome-error').textContent = 'Select an outcome.';
      radios[0].focus();
      return;
    }

    var notes = document.getElementById('resolveNotes').value.trim();
    var resolved = withStorage(function() { return resolveEntry(entry.id, selected.value, notes); });
    if (!resolved) return;

    resolveContainer.classList.add('hidden');
    showToast('Decision resolved.');
    renderDetail(resolved);
    document.querySelector('#entryDetailContent h3').focus();
  });

  // Cancel
  document.getElementById('cancelResolve').addEventListener('click', function() {
    resolveContainer.classList.add('hidden');
    document.getElementById('btnResolve').focus();
  });
}

// ============================================
// Analytics View
// ============================================

function renderAnalytics() {
  var entries = withStorage(getAllEntries);
  var callout = document.getElementById('earlyCalibration');
  if (!entries) {
    callout.classList.add('hidden');
    return;
  }
  var stats = getSummaryStats(entries);
  var bins = getCalibrationBins(entries);
  var notable = getNotableDecisions(entries);

  // Summary stats
  document.getElementById('statTotal').textContent = stats.total;
  document.getElementById('statResolved').textContent = stats.resolved;
  document.getElementById('statAvgBrier').textContent = stats.avgBrier !== null ? stats.avgBrier.toFixed(2) : '\u2014';
  document.getElementById('statBinaryCount').textContent = stats.binaryResolved;
  document.getElementById('statBrierUncertainty').textContent = stats.brierSE === null
    ? 'Too few to estimate uncertainty'
    : '± ' + stats.brierSE.toFixed(3) + ' standard error';
  var insufficient = stats.binaryResolved < 5;
  callout.classList.toggle('hidden', stats.binaryResolved >= 10);
  var earlyText = document.getElementById('earlyCalibrationText');
  earlyText.classList.toggle('hidden', stats.binaryResolved === 0);
  earlyText.textContent = 'Based on ' + stats.binaryResolved +
    ' resolved binary forecasts. Small samples have wide uncertainty; resolve more forecasts before drawing conclusions.';
  var threshold = document.getElementById('analyticsThreshold');
  threshold.classList.toggle('hidden', !insufficient);
  threshold.textContent = 'Resolve at least 5 binary decisions (Occurred / Did Not Occur) to see the calibration chart. You have ' + stats.binaryResolved + '.';
  var next = document.getElementById('analyticsNext');
  next.classList.toggle('hidden', !insufficient);
  if (insufficient) {
    var pending = entries.find(function(entry) { return entry.status === 'open' && !entry.archived; });
    next.textContent = pending ? 'Resolve a pending decision' : 'Record a decision';
    next.onclick = pending ? function() {
      switchTab('entries');
      showDetail(pending.id);
      document.getElementById('btnResolve')?.click();
    } : recordDecision;
  }

  // Calibration table
  var tableBody = document.getElementById('calibrationTableBody');
  var tableHtml = '';

  for (var i = 0; i < bins.length; i++) {
    var bin = bins[i];
    var gapClass = '';
    if (bin.gap !== null && bin.gap > 5) gapClass = 'gap-over';
    else if (bin.gap !== null && bin.gap < -5) gapClass = 'gap-under';

    tableHtml +=
      '<tr>' +
        '<td>' + bin.label + '</td>' +
        '<td>' + bin.count + '</td>' +
        '<td>' + (bin.avgForecast !== null ? Math.round(bin.avgForecast) + '%' : '\u2014') + '</td>' +
        '<td>' + (bin.hitRate !== null ? Math.round(bin.hitRate) + '%' : '\u2014') + '</td>' +
        '<td class="' + gapClass + '">' + (bin.gap !== null ? (bin.gap > 0 ? '+' : '') + Math.round(bin.gap) + '%' : '\u2014') + '</td>' +
        '<td>' + formatCalibrationInterval(bin.interval) + '</td>' +
      '</tr>';
  }
  tableBody.innerHTML = tableHtml;

  // Chart and notable: require >= 5 binary resolved
  var notableContainer = document.getElementById('notableDecisions');
  document.getElementById('calibrationTableContainer').classList.toggle('hidden', stats.binaryResolved === 0);

  if (insufficient) {
    notableContainer.replaceChildren();
    document.getElementById('calibrationChartContainer').classList.add('hidden');
  } else {
    document.getElementById('calibrationChartContainer').classList.remove('hidden');

    var notableHtml = '';

    if (notable.highestConfidenceWrong) {
      var hw = notable.highestConfidenceWrong;
      notableHtml +=
        '<div class="card notable-card notable-wrong">' +
          '<h4>Highest confidence, wrong</h4>' +
          '<p class="notable-title">' + escapeHtml(hw.title) + '</p>' +
          '<p>' + hw.forecastProbability + '% forecast \u00b7 Did not occur \u00b7 Brier ' + hw.resolution.brierScore.toFixed(2) + '</p>' +
        '</div>';
    }

    if (notable.lowestConfidenceRight) {
      var lr = notable.lowestConfidenceRight;
      notableHtml +=
        '<div class="card notable-card notable-right">' +
          '<h4>Lowest confidence, right</h4>' +
          '<p class="notable-title">' + escapeHtml(lr.title) + '</p>' +
          '<p>' + lr.forecastProbability + '% forecast \u00b7 Occurred \u00b7 Brier ' + lr.resolution.brierScore.toFixed(2) + '</p>' +
        '</div>';
    }

    if (!notableHtml) {
      notableHtml = '<p class="empty-state">Need both right and wrong outcomes to show notable decisions.</p>';
    }

    notableContainer.innerHTML = notableHtml;
    updateCalibrationChart(bins);
  }
}

// ============================================
// Tooltips
// ============================================

function initTooltips() {
  document.addEventListener('click', function(e) {
    if (e.target.classList.contains('tooltip-trigger')) {
      if (e.target === currentTooltipTrigger) hideAllTooltips();
      else showTooltipPopup(e.target);
    } else if (!e.target.closest('.tooltip-popup')) {
      hideAllTooltips();
    }
  });
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') hideAllTooltips();
  });
  document.querySelectorAll('.tooltip-trigger').forEach(function(trigger) {
    trigger.setAttribute('aria-expanded', 'false');
  });
}

function showTooltipPopup(trigger) {
  hideAllTooltips();

  var key = trigger.dataset.glossary;
  if (!key || !CONSTANTS.glossary[key]) return;

  var entry = CONSTANTS.glossary[key];
  var content = '<strong>' + entry.term + '</strong><br>' + entry.definition;
  if (entry.example) content += '<br><em>' + entry.example + '</em>';

  var tooltip = document.createElement('div');
  tooltip.id = 'glossaryTooltip';
  tooltip.className = 'tooltip-popup';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.innerHTML = content;
  document.body.appendChild(tooltip);
  currentTooltipTrigger = trigger;
  trigger.setAttribute('aria-expanded', 'true');
  trigger.setAttribute('aria-describedby', tooltip.id);

  var rect = trigger.getBoundingClientRect();
  var tooltipRect = tooltip.getBoundingClientRect();

  var top = rect.bottom + 8;
  var left = rect.left + (rect.width / 2) - (tooltipRect.width / 2);

  if (left < 10) left = 10;
  if (left + tooltipRect.width > window.innerWidth - 10) left = window.innerWidth - tooltipRect.width - 10;
  if (top + tooltipRect.height > window.innerHeight - 10) top = rect.top - tooltipRect.height - 8;

  tooltip.style.top = (top + window.scrollY) + 'px';
  tooltip.style.left = left + 'px';

}

function hideAllTooltips() {
  if (!currentTooltipTrigger) return;

  currentTooltipTrigger.setAttribute('aria-expanded', 'false');
  currentTooltipTrigger.removeAttribute('aria-describedby');
  currentTooltipTrigger = null;
  document.getElementById('glossaryTooltip').remove();
}

function withStorage(action) {
  try {
    return action();
  } catch {
    showStorageError();
    return null;
  }
}

function showStorageError() {
  var error = document.getElementById('storageError');
  error.textContent = 'Could not read or save decisions in this browser. If you can, export your data before troubleshooting.';
  error.classList.remove('hidden');
  var raw;
  try { raw = localStorage.getItem(CONSTANTS.storageKey); } catch { return; }
  var backup = getBackup();
  if (raw === null && !backup) return;
  try {
    if (raw !== null) {
      parseStore(raw);
      return;
    }
  } catch {
    // An unreadable primary is left in place until the user chooses how to recover.
  }
  document.getElementById('dataRecovery').classList.remove('hidden');
  document.getElementById('restoreBackup').classList.toggle('hidden', !backup);
  document.getElementById('downloadCorrupted').classList.toggle('hidden', raw === null);
}

function exportData() {
  var raw = withStorage(function() {
    var stored = localStorage.getItem(CONSTANTS.storageKey);
    return stored === null ? JSON.stringify(requireStore()) : stored;
  });
  if (raw === null) return;
  downloadStore(raw, 'decision-engine-data.json');
}

function downloadStore(raw, filename) {
  var link = document.createElement('a');
  var url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
}

function initDataControls() {
  var picker = document.getElementById('importFile');
  var status = document.getElementById('dataStatus');
  document.getElementById('exportData').addEventListener('click', exportData);
  document.getElementById('importData').addEventListener('click', function() { picker.click(); });
  picker.addEventListener('change', async function() {
    var file = picker.files[0];
    if (!file) return;
    picker.value = '';
    var data;
    try {
      data = parseStore(await file.text());
    } catch {
      status.textContent = 'Could not import this file. Choose a valid Decision Friction Engine v1 or v2 JSON export.';
      return;
    }
    var result = withStorage(function() { return importDecisions(data); });
    if (!result) {
      status.textContent = 'Could not import decisions. Check local storage or recover your journal first.';
      return;
    }
    status.textContent = 'Import complete. Added: ' + result.added + '. Existing IDs skipped: ' + result.skipped + '.';
    renderEntryList();
  });
  document.getElementById('downloadCorrupted').addEventListener('click', function() {
    var raw = withStorage(function() { return localStorage.getItem(CONSTANTS.storageKey); });
    if (raw !== null) downloadStore(raw, 'decision-engine-corrupted.json');
  });
  document.getElementById('restoreBackup').addEventListener('click', function() {
    if (withStorage(restoreBackup)) finishRecovery('Journal restored from automatic backup.');
    else status.textContent = 'The backup could not be restored.';
  });
  document.getElementById('resetStore').addEventListener('click', function() {
    if (!confirm('Reset the journal? This replaces the current store and backup with an empty journal.')) return;
    if (withStorage(resetStore)) finishRecovery('Journal reset.');
    else status.textContent = 'The journal could not be reset.';
  });

  function finishRecovery(message) {
    document.getElementById('storageError').classList.add('hidden');
    document.getElementById('dataRecovery').classList.add('hidden');
    status.textContent = message;
    renderEntryList();
    document.getElementById('importData').focus();
  }
}

// ============================================
// Helpers
// ============================================

function escapeHtml(str) {
  var div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function truncate(str, maxLen) {
  if (str.length <= maxLen) return str;
  return str.substring(0, maxLen) + '\u2026';
}

function formatDate(dateStr) {
  var d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatCalibrationInterval(interval) {
  return interval ? Math.round(interval.low) + '–' + Math.round(interval.high) + '%' : '—';
}

function formatDateTime(isoString) {
  var d = new Date(isoString);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// ============================================
// App Initialization
// ============================================

function initApp() {
  if (!initStore()) showStorageError();
  initForm();
  initPractice();
  renderTeams = initTeams();
  initTooltips();
  loadCalibrationChart();

  // Tab switching
  document.querySelectorAll('.tab-btn').forEach(function(btn) {
    btn.addEventListener('click', function() { switchTab(btn.dataset.tab); });
  });

  // Back button
  document.getElementById('btnBack').addEventListener('click', function() {
    var id = currentDetailId;
    hideDetail();
    var card = Array.from(document.querySelectorAll('.entry-card')).find(function(el) { return el.dataset.id === id; });
    if (card) card.querySelector('button').focus();
    else document.getElementById('searchInput').focus();
  });
  initDataControls();
  document.getElementById('recordFirstDecision').addEventListener('click', recordDecision);

  // Search & filters
  var debouncedRender = debounce(renderEntryList, 200);
  document.getElementById('searchInput').addEventListener('input', debouncedRender);
  document.getElementById('categoryFilter').addEventListener('change', renderEntryList);
  document.getElementById('statusFilter').addEventListener('change', renderEntryList);

  // Set up default rows
  clearForm();
  entryDraft = initEntryDraft();
  // Live rooms need a server of your own, so the tab appears only for a room link or ?live=1.
  var inRoom = initRooms();
  if (inRoom || new URLSearchParams(location.search).has('live')) document.querySelector('.tab-btn[data-tab="live-room"]').hidden = false;
  switchTab(inRoom ? 'live-room' : 'new-entry');
}

document.addEventListener('DOMContentLoaded', initApp);
