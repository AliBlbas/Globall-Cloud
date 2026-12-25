// Everything the public pages say. Each text stands in Sorani, Arabic and English, in this order.
// {dubai/land} becomes the days of that route from facts.mjs, so that a number never stands here.
export const PLACES = {
  dubai: ['دوبەی', 'دبي', 'Dubai'],
  china: ['چین', 'الصين', 'China'],
  usa: ['ئەمریکا', 'أمريكا', 'USA'],
  erbil: ['هەولێر', 'أربيل', 'Erbil'],
};
// The heading of a route is a line between two places. These words complete it for people who listen.
export const FROM = { dubai: ['لە', 'من', 'From'], china: ['لە', 'من', 'From'], usa: ['لە', 'من', 'From the'] };
export const TO = ['بۆ', 'إلى', 'to'];

export const WAYS = { land: ['وشکانی', 'بري', 'By land'], air: ['ئاسمانی', 'جوي', 'By air'], sea: ['دەریایی', 'بحري', 'By sea'] };
export const GOODS = {
  'dubai/land': ['جلوبەرگ و پێڵاو، جوانکاری، ئەلیکترۆنیات، iHerb و بۆن', 'ملابس وأحذية، مستحضرات تجميل، إلكترونيات، iHerb وعطور', 'Clothes and shoes, cosmetics, electronics, iHerb and perfume'],
  'dubai/air': ['مۆبایل، لاپتۆپ، تابلێت، کامێرا، PlayStation و کەلوپەلی لاوەکی', 'هواتف، حواسيب محمولة، أجهزة لوحية، كاميرات، PlayStation وإكسسوارات', 'Phones, laptops, tablets, cameras, PlayStation and accessories'],
  'china/air': ['کاڵای گشتی، شاشە و باتری', 'بضائع عامة وشاشات وبطاريات', 'General goods, screens and batteries'],
  'china/sea': ['باری گەورە، بە قەبارە (CBM)', 'شحنات كبيرة، بالحجم (CBM)', 'Large shipments, by volume (CBM)'],
  'usa/air': ['کاڵای گشتی', 'بضائع عامة', 'General goods'],
};
export const CLOSED = { 0: ['یەکشەممە داخراوە', 'مغلق: الأحد', 'Closed: Sunday'], 5: ['هەینی داخراوە', 'مغلق: الجمعة', 'Closed: Friday'] };

