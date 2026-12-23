const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { createRoomServer } = require('../server/room-server');
const { createRoomClient, roomEndpoint } = require('../js/room-client');
const { listQuestionPacks, validateQuestionPack } = require('../js/question-packs');
const practiceQuestions = require('../js/practice');

const pack = listQuestionPacks()[0];

async function fixture(t) {
  const server = createRoomServer();
  const clients = [];
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    for (const client of clients) client.disconnect();
    server.disconnectClients();
    await new Promise(resolve => server.close(resolve));
  });
  return {
    server,
    client(callbacks = {}) {
      const client = createRoomClient({ serverUrl: 'ws://127.0.0.1:' + server.address().port, ...callbacks });
      clients.push(client);
      return client;
    },
  };
}

function updates() {
  let state, waiting;
  return {
    onState(next) {
      state = next;
      waiting?.(state);
    },
    until(predicate) {
      if (state && predicate(state)) return Promise.resolve(state);
      return new Promise(resolve => {
        waiting = next => {
          if (predicate(next)) { waiting = null; resolve(next); }
        };
      });
    },
  };
}

test('validates sourced questions and hides the proposed pack from the default catalog', () => {
  assert.equal(pack.questions, practiceQuestions);
  assert.equal(listQuestionPacks().length, 1);
  const pending = listQuestionPacks({ showPending: true })[1];
  assert.equal(pending.status, "proposed / pending Greg's approval");
  assert.equal(pending.id, 'other-side-enemy');
  assert(validateQuestionPack(pack));
  assert(validateQuestionPack(pending));
  assert(!validateQuestionPack({ ...pending, status: 'approved' }));
  assert(!validateQuestionPack({ ...pack, questions: [] }));
  assert(!validateQuestionPack({ ...pack, questions: [pack.questions[0], pack.questions[0]] }));
  assert(!validateQuestionPack({ ...pack, questions: [{ ...pack.questions[0], date: '2022-02-30' }] }));
  assert(!validateQuestionPack({ ...pack, questions: [{ ...pack.questions[0], url: 'javascript:void(0)' }] }));
  assert.equal(roomEndpoint('ws://localhost:8787'), 'ws://localhost:8787/rooms');
  assert.throws(() => roomEndpoint('wss://user:pass@localhost:8787'));
});

test('keeps private credentials and raw answers out of group state', { timeout: 5000 }, async t => {
  const { client } = await fixture(t);
  const screenUpdates = updates();
  const host = client();
  const screen = client(screenUpdates);
  const phone = client();
  const { roomCode, hostToken, state } = await host.createRoom(pack);
  assert.equal(state.responseCount, 0);
  assert.equal(state.groupStats.avgConfidence, null);
  assert(!('yes' in state.currentQuestion));
  const screenReady = await screen.watchRoom(roomCode);
  assert.equal(screenReady.hostToken, undefined);
  assert.equal(screenReady.participantToken, undefined);
  const participant = await phone.joinRoom(roomCode);
  assert.equal(participant.hostToken, undefined);
  phone.submitAnswer(true, 95);
  const collecting = await screenUpdates.until(value => value.responseCount === 1);
  assert.equal(collecting.participantCount, 1);
  assert.equal(collecting.groupStats.avgConfidence, 95);
  assert.equal(collecting.groupStats.percentCorrect, null);
  host.sendHostAction('reveal');
  const revealed = await screenUpdates.until(value => value.revealed);
  assert.equal(revealed.groupStats.percentCorrect, 100);
  assert.equal(revealed.groupStats.overconfidenceGap, -5);
  assert.equal(revealed.groupStats.calibrationBins[0].count, 1);
  assert.equal(revealed.currentQuestion.source, pack.questions[0].source);
  assert(!JSON.stringify(revealed).includes(hostToken));
  assert(!JSON.stringify(revealed).includes(participant.participantToken));
  assert(!('answers' in revealed));
});

test('keeps room controls and responses after a transport drop', { timeout: 5000 }, async t => {
  const { server, client } = await fixture(t);
  const hostUpdates = updates();
  const screenUpdates = updates();
  const statuses = [];
  const host = client({ ...hostUpdates, onStatus: status => statuses.push(status) });
  const { roomCode } = await host.createRoom(pack);
  await client(screenUpdates).watchRoom(roomCode);
  const phone = client();
  await phone.joinRoom(roomCode);
  phone.submitAnswer(false, 80);
  await hostUpdates.until(state => state.responseCount === 1);
  host.sendHostAction('pause');
  await screenUpdates.until(state => state.paused);
  server.disconnectClients();
  await new Promise(resolve => {
    const timer = setInterval(() => {
      if (statuses.filter(status => status === 'connected').length === 2) { clearInterval(timer); resolve(); }
    }, 10);
    t.after(() => clearInterval(timer));
  });
  assert(statuses.includes('reconnecting'));
  host.sendHostAction('hide');
  const hidden = await screenUpdates.until(state => state.hidden);
  assert.equal(hidden.responseCount, 1);
  assert.equal(hidden.groupStats, null);
  host.sendHostAction('hide');
  await screenUpdates.until(state => !state.hidden);
  host.sendHostAction('pause');
  await screenUpdates.until(state => !state.paused);
  host.sendHostAction('reveal');
  await screenUpdates.until(state => state.revealed);
  host.sendHostAction('next');
  const next = await screenUpdates.until(state => state.questionIndex === 1);
  assert.equal(next.responseCount, 0);
  assert.equal(next.groupStats.overallStats.percentCorrect, 0);
  host.sendHostAction('reset');
  const reset = await screenUpdates.until(state => state.questionIndex === 0);
  assert.equal(reset.groupStats.overallStats.count, 0);
  assert.notEqual(reset.roundId, 1);
});

test('rejects invalid joins, drafts, unauthorized controls and invalid answers', { timeout: 5000 }, async t => {
  const { client } = await fixture(t);
  await assert.rejects(client().joinRoom('ABCDEF12'), { code: 'room_not_found' });
  await assert.rejects(client().createRoom(listQuestionPacks({ showPending: true })[1]), { code: 'invalid_pack' });
  const { roomCode } = await client().createRoom(pack);
  await assert.rejects(client().reconnectHost(roomCode, 'invalid-token'), { code: 'invalid_host' });
  let error;
  const phone = client({ onError: received => error(received.code) });
  await phone.joinRoom(roomCode);
  let nextError = new Promise(resolve => { error = resolve; });
  phone.sendHostAction('reveal');
  assert.equal(await nextError, 'forbidden');
  nextError = new Promise(resolve => { error = resolve; });
  phone.submitAnswer(true, 101);
  assert.equal(await nextError, 'invalid_answer');
});
