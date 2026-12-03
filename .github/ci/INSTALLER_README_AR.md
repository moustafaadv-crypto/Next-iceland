# Bloom Next — مُثبّت Windows x64 للاختبار

هذه حزمة NSIS غير موقّعة للاختبار اليدوي المنضبط، وليست إصدار إنتاج. لا ينشئ CI أي GitHub Release ولا يشغّل التطبيق أو المثبّت. المصدر المطابق هو `sourceCommit` داخل `manifest.json`؛ يتضمن اسم artifact أيضًا commit وrun ID والمحاولة. قارن `SHA256SUMS.txt` بالملفات بعد تنزيلها، وسجل رابط Run وartifact digest من GitHub. checksums تشمل manifest وجميع ملفات الحزمة الأخرى.

`manifest.executableSHA256` يخص EXE المضمّن فعلًا في NSIS، و`releaseExecutableSHA256` يخص ملف Release الذي يستعيده Tauri بعد التغليف. يثبت `runtimeAudit.payloadIdentity` تطابق كامل بايتات الصورة المضمّنة مع التحويل المحدد لعلامة Tauri 2.11.5 من UNK إلى NSS؛ وتبقى أي فروق أخرى محظورة.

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

Windows/runtime: عقد هذه الحزمة هو Windows 10/11 desktop مع WebView2؛ لا تعد هذه الحزمة بدعم Windows أقدم. يبقى `-C target-feature=+crt-static` وفق [مرجع Rust](https://doc.rust-lang.org/reference/linkage.html#static-and-dynamic-c-runtimes)، لكنه وحده لا يثبت غياب المتطلبات الخارجية. [UCRT مكوّن Windows](https://learn.microsoft.com/en-us/cpp/windows/universal-crt-deployment) على Windows 10/11؛ عقوده الدقيقة المقبولة ليست تبعية منفصلة على VC++ Redistributable. يمنع CI الرفع عند VCRUNTIME/MSVCP أو runtime خارجي/غير مصنف، ويفحص normal/delay imports في setup والملفات PE المستخرجة ساكنًا منه، مع حفظ التفاصيل في `manifest.runtimeAudit` و`runtime-audit.json` ضمن build diagnostics. لا يُضمّن ولا يُنزّل ولا يُشغّل VC++ Redistributable، ولا تفترض سلامة EXE محلي آخر لمجرد تشابه اسمه. Static imports لا تغطي كل استدعاءات LoadLibrary أو داخل مثبتات الطرف الثالث المضغوطة؛ يبقى اختبار التشغيل الفعلي مطلوبًا لاحقًا. Runtime الخاص بـWebView2 تديره Microsoft بشكل مستقل.

## الاختبار اليدوي لاحقًا

1. تحقق من commit وhash وحالة التوقيع غير الموقّع. قد يمنع Windows SmartScreen/Smart App Control الملف؛ لا تغيّر حماية الجهاز تلقائيًا.
2. المستخدم يغلق Bloom/Custom الجاري من tray بنفسه قبل تشغيل Next. حافظ على بياناته ومواضع pinned Dock؛ لا تختبر دوكين معًا. قفل `BloomSingleInstance` المشترك ما زال حاجز ملكية Desktop.
3. ثبّت في مجلد Next فقط، واترك خيار التشغيل في النهاية غير محدد. لا تستخدم `/UPDATE` لتجاوز تثبيت المتطلبات؛ هذه أول حزمة اختبار.
4. ابدأ Next يدويًا عندما تكون مستعدًا، وتحقق لاحقًا من الاستعادة والخروج والإزالة والـshortcuts والمتطلبات. لا تعد نجاح CI قبولًا لـM5 أو إثباتًا لعدم الانحدار التفاعلي.

لم يُنفّذ هذا الاختبار بواسطة CI أو أثناء إعداد هذه التغييرات. لا تثبيت runtimes على الجهاز اليومي ضمن هذه المهمة.
