function initRooms() {
  const byId = id => document.getElementById(id);
  const visible = (id, show) => byId(id).classList.toggle('hidden', !show);
  const write = (id, text) => { if (byId(id).textContent !== text) byId(id).textContent = text; };
  const percent = value => value == null ? '—' : value + '%';
  const query = new URLSearchParams(location.search);
  const joinCode = query.get('room');
  const screenCode = query.get('screen');
  const serverField = byId('roomServer');
  const packField = byId('roomPack');
  const answerForm = byId('roomAnswer');
  const confidence = byId('roomConfidence');
  const actions = Array.from(byId('roomControls').querySelectorAll('button'));
  const packs = DecisionQuestionPacks.listQuestionPacks();
  let client, role, state, status, answered, sending, shownRound, sharedCode;
  let presenterLayout = false;

  for (const pack of packs) packField.add(new Option(pack.title, pack.id));
  if (query.get('showPendingPacks') === '1') {
    DecisionQuestionPacks.loadPendingQuestionPack().then(pack => {
      packs.push(pack);
      packField.add(new Option('Proposed — pending Greg’s approval: ' + pack.title, pack.id));
      write('roomPreviewStatus', 'Preview only. Opening this pack requires an explicitly enabled preview server.');
    }).catch(error => write('roomPreviewStatus', error.message));
  }

  function errorMessage(message = '') {
    write('roomError', message);
    visible('roomError', Boolean(message));
  }

  function roomJoinUrl(code, server) {
    const join = new URL(location.href);
    join.search = '';
    join.hash = '';
    join.searchParams.set('room', code);
    join.searchParams.set('server', server);
    return join;
  }

  function shareLinks(code, server) {
    write('roomCodeDisplay', code);
    if (!['http:', 'https:'].includes(location.protocol)) {
      write('roomShareHint', 'Share the room code and server URL manually, or serve this app over HTTP(S) for join links and a separate Big Screen.');
      for (const id of ['roomJoinLinkField', 'roomCopy', 'roomScreenLink', 'roomQr']) visible(id, false);
      return;
    }
    const join = roomJoinUrl(code, server);
    const screen = new URL(join);
    screen.searchParams.delete('room');
    screen.searchParams.set('screen', code);
    byId('roomJoinLink').value = join.href;
    byId('roomScreenLink').href = screen.href;
    renderRoomQr(byId('roomQr'), join.href).catch(() => write('roomQr', 'QR unavailable. Use the join link.'));
  }

  function sharePresenterJoin(code, server) {
    write('screenJoinCode', code);
    if (!['http:', 'https:'].includes(location.protocol)) return;
    const join = roomJoinUrl(code, server);
    byId('screenJoinLink').href = join.href;
    visible('screenJoinLink', true);
    const qr = byId('screenQr');
    qr.replaceChildren();
    visible('screenQr', true);
    renderRoomQr(qr, join.href).catch(() => visible('screenQr', false));
  }

  function setPresenterLayout(isScreen) {
    if (presenterLayout === isScreen) return;
    presenterLayout = isScreen;
    byId('roomRound').classList.toggle('presenter-round', isScreen);
    const sourceDetails = byId('screenSourceDetails');
    if (isScreen) {
      sourceDetails.append(byId('roomSource'));
      byId('screenCalibrationDetails').append(byId('roomOverall'));
    } else {
      sourceDetails.before(byId('roomSource'));
      byId('roomBins').after(byId('roomOverall'));
    }
  }

  function renderSource(question) {
    const source = byId('roomSource');
    source.replaceChildren();
    let url;
    try { url = new URL(question.url); } catch { url = null; }
    const citation = document.createElement(url?.protocol === 'https:' && !url.username && !url.password ? 'a' : 'span');
    if (citation.tagName === 'A') citation.href = url.href;
    citation.textContent = question.source;
    const date = document.createElement('time');
    date.dateTime = date.textContent = question.date;
    source.append('Answer: ' + (question.yes ? 'Yes. ' : 'No. ') + question.explanation + ' ', citation, ' · ', date);
  }

  function renderGroup(stats) {
    write('roomParticipants', String(state.participantCount));
    write('roomResponses', String(state.responseCount));
    write('roomAverage', percent(stats.avgConfidence));
    write('roomAccuracy', percent(stats.percentCorrect));
    write('roomCalibration', stats.count === 0 ? 'No answers yet.' :
      !state.revealed ? 'The host will reveal how often we were right.' :
      'Confidence minus accuracy: ' + stats.overconfidenceGap + ' percentage points.');
    const bins = stats.calibrationBins;
    const binLabel = bin => bin.min + '–' + (bin.max === 100 ? 100 : bin.max - 1) + '%';
    visible('roomBins', !presenterLayout && bins.length > 0);
    if (presenterLayout) {
      visible('screenCalibrationTable', bins.length > 0);
      visible('screenCalibrationEmpty', bins.length === 0);
      write('screenCalibrationEmpty', state.revealed ?
        'No responses for this round.' : 'Calibration is available after the host reveals the answer.');
      byId('screenBins').replaceChildren(...bins.map(bin => {
        const row = document.createElement('tr');
        for (const value of [binLabel(bin), bin.count, percent(bin.avgConfidence), percent(bin.percentCorrect)]) {
          row.insertCell().textContent = value;
        }
        return row;
      }));
    } else {
      byId('roomBins').replaceChildren(...bins.map(bin => {
        const item = document.createElement('li');
        item.textContent = binLabel(bin) + ' confidence: ' + bin.count + ' ' +
          (bin.count === 1 ? 'answer' : 'answers') + ' · ' + percent(bin.avgConfidence) +
          ' average confidence · ' + percent(bin.percentCorrect) + ' right';
        return item;
      }));
    }
    const overall = stats.overallStats;
    write('roomOverall', overall.count ?
      'Across revealed rounds: ' + percent(overall.avgConfidence) + ' average confidence and ' +
      percent(overall.percentCorrect) + ' right (' + overall.count + ' total responses).' : '');
  }

  function render() {
    visible('roomSetup', !role);
    visible('roomHost', role === 'host');
    visible('roomRound', Boolean(state));
    visible('roomLeave', Boolean(role));
    byId('roomOpen').querySelector('button').disabled = status === 'connecting';
    byId('roomJoin').querySelector('button').disabled = status === 'connecting';
    if (!state) return;
    const connected = status === 'connected';
    const question = state.currentQuestion;
    const isParticipant = role === 'participant';
    const isScreen = role === 'screen';
    const finished = state.status === 'finished';
    const showResults = connected && !state.hidden;
    setPresenterLayout(isScreen);
    visible('screenJoin', isScreen);
    if (shownRound !== state.roundId) {
      shownRound = state.roundId;
      answered = answered === state.roundId ? answered : null;
      sending = false;
      answerForm.reset();
      byId('roomConfidenceValue').value = confidence.value + '%';
      byId('screenSourceDetails').open = false;
      byId('screenCalibrationDetails').open = false;
    }
    write('roomRoundTitle', isParticipant ? 'Room question' : 'Big Screen');
    write('roomProgress', 'Question ' + (state.questionIndex + 1) + ' of ' + state.totalQuestions + ' · Room ' + state.roomCode);
    write('roomQuestion', showResults ? question.prompt : '');
    const waiting = !connected ? 'Waiting for the room connection.' :
      state.hidden ? 'The host has hidden the screen.' :
      finished ? 'This room has finished all questions.' :
      state.paused ? 'The host has paused the room.' :
      isParticipant && answered === state.roundId ? 'Answer recorded. Wait for the host to advance.' :
      isParticipant && state.revealed ? 'This round is closed. Wait for the next question.' : '';
    write('roomWaiting', waiting);
    visible('roomAnswer', isParticipant && !waiting);
    answerForm.querySelector('button').disabled = sending;
    const showSource = showResults && typeof question.yes === 'boolean';
    if (showSource) renderSource(question);
    visible('roomSource', showSource);
    visible('screenSourceDetails', isScreen && showSource);
    const showGroup = !isParticipant && showResults && Boolean(state.groupStats);
    visible('roomGroup', showGroup);
    visible('roomGroupDetails', showGroup);
    visible('screenCalibrationDetails', isScreen && showGroup);
    if (showGroup) renderGroup(state.groupStats);
    for (const control of actions) {
      const action = control.dataset.roomAction;
      control.disabled = !connected || (action === 'next' && (!state.revealed || finished)) ||
        (action === 'reveal' && (state.revealed || finished));
      if (action === 'pause') control.textContent = state.paused ? 'Resume' : 'Pause';
      if (action === 'hide') control.textContent = state.hidden ? 'Show' : 'Hide';
      if (action === 'next') control.textContent = state.questionIndex + 1 === state.totalQuestions ? 'Finish' : 'Next';
    }
  }

  function connect(mode, value) {
    errorMessage();
    try {
      const server = serverField.value.trim();
      if (!server) throw new Error('No room server configured. Enter its URL to continue.');
      const endpoint = DecisionRoomClient.roomEndpoint(server);
      client?.disconnect();
      client = DecisionRoomClient.createRoomClient({
        serverUrl: endpoint,
        onStatus(next) {
          status = next;
          write('roomStatus', {
            connecting: 'Connecting to the room server…', connected: 'Room connected.',
            reconnecting: 'Connection lost. Reconnecting to the room…', offline: 'Room server offline.',
            disconnected: '',
          }[next]);
          render();
        },
        onError(error) {
          sending = false;
          errorMessage(error.message);
          render();
        },
        onReady(ready) {
          role = ready.role;
          answered = ready.answered ? ready.state.roundId : null;
          sending = false;
          errorMessage();
          if ((role === 'host' || role === 'screen') && sharedCode !== ready.roomCode) {
            sharedCode = ready.roomCode;
            if (role === 'host') shareLinks(sharedCode, endpoint);
            else sharePresenterJoin(sharedCode, endpoint);
          }
        },
        onAccepted(roundId) {
          answered = roundId;
          sending = false;
          render();
        },
        onState(next) { state = next; render(); },
      });
      client[mode](value).catch(() => {});
    } catch (error) {
      errorMessage(error.message);
      if (!serverField.value.trim()) serverField.focus();
    }
  }

  byId('roomOpen').addEventListener('submit', event => {
    event.preventDefault();
    connect('createRoom', packs.find(pack => pack.id === packField.value));
  });
  byId('roomJoin').addEventListener('submit', event => {
    event.preventDefault();
    connect('joinRoom', byId('roomCodeInput').value);
  });
  confidence.addEventListener('input', () => { byId('roomConfidenceValue').value = confidence.value + '%'; });
  answerForm.addEventListener('submit', event => {
    event.preventDefault();
    const choice = new FormData(answerForm).get('roomAnswer');
    if (!choice) return;
    errorMessage();
    sending = client.submitAnswer(choice === 'yes', Number(confidence.value));
    render();
  });
  for (const control of actions) control.addEventListener('click', () => {
    if (control.dataset.roomAction === 'reset' && !confirm('Reset all group results and return to the first question?')) return;
    errorMessage();
    client.sendHostAction(control.dataset.roomAction);
  });
  byId('roomCopy').addEventListener('click', async () => {
    const link = byId('roomJoinLink');
    try {
      await navigator.clipboard.writeText(link.value);
      write('roomStatus', 'Join link copied.');
    } catch {
      link.focus();
      link.select();
      write('roomStatus', 'Join link selected. Use your device’s copy command.');
    }
  });
  byId('roomExport').addEventListener('click', () => {
    if (status === 'connected' && state.groupStats) {
      downloadStore(JSON.stringify(state, null, 2), 'decision-room-' + state.roomCode + '.json');
    }
  });
  byId('roomLeave').addEventListener('click', () => {
    role = state = answered = shownRound = sharedCode = null;
    client?.disconnect();
    errorMessage();
    serverField.focus();
  });

  if (query.has('server')) serverField.value = query.get('server');
  if (joinCode) byId('roomCodeInput').value = joinCode.slice(0, 8);
  if (screenCode || joinCode) {
    if (serverField.value) connect(screenCode ? 'watchRoom' : 'joinRoom', screenCode || joinCode);
    return true;
  }
  return false;
}
