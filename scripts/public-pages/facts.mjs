// What the public pages say about our routes and places. Every number, address and phone stands here once:
// change it here, and the build writes it into every page and language.
export const SITE = 'https://globallcloud.com';
export const WHATSAPP = '9647507577137';

// Days from departure to Erbil, [from, to]. Dubai by land as the owner gave it on 24 December 2026,
// the others as they stand in the price list.
export const ROUTES = {
  dubai: { days: { land: [6, 10], air: [3, 5] } },
  china: { days: { air: [7, 10], sea: [60, 60] } },
  usa: { days: { air: [10, 15] } },
};

// closed: the day of the week, 0 is Sunday.
export const DUBAI = {
  address: [
    'Global Cloud – GCX Point Cargo & Shipping LLC',
    'Al Mulla Warehouses, Warehouse B-24',
    'Street 5th, Al Qusais Industrial Area 1',
    'Dubai, United Arab Emirates',
  ],
  map: 'https://maps.app.goo.gl/vbaY2AGZgQGQ3XNR9',
  phones: ['+971 50 720 6201', '+971 50 451 1341'],
  hours: '10:30–19:30',
  closed: 0,
};
export const ERBIL = {
  address: {
    ckb: 'هەولێر، شەقامی 120 مەتری، هەولێری نوێ، تەنیشت پەیمانگای گەشە',
    ar: 'أربيل، شارع 120 متري، هوليري نوي، بجوار معهد گەشە',
    en: '120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq',
  },
  map: 'https://maps.app.goo.gl/voDBiX3PwevoDjWJ8',
  phones: ['+964 751 727 1686', '+964 750 429 1341', '+964 750 768 1884'],
  hours: '09:00–17:00',
  closed: 5,
};
