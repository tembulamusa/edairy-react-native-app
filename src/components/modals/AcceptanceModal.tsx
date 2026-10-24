import React, { useEffect, useRef, useState } from "react";
import {
    Modal,
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    TextInput,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
} from "react-native";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import SmsRetriever from "react-native-sms-retriever";
import {
    confirmCashoutOtp,
    getCashoutConfirmedMessage,
    requestCashoutOtp,
    resolveCashoutType,
} from "../../services/cashoutService";
import { colors } from "../../theme/designTokens";

const OTP_RESEND_COOLDOWN_SECONDS = 30;

type AcceptanceModalProps = {
    visible: boolean;
    amount: string;
    activeCashout: {
        id?: string;
        uuid?: string;
        repayment_amount?: string;
        customer_type?: string;
    } | null;
    phone?: string;
    payableAmount?: string;
    loanuid?: string;
    onSend?: () => void;
    /** Called after the OTP is accepted by the server. */
    onConfirmed?: () => void;
    onClose: () => void;
};

const AcceptanceModal: React.FC<AcceptanceModalProps> = ({
    visible,
    amount,
    activeCashout,
    phone,
    onSend,
    onConfirmed,
    onClose,
}) => {
    const [otp, setOtp] = useState("");
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const [errors, setErrors] = useState<string[]>([]);
    const [otpSent, setOtpSent] = useState(false);
    const [resendCooldown, setResendCooldown] = useState(0);
    const [confirmed, setConfirmed] = useState(false);
    const inFlightRef = useRef(false);
    // `user-loans` records default to loans when the type isn't returned.
    const cashoutType = resolveCashoutType(activeCashout) ?? "loan";
    const confirmedTitle =
        cashoutType === "dbu"
            ? "DBU Cashout Confirmed"
            : cashoutType === "cash"
              ? "Cashout Confirmed"
              : "Loan Confirmed";

    // 🟩 When modal opens, request OTP and start SMS listener
    useEffect(() => {
        setOtp("");
        setMessage("");
        setErrors([]);
        setOtpSent(false);
        setResendCooldown(0);
        setConfirmed(false);

        if (visible && activeCashout?.uuid) {
            handleRequestOtp(true);
            startSmsListener();
        } else {
            stopSmsListener();
        }
        return stopSmsListener;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible]);

    useEffect(() => {
        if (resendCooldown <= 0) {
            return;
        }
        const timer = setTimeout(() => setResendCooldown((value) => value - 1), 1000);
        return () => clearTimeout(timer);
    }, [resendCooldown]);

    // 🟩 SMS listening and auto-fill
    const startSmsListener = async () => {
        try {
            await SmsRetriever.startSmsRetriever();
            SmsRetriever.addSmsListener(event => {
                const msg = event.message || "";
                // ✅ Example: "Your DTB OTP is 123456"
                const otpMatch = msg.match(/\b\d{6}\b/);
                if (otpMatch) {
                    setOtp(otpMatch[0]);
                    setMessage("OTP auto-filled from SMS");
                }
                SmsRetriever.removeSmsListener();
            });
        } catch (error) {
            console.log("Error starting SMS retriever:", error);
        }
    };

    const stopSmsListener = () => {
        try {
            SmsRetriever.removeSmsListener();
        } catch (error) {
            console.log("Error removing SMS listener:", error);
        }
    };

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

    // 🔹 Request OTP
    const handleRequestOtp = (isInitial = false) => {
        if (!activeCashout?.uuid || (!isInitial && resendCooldown > 0)) return;
        const cashoutUuid = activeCashout.uuid;

        void runExclusive(async () => {
            setMessage(!isInitial && otpSent ? "Resending OTP..." : "Sending OTP...");
            setErrors([]);
            const result = await requestCashoutOtp(cashoutUuid);
            if (result.success) {
                setOtpSent(true);
                setResendCooldown(OTP_RESEND_COOLDOWN_SECONDS);
                setMessage("OTP has been sent to your phone. Enter and confirm to proceed.");
            } else {
                setMessage("");
                setErrors([result.message || "Failed to request OTP", ...(result.errors || [])]);
            }
        });
    };

    // 🔹 Confirm OTP
    const handleConfirmOtp = () => {
        const trimmedOtp = otp.trim();
        if (!/^\d{6}$/.test(trimmedOtp)) {
            setErrors(["OTP must be exactly 6 digits"]);
            return;
        }

        if (!activeCashout?.uuid) {
            setErrors(["Invalid cashout data. Please try again."]);
            return;
        }
        const cashoutUuid = activeCashout.uuid;

        void runExclusive(async () => {
            setMessage("");
            setErrors([]);
            const result = await confirmCashoutOtp({ cashoutUuid, otp: trimmedOtp });
            if (result.success) {
                setConfirmed(true);
                onConfirmed?.();
            } else {
                setErrors([
                    result.message || "Failed to confirm OTP",
                    ...(result.errors || []),
                    ...(result.networkError
                        ? []
                        : ["Check the code and try again, or resend a new OTP."]),
                ]);
            }
        });
    };

    const handleClose = () => {
        if (loading) return;
        if (confirmed) {
            onSend?.();
        }
        onClose();
    };

    const resendDisabled = loading || resendCooldown > 0;

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === "ios" ? "padding" : "height"}
                keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
            >
                <View style={styles.modalOverlay}>
                    <ScrollView
                        contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}
                        keyboardShouldPersistTaps="handled"
                    >
                        <View style={styles.modalContent}>
                            <View style={styles.titleSection}>
                                <Text style={styles.modalTitle}>
                                    {confirmed ? confirmedTitle : "Confirm Cashout"}
                                </Text>
                            </View>
                            <View style={styles.contentSection}>
                                <Text>Cashout amount: {amount} KES</Text>
                                <Text>Payable: {activeCashout?.repayment_amount || "---"} KES</Text>

                                {confirmed ? (
                                    <View style={styles.successBox}>
                                        <MaterialIcons name="check-circle" size={40} color={colors.successDark} />
                                        <Text style={styles.successMessage}>
                                            {getCashoutConfirmedMessage(cashoutType, phone)}
                                        </Text>
                                    </View>
                                ) : (
                                    <>
                                        {loading && <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 10 }} />}
                                        {message ? <Text style={styles.message}>{message}</Text> : null}
                                        {errors.map((err, idx) => (
                                            <Text key={idx} style={styles.errorText}>{err}</Text>
                                        ))}

                                        <TextInput
                                            style={styles.input}
                                            placeholder="Enter OTP"
                                            value={otp}
                                            onChangeText={(value) => setOtp(value.replace(/\D/g, ""))}
                                            keyboardType="number-pad"
                                            maxLength={6}
                                            editable={!loading}
                                        />

                                        <TouchableOpacity onPress={() => handleRequestOtp()} disabled={resendDisabled}>
                                            <Text style={[styles.resendLink, resendDisabled && styles.resendLinkDisabled]}>
                                                {resendCooldown > 0
                                                    ? `Resend OTP in ${resendCooldown}s`
                                                    : otpSent
                                                      ? "Resend OTP"
                                                      : "Send OTP"}
                                            </Text>
                                        </TouchableOpacity>
                                    </>
                                )}

                                <View style={styles.modalActions}>
                                    {confirmed ? (
                                        <TouchableOpacity
                                            style={[styles.modalButton, { backgroundColor: colors.primary }]}
                                            onPress={handleClose}
                                        >
                                            <Text style={styles.modalButtonText} numberOfLines={1}>Done</Text>
                                        </TouchableOpacity>
                                    ) : (
                                        <>
                                            <TouchableOpacity
                                                style={[styles.cancelButton, { backgroundColor: "gray" }, loading && styles.buttonDisabled]}
                                                onPress={handleClose}
                                                disabled={loading}
                                            >
                                                <Text style={styles.modalButtonText} numberOfLines={1}>Cancel</Text>
                                            </TouchableOpacity>

                                            <TouchableOpacity
                                                style={[
                                                    styles.modalButton,
                                                    { backgroundColor: colors.primary },
                                                    (loading || otp.length !== 6) && styles.buttonDisabled,
                                                ]}
                                                onPress={handleConfirmOtp}
                                                disabled={loading || otp.length !== 6}
                                            >
                                                <Text style={styles.modalButtonText} numberOfLines={1}>Confirm OTP</Text>
                                            </TouchableOpacity>
                                        </>
                                    )}
                                </View>
                            </View>
                        </View>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

