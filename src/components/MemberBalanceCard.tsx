import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from "react-native";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import { colors, radii, shadows, spacing } from "../theme/designTokens";
import type { MemberBalances } from "../services/memberBalanceService";

export type MemberBalanceRow = {
    key: string;
    label: string;
    value: number | null | undefined;
    unit: "KES" | "KG";
    /** Text shown instead of the formatted value (e.g. "KES 16,096.43 / 20,120.54"). */
    display?: string;
};

type MemberBalanceCardProps = {
    rows: MemberBalanceRow[];
    balances: MemberBalances | null;
    refreshing: boolean;
    error?: string | null;
    onRefresh: () => void;
    actionLabel?: string;
    actionIcon?: string;
    onActionPress?: () => void;
    /** Render the action greyed out; pressing it still calls onActionPress (e.g. to explain why). */
    actionDisabled?: boolean;
    /** Short note under the action, e.g. why it is disabled. */
    actionNote?: string | null;
    /** Makes the note pressable (e.g. to show full details). */
    onActionNotePress?: () => void;    /** Optional link under the values, e.g. "How is this calculated?". */
    infoLabel?: string;
    onInfoPress?: () => void;
};

function formatValue(value: number | null | undefined, unit: "KES" | "KG"): string {
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
        return "N/A";
    }
    return `${Number(value).toFixed(2)} ${unit}`;
}

function formatUpdatedAt(updatedAt: string | null | undefined): string {
    if (!updatedAt) {
        return "Not updated yet";
    }
    const date = new Date(updatedAt);
    const isToday = date.toDateString() === new Date().toDateString();
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return isToday ? `Updated ${time}` : `Updated ${date.toLocaleDateString()} ${time}`;
}

const MemberBalanceCard: React.FC<MemberBalanceCardProps> = ({
    rows,
    balances,
    refreshing,
    error,
    onRefresh,
    actionLabel,
    actionIcon = "account-balance-wallet",
    onActionPress,
    actionDisabled = false,
    actionNote,
    onActionNotePress,
    infoLabel,
    onInfoPress,
}) => {
    const hasValues = Boolean(balances?.updatedAt);

    return (
        <View style={styles.card}>
            <View style={styles.headerRow}>
                <View style={styles.headerText}>
                    <Text style={styles.title}>Member Balances</Text>
                    <Text style={styles.updatedText}>{formatUpdatedAt(balances?.updatedAt)}</Text>
                </View>
                <TouchableOpacity
                    style={[styles.refreshButton, refreshing && styles.refreshButtonDisabled]}
                    onPress={onRefresh}
                    disabled={refreshing}
                    accessibilityRole="button"
                    accessibilityLabel="Refresh member balances"
                >
                    {refreshing ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                        <MaterialIcons name="refresh" size={18} color={colors.primary} />
                    )}
                    <Text style={styles.refreshText}>
                        {refreshing ? "Updating..." : "Refresh"}
                    </Text>
                </TouchableOpacity>
            </View>

            {rows.map((row) => (
                <View key={row.key} style={styles.valueRow}>
                    <Text style={styles.valueLabel}>{row.label}</Text>
                    {refreshing && !hasValues ? (
                        <ActivityIndicator size="small" color={colors.primary} />
                    ) : (
                        <Text style={styles.value}>{row.display ?? formatValue(row.value, row.unit)}</Text>
                    )}
                </View>
            ))}

            {error ? (
                <View style={styles.errorRow}>
                    <MaterialIcons name="error-outline" size={16} color={colors.danger} />
                    <Text style={styles.errorText}>{error}</Text>
                </View>
            ) : null}

            {infoLabel && onInfoPress ? (
                <TouchableOpacity style={styles.infoRow} onPress={onInfoPress} accessibilityRole="button">
                    <MaterialIcons name="help-outline" size={14} color={colors.primary} />
                    <Text style={styles.infoText}>{infoLabel}</Text>
                </TouchableOpacity>
            ) : null}

            {actionLabel && onActionPress ? (
                <TouchableOpacity
                    style={[styles.actionButton, actionDisabled && styles.actionButtonDisabled]}
                    onPress={onActionPress}
                    accessibilityState={{ disabled: actionDisabled }}
                >
                    <MaterialIcons
                        name={actionDisabled ? "info-outline" : actionIcon}
                        size={18}
                        color={actionDisabled ? colors.disabledText : colors.textOnPrimary}
                    />
                    <Text style={[styles.actionText, actionDisabled && styles.actionTextDisabled]}>
                        {actionLabel}
                    </Text>
                </TouchableOpacity>
            ) : null}
            {actionLabel && actionNote ? (
                <TouchableOpacity
                    style={styles.actionNoteRow}
                    onPress={onActionNotePress}
                    disabled={!onActionNotePress}
                    accessibilityRole="button"
                    accessibilityHint="Shows why a cashout cannot be requested"
                >
                    <MaterialIcons name="info-outline" size={14} color={colors.warning} />
                    <Text style={styles.actionNote}>
                        {actionNote}
                        {onActionNotePress ? <Text style={styles.actionNoteLink}>  Details</Text> : null}
                    </Text>
                </TouchableOpacity>
            ) : null}
        </View>
    );
};

