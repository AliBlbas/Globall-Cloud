// Generated from mobile/shared/labels.json by prepare.py.
package com.globallcloud.mobile;

final class Words {
    final String lang;
    final boolean rtl;

    Words(String value) {
        lang = "en".equals(value) || "ar".equals(value) ? value : "ckb";
        rtl = !"en".equals(lang);
    }

    private String pick(String ku, String ar, String en) {
        return "en".equals(lang) ? en : "ar".equals(lang) ? ar : ku;
    }

    String welcome() { return pick("بەخێربێیت", "أهلاً بك", "Welcome"); }
    String choose() { return pick("بۆ چوونەژوورەوە بەشەکەت هەڵبژێرە.", "اختر حسابك لتسجيل الدخول.", "Choose where to sign in."); }
    String language() { return pick("زمان", "اللغة", "Language"); }
    String customer() { return pick("کڕیار", "العميل", "Customer"); }
    String customerInfo() { return pick("بارەکانم، وێنە و پسوولەکانم", "شحناتي وصوري وإيصالاتي", "My shipments, photos and receipts"); }
    String staff() { return pick("ستاف", "الموظفون", "Staff"); }
    String staffInfo() { return pick("کۆگا، سکان و بەڕێوەبردنی بار", "المخزن والمسح وإدارة الشحنات", "Warehouse, scanning and dispatch"); }
    String track() { return pick("بەدواداچوونی بار", "تتبّع شحنة", "Track a shipment"); }
    String trackInfo() { return pick("بەبێ چوونەژوورەوە", "دون تسجيل الدخول", "No sign-in required"); }
    String help() { return pick("لقەکان و یارمەتی", "الفروع والمساعدة", "Branches and help"); }
    String accountLock() { return pick("قفڵی هەژمار", "قفل الحساب", "Account lock"); }
    String isOn() { return pick("چالاکە", "مفعّل", "On"); }
    String isOff() { return pick("ناچالاکە", "متوقف", "Off"); }
    String switchOn() { return pick("چالاککردنی قفڵ", "تفعيل القفل", "Enable lock"); }
    String switchOff() { return pick("ناچالاککردنی قفڵ", "إيقاف القفل", "Disable lock"); }
    String lockHint() { return pick("بۆ کردنەوەی بەشی کڕیار و ستاف قفڵی مۆبایل بەکاربهێنە. هەر بەشێک چوونەژوورەوەی خۆی هەیە.", "استخدم قفل الجهاز لحماية حساب العميل والموظف. لكل حساب تسجيل دخول مستقل.", "Protect both workspaces with your device lock. Each account still has its own sign-in."); }
    String unlock() { return pick("کردنەوەی قفڵ", "فتح القفل", "Unlock"); }
    String noLock() { return pick("سەرەتا لە ڕێکخستنەکانی مۆبایلەکەت قفڵ دابنێ.", "فعّل قفل الشاشة من إعدادات جهازك أولاً.", "Set up a screen lock in device settings first."); }
    String locked() { return pick("هەژمارەکە پارێزراوە", "الحساب محمي", "Account locked"); }
    String close() { return pick("داخستن", "إغلاق", "Close"); }
    String cancel() { return pick("پاشگەزبوونەوە", "إلغاء", "Cancel"); }
    String back() { return pick("گەڕانەوە", "رجوع", "Back"); }
    String home() { return pick("بەشەکان", "الحسابات", "Accounts"); }
    String leave() { return pick("گەڕانەوە بۆ بەشەکان؟", "العودة إلى الحسابات؟", "Return to accounts?"); }
    String keep() { return pick("مانەوە", "البقاء", "Stay"); }
    String leaveHint() { return pick("ئەو گۆڕانکارییانەی پاشەکەوتت نەکردوون لەوانەیە لەدەست بچن. بۆ دەرچوون لە هەژمارەکەت، سەرەتا لە ناو بەشەکە بچۆ دەرەوە.", "قد تفقد التغييرات غير المحفوظة. للانتهاء من الجلسة، سجّل الخروج من داخل الحساب أولاً.", "You may lose unsaved edits. To end your session, sign out inside the account first."); }
    String network() { return pick("پەیوەندی سەرکەوتوو نەبوو", "تعذّر الاتصال", "Couldn’t connect"); }
    String networkHint() { return pick("ئینتەرنێت بپشکنە و دووبارە هەوڵ بدەوە. پێش دووبارە تۆمارکردن لیستەکە بپشکنە.", "تحقّق من الإنترنت وحاول مجددًا. راجع السجل قبل تكرار أي عملية.", "Check your connection and try again. Check the list before repeating a save."); }
    String retry() { return pick("دووبارە هەوڵدان", "حاول مجددًا", "Try again"); }
    String camera() { return pick("سکانی بارکۆد", "مسح الباركود", "Scan barcode"); }
    String cameraHint() { return pick("بارکۆدی پسوولەکە لە ناو چوارچێوەکە بگرە.", "ضع باركود الإيصال داخل الإطار.", "Center the barcode on your receipt in the frame."); }
    String cameraDenied() { return pick("کامێرا بەردەست نییە. ژمارەکە بنووسە یان لە ڕێکخستنەکان ڕێگە بە کامێرا بدە.", "الكاميرا غير متاحة. أدخل الرقم أو اسمح للكاميرا من الإعدادات.", "Camera unavailable. Type the number or allow camera access in Settings."); }
    String cameraUse() { return pick("وێنە بگرە", "التقاط صورة", "Take a photo"); }
    String files() { return pick("هەڵبژاردنی فایل", "اختيار ملف", "Choose files"); }
    String noOpen() { return pick("کردنەوەی لەسەر ئەم ئامێرە نەکرا.", "تعذّر فتحه على هذا الجهاز.", "Couldn’t open this on your device."); }
    String number() { return pick("ژمارەی بەدواداچوون", "رقم التتبّع", "Tracking number"); }
    String lookupHint() { return pick("ژمارەی سەر پسوولە یان پەیامی بارەکەت بنووسە یان سکان بکە.", "أدخل رقم التتبع من الإيصال أو رسالة الشحنة أو امسح الباركود.", "Enter the tracking number from your receipt or shipment message, or scan the barcode."); }
    String checkCode() { return pick("تەنها ژمارەی بەدواداچوون بنووسە. کۆدەکە بپشکنە.", "أدخل رقم التتبع فقط. راجع الرمز.", "Enter a tracking number only. Check the code and try again."); }
    String notFound() { return pick("بارێک بەم ژمارەیە نەدۆزرایەوە. ژمارەکە لەسەر پسوولە بپشکنە.", "لم نجد شحنة بهذا الرقم. راجع الرقم على الإيصال.", "No shipment found. Check the number on your receipt."); }
    String needLogin() { return pick("کۆدی GC هی هەژمارەکەتە. تکایە لە بەشی کڕیار بچۆ ژوورەوە.", "رمز GC خاص بحسابك. سجّل الدخول كعميل.", "GC customer codes are private. Sign in as a customer."); }
    String tooMany() { return pick("ژمارەی داواکاری زۆر بوو. کەمێک چاوەڕێ بکە.", "طلبات كثيرة. انتظر قليلًا قبل المحاولة.", "Too many attempts. Wait a little and try again."); }
    String search() { return pick("گەڕان", "بحث", "Search"); }
    String searching() { return pick("لە گەڕاندایە…", "جارٍ البحث…", "Searching…"); }
    String location() { return pick("شوێنی ئێستا", "الموقع الحالي", "Current location"); }
    String eta() { return pick("کاتی گەیشتنی پێشبینیکراو", "الوصول المتوقع", "Estimated arrival"); }
    String origin() { return pick("لە سەرچاوە", "في بلد الإرسال", "At origin"); }
    String onWay() { return pick("لە ڕێگا", "في الطريق", "On the way"); }
    String arrived() { return pick("گەیشتووە", "وصلت", "Arrived"); }
    String delivered() { return pick("گەیەنرا", "تم التسليم", "Delivered"); }
    String cancelled() { return pick("هەڵوەشاوەتەوە", "ملغاة", "Cancelled"); }
    String status() { return pick("دۆخی بار", "حالة الشحنة", "Shipment status"); }
    String unknown() { return pick("هێشتا دیاری نەکراوە", "لم يحدد بعد", "Not available yet"); }
    String erbil() { return pick("هەولێر", "أربيل", "Erbil"); }
    String dubai() { return pick("دوبەی", "دبي", "Dubai"); }
    String erbilAddress() { return pick("هەولێر، شەقامی 120 مەتری، هەولێری نوێ، تەنیشت پەیمانگای گەشە", "أربيل، شارع 120 متري، هوليري نوي، بجوار معهد گەشە", "120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq"); }
    String erbilDays() { return pick("شەممە تا پێنجشەممە", "السبت إلى الخميس", "Saturday to Thursday"); }
    String dubaiDays() { return pick("دووشەممە تا شەممە", "الاثنين إلى السبت", "Monday to Saturday"); }
    String localTime() { return pick("کاتەکان بە کاتی ناوخۆیی هەر لقێکن.", "المواعيد بالتوقيت المحلي لكل فرع.", "Hours are local to each branch."); }
    String maps() { return pick("لە نەخشەدا ببینە", "عرض على الخريطة", "Open map"); }
    String copy() { return pick("کۆپی ناونیشان", "نسخ العنوان", "Copy address"); }
    String copied() { return pick("کۆپی کرا", "تم النسخ", "Copied"); }
    String privacy() { return pick("سیاسەتی تایبەتمەندی", "سياسة الخصوصية", "Privacy policy"); }
    String deleteAccount() { return pick("داوای سڕینەوەی هەژمار", "طلب حذف الحساب", "Request account deletion"); }
    String support() { return pick("پەیوەندی بە پشتیوانی", "التواصل مع الدعم", "Contact support"); }
    String share() { return pick("هاوبەشکردن", "مشاركة", "Share"); }
    String verify() { return pick("پێش هاوبەشکردن دڵنیابە لە وەرگر. ژمارەی بەدواداچوون دۆخی بارەکە پیشان دەدات.", "تحقق من المستلم. يتيح رقم التتبع الاطلاع على حالة الشحنة.", "Check the recipient. A tracking number reveals shipment status."); }
    String ok() { return pick("باشە", "حسنًا", "OK"); }
    String scanReview() { return pick("ژمارەکە بپشکنە و گەڕان دابگرە.", "راجع الرقم واضغط على بحث.", "Check the number, then tap Search."); }
    String deviceSettings() { return pick("ڕێکخستنەکان", "الإعدادات", "Settings"); }
    String browser() { return pick("کردنەوە لە وێبگەڕ", "فتح في المتصفح", "Open in browser"); }
    String updateBrowser() { return pick("بۆ چوونەژوورەوە Android System WebView نوێ بکەرەوە.", "حدّث Android System WebView لتسجيل الدخول.", "Update Android System WebView to sign in."); }
    String allowTrip() { return pick("ئەم جارە شوێنی ئێستام بۆ گەشتەکە تۆمار بکە", "تسجيل موقعي الحالي لهذه الرحلة مرة واحدة", "Record my current location for this trip once"); }
    String customs() { return pick("لە گومرگ", "في الجمارك", "At customs"); }
    String transitHub() { return pick("لە ناوەندی گواستنەوە", "في مركز العبور", "At a transit hub"); }
    String courier() { return pick("لەگەڵ شۆفێری گەیاندن", "خرجت للتوصيل", "Out for delivery"); }
    String registered() { return pick("تۆمارکراوە", "تم التسجيل", "Registered"); }
    String noUpdate() { return pick("دۆخەکە دیار نییە", "الحالة غير متاحة", "Status unavailable"); }
}
