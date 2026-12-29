// Perencanaan stok sederhana dari hasil ramalan — tanpa library, deterministik.
//
// Proyek ini TIDAK punya data stok fisik, harga, atau penjualan nyata. Karena itu
// angka di sini adalah SARAN PERENCANAAN dengan asumsi yang ditulis terbuka:
// - lead time (hari dari pesan sampai barang datang), dapat diubah admin
// - service level (seberapa sering stok diharapkan cukup), dapat diubah admin
//
// Rumus (semua fungsi murni, mudah diuji):
//   safety stock      = z × simpangan baku galat × √lead time
//   titik pesan ulang = rata-rata harian × lead time + safety stock
//   siapkan stok      = ramalan 7 hari + safety stock
//
// z diambil dari tabel normal standar (80% ≈ 1,28; 90% ≈ 1,65; 95% ≈ 1,96).

export const LEAD_TIME_MIN = 1;
export const LEAD_TIME_MAX = 14;
export const DEFAULT_LEAD_TIME = 3;
export const DEFAULT_SERVICE_LEVEL = 0.9;

export const SERVICE_LEVELS = [
  { value: 0.8, z: 1.28, label: "80%" },
  { value: 0.9, z: 1.65, label: "90%" },
  { value: 0.95, z: 1.96, label: "95%" },
] as const;

export type StockInput = {
  product_id: number;
  name: string;
  category: string;
  daily_average: number;
  forecast_total: number;
  error_sd: number | null;
  model: string;
  model_label: string;
  mape: number | null;
};

export type StockRow = StockInput & {
  safety_stock: number;
  reorder_point: number;
  stock_target: number;
};

export type StockPlan = {
  lead_time_days: number;
  service_level: number;
  z: number;
  horizon_days: number;
  rows: StockRow[];
  totals: {
    need_week: number;
    safety_stock: number;
    reorder_point: number;
    stock_target: number;
  };
  note: string;
};

export type StockOptions = { leadTimeDays: number; serviceLevel: number; horizonDays?: number };

export type StockOptionsResult =
  | { ok: true; options: StockOptions }
  | { ok: false; error: string };

/** z untuk service level yang didukung; null bila tidak ada di tabel. */
export function zForServiceLevel(serviceLevel: number): number | null {
  const found = SERVICE_LEVELS.find((item) => Math.abs(item.value - serviceLevel) < 1e-9);
  return found ? found.z : null;
}

/**
 * Membaca `lead` dan `service` dari query string. Menerima koma desimal
 * (0,9) karena pengguna Indonesia biasa menulis begitu.
 */
