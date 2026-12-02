# Bloom Next — تشخيص فشل TypeScript وتصحيح قابلية تكرار CI

2026-12-02 — **READY FOR CORRECTIVE CI PUSH**، بمعنى جاهزية تغيير البناء للاختبار البعيد بعد موافقة مستقلة؛ لا ادعاء بنجاح CI جديد أو إثبات نهائي لسبب الكاش.

## الحالة والنطاق

الفرع `ci/windows-foundation`، وHEAD `0f4e6212be807d55c65546611e38ea602b3d909b`. بدأ العمل بـworking tree وindex نظيفين. لا commit/push أو rerun، ولا installer build/execute أو تغييرات لـCustom/الأصل أو Registry أو Hyper-V/EFI/UX/Clipboard. لم تُحذف أو تُستبدل node_modules أو caches الموجودة.

## مقارنة التشغيلين قبل التعديل

| البند | الناجح 46760647523 | الفاشل 46813749010 |
| --- | --- | --- |
| commit | `0d0e81d2da9b4e573247b06f8416c91a91b4a71f` | `0f4e6212be807d55c65546611e38ea602b3d909b` |
| frontend source / package / lock / tsconfig / Vite / validation helper | نفس المحتوى | لم تتغير هذه المدخلات في commit المثبّت |
| أمر validation | `windows-ci.ps1 -Phase Validate -RequireCleanCheckout` | نفسه |
| أمر الواجهة ودليل العمل | `bun run build` → `tsc && vite build` من جذر checkout | نفسه؛ ليس اختلافًا بين typecheck وtranspile فقط |
| Bun / Node | `1.4.0` / `v24.14.1` | نفس الإصدارات |
| TypeScript المثبّت بحسب install log وlock | `5.9.3` | `5.9.3` |
| React / React DOM / تعريفاتهما | `19.3.0` | نفسها بحسب install logs وlock |
| lucide-react / framer-motion | `1.47.0` / `12.43.0` | نفسها بحسب install logs وlock |
| dnd-kit core / sortable | `6.3.1` / `10.0.0` | نفسها |
| dependency installation | `bun install --frozen-lockfile --ignore-scripts`، 135 حزمة | نفسه، 135 حزمة |
| BUN_TMPDIR | المسار المطلق runner.temp/bloom-next-bun-tmp مع probe | نفسه؛ نجح install |
| استعادة Bun dependency cache | **MISS** | **HIT** لنفس مفتاح lockfile |
| runner | Windows Server 2022، image `20261129.381.1` | Windows Server 2022، image **`20261123.376.1`** |
| Rust / Cargo / MSVC | `1.99.1` / `1.99.1` / `14.44.35207` | نفسها |
| frontend | PASS، وصل إلى Vite | FAIL، tsc exit 2، لم يصل إلى Vite |

