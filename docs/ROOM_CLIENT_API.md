# Room client API

Reuse `js/room-client.js` in a classic browser script (as `window.DecisionRoomClient`) or with CommonJS (`require('./js/room-client')` on Node.js 24). It uses the platform WebSocket and does not need the journal app or a package install.

```js
const { createRoomClient } = window.DecisionRoomClient;
const client = createRoomClient({
  serverUrl: 'ws://127.0.0.1:8787',
  reconnect: true,
  onStatus: status => updateConnectionIndicator(status),
  onState: state => renderAggregateRoom(state),
  onError: error => showError(error.message),
});
await client.joinRoom('12ABCDEF'); // example code
client.submitAnswer(true, 75);
```

`serverUrl` must be `ws:` or `wss:` with no user info, query or fragment. The default path is `/rooms`. Use `wss:` from HTTPS pages.

| Method | Contract |
| --- | --- |
| `createRoom(pack)` | Opens a room as host with a valid [question pack](LIVE_ROOMS.md#question-packs). Returns a promise for the private ready message, including `roomCode`, `hostToken` and `state`. |
| `joinRoom(code[, participantToken])` | Connects a phone with no account. The ready message includes a private `participantToken` and `answered` flag. A supplied token restores that session. |
| `watchRoom(code)` | Connects a read-only display. A screen has no private credentials or controls. |
| `reconnectHost(code, hostToken)` | Restores an existing room's host session without changing server state. Do not put the token in a URL or log. |
| `submitAnswer(answer, confidence)` | Sends a boolean and integer 50–100 for the latest observed round. Returns whether the message was sent; confirmation arrives via `onAccepted(roundId)`. The server rejects stale, duplicate, or closed-round submissions. |
| `sendHostAction(action)` | Sends `next`, `reveal`, `pause`, `hide` or `reset`. Returns whether it was sent; observe the result via state or error callbacks. |
| `disconnect()` | Closes the current connection and cancels retries. Does not delete room state. |

The four connection methods replace an existing connection and return a promise that rejects with an `Error` on join/create failure. The same error is sent to `onError` (except an explicit cancellation). `onStatus` reports `connecting`, `connected`, `reconnecting`, `offline` or `disconnected`. With reconnect enabled (the default), successfully attached sessions retry with exponential backoff from 250 ms to 10 s. No votes or host actions are queued or replayed. Call `onReady` to observe ready messages after each reconnect as well as on first connect.

`onState` receives the same aggregate snapshot for all roles: `roomCode`, `status` (`active` or `finished`), `paused`, `hidden`, `revealed`, `roundId`, zero-based `questionIndex`, `totalQuestions`, `currentQuestion`, `participantCount`, `responseCount` and `groupStats`. The question includes only its ID and prompt until revealed and visible. Hidden rooms have `groupStats: null`. Otherwise summaries contain count, Yes/No totals, average confidence, percentage correct and overconfidence gap (percentage points), calibration bins and `overallStats` across revealed rounds. Missing numeric estimates are `null`; before reveal, Yes/No totals, correctness and confidence bins for the active round are withheld. Each forecast contributes one response to overall results. Never log or relay the private ready message.
