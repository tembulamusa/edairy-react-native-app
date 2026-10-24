import fetchCommonData from "../components/utils/fetchCommonData";
import { saveMembers } from "../services/offlineDatabase";
import { checkConnectivity } from "../services/offlineSync";
import { sortDropdownItemsByLabel } from "./dropdownItems";

export const REFERENCE_DATA_FETCH_LIMIT = 300;

export const referenceDataLimitParams = () => ({
    limit: REFERENCE_DATA_FETCH_LIMIT,
});

export function getMemberNumber(member: any): string {
    return String(
        member?.member_no || member?.membership_no || member?.membershipNo || ""
    ).trim();
}

export function getMemberDisplayName(member: any): string {
    if (!member) {
        return "";
    }

    const name = `${member.first_name ?? ""} ${member.last_name ?? ""}`.trim();
    return name || member.name || member.full_name || "";
}

export function formatMemberDropdownLabel(name: string, memberNo?: string): string {
    const trimmedName = name.trim();
    const trimmedNo = String(memberNo ?? "").trim();

    if (trimmedName && trimmedNo) {
        return `${trimmedName} - ${trimmedNo}`;
    }

    return trimmedName || trimmedNo;
}

export function toMemberDropdownItems(members: any[]) {
    return sortDropdownItemsByLabel(
        (members || []).map((m: any) => {
            const memberNo = getMemberNumber(m);
            const name = getMemberDisplayName(m);
            return {
                label: formatMemberDropdownLabel(name, memberNo),
                value: m.id,
            };
        })
    );
}

export function sortMemberDropdownItemsByNumber(
    items: { label: string; value: number }[],
    members: any[]
): { label: string; value: number }[] {
    const memberById = new Map<number, any>(
        (members || []).map((member) => [member.id, member])
    );

    return [...items].sort((a, b) => {
        const memberNoA = getMemberNumber(memberById.get(a.value)).toLowerCase();
        const memberNoB = getMemberNumber(memberById.get(b.value)).toLowerCase();

        if (memberNoA && memberNoB) {
            return memberNoA.localeCompare(memberNoB, undefined, {
                numeric: true,
                sensitivity: "base",
            });
        }

        if (memberNoA && !memberNoB) {
            return -1;
        }

        if (!memberNoA && memberNoB) {
            return 1;
        }

        return a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
    });
}

export function getCustomerRecordName(customer: any): string {
    const person = customer?.customer ?? customer;
    const fullName = String(
        customer?.full_names ?? person?.full_names ?? ""
    ).trim();

    if (fullName) {
        return fullName;
    }

    const name = `${person?.first_name ?? ""} ${person?.last_name ?? ""}`.trim();
    const phone = String(person?.primary_phone ?? customer?.primary_phone ?? "").trim();

    if (name && phone) {
        return `${name} (${phone})`;
    }

    return name || phone || `Customer ${customer?.id ?? ""}`;
}

export function toCustomerDropdownItems(customers: any[]) {
    return sortDropdownItemsByLabel(
        (customers || []).map((customer) => ({
            label: getCustomerRecordName(customer),
            value: customer.id,
        }))
    );
}

export const CUSTOMER_FILTER_ALL = "all";

export type CustomerFilterValue = typeof CUSTOMER_FILTER_ALL | number;

/** Customer filter dropdown with an "All" option (no customer_id filter). */
export function toCustomerFilterDropdownItems(customers: any[]) {
    return [{ label: "All", value: CUSTOMER_FILTER_ALL }, ...toCustomerDropdownItems(customers)];
}

export function resolveCustomerFilterId(
    value: CustomerFilterValue | null | undefined
): number | null {
    if (value == null || value === CUSTOMER_FILTER_ALL) {
        return null;
    }

    const id = Number(value);
    return Number.isFinite(id) ? id : null;
}

export function filterMemberDropdownItems(
    items: { label: string; value: number }[],
    members: any[],
    searchText: string
) {
    const normalized = searchText.trim().toLowerCase();
    if (!normalized) {
        return items;
    }

    const filtered = items.filter((item) => {
        const member = members.find((m: any) => m.id === item.value);
        if (!member) {
            return item.label.toLowerCase().includes(normalized);
        }

        const memberNo = getMemberNumber(member).toLowerCase();
        const firstName = String(member.first_name ?? "").toLowerCase();
        const lastName = String(member.last_name ?? "").toLowerCase();
        const fullName = `${firstName} ${lastName}`.trim();

        return (
            item.label.toLowerCase().includes(normalized) ||
            memberNo.includes(normalized) ||
            firstName.includes(normalized) ||
            lastName.includes(normalized) ||
            fullName.includes(normalized)
        );
    });

    if (shouldSearchMemberByNumber(searchText)) {
        return sortMemberDropdownItemsByNumber(filtered, members);
    }

    return filtered;
}

/** Use member_no when the query looks like a number/code; otherwise search by name. */
export function shouldSearchMemberByNumber(searchText: string): boolean {
    const trimmed = searchText.trim();
    if (!trimmed || trimmed.includes(" ")) {
        return false;
    }

    if (/^\d+$/.test(trimmed)) {
        return true;
    }

    return /^[A-Za-z0-9-]+$/.test(trimmed) && /\d/.test(trimmed);
}

export function buildMemberSearchApiParams(searchText: string): Record<string, string | number> {
    const trimmed = searchText.trim();
    const params: Record<string, string | number> = {
        limit: REFERENCE_DATA_FETCH_LIMIT,
    };

    if (!trimmed) {
        return params;
    }

    if (shouldSearchMemberByNumber(trimmed)) {
        params.member_no = trimmed;
    } else {
        params.name = trimmed;
    }

    return params;
}

