# Bloom Next — M2 Independent Launcher Window

30 نوفمبر 2026 — **M2 CODE COMPLETE؛ التحقق الفعلي داخل Windows معزول ما زال مطلوبًا.**

## المعمارية

نافذة واحدة مستقلة باسم `launcher` داخل Next، بمدخل `launcher.html` وReact منفصل. نموذج Tauri مضبوط على عدم الإنشاء أو العرض أو التركيز عند بدء التطبيق. Capability تمنح اشتراك/إلغاء أحداثها فقط؛ أوامر Rust الثلاثة تتحقق من هوية النافذة ومعرّف جلسة صالح.

يُنشئها المنسق عند ضغطة M1 مصرح بها، ويجهزها مخفية وغير قابلة للتركيز. لا تظهر إلا بعد تجهيز DOM وحقل الإدخال. لا AppBar ولا تغيير Taskbar أو work area، ولا تعديل للـNotch أو Dock أو Overlay. عند الإغلاق تُخفى وتُجعل غير تفاعلية ثم تُدمّر؛ لا cache دائمة لنافذة مخفية. خروج عمليات WebView2 المشتركة واستهلاكها بعد التدمير يحتاجان القياس الفعلي.

الشِل مستوحى من Command Palette المعتمدة في D V03، بهوية Bloom والألوان الحالية وخط Windows عربي/إنجليزي، وحالة تركيز واضحة، وأبعاد مستجيبة. النص المدخل مؤقت وغير مربوط ببحث؛ Enter لا ينفذ شيئًا. الرسالة توضح أن البحث وفتح التطبيقات غير مفعّلين. لا Catalog أو نتائج وهمية أو Clipboard.

## الحالات والتزامن

| الحالة/الحدث | النتيجة |
| --- | --- |
| Closed + ضغطة صحيحة | Creating، مع جيل جديد وسياق foreground ملتقط قبل الإنشاء. |
| Creating + Created وReady | Show واحدة فقط؛ وصول Ready قبل انتهاء build مدعوم. |
| Show مع سياق صالح | Open، ثم طلب تركيز الإدخال وتسجيل جاهزيته. |
| Creating أو Open + ضغطة ثانية | Closing؛ إلغاء callbacks القديمة وتدمير المورد عند توفره. |
| Closing + طلب فتح | حفظ أحدث سياق؛ الإنشاء التالي ينتظر زوال النافذة السابقة. |
| Escape/X | إغلاق كامل ومحاولة استعادة مؤهلة. |
| Blur/Alt+Tab/تعطيل ناجح | إغلاق دون سحب التركيز للنافذة القديمة. |
| فشل الإنشاء/Renderer/مهلة الجاهزية | تنظيف ثم Failed؛ ضغطة لاحقة تعيد المحاولة. |
| فشل التدمير | Failed مع مورد متبقٍ؛ يمنع الإنشاء المكرر حتى ينجح تنظيف لاحق. |
| Shutdown أثناء أي مرحلة | رفض الفتح/التركيز اللاحق وإلغاء إعادة الفتح المنتظرة. |

منطق الحالات مستقل عن Windows. تنفيذ الموارد يتسلسل بقفل عمليات داخل مهام blocking خارج UI، مع إبقاء قفل الحالات خارج build/destroy. كل callback يحمل generation؛ استدعاءات IPC القديمة والـFocus المتأخر لا تغير جلسة أحدث. مهلة الإنشاء/إقرار جاهزية الإدخال 8 ثوانٍ، وتُلغى عند اكتمال الجاهزية أو الإغلاق. المهلة تلغي النية، ولا تستطيع قطع WebView2 build عالق قسريًا.

## تكامل M1

يبقى الافتراضي معطلًا. M1 يرسل `launcher-hotkey-pressed`، والمنسق يقبل sequence حديثة تطابق العدّاد الحقيقي لخدمة مسجلة وتعمل. الحالة تُنشر قبل الحدث حتى يمكن التحقق منها؛ أضيف إشعار status موجه لمستمع Rust لتطبيق التعطيل. لم يتغير parser أو register/persist/unregister أو rollback الخاص بـM1.

لا يوجد زر اختبار يفتح نافذة حقيقية ولا أمر JS لتزوير الاختصار. مسار الاختبار هو `Model::event(Event::Activate(...))` مع fake resource driver؛ يُختبر عبر الإنشاء/الإغلاق المتكرر والفشل. في `cfg(test)` يُستبعد adapter النوافذ/التركيز الحقيقي ويُستبدل بدوال رافضة/عديمة التأثير. حظر تسجيل الاختصارات الحقيقي في اختبارات M1 باقٍ.

## التركيز والشاشات

