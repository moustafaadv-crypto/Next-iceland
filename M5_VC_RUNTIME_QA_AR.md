# BLOOM NEXT — M5 VC++ RUNTIME & NATIVE QA

2026-12-01 — **BLOCKED — WEBVIEW2 RUNTIME DISCOVERY / GUEST REPAIR REQUIRED**

## النتيجة

ثُبّت Microsoft Visual C++ v14 Redistributable x64 بنجاح **داخل الضيف فقط**. نجح اختبار Native محدود من M0: رفض Next التشغيل عند وجود مالك لحجز سطح المكتب، دون تغيير Taskbar أو مساحة العمل. بعد تحرير الحجز دخل التطبيق مسار startup، لكنه توقف قبل إنشاء واجهته برسالة **Could not find the WebView2 Runtime**. لذلك لم يبدأ Launcher، ولم تُنفّذ اختبارات watchdog أو M1–M4 أو قياسات الأداء. **Launcher MVP غير مقبول بعد.** توقفنا دون تثبيت/إصلاح WebView2 أو تغيير مصدر المنتج.

## 1. حزمة Runtime وتثبيتها

| البند | النتيجة المتحققة |
| --- | --- |
| المصدر | [صفحة Microsoft الرسمية](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/) ← رابط X64 `https://aka.ms/vc14/vc_redist.x64.exe` ← `download.visualstudio.microsoft.com` |
| اسم المنتج | Microsoft Visual C++ v14 Redistributable (x64) - 14.52.37029 |
| Installer version | **14.52.37029.0** |
| Authenticode | **Valid** على المضيف قبل النقل؛ signer: `CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US` |
| جهة إصدار الشهادة | `Microsoft Code Signing PCA 2024`؛ توقيع زمني Microsoft Time-Stamp Service |
| Installer SHA-256 | `9C02C9ED120F671B900E6B9471D890E3B2414117A7E53F4AE2E855466FA2B7C9` |
| الحجم | 18,863,624 bytes |
| التوافق | حزمة X64 من الرابط الرسمي، الضيف `AMD64` / Windows 11 build 26100، والمنتج PE x64 `8664` |
| التنفيذ | CLI الرسمي `wsb exec --run-as System` داخل guest ID المحدد؛ `/install /quiet /norestart /log` |
| النتيجة | **ExitCode=0**، من 03:33:18 إلى 03:37:23 UTC؛ السجل `restarting: No`؛ لا restart للضيف أو المضيف |
| التحقق بعد التثبيت | guest registry: `v14.52.37029.00`, `Installed=1`؛ ملفات vcruntime140.dll وvcruntime140_1.dll وmsvcp140.dll موجودة بإصدار **14.52.37029.0** |

الملف نُزّل على المضيف إلى staging محدود فقط. لم يُشغّل عليه. أُعيد التحقق من SHA-256 داخل الضيف قبل التنفيذ. ملفات DLL جاءت من التثبيت المدعوم؛ لم تُنسخ يدويًا إلى System32، ولم تُنزّل DLLs فردية. سجل المثبّت يؤكد نجاح Minimum x64 وAdditional x64. Runtime المضيف قبل/بعد بقي **v14.51.36247.00**، وهو مختلف عن النسخة المثبتة في الضيف.

## 2. البيئة والعزل واستمرارية النسخة

