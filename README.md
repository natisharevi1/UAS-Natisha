# Emina × SkinMatch — Katalog & Rekomendasi Skincare

Aplikasi web **prototipe akademik** untuk UAS mata kuliah *AI dalam Bisnis* (Opsi A).
Pengguna mengisi kuesioner kulit 5 langkah, lalu sistem merekomendasikan **3 produk Emina**
berdasarkan jenis kulit, keluhan, kebutuhan, sensitivitas, dan preferensi tekstur. Setiap produk
dilengkapi alasan sederhana, panduan rutinitas pagi/malam, riwayat, dan perbandingan hasil. Admin
mengelola katalog, pertanyaan kuesioner, dan aturan prioritas produk tanpa mengubah kode.

> **Catatan penting:** ini proyek akademik, **bukan diagnosis medis**, dan **tidak terafiliasi**
> dengan Emina. Foto produk memakai packshot resmi dari situs Emina hanya sebagai materi
> katalog prototipe. Tidak ada keranjang, checkout, atau pembayaran.

## Demo online

- **Aplikasi:** <https://uas-natisha.vercel.app>
- **Kode sumber:** <https://github.com/natisharevi1/UAS-Natisha>
- **Status:** sudah live (Vercel + database Neon), katalog 24 produk dan kuesioner berfungsi.
- Akun demo ada di bagian [Akun demo](#akun-demo).

> Pakai **domain produksi** di atas. URL seperti `uas-natisha-<kode>-natisharevi1.vercel.app`
> adalah pratinjau yang dilindungi *Vercel Authentication*, sehingga meminta login.

---

## Fitur

| Peran | Fitur |
|---|---|
| Pengunjung | Katalog 24 produk Emina, pencarian, filter kategori & jenis kulit, halaman detail produk (deskripsi, manfaat, jenis kulit, bahan), daftar & masuk akun |
| Pengguna | Kuesioner 5 langkah (termasuk sensitivitas) dengan progress bar & validasi, hasil 3 rekomendasi + persentase kecocokan + alasan, kartu produk berisi manfaat & jenis kulit yang sesuai, panduan rutinitas pagi/malam, riwayat hasil (terbaru di atas) dengan detail profil, perbandingan dua hasil, ulangi kuesioner, disclaimer |
| Admin | Dashboard (total produk/pengguna/kuesioner/rekomendasi, grafik aktivitas 7 hari, produk sering direkomendasikan, aktivitas terbaru), katalog, kelola produk (tambah/ubah/hapus/cari/filter/unggah gambar), kelola kuesioner (tambah/ubah/hapus/urutkan pertanyaan & pilihan, atur bobot), kelola aturan prioritas produk (tambah/ubah/hapus, pilih produk terkait), **perkiraan permintaan** (ramalan 7 hari per produk + akurasi backtest, dua mode: data sistem & data simulasi) |
| Umum | Sesi login aman (cookie HttpOnly), validasi input di server, pengecekan kepemilikan data, tampilan responsif, loading/empty/error state, notifikasi sukses, konfirmasi hapus |

### Cara AI bekerja (ringkas)

1. **Filter wajib**: hanya produk aktif yang cocok dengan jenis kulit pengguna.
2. **Skor aturan** dari atribut nyata produk: jenis kulit (bobot 2), setiap keluhan yang cocok
   (bobot 3, maksimal 3 keluhan), kebutuhan skincare (bobot 3), sensitivitas tinggi (bobot 2 untuk
   produk bebas parfum), dan tekstur (bobot 1).
3. **Bonus aturan admin** ditambahkan bila jawaban pengguna memenuhi aturan (mis. jerawat atau
   kulit berminyak). Bonus tidak bisa melewati filter jenis kulit dan totalnya dibatasi 6 poin.
4. Skor dinormalisasi terhadap skor maksimum profil → **persentase kecocokan**.
5. Ambil 3 teratas; seri dipecah dengan popularitas lalu id (deterministik, tanpa `Math.random`).
6. Bila semua skor 0 → mode `popular_fallback`; bila katalog kosong → mode `no_candidate`.
7. Semua logika ada di `src/lib/recommender.ts`; API dan skrip evaluasi memanggil fungsi yang sama.

### Prediksi permintaan (fitur tambahan)

Halaman `/admin/perkiraan` meramalkan permintaan **7 hari ke depan** per produk dengan dua sumber data:

| Mode | Sumber | Sifat |
|---|---|---|
| **Data simulasi** | Tabel `demand_simulation` (90 hari, dibuat skrip `npm run db:demand`) | **DATA SIMULASI** — bukan penjualan nyata, dipakai untuk demonstrasi model |
| **Data sistem** | Jumlah kemunculan produk di `recommendations` per hari | Data nyata, tetapi hanya tanda minat — **bukan penjualan** |

Metode: **lima model** diuji dengan backtest yang sama (14 hari terakhir, tiap hari uji hanya
memakai data sebelumnya): Holt + pola mingguan, pemulusan eksponensial + mingguan, nilai minggu
lalu, rata-rata 7 hari, dan **regresi linear** (tren waktu + dummy hari, dilatih dengan OLS pada
data historis). Model dengan MAPE terkecil dipilih otomatis per produk. Galat dilaporkan sebagai
MAPE tertimbang = total |ramalan − aktual| ÷ total aktual, ditambah MAE, RMSE, dan bias. Bila data
sistem belum mencapai 14 hari berisi data dan 50 kejadian, ramalan **disembunyikan** dan halaman
menampilkan peringatan — tidak ada angka yang dikarang. Logika ada di `src/lib/forecast.ts` (tanpa
library tambahan).

Di bawah grafik, halaman juga memberi **saran stok** dari ramalan itu: safety stock
(`z × simpangan baku galat × √lead time`), titik pesan ulang (`rata-rata harian × lead time +
safety stock`), dan jumlah yang perlu disiapkan untuk sepekan. Asumsi **lead time** (1–14 hari) dan
**service level** (80/90/95%) bisa diubah admin, lalu tabel dihitung ulang. Saran ini bisa diunduh
sebagai **CSV** (pemisah titik koma, desimal koma) yang selalu memuat catatan sumber data. Sistem
belum mencatat stok fisik, jadi angkanya target perencanaan — bukan pesanan otomatis. Logika ada di
`src/lib/stock.ts`.

---

## Teknologi

- **Next.js 16.5.3** (App Router, TypeScript strict), **React 19**, **Tailwind CSS v4**
- **`lucide-react`** untuk ikon
- **PostgreSQL** + driver **`postgres`** (postgres.js, query parameterized)
- **`bcryptjs`** (hash password) dan **`jose`** (JWT HS256 di cookie `sm_session`, HttpOnly)
- **`tsx`** untuk `npm run eval`
- Tanpa layanan berbayar dan tanpa API model AI eksternal

Struktur folder:

```text
loreal-skinmatch/                 # nama folder lama, isi sudah Emina × SkinMatch
├─ db/schema.sql                  # users, products, quiz_questions, assessments, recommendations, feedback, recommendation_rules, recommendation_rule_products, demand_simulation
├─ data/products.json             # 24 produk Emina
├─ data/quiz-questions.json       # 5 pertanyaan kuesioner bawaan
├─ data/recommendation-rules.json # 4 aturan prioritas bawaan
├─ data/eval_profiles.json        # 60 profil lama (tidak dipakai skrip evaluasi saat ini)
├─ public/products/               # packshot produk
├─ scripts/init-db.mjs            # buat ulang tabel + seed
├─ scripts/migrate-features.mjs   # migrasi aman untuk fitur baru (tanpa hapus data)
├─ scripts/eval-recommender.ts    # evaluasi rule-based vs baseline popularitas
├─ scripts/check-forecast.ts      # uji deterministik mesin ramalan (5 model)
├─ scripts/seed-demand.mjs        # isi 90 hari data SIMULASI permintaan (bukan penjualan nyata)
├─ src/app/(site)/                # halaman pengguna: katalog, produk/[id], kuesioner, hasil/[id], riwayat, login, register
├─ src/app/admin/                 # dashboard, katalog, produk, kuesioner, aturan, perkiraan
├─ src/app/api/                   # route handler JSON
├─ src/components/                # Navbar, Footer, ProductCard, RecommendationCard, RoutineGuide, ComparePanel, RuleProductPicker, dll.
└─ src/lib/                       # recommender.ts, forecast.ts, rules.ts, routine.ts, quiz-config.ts, db.ts, auth.ts, validation.ts, labels.ts, types.ts
```

---

## Menjalankan di Lokal

### 1. Prasyarat

- Node.js LTS (dites dengan v26.15.1) + npm
- PostgreSQL (dites dengan 18.7 di `127.0.0.1:55432`)

### 2. Environment

Salin `.env.example` menjadi `.env.local`, lalu sesuaikan:

```dotenv
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres
DATABASE_SSL=false
SESSION_SECRET=ganti-dengan-string-acak-panjang-minimal-32-karakter
COOKIE_SECURE=false
```

`.env.local` ada di `.gitignore` — **jangan pernah di-commit**.

### 3. Pasang, siapkan database, jalankan

```powershell
npm install
npm run db:init        # PERINGATAN: menghapus & membuat ulang tabel, seed 24 produk, 5 pertanyaan, 4 aturan, 2 akun demo
npm run dev            # http://localhost:3000
```

Untuk database yang **sudah berisi data**, jangan jalankan `db:init`. Gunakan migrasi aman:

```powershell
npm run db:migrate     # tambah tabel/kolom fitur baru tanpa menghapus data
```

Perintah lain:

```powershell
npm run build          # build produksi
npm run start          # jalankan hasil build
npm run lint           # ESLint
npm run typecheck      # tsc --noEmit
npm run eval           # evaluasi rekomendasi vs baseline popularitas
npm run check:forecast # uji mesin ramalan (5 model) tanpa database
npm run check:stock    # uji rumus saran stok + format CSV tanpa database
npm run db:products    # sinkronkan katalog dari data/products.json tanpa menghapus data lain
npm run db:demand      # (opsional) isi 90 hari data SIMULASI untuk halaman perkiraan permintaan
npm run smoke          # uji asap 14 pemeriksaan; tambahkan URL untuk menguji hasil deploy
                       # contoh: npm run smoke -- https://uas-natisha.vercel.app
```

### Akun demo

| Peran | Email | Password |
|---|---|---|
| Admin | `admin@skinmatch.demo` | `admin1234` |
| Pengguna | `user@skinmatch.demo` | `user1234` |

---

## Halaman

| URL | Keterangan |
|---|---|
| `/` | Katalog + hero, pencarian, filter kategori & jenis kulit |
| `/produk/[id]` | Detail produk |
| `/kuesioner` | Kuesioner 5 langkah |
| `/hasil/[id]` | Hasil rekomendasi + panduan rutinitas (hanya pemilik atau admin) |
| `/riwayat` | Riwayat kuesioner pengguna + panel perbandingan dua hasil |
| `/login`, `/register` | Autentikasi |
| `/admin` | Dashboard admin |
| `/admin/katalog` | Katalog (tampilan baca) |
| `/admin/produk` | Kelola produk |
| `/admin/kuesioner` | Kelola pertanyaan kuesioner |
| `/admin/aturan` | Kelola aturan prioritas produk |
| `/admin/perkiraan` | Prediksi permintaan 7 hari (mode data sistem / data simulasi) |

`/quiz` dan `/produk` dipertahankan sebagai redirect agar tautan lama tetap jalan.

---

## Hasil Evaluasi

`npm run eval` — 20 kombinasi profil dummy (20 dinilai), ground truth dummy:

```text
Model (rule-based)  precision@3 = 0.967  recall@3 = 0.445  hard-filter pass = 100.0%
Baseline (populer)  precision@3 = 0.400  recall@3 = 0.174
Fallback popular_fallback: 0 dari 20 profil
Jumlah aturan bonus: 4 (dari data/recommendation-rules.json)
```

Angka berasal dari output nyata `npm run eval`; rincian ada di `docs/PENGUJIAN.md`.

Prediksi permintaan (`/admin/perkiraan`, mode **data simulasi** — 90 hari data contoh):

```text
Total 90 hari : 29.757 unit
Rata-rata     : 330,6 unit/hari
Ramalan 7 hari: 2.507 unit (pita ± 49,3)
Backtest 14 hari: akurasi 89,5% (MAPE tertimbang 10,5%)
Pilihan model : linear 10 produk, SES 7, Holt 4, minggu lalu 3, rata-rata 7 = 0
Saran stok    : siapkan 2.655 unit, safety stock 148, titik pesan ulang 1.150
                (asumsi lead time 3 hari, service level 90%)
```

Porsi tiap produk mengikuti berapa kali produk itu muncul di hasil kuesioner (data
`recommendations`), jadi contohnya dekat dengan aktivitas sistem. Mode **data sistem** di produksi
baru punya 4 hari berisi data / 12 kejadian (lokal 5 hari / 30 kejadian), jadi ramalan dan saran
stok disembunyikan. Angka di atas adalah hasil pada **DATA SIMULASI**, bukan penjualan nyata.

---

## Catatan Teknis

- Gambar hasil unggahan admin disimpan di `public/products/` dan disajikan lewat
  `/api/uploads/<nama-file>` karena `next start` hanya menyajikan isi `public/` yang ada saat
  server dinyalakan. Di hosting serverless (mis. Vercel) folder ini sementara — untuk produksi,
  gunakan kolom **URL gambar**.
- `feedback` masih ada di schema demi kompatibilitas, tetapi fitur rating sudah dihapus dari UI
  dan API.
- Panduan kerja agen ada di `AGENTS.md`; catatan pengujian di `docs/PENGUJIAN.md` dan
  `docs/AGENT_LOG.md`.

---

## Batasan yang Diketahui

1. Prototipe akademik: **bukan diagnosis medis** dan **tidak terafiliasi** dengan Emina.
2. Upload gambar admin disimpan di filesystem; di Vercel file bisa hilang setelah redeploy.
   Untuk produksi gunakan kolom **URL gambar**.
3. Katalog berisi 24 produk: 13 pembersih, 6 pelembap, 5 tabir surya. Toner, serum, dan masker
   belum dimasukkan karena listing resmi yang terverifikasi belum lengkap. Chip kategori tetap
   tampil dan menampilkan keadaan kosong (bukan galat).
4. Evaluasi AI memakai ground truth dummy, sehingga mengukur konsistensi internal sistem, bukan
   kepuasan pengguna nyata.
5. Fitur rating 1–5 sudah dihapus dari UI/API; tabel `feedback` hanya tersisa di schema.
6. Prediksi permintaan **bukan ramalan penjualan**: sistem tidak punya data transaksi. Mode
   "data sistem" hanya menghitung kemunculan produk di hasil kuesioner (data 5 hari / 30 kejadian
   saat ini, terlalu sedikit), sehingga halaman menampilkan peringatan dan menyembunyikan ramalan.
   Mode "data simulasi" memakai 90 hari data buatan berlabel **DATA SIMULASI**; akurasi backtest
   (89,5%) mengukur kecocokan model pada data simulasi itu, bukan akurasi di dunia nyata.

Rincian lengkap: `docs/PENGUJIAN.md` §6.

---

## Dokumentasi

| Dokumen | Isi |
|---|---|
| `docs/LAPORAN.md` | Laporan proyek (latar belakang, metode, hasil, kesimpulan) |
| `docs/PRD.md` | Kebutuhan produk & kriteria penerimaan |
| `docs/DESIGN.md` | Arsitektur, skema data, logika rekomendasi |
| `docs/PENGUJIAN.md` | Hasil uji nyata (API, UI, aksesibilitas, deploy) + batasan |
| `docs/DEPLOY.md` | Panduan deploy + hasil deploy 25–26 Desember 2026 |
| `docs/SLIDE.md` | Kerangka slide, skrip demo 7 menit, 25 tanya jawab |
| `docs/CATATAN_DEMO.md` | Kartu hafalan demo + checklist persiapan sidang |
| `docs/SCREENSHOT.md` | Daftar 23 screenshot dan cara mengambil ulang |
| `docs/AGENT_LOG.md` | Catatan kerja per tahap (prompt, hasil, error) |
| `docs/RENCANA.md` | Rencana & status pekerjaan |
