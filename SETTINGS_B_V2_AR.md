# Settings Structured Sidebar B V2 — تنفيذ محلي

6 ديسمبر 2026. **SETTINGS B V2 READY FOR VISUAL REVIEW**.

## قبل وبعد

قبل: General،Appearance،Notch،Dock،Overlays،About. كانت أداتا Launcher/Clipboard داخل General،والنسخ والاستعادة في About،والأبعاد المتقدمة في مقدمة Notch.

بعد: **General → Appearance → Notch → Dock → Overlays → Launcher → Clipboard → About**. ثمانية وجهات مباشرة دون تنقل متداخل،وبفواصل خفيفة فقط. نقلنا Clock/Battery Alert إلى Status & clock في Notch،وExport/Import إلى General/Backup & recovery،وفصلنا Reset بصريًا. Notch مرتبة Behavior → Panels → Music → Status → Weather → Shelf → Size/layout. Dock تجمع Behavior/displays،Icons/previews بما فيها Start icon،Windows controls،Extras. Overlays تفصل Placement/timing،Volume،Brightness. لا updater قديم أو ميزة غير موصولة أعيد تفعيلها.

## تغطية الجرد وحفظ البيانات

الـ87 مدخلًا مجمّعًا موثقة في `scripts/settings-v2-inventory.json` بوجهتها ومصدرها،وبقيت كلها ضمن الصفحات الجديدة. يقارن `settings-v2-contract.json`،المستخرج من ملفات بداية المهمة،كل صف أصلي بربط قيمته وhandler ونطاقه وخيارات select وشروط ظهوره. الاختبارات تؤكد عدم تغيير أي saveSetting key/value expression أو default سابق. المفاتيح القديمة وغير المعروفة وقيم strings وصيغة Import/Export لم تتغير؛ لا schema migration،ولا تغيير Rust/IPC/capabilities/tauri.conf/lockfiles.

الحفظ الفوري وApply shortcut يحتفظان بالسلوك السابق. اختبار React الفعلي يثبت أن التنقل لا يكتب إعدادات،وأن تغيير الساعة يحفظ `bloom-time-format-24h` كنص،وأن مفتاحًا اصطناعيًا غير معروف يبقى محفوظًا. لم نستخدم إعدادات النسخة المثبتة أو بيانات الحافظة الشخصية.

## التحسين البصري والوصول

- نفس نافذة740×560؛ Sidebar184px،وفي620px يصبح148px. لا WebView جديد.
- العنوان24px بدل23 في B الأول،وصف الصف11.5px/1.55،عنوان الصف13.5px/1.45؛ الصف58px على الأقل مع padding12×14. أيقونات Bloom/Lucide14px/stroke1.5 كما هي.
- Clipboard صفحة مستقلة دون تكرار عنوانها داخل البطاقة. مجموعتان واضحتان للمراقبة والتفضيل،والنص العربي13px/1.85 مع RTL. احتفظنا بكل تحذيرات كلمات المرور والتخزين المؤقت،واستبدلنا الصندوق التحذيري الثقيل بخط جانبي خفيف.
- Preview حقيقي مطوي افتراضيًا وغير sticky،بوظائفه الأصلية؛ مشهدا الساعة والبطارية انتقلا إلى معاينة Notch. Jump to section يمرر محتوى Settings وينقل focus إلى عنوان القسم.
- Reset/Restart/Quit/Export/Import أصبحت buttons أصلية. حقول الصفوف ترتبط بعناوينها عبر aria-labelledby،مع الاحتفاظ بـARIA الموجودة. select له سهم native وحالات focus وdisabled واضحة.
- خيارات Media Layout/C/F وpresets الأيقونات أصبحت buttons،واختيار المدينة يعمل بالنقر/الكيبورد بدل mouse-down وحده. محرر widgets يضيف بديل Add left/right مسمّى للسحب ويحترم سعة المنطقتين،مع أسماء لأزرار الترتيب. لا تغيير renderer أو قياسات Notch الفعلية.

قياسات عينة740×560: مساحة المحتوى549×510؛ Sidebar184؛ Preview Notch المطوي49px مقابل نحو274px للمعاينة الحالية القديمة المفتوحة. General أصبح ارتفاعه658px بدل1482px في المرجع السابق؛ لا يعني ذلك حذف خيارات،فالأدوات والساعة نُقلت. Notch Full2340px وDock Full1276px في ملف الحالة الاصطناعي المحدد. النص الطويل في Clipboard620 يلتف ويحتاج تمريرًا رأسيًا،ولا يُخفى تحذير الخصوصية لضغط الصفحة.

