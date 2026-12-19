# M6.2 — تنفيذ Option A للمراجعة البصرية

التاريخ: 2026-12-05. الفرع `ci/windows-foundation`، الأساس `3c8b04be72b48859af4c67e277dcef14fa837761`. بدأ العمل بشجرة وفهرس نظيفين. الاعتماد يقتصر على التنفيذ والفحص المحلي؛ لا اعتماد بصري نهائي ولا commit/push/CI/installer أو تشغيل Bloom. الإصدار يبقى `3.10.1-next.2`.

## التنفيذ والخصوصية

- أضيف `NotchClipboardAction` إلى Command Center في نافذة `main` الرئيسية فقط، بين Notifications وSettings. يعيد استعمال `cc-circular-btn` دون تعديل CSS الإنتاجي. الهدف32×32، رمزLucide Clipboard14، stroke2.5، مع Hover/Pressed الحاليين. النوافذ الثانوية تبقى كما هي وفق نطاق المراجعة المعتمدة للـNotch الرئيسي.
- زر HTML قابل للتركيز، بعنوان وaria-label، ويمنع propagation. الطلب الجاري محمي بمرجع single-flight وdisabled/aria-busy، دون تغيير حجمه أو إضافة مؤشر مرئي. الفشل يعرض رسالة عامة في العنوان والتسمية مع إعادة المحاولة؛ لا تسجيل لخطأ native أو بيانات الحافظة.
- يعاد استخدام أمر `clipboard_open` الحالي بدل إنشاء أمر أو خدمة جديدة. الحارسان في dispatch وعند دخول الأمر يسمحان بـ`settings` و`main` فقط؛ يبقى Launcher عبر أمره المؤهل بالجيل كما هو. لا صلاحية جديدة للـNotch لقراءة التاريخ أو الحالة أو الثيم أو تعديل المراقبة أو النسخ.
- يستعمل نفس `PANEL` ونفس نافذة `clipboard` الكسولة: الموجودة الجاهزة تُظهر وتُركّز؛ الموجودة غير الجاهزة تنتظر مسار ready الحالي؛ الإنشاء لا يحدث إلا عند عدم وجود نافذة. استُخرج هذا التوجيه تحت القفل إلى helper قابل لاختبار callbacks وهمية. لم تتغير أوامر إنشاء/إغلاق/ready، التحقق من الجيل والإيقاف، أو سياسات Alt+Tab/blur/always-on-top.
- مسار الفتح لا يعدل History/Pins/Search/Monitoring ولا يمس الحافظة الحالية. لم تتغير الخدمة الأصلية للمراقبة أو تخزين الجلسة أو الإعدادات. لا اختصار جديد ولا WebView إضافي عند بدء التطبيق.

## القياسات والمقارنة

الإحداثيات التالية بالنسبة لجسم Command Center قبل تحجيم المستخدم وWindows DPI، من اليسار إلى اليمين:

| الإجراء | x الحالي | x المرجع قبل الإضافة | الإزاحة |
|---|---:|---:|---:|
| Do Not Disturb |26|26|0|
| Energy Saver |74.5|84.2|−9.7|
| System Tray |123|142.4|−19.4|
| Notifications |171.5|200.6|−29.1|
| Clipboard |220|—|جديد|
| Settings |268.5|258.8|+9.7|
| Restart |317|317|0|

كل الأهداف32×32 عند y134؛ مركز Clipboard عند236,150. الفواصل16.5 بدل نحو26.2، والنهايتان متناظرتان دون إزاحة. الجسم375×230 كما هو، ولا صف جديد أو Popup أو مجموعة أدوات جديدة. شبكة البلاطات والمنزلقات والساعة ومؤشرات اللغة/البطارية لم تتحرك بسبب الإضافة.

