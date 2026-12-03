# M6.1 — تحسين تجربة وسلوك الحافظة

## دمج مثبّت next.2 المعتمد — 2026-12-03

طابقت المراجعة النهائية لقطة M6.1 ذات 18 ملفًا معدلًا و5 جديدة وبصماتها، بفهرس فارغ وHEAD 6e33e184f755ebcfb93bed2ca732751080d4a75f. فُوّض commit واحد وpush واحد لفرع الاختبار ثم مراقبة CI وفحص الأثر ساكنًا؛ لا تثبيت/تشغيل منتج. لا تصحيح وظيفي إضافي في مرحلة الدمج.

إصدار التوزيع أصبح **3.10.1-next.2** في tauri.conf.json كما في نهج next.1؛ تبقى نسخ npm/Cargo الداخلية الموروثة والـlockfiles دون تغيير. هذا هو مصدر إصدار Tauri وNSIS وDisplayVersion. قالب NSIS المقيد يقارن semver الكامل؛ الترقية الفعلية وحفظ الإعدادات على Windows لم تُختبرا. الهوية com.bloomcustom.next والمجلد الحالي وhooks وحراسات CI والـautostart/launch كما هي. الاسم المتوقع Bloom Next_3.10.1-next.2_x64-setup.exe. النطاق النهائي 19 ملفًا معدلًا و5 جديدة؛ قوائم المرحلة المحلية أدناه توثق اللقطة السابقة لتحديث الإصدار.

الأدلة النهائية لمرحلة الدمج في logs/m61-installer-ci؛ تظل أدلة التطوير أدناه مستقلة. إعدادات Custom الحالية مختلفة عن مرجع المهمة السابقة عند الفحص الأولي، فحُفظ مرجع الجلسة الحالية دون لمسها أو استعادتها؛ exe/pins/source ما زالت مطابقة. لا تنسب هذا الاختلاف إلى M6.1 أو تعتبره انحدارًا مثبتًا.

الفرع `ci/windows-foundation`، وHEAD بقي `6e33e184f755ebcfb93bed2ca732751080d4a75f`. كانت الشجرة والفهرس نظيفين عند بدء المهمة. النطاق تطوير محلي فقط؛ لا commit أو push أو CI أو مثبّت أو تشغيل نسخة المنتج. الإصدار ما زال `3.10.1-next.1`؛ الإصدار التجريبي التالي المقترح **`3.10.1-next.2`** عند تفويض بناء لاحق.

## التصحيحات السبعة

