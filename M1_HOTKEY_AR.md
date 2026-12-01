# Bloom Next — M1 Global Hotkey Service

30 نوفمبر 2026 — **M1 CODE COMPLETE؛ اختبار Windows الفعلي ما زال مؤجلًا.**

## النطاق

خدمة اختصار عام مستقلة عن ملفات Launcher التجريبية، مع إعدادات صغيرة داخل General الحالية. لا نافذة Launcher ولا بحث ولا Clipboard ولا فتح Notch أو تطبيقات، ولا أي تغيير لسلوك Dock أو Taskbar أو AppBars. لم يُشغّل Next على سطح مكتب المستخدم.

## السلوك ودورة الحياة

- إعدادان وفق مخطط Bloom: `bloom-launcher-enabled` بقيمة نصية افتراضية `"false"`، و`bloom-launcher-shortcut` افتراضيًا `"Ctrl+Shift+Space"`. الإعدادات الغائبة لا تؤدي لتسجيل أو كتابة defaults. التفعيل المحفوظ صراحةً يُحترم عند تشغيل التطبيق مستقبلًا.
- عامل Windows واحد يبدأ بعد بوابة M0 واكتمال إعداد التطبيق. ينشئ message queue وينتظر رسائل Windows وwake event غير مسمّى عبر MsgWaitForMultipleObjects. لا polling ولا keyboard hook جديد.
- RegisterHotKey وWM_HOTKEY وUnregisterHotKey جميعها على العامل نفسه. MOD_NOREPEAT يُستخدم على Windows المدعوم. التغيير المتكرر لا ينشئ تسجيلات متطابقة؛ لكل تسجيل id جديد لا يُعاد استخدامه، وتُفحص modifiers/key أيضًا قبل قبول الرسالة.
- طابور محدود إلى 32 طلب تعديل، مع مكان إضافي واحد للتحديث الخارجي المجمّع. التعديلات المتزامنة تُعالج تسلسليًا، لا من threads الواجهة.
- مهلة انتظار المتصل خمس ثوانٍ. الطلب المنتظر يمكن إلغاؤه ولا يُنفّذ لاحقًا؛ الطلب الذي بدأ كتابة ذرية بالفعل لا يُقدّم على أنه فشل/rollback مؤكد بسبب مهلة IPC. تعرض الواجهة pending ثم الحالة النهائية. الطلب الملغى أو المنتهي لا يرجع نجاحًا.
- التغييرات تتبع: تحقق → تسجيل الجديد → مقارنة/حفظ الزوج النصي ذريًا باستخدام قفل وأدوات إعدادات Bloom الموجودة → تحرير القديم. فشل التسجيل أو الحفظ يحتفظ بالقديم ويحرر المرشح إن أمكن.
- فشل تحرير القديم يحاول إرجاع الإعدادات وإزالة الجديد. فشل rollback أو cleanup لا يُخفى: تُعرض الإعدادات المحفوظة والتسجيل العامل منفصلين، وتُتبع التسجيلات الإضافية المتبقية، ويُطلب Restart لـNext قبل المزيد من التغييرات. إعادة كتابة rollback لا تتجاوز تعديلًا خارجيًا أحدث للزوج.
- تحديثات الملف والأحداث الخارجية تقرأ الزوج الأحدث من الكاش المشترك. التكرارات لا تعيد التسجيل أو تمسح رسالة التعارض. تعديل غير صالح يحتفظ بالاختصار السابق ويظهر خطأ؛ إزالة المفاتيح تعيد defaults المعطلة. لا إعادة كتابة تلقائية لملف المستخدم بسبب تعديل خارجي.
- إغلاق Settings ينتظر الحفظ الجاري. الحالة تحمل revision متزايدًا لمنع رد قديم من استبدال حدث أحدث. الإعداد configured لا يعني registered؛ النص المسجّل المعروض يأتي من التسجيل الفعلي المتتبع.
- Shutdown يوقف استقبال الطلبات، يوقظ العامل، ينظف على thread المالكة ثم ينتظر نهايتها قبل تسليم ملكية سطح المكتب في Restart. ExitRequested/Exit وحارس في main يغطون الخروج وفشل build وunwind. تُحجب أحداث الحالة/الإعدادات أثناء الإغلاق.

