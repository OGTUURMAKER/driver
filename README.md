# Driving Test App

Жолооны курсын тестийн web app.

Үндсэн боломжууд:
- Багш нууц үгээрээ нэвтэрч dashboard-оос бүх сурагчийг хянана
- `Special ID` үүсгэж сурагчид 30 хоногийн access нээнэ
- Сурагч chapter-уудаар тест бөглөнө
- Access хугацаа дуусмагц автоматаар хаагдана
- Багш сурагчийн access цуцлах, устгах боломжтой

## Local ажиллуулах

```bash
npm start
```

Browser:

```text
http://localhost:3030
```

## Default teacher password

```text
teacher123
```

Солих бол:

```bash
TEACHER_PASSWORD=my-secret-password npm start
```

Өөр port хэрэгтэй бол:

```bash
PORT=3050 npm start
```

## Production: Vercel + Supabase

- App нь Vercel дээр ажиллана: `/api/*` → `api/index.js` (serverless function),
  хуудас болон `/public/*` файлуудыг Vercel CDN шууд өгнө (`vercel.json`).
- Өгөгдөл Supabase Postgres-д хадгалагдана: `students`, `sessions`,
  `teacher_sessions` хүснэгт (`supabase/migrations/`). Мөр бүр JSON (`data`).
- `DATABASE_URL` тохируулаагүй үед локал `data/store.json` файлыг ашиглана.

Vercel environment variables:

```text
DATABASE_URL=postgres://...pooler.supabase.com:6543/postgres   # Supabase → Connect → Transaction pooler
TEACHER_PASSWORD=өөрийн-нууц-үг
```

### MongoDB Atlas (хуучин Render) → Supabase шилжүүлэх

`.env` файлд `MONGODB_URI` болон `DATABASE_URL`-аа бичээд:

```bash
npm run migrate:mongo-to-supabase            # dry run: тоо + backups/ руу нөөц
npm run migrate:mongo-to-supabase -- --write # Supabase руу хуулах + шалгах
```

Дахин ажиллуулахад аюулгүй (id-аар upsert хийнэ).

## Маш чухал анхаарах зүйл

- `.env`, `data/store.json`, `backups/` нь git руу орохгүй (`.gitignore`).
- Public болгосны дараа багшийн нууц үгийг заавал соль.

## GitHub руу push хийх жишээ

```bash
git init
git add .
git commit -m "Initial deploy-ready version"
git branch -M main
git remote add origin YOUR_GITHUB_REPO_URL
git push -u origin main
```
