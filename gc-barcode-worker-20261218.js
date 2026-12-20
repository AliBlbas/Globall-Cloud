// Isolate barcode decoding and its WebAssembly permission from the staff page.
// Only the local reader is loaded. Pixel buffers stay on this device.
'use strict';
const base = '/vendor/zxing-wasm-3.1.9/';
// Start both same-origin requests together. On a transient fetch failure
// the library can still load the WASM normally using its own streaming path.
const ready = (async () => {
  const binary = fetch(base + 'zxing_reader.wasm')
    .then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
  importScripts(base + 'reader.js');
  const wasmBinary = await binary;
  return ZXingWASM.prepareZXingModule({
    overrides: { locateFile: () => base + 'zxing_reader.wasm', ...(wasmBinary ? { wasmBinary } : {}) },
    fireImmediately: true,
  });
})();
ready.then(() => postMessage({ ready: true }), () => postMessage({ ready: false }));
self.onmessage = async ({ data: { id, pixels, width, height, thorough, probe = false } }) => {
  try {
    await ready;
    const image = { data: pixels, width, height };
    const options = {
      // [] enables all readable linear and matrix formats. Always scan
      // outside the centre too. On a shipping label the QR may be central
      // while the linear waybill sits at the very top or bottom.
      formats: [], maxNumberOfSymbols: 10, tryRotate: true, tryDownscale: true,
      tryHarder: true, tryInvert: thorough, textMode: 'Plain',
    };
    // Only a preliminary linear sighting. This result is never
    // delivered directly. Confirmations retain the full reader above.
    if (probe) {
      options.formats = ['AllLinear'];
      options.tryDownscale = false;
    }
    const codes = await ZXingWASM.readBarcodes(image, options);
    // The library's tryInvert covers selected matrix formats only. On a
    // thorough pass without a linear or PDF read, also try white bars on
    // dark stock. Mutate the transferred copy only, never the OCR frame.
    if (thorough && !codes.some(c => ZXingWASM.LINEAR_BARCODE_FORMATS.includes(c.format) || c.format.endsWith('PDF417'))) {
      for (let i = 0; i < pixels.length; i += 4) {
        pixels[i] ^= 255; pixels[i + 1] ^= 255; pixels[i + 2] ^= 255;
      }
      const inverted = await ZXingWASM.readBarcodes(image, {
        ...options, tryInvert: false, formats: ['AllLinear', 'PDF417', 'CompactPDF417', 'MicroPDF417'],
      });
      codes.push(...inverted);
    }
    postMessage({ id, codes: codes.filter(c => c.isValid && c.text.length <= 2048)
      .map(c => ({ rawValue: c.text, format: c.format, gs1: c.contentType === 'GS1', orientation: c.orientation,
        corners: Object.values(c.position).map(p => [p.x / width, p.y / height]) })) });
  } catch {
    postMessage({ id, error: true });
  }
};
