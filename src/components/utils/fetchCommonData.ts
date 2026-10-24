import AsyncStorage from "@react-native-async-storage/async-storage";
import makeRequest from "./makeRequest";
import { Alert } from "react-native";

type FetchCommonDataOptions = {
    name: string;
    search?: string;
    cachable?: boolean;
    params?: Record<string, any>;
    /** When true, `name` is used as the API path directly (e.g. `members`). */
    direct?: boolean;
    /** Prefix for request/response logs (e.g. `MemberKilos`). */
    logContext?: string;
    /** When true, non-success HTTP responses throw instead of returning []. */
    strict?: boolean;
};

/** Normalize list payloads from flat arrays or common nested API shapes. */
function extractRecords(response: any): any[] {
    const payload = response?.data ?? response;
    if (Array.isArray(payload)) {
        return payload;
    }
    if (Array.isArray(payload?.data)) {
        return payload.data;
    }
    if (Array.isArray(payload?.records)) {
        return payload.records;
    }
    if (Array.isArray(payload?.items)) {
        return payload.items;
    }
    if (Array.isArray(payload?.results)) {
        return payload.results;
    }
    return [];
}

function extractTotal(response: any): number | null {
    const payload = response?.data ?? response;
    const total = Number(payload?.total ?? response?.total);
    return Number.isFinite(total) && total >= 0 ? total : null;
}

/** Safety cap so a misbehaving endpoint can't loop forever. */
const MAX_EXTRA_PAGES = 100;

function recordKey(record: any): string | null {
    const id = record?.id ?? record?.uuid;
    return id === undefined || id === null ? null : String(id);
}

/**
 * Legacy `global-data?model=` names → REST list paths on the API.
 * Mirrors globalDataModels in the API (internal/routes/global_data_routes.go),
 * plus names the API's global-data does not support.
 */
const DIRECT_PATHS: Record<string, string> = {
    members: "members",
    member: "members",
    member_types: "member-types",
    transporters: "transporters",
    transporter_vehicles: "transporter-vehicles",
    routes: "routes",
    route_centers: "route-centers",
    centers: "route-centers",
    shifts: "milk-delivery-shifts",
    milk_delivery_shifts: "milk-delivery-shifts",
    cans: "milk-cans",
    milk_cans: "milk-cans",
    measuring_cans: "milk-cans",
    customers: "customers",
    stores: "stores",
    store_stocks: "store-stocks",
    employees: "employees",
    suppliers: "suppliers",
    vendors: "suppliers",
    banks: "banks",
    milk_deliveries: "milk-deliveries",
    store_sales: "store-sales",
    milk_sales: "milk-local-sales",
    milk_journal_entries: "milk-journal-entries",
    milk_journals: "milk-journals",
    milk_rejects: "milk-rejects",
};

/** REST path to try when global-data fails for `name`. */
export function resolveDirectPath(name: string): string {
    const key = name.trim().toLowerCase();
    return DIRECT_PATHS[key] ?? DIRECT_PATHS[key.replace(/-/g, "_")] ?? key.replace(/_/g, "-");
}

/** "global" = global-data?model=…, "direct" = caller's own path, "fallback" = mapped REST path. */
type ListRequestMode = "global" | "direct" | "fallback";

function buildListUrl(
    mode: ListRequestMode,
    name: string,
    query: Record<string, string>
): string {
    if (mode === "global") {
        return `global-data?${new URLSearchParams({ model: name, ...query }).toString()}`;
    }
    const path = mode === "fallback" ? resolveDirectPath(name) : name;
    const queryString = new URLSearchParams(query).toString();
    return queryString ? `${path}?${queryString}` : path;
}

function isOk(status: number): boolean {
    return status === 200 || status === 201;
}

/** A direct retry can't help when the session is invalid or the server is unreachable. */
function shouldRetryDirect(status: number, response: any): boolean {
    if (isOk(status) || status === 401 || status === 403) {
        return false;
    }
    if (response?.networkError) {
        return false;
    }
    return true;
}

