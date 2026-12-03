# Bloom Next — إعداد مُثبّت GitHub Windows

## تصحيح تصنيف runtime imports — 2026-12-03

Run `46941008279` اجتاز Git/input-hash guards وRelease/NSIS، ثم رفض عقود UCRT السبعة بسبب regex يصنف كل `api-ms-win-crt-*` كـVC++ خارجي. التصحيح المحلي المعلق يميّز عقود Windows UCRT الدقيقة عن VCRUNTIME/MSVCP والمكتبات غير المعروفة، ويقرأ PE normal/delay imports مباشرةً. لا تغيير Rust/Tauri أو `+crt-static` أو هوية NSIS. الحراسة الجديدة تمسح setup stub وكل PE مستخرج ساكنًا من NSIS باستخدام 7-Zip الموجود على runner، مع hash ومقارنة بايتات payload؛ أي تبعية غير مصنفة/حقيقية أو PE معطوب يمنع الرفع. يبقى تقرير dumpbin وتضاف أدلة JSON إلى diagnostics وmanifest. لا يُنفذ Setup أو أي ملف مستخرج.

البيئة المعلنة لهذا التدقيق Windows 10/11 desktop مع WebView2 منفصل؛ لا ضمان دعم Windows أقدم استنادًا إلى Tauri وحده. راجع `WINDOWS_RUNTIME_CLASSIFIER_AR.md` للأسماء والأدلة والاختبارات والحدود. لم يُنفذ commit/push/rerun، ولم يُتحقق من artifact NSIS بعيد ناجح.

## تحديث سلامة Git بعد البناء — 2026-12-02

Run `46926957175` عند `8b67bcff759c23ca88890a6e1f4cce973167612c` نجح في validation وWindows Release وNSIS، ثم فشل في حراسة المصدر؛ لم يُرفع المثبّت ولم تُنفذ فحوص PE/import/signature اللاحقة. أُعيد محليًا تحويل `src-tauri/Cargo.toml` من CRLF إلى LF بواسطة تهيئة Tauri 2.11.5، مع status معدّل وdiff نصي فارغ. قاعدة `.gitattributes` ضيقة لهذا الملف تجعل checkout يبدأ بـLF؛ نجحت إعادة العملية في نسخة جديدة دون تغيّر status أو البايتات. الحراسة الصارمة وتدقيق hashes محفوظان؛ تقارير `source-integrity/*.json` تسجل المسارات والجذر والـcommit وحالة index/untracked ونهايات الأسطر حتى عند الفشل، وتُرفع مع build diagnostics لمدة 7 أيام.

الدليل والحدود في `POST_BUILD_GIT_INTEGRITY_FIX_AR.md`. أسماء ملفات runner القديم لم تُحفظ، فلا يُدّعى حصر كل تغيير حدث فيه. لا commit/push/rerun أو بناء NSIS محلي كامل أو تشغيل للمثبّت في مهمة التصحيح. تفاصيل التنفيذ الأصلي أدناه تاريخية؛ التوصية الحالية **READY FOR CORRECTIVE INSTALLER CI PUSH** بعد موافقة منفصلة.

## النطاق والقرار

المسار الحالي: Codex → GitHub Actions → NSIS artifact → اختبار يدوي منضبط لاحقًا. Rust/Tauri v2 محفوظان. لا commit/push أو Release أو توقيع إنتاج أو تشغيل للمثبّت/التطبيق. Hyper-V وSandbox/VM provisioning وM5 وClipboard وتحسينات UX خارج هذه المهمة.

الفرع المحلي `ci/windows-foundation`؛ HEAD عند بدء التنفيذ `0d0e81d2da9b4e573247b06f8416c91a91b4a71f`، وكان checkout نظيفًا. الوجهة `next-publish` = `https://github.com/moustafaadv-crypto/Next-iceland.git`. `origin` يبقى المصدر الأصلي ولا يُستخدم للرفع.

## مراجعة الهوية والعزل

