function initTeams() {
  const teams = DecisionTeams;
  const byId = id => document.getElementById(id);
  const write = (id, value) => { byId(id).textContent = value; };
  const show = (id, visible) => byId(id).classList.toggle('hidden', !visible);
  const readForm = form => Object.fromEntries(new FormData(form));
  const number = value => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
  const percent = value => number(value) + '%';
  const statuses = { open: 'Open', held: 'Held', broke: 'Broke' };
  const outcomes = { yes: 'Yes', no: 'No', ambiguous: 'Ambiguous' };
  const createForm = byId('teamsCreate');
  const forecastForm = byId('teamsSubmit');
  const assumptionForm = byId('teamsAddAssumption');
  const resolveForm = byId('teamsResolve');
  let selectedId;

  function load() {
    try {
      return teams.parseTeamStore(localStorage.getItem(CONSTANTS.teamsKey));
    } catch {
      throw new Error('Could not read team data in this browser. Existing data was not changed.');
    }
  }

  function save(data) {
    try {
      localStorage.setItem(CONSTANTS.teamsKey, JSON.stringify(data));
    } catch {
      throw new Error('Could not save team data in this browser.');
    }
  }

  function report(message = '', error = false) {
    write('teamsStatus', error ? '' : message);
    write('teamsError', error ? message : '');
    show('teamsError', error);
  }

  function run(update, success, after = () => {}) {
    try {
      const data = load();
      const result = update(data);
      save(data);
      report(success);
      after(result);
      return true;
    } catch (error) {
      report(error.message, true);
      return false;
    }
  }

  function selectDecision(id) {
    selectedId = id;
    forecastForm.reset();
    assumptionForm.reset();
    resolveForm.reset();
  }

  function listItem(text) {
    const li = document.createElement('li');
    li.textContent = text;
    return li;
  }

  function renderAssumptions(decision) {
    show('teamsNoAssumptions', !decision.assumptions.length);
    show('teamsAddAssumption', !decision.resolution);
    byId('teamsAssumptions').replaceChildren(...decision.assumptions.map((assumption, index) => {
      if (decision.resolution) return listItem(assumption.text + ' — ' + statuses[assumption.status]);
      const li = document.createElement('li');
      const form = document.createElement('form');
      form.dataset.assumptionId = assumption.id;
      const row = document.createElement('div');
      row.className = 'teams-assumption-row';
      const text = document.createElement('input');
      text.type = 'text';
      text.name = 'text';
      text.value = assumption.text;
      text.required = true;
      text.maxLength = 300;
      const status = document.createElement('select');
      status.name = 'status';
      for (const [value, label] of Object.entries(statuses)) status.add(new Option(label, value));
      status.value = assumption.status;
      function field(label, control) {
        control.id = 'teamsAssumption-' + assumption.id + '-' + label;
        const wrapper = document.createElement('div');
        wrapper.className = 'form-group';
        const name = document.createElement('label');
        name.htmlFor = control.id;
        name.textContent = 'Assumption ' + (index + 1) + ' ' + label;
        wrapper.append(name, control);
        return wrapper;
      }
      row.append(field('text', text), field('status', status));
      const buttons = document.createElement('div');
      buttons.className = 'teams-assumption-actions';
      const saveButton = document.createElement('button');
      saveButton.type = 'submit';
      saveButton.className = 'btn btn-secondary';
      saveButton.textContent = 'Save assumption';
      saveButton.setAttribute('aria-label', 'Save assumption ' + (index + 1));
      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'btn btn-secondary';
      removeButton.textContent = 'Remove assumption';
      removeButton.setAttribute('aria-label', 'Remove assumption ' + (index + 1));
      buttons.append(saveButton, removeButton);
      form.append(row, buttons);
      li.append(form);
      form.addEventListener('submit', event => {
        event.preventDefault();
        if (run(data => teams.updateAssumption(data, decision.id, assumption.id, readForm(form)),
          'Shared assumption updated.')) {
          text.value = text.value.trim();
          status.focus();
        }
      });
      removeButton.addEventListener('click', () => {
        if (run(data => teams.removeAssumption(data, decision.id, assumption.id), 'Shared assumption removed.')) {
          render();
          byId('teamsAssumptionText').focus();
        }
      });
      return li;
    }));
  }

  function renderForecast(decision) {
    const { forecast, roster, submittedCount } = decision;
    write('teamsProgress', submittedCount + ' of ' + roster.length + ' submitted');
    byId('teamsRoster').replaceChildren(...roster.map(member =>
      listItem(member.label + ' — ' + (member.submitted ? 'Submitted' : 'Pending'))
    ));
    show('teamsSubmit', !forecast);
    show('teamsGroup', Boolean(forecast));
    if (forecast) {
      write('teamsMean', percent(forecast.mean));
      write('teamsMedian', percent(forecast.median));
      write('teamsSpread', percent(forecast.min) + '–' + percent(forecast.max));
      byId('teamsAnonymousForecasts').replaceChildren(...forecast.probabilities.map(value => listItem(percent(value))));
    } else {
      for (const id of ['teamsMean', 'teamsMedian', 'teamsSpread']) write(id, '');
      byId('teamsAnonymousForecasts').replaceChildren();
      const select = byId('teamsMember');
      const selected = select.value;
      select.replaceChildren(new Option('Choose your roster label', ''), ...roster.filter(member => !member.submitted)
        .map(member => new Option(member.label, member.label)));
      if (roster.some(member => member.label === selected && !member.submitted)) select.value = selected;
    }
  }

  function renderReview(decision) {
    const { forecast, resolution } = decision;
    show('teamsReviewWaiting', !forecast);
    show('teamsResolve', Boolean(forecast) && !resolution);
    show('teamsResolved', Boolean(resolution));
    if (!resolution) {
      for (const id of ['teamsReviewMean', 'teamsActual', 'teamsBrier', 'teamsCalibration', 'teamsRecordedReview']) write(id, '');
      return;
    }
    write('teamsReviewMean', percent(forecast.mean));
    write('teamsActual', outcomes[resolution.outcome]);
    write('teamsRecordedReview', resolution.note);
    const { teamBrierScore, meanMinusActualPercentagePoints: gap } = resolution;
    write('teamsBrier', teamBrierScore === null ? 'Not scored' : teamBrierScore.toFixed(4));
    write('teamsCalibration', gap === null ? 'Ambiguous outcomes are not used for calibration.' :
      'Team mean minus actual: ' + (gap > 0 ? '+' : '') + number(gap) + ' percentage points. ' +
      'One outcome cannot establish overconfidence or calibration; look for patterns across resolved decisions.');
  }

  function render() {
    let summary;
    try {
      summary = teams.managerSummary(load());
    } catch (error) {
      report(error.message, true);
      byId('teamsExport').disabled = true;
      show('teamsPicker', false);
      show('teamsEmpty', false);
      show('teamsWorkspace', false);
      return;
    }
    byId('teamsExport').disabled = false;
    const { decisions } = summary;
    let decision = decisions.find(item => item.id === selectedId);
    if (!decision && decisions.length) {
      decision = decisions[0];
      selectDecision(decision.id);
      byId('teamsNewDecision').open = false;
    }
    show('teamsEmpty', !decision);
    show('teamsPicker', Boolean(decision));
    show('teamsWorkspace', Boolean(decision));
    if (!decision) return;
    const picker = byId('teamsDecisionSelect');
    picker.replaceChildren(...decisions.map(item => new Option(item.title + (item.resolution ? ' (resolved)' : ''), item.id)));
    picker.value = selectedId;
    write('teamsDecisionTitle', decision.title);
    write('teamsClaim', decision.claim);
    write('teamsDue', formatDate(decision.resolveBy));
    byId('teamsDue').dateTime = decision.resolveBy;
    renderForecast(decision);
    renderAssumptions(decision);
    renderReview(decision);
  }

  createForm.addEventListener('submit', event => {
    event.preventDefault();
    if (run(data => teams.createDecision(data, readForm(createForm)), 'Team decision created.', selectDecision)) {
      createForm.reset();
      byId('teamsNewDecision').open = false;
      render();
      byId('teamsDecisionTitle').focus();
    }
  });
  byId('teamsDecisionSelect').addEventListener('change', event => {
    selectDecision(event.target.value);
    report();
    render();
  });
  forecastForm.addEventListener('submit', event => {
    event.preventDefault();
    const fields = readForm(forecastForm);
    const forecast = { ...fields, probability: fields.probability === '' ? NaN : Number(fields.probability) };
    if (run(data => teams.submitForecast(data, selectedId, forecast), 'Private forecast saved.')) {
      forecastForm.reset();
      render();
      if (forecastForm.classList.contains('hidden')) byId('teamsDecisionTitle').focus();
      else byId('teamsMember').focus();
    }
  });
  assumptionForm.addEventListener('submit', event => {
    event.preventDefault();
    if (run(data => teams.addAssumption(data, selectedId, readForm(assumptionForm).assumption), 'Shared assumption added.')) {
      assumptionForm.reset();
      render();
      byId('teamsAssumptionText').focus();
    }
  });
  resolveForm.addEventListener('submit', event => {
    event.preventDefault();
    if (run(data => {
      for (const form of byId('teamsAssumptions').querySelectorAll('form[data-assumption-id]')) {
        teams.updateAssumption(data, selectedId, form.dataset.assumptionId, readForm(form));
      }
      teams.resolveDecision(data, selectedId, readForm(resolveForm));
    }, 'Resolution review saved.')) {
      resolveForm.reset();
      render();
      byId('teamsReviewTitle').focus();
    }
  });
  byId('teamsExport').addEventListener('click', () => {
    try {
      downloadStore(JSON.stringify(teams.managerSummary(load()), null, 2), 'decision-engine-teams.json');
      report('Team summary exported.');
    } catch (error) {
      report(error.message, true);
    }
  });

  return render;
}
