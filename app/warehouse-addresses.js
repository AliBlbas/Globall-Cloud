// The warehouse addresses, one place at a time. Every line is copied with one tap and carries the customer's
// own GC code. The lines come from gc_warehouse_addresses; a place without lines never shows an address.
const words = {
  places: ['کۆگا هەڵبژێرە', 'اختر المستودع', 'Choose a warehouse'],
  shop: ['لە SHEIN یان هەر فرۆشگایەکی تر، ناونیشان بەم شێوەیە پڕ بکەوە. دەست لە هەر دێڕێک بدە، کۆپی دەبێت.', 'في SHEIN أو أي متجر آخر، املأ العنوان هكذا. المس أي سطر لنسخه.', 'At SHEIN or any other shop, fill in the address like this. Tap a line to copy it.'],
  seller: ['ئەم ناونیشانە بنێرە بۆ فرۆشیارەکەت لە چین. کۆدی خۆتی لەسەرە.', 'أرسل هذا العنوان إلى البائع في الصين. رمزك مكتوب فيه.', 'Send this address to your seller in China. Your code is in it.'],
  office: ['لێرە بارەکەت وەردەگریت.', 'هنا تستلم شحنتك.', 'This is where you collect your shipment.'],
  call: ['پێش هاتن پەیوەندی بکە.', 'اتصل قبل الحضور.', 'Call before you come.'],
  code: ['ئەمە کۆدەکەتە. بەبێ ئەم کۆدە کۆگا نازانێت کاڵاکە هی کێیە.', 'هذا رمزك. بدونه لا يعرف المستودع لمن البضاعة.', 'This is your code. Without it the warehouse cannot tell whose goods they are.'],
  pick: ['لە لیستەکە هەڵیبژێرە', 'اختره من القائمة', 'Choose it from the list'],
  copy: ['کۆپیکردن', 'نسخ', 'Copy'],
  copied: ['کۆپی کرا', 'تم النسخ', 'Copied'],
  copyAll: ['کۆپیکردنی هەموو ناونیشانەکە', 'نسخ العنوان كاملًا', 'Copy the whole address'],
  copySeller: ['کۆپیکردن بۆ فرۆشیار', 'نسخ للبائع', 'Copy for the seller'],
  allCopied: ['هەموو ناونیشانەکە کۆپی کرا.', 'تم نسخ العنوان كاملًا.', 'The whole address is copied.'],
  note: ['ئەم داواکارییەش لەگەڵیدا دەچێت: فرۆشیار ناو و ژمارەی کاڵاکە بنووسێت، و ئایا باتری، شلە یان کرێمی تێدایە. ئەگەر ڕوون نەبێت، لەوانەیە کۆگا وەرینەگرێت.', 'يُرسل معه هذا الطلب: أن يكتب البائع اسم البضاعة وعددها، وهل فيها بطارية أو سائل أو كريم. إن لم يكن ذلك واضحًا قد يرفضها المستودع.', 'This request goes with it: the seller writes what the goods are, how many, and whether there is a battery, liquid or cream inside. If that is not clear the warehouse may refuse them.'],
  about: ['زانیاری کۆگا', 'معلومات المستودع', 'About this warehouse'],
  hours: ['کاتی کارکردن', 'ساعات العمل', 'Opening hours'],
  closed: ['{days} داخراوە', 'مغلق: {days}', 'Closed: {days}'],
  map: ['کردنەوە لە Google Maps', 'فتح في Google Maps', 'Open in Google Maps'],
  next: ['کڕیت؟ ژمارەی تراکینگەکەی تۆمار بکە', 'اشتريت؟ سجّل رقم التتبع', 'Bought something? Add its tracking number'],
  ask: ['پێش کڕین پرسیارمان لێ بکە', 'اسألنا قبل الشراء', 'Ask us before you buy'],
  askPlace: ['ناونیشانی ئەم کۆگایە لە ستافەکەمان وەربگرە.', 'احصل على عنوان هذا المستودع من فريقنا.', 'Our team will give you the address of this warehouse.'],
  unavailable: ['ناونیشانی داواکراو بەردەست نییە', 'العنوان المطلوب غير متاح', 'The requested address is unavailable'],
  check: ['پێش ناردنی بار پەیوەندی بە ستاف بکە.', 'تواصل مع فريقنا قبل إرسال البضاعة.', 'Contact our team before shipping your goods.'],
  askCode: ['هێشتا کۆدی GC بۆ هەژمارەکەت دانەنراوە. بەبێ کۆد کاڵاکەت نادۆزرێتەوە.', 'ليس لحسابك رمز GC بعد. بدون الرمز لا يمكن التعرف على بضاعتك.', 'Your account has no GC code yet. Without a code your goods cannot be recognised.'],
  message: ['نامە بۆ ستاف', 'مراسلة الفريق', 'Message our team'],
  wait: ['چاوەڕێ بکە…', 'يرجى الانتظار…', 'Please wait…'],
  fail: ['ناونیشانەکان بار نەبوون.', 'تعذّر تحميل العناوين.', 'The addresses could not be loaded.'],
  retry: ['دووبارە هەوڵ بدەوە', 'حاول مجددًا', 'Try again'],
};
const DAYS = [['یەکشەممە', 'الأحد', 'Sunday'], ['دووشەممە', 'الاثنين', 'Monday'], ['سێشەممە', 'الثلاثاء', 'Tuesday'], ['چوارشەممە', 'الأربعاء', 'Wednesday'],
  ['پێنجشەممە', 'الخميس', 'Thursday'], ['هەینی', 'الجمعة', 'Friday'], ['شەممە', 'السبت', 'Saturday']];
