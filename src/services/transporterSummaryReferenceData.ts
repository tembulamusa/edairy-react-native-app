import fetchCommonData from "../components/utils/fetchCommonData";
import { ROUTE_FILTER_ALL } from "../utils/route";
import { SHIFT_FILTER_ALL } from "../utils/dropdownItems";
import {
    getRoutes,
    getShifts,
    getTransporters,
    initDatabase,
} from "./offlineDatabase";

export type TransporterSummaryReferenceData = {
    transporters: any[];
    routes: any[];
    shifts: any[];
};

function ensureRecordArray(value: unknown): any[] {
    return Array.isArray(value) ? value : [];
}

export function hasTransporterSummaryReferenceData(
    data: TransporterSummaryReferenceData
): boolean {
    return data.transporters.length > 0;
}

/** Read transporters, routes, and shifts from SQLite (core offline data). */
export async function loadTransporterSummaryReferenceDataFromSQLite(): Promise<TransporterSummaryReferenceData> {
    await initDatabase();

    const [transporters, routes, shifts] = await Promise.all([
        getTransporters(),
        getRoutes(),
        getShifts(),
    ]);

    return {
        transporters: transporters || [],
        routes: routes || [],
        shifts: shifts || [],
    };
}

export function buildTransporterShiftSummaryParams(
    fromDate: Date,
    toDate: Date,
    transporterId: number | null,
    shiftId: string | number | null | undefined,
    routeId: string | number | null | undefined
): Record<string, string | number> {
    const params: Record<string, string | number> = {
        from: fromDate.toISOString().split("T")[0],
        to: toDate.toISOString().split("T")[0],
    };

    if (transporterId != null) {
        params.transporter_id = transporterId;
    }

    if (shiftId != null && shiftId !== SHIFT_FILTER_ALL) {
        params.milk_delivery_shift_id = shiftId;
    }

    if (routeId != null && routeId !== ROUTE_FILTER_ALL) {
        params.route_id = routeId;
    }

    return params;
}

export async function fetchTransporterShiftSummary(
    params: Record<string, string | number>,
    logContext = "TransporterShiftSummary"
): Promise<any[]> {
    const data = await fetchCommonData({
        name: "transporter-shift-summary",
        cachable: false,
        direct: true,
        logContext,
        params,
    });

    if (data && typeof data === "object" && "error" in data) {
        throw new Error(
            typeof (data as { message?: unknown }).message === "string"
                ? (data as { message: string }).message
                : "Failed to load transporter shift summary"
        );
    }

    return ensureRecordArray(data);
}
