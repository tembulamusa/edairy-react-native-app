import { Alert } from "react-native";
import { getAuthToken } from "./local-storage";
import NetInfo from '@react-native-community/netinfo';
import { joinApiUrl, resolveApiBaseUrl } from "../../utils/appInstanceConfig";
let hasShownNetworkAlert = false;
let networkAlertCount = 0;

export const getServerUrl = resolveApiBaseUrl;

export type MakeRequestOptions = {
    url: string;
    method: string;
    data?: any;
    use_jwt?: boolean;
    responseType?: string;
    /** When true, send `data` as multipart/form-data. Auto-detected when `data` is FormData. */
    isFormData?: boolean;
    skipAuth?: boolean;
    /** When true, do not show the built-in network Alert (caller handles UX). */
    suppressNetworkAlert?: boolean;
};

/** True when the request body should be sent as multipart/form-data. */
export function isMultipartRequestBody(data: unknown, isFormData = false): boolean {
    if (isFormData) {
        return true;
    }
    if (data == null || typeof data !== "object") {
        return false;
    }
    if (typeof FormData !== "undefined" && data instanceof FormData) {
        return true;
    }
    // React Native FormData polyfill
    return "_parts" in data;
}

/**
 * Prepare fetch body + content type.
 * JSON is the default; multipart is used for FormData (do not set Content-Type — RN adds the boundary).
 */
export function prepareRequestBody(
    data: unknown,
    isFormData = false
): { body: FormData | string; contentType: string | null } | { body: undefined; contentType: null } {
    if (data == null) {
        return { body: undefined, contentType: null };
    }

    if (isMultipartRequestBody(data, isFormData)) {
        return { body: data as FormData, contentType: null };
    }

    return {
        body: JSON.stringify(data),
        contentType: "application/json",
    };
}

const makeRequest = async ({
    url,
    method,
    data = null,
    use_jwt = false,
    responseType = "json",
    isFormData = false,
    skipAuth = false,
    suppressNetworkAlert = false,
}: MakeRequestOptions) => {
    const endpoint = url;
    const netInfo = await NetInfo.fetch();
    const isCurrentlyConnected =
        netInfo.isConnected === true && netInfo.isInternetReachable !== false;

    if (!isCurrentlyConnected) {
        if (!suppressNetworkAlert && !hasShownNetworkAlert) {
            hasShownNetworkAlert = true;
            networkAlertCount++;
            Alert.alert(
                "No Internet Connection",
                "Please check your internet connection and try again.",
                [
                    { text: "OK", style: "default" },
                    {
                        text: "Retry",
                        onPress: () => {
                            setTimeout(() => {
                                makeRequest({
                                    url: endpoint,
                                    method,
                                    data,
                                    use_jwt,
                                    responseType,
                                    isFormData,
                                    skipAuth,
                                    suppressNetworkAlert,
                                });
                            }, 10000);
                        },
                    },
                ]
            );
        }
        return [503, { message: "No internet connection", networkError: true }];
    }

    hasShownNetworkAlert = false;
    networkAlertCount = 0;

    const baseUrl = await resolveApiBaseUrl();
    const fullUrl = joinApiUrl(baseUrl, endpoint);

    console.log("[makeRequest] ────────────────────────────────────────");
    console.log(`[makeRequest] ${method} ${fullUrl}`);
    console.log(`[makeRequest] baseUrl: ${baseUrl}`);
    console.log(`[makeRequest] endpoint: ${endpoint}`);

    const headers: Record<string, string> = {
        accept: "application/json",
    };

    const prepared = prepareRequestBody(data, isFormData);
    if (prepared.contentType) {
        headers["content-type"] = prepared.contentType;
    }

    if (!skipAuth) {
        const token = await getAuthToken();
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        } else {
            console.warn("[makeRequest] No auth token available for", endpoint);
        }
    }

    try {
        const request: RequestInit = {
            method,
            headers,
        };

        if (prepared.body != null) {
            request.body = prepared.body;
        }

        const response = await fetch(fullUrl, request);
        let result: any;

        try {
            result =
                responseType === "text"
                    ? await response.text()
                    : await response.json();
        } catch {
            result = {};
        }

        if (response.status >= 400) {
            console.warn(
                `[makeRequest] FAILED ${method} ${fullUrl} -> HTTP ${response.status}`,
                result
            );
        } else {
            console.log(`[makeRequest] OK ${method} ${fullUrl} -> HTTP ${response.status}`);
        }

        return [response.status, result];
    } catch (err: any) {
        console.error(`[makeRequest] ERROR ${method} ${fullUrl}`, err);

        const message = String(err?.message || "");
        const isNetworkError =
            message.includes("Network request failed") ||
            message.includes("Failed to fetch") ||
            message.includes("Network Error") ||
            message.toLowerCase().includes("timed out") ||
            message.toLowerCase().includes("timeout") ||
            message.toLowerCase().includes("could not connect") ||
            message.toLowerCase().includes("unable to resolve host") ||
            err?.code === "NETWORK_ERROR" ||
            err?.name === "TypeError";

        if (isNetworkError) {
            if (!suppressNetworkAlert && !hasShownNetworkAlert) {
                hasShownNetworkAlert = true;
                networkAlertCount++;
                Alert.alert(
                    "Network Error",
                    "Unable to connect to the server. Please check your internet connection.",
                    [
                        { text: "OK", style: "default" },
                        {
                            text: "Retry",
                            onPress: () => {
                                setTimeout(() => {
                                    makeRequest({
                                        url: endpoint,
                                        method,
                                        data,
                                        use_jwt,
                                        responseType,
                                        isFormData,
                                        skipAuth,
                                        suppressNetworkAlert,
                                    });
                                }, 1000);
                            },
                        },
                    ]
                );
            }
            return [500, { message: "Network error", networkError: true }];
        }

        if (!suppressNetworkAlert) {
            Alert.alert("Error", "An unexpected error occurred. Please try again.");
        }

        return [500, { message: "Request failed", networkError: false }];
    }
};

export default makeRequest;

export const fetchUserProfile = async () => {
    try {
        const [status, response] = await makeRequest({
            url: 'user-profile',
            method: 'GET',
        });

        if ([200, 201].includes(status)) {
            return response?.data || response || null;
        }

        console.error('Failed to fetch profile:', response?.message || 'Unknown error');
        return null;
    } catch (error) {
        console.error('Error fetching user profile:', error);
        return null;
    }
};
