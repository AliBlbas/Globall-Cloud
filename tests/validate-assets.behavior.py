#!/usr/bin/env python3
"""Exercise the HTML gate without changing any real website files."""
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

VALIDATOR = Path(__file__).resolve().parents[1] / "scripts" / "validate-assets.py"


class AssetValidationTest(unittest.TestCase):
    def setUp(self):
        self.workspace = tempfile.TemporaryDirectory()
        self.addCleanup(self.workspace.cleanup)
        self.root = Path(self.workspace.name)
        (self.root / "scripts").mkdir()
        shutil.copyfile(VALIDATOR, self.root / "scripts" / VALIDATOR.name)
        self.write("sw.js", "")
        self.write("functions/_middleware.js", "")
        self.write("node_modules/@electric-sql/pglite/dist/pglite.html",
                   '<button onclick="doSomething()">Test dependency</button>')

    def write(self, path, content):
        target = self.root / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    def check(self, success, expected=""):
        result = subprocess.run(
            [sys.executable, str(self.root / "scripts" / VALIDATOR.name)],
            capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 0 if success else 1, result.stdout + result.stderr)
        self.assertIn(expected, result.stdout)

    def test_private_install_does_not_fail(self):
        self.check(True, "PASS asset integrity")

    def test_first_party_and_published_html_are_checked(self):
        for path in ("index.html", "vendor/sample.html", "public/vendor/sample.html",
                     "Build/index.html", "public/node_modules/pkg/sample.html"):
            with self.subTest(path=path):
                self.write(path, '<button onclick="doSomething()">Unsafe</button>')
                self.check(False, f"inline event attribute found: {path}")
                (self.root / path).unlink()

    def test_clean_test_dependencies_are_still_rejected_in_output(self):
        for path in ("public/node_modules/pkg/safe.html", "Build/vendor/PGlite.wasm"):
            with self.subTest(path=path):
                self.write(path, "not executable")
                self.check(False, "test dependency found in Pages output")
                (self.root / path).unlink()
                if path.startswith("public/"):
                    shutil.rmtree(self.root / "public")


if __name__ == "__main__":
    unittest.main()