- HWND وPID للسياق السابق، مع إعادة فحص وجود النافذة وظهورها وعدم تصغيرها وتطابق هويتها. إذا غيّر المستخدم التطبيق أثناء الإنشاء يُلغى العرض؛ لا تجاوز لتقييد Windows للـforeground.
- محاولة SetForegroundWindow واحدة على UI thread بعد فحص الجيل والسياق مباشرة. رفضها يؤدي للتنظيف، دون retry loop أو AttachThreadInput. رفض استعادة السياق لا يفتح نافذة أخرى كبديل.
- Escape/X يحاولان العودة لتطبيق خارجي صالح فقط إذا ظل Launcher في المقدمة عند تنفيذ الاستعادة. النقر على تطبيق آخر أو Notch/Dock وAlt+Tab لا يجذبان التركيز للخلف. العودة لنوافذ Bloom الداخلية تُترك لسلوك Windows الطبيعي؛ لا إعادة فتح panel أو تعديل caret داخل تطبيق خارجي.
- حقل DOM يركز بعد إشعار النافذة وبشرط mount/جيل/document focus؛ أحداث قديمة لا تسرق التركيز. إقرار input-ready منفصل عن مجرد إنشاء النافذة، وتُنهى جلسة فشلت جاهزيتها.
- الموضع: شاشة التطبيق السابق الصالح، ثم المؤشر، ثم الرئيسية. يستخدم rcWork بإحداثيات physical pixels وDPI الشاشة، وحسابات قابلة للاختبار للأرقام السالبة والمساحات الصغيرة. العرض المقترح 520×252 logical pixels ضمن الحدود، دون تغيير إعدادات DPI للعملية أو مساحة عمل النظام.
- تغيير DPI/موضع النافذة يعيد الحساب؛ لا set-position متكرر عندما لم تتغير الهندسة. إعادة التحقق عند الاستدعاء تستوعب تغير التوصيلات، لكن فصل شاشة أثناء الفتح يحتاج QA لأن إشعارات Windows الفعلية لم تُختبر.
- Fullscreen العادي يظهر فوقه Launcher بطلب المستخدم فقط. لا تغيير لحالة اللعبة أو الدقة أو fullscreen، ولا ضمان لسلوك exclusive fullscreen أو elevated apps أو Secure Desktop. سياسات Notch/Dock الأصلية وكاشف fullscreen لم تُعدّل.

## الملفات

- جديد: `src-tauri/src/launcher_lifecycle.rs`, `launcher_lifecycle_tests.rs`, `launcher_window.rs`, `launcher_native.rs`.
- جديد: `launcher.html`, `src/launcher-shell/main.tsx`, `session.ts`, `shell.css`, `src-tauri/capabilities/launcher.json`.
- جديد: `scripts/launcherShell.test.ts`, `scripts/m2-launcher.test.mjs` وهذا التقرير.
- ربط محدود: `main.rs`, `state.rs`, `hotkey_service.rs`, `tauri.conf.json`, `vite.config.ts`؛ وتحديث وصف M2 في `HotkeySettings.tsx`.
- توثيق: `AGENTS.md`, `HANDOFF.md`, `SETTINGS.md`.

المصادر القديمة `launcher.rs` و`LauncherPanel.tsx` و`LauncherSettings.tsx` لم تُفعّل. جميع تغييرات M0/M1 الموجودة قبل المهمة محفوظة. لا تغييرات identities/versions/lockfiles/dependencies أو بيانات مستخدم أو Registry أو Autostart أو مثبّت.

## التحقق الآلي

| الفحص | النتيجة |
| --- | --- |
| TypeScript + Vite build | نجح؛ مدخل Launcher مستقل. |
| اختبارات TypeScript في ملفات مستقلة | 84 ناجحة، صفر فشل. |
| Node tooling | 53 ناجحة، صفر فشل. |
| Cargo check --locked --offline | نجح. |
| Rust كامل مع TEMP/TMP داخل logs المستثناة | 166 ناجحة، صفر فشل، حالتان ignored. |
| Clippy --locked --offline --all-targets | نجح؛ التحذيرات الموروثة وتحذير cache، دون تحذيرات مصدر M2 جديدة. |
| التنسيق الموجه وgit diff --check | نجحا. |

أُضيفت 23 حالة Rust خالصة/mock: دورة الحياة، الترتيب العكسي للجاهزية، الإغلاق أثناء الإنشاء، إعادة الفتح أثناء الإغلاق، stale callbacks، failed create/renderer/cleanup، shutdown/disable، Blur واستعادة التركيز، placement/DPI والحدود، gate الحدث وصلاحيات الجلسة، deadline، و100 دورة بموارد مزيفة دون نافذتين حيتين. ثلاثة اختبارات TypeScript للجيل والـFocus وEscape أثناء composition/repeat، وأربعة Node للقالب والـentry والصلاحيات والحدود وترتيب حدث M1.

