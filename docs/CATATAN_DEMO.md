# CATATAN DEMO — Emina × SkinMatch (kartu hafalan 1 halaman)

Dokumen pendamping `docs/SLIDE.md`. Dipakai saat **latihan** dan saat **presentasi**.
Cetak/salin bagian §1–§3 saja; sisanya untuk persiapan.

> **Aturan utama:** tunjukkan **satu alur utuh** (katalog → login → kuesioner → hasil → riwayat →
> admin), bukan semua halaman. Jujur soal batasan; jangan mengklaim diagnosis medis.

---

## 1. Info cepat (hafalkan 5 baris ini)

| Hal | Nilai |
|---|---|
| URL aplikasi | <https://uas-natisha.vercel.app> |
| Akun pengguna | `user@skinmatch.demo` / `user1234` |
| Akun admin | `admin@skinmatch.demo` / `admin1234` |
| Isi katalog | 24 produk Emina (13 pembersih, 6 pelembap, 5 tabir surya) |
| Angka evaluasi | precision@3 **0.967** vs baseline **0.400** (20 profil) |

Angka pendukung bila ditanya: 5 pertanyaan kuesioner, 4 aturan prioritas, 14 pemeriksaan uji asap
(14/14 lolos), 9 tabel database, 23 screenshot di `docs/screenshots/`.

> **Penting soal tautan Vercel:** selalu pakai **https://uas-natisha.vercel.app** (domain produksi).
> Jangan memakai tautan dari tombol **Visit Deployment** seperti
> `uas-natisha-<kode>-natisharevi1.vercel.app` — tautan itu adalah URL pratinjau yang dilindungi
> **Vercel Authentication**, sehingga muncul layar "Log in to Vercel" (minta izin). Itu bukan
> kerusakan aplikasi; domain produksi selalu terbuka tanpa login.

---

## 2. Alur 7 menit (klik + kalimat)

