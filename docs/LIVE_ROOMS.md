# Live rooms

Live rooms are off by default. The journal and practice pages work without a room server, including on static GitHub Pages. A room never reads or uploads your journal.

## Local or LAN setup

With Node.js 24 and Python 3, run these from the repository in separate terminals:

```sh
npm run room-server
python3 -m http.server 8080 --bind 127.0.0.1
```

At <http://127.0.0.1:8080/>, choose **Live Room**, enter `ws://127.0.0.1:8787`, select a pack, and choose **Open Room**. To join on real phones on the same trusted network, bind both servers to `0.0.0.0`, load the app at the computer's actual LAN address, and use that same LAN address in the room server field. For example, replace `127.0.0.1` in both addresses with your computer's LAN IP; phones cannot connect to the host using a loopback URL. Allow the two ports on your local firewall only where needed.

Share the QR or join link with the room and open **Big Screen** in a separate window for projection. Reveal closes voting and shows the sourced answer. Pause suspends voting; Hide suppresses the question, answer and aggregates on the screen and suspends voting until Show. Next advances after reveal; Reset clears all votes and restarts the pack without changing the code.

## Privacy and limits

There are no accounts or names. The server keeps anonymous session tokens and answers in memory; the room payload and **Export group results** contain summaries, not tokens or individual records. The reports describe the room, not a general population, and in a very small room the summaries can reveal an individual contribution. The link grants access to its room, so share it privately. It is not intended for sensitive forecasts or as an authentication boundary for an organization.

Keep the host tab open: it reconnects with its in-memory credential after Wi-Fi loss, but closing or reloading the tab discards that credential. Connected phones reconnect without adding a duplicate participant. Counts indicate sessions that joined, not current connections or unique people. Server restarts lose rooms; a room with no connected clients and no activity is removed after 12 hours. Export before leaving if you want to keep a copy. No vote or other UI content is written to logs by this server.

## Self-host or adapt

| Option | Monthly cost | Notes |
| --- | --- | --- |
| Existing computer, LAN | $0 additional service cost | Intended for workshops on a trusted network; no signup. |
| Existing self-hosted machine with TLS proxy | $0 additional service cost if you already operate the machine, proxy and domain | Proxy the WebSocket upgrade at `/rooms`. HTTPS sites such as GitHub Pages need a `wss://` endpoint. Bind Node to loopback behind the proxy, restrict to your intended origins with `ROOM_ORIGINS`, and restrict network access or rate-limit at the proxy as appropriate. |
| Cloudflare Worker + Durable Object design | $0/month within the free-tier quotas | Optional design only: a Worker accepts upgrades and routes room codes to one Durable Object per room; the object authorizes host/participant actions, stores round state, and fans out aggregate snapshots via WebSocket hibernation. Implement and measure this separately; the Node server does not deploy there unchanged. See [Durable Objects pricing and limits](https://developers.cloudflare.com/durable-objects/platform/pricing/). Nothing has been provisioned. |

`HOST` defaults to `127.0.0.1`; `PORT` defaults to `8787`. `ROOM_ORIGINS` optionally lists comma-separated browser origins (including scheme and port). The allowlist is a browser-origin control, not authentication. The built-in `GET /health` endpoint returns plain `ok`.

## Question packs

A pack is a JSON object with a unique lowercase `id`, `title`, `description`, `status` and a `questions` array. Each question has a unique lowercase `id`, `prompt`, boolean `yes`, `explanation`, `source`, an HTTPS `url`, and a `date` in YYYY-MM-DD. The date is the documented event date, end of fieldwork, or publication date, depending on the source. See [the draft JSON](../data/question-packs/other-side-enemy.json) for the format. Calibration basics reuses the original Practice questions.

The other-side-enemy pack is **proposed / pending Greg's approval**. It does not appear in the default selector. Preview it explicitly via `?showPendingPacks=1`; to play it in a private preview, also start a private server using `ALLOW_PENDING_PACKS=1 npm run room-server`. Do not enable that flag on a public room server.

Run `npm run test:load` to test 300 simulated phones and a separate screen on loopback. It measures both submission fan-in and host-reveal latency at the screen client; it does not measure venue Wi-Fi or browser paint time.
