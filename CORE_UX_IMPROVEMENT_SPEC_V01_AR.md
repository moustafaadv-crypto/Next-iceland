# Report B — Core UX Improvement Specification V01

2026-12-01 — **مراجعة ومواصفات مقترحة فقط؛ لا تنفيذ أو تغيير لسلوك UI.**

## الملخص التنفيذي بالعربية

المرجع هو مصدر Bloom Next الحالي، وليس UX Lab. النوتش والـDock يملكان أصلًا hover/grace ومنطق حماية التفاعل؛ المشكلة ليست غياب كل هذه الآليات. توجد مناطق حافة بعرض/ارتفاع الشاشة، وهوامش hit-test وpreview كبيرة، مع اختلاف سياسة الشاشة الأساسية والإضافية. المطلوب فصل **منطقة إظهار العنصر** عن **منطقة استمرار التفاعل** وعن **منطقة الرسم والظل**.

أيقونة بطارية الكمبيوتر موحدة أصلًا في `BatteryIcon`. الاختلافات تأتي من حاوياتها ومواقعها وshared-layout/card zoom. السبب الفعلي للقفزة المبلغ عنها **لم يُثبت بتتبّع runtime**؛ لا ينبغي تغيير springs أو حذف الحركة بالتخمين. توجد كذلك مشكلات مؤكدة بالمصدر في مصدر بيانات البطارية وتنظيف listeners؛ ينبغي حلها قبل اعتماد ألوان ثابتة المعنى.

أوصي مبدئيًا بخيار **B: الأخضر للطاقة الخارجية المتصلة، حتى عند 100%**، مع الاحتفاظ بحالة الشحن الفعلية كمعلومة مستقلة في النص/tooltip. هذه توصية **غير معتمدة وغير منفذة**. لا bolts أو badges أو رموز تحذير جديدة؛ إزالة bolt الحالي جزء من التغيير المقترح بعد الموافقة.

## طريقة تصنيف النتائج

- **VERIFIED:** كود/معادلة/شرط مؤكد في المصدر الحالي. لا يعني ملاحظة التشغيل على Windows.
- **INFERRED:** أثر محتمل مستنتج من المصدر؛ يحتاج reproduction/trace.
- **PROPOSED:** سلوك أو تصميم تنفيذي للمراجعة فقط.
- **NOT YET VERIFIED:** سلوك فعلي أو سبب بصري لم يُقَس. لم نصل لضيف Sandbox جاهز؛ التفاصيل في Report A.

جميع مسارات المصدر أدناه داخل `E:\Mine\Work\Projects\Custom Island\bloom-next`. أرقام الأسطر نقاط بدء في snapshot المراجع، وقد تتغير لاحقًا. قوائم tests هنا **خطة مستقبلية**؛ نجاح فحوص M0–M4 لا يعني أن المتطلبات الخمسة اجتازت القبول.

## UX-01 — Precise Hover Reveal

### الحالي والأسباب المؤكدة

