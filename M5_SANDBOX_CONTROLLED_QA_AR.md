# BLOOM NEXT — M5 SANDBOX CONTROLLED QA

> **تحديث لاحق — 2026-12-01:** وافق المستخدم على VC++ داخل الضيف، وتم تثبيت 14.52.37029.0 بنجاح. نجح اختبار رفض مالك موجود، ثم توقفت محاولة startup عند اكتشاف WebView2 غير المتاح للتطبيق. المرجع الحالي [M5_VC_RUNTIME_QA_AR.md](M5_VC_RUNTIME_QA_AR.md). النص أدناه سجل المحاولة السابقة قبل موافقة VC++، وليس وصف العائق الحالي.

2026-12-01 — **BLOCKED — GUEST VISUAL C++ RUNTIME REQUIRED**

## القرار

تم إنشاء ضيف Windows Sandbox معزول والتحقق من المجلدات والشبكة، وبناء نسخة Release بنجاح. محاولة تشغيل النسخة داخل الضيف توقفت عند Windows loader برسالة **VCRUNTIME140.dll was not found**، قبل بدء التطبيق. لذلك لم تُمنح أي نتيجة PASS لاختبارات المنتج M0–M4، ولم تُجمع قياسات أداء صالحة للمنتج. أُغلقت الجلسة بعد تصدير الأدلة. لا تنفيذ إضافي حتى الموافقة على المتطلب الجديد داخل الضيف.

## عميل Sandbox ومجال التحديث

- المكوّن الرسمي الموجود عند الفحص: `MicrosoftWindows.WindowsSandbox`، الإصدار `0.8.114.0`، حالة `Ok`، و`SignatureKind=Store`.
- ناشر الحزمة وتوقيع MSIX: `Microsoft Windows / Microsoft Corporation`؛ issuer هو `Microsoft Marketplace CA G 028`. جرى فحص توقيع الحزمة تشفيريًا. لا يُستدل على توقيع PE منفرد لكل executable من توقيع MSIX.
- `wsb.exe --version` أكد النسخة، وأنشأ العميل الرسمي جلسة فعلية. الملف الموروث `C:\Windows\System32\WindowsSandbox.exe` إصدار `10.0.26100.9949` وموقّع Microsoft Windows.
- عند بدء هذه المحاولة كانت حزمة Store جاهزة بالفعل. **لم نثبت أو نحدث حزمة في هذه المحاولة، ولا ننسب اكتمال تحديث سابق إلينا.** شاشة bootstrap القديمة كانت تخص عميل المضيف، وليست دليلًا على إعداد متطلبات التطبيق داخل الضيف. توضح Microsoft مسار تحديث العميل من خلال Store في [Sandbox FAQ](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-faq).
- لم نُفعّل optional features، أو نشغّل Windows Update، أو نثبت drivers/firmware، أو نعد تشغيل المضيف. لم يظهر طلب UAC أثناء إنشاء الجلسة. استثناء قيود أداة الفحص ليس رفعًا لصلاحيات Windows؛ استعلام OptionalFeature السابق طلب elevation ولم يُستكمل بصلاحيات أعلى.

## العزل الفعلي والاسترداد

جلسة الاختبار: `6bbbc0db-352f-43ea-be19-4ba46243fd20`، هوية الضيف `WDAGUtilityAccount`، واسم الجهاز `5F71F944-F548-4`. نظام الضيف المبلغ عنه `10.0.26100.0`، وWebView2 الموجود `158.0.4370.45`؛ لم يُثبت WebView2.

| العنصر | التهيئة / الدليل | النتيجة |
| --- | --- | --- |
| Network | `Networking=Disable`؛ فحص الضيف أعاد صفر network adapters وصفر IPv4 default routes | PASS للفحص المنفذ |
| Clipboard | `ClipboardRedirection=Disable` في XML المقبول؛ لم تُقرأ حافظة المضيف أو يُختبر نقل بيانات شخصية | PASS للتهيئة؛ اختبار نقل end-to-end غير منفذ |
| Audio / Video / Printer | redirection معطل في التهيئة | PASS للتهيئة |
| الذاكرة / GPU | 4096MB؛ vGPU بالقيمة الافتراضية | وصف بيئة، ليس قياس أداء |
| الإدخال | مجلد staging خارجي صغير إلى `C:\BloomQA-IN`، readonly؛ محاولة الكتابة رُفضت بـ`UnauthorizedAccessException` | PASS |
| الإخراج | مجلد خارجي محدد فقط إلى `C:\BloomQA-OUT`، writable؛ التصدير من الضيف نجح | PASS |
| ملفات المستخدم والمشروعات | لا mapping لـNext أو Custom أو home/settings/credentials؛ لا LogonCommand أو autostart للتطبيق | PASS لمراجعة XML والمحتوى المجهز |
| الاسترداد | خطة تصدير ثم إيقاف exact guest ID؛ أُوقف ضيف تمهيدي سابق قبل المنتج، ثم أُوقفت الجلسة الحالية بنجاح وأصبحت قائمة البيئات فارغة | PASS لمسار التخلص من الضيف؛ لا يثبت watchdog المنتج |

