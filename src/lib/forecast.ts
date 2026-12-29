// Mesin perkiraan permintaan sederhana — tanpa library, deterministik.
//
// Lima model dievaluasi dengan pembagian data yang sama:
// - holt_weekly       : Holt (level + tren diredam) × faktor hari-dalam-minggu
// - ses_weekly        : pemulusan eksponensial tanpa tren × faktor hari-dalam-minggu
// - seasonal_naive    : nilai hari yang sama 7 hari sebelumnya (baseline musiman)
// - mean7             : rata-rata 7 hari terakhir (baseline paling polos)
// - linear_regression : regresi linear berganda (tren waktu + dummy hari) yang
//                       benar-benar dilatih dengan OLS pada data historis
//
// Model dipilih per produk dari backtest 1-langkah (14 hari terakhir): untuk tiap
// hari uji, model hanya melihat data SEBELUM hari itu (urutan waktu, tanpa
// kebocoran data masa depan). Metrik: MAPE tertimbang, MAE, RMSE, dan bias.
// Rentang ramalan dihitung dari sebaran galat backtest dan hanya "perkiraan
// kasar", bukan jaminan statistik.
//
// Catatan penting: fungsi ini meramalkan ANGKA, bukan penjualan nyata.
// Sumber angkanya ditentukan pemanggil (aktivitas sistem atau data simulasi).

const HORIZON = 7;
const BACKTEST_DAYS = 14;
const MIN_TRAIN = 21;
const MIN_EVALUATED = 3;
const ALPHA = 0.45;
const BETA = 0.15;
const DAMP = 0.12;
const SEASON_MIN = 0.75;
const SEASON_MAX = 1.35;
const INTERVAL_Z = 1.65; // ≈ 90% bila galat mendekati normal

