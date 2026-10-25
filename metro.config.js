const os = require("os");
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

const defaultConfig = getDefaultConfig(__dirname);

const DEV_API_PORT = 8080;
/** Leave empty to auto-detect this PC's LAN IPv4 (as ipconfig shows it); set an IP only to pin one. */
const DEV_API_LAN_IP = "192.168.100.7";
const DEV_API_HOST_PATH = "/edairy-dev-api-host";
const VIRTUAL_ADAPTER = /vethernet|wsl|hyper-v|virtualbox|vmware|docker|warp|loopback|bluetooth/i;
const WIRELESS_ADAPTER = /wi-?fi|wlan|wireless/i;
const WIRED_ADAPTER = /ethernet|^eth|^en\d/i;

function isPrivateLanAddress(address) {
    return (
        address.startsWith("192.168.") ||
        address.startsWith("10.") ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(address)
    );
}

/**
 * Pick this PC's address on the physical LAN (what a phone on the same Wi-Fi
 * can reach). Re-evaluated per request so DHCP changes are picked up live.
 */
function detectLanIPv4() {
    const candidates = [];
    for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
        if (VIRTUAL_ADAPTER.test(name)) {
            continue;
        }
        for (const info of addresses || []) {
            const isIPv4 = info.family === "IPv4" || info.family === 4;
            if (!isIPv4 || info.internal || info.address.startsWith("169.254.")) {
                continue;
            }
            if (!isPrivateLanAddress(info.address)) {
                continue;
            }
            const rank = WIRELESS_ADAPTER.test(name) ? 0 : WIRED_ADAPTER.test(name) ? 1 : 2;
            candidates.push({ address: info.address, rank });
        }
    }
    candidates.sort((a, b) => a.rank - b.rank);
    return candidates[0]?.address ?? null;
}

function resolveDevApiHost() {
    if (process.env.EDAIRY_DEV_API_HOST) {
        return process.env.EDAIRY_DEV_API_HOST.replace(/\/$/, "");
    }
    const address = DEV_API_LAN_IP || detectLanIPv4();
    return address ? `http://${address}:${DEV_API_PORT}` : null;
}

const config = {
    resolver: {
        sourceExts: [...defaultConfig.resolver.sourceExts, "css"],
        assetExts: [
            ...defaultConfig.resolver.assetExts.filter((ext) => ext !== "css"),
            "ttf",
        ],
        resolverMainFields: ["react-native", "browser", "main"],
    },
    transformer: {
        babelTransformerPath: require.resolve("react-native-css-transformer"),
        getTransformOptions: async () => ({
            transform: {
                experimentalImportSupport: false,
                inlineRequires: true,
            },
        }),
    },
    server: {
        enhanceMiddleware: (middleware) => (req, res, next) => {
            if (req.url && req.url.startsWith(DEV_API_HOST_PATH)) {
                res.setHeader("Content-Type", "application/json");
                res.setHeader("Cache-Control", "no-store");
                res.end(JSON.stringify({ host: resolveDevApiHost() }));
                return;
            }
            return middleware(req, res, next);
        },
    },
    cacheStores: [],
};

module.exports = mergeConfig(defaultConfig, config);
