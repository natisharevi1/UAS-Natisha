# DESIGN — Emina × SkinMatch

| Item | Isi |
|---|---|
| Versi | 2.0 (Emina × SkinMatch) |
| Tanggal | 25 Desember 2026 |
| Pasangan dokumen | `docs/PRD.md`, `docs/LAPORAN.md` |
| Status | Diimplementasikan, diuji lokal, dan **live** di <https://uas-natisha.vercel.app> (Vercel + Neon). |

---

## 1. Arsitektur Sistem

Satu proyek **Next.js (full-stack)**:

- **Frontend**: halaman React (TypeScript) + Tailwind CSS. Halaman memanggil API lewat `fetch`
  sehingga alurnya mudah dijelaskan: browser → API → database.
- **Backend**: *Route Handlers* Next.js di `src/app/api/**/route.ts`. Validasi, aturan role, dan
  query SQL berada di sini.
- **Database**: PostgreSQL. Driver **`postgres`** (postgres.js) dengan *tagged template*
  ``sql`...` `` (otomatis parameterized → aman dari SQL injection). Koneksi diatur lewat
  `DATABASE_URL` (+ `DATABASE_SSL=true` untuk cloud), sehingga Postgres lokal dan Neon memakai kode
  yang sama.
- **AI**: modul fungsi murni `src/lib/recommender.ts` (aturan berbobot), dipanggil API dan skrip
  evaluasi. Tidak ada API berbayar, tidak ada panggilan model luar, dan tidak ada unsur acak.

```mermaid
flowchart TB
    B["Browser: Pengguna / Admin"] --> P["Halaman React (Next.js)"]
    P -->|"fetch JSON /api/..."| A["Route Handlers /api/*"]
    A --> AU["src/lib/auth.ts: sesi, hash, cek role"]
    A --> RE["src/lib/recommender.ts: aturan berbobot"]
    A --> DB[("PostgreSQL (lokal / Neon)")]
    AU --> DB
    RE -.->|"menerima daftar produk & pertanyaan"| A
    EV["scripts/eval-recommender.ts (npm run eval)"] --> RE
    EV --> D2["data/products.json + data/quiz-questions.json"]
```

### Alur utama: submit kuesioner

```mermaid
sequenceDiagram
    participant U as Pengguna
    participant H as Halaman /kuesioner
    participant API as POST /api/assessments
    participant DB as PostgreSQL
    participant R as recommender.ts
    U->>H: Isi 5 pertanyaan, klik "Lihat rekomendasi"
    H->>API: kirim jawaban (JSON) + cookie sesi
    API->>API: cek sesi (401) & validasi jawaban (422)
    API->>DB: INSERT assessments
    API->>DB: SELECT produk aktif + pertanyaan aktif
    API->>R: recommend(produk, jawaban, pertanyaan, 3)
    R-->>API: 3 item (skor, persentase, alasan, mode)
    API->>DB: INSERT recommendations (rank, score, reasons)
    API-->>H: 201 { assessment_id, mode, items }
    H->>U: Redirect ke /hasil/{assessment_id}
```

---

## 2. Tech Stack dan Alasan

| Lapisan | Pilihan | Alasan |
|---|---|---|
| Bahasa | TypeScript | Satu bahasa untuk frontend + backend; error ketahuan lebih awal |
| Framework | Next.js 16 (App Router) | Satu proyek berisi halaman + API; mudah di-deploy |
| UI | Tailwind CSS v4 | Cepat membuat tampilan rapi & responsif |
| Ikon | Lucide React | Ikon konsisten, ringan, tanpa aset tambahan |
| Database | PostgreSQL (lokal saat dev; Neon free tier saat deploy) | SQL standar; driver sama untuk lokal & cloud |
| Driver DB | `postgres` (postgres.js) | Tagged template = parameterized query; cocok untuk pooler |
| Hash password | `bcryptjs` | Murni JavaScript; standar untuk hash password |
| Sesi | `jose` (JWT HS256 di cookie HttpOnly) | Tidak perlu tabel sesi; cookie tidak bisa dibaca JavaScript |
| Validasi | fungsi manual di `src/lib/validation.ts` | Dependency minimal, aturan terlihat jelas |
| Evaluasi AI | `tsx` (devDependency) | Menjalankan `npm run eval` tanpa build |
| Hosting | Vercel + Neon | Gratis untuk prototipe; dicek ulang saat deploy |

**Catatan lingkungan:** Node.js v26.15.1, Git 2.56.1, dan PostgreSQL 18.7 dijalankan portable di
`%TEMP%\opencode\tools` (database `postgres`, port `55432`, user `postgres`, tanpa password — hanya
untuk pengembangan).