- العميل الرسمي الموجود `MicrosoftWindows.WindowsSandbox 0.8.114.0`؛ لم يتطلب هذا الاستكمال تحديثًا أو feature installation على المضيف.
- guest ID: `1b59b2f4-81be-40de-94df-3a05dd508f34`؛ user الاختبارات `WDAGUtilityAccount`؛ اسم الضيف المبلغ عنه `5F71F944-F548-4`.
- Networking وClipboard redirection وaudio/video/printer redirection معطلة؛ 4096MB؛ vGPU افتراضي. فحص الضيف: صفر network adapters وصفر IPv4 default routes. الحافظة معطلة في ملف WSB؛ لم تُقرأ حافظة المضيف ولم يُنفذ اختبار نقل محتوى شخصي.
- مجلد `input` خارجي للقراءة فقط إلى `C:\BloomQA-IN`؛ محاولة الكتابة رُفضت. `export` خارجي وحده writable إلى `C:\BloomQA-OUT`. لا مشروع أو home/settings/credentials mapping، ولا autostart أو LogonCommand للمنتج.
- جذر staging/export على المضيف: `C:\Users\Moustafa\.codex\visualizations\2026\11\29\01a224c6-dbeb-73f2-8151-66bc68cfa0e6\m5-vc-runtime-qa`.
- نُسخت النسخة المرحلية إلى `C:\BloomQA-WORK\bloom-next.exe` داخل الضيف. SHA-256 ثابت: `3DA5035843317D994CA6453B26FCDFB5D700B1BD42E4CD23C98A7D713ACAAC59`؛ مطابق للنسخة السابقة Release ذات embedded dist و`tauri/custom-protocol`، دون installer للمنتج.
- مقارنة المصدر مع snapshot ما قبل بناء Release وجدت فقط تحديثات التوثيق السابقة. لا مصدر جديد يستدعي إعادة البناء؛ لم نغيّر profile أو نستخدم debug binary كبديل للأداء.
- خطة recovery وbaseline سُجلتا قبل التنفيذ: تصدير الأدلة، قتل main PID الضيف فقط عند اختبار crash مع إبقاء watchdog، أو التخلص من exact guest ID إذا تعذر التعافي. **اختبار crash نفسه لم يبدأ بسبب عائق WebView2.**

## 3. اختبارات Windows المنفذة وحدودها

| الحالة | النتيجة | ما شوهد فعليًا |
| --- | --- | --- |
| تثبيت VC++ والتحقق من DLLs | **PASS** | تثبيت رسمي داخل الضيف، exit 0، ملفات وإصدار registry متطابقان |
| حجز desktop ownership بواسطة fixture | **PASS للأداة** | تطبيق ضيف محلي حجز `BloomSingleInstance` وصرح `created=True`؛ لا نسخة Custom في الضيف |
| M0: بدء Next مع مالك موجود | **PASS محدود** | Next PID 5172 عرض رسالة رفض واضحة؛ Taskbar ظلت visible والعمل مطابقًا للـbaseline؛ لا Settings أو WebViews للمنتج في اللقطة |
| تحرير المالك وإعادة محاولة Next | **PASS للوصول إلى startup فقط** | أُغلقت رسالة الرفض والـfixture؛ المحاولة التالية PID 5588 سجلت `startup version=3.10.1` ثم وصلت لخطأ WebView2 |
| إنشاء واجهة Next الفعلية | **BLOCKED / فشل prerequisite** | `Could not find the WebView2 Runtime` قبل واجهات Notch/Dock/Launcher؛ سجل diagnostics به startup فقط |
| أثر فشل البدء على Desktop | **PASS للرصد المحدود** | قبل المحاولة وبعد ظهور الخطأ: Taskbar visible، rect `(0,775)-(1520,823)`؛ work area `(0,0)-(1520,775)`؛ لا taskbar marker أو settings file، ولا watchdog في قائمة العمليات المرصودة |
| الإغلاق بعد الخطأ | **NOT VERIFIED كخروج نظيف** | الضغط على OK مرة أظهر رسالة مماثلة/نافذة خطأ أخرى، وبقي PID 5588 أثناء snapshot. لم ندّع نجاح graceful quit؛ أُغلقت البيئة بعد حفظ الأدلة |
| M0 watchdog / crash / restart / handoff / AppBar restoration | **BLOCKED** | لم يبدأ shell takeover أو watchdog؛ بقاء Taskbar ظاهرة ليس اختبارًا لاستعادتها بعد الإخفاء |
| M1 real hotkey / conflicts / replacement / persistence rollback / cleanup | **BLOCKED** | لم تبدأ الخدمة؛ لم تُسجّل اختصارات Next على المضيف أو يُرسل اختبار hotkey للمنتج |
| M2 window / focus / Escape / repeated invoke / renderer failure | **BLOCKED** | لا Launcher WebView جاهزة |
| M3 catalog / عربي وإنجليزي / arrows / refresh / stale states | **BLOCKED** | shortcuts اصطناعية أُعدت في Start Menu الضيف؛ لم يقرأها كتالوج المنتج |
| M4 controlled launching / failures / duplicate prevention | **BLOCKED** | fixture التشغيل أُعد واستخدم للحجز فقط؛ لم يُفتح هدف من Launcher |