// Regresi linear: [intercept, trend, tue, wed, thu, fri, sat, sun].
// Senin menjadi baseline (semua dummy 0). Minimal 21 baris latihan agar
// 8 parameter tidak dipaksakan pada data yang terlalu pendek.
const LR_FEATURE_NAMES = [
  "intercept",
  "trend",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
const LR_MIN_ROWS = 21;

export type DayPoint = { day: string; units: number };

export type ForecastModelKey =
  | "holt_weekly"
  | "ses_weekly"
  | "seasonal_naive"
  | "mean7"
  | "linear_regression";

export const MODEL_ORDER: ForecastModelKey[] = [
  "holt_weekly",
  "ses_weekly",
  "seasonal_naive",
  "mean7",
  "linear_regression",
];

export const MODEL_LABELS: Record<ForecastModelKey, string> = {
  holt_weekly: "Holt + pola mingguan",
  ses_weekly: "Pemulusan eksponensial + mingguan",
  seasonal_naive: "Nilai minggu lalu",
  mean7: "Rata-rata 7 hari",
  linear_regression: "Regresi linear (tren + hari)",
};

export type ModelScore = {
  key: ForecastModelKey;
  label: string;
  mape: number | null;
  mae: number | null;
  rmse: number | null;
  bias: number | null;
  evaluated_days: number;
  chosen_products: number;
};

export type ForecastInterval = {
  daily_band: number;
  total_band: number;
  confidence: number;
  note: string;
};

export type DemandSeries = {
  product_id: number;
  name: string;
  category: string;
  points: DayPoint[];
};

export type ProductForecast = {
  product_id: number;
  name: string;
  category: string;
  history_total: number;
  daily_average: number;
  trend_percent: number | null;
  forecast_total: number;
  forecast: DayPoint[];
  mape: number | null;
  accuracy: number | null;
  evaluated_days: number;
  model: ForecastModelKey;
  model_label: string;
  mae: number | null;
  rmse: number | null;
  bias: number | null;
  /** Simpangan baku galat backtest model terpilih (dipakai saran stok). */
  error_sd: number | null;
};

export type DemandForecast = {
  history_total: number;
  daily_average: number;
  forecast_total: number;
  mape: number | null;
  accuracy: number | null;
  backtest_days: number;
  series: DayPoint[];
  forecast: DayPoint[];
  forecast_low: DayPoint[];
  forecast_high: DayPoint[];
  interval: ForecastInterval | null;
  models: ModelScore[];
  model_summary: Record<string, number>;
  products: ProductForecast[];
};

export type ForecastOptions = { horizon?: number; backtestDays?: number };

type ErrorStats = {
  errors: number[]; // (ramalan - aktual) per hari uji
  absolute: number;
  squared: number;
  signed: number;
  actual: number;
  count: number;
};

function parseDay(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return Date.UTC(year, (month ?? 1) - 1, date ?? 1);
}

function formatDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addDays(day: string, amount: number): string {
  return formatDay(parseDay(day) + amount * 86_400_000);
}

function weekdayOf(day: string): number {
  return new Date(parseDay(day)).getUTCDay();
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function meanLast(values: number[], take: number): number {
  return average(values.slice(-take));
}

/** Holt: level + tren dari deret nilai harian. */
function fitHolt(values: number[]): { level: number; trend: number } {
  let level = values[0] ?? 0;
  let trend = values.length > 1 ? values[1] - values[0] : 0;
  for (let i = 1; i < values.length; i += 1) {
    const previousLevel = level;
    level = ALPHA * values[i] + (1 - ALPHA) * (level + trend);
    trend = BETA * (level - previousLevel) + (1 - BETA) * trend;
  }
  return { level, trend };
}

/** Pemulusan eksponensial tanpa tren. */
function fitSes(values: number[]): number {
  let level = values[0] ?? 0;
  for (let i = 1; i < values.length; i += 1) {
    level = ALPHA * values[i] + (1 - ALPHA) * level;
  }
  return level;
}

/**
 * Rata-rata tiap hari dalam minggu dibagi rata-rata keseluruhan, dibatasi 0.75–1.35.
 * Diekspor agar skrip `check:forecast` bisa memeriksa batasnya.
 */
export function weeklyFactors(points: DayPoint[]): number[] {
  const sums = new Array<number>(7).fill(0);
  const counts = new Array<number>(7).fill(0);
  let total = 0;
  for (const point of points) {
    const index = weekdayOf(point.day);
    sums[index] += point.units;
    counts[index] += 1;
    total += point.units;
  }
  const overall = total / Math.max(1, points.length);
  return sums.map((sum, index) => {
    if (counts[index] < 2 || overall <= 0) return 1;
    return clamp(sum / counts[index] / overall, SEASON_MIN, SEASON_MAX);
  });
}

export type LinearRegressionFit = {
  coefficients: number[];
  feature_names: string[];
  trained_rows: number;
  residual_sd: number;
};

/** Satu baris fitur: 1, indeks waktu, lalu dummy hari (Senin = baseline). */
function linearRow(index: number, weekday: number): number[] {
  const row = new Array<number>(LR_FEATURE_NAMES.length).fill(0);
  row[0] = 1;
  row[1] = index;
  if (weekday >= 2 && weekday <= 6) row[weekday] = 1; // Selasa–Sabtu
  else if (weekday === 0) row[7] = 1; // Minggu
  return row;
}

/**
 * Solusi persamaan normal OLS dengan eliminasi Gauss–Jordan + pivot parsial.
 * Ridge sangat kecil (hanya pada koefisien non-intercept) menjaga matriks tetap
 * dapat dipecahkan bila suatu hari tidak pernah muncul. Mengembalikan null bila
 * sistem benar-benar singular.
 */
function solveNormalEquations(design: number[][], target: number[]): number[] | null {
  const size = design[0]?.length ?? 0;
  if (size === 0) return null;

  const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const vector = new Array<number>(size).fill(0);

  for (let row = 0; row < design.length; row += 1) {
    for (let a = 0; a < size; a += 1) {
      vector[a] += design[row][a] * target[row];
      for (let b = 0; b < size; b += 1) {
        matrix[a][b] += design[row][a] * design[row][b];
      }
    }
  }

  let maxDiagonal = 0;
  for (let i = 0; i < size; i += 1) maxDiagonal = Math.max(maxDiagonal, matrix[i][i]);
  const ridge = Math.max(1e-9, maxDiagonal * 1e-9);
  for (let i = 1; i < size; i += 1) matrix[i][i] += ridge;

  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) {
      if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row;
    }
    if (Math.abs(matrix[pivot][col]) < 1e-12) return null;

    if (pivot !== col) {
      [matrix[col], matrix[pivot]] = [matrix[pivot], matrix[col]];
      [vector[col], vector[pivot]] = [vector[pivot], vector[col]];
    }

    const divisor = matrix[col][col];
    for (let c = col; c < size; c += 1) matrix[col][c] /= divisor;
    vector[col] /= divisor;

    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = matrix[row][col];
      if (factor === 0) continue;
      for (let c = col; c < size; c += 1) matrix[row][c] -= factor * matrix[col][c];
      vector[row] -= factor * vector[col];
    }
  }

  return vector.every((value) => Number.isFinite(value)) ? vector : null;
}