---

## 3. Struktur Folder

```text
loreal-skinmatch/                 # nama folder lama, isi sudah Emina × SkinMatch
├─ AGENTS.md
├─ README.md
├─ package.json
├─ .env.example                 # hanya NAMA variabel
├─ .env.local                   # rahasia asli (TIDAK di-commit)
├─ db/
│  └─ schema.sql                # CREATE TABLE, constraint, index (DROP + CREATE ulang)
├─ data/
│  ├─ products.json             # 24 produk Emina + atribut katalog
│  ├─ quiz-questions.json       # 5 pertanyaan kuesioner bawaan
│  ├─ recommendation-rules.json # 4 aturan prioritas bawaan
│  └─ eval_profiles.json        # profil uji lama (tidak dipakai skrip evaluasi saat ini)
├─ public/
│  └─ products/                 # packshot resmi Emina
├─ scripts/
│  ├─ init-db.mjs               # buat tabel + seed (destruktif)
│  ├─ migrate-features.mjs      # migrasi aman untuk fitur baru
│  ├─ sync-products.mjs         # upsert produk tanpa menghapus data lain
│  ├─ seed-demand.mjs           # isi 90 hari data SIMULASI permintaan
│  ├─ check-forecast.ts         # uji deterministik 5 model ramalan
│  ├─ check-stock.ts            # uji rumus saran stok + format CSV
│  └─ eval-recommender.ts       # precision@3, recall@3, baseline
├─ docs/
│  ├─ PRD.md  DESIGN.md  RENCANA.md  AGENT_LOG.md
│  ├─ PENGUJIAN.md  LAPORAN.md  SCREENSHOT.md  SLIDE.md  DEPLOY.md
│  └─ screenshots/
└─ src/
   ├─ app/
   │  ├─ layout.tsx  globals.css
   │  ├─ (site)/
   │  │  ├─ page.tsx                 # landing + katalog
   │  │  ├─ produk/page.tsx          # redirect ke katalog
   │  │  ├─ produk/[id]/page.tsx     # detail produk
   │  │  ├─ kuesioner/page.tsx
   │  │  ├─ hasil/[id]/page.tsx
   │  │  ├─ riwayat/page.tsx
   │  │  ├─ login/page.tsx
   │  │  └─ register/page.tsx
   │  ├─ quiz/page.tsx               # redirect ke /kuesioner
   │  ├─ admin/
   │  │  ├─ page.tsx                 # dashboard
   │  │  ├─ katalog/page.tsx
   │  │  ├─ produk/page.tsx
   │  │  ├─ kuesioner/page.tsx
   │  │  ├─ perkiraan/page.tsx       # prediksi permintaan + saran stok (2 mode)
   │  │  └─ aturan/page.tsx          # aturan prioritas produk
   │  └─ api/                        # route handler JSON (termasuk ekspor CSV)
   ├─ components/                    # Navbar, Footer, ProductCard, RecommendationCard,
   │                                 # RoutineGuide, ComparePanel, RuleProductPicker, Alert, EmptyState
   └─ lib/                           # api, auth, db, demand-source, forecast, stock, labels,
                                     # quiz-config, recommender, rules, routine, types, useQuizQuestions, validation
```

---

## 4. ERD (Database)

```mermaid
erDiagram
    users ||--o{ assessments : "membuat"
    users ||--o{ feedback : "memberi"
    assessments ||--o{ recommendations : "berisi"
    assessments ||--o{ feedback : "dinilai"
    products ||--o{ recommendations : "direkomendasikan"
    products ||--o{ feedback : "dinilai"
    recommendation_rules ||--o{ recommendation_rule_products : "memilih"
    products ||--o{ recommendation_rule_products : "dipakai"
    products ||--o{ demand_simulation : "punya riwayat"

    users {
        int id PK
        text name
        text email
        text password_hash
        text role
        timestamptz created_at
    }
    products {
        int id PK
        text name
        text brand
        text category
        int price
        text description
        text_array benefits
        text_array skin_types
        text_array concerns
        text_array needs
        text_array ingredients
        text texture
        bool fragrance_free
        bool alcohol_free
        int popularity
        text image_url
        bool is_active
    }
    quiz_questions {
        text key PK
        int step
        text title
        text help
        text type
        text dimension
        int weight
        int max_select
        jsonb options
        bool is_active
    }
    assessments {
        int id PK
        int user_id FK
        jsonb answers
        text sensitivity
        text result_mode
        timestamptz created_at
    }
    recommendations {
        int id PK
        int assessment_id FK
        int product_id FK
        float score
        int rank
        text_array reasons
    }
    feedback {
        int id PK
        int assessment_id FK
        int user_id FK
        int product_id FK
        int rating
    }
    recommendation_rules {
        int id PK
        text name
        text dimension
        text value
        numeric bonus
        text reason
        bool is_active
    }
    recommendation_rule_products {
        int rule_id FK
        int product_id FK
    }
    demand_simulation {
        int product_id FK
        date day
        int units
    }
```

