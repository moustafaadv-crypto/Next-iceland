# نتيجة تجهيز Bloom Next

29 نوفمبر 2026 — مرحلة فصل مشروع التطوير فقط.

## النتيجة

تم إنشاء نسخة Git مستقلة على فرع `next` من المصدر النظيف `794c39b9e3fb4e189f6a3af376ab8538cd69f827`. الأصل `../bloom-publish` بقي نظيفًا. لا commit أو push أو tag أو installer أو تغيير تثبيت أو بيانات مستخدم.

الهوية `com.bloomcustom.next` والاسم Bloom Next وهدف Cargo التنفيذي `bloom-next`. منفذ التطوير 1430 وHMR البعيد 1431. مجلدات البيانات والسجلات مستقلة، واسم autostart منفصل وتفعيله الأولي مغلق. التحديثات والتغليف مغلقان. ملكية شريط المهام تستخدم قفلًا مشتركًا مع النسخة القديمة لمنع تشغيل الدوكين في نفس الجلسة؛ أحداث فتح الإعدادات خاصة بـNext.

## الفحوص المنفذة

| الفحص | النتيجة |
| --- | --- |
| تثبيت حزم Next من lockfile مع نسخ ملفات منفصلة وبدون install scripts | نجح |
| TypeScript + Vite build | نجح |
| اختبارات الواجهة في 12 عملية منفصلة | 71 نجح، 0 فشل |
| اختبارات أدوات Node | 42 نجح، 0 فشل |
| cargo check --locked --offline | نجح |
| cargo clippy --locked --offline --all-targets | نجح مع تحذيرات موثقة في سجل البناء |
| cargo test --locked --offline | 104 نجح، 0 فشل، 2 متجاهلان عمدًا |
| rustfmt للملفات المعدلة | نجح |
| git diff --check وعزل الهوية والمنافذ | نجح |
| هدف Cargo ومجلد Git مستقل بلا alternates | تحقق |
| next.ps1 Frontend واستعادة PATH بعد انتهاء الأمر | نجح |
| next.ps1 Check كاملًا بعد تجهيز الأدوات | نجح؛ السجل المحلي logs/next-bootstrap-check.log |

## ملاحظات موروثة

- تشغيل اختبارات الواجهة كلها داخل عملية Bun واحدة يفشل في اختبار windowRegion بسبب تداخل global window mock. أعدنا التشغيل على المصدر الأصلي بلا تعديل فظهر نفس الفشل. كل الملفات تنجح منفردة، ولذلك يشغّلها next.ps1 Check في عمليات منفصلة.
- فحص cargo fmt الشامل كشف تنسيقًا موروثًا في bluetooth.rs؛ لم نعدّل هذا الملف. الملفات التي تغيرت في مرحلة العزل تجتاز فحص التنسيق المحدد.
- تحذيرات Clippy وdead code الموجودة في مكونات موروثة لم تُخفَ أو تُعالج كتوسيع لنطاق المرحلة.

## لم يُختبر بعد

التشغيل المرئي واستعادة taskbar وAppBars بعد الإغلاق، الانتقال الحقيقي بين النسختين، إعادة التشغيل والتعافي من crash، السكون والاستيقاظ، تعدد الشاشات، وRAM/CPU/GPU. اختبارا WebView2 الحقيقي وtray الحي المتجاهلان يحتاجان تشغيلًا صريحًا منفصلًا. نجاح البناء والاختبارات لا يثبت اكتمال الفحوص اليدوية أو انخفاض استهلاك الرام.

## الملفات الرئيسية

- إعدادات الهوية والبناء: src-tauri/tauri.conf.json، src-tauri/Cargo.toml، vite.config.ts، package.json، bun.lock.
- عزل التشغيل: src-tauri/src/runtime_identity.rs وmain.rs وstate.rs وdiagnostics.rs وmulti_monitor.rs وupdater.rs.
- مطابقة التطبيق وسلوك أول تشغيل: commands.rs وservices.rs، src/App.tsx وDock.tsx وsettings/AboutTab.tsx وGeneralTab.tsx.
- منع الإصدار غير المقصود: build-windows.ps1 وscripts/release.mjs.
- التشغيل والتسليم: next.ps1، README_NEXT_AR.md، NEXT_BASELINE.json، AGENTS.md، HANDOFF.md، .gitignore. أدوات هذا الجهاز مستثناة من Git.

الخطوة التطويرية التالية: تنفيذ البحث باختصار عام واقتراحات البرامج في Next فقط. الكليب بورد مرحلة تالية.