export function parseStockOptions(
  leadRaw: string | null,
  serviceRaw: string | null,
): StockOptionsResult {
  let leadTimeDays = DEFAULT_LEAD_TIME;
  if (leadRaw !== null && leadRaw.trim() !== "") {
    if (!/^\d+$/.test(leadRaw.trim())) {
      return { ok: false, error: `Lead time harus angka bulat ${LEAD_TIME_MIN}–${LEAD_TIME_MAX} hari.` };
    }
    leadTimeDays = Number(leadRaw.trim());
    if (leadTimeDays < LEAD_TIME_MIN || leadTimeDays > LEAD_TIME_MAX) {
      return { ok: false, error: `Lead time harus angka bulat ${LEAD_TIME_MIN}–${LEAD_TIME_MAX} hari.` };
    }
  }

  let serviceLevel = DEFAULT_SERVICE_LEVEL;
  if (serviceRaw !== null && serviceRaw.trim() !== "") {
    const normalized = serviceRaw.trim().replace(",", ".");
    const parsed = Number(normalized);
    const z = zForServiceLevel(parsed);
    if (!Number.isFinite(parsed) || z === null) {
      return { ok: false, error: "Service level harus 0.8, 0.9, atau 0.95." };
    }
    serviceLevel = parsed;
  }

  return { ok: true, options: { leadTimeDays, serviceLevel } };
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Menghitung saran stok untuk tiap produk. Produk yang sama sekali tidak punya
 * riwayat (ramalan 0 dan rata-rata 0) dilewati agar tabel tidak penuh angka nol.
 */
export function buildStockPlan(products: StockInput[], options: StockOptions): StockPlan {
  const leadTimeDays = options.leadTimeDays;
  const serviceLevel = options.serviceLevel;
  const horizonDays = options.horizonDays ?? 7;
  const z = zForServiceLevel(serviceLevel) ?? SERVICE_LEVELS[1].z;
  const leadRoot = Math.sqrt(Math.max(1, leadTimeDays));

  const rows: StockRow[] = products
    .filter((product) => product.forecast_total > 0 || product.daily_average > 0)
    .map((product) => {
      const sd = Math.max(0, product.error_sd ?? 0);
      const safetyStock = Math.ceil(z * sd * leadRoot);
      const reorderPoint = Math.ceil(product.daily_average * leadTimeDays + safetyStock);
      const stockTarget = product.forecast_total + safetyStock;
      return {
        ...product,
        safety_stock: safetyStock,
        reorder_point: reorderPoint,
        stock_target: stockTarget,
      };
    })
    .sort((a, b) => b.stock_target - a.stock_target);

  return {
    lead_time_days: leadTimeDays,
    service_level: serviceLevel,
    z,
    horizon_days: horizonDays,
    rows,
    totals: {
      need_week: sum(rows.map((row) => row.forecast_total)),
      safety_stock: sum(rows.map((row) => row.safety_stock)),
      reorder_point: sum(rows.map((row) => row.reorder_point)),
      stock_target: sum(rows.map((row) => row.stock_target)),
    },
    note:
      "Saran perencanaan, bukan pesanan otomatis. Stok fisik yang ada belum tercatat, " +
      "jadi angka belum dikurangi stok di gudang.",
  };
}

/** Angka desimal gaya Indonesia (koma) untuk berkas CSV. */
function csvNumber(value: number): string {
  return String(value).replace(".", ",");
}

/** Sel CSV: dibungkus tanda kutip bila memuat pemisah, kutip, atau baris baru. */
function csvCell(value: string): string {
  const text = value.trim();
  if (/[;"\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * CSV untuk Excel Indonesia: pemisah titik koma, desimal koma, BOM UTF-8.
 * Dua baris awal adalah catatan sumber data supaya berkas tidak pernah
 * dianggap penjualan nyata saat dibuka orang lain.
 */
export function buildStockCsv(plan: StockPlan, meta: { label: string; generatedAt: string }): string {
  const lines: string[] = [];
  lines.push(
    `# Saran stok dari ${meta.label} — bukan penjualan nyata. Dibuat ${meta.generatedAt}.`,
  );
  lines.push(
    `# Asumsi: lead time ${plan.lead_time_days} hari, service level ${Math.round(
      plan.service_level * 100,
    )}% (z = ${csvNumber(plan.z)}), horizon ${plan.horizon_days} hari.`,
  );
  lines.push(
    [
      "Produk",
      "Kategori",
      "Rata-rata per hari",
      "Ramalan " + plan.horizon_days + " hari",
      "Safety stock",
      "Titik pesan ulang",
      "Siapkan stok",
      "Model",
      "MAPE (%)",
    ].join(";"),
  );

  for (const row of plan.rows) {
    lines.push(
      [
        csvCell(row.name),
        csvCell(row.category),
        csvNumber(row.daily_average),
        String(row.forecast_total),
        String(row.safety_stock),
        String(row.reorder_point),
        String(row.stock_target),
        csvCell(row.model_label),
        row.mape === null ? "" : csvNumber(row.mape),
      ].join(";"),
    );
  }

  lines.push(
    [
      "TOTAL",
      "",
      "",
      String(plan.totals.need_week),
      String(plan.totals.safety_stock),
      String(plan.totals.reorder_point),
      String(plan.totals.stock_target),
      "",
      "",
    ].join(";"),
  );

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
