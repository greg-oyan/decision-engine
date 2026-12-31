# Decision Friction Engine

Decision Friction Engine records what you expect to happen, how sure you are, and when you'll find out. Later it shows how often you were right.

**Live:** <https://greg-oyan.github.io/decision-engine/>

![Decision Friction Engine asking why a forecast is 40 points above its own base rate](docs/screenshot.png)

## What it does

- Record a prediction, probability, and resolution date. Use the full form to capture assumptions.
- Log what happened, then compare your stated probabilities with actual outcomes.
- Practice on 25 sourced questions, including ten that fool confident people, without mixing results into your journal.
- Run a team decision session in one browser and collect forecasts before revealing the group result.

**Why it matters:** most people never learn whether their "80% sure" is right 80% of the time. Writing the number down first makes it possible to find out and get better.

## Status

The public app supports the decision journal, calibration, Practice with 25 sourced questions, and single-browser Teams. Live Rooms are hidden by default (add `?live=1`) and require a [separate room server](docs/LIVE_ROOMS.md). The journal does not sync across devices, and email reminders are not enabled.

## Run it locally

With Git and Python 3:

```sh
git clone https://github.com/greg-oyan/decision-engine
cd decision-engine
python3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://127.0.0.1:8000/> in your browser. No build is needed to run the app.

## Limits, credits, and license

- The journal stays in this browser. Export a JSON backup before clearing site data.
- Calibration uses resolved yes-or-no forecasts. A small sample cannot tell you much about your calibration.
- Created by [Greg Oyan](https://greg-oyan.github.io/). See the [citation file](CITATION.cff). No project-wide software license is specified.
- See the [project reference](docs/README_REFERENCE.md) for more about the design, testing, and optional deployment.
