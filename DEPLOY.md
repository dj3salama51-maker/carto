# نشر Carto على رابط مجاني ثابت واحد (HTTPS)

تم تجهيز المشروع ليعمل بالكامل من **رابط واحد ثابت ومجاني عبر HTTPS** على منصة **Render** باستخدام `Docker` (`Node 24`)، بحيث يخدم نفس السيرفر:
- **نسخة العملاء:** `https://<your-app>.onrender.com/`
- **نسخة الدليفري:** `https://<your-app>.onrender.com/delivery/`
- **لوحة الإدارة:** `https://<your-app>.onrender.com/admin/`
- **الـ API والـ Socket.IO المؤمّن بالـ JWT:** `https://<your-app>.onrender.com/api/...`

---

## خطوات النشر في 3 دقائق

### 1. رفع الكود على GitHub
افتح PowerShell داخل مجلد المشروع `d:\Antigravity_Projects\carto` ونفّذ:

```powershell
git init
git add .
git commit -m "Carto platform ready for unified cloud deployment"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/carto.git
git push -u origin main
```

### 2. النشر على Render مجاناً بضغطة واحدة
1. ادخل على [render.com](https://render.com) وسجّل الدخول بحساب GitHub (مجاناً بدون بطاقة).
2. اختر **New +** ← **Blueprint**.
3. اختر مستودع `carto` الذي رفعته للتو.
4. سيتعرف Render تلقائياً على ملف `render.yaml` ويبني الحاوية (`Dockerfile`) على باقة **Free**.
5. بعد اكتمال البناء (حوالي 3-4 دقائق)، سيعطيك Render رابط HTTPS ثابت مثل:
   `https://carto-app.onrender.com`

### 3. التجربة من أي موبايل أو شبكة (4G / 5G / Wi-Fi)
- افتح `https://carto-app.onrender.com/` على موبايل العميل (دخول تجريبي: `customer@carto.app` / `carto123`).
- افتح `https://carto-app.onrender.com/delivery/` على موبايل الدليفري (دخول تجريبي: `driver1@carto.app` / `carto123`).
- افتح `https://carto-app.onrender.com/admin/` على جهاز الإدارة (دخول تجريبي: `admin@carto.app` / `carto123`).
- يمكنك تثبيت نسخة العميل ونسخة الدليفري على شاشة الموبايل الرئيسية مباشرة (`Add to Home Screen`) كتطبيقات PWA، وسيعمل **الـ GPS الحقيقي** عبر HTTPS بسلاسة.

---

## ملاحظات مهمة للباقة المجانية (Render Free)
- **فترة الاستيقاظ:** في الباقة المجانية يتوقف السيرفر مؤقتاً بعد 15 دقيقة من عدم الاستخدام، وعند فتح الرابط مجدداً يستغرق ~30–50 ثانية ليعود للعمل.
- **الذكاء الاصطناعي المتقدم (اختياري):** يعمل الذكاء الاصطناعي المحلي فوراً بدون مفاتيح. إذا أردت تفعيل **Gemini** أو **OpenAI**، أضف من إعدادات `Environment` في Render:
  - `AI_PROVIDER=gemini` و`GEMINI_API_KEY=...` (أو `openai` مع `OPENAI_API_KEY`).
- **قاعدة البيانات الدائمة (للمرحلة الثانية):** القرص في Render Free مؤقت؛ إذا أردت حفظ الطلبات الحقيقية للأبد عند إعادة النشر، ننتقل إلى قاعدة بيانات سحابية مجانية مثل **PostgreSQL (Neon/Supabase)** أو **Turso**.