/**
 * Melatih regresi linear berganda pada data historis (OLS).
 * Mengembalikan null bila baris latihan < 21 — prediksi tidak dipaksakan.
 */
export function trainLinearRegression(points: DayPoint[]): LinearRegressionFit | null {
  if (points.length < LR_MIN_ROWS) return null;

  const design = points.map((point, index) => linearRow(index, weekdayOf(point.day)));
  const target = points.map((point) => point.units);
  const coefficients = solveNormalEquations(design, target);
  if (!coefficients) return null;

  // Simpangan baku residu pada data latihan (dipakai untuk informasi mutu).
  const residuals = points.map((point, index) => {
    const fitted = design[index].reduce(
      (sum, value, position) => sum + value * coefficients[position],
      0,
    );
    return point.units - fitted;
  });
  const mean = average(residuals);
  const variance =
    residuals.length > 1
      ? residuals.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) /
        (residuals.length - 1)
      : 0;

  return {
    coefficients,
    feature_names: [...LR_FEATURE_NAMES],
    trained_rows: points.length,
    residual_sd: Math.sqrt(variance),
  };
}

/** Prediksi satu hari dari model yang sudah dilatih. */
export function predictLinearRegression(
  fit: LinearRegressionFit,
  targetIndex: number,
  weekday: number,
): number {
  const row = linearRow(targetIndex, weekday);
  return row.reduce((sum, value, position) => sum + value * fit.coefficients[position], 0);
}

/** Ramalan dengan model tertentu, `horizon` hari setelah titik terakhir. */
export function forecastWithModel(
  points: DayPoint[],
  horizon: number,
  model: ForecastModelKey,
): DayPoint[] {
  if (points.length === 0) return [];
  if (horizon <= 0) return [];
  const values = points.map((point) => point.units);
  const factors = weeklyFactors(points);
  const lastDay = points[points.length - 1].day;
  const lastIndex = points.length - 1;
  const result: DayPoint[] = [];

  const holt = model === "holt_weekly" ? fitHolt(values) : null;
  const ses = model === "ses_weekly" ? fitSes(values) : null;
  const flat = model === "mean7" ? meanLast(values, 7) : null;

  // Regresi linear hanya jalan bila data latihan cukup; kalau tidak, kosong.
  const linear = model === "linear_regression" ? trainLinearRegression(points) : null;
  if (model === "linear_regression" && !linear) return [];

  for (let step = 1; step <= horizon; step += 1) {
    const day = addDays(lastDay, step);
    let raw: number;

    if (model === "holt_weekly" && holt) {
      // Tren diredam agar tidak meledak saat deret sangat pendek.
      const dampedTrend = holt.trend * (1 - DAMP * (step - 1));
      raw = (holt.level + step * dampedTrend) * factors[weekdayOf(day)];
    } else if (model === "ses_weekly" && ses !== null) {
      raw = ses * factors[weekdayOf(day)];
    } else if (model === "linear_regression" && linear) {
      raw = predictLinearRegression(linear, lastIndex + step, weekdayOf(day));
    } else if (model === "seasonal_naive") {
      const index = points.length - 8 + step; // hari yang sama, 7 hari sebelum target
      raw = index >= 0 ? values[index] : meanLast(values, 7);
    } else {
      raw = flat ?? meanLast(values, 7);
    }

    result.push({ day, units: Math.max(0, Math.round(raw)) });
  }

  return result;
}

/** Ramalan Holt (fungsi lama, dipertahankan untuk pemanggil yang sudah ada). */
export function forecastPoints(points: DayPoint[], horizon: number): DayPoint[] {
  return forecastWithModel(points, horizon, "holt_weekly");
}

