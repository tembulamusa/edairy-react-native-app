import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Alert, StyleSheet } from "react-native";
import MaterialIcons from "react-native-vector-icons/MaterialIcons";
import { useNavigation } from "@react-navigation/native";
import CashoutRequestModal from "./CashoutRequestModal";
import MemberBalanceCard from "../MemberBalanceCard";
import useMemberBalances from "../../hooks/useMemberBalances";
import {
    fetchCashoutMemberDetails,
    mapStoredMemberToCashoutSelection,
} from "../../services/cashoutReferenceData";
import type { MemberBalanceField } from "../../services/memberBalanceService";

import {
    fetchMemberCreditEligibility,
    type MemberCreditEligibility,
} from "../../services/cashoutService";

// Wallet balance is intentionally not loaded on the cashout screen.
const CASHOUT_BALANCE_FIELDS: MemberBalanceField[] = ["creditLimit"];

type MemberCashoutActionsProps = {
    memberId: number;
    selectedMember: any;
    setSelectedmember: (member: any) => void;
    onRefresh?: () => void;
    storedMember?: any | null;
    /** Increment to force a balance refresh (e.g. parent pull-to-refresh). */
    balanceRefreshKey?: number;
};

const MemberCashoutActions: React.FC<MemberCashoutActionsProps> = ({
    memberId,
    selectedMember,
    onRefresh,
    setSelectedmember,
    storedMember,
    balanceRefreshKey,
}) => {
    const navigation = useNavigation();
    const [isCashoutModalVisible, setIsCashoutModalVisible] = useState(false);
    const [loading, setLoading] = useState(false);
    const {
        balances,
        refreshing: refreshingBalances,
        error: balancesError,
        refresh: refreshBalances,
    } = useMemberBalances(memberId, {
        fields: CASHOUT_BALANCE_FIELDS,
        pollIntervalMs: 20000,
    });

    const [eligibility, setEligibility] = useState<MemberCreditEligibility | null>(null);

    const currentMemberRef = React.useRef<number | null>(memberId ?? null);
    currentMemberRef.current = memberId ?? null;

    const refreshEligibility = React.useCallback(async () => {
        if (!memberId) {
            setEligibility(null);
            return;
        }
        const requestedFor = memberId;
        try {
            const result = await fetchMemberCreditEligibility(requestedFor);
            // A slow response for the previous member must not overwrite the new one.
            if (currentMemberRef.current === requestedFor) {
                setEligibility(result);
            }
        } catch (error) {
            console.warn("[Cashouts] Eligibility check failed:", error);
        }
    }, [memberId]);

    useEffect(() => {
        setEligibility(null);
        void refreshEligibility();
    }, [refreshEligibility]);

    const refreshAll = async () => {
        await Promise.all([refreshBalances(), refreshEligibility()]);
    };

    // Use refs to avoid state changes that trigger re-renders
    const stableNextLevel = React.useRef<string | null>(null);
    const nextLevelChangeCount = React.useRef(0);

    const refreshMemberData = async () => {
        try {
            setLoading(true);

            const fallbackMember = storedMember ?? selectedMember;
            const details = await fetchCashoutMemberDetails(memberId, fallbackMember);

            if (details) {
                const newNextLevel = details?.next_level?.toLowerCase() ?? "";

                if (stableNextLevel.current === null) {
                    stableNextLevel.current = newNextLevel;
                } else if (stableNextLevel.current === newNextLevel) {
                    nextLevelChangeCount.current = 0;
                } else {
                    nextLevelChangeCount.current += 1;
                    if (nextLevelChangeCount.current >= 2) {
                        stableNextLevel.current = newNextLevel;
                        nextLevelChangeCount.current = 0;
                    }
                }

                setSelectedmember(details);
            } else if (fallbackMember) {
                setSelectedmember(mapStoredMemberToCashoutSelection(fallbackMember));
            }

            if (onRefresh) {
                await onRefresh();
            }
        } catch (error) {
            console.error("Error refreshing member:", error);
            Alert.alert("Error", "Could not refresh member data");
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        if (!memberId) return;

        // Clear stable values when member changes
        stableNextLevel.current = null;
        nextLevelChangeCount.current = 0;

        refreshMemberData();

        const interval = setInterval(() => {
            refreshMemberData();
        }, 20000); // every 20 seconds

        return () => clearInterval(interval);
    }, [memberId]); // Only depend on memberId to prevent cascading effects

    useEffect(() => {
        if (balanceRefreshKey) {
            void refreshAll();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [balanceRefreshKey]);

    const blocked = Boolean(eligibility && !eligibility.canBorrow);

    const formatKes = (value: number) =>
        `KES ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    /** Short line shown under the button. */
    const blockedSummary = (): string | null => {
        if (!eligibility || eligibility.canBorrow) {
            return null;
        }
        switch (eligibility.code) {
            case "PENDING_APPLICATION":
                return "Pending loan application";
            case "LIMIT_INSUFFICIENT":
                return "Credit limit below the minimum borrowable amount";
            case "NO_CREDIT_LIMIT":
                return "No credit limit available";
            case "MEMBER_STATUS":
                return "Member account cannot borrow";
            default:
                return "Member cannot borrow right now";
        }
    };

    /** Full explanation from the API, with the figures that matter for this reason. */
    const showBlockedDetails = () => {
        if (!eligibility || eligibility.canBorrow) {
            return;
        }
        const lines: string[] = [eligibility.reason || "This member cannot borrow right now."];
        const pending = eligibility.pendingApplication;
        if (eligibility.code === "PENDING_APPLICATION" && pending) {
            lines.push(
                "",
                `Application #${pending.id}`,
                `Status: ${String(pending.status).replace(/_/g, " ").toLowerCase()}`,
                `Requested: ${formatKes(Number(pending.requested_amount) || 0)}`
            );
        }
        if (eligibility.code === "LIMIT_INSUFFICIENT" || eligibility.code === "NO_CREDIT_LIMIT") {
            const shortfall = Math.max(0, eligibility.minLoanAmount - eligibility.availableCredit);
            lines.push(
                "",
                `Credit limit: ${formatKes(eligibility.availableCredit)}`,
                `Minimum to borrow: ${formatKes(eligibility.minLoanAmount)}`,
                `Shortfall: ${formatKes(shortfall)}`,
                "",
                "Milk delivered by the member raises the credit limit."
            );
        }
        Alert.alert("Cannot Request Cashout", lines.join("\n"));
    };

    const handleCashoutPress = () => {
        if (blocked) {
            showBlockedDetails();
            return;
        }
        setIsCashoutModalVisible(true);
    };

    const renderBalanceCard = () => (
        <MemberBalanceCard
            balances={balances}
            refreshing={refreshingBalances}
            error={balancesError}
            onRefresh={() => void refreshAll()}
            rows={[
                {
                    // One line: credit limit (credit rate) / member balance (default rate).
                    key: "creditLimit",
                    label: "Credit limit",
                    value: eligibility?.creditLimit ?? balances?.creditLimit,
                    unit: "KES",
                    display: (() => {
                        const limit = eligibility?.creditLimit ?? balances?.creditLimit;
                        const fmt = (v: number) =>
                            v.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                        if (limit == null) return "N/A";
                        const bal = eligibility?.creditLimitDefault;
                        return bal != null ? `KES ${fmt(limit)} / ${fmt(bal)}` : `KES ${fmt(limit)}`;
                    })(),
                },
            ]}
            actionLabel="Request Cashout / Loan"
            onActionPress={handleCashoutPress}
            actionDisabled={blocked}
            actionNote={blockedSummary()}
            onActionNotePress={blocked ? showBlockedDetails : undefined}
        />
    );

    const renderCashoutModal = () => (
        <CashoutRequestModal
            visible={isCashoutModalVisible}
            onClose={() => setIsCashoutModalVisible(false)}
            onSubmit={async () => {
                await refreshAll();
                if (onRefresh) {
                    onRefresh();
                }
            }}
            selectedMember={selectedMember}
            memberId={memberId}
            creditLimit={eligibility?.creditLimit ?? balances?.creditLimit ?? null}
            chargePerLitre={eligibility?.chargePerLitre ?? null}
            advanceRate={eligibility?.advanceRate ?? null}
            maxRequest={eligibility?.maxRequest ?? null}
            creditLimitDefault={eligibility?.creditLimitDefault ?? null}
            defaultRate={eligibility?.defaultRate ?? null}
            supportPhone={eligibility?.supportPhone ?? null}
        />
    );

    const renderContent = () => {
        if (!selectedMember) {
            return (
                <View style={styles.emptyState}>
                    <Text style={styles.emptyText}>
                        Please select a member to view cashouts.
                    </Text>
                </View>
            );
        }

        // Use stable values to prevent flickering
        const nextLevel = stableNextLevel.current || selectedMember?.next_level?.toLowerCase() || "";

        // ---- Case: Needs Liveness ----
        if (nextLevel === "liveness") {
            return (
                <View style={{ alignItems: "center", paddingTop: 20 }}>
                    <Text style={{ fontSize: 18, textAlign: "center", marginBottom: 16 }}>
                        You need to take a liveness test to proceed.
                    </Text>

                    <TouchableOpacity
                        onPress={() => {
                            const url = `https://dev.edairy.africa/registration/liveness-check/${selectedMember?.uuid}`;
                            navigation.navigate("Members" as never, {
                                screen: "LivenessCheck",
                                params: { url },
                            } as never);
                        }}
                        style={styles.livenessButton}
                    >
                        <MaterialIcons name="videocam" size={22} color="#fff" style={{ marginRight: 8 }} />
                        <Text style={styles.livenessButtonText}>Proceed to Liveness Test</Text>
                    </TouchableOpacity>
                </View>
            );
        }

        // ---- Case: Needs admin verification ----
        if (nextLevel === "admin_verify") {
            return (
                <View style={styles.warningContainer}>
                    <MaterialIcons name="warning" size={40} color="#d97706" />
                    <Text style={styles.warningText}>
                        Please wait for system verification or contact admin for this action.
                    </Text>

                    <TouchableOpacity
                        onPress={() => Alert.alert("Notification", "Admin will be notified.")}
                        style={styles.notifyButton}
                    >
                        <MaterialIcons name="notifications-active" size={20} color="#fff" style={{ marginRight: 6 }} />
                        <Text style={styles.notifyButtonText}>Notify Admin</Text>
                    </TouchableOpacity>
                </View>
            );
        }

        // ---- Default: credit limit + cashout request (eligibility from the API) ----
        return <View>{renderBalanceCard()}</View>;
    };

    // Rendered outside the branches so a background refresh that changes the
    // branch can't unmount the modal mid-OTP.
    return (
        <>
            {renderContent()}
            {selectedMember ? renderCashoutModal() : null}
        </>
    );
};

