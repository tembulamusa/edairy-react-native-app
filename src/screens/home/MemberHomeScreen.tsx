import React, { useCallback, useContext, useEffect, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Linking,
    RefreshControl,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { AuthContext } from "../../AuthContext";
import makeRequest from "../../components/utils/makeRequest";
import CashoutRequestModal from "../../components/modals/CashoutRequestModal";
import CashoutsListComponent from "../../components/screenSections/MemberCashoutsComponent";
import {
    DEFAULT_CASHOUT_SUPPORT_PHONE,
    fetchMemberCreditEligibility,
    type MemberCreditEligibility,
} from "../../services/cashoutService";
import { getStoredMemberProfile, MEMBER_PROFILE_KEY, type MemberProfile } from "../../services/memberAuth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { colors } from "../../theme/designTokens";

const kes = (v: number | null | undefined) =>
    v == null ? "—" : `KES ${Number(v).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Home for farmers who signed in with phone + ID number: their balance, cashouts and borrowing. */
export default function MemberHomeScreen() {
    const { logout } = useContext(AuthContext);
    const [profile, setProfile] = useState<MemberProfile | null>(null);
    const [eligibility, setEligibility] = useState<MemberCreditEligibility | null>(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [cashoutOpen, setCashoutOpen] = useState(false);
    const [listKey, setListKey] = useState(0);

    const loadProfile = useCallback(async () => {
        const stored = await getStoredMemberProfile();
        if (stored) setProfile(stored);
        const [status, response] = await makeRequest({ url: "member-me", method: "GET", suppressNetworkAlert: true });
        if (status === 200 && response?.data?.id) {
            const fresh: MemberProfile = { ...(stored ?? {}), ...response.data };
            setProfile(fresh);
            await AsyncStorage.setItem(MEMBER_PROFILE_KEY, JSON.stringify(fresh)).catch(() => undefined);
            return fresh;
        }
        return stored;
    }, []);

    const loadEligibility = useCallback(async (memberId: number) => {
        try {
            setEligibility(await fetchMemberCreditEligibility(memberId));
        } catch (e) {
            console.warn("[MemberHome] credit check failed:", e);
        }
    }, []);

    const refreshAll = useCallback(async () => {
        const p = await loadProfile();
        if (p?.id) await loadEligibility(p.id);
        setListKey((k) => k + 1);
    }, [loadProfile, loadEligibility]);

    useEffect(() => {
        void (async () => {
            setLoading(true);
            await refreshAll();
            setLoading(false);
        })();
    }, [refreshAll]);

    const onPullRefresh = async () => {
        setRefreshing(true);
        await refreshAll();
        setRefreshing(false);
    };

    const supportPhone = eligibility?.supportPhone || DEFAULT_CASHOUT_SUPPORT_PHONE;
    const blocked = Boolean(eligibility && !eligibility.canBorrow);

    const onRequestCashout = () => {
        if (!eligibility) {
            Alert.alert("Please wait", "Still checking your credit limit. Pull down to refresh.");
            return;
        }
        if (blocked) {
            Alert.alert("You cannot borrow right now", eligibility.reason || "Please contact the dairy office.", [
                { text: "Close", style: "cancel" },
                { text: `Call ${supportPhone}`, onPress: () => void Linking.openURL(`tel:${supportPhone.replace(/[^0-9+]/g, "")}`) },
            ]);
            return;
        }
        setCashoutOpen(true);
    };

    const confirmLogout = () =>
        Alert.alert("Sign out", "Do you want to sign out?", [
            { text: "Cancel", style: "cancel" },
            { text: "Sign out", style: "destructive", onPress: () => void logout({ navigate: true }) },
        ]);

    if (loading && !profile) {
        return (
            <View style={styles.center}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    const memberSelection = profile
        ? {
              id: profile.id,
              member_id: profile.id,
              uuid: null,
              first_name: profile.name,
              last_name: "",
              member_no: profile.member_no,
              primary_phone: profile.phone,
              wallet_balance: 0,
              next_level: null,
              member_type: "member",
          }
        : null;

    return (
        <SafeAreaView style={styles.safe}>
            <View style={styles.header}>
                <View style={{ flex: 1 }}>
                    <Text style={styles.hello}>Hello, {profile?.name?.split(" ")[0] || "Member"}</Text>
                    <Text style={styles.sub}>
                        {[profile?.member_no, profile?.phone].filter(Boolean).join(" · ")}
                    </Text>
                </View>
                <TouchableOpacity onPress={confirmLogout} style={styles.logout} accessibilityRole="button">
                    <Text style={styles.logoutText}>Sign out</Text>
                </TouchableOpacity>
            </View>

            <ScrollView
                contentContainerStyle={styles.content}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onPullRefresh()} />}
                nestedScrollEnabled
            >
                <View style={styles.card}>
                    <Text style={styles.cardLabel}>Available to borrow</Text>
                    <Text style={styles.big}>{kes(eligibility?.maxRequest ?? eligibility?.availableCredit)}</Text>
                    <View style={styles.row}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.cardLabel}>Credit limit</Text>
                            <Text style={styles.value}>{kes(eligibility?.creditLimit)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.cardLabel}>Balance</Text>
                            <Text style={styles.value}>{kes(eligibility?.creditLimitDefault)}</Text>
                        </View>
                    </View>
                    <TouchableOpacity
                        style={[styles.primaryButton, blocked && styles.primaryButtonMuted]}
                        onPress={onRequestCashout}
                        accessibilityRole="button"
                    >
                        <Text style={styles.primaryButtonText}>Request Cashout</Text>
                    </TouchableOpacity>
                    {blocked && eligibility?.reason ? <Text style={styles.blocked}>{eligibility.reason}</Text> : null}
                </View>

                {profile?.id ? (
                    <View style={styles.listCard}>
                        <CashoutsListComponent memberId={profile.id} refreshKey={listKey} />
                    </View>
                ) : null}

                <TouchableOpacity
                    onPress={() => void Linking.openURL(`tel:${supportPhone.replace(/[^0-9+]/g, "")}`)}
                    accessibilityRole="button"
                >
                    <Text style={styles.support}>
                        Need help? <Text style={styles.supportLink}>Call {supportPhone}</Text>
                    </Text>
                </TouchableOpacity>
            </ScrollView>

            {profile?.id ? (
                <CashoutRequestModal
                    visible={cashoutOpen}
                    onClose={() => {
                        setCashoutOpen(false);
                        void refreshAll();
                    }}
                    onSubmit={() => void refreshAll()}
                    memberId={profile.id}
                    selectedMember={memberSelection}
                    creditLimit={eligibility?.creditLimit ?? null}
                    chargePerLitre={eligibility?.chargePerLitre ?? null}
                    advanceRate={eligibility?.advanceRate ?? null}
                    maxRequest={eligibility?.maxRequest ?? null}
                    creditLimitDefault={eligibility?.creditLimitDefault ?? null}
                    defaultRate={eligibility?.defaultRate ?? null}
                    supportPhone={supportPhone}
                />
            ) : null}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    safe: { flex: 1, backgroundColor: "#F3F4F6" },
    center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#F3F4F6" },
    header: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "#26A69A",
        paddingHorizontal: 16,
        paddingTop: 18,
        paddingBottom: 16,
    },
    hello: { color: "#fff", fontSize: 20, fontWeight: "700" },
    sub: { color: "#E0F2F1", fontSize: 13, marginTop: 2 },
    logout: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: "rgba(255,255,255,0.18)" },
    logoutText: { color: "#fff", fontWeight: "600" },
    content: { padding: 16, paddingBottom: 32 },
    card: {
        backgroundColor: colors.cardBg,
        borderRadius: 12,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: colors.border,
    },
    listCard: { borderRadius: 12, overflow: "hidden", marginBottom: 16 },
    cardLabel: { color: "#6B7280", fontSize: 12, fontWeight: "600", textTransform: "uppercase" },
    big: { fontSize: 28, fontWeight: "800", color: "#111827", marginVertical: 6 },
    row: { flexDirection: "row", marginTop: 8, marginBottom: 16, gap: 12 },
    value: { fontSize: 16, fontWeight: "700", color: "#111827", marginTop: 2 },
    primaryButton: { backgroundColor: colors.primary, borderRadius: 10, paddingVertical: 14, alignItems: "center" },
    primaryButtonMuted: { opacity: 0.6 },
    primaryButtonText: { color: "#fff", fontSize: 16, fontWeight: "700" },
    blocked: { color: "#B45309", marginTop: 10, fontSize: 13 },
    support: { textAlign: "center", color: "#374151", fontSize: 14 },
    supportLink: { color: colors.primary, fontWeight: "700" },
});
