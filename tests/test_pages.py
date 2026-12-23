import json
import unittest
from urllib.parse import urljoin
from build_pages import ROOT, ASSETS, build


class PagesTests(unittest.TestCase):
    def test_public_artifact_has_only_assets_and_works_below_a_project_path(self):
        build()
        files = {str(p.relative_to(ROOT / "dist")) for p in (ROOT / "dist").rglob("*") if p.is_file()}
        self.assertEqual(files, {"index.html", ".nojekyll", *(f"static/{asset}" for asset in ASSETS)})
        html = (ROOT / "dist/index.html").read_text()
        self.assertIn('<dl id="mapping-rows"', html)
        for control in ('id="mapping-form"', 'id="reset-mapping"'):
            self.assertNotIn(control, html)
        self.assertNotIn('href="/static', html)
        self.assertNotIn('src="/static', html)
        manifest = json.loads((ROOT / "dist/static/manifest.webmanifest").read_text())
        base = "https://example.github.io/run-outfit/static/manifest.webmanifest"
        self.assertEqual(urljoin(base, manifest["start_url"]), "https://example.github.io/run-outfit/")
        self.assertTrue(all(urljoin(base, icon["src"]).startswith("https://example.github.io/run-outfit/static/") for icon in manifest["icons"]))


if __name__ == "__main__":
    unittest.main()