| الحالة | النتيجة والمصدر |
| --- | --- |
| VERIFIED | `services.rs:2338,2729,2991`: منطقة كشف أساسية تمتد بعرض الشاشة: أعلى `8 × scale`، وأسفل `16 × scale`. dwell افتراضي 200ms للنوتش و100ms للـDock، قابل للضبط حتى 2000ms. مهلة الدخول لا تجعل المنطقة محاذية للعنصر |
| VERIFIED | `services.rs:2850`: hit-test النوتش يضيف 20px جانبيًا، 5px أسفل، hysteresis قد يبلغ 10px، وامتدادًا جانبيًا 60px قرب الحافة. الـDock له 5/8/5px وهوامش استمرار مماثلة (`services.rs:3094`) |
| VERIFIED | `App.tsx:955` و`Dock.tsx:280`: active/grace/none مع 800ms خروج. native hover expiry إضافي 500ms. `releaseNotchHover` عند `App.tsx:1809` يغلق `isOpen` فورًا إلا عند pin للكتابة؛ grace الظهور لا تعني إبقاء panel مفتوحًا |
| VERIFIED | Dock يضم context menu وAdd popup وnative menu إلى interaction hold. preview retention موجود عبر hover refs/geometry. `Dock.tsx:360` يوسع `DOCK_RECT` عند preview بمقدار 500px لكل جانب و320px أعلى |
| VERIFIED | Windows region منفصل: `App.tsx:923–949`, `Dock.tsx:1000` و`windowRegion.ts` يحتفظون بمناطق الرسم والظلال أثناء الحركة. توسيع `DOCK_RECT` لا يثبت وحده أن كامل المستطيل الفارغ يلتقط النقرات؛ يتقاطع مع OS region |
| VERIFIED | الشاشة الإضافية تستخدم top strip 8 physical px فوريًا (`multi_monitor.rs:79,194`)؛ ليست نفس سياسة dwell وDPI الأساسية. `App.tsx:958` يستثني secondary notch من فرع smart/peek المعتاد خارج fullscreen |
| VERIFIED | Overlay primary يكشف volume/brightness من شريط جانبي 8px بطول الشاشة (`services.rs:3384,3437`). الشاشات الأخرى تقيد أجزاء من ذلك بمساحة card (`multi_monitor.rs:245`). توجد حماية لمستطيل mixer ومدة استمرار |
| VERIFIED | Overlays أيضًا event-driven: volume/brightness events، splash/update، وليست hover-only (`Overlay.tsx:739,878`). انتظار الإخفاء 1500ms أو 700ms للمixer، والحدث العادي 2000ms ثم انتظار exit 400ms |
| INFERRED | مناطق الحافة الكاملة تسبب reveal بعيدًا عن footprint؛ ضغط الهوامش بلا فصل أغراضها قد يعطل OLE drag أو عبور preview أو استمرار click-through خلال الحركة |
| INFERRED | keyboard menu يقع بعد gap 8px (`App.css:44`)، وليس له hold مستقل في `isAnyInteraction`. مغادرة pill ببطء عبر الفراغ قد تستدعي إغلاق panel قبل الوصول للابن؛ يلزم reproduction، فلا نسجلها كفشل Native مُشاهد |

### المتوقع والحل المقترح

**PROPOSED:** لكل عنصر ولكل شاشة ثلاث هندسات منفصلة:

1. **Reveal zone:** مرتبطة بالمكان المستهدف للعنصر وهو مخفي، ومحدودة بعرضه/ارتفاعه الفعلي مع سماح صغير موثق. لا نستخدم rect المتحرك خارج الشاشة كهدف وحيد. الشريط الجانبي للـHUD يحاذي card الوسطى، مع إبقاء أحداث الصوت/السطوع فعالة دون hover.
2. **Interaction union:** العنصر + الأبناء المرئيون المملوكون له + ممر عبور ضيق إلى menu/preview. child يحمل hold واضحًا حتى close؛ لا يستخدم مستطيل شاشة كامل كبديل عن ownership.
3. **Paint/OS region:** يغطي flares/shadows والانتقالات دون منحه تلقائيًا حق reveal أو keeping-open. يحتفظ بالحماية الضرورية للـOLE والـnative drag.

حالات مقترحة مستقلة: `hidden → reveal-pending → visible → held-by-interaction → dismiss-pending → hidden`. إلغاء مهلة الخروج عند دخول child/عودة hover؛ collapse للـpanel يتبع ownership/grace بدل DOM leave وحده. اقتراح البداية 150–250ms للخروج/عبور gap، مع الحفاظ على إعداد dwell الحالي للتوافق؛ هذه قيم تجربة وليست أرقام أداء مثبتة أو قرارًا نهائيًا.

**بديل أقل تغييرًا:** تضييق reveal فقط أولًا مع بقاء hysteresis/paint كما هما، ثم معالجة child holds. **بديل أوسع غير موصى به كبداية:** إعادة كتابة كل مسارات hit-testing والـregions دفعة واحدة. توحيد الإحداثيات والعقد قبل تقليل الهوامش يمنع علاج flicker بإعادة توسيع الشاشة.

**الملفات/التبعيات:** `services.rs`, `multi_monitor.rs`, `commands.rs` لأوامر geometry/holds، `state.rs`, `App.tsx`, `Dock.tsx`, `Overlay.tsx`, `windowRegion.ts`, `dockGeometry.ts`. لا تغيير AppBar/taskbar reservation. يلزم اختبار native drag، mouse capture، menus وmixed DPI قبل القبول.