## عقد الحدث والصلاحيات

`launcher-hotkey-pressed` يصدر فقط للرسائل المطابقة للتسجيل الحالي:

```json
{"sequence": 1, "shortcut": "Ctrl+Shift+Space", "registration_id": 1}
```

sequence عدّاد خلال جلسة الخدمة؛ registration_id ليس ثابتًا عبر التغييرات. لا يوجد مستهلك تشغيل لهذا الحدث في M1. `launcher-hotkey-status` يحدّث Settings؛ الأمران `hotkey_status` و`hotkey_configure` يتحققان من نافذة Settings فقط داخل Rust. لم تُوسّع capabilities أو CSP ولم تُضف dependency.

الملف القديم launcher.rs وLauncherPanel.tsx وLauncherSettings.tsx لم تُفعّل أو تُعدّل. لم يُضف command لفتح شيء أو اصطناع ضغطة اختصار من الواجهة.

## الملفات المضافة والمعدلة في M1

- `src-tauri/src/hotkey.rs`: parser، schema، transaction engine والحالة.
- `src-tauri/src/hotkey_service.rs`: Windows adapter، العامل، queue، IPC، الأحداث والتنظيف.
- `src-tauri/src/hotkey_tests.rs`: fake registrar/store واختبارات المعاملات.
- `src-tauri/src/main.rs`: ربط الوحدة والأمرين والبدء/الخروج فقط فوق تغييرات M0 الموجودة.
- `src-tauri/src/state.rs`: تنظيف M1 قبل استدعاء release الخاص بـM0.
- `src/settings/HotkeySettings.tsx` و`HotkeySettings.css` و`hotkeyStatus.ts`: التحكم والحالة داخل هوية Settings الحالية.
- `src/settings/GeneralTab.tsx`: إدراج القسم دون تغيير عناصر General السابقة.
- `src/settings/pendingSaves.ts`: إدراج حفظ الميزة في حاجز الإغلاق الموجود.
- `scripts/hotkeyStatus.test.ts` و`pendingSaves.test.ts` و`m1-hotkey.test.mjs`: اختبارات الحالة والحفظ والحدود.
- `SETTINGS.md` و`AGENTS.md` و`HANDOFF.md` وهذا التقرير: schema والقواعد والتسليم.

## الاختبارات والنتائج

| الفحص | النتيجة الفعلية |
| --- | --- |
| TypeScript + Vite build | نجح |
| ملفات TypeScript، كل ملف في عملية مستقلة | 81 ناجحًا، صفر فشل |
| Node tooling | 49 ناجحًا، صفر فشل |
| Cargo check --locked --offline | نجح |
| Cargo test --locked --offline، آخر نسخة من الكود | 143 ناجحًا، صفر فشل، حالتان ignored |
| Cargo clippy --locked --offline --all-targets | نجح؛ 18/14 تحذيرًا موروثًا، دون تحذيرات M1 جديدة |
| تنسيق Rust المعدل وoxfmt للواجهة/الاختبارات المعدلة | نجح |
| git diff --check | نجح |

أُضيف 30 اختبار Rust: القيم الصحيحة/المرفوضة، حماية Win+1–9، البداية المعطلة، opt-in، التعارض، منع التكرار، ترتيب الاستبدال، فشل الحفظ والتعطيل، rollback وفشله، cleanup وفشله، 100 دورة تفعيل/تعطيل، الرسائل القديمة، التحديث الخارجي والمنافس، حذف المفاتيح، حدود ids، الإلغاء والمهلات، وصلاحية المستدعي. cfg(test) يمنع استدعاء Native RegisterHotKey حتى بالخطأ؛ كل معاملات التسجيل تستخدم Fake.

