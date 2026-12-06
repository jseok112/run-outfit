"""Build a public-only Pages artifact; never publish repository/data files."""
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
ASSETS = (
    "app.mjs", "engine.mjs", "garments.mjs", "weather.mjs", "repository.mjs",
    "style.css", "simple.css", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon.svg",
)


def build():
    destination = ROOT / "dist"
    if destination.exists():
        shutil.rmtree(destination)
    (destination / "static").mkdir(parents=True)
    shutil.copyfile(ROOT / "static/index.html", destination / "index.html")
    for asset in ASSETS:
        shutil.copyfile(ROOT / "static" / asset, destination / "static" / asset)
    (destination / ".nojekyll").touch()
    print("Built public app assets in dist/ (no personal data or credentials).")


if __name__ == "__main__":
    build()