## UX-02 — Notch Element Geometry & Alignment

**VERIFIED:** توجد flex containers فعلًا: `.side-content`, `.passive-features-group`, `.passive-feature`, `.time-center` (`App.css:155,249,501`). الجانبان متوازنان حول الساعة. `statusFitWidth` يقيس `offsetWidth` ويزيد خلال hover فقط لمنع jitter (`App.tsx:3012–3027`). هذه آليات تُحفظ.

**VERIFIED:** ما زال حساب العرض يجمع تخمينات `totalWidgets × 50` وkeyboard=28 وbattery percentage=27، مع حدود ثابتة لعدة أوضاع (`App.tsx:3297–3342`). حد 380 موجود في فرع التخمين، بينما `Math.max(..., statusFitWidth...)` لا يمثل سقفًا عامًا يضمن البقاء ضمن الشاشة. لغة لوحة المفاتيح ومؤشرات الساعة absolute، والـexpanded battery absolute في أعلى اليمين. طبقتا `zoom:scale` ثم `zoom:cardScale` تؤثران على المقاسات. الخط Inter مع fallback لخط النظام، لذلك لا نفترض تطابق مقاييس العربية والإنجليزية.

**INFERRED:** نمو نص طويل/قيمة نظامية أو تغير خط fallback يمكن أن يوسع مجموعة أو يزاحم slot مجاورًا. الظهور خارج الشاشة أو التصادم الفعلي **NOT YET VERIFIED**. لا نحذف عرض الأيقونات الثابت الضروري أو نغير ترتيب التصميم.

**PROPOSED — عقد layout قابل لإعادة الاستخدام:**

- كل مجموعة icon/text في container مستقل: `inline-flex`, ارتفاع/line-height واضحان، gap/padding منطقيان؛ عرض المحتوى + padding بدل عرض تخميني حسب عدد العناصر.
- intrinsic size ثابت للأيقونات و`flex-shrink:0`، و`min-width:0` للنص. max-inline-size من مساحة الشاشة المتاحة عند scale، ثم truncation للنص الطويل مع التفاصيل في tooltip القائمة.
- توثيق slots الساعة واللغة والبطارية والفواصل، وحساب عرض كل مجموعة مرئية فعلًا. الاحتفاظ باتزان الساعة وسلوك grow-only داخل جلسة hover، مع سقف display-aware؛ لا قياس layout وIPC في كل frame.
- tabular numerals للقيم المتغيرة؛ reserve عرض النسبة حتى ثلاث خانات عند تفعيلها. bidi isolation للأسماء/الأرقام المختلطة، وlogical padding/inset؛ لا قلب صف كامل لأن عنوانًا عربيًا فقط ظهر.
- اعتماد optical baseline من الرسم الحالي المعتمد، لا تعديل pixel offsets منفردًا لكل نسخة. توحيد `content height` و`glyph bounds` و`click target` كمفاهيم منفصلة.

**بديل:** إبقاء الحسابات الحالية وإضافة سقف/truncation فقط كبداية منخفضة المخاطر؛ أقل دقة للمجموعات الديناميكية. **الملفات:** `App.tsx`, `App.css`, `notchWidths.ts`, `windowRegion.ts`, وربما helper layout صغير لاحقًا بعد الموافقة. تعارض مهم: scale العام مقابل cardScale الخاص؛ حسمه مطلوب قبل UX-04.

## UX-03 — Windows Start/Search Visibility Integration

**VERIFIED:** التعرف موجود جزئيًا. `commands.rs:636` يفحص executable للـforeground (`StartMenuExperienceHost.exe` أو `SearchHost.exe`). `services.rs:1525,1896,2296` يستخدم class/process/title لاعتبار Start/Search shell surfaces ويستبعدها من حسابات overlap/fullscreen معينة. يوجد WinEvent foreground hook أصلًا (`services.rs:419`).

