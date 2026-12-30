// Staff settings only. The server decides who can open each review. Never put
// the appointment, audit data, login details or a second factor in storage.
const messages = {
    dailyRoutes:['پارسێلەکانی ئەمڕۆ بەپێی ڕێگا','طرود اليوم حسب المسار','Today’s parcels by route'],
    routeHelp:['هەر پارسێلێک بە ژمارەی تراکی خۆی دەژمێردرێت، تەنانەت لە ناو کارتۆنی هاوبەش.','يُحتسب كل طرد برقم تتبعه حتى داخل كرتون مشترك.','Each carrier tracking number counts once, including parcels packed together.'],
    routeIn:['وەرگیراو لە سەرچاوە','استلام المنشأ','Received at origin'],
    routeOut:['بەرەو هەولێر','إلى أربيل','Sent to Erbil'],
    routeHub:['گەیشتە هەولێر','وصل أربيل','Received in Erbil'],
    routeEnd:['کڕیار وەریگرت','استلمه العميل','Received by customer'],
    routeFlags:['ئاگاداریی کراوە','تنبيهات مفتوحة','Open alerts'],
    localDay:['هەولێر · گەیاندنی ناوخۆ','أربيل · التوصيل المحلي','Erbil · Local delivery'],
    localUnits:['ژمارەی پسوڵەکانی کۆمپانیای گەیاندن','عدد بوالص شركات التوصيل','Local carrier waybills'],
    localSent:['ئەمڕۆ نێردرا','أُرسلت اليوم','Sent today'],
    localBack:['ئەمڕۆ گەڕایەوە','أُعيدت اليوم','Returned today'],
    localMoving:['ئێستا لای کۆمپانیایە','لدى الناقل حالياً','With carrier now'],
    localQueue:['داواکارییەکانی هەولێر لە ئێستادا','طلبات أربيل حالياً','Erbil requests now'],
    localReview:['بەدواداچوون','للمتابعة','Need follow-up'],
    localWait:['ئامادەی ناردن','جاهزة للإرسال','Ready to send'],
    localHeld:['ڕاگیراو','محفوظة','On hold'],
    localNew:['ڕاگیراو و باری نوێ گەیشتووە','محفوظة مع وصول شحنة جديدة','On hold with a new arrival'],
    dailyOps:["کاری ئەمڕۆ","عمليات اليوم","Today’s operations"],
    dailyTime:["بە کاتی هەولێر","بتوقيت أربيل","Erbil time"],
    dayLabels:["پارسێلی وەرگیراو","طرود مستلمة","Parcels received"],
    dayLoaded:["کارتۆنی بارکراو","كراتين محمّلة","Cartons loaded"],
    daySent:["باری نێردراو","شحنات مرسلة","Loads dispatched"],
    dayArrived:["کارتۆن لە هەولێر","كراتين وصلت أربيل","Cartons in Erbil"],
    dayDelivered:["ڕیزی گەیەندراو","بنود مسلّمة","Lines delivered"],
    dayReviews:["سکانی پێداچووەوە","مسح خضع للمراجعة","Scan reviews"],
    dayCash:["سندوقی ئەمڕۆ","صندوق اليوم","Today’s cash"],
    dayStaff:["چالاکیی ستاف","نشاط الموظفين","Staff activity"],
    dayActions:["تۆماری چالاکی","سجلات النشاط","Activity entries"],
    dayOpen:["پێویستی بە بەدواداچوونە","بحاجة إلى متابعة","Open follow-ups"],
    dayShort:["ڕیزی کەمی","بنود ناقصة","Short lines"],
    dayExtra:["ڕیزی زیادە","بنود زائدة","Extra lines"],
    dayDebts:["قەرز لە 7 ڕۆژەوە","مستحقات من 7 أيام","Debts aged 7+ days"],
    dayUnassigned:["تۆماری سندوق بێ لق یان بەروار","قيود بلا فرع أو تاريخ","Cash entries missing branch or date"],
    dayNotes:["پێداچوونەوەی سکان بە مانای هەڵە نییە. کەمی و زیادەکان هەموو حاڵەتە کراوەکانن.","المراجعة لا تعني خطأً. يشمل النقص والزيادة جميع الحالات المفتوحة.","Scan reviews can be valid. Shortages and extras include all open cases."],
    dayIn:["هاتوو","المقبوض","In"],
    dayOut:["دەرچوو","المدفوع","Out"],
    dayExpected:["باڵانس","الرصيد","Balance"],
    dayDiff:["جیاوازی","الفرق","Difference"],
    dayCount:["ژماردن پێویستە","يلزم الجرد","Count required"],
    dayAgain:["ژماردنەوە پێویستە","تلزم إعادة الجرد","Recount required"],
  staff:['ستاف و دەسەڵاتەکان','الموظفون والصلاحيات','Staff and access'],
  directory:['بەڕێوەبردنی ستاف','إدارة الموظفين','Manage staff'],
  adminPolicy:['دەتوانیت ستاف زیاد بکەیت و دەستکاری ستاف و ئەدمینەکانی تر بکەیت. هەژماری سوپەر ئەدمین پارێزراوە.','يمكنك إضافة الموظفين وتعديل حساباتهم وحسابات المشرفين الآخرين. حسابات المشرف العام محمية.','You can add staff and edit staff and other admins. Super Admin accounts are protected.'],
  policy:['لیستەکە ڕۆڵی کاریی ئەندامانی ستاف پیشان دەدات. پێداچوونەوەی خاوەن‌سیستەم پێویستی بە پشتڕاستکردنەوەی دوو هەنگاوی هەیە و گۆڕانکارییەکانی تۆمار دەکرێن.','يعرض الدليل أدوار الموظفين التشغيلية. تتطلب مراجعة مالك النظام تحققاً بخطوتين وتُسجّل التغييرات التي يجريها.','The directory shows staff roles. The system owner’s access review requires two-factor authentication and records each change.'],
  owner:['خاوەن‌سیستەم','مالك النظام','System owner'],
  ownerInfo:['بەڕێوەبردنی دەسەڵاتی سوپەر ئەدمین و پێداچوونەوە بە مێژووی گۆڕانکارییەکان.','إدارة صلاحيات المشرفين العامين ومراجعة سجل التغييرات.','Manage Super Admin access and review the change history.'],
  review:['پێداچوونەوە بە دەسەڵاتەکان','مراجعة الصلاحيات','Review access'],
  accept:['وەرگرتنی بەرپرسیارێتی','قبول المسؤولية','Accept appointment'],
  acceptInfo:['بۆ خاوەن‌سیستەم دیاری کراویت. دوای وەرگرتنی بەرپرسیارێتییەکە، ئەتوانیت دەسەڵاتی سوپەر ئەدمینەکان بەڕێوە ببەیت. گۆڕانکارییەکانت بە ناوی خۆت تۆمار دەکرێن.','تم تعيينك مالكاً للنظام. بعد القبول يمكنك إدارة صلاحيات المشرفين العامين. تُسجّل تغييراتك باسمك.','You have been appointed system owner. Accept to manage Super Admin access. Your changes will be recorded under your own name.'],
  verify:['پشتڕاستکردنەوەی ناسنامە','التحقق من الهوية','Verify identity'],
  verifyInfo:['کۆدی ئەپی پشتڕاستکردنەوەی خۆت بنووسە. پاش پشتڕاستکردنەوە، بۆ 15 خولەک دەتوانیت دەسەڵاتەکان بپشکنیت.','أدخل رمز تطبيق المصادقة الخاص بك. يمكنك مراجعة الصلاحيات لمدة 15 دقيقة بعد التحقق.','Enter the code from your authenticator. You can review access for 15 minutes after verification.'],
  code:['کۆدی 6 ژمارەیی','رمز من 6 أرقام','Six-digit code'],
  factor:['ئەپی پشتڕاستکردنەوە','تطبيق المصادقة','Authenticator'],
  badCode:['کۆدەکە پشتڕاست نەکرایەوە. دڵنیابە ئەپی دیاریکراو بەکاردەهێنیت و بە کۆدێکی نوێ هەوڵ بدەرەوە.','تعذر التحقق من الرمز. تأكد من اختيار التطبيق المعتمد وحاول برمز جديد.','Could not verify that code. Check the approved authenticator and try a new code.'],
  recovery:['دەستڕاگەیشتن ڕاگیراوە. بۆ پشکنینی دیاریکردنەکە و ئەپی پشتڕاستکردنەوە پەیوەندی بە بەرپرسی پڕۆژەکە بکە.','أُوقفت المراجعة مؤقتاً. تواصل مع مسؤول المشروع لمراجعة التعيين وتطبيق المصادقة.','Access review is locked. Contact the project administrator to check the appointment and authenticator.'],
  loading:['پشکنین…','جارٍ التحقق…','Checking…'],
  failed:['پشکنینی دەسەڵات سەرکەوتوو نەبوو.','تعذر التحقق من الصلاحيات.','Could not check access.'],
  retry:['دووبارە هەوڵ بدەرەوە','إعادة المحاولة','Try again'],
  refresh:['نوێکردنەوە','تحديث','Refresh'],
  close:['داخستن','إغلاق','Close'],
  cancel:['پاشگەزبوونەوە','إلغاء','Cancel'],
  team:['بەڕێوەبەران','المسؤولون','Administrators'],
  history:['مێژووی گۆڕانکارییەکان','سجل التغييرات','Change history'],
  teamNote:['هەژماری خۆت لەم لیستەدا نییە. بۆ بەرزکردنەوە، هەژمارەکە دەبێت چالاک بێت، هەموو لقەکانی پێ بدرێت و ئیمەیڵ و ئەپی پشتڕاستکردنەوەی چالاک بێت.','لا يظهر حسابك في هذه القائمة. تتطلب الترقية حساباً نشطاً لجميع الفروع مع بريد مؤكّد وتطبيق مصادقة مفعّل.','Your own account is excluded. Promotion requires an active all-branch account with verified email and an authenticator.'],
  historyNote:['دوایین 50 گۆڕانکاری بە کاتی هەولێر','آخر 50 تغييراً بتوقيت أربيل','Last 50 changes in Erbil time'],
  empty:['هیچ تۆمارێک نییە.','لا توجد سجلات.','No records found.'],
  active:['چالاک','نشط','Active'],
  inactive:['ناچالاک','غير نشط','Inactive'],
  protected:['پارێزراو','محمي','Protected'],
  ineligible:['مەرجەکانی بەرزکردنەوە تەواو نین','شروط الترقية غير مكتملة','Not eligible for promotion'],
  promote:['بەرزکردنەوە بۆ سوپەر ئەدمین','ترقية إلى مشرف عام','Promote to Super Admin'],
  demote:['گۆڕین بۆ ئەدمین','تغيير إلى مشرف','Change to Admin'],
  suspend:['ڕاگرتنی دەستڕاگەیشتن','تعليق الوصول','Suspend access'],
  resume:['چالاککردنەوە','إعادة التفعيل','Restore access'],
  appointed:['دیاریکردنی خاوەن‌سیستەم','تعيين مالك النظام','Owner appointed'],
  accepted:['وەرگرتنی بەرپرسیارێتی','قبول التعيين','Appointment accepted'],
  withdrawn:['هەڵوەشاندنەوەی دیاریکردن','إلغاء التعيين','Appointment withdrawn'],
  verified:['ناسنامە بە دوو هەنگاو پشتڕاست کرایەوە.','تم التحقق من الهوية بخطوتين.','Identity verified with a second factor.'],
  operator:['بەرپرسی پڕۆژە','مسؤول المشروع','Project administrator'],
  actor:['ئەنجامدەر','المنفّذ','Changed by'],
  subject:['هەژمار','الحساب','Account'],
  reason:['هۆکاری گۆڕانکاری','سبب التغيير','Reason for the change'],
  limit:['5 تا 240 پیت. هیچ وشەی نهێنی یان کۆدێک مەنووسە.','من 5 إلى 240 حرفاً. لا تكتب أي كلمة مرور أو رمز.','5–240 characters. Leave out passwords and codes.'],
  confirm:['پشتڕاستکردنەوەی گۆڕانکاری','تأكيد التغيير','Confirm change'],
  saved:['گۆڕانکارییەکە تۆمار کرا.','تم تسجيل التغيير.','Change recorded.'],
  expired:['کاتی پشتڕاستکردنەوە تەواو بوو. بۆ بەردەوامبوون دووبارە ناسنامەت پشتڕاست بکەرەوە.','انتهت فترة التحقق. تحقّق من هويتك مجدداً للمتابعة.','Verification expired. Verify your identity again to continue.'],
  changed:['دۆخی هەژمارەکە گۆڕاوە. لیستەکە نوێ بکەرەوە.','تغيّرت حالة الحساب. حدّث القائمة.','Account access has changed. Refresh the list.'],
  uncertain:['ئەنجامەکە پشتڕاست نەکرایەوە. پێش هەوڵدانەوە لیستەکە نوێ بکەرەوە.','تعذر تأكيد النتيجة. حدّث القائمة قبل المحاولة مجدداً.','Could not confirm the result. Refresh the list before trying again.'],
  newStaff:['زیادکردنی ستاف','إضافة موظف','Add staff'],
  edit:['دەستکاری','تعديل','Edit'],
  save:['پاشەکەوتکردن','حفظ','Save changes'],
  search:['گەڕان بە ناو، ئیمەیڵ، ڕۆڵ یان لق','البحث بالاسم أو البريد أو الدور أو الفرع','Search by name, email, role or branch'],
  existing:['ئەم ئیمەیڵە پێشتر لە لیستی ستافە. هەژمارەکە بپشکنە یان ئیمەیڵێکی تر بنووسە.','هذا البريد موجود في قائمة الموظفين. راجع الحساب أو أدخل بريداً آخر.','This email is on the staff list. Check the existing account or enter a different email.'],
  viewStaff:['بینینی هەژمارەکە','عرض الحساب','View staff account'],
  otherLogin:['ئەم ئیمەیڵە پێشتر بۆ هەژمارێکی تر تۆمار کراوە. ئیمەیڵێکی جیای کار بۆ ستاف بنووسە.','هذا البريد مسجل لحساب آخر. أدخل بريد عمل منفصلاً للموظف.','This email is registered to another account. Enter a separate work email for this staff member.'],
  customerEmail:['ئەم ئیمەیڵە لە لیستی کڕیارانە. بۆ ستاف ئیمەیڵێکی جیای کار بنووسە.','هذا البريد في سجل العملاء. أدخل بريد عمل منفصلاً للموظف.','This email is in the customer directory. Enter a separate staff email.'],
  invalidEmail:['ئیمەیڵێکی دروستی کار بنووسە.','أدخل بريد عمل صالحاً.','Enter a valid work email.'],
  weakPassword:['وشەیەکی نهێنیی بەهێزتر بە لانیکەم 12 پیت بنووسە.','أدخل كلمة مرور أقوى تتضمن 12 حرفاً على الأقل.','Choose a stronger password of at least 12 characters.'],
  checkFields:['ناو، ڕۆڵ و لقەکە بپشکنە.','راجع الاسم والدور والفرع.','Check the name, role and branch.'],
  limited:['داواکاری زۆرە. کەمێک چاوەڕێ بکە و دووبارە هەوڵ بدەرەوە.','طلبات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.','Too many requests. Wait a little before trying again.'],
  inviteBlocked:['بانگهێشتەکە نەنێردرا. دەتوانیت بە وشەی نهێنی هەژمار دروست بکەیت. ناو و دەسەڵاتەکانت دەمێننەوە.','تعذّر إرسال الدعوة. يمكنك إنشاء الحساب بكلمة مرور مع الاحتفاظ بالاسم والصلاحيات.','The invitation could not be sent. You can set a password and keep the name and access settings.'],
  choosePassword:['گۆڕین بۆ وشەی نهێنی','استخدام كلمة مرور','Switch to password'],
  inviteUnknown:['ناردنی بانگهێشت پشتڕاست نەکراوەتەوە. «نوێکردنەوە» دابگرە بۆ پشکنینی لیستەکە. بانگهێشت دووبارە نانێردرێت.','لم يتأكد إرسال الدعوة. اضغط على «تحديث» لفحص القائمة دون إعادة إرسالها.','Invitation delivery is unconfirmed. Refresh to check the staff list without resending the invitation.'],
  staffSession:['چوونەژوورەوە و دەسەڵاتی بەڕێوەبردنی ستاف بپشکنە.','تحقق من تسجيل الدخول وصلاحية إدارة الموظفين.','Check your sign-in and staff management access.'],
  editDenied:['ڕێگەی ئەم گۆڕانکارییەت نییە. لیستەکە نوێ بکەرەوە.','لا تملك صلاحية هذا التغيير. حدّث القائمة.','You cannot make this change. Refresh the staff list.'],
  created:['هەژماری ستاف دروست کرا.','تم إنشاء حساب الموظف.','Staff account created.'],
  invited:['هەژماری ستاف دروست کرا و بانگهێشتەکە نێردرا.','تم إنشاء حساب الموظف وإرسال الدعوة.','Staff account created and invitation sent.'],
  found:['ئەم ئیمەیڵە لە لیستی ستافە. ناو و دەسەڵاتەکان بپشکنە.','هذا البريد موجود في قائمة الموظفين. راجع الاسم والصلاحيات.','This email is on the staff list. Check the name and access.'],
  savedRefresh:['هەژمارەکە دروست کرا. بۆ بینینی لیستەکە نوێی بکەرەوە.','تم إنشاء الحساب. حدّث القائمة لعرضه.','The account was created. Refresh the list to see it.'],
  staffUnknown:['زیادکردنی ستاف پشتڕاست نەکراوەتەوە. «نوێکردنەوە» دابگرە بۆ پشکنینی لیستەکە. داواکارییەکە دووبارە نانێردرێت.','لم نتأكد من إضافة الموظف. اضغط على «تحديث» لفحص القائمة دون إعادة إرسال الطلب.','Staff creation is unconfirmed. Refresh to check the list without resending the request.'],
  incomplete:['هەژماری چوونەژوورەوە دروست کرا، زیادکردن بۆ ستاف پشتڕاست نەکراوەتەوە. لیستەکە نوێ بکەرەوە. ئەگەر نەبوو، پەیوەندی بە پشتگیری بکە.','تم إنشاء حساب الدخول ولم تتأكد إضافته للموظفين. حدّث القائمة وتواصل مع الدعم إذا لم يظهر.','The login was created, but staff access is unconfirmed. Refresh the list and contact support if the entry is missing.'],
  fullName:['ناوی تەواو','الاسم الكامل','Full name'],
  email:['ئیمەیڵی چوونەژوورەوە','بريد تسجيل الدخول','Sign-in email'],
  role:['ڕۆڵ','الدور','Role'],
  branch:['لق','الفرع','Branch'],
  status:['دۆخ','الحالة','Status'],
  method:['شێوازی دروستکردن','طريقة إنشاء الحساب','Setup method'],
  invite:['ناردنی بانگهێشت بە ئیمەیڵ','إرسال دعوة بالبريد','Send email invitation'],
  immediate:['دروستکردن بە وشەی نهێنی','إنشاء بكلمة مرور','Create with password'],
  password:['وشەی نهێنی، لانیکەم 12 پیت','كلمة المرور، 12 حرفاً على الأقل','Password, at least 12 characters'],
  super_admin:['سوپەر ئەدمین','مشرف عام','Super Admin'],
  admin:['ئەدمین','مشرف','Admin'],
  operations:['کارپێکردن','العمليات','Operations'],
  accountant:['ژمێریار','محاسب','Accountant'],
  finance:['دارایی','المالية','Finance'],
  warehouse:['کۆگا','المستودع','Warehouse'],
  warehouse_china:['کۆگای چین','مستودع الصين','China warehouse'],
  warehouse_uae:['کۆگای ئیمارات','مستودع الإمارات','UAE warehouse'],
  warehouse_erbil:['کۆگای هەولێر','مستودع أربيل','Erbil warehouse'],
  driver:['شۆفێر','سائق','Driver'],
  delivery:['گەیاندن','التوصيل','Delivery'],
  all:['هەموو لقەکان','جميع الفروع','All branches'],
  erbil:['هەولێر','أربيل','Erbil'],
  china:['چین','الصين','China'],
  usa:['ئەمریکا','أمريكا','USA'],
  dubai:['دوبەی','دبي','Dubai'],
  uae:['ئیمارات','الإمارات','UAE'],
}
const lang = () => ['ckb','ar','en'].includes(window.GCLocale?.lang) ? window.GCLocale.lang : 'ckb'
const t = key => Object.hasOwn(messages,key) ? messages[key][{ckb:0,ar:1,en:2}[lang()]] : '—'
const esc = s => String(s ?? '').replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const bdi = s => `<bdi dir="auto">${esc(s || '—')}</bdi>`
const action = (id,title,style='') => `<button type="button" class="ga-btn ${style}" data-ga="${esc(id)}">${t(title)}</button>`
const digits = s => s.trim().replace(/[٠-٩۰-۹]/g,x => String(x.codePointAt(0)&15))
const locale = el => {
  el.lang = lang()
  el.dir = el.lang === 'en' ? 'ltr' : 'rtl'
  el.setAttribute('translate','no')
}
const options = (list,value) => list.map(key=>`<option value="${esc(key)}"${key===value?' selected':''}>${t(key)}</option>`).join('')
const roles = ['operations','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','delivery','driver','accountant','finance','admin']
const branches = ['all','erbil','dubai','china','uae']
const loginEmail = value => String(value || '').trim().toLowerCase()
const createIssues = new Map([
  ['staff_exists','existing'], ['staff_email_taken','otherLogin'], ['staff_customer_email','customerEmail'],
  ['staff_email_invalid','invalidEmail'], ['staff_password','weakPassword'], ['staff_fields','checkFields'],
  ['staff_rate_limit','limited'], ['staff_invite_blocked','inviteBlocked']
])