// name: in the menu. title and about: what a search result or a shared link shows. message: how the WhatsApp message begins.
export const PAGE = {
  services: {
    name: ['خزمەتگوزارییەکان', 'خدماتنا', 'Services'],
    title: ['گواستنەوەی بار بۆ هەولێر لە دوبەی، چین و ئەمریکا', 'شحن البضائع إلى أربيل من دبي والصين وأمريكا', 'Cargo to Erbil from Dubai, China and the USA'],
    about: ['کاڵاکەت لە دوبەی، چین و ئەمریکاوە دەگەیەنینە هەولێر. ماوەی گەیاندن، ناونیشانی کۆگا و ژمارەی تەلەفۆنەکانمان لێرە ببینە.', 'نوصل بضاعتك من دبي والصين وأمريكا إلى أربيل. تجد هنا مدة الوصول وعنوان المستودع وأرقام هواتفنا.', 'We bring your goods from Dubai, China and the USA to Erbil. Delivery times, warehouse address and phone numbers in one place.'],
    heading: ['لە دوبەی، چین و ئەمریکاوە بۆ هەولێر', 'من دبي والصين وأمريكا إلى أربيل', 'From Dubai, China and the USA to Erbil'],
    lead: ['کاڵاکەت لە کۆگاکانمان وەردەگرین، وێنەی دەگرین و دەیگەیەنینە هەولێر. ڕێگاکەت هەڵبژێرە.', 'نستلم بضاعتك في مستودعاتنا، ونصوّرها، ونوصلها إلى أربيل. اختر طريقك.', 'We receive your goods at our warehouses, take photos of them and bring them to Erbil. Choose your route.'],
    message: ['سڵاو، پرسیارم لەسەر گواستنەوەی بار هەیە.', 'مرحبًا، لدي سؤال عن الشحن.', 'Hello, I have a question about shipping.'],
  },
  dubai: {
    name: ['دوبەی بۆ هەولێر', 'دبي إلى أربيل', 'Dubai to Erbil'],
    title: ['بار لە دوبەی بۆ هەولێر و عێراق، نزیکەی {dubai/land}', 'شحن من دبي إلى أربيل والعراق، نحو {dubai/land}', 'Cargo from Dubai to Erbil and Iraq, about {dubai/land}'],
    about: ['لە دوبەیەوە بۆ هەولێر: وشکانی {dubai/land}، ئاسمانی {dubai/air}. ناونیشان، نەخشە، تەلەفۆن و کاتی کارکردنی کۆگای دوبەی.', 'من دبي إلى أربيل: بري {dubai/land}، جوي {dubai/air}. عنوان مستودع دبي والخريطة والهواتف وساعات العمل.', 'From Dubai to Erbil: {dubai/land} by land, {dubai/air} by air. Address, map, phones and opening hours of the Dubai warehouse.'],
    lead: ['لە SHEIN یان هەر فرۆشگایەکی تر بیکڕە. ئێمە لە کۆگاکەمان لە دوبەی وەریدەگرین و دەیگەیەنینە هەولێر.', 'اشترِ من SHEIN أو أي متجر آخر. نستلم بضاعتك في مستودعنا في دبي ونوصلها إلى أربيل.', 'Buy from SHEIN or any other store. We receive your goods at our warehouse in Dubai and bring them to Erbil.'],
    message: ['سڵاو، دەمەوێ بار لە دوبەی بۆ هەولێر بنێرم.', 'مرحبًا، أريد إرسال شحنة من دبي إلى أربيل.', 'Hello, I would like to send goods from Dubai to Erbil.'],
  },
  china: {
    name: ['چین بۆ هەولێر', 'الصين إلى أربيل', 'China to Erbil'],
    title: ['بار لە چین بۆ هەولێر، ئاسمانی و دەریایی', 'شحن من الصين إلى أربيل، جوي وبحري', 'Cargo from China to Erbil, by air and by sea'],
    about: ['لە چینەوە بۆ هەولێر: ئاسمانی {china/air}، دەریایی {china/sea}. چۆن کاڵاکەت دەنێریتە کۆگاکەمان و چۆن وەریدەگریتەوە.', 'من الصين إلى أربيل: جوي {china/air}، بحري {china/sea}. كيف ترسل بضاعتك إلى مستودعنا وكيف تستلمها.', 'From China to Erbil: {china/air} by air, {china/sea} by sea. How to send goods to our warehouse and how to collect them.'],
    lead: ['فرۆشیارەکەت کاڵاکە دەنێرێتە کۆگاکەمان لە چین. ئێمە بە ئاسمانی یان دەریایی دەیگەیەنینە هەولێر.', 'يرسل البائع بضاعتك إلى مستودعنا في الصين، ونوصلها إلى أربيل جوًا أو بحرًا.', 'Your seller sends the goods to our warehouse in China. We bring them to Erbil by air or by sea.'],
    message: ['سڵاو، دەمەوێ بار لە چین بۆ هەولێر بنێرم.', 'مرحبًا، أريد إرسال شحنة من الصين إلى أربيل.', 'Hello, I would like to send goods from China to Erbil.'],
  },
  usa: {
    name: ['ئەمریکا بۆ هەولێر', 'أمريكا إلى أربيل', 'USA to Erbil'],
    title: ['بار لە ئەمریکا بۆ هەولێر بە ئاسمانی', 'شحن جوي من أمريكا إلى أربيل', 'Air cargo from the USA to Erbil'],
    about: ['لە ئەمریکاوە بۆ هەولێر بە ئاسمانی: {usa/air}. چۆن لە فرۆشگاکانی ئەمریکا دەکڕیت و لە هەولێر وەریدەگریت.', 'شحن جوي من أمريكا إلى أربيل: {usa/air}. كيف تشتري من متاجر أمريكا وتستلم في أربيل.', 'Air cargo from the USA to Erbil: {usa/air}. How to buy from stores in the USA and collect your goods in Erbil.'],
    lead: ['لە فرۆشگاکانی ئەمریکا بیکڕە. ئێمە بە ئاسمانی دەیگەیەنینە هەولێر.', 'اشترِ من متاجر أمريكا، ونوصل بضاعتك إلى أربيل جوًا.', 'Buy from stores in the USA. We bring your goods to Erbil by air.'],
    message: ['سڵاو، دەمەوێ بار لە ئەمریکا بۆ هەولێر بنێرم.', 'مرحبًا، أريد إرسال شحنة من أمريكا إلى أربيل.', 'Hello, I would like to send goods from the USA to Erbil.'],
  },
  tracking: {
    name: ['بەدواداچوونی بار', 'تتبع شحنة', 'Track shipment'],
    title: ['بەدواداچوونی بار: بارەکەت لە کوێیە؟', 'تتبع الشحنة: أين شحنتك؟', 'Track your shipment'],
    about: ['بە هەژمارەکەت یان بە ژمارەی بەدواداچوون ببینە بارەکەت لە کوێیە: لە کۆگا، لە ڕێگا، لە هەولێر یان لای تۆ.', 'اعرف أين شحنتك من حسابك أو برقم التتبع: في المستودع، في الطريق، في أربيل أو عندك.', 'See where your shipment is, with your account or the tracking number: at the warehouse, on the way, in Erbil or with you.'],
    heading: ['بارەکەت لە کوێیە؟', 'أين شحنتك؟', 'Where is your shipment?'],
    lead: ['بە هەژمارەکەت یان بە ژمارەی بەدواداچوون دەیزانیت.', 'تعرف ذلك من حسابك أو برقم التتبع.', 'Find out with your account or with the tracking number.'],
    message: ['سڵاو، پرسیارم لەسەر بارەکەم هەیە.', 'مرحبًا، لدي سؤال عن شحنتي.', 'Hello, I have a question about my shipment.'],
  },
  pricing: {
    name: ['نرخ و پارەدان', 'الأسعار والدفع', 'Prices and payment'],
    title: ['نرخی بار چۆن دیاری دەکرێت؟', 'كيف يُحسب سعر الشحن؟', 'How the shipping price is worked out'],
    about: ['نرخی بار بەپێی ڕێگا، جۆری کاڵا و کێش یان قەبارەیە. کەی دیاری دەکرێت، چۆن پێش کڕین دەیزانیت و چۆن پارە دەدەیت.', 'يعتمد سعر الشحن على الطريق ونوع البضاعة والوزن أو الحجم. متى يتحدد، وكيف تعرفه قبل الشراء، وكيف تدفع.', 'The price depends on the route, the goods, and the weight or volume. When it is set, how to know it before you buy, how to pay.'],
    heading: ['نرخ چۆن دیاری دەکرێت؟', 'كيف يُحسب السعر؟', 'How is the price worked out?'],
    lead: ['سێ شت نرخەکە دیاری دەکەن.', 'ثلاثة أشياء تحدد السعر.', 'Three things decide the price.'],
    message: ['سڵاو، نرخی گواستنەوەم دەوێت. جۆری کاڵا و کێش: ', 'مرحبًا، أريد سعر الشحن. نوع البضاعة والوزن: ', 'Hello, I would like a price. Kind of goods and weight: '],
  },
};