// The name of a place and what it is for. A place that is not known here shows the name staff gave it.
const OFFICE = 'erbil';
const PLACES = {
  dubai: [['دوبەی', 'دبي', 'Dubai'], ['وشکانی و ئاسمانی', 'بري وجوي', 'Land and air']],
  'china-air': [['چین', 'الصين', 'China'], ['ئاسمانی', 'جوي', 'By air']],
  'china-sea': [['چین', 'الصين', 'China'], ['دەریایی', 'بحري', 'By sea']],
  usa: [['ئەمریکا', 'أمريكا', 'USA'], ['ئاسمانی', 'جوي', 'By air']],
  erbil: [['هەولێر', 'أربيل', 'Erbil'], ['وەرگرتنی بار', 'استلام الشحنة', 'Collect a shipment']],
};
const LABELS = {
  country: ['وڵات', 'الدولة', 'Country'], first: ['ناوی یەکەم', 'الاسم الأول', 'First name'], family: ['ناوی خۆت', 'اسمك', 'Your name'],
  phone: ['ژمارەی مۆبایل', 'رقم الهاتف', 'Phone'], emirate: ['ئیمارات', 'الإمارة', 'Emirate'], city: ['شار', 'المدينة', 'City'],
  district: ['ناوچە', 'المنطقة', 'District'], street: ['ناوی شەقام', 'اسم الشارع', 'Street'], building: ['ژمارەی باڵەخانە یان کۆگا', 'رقم البناية أو المستودع', 'Building'],
  detail: ['ناونیشانی ورد', 'العنوان التفصيلي', 'Detailed address'], postcode: ['پۆست کۆد', 'الرمز البريدي', 'Postcode'],
  receiver: ['وەرگر', 'المستلم', 'Receiver'], address: ['ناونیشان', 'العنوان', 'Address'],
};
const lang = () => window.GCLocale?.lang || 'ckb';
const say = (texts) => texts[{ ckb: 0, ar: 1, en: 2 }[lang()] ?? 0];
const t = (key) => say(words[key]);
const known = (table, key) => (Object.hasOwn(table, key) ? table[key] : null);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const list = (value) => (Array.isArray(value) ? value : []);
const latin = (text) => /^[\x20-\x7e]+$/.test(text);

const textOf = ({ value }) => (typeof value === 'string' ? value : value?.[lang()] || value?.en || value?.ckb || '');
const linesOf = (place) => list(place?.fields).filter((line) => typeof line?.key === 'string' && typeof line.label === 'string' && textOf(line));
const personal = (line) => /\{(code|name)\}/.test(textOf(line));

