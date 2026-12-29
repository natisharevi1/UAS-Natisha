// Pemeriksaan deterministik mesin perkiraan permintaan.
// Jalankan: npm run check:forecast
//
// Tidak memakai database dan tidak mengarang hasil: semua angka dihitung dari
// deret buatan yang polanya sudah diketahui.

import {
  buildForecast,
  forecastPoints,
  forecastWithModel,
  MODEL_ORDER,
  predictLinearRegression,
  trainLinearRegression,
  weeklyFactors,
  type DayPoint,
  type DemandSeries,
} from "../src/lib/forecast";

const BASE = Date.UTC(2026, 8, 1); // 1 September 2026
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

function makePoints(values: number[]): DayPoint[] {
  return values.map((units, index) => ({
    day: new Date(BASE + index * 86_400_000).toISOString().slice(0, 10),
    units,
  }));
}

function makeSeries(id: number, name: string, values: number[]): DemandSeries {
  return { product_id: id, name, category: "cleanser", points: makePoints(values) };
}

// 1. Deret datar: semua model harus meramal nilai yang sama, galat 0.
{
  const flat = makeSeries(1, "Datar", new Array<number>(60).fill(5));
  const result = buildForecast([flat]);
  const forecastOk = result.forecast.every((point) => point.units === 5);
  const modelsZero = result.models.every((model) => model.mape === 0);
  check(
    "Deret datar: semua model meramal 5 dan MAPE 0",
    forecastOk && modelsZero && result.mape === 0,
    `ramalan=${result.forecast.map((p) => p.units).join(",")} mape=${result.mape}`,
  );
}

// 2. Faktor hari-dalam-minggu selalu dibatasi 0,75–1,35 walau polanya ekstrem.
{
  const values = makePoints(new Array<number>(56).fill(0)).map((point) => ({
    ...point,
    units: new Date(`${point.day}T00:00:00Z`).getUTCDay() === 0 ? 1000 : 1,
  }));
  const factors = weeklyFactors(values);
  const bounded = factors.every((factor) => factor >= 0.75 - 1e-9 && factor <= 1.35 + 1e-9);
  check(
    "Faktor mingguan dibatasi 0,75–1,35",
    bounded,
    factors.map((factor) => factor.toFixed(2)).join(","),
  );
}

// 3. Backtest tidak melihat masa depan: sebelum lonjakan, ramalan tetap kecil.
{
  const values = new Array<number>(60).fill(10);
  for (let index = 40; index < 60; index += 1) values[index] = 1000;
  const points = makePoints(values);
  const [predicted] = forecastPoints(points.slice(0, 40), 1);
  check(
    "Backtest tidak memakai data masa depan",
    Boolean(predicted) && predicted.units < 100,
    `ramalan hari ke-40 = ${predicted?.units} (aktual 1000)`,
  );
}

// 4. Deret konstan: aturan seri memilih Holt sebagai model bawaan.
{
  const flat = makeSeries(2, "Konstan", new Array<number>(45).fill(7));
  const result = buildForecast([flat]);
  check(
    "Aturan seri memilih holt_weekly",
    result.products[0]?.model === "holt_weekly" && result.model_summary.holt_weekly === 1,
    `model=${result.products[0]?.model} ringkasan=${JSON.stringify(result.model_summary)}`,
  );
}

// 5. Konsistensi total, pita ramalan, dan skor model.
{
  const series: DemandSeries[] = [0, 1, 2].map((id) => {
    const values = Array.from({ length: 90 }, (_, index) => {
      const weekday = new Date(BASE + index * 86_400_000).getUTCDay();
      const weekly = weekday === 0 || weekday === 6 ? 18 : 11;
      return weekly + (index % 5 === 0 ? 3 : 0) + id;
    });
    return makeSeries(10 + id, `Produk ${id + 1}`, values);
  });
  const result = buildForecast(series);
  const productTotal = result.products.reduce((sum, product) => sum + product.forecast_total, 0);
  const bandOk = result.forecast.every((point, index) => {
    const low = result.forecast_low[index]?.units ?? 0;
    const high = result.forecast_high[index]?.units ?? 0;
    return low <= point.units && point.units <= high;
  });
  const intervalOk =
    result.interval !== null &&
    result.interval.daily_band >= 0 &&
    result.interval.total_band >= result.interval.daily_band;
  check(
    "Total ramalan = jumlah ramalan produk, pita konsisten",
    productTotal === result.forecast_total && bandOk && intervalOk,
    `total=${result.forecast_total} produk=${productTotal} pita=${result.interval?.total_band}`,
  );
}