export const WORDS = {
  skip: ['بڕۆ بۆ ناوەڕۆک', 'انتقل إلى المحتوى', 'Skip to content'],
  language: ['زمان', 'اللغة', 'Language'],
  routes: ['ڕێگاکان', 'الطرق', 'Routes'],
  pages: ['پەڕەکان', 'الصفحات', 'Pages'],
  signIn: ['چوونەژوورەوە', 'تسجيل الدخول', 'Sign in'],
  write: ['لە WhatsApp بنووسە', 'راسلنا على WhatsApp', 'Write on WhatsApp'],
  staff: ['کۆنسۆڵی ستاف', 'لوحة الموظفين', 'Staff console'],
  about: ['ماوەکە نزیکەییە و لە ڕۆژی ڕۆیشتنی بارەکەوە دەژمێردرێت.', 'المدة تقريبية وتُحسب من يوم مغادرة الشحنة.', 'The time is approximate and counts from the day the shipment leaves.'],
  how: ['چۆن کار دەکات', 'كيف يتم الأمر', 'How it works'],
  before: ['پێش ناردن بزانە', 'اعرف قبل الإرسال', 'Before you send'],
  hours: ['کاتی کارکردن', 'ساعات العمل', 'Opening hours'],
  map: ['نەخشەکە بکەرەوە', 'افتح الخريطة', 'Open the map'],
  myAddress: ['ناونیشان لەگەڵ کۆدی خۆم', 'العنوان مع رمزي', 'The address with my code'],
  askAddress: ['ناونیشانەکە داوا بکە', 'اطلب العنوان', 'Ask for the address'],
  askMessage: ['سڵاو، ناونیشانی کۆگای ئەمریکام دەوێت.', 'مرحبًا، أريد عنوان مستودع أمريكا.', 'Hello, I would like the address of the warehouse in the USA.'],
};