/** Backtest 1-langkah untuk satu model pada satu produk. */
function backtestModel(points: DayPoint[], days: number, model: ForecastModelKey): ErrorStats {
  const start = Math.max(MIN_TRAIN, points.length - days);
  const stats: ErrorStats = {
    errors: [],
    absolute: 0,
    squared: 0,
    signed: 0,
    actual: 0,
    count: 0,
  };

  for (let i = start; i < points.length; i += 1) {
    const actual = points[i].units;
    if (actual <= 0) continue;
    const [predicted] = forecastWithModel(points.slice(0, i), 1, model);
    if (!predicted) continue;
    const error = predicted.units - actual;
    stats.errors.push(error);
    stats.absolute += Math.abs(error);
    stats.squared += error * error;
    stats.signed += error;
    stats.actual += actual;
    stats.count += 1;
  }

  return stats;
}

function metricsOf(stats: ErrorStats): {
  mape: number | null;
  mae: number | null;
  rmse: number | null;
  bias: number | null;
} {
  if (stats.count < MIN_EVALUATED || stats.actual <= 0) {
    return { mape: null, mae: null, rmse: null, bias: null };
  }
  return {
    mape: round1((stats.absolute / stats.actual) * 100),
    mae: round1(stats.absolute / stats.count),
    rmse: round1(Math.sqrt(stats.squared / stats.count)),
    bias: round1(stats.signed / stats.count),
  };
}

function addStats(target: ErrorStats, source: ErrorStats): void {
  target.absolute += source.absolute;
  target.squared += source.squared;
  target.signed += source.signed;
  target.actual += source.actual;
  target.count += source.count;
}

function emptyStats(): ErrorStats {
  return { errors: [], absolute: 0, squared: 0, signed: 0, actual: 0, count: 0 };
}

/** Simpangan baku contoh (n-1) dari galat; 0 bila data kurang. */
function standardDeviation(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = average(values);
  const variance =
    values.reduce((sum, value) => sum + (value - mean) * (value - mean), 0) / (values.length - 1);
  return Math.sqrt(variance);
}

function sumByDay(items: { points: DayPoint[] }[]): DayPoint[] {
  const totals = new Map<string, number>();
  for (const item of items) {
    for (const point of item.points) {
      totals.set(point.day, (totals.get(point.day) ?? 0) + point.units);
    }
  }
  return [...totals.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, units]) => ({ day, units }));
}

