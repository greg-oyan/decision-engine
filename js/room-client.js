(function(root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.DecisionRoomClient = factory;
})(globalThis, (function() {
  'use strict';

  function roomEndpoint(serverUrl) {
    const url = new URL(serverUrl);
    if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error('Enter a ws:// or wss:// room server URL without credentials, query or fragment.');
    }
    if (url.pathname === '/') url.pathname = '/rooms';
    return url.href;
  }

  function createRoomClient({
    serverUrl, reconnect = true, onState = () => {}, onStatus = () => {}, onError = () => {},
    onReady = () => {}, onAccepted = () => {},
  }) {
    const endpoint = roomEndpoint(serverUrl);
    let socket, timer, session, initial, state;
    let retry = 0;
    let stopped = false;

    function report(message, code) {
      const error = Object.assign(new Error(message), { code });
      onError(error);
      return error;
    }

    function connect(request) {
      onStatus(session ? 'reconnecting' : 'connecting');
      const ws = new WebSocket(endpoint);
      socket = ws;
      const timeout = setTimeout(() => ws.close(), 5000);
      let ready = false;
      ws.addEventListener('open', () => {
        if (ws === socket) ws.send(JSON.stringify(request));
      });
      ws.addEventListener('message', event => {
        if (ws !== socket) return;
        let message;
        try {
          message = JSON.parse(event.data);
          if (!message || typeof message.type !== 'string') throw new Error();
        } catch {
          report('The room server sent an invalid response.', 'invalid_response');
          return;
        }
        if (message.type === 'ready') {
          const { role, roomCode, hostToken, participantToken } = message;
          if (!message.state || !['host', 'participant', 'screen'].includes(role) || !roomCode) {
            report('The room server sent an invalid session.', 'invalid_response');
            return;
          }
          clearTimeout(timeout);
          ready = true;
          session = role === 'host' ? { type: 'reconnect_host', roomCode, hostToken } :
            role === 'participant' ? { type: 'join_room', roomCode, participantToken } : { type: 'watch_room', roomCode };
          state = message.state;
          retry = 0;
          onStatus('connected');
          onReady(message);
          onState(state);
          initial?.resolve(message);
          initial = null;
        } else if (message.type === 'state' && ready) {
          state = message.state;
          onState(state);
        } else if (message.type === 'accepted' && ready) {
          onAccepted(message.roundId);
        } else if (message.type === 'error') {
          const error = report(message.message, message.code);
          if (!ready) {
            initial?.reject(error);
            initial = null;
            session = null;
            ws.close();
          }
        }
      });
      ws.addEventListener('close', () => {
        clearTimeout(timeout);
        if (ws !== socket) return;
        socket = null;
        state = null;
        if (stopped) return;
        if (session && reconnect) {
          onStatus('reconnecting');
          const delay = Math.min(10000, 250 * 2 ** retry++);
          timer = setTimeout(() => connect(session), delay);
        } else {
          onStatus('offline');
          if (initial) {
            initial.reject(report('Could not reach the room server. Check its URL and try again.', 'offline'));
            initial = null;
          }
        }
      });
    }

    function open(request) {
      disconnect();
      stopped = false;
      return new Promise((resolve, reject) => {
        initial = { resolve, reject };
        try { connect(request); } catch (error) {
          initial = null;
          onStatus('offline');
          reject(report(error.message, 'offline'));
        }
      });
    }

    function disconnect() {
      stopped = true;
      clearTimeout(timer);
      const oldSocket = socket;
      socket = state = session = null;
      oldSocket?.close();
      initial?.reject(Object.assign(new Error('Room connection cancelled.'), { code: 'cancelled' }));
      initial = null;
      onStatus('disconnected');
    }

    function send(message) {
      if (!state || socket?.readyState !== WebSocket.OPEN) {
        report('Not connected to a room.', 'offline');
        return false;
      }
      socket.send(JSON.stringify(message));
      return true;
    }

    return {
      createRoom: pack => open({ type: 'create_room', pack }),
      joinRoom: (roomCode, participantToken) => open({ type: 'join_room', roomCode, participantToken }),
      watchRoom: roomCode => open({ type: 'watch_room', roomCode }),
      reconnectHost: (roomCode, hostToken) => open({ type: 'reconnect_host', roomCode, hostToken }),
      submitAnswer: (answer, confidence) => send({ type: 'submit_answer', roundId: state?.roundId, answer, confidence }),
      sendHostAction: action => send({ type: 'host_action', action }),
      disconnect,
    };
  }

  return { createRoomClient, roomEndpoint };
})());
