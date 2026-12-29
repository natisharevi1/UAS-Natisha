// Mengisi tabel demand_simulation dengan 90 hari permintaan SIMULASI.
//
// PENTING: angka di sini BUKAN penjualan nyata. Tabel ini sengaja terpisah dari
// tabel transaksi (yang memang tidak ada). Dipakai hanya untuk mendemonstrasikan
// model ramalan di halaman admin /admin/perkiraan dengan label "DATA SIMULASI".
//
// Agar contohnya masuk akal, pembagian permintaan antarproduk mengikuti aktivitas
// nyata di sistem: produk yang lebih sering muncul di hasil kuesioner
// (tabel recommendations) mendapat porsi lebih besar. Total volume contoh
// ditetapkan tetap supaya grafik dan dokumen mudah dibandingkan.
//
// PRNG deterministik + tanggal tetap => hasil sama setiap kali dijalankan
// pada database yang isinya sama.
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
const TARGET_TOTAL = 29_757; // volume contoh 90 hari (330,6 unit/hari)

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

// Aktivitas nyata: berapa kali tiap produk muncul di hasil kuesioner.
const activityRows = await sql`
  SELECT product_id, COUNT(*)::int AS total
  FROM recommendations
  GROUP BY product_id
`;
const activityByProduct = new Map(activityRows.map((row) => [row.product_id, Number(row.total)]));
const activityTotal = activityRows.reduce((sum, row) => sum + Number(row.total), 0);

if (activityTotal === 0) {
  console.warn(
    "[peringatan] Belum ada rekomendasi kuesioner. Simulasi memakai popularitas katalog saja.",
  );
}

const random = mulberry32(SEED);
const raw = [];

for (const product of products) {
  const activity = activityByProduct.get(product.id) ?? 0;
  const share = activityTotal > 0 ? activity / activityTotal : 0;
  // 1.0 = rata-rata produk. Produk yang sering direkomendasikan > 1.
  const relativeActivity = share * products.length;
  const catalogWeight = 0.6 + product.popularity / 100;
  // 65% popularitas katalog + 35% aktivitas kuesioner (relatif).
  const weight = catalogWeight * (0.65 + 0.35 * relativeActivity);

  for (let index = 0; index < DAYS; index += 1) {
    const ms = start + index * 86_400_000;
    const weekday = new Date(ms).getUTCDay(); // 0 = Minggu

    // Pola mingguan: akhir pekan lebih ramai, Senin lebih sepi.
    const weekly =
      weekday === 0 ? 1.25 : weekday === 6 ? 1.35 : weekday === 5 ? 1.1 : weekday === 1 ? 0.9 : 1;
    // Tren naik pelan sepanjang 90 hari (semua produk, agar grafik punya arah).
    const growth = 1 + 0.18 * (index / (DAYS - 1));
    // Dua hari promo tetap (semua produk) agar ada lonjakan yang bisa dijelaskan.
    const promo = index === 62 || index === 63 ? 1.9 : 1;
    // Gangguan acak ±20%.
    const noise = 0.8 + random() * 0.4;

    raw.push({
      product,
      day: isoDay(ms),
      value: weight * weekly * growth * promo * noise,
    });
  }
}

// Skalakan agar total volume contoh tetap TARGET_TOTAL, lalu bulatkan.
const rawTotal = raw.reduce((sum, item) => sum + item.value, 0);
const scale = TARGET_TOTAL / rawTotal;
const rows = raw.map((item) => ({
  product_id: item.product.id,
  day: item.day,
  units: Math.max(0, Math.round(item.value * scale)),
}));

// Selisih pembulatan diratakan +1/-1 secara deterministik supaya totalnya persis.
let difference = TARGET_TOTAL - rows.reduce((sum, row) => sum + row.units, 0);
for (let index = 0; difference !== 0; index = (index + 1) % rows.length) {
  const row = rows[index];
  if (difference > 0) {
    row.units += 1;
    difference -= 1;
  } else if (row.units > 0) {
    row.units -= 1;
    difference += 1;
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

const top = await sql`
  SELECT p.name, SUM(d.units)::int AS units
  FROM demand_simulation d
  JOIN products p ON p.id = d.product_id
  GROUP BY p.name
  ORDER BY units DESC
  LIMIT 5
`;

console.log("Data simulasi permintaan siap (BUKAN penjualan nyata).");
console.log(
  `Dasar pembagian: ${activityTotal} kemunculan produk di hasil kuesioner (recommendations).`,
);
console.log(
  `baris=${stats.rows} produk=${stats.products} rentang=${stats.first_day}..${stats.last_day} total_unit=${stats.units}`,
);
console.log(
  `5 produk teratas (simulasi): ${top.map((item) => `${item.name} (${item.units})`).join(", ")}`,
);

await sql.end();
