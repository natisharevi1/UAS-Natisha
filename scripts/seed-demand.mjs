// Mengisi tabel demand_simulation dengan 90 hari permintaan SIMULASI.
//
// PENTING: angka di sini BUKAN penjualan nyata. Tabel ini sengaja terpisah dari
// tabel transaksi (yang memang tidak ada). Dipakai hanya untuk mendemonstrasikan
// model ramalan di halaman admin /admin/perkiraan dengan label "DATA SIMULASI".
//
// PRNG deterministik + tanggal tetap => hasil sama setiap kali dijalankan.
// Jalankan: npm run db:demand   (butuh DATABASE_URL)

import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL belum diset. Pastikan file .env.local atau .env.deploy.local ada.");
  process.exit(1);
}

const sql = postgres(databaseUrl, {
  ssl: process.env.DATABASE_SSL === "true" ? "require" : false,
  max: 1,
  prepare: false,
  onnotice: () => {},
});

const DAYS = 90;
const SEED = 20261229; // tetap, bukan tanggal commit

// Permintaan dasar per kategori per hari (sebelum faktor popularitas).
const CATEGORY_BASE = {
  cleanser: 9,
  moisturizer: 6,
  sunscreen: 7,
  treatment: 3,
  toner: 2,
  serum: 3,
};

/** PRNG kecil deterministik (mulberry32). */
function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

const now = new Date();
const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
const start = end - (DAYS - 1) * 86_400_000;

const products = await sql`
  SELECT id, name, category, popularity
  FROM products
  WHERE is_active = true
  ORDER BY id
`;

if (products.length === 0) {
  console.error("Tabel products kosong. Jalankan dulu: npm run db:init");
  await sql.end();
  process.exit(1);
}

const random = mulberry32(SEED);
const rows = [];

for (const product of products) {
  const base = (CATEGORY_BASE[product.category] ?? 4) * (0.6 + product.popularity / 100);

  for (let index = 0; index < DAYS; index += 1) {
    const ms = start + index * 86_400_000;
    const weekday = new Date(ms).getUTCDay(); // 0 = Minggu

    // Pola mingguan: akhir pekan lebih ramai, Senin lebih sepi.
    const weekly =
      weekday === 0 ? 1.25 : weekday === 6 ? 1.35 : weekday === 5 ? 1.1 : weekday === 1 ? 0.9 : 1;
    // Tren naik pelan sepanjang 90 hari.
    const growth = 1 + 0.18 * (index / (DAYS - 1));
    // Dua hari promo tetap (semua produk) agar grafik punya lonjakan yang bisa dijelaskan.
    const promo = index === 62 || index === 63 ? 1.9 : 1;
    // Gangguan acak ±20%.
    const noise = 0.8 + random() * 0.4;

    rows.push({
      product_id: product.id,
      day: isoDay(ms),
      units: Math.max(0, Math.round(base * weekly * growth * promo * noise)),
    });
  }
}

await sql.unsafe(`
  CREATE TABLE IF NOT EXISTS demand_simulation (
    product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    day        DATE NOT NULL,
    units      INTEGER NOT NULL CHECK (units >= 0),
    PRIMARY KEY (product_id, day)
  );
  CREATE INDEX IF NOT EXISTS idx_demand_simulation_day ON demand_simulation (day);
`);

await sql`DELETE FROM demand_simulation`;
await sql`INSERT INTO demand_simulation ${sql(rows, "product_id", "day", "units")}`;

const [stats] = await sql`
  SELECT
    COUNT(*)::int AS rows,
    COUNT(DISTINCT product_id)::int AS products,
    MIN(day)::text AS first_day,
    MAX(day)::text AS last_day,
    SUM(units)::int AS units
  FROM demand_simulation
`;

console.log("Data simulasi permintaan siap (BUKAN penjualan nyata).");
console.log(
  `baris=${stats.rows} produk=${stats.products} rentang=${stats.first_day}..${stats.last_day} total_unit=${stats.units}`,
);

await sql.end();
