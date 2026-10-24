import React, { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    LayoutAnimation,
    Modal,
    Platform,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    UIManager,
    View,
    Linking,
} from "react-native";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import { colors } from "../../theme/designTokens";
import { getCashoutMemberLabel } from "../../services/cashoutReferenceData";
import { DEFAULT_CASHOUT_SUPPORT_PHONE } from "../../services/cashoutService";
import {
    MIN_CASHOUT_AMOUNT,
    MobileLoanError,
    type MobileLoanRequest,
    type MobileLoanVerifyResult,
    requestMobileLoan,
    resendMobileLoanOtp,
    secondsUntilResend,
    verifyMobileLoanOtp,
    fetchCashoutQuote,
    type CashoutQuote,
} from "../../services/mobileLoanService";

type Step = "amount" | "otp" | "done";

type CashoutRequestModalProps = {
    visible: boolean;
    memberId: number;
    selectedMember?: any;
    /** Member's current credit limit (the maximum cashout). */
    creditLimit: number | null;
    onClose: () => void;
    /** Called after the request is created and again after the OTP is verified. */
    onSubmit?: (stage: "requested" | "confirmed") => void;
    /** Open at the OTP step for an existing request still awaiting OTP confirmation. */
    resumeRequest?: { applicationId: number; applicationNo?: string; amount: number } | null;
    /** Member loan product's per-litre charge (KES) shown in the terms; 0/undefined hides that line. */
    chargePerLitre?: number | null;
    /** KES per litre of confirmed milk counted for advances (shown in the terms). */
    advanceRate?: number | null;
    /** Largest request after charges (from the API); falls back to the credit limit. */
    maxRequest?: number | null;
    /** Same balance at the default (payout) rate, and that rate. */
    creditLimitDefault?: number | null;
    defaultRate?: number | null;
    /** Number to call if the cashout stays in Processing. */
    supportPhone?: string | null;
};

/** Terms shown under "Terms & conditions" on the amount step. Edit the wording here. */
export const CASHOUT_TERMS: string[] = [
    "The minimum advance is KES 100 and the maximum is the member's current credit limit.",
    "The member must confirm the request with the OTP sent to their registered phone.",
];

if (Platform.OS === "android" && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
}

