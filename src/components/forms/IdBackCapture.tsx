import React, { useState } from "react";
import { View, Text, Image, StyleSheet, TouchableOpacity, Platform, PermissionsAndroid, Alert, ActivityIndicator } from "react-native";
import { launchCamera, launchImageLibrary, Asset } from "react-native-image-picker";
import { globalStyles } from "../../styles";
import { prepareDocumentImage, validateImageSize } from "../utils/imageCompression";
import { colors } from "../../theme/designTokens";

interface Props {
    onPrevious: () => void;
    onNext: (image?: Asset) => void;
    initialImage?: Asset | null;
}

const IdBackCapture: React.FC<Props> = ({ onPrevious, onNext, initialImage }) => {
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
        <View style={globalStyles.container}>
            {/* Preview Box */}
            <View style={globalStyles.previewBox}>
                {isCompressing ? (
                    <View style={styles.compressionContainer}>
                        <ActivityIndicator size="large" color={colors.primary} />
                        <Text style={styles.compressionText}>Compressing image...</Text>
                    </View>
                ) : image ? (
                    <Image source={{ uri: image.uri }} style={globalStyles.image} />
                ) : (
                    <Text style={globalStyles.placeholder}>ID Back Preview</Text>
                )}
            </View>

            {/* Photo buttons */}
            <View style={globalStyles.photoButtonsRow}>
                <TouchableOpacity
                    style={[globalStyles.actionButton, isCompressing && styles.disabledButton]}
                    onPress={handleTakePhoto}
                    disabled={isCompressing}
                >
                    <Text style={[globalStyles.actionButtonText]}>Take Photo</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={[globalStyles.actionButton, isCompressing && styles.disabledButton]}
                    onPress={handleBrowseGallery}
                    disabled={isCompressing}
                >
                    <Text style={globalStyles.actionButtonText}>Browse Gallery</Text>
                </TouchableOpacity>
            </View>

            {/* Navigation buttons */}
            <View style={globalStyles.navRow}>
                <TouchableOpacity style={globalStyles.navButtonOutline} onPress={onPrevious}>
                    <Text style={globalStyles.navButtonTextOutline}>← Previous</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={globalStyles.navButtonFilled}
                    onPress={() => onNext(image || undefined)}
                >
                    <Text style={globalStyles.navButtonText}>Next →</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
};

const styles = StyleSheet.create({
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
    disabledButton: {
        opacity: 0.55,
    },
});

export default IdBackCapture;