أُضيفت خمسة اختبارات TypeScript للحالة، واثنان لحاجز الحفظ، واثنان Node لمنع إدخال APIs خارج M1 ولترتيب التنظيف مع M0. اختبارات M0 الإحدى عشرة وحدوده الخمسة ما زالت ناجحة.

## ما لم يُختبر والقيود

- لا اختبار حقيقي لـRegisterHotKey أو WM_HOTKEY أو التعارض أو رسالة Settings على Windows. اختبارات policy والمهلات وحدود المصدر لا تثبت الـmessage pump الفعلية أو thread ownership عند التشغيل.
- حالتا Rust ignored بقيتا متروكتين: WebView2 lifecycle حقيقية واكتشاف tray على سطح مكتب حي. لم يُعد اختبار website أو UX Lab لعدم تغييرهما.
- المراقب الموروث لا ينشر تعديل JSON كامل غير قابل للتحليل حتى يُصلح؛ save لاحق يظهر parse error ولا يستبدل الملف المعطوب. هذا ليس مراقب ملفات جديدًا في M1.
- لا يمكن افتراض خلو اختصار من تعارض داخل IME أو تطبيق لمجرد نجاح RegisterHotKey. خصوصًا Ctrl+Alt/AltGr وتبديل اللغات يحتاجان QA.
- يبقى عامل خامل واحد وwake handle؛ لا كتالوج تطبيقات إضافي أو scan أو كتابة عند كل ضغطة. لم يُقَس RAM/CPU أو startup/shutdown latency.
- shutdown ينتظر انتهاء العامل. عملية filesystem بطيئة أو معلقة قد تؤخر الخروج/Restart؛ لم تُثبت مهلة نهائية لنظام الملفات. لا تحرير لملكية M0 قبل join لمجرد إخفاء تأخير.
- لا يُدّعى نجاح تنظيف OS عند فشل UnregisterHotKey؛ الخطأ والتسجيلات المتبقية يظلان ظاهرين، والتحقق من تحريرها بعد نهاية thread/process مطلوب في Windows منفصل.

## قبول Windows المؤجل

في VM أو بيئة Windows مخصصة: بداية معطلة بلا تسجيل، تفعيل وتعارض حقيقي مع برنامج آخر، rollback مع فشل حفظ، تبديل سريع أثناء ضغط الاختصار، MOD_NOREPEAT، تعطيل/إعادة تفعيل مع رسائل قديمة، العربية والإنجليزية وIME/AltGr، تطبيقات elevated/fullscreen، قفل/نوم/استئناف، Quit/Restart/kill وتحرير الاختصار، ودقة Settings أثناء فشل التسجيل والتنظيف. تثبت أيضًا استمرارية Notch/Dock وعدم تغير Taskbar/AppBars. QA الخاصة بـM0 والـwatchdog بين الهويتين ما زالت مطلوبة.

## الحماية والتسليم

تغييرات M0 السابقة محفوظة، ومصدر runtime_identity وحاجز المثبّت واختبارات M0 وتقاريرها لم تُغيّر خلال M1. مقارنة مؤقتة في logs المستثناة من Git تتحقق من الملفات المحمية ومن جميع ملفات Custom الـ300؛ لا hash gate دائمة تعوق تطويرًا مصرحًا به. Custom والـwatchdog بقيا يعملان.

لا تعديل Registry أو إعدادات مستخدم حقيقية أو Autostart أو هوية/نسخة أو lockfiles. لا تثبيت اعتماديات، ولا installer أو release، ولا commit/push/merge/reset/clean. **M1 CODE COMPLETE؛ لا M2 قبل موافقة صريحة.**

مراجع Windows: [RegisterHotKey](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey)، [UnregisterHotKey](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-unregisterhotkey).
