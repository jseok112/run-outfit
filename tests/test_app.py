import unittest
from unittest.mock import Mock, patch

import requests
from app import app, cache


class AppTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        cache.clear()

    def test_static_shell_and_security(self):
        for url in ("/", "/static/app.mjs", "/static/engine.mjs", "/static/manifest.webmanifest", "/static/icon-192.png", "/static/icon-512.png", "/health"):
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200, url)
            self.assertIn("nosniff", response.headers["X-Content-Type-Options"])
            response.close()

    def test_rejects_invalid_coordinates_without_upstream(self):
        with patch("app.requests.get") as get:
            for params in ("", "lat=nan&lon=0", "lat=0&lon=inf", "lat=91&lon=0", "lat=0&lon=-181", "lat=x&lon=y"):
                self.assertEqual(self.client.get(f"/api/forecast?{params}").status_code, 400)
            get.assert_not_called()

    def test_run_advisories_appear_between_forecast_and_outfits(self):
        with self.client.get("/") as response:
            shell = response.get_data(as_text=True)
        self.assertLess(shell.index('class="weather-panel"'), shell.index('id="run-advisories"'))
        self.assertLess(shell.index('id="run-advisories"'), shell.index('id="outfits"'))

    def test_search_validation_and_empty_results(self):
        self.assertEqual(self.client.get("/api/locations?q=a").status_code, 400)
        with patch("app.upstream", return_value={"results": []}):
            self.assertEqual(self.client.get("/api/locations?q=nowhere").json, {"results": []})

    def test_provider_failure_becomes_retryable_message(self):
        with patch("app.requests.get", side_effect=requests.Timeout):
            response = self.client.get("/api/forecast?lat=40&lon=-74")
            self.assertEqual(response.status_code, 502)
            self.assertIn("try again", response.json["error"])
            self.assertEqual(self.client.get("/api/locations?q=Brooklyn").status_code, 502)

    def test_forecasts_request_all_fields_and_use_bounded_cache(self):
        response = Mock()
        response.json.return_value = {"timezone": "America/New_York", "hourly": {"time": [100]}}
        with patch("app.requests.get", return_value=response) as get:
            first = self.client.get("/api/forecast?lat=40.7128&lon=-74.006")
            second = self.client.get("/api/forecast?lat=40.7128&lon=-74.006")
            self.assertEqual(first.status_code, 200)
            self.assertIn("fetched_at", second.json)
            get.assert_called_once()
            params = get.call_args.kwargs["params"]
            self.assertEqual(params["temperature_unit"], "fahrenheit")
            self.assertEqual(params["timeformat"], "unixtime")
            self.assertIn("shortwave_radiation", params["hourly"])
            self.assertIn("dew_point_2m", params["hourly"])
            self.assertEqual(first.headers["Cache-Control"], "no-store")


if __name__ == "__main__":
    unittest.main()
