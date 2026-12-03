# Bloom Next — إثبات وتصحيح مطابقة NSIS payload

## النتيجة — 2026-12-03

**READY FOR VERIFIED PAYLOAD CI PUSH** — جاهزية لتشغيل CI معتمد لاحقًا، وليست قبولًا لحزمة توزيع أو إذنًا لتشغيل Setup.

البداية نظيفة على `ci/windows-foundation`، HEAD `93543b3ff543343f9127c9a7ad2171fc0c9448e7`. لا staging/commit/push/rerun في هذه المهمة. المستخدم أجاز محليًا تجميع NSIS للتحليل فقط. لم تُغيّر مصادر التطبيق أو Rust/Tauri/flags/locks أو config/hooks أو workflow أو Bloom Custom/الأصل.

## السبب المثبت والحدود التاريخية

إعادة الإنتاج الفعلية أثبتت **C: مرشح واحد صحيح المسار والحجم، وhash مختلف عند مقارنة تمثيلين مختلفين**. Tauri CLI 2.11.5 يغيّر `__TAURI_BUNDLE_TYPE_VAR_UNK` إلى `__TAURI_BUNDLE_TYPE_VAR_NSS` قبل تجميع NSIS، ثم يستعيد EXE الأصلي غير المعدّل عند انتهاء bundle. helper القديم كان يقارن EXE المستخرج المعلّم NSS بالملف المستعاد UNK.

الدليل الأولي: [مصدر bundler المطابق للإصدار](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.11.5/crates/tauri-bundler/src/bundle.rs)، تحديدًا patch_binary ونسخ main binary ثم استعادته بعد كل bundle؛ و[تمرير main_binary_path إلى NSIS](https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.11.5/crates/tauri-bundler/src/bundle/windows/nsis/mod.rs). الدليل العملي المحلي أدناه يطابق هذا السلوك بايتًا ببايت.