| البند | Bloom الأصلي المثبت | Bloom Custom المثبت | Bloom Next المقترح |
| --- | --- | --- | --- |
| Product / إزالة البرامج | `bloom` | `Bloom Custom` | `Bloom Next` |
| Publisher | `Sehajveer Singh` | `Bloom Custom` | `Bloom Next` |
| Identifier | `com.sehaz.bloom` | `com.bloomcustom.desktop` | `com.bloomcustom.next` |
| EXE | `bloom.exe` | `bloom.exe` | `bloom-next.exe` |
| تحت LOCALAPPDATA | `bloom` | `Bloom Custom` | `Bloom Next` |
| HKCU Uninstall subkey | `bloom` | `Bloom Custom` | `Bloom Next` |
| بيانات التطبيق APPDATA / LOCALAPPDATA | `com.sehaz.bloom` | `com.bloomcustom.desktop` | `com.bloomcustom.next` |
| قيمة Run عند التفعيل | `bloom` | اسم Custom حسب إعداداته | `Bloom Next`، لا تُنشأ تلقائيًا |

تمت قراءة مفاتيح Uninstall الفعلية وRun فقط: Bloom الأصلي `3.10.1` وCustom `3.10.1-custom.8` مثبتان في مجلديهما المنفصلين؛ لا مفتاح Uninstall أو Run لـNext. قيمة Run الحالية `bloom` تشير إلى الأصل، ولا قيمة `Bloom Custom`. كان Custom يعمل؛ لم يُغلق أو يُعد تشغيله. معرف الأصل من [إعدادات المصدر الرسمي](https://github.com/little-systems/bloom/blob/main/src-tauri/tauri.conf.json)، ومعرف Custom من checkout المجاور للقراءة فقط؛ لم تُفتح إعدادات المستخدم أو تُستورد.

مراجعة [قالب NSIS المطابق لـTauri CLI 2.11.5](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.11.5/crates/tauri-bundler/src/bundle/windows/nsis/installer.nsi):

- uninstall key مشتق من **productName**، وليس اسم EXE ولا identifier وحدهما. اكتشاف WiX السابق يقارن DisplayName وPublisher؛ قيم Next تختلف معًا. لا WiX upgrade GUID مطلوب لأن الهدف NSIS فقط.
- install location المحفوظة تحت `HKCU\Software\<publisher>\<productName>`، أي `Software\Bloom Next\Bloom Next`؛ الافتراضي `%LOCALAPPDATA%\Bloom Next`. أُضيف رفض المسارات البديلة حتى لا يختار المستخدم مجلد Custom/الأصل بالخطأ؛ ويرفض junction/symlink ومجلدًا يحتوي `bloom.exe`، مع نفس حراسة المجلد قبل إزالة Next.
- shortcuts تستخدم اسم المنتج وAppUserModelID الخاص بالمعرف، واسم الملف التنفيذي. Start Menu الافتراضي `Bloom Next\Bloom Next.lnk`. إزالة Next تستهدف shortcuts التي تشير إلى EXE الخاص به؛ لا تمس pinned Dock المحفوظة في إعدادات التطبيقات الأخرى.
- إعادة التثبيت/الترقية يمكنها إزالة **Next سابق فقط**، وتمنع الإعدادات downgrade. خيار حذف البيانات يقتصر على `%APPDATA%\com.bloomcustom.next` و`%LOCALAPPDATA%\com.bloomcustom.next`؛ لا تنظيف عام لإعدادات Bloom.
- القالب الافتراضي يحدد Run بعد التثبيت تلقائيًا. التصحيح الأدنى: `MUI_FINISHPAGE_RUN_NOTCHECKED` ورفض `/R` الصامت. ما زال بإمكان المستخدم تحديد الخيار يدويًا؛ يُطلب منه إغلاق التطبيق الجاري بنفسه أولًا. [توثيق NSIS MUI](https://nsis.sourceforge.io/Docs/Modern%20UI%202/Readme.html).
- autostart plugin الحالي مسمى صراحةً `Bloom Next`، وأول تشغيل لا يستدعي enable تلقائيًا. المثبّت لا يكتب Run؛ إزالة Next تمس قيمة `Bloom Next` وحدها. `BloomSingleInstance` المشترك محفوظ، ولا تعديل في مصادر Notch/Dock أو سلوك الملكية.

لا تصادم هوية مرصود. ملف base يبقى `bundle.active=false` وupdater inactive/endpoints فارغة؛ يُفعّل NSIS فقط عند تمرير `src-tauri/tauri.installer.conf.json` في المسار المعتمد.

## البناء وGitHub Actions

الـvalidation job وأدواته وإصلاح `BUN_TMPDIR` وقفل dependencies كما هي. job البناء التالي يعتمد `needs: validate` على `windows-2022` x64. يحتفظ بنفس Rust `1.99.1` وBun `1.4.0` وNode `24.14.1` وActions المثبتة بـSHA، وبالصلاحية `contents: read` فقط.

الأمر داخل runner:

```powershell
$env:RUSTFLAGS = '-C target-feature=+crt-static'
bun run tauri build --config src-tauri/tauri.installer.conf.json --target x86_64-pc-windows-msvc --bundles nsis -- --locked
```

يتحقق helper من runner المستضاف وrepo/ref والـvalidation والـclean checkout و`HEAD == GITHUB_SHA` وأدوات البناء؛ يمنع signing/target overrides، ويرفض بقايا setup سابقة وتغير المدخلات. لا يبدأ أي executable للمنتج. فحص PE يثبت payload x64؛ stub الخاص بـNSIS هو x86 حسب Tauri، وهذا لا يجعل التطبيق 32-bit. يفحص imports عبر MSVC dumpbin، ويمنع الرفع عند وجود اعتماد VC++ ديناميكي أو توقيع غير متوقع. `-CheckOnly` متاح محليًا للقراءة فقط.

الناتج المتوقع:

- `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/Bloom Next_3.10.1-next.0_x64-setup.exe`.
- artifact: `Bloom-Next-Windows-x64-NSIS-<full-sha>-<run-id>-<attempt>` لمدة **7 أيام**، مع setup وLICENSE ودليل عربي و`manifest.json` و`SHA256SUMS.txt`.
- manifest يحتوي commit الكامل وref/repository/run URL وإصدارات الأدوات وhashes للمدخلات ولـEXE وsetup وimported DLLs وحالة المتطلبات والتوقيع والقبول التفاعلي. checksums تشمل manifest وكل ملف آخر في package.
- تقارير validation والبناء منفصلة، وتُحفظ حتى الفشل 7 أيام؛ package يُرفع بعد النجاح فقط. لا GitHub Releases أو tags أو نشر إنتاج أو أسرار توقيع.

الفرع المستهدف وحده يشغّل pipeline عند push؛ `workflow_dispatch` يحتاج confirm_test_run. جميع workflows المحلية روجعت: quality يعمل على main/PR أو dispatch، dependency-audit للجدولة/PR/dispatch فقط، وinstaller الموروث ما زال `if: false`. لا workflow release/deploy أو `workflow_run` محليًا، ولا تشغيل على tag. لا ادعاء بمراجعة إعدادات GitHub الخارجية أو workflows غير الموجودة في هذا checkout.

## Runtime dependencies والمخاطر

WebView2 يستخدم `embedBootstrapper` بواجهة مرئية: يُضمّن bootstrapper الصغير وينزّل Evergreen Runtime عند غيابه، وليس Runtime كاملًا أو حزمة offline. [Tauri](https://v2.tauri.app/distribute/windows-installer/#webview2-installation-options)، [Microsoft](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution). قد تتطلب عملية Microsoft شبكة أو صلاحيات/سياسات خاصة؛ Evergreen Runtime مشترك وتتولى Microsoft تحديثه. لا يغير المثبّت ملفات Bloom نفسها. التسجيل الموجود غير المتسق قد يفلت من فحص القالب؛ لا ندعي إصلاح عائق WebView2 السابق أو قبول M5.

يُربط CRT ثابتًا بالطريقة [المدعومة في Rust MSVC](https://doc.rust-lang.org/reference/linkage.html#static-and-dynamic-c-runtimes)، مع بوابة imports في CI. لذلك لا نطلب تثبيت VC++ من المستخدم لهذا المسار **إلا إذا فشل التدقيق**؛ عندها يفشل البناء ولا تُرفع حزمة. لم تُثبت هذه النتيجة على installer فعلي قبل أول CI. لا VC++ installer أو DLLs عشوائية أو registry/runtime repair في المهمة. ملف EXE القديم من CI Foundation مستقل عن هذا القرار، وقد يحتاج [VC++ v14 x64](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/) متوافقًا مع أدوات بنائه.

المثبّت غير موقع وقد تمنعه SmartScreen/Smart App Control. أول compilation/bundling الفعلي وWebView2 download وNSIS UX/upgrade/uninstall ما زالت تنتظر CI ثم اختبارًا يدويًا منفصلًا. لا تشغيل على الجهاز اليومي هنا. المستخدم وحده يغلق Bloom الجاري قبل اختبار Next؛ تبقى حراسة الملكية المشتركة، ولا يُعد نجاح CI دليلًا على عدم الانحدار التفاعلي.

## التحقق المحلي

| الفحص | النتيجة |
| --- | --- |
| إعداد Tauri المدمج عبر `TAURI_CONFIG` ثم `cargo check --locked --offline` | PASS؛ قرأ tauri-build الإعداد ودمجه وفك تسلسله إلى Config الرسمي؛ لا bundling أو تشغيل |
| YAML لكل workflows والـgates/pins/retention وlegacy disabled | PASS؛ Bun.YAML واختبارات سلامة workflow |
| PowerShell AST للملفات وinline run blocks | PASS |
| الاسم والمسار وهوية NSIS و`-CheckOnly` | PASS |
| frontend build + TypeScript المعزول | PASS؛ 118 اختبارًا |
| Node | PASS؛ 58 اختبارًا |
| Cargo check / clippy / tests | PASS؛ 197 اختبارًا ناجحًا و2 ignored؛ تحذيرات موروثة بلا suppression |
| diff/secrets ونطاق الملفات | PASS؛ لا تعديل runtime/frontend/lockfiles أو base config أو checkout الخاص بـCustom |
| بناء NSIS الفعلي وتدقيق imports والتثبيت/الإزالة | NOT RUN؛ ينتظر CI ثم اختبار يدوي منفصل |

المحاولة الأولى عبر `next.ps1 Check` واجهت Access denied في اختبارات الملفات تحت TEMP الخاص ببيئة الأوامر، ثم PoisonError تابعًا لذلك. لم تُعدل الاختبارات؛ نجح المسار الحالي `windows-ci.ps1 -Phase Validate -Offline` عند وضع TEMP/TMP داخل مجلد logs المحلي. أدلة validation النهائية في `logs/windows-ci/installer-local-validation/`، وفحص إعداد Tauri في `logs/installer-implementation/`؛ كلاهما ignored ولا يُرفع.

الحالة: **READY FOR FIRST INSTALLER CI PUSH**؛ هذه جاهزية للكود وCI الأول، وليست قبولًا للمثبّت أو لـM5. لم يُنشأ installer محلي أو commit/push.

## إجراءات Git الدنيا المقترحة — لا تنفذ دون موافقة منفصلة

راجع أولًا `git diff` والملفات الجديدة و`git status --short --branch`. الملفات المقصودة فقط:

```powershell
git -C bloom-next add -- .github/workflows/bloom-next-windows-ci.yml .github/ci/windows-installer.ps1 .github/ci/INSTALLER_README_AR.md src-tauri/tauri.installer.conf.json src-tauri/windows/next-installer-hooks.nsh scripts/windows-installer.test.mjs scripts/installerWorkflow.test.ts AGENTS.md HANDOFF.md README_NEXT_AR.md CI_FOUNDATION_AR.md WINDOWS_INSTALLER_CI_AR.md
git -C bloom-next diff --cached --check
git -C bloom-next diff --cached --stat
git -C bloom-next commit -m "ci: build isolated Bloom Next Windows NSIS test installer" -m "Co-Authored-By: GPT-6 (OpenAI Codex)"
git -C bloom-next push next-publish HEAD:refs/heads/ci/windows-foundation
```

آخر أمر سيبدأ CI المتحكم فيه. لا `--force`، ولا push إلى origin/main أو tags. commit المصدر النهائي وhash المثبّت لا يمكن معرفتهما قبل الموافقة والبناء.