### 4.1 Enum & Aturan

| Kolom | Nilai sah |
|---|---|
| `products.category` | `cleanser`, `toner`, `serum`, `moisturizer`, `sunscreen`, `treatment` |
| `products.texture` | `light`, `gel`, `cream`, `rich` |
| `quiz_questions.type` | `single`, `multi` |
| `quiz_questions.dimension` | `skin_type`, `concern`, `need`, `sensitivity`, `texture`, `info` |
| `assessments.result_mode` | `rule_match`, `cosine` (warisan), `popular_fallback`, `no_candidate` |
| `users.role` | `user`, `admin` |

Aturan tambahan:

- `recommendations` unik per `(assessment_id, product_id)` dan `(assessment_id, rank)`.
- `recommendation_rules.bonus` dibatasi 0–5; total bonus per produk saat rekomendasi dibatasi 6.
- `recommendation_rule_products` memakai `ON DELETE CASCADE` untuk aturan maupun produk.
- `feedback` dipertahankan di skema, tetapi **tidak dipakai** di UI/API versi ini.
- `quiz_questions.options` berisi array `{ value, label, hint? }`; nilai harus termasuk nilai sah
  dimensi (divalidasi di server).
- `assessments.answers` menyimpan jawaban mentah; kolom ringkasan lama dipertahankan agar riwayat
  lama tetap tampil.
- `demand_simulation` menyimpan permintaan **SIMULASI** harian (bukan penjualan nyata), unik per
  `(product_id, day)`, `units >= 0`. Tabel ini hanya dipakai mode "data simulasi"; mode "data
  sistem" membaca `recommendations`.

---

## 5. Kontrak API

Semua respons sukses berupa JSON data; kegagalan `{ "error": "..." }`.

| Method & path | Akses | Fungsi |
|---|---|---|
| `GET /api/products?category=&skin=` | Publik | Daftar produk aktif (filter opsional) |
| `GET /api/quiz-questions` | Publik | Pertanyaan kuesioner aktif, urut `step` |
| `POST /api/auth/register` | Publik | Daftar akun (nama, email, password) |
| `POST /api/auth/login` | Publik | Login, set cookie `sm_session` |
| `POST /api/auth/logout` | Publik | Hapus cookie sesi |
| `GET /api/auth/me` | Publik | Profil sesi saat ini atau 401 |
| `POST /api/assessments` | Pengguna | Simpan jawaban + hitung 3 rekomendasi |
| `GET /api/assessments` | Pengguna | Riwayat milik sendiri |
| `GET /api/assessments/[id]` | Pemilik | Detail hasil + rekomendasi + rutinitas pagi/malam |
| `GET/POST /api/admin/products` | Admin | Daftar semua produk / tambah produk |
| `PATCH/DELETE /api/admin/products/[id]` | Admin | Ubah / hapus produk |
| `GET /api/admin/quiz-questions` | Admin | Semua pertanyaan |
| `POST /api/admin/quiz-questions` | Admin | Tambah pertanyaan |
| `PUT /api/admin/quiz-questions` | Admin | Ubah urutan pertanyaan |
| `PATCH/DELETE /api/admin/quiz-questions/[key]` | Admin | Ubah / hapus pertanyaan |
| `GET/POST /api/admin/rules` | Admin | Daftar / tambah aturan prioritas |
| `PATCH/DELETE /api/admin/rules/[id]` | Admin | Ubah / hapus aturan prioritas |
| `POST /api/admin/upload` | Admin | Unggah gambar (PNG/JPG/WEBP, maks. 2 MB) |
| `GET /api/admin/dashboard` | Admin | Statistik, aktivitas 7 hari, top produk |
| `GET /api/admin/demand-forecast?mode=system\|simulation` | Admin | Riwayat 90 hari + ramalan 7 hari + backtest MAPE + saran stok (`lead`, `service`) |
| `GET /api/admin/demand-forecast/export?mode=…&lead=…&service=…` | Admin | Unduh CSV saran stok (409 bila data belum cukup) |
| `GET /api/uploads/[file]` | Publik | Menyajikan file unggahan |

Kode status: **200** sukses, **201** dibuat, **401** belum login, **403** bukan pemilik/admin,
**404** tidak ditemukan, **409** data belum cukup (ekspor saran stok), **422** validasi gagal,
**500** error server (pesan umum).

