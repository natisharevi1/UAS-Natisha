// Pemeriksaan deterministik saran stok (dari hasil ramalan).
// Jalankan: npm run check:stock
//
// Tidak memakai database. Semua angka dihitung dari data buatan yang rumusnya
// sudah diketahui, sehingga hasilnya bisa diperiksa dengan tangan.

import {
  buildStockCsv,
  buildStockPlan,
  parseStockOptions,
  SERVICE_LEVELS,
  zForServiceLevel,
  type StockInput,
} from "../src/lib/stock";

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail = ""): void {
  if (condition) {
    passed += 1;
    console.log(`OK     ${name}${detail ? ` — ${detail}` : ""}`);
  } else {
    failed += 1;
    console.log(`GAGAL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function product(overrides: Partial<StockInput> = {}): StockInput {
  return {
    product_id: 1,
    name: "Produk Uji",
    category: "cleanser",
    daily_average: 10,
    forecast_total: 70,
    error_sd: 2,
    model: "holt_weekly",
    model_label: "Holt + pola mingguan",
    mape: 8,
    ...overrides,
  };
}

// 1. Tabel z hanya berisi tiga service level resmi.
{
  const zs = SERVICE_LEVELS.map((item) => item.z).join(",");
  check(
    "Tabel z untuk 80/90/95%",
    zs === "1.28,1.65,1.96" && zForServiceLevel(0.9) === 1.65 && zForServiceLevel(0.7) === null,
    `z=${zs}, z(0,7)=null`,
  );
}

// 2. Rumus inti: safety stock, titik pesan ulang, siapkan stok.
//    sd=2, lead=3, z=1,65 -> safety = ceil(1,65 × 2 × √3) = 6
//    titik pesan = ceil(10 × 3 + 6) = 36 ; siapkan = 70 + 6 = 76
{
  const plan = buildStockPlan([product()], { leadTimeDays: 3, serviceLevel: 0.9 });
  const row = plan.rows[0];
  check(
    "Rumus saran stok (lead 3, service 90%)",
    row.safety_stock === 6 && row.reorder_point === 36 && row.stock_target === 76,
    `safety=${row.safety_stock} titik=${row.reorder_point} siapkan=${row.stock_target}`,
  );
  check(
    "Total mengikuti jumlah baris",
    plan.totals.need_week === 70 &&
      plan.totals.safety_stock === 6 &&
      plan.totals.reorder_point === 36 &&
      plan.totals.stock_target === 76,
    `total=${JSON.stringify(plan.totals)}`,
  );
}

// 3. Service level lebih tinggi tidak boleh menurunkan safety stock.
{
  const low = buildStockPlan([product()], { leadTimeDays: 3, serviceLevel: 0.8 }).rows[0];
  const mid = buildStockPlan([product()], { leadTimeDays: 3, serviceLevel: 0.9 }).rows[0];
  const high = buildStockPlan([product()], { leadTimeDays: 3, serviceLevel: 0.95 }).rows[0];
  check(
    "Service level naik → safety stock tidak turun",
    low.safety_stock <= mid.safety_stock && mid.safety_stock <= high.safety_stock,
    `${low.safety_stock} ≤ ${mid.safety_stock} ≤ ${high.safety_stock}`,
  );
}

// 4. Lead time lebih panjang tidak boleh menurunkan titik pesan ulang.
{
  const short = buildStockPlan([product()], { leadTimeDays: 2, serviceLevel: 0.9 }).rows[0];
  const long = buildStockPlan([product()], { leadTimeDays: 10, serviceLevel: 0.9 }).rows[0];
  check(
    "Lead time naik → titik pesan ulang tidak turun",
    short.reorder_point <= long.reorder_point,
    `${short.reorder_point} ≤ ${long.reorder_point}`,
  );
}

// 5. Produk tanpa riwayat dilewati; produk tanpa galat uji tetap punya angka.
{
  const rows = buildStockPlan(
    [
      product({ product_id: 1, name: "Ada riwayat" }),
      product({ product_id: 2, name: "Tanpa riwayat", daily_average: 0, forecast_total: 0, error_sd: null }),
      product({ product_id: 3, name: "Galat kosong", daily_average: 4, forecast_total: 28, error_sd: null }),
    ],
    { leadTimeDays: 3, serviceLevel: 0.9 },
  );
  const empty = rows.rows.find((row) => row.name === "Tanpa riwayat");
  const noSd = rows.rows.find((row) => row.name === "Galat kosong");
  check(
    "Produk tanpa riwayat dilewati, safety stock jadi 0 bila galat kosong",
    rows.rows.length === 2 && empty === undefined && noSd?.safety_stock === 0 && noSd?.reorder_point === 12,
    `baris=${rows.rows.length} safety=${noSd?.safety_stock} titik=${noSd?.reorder_point}`,
  );
}

// 6. Urutan tabel: siapkan stok terbesar lebih dulu.
{
  const rows = buildStockPlan(
    [
      product({ product_id: 1, name: "Kecil", forecast_total: 10 }),
      product({ product_id: 2, name: "Besar", forecast_total: 900 }),
    ],
    { leadTimeDays: 3, serviceLevel: 0.9 },
  ).rows;
  check("Diurutkan dari siapkan stok terbesar", rows[0].name === "Besar", `pertama=${rows[0].name}`);
}

// 7. Validasi parameter: hanya angka bulat 1–14 dan service level resmi.
{
  const okDefault = parseStockOptions(null, null);
  const okComma = parseStockOptions("5", "0,9");
  const badLead = parseStockOptions("0", null);
  const badText = parseStockOptions("tiga", null);
  const badService = parseStockOptions("3", "0.7");
  check(
    "Validasi lead time & service level",
    okDefault.ok &&
      okDefault.options.leadTimeDays === 3 &&
      okComma.ok &&
      okComma.options.leadTimeDays === 5 &&
      okComma.options.serviceLevel === 0.9 &&
      !badLead.ok &&
      !badText.ok &&
      !badService.ok,
    "default 3/0,9; '0' dan 'tiga' dan 0,7 ditolak",
  );
}

// 8. CSV: pemisah titik koma, desimal koma, catatan sumber, baris total.
{
  const plan = buildStockPlan([product({ daily_average: 10.5 })], {
    leadTimeDays: 3,
    serviceLevel: 0.9,
  });
  const csv = buildStockCsv(plan, { label: "DATA SIMULASI", generatedAt: "2026-12-30" });
  const lines = csv.replace(/^\uFEFF/, "").trimEnd().split("\r\n");
  const header = lines[2];
  const firstRow = lines[3];
  const total = lines[lines.length - 1];
  check(
    "CSV memuat catatan DATA SIMULASI + total",
    csv.startsWith("\uFEFF# Saran stok dari DATA SIMULASI") &&
      lines.length === 5 &&
      header.includes("Titik pesan ulang") &&
      firstRow.includes("10,5") &&
      total.startsWith("TOTAL;"),
    `baris=${lines.length}, header="${header.slice(0, 30)}…"`,
  );
}

// 9. Nama produk yang memuat titik koma dikutip dengan benar.
{
  const plan = buildStockPlan([product({ name: 'Serum "A"; 30ml' })], {
    leadTimeDays: 3,
    serviceLevel: 0.9,
  });
  const csv = buildStockCsv(plan, { label: "DATA SIMULASI", generatedAt: "2026-12-30" });
  check(
    "Sel CSV berisi ; dan kutip dibungkus",
    csv.includes('"Serum ""A""; 30ml"'),
    csv.includes('"Serum ""A""; 30ml"') ? "ok" : "tidak dikutip",
  );
}

console.log(`\n${passed}/${passed + failed} pemeriksaan lolos.`);
if (failed > 0) process.exitCode = 1;
