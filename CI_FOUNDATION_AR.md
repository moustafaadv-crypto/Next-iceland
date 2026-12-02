# BLOOM NEXT — GITHUB ACTIONS CI/CD FOUNDATION

> سجل تاريخي لمسار EXE الأول. اعتبارًا من 2026-12-02 يستبدل job البناء ذلك الأثر بمُثبّت NSIS تجريبي مستقل؛ تبقى validation وإصلاح BUN_TMPDIR كما هما. راجع [الخطة الحالية والمتطلبات](WINDOWS_INSTALLER_CI_AR.md). العبارات أدناه عن حظر installer تصف مرحلة Foundation السابقة.

2026-12-01 — **LOCAL PREPARATION COMPLETE / REMOTE CI NOT RUN**

## 1. البنية الحالية — متحقق منها

التطبيق ما زال React 19 / TypeScript 5.9 / Vite 7 مع **Rust 2021 + Tauri v2.11 وWin32**. مدير الحزم Bun 1.4.0؛ `bun.lock` للجذر و`src-tauri/Cargo.lock` لـRust. الموقع `website/` مستقل ويستخدم npm وlockfile خاصًا به؛ لم يتغير. Rust package/library يحتفظان بالأسماء الموروثة، والـbinary هو `bloom-next.exe`.

الهوية `Bloom Next / com.bloomcustom.next`، والواجهة من `dist`، و`bundle.active=false`، وupdater inactive/endpoints فارغة. `bundle.targets=nsis` وpublisher الموروث لا يمنحان إذنًا بالتغليف؛ pipeline الجديدة لا تستدعي bundler. حراسة ملكية Desktop وNotch/Dock ومصادر M0–M4 لم تتغير.

الجهاز لديه أدوات موجودة: Bun **1.4.0**، Node **24.14.1**، rustc/cargo **1.99.1** وhost `x86_64-pc-windows-msvc`. لم نثبت dependencies أو development tools على المضيف. التثبيت الموصوف في YAML يحدث فقط على GitHub-hosted runner عند تشغيل معتمد لاحقًا.

المستودع المحلي على `next`، HEAD `a5b91417630394af6b4c44a51581a0c6114a9501`. فحص `ls-remote` للقراءة فقط أكد نفس SHA لـremote `next-publish/main` والفرع الافتراضي `main`؛ فرع `ci/windows-foundation` غير موجود عند الفحص. `origin` ما زال مرجع المصدر القديم؛ لم تتغير remotes أو refs. تغييرات M0–M4 غير committed، وبالتالي **ليست ضمن المصدر المنشور الحالي**.

## 2. ما أُعيد استخدامه وما تغير

| العنصر | القرار |
| --- | --- |
| `quality.yml` | الاحتفاظ بالـtriggers والـwebsite/Rust jobs؛ تغيير خطوة Bun فقط لتشغيل كل ملف TS في عملية مستقلة، كما في `next.ps1`، لتجنب تصادم window mocks المعروف |
| `build-custom-installer.yml` | محفوظ تمامًا بحالة `if: ${{ false }}` الموجودة؛ لا installer أو upload خاص بـCustom من Next |
| `dependency-audit.yml` | محفوظ؛ audit منفصل بجدوله/triggers الحالية، وليس بوابة build جديدة أو release job |
| build الخاص بـCustom | قراءة فقط للاستفادة من Bun وRust/cache وartifact pattern؛ لم يُنسخ مسار NSIS أو اسم حزمة Custom |
| native Release السابق | الاستفادة من طريقة البناء المجربة: frontend صريح ثم Cargo مع `tauri/custom-protocol` لتضمين dist. الـEXE التاريخي ليس artifact ناتجًا من workflow الجديدة |

## 3. تصميم GitHub Actions

الملف `.github/workflows/bloom-next-windows-ci.yml` يحتوي jobين على **GitHub-hosted `windows-2022` x64**، وهو runner رسمي مدعوم. لا self-hosted runner. المرجع: [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).

