import type { MemberKilosRecordedEntry } from "./memberKilosJournalPayload";

export type MilkPricingModel = "QBP" | "FLAT" | "MIXED";

export function isQbpPricingMode(mode?: string | null): boolean {
    return String(mode ?? "").toUpperCase() === "QBP";
}

export function formatPricingModelShort(mode?: string | null): string {
    return isQbpPricingMode(mode) ? "QBP" : "Flat rate";
}

export function formatPricingModelLong(mode?: string | null): string {
    return isQbpPricingMode(mode)
        ? "Quality-based pricing (QBP)"
        : "Flat rate pricing";
}

export function resolveGroupPricingModel(
    entries: Array<{
        qbp_pricing_mode?: string;
        line_gross_amount?: number | null;
        effective_rate_per_kg?: number | null;
    }>
): MilkPricingModel | null {
    const priced = entries.filter(
        (e) =>
            e.line_gross_amount != null &&
            Number.isFinite(e.line_gross_amount) &&
            e.effective_rate_per_kg != null &&
            Number.isFinite(e.effective_rate_per_kg)
    );
    if (!priced.length) {
        return null;
    }
    const qbp = priced.some((e) => isQbpPricingMode(e.qbp_pricing_mode));
    const flat = priced.some((e) => !isQbpPricingMode(e.qbp_pricing_mode));
    if (qbp && flat) {
        return "MIXED";
    }
    return qbp ? "QBP" : "FLAT";
}

export function formatTotalPayHeading(model: MilkPricingModel | null): string {
    if (model === "QBP") {
        return "TOTAL PAY (QBP)";
    }
    if (model === "FLAT") {
        return "TOTAL PAY (Flat rate)";
    }
    return "TOTAL PAY";
}

export function entryHasQuality(entry: Partial<MemberKilosRecordedEntry>): boolean {
    return (
        entry.fat_pct != null ||
        entry.snf_pct != null ||
        entry.temperature_c != null
    );
}

export function formatEntryQualityDetail(entry: Partial<MemberKilosRecordedEntry>): string {
    const parts: string[] = [];
    if (entry.fat_pct != null && Number.isFinite(entry.fat_pct)) {
        parts.push(`Fat ${entry.fat_pct.toFixed(2)}%`);
    }
    if (entry.snf_pct != null && Number.isFinite(entry.snf_pct)) {
        parts.push(`SNF ${entry.snf_pct.toFixed(2)}%`);
    }
    if (entry.temperature_c != null && Number.isFinite(entry.temperature_c)) {
        parts.push(`Temp ${entry.temperature_c.toFixed(1)}°C`);
    }
    if (entry.clr != null && Number.isFinite(entry.clr)) {
        parts.push(`CLR ${entry.clr.toFixed(2)}`);
    }
    return parts.join(" · ");
}

/** Actual line pay from the API for the entry's pricing model. */
export function formatEntryPaymentDetail(entry: {
    effective_rate_per_kg?: number | null;
    line_gross_amount?: number | null;
    qbp_pricing_mode?: string | null;
}): string | null {
    const rate = entry.effective_rate_per_kg;
    const amount = entry.line_gross_amount;
    if (rate == null || amount == null || !Number.isFinite(rate) || !Number.isFinite(amount)) {
        return null;
    }
    const model = formatPricingModelShort(entry.qbp_pricing_mode);
    return `KES ${amount.toFixed(2)} @ ${rate.toFixed(2)}/kg — ${model}`;
}