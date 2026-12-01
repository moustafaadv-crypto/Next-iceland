# Report A — M5 QA & Acceptance Status

> **التحديث الحالي — 2026-12-01:** ضيف Sandbox معزول أصبح متاحًا، وRelease بُني بنجاح، ثم ثُبّت VC++ الرسمي 14.52.37029.0 داخل الضيف بموافقة منفصلة. نجح اختبار M0 محدود لرفض مالك موجود. محاولة بدء الواجهة توقفت عند `Could not find the WebView2 Runtime`، مع عدم تطابق إصدار التسجيل 157 وإصدار الملف الموجود 158. watchdog وبقية Native M0–M4 والأداء ما زالت BLOCKED، ولا قبول MVP. صُدّرت الأدلة وأُغلقت الجلسة مع بقاء Custom يعمل. المرجع الحالي: [M5_VC_RUNTIME_QA_AR.md](M5_VC_RUNTIME_QA_AR.md). **النص أدناه سجل المحاولة الأولى؛ نتائجه الآلية محفوظة، ووصف bootstrap القديم تاريخي.**

2026-12-01 — **BLOCKED — ISOLATED WINDOWS QA REQUIRED**.

## الملخص التنفيذي

فحوص M0–M4 الآمنة ناجحة: build/typecheck، 116 اختبار TypeScript، 53 Node، و197 Rust مع اختبارين ignored. لا قبول Native MVP حتى الآن. **Windows Sandbox موجودة فعلًا**؛ البحث الأول عن الأدوات لم يكن كافيًا لإثبات غيابها. بعد توجيه المستخدم وإعادة البحث وُجد `C:\Windows\System32\WindowsSandbox.exe` بإصدار `10.0.26100.9949`.

جرت محاولة فتح ملف Sandbox مخصص للاختبار. ظهرت نافذة **Downloading and installing updates…** بتقدم 0 قبل ظهور سطح مكتب الضيف. أُغلقت نافذة التهيئة دون الموافقة على تثبيت أو تمكين ميزات Windows. لم يُشغّل Bloom Next أو أي تطبيق اختبار فعلي. العائق الحالي هو **جاهزية Sandbox لأول تشغيل وموافقة إكمال التنزيل/التحديث المطلوب**، وليس غياب Sandbox.

Part B مراجعة مصدر مستقلة، وليست تنفيذًا لتحسينات UX أو دليلًا على نجاحها عند التشغيل.

## البيئة والأدلة

| البند | النتيجة | حدود الدليل |
| --- | --- | --- |
| Git | VERIFIED: `next`، HEAD `a5b91417630394af6b4c44a51581a0c6114a9501` | working tree يحتوي M0–M4 السابقة؛ لم يجر commit/reset/stash |
| الأدوات | VERIFIED: Bun 1.4.0، Node 24.14.1، rustc/cargo 1.99.1 | أدوات موجودة؛ لا dependency install |
| Windows Sandbox executable/client | PASS للوجود وفتح client | وجود client ليس نجاح boot للضيف |
| ضيف Windows جاهز للاختبار | BLOCKED | شاشة download/install bootstrap؛ لم يصل لسطح مكتب الضيف |
| Hyper-V / بدائل محلية | NOT VERIFIED بالكامل | Get-VM/module غير متاحين؛ VBoxManage/vmrun غير ظاهرين في PATH أو المواقع المعتادة المفحوصة |
| معلومات الجهاز/الخدمات | BLOCKED للفحص الشامل | CIM وService Control Manager مرفوضان؛ DISM read-only يحتاج elevation وأرجع 740. لم تُرفع الصلاحيات أو تُغير الميزات |
| Codex Cloud | NOT VERIFIED كبديل Windows | أعادت الأداة Default environment configurations دون دليل على Windows guest؛ لم تُنشأ بيئة أو تُشغّل مهمة cloud |
| Native Next / Custom runtime | NOT TESTED | لم يُغلق Custom أو يُعدل تثبيته/إعداداته، ولم يُشغّل Next على المضيف |

