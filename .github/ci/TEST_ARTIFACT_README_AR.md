# Bloom Next — Windows x64 test artifact

هذا أثر اختبار Release غير موقّع، وليس installer أو إصدار إنتاج معتمدًا.

- `bloom-next.exe`: Rust/Tauri v2 مع frontend React/TypeScript مضمّن؛ `x86_64-pc-windows-msvc` و`tauri/custom-protocol`.
- `manifest.json`: commit وref/run id وإصدارات الأدوات وlockfile hashes ومحتويات الحزمة.
- `SHA256SUMS.txt`: SHA-256 للملفات الأخرى، بما فيها manifest. قارنه بعد تنزيل وفك artifact.
- `LICENSE`: رخصة المصدر. راجع نفس commit في المستودع للحصول على المصدر المطابق.

المتطلبات الخارجية غير مضمّنة: Microsoft Visual C++ v14 Redistributable x64 متوافق مع أدوات البناء، وMicrosoft WebView2 Runtime صالح ومتاح للمستخدم. وجود مجلد Runtime وحده لا يثبت صلاحية التثبيت؛ تحقق من التسجيل/API وبدء التطبيق داخل الضيف. راجع مصادر Microsoft الرسمية:

- https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist/
- https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution

لا توجد runtime installers أو DLLs منسوخة، ولا توقيع إنتاج أو تسجيل autostart أو installer upgrade/uninstall behavior في هذه الحزمة. تحميل artifact لا يثبت قبول المنتج، ونجاح Shell لا يثبت صحة واجهة التطبيق.

استخدم بيئة Windows تفاعلية معزولة فقط، مع شبكة/Clipboard redirection معطلتين عند الإمكان، readonly input وexport محدود، وبيانات اختبار محلية وخطة استرداد. تحقق من VC++ وWebView2 قبل الاختبار، وابدأ بملكية Desktop واستعادة Taskbar والـwatchdog. لا تبدأ التطبيق فوق Bloom Custom اليومي، ولا تضع self-hosted runner على الجهاز اليومي.

اختبارات hotkeys/focus/Notch/Dock/AppBars/recovery/launching والـCPU/RAM والشاشات/DPI تحتاج QA تفاعليًا منفصلًا. استخدم نفس EXE والـhash، واحفظ أدلة الضيف قبل التخلص منه. الحالة الافتراضية للتقييم التفاعلي: **NOT VERIFIED**.
