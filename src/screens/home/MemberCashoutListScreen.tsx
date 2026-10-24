import React, { useCallback, useEffect, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    Alert,
    ScrollView,
    ActivityIndicator,
    RefreshControl,
} from "react-native";
import { useFocusEffect, useRoute } from "@react-navigation/native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import DropDownPicker from "react-native-dropdown-picker";
import CashoutsListComponent from "../../components/screenSections/MemberCashoutsComponent";
import MemberCashoutActions from "../../components/modals/MemberCashoutActions";
import ReferenceDataMissingBanner from "../../components/ReferenceDataMissingBanner";
import { CORE_DATA_SETTINGS_MESSAGE } from "../../services/coreData";
import { toCashoutMemberDropdownItems } from "../../utils/referenceDataFetch";
import { resolveDropDownPickerValue } from "../../utils/dropdownItems";
import { getDropdownPickerModalProps } from "../../styles";
import useMemberDropdownSearch from "../../hooks/useMemberDropdownSearch";
import {
    loadCashoutMembersFromSQLite,
    hasCashoutReferenceData,
    mapStoredMemberToCashoutSelection,
    fetchCashoutMemberDetails,
    type CashoutMemberSelection,
} from "../../services/cashoutReferenceData";

const MemberCashoutListScreen: React.FC = () => {
    const route = useRoute();
    const routeParams = route.params as { memberId?: number } | undefined;
    const [loadingMemberDetails, setLoadingMemberDetails] = useState(false);
    const [commonData, setCommonData] = useState<{ members?: any[] }>({});
    const [memberValue, setMemberValue] = useState<number | null>(null);
    const [selectedMember, setSelectedMember] = useState<CashoutMemberSelection | null>(null);
    const [memberOpen, setMemberOpen] = useState(false);
    const [memberItems, setMemberItems] = useState<{ label: string; value: number }[]>([]);
    const [allMemberItems, setAllMemberItems] = useState<{ label: string; value: number }[]>([]);
    const [dropdownDisabled, setDropdownDisabled] = useState(false);
    const [referenceDataMissing, setReferenceDataMissing] = useState(false);
    const [pullRefreshing, setPullRefreshing] = useState(false);
    const [balanceRefreshKey, setBalanceRefreshKey] = useState(0);
    const [cashoutsRefreshKey, setCashoutsRefreshKey] = useState(0);

    const applyAutoSelection = useCallback(
        (members: any[]) => {
            const applyMember = (member: any) => {
                setMemberValue(Number(member.id));
                setDropdownDisabled(false);
            };

            void (async () => {
                try {
                    const userDataString = await AsyncStorage.getItem("user");
                    if (!userDataString) {
                        return;
                    }

                    const userData = JSON.parse(userDataString);
                    const userGroups: string[] = userData?.user_groups || [];
                    const isMemberOnly =
                        !userGroups.includes("transporter") &&
                        !userGroups.includes("employee");

                    if (isMemberOnly && userData?.member_id) {
                        const matched = members.find(
                            (member) => Number(member.id) === Number(userData.member_id)
                        );
                        if (matched) {
                            setMemberValue(Number(matched.id));
                            setDropdownDisabled(true);
                            return;
                        }
                    }

                    if (routeParams?.memberId != null) {
                        const matched = members.find(
                            (member) => Number(member.id) === Number(routeParams.memberId)
                        );
                        if (matched) {
                            applyMember(matched);
                        }
                    }
                } catch (error) {
                    console.error("[Cashouts] Failed to apply auto-selection:", error);
                }
            })();
        },
        [routeParams?.memberId]
    );

    const loadReferenceData = useCallback(async () => {
        try {
            const members = await loadCashoutMembersFromSQLite();

            if (!hasCashoutReferenceData(members)) {
                setReferenceDataMissing(true);
                setCommonData({ members: [] });
                setMemberItems([]);
                return;
            }

            setReferenceDataMissing(false);
            setCommonData({ members });
            const memberDropdownItems = toCashoutMemberDropdownItems(members);
            setAllMemberItems(memberDropdownItems);
            setMemberItems(memberDropdownItems);
            applyAutoSelection(members);
        } catch (error: any) {
            console.error("[Cashouts] Failed to load members from SQLite:", error);
            Alert.alert("Error", "Failed to load members");
        }
    }, [applyAutoSelection]);

    useEffect(() => {
        loadReferenceData();
    }, [loadReferenceData]);

    useFocusEffect(
        useCallback(() => {
            loadReferenceData();
        }, [loadReferenceData])
    );

    useEffect(() => {
        let cancelled = false;

        const loadSelectedMemberDetails = async () => {
            if (!memberValue) {
                setSelectedMember(null);
                return;
            }

            const storedMember = commonData?.members?.find(
                (member) => Number(member.id) === Number(memberValue)
            );

            if (!storedMember) {
                setSelectedMember(null);
                return;
            }

            setLoadingMemberDetails(true);
            try {
                const details = await fetchCashoutMemberDetails(memberValue, storedMember);
                if (!cancelled) {
                    setSelectedMember(
                        details ?? mapStoredMemberToCashoutSelection(storedMember)
                    );
                }
            } catch (error) {
                console.error("[Cashouts] Failed to load member details:", error);
                if (!cancelled) {
                    setSelectedMember(mapStoredMemberToCashoutSelection(storedMember));
                }
            } finally {
                if (!cancelled) {
                    setLoadingMemberDetails(false);
                }
            }
        };

        void loadSelectedMemberDetails();

        return () => {
            cancelled = true;
        };
    }, [memberValue, commonData?.members]);

    const { handleMemberSearch, resetMemberDropdownItems } = useMemberDropdownSearch({
        members: commonData.members || [],
        setMembers: (members) => setCommonData((prev) => ({ ...prev, members })),
        allMemberItems,
        setAllMemberItems,
        setMemberItems,
        logContext: "Cashouts",
        extendedSearch: true,
    });

    const handleRefresh = async () => {
        setCashoutsRefreshKey((key) => key + 1);
        try {
            const members = await loadCashoutMembersFromSQLite();

            if (!hasCashoutReferenceData(members)) {
                setReferenceDataMissing(true);
                setCommonData({ members: [] });
                setMemberItems([]);
                return;
            }

            setReferenceDataMissing(false);
            setCommonData({ members });
            const memberDropdownItems = toCashoutMemberDropdownItems(members);
            setAllMemberItems(memberDropdownItems);
            setMemberItems(memberDropdownItems);

            if (!memberValue) {
                return;
            }

            const storedMember = members.find(
                (member) => Number(member.id) === Number(memberValue)
            );

            if (storedMember) {
                const details = await fetchCashoutMemberDetails(memberValue, storedMember);
                setSelectedMember(
                    details ?? mapStoredMemberToCashoutSelection(storedMember)
                );
            }
        } catch (error) {
            console.error("[Cashouts] Refresh failed:", error);
            Alert.alert("Error", "Failed to refresh data.");
        }
    };

    const handlePullRefresh = async () => {
        setPullRefreshing(true);
        setBalanceRefreshKey((key) => key + 1);
        try {
            await handleRefresh();
        } finally {
            setPullRefreshing(false);
        }
    };

    return (
        <View style={styles.container}>
            <View style={styles.headerRow}>
                <Text style={styles.header}>Cashouts</Text>
            </View>

            <ReferenceDataMissingBanner
                visible={referenceDataMissing}
                message={CORE_DATA_SETTINGS_MESSAGE}
            />

            <View style={styles.dropdownWrapper}>
                <DropDownPicker
                    {...getDropdownPickerModalProps("Select member")}
                    open={memberOpen}
                    value={memberValue}
                    items={memberItems}
                    setOpen={setMemberOpen}
                    setValue={(callback) => {
                        const next = resolveDropDownPickerValue(callback, memberValue);
                        setMemberValue(next as number | null);
                    }}
                    setItems={setMemberItems}
                    placeholder="Select member"
                    searchable
                    disableLocalSearch
                    searchPlaceholder="Search name, phone, member no or ID no..."
                    onChangeSearchText={handleMemberSearch}
                    onClose={resetMemberDropdownItems}
                    disabled={dropdownDisabled}
                    zIndex={5000}
                    zIndexInverse={1000}
                    style={styles.dropdown}
                    dropDownContainerStyle={styles.dropdownContainer}
                    listMode="SCROLLVIEW"
                    maxHeight={300}
                    scrollViewProps={{
                        nestedScrollEnabled: true,
                    }}
                />
            </View>

            <View style={{ flex: 1 }}>
                {!memberValue ? (
                    <View style={styles.emptyState}>
                        <Text style={styles.emptyText}>
                            Please select a member to view cashouts.
                        </Text>
                    </View>
                ) : loadingMemberDetails && !selectedMember ? (
                    <View style={styles.emptyState}>
                        <ActivityIndicator size="large" color="#1E88E5" />
                        <Text style={styles.loadingText}>Loading member details...</Text>
                    </View>
                ) : (
                    <ScrollView
                        style={styles.contentArea}
                        contentContainerStyle={styles.contentAreaContainer}
                        showsVerticalScrollIndicator={true}
                        nestedScrollEnabled={true}
                        refreshControl={
                            <RefreshControl
                                refreshing={pullRefreshing}
                                onRefresh={() => void handlePullRefresh()}
                                colors={["#1E88E5"]}
                                tintColor="#1E88E5"
                            />
                        }
                    >
                        {selectedMember?.primary_phone ? (
                            <Text style={styles.memberPhone}>
                                Phone: {String(selectedMember.primary_phone)}
                            </Text>
                        ) : null}
                        <View style={styles.actionsWrapper}>
                            <MemberCashoutActions
                                memberId={memberValue}
                                selectedMember={selectedMember}
                                setSelectedmember={setSelectedMember}
                                onRefresh={handleRefresh}
                                balanceRefreshKey={balanceRefreshKey}
                                storedMember={
                                    commonData?.members?.find(
                                        (member) => Number(member.id) === Number(memberValue)
                                    ) ?? null
                                }
                            />
                        </View>
                        <View style={styles.listWrapper}>
                            <CashoutsListComponent memberId={memberValue} refreshKey={cashoutsRefreshKey} />
                        </View>
                    </ScrollView>
                )}
            </View>
        </View>
    );
};

