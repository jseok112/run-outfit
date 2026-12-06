"""Optional local development server; Pages runs the app without this proxy."""
import math
import time
from threading import Lock

import requests
from flask import Flask, jsonify, request, send_from_directory

app = Flask(__name__, static_folder="static", static_url_path="/static")
cache = {}
cache_lock = Lock()
HOURLY = ",".join([
    "temperature_2m", "apparent_temperature", "relative_humidity_2m",
    "dew_point_2m", "wind_speed_10m", "wind_gusts_10m", "precipitation_probability",
    "precipitation", "cloud_cover", "uv_index", "shortwave_radiation", "is_day", "weather_code",
])


def upstream(url, params):
    key = (url, tuple(sorted(params.items())))
    now = time.time()
    with cache_lock:
        entry = cache.get(key)
        if entry and now - entry[0] < 600:
            return entry[1]
    response = requests.get(url, params=params, timeout=(5, 20))
    response.raise_for_status()
    result = response.json()
    if result.get("error"):
        raise ValueError("Weather provider could not return a forecast.")
    with cache_lock:
        if len(cache) >= 128:
            cache.pop(next(iter(cache)))
        cache[key] = (now, result)
    return result


@app.after_request
def security_headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self'; "
        "img-src 'self' data:; connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com https://api.github.com; font-src 'self'; "
        "object-src 'none'; base-uri 'self'; form-action 'self'"
    )
    if request.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    else:
        response.headers["Cache-Control"] = "no-cache"
    return response


@app.get("/")
def index():
    return send_from_directory("static", "index.html")


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/api/locations")
def locations():
    query = request.args.get("q", "").strip()
    if not 2 <= len(query) <= 100:
        return jsonify(error="Enter at least two letters of a city or ZIP code."), 400
    try:
        result = upstream("https://geocoding-api.open-meteo.com/v1/search", {
            "name": query, "count": 6, "language": "en", "format": "json",
        })
        return {"results": [{k: item.get(k) for k in (
            "name", "admin1", "country", "latitude", "longitude", "timezone"
        )} for item in result.get("results", [])]}
    except (requests.RequestException, ValueError):
        return jsonify(error="Location search is unavailable. Try again in a moment."), 502


@app.get("/api/forecast")
def forecast():
    try:
        lat = float(request.args.get("lat", ""))
        lon = float(request.args.get("lon", ""))
        if not math.isfinite(lat) or not math.isfinite(lon) or not -90 <= lat <= 90 or not -180 <= lon <= 180:
            raise ValueError()
    except ValueError:
        return jsonify(error="Choose a valid location first."), 400
    try:
        result = upstream("https://api.open-meteo.com/v1/forecast", {
            "latitude": round(lat, 3), "longitude": round(lon, 3),
            "hourly": HOURLY, "temperature_unit": "fahrenheit", "wind_speed_unit": "mph",
            "precipitation_unit": "inch", "timezone": "auto", "timeformat": "unixtime", "forecast_days": 7,
        })
        result = dict(result)
        result["fetched_at"] = int(time.time())
        return jsonify(result)
    except (requests.RequestException, ValueError):
        return jsonify(error="We couldn't load the forecast. Check your connection and try again."), 502


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000)