اختبار المالك الموجود يستخدم fixture لحجز **نفس اسم Win32 mutex**؛ لا يثبت تعايش نسختي Bloom الفعليتين بكل ترتيب أو سيناريو السباق. لم تُزل أو تُضعف الحراسة. لا يُعمم PASS المحدود على milestone M0 بالكامل.

## 4. العائق المؤكد وتفسيره

العائق المؤكد هو **فشل إتاحة/اكتشاف WebView2 للتطبيق داخل هذا الضيف**. الفحص قراءة فقط سجل:

- registry `HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}`: الإصدار **157.0.4341.60** ومكان EdgeWebView Application.
- ملف Runtime التنفيذي الموجود: `...\EdgeWebView\Application\158.0.4370.45\msedgewebview2.exe`، إصدار **158.0.4370.45**. الفحص العودي لم يجد executable لإصدار 157 في مجلد Application المفحوص.
- لا per-user runtime في المسار المفحوص، ولا `WEBVIEW2_` أو `TAURI_` environment overrides.

إذًا التسجيل والملفات غير متطابقين؛ هذا **سبب مرجّح** لفشل الاكتشاف، وليس إثباتًا أن هذا هو السبب الوحيد أو أن تنزيلًا آخر سيحل كل شيء. **تصحيح لتقرير التحضير السابق:** وجود مجلد 158 لم يكن تحققًا كافيًا من صلاحية Runtime للتطبيق. توضح [Microsoft كيفية فحص التسجيل وAPI وطرق تثبيت Runtime الرسمي offline](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution).

لم يُنزّل/يُثبت/يُصلح WebView2، ولم نغيّر registry أو permissions أو network أو runtime overrides لتجاوز المشكلة. لا عطل وظيفي مؤكد جديد في Launcher M1–M4؛ لم يصل التنفيذ إليها. عدم بدء واجهة المنتج داخل هذه البيئة **blocker مؤكد**.

## 5. الأداء والتحقق الآلي

**لا قياسات أداء صالحة للمنتج:** cold-open، search p95، RAM/CPU، WebView2 processes، handles، أو دورات open/close. الأرقام في snapshots تخص startup جزئيًا/رسالة خطأ؛ لم تُستخدم كbaseline للـLauncher أو لتقييم استهلاك RAM. زمن تثبيت VC++ ليس زمن أداء المنتج.

لم تُعد suites الآلية أو builds في هذه المحاولة؛ لم يتغير المصدر. النتائج السابقة محفوظة بصفتها **تاريخية**: frontend/Release build ناجحان، 116 TypeScript، 53 Node، 197 Rust passed/2 ignored، Cargo check/clippy ناجحان، وfull fmt failure الموروث في `bluetooth.rs:454`. لا تُعادل هذه النتائج native acceptance. التحقق الحالي يشمل hashes، signed installer، سجلات MSI، guest snapshots، source preservation و`git diff --check`.

محاولة تشخيص installer كـSystem أعادت `-196608` دون دليل منتج؛ أُعيد الفحص كالمستخدم داخل الضيف ونجح. سجل التثبيت النهائي نفسه exit 0. لم يُغيّر المنتج لعلاج التشخيص أو التثبيت.

## 6. الأدلة وحماية المضيف

صُدّر **33 ملفًا** قبل إيقاف الضيف مع manifest SHA-256؛ نسخة المضيف من الأدلة تطابقت دون hash mismatch. أضيف فحص سلامة المضيف بعد الإغلاق. الأدلة في `logs/m5-vc-qa/evidence/` محلية ignored، وأصلها في مجلد export الخارجي المحدود. أهمها:

