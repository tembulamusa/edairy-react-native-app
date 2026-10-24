import {
    loadMemberKilosReferenceDataFromSQLite,
    syncMemberKilosReferenceDataFromServer,
    type MemberKilosReferenceData,
} from "./offlineReferenceData";
import {
    loadMilkDeliveryReferenceDataFromSQLite,
    syncMilkDeliveryReferenceDataFromServer,
    type MilkDeliveryReferenceData,
} from "./milkDeliveryReferenceData";
import {
    loadStoreSalesReferenceDataFromSQLite,
    refreshStoreSalesReferenceDataFromServer,
    type StoreSalesReferenceData,
} from "./storeSalesReferenceData";
import { getMemberTypes, initDatabase, saveReferenceSyncMetaForKey } from "./offlineDatabase";
import { refreshMemberTypesFromServer } from "../utils/memberType";
import {
    loadBankReferenceDataFromSQLite,
    refreshBankReferenceDataFromServer,
} from "./bankReferenceData";
import { checkConnectivity } from "./connectivity";
import { getAuthToken } from "../components/utils/local-storage";
import { notifyAuthSessionInvalid } from "./authTokenStore";

export const CORE_DATA_SYNC_KEY = "core_data";

export const CORE_DATA_SETTINGS_MESSAGE =
    'Offline core data is missing. Connect to the internet, open Settings, and tap "Update Online Data" to download members, member types, customers, stores, routes, route centers, transporters, shifts, cans, banks and bank branches.';

/** Ordered steps reported during Update Online Data (real download progress). */
export const CORE_DATA_PROGRESS_STEPS = [
    { key: "transporters", label: "Updating transporters…" },
    { key: "routes", label: "Updating routes…" },
    { key: "shifts", label: "Updating shifts…" },
    { key: "members", label: "Updating members…" },
    { key: "cans", label: "Updating cans…" },
    { key: "route_centers", label: "Updating route centers…" },
    { key: "stores", label: "Updating stores…" },
    { key: "customers", label: "Updating customers…" },
    { key: "member_types", label: "Updating member types…" },
    { key: "banks", label: "Updating banks & branches…" },
    { key: "finalize", label: "Finishing up…" },
] as const;

export type CoreDataProgressUpdate = {
    step: string;
    label: string;
    current: number;
    total: number;
    percent: number;
};

export type CoreDataProgressCallback = (
    update: CoreDataProgressUpdate
) => void | Promise<void>;

export type CoreDataSnapshot = {
    memberKilos: MemberKilosReferenceData;
    storeSales: StoreSalesReferenceData;
    milkDelivery: MilkDeliveryReferenceData;
};

export type CoreDataRefreshResult = {
    success: boolean;
    error?: string;
};

/** Baseline offline collection pack (route centers load per-route when needed). */
export function hasMemberKilosCoreData(data: MemberKilosReferenceData): boolean {
    return (
        data.transporters.length > 0 &&
        data.members.length > 0 &&
        data.routes.length > 0 &&
        data.shifts.length > 0 &&
        data.cans.length > 0
    );
}

export function hasStoreSalesCoreData(data: StoreSalesReferenceData): boolean {
    return data.members.length > 0 && data.transporters.length > 0;
}

export function hasCoreDataSnapshot(snapshot: CoreDataSnapshot): boolean {
    // Member kilos is required for offline intake. Store sales / milk delivery
    // are module-specific and checked at save time — do not block core readiness
    // when a dairy has no stores or customers assigned.
    return hasMemberKilosCoreData(snapshot.memberKilos);
}

function describeMissingMemberKilosCore(data: MemberKilosReferenceData): string[] {
    const missing: string[] = [];
    if (data.members.length === 0) missing.push("members");
    if (data.transporters.length === 0) missing.push("transporters");
    if (data.routes.length === 0) missing.push("routes");
    if (data.shifts.length === 0) missing.push("shifts");
    if (data.cans.length === 0) missing.push("cans");
    return missing;
}