إعداد الاختبار المجهز في `logs/m5-sandbox/Bloom-M5-QA.wsb`: شبكة وClipboard redirection وaudio/video input وprinter redirection معطلة؛ 4096MB؛ مجلد `input` للقراءة فقط ومجلد `evidence` وحده قابل للكتابة من الضيف. لا root repository أو إعدادات Custom أو مجلدات بيانات المستخدم مشتركة، ولا LogonCommand أو بدء تلقائي لـNext. هذا **ملف تهيئة لجلسة اختبار مستقبلية**، وليس تغييرًا لإعدادات المنتج.

Microsoft توضح أن ملف `.wsb` يحدد الشبكة والمجلدات والـClipboard، وأن الملفات المربوطة للكتابة تبقى على المضيف؛ لذلك حُصرت الكتابة في مجلد الأدلة. [توثيق إعداد Windows Sandbox](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file).

أدلة محلية داخل المشروع، مستثناة من Git:

- `logs/m5-environment.json`: نتيجة البحث المعاد وحدوده وحالة bootstrap.
- `logs/m5-sandbox/evidence/sandbox-bootstrap.jpg`: الشاشة الفعلية المرصودة؛ ليست screenshot لبرنامج Next أو ضيف جاهز.
- `logs/m5-check.log`: تنفيذ الفحوص كاملة.
- `logs/m5-frontend-format.log`, `m5-rust-format.log`, `m5-cargo-format.log`, `m5-diff-check.log`.
- `logs/m5-preservation-before.json` و`m5-preservation-after.json`: مقارنة حفظ الملفات لمرة واحدة، دون hash gate دائم.

## نتائج الأتمتة الحالية

| الفحص | الحالة | النتيجة |
| --- | --- | --- |
| `./next.ps1 Check` | PASS | frontend build، ملفات TS بعمليات منفصلة، Node، locked/offline Cargo check/test/clippy |
| TypeScript/Vite | PASS | `tsc && vite build`؛ لا تشغيل GUI |
| TypeScript tests | PASS | **116 pass / 0 fail** |
| Node tests | PASS | **53 pass / 0 fail** |
| Rust tests | PASS مع استثناءات صريحة | **197 pass / 0 fail / 2 ignored** |
| Cargo check | PASS | `--locked --offline` |
| Clippy | PASS مع warnings موروثة | 18/14 تحذير source سابق، ومع hard-link fallback البيئي يظهر ملخص 19 للبرنامج و15 لهدف الاختبار؛ لم تُخف تحذيرات |
| oxfmt scoped | PASS | 15 ملفًا من واجهة/اختبارات M0–M4 |
| rustfmt scoped | PASS | 17 ملف Rust مع `skip_children=true` |
| `cargo fmt --check` كامل | FAIL — موروث | تنسيق `src-tauri/src/bluetooth.rs:454` فقط؛ محفوظ ولم يُصلح تلقائيًا |
| `git diff --check` | PASS | تنبيهات تحويل LF/CRLF المعتادة ليست أخطاء whitespace |

المتجاهلان هما `settings_window::tests::settings_can_be_created_reused_destroyed_and_reopened`، الذي يحتاج WebView2 حقيقية، و`tray::tests::live_tray_discovery` الذي يقرأ سطح المكتب الحالي. لم يُشغلا على سطح المستخدم. معظم أدلة Launcher هي اختبارات policy/controller/mock؛ بعض اختبارات الموارد تستخدم Win32 بأسماء اختبار منفصلة، وهذا لا يعادل تشغيل المنتج وTaskbar/AppBars أو تسجيل hotkey حقيقي.

TEMP/TMP للاختبارات ضُبطا **لهذه العملية فقط** إلى `logs/m5-test-temp`، كما في مراحل التحقق السابقة، لتفادي قيود sandbox على عمليات تبديل ملفات Temp. لم تتغير ملفات الإعدادات الحقيقية. لم تُضف أو تُغير اختبارات لتناسب النتيجة. لم تُعد website/UX Lab builds لأن مصادرهما لم تتغير ولأن المعمل ليس مرجع سلوك Native الحالي.

## مصفوفة القبول Native

كل الصفوف التالية **BLOCKED** للتنفيذ الحالي: boot الضيف لم يكتمل. عمود الدليل الآمن يوضح ما تغطيه الاختبارات فقط، ولا يمنح PASS للتشغيل الفعلي.