سجل [run 47001785397](https://github.com/moustafaadv-crypto/Next-iceland/actions/runs/47001785397) حفظ نجاح extraction و8 ملفات فقط، دون candidate count أو hashes أو binaries. لا يمكن استرجاع hashes ملفاته الثمانية أو إثبات الفرع المنفذ آنذاك بأثر رجعي. كل القيم التالية **من حزمة إعادة إنتاج محلية** بنفس source checkout/config/hooks وCLI/NSIS/7-Zip، باستعمال EXE تمثيلي سابق متاح محليًا، وليس PE البعيد المفقود. هذا يثبت خطأ المقارنة وحله دون ادعاء تطابق artifactين مختلفين أو اجتياز CI جديد.

## إعادة الإنتاج دون تثبيت

المجلد المحلي ignored هو `E:\Mine\Work\Projects\Custom Island\bloom-next\logs\nsis-payload-forensics`، ويُرمز له أدناه بـ`F`.

- clone مستقل، بلا shared object alternates، للـHEAD المحدد؛ بقي tracked checkout نظيفًا بعد bundle.
- نُسخ EXE المحلي الموجود إلى `F/checkout/src-tauri/target/x86_64-pc-windows-msvc/release/bloom-next.exe`. لم يُشغّل أو يُعدّل ملف Next الأصلي المتاح، ولم يُجمع التطبيق أو تُشغّل اختبارات UI/Rust غير اللازمة.
- استُخدم Tauri CLI **2.11.5** بأمر `bundle --config src-tauri/tauri.installer.conf.json --config '{"bundle":{"useLocalToolsDir":true}}' --target x86_64-pc-windows-msvc --bundles nsis --no-sign --ci`. أدوات NSIS **3.11** وutils **0.5.3** في كاش clone المحلي، مع تحقق hashes المضمّن في Tauri. لا كاش host جديد أو Runtime installation أو تنفيذ Setup.
- `F/checkout/.../release/nsis/x64/installer.nsi` يحدد MAINBINARYNAME=bloom-next وARCH=x64 وMAINBINARYSRCPATH للـEXE أعلاه، ثم `File "${MAINBINARYSRCPATH}"`. ملف المصدر مستعاد إلى hash البداية بعد bundle. يُحفظ السجل في `local-tauri-bundle.log`.
- أدوات 7-Zip **26.06 x64** المحمولة من [المصدر الرسمي](https://www.7-zip.org/download.html)؛ ZIP/container hashes طابقت GitHub release asset digests. فُك container أدوات 7-Zip بواسطة Windows tar، ولم يُشغّل installer الخاص بالأداة أو يُثبت على host. استُخدم 7z.exe المحمول فقط للفك الساكن.

الاستدعاء الفعلي المكافئ للأحرف المسجلة في `extraction-operation.json`:

```powershell
$forensicRoot = 'E:\Mine\Work\Projects\Custom Island\bloom-next\logs\nsis-payload-forensics'
& "$forensicRoot\portable-7zip\7z.exe" x -y "-o$forensicRoot\extracted" "$forensicRoot\checkout\src-tauri\target\x86_64-pc-windows-msvc\release\bundle\nsis\Bloom Next_3.10.1-next.0_x64-setup.exe"
```

7-Zip exit code **0**، output directory `F/extracted`، NSIS-3 Unicode/LZMA:23/Solid، 8 ملفات، 37,074,032 بايت مستخرجة. 7z.exe SHA-256: `dc0493429fe28136fcb177a0e77c9875cbb3b0bff5f2f8eeba4df302e98cef76`. لا محتوى PE منشور؛ الأدلة المحلية تحت logs فقط.

## الملفات والبصمات والمقارنة

Release المرجعي: `F/checkout/src-tauri/target/x86_64-pc-windows-msvc/release/bloom-next.exe`، **35,057,664** بايت، x64، SHA-256:
`3da5035843317d994ca6453b26fcdfb5d700b1bd42e4cd23c98a7d713acaac59`.

كل المسارات التالية نسبية إلى `F/extracted`. مرشح التطبيق الوحيد هو الصف الأول؛ بقية الملفات مستبعدة من اختيار التطبيق بسبب اختلاف basename، وتظل PEs منها خاضعة لتدقيق runtime.

| المسار/الاسم | الحجم | النوع/المعمارية والدور | SHA-256 |
| --- | ---: | --- | --- |
| `bloom-next.exe` | 35057664 | PE x64، application candidate الوحيد | `9d8333ed7e5da7e43e81a8286078e0171afef4eda31f57f2f98c526afd11c293` |
| `uninstall.exe` | 79338 | PE x86، NSIS uninstaller | `09b7e3b978da0aba91b1156e50aab692297f5be5062a5881151e741cd864c2dd` |
| `$PLUGINSDIR/modern-wizard.bmp` | 26494 | non-PE bitmap، NSIS data | `3ad2dc318056d0a2024af1804ea741146cfc18cc404649a44610cbf8b2056cf2` |
| `$PLUGINSDIR/nsDialogs.dll` | 9728 | PE x86، NSIS plugin | `b1350f487692057c8ffde75dcc55287a52a3272240d4d4912f24464b27551fc0` |
| `$PLUGINSDIR/nsis_tauri_utils.dll` | 34304 | PE x86، NSIS plugin | `5ba143b5db4a87d32d6e7802e033330aae56cbceabe0d1e3ba41948385ad4709` |
| `$PLUGINSDIR/StartMenu.dll` | 7680 | PE x86، NSIS plugin | `fe330320459637d8dd2b5d84d07925c38ec264152ffd3b1760a4d44d76536caa` |
| `$PLUGINSDIR/System.dll` | 12288 | PE x86، NSIS plugin | `8b4c47c4cf5e76ec57dd5a050d5acd832a0d532ee875d7b44f6cdaf68f90d37c` |
| `$TEMP/MicrosoftEdgeWebview2Setup.exe` | 1846536 | PE x86، Microsoft bootstrapper حسب packaging provenance | `10fd2720374297d03886c70bb3ef26dcdf985d55b30ef885da05233037fa0375` |

حزمة NSIS التحليلية نفسها **14,932,298** بايت، SHA-256 `90ca9bbbdfc72e9ec8e4bdcaa256977085957108350bedd821fe2ee3ed435823`؛ هذه حزمة محلية غير معتمدة للتوزيع، لم تُشغّل ولم تُنشر. حجمها وhashها ليسا قيم run القديم.

علامة Tauri طولها **27** بايت، تبدأ عند offset **29,592,234** في EXE التمثيلي. الفروق الوحيدة عند offsets 29,592,258/259/260: `U→N` و`N→S` و`K→S`. لا فرق آخر ولا اختلاف حجم. بإنشاء نسخة متوقعة في الذاكرة وتحويل هذه العلامة المحددة فقط، أصبح SHA-256 المتوقع `9d8333ed...11c293` وتطابقت **كل** البايتات مع المرشح. ظل release على hash البداية؛ لا دليل على corruption أو extraction/path-mapping error في إعادة الإنتاج.

أعاد scanner القديم نفس الخطأ الأصلي على هذه الحزمة قبل التعديل. الأدلة: `real-comparison.json` و`original-gate-reproduction.json` و`verified-inventory.json` و`extraction-operation.json` و`corrected-real-audit.json`.

## التصحيح والحماية

- `nsis-payload-identity.mjs` يحصر القاعدة في CLI **2.11.5**، ويشترط علامة UNK واحدة وعدم وجود NSS مسبقًا، ويشتق صورة NSIS المتوقعة في **نسخة ذاكرة** فقط. لا يُعدّل release أو candidate ولا يمحو bytes عند المقارنة. unknown producer/marker، zero/multiple candidates، أي byte/size/hash difference خارج التمثيل المحدد، وfailed/incomplete extraction تبقى محظورة. لا مقارنة filename-only ولا قبول arbitrary hash mismatch.
- report يحفظ expected release path/size/hash وexpected NSIS hash، inventory كاملًا لكل الملفات بما فيها non-PE، architecture/type/role وcandidate decision، candidate count/paths، شرط الفشل المحدد ومقارنة byte ranges/counts دون نشر المحتوى الثنائي.
- `windows-runtime-audit.mjs` يحتفظ بالتشخيص ضمن payloadIdentity حتى عند الرفض، ويفحص **المرشح المضمّن الحقيقي** كـapplication، وrelease المستعاد كـunbundled-release، وsetup وباقي PEs المستخرجة. تصنيفات VCRUNTIME/MSVCP/unknown وnormal/delay parser لم تُغيّر.
- PowerShell يحفظ nsis-extraction.json قبل/بعد الأداة: version/hash/arguments/output directory/exit، setup hash وrelease hash، وhash/سطور تعريف الإدخال من installer.nsi. حتى عند exit غير صفري يستدعي التشخيص ثم يرفض التوزيع. JSON/logs الحالية تُرفع كتشخيص مستقل عن نجاح Setup artifact؛ workflow والاحتفاظ سبعة أيام لم يتغيرا.
- Signature checks تشمل base والـshipped payload وsetup. `manifest.executableSHA256` أصبح hash EXE المضمّن، و`releaseExecutableSHA256` يعرّف الملف المستعاد؛ runtimeAudit.payloadIdentity يشرح الربط الموثق بينهما. Git/input hashes وidentity/hooks/shared lock وautostart-off محفوظة.

## التحقق المحلي والحالة

**27 focused Node tests PASS**: 10 payload discovery/matching، 12 runtime، 5 installer. تشمل zero/one/multiple candidates، same-name wrong hash، byte/size mismatch، unchanged UNK rejection، unreviewed producer/marker، Unicode/Windows separators/case، complete 8-file inventory، extraction failures وCLI exit 1 مع hashes/count/condition محفوظة. **2 workflow policy/YAML tests PASS**؛ PowerShell AST وInstaller CheckOnly وdiff/secrets/scope PASS. لم تُشغّل full frontend/Rust/application suites غير اللازمة.

Real NSIS extraction comparison **PASS** وفق القاعدة المصححة. حراسة runtime بقيت **FAIL** للتطبيق التمثيلي المحلي بسبب VCRUNTIME140 وVCRUNTIME140_1 الفعليتين؛ ليس هذا PE الخاص بـCI ولا توجد claim بمتطلبات CI الحالية. setup وبقية NSIS/plugins/bootstrapper PEs اجتازت المصنّف كما هو؛ لم يُعدّل للسماح بتبعية جديدة. لا قبول للحزمة التحليلية أو للتثبيت/التشغيل/الإزالة.

الملفات المعلقة: `.github/ci/windows-installer.ps1`، `.github/ci/INSTALLER_README_AR.md`، `scripts/windows-runtime-audit.mjs`، `scripts/windows-runtime-audit.test.mjs`، `scripts/windows-installer.test.mjs`، `AGENTS.md`، `HANDOFF.md`؛ والجديدة `scripts/nsis-payload-identity.mjs`، `scripts/nsis-payload-identity.test.mjs`، وهذا التقرير. الفرع وHEAD كما هما، index فارغ؛ لا تغييرات protected app/config/lock/workflow أو Custom. لا commit/push/rerun أو تنفيذ Setup أو Registry/autostart/host changes.

الـpush التصحيحي مبرر بعد موافقة منفصلة: تغير المقارنة مبني على producer code وNSIS compilation/extraction حقيقي واختبارات رفض دقيقة؛ وليس محاولة CI تخمينية. يلزم CI لاحق لتوثيق PEs الجديدة ومرحلة التوزيع كاملة. لا يمكن الادعاء باستعادة hashes ملفات run القديم الثمانية.
