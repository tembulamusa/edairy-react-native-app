import fetchCommonData from "../components/utils/fetchCommonData";
import { getMembers, initDatabase } from "./offlineDatabase";
import { getMemberDisplayName, getMemberNumber } from "../utils/referenceDataFetch";
import { checkConnectivity } from "./connectivity";

export type CashoutMemberSelection = {
    id: number;
    member_id: number;
    uuid: string | null;
    first_name: string;
    last_name: string;
    primary_phone: string;
    wallet_balance: number;
    next_level: string | null;
    member_type: string;
};

function ensureRecordArray(value: unknown): any[] {
    return Array.isArray(value) ? value : [];
}

export function hasCashoutReferenceData(members: any[]): boolean {
    return members.length > 0;
}

export async function loadCashoutMembersFromSQLite(): Promise<any[]> {
    await initDatabase();
    const members = await getMembers();
    return members || [];
}

export function mapStoredMemberToCashoutSelection(member: any): CashoutMemberSelection {
    return {
        id: Number(member.id),
        member_id: Number(member.id),
        uuid: member?.uuid ?? null,
        first_name: member?.first_name ?? "",
        last_name: member?.last_name ?? "",
        primary_phone: member?.primary_phone ?? member?.phone ?? "",
        wallet_balance: 0,
        next_level: null,
        member_type: "member",
    };
}

export function normalizeCashoutMemberRecord(
    item: any,
    fallbackMember?: any
): CashoutMemberSelection {
    const memberId = Number(
        item?.customer_id ?? item?.member_id ?? fallbackMember?.id ?? item?.id
    );

    return {
        id: memberId,
        member_id: memberId,
        uuid: item?.uuid ?? fallbackMember?.uuid ?? null,
        first_name:
            item?.customer?.first_name ??
            item?.first_name ??
            fallbackMember?.first_name ??
            "",
        last_name:
            item?.customer?.last_name ??
            item?.last_name ??
            fallbackMember?.last_name ??
            "",
        primary_phone:
            item?.customer?.primary_phone ??
            item?.primary_phone ??
            fallbackMember?.primary_phone ??
            fallbackMember?.phone ??
            "",
        wallet_balance: item?.wallet_balance ?? 0,
        next_level: item?.next_level ?? null,
        member_type: item?.customer_type ?? "member",
    };
}

export function getCashoutMemberLabel(member: CashoutMemberSelection | any): string {
    const name =
        getMemberDisplayName(member) ||
        `${member?.first_name ?? ""} ${member?.last_name ?? ""}`.trim();
    const memberNo = getMemberNumber(member);
    const phone = String(member?.primary_phone ?? "").trim();

    if (memberNo) {
        return `${name} (${memberNo})`;
    }

    if (phone) {
        return `${name} (${phone})`;
    }

    return name || `Member #${member?.id ?? ""}`;
}

export async function fetchCashoutMemberDetails(
    memberId: number,
    fallbackMember?: any
): Promise<CashoutMemberSelection | null> {
    const online = await checkConnectivity();
    if (!online) {
        return fallbackMember
            ? mapStoredMemberToCashoutSelection(fallbackMember)
            : null;
    }

    const data = await fetchCommonData({
        name: "cashout-members",
        direct: true,
        cachable: false,
        logContext: "Cashouts",
        params: { member_id: memberId },
    });

    if (data && typeof data === "object" && "error" in data) {
        return fallbackMember
            ? mapStoredMemberToCashoutSelection(fallbackMember)
            : null;
    }

    const records = ensureRecordArray(data);
    if (records.length === 0) {
        return fallbackMember
            ? mapStoredMemberToCashoutSelection(fallbackMember)
            : null;
    }

    return normalizeCashoutMemberRecord(records[0], fallbackMember);
}
