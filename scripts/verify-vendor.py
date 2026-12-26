"""Check the browser's SRI pins and local copies of classic worker dependencies."""
import base64
import hashlib
from html.parser import HTMLParser
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
SDK = '/vendor/supabase-2.120.0.js'
EXCEL = '/vendor/xlsx-0.20.3.full.min.js'
PINNED = {
    'index.html': [('script', SDK)],
    'staff-os-v5.html': [
        ('link', SDK),
        ('script', '/vendor/qrcode-1.5.1.js'),
        ('script', '/vendor/JsBarcode-3.11.6.all.min.js'),
    ],
}
DYNAMIC = {
    'staff-os-entry-loader-20261124.js': (SDK, 'if (checkReady === hasSdk) script'),
    'gc-media-20261214.js': (EXCEL, 'if (src === XLSX_SRC) s'),
    'gc-staff-customer-onboarding-20261213.js': (EXCEL, 's'),
    'gc-label-reader-20261211.js': ('/vendor/zxing-browser-0.2.1.min.js', 'if (src === ZXING_SRC) s'),
}


def digest(url):
    contents = (ROOT / url.lstrip('/')).read_bytes()
    return 'sha384-' + base64.b64encode(hashlib.sha384(contents).digest()).decode()


class IntegrityTags(HTMLParser):
    def __init__(self):
        super().__init__()
        self.pins = []

    def handle_starttag(self, tag, attributes):
        fields = dict(attributes)
        if tag == 'script' or (tag == 'link' and fields.get('as') == 'script'):
            url = (fields.get('src') or fields.get('href') or '').split('?', 1)[0]
            if url.startswith('/vendor/'):
                self.pins.append((tag, url, fields.get('integrity')))


def verify():
    for name, pins in PINNED.items():
        parser = IntegrityTags()
        parser.feed((ROOT / name).read_text())
        if parser.pins != [(tag, url, digest(url)) for tag, url in pins]:
            sys.exit(f'{name}: vendor script, preload or integrity pin differs')
    for name, (url, prefix) in DYNAMIC.items():
        source = (ROOT / name).read_text()
        if repr(url) not in source or f"{prefix}.integrity = '{digest(url)}';" not in source:
            sys.exit(f'{name}: verify integrity before loading {url}')
    # importScripts() and workers do not take an integrity attribute.
    worker_files = set()
    for line in (ROOT / 'scripts/worker-assets.sha256').read_text().splitlines():
        checksum, filename = line.split()
        if hashlib.sha256((ROOT / filename).read_bytes()).hexdigest() != checksum:
            sys.exit(f'{filename}: unexpected worker dependency')
        worker_files.add(filename)
    tagged = {url for pins in PINNED.values() for _, url in pins} | {url for url, _ in DYNAMIC.values()}
    shipped = {str(p.relative_to(ROOT)) for p in (ROOT / 'vendor').rglob('*')
               if p.suffix in {'.js', '.wasm', '.gz'}}
    if shipped != worker_files | {u.lstrip('/') for u in tagged}:
        sys.exit('An executable vendor dependency was added or removed without updating its pin')
    print(f'Verified {len(tagged)} browser libraries and {len(worker_files)} worker assets')


if __name__ == '__main__':
    verify()