const fetchCommonData = async ({
    name,
    search,
    cachable = true,
    params = {},
    direct = false,
    logContext,
    strict = false,
}: FetchCommonDataOptions) => {
    const logPrefix = logContext ? `[${logContext}]` : "[fetchCommonData]";

    try {
        let parsed: Record<string, any> = {};
        if (cachable) {
            try {
                const commonData = await AsyncStorage.getItem("commonData");
                parsed = commonData ? JSON.parse(commonData) : {};
            } catch (cacheError) {
                // Corrupt cache: ignore it and load from the API.
                console.warn(`${logPrefix} Ignoring unreadable commonData cache:`, cacheError);
                parsed = {};
            }
        }
        let result: any[] = [];

        const hasFilterParams = Object.keys(params).some(
            (key) =>
                params[key] !== null &&
                params[key] !== undefined &&
                params[key] !== ""
        );
        const useCache = cachable && !hasFilterParams;

        if (useCache && Array.isArray(parsed[name]) && parsed[name].length > 0) {
            result = parsed[name];
            console.log(
                `${logPrefix} cache hit for "${name}" (${result?.length ?? 0} records)`
            );
            return result;
        }

        const queryParamsObj: Record<string, string> = {};
        if (search) {
            queryParamsObj.search = search;
        }
        Object.keys(params).forEach((key) => {
            const value = params[key];
            if (value !== null && value !== undefined && value !== "") {
                queryParamsObj[key] = String(value);
            }
        });

        const requestPage = async (mode: ListRequestMode, query: Record<string, string>) => {
            const url = buildListUrl(mode, name, query);
            console.log(`${logPrefix} GET ${url}`);
            const [status, response] = await makeRequest({
                url,
                method: "GET",
                // The fallback follows a failed request, so don't alert twice.
                suppressNetworkAlert: mode === "fallback",
            });
            console.log(
                `${logPrefix} GET ${url} -> status ${status}, records: ${extractRecords(response).length}`
            );
            return { status, response, url };
        };

        let mode: ListRequestMode = direct ? "direct" : "global";
        let { status, response } = await requestPage(mode, queryParamsObj);

        // global-data didn't go through (unsupported model, server error, etc.): ask the REST endpoint directly.
        if (mode === "global" && shouldRetryDirect(status, response)) {
            console.warn(
                `${logPrefix} global-data for "${name}" failed (HTTP ${status}); retrying /${resolveDirectPath(name)}`
            );
            const retry = await requestPage("fallback", queryParamsObj);
            if (isOk(retry.status)) {
                mode = "fallback";
                status = retry.status;
                response = retry.response;
            }
        }

        result = extractRecords(response);

        if (!isOk(status)) {
            const serverMessage =
                response?.message ||
                response?.error ||
                response?.Error ||
                (typeof response?.data === "string" ? response.data : null);
            const errorMessage =
                status === 401 || status === 403
                    ? serverMessage ||
                      "Session expired or access denied. Please log in again."
                    : serverMessage ||
                      `Failed to load ${name} (HTTP ${status}).`;

            if (strict || status === 401 || status === 403) {
                throw new Error(errorMessage);
            }

            console.warn(`${logPrefix} ${errorMessage}`);
            return [];
        }

        const total = extractTotal(response);
        if (total !== null && result.length > 0 && result.length < total) {
            const seen = new Set(
                result.map(recordKey).filter((key): key is string => key !== null)
            );
            const startPage = Number(queryParamsObj.page) || 1;

            for (
                let page = startPage + 1;
                result.length < total && page <= startPage + MAX_EXTRA_PAGES;
                page++
            ) {
                // Keep paging on whichever route answered the first page.
                const pageResult = await requestPage(mode, {
                    ...queryParamsObj,
                    page: String(page),
                });

                if (!isOk(pageResult.status)) {
                    const pageError = `Failed to load ${name} page ${page} (HTTP ${pageResult.status}).`;
                    if (strict) {
                        throw new Error(pageError);
                    }
                    console.warn(`${logPrefix} ${pageError}`);
                    break;
                }

                // Stop when an endpoint ignores paging and repeats the same records.
                const fresh = extractRecords(pageResult.response).filter((record) => {
                    const key = recordKey(record);
                    if (key === null) {
                        return true;
                    }
                    if (seen.has(key)) {
                        return false;
                    }
                    seen.add(key);
                    return true;
                });
                if (fresh.length === 0) {
                    break;
                }
                result = result.concat(fresh);
            }

            console.log(
                `${logPrefix} GET ${name} paged -> ${result.length}/${total} records`
            );
        }

        if (useCache) {
            const newData = { ...parsed, [name]: result };
            await AsyncStorage.setItem("commonData", JSON.stringify(newData));
        }
        return result;
    } catch (error) {
        console.error(`❌ Failed to load common data for ${name}:`, error);
        if (strict) {
            throw error;
        }
        return [];
    }
};

/**
 * Clears all cached common data from AsyncStorage
 */
export const clearCommonDataCache = async (): Promise<void> => {
    try {
        await AsyncStorage.removeItem("commonData");
        console.log("✅ Common data cache cleared successfully");
    } catch (error) {
        console.error("❌ Failed to clear common data cache:", error);
        throw error;
    }
};

/**
 * Clears specific cached data from AsyncStorage
 */
export const clearSpecificCommonDataCache = async (name: string): Promise<void> => {
    try {
        const commonData = await AsyncStorage.getItem("commonData");
        if (commonData) {
            const parsed = JSON.parse(commonData);
            delete parsed[name];
            await AsyncStorage.setItem("commonData", JSON.stringify(parsed));
            console.log(`✅ ${name} cache cleared successfully`);
        }
    } catch (error) {
        console.error(`❌ Failed to clear ${name} cache:`, error);
        throw error;
    }
};

export default fetchCommonData;
