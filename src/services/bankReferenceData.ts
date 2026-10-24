import fetchCommonData from "../components/utils/fetchCommonData";
import { referenceDataLimitParams } from "../utils/referenceDataFetch";
import {
    getBankBranches,
    getBanks,
    initDatabase,
    saveBankBranches,
    saveBanks,
} from "./offlineDatabase";

export type BankReferenceData = {
    banks: any[];
    bankBranches: any[];
};

function ensureRecordArray(value: unknown): any[] {
    return Array.isArray(value) ? value : [];
}

/** Banks and bank branches saved on the device (for member registration offline). */
export async function loadBankReferenceDataFromSQLite(): Promise<BankReferenceData> {
    await initDatabase();
    const [banks, bankBranches] = await Promise.all([getBanks(), getBankBranches()]);
    return { banks: banks || [], bankBranches: bankBranches || [] };
}

/**
 * Download banks (GET /banks) and bank branches (GET /bank-branches) and save them in SQLite.
 * Part of Settings → Update Online Data. An empty download leaves the saved lists untouched.
 */
export async function refreshBankReferenceDataFromServer(options?: {
    logContext?: string;
    onStep?: (step: { key: string; label: string }) => void | Promise<void>;
}): Promise<BankReferenceData> {
    const logContext = options?.logContext ?? "BankReference";
    await initDatabase();
    await options?.onStep?.({ key: "banks", label: "Updating banks & branches…" });

    const fetchOptions = {
        cachable: false as const,
        direct: true,
        logContext,
        params: referenceDataLimitParams(),
    };
    const [banks, branches] = await Promise.all([
        fetchCommonData({ name: "banks", ...fetchOptions }),
        fetchCommonData({ name: "bank-branches", ...fetchOptions }),
    ]);

    const banksArr = ensureRecordArray(banks);
    const branchesArr = ensureRecordArray(branches);
    if (banksArr.length > 0) {
        await saveBanks(banksArr);
    }
    if (branchesArr.length > 0) {
        await saveBankBranches(branchesArr);
    }
    console.log(`[${logContext}] Saved ${banksArr.length} banks and ${branchesArr.length} bank branches`);
    return { banks: banksArr, bankBranches: branchesArr };
}
