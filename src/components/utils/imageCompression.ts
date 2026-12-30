import ImageResizer from "@bam.tech/react-native-image-resizer";
import { Image } from "react-native";
import type { Asset } from "react-native-image-picker";

const MAX_FILE_SIZE_KB = 500;
const JPEG_QUALITY = 80;
const MAX_DOC_DIMENSION = 1600;

function probeImageSize(uri: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
        Image.getSize(
            uri,
            (width, height) => resolve({ width, height }),
            (error) => reject(error)
        );
    });
}

async function ensureDimensions(asset: Asset): Promise<{ width: number; height: number }> {
    if (asset.width && asset.height) {
        return { width: asset.width, height: asset.height };
    }
    if (!asset.uri) {
        return { width: 1200, height: 800 };
    }
    try {
        return await probeImageSize(asset.uri);
    } catch {
        return {
            width: asset.width || 1200,
            height: asset.height || 800,
        };
    }
}

function withJpegName(asset: Asset, fallback = "document.jpg"): string {
    const raw = asset.fileName?.trim();
    if (!raw) return fallback;
    return raw.toLowerCase().endsWith(".jpg") || raw.toLowerCase().endsWith(".jpeg")
        ? raw
        : `${raw.replace(/\.[^.]+$/, "") || "document"}.jpg`;
}

/**
 * Normalize a document/ID photo so the multipart upload always has
 * uri, type, name, width, height, and fileSize.
 */
export async function prepareDocumentImage(asset: Asset): Promise<Asset> {
    if (!asset?.uri) {
        throw new Error("Selected image is missing a file path.");
    }

    const dims = await ensureDimensions(asset);
    let width = dims.width;
    let height = dims.height;
    let uri = asset.uri;
    let fileSize = asset.fileSize || 0;
    let quality = JPEG_QUALITY;

    const needsResize =
        width > MAX_DOC_DIMENSION ||
        height > MAX_DOC_DIMENSION ||
        !fileSize ||
        fileSize / 1024 > MAX_FILE_SIZE_KB ||
        !asset.type?.startsWith("image/");

    if (needsResize) {
        if (width > MAX_DOC_DIMENSION || height > MAX_DOC_DIMENSION) {
            const scale = Math.min(MAX_DOC_DIMENSION / width, MAX_DOC_DIMENSION / height);
            width = Math.max(1, Math.round(width * scale));
            height = Math.max(1, Math.round(height * scale));
        }

        let compressedSizeKb = fileSize ? fileSize / 1024 : Number.POSITIVE_INFINITY;
        while (compressedSizeKb > MAX_FILE_SIZE_KB && quality >= 30) {
            const result = await ImageResizer.createResizedImage(
                uri,
                Math.round(width),
                Math.round(height),
                "JPEG",
                quality,
                0,
                undefined,
                false,
                { mode: "contain", onlyScaleDown: true }
            );
            uri = result.uri;
            width = result.width || width;
            height = result.height || height;
            fileSize = result.size;
            compressedSizeKb = result.size / 1024;
            if (compressedSizeKb > MAX_FILE_SIZE_KB) {
                quality -= 10;
                width = Math.max(320, Math.round(width * 0.85));
                height = Math.max(320, Math.round(height * 0.85));
            }
        }
    }

    // Final pass so size/dimensions are always present even when we skipped the loop.
    if (!fileSize || !width || !height) {
        const result = await ImageResizer.createResizedImage(
            uri,
            Math.round(width || MAX_DOC_DIMENSION),
            Math.round(height || MAX_DOC_DIMENSION),
            "JPEG",
            Math.min(quality, JPEG_QUALITY),
            0,
            undefined,
            false,
            { mode: "contain", onlyScaleDown: true }
        );
        uri = result.uri;
        width = result.width || width;
        height = result.height || height;
        fileSize = result.size;
    }

    return {
        ...asset,
        uri,
        width: Math.round(width),
        height: Math.round(height),
        fileSize: Math.round(fileSize),
        type: "image/jpeg",
        fileName: withJpegName(asset),
    };
}

/** @deprecated Prefer prepareDocumentImage — kept for existing call sites. */
export const compressImageForID = async (asset: Asset): Promise<Asset> => {
    try {
        return await prepareDocumentImage(asset);
    } catch (error) {
        console.error("Error compressing image:", error);
        return asset;
    }
};

export const validateImageSize = (asset: Asset): boolean => {
    if (!asset.fileSize) return false;
    return asset.fileSize / 1024 <= MAX_FILE_SIZE_KB;
};
