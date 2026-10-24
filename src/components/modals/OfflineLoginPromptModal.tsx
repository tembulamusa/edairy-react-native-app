import React from "react";
import {
    ActivityIndicator,
    Modal,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import { colors, radii, spacing } from "../../theme/designTokens";

type OfflineLoginPromptModalProps = {
    visible: boolean;
    hasCachedCredentials: boolean;
    busy?: boolean;
    onLoginOffline: () => void;
    onGoOffline: () => void;
    onCancel: () => void;
};

/**
 * Shown when remote login cannot reach the server.
 * Offers offline login (when local credentials exist) and a go-offline path.
 */
export default function OfflineLoginPromptModal({
    visible,
    hasCachedCredentials,
    busy = false,
    onLoginOffline,
    onGoOffline,
    onCancel,
}: OfflineLoginPromptModalProps) {
    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={busy ? undefined : onCancel}
        >
            <View style={styles.overlay}>
                <View style={styles.card}>
                    <View style={styles.iconWrap}>
                        <MaterialIcons name="cloud-off" size={36} color={colors.primary} />
                    </View>

                    <Text style={styles.title}>Server unreachable</Text>
                    <Text style={styles.message}>
                        We could not reach the remote server. To keep working on this device,
                        sign in offline with saved credentials, or turn off Wi‑Fi and mobile
                        data so offline mode can continue.
                    </Text>

                    {!hasCachedCredentials ? (
                        <Text style={styles.hint}>
                            No saved credentials were found on this device. You need a prior
                            successful online sign-in here before offline login is available.
                        </Text>
                    ) : null}

                    {busy ? (
                        <ActivityIndicator
                            size="large"
                            color={colors.primary}
                            style={styles.spinner}
                        />
                    ) : (
                        <View style={styles.actions}>
                            {hasCachedCredentials ? (
                                <TouchableOpacity
                                    style={styles.primaryButton}
                                    onPress={onLoginOffline}
                                    activeOpacity={0.85}
                                >
                                    <Text style={styles.primaryButtonText}>Login offline</Text>
                                </TouchableOpacity>
                            ) : null}

                            <TouchableOpacity
                                style={
                                    hasCachedCredentials
                                        ? styles.secondaryButton
                                        : styles.primaryButton
                                }
                                onPress={onGoOffline}
                                activeOpacity={0.85}
                            >
                                <Text
                                    style={
                                        hasCachedCredentials
                                            ? styles.secondaryButtonText
                                            : styles.primaryButtonText
                                    }
                                >
                                    Go offline
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.cancelButton}
                                onPress={onCancel}
                                activeOpacity={0.7}
                            >
                                <Text style={styles.cancelButtonText}>Cancel</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: spacing.xl,
    },
    card: {
        width: "100%",
        maxWidth: 400,
        backgroundColor: colors.cardBg,
        borderRadius: radii.lg,
        padding: spacing.xxl,
        alignItems: "center",
    },
    iconWrap: {
        width: 72,
        height: 72,
        borderRadius: 36,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: spacing.lg,
    },
    title: {
        fontSize: 20,
        fontWeight: "700",
        color: colors.textPrimary,
        textAlign: "center",
        marginBottom: spacing.sm,
    },
    message: {
        fontSize: 15,
        lineHeight: 22,
        color: colors.textSecondary,
        textAlign: "center",
        marginBottom: spacing.md,
    },
    hint: {
        fontSize: 13,
        lineHeight: 18,
        color: colors.warning,
        textAlign: "center",
        marginBottom: spacing.md,
    },
    spinner: {
        marginTop: spacing.md,
    },
    actions: {
        width: "100%",
        marginTop: spacing.sm,
        gap: spacing.sm,
    },
    primaryButton: {
        backgroundColor: colors.primary,
        borderRadius: radii.pill,
        paddingVertical: 13,
        alignItems: "center",
    },
    primaryButtonText: {
        color: colors.textOnPrimary,
        fontSize: 15,
        fontWeight: "600",
    },
    secondaryButton: {
        backgroundColor: "transparent",
        borderWidth: 1.5,
        borderColor: colors.primary,
        borderRadius: radii.pill,
        paddingVertical: 13,
        alignItems: "center",
    },
    secondaryButtonText: {
        color: colors.primary,
        fontSize: 15,
        fontWeight: "600",
    },
    cancelButton: {
        paddingVertical: 12,
        alignItems: "center",
    },
    cancelButtonText: {
        color: colors.textSecondary,
        fontSize: 15,
        fontWeight: "500",
    },
});