const formatKes = (value: number) =>
    `KES ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const CashoutRequestModal: React.FC<CashoutRequestModalProps> = ({
    visible,
    memberId,
    selectedMember,
    creditLimit,
    onClose,
    onSubmit,
    resumeRequest,
    chargePerLitre,
    advanceRate,
    maxRequest,
    creditLimitDefault,
    defaultRate,
    supportPhone,
}) => {
    const helpPhone = (supportPhone || "").trim() || DEFAULT_CASHOUT_SUPPORT_PHONE;
    const [step, setStep] = useState<Step>("amount");
    const [amount, setAmount] = useState("");
    // Total Deductible for this amount (from the API): taken off balance and credit limit and recovered from milk.
    const [quote, setQuote] = useState<CashoutQuote | null>(null);
    const [otp, setOtp] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [request, setRequest] = useState<MobileLoanRequest | null>(null);
    const [result, setResult] = useState<MobileLoanVerifyResult | null>(null);
    const [cooldown, setCooldown] = useState(0);
    const [termsOpen, setTermsOpen] = useState(false);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const maxAmount = Math.max(
        0,
        Math.floor(((maxRequest != null && maxRequest > 0 ? maxRequest : creditLimit) ?? 0) * 100) / 100
    );
    const memberName = getCashoutMemberLabel(selectedMember || { id: memberId });

    // Fresh form every time the modal opens.
    useEffect(() => {
        if (visible && resumeRequest) {
            // Reinitiate OTP confirmation for an existing request: OTP step, Resend available now.
            setStep("otp");
            setAmount(String(resumeRequest.amount));
            setOtp("");
            setError(null);
            setInfo("Tap Resend OTP to send a new code to the member, or enter the code they already have.");
            setBusy(false);
            setRequest({
                applicationId: resumeRequest.applicationId,
                applicationNo: resumeRequest.applicationNo ?? "",
                amount: resumeRequest.amount,
                totalRepayable: 0,
                maskedPhone: "",
                otpExpiresAt: null,
                resendAvailableAt: null,
            });
            setResult(null);
            setCooldown(0);
            setTermsOpen(false);
            return;
        }
        if (visible) {
            setStep("amount");
            setAmount("");
            setOtp("");
            setError(null);
            setInfo(null);
            setBusy(false);
            setRequest(null);
            setResult(null);
            setCooldown(0);
            setTermsOpen(false);
        }
    }, [visible, resumeRequest]);

    const toggleTerms = () => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setTermsOpen((open) => !open);
    };

    // 1-minute resend countdown.
    useEffect(() => {
        if (cooldown <= 0) {
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
            return;
        }
        if (!timerRef.current) {
            timerRef.current = setInterval(() => {
                setCooldown((s) => (s <= 1 ? 0 : s - 1));
            }, 1000);
        }
    }, [cooldown]);

    useEffect(
        () => () => {
            if (timerRef.current) {
                clearInterval(timerRef.current);
            }
        },
        []
    );

    const parsedAmount = Number(amount.replace(/,/g, ""));
    const amountError = (() => {
        if (!amount.trim()) {
            return null;
        }
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
            return "Enter a valid amount.";
        }
        if (parsedAmount < MIN_CASHOUT_AMOUNT) {
            return `Minimum cashout is ${formatKes(MIN_CASHOUT_AMOUNT)}.`;
        }
        if (parsedAmount > maxAmount) {
            return `Maximum cashout is ${formatKes(maxAmount)} (credit limit after charges).`;
        }
        return null;
    })();
    const canSend = !!amount.trim() && !amountError && !busy && maxAmount >= MIN_CASHOUT_AMOUNT;

    useEffect(() => {
        if (step !== "amount" || !visible || !parsedAmount || amountError) {
            setQuote(null);
            return;
        }
        let cancelled = false;
        const t = setTimeout(() => {
            fetchCashoutQuote(memberId, parsedAmount)
                .then((q) => !cancelled && setQuote(q))
                .catch(() => !cancelled && setQuote(null));
        }, 400);
        return () => {
            cancelled = true;
            clearTimeout(t);
        };
    }, [parsedAmount, amountError, step, visible, memberId]);

    const sendRequest = async () => {
        if (!canSend) {
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const created = await requestMobileLoan(memberId, Math.round(parsedAmount * 100) / 100);
            setRequest(created);
            setOtp("");
            setCooldown(secondsUntilResend(created.resendAvailableAt));
            setInfo(
                created.maskedPhone
                    ? `An OTP has been sent to ${created.maskedPhone}.`
                    : "An OTP has been sent to the member's registered phone."
            );
            setStep("otp");
            onSubmit?.("requested");
        } catch (e: any) {
            setError(e?.message || "Could not request the cashout.");
        } finally {
            setBusy(false);
        }
    };

    const resendOtp = async () => {
        if (!request || cooldown > 0 || busy) {
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const updated = await resendMobileLoanOtp(request.applicationId);
            setRequest((prev) => ({ ...(prev as MobileLoanRequest), ...updated }));
            setCooldown(secondsUntilResend(updated.resendAvailableAt));
            setOtp("");
            setInfo("A new OTP has been sent.");
        } catch (e: any) {
            setError(e?.message || "Could not resend the OTP.");
            // The server may still be counting down; restart the local timer.
            if (e instanceof MobileLoanError && e.status === 429) {
                setCooldown(secondsUntilResend(null));
            }
        } finally {
            setBusy(false);
        }
    };

    const verifyOtp = async () => {
        if (!request || otp.length !== 6 || busy) {
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const verified = await verifyMobileLoanOtp(request.applicationId, otp);
            setResult(verified);
            setStep("done");
            onSubmit?.("confirmed");
        } catch (e: any) {
            const status = e instanceof MobileLoanError ? e.status : 0;
            setError(e?.message || "Could not verify the OTP.");
            setOtp("");
            // Locked (403), conflict (409) or not eligible (422): this request is finished; start over.
            if (status === 403 || status === 409 || status === 422) {
                setRequest(null);
                setCooldown(0);
                setStep("amount");
            }
        } finally {
            setBusy(false);
        }
    };

    const renderAmountStep = () => (
        <>
            <Text style={styles.title}>Request Cashout</Text>
            <Text style={styles.subtitle}>{memberName}</Text>

            <View style={styles.limitRow}>
                <Text style={styles.limitLabel}>Credit limit</Text>
                <Text style={styles.limitValue}>
                    {creditLimit === null
                        ? "N/A"
                        : creditLimitDefault != null
                          ? `${formatKes(creditLimit)} / ${Number(creditLimitDefault).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                          : formatKes(creditLimit)}
                </Text>
            </View>

            <Text style={styles.fieldLabel}>Amount (KES)</Text>
            <TextInput
                style={[styles.input, amountError ? styles.inputError : null]}
                value={amount}
                onChangeText={(t) => setAmount(t.replace(/[^0-9.]/g, ""))}
                keyboardType="decimal-pad"
                placeholder={`${MIN_CASHOUT_AMOUNT} – ${maxAmount.toFixed(0)}`}
                placeholderTextColor={colors.textMuted}
                autoFocus
                editable={!busy}
            />
            <Text style={amountError ? styles.errorText : styles.hint}>
                {amountError ??
                    (maxAmount < MIN_CASHOUT_AMOUNT
                        ? `Credit limit is below the minimum cashout of ${formatKes(MIN_CASHOUT_AMOUNT)}.`
                        : `Min ${formatKes(MIN_CASHOUT_AMOUNT)} · Max ${formatKes(maxAmount)}`)}
            </Text>

            {quote && quote.repayable > 0 ? (
                <View style={styles.priceBox}>
                    {/* Kept short for farmers: the one figure taken off their balance, credit limit and milk deductions. */}
                    <Text style={styles.priceLabel}>Total Deductible</Text>
                    <Text style={styles.priceValue}>{formatKes(quote.repayable)}</Text>
                    <Text style={styles.priceSub}>
                        Credit rate{(quote.creditRate || advanceRate) ? ` (KES ${Number(quote.creditRate || advanceRate).toFixed(2)}/L)` : ""} + processing fee
                    </Text>
                </View>
            ) : null}

            <TouchableOpacity
                style={styles.termsHeader}
                onPress={toggleTerms}
                accessibilityRole="button"
                accessibilityState={{ expanded: termsOpen }}
            >
                <MaterialIcons name="info-outline" size={18} color={colors.primary} />
                <Text style={styles.termsHeaderText}>Terms & conditions</Text>
                <MaterialIcons
                    name={termsOpen ? "keyboard-arrow-up" : "keyboard-arrow-down"}
                    size={22}
                    color={colors.primary}
                />
            </TouchableOpacity>
            {termsOpen ? (
                <View style={styles.termsBody}>
                    {[
                        ...((advanceRate ?? quote?.advanceRate ?? 0) > 0
                            ? [
                                  `Advances are given against confirmed milk at the credit rate of KES ${Number(advanceRate ?? quote?.advanceRate).toFixed(2)} per litre and repaid from milk at the default rate${
                                      defaultRate || quote?.defaultRate ? ` of KES ${Number(defaultRate || quote?.defaultRate).toFixed(2)} per litre` : ""
                                  }; the difference is the cost of the advance.`,
                                  "A processing fee, depending on the amount requested, is included in the Total Deductible; you receive the full amount requested.",
                              ]
                            : ["Advances are only available once an advance rate is set for your route."]),
                        ...(quote && quote.repayable > 0
                            ? [
                                  `Total Deductible: KES ${quote.repayable.toFixed(2)} for an advance of KES ${quote.amount.toFixed(2)}. This same amount comes off your balance and credit limit, and is deducted from your milk payments.`,
                              ]
                            : []),
                        ...(chargePerLitre && chargePerLitre > 0
                            ? [
                                  `Advances come at a charge of KES ${chargePerLitre.toFixed(2)} per litre of milk delivered in the pay period, to cover expenses.`,
                              ]
                            : []),
                        ...CASHOUT_TERMS,
                    ].map((term, index) => (
                        <View key={index} style={styles.termRow}>
                            <Text style={styles.termBullet}>•</Text>
                            <Text style={styles.termText}>{term}</Text>
                        </View>
                    ))}
                </View>
            ) : null}

            {error ? <Text style={styles.errorBox}>{error}</Text> : null}

            <TouchableOpacity
                style={[styles.primaryButton, !canSend && styles.buttonDisabled]}
                onPress={sendRequest}
                disabled={!canSend}
            >
                {busy ? (
                    <ActivityIndicator color={colors.textOnPrimary} />
                ) : (
                    <Text style={styles.primaryButtonText}>Send Request</Text>
                )}
            </TouchableOpacity>
        </>
    );

    const renderOtpStep = () => (
        <>
            <Text style={styles.title}>Enter OTP</Text>
            <Text style={styles.subtitle}>
                {formatKes(request?.amount ?? 0)} for {memberName}
            </Text>
            {info ? <Text style={styles.infoText}>{info}</Text> : null}

            <TextInput
                style={[styles.input, styles.otpInput]}
                value={otp}
                onChangeText={(t) => setOtp(t.replace(/\D/g, "").slice(0, 6))}
                keyboardType="number-pad"
                placeholder="••••••"
                placeholderTextColor={colors.textMuted}
                maxLength={6}
                autoFocus
                editable={!busy}
            />

            {error ? <Text style={styles.errorBox}>{error}</Text> : null}

            <TouchableOpacity
                style={[styles.primaryButton, (otp.length !== 6 || busy) && styles.buttonDisabled]}
                onPress={verifyOtp}
                disabled={otp.length !== 6 || busy}
            >
                {busy ? (
                    <ActivityIndicator color={colors.textOnPrimary} />
                ) : (
                    <Text style={styles.primaryButtonText}>Verify OTP</Text>
                )}
            </TouchableOpacity>

            <TouchableOpacity
                style={styles.resendButton}
                onPress={resendOtp}
                disabled={cooldown > 0 || busy}
            >
                <Text style={[styles.resendText, (cooldown > 0 || busy) && styles.resendTextDisabled]}>
                    {cooldown > 0
                        ? `Resend OTP in 0:${String(cooldown).padStart(2, "0")}`
                        : "Resend OTP"}
                </Text>
            </TouchableOpacity>
        </>
    );

    const renderDoneStep = () => (
        <View style={styles.doneWrap}>
            <MaterialIcons name="check-circle" size={56} color={colors.successDark} />
            <Text style={styles.title}>Request Received</Text>
            <Text style={styles.doneText}>
                The cashout request of {formatKes(result?.amount || request?.amount || 0)} for {memberName} has
                been received and is being processed.
                {"\n"}
                The member will receive the money
                {request?.maskedPhone ? ` on ${request.maskedPhone}` : " on their registered phone"} shortly,
                and an SMS once it is sent.
            </Text>
            <TouchableOpacity
                onPress={() =>
                    Linking.openURL(`tel:${helpPhone.replace(/[^0-9+]/g, "")}`).catch(() => undefined)
                }
                accessibilityRole="button"
            >
                <Text style={styles.doneText}>
                    Still processing after a while? <Text style={{ color: colors.primary, fontWeight: "700" }}>Call {helpPhone}</Text>
                </Text>
            </TouchableOpacity>
            {result?.applicationNo || request?.applicationNo ? (
                <Text style={styles.reference}>Ref: {result?.applicationNo || request?.applicationNo}</Text>
            ) : null}
            <TouchableOpacity style={styles.primaryButton} onPress={onClose}>
                <Text style={styles.primaryButtonText}>Done</Text>
            </TouchableOpacity>
        </View>
    );

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView
                style={styles.backdrop}
                behavior={Platform.OS === "ios" ? "padding" : undefined}
            >
                <View style={styles.sheet}>
                    {step !== "done" ? (
                        <TouchableOpacity style={styles.closeButton} onPress={onClose} disabled={busy}>
                            <MaterialIcons name="close" size={22} color={colors.textSecondary} />
                        </TouchableOpacity>
                    ) : null}
                    {step === "amount" && renderAmountStep()}
                    {step === "otp" && renderOtpStep()}
                    {step === "done" && renderDoneStep()}
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

