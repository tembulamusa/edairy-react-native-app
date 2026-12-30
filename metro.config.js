const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");

const defaultConfig = getDefaultConfig(__dirname);

const DEV_API_PORT = 8080;
/** Cloud/dev API (api.dev.edairy.africa). Override with EDAIRY_DEV_API_HOST or a LAN IP below. */
const DEV_API_CLOUD_HOST = "https://api.dev.edairy.africa";
/** Leave empty to use DEV_API_CLOUD_HOST; set an IP only to pin a local/LAN API. */
const DEV_API_LAN_IP = "";
const DEV_API_HOST_PATH = "/edairy-dev-api-host";

function resolveDevApiHost() {
    if (process.env.EDAIRY_DEV_API_HOST) {
        return process.env.EDAIRY_DEV_API_HOST.replace(/\/$/, "");
    }
    if (DEV_API_LAN_IP) {
        return `http://${DEV_API_LAN_IP}:${DEV_API_PORT}`;
    }
    return DEV_API_CLOUD_HOST;
}

const config = {
    // Avoid Watchman hangs on Windows that left Metro serving 500s for the JS bundle.
    useWatchman: false,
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
    watcher: {
        healthCheck: {
            enabled: false,
        },
    },
};

module.exports = mergeConfig(defaultConfig, config);
