# BLOOM NEXT — M4: SAFE APPLICATION LAUNCH

2026-11-30 — **M4 CODE COMPLETE** على مستوى الكود والاختبارات المعزولة. **Windows runtime validation: PENDING**. لم يُشغّل Next أو أي تطبيق فعلي للاختبار، ولم يبدأ M5 أو Clipboard.

## المعمارية وإعادة الاستخدام

نُقلت فروع `launch_path` القديمة إلى عملية مشتركة قابلة للاختبار في `app_launch.rs`. الـDock وLauncher يستخدمان العملية نفسها. `open_app(AppHandle, String)` و`launch_new_instance(String, Option<String>)` يظلان async بخرج `()` وبسلوك fire-and-forget السابق؛ مسارا Start وBloom Settings والتعامل القديم مع running-window/PWA لا يتغيران في هذين الأمرين.

ترتيب حل الهدف محفوظ: LNK كما هو؛ AUMID عبر AppsFolder؛ EXE المعبأ عبر lookup السابق؛ GUID known folder؛ ثم إعادة توطين Squirrel القديمة. لا نفك LNK لبناء arguments جديدة، فتظل هوية PWA وprofile ومعاملات الاختصار لدى Windows. تطبيع بادئة AppsFolder أصبح غير حساس لحالة الأحرف. أضيفت موازنة COM عبر RAII، بما فيها lookup قديم كان يُهيّئ COM دون تحرير الحيازة. لم يُنشأ محرك تشغيل ثانٍ أو يُفعّل `launcher.rs` التجريبي.

طلب Launcher يصل إلى أمر واحد جديد: `launcher_launch_selected`. لا يُستعمل `focus_window` للبحث بالاسم أو executable؛ أمر الـDock يستطيع تصغير نافذة موجودة، ومطابقة browser-host لا تثبت هوية PWA. يقدم M4 طلب Shell الصحيح ويترك للتطبيق/Windows قرار استخدام instance موجودة. تفعيل HWND موثّق الهوية يمكن تقييمه مستقبلًا، دون تخمين في هذه المرحلة.

## الهوية والأمان

شكل `request` الوحيد:

```json
{"generation":7,"requestId":1,"id":"app-0000000000000001"}
```

- نافذة الاستدعاء تؤخذ من Tauri نفسه، وتُرفض نافذة غير `launcher`. يلزم generation حالي ومرحلة Open. لا تقبل البوابة إعدادًا لتغيير taskbar أو AppBar أو نافذة أخرى.
- parser صارم يرفض الحقول الزائدة داخل `request`، والأرقام الصفرية/غير الصحيحة وخارج حد JS الآمن، والمعرفات ذات الشكل المخالف. الأخطاء ترجع `code/message/os_code` دون مسارات خاصة.
- يُحل المعرف من نفس cache ومعرّفات M3، ثم يُعاد التحقق من وجوده وهوية مساره قبل نقطة الإرسال النهائية. الاسم المعروض أو رقم الصف أو executable المشترك ليس مرجعًا للتشغيل. المعرف السليم غير الموجود/المزال يعيد `unavailable`.
- تُقبل أشكال أهداف التطبيقات المدعومة فقط: EXE/LNK بمسار مطلق تقليدي أو UNC/known folder، ومعرفات AppsFolder المسموحة. المحارف المتحكمة والاقتباس وصيغ الأوامر/الروابط والملفات العامة ومسارات الأجهزة مرفوضة. المعرفات التطبيقية المجردة تتحول صراحةً إلى `shell:AppsFolder\...` حتى لا تُفسر كملف نسبي بنفس الاسم في working directory.
- الواجهة ترسل id فقط؛ نص البحث والاسم والمسارات وarguments لا تدخل طلب التشغيل. لا eval أو command interpreter أو صلاحية تنفيذ مسار حر عبر Launcher.
- `launcher_ipc.rs` يضيف اسم الأمر المحدد فقط إلى allowlist السابقة. `open_app` و`launch_new_instance` وكتابة الإعدادات وأوامر Clipboard/Shelf/الأجهزة تظل محجوبة عن Launcher. كل capabilities بقيت كما هي: `launcher.json` يسمح listen/unlisten فقط، والملفات الأخرى لا تطابق نافذة launcher. لا shell/opener plugin أو filesystem permission جديدة. سلوك dispatcher للنوافذ القديمة محفوظ.