## إصلاحات P0 المثبتة

- فشل load_settings يظهر alert مع Retry بدل كشف defaults دون تفسير. يبقى المستخدم قادرًا على إغلاق النافذة؛ النص يحذره من تحرير قيم افتراضية قبل إعادة المحاولة.
- فشل قراءة/تغيير autostart له رسالة واضحة وحاجز طلب واحد أثناء التغيير. **لم تتغير أي startup registration على المضيف**؛ فشل المحاكاة لا يدّعي نجاح/فشل التسجيل الأصلي.
- Import وExport يشتركان في حاجز ref يمنع الطلب المكرر والمتبادل فورًا،وتعطيل الزرين أثناء العمل؛ يتحرر في finally عند النجاح/الإلغاء/الخطأ. تبقى رسائل العملية وصيغة الملف ونسخة الاستعادة ومسارات IPC السابقة.
- لم نغير Settings close/Quit/Restart أو queue save ordering أو clipboard_configure؛ فجوات الإغلاق المحتملة المذكورة في التدقيق تحتاج إعادة إنتاج موجهة وموافقة على أي refactor. ليست عيوب native مثبتة ولم يُدّع إصلاحها.

## الصور والمعاينة

افتح `E:\Mine\Work\Projects\Custom Island\bloom-next\logs\settings-b-v2\preview\index.html` لمقارنة B الأول وB V2 جنبًا إلى جنب. يحتوي كل الصفحات والثيمتين والمقاسات الثلاثة وملفات الحالات الاصطناعية. مصدر المقارنة الأول محفوظ دون تعديل في `logs/settings-design-review`.

الصور الفعلية من React المعزول في `logs/settings-b-v2`:

- `general-dark-740.png`،`appearance-light-740.png`،`clipboard-dark-740.png`،`launcher-dark-740.png`.
- `notch-dark-740.png`،`dock-light-960.png`،`clipboard-light-620.png`،وبقية36 صورة تسمى `<page>-<theme>-<width>.png`.
- `clipboard-focus.png`،`general-hover.png`،`launcher-pending.png`،`notch-limited.png`،`clipboard-loading.png`.
- `fault-load.png`،`fault-autostart.png`،`fault-export-pending.png`،`fault-import-pending.png`.

المعاينات تستخدم المكونات المعدلة الحقيقية وCSS/assets مع IPC وstorage وfetch وهمية. لا تثبيت أو تشغيل للتطبيق/installer. لا تعادل محاكاة المتصفح Mica أو DPI/Alt+Tab/قارئ الشاشة أو قبول Windows.

## نتائج التحقق

| التحقق | النتيجة |
|---|---|
| TypeScript وproduction build النهائي | PASS |
| اختبارات TypeScript الحالية |129 PASS،0 FAIL|
| Node،بما فيها M6.1/M6.2 وinstaller/runtime |97 PASS،0 FAIL|
| عقود Settings الجديدة |5 PASS؛ تضمنت المقارنة المستقلة بالقيم والشروط السابقة|
| Rust |219 PASS،2 ignored،0 FAIL|
| Cargo check/Clippy locked offline |PASS؛ تحذيرات موروثة18 للـbinary و14 للـtest target|
| Installer CheckOnly |PASS؛ لم يُبنَ installer أو يُنفذ|
| React responsive/state |47 حالة،0 JS errors،0 overflow أفقي للمحتوى|
| React integration |22 تحققًا ناجحًا للتنقل والحفظ وfocus/widgets والخصوصية|
| Load/autostart fault injection |ظهور alert؛ لا أوامر OS حقيقية|
| Export double click |طلب IPC وهمي واحد|
| Import/Export pending |طلب واحد وتعطيل الزرين؛ Clipboard loading يعطل خياري المراقبة|
| Git diff/secrets/scope |PASS؛ الـindex فارغ وHEAD لم يتغير|