---

## 6. Halaman & Bahasa Visual

### 6.1 Peta halaman

| Halaman | Isi utama |
|---|---|
| `/` | Hero “Kenali kulitmu. Temukan skincare-mu.”, 24 kartu produk, pencarian, filter kategori & jenis kulit |
| `/produk/[id]` | Gambar besar, harga, deskripsi, manfaat, jenis kulit, bahan, tombol kembali |
| `/kuesioner` | Progress bar, 5 pertanyaan (termasuk sensitivitas), satu pertanyaan per langkah, pilihan dengan hint, validasi. Jika pengguna sudah punya hasil, tampil pilihan **Lihat hasil saya** atau **Isi kuesioner baru** lebih dahulu |
| `/hasil/[id]` | Ringkasan jawaban, 3 kartu rekomendasi + persentase + alasan, panduan rutinitas pagi/malam, disclaimer |
| `/riwayat` | Daftar hasil terbaru di atas (tanggal, profil, jumlah produk), empty state, panel perbandingan dua hasil |
| `/login`, `/register` | Layout split-screen editorial: panel cerita brand (packshot dalam bingkai warna, daftar keunggulan bergaris) + formulir berbingkai tipis dengan tombol akun demo |
| `/admin` | 4 kartu statistik, grafik aktivitas 7 hari, top 5 produk, aktivitas terbaru |
| `/admin/katalog` | Katalog versi admin + ringkasan status |
| `/admin/produk` | Tabel produk, pencarian/filter, tambah/ubah/hapus |
| `/admin/kuesioner` | Tabel pertanyaan, editor pilihan, urutan, dimensi & bobot |
| `/admin/aturan` | Aturan prioritas produk: daftar kartu, form tambah/ubah, pemilih produk, hapus |
| `/admin/perkiraan` | Prediksi permintaan: pemilih mode (simulasi/sistem), 4 kartu ringkasan, grafik 30 hari + ramalan 7 hari, tabel 10 produk + galat |

### 6.2 Bahasa visual (Emina)

- **Palet inti:** latar `#FFF8F5`, pink lembut `#F8DCE6`, rose `#E97B9D`, lavender `#DCD3F2`, teks
  `#342C35`. Aksen terkontrol: persimmon `#BC441F`, butter `#F2C14E`, sage `#7A9E7E`, sky
  `#8DB4D9`, kertas `#F8EFE6`. Persimmon dan rose untuk teks memakai versi lebih gelap agar
  kontrasnya lolos WCAG AA (lihat §6.3).
- **Tipografi:** Fraunces (serif) untuk judul dan angka besar, Inter untuk teks isi dan kontrol.
  Judul memakai italic sebagai aksen, bukan gradasi warna.
- **Bentuk:** kartu radius 12px, garis tipis `#342C35` dengan opasitas rendah, bayangan nyaris rata;
  label kecil huruf kapital dengan tracking lebar.
- **Gaya:** “editorial color-block” — grid asimetris, blok warna yang menyentuh tepi, aturan tipis,
  nomor besar, stiker miring secukupnya. Tanpa gradasi neon, glassmorphism, animasi berlebihan,
  atau emoji di UI.
- **Gambar produk:** packshot resmi diletakkan di atas “mat” putih dengan bingkai warna pastel yang
  bergantian per kartu; disajikan langsung (tanpa optimizer) agar latar putih tetap bersih.

### 6.3 Aksesibilitas

- **Kontras teks:** teks kecil memakai minimal 4.5:1. Nilai token yang dipakai:
  `--color-ink-soft` `#645A68` (5.6:1 di latar cream, 4.6:1 di lavender),
  `--color-rose-dark` `#A63E5F` (6.0:1 di putih, 5.7:1 di `#FDF7F9`), dan
  `--color-persimmon` `#BC441F` (4.6:1 di kertas `#F8EFE6`).
- **Fokus keyboard:** cincin fokus 2px `--color-rose-dark` dengan offset 2px, kontras > 3:1
  terhadap latar; berlaku untuk tautan, tombol, input, dan pilihan kuesioner. Saat langkah
  kuesioner berganti, fokus dipindahkan ke heading pertanyaan baru sehingga pembaca layar
  membacakan pertanyaan berikutnya.
- **Struktur heading:** setiap halaman punya tepat satu `h1`; panel dekoratif di halaman masuk
  memakai paragraf, bukan heading. Halaman admin menampilkan `h1` tersembunyi saat pengguna
  bukan admin agar pembaca layar tetap mendapat judul.
