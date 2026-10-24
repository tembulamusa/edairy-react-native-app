import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    TextInput,
    Alert,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    Share,
} from "react-native";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import {
    buildCashoutReceiptText,
    cashoutRequiresOtp,
    CashoutType,
    confirmCashoutOtp,
    fetchMemberCreditLimit,
    getCashoutConfirmedMessage,
    getCashoutTypeLabel,
    requestCashoutOtp,
    resolveCashoutReference,
    submitCashoutRequest,
} from "../../services/cashoutService";
import { getCashoutMemberLabel } from "../../services/cashoutReferenceData";
import { printReceiptWithPrinter } from "../utils/printReceipt";
import { colors } from "../../theme/designTokens";

export type CashoutSubmitStage = "requested" | "confirmed";

type CashoutFormModalProps = {
    selectedMember: any;
    visible: boolean;
    memberId: number;
    /** Called when the request is created ("requested") and again after OTP acceptance ("confirmed"). */
    onSubmit?: (data: { cashout: Record<string, any>; stage: CashoutSubmitStage }) => void;
    onClose: () => void;
};

type Step = "type" | "amount" | "otp" | "receipt";

const MIN_CASHOUT = 1000;
const OTP_RESEND_COOLDOWN_SECONDS = 30;

const CASHOUT_OPTIONS: Array<{
    type: CashoutType;
    title: string;
    description: string;
    icon: string;
}> = [
    {
        type: "dbu",
        title: "From DBU",
        description: "Cashout from the member DBU balance. The member confirms it with an OTP.",
        icon: "account-balance",
    },
    {
        type: "loan",
        title: "Loan",
        description: "Request a loan for the member. The member confirms it with an OTP.",
        icon: "request-quote",
    },
    {
        type: "cash",
        title: "Cash",
        description: "Cash payout with OTP confirmation from the farmer.",
        icon: "payments",
    },
];