الكتالوج هو سلطة اختيار الهدف؛ هذا ليس تحقق توقيع أو ضمانًا بأن ملف برنامج مثبت لم يتغير على القرص. لا يُعاد تصميم الصلاحيات القديمة لبقية النوافذ في M4. ضرورة فحص أوامر Rust إلى جانب plugin ACL موضحة في [توثيق Tauri للقدرات](https://v2.tauri.app/security/capabilities/).

## التنفيذ والإغلاق والتركيز

1. الواجهة تتحقق أن هناك نتيجة فعلية محددة؛ Enter أثناء IME/229 أو key repeat يُهمل. حارس composition-ending مدته 100ms، وحارس التكرار 400ms، يعملان بمقارنة timestamps عند الإدخال دون timers أو polling. double-click لا يرسل تشغيلين.
2. تظهر pending قصيرة، ويظل التركيز في input مع جعله read-only أثناء الطلب. البحث/الاختيار والتحديث لا يُغيّرها المستخدم خلال pending. الطلب يحمل requestId متزايدًا داخل جلسة النافذة.
3. Rust يحجز الطلب ببوابة Preparing ثم Committed ثم Accepted أو فشل. يمنع حجزًا ثانيًا وتكرار requestId وإعادة التشغيل بعد قبول سابق داخل الجلسة. يوجد أيضًا `WorkerSlot` ذري بملكية RAII، مشترك عبر أجيال النافذة؛ عمل M4 المتزامن محدود بعامل واحد حتى لو أغلق المستخدم Launcher وأعاده. الفشل أو unwind يحرر الحجز؛ لا صف متنامٍ لعمّال التشغيل.
4. تجهيز الهدف وCOM يحدث على blocking worker. فحص الإلغاء النهائي والتحقق من الكتالوج يأتيان بعد التجهيز، مباشرة قبل استدعاء OS. لا يُمسك قفل model عبر ShellExecute. الإغلاق قبل الالتزام يمنع الإرسال؛ بعد الالتزام لا يمكن إلغاء عملية Windows بأمان، ولا يُستعاد التركيز السابق فوق الهدف.
5. الفشل المؤكد يبقي Launcher مفتوحًا، مع الاستعلام والاختيار السابقين إذا بقي العنصر متاحًا. يمكن إعادة المحاولة صراحةً. زر Retry مربوط بهوية الطلب الفاشل؛ إذا أزال تحديث الكتالوج العنصر واختار صفًا بديلًا، لا يتحول الزر إلى تشغيل البديل. اختيار جديد صريح بالماوس/Enter يظل ممكنًا.
6. القبول من OS يغلق Launcher من backend، بحدث مؤهل بالـgeneration/requestId ودون previous-focus restoration. لا تعتمد عملية الإغلاق على وصول Promise للواجهة؛ قد تدمر النافذة قبل أن ترى الرد.
7. فشل اتصال IPC أو نتيجة worker غير مؤكدة لا يفتح إعادة المحاولة في الجلسة نفسها. تظهر رسالة لإعادة فتح البحث؛ لا نصنّف ذلك كفشل OS مؤكد ثم نرسل طلبًا آخر تلقائيًا.
8. Escape دون التزام تشغيل يحافظ على عقد M2 لاستعادة السياق المشروطة. Blur/اختيار المستخدم نافذة أخرى لا يعيدان Launcher أو يسرقان التركيز. الفشل بعد انتقال المستخدم خارج النافذة لا يعيد فتحها قسرًا. الردود القديمة لا تغير جلسة أحدث، والإغلاق يُبطل callbacks الواجهة المتأخرة.

نجاح `ShellExecuteW` هنا يعني قبول طلب Shell، ولا نعلن اكتمال ظهور واجهة التطبيق. قيمة الإرجاع أكبر من 32 نجاح للطلب، و2/3 تصنف كهدف غير متاح و5 كرفض وصول، والباقي فشل OS. التفاصيل في [توثيق ShellExecuteW](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-shellexecutew). لا retry عدوانيًا للتركيز؛ تظل [قيود Windows على foreground activation](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setforegroundwindow) قائمة.

## ملفات M4 فقط

المجلد: `E:\Mine\Work\Projects\Custom Island\bloom-next`.

| الملفات | السبب |
| --- | --- |
| `src-tauri/src/app_launch.rs` — جديد | المحرك المشترك، نتائج Shell، native/test boundary وCOM RAII واختباراته |
| `src-tauri/src/launcher_launch.rs` — جديد | عقد الطلب، التحقق، البوابة، العامل المحدود، أمر M4 واختباراته |
| `src-tauri/src/commands.rs` | wrapper الـDock للمحرك المشترك، موازنة COM، واختبار بقاء توقيعي الـAPI |
| `src-tauri/src/launcher_catalog.rs` | حل id داخليًا من الكتالوج الحالي واختبار الأسماء المكررة/PWA/AUMID والإزالة |
| `src-tauri/src/launcher_lifecycle.rs`, `launcher_lifecycle_tests.rs`, `launcher_window.rs` | حجز/التزام الطلب، اكتماله حسب الجلسة، سياسة التركيز وقياس الإغلاق |
| `src-tauri/src/launcher_ipc.rs`, `main.rs` | سماح محدود وتسجيل الأمر/الوحدات |
| `src/launcher-shell/launch.ts` — جديد | controller التنفيذ/IME/pending/retry/uncertain والإلغاء |
| `src/launcher-shell/main.tsx`, `shell.css` | توصيل Enter/click ومؤشرات الحالة وزر Retry داخل الواجهة القائمة |
| `scripts/launcherLaunch.test.ts` — جديد | اختبارات الواجهة والمزامنة وحدود native المموهة وتكامل حالة بحث M3 |
| `src/settings/HotkeySettings.tsx` | تحديث الوصف فقط؛ عناصر Settings وإعدادات الاختصار لم تتغير |
| `AGENTS.md`, `HANDOFF.md`, `SETTINGS.md`, `M4_LAUNCH_AR.md` — الأخير جديد | الحالة الحالية، العقود والنتائج وQA |

الإجمالي: **13 ملفًا سابقًا عُدل و5 ملفات جديدة**. تغييرات Git الكلية تشمل أيضًا عمل M0–M3 السابق غير الملتزم به.

## الاختبارات والنتائج الفعلية

أضاف M4 **31 اختبارًا**: 13 TypeScript و18 Rust. تستخدم اختبارات التشغيل fake Shell/IPC؛ native launch adapter وpackage-launch lookup غير مبنيين داخل unit tests. الاختبار الذي يستدعي `checked` مباشرة في test build يثبت رفضه حتى دون استدعاء callback الإرسال.

تغطي الحالات: قبول طلب وهمي وأخطاء OS، EXE/LNK/AUMID/Store/PWA، حفظ ترتيب الحل وLNK، الاسم المكرر والإزالة، caller غير مصرح وطلب معدل، منع التكرار/retry، IME وغياب الاختيار، إغلاق قبل/بعد الالتزام، ردود جلسة قديمة، التركيز بعد النجاح/الفشل، حجز العامل وتنظيف unwind، النتيجة غير المؤكدة، وبقاء توقيعي Dock. اختبار تكامل يستخدم controller كتالوج M3 نفسه ويؤكد بقاء الاستعلام العربي والاختيار بعد فشل التشغيل.

| التحقق | النتيجة |
| --- | --- |
| `./next.ps1 Check` | نجح: frontend build/typecheck، 116 TypeScript، 53 Node، offline locked Cargo check/test/clippy. الجولة الكاملة سجلت 196 Rust/2 ignored قبل إضافة اختبار slot النهائي |
| TypeScript النهائي | **116 ناجحًا، 0 فشل** إجمالًا؛ أُعيدت الـ13 الخاصة بـM4 بعد تقوية اختبارات زر Retry: 13 ناجحًا، 0 فشل |
| Node | **53 ناجحًا، 0 فشل**؛ حدود M0/M1/M2 قائمة ولم تُخفف في M4 |
| Rust النهائي بعد آخر تعديل COM/commit/slot | **197 ناجحًا، 0 فشل، 2 ignored** |
| Cargo check / clippy النهائي | نجحا locked/offline. تحذيرات المصدر الموروثة 18 للبرنامج و14 للاختبار؛ hard-link fallback البيئي يرفع الملخص إلى 19/15. لا تحذيرات مصدر جديدة في M4 ولا suppressions |
| Formatting | oxfmt للملفات الخمسة المعنية وrustfmt المعني ناجحان. `cargo fmt --check` الكامل يرجع 1 بسبب `bluetooth.rs:454` الموروث فقط؛ لم يُعدل |
| Diff / preservation | `git diff --check` ناجح، دون حذف ملفات أو تعديل غير متعلق بالمهمة. تنبيهات LF/CRLF المعتادة ليست فشل whitespace |

السجلات المحلية ignored: `logs/m4-final-check.log`, `logs/m4-rust-final.log`, `logs/m4-launch-ui-final.log`, `logs/m4-format.log`, وpreservation snapshots. TEMP/TMP للاختبارات فقط داخل `logs/m4-test-temp` لتجنب قيود sandbox على تدوير ملفات Temp؛ لا تغيير دائم للبيئة أو إعدادات المستخدم.

## الأداء والتنظيف وحدود التحقق

- لا فحص عند كل حرف، ولا polling، ولا WebView/renderer جديد عند startup. M3 scanner/search/listeners لم يتغيروا. يحل المسار المشترك بيانات التطبيق المحدد عند التشغيل؛ package/Squirrel/known-folder lookup الموجود قد يجري I/O لهذا الطلب، ولا يتحول إلى ماسح خلفية مستقل.
- القياس المجهز: `selectionToIpcMs` من إجراء controller إلى استدعاء IPC، `ipcToReplyMs`, `failureHandlingMs`؛ `ipc_elapsed_us` و`os_request_us` في تشخيصات backend؛ و`accepted_to_destroyed_us` بجوار teardown القياسي. لا استعلامات أو أسماء أو مسارات في تشخيصات M4 الجديدة.
- لا نتائج مختلقة لزمن فتح OS أو الإغلاق أو RAM/CPU. أغلب القياسات الأصلية ستحتاج VM ونسخة فعلية. رد القبول قد لا يصل قبل تدمير WebView، لذلك قياس backend أساسي عند النجاح. قياس `accepted_to_destroyed_us` اختياري وقد يغيب إذا سبق blur أو الإغلاق تسجيل القبول في model.
- Shell/COM/DDE قد ينتظران خارج سيطرتنا. لا timeout يُقدّم على أنه إلغاء مؤكد بعد الالتزام. يبقى عامل M4 واحد حتى يرجع الطلب، وقد يرد Busy في جلسة تالية أثناء الانتظار. لا نثبت زمنًا أعلى للتنظيف دون قياس Windows. قبول Windows لا يضمن بدء UI أو انتقال foreground.
- تحقق هوية الملف بعد الاستدعاء النهائي، السباق مع uninstall/update، صلاحيات/elevation، حوارات أخطاء Shell، كل ملفات الأيقونات/البرامج الحقيقية، وfocus الكامل ليست مثبتة بالـmocks. مسارات namespace/device غير المدعومة تُرفض بدل محاولة تشغيل عامة.

## حماية المراحل السابقة وGit

- بداية M4: الفرع `next` وHEAD `a5b91417630394af6b4c44a51581a0c6114a9501`، مع التغييرات السابقة. بقي الفرع وHEAD دون تغيير، ولا staging أو commit/push/merge/reset/clean/stash.
- snapshot يقارن 427 ملفًا سابقًا في Next و300 في Bloom Custom. ملفات Custom محفوظة byte-for-byte ودون إضافات أو حذف. لا hash gates دائمة أضيفت؛ الأدلة المحلية في logs فقط.
- `runtime_identity.rs`, `state.rs`, hotkey policy/service/tests، إعدادات الهوية/النسخة والتوزيع، capabilities، `launcher_native.rs`، scanner/search/controller M3، ملفات Notch/Dock/Overlay وتفاعلات Win+1–9/taskbar/AppBar، UX Lab والتقارير التاريخية محفوظة مقارنة ببداية M4. تعديل `commands.rs` محدود بالمحرك المشترك/COM واختبار التوقيع؛ لا تعديل مسارات focus أو taskbar.
- الاختصار يظل disabled افتراضيًا. لم يحدث تشغيل Next أو تسجيل hotkey أو تشغيل تطبيق فعلي/مسح برامج للاختبار، تغيير Registry/ملفات إعدادات المستخدم/autostart، dependency install أو lockfile/version/identity change أو installer/release. لا تعديل لـBloom Custom أو outputs/history.
- اختبارات M0–M3 السابقة كلها ما زالت ضمن الفحوص الناجحة. الحالتان ignored تحتاجان WebView2/tray فعليين، ولم تُشغلا. نجاحها المعزول لا يثبت native runtime readiness.

## QA Windows المطلوبة — بيئة معزولة فقط

1. تفعيل اختصار Next داخل VM، فتح برنامج EXE، LNK بمعاملات/profile، Store/AUMID وPWA متشابهة الاسم. التأكد من أن الاسم المكرر والمتصفح الأساسي لا يوجهان الطلب لهدف آخر، وأن uninstall/تحديث Squirrel يعيدان نتيجة صحيحة.
2. OS access denied، عنصر مفقود، فشل Shell، Shell error dialog، ونجاح إرسال دون UI فعلية. التحقق من دقة الرسالة وquery/selection وRetry وعدم إعادة التشغيل الآلية عند فقد الرد.
3. rapid Enter/double-click، IME عربي/إنجليزي وتغيير layout، وEscape/blur/hotkey/reopen أثناء تجهيز/إرسال الطلب. تأكيد عامل M4 واحد، عدم إرسال بعد إلغاء ما قبل الالتزام، وعدم تأثير completion قديم على جلسة جديدة.
4. التأكد فعليًا من رفض أوامر IPC القديمة وcaller غير مصرح وrequest معدّل؛ وبقاء نقرات Dock/Win+1–9 وStart/Settings وتفاعل Notch/Overlay كما كانت.
5. شاشات متعددة وDPI/fullscreen/elevated windows وforeground restrictions. لا استعادة للتطبيق السابق فوق الهدف بعد النجاح، ولا سرقة تركيز بعد outside click. إعادة QA M0 للملكية/restart/crash/taskbar/AppBar وM1 للـhotkey.
6. قياس action-to-IPC/OS acceptance/الإغلاق والفشل، idle CPU/private memory وعودة موارد النافذة بعد دورات كثيرة، بما فيها عملية Shell بطيئة. قبول المنتج Native يحتاج النتائج الفعلية، لا benchmark البحث السابق أو نتائج mocks.

**التوصية: M4 CODE COMPLETE؛ إيقاف العمل هنا إلى حين اعتماد المرحلة التالية صراحةً.**