الجذران الخارجيان هما `C:\Users\Moustafa\.codex\visualizations\2026\11\29\01a224c6-dbeb-73f2-8151-66bc68cfa0e6\m5-controlled-qa\input` و`export`. لم يُستخدم ملف WSB القديم الذي يضع مجلد الأدلة داخل المشروع. الضيف لم يحصل على كتابة عامة للمشروعات؛ نسخ الأدلة إلى `logs` أجراه المضيف بعد التصدير المحدود وقبل إغلاق الضيف. توثيق [تهيئة WSB](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file) و[CLI الرسمي](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-cli).

## البناء والتحقق المنفذان

- frontend: `bun run build`، ويتضمن TypeScript وVite — **PASS**.
- native: `cargo build --manifest-path src-tauri/Cargo.toml --release --features tauri/custom-protocol --locked --offline --jobs 2` — **PASS**، في `15m 59s`، مع **7 compiler warnings** ظاهرة في السجل؛ لم تُخف التحذيرات. لا dependency installation أو installer.
- الملف x64، PE machine `8664`. ضُمّنت ملفات dist عبر `tauri/custom-protocol`؛ لم يُعدّل source أو profile لتجاوز عائق التشغيل.
- SHA-256 للنسخة المرحلية ونسختها داخل الضيف متطابق: `3DA5035843317D994CA6453B26FCDFB5D700B1BD42E4CD23C98A7D713ACAAC59`.
- سجل الأتمتة السابق: **116 TypeScript / 53 Node / 197 Rust passed، 2 ignored**، وCargo check/clippy ناجحان؛ لم تُعد هذه الاختبارات في محاولة bootstrap الحالية لأن المصدر لم يتغير. فشل التنسيق الكامل السابق في `bluetooth.rs:454` موروث، وليس نتيجة جديدة. نتائج Release السبعة ليست عدّاد Clippy السابق.

## ما حدث داخل الضيف

| الفحص | النتيجة | الدليل والحدود |
| --- | --- | --- |
| سطح مكتب الضيف وخط الأساس | PASS | screenshot و`baseline.json`؛ Taskbar visible ومساحة العمل مسجلة |
| تجهيز اختبار desktop ownership | PASS للأداة فقط | fixture ضيف محلي حجز `BloomSingleInstance` بنجاح؛ ليس تشغيل Bloom Custom أو إثبات رفض Next |
| تجهيز تعارض الاختصار | PASS للأداة فقط | fixture حجز `Ctrl+Shift+Space` باستخدام RegisterHotKey + MOD_NOREPEAT؛ ليس اختبار خدمة M1 |
| prerequisites لتشغيل Release | FAIL — بيئة الضيف | رسالة Windows loader عن `VCRUNTIME140.dll`؛ ملفات vcruntime140 وvcruntime140_1 غير موجودة في System32، ويستوردها executable فعليًا |
| M0 رفض مالك آخر / duplicate / restart / recovery | BLOCKED | محاولة التشغيل لم تصل لمدخل التطبيق؛ بقاء Taskbar كما هو لا يثبت حراسة M0 |
| M1 التسجيل / conflicts / replacement / rollback / cleanup | BLOCKED | خدمة Next لم تبدأ؛ حجز fixture لا يمنح المنتج PASS |
| M2 lifecycle / focus / Escape / تكرار الاستدعاء | BLOCKED | لم تُنشأ Launcher أو WebView للمنتج |
| M3 الكتالوج والبحث العربي/الإنجليزي | BLOCKED | جُهّزت LNKs اصطناعية داخل Start Menu الضيف؛ لم يقرأها كتالوج المنتج |
| M4 فتح هدف مضبوط / فشل / منع التكرار | BLOCKED | أداة الهدف شُغلت للتحضير فقط؛ لم يُفتح أي هدف من Launcher |
| أثر المحاولة على Taskbar | PASS للرصد المحدود | visible=true؛ rectangle `(0,775)-(1520,823)` وwork area `(0,0)-(1520,775)` قبل المحاولة وبعدها؛ ليس اختبار AppBar restoration |
| آثار startup | VERIFIED غيابها | لا settings.json أو diagnostics.log أو taskbar_hidden.flag لـNext في مسارات الضيف المفحوصة |
| أداء المنتج | BLOCKED / NOT MEASURED | لا cold-open أو search p95 أو RAM/CPU/handles/cycles صالح؛ لا تُستخدم إحصاءات loader process كقياس للتطبيق |

