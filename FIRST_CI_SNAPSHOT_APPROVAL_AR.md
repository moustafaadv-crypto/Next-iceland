# BLOOM NEXT — FIRST CI SNAPSHOT APPROVAL REPORT

2026-12-01 — **READY FOR COMMIT & FIRST CI PUSH** بعد تصحيحات التوثيق النهائية؛ لا إذن ضمنيًا بتنفيذ commit أو push.

## القرار

ملفات Native M0–M4 والاختبارات والـCI موجودة ومتصلة، وفحص استقلال المصدر نجح في المراحل الموضحة أدناه. كانت المراجعة الأولى REVISE BEFORE PUSH بسبب وصف Launcher القديم وأمر Bun المجمع في README. **حُلّ السببان في مهمة التصحيح النهائية:** README يوضح CODE COMPLETE مقابل M5 BLOCKED، ويوثق تشغيل كل ملف TypeScript في عملية مستقلة. لم يتغير كود التطبيق أو بنية الاختبارات أو workflows أثناء التصحيح.

الجاهزية تخص snapshot وأول CI فقط؛ **M5 Native acceptance ما زالت BLOCKED / NOT YET VERIFIED**. لا قبول للـLauncher MVP ولا بدء runtime QA أو تنفيذ Clipboard/Core UX ضمن هذه المهمة.

## 1. حالة Git المتحققة

| البند | الحالة |
| --- | --- |
| الفرع | `next`؛ لم يُنشأ test branch |
| HEAD الكامل | `a5b91417630394af6b4c44a51581a0c6114a9501`، تحقق حديث وليس افتراضًا من التقرير السابق |
| tracking | `next` يتتبع `next-publish/main`، ولا commits محلية بعده |
| remote المباشر | HEAD/default=`main` ونفس SHA؛ `ci/windows-foundation` غير موجود عند فحص ls-remote |
| origin | مرجع Atomic-Spheres الأصلي؛ لا يُستخدم للدفع إلى Next |
| التغييرات عند بداية المراجعة | **17 tracked modified + 43 untracked files = 60 ملفًا**؛ العرض المختصر يجمع بعض المجلدات |
| index | **0 staged**؛ لا stage/commit/push أو إنشاء refs خلال المراجعة |
| الملفات المضافة بالمراجعة | هذا التقرير فقط داخل ملفات المصدر؛ قوائم/نتائج/نسخ المراجعة artifacts محلية غير مقترحة للنشر |
| Git safety | لا reset/clean/stash/rebase/force checkout أو تعديل history |

الحالة بعد تصحيح التوثيق: **18 tracked modified + 44 untracked = 62 ملفًا** مقترحًا للـcommits؛ الفرع `next` وHEAD وtracking دون تغيير، وindex فارغة. الملفان اللذان تغيرا في مهمة التصحيح وحدها هما `README_NEXT_AR.md` وهذا التقرير. فحص remote read-only أكد main عند نفس HEAD وفرع الاختبار غير موجود.

المصدر المنشور الحالي يحتوي setup Next ومعمل UX القديم، ولا يحتوي تعديلات Native غير committed. دفع CI وحدها سيختبر نسخة مختلفة عن المقصودة. لا local commits سرية مطلوب اختيارها أو نقلها؛ التغيير المقترح هو محتوى working tree المراجع.

## 2. اكتمال المصدر واختبار الاستقلال

بُني مرشح A من `git archive HEAD` ثم overlay **الـ50 ملفًا المحددة فقط**، دون استخدام index أو إنشاء commit. يحتوي **432 ملف مصدر**، دون `.git` أو `.next-tools.local.json` أو `.tools` أو الإعدادات الشخصية. نُقل محتوى المرشح إلى مجلد مراجعة خارج شجرة المشروع لمنع الرجوع إلى node_modules الأصلية؛ المصدر الأصلي لم يتغير.