export default MemberCashoutActions;

// ---- Styles ----
const styles = StyleSheet.create({
    emptyState: { justifyContent: "center", alignItems: "center", paddingVertical: 20, minHeight: 80 },
    emptyText: { fontSize: 16, color: "#6b7280", textAlign: "center", fontWeight: "500" },
    livenessButton: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#1E88E5",
        paddingVertical: 14,
        paddingHorizontal: 24,
        borderRadius: 30,
        shadowColor: "#000",
        shadowOpacity: 0.1,
        shadowOffset: { width: 0, height: 2 },
        shadowRadius: 4,
        elevation: 3,
    },
    livenessButtonText: { color: "#fff", fontWeight: "600", fontSize: 16 },
    warningContainer: {
        backgroundColor: "#FEF3C7",
        borderColor: "#FBBF24",
        borderWidth: 1,
        borderRadius: 12,
        padding: 20,
        alignItems: "center",
        justifyContent: "center",
        marginHorizontal: 10,
        marginTop: 40,
    },
    warningText: {
        color: "#92400E",
        fontSize: 16,
        fontWeight: "500",
        textAlign: "center",
        marginVertical: 12,
        lineHeight: 22,
    },
    notifyButton: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: "#F59E0B",
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderRadius: 25,
        elevation: 2,
    },
    notifyButtonText: { color: "#fff", fontSize: 15, fontWeight: "600" },
    cashoutButtonContainer: {
        alignSelf: "flex-end", // floats to the right
        flexDirection: "row",
        alignItems: "center",
        marginTop: 8,
    },
    cashoutButtonText2: {
        color: "#1E88E5",
        fontStyle: "italic", // italicized
        fontWeight: "600", // semibold
        textDecorationLine: "underline", // underlined
        marginLeft: 4, // small spacing from icon
    },
});
