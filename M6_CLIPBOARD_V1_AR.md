# M6 — Clipboard Manager V1

## دمج مثبّت الاختبار — 2026-12-03

المراجعة طابقت الملفات العشرين وبصماتها عند base `292d2051b7e2974a226e2854f1eb74d256709db9`. لم يتطلب عيب M6 مثبت تصحيحًا سلوكيًا. يُرفع إصدار Tauri وحده إلى **3.10.1-next.1**، مع نفس Bloom Next / com.bloomcustom.next / bloom-next.exe ومجلد LOCALAPPDATA/Bloom Next. لا تغيير package/Cargo versions أو lockfiles. الاسم المتوقع `Bloom Next_3.10.1-next.1_x64-setup.exe`.

قالب NSIS المطابق لـCLI 2.11.5 يقارن DisplayVersion الكامل بواسطة SemverCompare، فيتعامل مع next.1 كإصدار أحدث من next.0؛ tuple الخاص بمورد PE الرقمي ليس معيار ترقية NSIS. لا ادعاء باجتياز الترقية الفعلية. حراسات المصدر والمدخلات وpayload وimports والتوقيع والـchecksums و7-day artifacts محفوظة، وworkflow/hooks كما هي. تفويض هذه المرحلة commit واحد وpush واحد للفرع وCI تلقائي ثم فحص ساكن فقط؛ لا تثبيت أو تشغيل على المضيف. الأدلة النهائية في logs/m6-installer-ci.

## النطاق والتصميم

لوحة مستقلة عند الطلب تستند إلى عقد Concept D V03: بحث نصي عربي/إنجليزي، اختيار بالأسهم/الماوس، Enter للنسخ والإغلاق بعد نجاح الكتابة، Shift+Enter لمعاينة اختيارية، Escape يغلق المعاينة أولًا ثم النافذة، تثبيت/إلغاء تثبيت ومرشح المثبّتات، حذف عنصر والتراجع عن آخر حذف بلا مؤقت. «مسح الجلسة» يتطلب تأكيدًا ويشمل المثبّتات والتراجع ويوقف المراقبة؛ لا undo للمسح نفسه. حالات تحميل وفارغ وعدم تطابق البحث وخطأ وإعادة محاولة واضحة. لا لصق تلقائي في تطبيق آخر.

المدخل: Settings → General → الحافظة — Clipboard. الخيار صريح **لهذه الجلسة فقط**، غير مفعّل عند كل بدء تطبيق، ولا يُضاف مفتاح إلى ملفات الإعدادات. إغلاق اللوحة يحتفظ بتاريخ الجلسة ما دامت المراقبة مفعّلة؛ إغلاق التطبيق/إعادة تشغيله يفقد السجل والمثبّتات. لا وصول حافظة أو Native listener أو WebView جديد عند startup. فتح اللوحة لا يفعّل المراقبة.

لم يُضف أي تحكم/أيقونة/اختصار للحافظة داخل Notch أو Launcher. لا حاجة لموافقة على تعديل Notch ضمن V1؛ أي إضافة مرئية مستقبلية وموقعها ومساحتها تحتاج موافقة منفصلة قبل التنفيذ. لا اختصار عام جديد. نافذة Clipboard غير modal وبعنوان Windows مستقل، قابلة للتحجيم وتظهر في Alt+Tab. لا تُغيّر بحث Launcher أو اختصاره.

## الخصوصية ودورة الحياة

- Rust memory فقط: 100 عنصر كحد أقصى، 32 KiB UTF-8 لكل نص، و1 MiB لمحتوى التاريخ، مع نسخة تراجع واحدة بحد 32 KiB. لا صور/ملفات. النص المتطابق تمامًا لا يتكرر؛ يعاد ترتيبه حديثًا مع حفظ id وحالة التثبيت. عند الامتلاء تُزال الأقدم غير المثبّتة؛ إذا منعت المثبّتات إدخال نص جديد يُرفض مع رسالة بدل تجاوز الحد.
- AddClipboardFormatListener / WM_CLIPBOARDUPDATE على worker بنافذة message-only، بعد التفعيل الصريح فقط. لا تُقرأ حافظة ما قبل التفعيل. عند انشغالها: 3 محاولات إضافية بحد 60ms بين المحاولات، مرتبطة بإشعار محدد، وليس polling دائمًا. قراءة CF_UNICODETEXT محدودة بالحجم/نهاية النص/صلاحية UTF-16.
- التعطيل والمسح والخروج يوقف التسجيل أولًا ويمحو التاريخ/undo، ثم ينهي listener وينتظر خروجه. shutdown قبل تسليم قفل Desktop الحالي؛ لا تغيير لاسم القفل أو قواعد الملكية. النص الحالي في حافظة Windows نفسها لا يُمسح.
- فقط نافذة clipboard تستطيع قراءة التاريخ أو تنفيذ إجراء بهوية عنصر موجود وgeneration فعّال؛ الإعدادات تملك الحالة/التفعيل/الفتح فقط. لا تمنح plugin clipboard أو فتح التطبيقات أو تعديل الإعدادات للحافظة. أحداث metadata موجهة للحافظة والإعدادات ولا تحمل النصوص؛ تعطيلها يمحو عرض frontend فورًا، والـrevisions تمنع ردًا قديمًا من إعادته.
- WebView incognito، CSP محلي يرفض الاتصال الخارجي، وnavigation محصور بصفحة الحافظة. لا إرسال خارجي أو ملفات تاريخ أو localStorage/IndexedDB أو سجلات محتوى. هذا سجل ذاكرة داخل Bloom، وليس ضمان مسح آمن للذاكرة أو تغيير سياسات Windows clipboard/history/pagefile.
- التحذير ظاهر: قد تدخل كلمات المرور والنصوص الحساسة أثناء التفعيل؛ لا آلية استبعاد/كشف تلقائي مزعومة. لا تُطبع أخطاء النظام التي قد تتضمن محتوى؛ الرسائل عامة وثابتة.

