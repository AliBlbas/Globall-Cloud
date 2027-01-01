// Authenticated finance, warehouse and owner tools. All money and role
// checks are repeated on the server. Read responses are scoped to one view.
(() => {
  'use strict';
  const words = {
    sections:['بەشەکان','الأقسام','Sections'],
    owner:['داشبۆردی خاوەنکار','لوحة المالك','Owner dashboard'],
    cash:['داخستنی سندوق','إقفال الصندوق','Cash closing'],
    aging:['تەمەنی قەرز','أعمار الديون','Debt aging'],
    loads:['قازانجی پاکی بارەکان','صافي ربح الشحنات','Net profit by load'],
    expenses:['خەرجی و قازانجی بار','مصاريف الشحنة وربحها','Load costs and net profit'],
    compareLine:['پشکنینی کاڵا','مراجعة البند','Check line'],
    followCount:['سپاردن و بەدواداچوون','إسناد ومتابعة','Assign & follow up'],
    countHelp:['جیاوازییەکان لە تۆمار و سکانەوە دێن. پێش گۆڕینی ژمارە، کارتۆنەکان و لیبڵەکان بژمێرە.','هذه الفروقات بين السجلات والمسح. عُدّ الكراتين والملصقات قبل تغيير الكمية.','These are differences between records and scans. Count the cartons and labels before editing quantities.'],
    warehouse:['ئاگاداریی کۆگا','تنبيهات المستودع','Warehouse alerts'],
    transit:['کاتی گەیشتن و دواخستن','الوصول والتأخير','Arrival dates and delays'],
    reviews:['پێداچوونەوەی سکان','مراجعات المسح','Scan decisions'],
    quote:['نرخی پۆرتاڵ','سعر البوابة','Portal quote'],
    day:['ئەمڕۆ','اليوم','Today'],month:['ئەم مانگە','هذا الشهر','This month'],
    activity:['چالاکی کارمەندان ئەمڕۆ','نشاط الموظفين اليوم','Staff activity today'],
    actions:['کردار','عمليات','Actions'], latest:['دوا چالاکی','آخر نشاط','Last activity'],
    staff:['کارمەند','الموظف','Staff'],time:['کات','الوقت','Time'],
    dashboardNote:['بە کاتی هەولێر. دارایی بارە گشتییەکان و باری کۆگا جیا پیشان دەدرێن.','بتوقيت أربيل. تُعرض حسابات الشحن العام وشحنات المستودع على حدة.','Erbil time. The shipment and warehouse load accounts are shown separately.'],
    sales:['داهات','الإيرادات','Revenue'],net:['قازانجی پاک','صافي الربح','Net profit'],
    gross:['قازانج پێش خەرجیی تر','الربح قبل المصاريف الأخرى','Profit before other expenses'],
    carrier:['کرێی گواستنەوە','تكلفة الناقل','Carrier cost'],
    finalCost:['تێچووی کۆتایی گواستنەوە بە دۆلار','تكلفة الناقل النهائية بالدولار','Final carrier cost in USD'],
    extraCost:['خەرجیی زیادە','المصاريف الإضافية','Extra expenses'],
    costs:['خەرجی','المصاريف','Costs'], closedLoads:['بارە داخراوەکان','الشحنات المقفلة','Closed loads'],
    load:['بار','الشحنة','Load'],ship:['بارنامە','بوليصة الشحن','Shipment'],
    shipment:['بارنامە','بوليصة الشحن','Shipment'],invoice:['پسوڵە','فاتورة','Invoice'],cargo:['کارگۆ','شحن المستودع','Cargo'],
    open:['کراوە','مفتوح','Open'],closed:['داخراوە','مقفل','Closed'],
    provisional:['خەمڵاندن تا داخستنی بار','تقديري حتى إقفال الشحنة','Estimate until the load is closed'],
    incomplete:['هێشتا کێش، قەبارە، نرخ یان تێچوو تەواو نییە.','الوزن أو الحجم أو السعر أو التكلفة غير مكتمل.','Weight, volume, price or cost is incomplete.'],
    received:['وەرگرتن لە سەرچاوە','استلام في المنشأ','Origin receipts'],
    inbound:['سکان لە هەولێر','الممسوح في أربيل','Scanned in Erbil'],
    wa:['ئاگاداریی واتسئاپ','تحديثات واتساب','WhatsApp updates'],
    waGuide:['ڕێنمایی واتسئاپ','دليل واتساب','WhatsApp setup'],
    sender:['پەیوەندیی Meta','اتصال Meta','Meta provider'],
    template:['قاڵبی نامە','قالب الرسالة','Message template'],
    webhook:['پشتڕاستکردنەوەی گەیشتن','تأكيد التسليم','Delivery webhook'],
    waEnable:['چالاککردنی ناردن','تفعيل الإرسال','Enable delivery'],
    waReady:['ئامادەیە','جاهزة','Ready'],
    waWorker:['پشکنینی ناردن','فحص الإرسال','Dispatcher check'],
    health:['دۆخی سیستەم','حالة النظام','System health'],backup:['پاشەکەوت و گەڕاندنەوە','النسخ والاستعادة','Backup and restore'],
    verified:['پشتڕاست کرایەوە','تم التحقق','Verified'],unverified:['پشتڕاست نەکراوەتەوە','غير مؤكد','Unverified'],
    failed:['سەرکەوتوو نەبوو','فشل','Failed'],running:['لە جێبەجێکردندایە','قيد التنفيذ','Running'],
    stale:['کۆنە','قديم','Out of date'],never:['هێشتا جێبەجێ نەکراوە','لم ينفذ بعد','No run yet'],
    copyingBackup:['داتابەیس و فایلەکان پاشەکەوت دەکرێن','جارٍ نسخ قاعدة البيانات والملفات','Backing up database and files'],
    testingRestore:['گەڕاندنەوە تاقی دەکرێتەوە','جارٍ اختبار الاستعادة','Testing the restore'],
    savingResult:['ئەنجامەکە تۆمار دەکرێت','جارٍ تسجيل النتيجة','Recording the result'],
    restoreFailed:['پاشەکەوت کرا. گەڕاندنەوە شکستی هێنا.','نجح النسخ وفشل اختبار الاستعادة.','Backup saved. Restore test failed.'],
    reportFailed:['پاشەکەوت و گەڕاندنەوە سەرکەوتوو بوون. ڕاپۆرت شکستی هێنا.','نجح النسخ والاستعادة وفشل التقرير.','Backup and restore passed. Report failed.'],
    setup:['ڕێکخستن پێویستە','يتطلب الإعداد','Setup required'],
    settings:['ڕێکخستنی پاشەکەوت','إعداد النسخ الاحتياطي','Backup setup'],
    service:['خزمەتگوزاری و بنکەدراوە','الخدمة وقاعدة البيانات','Service and database'],
    outbox:['ئاگاداریی نەنێردراو','إشعارات عالقة','Unsent notifications'],
    pending:['چاوەڕوان','قيد الانتظار','Pending'], processing:['لە جێبەجێکردندایە','قيد المعالجة','Processing'],
    account:['کڕیار','العميل','Customer'],debts:['قەرزی کڕیاران','ديون العملاء','Customer balances due'],
    currency:['دراو','العملة','Currency'],balance:['باڵانس','الرصيد','Balance'],total:['کۆ','الإجمالي','Total'],
    current_due:['کاتی نەهاتووە','لم يستحق بعد','Not past due'],
    under30:['1–29 ڕۆژ','1–29 يوماً','1–29 days'],days30:['30–59 ڕۆژ','30–59 يوماً','30–59 days'],
    days60:['60–89 ڕۆژ','60–89 يوماً','60–89 days'],days90:['90 ڕۆژ و زیاتر','90 يوماً فأكثر','90+ days'],
    undated:['بێ بەروار','بلا تاريخ','Undated'],owed30:['30 ڕۆژ و زیاتر','30 يوماً فأكثر','30+ days'],
    ageNote:['قەرز لە بەرواری وادە یان دەرکردنی پسوڵەوە حیساب دەکرێت. بۆ کارگۆ لە گەیشتن بە هەولێرەوەیە. پارەدان سەرەتا لە کۆنترین بار کەم دەکرێتەوە.',
      'يبدأ العمر من استحقاق الفاتورة أو إصدارها، ولشحنات المستودع من الوصول إلى أربيل. تُخصم الدفعات من أقدم شحنة أولاً.',
      'Aging starts at the invoice due date or issue date. Cargo uses arrival in Erbil and applies payments to the oldest load first.'],
    branch:['لق','الفرع','Branch'],hawler:['هەولێر','أربيل','Erbil'],dubai:['دوبەی','دبي','Dubai'],
    china:['چین','الصين','China'],usa:['ئەمریکا','أمريكا','USA'],air:['ئاسمانی','جوي','Air'],sea:['دەریایی','بحري','Sea'],land:['وشکانی','بري','Land'],
    opening:['باڵانسی سەرەتا','رصيد الافتتاح','Opening balance'],receipts:['هاتوو','المقبوضات','Cash in'],
    disbursements:['دەرچوو','المدفوعات','Cash out'],expected:['چاوەڕوانکراو','المتوقع','Expected'],
    counted:['پارەی ژمێردراو','النقد المعدود','Counted cash'],difference:['جیاوازی','الفرق','Difference'],
    date:['بەروار','التاريخ','Date'],note:['تێبینی','ملاحظة','Note'],revision:['وەشان','النسخة','Revision'],
    recount:['دووبارە ژماردن','إعادة العدّ','Recount'],history:['مێژووی داخستن','سجل الإقفال','Closing history'],
    countNote:['داخستن تەنها ئەنجامی ژماردن تۆمار دەکات. باڵانس ناگۆڕێت. بۆ جیاوازی یان پێداچوونەوە هۆکار بنووسە.',
      'يسجّل الإقفال نتيجة العد فقط ويبقى الرصيد كما هو. اذكر سبب الفرق أو إعادة العد.',
      'Closing records a count and keeps the ledger balance unchanged. Explain any difference or revision.'],
    ledgerChange:['دوای ژماردن دفتر گۆڕاوە','تغير السجل بعد الإقفال','Ledger changed after count'],
    unassigned:['تۆماری بێ لق لە ژماردن دەرکراوە','قيود بلا فرع مستبعدة من العد','Unassigned entries excluded from counts'],
    source:['سەرچاوە','المصدر','Source'],description:['وەسف','الوصف','Description'],value:['بڕ','المبلغ','Amount'],
    local:['خەرجیی نوێی تەنها ئەم بارە','مصروف جديد لهذه الشحنة فقط','New expense for this load only'],
    linked:['لە دفتەری کۆمپانیا','من سجل الشركة','From company expenses'],
    fx:['نرخی یەک دۆلار بە دراوی هەڵبژێردراو','قيمة دولار واحد بالعملة المحددة','Selected currency per USD'],
    add:['ناردنی خەرجی بۆ پەسەندکردن','إرسال المصروف للموافقة','Submit expense for approval'],
    awaiting:['تا بەڕێوەبەرێکی تر لە «پێداچوونەوەی دارایی» پەسەندی نەکات، کاریگەری لە قازانج نییە.','لن يتغير الربح حتى يوافق مدير آخر في «مراجعة الحسابات».','Profit changes after another manager approves in Financial review.'],
    period_locked:['سندوقی ئەم ماوەیە داخراوە.','الصندوق مقفل لهذه الفترة.','Cash for this period is locked.'],
    costNote:['ئەگەر پێشتر خەرجییەکەت تۆمار کردووە، لە لیستەکە هەڵیبژێرە. خەرجیی نوێ لێرە تەنها لە قازانجی ئەم بارە کەم دەکرێتەوە.',
      'اختر المصروف المسجل مسبقاً من القائمة. يُخصم المصروف الجديد هنا من ربح هذه الشحنة فقط.',
      'Select an existing company expense to allocate it once. New expenses entered here reduce only this load’s profit.'],
    chosen:['هەڵبژێردراو','المحدد','Selected'],printed:['سەر لیبڵ','على الملصق','Printed'],
    registered:['پێشوەختە','مسجل مسبقاً','Pre-alert'],assigned:['تۆمارکرا بۆ','سُجل لـ','Assigned to'],
    tracking:['ژمارەی پارسێل','رقم الطرد','Tracking number'],reason:['هۆکار','السبب','Reason'],
    missingCode:['کۆد نەخوێندرایەوە','لم يُقرأ الرمز','Unread code'],multiple:['چەند کۆد','عدة رموز','Multiple codes'],
    uncertain:['نادیار','غير واضح','Uncertain'],manual:['دەستی','يدوي','Manual'],match:['یەکسان','متطابق','Match'],
    other:['هۆکاری تر','سبب آخر','Other'],different:['کۆدی جیاواز','رمز مختلف','Different customer'],
    unknown:['ژمارەی نادیار','رقم غير معروف','Unrecognized tracking'],actual:['تۆمارکراو','المسجل','Recorded'],
    missing:['سکانی گەیشتن کەمە','نقص في مسح الوصول','Arrival scans short'],
    extra:['لیبڵ زیاترە لە کارتۆن و دانە','ملصقات أكثر من الصناديق والقطع','More labels than boxes and pieces'],
    wrong_owner:['کڕیار جیاوازە','اختلاف العميل','Customer conflict'],
    waiting:['حەوت ڕۆژ یان زیاتر چاوەڕوانە','معلّق منذ سبعة أيام أو أكثر','Waiting at least seven days'],
    late_load:['باری دواکەوتوو','شحنة متأخرة','Late load'],late_shipment:['بارنامەی دواکەوتوو','بوليصة متأخرة','Late shipment'],
    check:['ژمارەی سکان و کارتۆن بەراورد بکە. کەمیی سکان بە تەنها بەڵگەی ونبوونی پارسێل نییە.',
      'قارن المسحات بالصناديق. نقص المسحات وحده لا يثبت فقدان طرد.',
      'Compare scans with physical boxes. A missing scan alone does not establish that a parcel is lost.'],
    days:['ڕۆژ','أيام','Days'],eta:['بەرواری چاوەڕوانکراو','تاريخ الوصول المتوقع','Expected arrival'],
    estimated:['خەمڵێنراو','تقديري','Estimated'],none:['دیاری نەکراوە','غير محدد','Unspecified'],
    customs:['گومرگ','الجمارك','Customs'],weather:['کەشوهەوا','الطقس','Weather'],
    documents:['بەڵگەنامەکان','المستندات','Documents'],route:['گۆڕینی ڕێگا','تغيير المسار','Route change'],
    transport:['هەڵگری بار','شركة النقل','Carrier'],inspection:['پشکنین','الفحص','Inspection'],
    visible:['کڕیار کات و هۆکاری دواخستن دەبینێت.','سيظهر الموعد وسبب التأخير للعميل.','Customers can see this date and delay reason.'],
    edit:['دەستکاری','تعديل','Edit'],next:['دواتر','التالي','Next'],prev:['پێشوو','السابق','Previous'],
    save:['تۆمارکردن','حفظ','Save'],back:['گەڕانەوە','رجوع','Back'],close:['داخستن','إغلاق','Close'],
    retry:['دووبارە هەوڵ بدەوە','إعادة المحاولة','Retry'],refresh:['نوێکردنەوە','تحديث','Refresh'],
    minimum:['کەمترین کرێ حیساب کرا','طُبّق الحد الأدنى للأجرة','Minimum charge applied'],
    calculate:['حیسابکردن','حساب','Calculate'],search:['گەڕان','بحث','Search'],all:['هەموو','الكل','All'],
    empty:['هیچ تۆمارێک نییە','لا توجد سجلات','No records'],
    saved:['تۆمار کرا','تم الحفظ','Saved'],working:['چاوەڕوان بە…','يرجى الانتظار…','Working…'],
    dueWatch:["بەدواداچوونی قەرز","متابعة المستحقات","Collection reminders"],
    watchHint:["بەپێی کۆنترین قەرزی ماوەی هەر هەژمار و دراو. تەنها لێرە پیشان دەدرێت و هیچ پەیامێک نانێردرێت.","حسب أقدم استحقاق متبقٍ لكل حساب وعملة. العرض داخلي ولا تُرسل رسائل.","Based on the oldest unpaid amount per account, source and currency. Internal reminders only. No messages are sent."],
    watch7:["7–14 ڕۆژ","7–14 يومًا","7–14 days"],
    watch15:["15–29 ڕۆژ","15–29 يومًا","15–29 days"],
    watch30:["30 ڕۆژ و زیاتر","30 يومًا فأكثر","30+ days"],
    watchAmount:["بڕی 7 ڕۆژ و زیاتر","مبلغ متأخر 7 أيام فأكثر","Due for 7+ days"],
    watchAll:["هەموو هەژمارەکان","جميع الحسابات","All accounts"],
    areaReport:["ئەنجامی مانگانەی لقەکان","نتائج الفروع الشهرية","Monthly branch results"],
    closedOrigin:["باری داخراو بەپێی لقی نێرەر","الشحنات المغلقة حسب فرع الإرسال","Closed loads by origin"],
    cashOnly:["پارەی وەرگیراو و دەرکراو لە لقی سندوق پیشان دەدرێت. پارەی وەرگیراو دووبارە وەک داهات حیساب ناکرێت.","تظهر المقبوضات والمدفوعات في فرع الصندوق. لا تُضاف المقبوضات إلى الإيرادات مرة أخرى.","Receipts and payments belong to the drawer branch. Receipts are counted separately from sales."],
    branchCost:["خەرجیی دەرەوەی بار","تكاليف خارج الشحنات","Other operating costs"],
    directNet:["سافیی بارەکان","صافي الشحنات","Load net"],
    monthNet:["سافی دوای خەرجیی لق","الصافي بعد مصاريف الفرع","Net after branch costs"],
    netHint:["بارە داخراوەکانی ئەم مانگە لە کاتی هەولێر. ئەگەر نرخ، لق یان خەرجی تەواو نەبێت، یان پێویست بە گۆڕینی دراو بێت، سافیی کۆتایی دیاری ناکرێت.","الشحنات المغلقة خلال الشهر بتوقيت أربيل. يُحجب الصافي النهائي إذا نقص السعر أو الفرع أو المصروف أو لزم تحويل عملة.","Closed loads use Erbil time. Final net is withheld for incomplete costs, missing branch assignments or missing currency conversions."],
    notAssigned:["لق دیاری نەکراوە","دون فرع","Unassigned"],
    netReady:["سافی دوای خەرجیی تۆمارکراو","الصافي بعد التكاليف المسجلة","Net after recorded costs"],
    netEstimate:["تێچووی گواستنەوە خەمڵێنراوە","تكلفة النقل تقديرية","Estimated carrier cost"],
    netWaiting:["خەرجی چاوەڕێی پەسەندکردنە","مصروف بانتظار الاعتماد","Expense awaiting approval"],
    openCost:["باری کراوە","شحنة مفتوحة","Open load"],
    needsData:["چاوەڕێی تەواوکردن","بانتظار الاستكمال","Needs review"],
    daySheet:["پشکنینی کۆتایی ڕۆژ","مراجعة نهاية اليوم","End-of-day review"],
    usedDrawers:["سندوقی بەکارهاتوو","الصناديق المستخدمة","Active drawers"],
    neededCounts:["پێویستی بە ژماردنە","بحاجة إلى جرد","Counts required"],
    diffDrawers:["سندوقی جیاواز","صناديق بفروقات","Drawers with differences"],
    unmapped:["مامەڵەی دیارینەکراو","حركات غير مصنّفة","Unassigned entries"],
    reviewDay:["پەسەندکردنی ژماردنی ڕۆژ","اعتماد جرد اليوم","Sign off daily counts"],
    reviewAgreed:["ژماردن و باڵانسی هەموو سندوقە بەکارهاتووەکانم پشکنین.","راجعت الجرد والرصيد لكل صندوق مستخدم.","I checked the counts and balances of every active drawer."],
    dayDone:["ژماردنی ڕۆژ پەسەند کرا","تم اعتماد جرد اليوم","Daily counts signed off"],
    dayNew:["دوای پەسەندکردن گۆڕانکاری کراوە. دووبارە بیپشکنەوە.","تغيّرت السجلات بعد الاعتماد. راجعها مجددًا.","Records changed after sign-off. Review again."],
    dayHint:["پەسەندکردن باڵانس ناگۆڕێت. داخستنی مانگ هەر بە جیا دەمێنێت.","الاعتماد لا يغيّر الرصيد. يبقى إقفال الشهر إجراءً منفصلًا.","Sign-off leaves balances unchanged. Month-end locking is separate."],
    missing_checks:["ژماردن یان پشکنین هێشتا تەواو نەبووە.","الجرد أو المراجعة غير مكتملين.","Counts or checks are incomplete."],
    receipt_required:['کۆدی وەرگرتنی کڕیار پێویستە.','يلزم رمز الاستلام من العميل.','Enter the customer’s receipt code.'],
    receipt_mismatch:['کۆدەکە هەڵەیە یان کاتەکەی بەسەرچووە. لە کڕیار کۆدی نوێ بخوازە.','الرمز غير صحيح أو منتهي الصلاحية. اطلب رمزًا جديدًا من العميل.','Incorrect or expired code. Ask the customer for a new one.'],
    invalid:['زانیارییەکان بپشکنە.','تحقق من البيانات.','Check the values.'],
    conflict:['تۆمارەکە گۆڕاوە. نوێی بکەرەوە و بیپشکنە.','تغيّر السجل. حدّث البيانات وراجعها.','The record changed. Refresh and review it.'],
    unavailable:['زانیارییەکان بەردەست نین. دووبارە هەوڵ بدەوە.','تعذر تحميل البيانات. حاول مجدداً.','Data unavailable. Please retry.'],
    rate_changed:['نرخ گۆڕاوە. لیستەکە نوێ بکەرەوە.','تغيّر السعر. حدّث القائمة.','Pricing changed. Refresh the list.'],
    forbidden:['ڕێگەت پێ نەدراوە','لا تملك الصلاحية','Access denied'],
    reason_required:['هۆکار بنووسە','أدخل السبب','Enter a reason'],
    already_closed:['ئەم ژماردنە تۆمار کراوە','سُجل هذا العدّ بالفعل','This count is already recorded'],
    load_closed:['ئەم بارە داخراوە','هذه الشحنة مقفلة','This load is closed'],
  };
  const actor=()=>window.gcStaffIdentity;
  const language=()=>window.GCLocale?.lang||'ckb';
  const t=key=>Object.hasOwn(words,key)?words[key][{ckb:0,ar:1,en:2}[language()]||0]:'—';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean=v=>'<bdi dir="auto">'+esc(v||'—')+'</bdi>';
  const ltr=v=>'<bdi dir="ltr">'+esc(v??'—')+'</bdi>';
  const n=(v,code='')=>v==null || v==='' || !Number.isFinite(Number(v))?'—':
    ltr(Number(v).toLocaleString('en-US',{maximumFractionDigits:2})+(code?' '+code:''));
  const usd=v=>n(v,'USD');
  const instant=v=>!v || !Number.isFinite(Date.parse(v)) ? '—' :
    ltr(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'short'}).format(new Date(v)));
  const today=()=>new Date(Date.now()+10800000).toISOString().slice(0,10);
  const money=()=>['super_admin','admin','accountant','finance'].includes(actor()?.role);
  const manager=()=>['super_admin','admin'].includes(actor()?.role);
  const warehouse=()=>manager()||['operations','warehouse','warehouse_uae','warehouse_china','warehouse_erbil'].includes(actor()?.role);
  const allowed=mode=>({owner:actor()?.role==='super_admin',cash:money(),loads:money(),aging:money(),
    expenses:money(),warehouse:warehouse(),transit:manager(),reviews:manager(),quote:!!actor()})[mode]===true;
  const button=(mode,id='',attrs='')=>allowed(mode)?`<button type="button" translate="no" class="btn gc-biz-open" data-biz="${mode}" data-key="${esc(id)}" ${attrs}>${t(mode)}</button>`:'';
  const controls=(modes)=>modes.map(mode=>button(mode)).join('');
  const btn=(key,props='',primary=false)=>`<button type="button" class="gb-button${primary?' gb-main':''}" ${props}>${t(key)}</button>`;
  const info=(content,tone='')=>`<p class="gb-info ${tone}">${content}</p>`;
  const grid=items=>'<div class="gb-grid">'+items.map(([key,value,small,tone=''])=>`<article class="gb-cell ${tone}"><span>${t(key)}</span><strong>${value}</strong>${small?'<small>'+small+'</small>':''}</article>`).join('')+'</div>';
  const table=(columns,rows)=>!rows?.length?info(t('empty')):
    `<div class="gb-table" role="region" aria-label="${t(columns[0])}" tabindex="0"><table><thead><tr>${columns.map(k=>'<th scope="col">'+t(k)+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(r=>'<tr>'+r.map((v,i)=>'<td data-col="'+t(columns[i])+'">'+v+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
  const title=key=>'<h3>'+t(key)+'</h3>';
  const badge=(count,tone)=>'<span class="gb-badge '+tone+'">'+count+'</span>';
  const dateField=(label,name,value,extra='')=>`<label>${t(label)}<input dir="ltr" type="date" name="${name}" value="${esc(value)}" ${extra}></label>`;
  const amountField=(label,name,step='0.01',min='0.01',value='')=>`<label>${t(label)}<input type="number" name="${name}" required value="${esc(value)}" min="${min}" max="99999999999999" step="${step}" inputmode="decimal" dir="ltr"></label>`;
  const save=(key='save')=>`<button type="submit" class="gb-button gb-main">${t(key)}</button><span data-message role="status"></span>`;
  const option=(value,label,selected)=>`<option value="${esc(value)}"${value===selected?' selected':''}>${esc(label)}</option>`;
  const transitReason=key=>t(key==='carrier'?'transport':key||'none');
  const unitName=row=>[t(row.origin),t(row.mode)].join(' · ');
  // The console can be drawn before the script that talks to the server is there. Without this wait the counts on the
  // buttons were asked for too early and came 90 seconds later.
  async function server(){
    for(let left=100;!window.gcCargoKit&&left;left--) await new Promise(done=>setTimeout(done,80));
    return window.gcCargoKit;
  }
  const call=async(action,data={})=>{
    const owner=actor();
    if(!owner || !document.getElementById('logoutBtn')) throw Error('forbidden');
    const out=await (await server()).controls(action,data,owner.id);
    if(owner!==actor() || !out?.ok) throw Error('unavailable');
    return out;
  };
  const backup=async()=>{
    const out=await window.gcCargoKit.backup(actor().id);
    if(out?.kind!=='backup_status'||out.enabled!==true) return {state:'unverified',setup_failed:out?.setup_failed};
    if (out.state==='verified' && (out.setup_failed||![out.backup,out.restore,out.report].every(x=>x==='success'))) return {state:'unverified'};
    return out;
  };
  let panel,version=0,section='',filter={},owner,invoker,writing=false,model;
  const snapshots=box=>({
    scroll:box.scrollTop,
    forms:[...box.querySelectorAll('form')].map(f=>({key:f.dataset.submission,fields:[...f.querySelectorAll('input,select,textarea')].map(c=>[c.name,c.value])})),
    details:[...box.querySelectorAll('details')].map(d=>d.open),
  });
  function restore(box,draft) {
    [...box.querySelectorAll('form')].forEach((f,i)=>{
      const saved=draft.forms[i];
      if(!saved)return;
      if(saved.key) f.dataset.submission=saved.key;
      for(const [name,value] of saved.fields){
        const field=f.elements.namedItem(name);
        if(!field)continue;
        field.value=value;
        if(field.tagName==='SELECT')field.onchange?.();
      }
      if(!f.hasAttribute('data-quote')) f.oninput?.();
      else if(f.elements.quantity.value!=='1')f.requestSubmit();
    });
    [...box.querySelectorAll('details')].forEach((d,i)=>d.open=!!draft.details[i]);
    box.scrollTop=draft.scroll;
  }
  const active=ticket=>version===ticket && panel?.isConnected && panel.open && owner===actor() && allowed(section);
  const note=e=>t(['invalid','rate_changed','conflict','forbidden','load_closed','already_closed','period_locked','reason_required','missing_checks','receipt_mismatch','receipt_required'].includes(e.body?.error)?e.body.error:'unavailable');
  const content=()=>panel.querySelector('.gb-body');
  function nav(mode,data={},draft) {
    if(!allowed(mode)||writing) return;
    if (!panel?.open) {
      invoker=document.activeElement;
      owner=actor();
      panel=document.createElement('dialog');
      panel.className='gc-business';
      panel.translate=false;
      panel.setAttribute('aria-labelledby','gb-heading');
      panel.innerHTML='<header><h2 id="gb-heading"></h2><button type="button" data-gb-close class="gb-button" autofocus>×</button></header><nav></nav><div class="gb-body"></div>';
      const el=panel,returnTo=invoker;
      el.querySelector('[data-gb-close]').onclick=()=>el.close();
      el.addEventListener('close',()=>{ el.remove(); if(el===panel){version++;writing=false;model=null;returnTo?.focus?.({preventScroll:true});} });
      document.body.appendChild(el); el.showModal();
    }
    section=mode;filter=data;
    panel.dir=language()==='en'?'ltr':'rtl';
    panel.lang=language();
    panel.querySelector('h2').textContent=t(mode);
    panel.querySelector('[data-gb-close]').setAttribute('aria-label',t('close'));
    const tabs=mode==='quote'?[]:['owner','warehouse','reviews','transit','cash','aging','loads'].filter(allowed);
    const select=tabs.length?'<select data-go aria-label="'+t('sections')+'">'+(mode==='expenses'?option('',t('expenses'),''):'')+
      tabs.map(key=>option(key,t(key),mode)).join('')+'</select>':'';
    panel.querySelector('nav').innerHTML=select+tabs.map(key=>btn(key,'data-section="'+key+'"'+(key===mode?' aria-current="page"':''))).join('');
    panel.querySelector('[data-go]')?.addEventListener('change',e=>{ if(e.target.value)nav(e.target.value); });
    panel.querySelectorAll('[data-section]').forEach(b=>b.onclick=()=>nav(b.dataset.section));
    render(false,draft);
  }
  async function render(success=false,draft) {
    const ticket=++version, box=content(), mode=section;
    if(!draft)model=null;
    box.innerHTML=info(t('working'));
    box.setAttribute('aria-busy','true');
    try {
      let out;
      if (draft && model) out=model;
      else if (mode==='owner') {
        const [metrics,status,health]=await Promise.all([call('owner'),backup().catch(()=>({state:'unverified'})),
          window.gcStaffReadiness().catch(()=>({}))]);
        out={...metrics,backup:status,ready:health.ok===true && health.status==='ready'};
      } else if (mode==='quote') out=filter;
      else out=await call(mode,filter);
      if(!active(ticket)) return;
      const draw={owner:ownerPage,cash:cashPage,aging:agingPage,loads:loadsPage,expenses:expensesPage,
        warehouse:warehousePage,reviews:reviewsPage,transit:transitPage,quote:quotePage}[mode];
      const details=draw(out);
      model=out;
      const paging=Number.isInteger(out.page) ? '<div class="gb-tools gb-pages">'+
        (out.page?btn('prev','data-page="'+(out.page-1)+'"'):'')+(out.more?btn('next','data-page="'+(out.page+1)+'"'):'')+'</div>':'';
      box.innerHTML=(success?'<p role="status" class="gb-success">'+t(mode==='expenses'?'awaiting':'saved')+'</p>':'')+
        (mode==='quote'?'':'<div class="gb-tools gb-top">'+(mode==='expenses'?btn('back','data-back'):'')+btn('refresh','data-reload')+'</div>')+
        details+paging;
      box.scrollTop=0;
      box.querySelector('[data-back]')?.addEventListener('click',()=>nav('loads'));
      box.querySelector('[data-reload]')?.addEventListener('click',()=>render());
      box.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>nav(mode,{...filter,page:Number(b.dataset.page)}));
      box.querySelectorAll('[data-expenses]').forEach(b=>b.onclick=()=>nav('expenses',{load_id:b.dataset.expenses}));
      box.querySelector('[data-search]')?.addEventListener('submit',e=>{
        e.preventDefault(); nav(mode,{...filter,page:0,...Object.fromEntries(new FormData(e.currentTarget))});
      });
      box.querySelector('[data-day]')?.addEventListener('change',e=>{ if(e.target.value) nav(mode,{day:e.target.value}); });
      if(mode==='cash') bindCash(box,out);
      if(mode==='aging') box.querySelectorAll('[data-watch]').forEach(b=>b.onclick=()=>{
        const watch=Number(b.dataset.watch);
        nav('aging',watch?{reminder:watch}:{});
      });
      if(mode==='loads')box.querySelector('[data-report-month]')?.addEventListener('change',e=>{
        if(e.target.validity.valid&&/^\d{4}-\d{2}$/.test(e.target.value))nav('loads',{...filter,day:e.target.value+'-01'});
      });
      if(mode==='warehouse')box.querySelectorAll('[data-count-row]').forEach(b=>b.onclick=()=>{
        const item=out.rows[Number(b.dataset.countRow)];
        if(!active(ticket)||!item?.item_id)return;
        panel.close();
        if(b.dataset.reviewCount)window.GCTools.open('work-queue',{action:'detail',
          subject:item.item_id,kind:item.kind==='missing'?'shortage':'overage'});
        else window.gcCargoKit.openItem(item.item_id).catch(()=>window.gcCargoKit.toast(t('unavailable'),'bad'));
      });
      if(mode==='expenses') bindExpenses(box,out);
      if(mode==='transit') bindTransit(box,out);
      if(mode==='quote') bindQuote(box,out);
      if(draft)restore(box,draft);
    } catch {
      if(active(ticket)){
        model=null;
        box.innerHTML='<div role="alert">'+info(t('unavailable'),'gb-warn')+'</div>'+btn('retry','data-reload');
        box.querySelector('[data-reload]').onclick=()=>render();
      }
    } finally { if(active(ticket)) box.removeAttribute('aria-busy'); }
  }
  function submit(form,action,values) {
    form.dataset.submission=crypto.randomUUID();
    const ticket=version;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(writing || !active(ticket) || !form.reportValidity()) return;
      const key=form.dataset.submission;
      const data=values(Object.fromEntries(new FormData(form)));
      if(!data) return;
      const msg=form.querySelector('[data-message]');
      msg.textContent=t('working');writing=true;
      const disabled=[...panel.querySelectorAll('button:not([data-gb-close]),input,select,textarea')].filter(x=>!x.disabled);
      disabled.forEach(x=>x.disabled=true);
      let saved=false;
      try{
        const out=await call(action,{...data,key});
        if(out.saved!==key) throw Error('unavailable');
        saved=true;
      }catch(err){ if(active(ticket)) msg.textContent=note(err); }
      finally{
        disabled.forEach(x=>x.disabled=false);
        if(active(ticket)){
          writing=false;
          if(saved){
            if(action==='add_expense') window.gcCargoKit.refreshLoad(data.load_id).catch(()=>{});
            if(action==='set_transit'){ flags=undefined; updateFlags(); }
            await render(true);
          }else if(panel.lang!==language()){
            nav(section,filter,snapshots(content()));
          }
        }
      }
    };
  }
  const bands=['current_due','under30','days30','days60','days90','undated'];
  const search=()=>`<form class="gb-tools" data-search>
    <label>${t('search')}<input type="search" name="search" maxlength="40" dir="auto" value="${esc(filter.search)}"></label>
    ${section==='aging'?'<label>'+t('days')+'<select name="period">'+option('',t('all'),filter.period)+bands.map(k=>option(k,t(k),filter.period)).join('')+'</select></label>':''}
    <button type="submit" class="gb-button">${t('search')}</button></form>`;
  function agingPage(out){
    const reminders=Array.isArray(out.reminders)?out.reminders:[];
    const watch=reminders.length?'<section class="gb-sheet" data-reminders>'+title('dueWatch')+info(t('watchHint'))+
      '<div class="gb-tools">'+[30,15,7].map(days=>{
        const due=reminders.filter(r=>Number(r.reminder)===days);
        if(!due.length)return '';
        return '<button type="button" class="gb-button" data-watch="'+days+'" aria-pressed="'+(filter.reminder===days)+'">'+
          t('watch'+days)+' · '+n(due.reduce((a,r)=>a+Number(r.accounts),0))+'<br>'+due.map(r=>n(r.overdue,r.currency)).join(' · ')+'</button>';
      }).join('')+btn('watchAll','data-watch="0"')+'</div></section>':'';
    return watch+info(t('ageNote'))+search()+table(['account','source','total','watchAmount',...bands],out.rows.map(x=>[
      clean(x.gc_code)+' '+clean(x.label),t(x.source),n(x.total,x.currency),
      x.reminder?badge(t('watch'+x.reminder),'gb-warn')+' '+n(Number(x.due7)+Number(x.due15)+Number(x.due30),x.currency):'—',
      ...bands.map(k=>Number(x[k])?n(x[k],x.currency):'—')]));
  }
  function netLabel(x){
    if(x.net==null)return t('incomplete');
    if(x.confidence==='pending')return t('netWaiting')+' · '+usd(x.awaiting_usd);
    if(x.confidence==='estimate')return t('netEstimate');
    return t(x.confidence==='settled'?'netReady':'openCost');
  }
  function monthly(report){
    if(!report?.branches)return '';
    const name=r=>t(r.branch==='unknown'?'notAssigned':r.branch);
    const values=(rows,k)=>rows.map(v=>n(v[k],v.currency)).join('<br>')||'—';
    return '<section class="gb-sheet" data-area-report><div class="gb-tools"><h3>'+t('areaReport')+'</h3>'+
      '<label>'+t('date')+'<input data-report-month dir="ltr" type="month" min="1900-01" max="'+today().slice(0,7)+'" value="'+esc(report.month.slice(0,7))+'"></label></div>'+
      info(t('netHint'))+
      table(['branch','closedOrigin','sales','carrier','extraCost','directNet','branchCost','monthNet'],report.branches.map(x=>[
        name(x),n(x.loads)+(x.incomplete?'<br>'+badge(t('needsData')+' · '+n(x.incomplete),'gb-warn'):''),
        usd(x.billed),usd(x.carrier),usd(x.expenses),usd(x.direct_net),values(x.overhead,'amount'),
        x.after_overhead==null&&x.loads?badge(t('needsData'),'gb-warn'):usd(x.after_overhead)]))+
      '<details><summary>'+t('receipts')+' · '+t('disbursements')+'</summary>'+info(t('cashOnly'))+
        table(['branch','receipts','disbursements'],report.branches.map(x=>[name(x),values(x.cash,'received'),values(x.cash,'spent')]))+
      '</details></section>';
  }
  function loadsPage(out){
    return monthly(out.report)+title('loads')+search()+info(t('costNote'))+table(['load','sales','carrier','extraCost','net','expenses'],out.rows.map(x=>[
      clean(x.load_code)+' · '+unitName(x),usd(x.billed),usd(x.carrier),usd(x.expenses),
      x.net==null?badge(t('incomplete'),'gb-warn'):usd(x.net)+'<small>'+netLabel(x)+'</small>',
      btn('expenses','data-expenses="'+esc(x.id)+'"')]));
  }
  function reviewSheet(x,locked){
    if(!x)return '';
    return '<section class="gb-sheet" data-day-review>'+title('daySheet')+
      grid([['usedDrawers',n(x.used)],['neededCounts',n(x.recount),'',x.recount?'gb-warn':''],
        ['diffDrawers',n(x.mismatch),'',x.mismatch?'gb-warn':''],['unmapped',n(x.unmatched),'',x.unmatched?'gb-warn':''],
        ['pending',n(x.pending),'',x.pending?'gb-warn':'']])+
      (x.signed_at?info(t(x.changed?'dayNew':'dayDone')+' · '+clean(x.signed_by)+' · '+instant(x.signed_at),x.changed?'gb-warn':'gb-good'):'')+
      (x.ready&&(!x.signed_at||x.changed)&&!locked&&manager()?
        '<form class="gb-form" data-sign-day><label class="gb-wide">'+t('reviewAgreed')+
        '<select name="confirm" required><option value="">—</option><option value="yes">'+t('reviewDay')+'</option></select></label>'+
        save('reviewDay')+'</form>':'')+info(t('dayHint'))+'</section>';
  }
  function warehousePage(out){
    const canReview=r=>window.GCTools && (manager() || (r.kind==='missing'
      ? actor()?.role==='warehouse_erbil' || ['hawler','erbil','all'].includes(actor()?.branch)
      : actor()?.role==='warehouse_'+(r.origin==='dubai'?'uae':r.origin) || [r.origin,'all'].includes(actor()?.branch)));
    return info(t('check'))+info(t('countHelp'))+table(['reason','load','account','tracking','expected','actual','days','compareLine'],out.rows.map((r,i)=>[
      badge(t(r.kind),'gb-warn'),clean(r.code)+' · '+t(r.origin),clean(r.gc_code),clean(r.tracking),n(r.expected),n(r.actual),n(r.days),
      r.item_id && ['missing','extra'].includes(r.kind) && window.gcCargoKit?
        '<div class="gb-tools">'+btn('compareLine','data-count-row="'+i+'"')
        +(canReview(r)?btn('followCount','data-count-row="'+i+'" data-review-count="1"'):'')+'</div>':'—']));
  }
  function reviewsPage(out){
    return table(['time','staff','tracking','reason','printed','chosen','registered','assigned'],out.rows.map(r=>[
      instant(r.at),clean(r.staff),clean(r.tracking),t(r.reason==='other'?'different':r.reason==='missing'?'missingCode':r.reason),
      clean(r.codes?.join(' · ')),clean(r.selected),clean(r.registered),badge(clean(r.assigned),r.override?'gb-warn':'')]));
  }
  const cashRow=x=>t(x.branch)+' · '+esc(x.currency);
  function cashPage(out){
    const locked=!!out.cutoff&&out.day<=out.cutoff;
    return dateField('date','day',out.day,'data-day required max="'+today()+'"')+info(t('countNote'))+
      (locked?info(t('period_locked')+' '+ltr(out.cutoff),'gb-warn'):'')+
      reviewSheet(out.review,locked)+
      (out.unassigned&&!out.review?info(n(out.unassigned)+' '+t('unassigned'),'gb-warn'):'')+
      '<div class="gb-duo">'+out.rows.map((r,i)=>`<section class="gb-sheet">
        <h3>${cashRow(r)} ${r.revision?badge(t(r.stale?'ledgerChange':'closed'),r.stale?'gb-warn':'gb-good'):''}</h3>
        ${grid(['opening','receipts','disbursements','expected'].map(k=>[k,n(r[k],r.currency)]))}
        ${r.revision?'<p>'+t('counted')+' '+n(r.counted,r.currency)+' · '+t('difference')+' '+n(r.difference,r.currency)+'</p>'+
          '<small>'+clean(r.closed_by)+' · '+instant(r.closed_at)+'</small>':''}
        ${locked?'':`<details ${!r.revision||r.stale?'open':''}><summary>${t(r.revision?'recount':'cash')}</summary>
          <form class="gb-form" data-count-cash="${i}">
          ${amountField('counted','counted',r.currency==='IQD'?'1':'0.01','0')}
          <label>${t('note')}<input name="note" dir="auto" maxlength="400" ${r.revision?'required':''}></label>
          <output aria-live="polite">${t('difference')} —</output>${save()}</form></details>`}
      </section>`).join('')+'</div>'+title('history')+
      table(['branch','revision','expected','counted','difference','staff','note','time'],out.history.map(x=>[
        cashRow(x),n(x.revision),n(x.expected,x.currency),n(x.counted,x.currency),n(x.difference,x.currency),clean(x.staff?.full_name),clean(x.note),instant(x.created_at)]));
  }
  function bindCash(box,out){
    const sheet=box.querySelector('[data-sign-day]');
    if(sheet)submit(sheet,'sign_day',data=>data.confirm==='yes'?{day:out.day,version:out.review.version,confirm:true}:null);
    box.querySelectorAll('[data-count-cash]').forEach(form=>{
      const row=out.rows[Number(form.dataset.countCash)];
      const update=()=>{
        const field=form.elements.counted, diff=field.value!=='' && field.validity.valid?
          (Math.round(Number(field.value)*100)-Math.round(Number(row.expected)*100))/100:null;
        form.elements.note.required=!!(row.revision||diff);
        const value=form.querySelector('output');
        value.className=diff?'gb-warn':'';
        value.innerHTML=t('difference')+' '+n(diff,row.currency);
      };
      form.oninput=update;
      submit(form,'close_cash',data=>{
        if(form.elements.note.required&&!String(data.note).trim()){
          form.querySelector('[data-message]').textContent=t('reason_required');
          form.elements.note.focus();return;
        }
        return {...data,day:out.day,branch:row.branch,currency:row.currency,revision:row.revision,version:row.ledger_version};
      });
    });
  }
  function expensesPage(out){
    const x=out.load;
    return '<h3>'+t('load')+' '+clean(x.load_code)+' · '+unitName(x)+'</h3>'+
      grid([['sales',usd(x.billed)],['carrier',usd(x.carrier)],['extraCost',usd(x.expenses)],
        ['net',usd(x.net),netLabel(x),x.confidence==='settled'&&Number(x.net)>=0?'gb-good':'gb-warn']])+
      info(t('costNote'))+table(['description','source','value','fx','extraCost','date'],out.expenses.map(r=>[
        clean(r.description),t(r.company_cost_id?'linked':'local'),n(r.amount,r.currency),ltr(r.units_per_usd),usd(r.usd),instant(r.created_at)]))+
      (out.pending?.length?title('pending')+table(['description','value','date'],out.pending.map(r=>[
        clean(r.description),n(r.amount,r.currency),instant(r.created_at)])):'')+
      (!out.write?'':`<section class="gb-sheet"><h3>${t('add')}</h3>${info(t('awaiting'))}<form class="gb-form" data-expense>
        <label class="gb-wide">${t('source')}<select name="cost_id">
        ${option('',t('local'))}${out.available.map(c=>option(c.id,(c.description||c.category)+' · '+c.amount+' '+c.currency+' · '+String(c.occurred_at).slice(0,10))).join('')}</select></label>
        <label class="gb-wide">${t('description')}<input name="description" required minlength="2" maxlength="180" dir="auto"></label>
        <label>${t('currency')}<select name="currency">${['USD','IQD','AED','CNY'].map(c=>option(c,c)).join('')}</select></label>
        ${amountField('value','amount')}${amountField('fx','rate','0.000001','0.000001','1')}
        <output aria-live="polite"></output>${save('add')}</form></section>`);
  }
  function bindExpenses(box,out){
    const form=box.querySelector('[data-expense]');
    if(!form) return;
    const {cost_id,amount,currency,rate,description}=form.elements;
    const update=()=>{
      const fx=Number(rate.value);
      form.querySelector('output').innerHTML=t('extraCost')+' '+usd(fx>0 && amount.value?Number(amount.value)/fx:null);
    };
    currency.onchange=()=>{
      rate.readOnly=currency.value==='USD'; rate.value=rate.readOnly?'1':'';
      amount.step=amount.min=currency.value==='IQD'?'1':'0.01';
      update();
    };
    cost_id.onchange=()=>{
      const cost=out.available.find(c=>c.id===cost_id.value);
      amount.readOnly=currency.disabled=!!cost;
      description.value=String(cost?.description||cost?.category||'').slice(0,180);
      currency.value=cost?.currency||'USD';amount.value=cost?.amount||'';
      currency.onchange();
    };
    currency.onchange();form.oninput=update;
    submit(form,'add_expense',data=>({...data,currency:currency.value,load_id:out.load.id}));
  }
  function transitPage(out){
    const reasons=['customs','weather','carrier','documents','route','inspection','other'];
    return info(t('visible'))+search()+(out.rows.length?out.rows.map((r,i)=>`<details class="gb-sheet" ${filter.id?'open':''}>
      <summary>${t(r.kind)} ${clean(r.code)} · ${unitName(r)} · ${ltr(r.eta_day)} ${r.estimated?t('estimated'):''}
      ${r.days_left<0?badge(t('days')+' '+n(-r.days_left),'gb-warn'):''} ${r.reason?transitReason(r.reason):''}</summary>
      <form class="gb-form" data-transit="${i}">
        ${dateField('eta','day',r.eta_day)}
        <label>${t('reason')}<select name="reason">${option('',t('none'))+reasons.map(k=>option(k,transitReason(k),r.reason)).join('')}</select></label>
        ${save()}</form></details>`).join(''):info(t('empty')));
  }
  function bindTransit(box,out){
    box.querySelectorAll('[data-transit]').forEach(form=>{
      const row=out.rows[Number(form.dataset.transit)];
      submit(form,'set_transit',values=>{
        if(!values.day&&!values.reason){form.querySelector('[data-message]').textContent=t('invalid');return;}
        return {...values,id:row.id,kind:row.kind};
      });
    });
  }
  function quotePage(out){
    return '<h3>'+clean(out.product)+'</h3><form class="gb-form" data-quote>'+
      '<label>'+esc(out.unit)+'<input name="quantity" required type="number" min="0.001" max="100000" step="0.001" value="1" dir="ltr" inputmode="decimal"></label>'+
      save('calculate')+'<output class="gb-wide" aria-live="polite"></output></form>';
  }
  function bindQuote(box,out){
    const form=box.querySelector('[data-quote]'),target=form.querySelector('output');
    let count=0;
    const ticket=version;
    form.oninput=()=>{++count;target.textContent='';};
    form.onsubmit=async e=>{
      e.preventDefault();
      const seq=++count,quantity=Number(form.elements.quantity.value);
      const fresh=()=>seq===count && active(ticket);
      target.textContent=t('working');
      try {
        const q=await call('quote',{rate_id:out.rate_id,quantity});
        if(!fresh())return;
        if(q.quantity!==quantity || q.rate_id!==out.rate_id || Number(q.rate)!==Number(out.rate)) return void (target.textContent=t('rate_changed'));
        target.innerHTML=usd(q.usd)+' · '+n(q.iqd,'IQD')+(q.minimum?' · '+t('minimum'):'');
      }catch(err){if(fresh())target.textContent=note(err);}
    };
    form.requestSubmit();
  }
  function ownerPage(out){
    const period=(k,p)=>'<section class="gb-sheet"><h3>'+t(k)+' · '+ltr(p.start)+(p.start!==p.through?' – '+ltr(p.through):'')+'</h3>'+
      table(['currency','sales','costs','net'],p.book.map(x=>[clean(x.currency),n(x.revenue,x.currency),n(x.costs,x.currency),n(x.net,x.currency)]))+
      '<p>'+t('closedLoads')+' · '+n(p.loads.closed)+'</p>'+
      (p.loads.closed?grid([['sales',usd(p.loads.revenue)],['net',usd(p.loads.net),p.loads.incomplete?t('incomplete'):'']]):'')+'</section>';
    const status=out.backup,channel=out.whatsapp||{};
    const needs=channel.fresh?[['provider','sender'],['template','template'],['webhook','webhook'],['enabled','waEnable'],['healthy','waWorker']]
      .filter(([k])=>!channel[k]).map(([,key])=>t(key)).join(' · '):t('waWorker');
    const tone=status.state==='verified'?'gb-good':'gb-warn';
    const runPath=Number.isSafeInteger(status.run_id)&&status.run_id>0?'/actions/runs/'+status.run_id:'/actions/workflows/backup.yml';
    const backupLabel=status.setup_failed?'setup':
      status.state==='running'?
        status.backup==='running'?'copyingBackup':status.restore==='running'?'testingRestore':status.report==='running'?'savingResult':'running':
      status.state==='failed'&&status.backup==='success'?
        status.restore==='failure'?'restoreFailed':status.restore==='success'&&status.report==='failure'?'reportFailed':'unverified':
      status.state;
    const url='https://github.com/AliBlbas/Globall-Cloud';
    return info(t('dashboardNote'))+
      grid([['received',n(out.received)],['inbound',n(out.inbound)],['late_load',n(out.alerts.late_load||0)],
        ['late_shipment',n(out.alerts.late_shipment||0)]])+
      '<div class="gb-duo">'+period('day',out.day)+period('month',out.month)+'</div>'+
      title('cash')+table(['branch','balance','counted','difference'],out.cash.map(r=>[cashRow(r),n(r.expected,r.currency),
        n(r.counted,r.currency),r.stale?badge(t('ledgerChange'),'gb-warn'):n(r.difference,r.currency)]))+
      (out.unassigned?info(n(out.unassigned)+' '+t('unassigned')):'')+
      title('debts')+table(['source','currency','total','owed30'],out.debts.map(r=>[t(r.source),clean(r.currency),n(r.total,r.currency),n(r.overdue,r.currency)]))+
      title('activity')+table(['staff','actions','reviews','latest'],out.staff.map(r=>[clean(r.name),n(r.actions),n(r.reviews),instant(r.last_at)]))+
      title('warehouse')+grid(['missing','extra','wrong_owner','waiting'].map(k=>[k,n(out.alerts[k]||0),'',out.alerts[k]?'gb-warn':'']))+
      title('health')+grid([['service',t(out.ready?'verified':'unverified'),instant(out.checked_at),out.ready?'gb-good':'gb-warn'],
        ['wa',t(channel.ready?'waReady':channel.fresh?'setup':'unverified'),
          [instant(channel.checked_at),needs].filter(Boolean).join(' · '),channel.ready?'gb-good':'gb-warn'],
        ['backup',t(backupLabel),instant(status.started_at),tone],
        ['outbox',n((out.outbox.pending||0)+(out.outbox.processing||0)),t('failed')+' '+n(out.outbox.failed||0),out.outbox.failed?'gb-warn':'']])+
      '<div class="gb-tools"><a class="gb-button" target="_blank" rel="noopener noreferrer" href="'+url+runPath+'">'+t('backup')+'</a>'+
      '<a class="gb-button" target="_blank" rel="noopener noreferrer" href="'+url+'/blob/Product/docs/WHATSAPP-STAGES.md">'+t('waGuide')+'</a>'+
      (status.setup_failed?'<a class="gb-button" target="_blank" rel="noopener noreferrer" href="'+url+'/settings/secrets/actions">'+t('settings')+'</a>':'')+'</div>';
  }
  // The count is derived from still-open records, without writing alerts
  // or changing the read/unread state of the existing notification centre.
  let refreshTimer=0, flags;
  function flagCount(person) {
    if (flags?.person===person && flags.expires>Date.now()) return flags.value;
    const value=call('warehouse_count').then(out=>{
      if (!Number.isSafeInteger(out.count)||out.count<0) throw Error('invalid');
      return out.count;
    }).catch(error=>{ if(flags?.value===value) flags=undefined; throw error; });
    flags={person,expires:Date.now()+20000,value};
    return value;
  }
  async function updateFlags(){
    clearTimeout(refreshTimer);
    const list=[...document.querySelectorAll('[data-biz="warehouse"]')];
    if(!warehouse() || !list.length || document.hidden) return;
    const person=actor();
    try{
      const count=await flagCount(person);
      if(person!==actor()) return;
      // Safari gives no click when the pressed words are replaced: they change inside the same text node.
      for(const b of list) if(b.isConnected){
        b.firstChild.data=t('warehouse')+(count?' · '+count:'');
        b.classList.toggle('gb-attention',!!count);
      }
    }catch{ for(const b of list) if(b.isConnected) b.firstChild.data=t('warehouse')+' · —'; }
    if(person===actor() && list.some(b=>b.isConnected)){ clearTimeout(refreshTimer); refreshTimer=setTimeout(updateFlags,90000); }
  }
  let support,supportUser;
  function mountSupport(target){
    if(!target || !manager() || !window.GCCare || target.querySelector('[data-open-care]'))return;
    if(supportUser!==actor()){
      support?.close();
      const person=actor();
      supportUser=person;
      support=window.GCCare.init({staff:true,call,active:()=>person===actor()&&manager()&&!!document.getElementById('logoutBtn')});
    }
    target.insertAdjacentHTML('beforeend','<button class="btn" translate="no" type="button" data-open-care="list">'+window.GCCare.t('queue')+'</button>');
    support.refresh();
  }
  function mount(root,tab){
    if(!root || !actor()) return;
    if(tab==='overview'){
      const items=controls(['owner','warehouse']);
      const target=root.querySelector('.tower-hero');
      if(items && target && !root.querySelector('[data-biz-tools]'))
        target.insertAdjacentHTML('afterend','<div class="gb-tools gb-nav" data-biz-tools>'+items+'</div>');
    }
    if(tab==='alerts'){
      const target=root.querySelector('.gc-live-wh-hero-actions');
      if(target && !target.querySelector('[data-biz]')) target.insertAdjacentHTML('beforeend',controls(['warehouse','transit','reviews']));
    }
    if(tab==='finance'){
      const target=root.querySelector('#financeTop .actions');
      const daily=root.querySelector('#financeTop .fin-daily-actions');
      if (daily && !daily.querySelector('[data-biz=cash]')) daily.insertAdjacentHTML('beforeend',button('cash'));
      if(target && !target.querySelector('[data-biz]')) target.insertAdjacentHTML('beforeend',controls(daily?['aging','loads']:['cash','aging','loads']));
    }
    window.GCTools?.mount(root,tab);
    if(tab==='overview'||tab==='alerts')mountSupport(root.querySelector('[data-biz-tools],.gc-live-wh-hero-actions'));
    if(root.querySelector('[data-biz="warehouse"]')) updateFlags();
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest?.('button[data-biz]');
    if(!b||b.disabled||!document.getElementById('logoutBtn'))return;
    const mode=b.dataset.biz, key=b.dataset.key;
    const data=mode==='expenses'?{load_id:key}:mode==='transit'&&key?{id:key,kind:'load'}:
      mode==='quote'?{rate_id:key,unit:b.dataset.unit,rate:b.dataset.rate,product:b.dataset.product}:{};
    nav(mode,data);
  });
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateFlags();});
  window.addEventListener('gc:languagechange',()=>{
    for(const b of document.querySelectorAll('[data-biz]')) if(allowed(b.dataset.biz))b.textContent=t(b.dataset.biz);
    updateFlags();
    if(panel?.open&&!writing){
      // Reuse the same ledger snapshot and idempotency keys when translating a draft.
      nav(section,filter,model && snapshots(content()));
    }
  });
  window.addEventListener('gc:staff-verified',()=>{ if(panel?.open&&actor()!==owner)panel.close();if(actor()!==supportUser)support?.close(); });
  window.gcBusiness=Object.freeze({button,controls,mount,updateFlags,t});
  window.dispatchEvent(new CustomEvent('gc:business-ready'));
})();
