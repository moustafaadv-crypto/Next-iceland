# Bloom Next — مُثبّت Windows x64 للاختبار

هذه حزمة NSIS غير موقّعة للاختبار اليدوي المنضبط، وليست إصدار إنتاج. لا ينشئ CI أي GitHub Release ولا يشغّل التطبيق أو المثبّت. المصدر المطابق هو `sourceCommit` داخل `manifest.json`؛ يتضمن اسم artifact أيضًا commit وrun ID والمحاولة. قارن `SHA256SUMS.txt` بالملفات بعد تنزيلها، وسجل رابط Run وartifact digest من GitHub. checksums تشمل manifest وجميع ملفات الحزمة الأخرى.

## الهوية

- التطبيق: `Bloom Next`؛ المعرف `com.bloomcustom.next`؛ التنفيذ `bloom-next.exe`.
- التثبيت للمستخدم الحالي فقط: `%LOCALAPPDATA%\Bloom Next`؛ يرفض المثبّت اختيار مجلد آخر أو تمرير `/D` لمسار مختلف، وكذلك junction/symlink أو مجلد يحتوي `bloom.exe`. نفس فحص المجلد يحمي الإزالة.
- إزالة البرامج: `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Bloom Next`؛ مسار التثبيت المحفوظ: `HKCU\Software\Bloom Next\Bloom Next`.
- اختصار Start Menu الافتراضي: `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Bloom Next\Bloom Next.lnk`.
- الإعدادات: `%APPDATA%\com.bloomcustom.next\settings.json`؛ بيانات WebView2 ضمن `%LOCALAPPDATA%\com.bloomcustom.next`؛ لا استيراد من Bloom/Custom.
- لا تسجيل autostart من المثبّت أو أول تشغيل. التفعيل اليدوي اللاحق من إعدادات Next يستخدم قيمة `Bloom Next` وحدها.
- خيار تشغيل التطبيق في صفحة النهاية **غير محدد افتراضيًا**؛ لا تحدده قبل إغلاق Bloom الجاري بنفسك. التشغيل الصامت `/R` مرفوض. اختيار تشغيله من الصفحة إجراء يدوي صريح.
- إعادة تثبيت نفس الإصدار وترقية Next تخص Next فقط، مع منع downgrade؛ أي اختيار لحذف بيانات التطبيق أثناء إزالة Next يخص معرف Next وحده.

## متطلبات التشغيل

WebView2: المُثبّت يحتوي **Microsoft Evergreen Bootstrapper فقط** (`embedBootstrapper`, واجهة Microsoft مرئية)، وليس Runtime كاملًا للعمل دون شبكة. عند غياب التسجيل، يقوم bootstrapper بتنزيل Runtime من Microsoft؛ يلزم الإنترنت وقد تتدخل سياسات المؤسسة أو Edge Update أو طلبات صلاحياته. وجود تسجيل Runtime قديم/تالف لا يثبت صلاحيته؛ لا يُصلح هذا المسار تلقائيًا عدم اتساق التسجيل والملفات. لا تُزل Runtime المشترك عند إزالة Next. راجع [Microsoft WebView2 distribution](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) و[خيارات Tauri](https://v2.tauri.app/distribute/windows-installer/#webview2-installation-options).

VC++: هذا المسار يبني تطبيق x64 باستخدام `-C target-feature=+crt-static` وفق [مرجع Rust](https://doc.rust-lang.org/reference/linkage.html#static-and-dynamic-c-runtimes). يتحقق CI من PE/imports ويمنع رفع الحزمة إذا ظهرت تبعية VC++ ديناميكية؛ لا يُضمّن ولا يُنزّل ولا يُشغّل VC++ Redistributable. لا تعمم هذا على ملف EXE القديم المبني مباشرةً عبر Cargo: قد يحتاج ذلك الملف إلى [Microsoft VC++ v14 x64 Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/) بإصدار لا يقل عن أدوات البناء. Runtime الخاص بـWebView2 تديره Microsoft بشكل مستقل. راجع manifest وpe-imports.log لإثبات نتيجة البناء الفعلي.

## الاختبار اليدوي لاحقًا

1. تحقق من commit وhash وحالة التوقيع غير الموقّع. قد يمنع Windows SmartScreen/Smart App Control الملف؛ لا تغيّر حماية الجهاز تلقائيًا.
2. المستخدم يغلق Bloom/Custom الجاري من tray بنفسه قبل تشغيل Next. حافظ على بياناته ومواضع pinned Dock؛ لا تختبر دوكين معًا. قفل `BloomSingleInstance` المشترك ما زال حاجز ملكية Desktop.
3. ثبّت في مجلد Next فقط، واترك خيار التشغيل في النهاية غير محدد. لا تستخدم `/UPDATE` لتجاوز تثبيت المتطلبات؛ هذه أول حزمة اختبار.
4. ابدأ Next يدويًا عندما تكون مستعدًا، وتحقق لاحقًا من الاستعادة والخروج والإزالة والـshortcuts والمتطلبات. لا تعد نجاح CI قبولًا لـM5 أو إثباتًا لعدم الانحدار التفاعلي.

لم يُنفّذ هذا الاختبار بواسطة CI أو أثناء إعداد هذه التغييرات. لا تثبيت runtimes على الجهاز اليومي ضمن هذه المهمة.