تعثرت محاولة الاختبارات الأولى في3 اختبارات disposable Git clone بسبب sandbox/MSYS NtCreateDirectoryObject،ثم اجتازت المجموعة الكاملة بعد السماح بالتشغيل خارجه؛ لا تعديل لاختبارات installer لإخفاء التعثر. سجلات الأدلة محلية تحت `logs/settings-b-v2`،خصوصًا `regression-approved.log` و`contracts-final.log` و`renders.json` و`validation.json`.

لإعادة فحص المعاينة دون التطبيق: `.tools/bun.exe scripts/settings-v2-build.mjs` ثم `node scripts/settings-v2-ui.mjs`. جميع المسارات والتأثيرات في fixture معزولة؛ هذه ليست أوامر تشغيل Bloom.

## الملفات والمخاطر

جميع ملفات M6.2 العشرة السابقة مطابقة لبصمات البداية،بما فيها AGENTS/HANDOFF وApp.tsx وclipboard_service.rs واختباراتها. ملفات Settings الجديدة منفصلة أدناه في حالة Git؛ لم نعدّل الأصل أو Custom أو النسخة المثبتة أو Windows.

تبقى المراجعة البصرية للمنتج على Windows،ومقاييس DPI وhigh contrast وقراءة الشاشة،ونوافذ native dialogs وأخطاء autostart الحقيقية NOT TESTED. قبول M6.1 السابق7/7 هو USER-OBSERVED؛ لا تمنح هذه المهمة PASS إضافيًا للـNotch/Dock/Launcher أوTaskbar restoration. لا تشغيل/إغلاق لتطبيقات Bloom ولا تغيير desktop ownership.

لا commit أو push أو CI أو installer. الحالة **جاهزة للمراجعة البصرية فقط**.


## فصل الملفات وحالة Git الدقيقة

ملفات Settings المعدلة tracked (12)،ولا يتضمن أي منها ملف M6.2 محميًا:

- `src/Settings.tsx`
- `src/components/StatusWidgetConfig.tsx`
- `src/settings/AboutTab.tsx`
- `src/settings/ClipboardSettings.tsx`
- `src/settings/DockTab.tsx`
- `src/settings/FeaturePreview.tsx`
- `src/settings/GeneralTab.tsx`
- `src/settings/NotchTab.tsx`
- `src/settings/OverlaysTab.tsx`
- `src/settings/SettingRow.tsx`
- `src/settings/types.ts`
- `src/settings/useSettings.ts`

الملفات الجديدة الخاصة بهذه المهمة (12): التقرير،Styles،ثلاثة مكونات Settings،وسبعة ملفات اختبار/جرد/معاينة. بقية untracked هي ملفات M6.2 السابقة. جميع ملفات الأدلة والصور تحت logs متجاهلة.

```text
 M AGENTS.md
 M HANDOFF.md
 M scripts/clipboard-ui-fixture.tsx
 M src-tauri/src/clipboard_service.rs
 M src/App.tsx
 M src/Settings.tsx
 M src/components/StatusWidgetConfig.tsx
 M src/settings/AboutTab.tsx
 M src/settings/ClipboardSettings.tsx
 M src/settings/DockTab.tsx
 M src/settings/FeaturePreview.tsx
 M src/settings/GeneralTab.tsx
 M src/settings/NotchTab.tsx
 M src/settings/OverlaysTab.tsx
 M src/settings/SettingRow.tsx
 M src/settings/types.ts
 M src/settings/useSettings.ts
?? M6_2_NOTCH_CLIPBOARD_AR.md
?? SETTINGS_B_V2_AR.md
?? scripts/notch-clipboard-build.mjs
?? scripts/notch-clipboard-fixture.tsx
?? scripts/notch-clipboard.test.mjs
?? scripts/settings-v2-build.mjs
?? scripts/settings-v2-contract.json
?? scripts/settings-v2-contract.mjs
?? scripts/settings-v2-fixture.tsx
?? scripts/settings-v2-inventory.json
?? scripts/settings-v2-ui.mjs
?? scripts/settings-v2.test.mjs
?? src/SettingsV2.css
?? src/components/NotchClipboardAction.tsx
?? src/settings/RecoverySettings.tsx
?? src/settings/SectionJump.tsx
?? src/settings/StatusSettings.tsx
```

HEAD: `3c8b04be72b48859af4c67e277dcef14fa837761`،branch: `ci/windows-foundation`؛ staged files: صفر. مطابقة بصمات ملفات M6.2 العشرة: PASS.
