import React, { useState } from "react";
import { View, Text, Image, StyleSheet, TouchableOpacity, Platform, PermissionsAndroid, Alert, ActivityIndicator } from "react-native";
import { launchCamera, launchImageLibrary, Asset } from "react-native-image-picker";
import { prepareDocumentImage, validateImageSize } from "../utils/imageCompression";
import { colors, radii } from "../../theme/designTokens";

interface Props {
    onPrevious: () => void;
    onNext: (image?: Asset) => void;
    initialImage?: Asset | null;
}

const IdFrontCapture: React.FC<Props> = ({ onPrevious, onNext, initialImage }) => {
    const [image, setImage] = useState<Asset | null>(initialImage || null);
    const [isCompressing, setIsCompressing] = useState(false);

    const processImage = async (asset: Asset) => {
        setIsCompressing(true);
        try {
            const prepared = await prepareDocumentImage(asset);
            if (!prepared.width || !prepared.height || !prepared.fileSize || !validateImageSize(prepared)) {
                Alert.alert("Photo incomplete", "Could not prepare this photo. Please retake it.");
                return;
            }
            setImage(prepared);
        } catch (error: any) {
            console.error("Image processing failed:", error);
            Alert.alert("Photo processing failed", error?.message || "Please retake the photo.");
        } finally {
            setIsCompressing(false);
        }
    };

    const requestCameraPermission = async (): Promise<boolean> => {
        if (Platform.OS !== "android") return true;
        try {
            const result = await PermissionsAndroid.request(
                PermissionsAndroid.PERMISSIONS.CAMERA,
                {
                    title: "Camera Permission",
                    message: "We need access to your camera to take ID photos.",
                    buttonPositive: "OK",
                }
            );
            return result === PermissionsAndroid.RESULTS.GRANTED;
        } catch (e) {
            return false;
        }
    };

    const requestGalleryPermission = async (): Promise<boolean> => {
        if (Platform.OS !== "android") return true;
        try {
            // Check Android version
            const androidVersion = Platform.Version;

            // Android 13+ (API 33+) uses READ_MEDIA_IMAGES
            if (androidVersion >= 33) {
                const READ_MEDIA_IMAGES = (PermissionsAndroid as any).PERMISSIONS.READ_MEDIA_IMAGES;
                if (READ_MEDIA_IMAGES) {
                    // Check if already granted
                    const checkResult = await PermissionsAndroid.check(READ_MEDIA_IMAGES);
                    if (checkResult) return true;

                    // Request permission
                    const result = await PermissionsAndroid.request(READ_MEDIA_IMAGES, {
                        title: "Photos Permission",
                        message: "We need access to your photos to pick ID images.",
                        buttonPositive: "OK",
                    });
                    return result === PermissionsAndroid.RESULTS.GRANTED;
                }
                // If READ_MEDIA_IMAGES is not available, try without permission (Android 13+ may not need it)
                return true;
            } else {
                // Android 12 and below use READ_EXTERNAL_STORAGE
                // Check if already granted
                const checkResult = await PermissionsAndroid.check(
                    PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE
                );
                if (checkResult) return true;

                // Request permission
                const result = await PermissionsAndroid.request(
                    PermissionsAndroid.PERMISSIONS.READ_EXTERNAL_STORAGE,
                    {
                        title: "Photos Permission",
                        message: "We need access to your photos to pick ID images.",
                        buttonPositive: "OK",
                    }
                );
                return result === PermissionsAndroid.RESULTS.GRANTED;
            }
        } catch (e) {
            console.error("Permission request error:", e);
            // On error, try to proceed anyway (some devices may not need explicit permission)
            return true;
        }
    };

    const handleTakePhoto = async () => {
        const permitted = await requestCameraPermission();
        if (!permitted) {
            Alert.alert("Permission required", "Camera permission is needed to take a photo.");
            return;
        }
        const result = await launchCamera({ mediaType: "photo", cameraType: "front" });
        if (result?.didCancel) return;
        if (result?.errorCode) {
            Alert.alert("Camera error", result.errorMessage || result.errorCode);
            return;
        }
        if (result.assets && result.assets.length > 0) {
            await processImage(result.assets[0]);
        }
    };

    const handleBrowseGallery = async () => {
        const permitted = await requestGalleryPermission();
        if (!permitted) {
            Alert.alert("Permission required", "Photos permission is needed to select an image.");
            return;
        }
        const result = await launchImageLibrary({ mediaType: "photo" });
        if (result?.didCancel) return;
        if (result?.errorCode) {
            Alert.alert("Gallery error", result.errorMessage || result.errorCode);
            return;
        }
        if (result.assets && result.assets.length > 0) {
            await processImage(result.assets[0]);
        }
    };

    return (
        <View style={styles.container}>
            {/* Preview Box */}
            <View style={styles.previewBox}>
                {isCompressing ? (
                    <View style={styles.compressionContainer}>
                        <ActivityIndicator size="large" color={colors.primary} />
                        <Text style={styles.compressionText}>Compressing image...</Text>
                    </View>
                ) : image ? (
                    <Image source={{ uri: image.uri }} style={styles.image} />
                ) : (
                    <Text style={styles.placeholder}>ID Front Preview</Text>
                )}
            </View>

            {/* Photo buttons */}
            <View style={styles.photoButtonsRow}>
                <TouchableOpacity
                    style={[styles.actionButton, isCompressing && styles.disabledButton]}
                    onPress={handleTakePhoto}
                    disabled={isCompressing}
                >
                    <Text style={styles.actionButtonText}>Take Photo</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.actionButton, isCompressing && styles.disabledButton]}
                    onPress={handleBrowseGallery}
                    disabled={isCompressing}
                >
                    <Text style={styles.actionButtonText}>Browse Gallery</Text>
                </TouchableOpacity>
            </View>

            {/* Navigation buttons */}
            <View style={styles.navRow}>
                <TouchableOpacity style={styles.navButtonOutline} onPress={onPrevious}>
                    <Text style={styles.navButtonTextOutline}>← Previous</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.navButtonFilled}
                    onPress={() => onNext(image || undefined)}
                >
                    <Text style={styles.navButtonText}>Next →</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
};

