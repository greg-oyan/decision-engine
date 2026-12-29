# Decision Friction Engine

This reference preserves the previous README. For current setup and status, see the [project README](../README.md). The journal does not need a backend; optional live rooms need a room server.

Created by [Greg Oyan](https://greg-oyan.github.io/) · [Citation](../CITATION.cff)

**Force System 2 thinking. Track your forecast calibration over time.**

Most bad decisions aren't made — they're slid into. This app adds deliberate friction to consequential decisions: before you commit, it makes you state a measurable claim, assign a probability, name your assumptions, and set a resolution date. Then it scores you against reality.

Over time, the analytics view answers the question almost nobody can answer about themselves: **when you say you're 80% sure, how often are you actually right?**

## Why this exists

Forecast calibration is one of the most learnable and least practiced skills in decision-making. The research (Tetlock's superforecasting work, Kahneman's System 1/System 2 framing) is clear that people improve when they make explicit probabilistic claims and confront the outcomes. Almost no one has a tool that makes that loop a habit. This is that tool — deliberately simple, no account, no backend.

## Features

- **New Entry** — structure a decision as a measurable claim with a probability, confidence rationale, and resolution date
- **My Decisions** — open ledger of pending and resolved claims
- **Analytics** — calibration tracking: stated confidence vs. realized outcomes
- Single-page vanilla JavaScript app, no build step, data stored locally

## Running it

Open `index.html` in a browser. That's it.

## Built with

Vanilla HTML/CSS/JS, built with AI coding tools as part of a broader exploration of decision quality and judgment under uncertainty.

## Who it's for

People who want to record what they expect to happen before a decision and compare those forecasts with what actually happened.

![My Decisions view with an empty journal, filters, and the Export data button](../screenshots/my-decisions-390.png)

## Testing & CI

To serve the app locally, run `python3 -m http.server 8080` and open <http://localhost:8080/>.
For the checks, use Node.js 24 and Python 3:

```sh
npm ci
npx playwright install --with-deps chromium
npm run lint
npm run test:unit
npm run build
npm test
npm run audit:prod
```

GitHub Actions runs these checks on pull requests and pushes to `master`. The build copies the static app into `dist/`; no transpilation or bundling is needed.

## Limits

- Decisions stay in this browser and are tied to this site's address. Clearing site data removes both the journal and its automatic browser backup. Use **My Decisions → Export data** to keep a JSON copy somewhere private. **Import JSON** merges entries without replacing existing decision IDs.
- The chart library loads from a CDN. If it cannot load, the app still works when the page is available, and the calibration table remains available.
- Calibration is based on your resolved binary forecasts. The table shows 95% Wilson intervals; the chart appears after five such resolutions. Small samples are inconclusive. Practice forecasts are separate from your decision journal.
- Sync and email reminders are off. See [optional deployment design and costs](SYNC_AND_REMINDERS.md).

## Optional live rooms

Host an anonymous calibration exercise for a group: participants join on phones by QR code, and the big screen compares room confidence with actual accuracy. Rooms are off by default and do not need an account or a paid service. See [local setup, deployment options and limits](LIVE_ROOMS.md) and the [reusable room-client API](ROOM_CLIENT_API.md). Run `npm run test:load` to measure a 300-phone room.

## Team decisions

The **Teams** tab supports a facilitated session on one trusted browser. Collect forecasts before displaying group probabilities, keep a shared assumption list, and review the outcome without individual rankings. See the [team workflow, export options, and privacy limits](TEAMS.md).
