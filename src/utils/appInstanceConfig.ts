import AsyncStorage from "@react-native-async-storage/async-storage";
import { NativeModules } from "react-native";
import { formatDbuBrandingName, saveDairyName } from "./userPreferences";

export const APP_INSTANCE_CONFIG_KEY = "@edairyApp:app_instance_config";
export const SERVER_CONFIG_KEY = "@edairyApp:server_config";
export const API_ROOT_DOMAIN = "edairy.africa";
export const DEFAULT_API_HOST = `https://api.dev.${API_ROOT_DOMAIN}`;
/** Backend port on the dev PC. */
export const DEVELOPMENT_API_PORT = 8080;
/** Last-resort fallback if Metro can't tell us the PC's LAN address. */
const DEVELOPMENT_API_FALLBACK_HOST = `http://192.168.100.7:${DEVELOPMENT_API_PORT}`;
/** Served by metro.config.js: returns { host: "http://<PC LAN IP>:8080" }. */
const DEV_API_HOST_PATH = "/edairy-dev-api-host";

let cachedDevApiHost: string | null = null;

/** Origin of the Metro server that served this bundle, e.g. "http://192.168.0.14:8081". */
function getMetroOrigin(): string | null {
    const scriptURL: string | undefined = NativeModules?.SourceCode?.scriptURL;
    const match = scriptURL?.match(/^(https?:\/\/[^/]+)/);
    return match ? match[1] : null;
}

/**
 * In dev, resolve the backend on the same LAN as the PC running Metro.
 * Order: Metro's detected LAN IP → Metro host itself (if not localhost) → fallback.
 */
async function resolveDevelopmentApiHost(): Promise<string> {
    if (cachedDevApiHost) {
        return cachedDevApiHost;
    }

    const metroOrigin = getMetroOrigin();
    if (metroOrigin) {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 3000);
            const res = await fetch(`${metroOrigin}${DEV_API_HOST_PATH}`, { signal: controller.signal });
            clearTimeout(timer);
            const body = (await res.json()) as { host?: string | null };
            if (body?.host) {
                cachedDevApiHost = body.host.replace(/\/$/, "");
                console.log(`[AppInstance] Dev API host from Metro: ${cachedDevApiHost}`);
                return cachedDevApiHost;
            }
        } catch (error) {
            console.warn("[AppInstance] Could not get dev API host from Metro:", error);
        }

        const metroHost = metroOrigin.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
        if (!/^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/.test(metroHost)) {
            cachedDevApiHost = `http://${metroHost}:${DEVELOPMENT_API_PORT}`;
            return cachedDevApiHost;
        }
    }

    console.warn(`[AppInstance] Falling back to ${DEVELOPMENT_API_FALLBACK_HOST}`);
    return DEVELOPMENT_API_FALLBACK_HOST;
}

export type AppInstanceConfig = {
    display_name: string;
    instance_slug: string;
    configured_at: string;
};

export type ServerConfig = {
    domain?: string;
};

/** e.g. "Tigania West" → "tigania-west" */
export function formatAppInstanceSlug(name: string): string {
    return name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

/** e.g. "arithi" → "https://api.arithi.edairy.africa" */
export function buildInstanceApiHost(slug: string): string {
    const normalized = slug.trim().toLowerCase().replace(/^api\./, "");
    return `https://api.${normalized}.${API_ROOT_DOMAIN}`;
}

/** Human-readable host preview for setup/settings UI. */
export function formatInstanceApiHostPreview(slug: string): string {
    const normalized = slug.trim().toLowerCase().replace(/^api\./, "");
    if (!normalized) {
        return "";
    }
    return `api.${normalized}.${API_ROOT_DOMAIN}`;
}

export async function loadAppInstanceConfig(): Promise<AppInstanceConfig | null> {
    try {
        const raw = await AsyncStorage.getItem(APP_INSTANCE_CONFIG_KEY);
        if (!raw) {
            return null;
        }

        const parsed = JSON.parse(raw) as AppInstanceConfig;
        if (!parsed?.instance_slug?.trim()) {
            return null;
        }

        return parsed;
    } catch (error) {
        console.warn("[AppInstance] Failed to load app instance config:", error);
        return null;
    }
}

export async function isAppInstanceConfigured(): Promise<boolean> {
    const config = await loadAppInstanceConfig();
    return Boolean(config?.instance_slug?.trim());
}

export async function saveAppInstanceConfig(displayName: string): Promise<AppInstanceConfig> {
    const trimmed = displayName.trim();
    const instance_slug = formatAppInstanceSlug(trimmed);

    if (!instance_slug) {
        throw new Error("Please enter a valid app name.");
    }

    const config: AppInstanceConfig = {
        display_name: formatDbuBrandingName(trimmed) || trimmed,
        instance_slug,
        configured_at: new Date().toISOString(),
    };

    await AsyncStorage.setItem(APP_INSTANCE_CONFIG_KEY, JSON.stringify(config));
    await saveDairyName(config.display_name);

    console.log(
        `[AppInstance] Saved instance "${config.display_name}" → API host "${formatInstanceApiHostPreview(config.instance_slug)}"`
    );

    return config;
}

export async function loadServerConfig(): Promise<ServerConfig | null> {
    try {
        const raw = await AsyncStorage.getItem(SERVER_CONFIG_KEY);
        if (!raw) {
            return null;
        }
        return JSON.parse(raw) as ServerConfig;
    } catch (error) {
        console.warn("[AppInstance] Failed to load server config:", error);
        return null;
    }
}

export async function saveServerConfig(domain: string): Promise<void> {
    let normalized = domain.trim();
    if (!normalized.startsWith("http://") && !normalized.startsWith("https://")) {
        normalized = `https://${normalized}`;
    }
    normalized = normalized.replace(/\/$/, "");

    await AsyncStorage.setItem(
        SERVER_CONFIG_KEY,
        JSON.stringify({ domain: normalized })
    );
}

function normalizeApiHost(domain?: string | null): string {
    if (!domain?.trim()) {
        return DEFAULT_API_HOST;
    }

    let host = domain.trim().replace(/\/$/, "");
    host = host.replace(/\/api\/?$/, "");
    return host;
}

function ensureTrailingSlash(url: string): string {
    return url.endsWith("/") ? url : `${url}/`;
}

/** Join tenant API base URL with a relative endpoint path. */
export function joinApiUrl(baseUrl: string, endpoint: string): string {
    const base = ensureTrailingSlash(baseUrl);
    const path = endpoint.replace(/^\/+/, "");
    return `${base}${path}`;
}

/** Base URL for API calls. Tenant is selected via api.{name}.edairy.africa subdomain. */
export async function resolveApiBaseUrl(): Promise<string> {
    if (__DEV__) {
        return ensureTrailingSlash(`${await resolveDevelopmentApiHost()}/api`);
    }

    const [instanceConfig, serverConfig] = await Promise.all([
        loadAppInstanceConfig(),
        loadServerConfig(),
    ]);

    const slug = instanceConfig?.instance_slug?.trim();

    let host: string;
    if (serverConfig?.domain?.trim()) {
        host = normalizeApiHost(serverConfig.domain);
    } else if (slug) {
        host = buildInstanceApiHost(slug);
    } else {
        host = DEFAULT_API_HOST;
    }

    return ensureTrailingSlash(`${host}/api`);
}

export async function getAppInstanceSlug(): Promise<string | null> {
    const config = await loadAppInstanceConfig();
    return config?.instance_slug?.trim() || null;
}

export async function getAppInstanceDisplayName(): Promise<string | null> {
    const config = await loadAppInstanceConfig();
    return config?.display_name?.trim() || null;
}