export default CashoutRequestModal;

const styles = StyleSheet.create({
    priceBox: {
        marginTop: 12,
        padding: 12,
        borderRadius: 10,
        backgroundColor: "#EFF6FF",
        borderWidth: 1,
        borderColor: "#BFDBFE",
    },
    priceLabel: { fontSize: 12, color: "#1E40AF", fontWeight: "600" },
    priceValue: { fontSize: 22, fontWeight: "700", color: "#1E3A8A", marginTop: 2 },
    priceSub: { fontSize: 12, color: "#374151", marginTop: 2 },
    backdrop: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.45)", justifyContent: "flex-end" },
    sheet: {
        backgroundColor: colors.cardBg,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        padding: 20,
        paddingBottom: 32,
    },
    closeButton: { position: "absolute", top: 14, right: 14, padding: 6, zIndex: 1 },
    title: { fontSize: 20, fontWeight: "700", color: colors.textPrimary, marginBottom: 4 },
    subtitle: { fontSize: 14, color: colors.textSecondary, marginBottom: 16 },
    limitRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 16,
        backgroundColor: colors.primaryLight,
        borderRadius: 12,
        padding: 12,
        marginBottom: 16,
    },
    limitLabel: { color: colors.textSecondary, fontSize: 14, marginRight: 16 },
    limitValue: { color: colors.primaryDark, fontSize: 15, fontWeight: "700", flexShrink: 1, textAlign: "right" },
    fieldLabel: { fontSize: 13, color: colors.textSecondary, marginBottom: 6 },
    input: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 18,
        color: colors.textPrimary,
    },
    inputError: { borderColor: colors.danger },
    otpInput: { textAlign: "center", letterSpacing: 10, fontSize: 24, marginTop: 8 },
    hint: { fontSize: 12, color: colors.textSecondary, marginTop: 6 },
    errorText: { fontSize: 12, color: colors.danger, marginTop: 6 },
    errorBox: {
        marginTop: 12,
        padding: 10,
        borderRadius: 10,
        backgroundColor: "#FEE2E2",
        color: "#991B1B",
        fontSize: 13,
    },
    infoText: { fontSize: 13, color: colors.textSecondary, marginBottom: 8 },
    termsHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginTop: 16,
        paddingVertical: 8,
    },
    termsHeaderText: { flex: 1, color: colors.primary, fontWeight: "600", fontSize: 14 },
    termsBody: {
        backgroundColor: colors.pageBg,
        borderRadius: 12,
        padding: 12,
        gap: 8,
    },
    termRow: { flexDirection: "row", gap: 8 },
    termBullet: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    termText: { flex: 1, color: colors.textPrimary, fontSize: 13, lineHeight: 19 },
    primaryButton: {
        marginTop: 18,
        backgroundColor: colors.primary,
        borderRadius: 999,
        paddingVertical: 14,
        alignItems: "center",
        alignSelf: "stretch",
    },
    buttonDisabled: { backgroundColor: colors.disabledBg },
    primaryButtonText: { color: colors.textOnPrimary, fontSize: 16, fontWeight: "600" },
    resendButton: { marginTop: 14, alignItems: "center", paddingVertical: 6 },
    resendText: { color: colors.primary, fontWeight: "600", fontSize: 14 },
    resendTextDisabled: { color: colors.textMuted },
    doneWrap: { alignItems: "center" },
    doneText: {
        fontSize: 15,
        color: colors.textPrimary,
        textAlign: "center",
        lineHeight: 22,
        marginTop: 8,
    },
    reference: { fontSize: 12, color: colors.textSecondary, marginTop: 10 },
});
