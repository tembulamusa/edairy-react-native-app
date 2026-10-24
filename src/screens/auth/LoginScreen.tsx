// src/screens/LoginScreen.tsx
import React, { useContext, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    AppState,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import Icon from "react-native-vector-icons/MaterialIcons";
import { globalStyles } from "../../styles";
import { AuthContext } from "../../AuthContext";
import OfflineLoginPromptModal from "../../components/modals/OfflineLoginPromptModal";
import { CORE_DATA_SETTINGS_MESSAGE } from "../../services/coreData";
import {
    completeOfflineLogin,
    signInWithEmailPassword,
} from "../../services/authSession";
import { checkConnectivity } from "../../services/connectivity";
import { prepareDeviceOffline } from "../../services/networkControl";
import { isValidEmail } from "../../utils/loginCredentials";
import { markStaffSession, normalizeKenyanPhone, signInMember } from "../../services/memberAuth";
import MemberPinSetupModal from "../../components/modals/MemberPinSetupModal";

export default function LoginScreen({ navigation }: any) {
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [unreachablePromptVisible, setUnreachablePromptVisible] = useState(false);
    const [hasCachedCredentials, setHasCachedCredentials] = useState(false);
    const [offlineBusy, setOfflineBusy] = useState(false);
    const { login } = useContext(AuthContext);
    // "farmer": members sign in with their phone number + ID number to borrow on their own.
    const [mode, setMode] = useState<"farmer" | "staff">("farmer");
    const [phone, setPhone] = useState("");
    const [pin, setPin] = useState("");
    const [pinSetupOpen, setPinSetupOpen] = useState(false);

    const goToMemberHome = () => navigation.reset({ index: 0, routes: [{ name: "MemberHome" }] });

    const handleMemberLogin = async () => {
        if (!normalizeKenyanPhone(phone)) {
            Alert.alert("Phone number", "Enter your phone number, e.g. 0712345678, 712345678 or 254712345678.");
            return;
        }
        if (!/^\d{4}$/.test(pin)) {
            Alert.alert("PIN", "Enter your 4-digit PIN.");
            return;
        }
        setLoading(true);
        try {
            const result = await signInMember({ phone, pin, login });
            if (!result.success) {
                setPin("");
                if (result.needsPinSetup) {
                    Alert.alert("Set your PIN", result.errorMessage, [
                        { text: "Cancel", style: "cancel" },
                        { text: "Set PIN", onPress: () => setPinSetupOpen(true) },
                    ]);
                    return;
                }
                Alert.alert("Sign In Failed", result.errorMessage);
                return;
            }
            goToMemberHome();
        } catch (error: any) {
            Alert.alert("Sign In Failed", error?.message || "Something went wrong");
        } finally {
            setLoading(false);
        }
    };

    const finishSuccessfulLogin = (navigationTarget?: "home" | "settings") => {
        if (navigationTarget === "settings") {
            Alert.alert("Offline Data", CORE_DATA_SETTINGS_MESSAGE, [{ text: "OK" }]);
            navigation.reset({
                index: 0,
                routes: [
                    { name: "Home" },
                    { name: "Home", params: { screen: "Settings" } },
                ],
            });
            return;
        }

        navigation.reset({
            index: 0,
            routes: [{ name: "Home" }],
        });
    };

    const handleLogin = async () => {
        if (!isValidEmail(email)) {
            Alert.alert("Error", "Please enter a valid email address.");
            return;
        }

        if (!password) {
            Alert.alert("Error", "Please enter your password.");
            return;
        }

        setLoading(true);
        try {
            await markStaffSession();
            const result = await signInWithEmailPassword({
                email,
                password,
                login,
            });

            if (result.success) {
                finishSuccessfulLogin(result.navigationTarget);
                return;
            }

            if (result.serverUnreachable) {
                setHasCachedCredentials(result.hasCachedCredentials === true);
                setUnreachablePromptVisible(true);
                return;
            }

            Alert.alert("Sign In Failed", result.errorMessage || "Unable to sign in.");
        } catch (error: any) {
            console.error("[LOGIN] Sign in failed:", error);
            Alert.alert("Sign In Failed", error?.message || "Something went wrong");
        } finally {
            setLoading(false);
        }
    };

    const handleLoginOffline = async () => {
        setOfflineBusy(true);
        try {
            const offlineResult = await completeOfflineLogin({
                email,
                password,
                login,
            });

            if (!offlineResult.success) {
                Alert.alert(
                    "Offline Login Failed",
                    offlineResult.errorMessage ||
                        "Stored credentials do not match. Use the same email and password from your last successful online sign-in."
                );
                return;
            }

            setUnreachablePromptVisible(false);
            finishSuccessfulLogin("home");
        } catch (error: any) {
            console.error("[LOGIN] Offline login failed:", error);
            Alert.alert(
                "Offline Login Failed",
                error?.message || "Could not start an offline session."
            );
        } finally {
            setOfflineBusy(false);
        }
    };

    const waitForReturnFromSettings = (): Promise<void> =>
        new Promise((resolve) => {
            let leftActive = AppState.currentState !== "active";
            const timeout = setTimeout(() => {
                subscription.remove();
                resolve();
            }, 120000);

            const subscription = AppState.addEventListener("change", (nextState) => {
                if (nextState !== "active") {
                    leftActive = true;
                    return;
                }
                if (leftActive) {
                    clearTimeout(timeout);
                    subscription.remove();
                    resolve();
                }
            });
        });

    const handleGoOffline = () => {
        Alert.alert(
            "Go offline to continue",
            "Offline work needs Wi‑Fi and mobile data turned off so the app can use local data. Android usually cannot turn these off silently — we will open Settings for you. After they are off, return to the app.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Open Settings",
                    onPress: () => {
                        void (async () => {
                            setOfflineBusy(true);
                            try {
                                const result = await prepareDeviceOffline();
                                if (!result.settingsOpened && !result.wifiDisabled) {
                                    Alert.alert(
                                        "Settings unavailable",
                                        result.message ||
                                            "Please turn off Wi‑Fi and mobile data manually, then tap Login offline."
                                    );
                                    return;
                                }

                                if (result.settingsOpened) {
                                    await waitForReturnFromSettings();
                                }
                                await new Promise((resolve) => setTimeout(resolve, 800));

                                const stillOnline = await checkConnectivity();
                                if (stillOnline) {
                                    Alert.alert(
                                        "Still online",
                                        "Wi‑Fi or mobile data still appears to be on. Turn them off in Settings, then tap Login offline (or Sign In again)."
                                    );
                                    return;
                                }

                                if (!hasCachedCredentials) {
                                    Alert.alert(
                                        "Offline ready",
                                        "The device looks offline, but there are no saved credentials on this device yet."
                                    );
                                    return;
                                }

                                const offlineResult = await completeOfflineLogin({
                                    email,
                                    password,
                                    login,
                                });

                                if (!offlineResult.success) {
                                    Alert.alert(
                                        "Offline Login Failed",
                                        offlineResult.errorMessage ||
                                            "Stored credentials do not match. Use the same email and password from your last successful online sign-in."
                                    );
                                    return;
                                }

                                setUnreachablePromptVisible(false);
                                finishSuccessfulLogin("home");
                            } catch (error: any) {
                                console.error("[LOGIN] Go offline failed:", error);
                                Alert.alert(
                                    "Go Offline Failed",
                                    error?.message || "Could not open network settings."
                                );
                            } finally {
                                setOfflineBusy(false);
                            }
                        })();
                    },
                },
            ]
        );
    };

    return (
        <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
        >
            <ScrollView
                contentContainerStyle={{
                    flexGrow: 1,
                    justifyContent: "flex-end",
                    padding: 20,
                    backgroundColor: "rgba(0,0,0,0)",
                }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <Text style={[globalStyles.title, { color: "#fff", marginBottom: 16 }]}>
                    Sign In
                </Text>

                <View style={styles.modeSwitch}>
                    {(["farmer", "staff"] as const).map((m) => (
                        <TouchableOpacity
                            key={m}
                            style={[styles.modeButton, mode === m && styles.modeButtonActive]}
                            onPress={() => setMode(m)}
                            accessibilityRole="button"
                            accessibilityState={{ selected: mode === m }}
                        >
                            <Text style={[styles.modeText, mode === m && styles.modeTextActive]}>
                                {m === "farmer" ? "Farmer / Member" : "Staff"}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </View>

                {mode === "farmer" ? (
                    <>
                        <Text style={[globalStyles.label, { color: "#fff" }]}>Phone number</Text>
                        <TextInput
                            placeholder="0712 345 678"
                            placeholderTextColor="#d1d5db"
                            style={globalStyles.input}
                            value={phone}
                            onChangeText={setPhone}
                            keyboardType="phone-pad"
                            autoCorrect={false}
                            maxLength={16}
                        />
                        <Text style={[globalStyles.label, { color: "#fff" }]}>PIN</Text>
                        <TextInput
                            placeholder="4-digit PIN"
                            placeholderTextColor="#d1d5db"
                            style={globalStyles.input}
                            value={pin}
                            onChangeText={(t) => setPin(t.replace(/\D/g, ""))}
                            keyboardType="number-pad"
                            secureTextEntry
                            maxLength={4}
                        />
                        <TouchableOpacity onPress={() => setPinSetupOpen(true)} style={styles.forgot}>
                            <Text style={styles.forgotText}>Set or forgot PIN?</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[globalStyles.button, loading && { opacity: 0.6 }]}
                            onPress={handleMemberLogin}
                            disabled={loading}
                        >
                            {loading ? (
                                <ActivityIndicator size="small" color="#fff" />
                            ) : (
                                <Text style={globalStyles.buttonText}>Sign In</Text>
                            )}
                        </TouchableOpacity>
                    </>
                ) : (
                <>
                <Text style={[globalStyles.label, { color: "#fff" }]}>Email</Text>
                <TextInput
                    placeholder="name@example.com"
                    placeholderTextColor="#d1d5db"
                    style={globalStyles.input}
                    value={email}
                    onChangeText={setEmail}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                />

                <Text style={[globalStyles.label, { color: "#fff" }]}>Password</Text>
                <View style={styles.passwordContainer}>
                    <TextInput
                        placeholder="Enter your password"
                        placeholderTextColor="#d1d5db"
                        secureTextEntry={!showPassword}
                        style={[globalStyles.input, styles.passwordInput]}
                        value={password}
                        onChangeText={setPassword}
                    />
                    <TouchableOpacity
                        style={styles.eyeIcon}
                        onPress={() => setShowPassword(!showPassword)}
                        activeOpacity={0.7}
                    >
                        <Icon
                            name={showPassword ? "visibility" : "visibility-off"}
                            size={24}
                            color="#6b7280"
                        />
                    </TouchableOpacity>
                </View>

                <TouchableOpacity
                    style={[globalStyles.button, loading && { opacity: 0.6 }]}
                    onPress={handleLogin}
                    disabled={loading}
                >
                    {loading ? (
                        <ActivityIndicator size="small" color="#fff" />
                    ) : (
                        <Text style={globalStyles.buttonText}>Sign In</Text>
                    )}
                </TouchableOpacity>
                </>
                )}
            </ScrollView>

            <MemberPinSetupModal
                visible={pinSetupOpen}
                initialPhone={phone}
                onClose={() => setPinSetupOpen(false)}
                onSignedIn={() => {
                    setPinSetupOpen(false);
                    goToMemberHome();
                }}
            />

            <OfflineLoginPromptModal
                visible={unreachablePromptVisible}
                hasCachedCredentials={hasCachedCredentials}
                busy={offlineBusy}
                onLoginOffline={handleLoginOffline}
                onGoOffline={handleGoOffline}
                onCancel={() => setUnreachablePromptVisible(false)}
            />
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    modeSwitch: {
        flexDirection: "row",
        backgroundColor: "rgba(255,255,255,0.15)",
        borderRadius: 10,
        padding: 4,
        marginBottom: 20,
    },
    modeButton: {
        flex: 1,
        paddingVertical: 10,
        borderRadius: 8,
        alignItems: "center",
    },
    modeButtonActive: {
        backgroundColor: "#fff",
    },
    modeText: {
        color: "#fff",
        fontWeight: "600",
    },
    modeTextActive: {
        color: "#0f766e",
    },
    forgot: {
        alignSelf: "flex-end",
        marginTop: -6,
        marginBottom: 16,
        paddingVertical: 4,
    },
    forgotText: {
        color: "#fff",
        fontWeight: "600",
        textDecorationLine: "underline",
    },
    hint: {
        color: "#e5e7eb",
        fontSize: 12,
        marginTop: -4,
        marginBottom: 16,
    },
    passwordContainer: {
        position: "relative",
        marginBottom: 16,
    },
    passwordInput: {
        paddingRight: 50,
    },
    eyeIcon: {
        position: "absolute",
        right: 16,
        top: 12,
        padding: 4,
    },
});
