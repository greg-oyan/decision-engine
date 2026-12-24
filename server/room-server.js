const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { acceptWebSocket } = require('./ws-lite');
const { validateQuestionPack } = require('../js/question-packs');

const idleRoomMs = 12 * 60 * 60 * 1000;
const token = () => randomBytes(24).toString('base64url');

function aggregate(rounds, reveal) {
  const bins = [50, 60, 70, 80, 90].map(min => ({ min, max: min + 10, count: 0, confidence: 0, correct: 0 }));
  let count = 0, yesCount = 0, confidence = 0, correct = 0;
  for (const { answers, question } of rounds) {
    for (const answer of answers.values()) {
      count++;
      yesCount += Number(answer.answer);
      confidence += answer.confidence;
      const right = Number(answer.answer === question.yes);
      correct += right;
      const bin = bins[Math.min(4, Math.floor((answer.confidence - 50) / 10))];
      bin.count++;
      bin.confidence += answer.confidence;
      bin.correct += right;
    }
  }
  const rate = (value, n) => n > 0 ? Math.round(value / n * 10) / 10 : null;
  return {
    count,
    yesCount: reveal ? yesCount : null,
    noCount: reveal ? count - yesCount : null,
    avgConfidence: rate(confidence, count),
    percentCorrect: reveal ? rate(correct * 100, count) : null,
    overconfidenceGap: reveal ? rate(confidence - correct * 100, count) : null,
    calibrationBins: reveal ? bins.filter(bin => bin.count).map(bin => ({
      min: bin.min, max: bin.max, count: bin.count,
      avgConfidence: rate(bin.confidence, bin.count),
      percentCorrect: rate(bin.correct * 100, bin.count),
    })) : [],
  };
}

function roundFor(room) {
  return room.rounds[room.questionIndex];
}

function snapshot(room) {
  const round = roundFor(room);
  const { question } = round;
  const currentQuestion = { id: question.id, prompt: question.prompt };
  if (round.revealed && !room.hidden) {
    const { yes, explanation, source, url, date } = question;
    Object.assign(currentQuestion, { yes, explanation, source, url, date });
  }
  return {
    roomCode: room.code,
    status: room.finished ? 'finished' : 'active',
    paused: room.paused,
    hidden: room.hidden,
    revealed: round.revealed,
    roundId: room.roundId,
    questionIndex: room.questionIndex,
    totalQuestions: room.rounds.length,
    currentQuestion,
    participantCount: room.participants.size,
    responseCount: round.answers.size,
    groupStats: room.hidden ? null : {
      ...aggregate([round], round.revealed),
      overallStats: aggregate(room.rounds.filter(item => item.revealed), true),
    },
  };
}

