import { findRouteById as findRouteRecordById, getRouteDisplayName } from "./route";
import { getTransporterDisplayName } from "./transporter";
import type { MilkQualityReading } from "../types/qbp";

export type MemberKilosRecordedEntry = {
    member_id?: number | null;
    member_label?: string;
    can_id?: number | null;
    can_label?: string;
    scale_weight?: number;
    tare_weight?: number;
    net?: number;
    quantity?: number;
    effective_rate_per_kg?: number;
    line_gross_amount?: number;
    qbp_pricing_mode?: string;
} & MilkQualityReading;

export type MemberKilosJournalEntry = {
    member_id: number;
    batch_no: string;
    route_id: number;
    milk_delivery_shift_id: number;
    can_id: number | null;
    route_center_id?: number;
    journal_date: string;
    quantity: number;
    transporter_id: number;
    fat_pct?: number;
    snf_pct?: number;
    temperature_c?: number;
    clr?: number;
    protein_pct?: number;
    lactose_pct?: number;
    added_water_pct?: number;
    analyzer_reading_id?: number;
    quality_source?: string;
    qbp_pricing_mode?: string;
};

export type MemberKilosJournalBatch = {
    batch_no: string;
    entries: MemberKilosJournalEntry[];
};

export type MemberKilosJournalPayload = {
    journal: string;
    batch_no: string;
    journal_date: string;
    milk_delivery_shift_id: number;
    transporter_id: number;
    route_id: number;
    qbp_session_enabled?: boolean;
    batches: MemberKilosJournalBatch[];
};

export function formatJournalDate(date: Date = new Date()): string {
    return date.toISOString().split("T")[0];
}

function formatJournalDateCompact(journalDate: string): string {
    return journalDate.replace(/-/g, "");
}

/** e.g. T01 -> 001 for jrn-001-20260622 */
export function getTransporterJournalCode(transporter: any): string {
    const raw = String(transporter?.transporter_no ?? transporter?.id ?? "0");
    const digits = raw.replace(/\D/g, "");
    return (digits || "0").padStart(3, "0");
}

/** e.g. jrn-001-20260622 */
export function buildJournalCode(transporter: any, journalDate: string): string {
    return `jrn-${getTransporterJournalCode(transporter)}-${formatJournalDateCompact(journalDate)}`;
}

export function findTransporterById(
    transporters: any[] | undefined,
    transporterId: number | null | undefined
): any | null {
    if (transporterId == null || !Array.isArray(transporters)) {
        return null;
    }

    return (
        transporters.find((item) => Number(item?.id) === Number(transporterId)) ?? null
    );
}

export function findRouteById(
    routes: any[] | undefined,
    routeId: number | null | undefined
): any | null {
    return findRouteRecordById(routes, routeId);
}

export function resolveJournalCode(
    transporterId: number | null | undefined,
    transporters: any[] | undefined,
    transporter?: any | null,
    journalDate: string | Date = new Date()
): string {
    const resolved =
        transporter ?? findTransporterById(transporters, transporterId);
    if (!resolved) {
        return "";
    }

    const journal_date =
        typeof journalDate === "string" ? journalDate : formatJournalDate(journalDate);

    return buildJournalCode(resolved, journal_date);
}

export function resolveBatchNo(
    routeId: number | null | undefined,
    routes: any[] | undefined,
    route?: any | null,
    batchIndex = 1
): string {
    const resolved = route ?? findRouteById(routes, routeId);
    if (!resolved) {
        return "";
    }

    return buildBatchNo(resolved, batchIndex);
}

/** e.g. PAGE-001 from route code/name */
export function buildBatchNo(route: any, batchIndex = 1): string {
    const code = route?.code?.trim() || route?.route_code?.trim();
    if (code) {
        return `${code.toUpperCase()}-${String(batchIndex).padStart(3, "0")}`;
    }

    const routeName = getRouteDisplayName(route);
    const letters = routeName.replace(/[^a-zA-Z]/g, "").toUpperCase();
    const prefix = letters.slice(0, 4) || "BATCH";

    return `${prefix}-${String(batchIndex).padStart(3, "0")}`;
}

type BuildMemberKilosJournalPayloadInput = {
    memberId?: number | null;
    transporterId: number;
    routeId: number;
    routeCenterId?: number | null;
    milkDeliveryShiftId: number;
    entries: MemberKilosRecordedEntry[];
    transporter?: any;
    route?: any;
    journal?: string;
    batch_no?: string;
    journalDate?: Date;
    batchIndex?: number;
    qbpSessionEnabled?: boolean;
};

export function buildMemberKilosJournalPayload({
    memberId,
    transporterId,
    routeId,
    routeCenterId,
    milkDeliveryShiftId,
    entries,
    transporter,
    route,
    journal: journalOverride,
    batch_no: batchNoOverride,
    journalDate = new Date(),
    batchIndex = 1,
    qbpSessionEnabled,
}: BuildMemberKilosJournalPayloadInput): MemberKilosJournalPayload {
    const journal_date = formatJournalDate(journalDate);
    const journal = journalOverride ?? buildJournalCode(transporter, journal_date);
    const batch_no = batchNoOverride ?? buildBatchNo(route, batchIndex);

    const useQbp = qbpSessionEnabled === true;
    const apiEntries: MemberKilosJournalEntry[] = entries.map((entry) => ({
        member_id: Number(entry.member_id ?? memberId),
        batch_no,
        route_id: routeId,
        route_center_id: routeCenterId ?? undefined,
        milk_delivery_shift_id: milkDeliveryShiftId,
        can_id: entry.can_id ?? null,
        journal_date,
        quantity: Number(entry.net ?? entry.quantity ?? 0),
        transporter_id: transporterId,
        fat_pct: entry.fat_pct,
        snf_pct: entry.snf_pct,
        temperature_c: entry.temperature_c,
        clr: entry.clr,
        protein_pct: entry.protein_pct,
        lactose_pct: entry.lactose_pct,
        added_water_pct: entry.added_water_pct,
        analyzer_reading_id: entry.analyzer_reading_id,
        quality_source: entry.quality_source,
        qbp_pricing_mode: useQbp ? "QBP" : "FLAT",
    }));

    return {
        journal,
        batch_no,
        journal_date,
        milk_delivery_shift_id: milkDeliveryShiftId,
        transporter_id: transporterId,
        route_id: routeId,
        qbp_session_enabled: qbpSessionEnabled,
        batches: [
            {
                batch_no,
                entries: apiEntries,
            },
        ],
    };
}

export function describeJournalPayloadContext(transporter: any, route: any): string {
    return [
        `Transporter: ${getTransporterDisplayName(transporter)}`,
        `Route: ${getRouteDisplayName(route)}`,
    ].join("\n");
}