const CashoutFormModal: React.FC<CashoutFormModalProps> = ({
    selectedMember,
    memberId,
    visible,
    onSubmit,
    onClose,
}) => {
    const [step, setStep] = useState<Step>("type");
    const [cashoutType, setCashoutType] = useState<CashoutType | null>(null);
    const [amount, setAmount] = useState("");
    const [memberLimit, setMemberLimit] = useState<number | null>(null);
    const [loading, setLoading] = useState(false);
    const [fetchingLimit, setFetchingLimit] = useState(false);
    const [errors, setErrors] = useState<string[]>([]);
    const [otp, setOtp] = useState("");
    const [otpMessage, setOtpMessage] = useState("");
    const [otpSent, setOtpSent] = useState(false);
    const [resendCooldown, setResendCooldown] = useState(0);
    const [otpConfirmed, setOtpConfirmed] = useState(false);
    const [createdCashout, setCreatedCashout] = useState<Record<string, any> | null>(null);
    const [receiptText, setReceiptText] = useState("");
    const inFlightRef = useRef(false);

    const resolvedMemberId = selectedMember?.member_id ?? memberId;
    const memberPhone =
        selectedMember?.primary_phone ||
        selectedMember?.phone ||
        createdCashout?.phone ||
        "";
    const memberName = useMemo(
        () => getCashoutMemberLabel(selectedMember || { id: memberId }),
        [selectedMember, memberId]
    );

    useEffect(() => {
        if (!visible) {
            return;
        }

        setStep("type");
        setCashoutType(null);
        setAmount("");
        setErrors([]);
        setOtp("");
        setOtpMessage("");
        setOtpSent(false);
        setResendCooldown(0);
        setOtpConfirmed(false);
        setCreatedCashout(null);
        setReceiptText("");

        const loadLimit = async () => {
            if (!resolvedMemberId) {
                return;
            }

            setFetchingLimit(true);
            try {
                const limit = await fetchMemberCreditLimit(resolvedMemberId);
                setMemberLimit(limit);
            } catch (error) {
                console.error("[CashoutFormModal] Failed to fetch credit limit:", error);
                setMemberLimit(null);
            } finally {
                setFetchingLimit(false);
            }
        };

        void loadLimit();
    }, [visible, resolvedMemberId]);

    useEffect(() => {
        if (resendCooldown <= 0) {
            return;
        }
        const timer = setTimeout(() => setResendCooldown((value) => value - 1), 1000);
        return () => clearTimeout(timer);
    }, [resendCooldown]);

    /** Serialize network actions so double taps can't create duplicate requests. */
    const runExclusive = async (action: () => Promise<void>) => {
        if (inFlightRef.current) {
            return;
        }
        inFlightRef.current = true;
        setLoading(true);
        try {
            await action();
        } finally {
            inFlightRef.current = false;
            setLoading(false);
        }
    };

    const validateAmount = (): boolean => {
        if (!amount.trim()) {
            Alert.alert("Error", "Please enter an amount.");
            return false;
        }

        const amountValue = parseFloat(amount);
        if (Number.isNaN(amountValue)) {
            Alert.alert("Error", "Please enter a valid amount.");
            return false;
        }

        if (amountValue < MIN_CASHOUT) {
            Alert.alert(
                "Amount Too Low",
                `The minimum cashout amount is ${MIN_CASHOUT} KES.`
            );
            return false;
        }

        if (memberLimit !== null && amountValue > memberLimit) {
            Alert.alert(
                "Limit Exceeded",
                `The amount exceeds the credit limit of ${memberLimit.toFixed(2)} KES.`
            );
            return false;
        }

        return true;
    };

    const buildReceipt = async (
        loan: Record<string, any>,
        type: CashoutType,
        statusLabel: string,
        footerNote?: string
    ) => {
        const text = await buildCashoutReceiptText({
            memberName,
            memberPhone,
            amount: String(loan?.amount ?? amount),
            cashoutType: type,
            reference: resolveCashoutReference(loan),
            statusLabel,
            createdAt: new Date().toISOString(),
            footerNote,
        });
        setReceiptText(text);
        setStep("receipt");
    };

    const sendOtp = async (cashout: Record<string, any>, isResend: boolean) => {
        const cashoutUuid = resolveCashoutReference(cashout);
        if (!cashoutUuid || cashoutUuid === "N/A") {
            setErrors(["The request was created but its reference is missing, so no OTP could be sent."]);
            return;
        }

        setOtpMessage(
            isResend
                ? "Resending OTP..."
                : "Sending OTP to the member's registered phone..."
        );
        const otpResult = await requestCashoutOtp(cashoutUuid);

        if (otpResult.success) {
            setOtpSent(true);
            setResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
            setOtpMessage(
                otpResult.message ||
                    `OTP sent to ${memberPhone || "the member's registered number"}.`
            );
            return;
        }

        setOtpMessage("");
        setErrors([
            otpResult.message || "Failed to send OTP.",
            ...(otpResult.errors || []),
        ]);
    };

    const handleSubmitRequest = () => {
        if (!cashoutType || !validateAmount()) {
            return;
        }

        void runExclusive(async () => {
            setErrors([]);
            try {
                const result = await submitCashoutRequest({
                    memberId: resolvedMemberId,
                    amount,
                    cashoutType,
                });

                if (!result.success || !result.loan) {
                    setErrors([
                        result.errorMessage || "Failed to submit cashout request.",
                        ...(result.errors || []),
                    ]);
                    return;
                }

                setCreatedCashout(result.loan);
                onSubmit?.({ cashout: result.loan, stage: "requested" });

                if (cashoutRequiresOtp(cashoutType)) {
                    setOtp("");
                    setStep("otp");
                    await sendOtp(result.loan, false);
                    return;
                }

                await buildReceipt(
                    result.loan,
                    cashoutType,
                    "Submitted - pending confirmation"
                );
            } catch (error) {
                console.error("[CashoutFormModal] Submit failed:", error);
                setErrors(["Failed to send the request. Please try again."]);
            }
        });
    };

    const handleConfirmOtp = () => {
        if (!createdCashout || !cashoutType) {
            return;
        }

        const trimmedOtp = otp.trim();
        if (!/^\d{6}$/.test(trimmedOtp)) {
            setErrors(["OTP must be exactly 6 digits."]);
            return;
        }

        const cashoutUuid = resolveCashoutReference(createdCashout);
        if (!cashoutUuid || cashoutUuid === "N/A") {
            setErrors(["Invalid request reference for OTP confirmation."]);
            return;
        }

        void runExclusive(async () => {
            setErrors([]);
            try {
                const result = await confirmCashoutOtp({ cashoutUuid, otp: trimmedOtp });

                if (!result.success) {
                    setErrors([
                        result.message || "Failed to confirm OTP.",
                        ...(result.errors || []),
                        ...(result.networkError
                            ? []
                            : ["Check the code and try again, or resend a new OTP."]),
                    ]);
                    return;
                }

                setOtpConfirmed(true);
                setOtpMessage("");
                onSubmit?.({ cashout: createdCashout, stage: "confirmed" });

                await buildReceipt(
                    createdCashout,
                    cashoutType,
                    cashoutType === "loan"
                        ? "Accepted - funds being sent"
                        : cashoutType === "dbu"
                          ? "Accepted - payout from DBU"
                          : "OTP confirmed - pending final approval",
                    cashoutType === "loan"
                        ? "Funds will be sent shortly."
                        : cashoutType === "dbu"
                          ? "Payout will be processed shortly."
                          : undefined
                );
            } catch (error) {
                console.error("[CashoutFormModal] OTP confirm failed:", error);
                setErrors(["Failed to confirm OTP. Please try again."]);
            }
        });
    };

    const handleResendOtp = () => {
        if (!createdCashout || resendCooldown > 0) {
            return;
        }

        void runExclusive(async () => {
            setErrors([]);
            setOtp("");
            await sendOtp(createdCashout, otpSent);
        });
    };

    const handleShareReceipt = async () => {
        if (!receiptText) {
            return;
        }

        try {
            await Share.share({ message: receiptText, title: "Cashout Receipt" });
        } catch (error) {
            console.error("[CashoutFormModal] Share receipt failed:", error);
        }
    };

    const handlePrintReceipt = () => {
        if (!receiptText) {
            return;
        }

        void runExclusive(async () => {
            try {
                const printed = await printReceiptWithPrinter(receiptText);
                if (!printed) {
                    Alert.alert(
                        "Printer unavailable",
                        "Could not print automatically. You can share the receipt instead."
                    );
                }
            } catch (error) {
                console.error("[CashoutFormModal] Print receipt failed:", error);
                Alert.alert("Print Error", "Failed to print receipt.");
            }
        });
    };

    /** Leaving the OTP step keeps the request pending; it can be accepted later from the cashouts list. */
    const confirmLeaveOtpStep = () => {
        Alert.alert(
            "Leave without confirming?",
            "The request has been created but is not confirmed yet. The member can confirm it later from the Cashouts list using a new OTP.",
            [
                { text: "Stay", style: "cancel" },
                { text: "Leave", style: "destructive", onPress: onClose },
            ]
        );
    };

    const handleRequestClose = () => {
        if (loading) {
            return;
        }
        if (step === "otp") {
            confirmLeaveOtpStep();
            return;
        }
        onClose();
    };

    const renderTypeStep = () => (
        <>
            <Text style={styles.sectionHint}>Choose how this cashout should be processed.</Text>
            {CASHOUT_OPTIONS.map((option) => {
                const selected = cashoutType === option.type;
                return (
                    <TouchableOpacity
                        key={option.type}
                        style={[styles.typeCard, selected && styles.typeCardSelected]}
                        onPress={() => setCashoutType(option.type)}
                    >
                        <View style={styles.typeCardHeader}>
                            <MaterialIcons
                                name={option.icon}
                                size={22}
                                color={selected ? colors.primary : "#64748b"}
                            />
                            <Text
                                style={[
                                    styles.typeCardTitle,
                                    selected && styles.typeCardTitleSelected,
                                ]}
                            >
                                {option.title}
                            </Text>
                        </View>
                        <Text style={styles.typeCardDescription}>{option.description}</Text>
                    </TouchableOpacity>
                );
            })}
        </>
    );

    const renderAmountStep = () => (
        <>
            <View style={styles.infoContainer}>
                <Text style={styles.infoLabel}>Cashout type</Text>
                <Text style={styles.infoValue}>
                    {cashoutType ? getCashoutTypeLabel(cashoutType) : "-"}
                </Text>
            </View>
            <View style={styles.infoContainer}>
                <Text style={styles.infoLabel}>Credit limit</Text>
                <Text style={styles.infoValue}>
                    {fetchingLimit
                        ? "Loading..."
                        : memberLimit !== null
                          ? `${memberLimit.toFixed(2)} KES`
                          : "N/A"}
                </Text>
            </View>
            {memberPhone ? (
                <Text style={styles.phoneHint}>Registered phone: {memberPhone}</Text>
            ) : null}
            <Text style={styles.label}>Enter amount</Text>
            <TextInput
                style={styles.input}
                placeholder="Enter amount"
                keyboardType="numeric"
                value={amount}
                onChangeText={setAmount}
                editable={!loading}
            />
            {cashoutType && cashoutRequiresOtp(cashoutType) ? (
                <Text style={styles.sectionHint}>
                    After the request is accepted, an OTP will be sent to the member's phone to
                    confirm it.
                </Text>
            ) : (
                <Text style={styles.sectionHint}>
                    This request will remain pending until it is confirmed later.
                </Text>
            )}
        </>
    );

    const renderOtpStep = () => (
        <>
            <View style={styles.stepBanner}>
                <MaterialIcons name="check-circle" size={18} color={colors.successDark} />
                <Text style={styles.stepBannerText}>
                    {cashoutType === "loan"
                        ? "Loan request accepted."
                        : cashoutType === "dbu"
                          ? "DBU cashout request accepted."
                          : "Cashout request accepted."}{" "}
                    Enter the OTP sent to the member to confirm.
                </Text>
            </View>
            <View style={styles.infoContainer}>
                <Text style={styles.infoLabel}>Amount</Text>
                <Text style={styles.infoValue}>{amount} KES</Text>
            </View>
            <View style={styles.infoContainer}>
                <Text style={styles.infoLabel}>Member phone</Text>
                <Text style={styles.infoValue}>{memberPhone || "Not available"}</Text>
            </View>
            {otpMessage ? <Text style={styles.messageText}>{otpMessage}</Text> : null}
            <Text style={styles.label}>Enter OTP</Text>
            <TextInput
                style={styles.input}
                placeholder="6-digit OTP"
                keyboardType="number-pad"
                maxLength={6}
                value={otp}
                onChangeText={(value) => setOtp(value.replace(/\D/g, ""))}
                editable={!loading}
            />
            <TouchableOpacity
                onPress={handleResendOtp}
                disabled={loading || resendCooldown > 0}
            >
                <Text
                    style={[
                        styles.linkText,
                        (loading || resendCooldown > 0) && styles.linkTextDisabled,
                    ]}
                >
                    {resendCooldown > 0
                        ? `Resend OTP in ${resendCooldown}s`
                        : otpSent
                          ? "Resend OTP"
                          : "Send OTP"}
                </Text>
            </TouchableOpacity>
        </>
    );

    const renderReceiptStep = () => (
        <>
            {otpConfirmed && cashoutType ? (
                <View style={styles.successBox}>
                    <MaterialIcons name="check-circle" size={40} color={colors.successDark} />
                    <Text style={styles.successTitle}>
                        {cashoutType === "loan"
                            ? "Loan Confirmed"
                            : cashoutType === "dbu"
                              ? "DBU Cashout Confirmed"
                              : "Cashout Confirmed"}
                    </Text>
                    <Text style={styles.successMessage}>
                        {getCashoutConfirmedMessage(cashoutType, memberPhone)}
                    </Text>
                </View>
            ) : (
                <Text style={styles.sectionHint}>
                    Cashout recorded. The farmer should keep this receipt. Final approval is still
                    pending.
                </Text>
            )}
            <ScrollView style={styles.receiptBox} nestedScrollEnabled>
                <Text style={styles.receiptText}>{receiptText}</Text>
            </ScrollView>
            <View style={styles.receiptActions}>
                <TouchableOpacity
                    style={styles.shareButton}
                    onPress={handlePrintReceipt}
                    disabled={loading}
                >
                    <MaterialIcons name="print" size={18} color={colors.primary} />
                    <Text style={styles.shareButtonText}>Print Receipt</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.shareButton}
                    onPress={handleShareReceipt}
                    disabled={loading}
                >
                    <MaterialIcons name="share" size={18} color={colors.primary} />
                    <Text style={styles.shareButtonText}>Share Receipt</Text>
                </TouchableOpacity>
            </View>
        </>
    );

    const titleByStep: Record<Step, string> = {
        type: "Request Cashout",
        amount: cashoutType === "loan" ? "Enter Loan Amount" : "Enter Cashout Amount",
        otp: "Confirm with OTP",
        receipt: otpConfirmed ? "Request Confirmed" : "Cashout Receipt",
    };

    const handlePrimaryAction = () => {
        if (step === "type") {
            if (!cashoutType) {
                Alert.alert("Select type", "Please choose DBU, Loan, or Cash.");
                return;
            }
            setErrors([]);
            setStep("amount");
            return;
        }

        if (step === "amount") {
            handleSubmitRequest();
            return;
        }

        if (step === "otp") {
            handleConfirmOtp();
            return;
        }

        onClose();
    };

    const handleSecondaryAction = () => {
        if (step === "amount") {
            setErrors([]);
            setStep("type");
            return;
        }

        if (step === "otp") {
            confirmLeaveOtpStep();
            return;
        }

        onClose();
    };

    const primaryLabel =
        step === "type"
            ? "Next"
            : step === "amount"
              ? cashoutType === "loan"
                  ? "Request Loan"
                  : "Proceed"
              : step === "otp"
                ? "Confirm OTP"
                : "Done";

    const secondaryLabel =
        step === "receipt" ? "Close" : step === "type" || step === "otp" ? "Cancel" : "Back";

    const primaryDisabled =
        loading ||
        fetchingLimit ||
        (step === "otp" && otp.trim().length !== 6);

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            onRequestClose={handleRequestClose}
        >
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
                <View style={styles.modalOverlay}>
                    <ScrollView
                        contentContainerStyle={styles.scrollContent}
                        keyboardShouldPersistTaps="handled"
                    >
                        <View style={styles.modalContent}>
                            <View style={styles.titleSection}>
                                <Text style={styles.modalTitle}>{titleByStep[step]}</Text>
                            </View>

                            <View style={styles.contentSection}>
                                {step === "type" && renderTypeStep()}
                                {step === "amount" && renderAmountStep()}
                                {step === "otp" && renderOtpStep()}
                                {step === "receipt" && renderReceiptStep()}

                                {loading ? (
                                    <ActivityIndicator
                                        size="small"
                                        color={colors.primary}
                                        style={{ marginVertical: 10 }}
                                    />
                                ) : null}

                                {errors.length > 0 ? (
                                    <View style={styles.errorContainer}>
                                        {errors.map((err, idx) => (
                                            <Text key={idx} style={styles.errorText}>
                                                {err}
                                            </Text>
                                        ))}
                                    </View>
                                ) : null}

                                <View style={styles.modalActions}>
                                    <TouchableOpacity
                                        style={[
                                            styles.modalButton,
                                            styles.secondaryButton,
                                            loading && styles.buttonDisabled,
                                        ]}
                                        onPress={handleSecondaryAction}
                                        disabled={loading}
                                    >
                                        <Text style={styles.modalButtonText}>{secondaryLabel}</Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        style={[
                                            styles.modalButton,
                                            styles.primaryButton,
                                            primaryDisabled && styles.buttonDisabled,
                                        ]}
                                        onPress={handlePrimaryAction}
                                        disabled={primaryDisabled}
                                    >
                                        <Text style={styles.modalButtonText}>{primaryLabel}</Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                        </View>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

