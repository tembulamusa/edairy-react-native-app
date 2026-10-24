import fetchCommonData from "../components/utils/fetchCommonData";
import { sortDropdownItemsByLabel } from "./dropdownItems";
import { getBankBranches, getBanks, saveBankBranches, saveBanks } from "../services/offlineDatabase";

export type BankRecord = {
    id: number;
    bank_name: string;
    bank_code?: string;
};

export function getBankName(bank: { bank_name?: string; name?: string } | null | undefined): string {
    if (!bank) {
        return "";
    }
    return String(bank.bank_name || bank.name || "").trim();
}

/** e.g. `Nyambene Arimi Sacco (01)` */
export function getBankDisplayName(bank: BankRecord | null | undefined): string {
    if (!bank) {
        return "";
    }

    const name = getBankName(bank);
    const code = bank.bank_code?.trim();

    if (name && code) {
        return `${name} (${code})`;
    }

    return name || `Bank ${bank.id}`;
}

export function toBankDropdownItems(banks: BankRecord[]) {
    return sortDropdownItemsByLabel(
        (banks || []).map((bank) => ({
            label: getBankDisplayName(bank),
            value: bank.id,
        }))
    );
}

function normalizeBanks(banks: any[]): BankRecord[] {
    return (Array.isArray(banks) ? banks : [])
        .filter((bank) => bank?.id != null && getBankName(bank))
        .map((bank) => ({
            id: Number(bank.id),
            bank_name: getBankName(bank),
            bank_code: bank.bank_code != null ? String(bank.bank_code) : undefined,
        }));
}

/** Banks saved on the device by Update Online Data; falls back to GET /banks (and saves the result). */
export async function fetchBanks(): Promise<BankRecord[]> {
    const saved = normalizeBanks(await getBanks().catch(() => []));
    if (saved.length > 0) {
        return saved;
    }
    const banks = await fetchCommonData({
        name: "banks",
        direct: true,
        cachable: false,
        logContext: "MemberRegistration",
        params: { limit: 1000, Limit: 1000 },
    });
    const list = Array.isArray(banks) ? banks : [];
    if (list.length > 0) {
        await saveBanks(list).catch(() => 0);
    }
    return normalizeBanks(list);
}

export type BankBranchRecord = {
    id: number;
    bank_id: number;
    branch_name: string;
    location?: string;
};

function getBranchName(branch: any): string {
    return String(branch?.branch_name ?? branch?.name ?? branch?.Name ?? "").trim();
}

function normalizeBranches(branches: any[]): BankBranchRecord[] {
    return (Array.isArray(branches) ? branches : [])
        .filter((b) => b?.id != null && getBranchName(b))
        .map((b) => ({
            id: Number(b.id),
            bank_id: Number(b.bank_id ?? b.BankID ?? 0),
            branch_name: getBranchName(b),
            location: b.location ?? b.Location ?? undefined,
        }));
}

/**
 * Branches of one bank: saved on the device by Update Online Data, otherwise
 * GET /bank-branches?bank_id= (all branches are saved for next time).
 */
export async function fetchBankBranches(bankId: number): Promise<BankBranchRecord[]> {
    const saved = normalizeBranches(await getBankBranches(bankId).catch(() => []));
    if (saved.length > 0) {
        return saved;
    }
    const allSaved = await getBankBranches().catch(() => []);
    if (allSaved.length > 0) {
        return []; // branches are downloaded, this bank simply has none
    }
    const branches = await fetchCommonData({
        name: "bank-branches",
        direct: true,
        cachable: false,
        logContext: "MemberRegistration",
        params: { limit: 1000, Limit: 1000 },
    });
    const list = Array.isArray(branches) ? branches : [];
    if (list.length > 0) {
        await saveBankBranches(list).catch(() => 0);
    }
    return normalizeBranches(list).filter((b) => b.bank_id === bankId);
}

export function toBankBranchDropdownItems(branches: BankBranchRecord[]) {
    return sortDropdownItemsByLabel(
        (branches || []).map((b) => ({
            label: b.location ? `${b.branch_name} (${b.location})` : b.branch_name,
            value: b.id,
        }))
    );
}