المحاولة الكاملة الأولى: 160 Rust نجحت و6 فشلت وحالتان ignored؛ السبب المباشر PermissionDenied عند rename/rotation لملفات Temp داخل sandbox، ثم PoisonError لاختبارات تشترك في القفل. لم تُعدّل اختبارات أو كود إعدادات لإخفاء الخطأ. أعيدت المجموعة نفسها بمسار TEMP/TMP داخل المشروع فنجحت. Clippy يعرض 19 تحذيرًا للـbinary و15 للـtest target بدل 18/14 السابقة؛ الزيادة تحذير hard-link incremental cache الذي عاد إلى النسخ، وليست تحذيرًا في كود M2.

M0: اختبارات الملكية الـ11 وحدود البدء/المثبّت ناجحة. M1: اختبارات parser/transactions/rollback والمهلات/التنظيف الثلاثون ناجحة. حالتا WebView2 lifecycle الحقيقية واكتشاف tray الحية بقيتا ignored لعدم السماح باختبار سطح المكتب. لم يُعد بناء website أو اختبارات UX Lab لأن مصادرهما لم تتغير. الفحوص البنيوية لا تثبت التنفيذ الفعلي لـTauri أو message loop أو Win32 Focus.

## القياس وQA المؤجلة

أضيفت نقاط diagnostics: `launcher_create_begin`, `launcher_created`, `launcher_dom_ready`, `launcher_shown`, `launcher_input_ready`, و`launcher_destroyed` مع generation وelapsed_ms/teardown_ms. لا نص البحث أو محتوى المستخدم في السجل. زمن الإنشاء يبدأ عند بدء effect، ولا يمثل وحده الزمن الكامل من ضغط المفتاح.

داخل Windows معزول، قِس cold-create وinput-ready وteardown منفصلة، ثم Private Bytes وWorking Set وعدد renderer processes/handles/threads لشجرة Next وprofile الخاصة به: قبل أول فتح، أثناء الفتح، وبعد التدمير و30 ثانية انتظار، وبعد 100 دورة. لا تنسب عمليات WebView2 الخاصة بـCustom أو البرامج الأخرى إلى Next. **لم تُجمع قياسات فعلية ولا نتائج RAM/CPU.**

يلزم اختبار: اختصار حقيقي وتعارضه، Escape/X/Alt+Tab والنقر على Notch/Dock وتطبيق آخر أثناء الإنشاء وبعده، اختصار متكرر وإعادة فتح أثناء التدمير، تعطيل أثناء الفتح، فشل renderer/creation، Quit/Restart أثناء الإنشاء، العربية/IME، شاشات متعددة وDPI مختلط وفصل شاشة وإحداثيات سالبة، fullscreen/elevation، وغياب renderer خاص متبقٍ. اختبارات shell/watchdog الأصلية لـM0 ما زالت معلقة.

تعذر عمل join متزامن لـWebView build على UI thread دون خطر deadlock؛ عند الخروج تُلغى الحالة والـtimers/listeners وتُجعل نافذة موجودة غير تفاعلية، وتتولى Tauri/نهاية العملية الموارد المتبقية. الإغلاق العادي ينتظر زوال label حتى 5 ثوانٍ قبل السماح بإعادة الإنشاء. فشل كل محاولات hide/noninteractive/destroy يظل خطأ نظام يجب اختباره، وليس ضمانًا يمكن إثباته بالمحاكاة.

Renderer failure محلي للـLauncher يذهب للتنظيف دون ربط watcher يعيد تشغيل التطبيق كله. إذا مات Browser Process مشترك مع Notch/Dock، تبقى آلية التعافي الأصلية الخاصة بهما كما هي وقد تعيد تشغيل التطبيق؛ لا يُدّعى عزل انهيار عملية مشتركة بمجرد إضافة WebView.

## الحماية والتسليم

المقارنة المؤقتة في logs تتحقق من ملفات Custom الـ300، وملفات Notch/Dock/Overlay/media/devices، وآلية الملكية وM1 policy، ومن بقاء قوالب النوافذ الأربع الحالية وصلاحياتها كما كانت. ليست هناك hashes دائمة في CI. كل الملفات المعدلة والمضافة داخل Next، ولا commit/push/merge/reset/clean أو تثبيت اعتماديات أو تشغيل أصلي.

**M2 CODE COMPLETE؛ لا M3 قبل موافقة صريحة.**

مراجع: [Tauri WebviewWindow](https://v2.tauri.app/reference/javascript/api/namespacewebviewwindow/)، [قيود SetForegroundWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow)، [MONITORINFO وrcWork](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-monitorinfo).