export default CashoutFormModal;

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.5)",
        justifyContent: "center",
        alignItems: "center",
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: "center",
        padding: 16,
    },
    modalContent: {
        width: "100%",
        maxWidth: 520,
        backgroundColor: "#fff",
        borderRadius: 16,
        overflow: "hidden",
        alignSelf: "center",
    },
    titleSection: {
        backgroundColor: colors.primary,
        paddingVertical: 20,
        paddingHorizontal: 24,
    },
    modalTitle: {
        fontSize: 22,
        fontWeight: "700",
        color: "#fff",
        textAlign: "center",
    },
    contentSection: {
        padding: 24,
    },
    sectionHint: {
        fontSize: 14,
        color: "#64748b",
        marginBottom: 16,
        lineHeight: 20,
    },
    typeCard: {
        borderWidth: 1,
        borderColor: "#d1d5db",
        borderRadius: 12,
        padding: 14,
        marginBottom: 12,
        backgroundColor: "#f9fafb",
    },
    typeCardSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primaryLight,
    },
    typeCardHeader: {
        flexDirection: "row",
        alignItems: "center",
        marginBottom: 6,
        gap: 8,
    },
    typeCardTitle: {
        fontSize: 16,
        fontWeight: "700",
        color: "#374151",
    },
    typeCardTitleSelected: {
        color: colors.primary,
    },
    typeCardDescription: {
        fontSize: 13,
        color: "#64748b",
        lineHeight: 18,
    },
    input: {
        borderWidth: 1,
        borderColor: "#d1d5db",
        borderRadius: 8,
        padding: 14,
        marginTop: 8,
        marginBottom: 12,
        fontSize: 16,
        backgroundColor: "#f9fafb",
    },
    modalActions: {
        flexDirection: "row",
        justifyContent: "space-between",
        marginTop: 20,
        gap: 12,
    },
    modalButton: {
        flex: 1,
        paddingVertical: 14,
        borderRadius: 8,
        alignItems: "center",
    },
    primaryButton: {
        backgroundColor: colors.primary,
    },
    secondaryButton: {
        backgroundColor: "#6b7280",
    },
    buttonDisabled: {
        opacity: 0.55,
    },
    modalButtonText: {
        color: "#fff",
        fontWeight: "600",
        fontSize: 16,
    },
    label: {
        fontSize: 16,
        fontWeight: "500",
        color: "#374151",
        marginBottom: 8,
    },
    infoContainer: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        backgroundColor: "#f3f4f6",
        padding: 12,
        borderRadius: 8,
        marginBottom: 12,
    },
    infoLabel: {
        fontSize: 15,
        fontWeight: "500",
        color: "#6b7280",
    },
    infoValue: {
        fontSize: 16,
        fontWeight: "700",
        color: colors.primary,
    },
    phoneHint: {
        fontSize: 13,
        color: "#64748b",
        marginBottom: 12,
    },
    errorContainer: {
        marginTop: 8,
    },
    errorText: {
        color: "#dc2626",
        fontSize: 14,
        marginBottom: 4,
    },
    messageText: {
        color: colors.primary,
        fontSize: 14,
        marginBottom: 12,
    },
    linkText: {
        color: colors.primary,
        textAlign: "right",
        textDecorationLine: "underline",
        marginBottom: 8,
    },
    linkTextDisabled: {
        color: colors.textMuted,
        textDecorationLine: "none",
    },
    stepBanner: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 8,
        backgroundColor: "#F0FDF4",
        borderColor: "#BBF7D0",
        borderWidth: 1,
        borderRadius: 8,
        padding: 12,
        marginBottom: 12,
    },
    stepBannerText: {
        flex: 1,
        color: "#166534",
        fontSize: 14,
        lineHeight: 20,
    },
    successBox: {
        alignItems: "center",
        backgroundColor: "#F0FDF4",
        borderColor: "#BBF7D0",
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
        marginBottom: 16,
    },
    successTitle: {
        fontSize: 18,
        fontWeight: "700",
        color: colors.successDark,
        marginTop: 8,
    },
    successMessage: {
        fontSize: 15,
        color: "#15803D",
        textAlign: "center",
        marginTop: 6,
        lineHeight: 21,
    },
    receiptBox: {
        maxHeight: 260,
        borderWidth: 1,
        borderColor: "#d1d5db",
        borderRadius: 8,
        backgroundColor: "#f9fafb",
        padding: 12,
        marginBottom: 12,
    },
    receiptText: {
        fontFamily: Platform.OS === "ios" ? "Courier" : "monospace",
        fontSize: 12,
        color: "#111827",
        lineHeight: 18,
    },
    receiptActions: {
        flexDirection: "row",
        gap: 10,
    },
    shareButton: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        paddingVertical: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.primary,
        backgroundColor: colors.primaryLight,
    },
    shareButtonText: {
        color: colors.primary,
        fontWeight: "600",
        fontSize: 15,
    },
});