/** Menghitung ramalan seluruh seri, skor semua model, dan rentang ketidakpastian. */
export function buildForecast(series: DemandSeries[], options: ForecastOptions = {}): DemandForecast {
  const horizon = options.horizon ?? HORIZON;
  const backtestDays = options.backtestDays ?? BACKTEST_DAYS;

  const modelStats = new Map<ForecastModelKey, ErrorStats>();
  for (const key of MODEL_ORDER) modelStats.set(key, emptyStats());
  const chosenStatsByProduct = new Map<number, ErrorStats>();

  const products: ProductForecast[] = series.map((item) => {
    const values = item.points.map((point) => point.units);
    const historyTotal = values.reduce((sum, value) => sum + value, 0);

    // Skor tiap model pada produk ini, memakai hari uji yang sama.
    const scores = new Map<ForecastModelKey, ReturnType<typeof metricsOf>>();
    const statsByModel = new Map<ForecastModelKey, ErrorStats>();
    for (const key of MODEL_ORDER) {
      const stats = backtestModel(item.points, backtestDays, key);
      statsByModel.set(key, stats);
      scores.set(key, metricsOf(stats));
      addStats(modelStats.get(key) as ErrorStats, stats);
    }

    // Pilih MAPE terkecil; seri kembali ke urutan MODEL_ORDER (Holt lebih dulu).
    let chosen: ForecastModelKey = MODEL_ORDER[0];
    let chosenMape = Number.POSITIVE_INFINITY;
    for (const key of MODEL_ORDER) {
      const score = scores.get(key);
      if (!score || score.mape === null) continue;
      if (score.mape < chosenMape) {
        chosen = key;
        chosenMape = score.mape;
      }
    }

    const chosenScore = scores.get(chosen) ?? { mape: null, mae: null, rmse: null, bias: null };
    const chosenStats = statsByModel.get(chosen) as ErrorStats;
    chosenStatsByProduct.set(item.product_id, chosenStats);
    const forecast = forecastWithModel(item.points, horizon, chosen);
    const forecastTotal = forecast.reduce((sum, point) => sum + point.units, 0);

    const recentAverage = average(values.slice(-14));
    const previousAverage = average(values.slice(-28, -14));
    const trendPercent =
      previousAverage > 0 ? round1(((recentAverage - previousAverage) / previousAverage) * 100) : null;

    return {
      product_id: item.product_id,
      name: item.name,
      category: item.category,
      history_total: historyTotal,
      daily_average: round1(historyTotal / Math.max(1, item.points.length)),
      trend_percent: trendPercent,
      forecast_total: forecastTotal,
      forecast,
      mape: chosenScore.mape,
      accuracy: chosenScore.mape === null ? null : round1(Math.max(0, 100 - chosenScore.mape)),
      evaluated_days: chosenStats.count,
      model: chosen,
      model_label: MODEL_LABELS[chosen],
      mae: chosenScore.mae,
      rmse: chosenScore.rmse,
      bias: chosenScore.bias,
      error_sd:
        chosenStats.errors.length >= 2
          ? Math.round(standardDeviation(chosenStats.errors) * 100) / 100
          : null,
    };
  });

  // Skor agregat tiap model (tertimbang seluruh produk dan hari uji).
  const models: ModelScore[] = MODEL_ORDER.map((key) => {
    const stats = modelStats.get(key) as ErrorStats;
    const metrics = metricsOf(stats);
    return {
      key,
      label: MODEL_LABELS[key],
      ...metrics,
      evaluated_days: stats.count,
      chosen_products: 0,
    };
  });

  const modelSummary: Record<string, number> = {};
  for (const key of MODEL_ORDER) modelSummary[key] = 0;
  for (const product of products) {
    modelSummary[product.model] += 1;
    const score = models.find((model) => model.key === product.model);
    if (score) score.chosen_products += 1;
  }

  // Galat gabungan dari model yang benar-benar dipakai tiap produk.
  const ensemble = emptyStats();
  let varianceSum = 0;
  for (const product of products) {
    const stats = chosenStatsByProduct.get(product.product_id) ?? emptyStats();
    addStats(ensemble, stats);
    const sd = standardDeviation(stats.errors);
    varianceSum += sd * sd;
  }

  const ensembleMetrics = metricsOf(ensemble);
  const forecast = sumByDay(products.map((product) => ({ points: product.forecast })));
  const forecastTotal = forecast.reduce((sum, point) => sum + point.units, 0);

  // Pita harian dari akar jumlah varians galat produk (dianggap saling bebas).
  const dailyBand = round1(INTERVAL_Z * Math.sqrt(varianceSum));
  const totalBand = round1(INTERVAL_Z * Math.sqrt(varianceSum * horizon));
  const forecastLow = forecast.map((point) => ({
    day: point.day,
    units: Math.max(0, point.units - Math.round(dailyBand)),
  }));
  const forecastHigh = forecast.map((point) => ({
    day: point.day,
    units: point.units + Math.round(dailyBand),
  }));

  const totalHistory = series.reduce(
    (sum, item) => sum + item.points.reduce((inner, point) => inner + point.units, 0),
    0,
  );

  return {
    history_total: totalHistory,
    daily_average: round1(totalHistory / Math.max(1, series[0]?.points.length ?? 0)),
    forecast_total: forecastTotal,
    mape: ensembleMetrics.mape,
    accuracy: ensembleMetrics.mape === null ? null : round1(Math.max(0, 100 - ensembleMetrics.mape)),
    backtest_days: ensemble.count,
    series: sumByDay(series),
    forecast,
    forecast_low: forecastLow,
    forecast_high: forecastHigh,
    interval:
      ensemble.count >= MIN_EVALUATED
        ? {
            daily_band: dailyBand,
            total_band: totalBand,
            confidence: 0.9,
            note: "Perkiraan kasar dari sebaran galat backtest, bukan jaminan.",
          }
        : null,
    models,
    model_summary: modelSummary,
    products: products.sort((a, b) => b.forecast_total - a.forecast_total),
  };
}
