# Bloom Next — تصحيح سلامة Git بعد البناء

## الحالة والنطاق

التاريخ: 2026-12-02. البداية نظيفة، الفرع `ci/windows-foundation` وHEAD:
`8b67bcff759c23ca88890a6e1f4cce973167612c`. الوجهة Next هي `next-publish`، و`origin` يبقى مرجع upstream. لا commit أو push أو rerun في هذه المهمة.

راجعنا [run 46926957175](https://github.com/moustafaadv-crypto/Next-iceland/actions/runs/46926957175) وتقاريره المحلية في `logs/corrective-installer-ci/`: validation وRelease وNSIS نجحت، ثم فشلت الحراسة الثانية. اسم الناتج في السجل `Bloom Next_3.10.1-next.0_x64-setup.exe`؛ لم يُرفع ولم تصل المهمة إلى تدقيق PE/imports/signature أو manifest/SHA-256 الخاص بالمثبّت.

## السبب المثبت محليًا

الحراسة القديمة تستخدم `git -C $repoRoot status --porcelain=v1 --untracked-files=normal` وترفض أي سطر، لكنها لا تطبع `$status`. `$repoRoot` مشتق من `.github/ci/../..`، وCWD مضبوط عليه؛ تأكدنا من تطابق top-level و`.git` والـHEAD في نسخ مستقلة. ليست مشكلة مستودع أب أو working directory خاطئ.

في clone نظيف بنفس HEAD مع `core.autocrlf=true` وبدون attributes للملف، يخرج Git ملف `src-tauri/Cargo.toml` بنهايات CRLF. تهيئة Tauri CLI 2.11.5 تعيد تسلسل manifest إلى LF قبل تجميع Rust. في تجربتين مستقلتين أصبحت الحالة:

```text
 M src-tauri/Cargo.toml
```

هذا الملف tracked، حالة index فارغة وحالة worktree `M`. لا ملفات جديدة أو محذوفة أو untracked أو staged في تجربة البناء. `git diff --name-status` و`git diff --cached --name-status` و`git ls-files --others --exclude-standard` فارغة. الفرق الفعلي على القرص هو نهايات الأسطر فقط؛ لا تغيّر في dependency features أو إصدارات أو محتوى TOML بعد تطبيع LF.

| الحالة | البايتات | CRLF | LF منفرد | SHA-256 |
| --- | ---: | ---: | ---: | --- |
| HEAD blob | 2834 | 0 | 99 | `e2f208386da015e41a0fb46837d54ed2d91a9335aa495d653e827be8d53ce594` |
| checkout قبل Tauri | 2933 | 99 | 0 | `2627622587e0e88828fce0d4a9b63317f76064231bd0a1f929fa58b9d39c2df9` |
| بعد تهيئة Tauri | 2834 | 0 | 99 | `e2f208386da015e41a0fb46837d54ed2d91a9335aa495d653e827be8d53ce594` |

ظل index stat يسجل حجم checkout القديم 2933، و`git status` يبلغ عن `M` رغم تطابق البايتات النهائية مع HEAD وفراغ diff المطبّع. الحراسة تصرفت وفق شرطها الصارم. وحتى لو تم تجاوزها فإن مقارنة input SHA-256 قبل/بعد البناء سترفض التحويل CRLF→LF؛ لذلك لا يصلح تجاهل status أو تحديث index كحل.

سلوك إعادة الكتابة مؤيد بـ[مصدر Tauri 2.11.5: rewrite_manifest](https://raw.githubusercontent.com/tauri-apps/tauri/tauri-cli-v2.11.5/crates/tauri-cli/src/interface/rust/manifest.rs)، واستدعائه في [Rust::new](https://raw.githubusercontent.com/tauri-apps/tauri/tauri-cli-v2.11.5/crates/tauri-cli/src/interface/rust.rs). المعالجة الضيقة لـcheckout مبنية على [توثيق Git الرسمي لـtext/eol](https://git-scm.com/docs/gitattributes).

## نقاط القياس وإعادة الإنتاج

الأدلة محلية ignored داخل `logs/git-integrity-diagnosis/`؛ كل لقطة تحفظ porcelain v1 `-z` بصيغة Base64، وname-status للـworktree والـindex وقائمة untracked، والجذر/`.git` والـcommit. لم نستخدم reset/clean/stash أو staging/refresh لإصلاح الحالة.

| النقطة | النتيجة الفعلية |
| --- | --- |
| بعد clone مستقل | نظيف؛ HEAD مطابق |
| بعد `bun install --frozen-lockfile --ignore-scripts` بكاش وTMP مستقلين | نظيف |
| بعد frontend build المستقل | نظيف، TypeScript صفر أخطاء |
| بعد تهيئة Tauri باستخدام installer overlay/target/bundles/locked نفسها | `M` للـCargo.toml فقط، قبل تشغيل compiler |
| Rust Release / NSIS محليًا | لم يُنفذا؛ استُخدم runner غير موجود للتوقف قبل التجميع |
| قبل اختبار الحراسة مباشرة في النسخة المتأثرة | FAIL مع المسار نفسه؛ النسخة المصححة PASS |

التجربة الأولى شغّلت أمر Tauri مع `--runner bloom-diagnostic-do-not-compile`؛ بُنيت الواجهة عبر hook الأصلي ثم توقف الأمر بسبب runner غير الموجود. التجربة الثانية وثّقت البايتات قبل/بعد تهيئة Tauri باستخدام hook تشخيصي يطلب التوقف؛ انتهت قبل التجميع لعدم وجود frontendDist في النسخة الجديدة. هذه مخارج مقصودة للتشخيص، وليست نجاح بناء installer. لم نحتج إلى Rust/NSIS كامل لإثبات عملية الكتابة السابقة لهما.

نسخة ثالثة بدأت بـLF باستخدام قاعدة attributes المقترحة نفسها عبر `core.attributesFile` أثناء clone تحت `core.autocrlf=true`؛ لا commit تجريبي. بعد frozen install ثم تهيئة Tauri وhook frontend الأصلي بقي status وdiff وindex وuntracked نظيفًا، وmanifest مطابقًا بايتًا لـHEAD. إضافة attribute بعد checkout CRLF ليست إصلاحًا رجعيًا؛ التصحيح يستهدف checkout جديدًا بعد commit معتمد، ولا يلمس عمل المستخدم.

أهم الأدلة: `01-checkout.json`، `02-dependencies.json`، `03-frontend.json`، `04-tauri-initialize.json`، `09-crlf-bytes-before.json`، `10-crlf-bytes-after.json`، `08-lf-after-tauri.json`، `guard-reproduction.json`، وسجلات `tauri-initialize*.log`.

## التصحيح وحماية المصدر

- `.gitattributes`: قاعدة واحدة فقط `src-tauri/Cargo.toml text eol=lf`؛ لا ignore أو تغيير Cargo.toml أو lockfiles.
- `scripts/installer-source-integrity.mjs`: قراءة Git بـNUL دون optional index locks، والتحقق من الجذر، وحفظ paths/status/staged/untracked وmanifest hashes/EOL. لا محتوى ملفات untracked ولا diffs مصدر عشوائية في تقارير CI. يفشل على كل status غير فارغ أو خطأ Git؛ لا allowlist.
- `.github/ci/windows-installer.ps1`: نفس حراسة النظافة قبل/بعد Tauri مع تشخيص مفصل. حفظ exit code للبناء قبل استدعاء التشخيص؛ لا يُستبدل بفشل/نجاح node. تدقيق input SHA-256 الأصلي محفوظ.
- `.github/workflows/bloom-next-windows-ci.yml`: لقطتان بعد checkout وإعداد Node وقبل dependencies، ثم بعد dependencies؛ تقارير الحراسة قبل Tauri وبعد أمر Tauri/NSIS تُرفع حتى عند الفشل لمدة 7 أيام.
- `scripts/installer-source-integrity.test.mjs`: اختبارات فعلية في clones مستقلة دون commits؛ clean وتمرير LF serialization، تعديل tracked وstaged add/rename وdelete وUnicode untracked، وحذف manifest وGit/root خاطئ. لا تغيير index في عمليات الفحص.
- توثيق: `AGENTS.md`، `HANDOFF.md`، `WINDOWS_INSTALLER_CI_AR.md`، وهذا التقرير.

Rust/Tauri v2 وهوية Next وNSIS hooks والـmutex المشترك وautostart-off محفوظة. Frozen installation وBUN_TMPDIR وstrict TypeScript وvalidation-before-build وCRT/PE/imports/signature/hash/manifest gates لم تُضعف. لا signing secrets أو Release/deployment. لا تغيير `src/` أو `src-tauri/` أو `package.json` أو `bun.lock` أو التطبيق الأصلي/Custom.

## التحقق المنفذ

| الفحص | النتيجة |
| --- | --- |
| إعادة التحويل مرتين وتصحيح checkout LF مستقل | PASS بالأدلة أعلاه |
| اختبارات الحراسة في disposable Git repos | 3 PASS، وتشمل حالات dirty المذكورة؛ index byte-identical بعد الفحص |
| Node tooling regressions | 61 PASS |
| TypeScript tests المعزولة | 118 PASS |
| frontend build الأصلي في clones مستقلة | PASS، صفر TypeScript errors |
| YAML لكل workflows + قيود branch/gates/retention/no-release | PASS |
| PowerShell AST | 12 ملفًا/inline block، PASS |
| Installer `-CheckOnly` والاسم/المسار/هوية Next/hooks | PASS، دون بناء أو تشغيل |
| Git diff/whitespace، نطاق المصدر، أسرار/generated files | PASS |
| Rust tests/check/clippy | لم نكررها؛ لم تتغير Rust/config/lock، وراجعنا نجاحها في CI السابق (197 ناجحًا، 2 ignored) |

محاولة Node محلية أولى استعملت TEMP ذا مسار مكرر في أمر الفحص؛ أُعيد الأمر بالمسار الصحيح ونجحت جميع الاختبارات دون تعديلها لهذا السبب. لا فشل regression متبقٍ.

## الحدود والحالة المقترحة

لم تحفظ محاولة GitHub القديمة أي أسماء؛ السبب مؤكد محليًا ويشرح نمط الفشل، لكن نسبته إلى ذلك runner وحصر كل ملف تغيّر بعد NSIS يبقيان استنتاجًا يحتاج نجاح المحاولة التالية وتقاريرها. لم نعد Rust/NSIS محليًا ولم ننشئ أو ننزّل أو نشغّل Setup.exe. لا يُستنتج قبول تثبيت/ترقية/إزالة، ولا hash أو unsigned/import verification لمثبّت جديد.

حالة المشروع المتوقعة بعد التصحيح: HEAD والفرع كما هما؛ 5 ملفات tracked معدّلة و4 ملفات جديدة، ولا staged files. مستودع Custom بقي نظيفًا عند HEAD السابق. الملفات التسعة هي جميع الملفات المسماة في فقرة التصحيح أعلاه. لا commit/push/rerun؛ retry بعيد واحد مبرر بعد موافقة منفصلة للتحقق من المسار الكامل.

عنوان commit مقترح فقط: `fix(ci): keep the Tauri manifest LF and retain source integrity diagnostics`.
عند اعتماده لاحقًا يجب تضمين `Co-Authored-By: GPT-6 (OpenAI Codex)` حسب قواعد المشروع؛ لم يُنفذ الآن.

**READY FOR CORRECTIVE INSTALLER CI PUSH**