- **Kontrol ikon:** tombol hapus yang hanya berisi ikon diberi `aria-label` yang menyebut objeknya
  (mis. “Hapus aturan Jerawat: prioritaskan perawatan jerawat”).
- **Target sentuh:** tautan navigasi dan footer minimal 24px; tautan di dalam kalimat dibiarkan
  mengikuti alur teks (pengecualian WCAG 2.5.8).
- **Lain-lain:** ikon dekoratif memakai `aria-hidden`, gambar packshot punya alt, form memakai
  `label` yang terhubung, dan animasi dimatikan saat `prefers-reduced-motion`.

---

## 7. Navigasi & Pembatasan Halaman

| Halaman | Tamu | Pengguna | Admin |
|---|---|---|---|
| Katalog, detail produk | ✅ | ✅ | ✅ |
| Login/register | ✅ | tetap bisa dibuka | tetap bisa dibuka |
| Kuesioner | ✅ (bisa diisi; hasil hanya tersimpan setelah masuk) | ✅ | pesan “Admin tidak mengisi kuesioner” |
| Hasil, riwayat | API 401 + ajakan masuk, data tidak ditampilkan | ✅ | bisa membuka semua hasil; riwayat menampilkan info admin |
| `/admin/**` | pesan “Halaman ini hanya untuk admin” + API 401 | sama, API 403 | ✅ |

Pembatasan ditegakkan di server untuk API; UI hanya menyembunyikan menu dan menampilkan pesan
sebagai lapisan tambahan. Tamu tidak diarahkan paksa ke halaman login agar tetap bisa mencoba
kuesioner, tetapi hasilnya tidak dapat disimpan atau dibuka tanpa akun.

---

## 8. Desain Fitur AI (Sistem Rekomendasi)

### 8.1 Ringkasan

Masukan: jawaban kuesioner. Keluaran: maksimal 3 produk, masing-masing dengan skor 0–1,
persentase kecocokan, dan alasan. Semua perhitungan deterministik dan hanya memakai atribut produk
di database.

### 8.2 Peta nilai → label

| Dimensi | Nilai |
|---|---|
| Jenis kulit | `normal`, `dry`, `oily`, `combination`, `sensitive` |
| Keluhan | `acne`, `dullness`, `dryness`, `oiliness`, `aging`, `dark_spots`, `redness`, `pores` |
| Kebutuhan | `moisturizing`, `brightening`, `oil_control`, `acne_care`, `soothing`, `protection` |
| Sensitivitas | `low`, `medium`, `high` |
| Tekstur | `light`, `gel`, `cream`, `rich`, `any` |

Label Bahasa Indonesia ada di `src/lib/labels.ts`.

### 8.3 Langkah algoritma

1. **Filter wajib** — produk aktif dan (bila jenis kulit diketahui) `skin_types` memuat jenis kulit
   pengguna. Bila hasil filter kosong, pakai seluruh produk aktif (agar tidak terjadi hasil kosong).
2. **Skor mentah**:

   ```text
   skor = 2·[jenis kulit cocok]
        + 3·Σ[keluhan cocok]        (maks. 3 keluhan)
        + 3·[kebutuhan cocok]
        + 2·[sensitivitas tinggi dan bebas parfum]
        + 1·[tekstur cocok]
        + bonus aturan admin        (0–5 per aturan, total maks. 6)
   ```

   Bobot diambil dari `quiz_questions.weight` per dimensi (dapat diubah admin). Bonus aturan hanya
   menambah skor produk yang **sudah lolos filter jenis kulit**; maksimal 2 alasan dari aturan per
   produk.
3. **Normalisasi** — `skor / skor_maksimum_profil`, dibatasi 0–1, lalu dibulatkan menjadi persentase.
4. **Urutan** — skor turun, lalu popularitas turun, lalu id naik.
5. **Alasan** — kalimat dari atribut yang cocok (jenis kulit, keluhan, kebutuhan, sensitivitas,
   tekstur, aturan admin).
6. **Fallback** — semua skor 0 → `popular_fallback` (urut popularitas, tanpa persentase); tidak ada
   produk aktif → `no_candidate`.

### 8.4 Kenapa aturan berbobot, bukan cosine?

- Setiap keputusan bisa dijelaskan ke pengguna dan dosen: “cocok karena kulit berminyak dan
  kebutuhan mengontrol minyak”.
- Tidak membutuhkan vektor latih atau data historis.
- Bobot dapat diubah admin lewat UI tanpa mengubah kode.
- Deterministik: input sama → output sama (tidak ada `Math.random()`).

### 8.5 Evaluasi