export async function loadCoreDataSnapshot(): Promise<CoreDataSnapshot> {
    await initDatabase();

    const [memberKilos, storeSales, milkDelivery] = await Promise.all([
        loadMemberKilosReferenceDataFromSQLite(),
        loadStoreSalesReferenceDataFromSQLite(),
        loadMilkDeliveryReferenceDataFromSQLite(),
    ]);

    return { memberKilos, storeSales, milkDelivery };
}

export async function hasCoreData(): Promise<boolean> {
    try {
        const snapshot = await loadCoreDataSnapshot();
        return hasCoreDataSnapshot(snapshot);
    } catch (error) {
        console.warn("[CORE-DATA] Failed to evaluate core data availability:", error);
        return false;
    }
}

async function saveCoreDataSyncMeta(snapshot: CoreDataSnapshot): Promise<void> {
    const bankData = await loadBankReferenceDataFromSQLite().catch(() => ({ banks: [], bankBranches: [] }));
    const memberTypes = await getMemberTypes().catch(() => []);
    await saveReferenceSyncMetaForKey(CORE_DATA_SYNC_KEY, {
        member_types: memberTypes.length,
        banks: bankData.banks.length,
        bank_branches: bankData.bankBranches.length,
        members: snapshot.memberKilos.members.length,
        customers: snapshot.milkDelivery.customers.length,
        stores: snapshot.storeSales.stores.length,
        routes: snapshot.memberKilos.routes.length,
        route_centers: snapshot.memberKilos.routeCenters.length,
        transporters: snapshot.memberKilos.transporters.length,
        shifts: snapshot.memberKilos.shifts.length,
        cans: snapshot.memberKilos.cans.length,
    });
}

/**
 * Let React Native commit + paint progress Modal updates between sync steps.
 * Without this, setState from onProgress is batched until the whole download
 * finishes — so the UI stays stuck at 0% then jumps to the success alert.
 * Double rAF + macrotask waits until after the next paint.
 */
export function yieldForProgressPaint(): Promise<void> {
    return new Promise((resolve) => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                setTimeout(resolve, 16);
            });
        });
    });
}

async function emitProgress(
    onProgress: CoreDataProgressCallback | undefined,
    update: CoreDataProgressUpdate
): Promise<void> {
    if (!onProgress) {
        return;
    }
    await Promise.resolve(onProgress(update));
    await yieldForProgressPaint();
}

function createProgressReporter(onProgress?: CoreDataProgressCallback) {
    const total = CORE_DATA_PROGRESS_STEPS.length;
    let completed = 0;
    const indexByKey = new Map(
        CORE_DATA_PROGRESS_STEPS.map((step, index) => [step.key, index])
    );

    return async (step: { key: string; label: string }) => {
        const stepIndex = indexByKey.get(step.key) ?? completed;
        completed = Math.max(completed, stepIndex);
        const current = Math.min(completed + 1, total);
        const percent = Math.round((current / total) * 100);
        await emitProgress(onProgress, {
            step: step.key,
            label: step.label,
            current,
            total,
            percent,
        });
    };
}

/**
 * Download all core offline lists from the server into SQLite.
 * Used on first online login and from Settings → Update Online Data.
 */
function isAuthFailure(message: string | null): boolean {
    return !!message && /session expired|access denied|unauthori[sz]ed|log in again/i.test(message);
}

