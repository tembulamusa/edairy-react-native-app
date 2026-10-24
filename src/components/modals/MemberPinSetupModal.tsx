import React, { useContext, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { AuthContext } from "../../AuthContext";
import { requestPinCode, resetPinWithCode, validateNewPin } from "../../services/memberAuth";
import { colors } from "../../theme/designTokens";

type Props = {
    visible: boolean;
    initialPhone?: string;
    onClose: () => void;
    /** Called after the new PIN is saved and the member is signed in. */
    onSignedIn: () => void;
};

/**
 * "Set or forgot PIN": phone + ID number → SMS code to the registered phone → code + new PIN.
 * Used by members who have no PIN yet, forgot it, or are locked out.
 */
export default function MemberPinSetupModal({ visible, initialPhone, onClose, onSignedIn }: Props) {
    const { login } = useContext(AuthContext);
    const [step, setStep] = useState<"details" | "code">("details");
    const [phone, setPhone] = useState(initialPhone ?? "");
    const [idNumber, setIdNumber] = useState("");
    const [code, setCode] = useState("");
    const [pin, setPin] = useState("");
    const [pin2, setPin2] = useState("");
    const [maskedPhone, setMaskedPhone] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [cooldown, setCooldown] = useState(0);
    const timer = useRef<ReturnType<typeof setInterval> | null>(null);

    useEffect(() => {
        if (visible) {
            setStep("details");
            setPhone(initialPhone ?? "");
            setIdNumber("");
            setCode("");
            setPin("");
            setPin2("");
            setError(null);
            setBusy(false);
        }
    }, [visible, initialPhone]);

    useEffect(() => () => {
        if (timer.current) clearInterval(timer.current);
    }, []);

    const startCooldown = (seconds: number) => {
        setCooldown(seconds);
        if (timer.current) clearInterval(timer.current);
        timer.current = setInterval(() => {
            setCooldown((s) => {
                if (s <= 1 && timer.current) {
                    clearInterval(timer.current);
                    timer.current = null;
                }
                return Math.max(0, s - 1);
            });
        }, 1000);
    };

    const sendCode = async () => {
        setError(null);
        setBusy(true);
        try {
            const res = await requestPinCode(phone, idNumber);
            if (!res.success) {
                setError(res.errorMessage);
                return;
            }
            setMaskedPhone(res.maskedPhone);
            startCooldown(res.resendAfterSeconds);
            setStep("code");
        } finally {
            setBusy(false);
        }
    };

    const savePin = async () => {
        setError(null);
        if (!/^\d{6}$/.test(code.trim())) {
            setError("Enter the 6-digit code from the SMS.");
            return;
        }
        const pinError = validateNewPin(pin, phone, idNumber);
        if (pinError) {
            setError(pinError);
            return;
        }
        if (pin !== pin2) {
            setError("The two PINs do not match.");
            return;
        }
        setBusy(true);
        try {
            const res = await resetPinWithCode({ phone, idNumber, otp: code, pin, login });
            if (!res.success) {
                setError(res.errorMessage);
                return;
            }
            onSignedIn();
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
                <View style={styles.sheet}>
                    <ScrollView keyboardShouldPersistTaps="handled">
                        <Text style={styles.title}>Set or forgot PIN</Text>
                        {step === "details" ? (
                            <>
                                <Text style={styles.text}>
                                    Enter the phone number and ID number (or member number for schools, companies and groups) registered with your dairy. We will send an SMS code to that phone.
                                </Text>
                                <Text style={styles.label}>Phone number</Text>
                                <TextInput style={styles.input} value={phone} onChangeText={setPhone} keyboardType="phone-pad"
                                    placeholder="0712 345 678" placeholderTextColor={colors.textMuted} maxLength={16} />
                                <Text style={styles.label}>ID number or member number</Text>
                                <TextInput style={styles.input} value={idNumber} onChangeText={setIdNumber} autoCapitalize="characters"
                                    placeholder="ID number or member number" placeholderTextColor={colors.textMuted} maxLength={20} />
                                {error ? <Text style={styles.error}>{error}</Text> : null}
                                <TouchableOpacity style={[styles.button, busy && styles.disabled]} onPress={sendCode} disabled={busy}>
                                    {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Send SMS code</Text>}
                                </TouchableOpacity>
                            </>
                        ) : (
                            <>
                                <Text style={styles.text}>
                                    Enter the code sent to {maskedPhone || "your phone"}, then choose a new 4-digit PIN.
                                </Text>
                                <Text style={styles.label}>SMS code</Text>
                                <TextInput style={styles.input} value={code} onChangeText={(t) => setCode(t.replace(/\D/g, ""))}
                                    keyboardType="number-pad" maxLength={6} placeholder="6-digit code" placeholderTextColor={colors.textMuted} />
                                <Text style={styles.label}>New PIN</Text>
                                <TextInput style={styles.input} value={pin} onChangeText={(t) => setPin(t.replace(/\D/g, ""))}
                                    keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="••••" placeholderTextColor={colors.textMuted} />
                                <Text style={styles.label}>Confirm new PIN</Text>
                                <TextInput style={styles.input} value={pin2} onChangeText={(t) => setPin2(t.replace(/\D/g, ""))}
                                    keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="••••" placeholderTextColor={colors.textMuted} />
                                <Text style={styles.hint}>Avoid 1234, 1111 or the last 4 digits of your phone or ID.</Text>
                                {error ? <Text style={styles.error}>{error}</Text> : null}
                                <TouchableOpacity style={[styles.button, busy && styles.disabled]} onPress={savePin} disabled={busy}>
                                    {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Save PIN and sign in</Text>}
                                </TouchableOpacity>
                                <TouchableOpacity onPress={sendCode} disabled={busy || cooldown > 0} style={styles.linkWrap}>
                                    <Text style={[styles.link, (busy || cooldown > 0) && styles.linkMuted]}>
                                        {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                                    </Text>
                                </TouchableOpacity>
                            </>
                        )}
                        <TouchableOpacity onPress={onClose} style={styles.linkWrap}>
                            <Text style={styles.link}>Cancel</Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
    sheet: { backgroundColor: "#fff", borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, maxHeight: "90%" },
    title: { fontSize: 20, fontWeight: "700", color: "#111827", marginBottom: 8 },
    text: { color: "#4B5563", fontSize: 14, marginBottom: 12 },
    label: { color: "#374151", fontWeight: "600", marginBottom: 6, marginTop: 6 },
    input: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 10,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 16,
        color: "#111827",
    },
    hint: { color: "#6B7280", fontSize: 12, marginTop: 8 },
    error: { color: "#DC2626", marginTop: 10 },
    button: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 14, alignItems: "center", marginTop: 16 },
    disabled: { opacity: 0.6 },
    buttonText: { color: "#fff", fontSize: 16, fontWeight: "700" },
    linkWrap: { alignItems: "center", paddingVertical: 10 },
    link: { color: colors.primary, fontWeight: "600" },
    linkMuted: { color: "#9CA3AF" },
});