`npm run eval` membangkitkan **20 profil** (5 jenis kulit × 4 kebutuhan), memberi label relevan
(produk yang cocok jenis kulit **dan** kebutuhan), lalu membandingkan model dengan baseline
popularitas memakai filter wajib yang sama.

Hasil (24 produk, 4 aturan bonus): **precision@3 0.967**, **recall@3 0.445**, baseline
**0.400 / 0.174**, hard-filter pass **100%**, fallback **0/20**, deterministik **YA**. Detail di
`docs/PENGUJIAN.md`.

### 8.6 Contoh perhitungan (ilustrasi)

Profil: kulit berminyak, keluhan jerawat + minyak berlebih, kebutuhan `acne_care`, sensitivitas
tinggi, tekstur `gel`. Untuk produk yang cocok di semua dimensi: `2 + 3 + 3 + 3 + 2 + 1 = 14`;
skor maksimum profil `2 + 6 + 3 + 2 + 1 = 14`; kecocokan `14 / 14 = 100%`. Jika aturan admin
memberi bonus 1,5, skor mentah menjadi 15,5 dan tetap dinormalisasi terhadap skor maksimum.

---

## 9. Keamanan dan Privasi

- Password **bcryptjs 10 rounds**; API tidak pernah mengembalikan hash.
- Cookie `sm_session`: JWT HS256, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` di produksi,
  berlaku 7 hari.
- `SESSION_SECRET` minimal 32 karakter, hanya di `.env.local`/environment.
- Otorisasi server: `requireUser`, `requireAdmin`, cek kepemilikan assessment.
- Validasi semua input (422); pesan error tidak membocorkan detail SQL/stack trace.
- Query parameterized; tidak ada `dangerouslySetInnerHTML`.
- Unggah gambar: tipe MIME diizinkan, maks. 2 MB, nama file UUID.
- Data pribadi: hanya nama/email/hash; akun demo memakai email fiktif.

---

## 10. Penanganan Error, Loading, dan Empty State

| Kondisi | Perilaku |
|---|---|
| Memuat data | Skeleton/spinner dan teks “Memuat…” pada katalog, riwayat, dashboard |
| Katalog kosong | `EmptyState` dengan ajakan mengubah filter |
| Riwayat kosong | Teks “Kamu belum memiliki riwayat rekomendasi. Yuk, kenali kebutuhan kulitmu terlebih dahulu!” + tombol “Mulai Kuesioner” |
| Perbandingan | Dua hasil dipilih; hasil yang sama ditolak; tanpa klaim membaik/memburuk |
| Gagal fetch | `Alert` merah dengan tombol coba lagi |
| Validasi form | Pesan per kolom, fokus ke kolom pertama yang bermasalah |
| Sukses simpan/hapus | Notifikasi hijau singkat |
| Hapus produk/pertanyaan | Dialog konfirmasi sebelum eksekusi |
| Gambar gagal | Placeholder ikon, bukan kotak rusak |

---

## 11. Keputusan Desain dan Trade-off

| Keputusan | Alasan | Konsekuensi |
|---|---|---|
| Aturan berbobot, bukan cosine | Mudah dijelaskan & deterministik | Tidak belajar dari perilaku pengguna |
| Kuesioner disimpan di database | Admin bisa ubah tanpa deploy | Perlu validasi nilai per dimensi |
| Packshot disajikan langsung | Latar putih tetap murni | Tidak ada resize otomatis |
| Aturan admin hanya bonus skor | Admin bisa memprioritaskan tanpa merusak filter wajib | Tidak bisa memaksa produk yang tidak cocok jenis kulit |
| Rutinitas mengambil produk pelengkap | Urutan pagi/malam tetap lengkap | Hanya kategori yang ada di database |
| Perbandingan tanpa kesimpulan medis | Menghindari klaim yang tidak bisa dibuktikan | Pengguna menafsirkan sendiri |
| Upload lokal `public/products` | Sederhana untuk dev | Di Vercel folder sementara → gunakan URL gambar |
| `feedback` dipertahankan | Menghindari migrasi data lama | Tidak dipakai di UI (bisa membingungkan) |
| 24 produk | Cukup untuk demo & evaluasi | Belum seluruh katalog Emina |

---

## 12. Rencana Pengujian (ringkas)

1. **Build & statik** — `typecheck`, `lint`, `build` (**32 rute aplikasi**).
2. **API black-box** — auth, produk, kuesioner, assessment (5 jawaban), rutinitas, admin CRUD,
   upload, aturan rekomendasi.
3. **AI** — `npm run eval` + cek determinisme.
4. **UI** — katalog, detail, kuesioner 5 langkah, hasil + rutinitas, riwayat + perbandingan,
   login/register, admin + aturan; viewport 390px & desktop; tidak ada overflow horizontal.
5. **Keamanan** — akses tanpa login (401), non-admin (403), data pengguna lain (403/404), validasi
   (422).

Detail langkah dan bukti ada di `docs/PENGUJIAN.md`.

---

## 13. Fitur Tambahan: Prediksi Permintaan

### 13.1 Tujuan dan batasan jujur

Fitur ini menjawab pertanyaan "produk mana yang permintaannya akan naik?" tetapi **sistem tidak
punya data penjualan**. Karena itu disediakan dua mode dengan label berbeda:

| Mode | Sumber angka | Klaim yang boleh dibuat |
|---|---|---|
| `simulation` | `demand_simulation` — 90 hari data buatan, PRNG deterministik (seed tetap); porsi per produk mengikuti popularitas katalog + kemunculan di `recommendations` | "Model berjalan dan diuji pada data simulasi" |
| `system` | `recommendations` per hari (produk muncul di hasil kuesioner) | "Tanda minat dari pemakaian sistem, bukan penjualan" |

Tidak ada angka penjualan yang dikarang dan tidak ada klaim akurasi dunia nyata.

### 13.2 Algoritma (`src/lib/forecast.ts`)

0. **Pembentukan data simulasi** (`scripts/seed-demand.mjs`): bobot produk =
   `(0,6 + popularitas/100) × (0,65 + 0,35 × aktivitas relatif)`, dengan aktivitas relatif =
   porsi kemunculan produk di `recommendations` ÷ rata-rata porsi. Total volume contoh ditetapkan
   29.757 unit/90 hari, lalu pola mingguan, tren pelan, dua hari promo, dan gangguan ±20%
   diterapkan dengan PRNG tetap. Jadi produk yang sering direkomendasikan tampil lebih tinggi.
1. Setiap produk dibuat menjadi deret harian **90 hari**, termasuk hari bernilai 0.
2. **Lima model** dihitung dari deret yang sama:
   - **Holt linear trend**: `level_t = α·y_t + (1−α)(level_{t−1} + trend_{t−1})`,
     `trend_t = β(level_t − level_{t−1}) + (1−β)trend_{t−1}`, dengan α = 0,45 dan β = 0,15.
   - **Pemulusan eksponensial (SES)**: level saja, tanpa tren.
   - **Seasonal naive**: nilai hari yang sama 7 hari sebelumnya.
   - **Rata-rata 7 hari**: baseline datar dari 7 nilai terakhir.
   - **Regresi linear berganda**: `y = b0 + b1·t + b2·Selasa + … + b7·Minggu` (Senin = baseline).
     Koefisien dicari dengan **OLS** (persamaan normal + eliminasi Gauss–Jordan), bukan angka
     yang ditulis manual. Minimal 21 baris latihan; bila kurang, model mengembalikan **tanpa
     ramalan** (tidak dipaksakan).
3. **Faktor mingguan** (Holt & SES): rata-rata tiap hari-dalam-minggu ÷ rata-rata keseluruhan,
   dibatasi 0,75–1,35 agar tidak ekstrem.
4. Ramalan hari ke-h memakai model terpilih, dibulatkan, minimum 0. Holt memakai redaman tren 12%
   per langkah agar tidak meledak pada deret pendek.
5. **Backtest 14 hari**: untuk tiap hari uji, **semua model** dilatih hanya pada data sebelumnya,
   lalu satu langkah diramalkan. Hari aktual 0 dilewati. Jadi periode uji kelima model identik dan
   tidak ada data masa depan yang bocor.
6. **Galat**: MAPE tertimbang `Σ|ramalan − aktual| ÷ Σ aktual × 100`, ditambah MAE, RMSE, dan bias.
   Nilai `null` bila hari uji < 3. Model dengan MAPE terkecil dipilih **per produk**; bila seri,
   kembali ke Holt (urutan tetap).
7. **Pita ramalan**: 1,65 × simpangan baku galat tiap produk, digabung sebagai akar jumlah varians.
   Ini perkiraan kasar, bukan interval kepercayaan statistik.

### 13.3 Ambang kelayakan data

`coverage.sufficient` bernilai benar bila **≥ 14 hari berisi data** dan **≥ 50 kejadian** dalam
90 hari. Bila salah, API tetap mengembalikan angka apa adanya, tetapi halaman:

- menampilkan peringatan kuning berisi jumlah hari/kejadian nyata;
- menyembunyikan kartu ramalan dan akurasi (menampilkan `–`);
- mengganti judul grafik menjadi **Aktivitas tercatat**, menghapus garis ramalan dan pita;
- menyembunyikan kolom model, ramalan, dan galat pada tabel;
- menyembunyikan panel perbandingan model dan panel saran stok (termasuk tombol CSV).

Alasannya: menampilkan "ramalan 0" dari data 5 hari akan menyesatkan pembaca.

### 13.4 Kenapa model sederhana tanpa library

Tanpa dependency baru sesuai aturan proyek, lima model di atas cukup untuk 24 produk × 90 hari dan
dapat dijelaskan langkah demi langkah di sidang. Regresi linear dilatih sendiri dengan OLS sehingga
tidak perlu library machine learning. Kelemahannya: musiman panjang (mis. Ramadan) belum
ditangani, pita ramalan hanya perkiraan kasar, dan pemilihan model masih bergantung pada 14 hari
uji.

---

## 14. Fitur Tambahan: Saran Stok (`src/lib/stock.ts`)

### 14.1 Tujuan dan batasan

Ramalan 7 hari baru berguna bila diterjemahkan menjadi keputusan stok. Sistem **tidak punya data
stok fisik, harga, atau pesanan**, jadi yang dibuat adalah **saran perencanaan**, bukan pesanan
otomatis. Dua asumsi ditulis terbuka dan bisa diubah admin di halaman:

| Asumsi | Nilai awal | Pilihan | Arti |
|---|---|---|---|
| Lead time | 3 hari | 1, 2, 3, 5, 7, 10, 14 | lama dari pesan sampai barang datang |
| Service level | 90% | 80% / 90% / 95% | seberapa sering stok diharapkan cukup (z = 1,28 / 1,65 / 1,96) |

### 14.2 Rumus

1. **Safety stock** = `z × simpangan baku galat × √lead time`.
   Simpangan baku galat (`error_sd`) berasal dari backtest model terpilih produk itu, jadi cadangan
   mengikuti seberapa meleset ramalan produk tersebut — bukan angka sama untuk semua produk.
2. **Titik pesan ulang** = `ceil(rata-rata harian × lead time + safety stock)`.
   Saat stok turun sampai angka ini, pesanan sebaiknya dibuat.
3. **Siapkan stok** = `ramalan 7 hari + safety stock` — jumlah yang perlu tersedia untuk sepekan.
4. **Total** = jumlah tiap kolom untuk semua produk yang punya riwayat.

Produk yang riwayatnya nol (ramalan 0 dan rata-rata 0) **dilewati** agar tabel tidak penuh nol.
Bila backtest belum menghasilkan simpangan baku, safety stock = 0 (tidak dikarang).

### 14.3 API dan CSV

- `GET /api/admin/demand-forecast?mode=...&lead=3&service=0.9` — respons JSON ditambah
  `stock` (null bila data belum cukup) dan `stock_options`.
- `GET /api/admin/demand-forecast/export?mode=...&lead=3&service=0.9` — CSV `text/csv` dengan:
  - dua baris catatan sumber data + asumsi (`# …`), supaya berkas tidak pernah dianggap penjualan;
  - pemisah **titik koma** dan desimal **koma** agar langsung rapi di Excel Indonesia;
  - baris `TOTAL` di akhir;
  - BOM UTF-8.