استُرجعت **135 package** وفق `bun.lock` و`--frozen-lockfile --ignore-scripts --backend copyfile` في node_modules جديدة. الكاش السابق لم يكن كاملًا؛ جرى restore من npm للإصدارات المقفلة في نسخة المراجعة فقط، ثم استُخدم الكاش الناتج دون شبكة للنسخة الخارجية. لم تُضف dependencies أو تعدّل lockfiles أو تُثبت أدوات نظام.

اكتُشف أن TypeScript يستطيع رؤية ambient types في مجلد مستخدم أب، لذلك لم أعتمد نجاحه الافتراضي وحده: فحص types مع حصر `typeRoots` داخل المرشح نجح، وقائمة الملفات المقيدة بلا مدخلات خارجية. حارس Node وفحص Vite module graph تحققّا من **2390 module** داخل المرشح، **0 external inputs**. هذه قيود تحقق إضافية؛ لا تغيير لإعدادات الإنتاج لجعل الاختبار يمر.

Cargo استخدم registry/dependency build cache كما يمكن أن تفعل CI، في target منفصل، مع استبعاد نواتج Bloom من النسخة المنسوخة وإعادة بناء project crate من مسار المرشح. لا path/git dependencies خارجية في Cargo inputs؛ مصادر lockfile registry فقط. الأدوات الموجودة أُشير إليها ببيئة عملية الفحص، وليست ملفات مصدر مطلوبة للنشر. full all-platform `cargo metadata --offline` احتاج crate Android غير مستخدمة على Windows؛ لم يُستخدم ذلك كعطل Windows أو كدليل نجاح شامل لكل المنصات.

| تحقق مستقل | النتيجة |
| --- | --- |
| frozen fresh frontend dependency restore | PASS؛ lockfiles محفوظة |
| frontend/typecheck | PASS |
| ambient types محصورة في المرشح | PASS؛ لا اعتماد لازم على تعريفات المجلد الأب |
| Vite/Node input fence | PASS؛ 2390 مدخلًا / صفر خارجي |
| TypeScript tests، عمليات منفصلة | **116 pass / 0 fail** |
| Node tests | **53 pass / 0 fail** |
| Cargo check | PASS locked/offline |
| Rust tests | **197 pass / 0 fail / 2 ignored** |
| Clippy all-targets | PASS مع تحذيرات موروثة؛ لم تُخف أو تتحول إلى -D warnings |
| Native Release x64 | **PASS — 6m 49s، 7 compiler warnings؛ host MSVC x64، tauri/custom-protocol، لا تشغيل EXE** |
| تغير ملفات A أثناء الفحص | 0 من 432 ملفًا في المقارنة المسجلة |
| GitHub execution | NOT RUN؛ لا تدّعي هذه المراجعة نجاح runner remote |

المرشح تصدير ملفات قابل للبناء، **وليس Git commit نظيفًا فعليًا** لأن إنشاء commit ممنوع في هذه المهمة. بعد التصحيح والموافقة، checkout نظيف للـcommit المعتمد على GitHub يبقى اختبارًا مطلوبًا. CI helper بشرط RequireCleanCheckout لم يُجبر على قبول working tree الحالية، ولم تُعدّل الحراسة لتجاوزها.

موارد HTML/Vite الخمسة والـicons/public assets والـcapabilities وملفات Rust modules موجودة. `dist` و`src-tauri/gen/schemas` مخرجات يولدها البناء؛ لا ينبغي نسخها من الجهاز أو stage لها. إعادة بناء معمل UX الاختيارية التي تشير إلى sibling قديم ليست مسار بناء تطبيق Next أو CI الحالية.

### حصيلة المراجعة النهائية

