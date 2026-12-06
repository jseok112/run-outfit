# Run outfit

A phone-first running outfit planner based on your own Fahrenheit feels-like mapping. Flask serves a dependency-free browser app and proxies Open-Meteo; outfit math and personal run data stay in the browser.

## Setup

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## Run

```sh
.venv/bin/gunicorn --bind 0.0.0.0:8000 --workers 2 --threads 4 --timeout 45 app:app
```

Open http://localhost:8000. No API keys or accounts are required. Location lookup and weather require internet access. The initial New York forecast is explicitly an example location until you choose one.

## Checks

```sh
.venv/bin/python -m unittest discover -s tests
node --test tests/engine.test.mjs
```

Node 18+ is only needed for the recommendation tests, not for serving the app.

## Scope and privacy

- Hourly Open-Meteo forecast across a selected run window, easy vs workout outfits, short weather reasoning, local history and feedback.
- Forecast time selections use the forecast location's timezone, not the phone's timezone. Instantaneous start/end temperatures are interpolated; preceding-hour rain, radiation and gust buckets are selected by overlap, with undiluted hazard maxima. No extrapolation beyond the forecast is allowed.
- [Open-Meteo's current documentation](https://open-meteo.com/en/docs) states that apparent temperature already includes solar radiation, humidity and sustained wind. Sun and dew point provide reasoning/advisories, not another temperature offset. Workout adds 12°F. These are explainable heuristics, not a physiological model.
- The home screen shows air temperature, feels-like temperature and side-by-side easy/workout outfits. Tap an outfit card to save the run and open the log; if using the example city, choose a location first. Weather metrics, start/finish conditions and reasoning live under More details. Location and run timing have compact controls; the log keeps its own tab. Reflective gear and headlamps are not recommended because the runner does not own them.
- No packing suggestions: accessories are worn. A wind layer is only recommended below 60°F adjusted feels-like when sustained wind is at least 15 mph for half the selected run or longer, including interpolated partial hours. A cold-rain shell may also be worn. Wind layers are weather-controlled, not part of the editable top/bottom mapping; old saved mappings and logs remain intact.
- After three rated runs of an effort type, the last twelve ratings can shift its recommendation by up to 5°F (too warm shifts lighter). Sweat feedback is recorded but does not affect the model yet.
- Run history, feedback, preferences and selected location stay in localStorage on this browser. Location coordinates go to this server and Open-Meteo only to fetch forecasts; the server keeps a bounded in-memory weather cache, not a personal database. No analytics. Export and clear are in Settings. Clearing browser data or changing devices loses local history unless exported. Export is JSON for safekeeping, with no import UI in v1.
- Home-screen manifest and iOS icons are included. Devin's authenticated proxy blocks service workers: no offline mode or push notifications are promised. A downloadable calendar reminder is available instead.
- Cycle tracking, top warmth granularity, cloud sync and automatic notifications are intentionally not in v1.

Weather data: [Open-Meteo](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