مراجع التنفيذ: [إشعارات Windows](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-addclipboardformatlistener)، [WM_CLIPBOARDUPDATE](https://learn.microsoft.com/en-us/windows/win32/dataxchg/wm-clipboardupdate)، وإعداد incognito في schema إصدار Tauri المحلي. أضيفت فقط ميزة Win32_System_DataExchange للاعتماد windows 0.61 الموجود، دون تغيير إصدارات أو lockfiles.

## الملفات المقصودة

معدّلة: `AGENTS.md`، `HANDOFF.md`، `src-tauri/Cargo.toml`، `src-tauri/src/main.rs`، `src-tauri/src/state.rs`، `src-tauri/tauri.conf.json`، `src/settings/GeneralTab.tsx`، `vite.config.ts`.

جديدة: هذا التقرير، `clipboard.html`، `src-tauri/capabilities/clipboard.json`، `src-tauri/src/clipboard.rs`، `src-tauri/src/clipboard_native.rs`، `src-tauri/src/clipboard_service.rs`، `src/clipboard-shell/main.tsx`، `src/clipboard-shell/model.ts`، `src/clipboard-shell/shell.css`، `src/settings/ClipboardSettings.tsx`، `scripts/clipboard.test.ts`، `scripts/m6-clipboard.test.mjs`.

Notch/Dock/Overlay وملفات Launcher/hotkey والهوية والـlockfiles وCI/hooks محفوظة. `state.rs` يضيف shutdown للحافظة قبل release الحالي فقط. بيانات/مصادر Bloom Custom لا تُعدّل. الأدلة والتجارب المؤقتة تحت logs ignored فقط؛ لا commit/push/staging أو installer/Registry/startup/system changes.

## التحقق وحدود القبول

النتيجة المحلية النهائية: **PASS** لبناء frontend وTypeScript strict (127 اختبارًا، منها 9 جديدة)، Node (88، منها 5 جديدة)، Rust (208 ناجحة و2 ignored، منها 11 جديدة)، Cargo check وClippy وتهيئة Tauri. فحص Git diff/secrets والنطاق: PASS. 27 تحقق DOM على React ببيانات وهمية: PASS. التحذيرات المتبقية موروثة؛ أُصلحت ملاحظة Clippy في الكود الجديد. الفهرس فارغ، HEAD كما بدأ؛ 8 ملفات معدلة و12 جديدة، بلا commit/push.

محاولة validation الأولى داخل sandbox فشلت فقط في 3 اختبارات Git-clone بسبب MSYS access denied؛ نجحت الاختبارات كما هي خارج القيد، ثم اجتاز helper كاملًا في مسار الأدلة النهائي. لم يُخفف أي اختبار أو guard لهذا السبب.

تفاصيل النتائج النهائية في الأدلة المحلية `logs/windows-ci/m6-final-validation` و`logs/m6-ui/dom-verification.json` و`logs/m6-preservation.json`. الاختبارات تضيف تغطية النموذج والخصوصية وحدود الذاكرة/التكرار وundo/copy والفشل والـIPC وصلاحيات النافذة، إضافةً إلى اشتراكات frontend والردود المتأخرة والإيقاف الفوري للعرض والتنقل والبحث.

اختبارات React في headless Edge بملف مستخدم معزول وTauri mocks: البحث والتفعيل/التعطيل الافتراضي وpin/unpin/filter/delete/undo/clear confirmation/cancel وkeyboard/preview/error/retry/نسخ وإغلاق. لا قراءة/كتابة لحافظة Windows. لقطة الواجهة تحتوي نصوصًا وهمية فقط. تعذّرت أداة المتصفح التفاعلية؛ استُخدم اختبار DOM headless محلي بدل الادعاء بنجاح محاولة الاتصال.

قبول Win32 clipboard notifications الحقيقي، ونسخ نصوص بين تطبيقات Windows، وفوكس/موضع/إغلاق نافذة Tauri وAlt+Tab وDPI والشاشات المتعددة: **NOT RUN**؛ يحتاج تشغيلًا منضبطًا منفصلًا. لا يعني نجاح mocks أو compilation قبولًا native أو قبول Launcher M0–M4 المتبقي. لا تشغيل نسخة منتج جديدة على المضيف ولا لمس Custom في هذه المهمة.

V2 خارج النطاق: الصور والملفات، persistence اختياري، استبعاد التطبيقات/النصوص الحساسة، shortcut مستقل، وتكامل Notch مرئي. لا شيء من ذلك مفعّل أو مضمون في V1.

**M6 CLIPBOARD V1 READY FOR REVIEW** — جاهزية لمراجعة الكود واختبار قبول native لاحق، لا إعلان اجتياز اختبار حافظة Windows الفعلي.