التحقق المستقل انتهى بـ**26 check / 26 PASS**. بعد إضافة B إلى نسخة المراجعة، تغير AGENTS/HANDOFF فقط من الملفات الموجودة سابقًا ولم يتغير أي production input؛ إعادة تأكيد Release نجحت أيضًا. الـEXE فُحص قراءةً فقط: PE machine=8664 وNotSigned، ولم يُشغّل. لا Cargo ancestor/home config path overrides رُصدت.

الـmanifest التاريخي للمراجعة الأولى يغطي **441 ملفًا**؛ المقارنة normalized Git blobs بين المرشح والملفات المحددة وقتها: **0 mismatch**. لم يتغير أي من **440 ملف Next السابق** أو **300 ملف Custom** خلال تلك المراجعة؛ الإضافة المصدرية الوحيدة كانت هذا التقرير. هذه نتيجة تاريخية لا تعني أن نسخة المرشح الخارجية أُعيد بناؤها بعد تصحيح README.

المصدر النهائي موثق في `logs/final-pre-push/source-manifest.json`: نفس **441 مسارًا**، مع hashes الحالية وGit-normalized blob IDs وفروق التوثيق عن المرشح التاريخي. README والتقرير فقط تغيرا منذ بداية مهمة التصحيح؛ لا ملف source/workflow مفقود ولا تغيير في مدخلات البناء التنفيذية. لا نعيد تسمية hashes المرشح القديم باعتبارها المحتوى الجديد؛ المرشح الخارجي بقي دون تعديل. لم تُعَد builds المكلفة لتغيير Markdown فقط.

الأدلة: `logs/first-ci-review/candidate-manifest.json`، `commit-A-manifest.json`، `commit-B-overlay.json`، `independent-results-v2/independent-summary.json`، `review-release.json`، `final-release-confirm.log`، `workflow-security.json`، `security-scan.json`، `cargo-config-audit.json`، `preservation-final.json` و`git-status-final.txt`. قوائم pathspec توثيق محلي فقط؛ ليست staged. `git diff --check` وPowerShell syntax/YAML assertions ناجحة؛ actionlint/GitHub execution غير منفذين.

## 3. الملفات حسب المراحل

| المجموعة | العدد الحالي في A | المحتوى |
| --- | ---: | --- |
| M0 | 5 | runtime identity/ownership، shutdown bridge، guard installer، اختبارات وتقرير M0 |
| M1 | 13 | hotkey policy/service/tests، Settings controls/status، close-save barrier، schema والتقرير |
| M2 | 14 | lifecycle/native/window، HTML/Vite/capability/template، shell/session/styles والاختبارات |
| M3 | 10 | catalog scan/shared cache/projection/IPC، Arabic search/controller/tests/benchmark والتقرير |
| M4 | 6 | checked shared Shell engine، launch gate/controller، Dock wrappers والتقرير/الاختبارات |
| wiring مشترك M0–M4 | 1 | `src-tauri/src/main.rs`؛ يُحفظ مع بقية التنفيذ لا منفردًا |
| prerequisite لاختبارات المصدر | 1 | تعديل quality لتشغيل TS files منفصلة |
| توثيق الحالة المصحح | 1 | `README_NEXT_AR.md`؛ إجمالي A النهائي 51 ملفًا |

كل ملفات source/tests غير المتتبعة المطلوبة داخل قائمة A؛ ليست dependencies خارجية يجوز نسيانها عند stage. milestone grouping تصنيف رئيسي؛ بعض الملفات مثل main.rs/state.rs/shell main تشترك في أكثر من مرحلة. فصل M0–M4 إلى commits تاريخية مصطنعة سيصنع مراجع ناقصة؛ أوصي بوحدة تنفيذ واختبارات واحدة.

## 4. الملفات المحمية وحدود الإثبات

