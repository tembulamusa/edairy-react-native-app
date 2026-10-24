import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { globalStyles } from "../../styles";
import { validateNewPin } from "../../services/memberAuth";
import { showRegistrationErrorAlert } from "../../utils/registrationAlert";
import { colors } from "../../theme/designTokens";

type Props = {
    initialPin?: string;
    primaryPhone?: string;
    idNo?: string;
    onPrevious: () => void;
    onNext: (pin: string) => void;
};

/** Mandatory: the member chooses the 4-digit PIN they will use to sign in to the eDairy app. */
export default function MemberPinStep({ initialPin, primaryPhone, idNo, onPrevious, onNext }: Props) {
    const [pin, setPin] = useState(initialPin ?? "");
    const [confirm, setConfirm] = useState(initialPin ?? "");

    const handleNext = () => {
        const error = validateNewPin(pin, primaryPhone, idNo);
        if (error) {
            showRegistrationErrorAlert("PIN Required", error);
            return;
        }
        if (pin !== confirm) {
            showRegistrationErrorAlert("PIN Mismatch", "The two PINs do not match. Ask the member to type them again.");
            return;
        }
        onNext(pin);
    };

    return (
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
            <Text style={globalStyles.pageTitle}>Member Registration</Text>
            <Text style={globalStyles.pageSubTitle}>App PIN (Required)</Text>

            <View style={styles.notice}>
                <Text style={styles.noticeText}>
                    Hand the phone to the member. They choose a 4-digit PIN to sign in to the eDairy app with their
                    phone number. Do not look at or write down the PIN.
                </Text>
            </View>

            <Text style={globalStyles.label}>PIN</Text>
            <TextInput
                style={[globalStyles.input, styles.pinInput]}
                value={pin}
                onChangeText={(t) => setPin(t.replace(/\D/g, ""))}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                placeholder="••••"
                placeholderTextColor={colors.textMuted}
            />
            <Text style={globalStyles.label}>Confirm PIN</Text>
            <TextInput
                style={[globalStyles.input, styles.pinInput]}
                value={confirm}
                onChangeText={(t) => setConfirm(t.replace(/\D/g, ""))}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                placeholder="••••"
                placeholderTextColor={colors.textMuted}
            />
            <Text style={styles.hint}>
                Not allowed: the same digit 4 times, 1234/4321 and similar, or the last 4 digits of the phone or ID number.
            </Text>

            <View style={globalStyles.navRow}>
                <TouchableOpacity style={globalStyles.navButtonOutline} onPress={onPrevious}>
                    <Text style={globalStyles.navButtonTextOutline}>← Previous</Text>
                </TouchableOpacity>
                <TouchableOpacity style={globalStyles.navButtonFilled} onPress={handleNext}>
                    <Text style={globalStyles.navButtonText}>Next →</Text>
                </TouchableOpacity>
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { padding: 20, paddingBottom: 100 },
    notice: { backgroundColor: "#EFF6FF", borderRadius: 10, padding: 12, marginBottom: 16 },
    noticeText: { color: "#1E3A8A", fontSize: 14 },
    pinInput: { fontSize: 20, letterSpacing: 8 },
    hint: { color: "#6B7280", fontSize: 12, marginTop: 4, marginBottom: 16 },
});
