/* Globall Cloud — production invoice workflow with selectable themes. */
(() => {
  'use strict';

  const SUPABASE_URL = 'https://ahslifnthiwfkmaswjno.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_M4UtzEbCLwMCd9LanFWw5g_5b7-fWda';
  const API = `${SUPABASE_URL}/functions/v1/logistics-control-plane`;
  const SUPER_API = `${SUPABASE_URL}/functions/v1/super-admin-control`;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
  const n = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
  const money = (value, currency = 'USD') => `${n(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  const invoiceWords = {
    finance: ['دارایی', 'المالية', 'Finance'],
    invoice: ['پسووڵە', 'فاتورة', 'Invoice'],
    create: ['دروستکردنی پسووڵە', 'إنشاء فاتورة', 'Create invoice'],
    newInvoice: ['پسووڵەی نوێ', 'فاتورة جديدة', 'New invoice'],
    editInvoice: ['دەستکاریی پسووڵە', 'تعديل الفاتورة', 'Edit invoice'],
    history: ['مێژووی پسووڵەکان', 'سجل الفواتير', 'Invoice history'],
    localLabels: ['ستیکەری گەیاندنی ناوخۆیی', 'ملصقات التوصيل المحلي', 'Local delivery labels'],
    printLabels: ['چاپی ستیکەرەکان', 'طباعة الملصقات', 'Print labels'],
    labelCheck: ['ناو، ناونیشان و ژمارەی کارتۆنەکانم بەراورد کرد لەگەڵ باری ئامادەی ناردن.', 'تحققت من الاسم والعنوان وعدد الصناديق للشحنة المعدّة للإرسال.', 'I verified the recipient, address and actual carton count for this delivery.'],
    labelHint: ['کۆی ئینڤۆیس تەنها لە یەکەمە؛ بە مانای پارەی وەرگرتن نییە. ئەمە تۆماری ناردن یان وەرگرتن نییە.', 'إجمالي الفاتورة على الملصق الأول فقط، وليس مبلغ التحصيل. الطباعة لا تسجّل إرسالاً أو استلاماً.', 'Invoice total appears only on label 1; not cash to collect. Printing does not record dispatch or receipt.'],
    labelFind: ['ژمارەی تەواوی ئینڤۆیس بنووسە', 'أدخل رقم الفاتورة الكامل', 'Enter the full invoice number'],
    labelHandoff: ['داواکاری گەیاندن', 'طلب التوصيل', 'Delivery request'],
    labelMismatch: ['ئینڤۆیس و زانیاری گەیاندن یەک ناگرنەوە یان مۆڵەت نییە. پێش چاپ پشتڕاستی بکەرەوە.', 'لا تتطابق الفاتورة وبيانات التوصيل أو لا يوجد إذن. تحقّق قبل الطباعة.', 'Invoice and delivery details do not match, or access is unavailable. Verify before printing.'],
    labelLinkHint: ['هاوتایی کۆدی کڕیار بە تەنها بەڵگەی ئەم بارە نییە. ژمارەی ئینڤۆیس و کارتۆنەکان بەراورد بکە.', 'رمز العميل وحده لا يثبت الشحنة. قارن رقم الفاتورة والصناديق.', 'Matching the customer code alone does not prove the shipment. Compare the invoice number and physical cartons.'],
    labelPaperRef: ['ژمارەی ئینڤۆیس لە بەڵگەی بارەکە بنووسە', 'اكتب رقم الفاتورة من مستند الشحنة', 'Enter invoice reference from the shipment paperwork'],
    labelActualCount: ['ژمارەی کارتۆنی ڕاستەقینە', 'عدد الصناديق الفعلي', 'Actual carton count'],
    labelExpected: ['ژمارەی کارتۆنی ئینڤۆیس', 'عدد صناديق الفاتورة', 'Invoice carton count'],
    labelPhoneCheck: ['تەنها مۆبایلە پشتڕاستکراوەکان هەڵبژێرە', 'اختر أرقام الهاتف المؤكدة فقط', 'Select only independently verified phone numbers'],
    labelReview: ['ژمارەی ئینڤۆیس و کارتۆن و مۆبایلی پشتڕاستکراو پێویستن.', 'يلزم تطابق رقم الفاتورة وعدد الصناديق وهاتف مؤكد.', 'Matching invoice reference, carton count and a verified phone are required.'],
    labelInvalid: ['ستیکەر ئامادە نەبوو. ئینڤۆیسی دەرچوو، ناونیشان، ناو، بڕ و 1–500 کارتۆنی پشتڕاستکراو پێویستن.', 'تعذّر إعداد الملصق. يلزم فاتورة صادرة واسم وعنوان ومبلغ و1–500 صندوقاً مؤكداً.', 'Cannot prepare labels: an issued invoice, name, address, total and 1–500 confirmed cartons are required.'],

    latest: ['گەڕان لە پسووڵە بارکراوەکان. دەتوانیت کۆنترەکانیش بهێنیت.', 'ابحث في الفواتير المحمّلة أو حمّل الأقدم.', 'Search loaded invoices or load older ones.'],
    prevPage: ['پێشوو', 'السابق', 'Previous'],
    nextPage: ['دواتر', 'التالي', 'Next'],
    older: ['پسووڵە کۆنترەکان بهێنە', 'تحميل فواتير أقدم', 'Load older invoices'],
    search: ['گەڕان لە پسووڵەکان', 'البحث في الفواتير', 'Search invoices'],
    searchHint: ['پسووڵە، کڕیار، بار یان وەسڵ', 'الفاتورة أو العميل أو الشحنة أو الإيصال', 'Invoice, customer, shipment or receipt'],
    statusFilter: ['دۆخی پسووڵە', 'حالة الفاتورة', 'Invoice status'],
    all: ['هەموو دۆخەکان', 'كل الحالات', 'All statuses'],
    draft: ['ڕەشنووس', 'مسودة', 'Draft'],
    issued: ['دەرچووە', 'صادرة', 'Issued'],
    partially_paid: ['بەشێکی دراوە', 'مدفوعة جزئياً', 'Partially paid'],
    paid: ['دراوە', 'مدفوعة', 'Paid'],
    overdue: ['کاتی تێپەڕیوە', 'متأخرة', 'Overdue'],
    cancelled: ['هەڵوەشاوەتەوە', 'ملغاة', 'Cancelled'],
    unpaid: ['نەدراوە', 'غير مدفوعة', 'Unpaid'],
    status: ['دۆخ', 'الحالة', 'Status'],
    shipment: ['بار', 'الشحنة', 'Shipment'],
    customer: ['کڕیار', 'العميل', 'Customer'],
    total: ['کۆی گشتی', 'الإجمالي', 'Total'],
    amount: ['بڕی پارە', 'المبلغ', 'Amount'],
    due: ['وادەی پارەدان', 'تاريخ الاستحقاق', 'Due date'],
    actions: ['کردارەکان', 'الإجراءات', 'Actions'],
    close: ['داخستن', 'إغلاق', 'Close'],
    cancel: ['هەڵوەشاندنەوە', 'إلغاء', 'Cancel'],
    view: ['بینین', 'عرض', 'View'],
    print: ['چاپ', 'طباعة', 'Print'],
    edit: ['دەستکاری', 'تعديل', 'Edit'],
    fix: ['چاککردن', 'تصحيح', 'Correct'],
    fixTitle: ['ژمارە، بار، هەڵوەشاندنەوە یان سڕینەوە', 'الرقم أو الشحنة أو الإلغاء أو الحذف', 'Number, shipment, cancellation or deletion'],
    reprint: ['دووبارە چاپکردن', 'إعادة الطباعة', 'Reprint'],
    refresh: ['نوێکردنەوە', 'تحديث', 'Refresh'],
    retry: ['دووبارە هەوڵ بدەرەوە', 'إعادة المحاولة', 'Try again'],
    nothing: ['هیچ پسووڵەیەک بەم فلتەرە نەدۆزرایەوە.', 'لا توجد فواتير مطابقة.', 'No invoices match these filters.'],
    empty: ['هێشتا هیچ پسووڵەیەک تۆمار نەکراوە.', 'لم تُسجل أي فاتورة بعد.', 'No invoices have been recorded yet.'],
    loading: ['پسووڵەکان بار دەکرێن…', 'جارٍ تحميل الفواتير…', 'Loading invoices…'],
    loadFail: ['پسووڵەکان بار نەبوون.', 'تعذّر تحميل الفواتير.', 'Could not load the invoices.'],
    timeout: ['وەڵامی سێرڤەر دواکەوت.', 'تأخر رد الخادم.', 'The server took too long to respond.'],
    incomplete: ['لیستی پسووڵەکان بە تەواوی نەگەیشت.', 'قائمة الفواتير غير مكتملة.', 'The invoice list is incomplete.'],
    login: ['تکایە دووبارە بچۆ ژوورەوە.', 'يرجى تسجيل الدخول مجدداً.', 'Please sign in again.'],
    loadOptions: ['بارەکان بار دەکرێن…', 'جارٍ تحميل الشحنات…', 'Loading shipments…'],
    noOptions: ['هیچ بارێکی چالاک لەم لقەدا نییە', 'لا توجد شحنات نشطة في هذا الفرع', 'No active shipments in this branch'],
    wrongOption: ['ئەم بارە لە لیستی بارە ڕێپێدراوەکاندا نییە. فاتورە بۆ بارێکی تر لێرە دروست ناکرێت.', 'هذه الشحنة غير متاحة. لن تُنشأ فاتورة لشحنة أخرى هنا.', 'This shipment is unavailable. No invoice will be created for a different shipment here.'],
    noShipment: ['پێش دروستکردنی پسووڵە بارێک تۆمار بکە.', 'سجّل شحنة قبل إنشاء الفاتورة.', 'Register a shipment before creating an invoice.'],
    chooseShipment: ['بارێک هەڵبژێرە…', 'اختر شحنة…', 'Choose a shipment…'],
    noName: ['بێ ناو', 'بدون اسم', 'Unnamed'],
    sameShipment: ['فاتورە بۆ هەمان بار ئامادە دەکرێت؛ هێشتا پاشەکەوت نەکراوە.', 'الفاتورة لهذه الشحنة ولم تُحفظ بعد.', 'This invoice is for the selected shipment. It has not been saved.'],
    available: ['باری بەردەست. زانیاریی کڕیار لە بارەکەوە دەهێنرێت.', 'شحنة متاحة. ستُملأ بيانات العميل من الشحنة.', 'available. Customer details come from the shipment.'],
    optionsFail: ['بارەکان بار نەبوون.', 'تعذّر تحميل الشحنات.', 'Could not load shipments.'],
    unsupported: ['دراوی ئەم پسووڵەیە بۆ دەستکاری پشتگیری ناکرێت.', 'لا يمكن تعديل فاتورة بهذه العملة.', 'This invoice currency is unsupported for editing.'],
    shipmentGC: ['بار یان کۆدی GC', 'الشحنة أو رمز GC', 'Shipment or GC code'],
    amountPaid: ['پارەی دراو', 'المبلغ المدفوع', 'Amount paid'],
    correctPaid: ['ڕاستکردنەوەی کۆی پارەی دراو', 'تصحيح إجمالي المبلغ المدفوع', 'Correct total amount paid'],
    received: ['پارەی نوێی وەرگیراو', 'دفعة جديدة', 'New payment'],
    previously: ['پێشتر', 'سابقاً', 'Previously'],
    changes: ['هەموو گۆڕانکارییەک لە تۆماری چالاکیدا دەنووسرێت.', 'تُحفظ كل التغييرات في سجل النشاط.', 'All changes are recorded in the activity log.'],
    invoiceNo: ['ژمارەی پسووڵە', 'رقم الفاتورة', 'Invoice number'],
    invoiceDate: ['بەرواری پسووڵە', 'تاريخ الفاتورة', 'Invoice date'],
    shipmentDate: ['بەرواری بار', 'تاريخ الشحنة', 'Shipment date'],
    receipt: ['ژمارەی وەسڵ', 'رقم الإيصال', 'Receipt number'],
    receiptRef: ['ئاماژەی وەسڵ', 'مرجع الإيصال', 'Receipt reference'],
    billTo: ['بۆ کڕیار', 'فاتورة باسم', 'Bill to'],
    customerName: ['ناوی کڕیار', 'اسم العميل', 'Customer name'],
    address: ['ناونیشان', 'العنوان', 'Address'],
    erbil: ['هەولێر', 'أربيل', 'Erbil'],
    mobile: ['مۆبایلی کڕیار', 'هاتف العميل المحمول', 'Customer mobile'],
    phone: ['تەلەفۆن', 'الهاتف', 'Phone'],
    shipDesc: ['وەسفی بار', 'وصف الشحنة', 'Shipment description'],
    autoNames: ['بەتاڵی بهێڵە بۆ ناوی کاڵاکان', 'اتركه فارغاً لاستخدام أسماء السلع', 'Leave blank to use item names'],
    boxes: ['ژمارەی کارتۆن', 'عدد الصناديق', 'Boxes'],
    pieces: ['ژمارەی پارچە', 'عدد القطع', 'Pieces'],
    rate: ['نرخی دۆلار بە دینار', 'سعر الدولار بالدينار', 'USD to IQD rate'],
    dailyRate: ['نرخی ڕۆژی پسووڵە', 'سعر يوم الفاتورة', 'Rate on the invoice date'],
    currency: ['دراوی پسووڵە', 'عملة الفاتورة', 'Invoice currency'],
    design: ['شێوازی پسووڵە', 'تصميم الفاتورة', 'Invoice design'],
    classic: ['کلاسیکی گڵۆباڵ', 'غلوبال الكلاسيكي', 'Globall Classic'],
    modern: ['فەرمیی نوێ', 'رسمي حديث', 'Modern formal'],
    light: ['سادە و ڕوون', 'فاتح بسيط', 'Simple light'],
    dark: ['تۆخ', 'داكن', 'Dark'],
    sky: ['ئاسمانی و سەوز', 'سماوي ونعناعي', 'Sky and mint'],
    gold: ['ڕەش و زێڕین', 'أسود وذهبي', 'Black and gold'],
    item: ['ناوی کاڵا', 'وصف الصنف', 'Item description'],
    quantity: ['بڕ', 'الكمية', 'Quantity'],
    unit: ['یەکە', 'الوحدة', 'Unit'],
    price: ['نرخی یەکە', 'سعر الوحدة', 'Unit price'],
    removeItem: ['لابردنی کاڵا', 'إزالة الصنف', 'Remove item'],
    addItem: ['زیادکردنی کاڵا', 'إضافة صنف', 'Add item'],
    subtotal: ['کۆی کاڵا', 'المجموع الفرعي', 'Subtotal'],
    previous: ['قەرزی پێشوو', 'الدين السابق', 'Previous debt'],
    charges: ['خەرجی زیادە', 'رسوم إضافية', 'Additional charges'],
    discount: ['داشکاندن', 'الخصم', 'Discount'],
    tax: ['باج', 'الضريبة', 'Tax'],
    notes: ['تێبینیی ناوخۆیی', 'ملاحظات داخلية', 'Internal notes'],
    saveChanges: ['پاشەکەوتکردنی گۆڕانکاری و چاپ', 'حفظ التغييرات والطباعة', 'Save changes and print'],
    save: ['پاشەکەوتکردن و چاپکردن', 'حفظ وطباعة', 'Save and print'],
    remaining: ['ماوە', 'المتبقي', 'Balance due'],
    contents: ['ناوەڕۆکی پسووڵە', 'بنود الفاتورة', 'Invoice items'],
    noItems: ['هیچ کاڵایەک تۆمار نەکراوە.', 'لا توجد أصناف مسجلة.', 'No items recorded.'],
    popup: ['پەنجەرەی چاپ نەکرایەوە. تکایە ڕێگە بە پاپ‌ئەپ بدە و دووبارە هەوڵ بدەوە.', 'تعذّر فتح نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.', 'Allow pop-ups to open the print window and try again.'],
    preparing: ['پسووڵەکە ئامادە دەکرێت…', 'جارٍ إعداد الفاتورة…', 'Preparing invoice…'],
    saving: ['پسووڵەکە پاشەکەوت دەکرێت…', 'جارٍ حفظ الفاتورة…', 'Saving invoice…'],
    sameRequired: ['تکایە هەمان باری ڕێپێدراو هەڵبژێرە.', 'اختر الشحنة المحددة والمسموح بها.', 'Select the same permitted shipment.'],
    needItem: ['لانیکەم یەک کاڵا بە ناو و بڕی دروست پێویستە.', 'أضف صنفاً واحداً على الأقل مع اسم وكمية صحيحة.', 'Enter at least one item with a name and a positive quantity.'],
    overpaid: ['پارەی دراو نابێت لە کۆی پسووڵە زیاتر بێت.', 'يجب ألا يتجاوز المدفوع إجمالي الفاتورة.', 'Payment cannot exceed the invoice total.'],
    needRate: ['نرخی دۆلار بە دینار بنووسە.', 'أدخل سعر الدولار بالدينار.', 'Enter the USD to IQD rate.'],
    detailsFail: ['BOX / PCS / مۆبایل لەگەڵ فاتورەکە پاشەکەوت نەکران. لە دووبارە چاپدا دەرناکەون.', 'لم تُحفظ تفاصيل الطباعة كالصناديق والقطع والهاتف. قد لا تظهر عند إعادة الطباعة.', 'Print details such as boxes, pieces and phone were not saved and may be missing from reprints.'],
    paymentFail: ['پارەدان تۆمار نەکرا', 'تعذّر تسجيل الدفعة', 'Payment was not recorded'],
    savedWarning: ['فاتورە پاشەکەوت کرا. تکایە ئەمانە بپشکنە', 'حُفظت الفاتورة. يُرجى مراجعة ما يلي', 'Invoice saved. Please review'],
    saved: ['فاتورە پاشەکەوت کرا و ئامادەی چاپە.', 'حُفظت الفاتورة وهي جاهزة للطباعة.', 'Invoice saved and ready to print.'],
    failed: ['پسووڵەکە پاشەکەوت نەکرا.', 'تعذّر حفظ الفاتورة.', 'Could not save the invoice.'],
    unknown: ['ئەنجامی پاشەکەوتکردن نادیارە. پێش دووبارەکردنەوە مێژووی پسووڵەکان بپشکنە.', 'تعذّر تأكيد الحفظ. راجع سجل الفواتير قبل إعادة المحاولة.', 'Could not confirm the save. Check invoice history before retrying.'],
    checkPayment: ['پێش دووبارە تۆمارکردن مێژووی پارەدان بپشکنە.', 'تحقّق من سجل الدفعات قبل المحاولة مجدداً.', 'Check the payment history before trying again.'],
    printFailed: ['پسووڵەکە پاشەکەوت کرا. لە مێژووی پسووڵەکانەوە دووبارە چاپی بکەرەوە.', 'حُفظت الفاتورة. أعِد طباعتها من سجل الفواتير.', 'Invoice saved. Reprint it from invoice history.'],
    restricted: ['پارەدان بۆ ڕەشنووس یان پسووڵەی هەڵوەشاوە تۆمار ناکرێت.', 'لا تُسجل دفعة لفاتورة مسودة أو ملغاة.', 'Payments cannot be recorded on draft or cancelled invoices.'],
    reason: ['هۆکار (پێویستە)', 'السبب (مطلوب)', 'Reason (required)'],
    reasonHint: ['ژمارەکە بە هەڵە نووسرابوو', 'أُدخل الرقم بالخطأ', 'The number was entered incorrectly'],
    reasonShort: ['هۆکارێکی کورت بنووسە (لانیکەم 3 پیت).', 'اكتب سبباً من ثلاثة أحرف على الأقل.', 'Enter a reason of at least three characters.'],
    reasonNote: ['هەموو گۆڕانکارییەک هۆکاری دەوێت و تۆمار دەکرێت.', 'كل تغيير يتطلب سبباً ويُسجّل.', 'All corrections require a reason and are logged.'],
    noPaidChange: ['تەنها کاتێک پارەی دراو سفرە دەتوانیت بار بگۆڕیت، پسووڵە هەڵبوەشێنیتەوە یان بیسڕیتەوە.', 'يجب أن يكون المبلغ المدفوع صفراً قبل تغيير الشحنة أو الإلغاء أو الحذف.', 'The amount paid must be zero to change shipments, cancel or delete.'],
    correctHeading: ['ڕاستکردنەوەی ژمارە و بار', 'تصحيح الرقم والشحنة', 'Correct number and shipment'],
    keepShipment: ['هەمان بار', 'الشحنة نفسها', 'Keep shipment'],
    correct: ['پاشەکەوتکردنی ڕاستکردنەوە', 'حفظ التصحيح', 'Save correction'],
    restoreHeading: ['گەڕاندنەوەی پسووڵە', 'استعادة الفاتورة', 'Restore invoice'],
    voidHeading: ['هەڵوەشاندنەوەی پسووڵە', 'إلغاء الفاتورة', 'Cancel invoice'],
    restoreInfo: ['پسووڵەکە دەگەڕێتەوە بۆ دۆخی دەرچوو.', 'ستعود الفاتورة إلى حالة صادرة.', 'The invoice will return to issued status.'],
    voidInfo: ['پسووڵەکە دەمێنێتەوە و بە هەڵوەشاوە پیشان دەدرێت.', 'ستبقى الفاتورة في السجل بحالة ملغاة.', 'The invoice will remain on record as cancelled.'],
    restore: ['گەڕاندنەوە', 'استعادة', 'Restore'],
    deleteHeading: ['سڕینەوەی هەمیشەیی', 'حذف نهائي', 'Permanent deletion'],
    deleteInfo: ['تەنها بۆ پسووڵەی هەڵە کە تۆماری پارەدانی نییە. کۆپییەکی تەواو لە تۆماری چالاکیدا دەمێنێتەوە.', 'للفواتير الخاطئة التي ليس لها سجل دفعات فقط. تبقى نسخة كاملة في سجل النشاط.', 'Only for incorrect invoices with no payment records. A full copy remains in the activity log.'],
    confirm: ['ژمارەی پسووڵەکە بنووسە بۆ دڵنیابوون', 'أدخل رقم الفاتورة للتأكيد', 'Enter the invoice number to confirm'],
    delete: ['سڕینەوەی پسووڵە', 'حذف الفاتورة', 'Delete invoice'],
    repair: ['چاککردنی پسووڵە', 'تصحيح الفاتورة', 'Correct invoice'],
    optionsWarn: ['لیستی بارەکان نەهات. هێشتا دەتوانیت ژمارەکە بگۆڕیت.', 'تعذّر تحميل الشحنات. ما زال بإمكانك تغيير الرقم.', 'Shipments could not be loaded. You can still change the number.'],
    busy: ['خەریکە…', 'جارٍ التنفيذ…', 'Working…'],
    noChange: ['هیچ گۆڕانکارییەک نییە.', 'لا توجد تغييرات.', 'Nothing to change.'],
    corrected: ['پسووڵەکە ڕاست کرایەوە.', 'صُحّحت الفاتورة.', 'Invoice corrected.'],
    voided: ['پسووڵەکە هەڵوەشێنرایەوە.', 'أُلغيت الفاتورة.', 'Invoice cancelled.'],
    restored: ['پسووڵەکە گەڕایەوە.', 'استُعيدت الفاتورة.', 'Invoice restored.'],
    deleted: ['پسووڵەکە سڕایەوە.', 'حُذفت الفاتورة.', 'Invoice deleted.'],
    superOnly: ['تەنها بەڕێوەبەری گشتی دەتوانێت ئەم گۆڕانکارییە بکات.', 'هذا التغيير متاح للمشرف العام فقط.', 'Only the super admin can make this change.'],
    duplicate: ['ئەم ژمارەیە پێشتر بۆ پسووڵەیەکی تر بەکارهاتووە.', 'هذا الرقم مستخدم بفاتورة أخرى.', 'Another invoice already has this number.'],
    refundFirst: ['ئەم پسووڵەیە پارەی لەسەر دراوە. سەرەتا پارەدانەکان بپشکنە.', 'لهذه الفاتورة دفعات. راجعها أولاً.', 'This invoice has payments. Review them first.'],
    hasHistory: ['ئەم پسووڵەیە تۆماری پارەدانی هەیە و ناسڕدرێتەوە.', 'لا يمكن حذف فاتورة لها سجل دفعات.', 'Invoices with payment records cannot be deleted.'],
    exactNumber: ['ژمارەی پسووڵەکە بە وردی بنووسە.', 'اكتب رقم الفاتورة كما هو.', 'Type the invoice number exactly.'],
    shipmentMissing: ['بارەکە نەدۆزرایەوە.', 'لم يُعثر على الشحنة.', 'Shipment not found.'],
    invoiceMissing: ['پسووڵەکە نەدۆزرایەوە. لیستەکە نوێ بکەرەوە.', 'لم يُعثر على الفاتورة. حدّث القائمة.', 'Invoice not found. Refresh the list.'],
    changed: ['پسووڵەکە گۆڕاوە. لیستەکە نوێ بکەرەوە و دووبارە هەوڵ بدە.', 'تغيّرت الفاتورة. حدّث القائمة وأعد المحاولة.', 'The invoice has changed. Refresh the list and try again.'],
    onlyVoid: ['تەنها پسووڵەی هەڵوەشاوە دەگەڕێتەوە.', 'يمكن استعادة فاتورة ملغاة فقط.', 'Only cancelled invoices can be restored.'],
    invalidNo: ['تەنها پیت و ژمارە و بۆشایی و . / _ # - بەکاربهێنە.', 'استخدم حروفاً وأرقاماً ومسافات و . / _ # - فقط.', 'Use letters, numbers, spaces and . / _ # - only.'],
    failedAction: ['کردارەکە سەرکەوتوو نەبوو.', 'تعذّر إكمال الإجراء.', 'Could not complete the action.'],
    payment: ['پارەدان', 'الدفع', 'Payment'],
    logistics: ['لۆجستیکی جیهانی', 'الخدمات اللوجستية العالمية', 'Global logistics'],
    trade: ['بۆ بازرگانیی گشتی و هاوردە و هەناردە', 'للتجارة العامة والاستيراد والتصدير', 'General trading, import and export'],
    office: ['هەولێر - هەولێری نوێ، تەنیشت پەیمانگای گەشە', 'أربيل - هوليري نوي، بجوار معهد گەشە', 'Erbil, Hawleri Nwe, next to Gasha Institute'],
    thanks: ['سوپاس بۆ مامەڵەکردنت لەگەڵ گڵۆباڵ کڵاود.', 'شكراً لتعاملكم مع غلوبال كلاود.', 'Thank you for your business with Globall Cloud.'],
    rateLabel: ['نرخی 1 دۆلار', 'سعر الدولار', 'Rate per USD'],
    qtyBoxes: ['کارتۆن', 'صناديق', 'Boxes'],
    qtyPieces: ['پارچە', 'قطع', 'Pieces'],
    needNumber: ['ژمارەی پسووڵەکە تەواو بنووسە.', 'أكمل رقم الفاتورة.', 'Complete the invoice number.'],
    paymentLimit: ['بڕەکە زیاترە لە پارەی ماوە.', 'المبلغ يتجاوز الرصيد المستحق.', 'Payment exceeds the invoice balance.'],
    issuedShipment: ['نێردراوە', 'أُرسلت', 'Dispatched'],
    delivered: ['گەیەندراوە', 'سُلّمت', 'Delivered'],
    in_transit: ['لە ڕێگادایە', 'في الطريق', 'In transit'],
    receivedShipment: ['وەرگیراوە', 'مُستلمة', 'Received'],
    arrived: ['گەیشتووە', 'وصلت', 'Arrived'],
    pending: ['چاوەڕوانە', 'قيد الانتظار', 'Pending'],
    created: ['تۆمارکراوە', 'مُسجّلة', 'Registered'],
    processing: ['لە جێبەجێکردندایە', 'قيد المعالجة', 'Processing'],
  };
  const locale = () => window.gcStaffFinanceLocale;
  const it = key => {
    if (!Object.hasOwn(invoiceWords,key)) return '';
    const words = invoiceWords[key];
    return locale()?.pick(...words) || words[0];
  };
  const shipmentState = status => {
    const key = String(status || '').toLowerCase().replace(/[ -]/g,'_');
    return it(({received:'receivedShipment', dispatched:'issuedShipment', sent:'issuedShipment'})[key] || key);
  };
  const invoiceDate = value => locale()?.date(value,false) || window.GCDate?.date(value) || value || '—';
  const localDay = (value) => {
    if (locale()) return locale().day(typeof value === 'number' ? new Date(value).toISOString() : value);
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  };
  const today = () => localDay(Date.now());
  const authClient = () => window.gcSupabase || window.sb || null;
  const session = async () => {
    const client = authClient();
    if (!client?.auth?.getSession) throw new Error(it('login'));
    return (await client.auth.getSession())?.data?.session || null;
  };

  const request = async (url, options = {}, owner = window.gcStaffIdentity) => {
    const current = await session();
    if (owner !== window.gcStaffIdentity || !current?.access_token || (current.user?.id && window.gcStaffIdentity?.id && current.user.id !== window.gcStaffIdentity.id)) throw new Error(it('login'));
    const response = await fetch(url, {
      ...options,
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${current.access_token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      },
      cache: 'no-store'
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(result.error || `Invoice HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return result;
  };
  const get = (url) => request(url);
  const post = async (action, data, owner) => {
    const result = await request(API, { method: 'POST', body: JSON.stringify({ action, data }) }, owner);
    return result.item || result;
  };
  const superPost = (action, data) => request(SUPER_API, { method: 'POST', body: JSON.stringify({ action, data }) });
  const SUPER_ERRORS = [
    [/Only the Super Admin/i, 'superOnly'],
    [/Another invoice already has this number|duplicate key/i, 'duplicate'],
    [/Refund the payments/i, 'refundFirst'],
    [/payment records/i, 'hasHistory'],
    [/Type the invoice number exactly/i, 'exactNumber'],
    [/Write a short reason/i, 'reasonShort'],
    [/Nothing to change/i, 'noChange'],
    [/Shipment not found/i, 'shipmentMissing'],
    [/Invoice not found/i, 'invoiceMissing'],
    [/changed meanwhile/i, 'changed'],
    [/Only a cancelled invoice/i, 'onlyVoid'],
    [/An invoice number is/i, 'invalidNo'],
    [/Payment exceeds the invoice balance/i, 'paymentLimit'],
    [/session|unauthori[sz]ed|expired token/i, 'login'],
  ];
  // Same toast element the Staff Console uses, so the confirmation looks the same.
  const notify = (message) => {
    let el = document.getElementById('gcToast');
    if (!el) { el = document.createElement('div'); el.id = 'gcToast'; el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = message;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.remove(), 3400);
  };
  const superError = (error, fallback = 'failedAction') => {
    const message = String(error?.message || '');
    if (error?.status === 401) return it('login');
    const hit = SUPER_ERRORS.find(([pattern]) => pattern.test(message));
    if (hit) return locale() ? it(hit[1]) : (hit[1] === 'paymentLimit' ? message : it(hit[1]));
    if (Object.values(invoiceWords).some(values => values.includes(message))) return message;
    return it(fallback);
  };

  const styles = `
    @page { size: A4; margin: 0; }
    :root { --navy:#0b2748; --navy2:#123b62; --teal:#0bb4ad; --gold:#e1b52b; --ink:#14243a; --muted:#6a7787; --line:#d8e2ea; --paper:#f5f9fc; }
    * { box-sizing: border-box; }
    body { margin:0; background:var(--paper); color:var(--ink); font-family:Inter,"Noto Sans",Arial,sans-serif; }
    .invoice { width:210mm; min-height:297mm; margin:0 auto; background:var(--paper); overflow:visible; }
    .invoice-header { min-height:52mm; padding:10mm 14mm 8mm; background:linear-gradient(120deg,var(--navy),var(--navy2)); color:#fff; position:relative; overflow:hidden; }
    .invoice-header:after { content:""; position:absolute; width:70mm; height:70mm; right:-25mm; top:-43mm; border-radius:50%; background:rgba(11,180,173,.16); }
    .brand { display:flex; align-items:center; gap:5mm; position:relative; z-index:1; }
    .brand img { width:22mm; height:22mm; border-radius:50%; background:#fff; object-fit:cover; }
    .brand h1 { margin:0; font-size:9mm; line-height:1; letter-spacing:.4px; }
    .brand p { margin:2.5mm 0 0; color:#c6dfeb; font-size:3mm; font-weight:700; letter-spacing:.45px; }
    .brand small { display:block; margin-top:1.5mm; color:#d6e9ef; font-size:2.7mm; }
    .invoice-badge { position:absolute; z-index:2; right:14mm; top:9mm; width:44mm; padding:5mm; text-align:center; color:var(--navy); background:#fff; border-radius:3mm; box-shadow:0 5px 18px rgba(0,0,0,.16); }
    .invoice-badge b { display:block; font-size:4mm; letter-spacing:1px; }
    .invoice-badge strong { display:block; margin-top:1.8mm; color:var(--teal); font-size:4mm; }
    .invoice-badge span { display:block; margin-top:1.5mm; color:var(--muted); font-size:2.5mm; }
    .accent { height:1mm; background:linear-gradient(90deg,var(--gold),#ff9e5a,var(--teal)); }
    .body { padding:6mm 14mm 9mm; }
    .contact { padding-bottom:5mm; color:var(--navy); font-size:2.9mm; font-weight:750; }
    .contact span:not(:last-child):after { content:"•"; margin:0 3.5mm; color:var(--teal); }
    .card { background:#fff; border:1px solid var(--line); border-radius:3mm; box-shadow:0 3px 12px rgba(16,40,68,.06); }
    .customer { display:grid; grid-template-columns:1.1fr 2fr; gap:5mm; padding:5mm; align-items:center; }
    .label { color:var(--teal); text-transform:uppercase; letter-spacing:.6px; font-size:2.8mm; font-weight:850; }
    .bill h2 { margin:2mm 0 2.5mm; color:var(--navy); font-size:6mm; }
    .bill p { margin:0; color:var(--muted); font-size:2.8mm; }
    .meta { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:2.5mm; }
    .meta-box { min-height:20mm; padding:3.5mm 2.5mm; text-align:center; background:#f1f7fa; border:1px solid #dbe7ed; border-radius:2mm; }
    .meta-box label,.meta-box em { display:block; color:var(--muted); font-size:2.6mm; font-weight:750; }
    .meta-box em { margin-top:1mm; color:var(--teal); font-style:normal; }
    .meta-box strong { display:block; margin-top:2mm; color:var(--ink); font-size:3.5mm; }
    .status { display:flex; justify-content:space-between; margin-top:4mm; padding:3.5mm 5mm; border-radius:2.5mm; background:linear-gradient(100deg,var(--navy),#183c62); color:#fff; font-size:3mm; font-weight:850; }
    .status .total { color:var(--gold); }
    .items { margin-top:4mm; overflow:hidden; }
    .items-head,.item-row { display:grid; grid-template-columns:2fr .8fr .9fr 1fr .9fr; align-items:center; }
    .items-head { padding:3.5mm 4mm; border-radius:2.5mm 2.5mm 0 0; background:var(--navy); color:#fff; font-size:2.8mm; font-weight:850; }
    .items-head small { display:block; margin-top:1mm; color:var(--gold); font-size:2.4mm; }
    .item-row { min-height:14mm; padding:4mm; border:1px solid var(--line); border-top:0; background:#fff; font-size:3.2mm; }
    .item-row .item { border-left:2mm solid var(--teal); margin-left:-4mm; padding-left:4mm; font-weight:850; }
    .item-row .muted { color:var(--muted); }
    .item-row .amount { color:var(--navy); font-weight:850; }
    .financial { display:grid; grid-template-columns:1fr 1.05fr; gap:7mm; margin-top:6mm; padding:5mm; }
    .payment { padding-right:4mm; border-right:1px solid var(--line); }
    .payment .paid { margin:5mm 0 4mm; color:var(--navy); font-size:5mm; font-weight:900; }
    .mini { color:var(--muted); font-size:2.8mm; line-height:1.55; }
    .balance { display:inline-block; padding:3mm 4mm; border-radius:2mm; background:linear-gradient(100deg,var(--teal),#088fb8); color:#fff; font-size:2.7mm; font-weight:850; }
    .summary .sumline { display:flex; justify-content:space-between; padding:1.8mm 0; color:var(--muted); font-size:2.9mm; font-weight:750; }
    .summary .sumline b { color:var(--ink); font-size:3.3mm; }
    .bottom { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:5mm; margin-top:5mm; }
    .bottom .card { min-height:20mm; padding:4mm 5mm; display:flex; justify-content:space-between; align-items:center; gap:4mm; }
    .currency-total .mini { max-width:78mm; }
    .currency-total .value { color:var(--navy); font-size:5mm; font-weight:950; white-space:nowrap; }
    .theme-dark .currency-total .value,.theme-gold .currency-total .value { color:#f2f8ff; }
    .footer { margin-top:5mm; padding-top:4mm; border-top:1px solid var(--line); color:var(--muted); font-size:2.6mm; }
    .footer strong { color:var(--navy); font-size:2.9mm; }
    .thanks { margin-top:2mm; color:var(--teal); font-weight:850; }
    .theme-dark { --navy:#071426; --navy2:#122554; --teal:#19e6d2; --gold:#ffd45a; --ink:#f2f8ff; --muted:#a5b7c9; --line:#294563; --paper:#091523; }
    .theme-dark .card,.theme-dark .item-row { background:#10263c; }
    .theme-dark .meta-box { background:#142d3d; border-color:#3e6384; }
    .theme-dark .bill h2,.theme-dark .item-row .amount,.theme-dark .payment .paid,.theme-dark .iqd,.theme-dark .summary .sumline b,.theme-dark .footer strong { color:#f2f8ff; }
    .theme-dark .contact { color:#dcecff; }
    .theme-gold { --navy:#111; --navy2:#26231d; --teal:#c7a44a; --gold:#e4bf5b; --ink:#f4efe3; --muted:#b8b0a0; --line:#4a4130; --paper:#151515; }
    .theme-gold .card,.theme-gold .item-row { background:#1a1a18; }
    .theme-gold .meta-box { background:#172a3a; border-color:#675832; }
    .theme-gold .bill h2,.theme-gold .item-row .amount,.theme-gold .payment .paid,.theme-gold .iqd,.theme-gold .summary .sumline b,.theme-gold .footer strong { color:#f4efe3; }
    .theme-sky { --navy:#28546b; --navy2:#6d9db0; --teal:#52b7a4; --gold:#a9a35c; --ink:#294253; --muted:#718590; --line:#d4e5e6; --paper:#f8fcfc; }
    .theme-sky .invoice-header { background:linear-gradient(120deg,#dff0f5,#e8f4ef); color:var(--navy); }
    .theme-sky .brand h1 { color:var(--navy); }.theme-sky .brand p,.theme-sky .brand small { color:#527386; }
    .theme-sky .card,.theme-sky .item-row { background:#fff; }.theme-sky .meta-box { background:#eff8f5; }
    .invoice {color:var(--ink); overflow-wrap:anywhere; -webkit-print-color-adjust:exact; print-color-adjust:exact}
    .invoice-header {display:grid;grid-template-columns:minmax(0,1fr) 50mm;gap:4mm;align-items:center;min-height:42mm;padding:6mm 12mm}
    .brand h1 {font-size:7.3mm}.invoice-badge {position:relative;inset:auto;width:auto;padding:3mm}
    .invoice-badge strong,.invoice-badge span{color:var(--navy)}
    .customer {grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:3mm}
    .meta {grid-template-columns:repeat(2,minmax(0,1fr))}.meta-box{min-height:0;padding:2mm}.meta-box strong{margin-top:1mm}
    .description {grid-column:1/-1;font-size:3.2mm}.payment{border:0;padding:0}.financial{gap:4mm}
    table.items {width:100%;border-collapse:collapse;table-layout:fixed;overflow:visible}
    .items thead {display:table-header-group}
    .items tr {display:table-row;break-inside:avoid;page-break-inside:avoid}
    .items th,.items td {padding:2mm; text-align:start}
    .items th:first-child{width:30%}.items th:nth-child(2),.items th:nth-child(3){width:13%}
    .items .item-row .item {border:0;border-inline-start:1.4mm solid var(--teal);padding:2mm}
    .bottom .card {gap:2mm;flex-wrap:wrap}.bottom .card .value {font-size:4.2mm;white-space:normal}
    .theme-gold .contact { color:#f4efe3 }.theme-light { --paper:#fff;--teal:#007570;--navy:#173148 }
    .invoice-header,.customer,.status,.bottom,.financial,.footer {break-inside:avoid}
    .invoice .body { padding:4mm 12mm;line-height:1.35 }.invoice .contact{padding-bottom:3mm}
    .invoice .financial {margin-top:4mm;padding:4mm}.invoice .meta-box{padding:1.5mm}
    .invoice .bottom,.invoice .footer{margin-top:4mm}.invoice .footer{padding-top:3mm}
    .invoice .payment .paid{margin:3mm 0}.invoice .summary .sumline{padding:1.3mm 0}
    @media print { body { background:var(--paper); } .invoice { margin:0; } }
  `;

  // title is HTML: callers escape what they put in it.
  const openModal = (body, footer, title = it('create')) => {
    document.getElementById('gcInvoiceModal')?.remove();
    const modal = document.createElement('div');
    modal.id = 'gcInvoiceModal';
    modal.className = 'gc-invoice-modal';
    locale()?.apply(modal);
    const trigger = document.activeElement;
    modal.innerHTML = `<div class="gc-invoice-modal-card" role="dialog" aria-modal="true" aria-labelledby="gcInvoiceTitle">
      <div class="gc-invoice-modal-head"><div><span>GLOBALL CLOUD · ${it('finance')}</span><h2 id="gcInvoiceTitle">${title}</h2></div>
        <button type="button" aria-label="${it('close')}" data-invoice-close>×</button></div>
      <div class="gc-invoice-modal-body" tabindex="0">${body}</div>
      <div class="gc-invoice-modal-foot">${footer}</div></div>`;
    document.body.appendChild(modal);
    const close = () => {
      modal.remove();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
    modal.addEventListener('click', event => { if (event.target === modal || event.target.closest('[data-invoice-close]')) close(); });
    modal.addEventListener('keydown', event => {
      if (event.isComposing || event.defaultPrevented) return;
      if (event.key === 'Escape') { event.preventDefault(); close(); return; }
      if (event.key !== 'Tab') return;
      const targets = [...modal.querySelectorAll('button,input,textarea,select,[tabindex]')].filter(el =>
        !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
      const first = targets[0], last = targets[targets.length - 1];
      if (first && document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    });
    modal.querySelector('[data-invoice-close]').focus({ preventScroll: true });
    return modal;
  };

  const roundMoney = value => Math.round((value + Number.EPSILON * Math.abs(value)) * 100) / 100;
  const line = (item = {}) => `<div class="gc-invoice-line" data-invoice-line>
    <label><span>${it('item')}</span><input name="description" placeholder="${it('item')}" value="${esc(item.description ?? '')}"></label>
    <label><span>${it('quantity')}</span><input name="quantity" type="number" min="0" step="any" value="${esc(item.quantity ?? 1)}" placeholder="${it('quantity')}"></label>
    <label><span>${it('unit')}</span><input name="basis" placeholder="${it('unit')}" value="${esc(item.basis ?? item.unit ?? '')}"></label>
    <label><span>${it('price')}</span><input name="unit_price" type="number" min="0" step="any" value="${esc(item.unit_price ?? 0)}" placeholder="${it('price')}"></label>
    <label><span>${it('amount')}</span><output dir="ltr" data-line-amount>0.00</output></label>
    <button type="button" data-remove-line aria-label="${it('removeItem')}">×</button>
  </div>`;
  const role = () => String(window.gcStaffIdentity?.role || '');
  const FINANCE_EDITORS = ['admin', 'super_admin', 'accountant'];
  // Date columns are calendar days. Timestamps need the same local day as GCDate in the history.
  const dateOnly = (value) => {
    const raw = String(value || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    return /^\d{4}-\d{2}-\d{2}[T ]/.test(raw) ? localDay(raw) : '';
  };


  const loadInvoiceOptions = async (form, shipmentId = '') => {
    const select = form.elements.shipment_id;
    const message = form.closest('.gc-invoice-modal').querySelector('#gcInvoiceMsg');
    const contextualSave = form.closest('.gc-invoice-modal').querySelector('#gcSaveInvoice');
    contextualSave.disabled = true;
    select.innerHTML = `<option value="">${it('loadOptions')}</option>`;
    try {
      const result = await get(`${API}?kind=invoice_options&limit=200`);
      if (!form.isConnected) return;
      if (!Array.isArray(result?.items)) throw new Error(it('optionsFail'));
      const available = result.items;
      const shipments = shipmentId ? available.filter(item => String(item.id) === shipmentId) : available;
      if (!shipments.length) {
        select.innerHTML = `<option value="">${it('noOptions')}</option>`;
        message.textContent = it(shipmentId ? 'wrongOption' : 'noShipment');
        return;
      }
      select.innerHTML = `<option value="">${it('chooseShipment')}</option>` + shipments.map((item) => {
        const code = item.customer_gc_code || item.tracking_number || item.id;
        const name = item.customer_name || it('noName');
        const status = shipmentState(item.operational_status || item.status);
        const label = [code, name, status].filter(Boolean).join(' · ');
        return `<option value="${esc(item.id)}" data-name="${esc(name)}" data-date="${esc(item.created_at || '')}" data-label="${esc(code)}">${esc(label)}</option>`;
      }).join('');
      if (Number(result.exchange_rate_usd_iqd) > 0) form.elements.iqd_exchange_rate.value = String(result.exchange_rate_usd_iqd);
      select.addEventListener('change', () => {
        const option = select.options[select.selectedIndex];
        form.elements.bill_to_name.value = option?.dataset.name || '';
        form.elements.shipment_date.value = dateOnly(option?.dataset.date);
        form.elements.shipment_label.value = option?.dataset.label || '';
      });
      if (shipmentId) {
        select.value = shipmentId;
        if (select.value !== shipmentId) return;
        select.dispatchEvent(new Event('change', {bubbles:true}));
      }
      contextualSave.disabled = false;
      message.textContent = shipmentId ? it('sameShipment') : `${shipments.length} ${it('available')}`;
    } catch (error) {
      select.innerHTML = `<option value="">${it('optionsFail')}</option>`;
      message.textContent = superError(error,'optionsFail');
    }
  };

  const nonIssuedLabel = data => {
    const status = String(data.status || '').toLowerCase();
    if (/cancel|void/.test(status)) return 'VOID • هەڵوەشاوەتەوە';
    return status === 'draft' ? 'DRAFT • ڕەشنووس' : '';
  };
  const printClassicInvoice = (data, win) => {
    if (!win) { alert(it('popup')); return; }
    win.opener = null;
    const formatDate = (value) => {
      const raw = String(value || '').trim().slice(0, 40);
      return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw.slice(8, 10) + '.' + raw.slice(5, 7) + '.' + raw.slice(0, 4) : esc(raw || '—');
    };
    const formatNumber = (value, digits = 2) => n(value).toLocaleString('en-US', {
      minimumFractionDigits: digits, maximumFractionDigits: digits
    });
    const items = Array.isArray(data.line_items) ? data.line_items : [];
    const subtotal = data.subtotal == null ? items.reduce((sum,row) => sum+n(row.amount ?? roundMoney(n(row.quantity)*n(row.unit_price))),0) : n(data.subtotal);
    const previousDebt = n(data.previous_debt);
    const additional = n(data.additional_charges);
    const discount = n(data.discount), tax = n(data.tax);
    const total = data.total == null ? Math.max(0, subtotal + previousDebt + additional - discount + tax) : n(data.total);
    const paid = n(data.paid_total);
    const balance = nonIssuedLabel(data) || data.status === 'paid' ? 0 : Math.max(0,total-paid);
    const rate = n(data.iqd_exchange_rate);
    const totalIqd = data.total_iqd == null ? (rate > 0 ? Math.round(total * rate) : null) : n(data.total_iqd);
    const boxCount = n(data.box_count);
    const pcsCount = n(data.pcs_count);
    // Quantities print as entered (0.9, 10.4); money always has two decimals and a leading $ ($16.60).
    const formatQty = (value) => n(value).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    const usd = (value) => '$' + formatNumber(value, 2);
    // Like the workbook, the shipment line lists the goods when no description was typed (E.L.C • SHEIN).
    const shipmentText = String(data.shipment_description || '').trim()
      || items.map((item) => String(item.description || '').trim()).filter(Boolean).join(' • ');
    const state = nonIssuedLabel(data) || (total > 0 && balance <= 0 ? 'PAID • دراوە'
      : paid > 0 ? 'PARTIALLY PAID • بەشێک دراوە'
      : 'UNPAID • نەدراوە');
    const classicStyles = [
      '@page{size:A4;margin:0}',
      ':root{--navy:#0b2035;--teal:#0d8582;--gold:#d8a900;--ink:#152334;--line:#d4d9dc;--pale:#fff7d8;--soft:#eef2f5}',
      '*{box-sizing:border-box}',
      'html,body{margin:0;padding:0;background:#fff;color:var(--ink);font-family:Arial,"Noto Sans Arabic",sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}',
      '.gc-classic{width:210mm;min-height:297mm;margin:0 auto;background:#fff;overflow:visible;font-size:9pt}',
      '.topline{height:8mm;background:var(--navy);color:var(--gold);display:flex;align-items:center;justify-content:center;font-size:10pt;font-weight:900;letter-spacing:.4px}',
      '.brand{height:30mm;padding:2mm 5mm;display:grid;grid-template-columns:27mm 1fr;gap:3mm;align-items:center;direction:ltr;border-bottom:1px solid var(--line);border-top:0}',
      '.brand img{width:24mm;height:24mm;object-fit:contain;display:block}',
      '.brand-copy{direction:ltr;text-align:left;min-width:0}',
      '.brand h1{margin:0;color:var(--navy);font-size:22pt;line-height:1.05;font-weight:950;letter-spacing:.5px}',
      '.brand .sub{margin-top:1.6mm;color:var(--teal);font-size:12pt;font-weight:850}',
      '.brand .trade{margin-top:1.8mm;color:#607181;font-size:10pt;font-weight:800}',
      '.invoice-bar{height:11mm;padding:0 3mm;background:var(--navy);color:#fff;display:flex;align-items:center;justify-content:space-between;direction:ltr;font-size:14pt;font-weight:900}',
      '.invoice-bar strong{color:var(--gold);font-size:12pt}',
      '.status{height:8mm;display:grid;grid-template-columns:1.6fr 1fr;border-bottom:1px solid var(--line);font-size:11pt;font-weight:900}',
      '.status .label{padding:1.4mm 2mm;color:var(--teal);background:#fff}',
      '.status .value{display:flex;align-items:center;justify-content:center;background:var(--pale);color:#c20d0d;border-left:1px solid var(--line)}',
      '.customer-grid{border:1px solid var(--gold);border-bottom:0}',
      '.c-row{display:grid;grid-template-columns:1.6fr 1fr;min-height:7.8mm;border-bottom:1px solid var(--gold)}',
      '.c-left{min-width:0;border-right:1px solid var(--gold);display:flex;align-items:center;padding:1mm 2mm;background:var(--soft);font-weight:850;font-size:10pt}',
      '.c-title{color:var(--teal);font-weight:900}',
      '.c-name{color:var(--navy);font-size:11pt;font-weight:900}',
      '.c-meta{display:grid;grid-template-columns:1fr 1.05fr;min-width:0;font-size:9.5pt;font-weight:800}',
      '.c-meta span{padding:1.2mm 1.5mm;display:flex;align-items:center;color:var(--teal);background:var(--soft);min-width:0}',
      '.c-meta b{padding:1mm;display:flex;align-items:center;justify-content:center;text-align:center;color:#111;background:var(--pale);border-left:1px solid var(--gold);min-width:0;font-size:10pt}',
      '.shipment-left{display:grid;grid-template-columns:2fr .62fr .62fr;min-width:0}',
      '.shipment-description{display:flex;align-items:center;padding:1mm 2mm;background:var(--soft);color:#111;font-size:10pt;font-weight:900;min-width:0;overflow-wrap:anywhere}',
      '.box-count,.pcs-count{display:flex;align-items:center;justify-content:center;background:var(--soft);border-left:1px solid var(--gold);color:var(--teal);font-size:11pt;font-weight:900}',
      '.c-contacts{display:grid;grid-template-columns:1fr 1.1fr 1.1fr;min-height:9mm;border-bottom:1px solid var(--gold);direction:ltr}',
      '.c-contacts span{display:flex;align-items:center;justify-content:center;gap:1mm;padding:1.2mm 1.5mm;background:var(--soft);border-right:1px solid var(--gold);font-size:9.5pt;font-weight:900;min-width:0;overflow-wrap:anywhere;text-align:center}',
      '.c-contacts span:last-child{border-right:0}',
      '.items{width:100%;border-collapse:collapse;table-layout:fixed;direction:ltr;page-break-inside:auto}',
      '.items thead{display:table-header-group}',
      '.items tr{break-inside:avoid;page-break-inside:avoid}',
      '.items th{height:11mm;padding:1.2mm 1mm;background:var(--navy);color:#fff;border:1px solid #d8e0e5;font-size:8.1pt;font-weight:900;text-align:center}',
      '.items td{height:8.2mm;padding:1mm 1.5mm;border:1px solid var(--line);font-size:9.5pt;font-weight:800;text-align:center;color:#111}',
      '.items tbody tr:nth-child(even) td{background:var(--pale)}',
      '.items td:first-child{text-align:center}',
      '.items td:last-child{text-align:right;padding-right:3mm}',
      '.totals{width:100%;border-collapse:collapse;table-layout:fixed;break-inside:avoid;page-break-inside:avoid}',
      '.totals td{height:6.4mm;padding:1mm 2mm;border:1px solid var(--line);font-size:9.3pt;font-weight:850;color:#111}',
      '.totals td:first-child{text-align:left}',
      '.totals td:last-child{text-align:right;background:var(--pale);width:20%}',
      '.totals .grand td{height:9.5mm;background:var(--teal);color:#fff;font-size:10.5pt;font-weight:950}',
      '.totals .grand td:last-child{background:var(--teal)}',
      '.exchange{display:grid;grid-template-columns:1fr .72fr 1.55fr .8fr;border:1px solid var(--line);direction:ltr}',
      '.exchange div{min-height:9mm;padding:1.3mm 1.5mm;border-right:1px solid var(--line);display:flex;align-items:center;justify-content:center;text-align:center;font-size:9.2pt;font-weight:900;min-width:0}',
      '.exchange .rate-label,.exchange .rate-value{background:var(--pale)}',
      '.exchange .rate-value{font-weight:900}',
      '.exchange .paid-label{color:var(--teal)}',
      '.exchange .paid-value{background:var(--pale)}',
      '.balance-row{display:grid;grid-template-columns:1.72fr 1.45fr .83fr;direction:ltr}',
      '.balance-row div{min-height:8.5mm;padding:1.2mm 1.5mm;border:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;font-size:9.5pt;font-weight:900;min-width:0}',
      '.balance-row .spacer{border-top:0;border-bottom:0;border-left:0;background:#fff}',
      '.balance-row .label{color:var(--teal);justify-content:center;text-align:center}',
      '.balance-row .value{color:#c20d0d;background:#fff;justify-content:center}',
      '.balance-row .iqd{color:#c20d0d;font-size:11.5pt}',
      '.signatures{min-height:10mm;display:grid;grid-template-columns:1fr 1fr;gap:8mm;padding:2mm 5mm;break-inside:avoid;page-break-inside:avoid}',
      '.signatures span{border-bottom:1px solid #63717d}',
      '.footer{border-top:1px solid var(--line);padding:2mm 2mm 1mm;text-align:center;color:#111;font-size:8.1pt;font-weight:850;line-height:1.55}',
      '.footer .contact{color:#00e;text-decoration:underline;font-size:10pt;font-weight:900}',
      '.footer .thanks{color:var(--teal);font-size:9pt;font-weight:900;margin-top:1mm}',
      '.gc-classic{overflow-wrap:anywhere;line-height:1.25}.gc-classic .signatures{min-height:6mm;padding-block:1mm}.gc-classic .footer{padding-block:1.2mm;font-size:8pt}.gc-classic .footer .contact{font-size:9.2pt}.gc-classic .brand{height:28mm}.gc-classic .items td{height:7.6mm}' ,
      '.gc-classic{overflow-wrap:anywhere}.gc-classic .invoice-bar{height:auto;min-height:11mm;gap:2mm}.box-count,.pcs-count{font-size:9pt}.totals td:last-child,.items td:nth-child(n+4),.c-meta b,.rate-value,.paid-value,.balance-row .value{direction:ltr}.invoice-bar,.c-contacts,.items,.exchange,.balance-row{direction:inherit}.totals td:first-child{text-align:start}.c-contacts span,.c-name{unicode-bidi:plaintext}.shipment-left{grid-template-columns:2fr .85fr .85fr}.items th,.items td{overflow-wrap:anywhere}.balance-row .spacer{font-size:9pt}',
      '@media screen{body{background:#e9eef2;padding:12px}.gc-classic{box-shadow:0 8px 32px #10283d22}}',
      '@media print{html,body{width:210mm;min-height:297mm}.gc-classic{margin:0;box-shadow:none;min-height:297mm;overflow:visible}.customer-grid,.invoice-bar,.status,.exchange,.balance-row,.footer{break-inside:avoid;page-break-inside:avoid}}'
    ].join('');
    const rowHtml = (item) => '<tr><td>' + esc(item.description || '') + '</td><td>' +
      esc(formatQty(item.quantity)) + '</td><td>' + esc(item.basis || item.unit || '') +
      '</td><td>' + esc(usd(item.unit_price)) + '</td><td>' + esc(usd(item.amount ?? roundMoney(n(item.quantity)*n(item.unit_price)))) + '</td></tr>';
    const rows = items.map(rowHtml).join('') + Array.from({ length: Math.max(0, 10 - items.length) }, () =>
      '<tr><td>&nbsp;</td><td></td><td></td><td></td><td>$0.00</td></tr>'
    ).join('');
    const localized = Boolean(locale());
    const printText = (key,legacy) => localized ? it(key) : legacy;
    const header = localized
      ? `<!doctype html><html lang="${locale().lang}" dir="${locale().dir}"><head><meta charset="utf-8">`
      : '<!doctype html><html lang="ckb" dir="ltr"><head><meta charset="utf-8">';
    const tel = raw => localized ? '<bdi dir="ltr">'+esc(raw || '—')+'</bdi>' : esc(raw || '—');
    const classicStatus = localized ? (it(historyStatus(data)) || it('issued')) : state;
    const html = [
      header,
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>' + esc(data.invoice_number || 'Globall Cloud Invoice') + '</title><style>' + classicStyles + '</style></head><body>',
      '<main class="gc-classic">',
      `<div class="topline">★• ${printText('invoice','INVOICE')} _ GLOBALL CLOUD •★</div>`,
      '<header class="brand"><img src="/invoice-logo.png" alt="Globall Cloud"><div class="brand-copy">',
      `<h1>GLOBALL CLOUD</h1><div class="sub">${printText('logistics','لوجستیکی جیهانی • GLOBAL LOGISTICS')}</div>`,
      `<div class="trade">${printText('trade','FOR GENERAL TRADING - IMPORT &amp; EXPORT • بۆ بازرگانی گشتی')}</div>`,
      '</div></header>',
      `<div class="invoice-bar"><span>${printText('invoice','INVOICE • فاتورە')}</span><strong dir="ltr">${esc(data.invoice_number || '')}</strong></div>`,
      `<div class="status"><div class="label">${printText('status','STATUS / دۆخ')}</div><div class="value">${classicStatus}</div></div>`,
      '<section class="customer-grid">',
      `<div class="c-row"><div class="c-left c-title">${printText('billTo','BILL TO / CUSTOMER • بۆ کڕیار')}</div><div class="c-meta"><span>${printText('invoiceDate','Invoice Date:')}</span><b>${formatDate(data.invoice_date)}</b></div></div>`,
      `<div class="c-row"><div class="c-left c-name">${printText('customer','Customer')}: ${esc(data.bill_to_name || '—')}</div><div class="c-meta"><span>${printText('shipmentDate','Shipment Date:')}</span><b>${formatDate(data.shipment_date)}</b></div></div>`,
      `<div class="c-row"><div class="shipment-left"><div class="shipment-description">${printText('shipment','Shipment')}: ${esc(shipmentText || '—')}</div><div class="box-count">${printText('qtyBoxes','BOX')}: ${boxCount ? formatNumber(boxCount,0) : '—'}</div><div class="pcs-count">${printText('qtyPieces','PCS')}: ${pcsCount ? formatNumber(pcsCount,0) : '—'}</div></div><div class="c-meta"><span>${printText('receipt','Receipt No.:')}</span><b>${esc(data.receipt_no || '—')}</b></div></div>`,
      `<div class="c-contacts"><span>${printText('address','LOCATION')}: ${esc(data.bill_to_address || '—')}</span><span>${printText('mobile','MOBILE')} : ${tel(data.customer_mobile)}</span><span>${printText('phone','Phone')} : ${tel(data.customer_mobile2)}</span></div>`,
      '</section>',
      '<table class="items"><colgroup><col style="width:25%"><col style="width:17%"><col style="width:16%"><col style="width:18%"><col style="width:24%"></colgroup>',
      `<thead><tr><th>${printText('item','ITEM / DESCRIPTION • کاڵا')}</th><th>${printText('quantity','QUANTITY • بڕ')}</th><th>${printText('unit','BASIS • بنەما')}</th><th>${printText('price','UNIT PRICE • نرخی یەکە')}</th><th>${printText('amount','AMOUNT • بڕی پارە')}</th></tr></thead>`,
      '<tbody>' + rows + '</tbody></table>',
      '<table class="totals"><tbody>',
      `<tr><td>${printText('subtotal','SUBTOTAL • کۆی کاڵا')}</td><td>${usd(subtotal)}</td></tr>`,
      discount ? `<tr><td>${printText('discount','DISCOUNT • داشکاندن')}</td><td>−${usd(discount)}</td></tr>` : '',
      tax ? `<tr><td>${printText('tax','TAX • باج')}</td><td>${usd(tax)}</td></tr>` : '',
      `<tr><td>${printText('previous','QERZ / DEBT (from before) • قەرزی پێشوو')}</td><td>${usd(previousDebt)}</td></tr>`,
      `<tr><td>${printText('charges','ADDITIONAL CHARGES • خەرجی زیادە')}</td><td>${usd(additional)}</td></tr>`,
      `<tr class="grand"><td>${localized ? it('total') + ' USD' : 'TOTAL USD • کۆی گشتی بە دۆلار'}</td><td>${usd(total)}</td></tr>`,
      '</tbody></table>',
      `<div class="exchange"><div class="rate-label">${printText('rateLabel','RATE (1$) • نرخی')}</div><div class="rate-value">${rate ? 'IQD'+rate.toLocaleString('en-US',{maximumFractionDigits:4}) : '—'}</div>`,
      `<div class="paid-label">${printText('amountPaid','AMOUNT PAID • پارەی دراو')}</div><div class="paid-value"><b>${usd(paid)}</b></div></div>`,
      `<div class="balance-row"><div class="spacer">${data.due_at ? it('due') + ' · ' + esc(invoiceDate(data.due_at)) : ''}</div><div class="label">${printText('remaining','BALANCE DUE • ماوە دەبێتە قەرز')}</div><div class="value"><b>${usd(balance)}</b></div></div>`,
      `<div class="balance-row"><div class="spacer"></div><div class="label">${localized ? it('total') + ' IQD' : 'TOTAL IN IQD • کۆی بە دینار'}</div><div class="value iqd"><b>${totalIqd != null ? 'IQD ' + totalIqd.toLocaleString('en-US') : '—'}</b></div></div>`,
      '<div class="signatures"><span></span><span></span></div>',
      `<footer class="footer"><div>GLOBALL CLOUD • ${printText('office','ERBIL - HAWLERI NWE, NEXT TO GASHA INSTITUTE • هەولێر - هەولێری نوێ، تەنیشت پەیمانگای گەشە')}</div>`,
      '<div class="contact" dir="ltr">globallcloud@gmail.com • 0772 944 1884 • 0750 768 1884 • 0750 429 1341</div>',
      `<div class="thanks">${printText('thanks','Thank you for your business with Globall Cloud. • سوپاس بۆ مامەڵەکردنت لەگەڵ گڵۆباڵ کڵاود.')}</div>`,
      '</footer></main><script>setTimeout(function(){window.print()},350)<\/script></body></html>'
    ].join('');
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const printInvoice = (data, win) => {
    // Saved invoices carry no theme, so reprints from Invoice History use the same classic layout as the first print.
    // The classic layout is a USD invoice ($ amounts plus an IQD conversion), so a saved invoice in another currency
    // (for example a GC-SHOP invoice in IQD) keeps the currency-aware modern layout.
    const isUsd = String(data.currency || 'USD').trim().toUpperCase() === 'USD';
    if (isUsd && (!data.theme || data.theme === 'classic')) { printClassicInvoice(data, win); return; }
    if (!win) { alert(it('popup')); return; }
    win.opener = null;
    const lang = locale()?.lang || 'en', dir = locale()?.dir || 'ltr';
    const label = key => locale() ? it(key) : invoiceWords[key][2];
    const theme = ['dark','gold','light','sky'].includes(data.theme) ? 'theme-'+data.theme : '';
    const currency = esc(String(data.currency || 'USD').trim().toUpperCase());
    const totalHeading = locale() ? label('total')+' '+currency : isUsd ? 'TOTAL USD' : 'TOTAL '+currency;
    const paid = n(data.paid_total), total = n(data.total);
    const state = historyStatus(data);
    const status = locale() ? esc(it(state) || state) : nonIssuedLabel(data) || esc(state.toUpperCase().replace(/_/g,' '));
    const amount = value => `<bdi dir="ltr">${money(value,currency)}</bdi>`;
    const lines = Array.isArray(data.line_items) ? data.line_items : [];
    const items = lines.map(item => `<tr class="item-row">
      <td class="item">${esc(item.description)}</td>
      <td>${esc(item.quantity ?? '')}</td>
      <td class="muted">${esc(item.basis || item.unit || '')}</td>
      <td>${amount(item.unit_price)}</td>
      <td class="amount">${amount(item.amount ?? roundMoney(n(item.quantity)*n(item.unit_price)))}</td>
    </tr>`).join('');
    const subtotal = data.subtotal ?? lines.reduce((sum,item) => sum + n(item.amount ?? roundMoney(n(item.quantity)*n(item.unit_price))),0);
    const iqd = data.total_iqd ?? (n(data.iqd_exchange_rate) > 0 ? Math.round(total*n(data.iqd_exchange_rate)) : null);
    const info = (key,value) => `<div class="meta-box"><label>${label(key)}</label><strong><bdi>${esc(value || '—')}</bdi></strong></div>`;
    const row = (key,value) => `<div class="sumline"><span>${label(key)}</span><b>${key === 'discount' ? '− ' : ''}${amount(value)}</b></div>`;
    const contact = [data.customer_mobile,data.customer_mobile2].filter(Boolean).map(tel => `<bdi dir="ltr">${esc(tel)}</bdi>`);
    win.document.open();
    win.document.write(`<!doctype html><html lang="${lang}" dir="${dir}"><head>
      <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${esc(data.invoice_number || label('invoice'))}</title><style>${styles}</style></head>
      <body><main class="invoice ${theme}">
        <header class="invoice-header">
          <div class="brand"><img src="/invoice-logo.png" alt="Globall Cloud"><div><h1>GLOBALL CLOUD</h1>
          <p>${label('logistics')}</p><small>${label('trade')} • ${label('erbil')}</small></div></div>
          <div class="invoice-badge"><b>${label('invoice')}</b><strong dir="ltr">${esc(data.invoice_number)}</strong>
            <span>${label('receipt')} • ${esc(data.receipt_no || '—')}</span></div>
        </header>
        <div class="accent"></div>
        <section class="body">
          <div class="contact" dir="ltr"><span>0772 944 1884</span><span>0750 768 1884</span><span>0750 429 1341</span><span>globallcloud@gmail.com</span></div>
          <section class="card customer">
            <div class="bill"><div class="label">${label('billTo')}</div>
              <h2><bdi>${esc(data.bill_to_name || '—')}</bdi></h2>
              <p>${label('shipment')} · <bdi>${esc(data.shipment_label || data.shipment_id || '—')}</bdi></p>
              <p>${label('address')} · <bdi>${esc(data.bill_to_address || '—')}</bdi></p>
              ${contact.length ? `<p>${contact.join(' • ')}</p>` : ''}
            </div>
            <div class="meta">
              ${info('invoiceDate',invoiceDate(data.invoice_date))}${info('shipmentDate',data.shipment_date)}
              ${info('due',data.due_at ? invoiceDate(data.due_at) : data.due_at || '—')}${info('receipt',data.receipt_no)}
              ${data.box_count ? info('boxes',n(data.box_count)) : ''}${data.pcs_count ? info('pieces',n(data.pcs_count)) : ''}
            </div>
            ${data.shipment_description ? `<div class="description">${label('shipDesc')} · ${esc(data.shipment_description)}</div>` : ''}
          </section>
          <div class="status"><span>${label('statusFilter')} • ${status}</span><span class="total">${totalHeading} • ${amount(total)}</span></div>
          <table class="items"><thead><tr class="items-head">
            ${['item','quantity','unit','price','amount'].map(key => `<th scope="col">${label(key)}</th>`).join('')}
          </tr></thead><tbody>${items || `<tr class="item-row"><td colspan="5">${label('noItems')}</td></tr>`}</tbody></table>
          <section class="card financial">
            <div class="payment"><div class="label">${label('payment')}</div><div class="mini">${label('amountPaid')}</div>
              <div class="paid">${amount(paid)}</div><span class="balance">${label('remaining')} • ${amount(invoiceBalance(data,state))}</span>
            </div>
            <div class="summary">
              ${row('subtotal',subtotal)}
              ${n(data.discount) ? row('discount',data.discount) : ''}
              ${n(data.tax) ? row('tax',data.tax) : ''}
              ${row('previous',data.previous_debt)}${row('charges',data.additional_charges)}
            </div>
          </section>
          <section class="bottom"${isUsd ? '' : ' style="grid-template-columns:1fr"'}>
            <div class="card currency-total"><div class="label">${totalHeading}</div><strong class="value">${amount(total)}</strong></div>
            ${isUsd ? `<div class="card currency-total"><div><div class="label">${locale() ? label('total')+' IQD' : 'TOTAL IQD'}</div>
              ${n(data.iqd_exchange_rate)>0 ? `<div class="mini" dir="ltr">1 USD = ${n(data.iqd_exchange_rate).toLocaleString('en-US',{maximumFractionDigits:4})} IQD</div>` : ''}</div>
              <strong class="value" dir="ltr">${iqd == null ? '—' : n(iqd).toLocaleString('en-US')+' IQD'}</strong></div>` : ''}
          </section>
          <footer class="footer"><strong>GLOBALL CLOUD • ${label('office')}</strong><div class="thanks">${label('thanks')}</div></footer>
        </section>
      </main><script>setTimeout(()=>window.print(),300)<\/script></body></html>`);
    win.document.close();
  };

  const open = (existing = null, shipmentId = '') => {
    // Editing keeps the invoice number and shipment (the Super Admin tools change those) and saves through the same upsert.
    const owner = window.gcStaffIdentity;
    if (!FINANCE_EDITORS.includes(role())) return;
    const editing = Boolean(existing && existing.id);
    const currency = String(existing?.currency || 'USD').trim().toUpperCase();
    if (!['USD', 'IQD', 'AED', 'CNY', 'EUR'].includes(currency)) {
      notify(it('unsupported'));
      return;
    }
    const isUsd = currency === 'USD';
    const discount = n(existing?.discount), tax = n(existing?.tax);
    const superAdmin = role() === 'super_admin';
    const v = (key) => esc(existing?.[key] ?? '');
    const paidBefore = n(existing?.paid_total);
    const inactive = editing && !!nonIssuedLabel(existing);
    const shipmentField = editing
      ? `<label>${it('shipmentGC')}<input type="hidden" name="shipment_id" value="${v('shipment_id')}"><input value="${esc(existing.shipment_label || existing.bill_to_name || existing.shipment_id || '')}" readonly title="${v('shipment_id')}"></label>`
      : `<label>${it('shipmentGC')}<select name="shipment_id" required><option value="">${it('loadOptions')}</option></select></label>`;
    const paidField = !editing
      ? `<label>${it('amountPaid')}<input name="amount_paid" type="number" min="0" step="0.01" value="0"></label>`
      : superAdmin
        ? `<label>${it('correctPaid')}<input name="paid_correct" type="number" min="0" step="0.01" value="${paidBefore.toFixed(2)}" ${inactive ? 'readonly' : ''}></label>`
        : `<label>${it('received')} (${it('previously')} <bdi dir="ltr">${money(paidBefore, currency)}</bdi>)<input name="amount_paid" type="number" min="0" step="0.01" value="0" ${inactive ? 'readonly' : ''}></label>`;
    const themes = [...(isUsd ? ['classic'] : []),'modern','light','dark','sky','gold'];
    const numberPrefix = `INVOICE-${today().slice(0,4)}-`;
    const modal = openModal(`<form id="gcInvoiceForm" class="gc-invoice-form">
      ${editing ? `<p class="gc-invoice-msg" role="note">${it('changes')} ${inactive ? it('restricted') : ''}</p>` : ''}
      <div class="gc-invoice-grid">
        <label>${it('invoiceNo')}<input name="invoice_number" required dir="ltr" maxlength="120" value="${editing ? v('invoice_number') : numberPrefix}" ${editing ? 'readonly' : ''}></label>
        ${shipmentField}
        <label>${it('invoiceDate')}<input name="invoice_date" type="date" value="${editing ? (dateOnly(existing.invoice_date) || today()) : today()}"></label>
        <label>${it('shipmentDate')}<input name="shipment_date" type="date" value="${editing ? dateOnly(existing.shipment_date) : ''}" ${editing ? '' : 'readonly'}></label>
        <label>${it('due')}<input name="due_at" type="date" value="${editing ? dateOnly(existing.due_at) : ''}"></label>
        <label>${it('receipt')}<input name="receipt_no" placeholder="${it('receiptRef')}" maxlength="120" value="${v('receipt_no')}"></label>
        <input type="hidden" name="currency" value="${currency}">
        <label>${it('billTo')}<input name="bill_to_name" placeholder="${it('customerName')}" maxlength="200" value="${v('bill_to_name')}"></label>
        <label>${it('address')}<input name="bill_to_address" placeholder="${it('erbil')}" maxlength="500" value="${v('bill_to_address')}"></label>
        <label>${it('mobile')}<input name="customer_mobile" type="tel" dir="ltr" inputmode="tel" autocomplete="tel" placeholder="07xx xxx xxxx" value="${v('customer_mobile')}"></label>
        <label>${it('phone')}<input name="customer_mobile2" type="tel" dir="ltr" inputmode="tel" autocomplete="tel" placeholder="07xx xxx xxxx" value="${v('customer_mobile2')}"></label>
        <label>${it('shipDesc')}<input name="shipment_description" placeholder="${it('autoNames')}" value="${v('shipment_description')}"></label>
        <label>${it('boxes')}<input name="box_count" type="number" min="0" step="1" inputmode="numeric" placeholder="1" value="${v('box_count')}"></label>
        <label>${it('pieces')}<input name="pcs_count" type="number" min="0" step="1" inputmode="numeric" placeholder="2" value="${v('pcs_count')}"></label>
        <input type="hidden" name="shipment_label" value="${v('shipment_label')}">
        ${isUsd ? `<label>${it('rate')}<input name="iqd_exchange_rate" type="number" min="0.0001" step="0.0001" required placeholder="${it('dailyRate')}" value="${v('iqd_exchange_rate')}"></label>` : `<label>${it('currency')}<input value="${currency}" readonly></label>`}
        <label>${it('design')}<select name="theme">${themes.map(key => `<option value="${key}">${it(key)}</option>`).join('')}</select></label>
      </div>
      <div class="gc-invoice-lines-head">${['item','quantity','unit','price','amount'].map(key => `<strong>${it(key)}</strong>`).join('')}<span></span></div>
      <div id="gcInvoiceLines">${editing && Array.isArray(existing.line_items) && existing.line_items.length ? existing.line_items.map(line).join('') : line()}</div>
      <button type="button" class="btn" id="gcAddInvoiceLine">+ ${it('addItem')}</button>
      <div class="gc-invoice-totals">
        <label>${it('subtotal')}<input name="subtotal" type="number" step="0.01" value="0" readonly></label>
        <label>${it('previous')}<input name="previous_debt" type="number" min="0" step="0.01" value="${editing ? n(existing.previous_debt) : 0}"></label>
        <label>${it('charges')}<input name="additional_charges" type="number" min="0" step="0.01" value="${editing ? n(existing.additional_charges) : 0}"></label>
        ${paidField}
        ${discount ? `<label>${it('discount')}<input value="${discount}" readonly></label>` : ''}
        ${tax ? `<label>${it('tax')}<input value="${tax}" readonly></label>` : ''}
        <strong>${it('total')} ${currency} <output dir="ltr" id="gcInvoiceTotal">0.00</output></strong>
        ${isUsd ? `<strong>${it('total')} IQD <output dir="ltr" id="gcInvoiceTotalIQD">—</output></strong>` : ''}
      </div>
      <div class="gc-invoice-grid">
        <label>${it('notes')}<textarea name="notes" rows="2" maxlength="1000" placeholder="${it('notes')}">${v('notes')}</textarea></label>
      </div>
      <p id="gcInvoiceMsg" class="gc-invoice-msg" role="status"></p>
    </form>`, `<button type="button" class="btn" data-invoice-close>${it('cancel')}</button><button type="button" class="btn primary" id="gcSaveInvoice">${it(editing ? 'saveChanges' : 'save')}</button>`,
    editing ? `${it('editInvoice')} · <bdi dir="ltr">${v('invoice_number')}</bdi>` : it('create'));
    const form = modal.querySelector('#gcInvoiceForm');
    const lines = modal.querySelector('#gcInvoiceLines');
    const calc = () => {
      let subtotal = 0;
      lines.querySelectorAll('[data-invoice-line]').forEach((row) => {
        const amount = roundMoney(n(row.querySelector('[name=quantity]').value) * n(row.querySelector('[name=unit_price]').value));
        subtotal += amount;
        row.querySelector('[data-line-amount]').textContent = amount.toFixed(2);
      });
      subtotal = roundMoney(subtotal);
      form.elements.subtotal.value = subtotal.toFixed(2);
      const previousDebt = n(form.elements.previous_debt.value);
      const additional = n(form.elements.additional_charges.value);
      const total = Math.max(0, roundMoney(subtotal + previousDebt + additional - discount + tax));
      const rate = isUsd ? n(form.elements.iqd_exchange_rate.value) : null;
      modal.querySelector('#gcInvoiceTotal').textContent = total.toFixed(2);
      if (isUsd) modal.querySelector('#gcInvoiceTotalIQD').textContent = rate > 0 ? Math.round(total * rate).toLocaleString('en-US') + ' IQD' : '—';
      return { subtotal, previousDebt, total, totalIqd: rate > 0 ? Math.round(total * rate) : null, rate };
    };
    form.addEventListener('submit', event => event.preventDefault());
    form.addEventListener('input', calc);
    form.addEventListener('change', calc);
    if (!editing) void loadInvoiceOptions(form, shipmentId);
    modal.querySelector('#gcAddInvoiceLine').onclick = () => { lines.insertAdjacentHTML('beforeend', line()); calc(); };
    lines.addEventListener('click', (event) => {
      if (event.target.closest('[data-remove-line]')) {
        event.target.closest('[data-invoice-line]').remove();
        calc();
      }
    });
    calc();
    modal.querySelector('#gcSaveInvoice').onclick = async () => {
      const button = modal.querySelector('#gcSaveInvoice');
      const message = modal.querySelector('#gcInvoiceMsg');
      if (button.disabled || !form.isConnected || !form.reportValidity()) return;
      if (window.gcStaffIdentity !== owner || !FINANCE_EDITORS.includes(role())) {
        message.textContent = it('login');
        return;
      }
      const invoiceNumber = form.elements.invoice_number.value.trim();
      if (!invoiceNumber || (!editing && invoiceNumber.toUpperCase() === numberPrefix)) {
        message.textContent = it('needNumber');
        form.elements.invoice_number.focus();
        return;
      }
      // Open synchronously from the tap so Safari/iOS does not block the print window after the network request.
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        message.textContent = it('popup');
        return;
      }
      printWindow.opener = null;
      printWindow.document.write(`<!doctype html><html lang="${locale()?.lang || 'ckb'}" dir="${locale()?.dir || 'rtl'}"><body style="font:16px sans-serif;padding:24px">${it('preparing')}</body></html>`);
      button.disabled = true;
      message.textContent = it('saving');
      let submitted = false, refundSent = false;
      let invoice = null;
      let paidTotal = 0;
      let paymentWarning = '';
      let detailsWarning = '';
      let values;
      let data;
      try {
        values = calc();
        const formData = new FormData(form);
        const items = [...lines.querySelectorAll('[data-invoice-line]')].map((row) => ({
          description: row.querySelector('[name=description]').value.trim(),
          quantity: n(row.querySelector('[name=quantity]').value),
          basis: row.querySelector('[name=basis]').value.trim(),
          unit_price: n(row.querySelector('[name=unit_price]').value),
          amount: n(row.querySelector('[data-line-amount]').textContent)
        })).filter((item) => item.description || item.amount);
        if (!formData.get('shipment_id') || (shipmentId && formData.get('shipment_id') !== shipmentId)) throw new Error(it('sameRequired'));
        if (!items.length || items.some((item) => !item.description || item.quantity <= 0 || item.unit_price < 0 || !Number.isFinite(item.quantity * item.unit_price))) throw new Error(it('needItem'));
        const paidTarget = editing && superAdmin ? n(formData.get('paid_correct')) : paidBefore + n(formData.get('amount_paid'));
        if (paidTarget < 0 || n(formData.get('amount_paid')) < 0 || paidTarget > values.total + 0.001) throw new Error(it('overpaid'));
        if (inactive && paidTarget !== paidBefore) throw new Error(it('restricted'));
        const paid = Math.max(0, Math.round((paidTarget - paidBefore) * 100) / 100);
        const refund = Math.max(0, Math.round((paidBefore - paidTarget) * 100) / 100);
        if (isUsd && !(values.rate > 0)) throw new Error(it('needRate'));
        data = {
          invoice_number: invoiceNumber,
          shipment_id: formData.get('shipment_id'),
          invoice_date: formData.get('invoice_date') || today(),
          shipment_date: formData.get('shipment_date') || null,
          due_at: editing && formData.get('due_at') === dateOnly(existing.due_at)
            ? existing.due_at || null : formData.get('due_at') || null,
          receipt_no: formData.get('receipt_no'),
          bill_to_name: formData.get('bill_to_name'),
          bill_to_address: formData.get('bill_to_address'),
          customer_mobile: formData.get('customer_mobile') || '',
          customer_mobile2: formData.get('customer_mobile2') || '',
          shipment_description: formData.get('shipment_description') || '',
          box_count: n(formData.get('box_count')),
          pcs_count: n(formData.get('pcs_count')),
          shipment_label: formData.get('shipment_label') || '',
          currency,
          discount,
          payment_method: existing?.payment_method || null,
          notes: formData.get('notes'),
          line_items: items,
          subtotal: values.subtotal,
          previous_debt: values.previousDebt,
          additional_charges: n(formData.get('additional_charges')),
          iqd_exchange_rate: values.rate,
          total_iqd: values.totalIqd,
          tax,
          status: inactive ? (historyStatus(existing) === 'draft' ? 'draft' : 'void') : 'issued'
        };
        const paymentKey = form.dataset.paymentKey || (form.dataset.paymentKey = (crypto.randomUUID ? crypto.randomUUID() : `gc-${Date.now()}-${Math.random().toString(36).slice(2)}`));
        // A lower total than what was paid is refused, so the refund is posted before the corrected invoice.
        if (refund > 0) {
          refundSent = true;
          await post('record_payment', {
            invoice_id: existing.id,
            amount: refund,
            transaction_type: 'refund',
            status: 'succeeded',
            provider: 'manual',
            method: 'correction',
            idempotency_key: `invoice-${existing.id}-refund-${paymentKey}`
          }, owner);
        }
        submitted = true;
        invoice = await post('upsert_invoice', data, owner);
        if (!invoice?.id || (editing && existing.id !== invoice.id) || owner !== window.gcStaffIdentity) throw new Error(it('unknown'));
        // The invoice save does not carry the print-only fields (shipment date/description, BOX, PCS, mobile, phone).
        // Save them on the invoice too, so a reprint from Invoice History shows the same sheet. If this step fails the
        // invoice itself is already saved and this print still uses the form values; staff get a warning.
        if (invoice?.id) {
          try {
            const client = authClient();
            if (!client?.rpc) throw new Error('Supabase client unavailable');
            const whole = (value) => (Number.isFinite(value) && value > 0 ? Math.round(value) : null);
            const saved = await client.rpc('set_shipment_invoice_print_details', {
              p_invoice_id: invoice.id,
              p_shipment_date: data.shipment_date || null,
              p_shipment_description: data.shipment_description || null,
              p_box_count: whole(data.box_count),
              p_pcs_count: whole(data.pcs_count),
              p_customer_mobile: data.customer_mobile || null,
              p_customer_mobile2: data.customer_mobile2 || null
            });
            if (saved?.error) throw saved.error;
            if (saved?.data?.id) invoice = { ...invoice, ...saved.data };
          } catch (error) {
            detailsWarning = it('detailsFail');
          }
        }
        paidTotal = n(invoice?.paid_total);
        if (paid > 0 && invoice?.id) {
          try {
            const payment = await post('record_payment', {
              invoice_id: invoice.id,
              amount: paid,
              transaction_type: 'payment',
              status: 'succeeded',
              provider: 'manual',
              method: data.payment_method || 'manual',
              idempotency_key: `invoice-${invoice.id}-${paymentKey}`
            }, owner);
            if (!payment?.id || payment.status !== 'succeeded' || payment.invoice_id !== invoice.id) throw new Error(it('checkPayment'));
            paidTotal = roundMoney(paidTotal + paid);
          } catch (error) {
            paymentWarning = superError(error,'checkPayment');
          }
        }
        if (owner !== window.gcStaffIdentity) throw new Error(it('login'));
        const historyPanel = document.getElementById('gcInvoiceHistoryPanel');
        if (historyPanel) void loadHistory(historyPanel);
        // Both problems can happen on one save; staff must see each of them.
        const warnings = [
          paymentWarning ? `${it('paymentFail')} · ${paymentWarning}` : '',
          detailsWarning
        ].filter(Boolean);
        message.textContent = warnings.length
          ? `${it('savedWarning')} · ${warnings.join(' — ')}`
          : it('saved');
        modal.querySelector('.gc-invoice-modal-foot [data-invoice-close]').textContent = it('close');
        for (const input of form.querySelectorAll('input,select,textarea,button')) input.disabled = true;
        message.scrollIntoView({block:'nearest'});
        printInvoice({
          ...data,
          ...invoice,
          // The saved row may predate these columns or have them empty; this print always shows what staff typed.
          shipment_date: data.shipment_date,
          shipment_description: data.shipment_description,
          box_count: data.box_count,
          pcs_count: data.pcs_count,
          customer_mobile: data.customer_mobile,
          customer_mobile2: data.customer_mobile2,
          paid_total: paidTotal,
          total: invoice?.total == null ? values.total : n(invoice.total),
          currency,
          total_iqd: isUsd ? invoice?.total_iqd ?? values.totalIqd : null,
          iqd_exchange_rate: values.rate,
          theme: formData.get('theme')
        }, printWindow);
      } catch (error) {
        if (!printWindow.closed) printWindow.close();
        // A dropped response can follow a committed write. Require a history check instead of submitting twice.
        const uncertain = refundSent || (submitted && !(error?.status >= 400 && error.status < 500));
        if (owner !== window.gcStaffIdentity) return;
        if (uncertain) {
          const panel = document.getElementById('gcInvoiceHistoryPanel');
          if (panel) void loadHistory(panel);
        }
        if (invoice?.id && error?.message !== it('unknown')) {
          message.textContent = [it('printFailed'),paymentWarning,detailsWarning].filter(Boolean).join(' — ');
        } else {
          message.textContent = uncertain ? [it('unknown'),refundSent ? it('checkPayment') : ''].filter(Boolean).join(' ') : superError(error,'failed');
        }
        message.scrollIntoView({block:'nearest'});
        button.disabled = uncertain;
      }
    };
  };

  // Super Admin repair kit for one saved invoice: number, shipment, cancel/bring back, delete.
  const invoiceTools = (item, panel) => {
    const paid = n(item.paid_total);
    const isVoid = String(item.status) === 'void';
    const number = esc(item.invoice_number || '');
    if (role() !== 'super_admin') return;
    const owner = window.gcStaffIdentity;
    const modal = openModal(`<div class="gc-invoice-form" id="gcInvoiceTools">
      <p class="gc-invoice-msg" role="note">${it('reasonNote')} ${it('amountPaid')} · <bdi dir="ltr">${esc(money(paid,item.currency || 'USD'))}</bdi> ${paid > 0 ? it('noPaidChange') : ''}</p>
      <div class="gc-invoice-grid">
        <label>${it('reason')}<input name="reason" maxlength="300" placeholder="${it('reasonHint')}"></label>
      </div>
      <h3>${it('correctHeading')}</h3>
      <div class="gc-invoice-grid">
        <label>${it('invoiceNo')}<input name="invoice_number" dir="ltr" maxlength="120" value="${number}"></label>
        <label>${it('shipmentGC')}<select name="shipment_id"><option value="">— ${it('keepShipment')} —</option></select></label>
      </div>
      <div class="actions"><button type="button" class="btn primary" data-tool="correct">${it('correct')}</button></div>
      <h3>${it(isVoid ? 'restoreHeading' : 'voidHeading')}</h3>
      <p class="muted">${it(isVoid ? 'restoreInfo' : 'voidInfo')}</p>
      <div class="actions"><button type="button" class="btn ${isVoid ? '' : 'danger'}" data-tool="${isVoid ? 'restore' : 'void'}">${it(isVoid ? 'restore' : 'voidHeading')}</button></div>
      <h3>${it('deleteHeading')}</h3>
      <p class="muted">${it('deleteInfo')}</p>
      <div class="gc-invoice-grid"><label>${it('confirm')}<input name="confirm_number" dir="ltr" autocomplete="off" placeholder="${number}"></label></div>
      <div class="actions"><button type="button" class="btn danger" data-tool="delete" disabled>${it('delete')}</button></div>
      <p class="gc-invoice-msg" id="gcInvoiceToolsMsg" role="status" aria-live="polite"></p>
    </div>`, `<button type="button" class="btn" data-invoice-close>${it('close')}</button>`, `${it('repair')} · <bdi dir="ltr">${number}</bdi>`);
    const root = modal.querySelector('#gcInvoiceTools');
    const field = (name) => root.querySelector(`[name="${name}"]`);
    const message = root.querySelector('#gcInvoiceToolsMsg');
    const key = (value) => String(value || '').normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();
    const deleteButton = root.querySelector('[data-tool="delete"]');
    field('confirm_number').addEventListener('input', () => { deleteButton.disabled = key(field('confirm_number').value) !== key(item.invoice_number); });
    // Shipments to move to: the same list the new-invoice form offers.
    get(`${API}?kind=invoice_options&limit=200`).then((result) => {
      const select = field('shipment_id');
      const rows = (Array.isArray(result.items) ? result.items : []).filter((row) => String(row.id) !== String(item.shipment_id));
      select.insertAdjacentHTML('beforeend', rows.map((row) => `<option value="${esc(row.id)}">${esc([row.customer_gc_code || row.tracking_number || row.id, row.customer_name || ''].filter(Boolean).join(' · '))}</option>`).join(''));
    }).catch(() => { message.textContent = it('optionsWarn'); });
    const run = async (button, action, data, done) => {
      if (owner !== window.gcStaffIdentity || role() !== 'super_admin' || !panel.isConnected) return;
      const why = field('reason').value.trim();
      if (why.length < 3) { message.textContent = it('reasonShort'); field('reason').focus(); return; }
      root.querySelectorAll('[data-tool]').forEach((b) => { b.disabled = true; });
      message.textContent = it('busy');
      try {
        await superPost(action, { id: item.id, reason: why, ...data });
        void loadHistory(panel);
        modal.remove();
        notify(done);
      } catch (error) {
        message.textContent = superError(error);
        root.querySelectorAll('[data-tool]').forEach((b) => { b.disabled = false; });
        deleteButton.disabled = key(field('confirm_number').value) !== key(item.invoice_number);
      }
    };
    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-tool]');
      if (!button || button.disabled) return;
      const tool = button.dataset.tool;
      if (tool === 'correct') {
        const data = {};
        if (key(field('invoice_number').value) !== key(item.invoice_number)) data.invoice_number = field('invoice_number').value;
        if (field('shipment_id').value) data.shipment_id = field('shipment_id').value;
        if (!Object.keys(data).length) { message.textContent = it('noChange'); return; }
        void run(button, 'invoice_correct', data, it('corrected'));
      } else if (tool === 'void') {
        void run(button, 'invoice_void', {}, it('voided'));
      } else if (tool === 'restore') {
        void run(button, 'invoice_restore', {}, it('restored'));
      } else if (tool === 'delete') {
        void run(button, 'invoice_delete', { confirm_number: field('confirm_number').value }, it('deleted'));
      }
    });
  };

  window.gcInvoiceCreate = open;
  window.gcInvoiceForShipment = (shipmentId) => {
    if (!FINANCE_EDITORS.includes(role()) || !String(shipmentId || '').trim()) throw new Error('Finance permission required');
    return open(null, String(shipmentId));
  };
  window.gcInvoicePrint = printInvoice;
  // An invoice list belongs to one Finance screen, not to a later visit or staff session.
  const histories = new WeakMap();
  const historyStatus = item => {
    const total = n(item.total), paid = n(item.paid_total);
    const status = String(item.status || 'issued').toLowerCase().trim().replace(/\s+/g, '_');
    if (/cancel|void/.test(status)) return 'cancelled';
    if (status === 'draft') return 'draft';
    if (status === 'paid' || (total > 0 && paid >= total)) return 'paid';
    if (paid > 0) return 'partially_paid';
    const due = dateOnly(item.due_at);
    if (status === 'overdue' || (due && due < today())) return 'overdue';
    return status;
  };
  const statusList = ['issued','partially_paid','paid','overdue','draft','cancelled'];
  const invoiceBalance = (item, status) => ['draft','cancelled','paid'].includes(status) ? 0 : Math.max(0,n(item.total)-n(item.paid_total));
  const historyRender = panel => {
    const entry = histories.get(panel);
    if (!entry?.items || !panel.isConnected || entry.owner !== window.gcStaffIdentity || !FINANCE_EDITORS.includes(role())) return;
    const {items} = entry;
    const query = String(panel.querySelector('[data-gc-invoice-search]').value).trim().toLowerCase();
    const wanted = panel.querySelector('[data-gc-invoice-status]').value;
    const rows = items.filter(item => {
      const values = [item.invoice_number, item.bill_to_name, item.shipment_id, item.shipment_label, item.receipt_no, item.shipment_description];
      return (!query || values.some(value => String(value || '').toLowerCase().includes(query))) &&
        (wanted === 'all' || historyStatus(item) === wanted);
    });
    const pages = Math.max(1,Math.ceil(rows.length/25));
    entry.page = Math.min(pages-1,Math.max(0,entry.page || 0));
    panel.querySelector('[data-gc-invoice-count]').textContent = `${rows.length} / ${items.length}`;
    panel.querySelector('[data-history-pages]').hidden = pages < 2;
    panel.querySelector('[data-history-pages] bdi').textContent = `${entry.page + 1} / ${pages}`;
    panel.querySelector('[data-history-prev]').disabled = !entry.page;
    panel.querySelector('[data-history-next]').disabled = entry.page >= pages-1;
    panel.querySelector('[data-history-more]').hidden = !entry.more;
    panel.querySelector('tbody').innerHTML = rows.length ? rows.slice(entry.page*25,entry.page*25+25).map(item => {
      const total = n(item.total);
      const status = historyStatus(item);
      const balance = invoiceBalance(item,status);
      return `<tr>
        <td data-label="${it('invoice')}"><bdi dir="auto" class="mono">${esc(item.invoice_number || '—')}</bdi></td>
        <td data-label="${it('customer')}"><bdi>${esc(item.bill_to_name || '—')}</bdi></td>
        <td data-label="${it('shipment')}"><bdi dir="ltr" class="mono">${esc(item.shipment_label || item.shipment_id || '—')}</bdi></td>
        <td data-label="${it('total')}"><bdi dir="ltr">${esc(money(total,item.currency || 'USD'))}</bdi></td>
        <td data-label="${it('status')}"><span class="pill ${status === 'paid' ? 'mint' : balance > 0 ? 'warn' : ''}">${esc(it(status) || status)}</span></td>
        <td data-label="${it('due')}"><bdi>${esc(invoiceDate(item.due_at))}</bdi></td>
        <td><div class="actions">
          <button class="btn" type="button" data-gc-invoice-view="${esc(item.id)}">${it('view')}</button>
          <button class="btn" type="button" data-gc-invoice-reprint="${esc(item.id)}">${it('print')}</button>
          ${FINANCE_EDITORS.includes(role()) ? `<button class="btn" type="button" data-gc-invoice-edit="${esc(item.id)}">${it('edit')}</button>` : ''}
          ${role() === 'super_admin' ? `<button class="btn danger" type="button" data-gc-invoice-fix="${esc(item.id)}" title="${it('fixTitle')}">${it('fix')}</button>` : ''}
        </div></td></tr>`;
    }).join('') : `<tr><td colspan="7"><div class="empty">${it(items.length ? 'nothing' : 'empty')}</div></td></tr>`;
  };
  const historyReprint = item => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) { alert(it('popup')); return; }
    printInvoice(item, printWindow);
  };
  // This action starts from a finance-authorized saved invoice, never a
  // guessed customer/GC match to a cargo line or an amount typed by warehouse staff.
  const handoffDetails = h => '<section class="gc-history-detail"><h3>'+it('labelHandoff')+'</h3><p><bdi>'+esc(h.gc)+'</bdi> · <bdi>'+esc(h.loads)+'</bdi></p><p><bdi>'+esc(h.recipient)+'</bdi> · <bdi>'+esc(h.city)+'</bdi></p><p><bdi>'+esc(h.address)+'</bdi> · <bdi dir="ltr">'+esc(h.phone)+'</bdi></p><p>'+it('labelLinkHint')+'</p></section>';
  const deliveryPhone = v=>String(v??'').normalize('NFKC').replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)).replace(/[^0-9]/g,'').replace(/^(?:00964|964)/,'0');
  const sameDelivery = (data,h) => {
    const norm = v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
    const phone = deliveryPhone;
    return data.code===h.gc&&norm(h.city)&&norm(data.name)&&norm(data.name)===norm(h.recipient)&&
      norm(data.destination)&&norm(data.destination)===norm(h.address)&&phone(h.phone)&&data.phones.some(p=>phone(p)===phone(h.phone));
  };
  const findDeliveryInvoice = h => {
    const owner=window.gcStaffIdentity;
    if(!FINANCE_EDITORS.includes(role())||!/^GCN?-[A-Z0-9-]{1,30}$/.test(h?.gc||''))return;
    const modal=openModal(handoffDetails(h)+'<form data-delivery-find><label>'+it('labelFind')+'<input class="field" name="reference" dir="ltr" required maxlength="120" autocomplete="off"></label><button class="btn primary" type="submit">'+it('search')+'</button></form>',
      '<button type="button" class="btn" data-invoice-close>'+it('close')+'</button>',it('localLabels'));
    const form=modal.querySelector('[data-delivery-find]');
    form.onsubmit=e=>{e.preventDefault();if(!modal.isConnected||owner!==window.gcStaffIdentity||!FINANCE_EDITORS.includes(role()))return;
      const reference=form.elements.reference.value.trim();if(reference)void deliveryPreview(null,{...h,reference});
    };
  };
  window.gcStaffFindDeliveryInvoice=findDeliveryInvoice;
  const deliveryPreview = async (item,handoff=null) => {
    const owner = window.gcStaffIdentity;
    if (!FINANCE_EDITORS.includes(role())) return;
    const modal = openModal((handoff?handoffDetails(handoff):'')+'<p role="status" data-delivery-message>'+it('loading')+'</p><div data-delivery-preview></div>',
      '<button type="button" class="btn" data-invoice-close>'+it('close')+'</button><button class="btn primary" type="button" data-delivery-print disabled>'+it('printLabels')+'</button>',
      it('localLabels'));
    const active = () => modal.isConnected && owner === window.gcStaffIdentity && FINANCE_EDITORS.includes(role());
    const msg = modal.querySelector('[data-delivery-message]'), preview = modal.querySelector('[data-delivery-preview]'), print = modal.querySelector('[data-delivery-print]');
    try {
      const query=handoff?'&invoice_number='+encodeURIComponent(handoff.reference)+'&customer_gc_code='+encodeURIComponent(handoff.gc):'&invoice_id='+encodeURIComponent(item.id);
      const [payload, labels] = await Promise.all([request(API+'?kind=invoice_label'+query,{},owner),
        import('/app/local-delivery-labels.js?v=20261226-2')]);
      if (!active()) return;
      const data = labels.labelData(payload,handoff?payload?.invoice?.id:item.id);
      if(handoff){
        if(data.reference!==handoff.reference||!sameDelivery(data,handoff))throw Error('mismatch');
        // The forwarding request carries a city separately from its street address.
        // It must appear on the physical label without changing the saved invoice.
        data.destination=handoff.city+' · '+data.destination;
      }
      const sheet = await labels.prepare(data);
      if (!active()) return;
      msg.textContent = data.cartons+' · 10×15 cm. '+it('labelHint');
      const review=document.createElement('section');review.className='gc-history-detail';
      review.innerHTML='<p><bdi>'+esc(data.reference)+'</bdi> · '+it('labelExpected')+': '+data.cartons+'</p>'+
        '<label>'+it('labelPaperRef')+'<input class="field" data-delivery-paper-ref dir="ltr" maxlength="120" autocomplete="off"></label>'+
        '<label>'+it('labelActualCount')+'<input class="field" data-delivery-actual-count inputmode="numeric" dir="ltr" maxlength="3" autocomplete="off"></label>'+
        '<p>'+it('labelPhoneCheck')+'</p><div data-delivery-contacts></div>';
      const ref=review.querySelector('[data-delivery-paper-ref]'),count=review.querySelector('[data-delivery-actual-count]');
      const contactReview=review.querySelector('[data-delivery-contacts]');
      // Keep original slots for Finance. On a handoff the request's verified
      // contact is first, regardless of which invoice slot had the match.
      const candidates=handoff?[data.phones.find(p=>deliveryPhone(p)===deliveryPhone(handoff.phone)),
        data.phones.find(p=>p&&deliveryPhone(p)!==deliveryPhone(handoff.phone))||'']:data.phones;
      const selections=candidates.map((phone,index)=>{
        const field=document.createElement('label'),input=document.createElement('input');
        input.type='checkbox';input.dataset.deliveryContact=String(index);input.disabled=!phone;
        input.checked=Boolean(handoff&&index===0&&phone);
        field.append(input,document.createTextNode(' TEL '+(index+1)+': '+(phone||'—')));contactReview.append(field);return input;
      });
      const confirm = document.createElement('label'), check = document.createElement('input');
      check.type='checkbox';check.dataset.deliveryConfirm='';confirm.append(check,document.createTextNode(' '+it('labelCheck')));
      const example = document.createElement('div');example.className='gcdl-preview';
      const hint=document.createElement('p');hint.setAttribute('role','status');
      const match=()=>ref.value.trim()===data.reference&&/^\d{1,3}$/.test(count.value.trim().replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)))&&Number(count.value.trim().replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)))===data.cartons;
      const confirmed=()=>selections.map((input,i)=>input.checked?candidates[i]:'');
      const ready=()=>active()&&match()&&confirmed().some(Boolean)&&check.checked;
      const update=()=>{
        labels.setContacts(sheet,confirmed());example.replaceChildren(sheet.firstElementChild.cloneNode(true));
        if(sheet.children.length>1)example.append(sheet.children[1].cloneNode(true));
        print.disabled=!ready();hint.textContent=match()&&confirmed().some(Boolean)?'':it('labelReview');
      };
      review.append(confirm,hint);preview.append(review,example);
      review.addEventListener('input',update);
      review.addEventListener('change',update);
      update();
      print.onclick = () => {
        if (!ready()) return;
        try { labels.print(sheet); } catch {msg.textContent=it('labelInvalid')}
      };
    } catch { if(active()) msg.textContent=it(handoff?'labelMismatch':'labelInvalid'); }
  };
  const historyView = item => {
    const total = n(item.total), paid = n(item.paid_total), currency = item.currency || 'USD';
    const amount = value => `<bdi dir="ltr">${esc(money(value,currency))}</bdi>`;
    const status = historyStatus(item);
    const lines = Array.isArray(item.line_items) ? item.line_items : [];
    const modal = openModal(`<div class="gc-history-detail">
      <dl>
        <div><dt>${it('status')}</dt><dd>${esc(it(status) || status)}</dd></div>
        <div><dt>${it('total')}</dt><dd>${amount(total)}</dd></div>
        <div><dt>${it('amountPaid')}</dt><dd>${amount(paid)}</dd></div>
        <div><dt>${it('remaining')}</dt><dd data-invoice-balance>${amount(invoiceBalance(item,status))}</dd></div>
        <div><dt>${it('due')}</dt><dd>${esc(invoiceDate(item.due_at))}</dd></div>
      </dl>
      <dl>
        <div><dt>${it('shipment')}</dt><dd><bdi dir="ltr">${esc(item.shipment_id || '—')}</bdi></dd></div>
        <div><dt>${it('receipt')}</dt><dd>${esc(item.receipt_no || '—')}</dd></div>
        <div><dt>${it('invoiceDate')}</dt><dd>${esc(invoiceDate(item.invoice_date))}</dd></div>
        <div><dt>${it('address')}</dt><dd>${esc(item.bill_to_address || '—')}</dd></div>
      </dl>
      <section><h3>${it('contents')}</h3>${lines.length ? `<ul>${lines.map(line =>
        `<li><bdi>${esc(line.description || '—')}</bdi> · <bdi dir="ltr">${esc(line.quantity ?? 0)} × ${amount(line.unit_price)} = ${amount(line.amount ?? roundMoney(n(line.quantity)*n(line.unit_price)))}</bdi></li>`
      ).join('')}</ul>` : `<p>${it('noItems')}</p>`}</section>
    </div>`, `<button class="btn" data-invoice-close>${it('close')}</button><button class="btn primary" id="gcInvoiceHistoryReprint">${it('reprint')}</button>`,
    `<bdi dir="ltr">${esc(item.invoice_number || it('invoice'))}</bdi> · ${esc(item.bill_to_name || '—')}`);
    modal.querySelector('#gcInvoiceHistoryReprint').onclick = () => historyReprint(item);
    if (['issued','paid','partially_paid','overdue'].includes(status)) {
      const button = document.createElement('button');button.type='button';button.className='btn';button.dataset.invoiceLocalLabels='';
      button.textContent=it('localLabels');
      const owner=window.gcStaffIdentity;
      button.onclick=()=>{if(modal.isConnected && owner===window.gcStaffIdentity && FINANCE_EDITORS.includes(role()))void deliveryPreview(item)};
      modal.querySelector('.gc-invoice-modal-foot').prepend(button);
    }
  };
  const loadHistory = async (panel, append = false) => {
    if (!panel?.isConnected || !FINANCE_EDITORS.includes(role())) return;
    const prior = histories.get(panel);
    if (append && (!prior?.more || prior.owner !== window.gcStaffIdentity || prior.controller)) return;
    prior?.controller?.abort();
    const controller = new AbortController();
    const entry = { ...(append ? prior : {}), controller, owner: window.gcStaffIdentity };
    histories.set(panel,entry);
    const current = () => panel.isConnected && histories.get(panel) === entry &&
      window.gcStaffIdentity === entry.owner && FINANCE_EDITORS.includes(role());
    const refresh = panel.querySelector('[data-gc-invoice-refresh]');
    const more = panel.querySelector('[data-history-more]');
    const progress = panel.querySelector('[data-history-progress]');
    const body = panel.querySelector('tbody');
    refresh.disabled = more.disabled = true;
    progress.textContent = append ? it('loading') : '';
    body.setAttribute('aria-busy','true');
    if (!append) {
      panel.querySelector('[data-gc-invoice-count]').textContent = '—';
      panel.querySelector('[data-history-pages]').hidden = more.hidden = true;
      body.innerHTML = `<tr><td colspan="7"><div class="empty" role="status">${it('loading')}</div></td></tr>`;
    }
    const timeout = setTimeout(() => controller.abort(),15000);
    try {
      const offset = append ? entry.offset : 0;
      const result = await request(`${API}?kind=invoices&limit=200${offset ? '&offset='+offset : ''}`,{signal:controller.signal});
      if (!current()) return;
      if (!Array.isArray(result?.items) || (append && result.offset !== offset) ||
          result.items.some(item => !item?.id)) throw new Error(it('incomplete'));
      const index = new Map((entry.items || []).map(item => [item.id,item]));
      for (const item of result.items) index.set(item.id,item);
      entry.more = result.items.length === 200 && (!append || index.size > entry.items.length);
      entry.offset = offset + result.items.length;
      entry.items = [...index.values()];
      progress.textContent = '';
      historyRender(panel);
    } catch (error) {
      if (!current()) return;
      const message = controller.signal.aborted ? it('timeout') : superError(error,'loadFail');
      if (append) {
        progress.textContent = message;
      } else {
        body.innerHTML = `<tr><td colspan="7"><div class="empty" role="alert">${esc(message)}
          <button type="button" class="btn" data-gc-history-retry>${it('retry')}</button></div></td></tr>`;
        body.querySelector('[data-gc-history-retry]').onclick = () => loadHistory(panel);
      }
    } finally {
      clearTimeout(timeout);
      if (current()) {
        refresh.disabled = more.disabled = false;
        body.removeAttribute('aria-busy');
        delete entry.controller;
      }
    }
  };
  const mount = previous => {
    const view = document.getElementById('view');
    // The protected invoices endpoint only accepts admin, super_admin and accountant.
    if (!view?.querySelector('#financeSearch') || !FINANCE_EDITORS.includes(role())) return;
    const actions = view.querySelector('.section-head .actions');
    if (actions && !document.getElementById('gcInvoiceTemplateBtn')) {
      const button = document.createElement('button');
      button.id = 'gcInvoiceTemplateBtn'; button.className = 'btn primary';
      button.textContent = '+ '+it('newInvoice'); button.onclick = () => open(); actions.prepend(button);
    }
    if (view.querySelector('#gcInvoiceHistoryPanel')) return;
    const panel = document.createElement('section');
    panel.id = 'gcInvoiceHistoryPanel';
    panel.className = 'card gc-invoice-history-wrap';
    panel.innerHTML = `<div class="card-head"><div><h3>${it('history')}</h3>
      <p class="muted">${it('latest')}</p></div>
      <bdi dir="ltr" class="pill" aria-live="polite" data-gc-invoice-count>—</bdi></div>
      <div class="toolbar"><input class="field" type="search" data-gc-invoice-search aria-label="${it('search')}" placeholder="${it('searchHint')}">
      <select class="field" data-gc-invoice-status aria-label="${it('statusFilter')}"><option value="all">${it('all')}</option>
        ${statusList.map(key => `<option value="${key}">${it(key)}</option>`).join('')}
      </select><button class="btn" type="button" data-gc-invoice-refresh>${it('refresh')}</button></div>
      <div class="table-wrap" tabindex="0" role="region" aria-label="${it('history')}"><table class="table"><thead>
        <tr>${['invoice','customer','shipment','total','status','due','actions'].map(key => `<th scope="col">${it(key)}</th>`).join('')}</tr>
      </thead><tbody></tbody></table></div>
      <div class="gc-fin-pages" data-history-pages hidden>
        <button type="button" class="btn" data-history-prev>${it('prevPage')}</button>
        <bdi dir="ltr" aria-live="polite"></bdi>
        <button type="button" class="btn" data-history-next>${it('nextPage')}</button>
      </div>
      <p class="muted" role="status" data-history-progress></p>
      <button type="button" class="btn" data-history-more hidden>${it('older')}</button>`;
    view.appendChild(panel);
    const old = histories.get(previous);
    const reuse = old && old.owner === window.gcStaffIdentity;
    const search = panel.querySelector('[data-gc-invoice-search]');
    const status = panel.querySelector('[data-gc-invoice-status]');
    if (reuse) {
      old.controller?.abort();
      search.value = previous.querySelector('[data-gc-invoice-search]').value;
      status.value = previous.querySelector('[data-gc-invoice-status]').value;
    }
    const filter = () => {
      const entry = histories.get(panel);
      if (entry) entry.page = 0;
      historyRender(panel);
    };
    const move = by => {
      const entry = histories.get(panel);
      if (!entry?.items) return;
      entry.page += by;
      historyRender(panel);
      panel.querySelector('[role=region]').focus({preventScroll:true});
      panel.scrollIntoView({block:'start'});
    };
    search.oninput = status.onchange = filter;
    panel.querySelector('[data-gc-invoice-refresh]').onclick = () => loadHistory(panel);
    panel.querySelector('[data-history-more]').onclick = () => loadHistory(panel,true);
    panel.querySelector('[data-history-prev]').onclick = () => move(-1);
    panel.querySelector('[data-history-next]').onclick = () => move(1);
    panel.addEventListener('click',event => {
      const button = event.target.closest('[data-gc-invoice-view],[data-gc-invoice-reprint],[data-gc-invoice-edit],[data-gc-invoice-fix]');
      const entry = histories.get(panel);
      if (!button || !panel.isConnected || entry?.owner !== window.gcStaffIdentity || !FINANCE_EDITORS.includes(role())) return;
      const id = button.dataset.gcInvoiceView || button.dataset.gcInvoiceReprint || button.dataset.gcInvoiceEdit || button.dataset.gcInvoiceFix;
      const item = entry.items?.find(invoice => String(invoice.id) === String(id));
      if (!item) return;
      if ('gcInvoiceView' in button.dataset) historyView(item);
      else if ('gcInvoiceReprint' in button.dataset) historyReprint(item);
      else if ('gcInvoiceEdit' in button.dataset) open(item);
      else invoiceTools(item,panel);
    });
    if (reuse && old.items) {
      histories.set(panel,{...old,controller:undefined});
      historyRender(panel);
    } else void loadHistory(panel);
  };
  window.gcStaffInvoiceHistoryMount = mount;
  mount();
})();