**VERIFIED:** يوجد تعامل مختلف للـDock: بعد dwell على أيقونة أو طلب popup، `set_dock_popup_active` قد يرسل Escape لإغلاق Start ويحافظ على shell interaction (`commands.rs:35–54`, `Dock.tsx:1173`). ذلك لا يحقق وحده temporary visibility للعنصرين. معادلات `App.tsx:956` و`Dock.tsx:299` لا تحتوي سبب ظهور Start/Search مستقلًا، وpeek قد يبقى مخفيًا دون تفاعل. smart Dock يفحص overlap نوافذ أخرى أيضًا، فلا يكفي اعتبار foreground الحالي Shell.

**NOT YET VERIFIED:** صحة أسماء hosts/classes عبر Windows builds واللغات، Search في كل طرق فتحه، موضع Surface على شاشات متعددة. التعليقات المتعلقة بإصدار Windows ليست إثباتًا على الجهاز الحالي.

**PROPOSED:** signal أصلي منفصل عن overlap: `ShellSurfaceState(kind, visible, hwnd/pid, displayId, generation)`. يُعاد استخدام مسار WinEvent/foreground الحالي، مع show/hide/destroy عند الحاجة، وجدولة recompute صغيرة بدل عمل ثقيل داخل callback. التحقق يجمع foreground/root، visibility/noncloaked status وهوية المضيف؛ لا اسم process يعمل في الخلفية وحده ولا عنوان مترجم ولا key-down للـWindows وحده.