- Parameter divalidasi: lead time harus bilangan bulat 1–14, service level harus 0.8/0.9/0.95
  (koma desimal diterima). Selain itu → **422** dengan pesan Bahasa Indonesia.
- Bila `coverage.sufficient` salah, ekspor ditolak **409** dengan jumlah hari/kejadian nyata —
  tidak ada CSV berisi angka yang belum layak.

### 14.4 Batasan jujur

- Stok fisik belum tercatat, jadi angka **belum dikurangi isi gudang**. Kolom "siapkan stok" adalah
  target, bukan jumlah pesanan.
- Harga dan biaya simpan tidak ada, sehingga tidak ada optimasi biaya (EOQ) — hanya kebijakan
  titik pesan ulang sederhana.
- Lead time dan service level adalah **asumsi pengguna**, bukan data pemasok.
- Karena sumbernya data simulasi/tanda minat, saran stok ini hanya untuk demonstrasi, bukan untuk
  belanja nyata.

### 14.5 Pengujian

`npm run check:stock` (10 pemeriksaan, tanpa database) menguji tabel z, rumus dengan angka yang bisa
dihitung tangan (sd = 2, lead = 3, z = 1,65 → safety 6, titik 36, siapkan 76), sifat monoton
(service level/lead time naik tidak menurunkan angka), pelewatan produk tanpa riwayat, urutan tabel,
validasi parameter, dan format CSV (pemisah, desimal koma, kutip, baris total).