| ID | السيناريو ومعيار القبول | الدليل الآمن المتاح |
| --- | --- | --- |
| M0-01 | Custom/Next بأي ترتيب وبدء متزامن: مالك Desktop واحد ورفض ثانٍ دون خدمات جزئية | معاملات mutex/handle وفشل الحيازة واختبارات حدود البدء |
| M0-02 | فشل startup وrestart/handoff: cleanup مرة واحدة وعدم تحرير ملكية الغير | mock/resource tests؛ لا عمليتين منتج فعليتين |
| M0-03 | crash/kill/watchdog/Explorer restart: taskbar/work area/AppBars ترجع سليمة | source review فقط لهذه النتائج Native |
| M1-01 | التسجيل/التعارض/enable-disable: الحالة تعكس التسجيل الحقيقي | fake registrar/transport/status |
| M1-02 | تبديل الاختصار وفشل persistence/rollback والطلبات السريعة | اختبارات transaction والصف والإلغاء |
| M1-03 | عربي/إنجليزي/IME/AltGr وMOD_NOREPEAT | parser/guards فقط؛ ليست لوحة مفاتيح فعلية |
| M1-04 | quit/restart/lock/sleep: تحرير hotkey وموارده | ترتيب shutdown مع mocks؛ تسليم OS غير مجرب |
| M2-01 | فتح/إغلاق/Escape/Alt+Tab/blur: سياق صحيح دون focus theft | lifecycle/focus model وsession tests |
| M2-02 | إعادة الاستدعاء والإغلاق أثناء الإنشاء: نافذة واحدة ولا late reopen | generation/effect tests |
| M2-03 | mixed DPI، شاشات سالبة/فصل شاشة، fullscreen/elevated apps | حساب موضع وحجم pure فقط |
| M2-04 | renderer failure وتعطل teardown: fail closed دون renderer متروك | guards/source؛ لا renderer crash فعلي |
| M3-01 | كتالوج مثبت فعليًا، أسماء عربية/إنجليزية وduplicate/PWA identities | fixtures وتطبيع/ترتيب/هوية |
| M3-02 | الأسهم، refresh، loaded/empty/error/stale، ثبات الاختيار أثناء update | controller مع IPC/listener mocks |
| M3-03 | الكتابة/إعادة الفتح لا تضاعف scans، فشل مصدر حقيقي لا يكسر Dock | scan lease متزامن وقراءة المصدر؛ لا scanner فعلي |
| M4-01 | EXE/LNK/Store/AUMID/PWA: الهدف والمعاملات والـprofile الصحيح | checked engine مع fake Shell |
| M4-02 | rapid Enter/double-click/IME/no selection: طلب OS واحد فقط | guards وGate tests |
| M4-03 | access denied/missing target/failure/retry/uncertain outcome | structured mock errors وهوية Retry |
| M4-04 | نجاح OS: close بلا previous-focus restore؛ failure usable | model/controller فقط؛ قبول Shell لا يثبت ظهور UI |
| M4-05 | طلب بطيء، close/reopen، stale completion: عامل واحد ولا أثر على جلسة جديدة | WorkerSlot RAII، unwind/generation tests |
| REG-01 | Notch/Dock/Overlay/Start/Win+1–9 وSettings كما هي | اختبارات موجودة وحفظ مصدر؛ Native regression غير مجرب |

لا يحتاج كل صف لنفس نوع البيئة: Sandbox جاهزة قد تكفي لبعض happy paths؛ monitor/DPI/hardware power/device cases واختبارات restart/watchdog/crash قد تحتاج Windows مخصصًا/VM تدعم السيناريو. لا تُعلّم تلك الصفوف PASS من مجرد نجاح بدء Sandbox أو من مقارنة إحداثيات pure.

## الأداء — NOT TESTED

لم تُجمع قياسات Native أو RAM/CPU/handles/processes ولم يُجر قياس أداء على المضيف. نحتاج **نفس Release binary** بدون installer داخل بيئة معزولة جاهزة، مع تسجيل نسخة OS/WebView2، SHA-256 وfeature flags، الشاشات/DPI وإعدادات الاختبار. حالة hotkey المعطلة تُقارن بحالة مفعلة ومغلقة، ثم مفتوحة، ثم بعد الإغلاق والدورات، بنفس البيانات والسيناريو.

