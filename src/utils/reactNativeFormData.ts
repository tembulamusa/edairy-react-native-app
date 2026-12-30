import { Platform } from "react-native";
import type { Asset } from "react-native-image-picker";

/** Strip base64 and other fields that must not be sent as form text. */
export function sanitizeImageAsset(asset: Asset): Asset {
    const { base64: _base64, ...clean } = asset;
    return clean;
}

function resolveFileName(asset: Asset, fallback: string): string {
    const raw = asset.fileName?.trim();
    if (raw) {
        return raw.includes(".") ? raw : `${raw}.jpg`;
    }
    return `${fallback}.jpg`;
}

function resolveMimeType(asset: Asset): string {
    if (asset.type?.startsWith("image/")) {
        return asset.type;
    }
    return "image/jpeg";
}

/**
 * React Native multipart file part — binary upload via uri, never base64.
 * Includes size when known (helps Android multipart handling).
 * @see https://reactnative.dev/docs/network#uploading-a-base64-encoded-image
 */
export function resolveReactNativeFormFile(asset: Asset, fallbackName: string) {
    const uri = asset.uri ?? "";
    const normalizedUri =
        Platform.OS === "ios" && uri.startsWith("file://")
            ? uri.replace("file://", "")
            : uri;

    const file: {
        uri: string;
        type: string;
        name: string;
        fileSize?: number;
        width?: number;
        height?: number;
    } = {
        uri: normalizedUri,
        type: resolveMimeType(asset),
        name: resolveFileName(asset, fallbackName),
    };

    if (typeof asset.fileSize === "number" && asset.fileSize > 0) {
        file.fileSize = Math.round(asset.fileSize);
    }
    if (typeof asset.width === "number" && asset.width > 0) {
        file.width = Math.round(asset.width);
    }
    if (typeof asset.height === "number" && asset.height > 0) {
        file.height = Math.round(asset.height);
    }

    return file;
}

export function appendReactNativeFormFile(
    formData: FormData,
    fieldName: string,
    asset: Asset | null | undefined
) {
    if (!asset?.uri) {
        return;
    }

    const clean = sanitizeImageAsset(asset);
    const file = resolveReactNativeFormFile(clean, fieldName);
    formData.append(fieldName, file as any);

    // Also send explicit metadata fields some backends/logs expect alongside the file.
    if (file.fileSize) {
        formData.append(`${fieldName}_size`, String(file.fileSize));
    }
    if (file.width) {
        formData.append(`${fieldName}_width`, String(file.width));
    }
    if (file.height) {
        formData.append(`${fieldName}_height`, String(file.height));
    }
}