export default IdFrontCapture;

const styles = StyleSheet.create({
    container: {
        flex: 1,
        padding: 20,
        justifyContent: "flex-start",
        alignItems: "center",
    },
    previewBox: {
        width: "100%",
        aspectRatio: 1.586, // ID card ratio
        backgroundColor: "#f5f5f5",
        borderRadius: 12,
        justifyContent: "center",
        alignItems: "center",
        marginBottom: 20,
        padding: 8,
        borderWidth: 1,
        borderColor: "#ddd",
    },

    image: {
        width: "100%",
        height: "100%",
        borderRadius: 12,
        resizeMode: "contain", // ✅ preserves full image
    },

    placeholder: {
        color: "#aaa",
        fontSize: 16,
    },
    photoButtonsRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        width: "100%",
        marginBottom: 40,
    },
    actionButton: {
        flex: 1,
        backgroundColor: colors.primary,
        paddingVertical: 12,
        marginHorizontal: 5,
        borderRadius: radii.xl,
        alignItems: "center",
    },
    actionButtonText: {
        color: colors.textOnPrimary,
        fontSize: 14,
        fontWeight: "600",
    },
    disabledButton: {
        opacity: 0.55,
    },
    navRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        width: "100%",
    },
    navButtonOutline: {
        flex: 1,
        borderWidth: 1.5,
        borderColor: colors.primary,
        paddingVertical: 12,
        marginRight: 5,
        borderRadius: radii.xl,
        alignItems: "center",
    },
    navButtonFilled: {
        flex: 1,
        backgroundColor: colors.primary,
        paddingVertical: 12,
        marginLeft: 5,
        borderRadius: radii.xl,
        alignItems: "center",
    },
    navButtonText: {
        color: colors.textOnPrimary,
        fontSize: 14,
        fontWeight: "600",
    },
    navButtonTextOutline: {
        color: colors.primary,
        fontSize: 14,
        fontWeight: "600",
    },
    compressionContainer: {
        alignItems: "center",
        justifyContent: "center",
        flex: 1,
    },
    compressionText: {
        marginTop: 10,
        color: colors.primary,
        fontSize: 14,
        fontWeight: "500",
    },
});
