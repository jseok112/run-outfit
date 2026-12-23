# Run outfit

A phone-first running outfit planner based on your Fahrenheit feels-like mapping. The app runs entirely on GitHub Pages, fetches Open-Meteo directly, and can sync history to a separate private GitHub repository. No backend or Devin session is required for Pages.

## Setup

```sh
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
```

## Run

```sh
python3 build_pages.py
python3 -m http.server 8000 --directory dist
```

Open http://localhost:8000. The public-only build copies an explicit asset allowlist, not the repository root or any data files. Flask/Gunicorn remains an optional development server; the setup above is only needed for its existing proxy tests. Weather needs no account or API key. The initial New York forecast is an example until you choose a location.

## GitHub Pages deployment

Set Settings → Pages → Build and deployment → Source to **GitHub Actions**. Merges to main run `.github/workflows/pages.yml` and publish `dist/`. The app uses relative assets/manifest URLs so project Pages paths work. No credentials or private data enter the build artifact.

## Private run data and phone setup

1. Keep `jseok112/run-outfit-data` **private**. The app refuses to sync if it is public; it never writes data to the app repository.
2. On [GitHub's fine-grained token page](https://github.com/settings/personal-access-tokens/new), name a token “Run outfit phone,” choose an expiration and select Resource owner **jseok112**.
3. Under Repository access choose **Only select repositories → run-outfit-data**. Under Repository permissions set **Contents → Read and write**; Metadata read access is automatic. Generate and copy the token.
4. In the app open **Settings → Private GitHub backup**, paste the token and choose **Connect and sync**. A successful status confirms the private copy is saved. The token is kept separately in this browser's localStorage, never in public source or repository data. Reconnect with a new token when it expires; Disconnect removes the local credential.
5. To move existing history, connect the old app to GitHub first so it uploads its history; connecting here merges it by run ID without changing this browser's location or mapping preferences.

### Review bot data contract

Read `runs.json` on the private data repository's default branch. It is created on first successful connection, including an empty log. The document is `{version: 1, runs: [...], deletedRuns: {runId: deletedAtMilliseconds}}`. Active runs contain:
- `id`, `created` and optional `updated` (milliseconds since epoch).
- `start` and `end` (UTC epoch seconds), `timezone`, `duration` (minutes), `effort` (`easy`/`workout`) and `location`.
- `weather` (forecast-window snapshot) and `outfit` (recommendation and reasoning).
- `feedback` (`cold`/`right`/`warm`/null), `sweat`, `note` and `actualOutfit`. The check-in uses clothing checkboxes and saves selections as a comma-separated string in `actualOutfit`; existing free-text outfits remain readable and editable.

For a post-run review use completed runs with non-null feedback, not future plans. Newest record timestamps win; deletion tombstones prevent old devices from resurrecting removed runs. Conflicting GitHub SHAs trigger a fresh read/merge/retry. Sync failures leave the local history intact and show a retry status. GitHub commit history can retain older versions after a deletion. The biweekly review schedule is separate from the app; it is not a Pages cron job.

## Checks

```sh
.venv/bin/python -m unittest discover -s tests
node --test tests/*.test.mjs
node --check static/app.mjs
python3 build_pages.py
```

Node 22 is used in CI for recommendation, sync, conflict, privacy and weather-URL tests. Pages itself serves plain HTML/CSS/ES modules.

## Scope and privacy

- Hourly Open-Meteo forecast across a selected run window, easy vs workout outfits, short weather reasoning, local history and feedback.
- Forecast time selections use the forecast location's timezone, not the phone's timezone. Instantaneous start/end temperatures are interpolated; preceding-hour rain, radiation and gust buckets are selected by overlap, with undiluted hazard maxima. No extrapolation beyond the forecast is allowed.
- [Open-Meteo's current documentation](https://open-meteo.com/en/docs) states that apparent temperature already includes solar radiation, humidity and sustained wind. Sun and dew point provide reasoning/advisories, not another temperature offset. Workout adds 12°F. These are explainable heuristics, not a physiological model.
- The home screen shows air temperature, feels-like temperature and side-by-side easy/workout outfits. Tap an outfit card to save the run and open the log; if using the example city, choose a location first. Weather metrics, start/finish conditions and reasoning live under More details. Location and run timing have compact controls; the log keeps its own tab. Reflective gear and headlamps are not recommended because the runner does not own them.
- The default adjusted feels-like bands are 25 to below 30°F (long sleeve, wind layer and leggings), 30 to below 35°F (short sleeve, wind layer and leggings), 35 to below 38°F (long sleeve and leggings), and 38 to below 60°F (long sleeve and shorts). Below 25°F, the default switches to thermal leggings. Old mappings adopt the new boundaries and merge the 38–49°F and 50–59°F bands when their outfits match. Customized tops and bottoms are retained, except for the retired ambiguous sleeve option.
- No packing suggestions: accessories are worn. A wind layer is only part of the 25 to below 35°F adjusted feels-like bands. Sustained wind of at least 15 mph for half the selected run or longer produces an advisory without adding a layer. Cold rain still calls for a wind / rain shell. A brimmed hat is recommended at a peak UV index of 6 or higher, not for wind or rain.
- The app estimates rain during the selected run by adding overlap-weighted Open-Meteo precipitation amounts (excluding periods coded as snow). At 0.30 inches or more, it suggests running indoors. A high probability alone does not trigger this advisory.
- After three rated runs of an effort type, the last twelve ratings can shift its recommendation by up to 5°F (too warm shifts lighter). Sweat feedback is recorded but does not affect the model yet.
- Runs and feedback are local first; connecting GitHub syncs them to the separate private data repository. Location/mapping preferences remain on each browser. Coordinates go directly to Open-Meteo for forecasts and are included in privately synced run snapshots. No analytics. Export, import, disconnect and local clear are in Settings. The token is excluded from exports. Clearing this browser also disconnects it but does not erase the private repository.
- Home-screen manifest and iOS icons are included. Forecasts and sync require internet access; no offline forecasts or push notifications are promised. A downloadable calendar reminder is available.
- Cycle tracking, top warmth granularity and automatic notifications remain deferred.

Weather data: [Open-Meteo](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