// How it works: [what, how]. The second step is the only one that differs between the routes.
export const CODE = [['کۆدی GC وەربگرە', 'احصل على رمز GC', 'Get your GC code'], ['لە WhatsApp بۆمان بنووسە. کۆدی خۆت و هەژمارێکت پێ دەدەین.', 'راسلنا على WhatsApp فنعطيك رمزك وحسابك.', 'Write to us on WhatsApp. We give you your own code and an account.']];
export const SEND = {
  dubai: [['ناونیشانەکە لە فرۆشگاکە دابنێ', 'ضع العنوان في المتجر', 'Put the address into the store'], ['ناونیشانی کۆگا لەگەڵ کۆدی خۆت لە هەژمارەکەتدایە. بە یەک دەست لێدان کۆپی دەبێت.', 'عنوان المستودع مع رمزك موجود في حسابك، وتنسخه بلمسة واحدة.', 'The warehouse address with your code is in your account. One tap copies it.']],
  china: [['ناونیشانەکە بنێرە بۆ فرۆشیار', 'أرسل العنوان إلى البائع', 'Send the address to your seller'], ['با فرۆشیار ناو و ژمارەی کاڵاکە بنووسێت، و ئایا باتری، شلە یان کرێمی تێدایە.', 'اطلب من البائع أن يكتب اسم البضاعة وعددها، وهل فيها بطارية أو سائل أو كريم.', 'Ask the seller to write what the goods are, how many, and whether there is a battery, liquid or cream inside.']],
  usa: [['پێش کڕین ناونیشان وەربگرە', 'خذ العنوان قبل الشراء', 'Get the address before you buy'], ['ناونیشانی کۆگای ئەمریکا لە ستافەکەمان وەربگرە، پاشان کڕین بکە.', 'خذ عنوان مستودع أمريكا من فريقنا، ثم اشترِ.', 'Our team gives you the address of the warehouse in the USA. Then place your order.']],
};
export const RECEIVE = [['ئێمە وەریدەگرین', 'نستلم بضاعتك', 'We receive your goods'], ['کاتێک دەگاتە کۆگا، وێنەی دەگرین و لە هەژمارەکەتدا دەیبینیت.', 'عند وصولها إلى المستودع نصوّرها، وتراها في حسابك.', 'When they reach the warehouse we take photos, and you see them in your account.']];
export const COLLECT = [['لە هەولێر وەریبگرە', 'استلمها في أربيل', 'Collect in Erbil'], ['خۆت لە ئۆفیسەکەمان وەریبگرە، یان بۆ شارەکەت دەینێرین. کرێی ناردن بۆ شارەکانی تر لەسەر خۆتە.', 'استلمها من مكتبنا، أو نرسلها إلى مدينتك. أجرة الإرسال إلى المدن الأخرى عليك.', 'Collect from our office, or we send them on to your city. You pay for delivery to other cities.']];