| المشكلة | التصحيح الفعلي | الملفات الأساسية | التحقق وحدوده |
|---|---|---|---|
| الوصول من Launcher | زر واضح للحافظة وCtrl+2 محلي؛ البحث في التطبيقات هو الافتراضي وCtrl+Shift+Space كما هو. طلب واحد يحمل generation فقط؛ Rust يرفض النافذة/الجلسة غير المصرّح بها وM4 المحجوز، ثم يستخدم إغلاق M2 بلا استعادة فوكس سابقة ويفتح/يركّز لوحة Clipboard الموجودة. تسلسل PANEL وREADY_GENERATION يمنع التكرار والإظهار المبكر. | src/launcher-shell/main.tsx وshell.css؛ clipboard_service.rs؛ launcher_window.rs؛ launcher_launch.rs؛ launcher_ipc.rs؛ main.rs | React mouse/shortcut/single-flight وRust IPC/state tests PASS. تسليم الفوكس/تكرار نافذة Tauri الحقيقي NOT TESTED. |
| الانسجام البصري | إعادة استخدام applyTheme الفعلي وbloom tokens، مع إسقاط IPC لمفاتيح الثيم الخمسة فقط. مطابقة خطوط/بحث/حدود/مسافات/أيقونات/اختيار Launcher، وقيم blur/shadow من Settings. الحركة 100ms وتحترم reduced motion. لا تغيير Notch/Dock أو إطار Windows وسلوك Alt+Tab. | src/clipboard-shell/main.tsx وshell.css وtheme.ts؛ clipboard_service.rs | فحص DOM وتصميم 400×350 و600×580، والثيم الفاتح/الداكن ولقطات بيانات وهمية. المظهر/الشفافية/DPI عبر WebView2 الحقيقي NOT TESTED. |
| Pin/Unpin | أحدث تثبيت صريح يتصدر المثبّتات ثم العناصر العادية. نفس المصدر للقائمة والبحث وPinned؛ إعادة النسخ لا تعيد ترتيب التثبيت ضمنيًا، وUnpin يعود لترتيب النسخ المحفوظ. هوية الاختيار ثابتة، وزر Pin يوقف انتشار الحدث. | clipboard.rs؛ src/clipboard-shell/model.ts وmain.tsx | اختبارات Rust/TS وترتيب أكثر من Pin، وضغط زر Pin الفعلي في React PASS. |
| Undo | إزالة زر الشريط الثابت وإضافة toast أسفل اللوحة لنحو 6 ثوانٍ، بزر HTML قابل للوصول بالـTab والتنفيذ المعتاد. لكل حذف token/deadline من Rust؛ الحذف المتكرر يستبدل آخر فرصة، ويرفض Undo القديم أو المنتهي. استعادة الموضع/التثبيت ومنع التكرار، وإلغاء timer عند unmount. | clipboard.rs؛ clipboard_service.rs؛ model.ts؛ main.tsx؛ shell.css | انتهاء المهلة/الحذف المتكرر/الاستعادة وtoast الحقيقي في React PASS. التنشيط بلوحة مفاتيح Windows الفعلية NOT TESTED. |
| الأسهم | ArrowUp/Down بما فيها repeat تغيّر العنصر حتى من أزرار الصف. scrollTop يتغير داخل قائمة النتائج بالقدر الضروري فقط. Home/End الأفقي/المعدّلات والتحرير في البحث وIME محفوظة؛ Enter نسخ وإغلاق، Shift+Enter معاينة، Escape رجوع صريح، وTab طبيعي. | model.ts وmain.tsx وshell.css | 100 عنصر، استمرار الأسهم، رؤية المختار، عدم تمرير الصفحة، IME/بحث عربي، preview/Escape PASS في DOM. لوحة المفاتيح/الفوكس الأصلي NOT TESTED. |
| فصل المسح عن الإيقاف | تأكيدان وأمران منفصلان. Clear History يمحو النصوص والمثبّتات والتراجع ويبقي حالة المراقبة والمستمع والتفضيل؛ النصوص الجديدة تستمر. Clear & Stop يمحو ويوقف/ينضم للعامل ويحفظ التوقف. لا يمس أيهما نص Windows clipboard الحالي. تأكيد قديم/ملغى لا يمحو السجل. | clipboard.rs؛ clipboard_service.rs؛ model.ts؛ main.tsx | اختبارات الحالة/المخزن Rust واختبارات React لكلا المسارين وإلغاء التأكيد واستمرار الالتقاط الوهمي PASS. المستمع Win32 الفعلي NOT TESTED. |
| تذكّر المراقبة | خيار موافقة منفصل في General. حفظ قيمتي remember/enabled فقط كـstring booleans في settings.json عبر القفل/الكتابة الذرية/cache/events الموجودة. لا استئناف إلا إذا كانتا حرفيًا true. لا تفعيل افتراضي أو من mirror؛ Manual Stop يحفظ OFF، وإلغاء التذكّر لا يوقف جلسة عاملة. طلب بدء متأخر لا يتجاوز اختيارًا يدويًا. | clipboard_preferences.rs؛ clipboard_service.rs؛ main.rs؛ ClipboardSettings.tsx؛ SETTINGS.md | اختبارات defaults/الموافقة/roundtrip بملف مؤقت عبر helpers الفعلية، وRust/React PASS. إعادة تشغيل المنتج مع/دون التفضيل NOT TESTED. |

## الخصوصية والعمر والصلاحيات

المحتوى والمثبّتات والتراجع في ذاكرة Rust للجلسة فقط، 100 عنصر / 1 MiB / 32 KiB للعنصر. لا persistence أو telemetry أو إرسال/تسجيل للمحتوى. قد تدخل كلمات المرور والنصوص الحساسة أثناء التفعيل؛ لا ادعاء بكشفها تلقائيًا. مهلة Undo تمنع الاستعادة بعد انتهائها؛ ليست ضمان مسح آمن لصفحات الذاكرة. التسجيل نفسه ما زال Windows notifications وبمحاولات busy محدودة، بلا polling جديد. لا صور/ملفات أو V2 أو رمز Notch أو global shortcut إضافي.

