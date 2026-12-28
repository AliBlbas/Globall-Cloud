// Runs inside the page: pass it to page.evaluate() with a selector.
// Every visible text inside the matched elements whose contrast with what is behind it is
// below WCAG AA: 4.5:1, or 3:1 for large text. A semi-transparent background is composited
// over the one beneath it, and a gradient counts as each of its colour stops.
// Buttons and links that show only an icon count too, at 3:1 for the icon.
export function unreadableIn(rootsSelector) {
  // Computed colours come as rgb()/rgba(), or as color(srgb …) where a colour was mixed.
  // Any other form is reported, never guessed.
  const parse = c => {
    const s = String(c);
    let m = s.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }
    m = s.match(/^color\(srgb ([^)]+)\)$/);
    if (m) {
      const p = m[1].split(/[\s/]+/).filter(Boolean).map(Number);
      return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 };
    }
    throw new Error('colour not understood: ' + s);
  };
  const over = (top, bottom) => {
    const a = top.a + bottom.a * (1 - top.a);
    const mix = k => (top[k] * top.a + bottom[k] * bottom.a * (1 - top.a)) / a;
    return { r: mix('r'), g: mix('g'), b: mix('b'), a };
  };
  const lum = c => {
    const f = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
    return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b);
  };
  const ratio = (x, y) => (Math.max(lum(x), lum(y)) + .05) / (Math.min(lum(x), lum(y)) + .05);
  const layers = img => {
    const out = []; let depth = 0, cur = '';
    for (const ch of img) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map(l => (l.match(/(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^)]+\)/g) || []).map(parse)).filter(stops => stops.length);
  };
  const behind = el => {
    const stack = [];
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      const base = parse(cs.backgroundColor);
      const images = cs.backgroundImage !== 'none' && !/url\(/.test(cs.backgroundImage) ? layers(cs.backgroundImage) : [];
      if (images.length || (base && base.a > 0)) stack.push({ base: base && base.a > 0 ? base : null, images });
      if ((base && base.a >= .999) || images.some(stops => stops.every(s => s.a >= .999))) break;
    }
    let colours = [parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 }];
    if (colours[0].a < .999) colours = [{ r: 255, g: 255, b: 255, a: 1 }];
    for (let i = stack.length - 1; i >= 0; i--) {
      let next = colours.map(c => (stack[i].base ? over(stack[i].base, c) : c));
      for (let j = stack[i].images.length - 1; j >= 0; j--) next = next.flatMap(c => stack[i].images[j].map(s => over(s, c)));
      colours = next;
    }
    return colours;
  };
  const visible = el => el.checkVisibility
    ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    : el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const roots = [...document.querySelectorAll(rootsSelector)];
  if (!roots.length) return ['nothing matches ' + rootsSelector];
  const problems = [];
  for (const root of roots) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.matches('button,a[href]') && !el.disabled && !el.innerText.trim() && visible(el)) {
        const icon = [...el.querySelectorAll('svg')].find(visible);
        if (icon) {
          const name = `icon ${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} (${el.getAttribute('aria-label') || 'no label'})`;
          try {
            const ink = parse(getComputedStyle(icon).color);
            const worst = Math.min(...behind(el).map(bg => ratio(ink.a < 1 ? over(ink, bg) : ink, bg)));
            if (worst < 3) problems.push(`${name} ${worst.toFixed(2)}:1`);
          } catch (error) { problems.push(`${name} ${error.message}`); }
        }
      }
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.trim()).join(' ').trim();
      if (!text || el.closest('svg') || el.disabled || !visible(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.webkitBackgroundClip === 'text') continue; // gradient text has no single ink colour
      const size = parseFloat(cs.fontSize), bold = Number(cs.fontWeight) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      const name = `«${text.slice(0, 40)}» ${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).join('.')}`;
      try {
        const ink = parse(cs.color);
        const worst = Math.min(...behind(el).map(bg => ratio(ink.a < 1 ? over(ink, bg) : ink, bg)));
        if (worst < need) problems.push(`${name} ${worst.toFixed(2)}:1`);
      } catch (error) { problems.push(`${name} ${error.message}`); }
    }
  }
  return problems;
}

// A badge says by its colour whether something is good (mint), waits (warn) or is wrong (red), and it
// lies on the colour of the page: no bright boxes in the dark theme.
export function wrongBadgesIn(rootsSelector) {
  const dark = document.documentElement.dataset.gcTheme !== 'light';
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const mix = (colours) => {
    for (const colour of colours) { pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); }
    return [...pen.getImageData(0, 0, 1, 1).data];
  };
  const problems = [];
  for (const el of document.querySelectorAll(`:is(${rootsSelector}) .pill`)) {
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const under = [];
    for (let e = el; e; e = e.parentElement) under.unshift(getComputedStyle(e).backgroundColor);
    const ink = mix([getComputedStyle(el).color]), [r, g, b] = ink, paper = mix(['#fff', ...under]);
    const bright = .3 * paper[0] + .59 * paper[1] + .11 * paper[2];
    const right = el.matches('.red') ? r > g + 40 && r > b + 40
      : el.matches('.warn') ? r > b + 40 && g > b : !el.matches('.mint') || g > r + 40;
    const name = `«${el.textContent.trim().slice(0, 40)}» ${el.className.trim()}`;
    if (!right) problems.push(`${name} written in ${ink.slice(0, 3)}`);
    if (dark ? bright > 90 : bright < 200) problems.push(`${name} on ${paper.slice(0, 3)}`);
  }
  return [...new Set(problems)];
}

