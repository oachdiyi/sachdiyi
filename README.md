# خليل جيم — Khalil Gym

موقع إلكتروني كامل لنادي لياقة بدنية في الجزائر.

## نظرة عامة

- **اللغة:** العربية بالكامل مع اتجاه RTL
- **الإطار:** React + Vite (خفيف وسريع)
- **الاستضافة:** Cloudflare Workers (ملفات static عبر `assets` binding)
- **الخطوط:** Cairo / Tajawal / Aref Ruqaa (Google Fonts)
- **الثيم:** داكن premium مع لون ذهبي معدني

## التثبيت والتشغيل محلياً

```bash
npm install
npm run dev        # local dev server
npm run build      # build إلى dist/
npm run preview    # preview محلي للـ build
```

## النشر على Cloudflare Workers

```bash
npx wrangler login          # مرة واحدة
npm run deploy              # ينشر dist/ على Worker
# أو تجربة جافة:
npm run deploy:dry
```

ملف الإعداد `wrangler.toml` يربط `dist/` بـ binding باسم `ASSETS`، و`worker/index.js` يقدّم الملفات مع دعم SPA fallback.

## دليل تحديث المحتوى (للمالك)

كل محتوى الموقع مركزي في ملف واحد:

```
src/data/site.js
```

| المعلومة |, المفتاح |
|---|---|
| اسم النادي | `site.name` |
| رقم الهاتف | `site.phone.display` / `tel` / `whatsapp` |
| العنوان والإحداثيات | `site.address` / `site.coords` |
| أوقات العمل | `site.hours.men` / `site.hours.women` |
| الأسعار (دج) | `site.pricing.men[].price` |
| برامج التدريب | `site.trainingPrograms` |
| برامج التغذية | `site.dietPrograms` |
| المكملات | `site.supplements` (أضف/احذف عناصر) |
| روابط التواصل | `site.socials` |

لتحديث أي قيمة: عدّلها في `src/data/site.js` ثم:

```bash
npm run build && npm run deploy
```

## هيكل المشروع

```
khalil-gym/
├── index.html            # метا SEO و OG بالعربية
├── wrangler.toml         # إعداد Cloudflare Workers
├── worker/index.js       # Worker يقدّم الملفات الثابتة
├── public/images/        # كل الصور (SVG)
└── src/
    ├── data/site.js      # كل المحتوى هنا
    ├── components/       # Navbar, Hero, Hours, Programs, Supplements, Pricing, Location, Contact, Footer
    ├── hooks/useReveal.js
    └── styles.css
```

## الوصولية والأداء

- respect لـ `prefers-reduced-motion`
- HTML semantic + ARIA على القوائم والأزرار
- No external JS animation libraries; animations via CSS + IntersectionObserver
- No API keys or secrets in the code

## Netpulse Windows application

The independent Rust application in [`network-pulse/`](network-pulse/README.md) provides native Windows network diagnostics, adaptive internet speed tests, and a Material 3 Expressive desktop interface. Its optimized standalone executable and build instructions are included in that directory; the React gym site is unchanged.