[التشغيل الناجح](https://github.com/moustafaadv-crypto/Next-iceland/actions/runs/46760647523)، [التشغيل الفاشل](https://github.com/moustafaadv-crypto/Next-iceland/actions/runs/46813749010). تمت قراءة metadata والسجلات الفعلية، والتحقق من ZIP تقرير validation السابق ببصمته المحفوظة. لم تُعَد أي مهمة GitHub.

**حد الإثبات:** لم يسجل التشغيلان المسار الفعلي للـcompiler أو بصمات ملفات declaration/type resolution. install log يثبت الإصدارات المعلنة، وليس تطابق بايتات حزمة مفكوكة من cache. لا يمكن الجزم من الأدلة المتاحة بأن cache تالفة أو أن صورة runner هي السبب الوحيد. لا توجد ملاحظة مثبتة لاختلاف compiler configuration داخل المستودع؛ متغيرات NODE_OPTIONS/NODE_PATH الفعلية لم تُسجل قديمًا.

## إعادة الإنتاج ومجموعات الأخطاء

استُخرج commit نفسه بـgit archive داخل `logs/ts-ci-diagnosis/clean`، وثُبّت lockfile بكاش وBUN_TMPDIR جديدين دون reuse لحزم المستخدم أو install scripts. `bun run build` الأصلي نجح **قبل أي إصلاح**، بـNode 24.14.1 وTypeScript 5.9.3. تحليل 358 ملفًا شاركت في typecheck وجد كل المسارات داخل النسخة المعزولة؛ لا fallback إلى node_modules الأب. ملفات compiler وتعريفات dependencies المهمة تطابق النسخة المحلية الحالية بايتًا ببايت؛ فروق 14 ملف مصدر كانت CRLF/LF فقط.

| المجموعة الفعلية في CI | التحليل المثبت في تثبيت نظيف | القرار |
| --- | --- | --- |
| TS2769 واحد، App.tsx:3205، strokeWidth غير موجود في LucideProps | checker يجد `strokeWidth?: string \| number` موروثًا من React SVGProps؛ الاستخدام `size=12` و`strokeWidth=2.2` يمر | لا حذف strokeWidth أو تغيير نوع/مظهر أيقونة الطقس |
| 40 خطأ TS7006 في App/Dock/CompactMediaPlayer | كلها callbacks لعناصر Motion/Reorder؛ checker في نفس المصدر يستنتج MouseEvent/PointerEvent المحددين. منها 13 motion.div.onClick و13 motion.button.onClick؛ لا معاملات any في تلك المواقع في التثبيت النظيف | لا إضافة any أو assertions أو annotations جماعية لإخفاء فقد contextual typing في بيئة الفشل |
| TS2345 واحد، StatusWidgetConfig.tsx:98 | `resizeObserverConfig?: ResizeObserverConfig` اختياري فعلًا في UseDroppableArguments ويظل اختياريًا عبر Pick في sortable؛ `{id}` صالح | الحفاظ على default observer/sizing؛ لا تمرير إعداد يغير السلوك |

التصنيف المدعوم: **اختلاف في بيئة/حل الأنواع الفعلي بين CI الفاشل والبيئة النظيفة، مع بقاء منشئ ذلك الاختلاف غير محسوم**. لم يُثبت عيب typing في المصدر الملتزم أو اختلاف tsconfig. حفظت جميع رسائل CI الـ42 وتصنيف كل callback ونوعه المستنتج في `logs/ts-ci-diagnosis/comparison.json` و`diagnostic-type-analysis.json`. لم نُعد إنتاج الـ42 محليًا، ولا ننسب اختفاءها إلى تغيير مصدر لم نُجره.

## التصحيح المحدود

1. `package.json`: البناء يستدعي `node ./node_modules/typescript/bin/tsc && vite build` صراحةً، مع نفس strict/configuration وVite. لا global/PATH compiler ambiguity، ولا حذف tsc.
2. `.github/workflows/bloom-next-windows-ci.yml`: إزالة **restore/save الخاص بكاش Bun dependencies فقط** من jobَي validation وbuild؛ يبقى install frozen مع runner-local cache جديد. لا حذف للكاش القديم أو تغيير lockfile/إصدارات أو Rust cache أو BUN_TMPDIR أو الحراسة والـartifact policy.
3. `scripts/frontend-build-info.mjs`: فحص compile-only في الذاكرة للعقود الثلاثة: أيقونة Weather مع strokeWidth، contextual mouse/pointer events مع رفض any، وuseSortable بالـid وحده. لا ينفّذ React/Tauri أو hooks. يسجل Node والـcompiler الحقيقي وإصدارات الحزم مقابل lock، options، مسارات resolution وبصمات declarations والمدخلات، ويمنع fallback خارجي أو فقد strict/noImplicitAny. الـfixture داخل الذاكرة؛ جميع ملفات المنتج ما زالت تدخل tsc الكامل.
4. `.github/ci/windows-ci.ps1`: تشغيل هذا الفحص قبل البناء وحفظ frontend-environment.json/log ضمن تقرير CI الموجود؛ فشله يفشل validation، دون تخطي frontend build أو الاختبارات.
5. `AGENTS.md` و`HANDOFF.md` وهذا التقرير: قواعد التكرار وسياق النتيجة والخطوة التالية.

إزالة cache واختيار compiler صراحةً إجراء تصحيحي مبني على اختلافات البيئة المرصودة، **وليس إثباتًا بعد بأن التشغيل البعيد التالي سيجتاز**. فائدته الإضافية أن أي تكرار للفشل سيحمل أدلة البايتات ومسارات الأنواع المفقودة من التقرير السابق.

## التحقق بعد التغيير

| الفحص | النتيجة |
| --- | --- |
| exact CI frontend command `bun run build` في checkout الحالي | PASS، صفر أخطاء |
| تثبيت مستقل ثانٍ `clean-after` بكاش جديد وfrozen lock ثم نفس الأمر | PASS، صفر أخطاء، 135 حزمة |
| عقود compiler/type-resolution في التثبيت الحالي والثاني | PASS، صفر diagnostics، لا أنواع من خارج النسخة |
| TypeScript المعزول | 118 PASS |
| Node | 58 PASS |
| Cargo check / clippy / Rust tests | PASS؛ 197 PASS و2 ignored، تشمل M0–M4 |
| إعداد Tauri المدمج عبر TAURI_CONFIG وcargo check offline | PASS؛ لا bundling أو تشغيل |
| YAML/gates، PowerShell AST، CheckOnly والعزل، diff/secrets | PASS |
| formatting | السكربت الجديد يجتاز oxfmt؛ whitespace/package style الموروث محفوظ، لا reformat شامل |
| runtime output comparison | **37 ملف dist متطابقًا بايتًا ببايت** بين baseline النظيف والتصحيح النظيف |
| lockfile | لم يتغير؛ محتوى النسخ الثلاث متطابق بعد تطبيع CRLF/LF |

42 خطأ تخص **CI السابق**؛ original clean build = 0، corrected clean build = 0. لا يجوز وصف ذلك كتجربة failing-before/passing-after محلية. لا تغييرات في src/ أو CSS أو إعدادات المستخدم أو Rust/Tauri أو هوية NSIS. بقيت تحذيرات Rust الموروثة وملاحظة fallback من hardlink إلى copy داخل sandbox؛ لا suppression. لم يُختبر سلوك GUI تفاعليًا.

الأدلة المحلية ignored: `logs/ts-ci-diagnosis/` و`logs/windows-ci/typescript-correction/`. ملف full diff للمراجعة: `logs/ts-ci-diagnosis/full-review.patch`. لم تُحذف حزم أو caches المستخدم. لم يُنشأ installer أو يُشغّل التطبيق، ولا تغيير بعيد.

## التوصية والخطوة التالية

**READY FOR CORRECTIVE CI PUSH** لاختبار مسار البناء المعزول، بعد مراجعة وموافقة مستقلة. ما زال نجاح GitHub الفعلي غير مثبت، والسبب الداخلي الدقيق للفشل السابق غير محسوم. إذا تكرر فشل العقود أو tsc مع install جديد، قارِن frontend-environment.json أولًا بدل تعديل مكونات المنتج بلا دليل.

commit واحد مقترح فقط، لم يُنفّذ:

```text
fix(ci): isolate frontend dependencies and pin the local TypeScript entrypoint

Co-Authored-By: GPT-6 (OpenAI Codex)
```

لا commit/push أو rerun أو installer build/installation دون موافقة لاحقة.