- `runtime-installer-verification.json`، `runtime-install-result.json`، `vc-runtime-install.log` وMSI logs.
- `m0-owner-rejected.jpg` و`.json`؛ `startup-webview2-unavailable.jpg`؛ `webview2-discovery.json`.
- `baseline.json`، `m0-started.json`، `m0-started-diagnostics.log`، `startup-failure-after-dismiss-one.json`.
- `Controlled-M5.wsb`، `recovery-plan.txt`، `release-guest-hash.json`، `host-safety-after.json`، manifests وسجلات الحفاظ على المصدر.

أُوقفت الجلسة المحددة بنجاح exit 0، وأصبحت قائمة Sandbox environments فارغة. عمليتا Custom **36364 و36936** مستمرتان من تثبيته الأصلي. لا host Next أو Runtime installer process في الفحص النهائي، ونسخة Runtime المضيف قبل/بعد متطابقة. لا تغيير للـhost Windows/features/drivers/autostart أو Custom installation/settings، ولا restart للمضيف. مصدر Notch/Dock وحراسة الملكية محفوظة.

التغييرات المقصودة توثيق فقط: هذا التقرير و`HANDOFF.md` و`M5_QA_ACCEPTANCE_AR.md` وتنبيه تاريخي في `M5_SANDBOX_CONTROLLED_QA_AR.md`. الأدوات الاصطناعية والـscripts والملفات التنفيذية بقيت في staging/logs محلية، وليست تغييرات إنتاج أو حزمة موزعة. لا commit/push/merge/release، ولا UX/Clipboard/refactoring.

التحقق النهائي: **435 ملف Next سابقًا** محفوظة عدا تحديثات ملفات التوثيق الثلاثة المقصودة، و**300 ملف Custom متطابقة**، وصفر ملفات مفقودة. الملف الجديد الوحيد منذ snapshot هو هذا التقرير. `git diff --check`: **PASS**. الفرع `next` وHEAD `a5b91417630394af6b4c44a51581a0c6114a9501` كما هما، وgit status يحتوي 51 مدخلًا يشمل العمل السابق. السجلات: `logs/m5-vc-qa/preservation-final.json` و`git-status.txt` و`diff-check.log`. الـmanifest النهائي يغطي **34 ملف دليل** مع فحص المضيف المضاف بعد التخلص من الضيف؛ **صفر hash mismatch**.

## 7. قرار القبول والخطوة التالية

**التوصية: BLOCKED — لا قبول لـLauncher MVP.** VC++ حُلّ، واختبار رفض مالك موجود نجح بحدوده، لكن watchdog وبقية native gates والأداء ما زالت معلقة.

الخطوة المقترحة تحتاج موافقة جديدة حسب طلب المستخدم: **تثبيت/إصلاح Microsoft Edge WebView2 Evergreen Runtime x64 باستخدام Standalone Installer الرسمي داخل الضيف فقط**، مع فحص توقيع Microsoft والإصدار وSHA-256، staging readonly، وبقاء الشبكة والحافظة معطلتين. لا تعديل registry يدويًا أو إعادة استخدام folder override. الضيف disposable أُغلق، لذلك يلزم ضيف جديد وإعادة تثبيت VC++ المصرح به من نفس الملف الموثق، ثم فحص اكتشاف WebView2 وبدء نفس Release binary. أي متطلب آخر يستوجب التوقف مجددًا.

**NOT VERIFIED**: شاشات فعلية متعددة، mixed DPI، فصل الشاشات/إحداثيات سالبة، exclusive fullscreen، real-device sleep/lock/power/input layouts/IME/AltGr، Store/AUMID/PWA، تعايش نسختي المنتج فعليًا، وShell/COM البطيء أو غير المؤكد. لا تمنح Sandbox تلقائيًا تغطية لهذه السيناريوهات. توقف العمل قبل أي تثبيت إضافي أو تنفيذ إنتاجي.