Windows يوفر حدث foreground عامًا، لكن ليس عقدًا رسميًا يقول إن أي process باسم SearchHost يعني أن Search مرئية. يلزم التقاط أحداث على إصدارات Windows المستهدفة؛ Microsoft نفسها توصي بالتحقق من الأحداث التي تصدرها العناصر. [WinEvent constants](https://learn.microsoft.com/en-us/windows/win32/winauto/event-constants)، [SetWinEventHook](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setwineventhook).

- عند تأكيد سطح Start/Search، يحصل Notch وDock **المؤهلان على الشاشة المستهدفة** على سبب ظهور مؤقت. لا تغيير mode أو setting أو محتوى panel أو AppBar؛ لا تظهر ميزة disabled أو غير مختارة لهذه الشاشة.
- عند Escape/Alt+Tab/اختفاء Surface يُزال السبب وحده. إذا بقي hover/menu/panel hold يستمر العنصر؛ لا يُرسل hide عالمي يمحو الأسباب الأخرى.
- الإظهار لا ينقل focus ولا يعيد topmost في loop فوق Start. يلزم تقييم سياسة إغلاق Start الحالية عند hover Dock: الحفاظ عليها أم تغييرها قرار منتج منفصل؛ ليست جزءًا ضمنيًا من visibility override.
- البديل المفضل: reuse WinEvent + reconciliation الموجود. بديل fallback: UI Automation محدود ومفعّل فقط إذا أثبت Windows build عدم كفاية المسار الأول؛ قد يحتاج feature/dependency منفصلة وموافقة. لا keyboard hook جديد لرصد Windows key، ولا process enumeration عند كل mouse move.

**الملفات:** `services.rs`, `commands.rs`, `state.rs`, `multi_monitor.rs`, `App.tsx`, `Dock.tsx`؛ capabilities/هوية/Tauri window labels تبقى كما هي ما لم يثبت احتياج محدد. الواجهة الحالية لا تعرض global notch-enabled مماثلًا لـdock-enabled في الملفات المفحوصة؛ أهلية Notch تُستمد من window/display selection، ولا نفترض إضافة setting جديدة.

**قرار مفتوح:** إظهار الشاشة التي تحتوي Start/Search أم جميع الشاشات المختارة؟ أوصي بالشاشة المعنية مع استمرار الأسباب المحلية على البقية. fullscreen العادي يكون soft hide يُتجاوز فقط عند Surface مرئية ومؤكدة؛ capture/secure desktop والميزة disabled تظل أعلى أولوية. exclusive fullscreen يحتاج قبولًا مستقلًا.

## UX-04 — Battery Consistency & Animation

**VERIFIED:** الرسم واحد فعلًا: `BatteryIcon` عند `App.tsx:222`، SVG بمقاس 20×10 داخل wrapper ارتفاعه 14. تستعمله status hover (`3222`)، expanded (`3606`)، pulse (`3927`) وclock (`4069`). لا أساس لافتراض وجود رسمين مختلفين يجب استبدالهما.

**VERIFIED:** النسخ الثلاث ذات الانتقال تتشارك `layoutId="notch-battery-icon"`. تنتقل من clock indicators absolute بجوار الساعة (`App.css:256`) إلى widget inline ثم `.expanded-battery` عند top 18/right 10 وtranslateY(-50%) (`App.css:70`). outer width/height springs مختلفة (`App.tsx:3525`)، وcardScale قد يغير حجم الحاوية كلها. `showClockBattery` يحاول منع عرض النسختين في الحالة المستقرة (`3297`)، لكن AnimatePresence/exiting transitions تحتاج فحصًا أثناء الحركة.

**INFERRED:** shared-layout projection عبر ancestors/zoom ومقاييس حاويات مختلفة، مع تغير عرض النسبة من 99 إلى 100، قد يسبب الحركة المبلغ عنها. SVG fill يتغير داخليًا؛ outer SVG ثابت. الـbolt الحالي absolute، فلا نعتبر ظهوره وحده سبب تغيير عرض layout.

**السبب الفعلي للقفزة: NOT YET VERIFIED.** لا أوصي بتنفيذ إزالة layoutId أو تعديل spring محدد قبل trace يميز:

1. mount/exit overlap وعدد العناصر بنفس layoutId؛
2. source/destination bounding boxes وcomputed zoom/transform لكل parent؛
3. زمن click وisOpen/isHovered/bloomMode والـwidth/height targets؛
4. وصول percent/charging updates بالتزامن مع الحركة؛
5. حالات cardScale=1 ثم قيم مختلفة، ونسبة ظاهرة/مخفية، reduced motion والنقر السريع.

**PROPOSED بعد التشخيص:** عقد بصري واحد من expanded الحالية، مع قياس glyph/slot واحد في كل المواضع واحتفاظ بالتفاصيل. إن ثبت projection سببًا، نقارن position-only interpolation بين anchors ثابتة ببديل crossfade بلا نقل مشترك. إن ثبت تغير عرض النسبة، يُثبت slot digits قبل تغيير الحركة. لا تُبدل وظيفة panel أو معلومات tooltip، ولا تُزال animations أخرى.

**الملفات:** `App.tsx` و`App.css` بالدرجة الأولى؛ استخراج helper/component عند الحاجة فقط، فالمكون المشترك موجود أصلًا. **قرار منتج:** هل تحافظ الأيقونة على حجم screen/DIP ثابت مع cardScale مختلف أم تتبع تكبير البطاقة؟ أوصي باستثناء status glyph من تكبير البطاقة إذا كان المقصود تطابقًا بصريًا حرفيًا؛ لا يُطبق دون اعتماد ومعالجة صحيحة للـlayout/hit boxes.

## UX-05 — Battery Icon State Colors

### المصدر الحالي والعيوب المؤكدة

| التصنيف | النتيجة |
| --- | --- |
| VERIFIED | `BatteryIcon` يلون fill أخضر للشحن، أحمر عند `level <= threshold`، وأبيض hard-coded في الوضع الصحي، ويضيف bolt أثناء الشحن (`App.tsx:266–289`). shell/tip يعتمدان currentColor. هذا لا يطابق amber/theme-only/no-bolt المطلوب |
| VERIFIED | threshold الحالي إعداد `bloom-low-battery-threshold`، الافتراضي 20، ويستعمل أيضًا في pulse. لا نستبدل دلالته صامتًا |
| VERIFIED | مصدران يكتبان نفس state: BatteryManager level/charging events عند `App.tsx:2595`، و`get_battery_details` عند البدء ثم كل 30s (`2625`). طلب tooltip عند `3030` يكتب batteryDetails فقط؛ يمكن أن يكون أحدث من state الأيقونة |
| VERIFIED | effect الخاص بـgetBattery لا يعيد cleanup المتولد داخل async init إلى React، ولا يلغي نتيجة init المتأخرة. إزالة listeners عند unmount غير موصولة في هذا المسار. هذا عيب مصدر قابل للتحديد؛ مقدار retention الفعلي غير مقاس |
| VERIFIED | Rust يميز `plugged_in` و`charging` (`battery.rs:23,70`) ويستعمل WinRT status للشحن. لكن bool plugged_in يختزل AC unknown إلى false؛ وBatteryFlag unknown يختزل present إلى false. unknown ليس حالة مستقلة في عقد العرض الحالي |
| VERIFIED | حالة البدء level=100. `showClockBattery` وexpanded يتحققان من batteryPresent، بينما `renderStatusWidget('battery')` لا يطبق شرط presence نفسه (`App.tsx:3211`). مسار hover المهيأ بwidget بطارية يستطيع رسم القيمة الابتدائية عند عدم ثبوت وجود بطارية؛ ليست هذه قراءة جهاز فعلية |
| INFERRED | اختلاف writer semantics أو تأخر تحديثه قد يبدل اللون/النص أو ينشئ pulse غير مقصود. لم يُشاهد التذبذب Native في هذه المهمة |

Microsoft يعرّف AC online/offline/unknown منفصلًا عن Charging flag، والنسبة قد تكون unknown. [SYSTEM_POWER_STATUS](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-system_power_status). كما أن Web Battery API قد تعيد defaults تشبه بطارية كاملة وموصولة إذا تعذر التقرير أو لم توجد بطارية؛ لذلك `battery.charging` وحدها لا تثبت شحنًا فعليًا. [W3C Battery Status API](https://www.w3.org/TR/battery-status/). التنفيذ الفعلي لذلك في WebView2 الحالي **NOT YET VERIFIED**.

### السياسة الموصى بها — PROPOSED وتنتظر قرار A/B

أوصي بـ**B: أخضر للطاقة الخارجية المتصلة، بما فيها امتلاء البطارية أو charge limit**، لأنه يوضح أن الاستهلاك لا يعتمد على البطارية ويظل مستقرًا عند 100%. يجب تسمية المعنى «متصل بالطاقة»؛ tooltip/text يميز `charging` الفعلية من idle/full. لا نعيد تسمية bool isCharging ليعني AC لأن ذلك يكسر تقدير الوقت والتنبيهات.

| حالة موثوقة ومتسقة | لون الأيقونة المقترح | النسبة/التفاصيل |
| --- | --- | --- |
| battery present + AC online، charging أو full/idle، بأي نسبة | Green؛ له الأولوية على low | التفصيل يبين Charging أو Plugged in/Full دون bolt |
| battery present + AC offline + percent >20 | theme icon color الحالي | لا لون جديد للنص |
| battery present + AC offline + percent ≤20 | warm amber/orange-yellow | نفس الحجم/الموضع؛ لا رمز تحذير |
| actual charging موثوق وAC unknown | Green كدليل إيجابي للطاقة، بعد اعتماد سياسة fallback | يبقى AC غير مؤكد في البيانات، ولا يُستنتج من Browser default |
| مصادر متعارضة أو AC/charge غير معروفين دون دليل إيجابي | theme neutral، وليس أخضر أو low على سبيل التخمين | الاحتفاظ بآخر snapshot صالح بمهلة معلومة، ثم إخفاء قيمة مجهولة؛ لا 100% افتراضية معروضة |
| no battery مؤكد أو الميزة disabled | لا battery widget/indicator | لا عنصر وهمي أو badge جديد |
| battery present وpercent مجهولة وAC online | أخضر وفق B | لا نسبة مختلقة أو fill مبني على 100 افتراضي |

**بديل A:** الأخضر للشحن الفعلي فقط؛ full/idle على AC يرجع theme. أوضح لشحن الإلكترونات، لكنه يخالف ميل PO نحو B ويجعل 100%/charge-limit أضعف في توضيح مصدر الطاقة. لا يُطبق أي بديل الآن.

**PROPOSED تقنيًا:** snapshot native واحد يحفظ presence/ac/charge/percent/source/quality/timestamp، مع unknown صريح بدل false افتراضي، وإضافة حقول متوافقة إن تطلب العقد ذلك. renderer واحد يشتق اللون ويغذي كل المواضع. لا يكتب Web API فوق snapshot native صالح؛ fallback واضح عند فشل native. يمكن reuse power notifications مثل [WM_POWERBROADCAST](https://learn.microsoft.com/en-us/windows/win32/power/wm-powerbroadcast) مع initial read وfallback بطيء، دون WMI/COM على كل frame. هذا اقتراح API lifecycle وليس تسجيل listener في هذه المهمة.

يظل حجم SVG والـslot ثابتين عند تغير اللون؛ تغيير لوني قصير لا يغيّر stroke width أو padding أو scale. تُزال bolt الحالية بعد الموافقة، ويحافظ النص على لون الثيم. يلزم قرار هل neutralization ينطبق أيضًا على label الحمراء في Low Battery pulse؛ أوصي بذلك مع الحفاظ على التنبيه النصي ووظيفته. Bluetooth/device battery rings خارج نطاق بطارية الكمبيوتر الحالية.

**الملفات:** `src-tauri/src/battery.rs`, مسار power notifications القائم إن اعتمد، `App.tsx`, `App.css`, `batteryTooltip.ts` واختبارات البطارية. **التبعيات:** اعتماد A/B، فصل لون ≤20 عن alert threshold القابل للضبط أو اعتماد ربطهما، وتوافق cleanup/freshness مع UX-04.

## نموذج الأولوية المشترك — PROPOSED

لا global boolean واحد لكل المنتج. لكل `{component, display}` أهلية وحالة عرض وسبب/hold مملوك، مع فصل اختيار المحتوى عن الظهور:

| الأولوية | القاعدة |
| --- | --- |
| 0 | shutdown/failure/disabled أو display غير مختارة: لا إظهار قسري |
| 1 | capture/secure desktop والحماية الأصلية: suppression وclick-through؛ Shell override لا يتجاوزها |
| 2 | menu/popover/preview/drag/text-input/focus-within المملوكة لنفس العنصر: hold؛ ownership ينتهي عند close/unmount/cancel |
| 3 | Start/Search موثقة على display المعنية: سبب ظهور مؤقت، لا فتح panel أو تغيير ترتيب محتواه |
| 4 | hover/reveal intent، ثم grace قصيرة لإزالة آخر سبب |
| 5 | mode الأصلي fixed/smart/peek وoverlap/fullscreen baseline؛ يعاد الحساب من الأسباب الحالية، دون restore لنسخة boolean قديمة |

Fullscreen العادي soft suppression؛ exclusive/capture/secure حالات تحتاج سياسة خاصة وقبولًا Native. لا تُنشأ AppBar أو تُغير reservation عند تغير سبب مؤقت. overlays لها event TTL ومixer ownership منفصلان؛ Start/Search لا يشغل volume/brightness HUD تلقائيًا. Launcher يظل مستقلًا: ظهوره وحده لا يمنح Notch/Dock hold عامًا ولا يجعل نافذة ما تسرق التركيز منه.

## السيناريوهات العابرة واختبارات القبول المقترحة

كل هذه الاختبارات **NOT TESTED للمتطلبات الجديدة**:

| السيناريو | النتيجة المطلوبة |
| --- | --- |
| 1. Start وNotch/Dock مخفيان | إظهار المؤهلين على الشاشة المتفق عليها فقط، مع بقاء disabled مخفيًا وعدم فتح panel |
| 2. عبور العنصر إلى menu | استمرار union/hold عبر gap دون وميض أو collapse؛ اختبار بطيء وسريع وقُطري |
| 3. panel أثناء Shell override | سبب panel مستقل؛ لا يُغلق بانتهاء override ولا يغير Start المحتوى |
| 4. غلق Search مع hover قائم | إزالة سبب Search فقط، والبقاء حتى خروج hover/انتهاء grace |
| 5. نقر بطارية سريع أثناء expand | لا duplicate owner أو مسار projection متقطع؛ trace قبل تعديل الحركة |
| 6. تغير percent/charge أثناء animation | أحدث snapshot متسق؛ bbox ثابت عند color change، وحجز خانات النسبة يمنع دفع الأيقونة |
| 7. ظهور Launcher | focus يبقى وفق M2/M4؛ native foreground tracking لا يخلق Start hold عالقًا؛ Notch/Dock يستمران بأسبابهما |
| 8. mixed DPI/multi-monitor | تحويل CSS/global zoom/card zoom إلى physical مرة واحدة؛ trigger على الشاشة الصحيحة وحدود سالبة وفصل شاشة |

تضاف حالات: pointer عند أقصى يسار/يمين الحواف بعيدًا عن footprint لا يكشف؛ قائمة فرعية/preview مفتوحة وoutside click؛ OS file drag وmouse capture؛ event-driven HUD دون hover؛ fullscreen capture؛ update/splash؛ 19/20/21% و99/100%؛ AC idle/full/charge-limit؛ unknown/no battery؛ themes light/dark/custom وreduced motion وRTL وأرقام طويلة. إثبات إغلاق holds/listeners/timers لا يقتصر على لقطة شكلية.

## الأولويات وتسلسل التنفيذ المقترح بعد الموافقة

1. **P0:** إكمال M5 Native QA في بيئة جاهزة وحفظ baseline. لا تُخلط عيوب MVP مع تحسينات UX الجديدة.
2. **P1:** اعتماد D1–D3 أدناه، وتوثيق trace لـUX-04 وعقد geometry/ownership للعنصر والشاشة. لا تنفيذ motion fix قبل إثبات السبب.
3. **P1:** UX-01 تدريجيًا: reveal bounds، ثم child holds/grace، مع regression للـOLE/menus/DPI. يمكن تطوير الألوان بعد استقرار عقد البيانات بصورة مستقلة.
4. **P1:** مصدر بطارية واحد/unknown/cleanup، ثم UX-05 بعد اعتماد اللون والthreshold؛ الحفاظ على الوظائف الحالية.
5. **P2:** UX-02، ثم UX-04 بحسب نتيجة trace. تثبيت layout يقلل خطأ تشخيص حركة أصلها geometry.
6. **P2:** UX-03 فوق عقد visibility المستقر وبعد اختبار الأحداث على Windows المستهدفة. لا keyboard hook واسع أو إعادة تصميم shell ownership.

هذا ترتيب تخطيط، لا بدء implementation أو تقدير زمن مُعتمد. يمكن فصل milestones صغيرة لكل مجموعة مع rollback مستقل؛ runtime feature changes تحتاج اعتمادًا لاحقًا.

## قرارات Product Owner المفتوحة

| ID | القرار | التوصية غير المعتمدة |
| --- | --- | --- |
| D1 | الأخضر Actual charging فقط أم AC connected including full؟ | **B** مع إبقاء charging معلومة مستقلة |
| D2 | 20% للون ثابتة أم تتبع threshold التنبيه الحالي؟ | 20% طبق الطلب، وفصل alert threshold بوضوح؛ لا تغيير صامت لإعداد موجود |
| D3 | Start/Search يكشفان شاشة Surface أم كل الشاشات؟ | الشاشة المعنية؛ local interactions على الأخرى تستمر |
| D4 | إبقاء إغلاق Start عند hover Dock كما هو؟ | إثبات الحاجة/السلوك ثم قرار صريح، فلا ينتج تغيير ضمني من UX-03 |
| D5 | ثبات battery glyph على الشاشة مع cardScale؟ | ثبات بصري عند global scale، مع معالجة محلية معتمدة للـcard zoom |
| D6 | تلوين pulse label/الـbolt الحالي؟ | إزالة bolt وتحييد لون النص مع حفظ التنبيه؛ لا زخارف جديدة |
| D7 | مصير explicit battery widget عند غياب البطارية/indicator-off؟ | لا fake data عند الغياب؛ توحيد أهلية العرض مع توضيح فرق widget config والـindicator toggle |
| D8 | fullscreen وdismiss grace والقيم النهائية؟ | hard suppression للحماية، soft override لـShell مرئية؛ تجربة 150–250ms قبل اعتمادها |

**توقف:** لم يتغير مصدر أو سلوك أي من المتطلبات الخمسة. يُسلّم هذا الملف للمراجعة بجانب Report A؛ اعتماد اللون أو المقترحات لا يُفترض من مجرد تسليم المواصفات.