الملف `ownership-rejected.json` سُمي قبل معرفة سبب الفشل؛ محتواه snapshot لخطأ loader **وليس دليل رفض الملكية**. نسخته ذات الاسم الصحيح `next-loader-blocked.json` محفوظة أيضًا.

## الأدلة والحفاظ على المضيف

الأدلة المصدرة محفوظة خارجيًا وفي `logs/m5-sandbox/controlled-evidence/` المستثنى من Git، مع manifest SHA-256. أهمها:

- `guest-baseline.jpg`، `guest-prerequisite-reservations.jpg`، `next-loader-missing-vcruntime140.jpg`.
- `guest-inspection.json`، `baseline.json`، `next-loader-blocked.json`، `runtime-prerequisite.json`، `final-before-disposal.json`.
- `package-verification.json`، `release-build.log`، `release-imports.json`، `release-host-hash.json`، `release-guest-hash.json`، `recovery-plan.txt`.
- `host-safety-after.json`: stop exit=0، صفر Sandbox environments، استمرار عمليتي Bloom Custom **36364 و36936** من تثبيته الأصلي، وعدم وجود bloom-next على المضيف.

مقارنة ما قبل التوثيق شملت **434 ملف Next و300 ملف Custom**: صفر تغيير أو فقدان. التغييرات المقصودة لهذا الاستكمال توثيق فقط: هذا التقرير، تحديث حالة `M5_QA_ACCEPTANCE_AR.md` و`HANDOFF.md`. نتائج المقارنة النهائية في `logs/m5-controlled-preservation-final.json`. لا تغيير لكود Notch/Dock أو التطبيق، ولا settings/install لـCustom، أو autostart، أو commit/push/merge/reset/clean/release/installer distribution. لا تنفيذ لتحسينات Core UX الخمسة أو Clipboard.

الفحص النهائي: الملفات السابقة الـ434 محفوظة عدا تحديثي التوثيق المقصودين أعلاه، وجميع ملفات Custom الـ300 متطابقة؛ لا ملف مفقود. `git diff --check` **PASS**. الفرع `next` وHEAD `a5b91417630394af6b4c44a51581a0c6114a9501` لم يتغيرا. `git status --short` يحتوي 50 مدخلًا، معظمها العمل السابق؛ الملف الوحيد الجديد غير المتتبع منذ snapshot هذه المحاولة هو هذا التقرير. السجل الكامل في `logs/m5-controlled-git-status.txt`، وأدلة QA مستثناة من Git.

## المتبقي والتوصية

**M5 غير مقبول بعد.** البنية المعزولة أصبحت متاحة، لكن Native QA للمنتج ما زالت BLOCKED. لا دليل عطل وظيفي جديد في M0–M4 من هذه المحاولة، ولا دليل قبول لها.

المتطلب التالي المقترح هو **Microsoft Visual C++ v14 Redistributable x64 الرسمي داخل الضيف فقط**. توضح [Microsoft متطلبات Runtime والتنزيل الرسمي](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/). هذا مكوّن مستقل عن Sandbox client، ولم يُنزّل أو يُثبت في هذه المحاولة. يحتاج موافقة منفصلة وفق شرط المستخدم بالتوقف عند تغييرات أوسع. عند الموافقة: التحقق من ناشر/توقيع الملف وإصداره وhash، staging محدود، تثبيت داخل ضيف جديد دون شبكة أو تغيير المضيف، منع restart تلقائي، ثم إعادة التحقق واستئناف نفس مصفوفة M5. إذا احتاج تعديل host أو optional feature أو restart للمضيف يجب التوقف مجددًا.

**NOT VERIFIED**: شاشات فعلية متعددة، mixed DPI، إحداثيات شاشات سالبة/فصل شاشة، exclusive fullscreen، real-device power/sleep/lock/input layouts/AltGr/IME، تعايش نسختي المنتج فعليًا، وStore/AUMID/PWA وحالات Shell البطيئة/غير المؤكدة. لا يغطي Sandbox هذه السيناريوهات تلقائيًا؛ تحتاج تجهيزات وحالات اختبار مناسبة منفصلة. توقفت المهمة قبل أي تنفيذ إضافي.
