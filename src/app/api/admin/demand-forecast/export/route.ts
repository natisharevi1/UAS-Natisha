import { ApiError, errorResponse } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { loadDemandSource, FORECAST_HORIZON, type DemandMode } from "@/lib/demand-source";
import { buildForecast } from "@/lib/forecast";
import { buildStockCsv, buildStockPlan, parseStockOptions } from "@/lib/stock";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/demand-forecast/export?mode=system|simulation&lead=3&service=0.9
 * Mengunduh saran stok sebagai CSV (pemisah titik koma, desimal koma).
 * Ditolak bila data belum cukup — tidak ada angka karangan di berkas.
 */
export async function GET(request: Request) {
  try {
    await requireAdmin();

    const url = new URL(request.url);
    const mode = (url.searchParams.get("mode") ?? "simulation") as DemandMode;
    if (mode !== "system" && mode !== "simulation") {
      throw new ApiError(422, "Mode harus 'system' atau 'simulation'.");
    }

    const parsed = parseStockOptions(url.searchParams.get("lead"), url.searchParams.get("service"));
    if (!parsed.ok) throw new ApiError(422, parsed.error);

    const source = await loadDemandSource(mode);
    if (!source.coverage.sufficient) {
      throw new ApiError(
        409,
        `Data belum cukup untuk saran stok: ${source.coverage.days_with_data} hari berisi data ` +
          `(minimal 14) dan ${source.coverage.total_units} kejadian (minimal 50).`,
      );
    }

    const forecast = buildForecast(source.series, { horizon: FORECAST_HORIZON });
    const plan = buildStockPlan(forecast.products, {
      ...parsed.options,
      horizonDays: FORECAST_HORIZON,
    });
    const csv = buildStockCsv(plan, {
      label: source.label,
      generatedAt: source.generated_at,
    });

    return new Response(csv, {
      status: 200,
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="saran-stok-${
          mode === "simulation" ? "simulasi" : "sistem"
        }.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
