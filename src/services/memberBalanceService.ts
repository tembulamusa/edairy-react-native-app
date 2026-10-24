import AsyncStorage from "@react-native-async-storage/async-storage";
import makeRequest from "../components/utils/makeRequest";
import fetchCommonData from "../components/utils/fetchCommonData";
import { fetchMemberCreditLimit } from "./cashoutService";

export type MemberBalanceField = "creditLimit" | "wallet" | "milk";

export type MemberBalances = {
    memberId: number;
    creditLimit: number | null;
    walletBalance: number | null;
    availableBalance: number | null;
    pendingMilkKg: number | null;
    updatedAt: string | null;
};

export type MemberBalancesFetchResult = {
    balances: MemberBalances;
    failed: MemberBalanceField[];
};

const CACHE_KEY_PREFIX = "member_balances:";

const FIELD_LABELS: Record<MemberBalanceField, string> = {
    creditLimit: "credit limit",
    wallet: "wallet balance",
    milk: "milk balance",
};

export function emptyMemberBalances(memberId: number): MemberBalances {
    return {
        memberId,
        creditLimit: null,
        walletBalance: null,
        availableBalance: null,
        pendingMilkKg: null,
        updatedAt: null,
    };
}

export function describeFailedBalanceFields(failed: MemberBalanceField[]): string {
    const labels = failed.map((field) => FIELD_LABELS[field]);
    return `Could not refresh ${labels.join(", ")}. Showing last known values.`;
}

export async function fetchMemberWalletBalance(memberId: number): Promise<{
    currentBalance: number;
    availableBalance: number;
} | null> {
    const [status, response] = await makeRequest({
        url: `wallet-details-balance?owner=member&&member_id=${memberId}`,
        method: "GET",
        suppressNetworkAlert: true,
    });

    if (![200, 201].includes(status)) {
        return null;
    }

    const currentBalance = Number(response?.data?.currentBalance ?? 0) || 0;
    const availableBalance =
        Number(response?.data?.availableBalance ?? response?.data?.currentBalance ?? 0) || 0;
    return { currentBalance, availableBalance };
}

/** Sum of the member's pending (unpaid) milk journal quantities, in KG. */
export async function fetchMemberPendingMilkKg(memberId: number): Promise<number> {
    // GET /api/milk-journal-entries?member_id=&status=pending (paged by fetchCommonData).
    const entries = await fetchCommonData({
        name: "milk-journal-entries",
        cachable: false,
        direct: true,
        strict: true,
        params: { member_id: memberId, status: "pending", limit: 500, page: 1 },
        logContext: "MemberBalances",
    });

    const records = Array.isArray(entries) ? entries : [];
    return records
        .filter((entry: any) => {
            // Guard in case the server ignores the filters.
            const status = String(entry?.status ?? "").trim().toLowerCase();
            return (
                Number(entry?.member_id) === Number(memberId) &&
                (status === "" || status === "pending")
            );
        })
        .reduce((sum: number, entry: any) => sum + (parseFloat(entry?.quantity ?? 0) || 0), 0);
}

export async function getCachedMemberBalances(memberId: number): Promise<MemberBalances | null> {
    try {
        const raw = await AsyncStorage.getItem(`${CACHE_KEY_PREFIX}${memberId}`);
        if (!raw) {
            return null;
        }
        const parsed = JSON.parse(raw);
        return { ...emptyMemberBalances(memberId), ...parsed, memberId };
    } catch (error) {
        console.warn("[MemberBalances] Failed to read cached balances:", error);
        return null;
    }
}

async function saveCachedMemberBalances(balances: MemberBalances): Promise<void> {
    try {
        await AsyncStorage.setItem(
            `${CACHE_KEY_PREFIX}${balances.memberId}`,
            JSON.stringify(balances)
        );
    } catch (error) {
        console.warn("[MemberBalances] Failed to cache balances:", error);
    }
}

/**
 * Fetch fresh balances from the server. Values that fail to load keep their
 * previous (cached) value and are reported in `failed`.
 */
export async function fetchMemberBalances(
    memberId: number,
    fields: MemberBalanceField[],
    previous?: MemberBalances | null
): Promise<MemberBalancesFetchResult> {
    // Only values already fetched live for this member on screen are kept on a failed field;
    // the on-device cache is never used to fill a live refresh.
    const base: MemberBalances =
        previous && previous.memberId === memberId
            ? { ...previous, memberId }
            : emptyMemberBalances(memberId);

    const [creditResult, walletResult, milkResult] = await Promise.allSettled([
        fields.includes("creditLimit") ? fetchMemberCreditLimit(memberId) : Promise.resolve(null),
        fields.includes("wallet") ? fetchMemberWalletBalance(memberId) : Promise.resolve(null),
        fields.includes("milk") ? fetchMemberPendingMilkKg(memberId) : Promise.resolve(null),
    ]);

    const next: MemberBalances = { ...base };
    const failed: MemberBalanceField[] = [];

    if (fields.includes("creditLimit")) {
        if (creditResult.status === "fulfilled" && creditResult.value !== null) {
            next.creditLimit = creditResult.value;
        } else {
            failed.push("creditLimit");
        }
    }

    if (fields.includes("wallet")) {
        if (walletResult.status === "fulfilled" && walletResult.value) {
            next.walletBalance = walletResult.value.currentBalance;
            next.availableBalance = walletResult.value.availableBalance;
        } else {
            failed.push("wallet");
        }
    }

    if (fields.includes("milk")) {
        if (milkResult.status === "fulfilled" && milkResult.value !== null) {
            next.pendingMilkKg = milkResult.value;
        } else {
            failed.push("milk");
        }
    }

    if (failed.length < fields.length) {
        next.updatedAt = new Date().toISOString();
        await saveCachedMemberBalances(next);
    }

    return { balances: next, failed };
}