export default AcceptanceModal;

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: "rgba(0,0,0,0.5)",
        justifyContent: "center",
        alignItems: "center",
    },
    modalContent: {
        minWidth: "90%",
        width: "100%",
        backgroundColor: "#fff",
        borderRadius: 12,
    },
    titleSection: {
        width: "100%",
        backgroundColor: colors.primary,
        paddingVertical: 20,
        paddingHorizontal: 20,
        borderTopLeftRadius: 12,
        borderTopRightRadius: 12,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: "700",
        color: "#fff",
        textAlign: "center",
    },
    contentSection: {
        padding: 20,
    },
    input: {
        borderWidth: 1,
        borderColor: "#ddd",
        borderRadius: 8,
        padding: 10,
        marginVertical: 12,
    },
    message: {
        fontSize: 13,
        color: "#222222",
        fontWeight: "500",
        marginTop: 8,
        marginBottom: 8,
    },
    errorText: {
        color: "#dc2626",
        marginBottom: 2,
    },
    resendLink: {
        fontSize: 13,
        color: colors.primary,
        marginBottom: 16,
        textAlign: "right",
        textDecorationLine: "underline",
    },
    resendLinkDisabled: {
        color: colors.textMuted,
        textDecorationLine: "none",
    },
    successBox: {
        alignItems: "center",
        backgroundColor: "#F0FDF4",
        borderColor: "#BBF7D0",
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
        marginTop: 16,
    },
    successMessage: {
        fontSize: 15,
        color: "#15803D",
        textAlign: "center",
        marginTop: 8,
        lineHeight: 21,
    },
    modalActions: {
        flexDirection: "row",
        justifyContent: "space-between",
        marginTop: 16,
    },
    modalButton: {
        flex: 1,
        marginHorizontal: 5,
        paddingVertical: 10,
        borderRadius: 8,
        alignItems: "center",
    },
    cancelButton: {
        flex: 0.6,
        marginHorizontal: 5,
        paddingVertical: 8,
        borderRadius: 8,
        alignItems: "center",
    },
    buttonDisabled: {
        opacity: 0.55,
    },
    modalButtonText: {
        color: "#fff",
        fontWeight: "600",
    },
});
