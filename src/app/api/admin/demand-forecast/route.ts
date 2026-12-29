import { ApiError, errorResponse, ok } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { loadDemandSource, FORECAST_HORIZON, type DemandMode } from "@/lib/demand-source";
import { buildForecast } from "@/lib/forecast";
import { buildStockPlan, parseStockOptions } from "@/lib/stock";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/demand-forecast?mode=system|simulation&lead=3&service=0.9
 * - system     : jumlah kemunculan produk pada hasil kuesioner (bukan penjualan)
 * - simulation : 90 hari data simulasi dari tabel demand_simulation
 * - lead       : asumsi lead time (1–14 hari) untuk saran stok
 * - service    : asumsi service level (0.8 / 0.9 / 0.95)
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
    const forecast = buildForecast(source.series, { horizon: FORECAST_HORIZON });
    const stock = source.coverage.sufficient
      ? buildStockPlan(forecast.products, {
          ...parsed.options,
          horizonDays: FORECAST_HORIZON,
        })
      : null;

    return ok({
      ...source,
      ...forecast,
      stock,
      stock_options: parsed.options,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
