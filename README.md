# ⛈️ Weather Sandbox 2D

محاكي طقس وموائع ثنائي الأبعاد (WebGL2) مع مطر وثلج وبَرَد واقعي، تفاعل مباشر مع التضاريس، واجهة **Liquid Glass**، دعم كامل للهواتف (Samsung Galaxy S24 Ultra وAndroid)، وتطبيق **Android APK** ونسخة **PC**.

Interactive 2D WebGL2 weather & fluid simulation featuring realistic rain, snow, sleet, graupel, and convective hail physics, terrain ground accumulation, Liquid Glass UI, mobile touch controls, Android APK, and PC desktop launcher.

---

## 🎮 خيارات اللعب والتحميل | Play & Download Options

| الخيار / Option | المنصة / Platform | الرابط المباشر / Direct Link |
| :--- | :--- | :--- |
| 🌐 **العبها على المتصفح** | Browser (Phone & PC) | [**▶ العب الآن في المتصفح (Play in Browser)**](https://yasser899.github.io/weather-sandbox-2d/) |
| 📱 **تحميل للتليفون (APK)** | Android 8.0+ (S24 Ultra & Android) | [**⬇ تحميل Weather-Sandbox-2D-Android.apk**](https://github.com/yasser899/weather-sandbox-2d/releases/latest/download/Weather-Sandbox-2D-Android.apk) |
| 💻 **تحميل للكمبيوتر (PC)** | Windows 10/11, macOS, Linux | [**⬇ تحميل Weather-Sandbox-2D-PC.zip**](https://github.com/yasser899/weather-sandbox-2d/releases/latest/download/Weather-Sandbox-2D-PC.zip) |

---

### 📱 طريقة التثبيت على الأندرويد (Android APK)
1. اضغط على رابط [**تحميل Weather-Sandbox-2D-Android.apk**](https://github.com/yasser899/weather-sandbox-2d/releases/latest/download/Weather-Sandbox-2D-Android.apk).
2. افتح ملف الـ APK بعد انتهاء التنزيل واضغط **تثبيت (Install)** (اسمح بالتثبيت من مصادر غير معروفة إذا طُلب منك).
3. استمتع باللعبة بملء الشاشة مع تسريع WebGL2 كامل والعمل بدون إنترنت.

### 💻 طريقة التشغيل على الكمبيوتر (PC)
1. حمّل ملف [**Weather-Sandbox-2D-PC.zip**](https://github.com/yasser899/weather-sandbox-2d/releases/latest/download/Weather-Sandbox-2D-PC.zip) وفك الضغط عنه.
2. **Windows:** اضغط مرتين على `Play_Weather_Sandbox_2D.bat` (تفتح اللعبة في نافذة مستقلة تلقائيًا بدون تثبيت أي برامج).
3. **macOS / Linux:** شغّل `./Play_Weather_Sandbox_2D.sh`.

---

## ✨ أبرز المميزات | Key Features
- **نظام هطول فيزيائي واقعي:** مطر، مطر متجمد، ثلج جاف ورطب، خليط مطر وثلج، برد صقيعي (Sleet)، برد ناعم (Graupel)، وبَرَد عاصفي حقيقي (Hail).
- **تفاعل طبيعي مع الأرض والتضاريس:** رذاذ وبلل الأرض، استقرار ندَف الثلج على التضاريس والمنحدرات، ارتداد حبات البَرَد وبقاؤها مرئية فوق السطح.
- **واجهة Liquid Glass + الواجهة الكلاسيكية:** تصميم عصري متجاوب مع الهواتف والكمبيوتر مع إمكانية التبديل بين الواجهتين.
- **تحميل سريع جدًا:** حزمة Shaders موحدة + تجميع متوازٍ على الـ GPU + تحميل مجزأ لجميع السيناريوهات الجاهزة.
- **مسبار الطقس (Weather Probe):** قراءات حية للحرارة، الرطوبة، الرياح، ونوع وشدة الهطول في موقع القياس.

---

## 📂 هيكل المشروع | Project Structure
- `index.html`, `app.js`, `lightningGenerator.js` — المحرك الرئيسي والواجهة
- `shaders/` — جميع Shaders المحاكاة والعرض وحزمة `bundle.json`
- `resources/` — الأصوات والصور والخرائط السطحية
- `saves/` — السيناريوهات الجاهزة المجزأة (`manifest.json` + `chunks/`)
- `android/` — الكود المصدري الكامل لتطبيق الأندرويد (WebView + خادم محلي مدمج)
- `pc/` — مشغلات نسخة الكمبيوتر (Windows / macOS / Linux)

---

## 🙏 Credits & License
Based on the open-source [2D-Weather-Sandbox](https://github.com/niels747/2D-Weather-Sandbox) project. Licensed under the [LICENSE](LICENSE).