export function mergeRecordsById<T extends { id: number }>(
    existing: T[],
    incoming: T[]
): T[] {
    const byId = new Map<number, T>();
    for (const record of existing || []) {
        if (record?.id != null) {
            byId.set(record.id, record);
        }
    }
    for (const record of incoming || []) {
        if (record?.id != null) {
            byId.set(record.id, record);
        }
    }
    return Array.from(byId.values());
}

export async function searchMembersOnServer(
    searchText: string,
    logContext: string
): Promise<any[]> {
    const trimmed = searchText.trim();
    if (!trimmed) {
        return [];
    }

    const online = await checkConnectivity();
    if (!online) {
        return [];
    }

    const params = buildMemberSearchApiParams(trimmed);
    const members = await fetchCommonData({
        name: "members",
        cachable: false,
        direct: true,
        params,
        logContext,
    });

    if (!Array.isArray(members) || members.length === 0) {
        return [];
    }

    try {
        await saveMembers(members);
    } catch (error) {
        console.warn(`[${logContext}] Failed to cache searched members:`, error);
    }

    return members;
}


/* ---------- Cashouts: search by name, phone, member no / ID, or national ID number ---------- */

/** Phone digits in local form (2547.. / +2547.. → 07..) so either form matches. */
export function normalizePhoneDigits(value: unknown): string {
    const digits = String(value ?? "").replace(/\D/g, "");
    if (digits.startsWith("254") && digits.length > 9) {
        return `0${digits.slice(3)}`;
    }
    return digits;
}

export function getMemberPhone(member: any): string {
    return String(member?.primary_phone ?? member?.phone ?? "").trim();
}

export function getMemberIdNumber(member: any): string {
    return String(member?.id_no ?? member?.id_number ?? member?.national_id ?? "").trim();
}

/** "Name - M12 · 0712345678" */
export function toCashoutMemberDropdownItems(members: any[]) {
    return sortDropdownItemsByLabel(
        (members || []).map((m: any) => {
            const base = formatMemberDropdownLabel(getMemberDisplayName(m), getMemberNumber(m));
            const phone = getMemberPhone(m);
            return { label: phone ? `${base} · ${phone}` : base, value: m.id };
        })
    );
}

/** True when the member matches the query by name, member no, member ID, phone or ID number. */
export function memberMatchesExtendedSearch(member: any, searchText: string): boolean {
    const text = searchText.trim().toLowerCase();
    if (!text) {
        return true;
    }
    const name = getMemberDisplayName(member).toLowerCase();
    const first = String(member?.first_name ?? "").toLowerCase();
    const last = String(member?.last_name ?? "").toLowerCase();
    if (name.includes(text) || first.includes(text) || last.includes(text)) {
        return true;
    }
    if (getMemberNumber(member).toLowerCase().includes(text)) {
        return true;
    }
    if (String(member?.id ?? "") === text) {
        return true;
    }
    if (getMemberIdNumber(member).toLowerCase().includes(text)) {
        return true;
    }
    const queryDigits = normalizePhoneDigits(text);
    if (queryDigits.length >= 3 && /^[\d+\s-]+$/.test(text)) {
        const phone = normalizePhoneDigits(getMemberPhone(member));
        const phoneRaw = getMemberPhone(member).replace(/\D/g, "");
        if (phone.includes(queryDigits) || phoneRaw.includes(text.replace(/\D/g, ""))) {
            return true;
        }
    }
    return false;
}

export function filterCashoutMemberDropdownItems(
    items: { label: string; value: number }[],
    members: any[],
    searchText: string
) {
    if (!searchText.trim()) {
        return items;
    }
    const byId = new Map<number, any>((members || []).map((m) => [Number(m.id), m]));
    return items.filter((item) => {
        const member = byId.get(Number(item.value));
        return member
            ? memberMatchesExtendedSearch(member, searchText)
            : item.label.toLowerCase().includes(searchText.trim().toLowerCase());
    });
}

/** Server search across member no, phone and name / ID number (API: member_no, primary_phone, q). */
export async function searchCashoutMembersOnServer(searchText: string, logContext: string): Promise<any[]> {
    const trimmed = searchText.trim();
    if (!trimmed || !(await checkConnectivity())) {
        return [];
    }
    const looksNumeric = /^[\d+\s-]+$/.test(trimmed);
    const queries: Record<string, string | number>[] = [{ q: trimmed, limit: REFERENCE_DATA_FETCH_LIMIT }];
    if (!trimmed.includes(" ")) {
        queries.push({ member_no: trimmed, limit: REFERENCE_DATA_FETCH_LIMIT });
    }
    if (looksNumeric) {
        const local = normalizePhoneDigits(trimmed);
        queries.push({ primary_phone: local, limit: REFERENCE_DATA_FETCH_LIMIT });
        if (local.startsWith("0") && local.length > 1) {
            queries.push({ primary_phone: local.slice(1), limit: REFERENCE_DATA_FETCH_LIMIT });
        }
    }
    const results = await Promise.all(
        queries.map((params) =>
            fetchCommonData({ name: "members", cachable: false, direct: true, params, logContext }).catch(() => [])
        )
    );
    let merged: any[] = [];
    for (const r of results) {
        if (Array.isArray(r) && r.length > 0) {
            merged = mergeRecordsById(merged, r);
        }
    }
    if (merged.length > 0) {
        try {
            await saveMembers(merged);
        } catch (error) {
            console.warn(`[${logContext}] Failed to cache searched members:`, error);
        }
    }
    return merged;
}