function createRoomServer({ allowPendingPacks = false, origins = [] } = {}) {
  const rooms = new Map();
  const peers = new Set();
  const server = createServer((request, response) => {
    const health = request.method === 'GET' && request.url === '/health';
    response.writeHead(health ? 200 : 404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end(health ? 'ok\n' : 'Not found\n');
  });

  function schedule(room) {
    room.lastActive = Date.now();
    if (room.broadcast) return;
    room.broadcast = setTimeout(() => {
      room.broadcast = null;
      const payload = JSON.stringify({ type: 'state', state: snapshot(room) });
      for (const peer of room.peers) peer.connection.send(payload);
    }, 16);
    room.broadcast.unref();
  }

  function send(peer, message) {
    peer.connection.send(JSON.stringify(message));
  }

  function fail(peer, code, message) {
    send(peer, { type: 'error', code, message });
  }

  function attach(peer, room, role, credential) {
    peer.room = room;
    peer.role = role;
    peer.credential = credential;
    room.peers.add(peer);
    const privateFields = role === 'host' ? { hostToken: credential } :
      role === 'participant' ? { participantToken: credential, answered: roundFor(room).answers.has(credential) } : {};
    send(peer, { type: 'ready', role, roomCode: room.code, ...privateFields, state: snapshot(room) });
    schedule(room);
  }

  function createRoom(peer, pack) {
    if (!validateQuestionPack(pack) || (pack.status !== 'approved' && !allowPendingPacks)) {
      return fail(peer, 'invalid_pack', 'Use a valid approved question pack.');
    }
    if (rooms.size >= 100) return fail(peer, 'room_limit', 'This server is at its room limit.');
    let code;
    do { code = randomBytes(4).toString('hex').toUpperCase(); } while (rooms.has(code));
    const room = {
      code, hostToken: token(), participants: new Set(), peers: new Set(), lastActive: Date.now(),
      questions: pack.questions, questionIndex: 0, roundId: 1,
    };
    reset(room);
    rooms.set(code, room);
    attach(peer, room, 'host', room.hostToken);
  }

  function reset(room) {
    room.rounds = room.questions.map(question => ({ question, answers: new Map(), revealed: false }));
    room.questionIndex = 0;
    room.finished = room.paused = room.hidden = false;
  }

  function enter(peer, message) {
    if (message.type === 'create_room') return createRoom(peer, message.pack);
    const room = typeof message.roomCode === 'string' && rooms.get(message.roomCode.trim().toUpperCase());
    if (!room) return fail(peer, 'room_not_found', 'Room not found. Check the code or ask the host for a new link.');
    if (message.type === 'watch_room') return attach(peer, room, 'screen');
    if (message.type === 'reconnect_host') {
      if (message.hostToken !== room.hostToken) return fail(peer, 'invalid_host', 'Could not restore host controls.');
      return attach(peer, room, 'host', room.hostToken);
    }
    if (message.type !== 'join_room') return fail(peer, 'not_joined', 'Join or open a room first.');
    let credential = message.participantToken;
    if (credential && !room.participants.has(credential)) {
      return fail(peer, 'invalid_participant', 'Could not restore this participant session.');
    }
    if (!credential) {
      if (room.participants.size >= 1000) return fail(peer, 'room_full', 'This room is full.');
      credential = token();
      room.participants.add(credential);
    }
    attach(peer, room, 'participant', credential);
  }

  function receive(peer, data) {
    const now = Date.now();
    if (now - peer.windowStart >= 1000) { peer.windowStart = now; peer.messages = 0; }
    if (++peer.messages > 30) return peer.connection.close(1008);
    let message;
    try { message = JSON.parse(data); } catch { return fail(peer, 'invalid_message', 'Invalid room message.'); }
    if (!message || typeof message.type !== 'string') return fail(peer, 'invalid_message', 'Invalid room message.');
    if (!peer.room) return enter(peer, message);

    const room = peer.room;
    const round = roundFor(room);
    if (message.type === 'submit_answer') {
      if (peer.role !== 'participant') return fail(peer, 'forbidden', 'Only participants can answer.');
      if (message.roundId !== room.roundId || room.paused || room.hidden || round.revealed || room.finished) {
        return fail(peer, 'closed_question', 'This question is not accepting answers.');
      }
      if (typeof message.answer !== 'boolean' || !Number.isInteger(message.confidence) ||
          message.confidence < 50 || message.confidence > 100) {
        return fail(peer, 'invalid_answer', 'Choose Yes or No and a confidence from 50 to 100.');
      }
      if (round.answers.has(peer.credential)) return fail(peer, 'already_answered', 'Your answer is already recorded.');
      round.answers.set(peer.credential, { answer: message.answer, confidence: message.confidence });
      send(peer, { type: 'accepted', roundId: room.roundId });
    } else if (message.type === 'host_action') {
      if (peer.role !== 'host') return fail(peer, 'forbidden', 'Only the host can control the room.');
      switch (message.action) {
        case 'next':
          if (!round.revealed || room.finished) return fail(peer, 'reveal_first', 'Reveal the answer before moving on.');
          if (room.questionIndex + 1 < room.rounds.length) {
            room.questionIndex++;
            room.roundId++;
          } else {
            room.finished = true;
          }
          break;
        case 'reveal': round.revealed = true; break;
        case 'pause': room.paused = !room.paused; break;
        case 'hide': room.hidden = !room.hidden; break;
        case 'reset': reset(room); room.roundId++; break;
        default: return fail(peer, 'invalid_action', 'Unknown host action.');
      }
    } else {
      return fail(peer, 'invalid_message', 'Invalid room message.');
    }
    schedule(room);
  }

  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/rooms' || (origins.length && request.headers.origin && !origins.includes(request.headers.origin)) ||
        peers.size >= 1500) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    acceptWebSocket(request, socket, head, connection => {
      const peer = { connection, alive: true, messages: 0, windowStart: Date.now() };
      peers.add(peer);
      const deadline = setTimeout(() => { if (!peer.room) connection.close(1008); }, 10000);
      return {
        message: data => receive(peer, data),
        pong: () => { peer.alive = true; },
        close() {
          clearTimeout(deadline);
          peers.delete(peer);
          peer.room?.peers.delete(peer);
        },
      };
    });
  });
  const heartbeat = setInterval(() => {
    for (const peer of peers) {
      if (!peer.alive) peer.connection.terminate();
      else { peer.alive = false; peer.connection.ping(); }
    }
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (!room.peers.size && now - room.lastActive >= idleRoomMs) rooms.delete(code);
    }
  }, 30000);
  heartbeat.unref();
  server.on('close', () => clearInterval(heartbeat));
  server.disconnectClients = () => { for (const peer of peers) peer.connection.terminate(); };
  return server;
}

if (require.main === module) {
  const server = createRoomServer({
    allowPendingPacks: process.env.ALLOW_PENDING_PACKS === '1',
    origins: (process.env.ROOM_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean),
  });
  const host = process.env.HOST || '127.0.0.1';
  server.listen(Number(process.env.PORT || 8787), host, () => {
    console.log('Live rooms listening on %s:%d', host, server.address().port);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    server.disconnectClients();
    server.close();
  });
}

module.exports = { createRoomServer };
