// Generated from mobile/shared/labels.json by prepare.py.
struct Words {
    let lang: String
    var rtl: Bool { lang != "en" }

    private func pick(_ ku: String, _ ar: String, _ en: String) -> String {
        lang == "en" ? en : lang == "ar" ? ar : ku
    }

    var welcome: String { pick("بەخێربێیت", "أهلاً بك", "Welcome") }
    var choose: String { pick("بۆ چوونەژوورەوە بەشەکەت هەڵبژێرە.", "اختر حسابك لتسجيل الدخول.", "Choose where to sign in.") }
    var language: String { pick("زمان", "اللغة", "Language") }
    var customer: String { pick("کڕیار", "العميل", "Customer") }
    var customerInfo: String { pick("بارەکانم، وێنە و پسوولەکانم", "شحناتي وصوري وإيصالاتي", "My shipments, photos and receipts") }
    var staff: String { pick("ستاف", "الموظفون", "Staff") }
    var staffInfo: String { pick("کۆگا، سکان و بەڕێوەبردنی بار", "المخزن والمسح وإدارة الشحنات", "Warehouse, scanning and dispatch") }
    var track: String { pick("بەدواداچوونی بار", "تتبّع شحنة", "Track a shipment") }
    var trackInfo: String { pick("بەبێ چوونەژوورەوە", "دون تسجيل الدخول", "No sign-in required") }
    var help: String { pick("لقەکان و یارمەتی", "الفروع والمساعدة", "Branches and help") }
    var accountLock: String { pick("قفڵی هەژمار", "قفل الحساب", "Account lock") }
    var isOn: String { pick("چالاکە", "مفعّل", "On") }
    var isOff: String { pick("ناچالاکە", "متوقف", "Off") }
    var switchOn: String { pick("چالاککردنی قفڵ", "تفعيل القفل", "Enable lock") }
    var switchOff: String { pick("ناچالاککردنی قفڵ", "إيقاف القفل", "Disable lock") }
    var lockHint: String { pick("بۆ کردنەوەی بەشی کڕیار و ستاف قفڵی مۆبایل بەکاربهێنە. هەر بەشێک چوونەژوورەوەی خۆی هەیە.", "استخدم قفل الجهاز لحماية حساب العميل والموظف. لكل حساب تسجيل دخول مستقل.", "Protect both workspaces with your device lock. Each account still has its own sign-in.") }
    var unlock: String { pick("کردنەوەی قفڵ", "فتح القفل", "Unlock") }
    var noLock: String { pick("سەرەتا لە ڕێکخستنەکانی مۆبایلەکەت قفڵ دابنێ.", "فعّل قفل الشاشة من إعدادات جهازك أولاً.", "Set up a screen lock in device settings first.") }
    var locked: String { pick("هەژمارەکە پارێزراوە", "الحساب محمي", "Account locked") }
    var close: String { pick("داخستن", "إغلاق", "Close") }
    var cancel: String { pick("پاشگەزبوونەوە", "إلغاء", "Cancel") }
    var back: String { pick("گەڕانەوە", "رجوع", "Back") }
    var home: String { pick("بەشەکان", "الحسابات", "Accounts") }
    var leave: String { pick("گەڕانەوە بۆ بەشەکان؟", "العودة إلى الحسابات؟", "Return to accounts?") }
    var keep: String { pick("مانەوە", "البقاء", "Stay") }
    var leaveHint: String { pick("ئەو گۆڕانکارییانەی پاشەکەوتت نەکردوون لەوانەیە لەدەست بچن. بۆ دەرچوون لە هەژمارەکەت، سەرەتا لە ناو بەشەکە بچۆ دەرەوە.", "قد تفقد التغييرات غير المحفوظة. للانتهاء من الجلسة، سجّل الخروج من داخل الحساب أولاً.", "You may lose unsaved edits. To end your session, sign out inside the account first.") }
    var network: String { pick("پەیوەندی سەرکەوتوو نەبوو", "تعذّر الاتصال", "Couldn’t connect") }
    var networkHint: String { pick("ئینتەرنێت بپشکنە و دووبارە هەوڵ بدەوە. پێش دووبارە تۆمارکردن لیستەکە بپشکنە.", "تحقّق من الإنترنت وحاول مجددًا. راجع السجل قبل تكرار أي عملية.", "Check your connection and try again. Check the list before repeating a save.") }
    var retry: String { pick("دووبارە هەوڵدان", "حاول مجددًا", "Try again") }
    var camera: String { pick("سکانی بارکۆد", "مسح الباركود", "Scan barcode") }
    var cameraHint: String { pick("بارکۆدی پسوولەکە لە ناو چوارچێوەکە بگرە.", "ضع باركود الإيصال داخل الإطار.", "Center the barcode on your receipt in the frame.") }
    var cameraDenied: String { pick("کامێرا بەردەست نییە. ژمارەکە بنووسە یان لە ڕێکخستنەکان ڕێگە بە کامێرا بدە.", "الكاميرا غير متاحة. أدخل الرقم أو اسمح للكاميرا من الإعدادات.", "Camera unavailable. Type the number or allow camera access in Settings.") }
    var cameraUse: String { pick("وێنە بگرە", "التقاط صورة", "Take a photo") }
    var files: String { pick("هەڵبژاردنی فایل", "اختيار ملف", "Choose files") }
    var noOpen: String { pick("کردنەوەی لەسەر ئەم ئامێرە نەکرا.", "تعذّر فتحه على هذا الجهاز.", "Couldn’t open this on your device.") }
    var number: String { pick("ژمارەی بەدواداچوون", "رقم التتبّع", "Tracking number") }
    var lookupHint: String { pick("ژمارەی سەر پسوولە یان پەیامی بارەکەت بنووسە یان سکان بکە.", "أدخل رقم التتبع من الإيصال أو رسالة الشحنة أو امسح الباركود.", "Enter the tracking number from your receipt or shipment message, or scan the barcode.") }
    var checkCode: String { pick("تەنها ژمارەی بەدواداچوون بنووسە. کۆدەکە بپشکنە.", "أدخل رقم التتبع فقط. راجع الرمز.", "Enter a tracking number only. Check the code and try again.") }
    var notFound: String { pick("بارێک بەم ژمارەیە نەدۆزرایەوە. ژمارەکە لەسەر پسوولە بپشکنە.", "لم نجد شحنة بهذا الرقم. راجع الرقم على الإيصال.", "No shipment found. Check the number on your receipt.") }
    var needLogin: String { pick("کۆدی GC هی هەژمارەکەتە. تکایە لە بەشی کڕیار بچۆ ژوورەوە.", "رمز GC خاص بحسابك. سجّل الدخول كعميل.", "GC customer codes are private. Sign in as a customer.") }
    var tooMany: String { pick("ژمارەی داواکاری زۆر بوو. کەمێک چاوەڕێ بکە.", "طلبات كثيرة. انتظر قليلًا قبل المحاولة.", "Too many attempts. Wait a little and try again.") }
    var search: String { pick("گەڕان", "بحث", "Search") }
    var searching: String { pick("لە گەڕاندایە…", "جارٍ البحث…", "Searching…") }
    var location: String { pick("شوێنی ئێستا", "الموقع الحالي", "Current location") }
    var eta: String { pick("کاتی گەیشتنی پێشبینیکراو", "الوصول المتوقع", "Estimated arrival") }
    var origin: String { pick("لە سەرچاوە", "في بلد الإرسال", "At origin") }
    var onWay: String { pick("لە ڕێگا", "في الطريق", "On the way") }
    var arrived: String { pick("گەیشتووە", "وصلت", "Arrived") }
    var delivered: String { pick("گەیەنرا", "تم التسليم", "Delivered") }
    var cancelled: String { pick("هەڵوەشاوەتەوە", "ملغاة", "Cancelled") }
    var status: String { pick("دۆخی بار", "حالة الشحنة", "Shipment status") }
    var unknown: String { pick("هێشتا دیاری نەکراوە", "لم يحدد بعد", "Not available yet") }
    var erbil: String { pick("هەولێر", "أربيل", "Erbil") }
    var dubai: String { pick("دوبەی", "دبي", "Dubai") }
    var erbilAddress: String { pick("هەولێر، شەقامی 120 مەتری، هەولێری نوێ، تەنیشت پەیمانگای گەشە", "أربيل، شارع 120 متري، هوليري نوي، بجوار معهد گەشە", "120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq") }
    var erbilDays: String { pick("شەممە تا پێنجشەممە", "السبت إلى الخميس", "Saturday to Thursday") }
    var dubaiDays: String { pick("دووشەممە تا شەممە", "الاثنين إلى السبت", "Monday to Saturday") }
    var localTime: String { pick("کاتەکان بە کاتی ناوخۆیی هەر لقێکن.", "المواعيد بالتوقيت المحلي لكل فرع.", "Hours are local to each branch.") }
    var maps: String { pick("لە نەخشەدا ببینە", "عرض على الخريطة", "Open map") }
    var copy: String { pick("کۆپی ناونیشان", "نسخ العنوان", "Copy address") }
    var copied: String { pick("کۆپی کرا", "تم النسخ", "Copied") }
    var privacy: String { pick("سیاسەتی تایبەتمەندی", "سياسة الخصوصية", "Privacy policy") }
    var deleteAccount: String { pick("داوای سڕینەوەی هەژمار", "طلب حذف الحساب", "Request account deletion") }
    var support: String { pick("پەیوەندی بە پشتیوانی", "التواصل مع الدعم", "Contact support") }
    var share: String { pick("هاوبەشکردن", "مشاركة", "Share") }
    var verify: String { pick("پێش هاوبەشکردن دڵنیابە لە وەرگر. ژمارەی بەدواداچوون دۆخی بارەکە پیشان دەدات.", "تحقق من المستلم. يتيح رقم التتبع الاطلاع على حالة الشحنة.", "Check the recipient. A tracking number reveals shipment status.") }
    var ok: String { pick("باشە", "حسنًا", "OK") }
    var scanReview: String { pick("ژمارەکە بپشکنە و گەڕان دابگرە.", "راجع الرقم واضغط على بحث.", "Check the number, then tap Search.") }
    var deviceSettings: String { pick("ڕێکخستنەکان", "الإعدادات", "Settings") }
    var browser: String { pick("کردنەوە لە وێبگەڕ", "فتح في المتصفح", "Open in browser") }
    var updateBrowser: String { pick("بۆ چوونەژوورەوە Android System WebView نوێ بکەرەوە.", "حدّث Android System WebView لتسجيل الدخول.", "Update Android System WebView to sign in.") }
    var allowTrip: String { pick("ئەم جارە شوێنی ئێستام بۆ گەشتەکە تۆمار بکە", "تسجيل موقعي الحالي لهذه الرحلة مرة واحدة", "Record my current location for this trip once") }
    var customs: String { pick("لە گومرگ", "في الجمارك", "At customs") }
    var transitHub: String { pick("لە ناوەندی گواستنەوە", "في مركز العبور", "At a transit hub") }
    var courier: String { pick("لەگەڵ شۆفێری گەیاندن", "خرجت للتوصيل", "Out for delivery") }
    var registered: String { pick("تۆمارکراوە", "تم التسجيل", "Registered") }
    var noUpdate: String { pick("دۆخەکە دیار نییە", "الحالة غير متاحة", "Status unavailable") }
}
