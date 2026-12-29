import { ApiError, errorResponse, ok } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { sql } from "@/lib/db";
import { buildForecast, type DemandSeries, type DayPoint } from "@/lib/forecast";

export const dynamic = "force-dynamic";

const HISTORY_DAYS = 90;
const HORIZON = 7;

type Mode = "system" | "simulation";

type RawRow = {
  product_id: number;
  day: string;
  units: number;
};

type ProductRow = { id: number; name: string; category: string };

/** Daftar tanggal (YYYY-MM-DD) sepanjang `days` hari, berakhir hari ini. */
function calendar(days: number): string[] {
  const now = new Date();
  const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Array.from({ length: days }, (_, index) =>
    new Date(end - (days - 1 - index) * 86_400_000).toISOString().slice(0, 10),
  );
}

/**
 * GET /api/admin/demand-forecast?mode=system|simulation
 * - system     : jumlah kemunculan produk pada hasil kuesioner (bukan penjualan)
 * - simulation : 90 hari data simulasi dari tabel demand_simulation
 */
export async function GET(request: Request) {
  try {
    await requireAdmin();

    const url = new URL(request.url);
    const mode = (url.searchParams.get("mode") ?? "simulation") as Mode;
    if (mode !== "system" && mode !== "simulation") {
      throw new ApiError(422, "Mode harus 'system' atau 'simulation'.");
    }

    const days = calendar(HISTORY_DAYS);
    const startDay = days[0];

    const products = await sql<ProductRow[]>`
      SELECT id, name, category
      FROM products
      WHERE is_active = true
      ORDER BY id
    `;

    const rows =
      mode === "system"
        ? await sql<RawRow[]>`
            SELECT
              r.product_id,
              (a.created_at AT TIME ZONE 'UTC')::date::text AS day,
              COUNT(*)::int AS units
            FROM recommendations r
            JOIN assessments a ON a.id = r.assessment_id
            WHERE a.created_at >= ${startDay}::date
            GROUP BY r.product_id, (a.created_at AT TIME ZONE 'UTC')::date
          `
        : await sql<RawRow[]>`
            SELECT
              d.product_id,
              d.day::text AS day,
              d.units
            FROM demand_simulation d
            WHERE d.day >= ${startDay}::date
          `;

    // Produk aktif selalu muncul (walau nol) supaya tabel tidak menipu.
    const grouped = new Map<number, { name: string; category: string; values: Map<string, number> }>();
    for (const product of products) {
      grouped.set(product.id, { name: product.name, category: product.category, values: new Map() });
    }

    let totalUnits = 0;
    const activeDays = new Set<string>();
    for (const row of rows) {
      const entry = grouped.get(row.product_id);
      if (!entry) continue; // produk nonaktif: tidak ditampilkan
      entry.values.set(row.day, (entry.values.get(row.day) ?? 0) + row.units);
      if (row.units > 0) activeDays.add(row.day);
      totalUnits += row.units;
    }

    const series: DemandSeries[] = [...grouped.entries()].map(([productId, entry]) => {
      const points: DayPoint[] = days.map((day) => ({ day, units: entry.values.get(day) ?? 0 }));
      return {
        product_id: productId,
        name: entry.name,
        category: entry.category,
        points,
      };
    });

    const forecast = buildForecast(series, { horizon: HORIZON });
    const sufficient = activeDays.size >= 14 && totalUnits >= 50;

    return ok({
      mode,
      label: mode === "simulation" ? "DATA SIMULASI" : "DATA SISTEM",
      history_days: HISTORY_DAYS,
      forecast_days: HORIZON,
      coverage: {
        days: HISTORY_DAYS,
        days_with_data: activeDays.size,
        total_units: totalUnits,
        sufficient,
      },
      generated_at: days[days.length - 1],
      ...forecast,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