export default MemberCashoutListScreen;

const styles = StyleSheet.create({
    memberPhone: {
        fontSize: 14,
        color: "#374151",
        fontWeight: "600",
        marginBottom: 8,
        paddingHorizontal: 4,
    },
    container: {
        flex: 1,
        padding: 20,
        backgroundColor: "#f7fafc",
        overflow: "visible",
    },
    headerRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 16,
    },
    header: { fontSize: 22, fontWeight: "700", color: "#1E88E5" },
    dropdownWrapper: {
        zIndex: 5000,
        marginBottom: 16,
        overflow: "visible",
    },
    dropdown: {
        borderColor: "#ccc",
    },
    dropdownContainer: {
        borderColor: "#ccc",
        maxHeight: 300,
        elevation: 10,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 3.84,
    },
    emptyState: {
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        paddingVertical: 60,
    },
    emptyText: {
        fontSize: 16,
        color: "#6b7280",
        textAlign: "center",
        fontWeight: "500",
    },
    loadingText: {
        marginTop: 12,
        fontSize: 15,
        color: "#6b7280",
    },
    contentArea: {
        flex: 1,
        marginTop: 12,
    },
    contentAreaContainer: {
        flexGrow: 1,
        paddingBottom: 20,
    },
    actionsWrapper: {
        marginBottom: 16,
    },
    listWrapper: {
        minHeight: 400,
    },
});