// 6. Kontrak API: 5 model lengkap dan jumlah pilihan = jumlah produk.
{
  const series = [makeSeries(30, "A", new Array<number>(90).fill(4))];
  const result = buildForecast(series);
  const keys = result.models.map((model) => model.key);
  const complete =
    MODEL_ORDER.every((key) => keys.includes(key)) &&
    result.models.every(
      (model) =>
        model.label.length > 0 &&
        ["mape", "mae", "rmse", "bias"].every((field) => field in model),
    );
  const chosenTotal = result.models.reduce((sum, model) => sum + model.chosen_products, 0);
  check(
    "Lima model lengkap dan jumlah pilihan sesuai produk",
    complete && chosenTotal === result.products.length,
    `model=${keys.join(",")} dipilih=${chosenTotal}/${result.products.length}`,
  );
}

// 7. Linear Regression benar-benar belajar: deret y = 100 + 2t.
{
  const values = Array.from({ length: 60 }, (_, index) => 100 + 2 * index);
  const points = makePoints(values);
  const fit = trainLinearRegression(points);
  const intercept = fit?.coefficients[0] ?? Number.NaN;
  const slope = fit?.coefficients[1] ?? Number.NaN;
  const weekdayDummies = fit?.coefficients.slice(2) ?? [];
  const [next] = forecastWithModel(points, 1, "linear_regression");
  const learned =
    Math.abs(intercept - 100) < 0.5 &&
    Math.abs(slope - 2) < 0.01 &&
    weekdayDummies.every((value) => Math.abs(value) < 0.5);
  check(
    "Regresi linear belajar tren (intersep 100, kemiringan 2)",
    Boolean(fit) && learned && next?.units === 220,
    `intersep=${intercept.toFixed(3)} kemiringan=${slope.toFixed(3)} ramalan besok=${next?.units}`,
  );
}

// 8. Linear Regression tidak memakai data masa depan.
{
  const values = new Array<number>(60).fill(10);
  for (let index = 40; index < 60; index += 1) values[index] = 1000;
  const points = makePoints(values);
  const fit = trainLinearRegression(points.slice(0, 40));
  const [predicted] = forecastWithModel(points.slice(0, 40), 1, "linear_regression");
  const direct = fit ? predictLinearRegression(fit, 40, 2) : Number.NaN;
  check(
    "Regresi linear tidak memakai data masa depan",
    Boolean(fit) && Boolean(predicted) && predicted.units < 100 && direct < 100,
    `ramalan=${predicted?.units} prediksi langsung=${direct.toFixed(1)} (aktual 1000)`,
  );
}

// 9. Data kurang: regresi linear menolak dipaksa (null / ramalan kosong).
{
  const points = makePoints(new Array<number>(10).fill(5));
  const fit = trainLinearRegression(points);
  const forecast = forecastWithModel(points, 7, "linear_regression");
  check(
    "Data kurang: regresi linear tidak memaksakan ramalan",
    fit === null && forecast.length === 0,
    `baris=${points.length} fit=${fit === null ? "null" : "ada"} ramalan=${forecast.length}`,
  );
}

// 10. Semua model dievaluasi pada hari uji yang sama.
{
  const values = Array.from({ length: 90 }, (_, index) => {
    const weekday = new Date(BASE + index * 86_400_000).getUTCDay();
    return (weekday === 0 || weekday === 6 ? 20 : 12) + (index % 7);
  });
  const result = buildForecast([makeSeries(40, "Konsisten", values)]);
  const counts = result.models.map((model) => model.evaluated_days);
  const sameDays = counts.every((count) => count === counts[0]) && counts[0] >= 3;
  const linearScored = result.models.find((model) => model.key === "linear_regression");
  check(
    "Lima model memakai periode uji yang sama",
    sameDays && linearScored?.mape !== null && linearScored?.mape !== undefined,
    `hari uji per model=${counts.join(",")} mape LR=${linearScored?.mape}`,
  );
}

console.log("");
console.log(`${passed}/${passed + failed} pemeriksaan lolos.`);

if (failed > 0) process.exit(1);
