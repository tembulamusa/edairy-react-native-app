import makeRequest from "../components/utils/makeRequest";

/** Response of GET /api/milk-collection-overview?days=N (member milk collections, kg). */
export type MilkCollectionOverview = {
    period_days: number;
    start_date: string;
    end_date: string;
    total_quantity: number;
    daily_average: number;
    today_quantity: number;
    previous_total_quantity: number;
    /** null when the previous period had no collections. */
    change_percent: number | null;
    rejected_quantity: number;
    active_members: number;
    trend: { date: string; quantity: number }[];
    /** "all" (staff), "member" (own milk only) or "transporter" (own journals only). */
    scope: "all" | "member" | "transporter";
    scope_name: string;
};

export const MILK_OVERVIEW_PERIODS = [7, 14, 30] as const;
export type MilkOverviewPeriod = (typeof MILK_OVERVIEW_PERIODS)[number];

export async function fetchMilkCollectionOverview(
    days: MilkOverviewPeriod
): Promise<MilkCollectionOverview> {
    const [status, response] = await makeRequest({
        url: `milk-collection-overview?days=${days}`,
        method: "GET",
        suppressNetworkAlert: true,
    });

    if (status !== 200 || !response || !Array.isArray(response?.trend)) {
        const message =
            response?.Error ||
            response?.error ||
            response?.message ||
            `Could not load milk overview (HTTP ${status}).`;
        throw new Error(String(message));
    }

    const num = (v: unknown) => Number(v) || 0;
    return {
        period_days: num(response.period_days) || days,
        start_date: String(response.start_date ?? ""),
        end_date: String(response.end_date ?? ""),
        total_quantity: num(response.total_quantity),
        daily_average: num(response.daily_average),
        today_quantity: num(response.today_quantity),
        previous_total_quantity: num(response.previous_total_quantity),
        change_percent:
            response.change_percent === null || response.change_percent === undefined
                ? null
                : num(response.change_percent),
        rejected_quantity: num(response.rejected_quantity),
        active_members: num(response.active_members),
        scope: (["member", "transporter"].includes(response.scope) ? response.scope : "all") as MilkCollectionOverview["scope"],
        scope_name: String(response.scope_name ?? ""),
        trend: response.trend.map((p: any) => ({
            date: String(p?.date ?? ""),
            quantity: num(p?.quantity),
        })),
    };
}
