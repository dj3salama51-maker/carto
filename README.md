# Carto (كارتو) — Phase 1

منصة طلبات أونلاين متعددة المتاجر مدعومة بالذكاء الاصطناعي وتحديد الموقع عبر GPS والتوصيل الذكي لأقرب دليفري، مبنية بمعمارية قابلة للتوسع (Modular Monolith Monorepo).

## التطبيقات والنسخ المتوفرة (Monorepo)

| الحزمة / التطبيق | الوصف | المنفذ |
|---|---|---|
| `packages/shared` (`@carto/shared`) | الأنواع المشتركة، حسابات المسافات والـ GPS، ومعادلة تقييم أقرب دليفري | - |
| `apps/server` (`@carto/server`) | السيرفر المركزي (Express + Socket.IO + `node:sqlite` + محرك AI هجين) | `4000` |
| `apps/customer` (`@carto/customer`) | نسخة العملاء (PWA للموبايل والويب بالعربية RTL والإنجليزية) | `5173` |
| `apps/delivery` (`@carto/delivery`) | نسخة الدليفري (PWA مع رادار الطلبات وخريطة GPS حية) | `5174` |
| `apps/admin` (`@carto/admin`) | لوحة تحكم ومراقبة السيرفر والأسطول الحية | `5175` |

## التشغيل السريع (Windows PowerShell)

> ملاحظة: في حال كانت سياسة تنفيذ السكربتات في PowerShell تمنع `npm.ps1`، استخدم `npm.cmd` كما هو موضح أدناه.

1. تثبيت الحزم وبناء الحزمة المشتركة:
```powershell
npm.cmd install
npm.cmd run build:shared
```

2. تشغيل السيرفر والنسخ الثلاث معاً:
```powershell
npm.cmd run dev
```

أو تشغيل كل تطبيق في نافذة مستقلة:
```powershell
npm.cmd run dev:server
npm.cmd run dev:customer
npm.cmd run dev:delivery
npm.cmd run dev:admin
```

3. الروابط بعد التشغيل:
- **تطبيق العملاء:** `http://localhost:5173`
- **تطبيق الدليفري:** `http://localhost:5174`
- **لوحة إدارة السيرفر:** `http://localhost:5175`
- **فحص صحة السيرفر:** `http://localhost:4000/api/health`

## الحسابات التجريبية الجاهزة (كلمة المرور للجميع: `carto123`)

- **عميل:** `customer@carto.app`
- **دليفري 1 (موتوسيكل - الأقرب افتراضياً):** `driver1@carto.app`
- **دليفري 2 (سيارة):** `driver2@carto.app`
- **دليفري 3 (دراجة):** `driver3@carto.app`
- **إدارة السيرفر:** `admin@carto.app`

## إعداد الذكاء الاصطناعي (Hybrid AI)

يعمل المشروع افتراضياً بوضع `AI_PROVIDER=local` (بدون الحاجة لأي مفتاح API خارجي). للربط مع **Gemini** أو **OpenAI** انسخ `.env.example` إلى `.env` وحدد:

```env
AI_PROVIDER=gemini
GEMINI_API_KEY=your_key_here
```
أو:
```env
AI_PROVIDER=openai
OPENAI_API_KEY=your_key_here
```

## الاختبارات والبناء الكامل

```powershell
npm.cmd test
npm.cmd run build
```