- ملفات Notch/Dock/Overlay UI وcomponents وdock geometry/extras و`utils.rs`/multi-monitor لا تحتوي diff مقابل HEAD في نطاق الملفات المفحوص. لا تنفيذ لتحسينات Core UX الخمسة.
- **لا أصف كل سلوك Dock بأنه runtime-verified:** `services.rs` تغير عمدًا في scanner المشترك لـM3، و`commands.rs`/app_launch في مسار التشغيل المشترك لـM4. الواجهات والسياسات لها اختبارات، لكن عدم الانحدار Native يحتاج M5. ملفات الواجهة ثابتة لا يعني أن جميع المسارات المشتركة لم تتغير.
- `BloomSingleInstance` باقٍ كحجز Desktop، بعد Next-specific ownership وقبل console/workers/Tauri؛ مسارات cleanup محفوظة. اختبارات الحراسة موجودة.
- hotkey default هو `enabled=false`، وغياب setting يفك إلى false. لا نافذة Launcher تُنشأ عند startup؛ template مخفي create=false/focus=false.
- لا تطوير Clipboard جديد: plugin/Shelf القديمان موجودان في baseline، وcapability الجديدة للـLauncher تمنح event listen/unlisten فقط. audit MD الخاص بـCore UX ليس implementation.
- Bloom Custom تُقرأ للحفاظ فقط؛ ملفاتها الـ300 تُقارن بالحفظ. لا تشغيل Next أو M5 runtime أو تغيير إعدادات/تثبيت Custom في هذه المهمة.

## 5. تدقيق كل workflows وأثر أول push

| الملف | triggers | أثر push إلى test branch | الصلاحيات / artifacts |
| --- | --- | --- | --- |
| bloom-next-windows-ci.yml | push فقط `ci/windows-foundation`؛ dispatch مؤكد وعلى نفس ref | **هو المتوقع أن يبدأ** validate ثم build عند نجاحها | contents:read؛ persist credentials=false؛ artifacts 7 أيام |
| quality.yml | push إلى main؛ pull_request؛ dispatch | لا يبدأ لمجرد هذا push؛ يبدأ عند PR/main لاحقًا | contents:read؛ frontend/Rust/website؛ لا نشر |
| dependency-audit.yml | PR بمسارات محددة؛ schedule؛ dispatch | ليس بسبب هذا push؛ schedule على default مستقل عن الحدث | contents:read؛ cargo-audit أداة تحقق؛ لا build/release artifacts |
| build-custom-installer.yml | dispatch فقط | لا يبدأ من push، وjob في المرشح **if:false** قبل الخطوات | contents:read؛ تعريف upload NSIS/14 يوم موجود لكن غير قابل للتنفيذ في هذا job المعطل |

كل actions في الملفات الأربعة مثبتة بـSHA كاملة. لا production secrets references أو contents:write أو release/deployment/pull_request_target/workflow_run trigger. لا إنشاء GitHub Release. حزمة الاختبار لا تستخدم bundler ولا signing secrets، ومحتواها allowlist: EXE unsigned وmanifest وSHA256SUMS وREADME artifact وLICENSE. التقارير منفصلة، ولا يُرفع test temp أو user settings أو node_modules أو PDBs أو installer runtimes.

فحص checksums بملفات اصطناعية تحقق أن SHA256SUMS تغطي الملفات الأخرى فقط، بلا self-entry أو hash mismatch؛ لا EXE شُغلت. pattern scan على 440 ملفًا لم يجد token/private-key patterns أو sensitive settings filenames أو reparse/submodule inputs. هذه حدود فحص وليست ضمان كشف كل سر محتمل. public updater key الموروث ليس signing secret. بعض التقارير تسجل مسارات محلية ومعرفات ضيف لأغراض QA؛ ليست build inputs ولا تُنسخ إلى package artifact، ويُراجع نشرها كتوثيق عند اعتماد القائمة.

ملاحظة مهمة: guard installer **تغيير محلي غير منشور حتى الآن**. remote main الحالية عند HEAD القديمة ما زالت تملك تعريف installer اليدوي دون if:false؛ هذا لا يشتغل من push الفرع المقترح، ولا ينبغي dispatch له على main ضمن هذه الخطة. تعطيل تعريف default branch هناك يحتاج نشرًا/موافقة منفصلين. لا أُخفي بقاء هذا الخطر اليدوي خارج test branch.