export async function refreshCoreDataFromServer(options?: {
    logContext?: string;
    onProgress?: CoreDataProgressCallback;
    /** Re-authenticate once with stored credentials when the server rejects the token. */
    allowReauth?: boolean;
}): Promise<CoreDataRefreshResult> {
    const online = await checkConnectivity();
    if (!online) {
        console.warn("[CORE-DATA] Skipping download — device is offline");
        return {
            success: false,
            error: "No internet connection. Connect to the internet and try again.",
        };
    }

    const token = await getAuthToken();
    if (!token) {
        return {
            success: false,
            error: "You are not logged in. Sign in again, then try updating online data.",
        };
    }

    const logContext = options?.logContext ?? "CoreData";
    const reportStep = createProgressReporter(options?.onProgress);

    try {
        await initDatabase();

        // Run sequentially so progress labels match real downloads (not fake timers).
        let memberKilosOk = false;
        let storeSalesOk = false;
        let milkDeliveryOk = false;
        let memberKilosError: string | null = null;
        let storeSalesError: string | null = null;
        let milkDeliveryError: string | null = null;

        try {
            memberKilosOk = await syncMemberKilosReferenceDataFromServer({
                logContext,
                onStep: reportStep,
            });
        } catch (error: any) {
            memberKilosError = error?.message || String(error);
            console.error("[CORE-DATA] Member kilos download failed:", error);
        }

        try {
            await refreshStoreSalesReferenceDataFromServer({
                logContext,
                onStep: reportStep,
            });
            storeSalesOk = true;
        } catch (error: any) {
            storeSalesError = error?.message || String(error);
            console.error("[CORE-DATA] Store sales download failed:", error);
        }

        try {
            milkDeliveryOk = await syncMilkDeliveryReferenceDataFromServer({
                onStep: reportStep,
            });
        } catch (error: any) {
            milkDeliveryError = error?.message || String(error);
            console.error("[CORE-DATA] Milk delivery download failed:", error);
        }

        // Member types are for member registration (Individual, School, Company, …); a failure here
        // does not block core data.
        let memberTypesError: string | null = null;
        try {
            await refreshMemberTypesFromServer({ logContext, onStep: reportStep });
        } catch (error: any) {
            memberTypesError = error?.message || String(error);
            console.warn("[CORE-DATA] Member types download failed:", error);
        }

        // Banks / branches are for member registration; a failure here does not block core data.
        let banksError: string | null = null;
        try {
            await refreshBankReferenceDataFromServer({ logContext, onStep: reportStep });
        } catch (error: any) {
            banksError = error?.message || String(error);
            console.warn("[CORE-DATA] Banks download failed:", error);
        }

        const authRejected = [memberKilosError, storeSalesError, milkDeliveryError, memberTypesError, banksError].some(
            isAuthFailure
        );
        if (authRejected && options?.allowReauth !== false) {
            // authSession imports this module, so load it lazily to avoid a cycle.
            const { refreshOnlineTokenFromSQLiteStorage } = await import("./authSession");
            const freshToken = await refreshOnlineTokenFromSQLiteStorage({
                downloadCoreData: false,
            });
            if (freshToken) {
                console.log("[CORE-DATA] Token was rejected; re-authenticated, retrying download");
                return refreshCoreDataFromServer({ ...options, allowReauth: false });
            }
            const sessionError =
                "Your saved sign-in is not valid on this server. Please sign in again to download members, routes and other data.";
            notifyAuthSessionInvalid(sessionError);
            return { success: false, error: sessionError };
        }

        await reportStep({ key: "finalize", label: "Finishing up…" });

        const snapshot = await loadCoreDataSnapshot();
        const complete = hasCoreDataSnapshot(snapshot);

        if (complete) {
            await saveCoreDataSyncMeta(snapshot);
            await emitProgress(options?.onProgress, {
                step: "complete",
                label: "Online data updated",
                current: CORE_DATA_PROGRESS_STEPS.length,
                total: CORE_DATA_PROGRESS_STEPS.length,
                percent: 100,
            });
            console.log("[CORE-DATA] Core data download complete", {
                memberKilosOk,
                storeSalesOk,
                milkDeliveryOk,
            });
            return { success: true };
        }

        const missing = describeMissingMemberKilosCore(snapshot.memberKilos);
        const firstFailureReason =
            memberKilosError || storeSalesError || milkDeliveryError || null;

        const error =
            missing.length > 0
                ? `Download incomplete. Missing: ${missing.join(
                      ", "
                  )}. Make sure you are online and logged in, then try again.`
                : firstFailureReason ||
                  "Could not download online data. Check your connection and try again.";

        console.warn("[CORE-DATA] Core data download incomplete", {
            memberKilosOk,
            storeSalesOk,
            milkDeliveryOk,
            missing,
            error,
        });

        return { success: false, error };
    } catch (error: any) {
        console.error("[CORE-DATA] Core data download failed:", error);
        return {
            success: false,
            error: error?.message || "Could not download online data. Please try again.",
        };
    }
}