| Waktu | Yang diklik | Kalimat yang diucapkan |
|---|---|---|
| 0:00–0:40 | Buka URL, berhenti di hero | “Ini katalog 24 produk Emina. Pengunjung bisa mencari dan memfilter tanpa login.” |
| 0:40–1:20 | Filter **Tabir surya** → buka satu produk | “Detail menampilkan harga, manfaat, jenis kulit yang cocok, dan bahan.” |
| 1:20–2:00 | **Masuk** → tombol **PENGGUNA** → **Masuk** | “Akun demo pengguna. Sesi disimpan di cookie HttpOnly, bukan localStorage.” |
| 2:00–4:00 | **Isi kuesioner baru** → jawab 5 langkah | “Lima pertanyaan: jenis kulit, keluhan, kebutuhan, sensitivitas, tekstur. Bobot dan aturan dibaca dari database.” |
| 4:00–5:00 | Halaman **hasil** | “Tiga produk, persentase kecocokan, alasan per produk, dan rutinitas pagi/malam.” |
| 5:00–5:40 | **Riwayat** → **Bandingkan** (#1 vs terbaru) | “Hasil tersimpan per pengguna; perbandingan menunjukkan jawaban dan produk yang berbeda.” |
| 5:40–6:40 | **Keluar** → **Masuk** → tombol **ADMIN** → **Masuk** → dashboard → menu **Produk** → menu **Aturan** | “Statistik dari database. Admin bisa mengubah produk, pertanyaan, dan prioritas tanpa mengubah kode.” |
| 6:40–7:00 | Tutup, kembali ke slide evaluasi | “Precision@3 0.967 dibanding baseline populer 0.400 pada 20 profil uji.” |

**Penting saat kuesioner:** kuesioner demo **menambah** satu riwayat baru. Itu tidak masalah dan
justru bagus untuk menunjukkan riwayat; sebutkan “hasil baru otomatis masuk riwayat”.

---

## 3. Sembilan pertanyaan yang paling mungkin muncul

| Pertanyaan | Jawaban singkat (≤ 2 kalimat) |
|---|---|
| “AI-nya pakai model apa?” | Bukan LLM. Ini sistem **rule-based** berbobot yang deterministik: jenis kulit 2, keluhan 3, kebutuhan 3, sensitivitas 2, tekstur 1, plus bonus aturan admin (maks. 6). |
| “Kenapa tidak pakai cosine similarity?” | Karena aturan berbobot lebih mudah dijelaskan ke dosen dan hasilnya bisa diulang persis; cosine butuh data historis yang tidak dimiliki prototipe. |
| “Data produknya dari mana?” | Nama, harga, dan packshot dari situs resmi Emina; atribut katalog (jenis kulit, keluhan, kebutuhan, tekstur, popularitas) adalah **data kurasi** untuk demo. |
| “Bagaimana kalau tidak ada produk yang cocok?” | Ada dua mode cadangan: `popular_fallback` bila semua skor 0, dan `no_candidate` bila katalog kosong. Filter jenis kulit tetap dihormati. |
| “Apakah aman untuk pengguna?” | Password di-hash bcrypt, sesi JWT di cookie HttpOnly, endpoint admin menolak tamu (401) dan pengguna biasa (403), dan data hasil hanya bisa dibuka pemiliknya. |
| “Apa keterbatasan terbesarnya?” | Katalog belum punya toner/serum/masker karena listing resmi belum terverifikasi, upload gambar tidak permanen di Vercel, dan evaluasi memakai ground truth dummy sehingga mengukur konsistensi internal. |
| “Apakah ada prediksi permintaan?” | Ada di menu admin **Perkiraan Permintaan**: ramalan 7 hari dengan 5 model (Holt, SES, seasonal naive, rata-rata 7, regresi linear). Sistem memilih model dengan MAPE terkecil per produk. Sistem tidak punya data penjualan, jadi mode **Data simulasi** diberi label DATA SIMULASI, sedangkan mode **Data sistem** hanya memakai kemunculan produk di kuesioner dan ramalannya disembunyikan bila data belum cukup. |
| "Akurasi ramalannya berapa?" | 89,5% (MAPE 10,5%) pada backtest 14 hari **data simulasi** - bukan klaim dunia nyata. Model regresi linear dipilih untuk 10 dari 24 produk. Porsi datanya mengikuti produk yang sering muncul di hasil kuesioner. Pada data sistem (4 hari/12 kejadian) halaman menampilkan peringatan, bukan angka. |
| "Saran stoknya dari mana?" | Dari galat backtest tiap produk: safety stock = z × simpangan baku galat × √lead time; titik pesan ulang = rata-rata harian × lead time + safety stock. Lead time dan service level adalah asumsi yang bisa diubah (awal 3 hari/90%). Data simulasi: siapkan 2.655 unit, safety stock 148, titik pesan 1.150. Stok fisik belum tercatat, jadi ini target, bukan pesanan otomatis. |

Daftar lengkap 25 tanya jawab ada di `docs/SLIDE.md` §3.

---

## 4. Bila ada yang gagal saat demo

Urutan cadangan, dari yang paling ringan:

1. **Halaman lambat** → tunggu, jangan klik berulang. Sebut: “Neon free tier bisa bangun lambat
   setelah idle.”
2. **Muncul layar "Log in to Vercel" / "Protected by Vercel Authentication"** → Anda membuka URL
   **deployment pratinjau** (`uas-natisha-<kode>-natisharevi1.vercel.app`). Ganti ke domain
   produksi <https://uas-natisha.vercel.app>; tidak ada pengaturan yang perlu diubah.
3. **Login gagal** → pastikan memakai tombol **PENGGUNA**/**ADMIN** (mengisi otomatis), lalu
   **Masuk**; jangan mengetik manual di depan kelas.
4. **Internet mati** → buka tab yang sudah dimuat sebelumnya, atau jatuh ke screenshot
   `docs/screenshots/` (23 file, urut sesuai alur).
5. **Situs tidak bisa diakses sama sekali** → jalankan lokal: PostgreSQL port 55432, lalu
   `npm run build` + `npm run start`, buka `http://127.0.0.1:3000`.

Jangan pernah mengubah data demo di depan kelas (hapus produk, ubah urutan pertanyaan) kecuali
memang bagian dari penjelasan — dan kembalikan setelahnya.

---

## 5. Checklist persiapan

**H-1 (sehari sebelum)**

- [ ] Buka <https://uas-natisha.vercel.app> dari jaringan yang akan dipakai.
- [ ] Login `user@skinmatch.demo`, cek riwayat tampil.
- [ ] Login `admin@skinmatch.demo`, cek dashboard menampilkan 24 produk.
- [ ] Buka **Perkiraan Permintaan**, pastikan mode **Data simulasi** menampilkan grafik dan panel
      **Saran stok** (2.655 unit). Coba ubah lead time ke 7 hari, lalu kembalikan ke 3 hari (jika
      kosong, jalankan `npm run db:demand` pada database yang dipakai).
- [ ] Cek tombol **Unduh CSV** mengunduh `saran-stok-simulasi.csv` dan berisi catatan DATA SIMULASI.
- [ ] Buka `docs/screenshots/` sebagai cadangan offline.
- [ ] Siapkan slide (`docs/SLIDE.md`) dan laporan (`docs/LAPORAN.md`).

**15 menit sebelum**

- [ ] Tutup tab/aplikasi berat; siapkan dua tab: aplikasi + slide.
- [ ] Perbesar browser (±110%) agar teks terbaca proyektor.
- [ ] Matikan notifikasi; pastikan tidak ada data pribadi tampil.
- [ ] Latihan kilat 2 menit: login → kuesioner langkah 1 → hasil.

**Saat presentasi**

- [ ] Sebut angka **0.967 vs 0.400** hanya sekali, di bagian evaluasi.
- [ ] Sebut kata “prototipe” dan “bukan diagnosis medis” minimal sekali.
- [ ] Berhenti tepat waktu; lebih baik alur singkat selesai daripada panjang terpotong.

---

## 6. Latihan 7 menit

### 6.1 Jalur demo terukur (lokal, 30 Desember 2026)

Diukur dengan Chrome headless pada build produksi lokal (`http://127.0.0.1:3100`), viewport
1280×900. Angka adalah **waktu muat mesin**, bukan waktu bicara; sisa waktu dipakai untuk
menjelaskan.

| Bagian | Aksi | Waktu mesin |
|---|---|---|
| Pembuka | buka `/` (katalog 24 kartu) | 1,9 detik |
| Katalog | buka detail produk pertama | 1,2 detik |
| Kuesioner | buka `/kuesioner`, isi 5 pertanyaan (klik 5 pilihan + 4× **Lanjut**) | 3,7 detik |
| Hasil | buka satu hasil (3 rekomendasi + alasan) | 1,5 detik |
| Riwayat | buka `/riwayat` | 1,3 detik |
| Admin | buka dashboard | 1,5 detik |
| Fitur tambahan | buka `/admin/perkiraan` + panel saran stok | 2,6 detik |
| **Total mesin** | | **± 14 detik** |

Pembagian waktu bicara yang disarankan:

| Menit | Isi | Kalimat kunci |
|---|---|---|
| 0:00–0:30 | Pembuka + masalah | “Memilih skincare sering coba-coba; kami bantu dengan aturan yang bisa dijelaskan.” |
| 0:30–1:40 | Katalog + detail | “24 produk Emina, data katalog dikurasi; bukan katalog resmi.” |
| 1:40–2:20 | Login | “Sesi disimpan di cookie HttpOnly; pengguna hanya melihat hasilnya sendiri.” |
| 2:20–4:00 | Kuesioner 5 pertanyaan | “Setiap jawaban punya bobot; jenis kulit menjadi filter wajib.” |
| 4:00–5:20 | Hasil rekomendasi | “Tiga produk + alasan per produk; ini bukan diagnosis medis.” |
| 5:20–5:50 | Riwayat | “Hasil tersimpan dan bisa dibandingkan.” |
| 5:50–6:40 | Admin + perkiraan + saran stok | “Lima model diuji pada 14 hari yang sama; stok dihitung dari galat, asumsinya ditulis.” |
| 6:40–7:00 | Penutup + batasan | “Belum ada data penjualan nyata; angka simulasi diberi label.” |

Catatan hasil pengukuran:

- Lebar 390 px: halaman `/`, `/kuesioner`, dan `/admin/perkiraan` **tanpa overflow** (0 px).
- Tidak ada error konsol pada seluruh jalur.
- Saat latihan, kuesioner diisi sampai pertanyaan ke-5 tetapi **tidak dikirim** agar data demo
  tidak berubah. Saat demo sungguhan, kirim dan tunjukkan halaman hasil yang baru.
- Waktu produksi bisa 1–3 detik lebih lambat bila Neon baru bangun dari idle; tunggu, jangan klik
  berulang.

### 6.2 Catatan latihan (isi jujur setelah berlatih)

| Tanggal latihan | Durasi terukur | Bagian yang macet | Perbaikan |
|---|---|---|---|
| | | | |
| | | | |
| | | | |

Target: dua kali latihan berturut-turut **≤ 7 menit** tanpa melihat catatan pada bagian §2.