النتيجة تطابق موضع Option A وفواصله في المراجعة المعتمدة. توزيع الدوائر منتظم بصريًا في الصور الفاتحة والداكنة، ولم ألاحظ اختلالًا واضحًا نتيجة إزاحة29.1. **هذا تقييم للمعاينات، وليس اعتمادًا بصريًا من Product Owner.**

عينات `.8` و`1.3` تعطي300×184 ونحو487.5×299. عينة الراحة الاصطناعية248×36، ومع معامل عرض .7 نحو173.6×36، دون زر Clipboard. تبقى المعادلات الأصلية للراحة والموسيقى والتقويم والأجهزة. لا تعديل لمصدر الأبعاد أو التحجيم أو الألوان/الخطوط/الأركان/الحركة.

## أدلة العرض وحدودها

- معرض التنفيذ النهائي: [index.html](logs/m62-implementation/bloom-m62-ui-5q4G4V/index.html).
- [Dark expanded](logs/m62-implementation/bloom-m62-ui-5q4G4V/dark-expanded.png)، [Light expanded](logs/m62-implementation/bloom-m62-ui-5q4G4V/light-expanded.png)، [Hover](logs/m62-implementation/bloom-m62-ui-5q4G4V/dark-hover.png)، [Pressed](logs/m62-implementation/bloom-m62-ui-5q4G4V/dark-pressed.png)، [Collapsed](logs/m62-implementation/bloom-m62-ui-5q4G4V/dark-collapsed.png).
- القياسات لكل حالة في `logs/m62-implementation/bloom-m62-ui-5q4G4V/report.json`. يتضمن المعرض المرجع بستة أزرار، الفاتح/الداكن، الحالات المطلوبة، عرضًا أصغر/أكبر ومحاكاة DPR125/150/200%.
- المصدر الحقيقي App/EdgeSurface/CSS والمكوّن الجديد يُجمع في نسخة اختبار منفصلة؛ لا إدراج DOM بديل لزر Clipboard. تُعطل subscriptions/native startup، ويُستبدل localStorage بخريطة ذاكرة وIPC بمحاكاة وfetch بحاجز، مع CSP دون اتصال. أوامر الأزرار المجاورة تُسجل في المحاكاة ولا تنفذ إجراءات Windows. تُثبّت أبعاد وحركة الجسم إلى targets المحسوبة من المصدر، وتُعرض حالات Hover/Pressed بقواعد CSS الأصلية المثبتة للاختبار. إزالة AnimatePresence تتم عبر AST داخل النسخة الاختبارية فقط، دون أي تعديل إنتاجي.
- الصور تستعمل fallback المحلي Segoe UI إن لم يكن Inter مثبتًا؛ لا تحميل للخط الخارجي. محاكاة DPR ليست اختبار Windows DPI فعليًا. hit-test داخل المتصفح وprogrammatic click/focus لا يثبتان native mouse/keyboard أو التركيز/Alt+Tab في Tauri. لم تُشغّل نسخة Bloom الجديدة على الجهاز.

## نتائج التحقق الفعلية

| الفحص | النتيجة |
|---|---|
| TypeScript strict + production frontend build | PASS، صفر أخطاء؛ TypeScript5.9.3/Node24.14.1/Bun1.4.0 |
| TypeScript unit tests | **129 PASS**، صفر فشل |
| Node tests | التشغيل الكامل **89 PASS / 3 محجوبة بالـsandbox**؛ أعيدت الثلاث نفسها دون تعديل خارج العزل المقيد، **3/3 PASS**؛ المجموع92 اختبارًا ناجحًا عبر التشغيلين |
| Clipboard/Settings UI mocks |123 تحققًا لكل حجم400×350 و600×580، و6 لتكامل Launcher؛ PASS |
| M6.2 actual-component fixture |54 تحققًا سلوكيًا +14 حالة بصرية؛ PASS |
| Rust full suite |**219 PASS، 2 ignored**؛ لا تشغيل للاختبارات التفاعلية |
| Rust clipboard_service tests |6 PASS؛ تشمل16 طلب فتح متزامن، انتظار ready، رفض الفتح أثناء الإيقاف، وفشل focus/create دون نافذة بديلة |
| Cargo check / Clippy locked offline |PASS؛ بقيت تحذيرات المصدر السابقة والـhardlink-copy fallback، دون إصلاحات خارج النطاق |
| Installer CheckOnly / workflow policy / runtime/payload guards |PASS للفحوص المحلية؛ لا بناء NSIS أو تنفيذ installer |
| Format / diff / index / scope / secrets |PASS؛ الفهرس فارغ، ولا تغييرات إعدادات/إصدارات/lockfiles أو مكونات محمية |