export default MemberBalanceCard;

const styles = StyleSheet.create({
    card: {
        width: "100%",
        backgroundColor: colors.cardBg,
        borderRadius: radii.md,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.lg,
        marginBottom: spacing.lg,
        ...shadows.soft,
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: spacing.md,
        gap: spacing.md,
    },
    headerText: {
        flex: 1,
    },
    title: {
        fontSize: 16,
        fontWeight: "700",
        color: colors.textPrimary,
    },
    updatedText: {
        fontSize: 12,
        color: colors.textSecondary,
        marginTop: 2,
    },
    refreshButton: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: radii.pill,
        borderWidth: 1.5,
        borderColor: colors.primary,
        backgroundColor: colors.primaryLight,
    },
    refreshButtonDisabled: {
        opacity: 0.7,
    },
    refreshText: {
        color: colors.primary,
        fontWeight: "600",
        fontSize: 13,
    },
    valueRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 16,
        backgroundColor: colors.pageBg,
        borderRadius: radii.sm,
        paddingVertical: 10,
        paddingHorizontal: spacing.md,
        marginBottom: spacing.sm,
    },
    valueLabel: {
        fontSize: 14,
        fontWeight: "500",
        color: colors.textSecondary,
        marginRight: 12,
    },
    value: {
        fontSize: 17,
        fontWeight: "700",
        color: colors.primary,
        flexShrink: 1,
        textAlign: "right",
    },
    errorRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 6,
        marginTop: spacing.xs,
    },
    errorText: {
        flex: 1,
        color: colors.danger,
        fontSize: 13,
    },
    actionButton: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
        backgroundColor: colors.primary,
        borderRadius: radii.pill,
        paddingVertical: 12,
        marginTop: spacing.md,
    },
    actionText: {
        color: colors.textOnPrimary,
        fontWeight: "600",
        fontSize: 15,
    },
    actionButtonDisabled: {
        backgroundColor: colors.disabledBg,
    },
    actionTextDisabled: {
        color: colors.disabledText,
    },
    infoRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        marginTop: spacing.sm,
        alignSelf: "flex-start",
        paddingVertical: 2,
    },
    infoText: {
        fontSize: 12,
        color: colors.primary,
        fontWeight: "600",
    },
    actionNoteRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        justifyContent: "center",
        gap: 6,
        marginTop: spacing.sm,
        paddingVertical: 4,
    },
    actionNote: {
        flexShrink: 1,
        fontSize: 12,
        color: colors.textSecondary,
        textAlign: "left",
    },
    actionNoteLink: {
        color: colors.primary,
        fontWeight: "600",
        textDecorationLine: "underline",
    },
});