export function mount({ host, read, copy, account, choose, contact }) {
  let rows = null, chosen = '', failed = false, reading = 0, drawn = '';
  host.setAttribute('translate', 'no');
  const marks = new Set();
  // Only #address opens the first row. Never substitute a destination on a deep link.
  const current = () => chosen === '' ? rows?.[0] : rows?.find(row => row.id === chosen);
  // Without a name the server answers with the e-mail address or "Customer". Neither belongs on a parcel.
  const person = () => {
    const { code, name } = account(), own = String(name || '').trim();
    return { code: code || '', name: !own || own === 'Customer' || own.includes('@') ? code || '' : own };
  };
  const filled = (line) => { const own = person(); return textOf(line).replace(/\{(code|name)\}/g, (_, key) => own[key]); };
  // A mark belongs to the text that was copied: when a line changes, its mark goes away by itself.
  const markOf = (place, at) => JSON.stringify([place.id, at, filled(linesOf(place)[at])]);
  const whole = (place) => linesOf(place).map((line) => `${line.label}: ${line.prefix ? `${line.prefix} ` : ''}${filled(line)}`).join('\n')
    + (place.supplier_note ? `\n\n${place.supplier_note}` : '');

  // The words of the form stand beside the customer's language. In English they are the same words.
  const labelHtml = (line, office) => {
    const own = known(LABELS, line.key), local = own ? say(own) : '';
    const form = office && local ? '' : `<bdi lang="${latin(line.label) ? 'en' : 'zh-Hans'}">${esc(line.label)}</bdi>`;
    return `<span class="copy-label">${local && !(form && lang() === 'en' && latin(line.label)) ? `<span>${esc(local)}</span>` : ''} ${form}</span>`;
  };
  const lineHtml = (line, at, lines, office) => {
    const note = line.pick ? t('pick') : lines.find((row) => textOf(row).includes('{code}')) === line ? t('code') : '';
    return `<button type="button" class="copy-row" data-line="${esc(line.key)}" data-at="${at}">
      ${labelHtml(line, office)}
      <span class="copy-text"><bdi class="copy-value"${/\p{Script=Han}/u.test(textOf(line)) ? ' lang="zh-Hans"' : ''}>${esc(line.prefix ? `${line.prefix} ` : '')}${esc(filled(line))}</bdi>${line.alt ? ` <bdi class="copy-alt" lang="ar">${esc(line.alt)}</bdi>` : ''}</span>
      ${note ? `<small>${esc(note)}</small>` : ''}${icon('copy')}<span class="sr-only"></span></button>`;
  };
  const hoursHtml = (place) => {
    if (!place.pickup_hours) return '';
    const days = list(place.closed_days).map((day) => DAYS[day]).filter(Boolean).map(say).join(lang() === 'en' ? ', ' : '، ');
    return `<dl class="load-facts"><div><dt>${t('hours')}</dt> <dd><bdi class="ltr">${esc(place.pickup_hours)}</bdi>${days ? ` <small>${esc(t('closed').replace('{days}', days))}</small>` : ''}</dd></div></dl>`;
  };
  const contactHtml = (place) => hoursHtml(place)
    + (/^https:\/\/\S+$/.test(place.map_url || '') ? `<a class="go-row" href="${esc(place.map_url)}" target="_blank" rel="noopener noreferrer">${icon('pin')}<span>${t('map')}</span></a>` : '')
    + list(place.phones).filter((phone) => /^\+?[\d ]{7,20}$/.test(phone || '')).map((phone) => `<a class="go-row" href="tel:${phone.replaceAll(' ', '')}">${icon('phone')}<bdi class="ltr">${esc(phone)}</bdi></a>`).join('');
  const askHtml = (why, title = 'ask') => `<section class="card address-ask" data-ask><h3>${t(title)}</h3><p>${t(why)}</p>
    <a class="btn primary" href="#messages">${icon('chat')}<span>${t('message')}</span></a>
    <a class="btn" href="${esc(contact)}" target="_blank" rel="noopener noreferrer">${icon('whatsapp')}<span>WhatsApp</span></a></section>`;
  const placeHtml = (place) => {
    const lines = linesOf(place), office = place.id === OFFICE;
    if (!lines.length) return askHtml('askPlace');
    if (!person().code && lines.some(personal)) return askHtml('askCode');
    const rowsHtml = `<div class="copy-list">${lines.map((line, at) => lineHtml(line, at, lines, office)).join('')}</div>`;
    if (office) return `<p class="address-lead">${t('office')}${place.pickup_hours ? '' : ` ${t('call')}`}</p>${rowsHtml}${contactHtml(place)}`;
    const about = contactHtml(place), seller = Boolean(place.supplier_note);
    return `<p class="address-lead">${t(seller ? 'seller' : 'shop')}</p>${rowsHtml}
      ${lines.length > 1 ? `<button type="button" class="btn${seller ? ' primary' : ''}" data-copy-address>${icon('copy')}<span>${t(seller ? 'copySeller' : 'copyAll')}</span></button>` : ''}
      ${seller ? `<div class="address-note"><p>${t('note')}</p><p class="address-request" lang="zh-Hans" dir="ltr">${esc(place.supplier_note)}</p></div>` : ''}
      ${about ? `<details class="fold"><summary>${icon('warehouse')}<span>${t('about')}</span></summary><div class="fold-body">${about}</div></details>` : ''}
      <a class="go-row" href="#requests">${icon('plus')}<span>${t('next')}</span></a>`;
  };
  const tileHtml = (row, place) => {
    const [name, use] = known(PLACES, row.id)?.map(say) || [row.label || row.id, ''];
    return `<button type="button" data-place="${esc(row.id)}" aria-pressed="${row === place}"><b>${esc(name)}</b>${use ? `<small>${esc(use)}</small>` : ''}</button>`;
  };
  // A line that was copied keeps its mark, for somebody who goes back and forth between two apps.
  const paint = () => {
    for (const button of host.querySelectorAll('[data-at]')) {
      const copied = marks.has(markOf(current(), button.dataset.at));
      button.classList.toggle('is-copied', copied);
      button.querySelector('use').setAttribute('href', copied ? '#i-check' : '#i-copy');
      button.querySelector('.sr-only').textContent = t(copied ? 'copied' : 'copy');
    }
  };
  // Redrawn only when something changed, so the focus stays where the customer left it.
  const draw = () => {
    const place = current(), opened = host.querySelector(`[data-address="${CSS.escape(place?.id || '')}"] details`)?.open;
    const html = !rows ? (failed
      ? `<div class="banner warn" role="alert">${icon('alert')}<span>${t('fail')}</span><button type="button" class="btn" data-address-retry>${t('retry')}</button></div>`
      : `<p role="status" class="sr-only">${t('wait')}</p><div class="skeleton"></div><div class="skeleton"></div>`)
      : (rows.length ? `<div class="where-tiles place-tiles" role="group" aria-label="${esc(t('places'))}">${rows.map((row) => tileHtml(row, place)).join('')}</div>` : '')
        + (place ? `<div class="address-place" data-address="${esc(place.id)}">${placeHtml(place)}</div>` : askHtml('check', 'unavailable'));
    if (html !== drawn) {
      host.innerHTML = drawn = html;
      if (opened && host.querySelector('details')) host.querySelector('details').open = true;
    }
    paint();
  };
  const refresh = async () => {
    const turn = ++reading;
    try {
      const next = await read();
      if (turn !== reading) return;
      rows = next;
      failed = false;
    } catch {
      if (turn !== reading) return;
      failed = true;
    }
    draw();
  };
  host.addEventListener('click', async (event) => {
    const button = event.target.closest('button'), place = current();
    if (!button) return;
    const { place: other, at } = button.dataset;
    if (other !== undefined) {
      chosen = other;
      draw();
      choose(other);
      host.querySelector('[data-place][aria-pressed="true"]').focus({ preventScroll: true });
      return;
    }
    if (!place) return;
    if (at !== undefined) {
      const mark = markOf(place, at);
      if (await copy(filled(linesOf(place)[at]))) { marks.add(mark); paint(); }
    } else if (button.dataset.copyAddress !== undefined) void copy(whole(place), t('allCopied'));
  });
  return {
    // A previously valid address may have been withdrawn since the last visit.
    open(place) { chosen = place; rows = null; failed = false; draw(); void refresh(); },
    redraw: draw,
  };
}
