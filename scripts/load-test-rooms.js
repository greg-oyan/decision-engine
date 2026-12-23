const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createRoomServer } = require('../server/room-server');
const { createRoomClient } = require('../js/room-client');
const { listQuestionPacks } = require('../js/question-packs');

const phoneCount = 300;
const budgetMs = 2000;

function deadline(promise, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out waiting for ' + label)), 10000);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function main() {
  const server = createRoomServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const serverUrl = 'ws://127.0.0.1:' + server.address().port;
  const clients = [];
  function makeClient(callbacks = {}) {
    const client = createRoomClient({ serverUrl, reconnect: false, ...callbacks });
    clients.push(client);
    return client;
  }

  try {
    const host = makeClient();
    const { roomCode } = await host.createRoom(listQuestionPacks()[0]);
    let allResponses, revealed;
    const allResponsesPromise = new Promise(resolve => { allResponses = resolve; });
    const revealedPromise = new Promise(resolve => { revealed = resolve; });
    const screen = makeClient({
      onState(state) {
        if (state.responseCount === phoneCount) allResponses(state);
        if (state.revealed) revealed({ state, observedAt: performance.now() });
      },
    });
    await screen.watchRoom(roomCode);
    const phones = Array.from({ length: phoneCount }, () => makeClient());
    await deadline(Promise.all(phones.map(phone => phone.joinRoom(roomCode))), 'phones to join');
    const submitAt = performance.now();
    phones.forEach((phone, i) => assert(phone.submitAnswer(i % 2 === 0, 80)));
    const collecting = await deadline(allResponsesPromise, 'all responses on the big screen');
    const collectionMs = performance.now() - submitAt;
    assert.equal(collecting.participantCount, phoneCount);
    assert.equal(collecting.groupStats.percentCorrect, null);
    const startedAt = performance.now();
    assert(host.sendHostAction('reveal'));
    const { state, observedAt } = await deadline(revealedPromise, 'the big-screen reveal');
    const latencyMs = observedAt - startedAt;
    assert.equal(state.groupStats.avgConfidence, 80);
    assert.equal(state.groupStats.percentCorrect, 50);
    assert.equal(state.responseCount, phoneCount);
    console.log('%d simulated phones joined and answered; separate host and big-screen clients.', phoneCount);
    console.log('All responses visible on the big screen: %s ms.', collectionMs.toFixed(1));
    console.log('Host reveal → big-screen update: %s ms (budget: < %d ms).', latencyMs.toFixed(1), budgetMs);
    assert(collectionMs < budgetMs && latencyMs < budgetMs, 'Big-screen update exceeded the latency budget.');
  } finally {
    for (const client of clients) client.disconnect();
    server.disconnectClients();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