export function mountStaffAccess({anchor,client,staffId,managerRole,account,current}) {
  if (!staffId || !current() || !['admin','super_admin'].includes(managerRole)) return
  const canReview = managerRole==='super_admin'
  const events = new AbortController()
  let closed = false, revision = 0, dialog, returnTo, sub, authority = 'standard'
  let details = null, lease, directory = [], pending, busy = false
  const alive = () => !closed && current() && anchor.isConnected
  const valid = version => alive() && version === revision
  const listen = (node,name,fn) => node.addEventListener(name,fn,{signal:events.signal})
  const resetReview = () => {
    revision++
    clearTimeout(lease)
    pending?.abort()
    pending = null
    directory = []
    details = null
    busy = false
  }
  function dismiss() {
    resetReview()
    if (!dialog) return
    const old = dialog
    dialog = null
    old.close()
    old.replaceChildren()
    old.remove()
    if (returnTo?.isConnected) returnTo.focus({preventScroll:true})
    returnTo = null
  }
  function dispose() {
    if (closed) return
    closed = true
    dismiss()
    observer.disconnect()
    sub?.unsubscribe()
    events.abort()
    anchor.replaceChildren()
    anchor.hidden = true
  }
  const observer = new MutationObserver(()=>{ if (!alive()) dispose() })
  // A new route can replace the entire Settings container. A dialog lives on
  // the body, so watching only the direct parent can leave the dialog behind.
  for (let parent=anchor.parentElement; parent; parent=parent.parentElement) {
    observer.observe(parent,{childList:true})
  }
  anchor.setAttribute('data-private','')
  sub = client.auth.onAuthStateChange?.((event,session)=>{
    if (event==='SIGNED_OUT' || (session?.user?.id && session.user.id!==staffId)) dispose()
  })?.data?.subscription
  // Do not let a cached history entry restore a roster or a previous
  // decision. A return must check the same session and ask the server again.
  let suspended = false
  listen(window,'pagehide',event=>{
    if (!event.persisted || !alive()) return dispose()
    suspended = true
    dismiss()
    authority = 'standard'
    anchor.replaceChildren()
    anchor.hidden = true
  })
  listen(window,'pageshow',event=>{
    if (!suspended || !event.persisted) return
    suspended = false
    if (!alive()) return dispose()
    void probe()
  })
  listen(window,'gc:languagechange',()=>{ if (alive()) { dismiss(); renderEntry() } })
  listen(document,'visibilitychange',()=>{
    // A staff member can switch apps to read a code. Do not leave a staff
    // roster, reason, or history on screen while the app is in the background.
    if (!document.hidden || !dialog) return
    if (dialog.dataset.view!=='verify' || busy) return dismiss()
    const field = dialog.querySelector('input[name=code]')
    if (field) field.value = ''
  })

  async function checkIdentity(version) {
    if (!valid(version)) throw Error('stale')
    const {data,error} = await client.auth.getSession()
    if (error || data?.session?.user?.id!==staffId) {
      if (valid(version)) dispose()
      throw Error('stale')
    }
    if (!valid(version)) throw Error('stale')
  }
  async function command(version,name,fields={}) {
    if (!canReview) throw Error('unavailable')
    await checkIdentity(version)
    const controller = new AbortController()
    pending = controller
    const timer = setTimeout(()=>controller.abort(),12000)
    try {
      const query=name==='today'?client.rpc('gc_owner_day_v1',{}):client.rpc('gc_owner_control',{p_command:name,...fields})
      const {data,error} = await query.abortSignal(controller.signal)
      await checkIdentity(version)
      if (error || !data?.state) throw Error(error?.message || 'unavailable')
      return data
    } finally {
      clearTimeout(timer)
      if (pending===controller) pending = null
    }
  }
  function renderEntry() {
    if (!alive() || suspended) return
    locale(anchor)
    const personal = ['active','verify','accept','recovery'].includes(authority)
    const label = authority==='active' ? 'review' : authority
    anchor.hidden = false
    anchor.innerHTML = `<div class="ga-callout">
      <div><h3>${t('staff')}</h3><p>${t(canReview?'policy':'adminPolicy')}</p></div>
      <button class="ga-btn" type="button" id="openStaffManager">${t('directory')}</button>
    </div>${personal ? `<div class="ga-callout ga-personal" id="gcOwnerAccess">
      <div><h3>${t('owner')}</h3><p>${t(authority==='recovery'?'recovery':'ownerInfo')}</p></div>
      ${authority==='recovery'?'':action('open-review',label,'ga-primary')}</div>` : ''}
      ${authority==='error' ? `<div class="ga-callout"><p role="status">${t('failed')}</p>${action('retry','retry')}</div>` : ''}`
    anchor.querySelector('#openStaffManager').onclick = () => showDirectory()
    const access = anchor.querySelector('[data-ga=open-review]')
    if (access) access.onclick = () => startReview()
    const retry = anchor.querySelector('[data-ga=retry]')
    if (retry) retry.onclick = () => probe()
  }
  async function probe() {
    resetReview()
    if (!canReview) return renderEntry()
    const version = revision
    try {
      const result = await command(version,'status')
      if (!valid(version)) return
      authority = result.state
    } catch {
      if (!valid(version)) return
      authority = 'error'
    }
    renderEntry()
  }

  function screen(view,title,content,footer='') {
    if (!alive()) return
    if (!dialog) {
      returnTo = document.activeElement
      dialog = document.createElement('dialog')
      dialog.className = 'gc-access'
      dialog.id = 'gcAccessDialog'
      dialog.setAttribute('data-private','')
      dialog.setAttribute('aria-labelledby','gcAccessTitle')
      dialog.oncancel = event => { event.preventDefault(); dismiss() }
      document.body.appendChild(dialog)
      locale(dialog)
    }
    dialog.setAttribute('aria-busy','false')
    dialog.dataset.view = view
    dialog.innerHTML = `<div class="ga-layout">
      <header><h2 id="gcAccessTitle" tabindex="-1">${t(title)}</h2>
        <button class="ga-btn ga-close" type="button" data-ga="close" aria-label="${t('close')}">×</button></header>
      <div class="ga-body">${content}<p class="ga-alert" role="alert" hidden></p></div>
      ${footer ? `<footer>${footer}</footer>` : ''}</div>`
    dialog.querySelector('[data-ga=close]').onclick = dismiss
    if (!dialog.open) dialog.showModal()
    dialog.querySelector('h2').focus({preventScroll:true})
  }
  function note(key) {
    const el = dialog.querySelector('.ga-alert')
    el.hidden = !key
    el.textContent = key ? t(key) : ''
    if (key) el.scrollIntoView({block:'nearest'})
  }
  function on(id,fn) { dialog.querySelector(`[data-ga="${id}"]`).onclick = fn }
  function loading(title) { screen('loading',title,`<p role="status">${t('loading')}</p>`) }
  function submit(formId,key) {
    return `<button type="submit" form="${formId}" class="ga-btn ga-primary">${t(key)}</button>`
  }
  function lock(state) {
    busy = state
    if (!dialog) return
    dialog.setAttribute('aria-busy',String(state))
    dialog.querySelectorAll('button:not(.ga-close), input, select, textarea').forEach(el=>{el.disabled=state})
  }
  function problem(key,retry) {
    resetReview()
    screen('problem','staff',`<p role="alert">${t(key)}</p>`,action('refresh','refresh'))
    on('refresh',retry)
  }
  async function showDirectory(message='',email='') {
    if (!alive()) return
    resetReview()
    const version = revision
    const confirmed = message==='created' || message==='invited'
    const missing = confirmed ? 'savedRefresh' : ['incomplete','inviteUnknown'].includes(message) ? message : 'staffUnknown'
    const retry = () => showDirectory(message,email)
    loading('directory')
    try {
      await checkIdentity(version)
      const data = await account('staff')
      await checkIdentity(version)
      if (!Array.isArray(data.items)) throw Error('directory')
      // A manager may have been reassigned since Settings was opened.
      const me = data.items.find(p=>p.id===staffId)
      if (data.scope==='self' || me?.role!==managerRole || me.is_active!==true || me.active===false) {
        return problem('staffSession',()=>showDirectory())
      }
      directory = data.items
      if (email && !directory.some(p=>loginEmail(p.email)===email)) {
        return problem(missing,retry)
      }
      directoryView(email && !confirmed ? 'found' : message,email)
    } catch {
      if (valid(version)) problem(email?missing:'failed',retry)
    }
  }
  function staffRow(person,controls,showEmail=false) {
    const label = person.full_name || person.name
    const shortId = String(person.id || '').slice(-8)
    const active = (person.is_active ?? person.active)===true && person.active!==false
    return `<article class="ga-row"><div class="ga-summary">
      <div><strong>${bdi(label || person.id)}</strong>
        ${label && shortId ? `<small class="ga-id"><bdi dir="ltr">#${esc(shortId)}</bdi></small>` : ''}
        ${showEmail && person.email ? `<p>${bdi(person.email)}</p>` : ''}
        <p>${t(person.role)} · ${t(person.branch || 'all')}</p></div>
      <span class="ga-status${active?'':' ga-off'}">${t(active?'active':'inactive')}</span></div>
      <div class="ga-actions">${controls}</div></article>`
  }
  function directoryView(message='',email='') {
    screen('directory','directory',`${message?`<p class="ga-good" role="status">${t(message)}</p>`:''}
      <input id="staffQ" type="search" aria-label="${t('search')}" placeholder="${t('search')}" autocomplete="off">
      <div id="staffRows" class="ga-rows"></div>`,
      `<button class="ga-btn ga-primary" type="button" id="newStaffBtn">${t('newStaff')}</button>`)
    const search = dialog.querySelector('#staffQ')
    search.value = email
    const list = dialog.querySelector('#staffRows')
    const draw = () => {
      const q = search.value.trim().toLowerCase()
      list.innerHTML = directory.map((person,i)=>{
        if (q && (q===email ? loginEmail(person.email)!==email :
          ![person.full_name,person.email,person.role,person.branch,t(person.role),t(person.branch)].join(' ').toLowerCase().includes(q))) return ''
        const allowed = person.id!==staffId && roles.includes(person.role)
        return staffRow(person, allowed ? action('edit-'+i,'edit') : `<small>${t('protected')}</small>`,true)
      }).join('') || `<p>${t('empty')}</p>`
    }
    search.oninput = draw
    list.onclick = e => {
      const id = e.target.closest('button')?.dataset.ga
      if (id?.startsWith('edit-')) staffForm(directory[Number(id.slice(5))])
    }
    draw()
    dialog.querySelector('#newStaffBtn').onclick = () => staffForm(null)
  }
  function staffForm(person) {
    const editing = Boolean(person)
    if (editing && (person.id===staffId || !roles.includes(person.role))) return
    const version = revision
    const formId = editing ? 'editStaff' : 'staffForm'
    screen('staff-form',editing?'edit':'newStaff',`<form id="${formId}" class="ga-form" autocomplete="off">
      <label>${t('fullName')}<input name="full_name" dir="auto" maxlength="160" required value="${esc(person?.full_name)}"></label>
      ${editing?'':`<label>${t('email')}<input type="email" dir="ltr" name="email" maxlength="254"
          autocapitalize="none" spellcheck="false" aria-describedby="gcStaffEmailHint" required></label>
        <div class="ga-email-issue" hidden><p class="ga-warn" role="alert" id="gcStaffEmailHint"></p>
          ${action('existing','viewStaff')}</div>`}
      <div class="ga-pair">
        <label>${t('role')}<select name="role">${options(roles,person?.role)}</select></label>
        <label>${t('branch')}<select name="branch">${options(branches,person?.branch || 'all')}</select></label>
      </div>
      ${editing ? `<label>${t('status')}<select name="is_active">${options(['active','inactive'],person.is_active && person.active!==false?'active':'inactive')}</select></label>` :
      `<label>${t('method')}<select name="send_invite">${options(['immediate','invite'],'immediate')}</select></label>
       <div class="ga-email-issue" data-invite-issue hidden>
         <p role="alert">${t('inviteBlocked')}</p>${action('use-password','choosePassword')}</div>
       <label>${t('password')}<input type="password" name="password" autocomplete="new-password" minlength="12" required></label>`}
      </form>`,action('cancel','cancel')+submit(formId,editing?'save':'newStaff'))
    on('cancel',()=>directoryView())
    const form = dialog.querySelector('form')
    const pass = form.elements.password
    const email = form.elements.email
    const inviteIssue = form.querySelector('[data-invite-issue]')
    const duplicate = () => directory.some(p=>p.email && loginEmail(p.email)===loginEmail(email.value))
    const submitButton = dialog.querySelector('button[type=submit]')
    function emailIssue(key) {
      const panel = form.querySelector('#gcStaffEmailHint').parentElement
      panel.hidden = !key
      panel.querySelector('p').textContent = key ? t(key) : ''
      panel.querySelector('button').hidden = key!=='existing'
      email.setAttribute('aria-invalid',String(!!key))
      submitButton.disabled = !!key
    }
    if (!editing) {
      on('existing',()=>showDirectory('found',loginEmail(email.value)))
      email.oninput = () => {
        note('')
        inviteIssue.hidden = true
        emailIssue(duplicate() ? 'existing' : '')
      }
      form.elements.send_invite.onchange = () => {
        const invite = form.elements.send_invite.value==='invite'
        pass.value = ''
        pass.disabled = pass.parentElement.hidden = invite
        if (!inviteIssue.hidden) {
          inviteIssue.hidden = true
          submitButton.disabled = duplicate()
        }
        note('')
      }
      on('use-password',()=>{
        if (busy || !valid(version) || inviteIssue.hidden) return
        form.elements.send_invite.value='immediate'
        form.elements.send_invite.onchange()
        pass.focus()
      })
    }
    form.onsubmit = async e => {
      e.preventDefault()
      if (busy || !valid(version) || !form.isConnected || submitButton.disabled) return
      if (!editing && duplicate()) return emailIssue('existing')
      const data = Object.fromEntries(new FormData(form))
      if (editing) {
        data.id = person.id
        data.expected_updated_at = person.updated_at
        data.is_active = data.is_active==='active'
      } else {
        data.email = loginEmail(data.email)
        data.send_invite = data.send_invite==='invite'
        if (data.send_invite) delete data.password
        pass.value = ''
      }
      note('')
      lock(true)
      try {
        await checkIdentity(version)
        const result = await account('staff',editing?'update':'create',data)
        await checkIdentity(version)
        if (editing) {
          if (result?.id!==person.id || result.role!==data.role || result.branch!==data.branch ||
              result.full_name!==data.full_name.trim() || result.is_active!==data.is_active) {
            return problem('uncertain',()=>showDirectory())
          }
          return await showDirectory('saved')
        }
        const status = data.send_invite ? 'invited' : 'created'
        const confirmed = result?.status===status && result.staff?.id && result.auth_user_id===result.staff.id &&
          loginEmail(result.staff.email)===data.email
        await showDirectory(confirmed?status:'staffUnknown',data.email)
      } catch (err) {
        if (!valid(version)) return
        if (editing) {
          const message = err.code==='staff_changed' ? 'changed' : err.status===403 ? 'editDenied'
            : err.status===401 ? 'staffSession' : err.code==='staff_fields' ? 'checkFields' : 'uncertain'
          return problem(message,()=>showDirectory())
        }
        // Only a definite rejection can leave the form open for corrections.
        // A lost response may mean Auth has already created the account.
        const issue = err.status===401 || err.status===403 ? 'staffSession'
          : err.status>=400 && err.status<500 ? createIssues.get(err.code) : null
        if (!issue) return await showDirectory(err.code==='staff_incomplete'?'incomplete':data.send_invite?'inviteUnknown':'staffUnknown',data.email)
        lock(false)
        pass.disabled = pass.parentElement.hidden = data.send_invite
        if (issue==='inviteBlocked' && data.send_invite) {
          // Switching methods is explicit. Never turn a failed send into a write.
          submitButton.disabled = true
          inviteIssue.hidden = false
          inviteIssue.querySelector('button').focus()
        } else if (['existing','otherLogin','customerEmail','invalidEmail'].includes(issue)) {
          emailIssue(issue)
          email.focus()
          email.select()
        } else {
          note(issue)
          if (issue==='weakPassword') pass.focus()
        }
      }
      finally { delete data.password }
    }
  }

  async function startReview(message='') {
    if (!canReview || !alive()) return
    resetReview()
    const version = revision
    loading('review')
    try {
      const status = await command(version,'status')
      if (!valid(version)) return
      authority = status.state
      renderEntry()
      returnTo = anchor.querySelector('[data-ga=open-review]') || anchor.querySelector('#openStaffManager')
      if (authority==='verify') return await verifyView(version,message)
      if (authority==='accept') return acceptView(version)
      if (authority!=='active') return dismiss()
      const requestedAt = performance.now()
      const result = await command(version,'overview')
      if (!valid(version)) return
      if (result.state!=='active' || !Array.isArray(result.team) || !Array.isArray(result.history) || result.team.some(person=>person.id===staffId)) throw Error('unavailable')
      const ms = Math.min(900,Number(result.remaining_seconds))*1000 - (performance.now()-requestedAt)
      if (!Number.isFinite(ms) || ms<=0) return problem('expired',()=>startReview())
      details = result
      lease = setTimeout(()=>{ if (valid(version)) problem('expired',()=>startReview()) },ms)
      showReview('team',message)
    } catch(error) {
      if (valid(version)) problem(error.message==='gc_verify_again'?'expired':'failed',()=>startReview())
    }
  }
  async function verifyView(version,message) {
    const result = await client.auth.mfa.listFactors()
    await checkIdentity(version)
    const factors = result.data?.totp?.filter(f=>f.status==='verified' && f.id)
    if (result.error || !factors?.length) return problem('recovery',()=>startReview())
    screen('verify','verify',`<p>${t(message==='expired'?'expired':'verifyInfo')}</p>
      <form id="gcAccessVerify" class="ga-form" autocomplete="off">
        ${factors.length<2 ? '' : `<label>${t('factor')}<select name="method">${factors.map((f,i)=>
          `<option value="${i}">${esc(f.friendly_name || t('factor')+' '+(i+1))}</option>`).join('')}</select></label>`}
        <label>${t('code')}<input name="code" type="text" inputmode="numeric" dir="ltr"
          autocomplete="one-time-code" maxlength="6" minlength="6" required></label>
      </form>`,submit('gcAccessVerify','verify'))
    const form = dialog.querySelector('form')
    const field = form.elements.code
    form.onsubmit = async e => {
      e.preventDefault()
      if (busy || !valid(version) || !form.isConnected) return
      const code = digits(field.value)
      field.value = ''
      if (!/^\d{6}$/.test(code)) { note('badCode'); field.focus(); return }
      const factorId = factors[Number(form.elements.method?.value || 0)]?.id
      if (!factorId) return
      lock(true)
      note('')
      try {
        await checkIdentity(version)
        const challenge = await client.auth.mfa.challenge({factorId})
        await checkIdentity(version)
        if (challenge.error || !challenge.data?.id) throw Error('challenge')
        const proof = await client.auth.mfa.verify({factorId,challengeId:challenge.data.id,code})
        await checkIdentity(version)
        if (proof.error) throw Error('proof')
        // Never infer a role from a successful MFA callback. Only a fresh
        // server check on the same subject can open the next screen.
        await startReview('badCode')
      } catch {
        if (!valid(version)) return
        lock(false)
        note('badCode')
        field.focus()
      }
    }
    if (message==='badCode') note(message)
  }
  function acceptView(version) {
    screen('accept','owner',`<p>${t('acceptInfo')}</p>`,action('cancel','cancel')+action('accept','accept','ga-primary'))
    on('cancel',dismiss)
    on('accept',()=>apply(version,'accept',{}))
  }
  const when = s => {
    const date = new Date(s)
    return Number.isFinite(+date) ? date.toLocaleString(lang()==='ckb'?'ckb-IQ':lang()==='ar'?'ar-IQ':'en-GB',
      {timeZone:'Asia/Baghdad',day:'2-digit',month:lang()==='ckb'?'2-digit':'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}) : '—'
  }
  async function showDay() {
    if (!details || !alive() || authority!=='active') return
    const version=revision
    loading('dailyOps')
    try {
      const r=await command(version,'today')
      if(!valid(version)||!details)return
      if(r.state!=='active'||!r.totals||!r.alerts||!Array.isArray(r.cash)||!Array.isArray(r.staff)||!Array.isArray(r.origin))
        throw Error('unavailable')
      const metric=(label,value)=>'<div><dt>'+t(label)+'</dt><dd><bdi dir="ltr">'+
        (value!=null&&Number.isFinite(Number(value))?Number(value).toLocaleString('en-US',{maximumFractionDigits:2}):'—')+'</bdi></dd></div>'
      const counts=v=>'<dl class="ga-metrics">'+metric('dayLabels',v.labels)+metric('dayLoaded',v.loaded)+
        metric('daySent',v.sent)+metric('dayArrived',v.received)+metric('dayDelivered',v.delivered)+metric('dayReviews',v.reviews)+'</dl>'
      const ops=r.operations,hub=ops?.erbil,local=hub?.dispatch,queue=hub?.queue
      const routes=Array.isArray(ops?.routes)&&local&&queue?
        '<section class="ga-routes"><h3>'+t('dailyRoutes')+'</h3><p>'+t('routeHelp')+'</p>'+
        '<div class="ga-rows">'+ops.routes.map(x=>
          '<article class="ga-row"><div class="ga-summary"><strong>'+esc(t(x.origin)==='—'?x.origin:t(x.origin))+'</strong>'+
          '<span>'+t('routeFlags')+' · '+bdi(String(x.flags))+'</span></div>'+
          '<dl class="ga-metrics ga-flow">'+metric('routeIn',x.received)+metric('routeOut',x.sent)+
          metric('routeHub',x.arrived)+metric('routeEnd',x.delivered)+'</dl></article>').join('')+'</div>'+
        '<h3>'+t('localDay')+'</h3><dl class="ga-metrics ga-cash">'+metric('routeHub',hub.received)+
        metric('routeEnd',hub.delivered)+'</dl><small>'+t('localUnits')+'</small>'+
        '<dl class="ga-metrics ga-legs">'+metric('localSent',local.sent)+metric('localBack',local.returned)+
        metric('localMoving',local.moving)+'</dl><small>'+t('localQueue')+'</small>'+
        '<dl class="ga-metrics ga-flow">'+metric('localReview',queue.review)+metric('localWait',queue.unsent)+
        metric('localHeld',queue.held)+metric('localNew',queue.newer)+'</dl></section>':
        (r.origin.length?'<p>'+r.origin.map(x=>t(x.origin)+' '+bdi(String(x.incoming))).join(' · ')+'</p>':'')
      const ledger=r.cash.map(x=>'<article class="ga-row"><div class="ga-summary"><strong>'+t(x.branch==='hawler'?'erbil':x.branch)+
        ' · '+bdi(x.currency)+'</strong>'+(x.stale||x.counted==null?'<span>'+t(x.stale?'dayAgain':'dayCount')+'</span>':'')+
        '</div><dl class="ga-metrics ga-cash">'+metric('dayIn',x.receipts)+metric('dayOut',x.out)+metric('dayExpected',x.expected)+
        metric('dayDiff',x.stale?null:x.difference)+'</dl></article>').join('')
      const agents=r.staff.map(x=>'<details class="ga-row"><summary>'+bdi(x.name)+' · '+t('dayActions')+' '+
        bdi(String(x.actions))+'</summary>'+counts(x)+(x.latest?'<small>'+bdi(when(x.latest))+'</small>':'')+'</details>').join('')
      screen('daily','dailyOps','<p>'+t('dailyTime')+' · '+bdi(when(r.checked_at))+'</p>'+
        '<section class="ga-day-totals">'+counts(r.totals)+'</section>'+
        routes+
        '<h3>'+t('dayOpen')+'</h3><dl class="ga-metrics ga-cash">'+metric('dayShort',r.alerts.missing??0)+metric('dayExtra',r.alerts.extra??0)+
        metric('dayDebts',r.reminders)+metric('dayUnassigned',r.unassigned)+'</dl><p>'+t('dayNotes')+'</p>'+
        '<h3>'+t('dayCash')+'</h3><div class="ga-rows">'+ledger+'</div>'+
        '<h3>'+t('dayStaff')+'</h3><div class="ga-rows ga-stats">'+agents+'</div>',
        action('team','team')+action('refresh','refresh','ga-primary'))
      on('refresh',()=>showDay())
      on('team',()=>showReview('team'))
    } catch(error) {
      if(valid(version))problem(error.message==='gc_verify_again'?'expired':'failed',()=>startReview())
    }
  }
  function showReview(tab,message='') {
    if (!details || !alive()) return
    const team = tab==='team'
    const entries = team ? details.team.map((person,i)=>{
      let buttons = ''
      if (person.role==='super_admin') {
        const key = person.active ? 'suspend' : 'resume'
        buttons = action(key+'-'+i,key,person.active?'ga-warn':'')+action('demote-'+i,'demote')
      } else if (person.role==='admin') {
        buttons = person.eligible ? action('promote-'+i,'promote') : `<small>${t('ineligible')}</small>`
      }
      return staffRow(person,buttons)
    }) : details.history.map(item=>`<article class="ga-row">
      <div class="ga-summary"><strong>${t(item.event)}</strong><time>${bdi(when(item.at))}</time></div>
      <p>${t('subject')} · ${bdi(item.subject)}</p><p>${t('actor')} · ${bdi(item.actor || t('operator'))}</p>
      <p class="ga-reason">${item.event==='accepted'?t('verified'):bdi(item.reason)}</p></article>`)
    screen('review','owner',`<div class="ga-switch">
      ${action('team','team',team?'ga-selected':'')}${action('history','history',team?'':'ga-selected')}</div>
      ${message==='saved'?`<p role="status" class="ga-good">${t('saved')}</p>`:''}
      <p>${t(team?'teamNote':'historyNote')}</p>
      <div class="ga-rows">${entries.join('') || `<p>${t('empty')}</p>`}</div>`,action('today','dailyOps','ga-primary')+action('refresh','refresh'))
    on('today',()=>showDay())
    dialog.querySelector(`[data-ga=${tab}]`).setAttribute('aria-pressed','true')
    on('team',()=>showReview('team'))
    on('history',()=>showReview('history'))
    on('refresh',()=>startReview())
    if (!team) return
    dialog.querySelector('.ga-rows').onclick = e => {
      const match = /^(promote|suspend|demote|resume)-(\d+)$/.exec(e.target.closest('button')?.dataset.ga || '')
      if (!match || !details) return
      const person = details.team[Number(match[2])]
      if (!person?.id || person.id===staffId || !person.updated_at) return
      confirmView(person,match[1])
    }
  }
  function confirmView(person,verb) {
    const version = revision
    screen('confirm',verb,`${staffRow(person,'')}
      <form id="gcAccessChange" class="ga-form" autocomplete="off">
        <label>${t('reason')}<input type="text" name="reason" dir="auto" minlength="5" maxlength="240"
          aria-describedby="gcReasonLimit" required></label>
        <small id="gcReasonLimit">${t('limit')}</small>
      </form>`,action('cancel','cancel')+submit('gcAccessChange','confirm'))
    on('cancel',()=>showReview('team'))
    const form = dialog.querySelector('form')
    form.onsubmit = e => {
      e.preventDefault()
      if (!valid(version) || !form.isConnected || busy) return
      const reason = form.elements.reason.value.trim()
      if (Array.from(reason).length<5 || /[\u0000-\u001f\u007f]/.test(reason)) return note('limit')
      void apply(version,verb,{p_target:person.id,p_expected:person.updated_at,p_reason:reason})
    }
  }
  async function apply(version,verb,fields) {
    if (busy || !valid(version)) return
    lock(true)
    try {
      const result = await command(version,verb,fields)
      if (!valid(version)) return
      if (result.state!=='active' || (verb!=='accept' && (result.event!==verb || !result.review_id))) throw Error('response')
      await startReview('saved')
    } catch(error) {
      if (!valid(version)) return
      const msg = error.message==='gc_verify_again' ? 'expired'
        : ['gc_ineligible_account','gc_access_changed','gc_invalid_target'].includes(error.message) ? 'changed' : 'uncertain'
      // Never retry a write after a lost response.
      problem(msg,()=>startReview())
    }
  }
  renderEntry()
  void probe()
  return dispose
}
