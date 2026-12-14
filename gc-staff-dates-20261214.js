/* Globall Cloud — one way to write dates in the Staff Console.
 *
 * Sorani month names with English digits, in the device's own time zone as before:
 *   GCDate.dateTime(v) -> "14 کانوونی یەکەم 2026 · 12:30"
 *   GCDate.date(v)     -> "14 کانوونی یەکەم 2026"
 *   GCDate.short(v)    -> "14/12/2026" (day first, for tight lists)
 * Built by hand: Chrome ships without Sorani (ckb/ku) locale data, so the old
 * toLocaleString('ku-IQ') fell back to English there ("Dec 14, 2026, 9:22 AM",
 * "12/14/2026" with the month first) and to Kurmanji on other browsers.
 * Loaded before the console scripts so every one of them can use it.
 * Full dates start with an invisible right-to-left mark (U+200F) so they still read
 * "day month year · time" where a style forces left-to-right (number cells, <bdi dir=ltr>);
 * without it the day jumped to the far side, next to the time.
 */
(() => {
  'use strict';
  if (window.GCDate) return;
  const MONTHS = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'];
  const PARTS = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const parts = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return Object.fromEntries(PARTS.formatToParts(date).map(({ type, value: v }) => [type, v]));
  };
  const RLM = '\u200F';
  const day = (p) => `${RLM}${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}`;
  const two = (v) => String(Number(v)).padStart(2, '0');
  const GCDate = Object.freeze({
    dateTime: (value, empty = '—') => { const p = parts(value); return p ? `${day(p)} · ${p.hour}:${p.minute}` : empty; },
    date: (value, empty = '—') => { const p = parts(value); return p ? day(p) : empty; },
    short: (value, empty = '—') => { const p = parts(value); return p ? `${two(p.day)}/${two(p.month)}/${p.year}` : empty; },
  });
  Object.defineProperty(window, 'GCDate', { value: GCDate, writable: false, configurable: false });
})();
