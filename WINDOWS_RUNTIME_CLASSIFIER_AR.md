# Bloom Next — تصحيح تصنيف Windows runtime imports

## الحالة والنطاق — 2026-12-03

البداية: الفرع `ci/windows-foundation`، HEAD `f4f772e082dca52ff8e3bb51baf417db3f0fdc8b`، worktree وindex نظيفان. الوجهة `next-publish` هي Next-iceland، و`origin` مرجع المصدر القديم. هذه مهمة تنفيذ وفحص محلي فقط؛ لا staging/commit/push/rerun أو تشغيل Setup أو تطبيق أو تثبيت Runtime.

راجعنا [run 46941008279](https://github.com/moustafaadv-crypto/Next-iceland/actions/runs/46941008279) من الأدلة المحفوظة في `logs/integrity-installer-ci/`. نجح frontend و118 TS / 61 Node / 197 Rust (2 ignored)، check/clippy وRelease/NSIS وGit/input hashes؛ توقف الفحص اللاحق بسبب شرط يجمع compiler runtime prefixes مع `^api-ms-win-crt-`. لا installer artifact متاح لهذا run. تقريره `RESULT_AR.md` تاريخي ولم يُعدّل.

## الأسماء والملف والسبب

المصدر المباشر هو `staging/15638143655/installer/pe-imports.log`: أول سطر يحدد `D:\a\Next-iceland\Next-iceland\src-tauri\target\x86_64-pc-windows-msvc\release\bloom-next.exe`. الأسماء السبعة داخل `Section contains the following imports`؛ لا قسم delay-load في هذا السجل. معمارية payload هي x64 وفق نجاح Assert-PeMachine `0x8664` الذي يسبق dumpbin في helper الملتزم، وسجل target x64. لم تصلنا بايتات PE البعيدة لإعادة فحص headers محليًا.

| DLL/API Set exact name | PE | النوع | المعمارية | التصنيف والمتطلب على Windows 10/11 |
| --- | --- | --- | --- | --- |
| `api-ms-win-crt-convert-l1-1-0.dll` | bloom-next.exe | normal | x64 بدليل CI | Windows UCRT، لا VC++ Redist منفصل لهذا العقد |
| `api-ms-win-crt-heap-l1-1-0.dll` | bloom-next.exe | normal | x64 بدليل CI | Windows UCRT، لا VC++ Redist منفصل لهذا العقد |
| `api-ms-win-crt-locale-l1-1-0.dll` | bloom-next.exe | normal | x64 بدليل CI | Windows UCRT، لا VC++ Redist منفصل لهذا العقد |
| `api-ms-win-crt-math-l1-1-0.dll` | bloom-next.exe | normal | x64 بدليل CI | Windows UCRT، لا VC++ Redist منفصل لهذا العقد |
| `api-ms-win-crt-runtime-l1-1-0.dll` | bloom-next.exe | normal | x64 بدليل CI | Windows UCRT، لا VC++ Redist منفصل لهذا العقد |
| `api-ms-win-crt-stdio-l1-1-0.dll` | bloom-next.exe | normal | x64 بدليل CI | Windows UCRT، لا VC++ Redist منفصل لهذا العقد |
| `api-ms-win-crt-string-l1-1-0.dll` | bloom-next.exe | normal | x64 بدليل CI | Windows UCRT، لا VC++ Redist منفصل لهذا العقد |

السجل يعرض رموزًا فعلية مثل malloc/free وstrlen و_configthreadlocale، وعناوين Import Address/Name Table؛ القرار لم يُبنَ على مجرد أسماء ملفات في directory. السبب **false positive مثبت لهذه العقود السبعة** على baseline أدناه: regex القديم يصنفها كمتطلب VC++ خارجي رغم أنها واجهة UCRT المقدمة من Windows. لا VCRUNTIME/MSVCP/CONCRT/VCOMP مرقّمة مُبلّغ عنها في سجل payload البعيد. هذا لا يثبت خلو كل الملفات المدمجة أو التحميل الديناميكي من متطلبات أخرى.

لم تكن الحراسة السابقة تفحص imports الخاصة بـNSIS setup أو bootstrapper/plugins/DLLs المدمجة، ولا توجد binaries لها في artifact التشخيص. لذلك لا ننسب العقود إليها أو ننفي وجودها فيها دون دليل؛ المسح الجديد يتحقق منها بدل الافتراض.

## عقد Windows وRuntime الفعلي

- يوضح [Microsoft UCRT deployment](https://learn.microsoft.com/en-us/cpp/windows/universal-crt-deployment) أن UCRT جزء من Windows 10 وما بعده. ويوضح [توزيع DLLs](https://learn.microsoft.com/en-us/cpp/windows/determining-which-dlls-to-redistribute) الفصل بينه وبين VCRUNTIME/MSVCP الخاصة بالمترجم. هذا لا يفترض وجود VC++ Redist على الجهاز.
- يشرح [API Sets](https://learn.microsoft.com/en-us/windows/win32/apiindex/windows-apisets) أن الاسم يمثل عقدًا يحله loader؛ ليس ضروريًا أن يكون ملف DLL بالاسم نفسه موجودًا. قبول prefix كامل ليس دليل توفر كل contract/version، لذلك الأسماء والإصدارات المقبولة صريحة.
- لا يحدد config/installer overlay الحالي حد Windows أدنى صريحًا. [Rust MSVC target المستخدم](https://doc.rust-lang.org/rustc/platform-support/windows-msvc.html) يتطلب Windows 10+ client. والـnormal import الفعلي [GetDpiForWindow](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getdpiforwindow) يرفع الحد التقني المثبت إلى Windows 10 1607 على الأقل. هذه أرضية، وليست إثباتًا أن كل وظائف المنتج وكل إصدارات Windows اللاحقة اختُبرت.
- Tauri v2 وحده لا يثبت الحد: [وثائق Windows installer](https://v2.tauri.app/distribute/windows-installer/) تتناول Windows 7، فيما [Tauri 2.12](https://v2.tauri.app/blog/tauri-2.12/) أعلن إنهاء دعمه. المشروع يظل على versions الحالية دون ترقية، وتقييد Rust/imports الفعلي هو الأشد. سياسة هذا التدقيق هي Windows 10/11 desktop، لا وعد بدعم Windows أقدم. لم نغير سلوك رفض إصدارات OS في NSIS ضمن مهمة التصنيف.
- WebView2 شرط منفصل وفق [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)، وإعداد embedBootstrapper الحالي محفوظ. لا ضمان offline/repair أو قبول تثبيت فعلي. [Microsoft CRT libraries](https://learn.microsoft.com/en-us/cpp/c-runtime-library/crt-library-features) يميز أيضًا ربط UCRT عن VCRUNTIME؛ لا يعني وجود `+crt-static` اختفاء كل imports أو استقلال كل native dependency.

## التصحيح التنفيذي

1. `scripts/windows-runtime-audit.mjs` قارئ PE/COFF بلا dependencies أو LoadLibrary/تنفيذ للملف. يقرأ import directory وdelay directory، architecture/pointer width، أسماء الوحدات والرموز؛ يتحقق من bounds وRVA mapping والنهايات وthunks. PE ناقص/معطوب أو architecture غير x86/x64 أو inventory مفقود يفشل. resource-only DLL بلا code/imports موثق منفصلًا؛ EXE/code DLL فارغ imports يفشل. مرجع البنية [Microsoft PE/COFF](https://learn.microsoft.com/en-us/windows/win32/debug/pe-format).
2. قبول UCRT محصور في السبعة أعلاه و`ucrtbase.dll`، على Windows 10/11. ثلاثة عقود Win32 API Set أخرى موجودة في payload موثقة صراحةً: synch-l1-2-0 وwinrt-l1-1-0 وshcore-scaling-l1-1-1. لا exemption لكل `api-ms-win-*` أو لكل `api-ms-win-crt-*` أو لكل إصدار عقد.
3. قائمة صريحة لمكتبات Win32 inbox المستخدمة في payload وأدوات المثبّت تقبل Windows system DLLs كـkernel32/user32/ole32 وMSVCRT النظامية القديمة؛ لا تُستنتج من PATH أو وجود ملف على host. أي اسم آخر يبقى `unclassified` ويمنع التوزيع. VCRUNTIME/MSVCP/MSVCR المرقمة وCONCRT/VCOMP/VCCORLIB/VCAMP/ATL/MFC/debug UCRT تبقى محظورة كـexternal compiler runtime، سواء normal أو delay.
4. لكل binary: path/role وSHA-256 وarchitecture وoriginalName/name normalized وkind/symbols وcategory/reason/accepted. أي unknown أو malformed أو رفض في أي binary يجعل التقرير كله FAIL ويُرجع CLI exit 1. لا إخفاء لتبعية مجهولة، ولا تحميل DLL لتجربة توفرها.
5. helper يحتفظ بـ`pe-imports.log` الأصلي عبر dumpbin؛ القرار يستخدم PE مباشرةً بدل regex نصي. يطلب 7-Zip المثبت مسبقًا على [runner windows-2022](https://github.com/actions/runner-images/blob/main/images/windows/Windows2022-Readme.md) ويستخرج NSIS ساكنًا داخل ignored logs. لا تحميل أداة أو تثبيتها على host، ولا تشغيل Setup أو الملفات المستخرجة. فشل extraction يمنع الرفع. تُفحص setup stub وpayload وكل PE مستخرج (bootstrapper، plugins/uninstaller/أي DLL إضافية إذا وجدت)، ويجب أن يحتوي الاستخراج bloom-next.exe مطابقًا بايتًا للـpayload المفحوص.
6. يبقى `-C target-feature=+crt-static` كما هو؛ لا تغيير Rust/Tauri/config/lockfiles/identity/hooks/frozen install/BUN_TMPDIR/Git guards. يضيف helper `runtime-audit.json` للأدلة و`manifest.runtimeAudit` للتوزيع الناجح، ويستمر SHA-256/signature/PE gates والرفع المشروط بالنجاح. Workflow لم يحتج تغييرًا: globs الحالية تحفظ JSON/logs فقط، ولا ترفع PE المستخرجة كتشخيص عند الفشل.

## الأدلة المحلية الفعلية والحدود

كل الأدلة الجديدة ignored في `logs/runtime-classifier/`، لا binaries جديدة tracked:

| PE تم فحصه ساكنًا | النتيجة | الدليل |
| --- | --- | --- |
| `src-tauri/target/release/bloom-next.exe` المتاح محليًا | x64، 38 import descriptors عادية، لا delay؛ السبعة UCRT مقبولة، وVCRUNTIME140 وVCRUNTIME140_1 محظورتان | `local-payload-pe.log` و`local-payload-audit.json` |
| `ucrt-probe.exe`، probe أدنى رُبط محليًا بمكتبة Windows SDK ucrt.lib وkernel32.lib | x64، 8 normal: kernel32 والسبعة UCRT؛ PASS | `ucrt-probe.c`، `probe-build.log`، `ucrt-probe-pe.log`، `ucrt-probe-audit.json` |
| أداة MSVC `cl.exe` الموجودة بالفعل | x64، 19 normal و2 delay؛ رفض VCRUNTIME140/VCRUNTIME140_1/MSVCP140 الفعلية، مع unknown contracts غير مضافة للقائمة الضيقة | `msvc-tool-pe.log` و`msvc-tool-audit.json` |

قارنا جميع module names من القارئ مع dumpbin independently؛ تطابقت مجموعات الأسماء في الثلاثة، بما فيها VERSION.dll وPSAPI.DLL delay imports لأداة MSVC. ملف `representative-verification.json` يحفظ النتائج والمقارنة وتصنيف السبعة من سجل CI. الـprobe جُمّع وفُحص فقط ولم يُنفذ. ولم يُشغّل bloom-next.exe أو Setup أو DLL.

الملف المحلي ليس PE البعيد المفقود ولا يحمل دليل source commit/build flags مطابقة لذلك run. بصمته `3da5035843317d994ca6453b26fcdfb5d700b1bd42e4cd23c98a7d713acaac59`؛ يُستخدم لإثبات أن تبعيات VC++ الحقيقية تظل محظورة، لا للحكم بأن installer CI الحالي يحتاجها. الـprobe هو أصغر equivalent للأسماء السبعة، لا بديل عن artifact كامل. لا يُعد رفض أداة MSVC المعتمدة على VC++ سببًا لحظر إصلاح CI نفسه؛ الأداة ليست shipped payload.

لا 7-Zip محلي متاح، ولم نبن NSIS محليًا أو نثبت أدوات/Runtime. مسار extraction الحقيقي وinventory الفعلي للـbootstrapper/plugins يجب تأكيدهما في تشغيل CI معتمد لاحقًا؛ تختبر الاختبارات هنا عقد فحص عدة ملفات مستخرجة ورفض أي اختلاف/ملف مرفوض. قد يوقف التشغيل التالي اسمًا/contract جديدًا أو VC++ حقيقيًا في PE لم يكن يُفحص سابقًا؛ سيحفظ الدليل ويمنع الرفع. هذا سلوك مقصود، ولا توجد claim باجتياز artifact بعيد.

النطاق static normal/delay imports. لا يفحص LoadLibrary بأسماء تُحسب أثناء التشغيل، ولا runtime WebView2 المنزل أثناء التثبيت، ولا محتويات مثبت Microsoft nested المضغوطة داخل bootstrapper؛ هذا prerequisite تديره Microsoft. لا إثبات لكل forwarded system dependency أو OS/UX compatibility. قبول كل import يشرح سبب تصنيفه، ولا يساوي اختبار تثبيت/تشغيل/إزالة.

## الاختبارات المنفذة

12 اختبارًا مركّزًا يستعملون parser/classifier/CLI الإنتاج نفسه، لا scanner mock مستقل:

| المطلوب | التغطية |
| --- | --- |
| Windows UCRT | السبعة وucrtbase مقبولة، baseline أقدم مرفوض |
| API Sets | قبول الأسماء المراجعة فقط؛ أسماء/إصدارات مجهولة مرفوضة |
| VCRUNTIME140 | normal وdelay ونسخة _1 مرفوضة |
| MSVCP140 | ومكتبات compiler/debug ذات الصلة مرفوضة |
| mixed dependencies | حفظ قبول system/UCRT ورفض الحزمة عند external |
| unknown runtimes | DLL عشوائية وPython/GCC/path names لا تمر |
| casing/normalization | case-insensitive مع حفظ originalName؛ whitespace غير صالح داخل PE يفشل |
| malformed/incomplete | truncated/RVA/thunk/terminator/attributes/غياب PE تُرفض |
| multiple binaries | setup x86 وapp x64 وbootstrapper/DLL؛ أي plugin مرفوض يفشل الجميع، وpayload مختلف/مفقود يفشل |
| CI failure الفعلي | subprocess CLI يُرجع exit 1 ويحفظ report للـVC الحقيقي وmissing file |
| فحوص إضافية | x86/x64 وsymbols وresource-only DLL ومخالفة expected architecture |

النتائج: **73 Node PASS**، تشمل 12 classifier و5 installer tests؛ **118 TypeScript PASS** بعزل الملفات. YAML لكل workflows وقيود no-release/gates/retention PASS؛ **12 PowerShell files/inline blocks PASS**؛ `-CheckOnly` PASS دون build/execute. لا إعادة Rust tests لأن Rust/config/locks لم تتغير؛ النجاح البعيد السابق موثق. diff/whitespace/secrets ونطاق protected files PASS. لا suppression أو تغيير اختبارات المنتج.

## الملفات وحالة Git

6 tracked معدلة: `.github/ci/windows-installer.ps1`، `.github/ci/INSTALLER_README_AR.md`، `scripts/windows-installer.test.mjs`، `AGENTS.md`، `HANDOFF.md`، `WINDOWS_INSTALLER_CI_AR.md`.

3 جديدة: `scripts/windows-runtime-audit.mjs`، `scripts/windows-runtime-audit.test.mjs`، وهذا التقرير. الفرع وHEAD كما هما، index فارغ. لا تغيير `src/` أو `src-tauri/` أو package/lock أو `.gitattributes` أو workflow أو Custom. الأدلة/binaries تحت logs ignored فقط. لم يُنفذ staging أو commit أو push أو rerun.

عنوان commit مقترح فقط: `fix(ci): distinguish Windows UCRT contracts from external MSVC runtimes`، مع Co-Authored-By وفق قواعد المشروع عند التفويض لاحقًا.

**READY FOR RUNTIME CLASSIFIER CI PUSH**

الجاهزية لتجربة المسار الكامل في CI بعد الموافقة المنفصلة؛ ليست قبول installer artifact أو إذنًا لتشغيل Setup.

## إضافة 2 يناير 2027 — ملفين للـblur

الـblur المشترك (`src-tauri/src/glass.rs`) أضاف import عاديين أوقفا [run 53348518854](https://github.com/moustafaadv-crypto/Next-iceland/actions/runs/53348518854) لأنهما خارج القائمة. روجعا وأضيفا بالاسم الكامل فقط:

- `d2d1.dll` (`D2D1CreateFactory`): Direct2D، جزء من Windows من Windows 7 حسب [Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/d2d1/nf-d2d1-d2d1createfactory-r1).
- `CoreMessaging.dll` (`CreateDispatcherQueueController`): جزء من Windows 10/11. [صفحة Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/dispatcherqueue/nf-dispatcherqueue-createdispatcherqueuecontroller) لا تذكر أقل إصدار. المعروف أنه Windows 10 1709، ولم يُتحقق منه من مصدر. الـimport عادي، فأي Windows لا يحتوي الدالة لن يشغّل Bloom أصلًا.

الملفان موجودان وموقّعان من Microsoft كملفات نظام على جهاز Windows 11 (10.0.26200). باقي القواعد كما هي، وأي اسم آخر يوقف التوزيع.