بحسب قائمة التغييرات الحالية، PR لاحقة ستشغّل quality، بينما ملفاتها لا تطابق path filter الخاص بـdependency-audit؛ يظل الجدول الدوري مستقلًا. الـworkflows القديمة تحفظ checkout credentials الافتراضية لكن token محدود contents:read، ولا تُشغّل من أول test push. hardening لاحق ممكن؛ لا production credential مستخدم. سياسات Actions/allowed actions/branch rules/الميزانية ليست متحققة من إعدادات المالك. لا custom/self-hosted runner هنا.

GitHub يشترط وجود workflow في default branch للتشغيل بـdispatch؛ لا تعالج ذلك بتجربة main أو installer. bootstrap الأول هو push الموافق عليه إلى test branch. [GitHub manual runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)، [events/schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).

## 6. المقترح الدقيق للـcommits — غير منفذ

### A — native implementation/tests through M4

عنوان مقترح: `feat: add isolated native launcher implementation through M4`.

**51 ملفًا، تتضمن README المصحح:**

```text
.github/workflows/build-custom-installer.yml
.github/workflows/quality.yml
launcher.html
M0_SAFETY_AR.md
M1_HOTKEY_AR.md
M2_WINDOW_AR.md
M3_SEARCH_AR.md
M4_LAUNCH_AR.md
scripts/hotkeyStatus.test.ts
scripts/launcherCatalog.test.ts
scripts/launcherLaunch.test.ts
scripts/launcherSearch.bench.ts
scripts/launcherSearch.test.ts
scripts/launcherShell.test.ts
scripts/m0-safety.test.mjs
scripts/m1-hotkey.test.mjs
scripts/m2-launcher.test.mjs
scripts/pendingSaves.test.ts
SETTINGS.md
src-tauri/capabilities/launcher.json
src-tauri/src/app_launch.rs
src-tauri/src/catalog_scan.rs
src-tauri/src/commands.rs
src-tauri/src/hotkey_service.rs
src-tauri/src/hotkey_tests.rs
src-tauri/src/hotkey.rs
src-tauri/src/launcher_catalog.rs
src-tauri/src/launcher_ipc.rs
src-tauri/src/launcher_launch.rs
src-tauri/src/launcher_lifecycle_tests.rs
src-tauri/src/launcher_lifecycle.rs
src-tauri/src/launcher_native.rs
src-tauri/src/launcher_window.rs
src-tauri/src/main.rs
src-tauri/src/runtime_identity.rs
src-tauri/src/services.rs
src-tauri/src/state.rs
src-tauri/tauri.conf.json
src/launcher-shell/catalog.ts
src/launcher-shell/launch.ts
src/launcher-shell/main.tsx
src/launcher-shell/session.ts
src/launcher-shell/shell.css
src/launcherSearch.ts
src/settings/GeneralTab.tsx
src/settings/HotkeySettings.css
src/settings/HotkeySettings.tsx
src/settings/hotkeyStatus.ts
src/settings/pendingSaves.ts
vite.config.ts
README_NEXT_AR.md
```

`README_NEXT_AR.md` مصحح ومراجع ضمن A. quality.yml ضمن A كمتطلب لصحة اختبار التنفيذ، لا Foundation build job؛ اختبارات M0 تقرأ guard installer الموجود في A. نسخة A المصدرة اجتازت فحوصها دون ملفات B؛ التصحيح اللاحق توثيق فقط، فلا نعتمد تقسيمًا يكسر source dependencies.

### B — CI Foundation and current status documentation

عنوان مقترح: `ci: add controlled Windows validation and x64 test artifacts`.

**11 ملفًا**، منها تقرير هذه المراجعة:

```text
AGENTS.md
HANDOFF.md
.github/ci/TEST_ARTIFACT_README_AR.md
.github/ci/windows-ci.ps1
.github/workflows/bloom-next-windows-ci.yml
CI_FOUNDATION_AR.md
CORE_UX_IMPROVEMENT_SPEC_V01_AR.md
M5_QA_ACCEPTANCE_AR.md
M5_SANDBOX_CONTROLLED_QA_AR.md
M5_VC_RUNTIME_QA_AR.md
FIRST_CI_SNAPSHOT_APPROVAL_AR.md
```

AGENTS/HANDOFF تجمع حالة native وCI؛ توضع النسخ الكاملة في B بدل stage hunks مصطنعة أو كتابة تاريخ غير موجود. تقارير M5 وCore UX هنا توثيق فقط: M5 BLOCKED، وCore UX غير منفذ. لا push بين A وB؛ أول push يحمل tip الكامل بعدهما.

قوائم الاستخدام المستقبلية في `logs/first-ci-review/commit-A.proposed.paths` و`commit-B.proposed.paths` تطابق القائمتين أعلاه: **51 + 11 = 62 ملفًا**، بلا تداخل أو ملفات تغييرات ناقصة. **هذه القوائم وقرار READY لا يمنحان إذنًا بالـstage أو commit أو push.** يلزم اعتماد منفصل للتنفيذ وأول CI run.

## 7. تسلسل التنفيذ الآمن بعد موافقة منفصلة فقط

الأوامر التالية **خطة غير منفذة**. التصحيح وقرار READY موثقان؛ لا تُستخدم الأوامر قبل اعتماد commit/push وأول CI run معًا. أعد التحقق أن HEAD/source hashes/index لم تتغير وأن test branch لا توجد على remote؛ إذا تغيرت الحالة توقف للمراجعة، ولا reset/rebase/force.

```powershell
$repo = 'E:\Mine\Work\Projects\Custom Island\bloom-next'
$base = 'a5b91417630394af6b4c44a51581a0c6114a9501'
if ((git -C $repo rev-parse HEAD) -ne $base) { throw 'HEAD changed; review again.' }
if (@(git -C $repo diff --cached --name-only).Count) { throw 'Preserve the existing index; review it first.' }
git -C $repo ls-remote --symref next-publish HEAD refs/heads/main refs/heads/ci/windows-foundation
# After checking the output against the approved state:
git -C $repo switch -c ci/windows-foundation
if ($LASTEXITCODE) { throw 'Branch creation failed; do not force checkout.' }
$a = Get-Content -LiteralPath (Join-Path $repo 'logs/first-ci-review/commit-A.proposed.paths')
git -C $repo add -- @a
if ($LASTEXITCODE) { throw 'Staging failed.' }
git -C $repo diff --cached --name-status
git -C $repo diff --cached --check
if ($LASTEXITCODE) { throw 'Staged diff check failed; stop before commit.' }
# Review exact A paths/content, then create the separately approved commit:
git -C $repo commit -m 'feat: add isolated native launcher implementation through M4' -m 'Native interactive QA remains blocked.' -m 'Co-Authored-By: Codex (GPT-6) <noreply@openai.com>'
if ($LASTEXITCODE) { throw 'Commit A failed.' }
$b = Get-Content -LiteralPath (Join-Path $repo 'logs/first-ci-review/commit-B.proposed.paths')
git -C $repo add -- @b
if ($LASTEXITCODE) { throw 'Staging failed.' }
git -C $repo diff --cached --name-status
git -C $repo diff --cached --check
if ($LASTEXITCODE) { throw 'Staged diff check failed; stop before commit.' }
# Review exact B paths/content, then:
git -C $repo commit -m 'ci: add controlled Windows validation and x64 test artifacts' -m 'No release or installer publishing; M5 is not accepted.' -m 'Co-Authored-By: Codex (GPT-6) <noreply@openai.com>'
if ($LASTEXITCODE) { throw 'Commit B failed.' }
if (@(git -C $repo status --porcelain=v1).Count) { throw 'Unexpected remaining changes; review before push.' }
$expectedCommit = git -C $repo rev-parse HEAD
# Recheck remote main/test ref before this explicitly approved push:
git -C $repo push --dry-run next-publish HEAD:refs/heads/ci/windows-foundation
if ($LASTEXITCODE) { throw 'Push preview failed.' }
git -C $repo push next-publish HEAD:refs/heads/ci/windows-foundation
if ($LASTEXITCODE) { throw 'Push failed; no force push.' }
```