**validate**: يتحقق أولًا من المستودع والفرع المسموحين، ثم checkout بدون حفظ credentials، وأدوات مثبتة بإصدارات محددة، و`bun install --frozen-lockfile --ignore-scripts` على runner. يشغّل frontend/typecheck، 17 ملف TS كلٌ في عملية مستقلة، Node tests، Cargo check وClippy all-targets وRust tests مع `--locked`. لا `--ignored` ولا تشغيل GUI. جميع الفحوص مطلوبة؛ الفشل يُرجع job failure، حتى عند وجود تقرير JUnit failed مع exit=0. تقارير JSON/JUnit/logs وGitHub step summary توضح النتائج والأعداد. إذا فشل setup قبل السكربت، تبقى نتيجة خطوة GitHub وسجلها مرجعًا؛ غياب ملف report لا يصير PASS.

**build**: يعتمد على نجاح validate لنفس event commit، ويعمل في checkout مستقل نظيف. يعيد بناء frontend، ثم:

```text
cargo build --release --bin bloom-next --target x86_64-pc-windows-msvc --features tauri/custom-protocol --locked
```

يُفحص PE x64 و`NotSigned`، وتطابق commit مع `GITHUB_SHA`، ونظافة checkout وثبات lockfile inputs. الـscript لا يستدعي EXE المنتج. لا يرفع package إذا فشل البناء أو فحص السلامة. تشخيصات الفشل تُحفظ منفصلة عن test package الناجحة.

الأدوات المثبتة في هذه pipeline: Bun **1.4.0**، Node **24.14.1**، Rust **1.99.1**، هدف MSVC x64. تم التحقق من وجود channel Rust الرسمي ومن مراجع Actions؛ جميع `uses` مثبتة بـcommit SHA كامل، ومنها peeled commit للوسم annotated في Rust cache. الـmanifest يسجل Rust/Node/Bun، OS/image version وVisual Studio/MSVC عند توفر أدوات اكتشافها. image وMSVC ومصادر الشبكة تتغير بمرور الوقت؛ **هذا ضبط للمدخلات وليس ضمان bit-for-bit reproducibility**.

التخزين المؤقت: Bun package cache بمفتاح OS/arch/version/lock hash؛ لا node_modules cache. Rust cache منفصل للـvalidation والـRelease ويأخذ toolchain/manifest inputs في الحسبان. الكاش تحسين سرعة، ولا يحل محل `--locked` أو frozen install. artifact retention محددة **7 أيام**؛ سياسة/حصة cache مستقلة.

## 4. التشغيل المعتمد وقيود triggers

أول تشغيل مقترح عبر **push معتمد صراحةً إلى `ci/windows-foundation`**؛ workflow الجديدة تستمع لهذا الفرع فقط ولا تضيف PR أو main-push trigger للبناء. الـguard يرفض repository/ref غير المعتمدين. كل push لاحق إلى هذا الفرع يشغّلها أيضًا؛ تقييد من يستطيع push يحتاج سياسة branch/review يضبطها المالك منفصلًا إذا أراد.

يوجد `workflow_dispatch` مع `confirm_test_run=true` واشتراط نفس test branch. لكن GitHub يشترط وجود ملف workflow في **default branch** لبدء dispatch؛ رفعه لفرع الاختبار وحده لا يحقق ذلك. لذلك push trigger يحل bootstrap الأول، ثم إدخال workflow إلى main لمراجعة لاحقة اختيارية إذا أُريد manual dispatch. [توثيق GitHub للتشغيل اليدوي](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow).

إعدادات Actions الفعلية، allowed actions، branch protection، صلاحيات المالك، minutes/storage budget وقواعد المؤسسة **NOT VERIFIED**؛ `gh` غير متاح في PATH المفحوص ولم تُغير remote settings. تحقق من هذه السياسات قبل أول تشغيل. الـworkflows القديمة تحتفظ بالـtriggers الحالية؛ PR أو push إلى main قد يشغل quality/audit الموجودة، لذلك لا تُنشئ PR دون إدراك ذلك.