export const WAREHOUSE = {
  dubai: { title: ['کۆگای دوبەی', 'مستودع دبي', 'Dubai warehouse'] },
  china: {
    title: ['کۆگای چین', 'مستودع الصين', 'China warehouse'],
    text: [['ناونیشانی تەواو کۆدی خۆتی لەسەرە، بۆیە لە هەژمارەکەتدایە.', 'العنوان الكامل يحمل رمزك، ولهذا تجده في حسابك.', 'The full address carries your own code, so it is in your account.'], ['بۆ باری دەریایی، پێش ناردن پرسیارمان لێ بکە.', 'للشحن البحري، اسألنا قبل الإرسال.', 'For shipping by sea, ask us before you send.']],
  },
  usa: {
    title: ['کۆگای ئەمریکا', 'مستودع أمريكا', 'USA warehouse'],
    text: [['پێش کڕین، ناونیشانەکە لە ستافەکەمان وەربگرە.', 'قبل الشراء، خذ العنوان من فريقنا.', 'Before you buy, get the address from our team.']],
  },
  erbil: {
    title: ['ئۆفیسی هەولێر', 'مكتب أربيل', 'Erbil office'],
    text: [['لێرە بارەکەت وەردەگریت.', 'هنا تستلم شحنتك.', 'This is where you collect your shipment.']],
  },
};
export const BEFORE = [
  ['بەبێ کۆدی GC هیچ شتێک مەنێرە. کۆگا نازانێت کاڵاکە هی کێیە.', 'لا ترسل شيئًا بدون رمز GC، فالمستودع لن يعرف لمن البضاعة.', 'Do not send anything without a GC code. The warehouse cannot tell whose goods they are.'],
  ['ژمارەی تراکینگی کڕینەکەت لە هەژمارەکەتدا تۆمار بکە، تا زوو بیدۆزینەوە.', 'سجّل رقم تتبع مشترياتك في حسابك لنجدها بسرعة.', 'Add the tracking number of your purchase to your account, so we find it quickly.'],
  ['کەلوپەلی پزیشکی وەرناگرین.', 'لا نستلم المستلزمات الطبية.', 'We do not accept medical items.'],
  ['باتری و شلەمەنی پێویستیان بە بڕوانامەی MSDS هەیە. پێش ناردن پرسیارمان لێ بکە.', 'البطاريات والسوائل تحتاج إلى شهادة MSDS. اسألنا قبل الإرسال.', 'Batteries and liquids need an MSDS sheet. Ask us before you send them.'],
];