لا --all أو tags أو main push، ولا إنشاء PR ضمن الخطوة الأولى. إنشاء الفرع بهذه الطريقة يحتفظ بالـworking changes الحالية؛ stage محدد بالملفات المعتمدة فقط. الـCo-Authored-By لازم حسب AGENTS. جميع checks والأخطاء في التنفيذ الفعلي توقف الخطوة اللاحقة؛ يُفحص `diff --cached --check` واسم الملف قبل commit، ولا تُعالج أخطاؤه بتجاهلها.

بعد push: افتح Actions في المستودع، رشّح branch=`ci/windows-foundation` وevent=`push`، وتحقق أن head SHA هو `$expectedCommit`. راجع workflow الجديدة، validate وbuild؛ FAIL/cancelled/timeout/skipped ليست قبولًا. افحص أي workflow أخرى حسب event/ref قبل اعتبارها أثرًا لهذا push. لا تشغّل installer القديم أو dispatch إلى main لتجاوز مشكلة trigger.

إذا كانت gh متاحة لاحقًا يمكن قراءة النتائج دون dispatch:

```text
gh run list --repo moustafaadv-crypto/Next-iceland --workflow bloom-next-windows-ci.yml --branch ci/windows-foundation --event push --limit 5 --json databaseId,headSha,status,conclusion,url
gh run view <run-id> --repo moustafaadv-crypto/Next-iceland
gh run watch <run-id> --repo moustafaadv-crypto/Next-iceland --exit-status
```

gh غير متاحة في PATH المفحوص؛ استخدم GitHub UI بدل تثبيتها بصمت. عند النجاح نزّل artifact المسماة `Bloom-Next-Windows-x64-test-<commit>-<run-id>-<attempt>` من **نفس run** إلى مجلد اختبار محدود، وسجل Run URL وartifact digest. لا تنزّل artifact installer ذات اسم Custom.

بعد فك الأرشيف دون تشغيل EXE، ارفض محتوى غير الملفات الخمسة المعلنة، أو paths خارج مجلد التنزيل. افحص `manifest.sourceCommit` مقابل SHA الموثوق و`target=x86_64-pc-windows-msvc` و`sourceClean=true` و`validationJobResult=success` و`interactiveQA=NOT VERIFIED` و`signatureStatus=NotSigned`. قارن كل سطر SHA256SUMS بملفه، وhash EXE في manifest بملف EXE، وAuthenticode قراءة فقط للتأكد أنه NotSigned. أي mismatch يوقف الاستهلاك ويُحفظ معه الدليل. SHA أرشيف artifact وSHA ملف EXE شيئان مختلفان؛ لا تقارنهما، ولا تشترط hash الـEXE المحلي التاريخي.

لا تشغيل على المضيف بعد التنزيل. QA لاحقة فقط داخل VM/guest معتمد بمتطلبات VC++/WebView2 وخطة recovery. فشل CI: احفظ run/commit/checks/logs، صنّفه dependencies/toolchain/test/package، ثم اقترح إصلاح source في مهمة معتمدة؛ لا production deployment أو installer أو autostart changes، ولا تعديل M5 إلى COMPLETE بسبب CI خضراء.