// Kurdish and Arabic letters join, so extra spacing or a code font pulls words apart.
export function brokenKurdishType(rootsSelector) {
  const problems = [];
  for (const root of document.querySelectorAll(rootsSelector)) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const text = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue.trim()).join(' ').trim();
      if (!/[\u0600-\u06FF]{2}/.test(text) || !el.checkVisibility({ checkOpacity:true, checkVisibilityCSS:true })) continue;
      const cs = getComputedStyle(el);
      const spacing = parseFloat(cs.letterSpacing) || 0;
      const codeFont = /^"?(JetBrains Mono|ui-monospace|SFMono|Menlo|Consolas|Courier|monospace)/i.test(cs.fontFamily);
      if (Math.abs(spacing) > .1 || codeFont) problems.push(`«${text.slice(0,40)}» letter-spacing ${cs.letterSpacing}${codeFont ? ', code font' : ''}`);
    }
  }
  return problems;
}

// Every visible place that still shows the daytime teal, for a page whose night colours are
// navy and gold: text, icons, surfaces, lines, shadows, and what CSS draws before and after.
export function tealIn(rootsSelector) {
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const read = colour => {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = '#000';
    pen.fillStyle = colour;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const isTeal = colour => {
    const [r, g, b, a] = read(colour), top = Math.max(r, g, b), low = Math.min(r, g, b), spread = top - low;
    if (a < .1 || top < 90 || spread / top < .3) return false;
    const hue = top === r ? ((g - b) / spread + 6) % 6 : top === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
    return hue * 60 >= 165 && hue * 60 <= 200;
  };
  const colours = text => text.match(/(?:rgba?|color|oklab|oklch|lab|lch)\([^()]+\)/g) || [];
  const problems = [];
  for (const root of document.querySelectorAll(rootsSelector)) {
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      for (const part of ['', '::before', '::after']) {
        const cs = getComputedStyle(el, part || null);
        if (part && (cs.content === 'none' || cs.content === 'normal' || cs.display === 'none')) continue;
        const own = part || el.closest('svg') || [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim());
        const found = {
          text: own && !el.closest('svg') ? [cs.color] : [],
          icon: el instanceof SVGGeometryElement || el instanceof SVGTextElement || el.localName === 'use' ? [cs.fill, cs.stroke] : [],
          surface: [cs.backgroundColor, ...colours(cs.backgroundImage)],
          line: ['Top', 'Right', 'Bottom', 'Left'].filter(side => parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none')
            .map(side => cs[`border${side}Color`]),
          shadow: colours(cs.boxShadow),
          tick: el.matches('input[type=checkbox],input[type=radio]') && cs.accentColor !== 'auto' ? [cs.accentColor] : [],
        };
        for (const [what, list] of Object.entries(found)) {
          const teal = list.find(colour => colour && colour !== 'none' && !colour.startsWith('url(') && isTeal(colour));
          if (teal) problems.push(`${what} of ${el.localName}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : ''}${part} ${teal}`);
        }
      }
    }
  }
  return [...new Set(problems)];
}

// The page's own ink colours against its own paper colours, below 7:1 (WCAG AAA).
export function weakInk({ inks, papers }) {
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const light = name => {
    pen.fillStyle = '#f0f';
    pen.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b;
  };
  return inks.flatMap(ink => papers.map(paper => {
    const [x, y] = [light(ink), light(paper)].sort((a, b) => b - a), ratio = (x + .05) / (y + .05);
    return ratio < 7 ? `${ink} on ${paper} ${ratio.toFixed(2)}:1` : '';
  })).filter(Boolean);
}

// Example text inside empty fields, below 4.5:1 against the field itself.
export function faintPlaceholdersIn(rootsSelector) {
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const over = (colours) => {
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, 1, 1);
    for (const colour of colours) { pen.fillStyle = colour; pen.fillRect(0, 0, 1, 1); }
    const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map(v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const problems = [];
  for (const root of document.querySelectorAll(rootsSelector)) {
    for (const el of root.querySelectorAll('input[placeholder],textarea[placeholder]')) {
      if (el.value || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const field = getComputedStyle(el), stops = field.backgroundImage.match(/(?:rgba?|color|oklab|oklch)\([^()]+\)/g) || [field.backgroundColor];
      const page = getComputedStyle(document.body).backgroundColor;
      const worst = Math.min(...stops.map(stop => {
        const paper = over([page, stop]), ink = over([page, stop, getComputedStyle(el, '::placeholder').color]);
        return (Math.max(ink, paper) + .05) / (Math.min(ink, paper) + .05);
      }));
      if (worst < 4.5) problems.push(`«${el.placeholder.slice(0, 40)}» example text ${worst.toFixed(2)}:1`);
    }
  }
  return problems;
}