تقرأ نافذة Clipboard وحدها التاريخ وتنسخ بهوية عنصر؛ Settings تملك التفعيل/التفضيل وmetadata فقط. Launcher لا يقرأ/يغيّر التاريخ أو التفضيلات، ومدخله الجديد مقيّد بالنافذة والجلسة. Clipboard لا تحصل على load_settings أو save_setting أو open_app؛ إسقاط الثيم محدود مع قراءة accent القائمة. capabilities وCSP وwindow templates كما هي، ولا WebView جديد عند startup. إزالة listener والانضمام له قبل تسليم ملكية Desktop محفوظة. Alt+Tab طبيعي وغير معترض، وalwaysOnTop=false ولم يضف إغلاق عند blur. تصحيح المستخدم أن Alt+Tab يعمل في V1 محفوظ؛ لا ادعاء بمشاهدته على M6.1.

## التحقق

- TypeScript: **129 PASS في 19 suite** عبر المسارات المطلقة المعزولة؛ لا الاعتماد على تكرارات Bun عند البحث النصي داخل logs.
- Node: **90 PASS**، تتضمن اختبارات installer/source-integrity/NSIS-payload/runtime وReact الفعلي بحدود IPC وهمية، لا Clipboard المضيف.
- Rust: **217 PASS / 2 ignored**؛ Cargo check وClippy locked/offline: PASS. لا تحذيرات جديدة؛ التحذيرات الموروثة باقية دون إخفاء.
- Frontend production build / TypeScript strict: PASS. Installer CheckOnly وتهيئة Tauri واختبارا YAML/policy: PASS. لا إنشاء أو تنفيذ مثبّت محلي.
- فحص النطاق والـdiff والأسرار: PASS؛ الفهرس فارغ. النسخة النهائية اجتازت بعد تصحيح UTF-8 في نصوص اختبار أثناء التنفيذ. سجل التحقق الأول يحتفظ بفشل Clippy السابق؛ الملفات النهائية المنفصلة هي المرجع للنتيجة النهائية.
- مرجع الأدلة: `logs/m61` و`logs/windows-ci/m61`، خصوصًا frontend-final.log وnode-final.log وcargo-*-final.log وinstaller-check.log وscope-audit.json. تقارير ولقطات React تستخدم نصوصًا مصطنعة فقط.
- بصمات Custom EXE/settings/pins ومصدره، وEXE المثبت Next.1، تطابق المرجع. لم يغلق/يشغّل الوكيل أي Bloom أو يعدّل Registry/startup/EFI/VM؛ Custom source نظيف. ملفات CI والهوية والمثبّت وlockfiles وNotch/Dock/overlays/hotkey/M0/M2 lifecycle/native/M3 search/M4 execution الأصلية لم تتغير؛ التغييرات في Launcher إضافات الوجهة وحراسة عدم مزاحمة M4 فقط.

## المتبقي لاختبار Windows الأصلي

كل سيناريوهات **M6.1 native: NOT TESTED**: فتح/تركيز نافذة واحدة من Settings وLauncher وCtrl+2، Alt+Tab/Escape وDPI، الالتقاط/النسخ بين تطبيقين، Pin/Undo/Clear أثناء notifications، التوقف وإعادة التشغيل بتفضيل ON/OFF/دون موافقة، والخروج/تحرير الملكية/استعادة Taskbar وانحدارات Launcher/Notch/Dock. أي runtime/installer يحتاج تفويضًا منفصلًا؛ نجاح المكوّن الوهمي لا يثبت هذا القبول.

## نطاق Git الكامل

18 ملفات معدلة و5 جديدة، كلها غير staged. لا تغيير HEAD أو main أو remote. التفصيل مطابق لخرج Git:

```text
 M AGENTS.md
 M HANDOFF.md
 M SETTINGS.md
 M scripts/clipboard.test.ts
 M scripts/m2-launcher.test.mjs
 M scripts/m6-clipboard.test.mjs
 M src-tauri/src/clipboard.rs
 M src-tauri/src/clipboard_service.rs
 M src-tauri/src/launcher_ipc.rs
 M src-tauri/src/launcher_launch.rs
 M src-tauri/src/launcher_window.rs
 M src-tauri/src/main.rs
 M src/clipboard-shell/main.tsx
 M src/clipboard-shell/model.ts
 M src/clipboard-shell/shell.css
 M src/launcher-shell/main.tsx
 M src/launcher-shell/shell.css
 M src/settings/ClipboardSettings.tsx
?? M6_1_CLIPBOARD_REFINEMENT_AR.md
?? scripts/clipboard-ui-fixture.tsx
?? scripts/clipboard-ui.test.mjs
?? src-tauri/src/clipboard_preferences.rs
?? src/clipboard-shell/theme.ts
```

**M6.1 CLIPBOARD REFINEMENT READY FOR REVIEW**
