"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Boxes,
  CalendarDays,
  Info,
  RefreshCw,
  Target,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import Alert from "@/components/Alert";
import EmptyState from "@/components/EmptyState";
import { CATEGORY_LABELS, type Category } from "@/lib/labels";

type Mode = "system" | "simulation";

type DayPoint = { day: string; units: number };

type ProductRow = {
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
  model: string;
  model_label: string;
  mae: number | null;
  rmse: number | null;
  bias: number | null;
};

type ModelScore = {
  key: string;
  label: string;
  mape: number | null;
  mae: number | null;
  rmse: number | null;
  bias: number | null;
  evaluated_days: number;
  chosen_products: number;
};

type ForecastInterval = {
  daily_band: number;
  total_band: number;
  confidence: number;
  note: string;
};

type StockRow = {
  product_id: number;
  name: string;
  category: string;
  daily_average: number;
  forecast_total: number;
  safety_stock: number;
  reorder_point: number;
  stock_target: number;
  model: string;
  model_label: string;
  mape: number | null;
};

type StockPlan = {
  lead_time_days: number;
  service_level: number;
  z: number;
  horizon_days: number;
  rows: StockRow[];
  totals: { need_week: number; safety_stock: number; reorder_point: number; stock_target: number };
  note: string;
};

type ForecastData = {
  mode: Mode;
  label: string;
  history_days: number;
  forecast_days: number;
  coverage: { days: number; days_with_data: number; total_units: number; sufficient: boolean };
  generated_at: string;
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
  stock: StockPlan | null;
  stock_options: { leadTimeDays: number; serviceLevel: number };
  products: ProductRow[];
};

const MODEL_SHORT: Record<string, string> = {
  holt_weekly: "Holt",
  ses_weekly: "SES",
  seasonal_naive: "Minggu lalu",
  mean7: "Rata-rata 7",
  linear_regression: "Linear",
};

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: "simulation", label: "Data simulasi", hint: "90 hari data contoh" },
  { value: "system", label: "Data sistem", hint: "dari hasil kuesioner" },
];

const LEAD_TIME_CHOICES = [1, 2, 3, 5, 7, 10, 14];
const SERVICE_CHOICES = [
  { value: 0.8, label: "80%" },
  { value: 0.9, label: "90%" },
  { value: 0.95, label: "95%" },
];

function number(value: number): string {
  return value.toLocaleString("id-ID");
}

function dayLabel(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("id-ID", { day: "2-digit", month: "short", timeZone: "UTC" });
}

function categoryLabel(value: string): string {
  return CATEGORY_LABELS[value as Category] ?? value;
}

