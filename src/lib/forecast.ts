// Mesin perkiraan permintaan sederhana — tanpa library, deterministik.
//
// Metode: Holt (exponential smoothing + tren) pada deret harian, dikalikan
// faktor hari-dalam-minggu (Senin…Minggu). Kualitas diuji dengan backtest:
// model hanya boleh melihat data sebelum hari yang diramalkan.
//
// Catatan penting: fungsi ini meramalkan ANGKA, bukan penjualan nyata.
// Sumber angkanya ditentukan pemanggil (aktivitas sistem atau data simulasi).

const HORIZON = 7;
const BACKTEST_DAYS = 14;
const MIN_TRAIN = 21;
const ALPHA = 0.45;
const BETA = 0.15;
const DAMP = 0.12;
const SEASON_MIN = 0.75;
const SEASON_MAX = 1.35;

export type DayPoint = { day: string; units: number };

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
  products: ProductForecast[];
};

export type ForecastOptions = { horizon?: number; backtestDays?: number };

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

/** Rata-rata tiap hari dalam minggu dibagi rata-rata keseluruhan, dibatasi 0.75–1.35. */
function weeklyFactors(points: DayPoint[]): number[] {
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

/** Ramalan `horizon` hari ke depan dari deret yang berakhir di titik terakhir. */
export function forecastPoints(points: DayPoint[], horizon: number): DayPoint[] {
  if (points.length < 2) return [];
  const { level, trend } = fitHolt(points.map((point) => point.units));
  const factors = weeklyFactors(points);
  const lastDay = points[points.length - 1].day;
  const result: DayPoint[] = [];

  for (let step = 1; step <= horizon; step += 1) {
    const day = addDays(lastDay, step);
    // Tren diredam agar tidak meledak saat deret sangat pendek.
    const dampedTrend = trend * (1 - DAMP * (step - 1));
    const raw = (level + step * dampedTrend) * factors[weekdayOf(day)];
    result.push({ day, units: Math.max(0, Math.round(raw)) });
  }

  return result;
}

type BacktestResult = { mape: number | null; evaluated: number };

/**
 * Backtest 1-langkah: untuk tiap hari uji, model hanya dilatih pada data sebelumnya.
 * MAPE dihitung tertimbang (total |ramalan-aktual| / total aktual), hari aktual 0 dilewati.
 */
function backtestProduct(points: DayPoint[], days: number): BacktestResult {
  const start = Math.max(MIN_TRAIN, points.length - days);
  let absoluteError = 0;
  let actualTotal = 0;
  let evaluated = 0;

  for (let i = start; i < points.length; i += 1) {
    const actual = points[i].units;
    if (actual <= 0) continue;
    const [predicted] = forecastPoints(points.slice(0, i), 1);
    if (!predicted) continue;
    absoluteError += Math.abs(predicted.units - actual);
    actualTotal += actual;
    evaluated += 1;
  }

  if (evaluated < 3 || actualTotal <= 0) return { mape: null, evaluated };
  return { mape: round1((absoluteError / actualTotal) * 100), evaluated };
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

/** Menghitung ramalan seluruh seri + backtest gabungan (tertimbang seluruh produk). */
export function buildForecast(series: DemandSeries[], options: ForecastOptions = {}): DemandForecast {
  const horizon = options.horizon ?? HORIZON;
  const backtestDays = options.backtestDays ?? BACKTEST_DAYS;

  const products: ProductForecast[] = series.map((item) => {
    const values = item.points.map((point) => point.units);
    const historyTotal = values.reduce((sum, value) => sum + value, 0);
    const forecast = forecastPoints(item.points, horizon);
    const forecastTotal = forecast.reduce((sum, point) => sum + point.units, 0);
    const test = backtestProduct(item.points, backtestDays);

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
      mape: test.mape,
      accuracy: test.mape === null ? null : round1(Math.max(0, 100 - test.mape)),
      evaluated_days: test.evaluated,
    };
  });

  // Backtest gabungan: jumlah seluruh produk per hari dibandingkan ramalannya.
  const length = series[0]?.points.length ?? 0;
  const start = Math.max(MIN_TRAIN, length - backtestDays);
  let absoluteError = 0;
  let actualTotal = 0;
  let evaluated = 0;

  for (let i = start; i < length; i += 1) {
    let predictedTotal = 0;
    let actualDay = 0;
    for (const item of series) {
      const actual = item.points[i].units;
      const [predicted] = forecastPoints(item.points.slice(0, i), 1);
      if (!predicted) continue;
      predictedTotal += predicted.units;
      actualDay += actual;
    }
    if (actualDay <= 0) continue;
    absoluteError += Math.abs(predictedTotal - actualDay);
    actualTotal += actualDay;
    evaluated += 1;
  }

  const mape = evaluated >= 3 && actualTotal > 0 ? round1((absoluteError / actualTotal) * 100) : null;
  const totalHistory = series.reduce(
    (sum, item) => sum + item.points.reduce((inner, point) => inner + point.units, 0),
    0,
  );
  const forecast = sumByDay(products.map((product) => ({ points: product.forecast })));
  const forecastTotal = forecast.reduce((sum, point) => sum + point.units, 0);

  return {
    history_total: totalHistory,
    daily_average: round1(totalHistory / Math.max(1, length)),
    forecast_total: forecastTotal,
    mape,
    accuracy: mape === null ? null : round1(Math.max(0, 100 - mape)),
    backtest_days: evaluated,
    series: sumByDay(series),
    forecast,
    products: products.sort((a, b) => b.forecast_total - a.forecast_total),
  };
}
