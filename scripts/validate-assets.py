#!/usr/bin/env python3
"""Validate first-party assets referenced by the service worker and HTML middleware."""
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]
errors: list[str] = []

sw = (root / "sw.js").read_text(encoding="utf-8")
static_prefix = sw.split("const BROWSER_COMPAT_CSS=", 1)[0]
assets = re.findall(r"'(/[^']+)'", static_prefix)
for asset in assets:
    path = asset.split("?", 1)[0].lstrip("/")
    if path and not (root / path).is_file():
        errors.append(f"service-worker asset is missing: {asset}")

middleware = (root / "functions" / "_middleware.js").read_text(encoding="utf-8")
for asset in re.findall(r'''(?:href|src)=["'](/[^?"']+)''', middleware):
    # Middleware also contains internal route destinations such as /staff and
    # /#auth; those are not static asset paths and are intentionally omitted.
    if "#" in asset or Path(asset).suffix == "":
        continue
    if not (root / asset.lstrip("/")).is_file():
        errors.append(f"middleware asset is missing: {asset}")

# Only the root dependency installation is private tooling. Keep scanning
# vendor files and both generated output directories, even if they contain
# an accidentally copied node_modules subtree.
for html_path in root.rglob("*.html"):
    relative = html_path.relative_to(root)
    if ".git" in relative.parts or relative.parts[0] == "node_modules":
        continue
    html = html_path.read_text(encoding="utf-8", errors="ignore")
    if re.search(r"\s+on(?:click|change|submit|keydown|keyup|input|load|error|focus|blur|mouseover|mouseout)\s*=", html, re.I):
        errors.append(f"inline event attribute found: {html_path.relative_to(root)}")

# The Pages output must never include the database test runtime or its
# dependency installation. This also catches accidental copying via app/vendor.
for output_name in ("public", "Build"):
    output = root / output_name
    if not output.is_dir():
        continue
    for path in output.rglob("*"):
        if path.name == "node_modules" or "pglite" in path.name.lower():
            errors.append(f"test dependency found in Pages output: {path.relative_to(root)}")

if errors:
    for error in errors:
        print(f"FAIL {error}")
    sys.exit(1)

print(f"PASS asset integrity ({len(assets)} service-worker assets; middleware and HTML surfaces checked)")