## 5. artifact ومتطلباتها

اسم artifact يتضمن commit وrun ID وattempt. GitHub يوفر تنزيلها كأرشيف؛ لا nested installer أو ZIP updater. المحتويات الوحيدة:

- `bloom-next.exe`: Release x64، Rust/Tauri مع frontend مضمّن، unsigned.
- `manifest.json`: هوية وإصدار المصدر، commit/ref/run، tools/image، target/profile/features، lock hashes وhashes للـpayload، وحالة interactive QA **NOT VERIFIED**.
- `SHA256SUMS.txt`: hashes للملفات الأخرى بما فيها manifest، دون self-hash دائري.
- `TEST_ARTIFACT_README_AR.md` و`LICENSE`.

لا DLLs أو runtime installers أو signing keys أو إعدادات مستخدم أو logs شخصية في test package. تقارير CI artifacts منفصلة وبقوائم ملفات صريحة؛ مجلد test temp لا يُرفع. [توثيق upload-artifact والاحتفاظ/الـdigest](https://github.com/actions/upload-artifact).

الـEXE **ليس portable مضمونًا**: يحتاج Microsoft Visual C++ v14 x64 متوافقًا مع MSVC المستخدم، وWebView2 Runtime صالحًا ومتاحًا للمستخدم. إعداد `embedBootstrapper` الموجود تحت bundling لا يضمّن WebView2 في Cargo EXE الخام. لا تثبيت أو repair تلقائي من هذه pipeline. راجع [VC++ الرسمي](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/) و[WebView2 distribution](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution).

test artifact لا توفر توقيع إنتاج أو upgrade/uninstall أو autostart/deployment/installer validation. الـhash يثبت سلامة البايتات مقارنة بالقيمة الموثوقة، ولا يحوّل الحزمة غير الموقّعة إلى إصدار إنتاج معتمد. سجل Run URL وcommit والـartifact digest من GitHub وقارن SHA-256 بعد التنزيل.

## 6. التحقق المحلي الفعلي

شُغّل helper الجديد **Validate -Offline** باستخدام أدوات/dependencies موجودة، مع TEMP/TMP للعملية فقط داخل logs، دون تشغيل المنتج أو تعديل test source:

| الفحص | النتيجة |
| --- | --- |
| TypeScript/Vite frontend | **PASS** |
| TypeScript، 17 عملية منفصلة | **116 passed / 0 failed** |
| Node + JUnit | **53 passed / 0 failed** |
| Rust | **197 passed / 0 failed / 2 ignored** |
| Cargo check | **PASS — locked/offline** |
| Clippy all-targets | **PASS** مع 19/15 warnings بالملخص المحلي، منها hard-link fallback البيئي والتحذيرات الموروثة؛ لا `-D warnings` أو إخفاء للتحذيرات |
| الحساب الإجمالي | **22 required check stages / 22 PASS** |
| YAML parse / safety assertions | **PASS** باستخدام Bun.YAML؛ branch/jobs/permissions/pins/retention وlegacy installer guard |
| PowerShell AST syntax | **PASS — 0 errors** |
| اختبارات فشل helper | **PASS**: exit 7 يفشل؛ JUnit به failure يفشل حتى لو exit 0؛ missing-tool يوقف دون تثبيت؛ dirty Build يرفض قبل compile/package |
| diff check والحفاظ | **PASS**؛ 436 ملف Next سابقًا محفوظة عدا ملفات CI/handoff الثلاثة المقصودة، و300 ملف Custom متطابقة؛ صفر ملفات مفقودة |
| actionlint / GitHub schema execution | **NOT RUN**؛ actionlint غير متاح ضمن الأدوات المكتشفة ولم يُنزّل. YAML parser ليس مدقق GitHub كاملًا؛ راجعت مواضع contexts أيضًا مقابل توثيق GitHub |
| job Build/packaging على runner نظيف | **NOT RUN**؛ dirty checkout الحالي مرفوض عمدًا، ولا package جديدة أو remote Release جرى إنشاؤها |
| GitHub Actions run | **NOT RUN**؛ لا ادعاء نجاح remote CI |

أول محاولة helper محلية وجدت جميع الاختبارات ناجحة لكن reader افترض عنصر testsuite في تقرير Node؛ سجّلت FAIL ولم تخف الخطأ. صُحح قارئ JUnit ليعد testcase مرة واحدة، ثم نجح التشغيل النهائي الكامل. لم تتغير اختبارات التطبيق لجعل النتائج تمر. full cargo fmt لم يُعد، ومشكلته التاريخية في `bluetooth.rs:454` ما زالت خارج هذا النطاق؛ لم نضف بوابة format معروفة الفشل ثم نتجاهلها.

السجل النهائي `logs/windows-ci/local-foundation-validation-v2/results.json` و`summary.md`، مع XML/logs لكل suite. فحوص الفشل في `logs/windows-ci/negative-check-smoke/` و`dirty-build-guard-v2/`؛ فشلها المصطنع هو النتيجة المتوقعة للاختبار، وليس فشلًا مخفيًا للتطبيق.

## 7. طبقتا التحقق واستهلاك artifact لاحقًا

CI تغطي compilation وstatic analysis وmocked/pure tests وسلامة artifact. Windows unit tests الحالية تحظر adapters الحقيقية للـLauncher/hotkeys/Shell في test builds، والاختباران ignored المتعلقان بـWebView/tray لا يُفعّلان هنا. أي نجاح CI لا يقبل M5 تلقائيًا.

الـQA التفاعلي ما زال مطلوبًا: Notch/Dock، actual hotkeys والتعارض/cleanup، focus/lifecycle، بدء WebView2، Taskbar/AppBar/watchdog/restart/crash، تطبيقات مثبتة وتشغيلها، fullscreen، multi-monitor/mixed DPI، وCPU/RAM/handles/repeated cycles. الحالة Native الحالية مستقلة: M5 توقفت عند اكتشاف WebView2 غير المتسق داخل Sandbox؛ انظر `M5_VC_RUNTIME_QA_AR.md`.

للاستهلاك لاحقًا: VM Windows معتمدة أو جهاز اختبار مخصص تفاعليًا، تنزيل artifact من run/commit المعروفين، التحقق من الـhash، ثم نقل readonly إلى الضيف مع export محدود وشبكة/Clipboard redirection معطلتين. تُثبت المتطلبات الرسمية بموافقة مناسبة ويُتحقق من API/registration، ويُختبر **نفس EXE دون rebuild**. ابدأ بملكية Desktop وخطة recovery ثم watchdog قبل ميزات Launcher. احفظ الأدلة ومواصفات VM/runtime والدقة/الشاشات قبل التخلص من الضيف. لا self-hosted runner على الجهاز اليومي، ولا QA على جلسة Custom. اختبارات hardware غير المُمارسة تظل **NOT VERIFIED**.

## 8. الأمن ومخاطر المستودع

`contents: read` فقط، checkout credentials غير محفوظة، Actions SHA-pinned، ولا production secrets أو signing/release/deployment/installer commands. لا `pull_request_target` أو `workflow_run` لجلب محتوى غير موثوق. البناء بعد بوابة validation لنفس commit. native dependencies/build.rs وthird-party actions تظل supply-chain risk؛ التشغيل محصور في snapshot مراجع وrunner مؤقت بلا أسرار إنتاج. تحديث pins أو الأدوات يحتاج مراجعة جديدة.

الحزمة والتقارير في GitHub تخضع لوصول المستودع وسياسة retention والحصص؛ ليست قناة private مضمونة أو توزيعًا معتمدًا. source hash وCI logs لا تعوض Authenticode أو interactive acceptance. cancellation عند push جديد يمنع تراكم builds القديمة، وقد ينهي run دون reports كاملة؛ حالته cancelled، وليست PASS.

التغييرات المحلية السابقة كثيرة ومملوكة للمستخدم؛ commit workflow وحده سيختبر source المنشور القديم، وقد يغيب Launcher/M0–M4 من run. لا يجوز الادعاء أن CI اختبر working tree غير المنشور.

## 9. الملفات والمزامنة

الجديد: `.github/workflows/bloom-next-windows-ci.yml`، `.github/ci/windows-ci.ps1`، `.github/ci/TEST_ARTIFACT_README_AR.md`، وهذا التقرير. المحدث: خطوة TS في `.github/workflows/quality.yml`، وقواعد CI في `AGENTS.md` وملخص `HANDOFF.md`. legacy installer وdependency audit وproduction config/lockfiles وBloom Custom محفوظة.

الفحص النهائي: **7 ملفات مقصودة** (4 جديدة و3 محدثة)، مصدر M0–M4 محفوظ، وCustom بملفاته الـ300 متطابق ويستمر بالعمليتين 36364/36936. الفرع/HEAD لم يتغيرا؛ `git status` يحتوي 55 مدخلًا تشمل العمل السابق. `logs/ci-foundation-preservation-final.json` و`ci-foundation-git-status.txt` و`ci-foundation-diff-check.log` تحفظ الأدلة. إحصاء `git diff` مقابل HEAD يشمل تغييرات M0–M5 السابقة؛ لا يُنسب كله لهذا العمل.

خطة المزامنة **لم تُنفّذ**: مراجعة diff/قائمة الملفات اللازمة للمصدر المتماسك بما فيها untracked M0–M4، استثناء tools/logs/targets/user data، إعادة قراءة remote HEAD، ثم بموافقة صريحة إنشاء فرع اختبار، staging للملفات المعتمدة فقط، commit مع attribution حسب AGENTS، ثم push إلى الوجهة المحددة `next-publish` وref `HEAD:refs/heads/ci/windows-foundation` دون force. هذا الـpush سيشغّل workflow، فلا يُعامل كعملية رفع خاملة. `origin` لا يستخدم للنشر. لا merge إلى main ضمن هذا الاقتراح الأول.

## 10. الموافقات المنفصلة قبل أول run

1. اعتماد snapshot المصدر وملفات M0–M4/CI المراد نشرها، ثم التصريح بالـbranch/staging/commit؛ لا `git add -A` أعمى.
2. التصريح بالـpush المحدد إلى test branch **وبأول GitHub-hosted CI run** وما يستهلكه من minutes/storage وما يحفظه من artifacts لمدة 7 أيام.
3. إذا كانت Actions أو actions المستخدمة محجوبة: موافقة المالك على تغييرات إعدادات المستودع/المؤسسة المطلوبة. هذه السياسات لم تُغير أو تُختبر هنا.
4. إذا أُريد dispatch: اعتماد منفصل لإدخال تعريف workflow إلى default branch، ثم dispatch على test branch مع confirmation؛ لا يُفترض أن نشرها لفرع جديد يكفي.
5. استهلاك artifact في QA التفاعلي يحتاج البيئة المعتمدة وموافقات متطلباتها؛ إصلاح WebView2 ما زال غير معتمد. إعداد test runner مخصص أو أي release/signing/installer لاحقًا يحتاج مهمة وموافقة منفصلتين.

**التوصية:** مراجعة الملفات المحلية ثم اعتماد نشر snapshot متماسك إلى فرع الاختبار. التوقف الآن قبل commit/push/remote execution؛ لا قبول Launcher MVP مستنتج من هذا العمل.