## 8. المخاطر والحدود والقرار المطلوب

- **حُلّ قبل طلب اعتماد push:** وصف README وأمر Bun المعزول؛ أعيد فحص التوثيق والـmanifest، وبقي تنفيذ Git وأول CI محتاجين موافقة منفصلة.
- M5 وwatchdog/hotkeys/focus/actual launching/multi-monitor/DPI/fullscreen/performance ما زالت غير مقبولة؛ ليست بوابة تمنع build CI لكنها تمنع وصف MVP بأنه مقبول.
- config المصدر والكاش والأدوات لا تضمن bit-identical EXE بين الأجهزة؛ build/run metadata وhash يربطان artifact المحددة بمصدرها.
- YAML/PowerShell والفحوص المحلية لا تثبت GitHub schema/runtime/actions policy أو نجاح أول run. actionlint غير متاحة، ولا remote run نُفّذت.
- source manifest يسجل bytes وGit blob IDs المحتملة؛ `core.autocrlf=true` قد يغير line endings عند checkout. راجع المحتوى normalized والـdiff، وليس hash raw وحده، بعد إنشاء commit المصرح به.
- تعريف installer في default remote ما زال يدويًا وغير معطل بالتصحيح المحلي؛ لا تستدعِه. تعطيله على main موضوع موافقة منفصل، ولا يحدث من push test branch.

## 9. التحقق بعد التصحيح النهائي — 2026-12-01

- README يطابق wiring M0–M4 وdefaults والكتالوج المشترك وArabic aliases ومحرك التشغيل الموجود في source؛ يفرق بوضوح بين CODE COMPLETE وقبول M5 المعلق. Clipboard الجديدة وتحسينات Core UX الخمسة غير منفذة؛ Shelf القديم محفوظ.
- نُفذت كتلة PowerShell المنشورة في README حرفيًا من جذر المشروع: **17 ملفًا، 116 pass، 0 fail، exit 0**. كل ملف في عملية Bun مستقلة، بلا GUI أو native runtime tests. محاولة wrapper أولى لتشغيل ملف عبر Windows PowerShell رُفضت بسياسة تنفيذ الملفات قبل أي اختبار؛ أُعيدت نفس الأوامر inline بنجاح دون تغيير أي policy أو infrastructure.
- YAML parsing والسياسات للـworkflows الأربع وPowerShell AST للـCI وكتلة README وأوامر workflows ذات PowerShell، وفحص روابط README وdiff whitespace: PASS. لا actionlint أو GitHub execution؛ لا full build أو Node/Rust suite جديدة، والنتائج الكاملة أعلاه من المراجعة السابقة.
- نفس 441 ملفًا في snapshot؛ قوائم A/B تغطي جميع تغييرات Git الـ62، وGit-normalized hashes محدثة في manifest محلية جديدة. كل الـ439 ملفًا الأخرى وملفات Custom الـ300 محفوظة مقارنة ببداية التصحيح.
- security policy وtarget push triggers لم تتغير. installer في المرشح معطل، **لكن remote main ما زالت تحمل workflow اليدوية القديمة غير المعطلة**. لا remote main change أو release أو deployment.

الأدلة الجديدة محلية وغير مقترحة للـcommits داخل `logs/final-pre-push/`: `bun-results.json`، `readme-bun-tests.log`، `static-validation.json`، `source-manifest.json`، `preservation-final.json` و`git-status-final.txt`. يبقى manifest السابق دليلًا تاريخيًا ولا يستبدل hashes النسخة الخارجية بأخرى لم تُقارن بها.

**القرار النهائي: READY FOR COMMIT & FIRST CI PUSH.** هذه جاهزية لمراجعة واعتماد التنفيذ فقط؛ لا قبول M5 ولا إثبات نجاح GitHub CI. لم يحدث staging أو commit أو branch creation أو push أو Actions trigger أو M5 runtime أو UX/Clipboard development.