| القياس | البروتوكول المقترح بعد الجاهزية | الهدف المؤقت/الوضع |
| --- | --- | --- |
| Cold open | إدخال الاختصار → `input_ready`؛ فصل إنشاء WebView عن readiness والكتالوج | budget رقمي نهائي غير معتمد؛ مهلة M2 البالغة 8s حارس فشل وليست SLO |
| Search p95 | كتالوج 5,000 عنصر مع عربي/إنجليزي؛ بحث ثم update-to-frame منفصلان | الهدف السابق **≤16ms للبحث** مبدئي؛ لا مساواة بينه وبين زمن frame/native UI |
| Memory/CPU | Private Bytes + Working Set وCPU على نوافذ زمنية ثابتة؛ شجرة Next/ملف WebView2 الخاص بها | أرقام MB/% نهائية غير معتمدة؛ لا اختراع baseline أو نسبة تحسن |
| WebView2/handles | baseline، أول فتح، بعد close و30s، ثم 10/100 دورة | لا Launcher controller/نافذة عند startup؛ لا نمو مرتبط بعدد الدورات بعد warmup؛ pooling والكاش يحتاجان تفسيرًا |
| قبول التشغيل/الفشل والإغلاق | نقاط M4 الحالية: action-to-IPC، OS acceptance، failure، teardown | لا زمن مقاس؛ `accepted_to_destroyed_us` قد يغيب عند blur سابق |

القياس القديم في M3 (`p95 1.459ms` في Bun) **تاريخي واصطناعي**، وليس قياس M5 أو Release أو WebView. لا يُستخدم لتجاوز شرط القبول. لا تُحسب عمليات WebView2 الخاصة بـCustom أو Codex ضمن Next. بعض الكاش المشترك يبقى دافئًا بعد إغلاق Launcher؛ المطلوب منحنى مستقر وموارد نافذة محررة، وليس افتراض عودة كل bytes إلى الصفر.

## العيوب والمخاطر

- **FAIL مؤكد:** drift تنسيق Bluetooth الموروث؛ ليس عطل runtime جديدًا، ولم يُصلح ضمن audit.
- **لا عطل وظيفي جديد مثبت في M0–M4 بواسطة الفحوص المنفذة.** هذه نتيجة محدودة، وليست إثبات غياب العيوب Native.
- **BLOCKED مؤكد:** بدء Sandbox توقف عند bootstrap قبل guest desktop. لم يُثبّت WebView2 أو تُفعّل ميزة Windows أو يُوافق على تثبيت متطلبات.
- مخاطر مؤجلة: hotkey conflicts/AltGr، shell ownership وwatchdog بين الهويتين، foreground restrictions/OS dialogs، شاشات فعلية، WebView2 lifetime، وShell/COM/DDE بطيء غير قابل للإلغاء بعد الالتزام. الحجز الواحد يحد التراكم ولا يثبت مهلة OS قصوى.
- عيوب المصدر/فجوات المتطلبات في البطارية ومناطق hover موثقة **في Report B**؛ ليست ادعاءً بأن UX-01…05 نُفذت أو اجتازت QA.

## الحفظ والتسليم

مصدر التطبيق والاختبارات وإعدادات المنتج لم تتغير في M5. التغييرات المقصودة: هذا التقرير، `CORE_UX_IMPROVEMENT_SPEC_V01_AR.md` وملخص حالة في `HANDOFF.md` فقط؛ logs وWSB/evidence محلية ignored. snapshot البداية يغطي 432 ملف Next و300 ملف Custom. لا حذف أو تبديل لأي عمل سابق؛ جميع ملفات Custom محفوظة دون إضافات. الفرع/HEAD دون تغيير، ولا staging/commit/push/merge/reset/clean/stash أو installer/deployment.

الخطوة اللازمة لـPart A: السماح بإكمال bootstrap/التحديث المطلوب لـWindows Sandbox، أو توفير ضيف جاهز ومعتمد، ثم التحقق من WebView2 وإعداد نسخة Release قبل تنفيذ المصفوفة. هذه الموافقة لا تعني اعتماد تحسينات UX الخمسة. **القرار الحالي: BLOCKED — ISOLATED WINDOWS QA REQUIRED**.