function TrendBadge({ value }: { value: number | null }) {
  if (value === null) return <span className="text-ink-soft">–</span>;
  const up = value >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={`inline-flex items-center gap-1 font-semibold ${up ? "text-[#2f6b4f]" : "text-rose-dark"}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {up ? "+" : ""}
      {value.toLocaleString("id-ID")}%
    </span>
  );
}

function ModelBadge({ model, fullLabel }: { model: string; fullLabel: string }) {
  const short = MODEL_SHORT[model] ?? model;
  return (
    <span
      className="inline-flex whitespace-nowrap rounded-md border border-line bg-cream/70 px-2 py-0.5 text-[11px] font-semibold text-ink-soft"
      title={fullLabel}
    >
      {short}
    </span>
  );
}

/** Grafik garis sederhana: 30 hari terakhir (penuh) + ramalan 7 hari (putus-putus). */
function DemandChart({
  history,
  forecast,
  low,
  high,
}: {
  history: DayPoint[];
  forecast: DayPoint[];
  low: DayPoint[];
  high: DayPoint[];
}) {
  const shown = useMemo(() => history.slice(-30), [history]);
  if (shown.length === 0) return null;

  const points = [...shown, ...forecast, ...high];
  const max = Math.max(1, ...points.map((point) => point.units));
  const width = 720;
  const height = 210;
  const left = 10;
  const right = width - 10;
  const top = 18;
  const baseline = height - 26;
  const step = points.length > 1 ? (right - left) / (points.length - 1) : 0;
  const x = (index: number) => left + index * step;
  const y = (value: number) => baseline - (value / max) * (baseline - top);

  const historyLine = shown
    .map((point, index) => `${x(index).toFixed(1)},${y(point.units).toFixed(1)}`)
    .join(" ");
  const bridge = [shown[shown.length - 1], ...forecast];
  const forecastLine = bridge
    .map((point, index) => `${x(shown.length - 1 + index).toFixed(1)},${y(point.units).toFixed(1)}`)
    .join(" ");
  const dividerX = x(shown.length - 1);
  const bandPoints =
    forecast.length > 0 && low.length === forecast.length && high.length === forecast.length
      ? [
          ...low.map((point, index) => `${x(shown.length + index).toFixed(1)},${y(point.units).toFixed(1)}`),
          ...high
            .map((point, index) => `${x(shown.length + index).toFixed(1)},${y(point.units).toFixed(1)}`)
            .reverse(),
        ].join(" ")
      : "";

  return (
    <div>
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-ink-soft">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-5 rounded bg-rose" aria-hidden="true" />
          30 hari terakhir
        </span>
        {forecast.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-0.5 w-5 rounded border-t-2 border-dashed border-persimmon"
              aria-hidden="true"
            />
            Ramalan {forecast.length} hari
          </span>
        )}
        {bandPoints !== "" && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded bg-persimmon/15" aria-hidden="true" />
            Pita perkiraan
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="mt-2 w-full"
        role="img"
        aria-label="Grafik permintaan 30 hari terakhir dan ramalan 7 hari ke depan"
      >
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <line
            key={ratio}
            x1={left}
            x2={right}
            y1={y(max * ratio)}
            y2={y(max * ratio)}
            stroke="var(--color-line)"
            strokeWidth="1"
          />
        ))}

        {bandPoints !== "" && (
          <polygon points={bandPoints} fill="var(--color-persimmon)" fillOpacity="0.13" />
        )}

        <line
          x1={dividerX}
          x2={dividerX}
          y1={top}
          y2={baseline}
          stroke="var(--color-line)"
          strokeDasharray="3 4"
          strokeWidth="1"
        />

        <polyline
          points={historyLine}
          fill="none"
          stroke="var(--color-rose)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {forecast.length > 0 && (
          <polyline
            points={forecastLine}
            fill="none"
            stroke="var(--color-persimmon)"
            strokeWidth="2.5"
            strokeDasharray="6 5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {forecast.map((point, index) => (
          <circle
            key={point.day}
            cx={x(shown.length + index)}
            cy={y(point.units)}
            r="2.8"
            fill="var(--color-persimmon)"
          >
            <title>{`${dayLabel(point.day)}: ${number(point.units)} unit`}</title>
          </circle>
        ))}

        <text x={left} y={height - 6} fontSize="10" fill="var(--color-ink-soft)">
          {dayLabel(shown[0].day)}
        </text>
        <text
          x={dividerX}
          y={height - 6}
          fontSize="10"
          fill="var(--color-ink-soft)"
          textAnchor="middle"
        >
          hari ini
        </text>
        <text
          x={right}
          y={height - 6}
          fontSize="10"
          fill="var(--color-ink-soft)"
          textAnchor="end"
        >
          {forecast.length > 0 ? dayLabel(forecast[forecast.length - 1].day) : ""}
        </text>
      </svg>
    </div>
  );
}

export default function AdminForecastPage() {
  const [mode, setMode] = useState<Mode>("simulation");
  const [data, setData] = useState<ForecastData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [leadTime, setLeadTime] = useState(3);
  const [serviceLevel, setServiceLevel] = useState(0.9);

  useEffect(() => {
    let active = true;

    const query = new URLSearchParams({
      mode,
      lead: String(leadTime),
      service: String(serviceLevel),
    });

    fetch(`/api/admin/demand-forecast?${query.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as Partial<ForecastData> & { error?: string };
        if (res.status === 401 || res.status === 403) {
          if (active) setForbidden(true);
          return null;
        }
        if (!res.ok) throw new Error(body.error ?? "Gagal memuat perkiraan permintaan.");
        return body as ForecastData;
      })
      .then((body) => {
        if (body && active) setData(body);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : "Gagal memuat perkiraan permintaan.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, leadTime, serviceLevel, reloadKey]);

  function selectMode(next: Mode) {
    if (next === mode) return;
    setLoading(true);
    setError(null);
    setForbidden(false);
    setData(null);
    setMode(next);
  }

  function reload() {
    setLoading(true);
    setError(null);
    setForbidden(false);
    setReloadKey((key) => key + 1);
  }

  if (forbidden) {
    return (
      <div className="mx-auto max-w-md py-14">
        <Alert type="warning">
          Halaman ini hanya untuk admin.{" "}
          <Link href="/login" className="font-semibold underline">
            Masuk sebagai admin
          </Link>{" "}
          atau kembali ke{" "}
          <Link href="/" className="font-semibold underline">
            situs
          </Link>
          .
        </Alert>
      </div>
    );
  }

  const stats = data
    ? [
        {
          label: `Permintaan ${data.history_days} hari`,
          value: number(data.coverage.total_units),
          note: `${data.coverage.days_with_data} hari berisi data`,
          icon: Boxes,
          tone: "bg-pink-soft text-rose-dark",
        },
        {
          label: "Rata-rata per hari",
          value: data.daily_average.toLocaleString("id-ID"),
          note: "unit per hari",
          icon: CalendarDays,
          tone: "bg-lavender-soft text-[#5b4a86]",
        },
        {
          label: `Ramalan ${data.forecast_days} hari`,
          value: data.coverage.sufficient ? number(data.forecast_total) : "–",
          note:
            data.coverage.sufficient && data.interval
              ? `± ${number(data.interval.total_band)} unit`
              : data.coverage.sufficient
                ? "unit ke depan"
                : "butuh data ≥14 hari",
          icon: TrendingUp,
          tone: "bg-[#fdf2e2] text-[#8a5a1c]",
        },
        {
          label: "Akurasi backtest",
          value:
            data.accuracy === null || !data.coverage.sufficient
              ? "–"
              : `${data.accuracy.toLocaleString("id-ID")}%`,
          note:
            data.accuracy === null || !data.coverage.sufficient
              ? "data belum cukup"
              : `${data.backtest_days} hari uji · ${data.models.length} model`,
          icon: Target,
          tone: "bg-[#e8f4ee] text-[#2f6b4f]",
        },
      ]
    : [];

  const sufficient = data?.coverage.sufficient ?? false;
  const exportUrl = `/api/admin/demand-forecast/export?mode=${mode}&lead=${leadTime}&service=${serviceLevel}`;
  const productRows = data
    ? sufficient
      ? data.products
      : [...data.products].sort((a, b) => b.history_total - a.history_total)
    : [];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="eyebrow">Perkiraan</span>
          <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">
            Prediksi permintaan produk
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            Ramalan {data?.forecast_days ?? 7} hari ke depan dari {data?.history_days ?? 90} hari data.
          </p>
        </div>
        <button type="button" onClick={reload} className="btn btn-outline btn-sm">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Muat ulang
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Pilih sumber data">
        {MODES.map((item) => {
          const active = mode === item.value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => selectMode(item.value)}
              aria-pressed={active}
              className={`rounded-xl border px-4 py-2 text-left transition ${
                active
                  ? "border-rose bg-pink-soft text-rose-dark"
                  : "border-line bg-card text-ink hover:border-rose/40"
              }`}
            >
              <span className="block text-sm font-semibold">{item.label}</span>
              <span className="block text-[11px] text-ink-soft">{item.hint}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {mode === "simulation" ? (
          <Alert type="warning">
            <strong>DATA SIMULASI.</strong> Angka di halaman ini adalah data contoh 90 hari yang
            dibuat dengan rumus tetap, <strong>bukan penjualan nyata</strong>. Porsi tiap produk
            mengikuti berapa kali produk itu muncul di hasil kuesioner, agar contohnya dekat dengan
            aktivitas sistem. Dipakai untuk menunjukkan cara kerja model ramalan.
          </Alert>
        ) : (
          <Alert type="info">
            Mode ini menghitung <strong>berapa kali tiap produk muncul di hasil kuesioner</strong>{" "}
            per hari. Itu tanda minat, <strong>bukan jumlah penjualan</strong> — sistem ini tidak
            punya data transaksi.
          </Alert>
        )}
      </div>

      {loading ? (
        <div className="mt-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="card p-5">
                <div className="skeleton h-4 w-24" />
                <div className="skeleton mt-3 h-8 w-16" />
              </div>
            ))}
          </div>
          <div className="card mt-4 p-5">
            <div className="skeleton h-48 w-full" />
          </div>
        </div>
      ) : error || !data ? (
        <div className="mx-auto mt-8 max-w-md">
          <Alert type="error">
            {error ?? "Perkiraan tidak dapat dimuat."}{" "}
            <button type="button" onClick={reload} className="font-semibold underline">
              Coba lagi
            </button>
          </Alert>
        </div>
      ) : data.coverage.days_with_data === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={<CalendarDays className="h-6 w-6" />}
            title="Belum ada data untuk diramalkan"
            description="Mode data sistem masih kosong. Isi kuesioner dulu, atau pilih mode data simulasi untuk melihat contoh ramalan."
          />
        </div>
      ) : (
        <>
          {!data.coverage.sufficient && (
            <div className="mt-4">
              <Alert type="warning">
                Data belum cukup untuk ramalan yang bisa dipercaya: hanya{" "}
                <strong>{data.coverage.days_with_data} hari</strong> berisi data (minimal 14 hari)
                dengan <strong>{number(data.coverage.total_units)} kejadian</strong> (minimal 50).
                Angka di bawah ditampilkan apa adanya, bukan untuk dijadikan keputusan.
              </Alert>
            </div>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {stats.map((stat) => {
              const Icon = stat.icon;
              return (
                <div key={stat.label} className="card p-5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      {stat.label}
                    </p>
                    <span
                      className={`flex h-9 w-9 items-center justify-center rounded-lg ${stat.tone}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-2 font-display text-3xl font-bold leading-none">{stat.value}</p>
                  <p className="mt-1.5 text-xs text-ink-soft">{stat.note}</p>
                </div>
              );
            })}
          </div>

          <section className="card mt-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-bold">
                  {sufficient ? "Grafik permintaan" : "Aktivitas tercatat"}
                </h2>
                <p className="text-xs text-ink-soft">
                  {sufficient
                    ? `Total semua produk per hari, ${data.history_days} hari terakhir + ${data.forecast_days} hari ramalan`
                    : `Kejadian per hari pada ${data.coverage.days_with_data} hari yang berisi data — ramalan disembunyikan karena data belum cukup`}
                </p>
              </div>
              <span className="chip chip-rose">{data.label}</span>
            </div>
            <DemandChart
              history={data.series}
              forecast={sufficient ? data.forecast : []}
              low={sufficient ? data.forecast_low : []}
              high={sufficient ? data.forecast_high : []}
            />
          </section>

          <section className="card mt-4 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 p-5 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold">
                  {sufficient ? "Ramalan per produk" : "Aktivitas per produk"}
                </h2>
                <p className="text-xs text-ink-soft">
                  {sufficient
                    ? `Diurutkan dari ramalan terbesar · galat dari backtest ${data.backtest_days} hari`
                    : "Diurutkan dari jumlah kejadian · kolom ramalan disembunyikan karena data belum cukup"}
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-y border-line bg-cream/60 text-left text-xs uppercase tracking-wide text-ink-soft">
                    <th className="px-5 py-2.5 font-semibold">Produk</th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      {data.history_days} hari
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">Rata-rata</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Tren 14 hari</th>
                    {sufficient && (
                      <>
                        <th className="px-3 py-2.5 text-left font-semibold">Model</th>
                        <th className="px-3 py-2.5 text-right font-semibold">
                          Ramalan {data.forecast_days} hari
                        </th>
                        <th className="px-5 py-2.5 text-right font-semibold">Galat</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {productRows.slice(0, 10).map((row) => (
                    <tr key={row.product_id} className="hover:bg-cream/40">
                      <td className="max-w-[230px] px-5 py-3">
                        <p className="truncate font-medium" title={row.name}>
                          {row.name}
                        </p>
                        <p className="text-xs text-ink-soft">{categoryLabel(row.category)}</p>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {number(row.history_total)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        {row.daily_average.toLocaleString("id-ID")}
                      </td>
                      <td className="px-3 py-3 text-right">
                        <TrendBadge value={row.trend_percent} />
                      </td>
                      {sufficient && (
                        <>
                          <td className="px-3 py-3">
                            <ModelBadge model={row.model} fullLabel={row.model_label} />
                          </td>
                          <td className="px-3 py-3 text-right font-semibold tabular-nums">
                            {number(row.forecast_total)}
                          </td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            {row.mape === null ? (
                              <span className="text-ink-soft">–</span>
                            ) : (
                              `${row.mape.toLocaleString("id-ID")}%`
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {sufficient && data.stock && (
            <section className="card mt-4 overflow-hidden">
              <div className="flex flex-wrap items-start justify-between gap-3 p-5 pb-3">
                <div>
                  <h2 className="font-display text-lg font-bold">Saran stok</h2>
                  <p className="text-xs text-ink-soft">
                    Kebutuhan {data.stock.horizon_days} hari + cadangan galat ramalan. Bukan pesanan
                    otomatis.
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                    Lead time
                    <select
                      value={leadTime}
                      onChange={(event) => setLeadTime(Number(event.target.value))}
                      className="field-input mt-1 block w-24 py-1.5 text-sm"
                    >
                      {LEAD_TIME_CHOICES.map((day) => (
                        <option key={day} value={day}>
                          {day} hari
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                    Service level
                    <select
                      value={serviceLevel}
                      onChange={(event) => setServiceLevel(Number(event.target.value))}
                      className="field-input mt-1 block w-24 py-1.5 text-sm"
                    >
                      {SERVICE_CHOICES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <a href={exportUrl} className="btn btn-outline btn-sm" download>
                    Unduh CSV
                  </a>
                </div>
              </div>

              <div className="grid gap-3 border-y border-line bg-cream/50 px-5 py-3 text-sm sm:grid-cols-3">
                <p>
                  <span className="block text-[11px] uppercase tracking-wide text-ink-soft">
                    Siapkan stok semua produk
                  </span>
                  <span className="font-display text-xl font-bold">
                    {number(data.stock.totals.stock_target)} unit
                  </span>
                </p>
                <p>
                  <span className="block text-[11px] uppercase tracking-wide text-ink-soft">
                    Total safety stock
                  </span>
                  <span className="font-display text-xl font-bold">
                    {number(data.stock.totals.safety_stock)} unit
                  </span>
                </p>
                <p>
                  <span className="block text-[11px] uppercase tracking-wide text-ink-soft">
                    Titik pesan ulang gabungan
                  </span>
                  <span className="font-display text-xl font-bold">
                    {number(data.stock.totals.reorder_point)} unit
                  </span>
                </p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-sm">
                  <thead>
                    <tr className="border-b border-line bg-cream/60 text-left text-xs uppercase tracking-wide text-ink-soft">
                      <th className="px-5 py-2.5 font-semibold">Produk</th>
                      <th className="px-3 py-2.5 text-right font-semibold">
                        Ramalan {data.stock.horizon_days} hari
                      </th>
                      <th className="px-3 py-2.5 text-right font-semibold">Safety stock</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Titik pesan ulang</th>
                      <th className="px-5 py-2.5 text-right font-semibold">Siapkan stok</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.stock.rows.slice(0, 10).map((row) => (
                      <tr key={row.product_id} className="hover:bg-cream/40">
                        <td className="max-w-[230px] px-5 py-3">
                          <p className="line-clamp-2 font-medium leading-snug" title={row.name}>
                            {row.name}
                          </p>
                          <p className="text-xs text-ink-soft">
                            {categoryLabel(row.category)} · {row.daily_average.toLocaleString("id-ID")}{" "}
                            unit/hari
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {number(row.forecast_total)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {number(row.safety_stock)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {number(row.reorder_point)}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums">
                          {number(row.stock_target)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="px-5 py-3 text-xs leading-relaxed text-ink-soft">
                Asumsi yang dipakai: lead time <strong>{data.stock.lead_time_days} hari</strong>,
                service level <strong>{Math.round(data.stock.service_level * 100)}%</strong> (z ={" "}
                {data.stock.z.toLocaleString("id-ID")}). Safety stock = z × simpangan baku galat × √lead
                time; titik pesan ulang = rata-rata harian × lead time + safety stock. Stok fisik yang
                ada belum tercatat, jadi angka belum dikurangi isi gudang. Mengubah asumsi di atas
                menghitung ulang tabel dan CSV.
              </p>
            </section>
          )}

          <section className="card mt-4 p-5">
            <div className="flex items-start gap-2">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" aria-hidden="true" />
              <div className="w-full text-sm leading-relaxed text-ink-soft">
                <p className="font-semibold text-ink">Cara kerja &amp; perbandingan model</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                  <li>
                    Setiap produk dihitung per hari, termasuk hari yang nol, menjadi deret{" "}
                    {data.history_days} hari.
                  </li>
                  <li>
                    Lima model diuji pada <strong>{data.backtest_days} hari-produk uji</strong> yang
                    sama. Tiap hari uji hanya memakai data sebelum hari itu, jadi tidak ada data
                    masa depan yang bocor.
                  </li>
                  <li>
                    Model dengan galat terkecil (MAPE) dipilih otomatis untuk tiap produk. Kolom{" "}
                    <strong>Galat</strong> di tabel produk adalah MAPE model terpilih produk tersebut.
                  </li>
                  <li>
                    Pita ramalan dihitung dari sebaran galat backtest (1,65 × simpangan baku). Itu
                    perkiraan kasar, bukan jaminan statistik.
                  </li>
                </ol>

                {sufficient && data.models.length > 0 && (
                  <div className="mt-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                      Perbandingan lima model
                    </p>
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full min-w-[560px] text-sm">
                        <thead>
                          <tr className="border-y border-line bg-cream/60 text-left text-xs uppercase tracking-wide text-ink-soft">
                            <th className="px-3 py-2 font-semibold">Model</th>
                            <th className="px-3 py-2 text-right font-semibold">MAPE</th>
                            <th className="px-3 py-2 text-right font-semibold">MAE</th>
                            <th className="px-3 py-2 text-right font-semibold">RMSE</th>
                            <th className="px-3 py-2 text-right font-semibold">Bias</th>
                            <th className="px-3 py-2 text-right font-semibold">Produk memilih</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {data.models.map((model) => (
                            <tr key={model.key}>
                              <td className="px-3 py-2">
                                <span className="font-medium text-ink">
                                  {MODEL_SHORT[model.key] ?? model.label}
                                </span>
                                <span className="block text-[11px] text-ink-soft">{model.label}</span>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {model.mape === null
                                  ? "–"
                                  : `${model.mape.toLocaleString("id-ID")}%`}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {model.mae === null ? "–" : model.mae.toLocaleString("id-ID")}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {model.rmse === null ? "–" : model.rmse.toLocaleString("id-ID")}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {model.bias === null ? "–" : model.bias.toLocaleString("id-ID")}
                              </td>
                              <td className="px-3 py-2 text-right font-semibold tabular-nums">
                                {model.chosen_products}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="mt-2 text-xs text-ink-soft">
                      Semua model memakai {data.models[0]?.evaluated_days ?? 0} hari-produk uji yang
                      sama. Angka agregat bisa berbeda dari tabel per produk karena tiap produk
                      memakai model yang paling cocok untuknya.
                    </p>
                  </div>
                )}

                <p className="mt-2">
                  Ramalan ini alat bantu prototipe, bukan jaminan. Mode data sistem memakai tanda
                  minat dari kuesioner, sehingga angkanya kecil dan belum layak untuk keputusan stok.
                </p>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