السجلات الأصلية محفوظة تحت `logs/windows-ci/m62-option-a-20261205`؛ لا يُستبدل سجل التشغيل الأول الفاشل. سبب اختبارات Git الثلاثة هو رفض `NtCreateDirectoryObject` لكائن MSYS أثناء clone محلي مستقل، قبل تشغيل الحارس. سجل نجاح إعادة الاختبارات كما هي: `logs/m62-implementation/git-guard-recheck.log`. لا reset/clean/stash أو تعديل لفهرس المستودع الأصلي.

أثناء بناء harness محلي جرى تصحيح تحميل CSS لنافذتين في الصفحة نفسها وأداة تثبيت JSX للمعاينة. كانت عيوب اختبار، ولم تتطلب تغيير CSS أو سلوك المنتج. تجربة CDP المحلية غير المتاحة داخل العزل استُبدلت بنمط headless المعزول الموجود بالمشروع؛ لا تُحتسب كقبول native للمؤشر/لوحة المفاتيح.

## الملفات وحالة Git

خمسة ملفات معدلة:

1. `src/App.tsx` — import وموضع الزر فقط.
2. `src-tauri/src/clipboard_service.rs` — إذن الفتح المحدود، استخراج التوجيه المتسلسل، واختبارات العزل/التزامن.
3. `scripts/clipboard-ui-fixture.tsx` — تحقق حفظ البحث/الحالة في renderer الحالي مع mock open/focus.
4. `AGENTS.md` — حدود M6.2 الدائمة، مع استثناء معتمد من منع Notch السابق.
5. `HANDOFF.md` — الحالة والاختبارات وحدود القبول.

خمسة ملفات جديدة:

1. `src/components/NotchClipboardAction.tsx`.
2. `scripts/notch-clipboard-build.mjs`.
3. `scripts/notch-clipboard-fixture.tsx`.
4. `scripts/notch-clipboard.test.mjs`.
5. `M6_2_NOTCH_CLIPBOARD_AR.md`.

الفهرس فارغ؛ HEAD بلا تغيير. الأدلة والبناء الأمامي داخل مجلدات متجاهلة مسبقًا. لا commit/push/CI/installer، ولا تغيير Bloom Custom أو Bloom الأصلي أو إعدادات/Registry/Autostart/desktop ownership أو Rust/Tauri/dependencies.

## ما يبقى للقبول

- اعتماد Product Owner للمظهر الحقيقي، التباعد والموضع، hit target والمجاورات والرمز في الثيمات/التخصيصات الفعلية.
- اختبار Windows mouse/Tab/Enter/Space والتركيز/Alt+Tab وإعادة الفتح أثناء وجود Clipboard، مع التأكد من حفظ البحث والمراقبة، عند اعتماد build وتشغيله لاحقًا بشكل منفصل.
- M6.1 السبعة تظل **USER-OBSERVED PASS**. لم تتحول اختبارات Launcher/Notch/Dock المتبقية أو استعادة Taskbar إلى PASS بهذه المهمة. لا استنتاج عن سلامة upgrade/uninstall من اختبارات المكوّنات.

**M6.2 OPTION A IMPLEMENTED — READY FOR VISUAL REVIEW**