export const ACCOUNT = {
  title: ['لە هەژمارەکەتدا دەیبینیت', 'تجد في حسابك', 'In your account'],
  items: [['بارەکەت لە کوێیە', 'أين شحنتك الآن', 'Where your shipment is'], ['وێنەکانی کاڵاکەت لە کۆگا', 'صور بضاعتك في المستودع', 'Photos of your goods at the warehouse'], ['پسووڵە و پارەدانەکانت', 'فواتيرك ومدفوعاتك', 'Your invoices and payments'], ['نامەکانت لەگەڵ ستافەکەمان', 'مراسلاتك مع فريقنا', 'Your messages with our team'], ['تەنها خۆت داتاکانی خۆت دەبینیت', 'وحدك ترى بياناتك', 'Only you can see your data']],
};
export const TRACK = {
  account: [['چوونەژوورەوە بە هەژمارەکەت', 'تسجيل الدخول إلى حسابك', 'Sign in to your account'], ['هەموو بارەکانت، وێنە و پسووڵەکانت پێکەوە دەبینیت.', 'ترى كل شحناتك وصورها وفواتيرها معًا.', 'See all your shipments with their photos and invoices.']],
  number: [['گەڕان بە ژمارەی بەدواداچوون', 'البحث برقم التتبع', 'Search with the tracking number'], ['ژمارەکە لە پسووڵە یان پەیامی بارەکەتدایە، وەک', 'تجد الرقم على الإيصال أو في رسالة الشحنة، مثل', 'You find it on your receipt or in the message about your shipment, such as']],
  title: ['چوار قۆناغی بارەکەت', 'مراحل شحنتك الأربع', 'The four stages of your shipment'],
  stages: [
    [['لە کۆگای ئێمە', 'في مستودعنا', 'At our warehouse'], ['وەرمان گرتووە و وێنەمان گرتووە.', 'استلمناها وصوّرناها.', 'We have received it and taken photos.']],
    [['لە ڕێگا', 'في الطريق', 'On the way'], ['بەرەو هەولێر دەڕوات.', 'تتجه إلى أربيل.', 'It is travelling to Erbil.']],
    [['لە هەولێر', 'في أربيل', 'In Erbil'], ['دەیکێشین و نرخەکەی دیاری دەکەین.', 'نزنها ونحدد سعرها.', 'We weigh it and set the price.']],
    [['لای تۆ', 'عندك', 'With you'], ['وەرتگرتووە، یان بۆ شارەکەت ناردوومانە.', 'استلمتها، أو أرسلناها إلى مدينتك.', 'You have collected it, or we have sent it to your city.']],
  ],
  help: [['ژمارەکە نادۆزرێتەوە؟', 'لا تجد الرقم؟', 'Number not found?'], ['دڵنیابە ژمارەی بارەکەیە، نەک ژمارەی کڕینەکە. ئەگەر هەر نەبوو، لە WhatsApp بۆمان بنووسە.', 'تأكد أنه رقم الشحنة وليس رقم الشراء. إن لم ينفع، راسلنا على WhatsApp.', 'Make sure it is the number of the shipment, not of the purchase. If it still does not work, write to us on WhatsApp.']],
};
export const PRICE = {
  parts: [
    [['ڕێگا', 'الطريق', 'Route'], ['وشکانی، ئاسمانی یان دەریایی', 'بري أو جوي أو بحري', 'By land, by air or by sea']],
    [['جۆری کاڵا', 'نوع البضاعة', 'Kind of goods'], ['هەر جۆرێک نرخی خۆی هەیە', 'لكل نوع سعره', 'Each kind has its own price']],
    [['کێش یان قەبارە', 'الوزن أو الحجم', 'Weight or volume'], ['وشکانی و ئاسمانی بە کیلۆ، دەریایی بە CBM', 'البري والجوي بالكيلو، والبحري بالحجم CBM', 'By land and air per kilogram, by sea per CBM']],
  ],
  when: [['کەی نرخەکە دیاری دەکرێت؟', 'متى يتحدد السعر؟', 'When is the price set?'], ['دوای کێشان یان پێوان لە هەولێر. پسووڵەکە لە هەژمارەکەتدا دەبینیت.', 'بعد الوزن أو القياس في أربيل. تجد الفاتورة في حسابك.', 'After weighing or measuring in Erbil. You find the invoice in your account.']],
  know: [['پێش کڕین نرخ بزانە', 'اعرف السعر قبل الشراء', 'Know the price before you buy'], ['ژمێرەری نرخ لە هەژمارەکەتدایە. ئەگەر هەژمارت نییە، جۆری کاڵا و کێشەکەی لە WhatsApp بنووسە.', 'حاسبة الأسعار في حسابك. إن لم يكن لديك حساب، اكتب لنا نوع البضاعة ووزنها على WhatsApp.', 'The rate calculator is in your account. Without an account, write us the kind of goods and the weight on WhatsApp.']],
  calculator: ['ژمێرەری نرخ', 'حاسبة الأسعار', 'Rate calculator'],
  pay: [['پارەدان', 'الدفع', 'Payment'], ['پسووڵە و پارەدانەکانت لە هەژمارەکەتدان. پارەدانی ئۆنلاین بە QiCard و FIB بەم زووانە دەست پێ دەکات.', 'فواتيرك ومدفوعاتك في حسابك. الدفع الإلكتروني عبر QiCard وFIB سيتوفر قريبًا.', 'Your invoices and payments are in your account. Online payment with QiCard and FIB is coming soon.']],
};
