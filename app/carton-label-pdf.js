// Local print fallback for browsers that ignore window.print(). All distances are
// tenths of a mm. Only the text already shown on a label and its original code
// reach the PDF renderer. The download never needs a public file or a new code.
const layouts = {
  '100x150': { height: 1500, top: 176, qr: 320, bars: 640, barHeight: 365, code: 1095, foot: 1180, lead: 105, size: 46 },
  '100x100': { height: 1000, top: 113, qr: 226, bars: 435, barHeight: 230, code: 735, foot: 790, lead: 74, size: 40 },
  a4: { height: 700, top: 85, qr: 164, bars: 300, barHeight: 149, code: 501, foot: 534, lead: 55, size: 33 },
};

function symbols(code, ink, x, y, layout) {
  if (!/^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code)) throw Error('code');
  const qr = window.QRCode.create(code, { errorCorrectionLevel: 'M' }).modules;
  const target = {};
  window.JsBarcode(target, code, { format: 'CODE128', displayValue: false, margin: 0 });
  const bars = target.encodings.map(part => part.data).join('');
  if (!/^[01]+$/.test(bars) || !qr.size) throw Error('symbols');
  // Draw runs of modules as solid vectors. Leave clear margins on both sides.
  const stripes = (bits, left, top, step, height) => {
    for (const run of bits.matchAll(/1+/g)) ink.push([left + run.index * step, top, run[0].length * step, height]);
  };
  const unit = layout.qr / qr.size;
  const top = y + (layout.top + layout.bars - layout.qr) / 2;
  for (let j = 0; j < qr.size; j++) {
    let row = '';
    for (let i = 0; i < qr.size; i++) row += qr.get(j, i) ? '1' : '0';
    stripes(row, x + 940 - layout.qr, top + j * unit, unit, unit);
  }
  stripes(bars, x + 75, y + layout.bars, 850 / bars.length, layout.barHeight);
}

function draw(ops, data, paper, position) {
  const a4 = paper === 'a4', large = paper === '100x150';
  const l = layouts[paper], x = a4 ? 50 + position % 2 * 1000 : 0, y = a4 ? 85 + Math.floor(position / 2) * l.height : 0;
  const ink = [];
  function text(value, left, baseline, w, size, align = 'left') {
    const s = String(value || '').normalize('NFC').replace(/[\u0000-\u001f\u007f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').trim();
    if (s) ops.push({ kind: 'text', s, x: x + left, y: y + baseline, w, size, align, spacing: 0 });
  }
  if (a4) {
    // Eight labels per sheet, inset crop marks remain inside the printer margins.
    for (const dx of [3, 997]) for (const dy of [3, l.height - 3]) {
      ink.push([x + dx - (dx > 500 ? 18 : 0), y + dy, 18, 2], [x + dx, y + dy - (dy > 350 ? 18 : 0), 2, 18]);
    }
  }
  const head = l.top * .67;
  text('GLOBALL CLOUD', 50, head, 372, large ? 48 : a4 ? 33 : 37);
  text('WAREHOUSE', 446, head, 190, large ? 30 : 25);
  ops.push({ kind: 'box', x: x + 665, y: y + l.top * .19, w: 285, h: l.top * .68, r: 12 });
  text(data.count, 807, head, 253, large ? 66 : a4 ? 39 : 47, 'middle');
  ink.push([x + 50, y + l.top, 900, 4], [x + 50, y + l.foot, 900, 4]);

  const coded = !!data.code;
  const center = coded ? (l.top + l.bars) / 2 : (l.top + l.foot) / 2;
  const size = coded ? l.qr * .45 : (l.foot - l.top) * .31;
  const width = coded ? 835 - l.qr : 900;
  const idX = 50 + width / 2;
  text(data.who, idX, center + size * (data.name ? .02 : .33), width, size, 'middle');
  if (data.name) text(data.name, idX, center + size * .69, width, size * .49, 'middle');
  if (coded) {
    symbols(data.code, ink, x, y, l);
    text(data.code, 500, l.code, 888, large ? 55 : a4 ? 38 : 47, 'middle');
  }
  text(data.route.replace(' → ', ' TO '), 50, l.foot + l.lead, 900, l.size);
  text(data.item, 50, l.foot + l.lead * 2, 345, l.size * .9);
  text(data.when, 950, l.foot + l.lead * 2, 520, l.size * .9, 'right');
  ops.push({ kind: 'ink', ink });
}

export async function cartonPdf(labels, paper, signal) {
  const perPage = paper === 'a4' ? 8 : 1, pages = [];
  if (!layouts[paper] || !labels.length) throw Error('labels');
  for (let i = 0; i < labels.length; i++) {
    if (i && i % 8 === 0) await new Promise(r => setTimeout(r, 0));
    if (signal.aborted) throw Error('cancelled');
    if (i % perPage === 0) pages.push({ ops: [] });
    draw(pages[pages.length - 1].ops, labels[i], paper, i % perPage);
  }
  return new Promise((resolve, reject) => {
    const worker = new Worker('/app/iraq-label-pdf-worker.js?v=20261228-cartons-1');
    const stop = () => { worker.terminate(); clearTimeout(timer); signal.removeEventListener('abort', fail); };
    const fail = () => { stop(); reject(Error('pdf')); };
    const timer = setTimeout(fail, 90000);
    signal.addEventListener('abort', fail, { once: true });
    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data }) => {
      if (data?.file?.type !== 'application/pdf' || !data.file.size) return fail();
      stop();
      resolve(data.file);
    };
    try { worker.postMessage({ kind: 'carton', paper, pages }); } catch { fail(); }
  });
}
