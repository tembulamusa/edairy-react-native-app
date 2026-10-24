import React, { useCallback, useContext, useEffect, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    Switch,
    TouchableOpacity,
    Alert,
    ActivityIndicator,
    TextInput,
    Modal,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
// @ts-ignore - library lacks TypeScript declarations in current setup
import Icon from "react-native-vector-icons/MaterialIcons";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import DropDownPicker from "react-native-dropdown-picker";
import { useSync } from "../../context/SyncContext";
import { AuthContext } from "../../AuthContext";
import CustomAlert from "../../components/utils/customAlert";
import fetchCommonData, { clearCommonDataCache } from "../../components/utils/fetchCommonData";
import {
    saveMeasuringCan,
    getMeasuringCan,
    initDatabase,
    hasShifts,
    saveShifts,
    hasMeasuringCans,
    saveMeasuringCans,
    saveTransporterStatus,
    getFailedSyncQueueCount,
    MAX_SYNC_QUEUE_RETRIES,
} from "../../services/offlineDatabase";
import {
    USER_PREFERENCES_KEY,
    DEFAULT_DAIRY_NAME,
    DEFAULT_OFFLINE_REFERENCE_SYNC_HOURS,
    formatDbuBrandingName,
    saveDairyName,
    saveOfflineReferenceSyncHours,
    getOfflineReferenceSyncHours,
} from "../../utils/userPreferences";
import { notifyHeaderRefresh } from "../../utils/headerRefresh";
import {
    formatAppInstanceSlug,
    formatInstanceApiHostPreview,
    buildInstanceApiHost,
    loadAppInstanceConfig,
    saveAppInstanceConfig,
} from "../../utils/appInstanceConfig";
import {
    yieldForProgressPaint,
    type CoreDataProgressUpdate,
} from "../../services/coreData";

type PreferenceKey =
    | "notifications_enabled"
    | "biometrics_enabled"
    | "dark_mode_enabled"
    | "auto_print_enabled"
    | "scale_connection_type"
    | "dairy_name"
    | "offline_reference_sync_hours";

const OFFLINE_SYNC_HOUR_OPTIONS = [12, 24, 48, 72];

const preferenceDefaults: Record<PreferenceKey, boolean | string | number> = {
    notifications_enabled: true,
    biometrics_enabled: false,
    dark_mode_enabled: false,
    auto_print_enabled: true,
    scale_connection_type: "ble",
    dairy_name: DEFAULT_DAIRY_NAME,
    offline_reference_sync_hours: DEFAULT_OFFLINE_REFERENCE_SYNC_HOURS,
};

const SettingsScreen: React.FC = () => {
    const navigation = useNavigation<any>();

    const refreshFailedSyncCount = useCallback(async () => {
        try {
            const count = await getFailedSyncQueueCount();
            setFailedSyncCount(count);
        } catch {
            setFailedSyncCount(0);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            void refreshFailedSyncCount();
        }, [refreshFailedSyncCount])
    );
    const { updateOnlineReferenceData, isUpdatingOnlineData } = useSync();
    const { logout } = useContext(AuthContext);
    const [user, setUser] = useState<any | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [preferences, setPreferences] = useState<Record<PreferenceKey, boolean | string | number>>(preferenceDefaults);
    const [updateProgress, setUpdateProgress] = useState<CoreDataProgressUpdate | null>(null);
    const [showUpdateProgress, setShowUpdateProgress] = useState(false);
    const [showUpdateSuccess, setShowUpdateSuccess] = useState(false);

    // Scale connection type dropdown state
    const [scaleTypeOpen, setScaleTypeOpen] = useState(false);
    const [offlineSyncHoursOpen, setOfflineSyncHoursOpen] = useState(false);
    const [failedSyncCount, setFailedSyncCount] = useState(0);
    const [scaleTypeItems, setScaleTypeItems] = useState([
        { label: "Bluetooth Low Energy (BLE)", value: "ble" },
        { label: "Classic Bluetooth", value: "classic" },
    ]);

    // Measuring can states (for transporters)
    const [isTransporter, setIsTransporter] = useState(false);
    const [transporterId, setTransporterId] = useState<number | null>(null);
    const [measuringCanOpen, setMeasuringCanOpen] = useState(false);
    const [measuringCanValue, setMeasuringCanValue] = useState<number | null>(null);
    const [measuringCanItems, setMeasuringCanItems] = useState<any[]>([]);
    const [measuringCans, setMeasuringCans] = useState<any[]>([]);
    const [loadingMeasuringCans, setLoadingMeasuringCans] = useState(false);

    // Data sync states
    const [syncingData, setSyncingData] = useState(false);
    const [syncStatus, setSyncStatus] = useState<string>("");

    // Server configuration states
    const [appInstanceNameInput, setAppInstanceNameInput] = useState("");
    const [appInstanceSaving, setAppInstanceSaving] = useState(false);

    // Data clearing states
    const [clearingData, setClearingData] = useState(false);

    const [dairyNameInput, setDairyNameInput] = useState(DEFAULT_DAIRY_NAME);
    const [dairyNameSaving, setDairyNameSaving] = useState(false);

    const appInstanceSlugPreview = formatAppInstanceSlug(appInstanceNameInput);
    const appInstanceHostPreview = formatInstanceApiHostPreview(appInstanceSlugPreview);

    const loadSettings = useCallback(async () => {
        try {
            setLoading(true);
            const storedUser = await AsyncStorage.getItem("user");
            let userData = null;
            if (storedUser) {
                userData = JSON.parse(storedUser);
                setUser(userData);

                // Check if user is a transporter
                const userGroups = userData?.user_groups || [];
                const isUserTransporter = userGroups.includes("transporter");
                setIsTransporter(isUserTransporter);

                if (isUserTransporter) {
                    console.log("[Settings] User is a transporter, loading measuring cans...");
                    await loadMeasuringCans(userData);
                }
            } else {
                setUser(null);
            }

            const storedPrefs = await AsyncStorage.getItem(USER_PREFERENCES_KEY);
            if (storedPrefs) {
                const parsed = JSON.parse(storedPrefs);
                setPreferences({
                    ...preferenceDefaults,
                    ...parsed,
                    offline_reference_sync_hours:
                        Number(parsed.offline_reference_sync_hours) ||
                        DEFAULT_OFFLINE_REFERENCE_SYNC_HOURS,
                });
                setDairyNameInput(
                    formatDbuBrandingName(
                        (parsed.dairy_name || DEFAULT_DAIRY_NAME).trim() || DEFAULT_DAIRY_NAME
                    )
                );
            } else {
                setPreferences(preferenceDefaults);
                setDairyNameInput(DEFAULT_DAIRY_NAME);
            }

            const instanceConfig = await loadAppInstanceConfig();
            if (instanceConfig?.display_name) {
                setAppInstanceNameInput(instanceConfig.display_name);
            }
        } catch (error) {
            console.error("[Settings] Failed to load settings", error);
            Alert.alert("Error", "Failed to load settings.");
        } finally {
            setLoading(false);
        }
    }, []);

    // Load measuring cans for transporter
    const loadMeasuringCans = useCallback(async (userData: any) => {
        try {
            setLoadingMeasuringCans(true);

            // Get transporter details
            const transporters = await fetchCommonData({ name: "transporters", cachable: false });
            const matchedTransporter = (transporters || []).find((t: any) => t.member_id === userData.member_id);

            if (matchedTransporter) {
                setTransporterId(matchedTransporter.id);
                console.log("[Settings] Matched transporter ID:", matchedTransporter.id);

                // Fetch measuring cans for this transporter
                const measuringCansData = await fetchCommonData({
                    name: "measuring_cans",
                    cachable: false,
                    params: { transporter_id: matchedTransporter.id }
                });

                setMeasuringCans(measuringCansData || []);

                // Create dropdown items
                const canItems = (measuringCansData || []).map((c: any) => ({
                    label: c.can_id || `Can ${c.id}`,
                    value: c.id
                }));
                setMeasuringCanItems(canItems);

                // Load saved measuring can from SQLite
                const savedCan = await getMeasuringCan(userData.member_id);
                if (savedCan) {
                    setMeasuringCanValue(savedCan.id);
                    console.log("[Settings] Loaded saved measuring can:", savedCan.can_id);
                } else if (measuringCansData && measuringCansData.length > 0) {
                    // Auto-select first can if none saved
                    const firstCan = measuringCansData[0];
                    setMeasuringCanValue(firstCan.id);
                    // Save it
                    await saveMeasuringCan({
                        user_id: userData.member_id,
                        measuring_can_id: firstCan.id,
                        measuring_can_name: firstCan.can_id || `Can ${firstCan.id}`,
                        measuring_can_tare_weight: firstCan.tare_weight || 0
                    });
                    console.log("[Settings] Auto-selected and saved first measuring can");
                }
            } else {
                console.log("[Settings] No transporter found for user");
            }
        } catch (error) {
            console.error("[Settings] Error loading measuring cans:", error);
        } finally {
            setLoadingMeasuringCans(false);
        }
    }, []);

    useEffect(() => {
        loadSettings();
    }, [loadSettings]);

    const handleUpdateOnlineData = useCallback(async () => {
        try {
            setSyncingData(true);
            setSyncStatus("Updating online data...");
            setUpdateProgress({
                step: "starting",
                label: "Preparing update…",
                current: 0,
                total: 9,
                percent: 0,
            });
            setShowUpdateProgress(true);
            // Paint the modal before downloads start (otherwise it can stay at 0%).
            await yieldForProgressPaint();

            const result = await updateOnlineReferenceData((progress) => {
                setUpdateProgress({ ...progress });
                setSyncStatus(progress.label);
            });

            setShowUpdateProgress(false);
            setUpdateProgress(null);

            if (result.success) {
                setSyncStatus("✓ Online data updated");
                setShowUpdateSuccess(true);
            } else {
                const message =
                    result.error ||
                    "Could not download online data. Make sure you are connected to the internet and try again.";
                setSyncStatus("Update failed");
                Alert.alert("Update Failed", message);
            }
        } catch (error: any) {
            console.error("[SETTINGS] Update online data failed:", error);
            setShowUpdateProgress(false);
            setUpdateProgress(null);
            const message =
                error?.message ||
                "Could not download online data. Please try again.";
            setSyncStatus("Update failed — try again later");
            Alert.alert("Update Failed", message);
        } finally {
            setSyncingData(false);
            setTimeout(() => setSyncStatus(""), 5000);
        }
    }, [updateOnlineReferenceData]);

    const handleToggle = async (key: PreferenceKey, value: boolean | string | number) => {
        try {
            setSaving(true);
            const nextPrefs = { ...preferences, [key]: value };
            setPreferences(nextPrefs);
            await AsyncStorage.setItem(USER_PREFERENCES_KEY, JSON.stringify(nextPrefs));
            if (key === "offline_reference_sync_hours") {
                await saveOfflineReferenceSyncHours(Number(value));
            }
        } catch (error) {
            Alert.alert("Error", "Failed to save preference. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    const handleSaveDairyName = async () => {
        const trimmed = dairyNameInput.trim();
        if (!trimmed) {
            Alert.alert("Error", "Please enter a dairy name.");
            return;
        }

        try {
            setDairyNameSaving(true);
            await saveDairyName(trimmed);
            const nextPrefs = { ...preferences, dairy_name: trimmed };
            setPreferences(nextPrefs);
            setDairyNameInput(trimmed);
            notifyHeaderRefresh();
            Alert.alert("Saved", "Dairy name updated. It will appear in the app header.");
        } catch (error) {
            console.error("[Settings] Error saving dairy name:", error);
            Alert.alert("Error", "Failed to save dairy name.");
        } finally {
            setDairyNameSaving(false);
        }
    };

    const handleMeasuringCanChange = async (canId: number) => {
        try {
            setSaving(true);
            const selectedCan = measuringCans.find((c: any) => c.id === canId);
            if (selectedCan && user) {
                await saveMeasuringCan({
                    user_id: user.member_id,
                    measuring_can_id: selectedCan.id,
                    measuring_can_name: selectedCan.can_id || `Can ${selectedCan.id}`,
                    measuring_can_tare_weight: selectedCan.tare_weight || 0
                });
                setMeasuringCanValue(canId);
                console.log("[Settings] Saved measuring can:", selectedCan.can_id);
                Alert.alert("Success", "Measuring can saved for offline collections.");
            }
        } catch (error) {
            console.error("[Settings] Error saving measuring can:", error);
            Alert.alert("Error", "Failed to save measuring can.");
        } finally {
            setSaving(false);
        }
    };

    const handleSignOut = async () => {
        try {
            // AuthContext clears memory + AsyncStorage session; offline SQLite credentials stay.
            await logout();
            Alert.alert(
                "Signed Out",
                "You have been signed out. Your offline login credentials are preserved."
            );
        } catch (error) {
            Alert.alert("Error", "Failed to sign out. Please try again.");
        }
    };

    const handleChangePassword = () => {
        Alert.alert("Change Password", "Password change functionality will be available soon.");
    };

    const handleUpdateProfile = () => {
        navigation.navigate("Profile" as never);
    };

    const handleSaveAppInstance = async () => {
        const trimmed = appInstanceNameInput.trim();
        if (!trimmed) {
            Alert.alert("Error", "Please enter an app instance name.");
            return;
        }

        const slug = formatAppInstanceSlug(trimmed);
        if (!slug) {
            Alert.alert("Error", "Please enter a valid app instance name.");
            return;
        }

        try {
            setAppInstanceSaving(true);
            const config = await saveAppInstanceConfig(trimmed);
            setAppInstanceNameInput(config.display_name);
            setDairyNameInput(config.display_name);
            setPreferences((prev) => ({ ...prev, dairy_name: config.display_name }));
            notifyHeaderRefresh();

            Alert.alert(
                "App Instance Updated",
                `API host set to: ${formatInstanceApiHostPreview(config.instance_slug)}\n\nExample login URL:\n${buildInstanceApiHost(config.instance_slug)}/api/login/`,
                [{ text: "OK" }]
            );
        } catch (error: any) {
            console.error("[Settings] Error saving app instance:", error);
            Alert.alert("Error", error?.message || "Failed to save app instance.");
        } finally {
            setAppInstanceSaving(false);
        }
    };

    const handleClearData = async () => {
        Alert.alert(
            "Clear Cached Data",
            "This will clear all cached data (routes, centers, etc.) from your device. Fresh data will be downloaded next time you access these features.\n\nThis action cannot be undone.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Clear Data",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            setClearingData(true);
                            await clearCommonDataCache();
                            Alert.alert(
                                "Data Cleared",
                                "All cached data has been successfully cleared. The app will download fresh data as needed.",
                                [{ text: "OK" }]
                            );
                        } catch (error) {
                            console.error("[Settings] Error clearing data:", error);
                            Alert.alert("Error", "Failed to clear cached data. Please try again.");
                        } finally {
                            setClearingData(false);
                        }
                    }
                }
            ]
        );
    };

    if (loading) {
        return (
            <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color="#1E88E5" />
                <Text style={styles.loadingText}>Loading settings...</Text>
            </View>
        );
    }

    return (
        <>
        <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
            <View style={styles.headerCard}>
                <Icon name="settings" size={32} color="#1E88E5" />
                <Text style={styles.headerTitle} numberOfLines={1} ellipsizeMode="tail">
                    {user?.member_details?.full_name ||
                        `${user?.first_name || ""} ${user?.last_name || ""}`.trim() ||
                        user?.username ||
                        "Settings"}
                </Text>
                <Text style={styles.headerSubtitle}>
                    Manage your profile, preferences, and app experience.
                </Text>
                <Text style={styles.headerSlogan}>
                    Where milk farming gives you wings
                </Text>
            </View>

            {/* Sync Status Banner */}
            {(syncingData || syncStatus) && (
                <View style={[
                    styles.syncBanner,
                    syncStatus.includes('✓') && { backgroundColor: '#DEF7EC', borderColor: '#16a34a' },
                    syncStatus.includes('failed') && { backgroundColor: '#FEE2E2', borderColor: '#EF4444' }
                ]}>
                    {syncingData && <ActivityIndicator size="small" color="#1E88E5" style={{ marginRight: 8 }} />}
                    <Icon 
                        name={syncStatus.includes('✓') ? "check-circle" : syncStatus.includes('failed') ? "error" : "sync"} 
                        size={20} 
                        color={syncStatus.includes('✓') ? "#16a34a" : syncStatus.includes('failed') ? "#EF4444" : "#1E88E5"} 
                    />
                    <Text style={[
                        styles.syncText,
                        syncStatus.includes('✓') && { color: '#166534' },
                        syncStatus.includes('failed') && { color: '#991B1B' }
                    ]}>
                        {syncStatus || "Syncing offline data..."}
                    </Text>
                </View>
            )}

            <View style={styles.section}>
                <Text style={styles.sectionTitle}>Account</Text>
                <View style={styles.card}>
                    <View style={styles.accountRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.accountName}>
                                {user?.member_details?.full_name ||
                                    `${user?.first_name || ""} ${user?.last_name || ""}`.trim() ||
                                    user?.username ||
                                    "Member"}
                            </Text>
                            <Text style={styles.accountEmail}>
                                {user?.email || user?.member_details?.primary_phone || "Email not provided"}
                            </Text>
                        </View>
                        <TouchableOpacity style={styles.outlineButton} onPress={handleUpdateProfile}>
                            <Text style={styles.outlineButtonText}>View Profile</Text>
                        </TouchableOpacity>
                    </View>
                    <TouchableOpacity style={styles.listRow} onPress={handleChangePassword}>
                        <Icon name="lock" size={20} color="#64748b" />
                        <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={styles.listTitle}>Change Password</Text>
                            <Text style={styles.listSubtitle}>Update your password periodically for security.</Text>
                        </View>
                        <Icon name="chevron-right" size={20} color="#cbd5f5" />
                    </TouchableOpacity>
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionTitle}>🌐 Server Configuration</Text>
                <View style={styles.card}>
                    <View style={{ marginBottom: 16 }}>
                        <Text style={styles.listTitle}>App Instance Name</Text>
                        <Text style={styles.listSubtitle}>
                            Used to route API requests to your dairy instance (e.g. Tigania West → tigania-west).
                        </Text>
                        <TextInput
                            style={styles.serverInput}
                            value={appInstanceNameInput}
                            onChangeText={setAppInstanceNameInput}
                            placeholder="e.g. Tigania West"
                            placeholderTextColor="#94a3b8"
                            autoCapitalize="words"
                        />
                        {appInstanceHostPreview ? (
                            <Text style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
                                API host: {appInstanceHostPreview}
                            </Text>
                        ) : null}
                    </View>
                    <TouchableOpacity
                        style={[styles.saveServerButton, appInstanceSaving && { opacity: 0.6 }]}
                        onPress={handleSaveAppInstance}
                        disabled={appInstanceSaving}
                    >
                        {appInstanceSaving ? (
                            <ActivityIndicator size="small" color="#fff" />
                        ) : (
                            <Icon name="save" size={18} color="#fff" />
                        )}
                        <Text style={styles.saveServerButtonText}>
                            {appInstanceSaving ? "Saving..." : "Save App Instance"}
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionTitle}>App Preferences</Text>
                <View style={styles.card}>
                    <View style={{ marginBottom: 16 }}>
                        <Text style={styles.listTitle}>Dairy Name</Text>
                        <Text style={styles.listSubtitle}>
                            Shown in the app header below your first name (replaces the default dairy title).
                        </Text>
                        <TextInput
                            style={styles.serverInput}
                            value={dairyNameInput}
                            onChangeText={setDairyNameInput}
                            placeholder={DEFAULT_DAIRY_NAME}
                            placeholderTextColor="#94a3b8"
                            autoCapitalize="words"
                            autoCorrect={false}
                        />
                        <TouchableOpacity
                            style={[styles.saveServerButton, dairyNameSaving && { opacity: 0.6 }]}
                            onPress={handleSaveDairyName}
                            disabled={dairyNameSaving}
                        >
                            {dairyNameSaving ? (
                                <ActivityIndicator size="small" color="#fff" />
                            ) : (
                                <Icon name="save" size={18} color="#fff" />
                            )}
                            <Text style={styles.saveServerButtonText}>
                                {dairyNameSaving ? "Saving..." : "Save Dairy Name"}
                            </Text>
                        </TouchableOpacity>
                    </View>
                    <View style={styles.preferenceRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.listTitle}>Notifications</Text>
                            <Text style={styles.listSubtitle}>Receive updates about cashouts and deliveries.</Text>
                        </View>
                        <Switch
                            value={Boolean(preferences.notifications_enabled)}
                            onValueChange={(val) => handleToggle("notifications_enabled", val)}
                        />
                    </View>
                    <View style={styles.preferenceRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.listTitle}>Auto Print Receipts</Text>
                            <Text style={styles.listSubtitle}>Automatically print receipts after recordings.</Text>
                        </View>
                        <Switch
                            value={Boolean(preferences.auto_print_enabled)}
                            onValueChange={(val) => handleToggle("auto_print_enabled", val)}
                        />
                    </View>
                    <View style={styles.preferenceRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.listTitle}>Use Biometrics</Text>
                            <Text style={styles.listSubtitle}>Enable biometric authentication at login.</Text>
                        </View>
                        <Switch
                            value={Boolean(preferences.biometrics_enabled)}
                            onValueChange={(val) => handleToggle("biometrics_enabled", val)}
                        />
                    </View>
                    <View style={styles.preferenceRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.listTitle}>Dark Mode</Text>
                            <Text style={styles.listSubtitle}>Reduce eye strain by enabling dark theme.</Text>
                        </View>
                        <Switch
                            value={Boolean(preferences.dark_mode_enabled)}
                            onValueChange={(val) => handleToggle("dark_mode_enabled", val)}
                        />
                    </View>
                    <View style={{ marginVertical: 8 }}>
                        <Text style={styles.listTitle}>🔧 Scale Connection Type</Text>
                        <Text style={styles.listSubtitle}>Choose how to connect to your scale device (BLE recommended).</Text>
                        <DropDownPicker
                            listMode="SCROLLVIEW"
                            open={scaleTypeOpen}
                            value={preferences.scale_connection_type || "ble"}
                            items={scaleTypeItems}
                            setOpen={setScaleTypeOpen}
                            setValue={(callback) => {
                                const value = typeof callback === 'function' ? callback(preferences.scale_connection_type) : callback;
                                handleToggle("scale_connection_type", value);
                            }}
                            setItems={setScaleTypeItems}
                            placeholder="Select connection type"
                            style={{
                                marginTop: 8,
                                borderColor: '#1E88E5',
                                borderWidth: 2,
                                borderRadius: 8,
                                backgroundColor: '#f8fafc'
                            }}
                            dropDownContainerStyle={{
                                borderColor: '#1E88E5',
                                borderWidth: 2,
                                borderRadius: 8,
                                backgroundColor: '#ffffff'
                            }}
                            zIndex={1000}
                            zIndexInverse={3000}
                        />
                        <Text style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                            Current: {preferences.scale_connection_type === "ble" ? "Bluetooth Low Energy" : "Classic Bluetooth"}
                        </Text>
                    </View>
                    <View style={{ marginVertical: 8 }}>
                        <Text style={styles.listTitle}>Update Online Data</Text>
                        <Text style={styles.listSubtitle}>
                            Download core offline data (members, customers, stores, routes, route centers, transporters, shifts, and cans). This does not push your saved records — that happens automatically when you go online.
                        </Text>
                        <TouchableOpacity
                            style={[styles.saveServerButton, { marginTop: 12 }, (syncingData || isUpdatingOnlineData) && { opacity: 0.6 }]}
                            onPress={handleUpdateOnlineData}
                            disabled={syncingData || isUpdatingOnlineData}
                        >
                            {syncingData || isUpdatingOnlineData ? (
                                <ActivityIndicator color="#fff" />
                            ) : (
                                <Text style={styles.saveServerButtonText}>Update Online Data</Text>
                            )}
                        </TouchableOpacity>
                    </View>
                    {failedSyncCount > 0 ? (
                        <View style={{ marginVertical: 8 }}>
                            <Text style={styles.listTitle}>Failed Syncs</Text>
                            <Text style={styles.listSubtitle}>
                                {failedSyncCount} record(s) could not be uploaded after{" "}
                                {MAX_SYNC_QUEUE_RETRIES} attempts and are no longer retried
                                automatically.
                            </Text>
                            <TouchableOpacity
                                style={[styles.saveServerButton, { marginTop: 12, backgroundColor: "#b91c1c" }]}
                                onPress={() =>
                                    navigation.navigate("Members", { screen: "FailedSyncs" })
                                }
                            >
                                <Text style={styles.saveServerButtonText}>
                                    View Failed Syncs ({failedSyncCount})
                                </Text>
                            </TouchableOpacity>
                        </View>
                    ) : null}
                    <View style={{ marginVertical: 8 }}>
                        <Text style={styles.listTitle}>Maximum offline intake time</Text>
                        <Text style={styles.listSubtitle}>
                            Maximum time since the first unpushed offline record (milk collection, store sale, or milk delivery) before further offline saving is blocked until records are pushed online.
                        </Text>
                        <DropDownPicker
                            listMode="SCROLLVIEW"
                            open={offlineSyncHoursOpen}
                            value={Number(
                                preferences.offline_reference_sync_hours ||
                                    DEFAULT_OFFLINE_REFERENCE_SYNC_HOURS
                            )}
                            items={OFFLINE_SYNC_HOUR_OPTIONS.map((hours) => ({
                                label:
                                    hours % 24 === 0 && hours >= 24
                                        ? `${hours / 24} day${hours / 24 === 1 ? "" : "s"} (${hours}h)`
                                        : `${hours} hour${hours === 1 ? "" : "s"}`,
                                value: hours,
                            }))}
                            setOpen={setOfflineSyncHoursOpen}
                            setValue={(callback) => {
                                const current = Number(
                                    preferences.offline_reference_sync_hours ||
                                        DEFAULT_OFFLINE_REFERENCE_SYNC_HOURS
                                );
                                const value =
                                    typeof callback === "function"
                                        ? callback(current)
                                        : callback;
                                if (value != null) {
                                    handleToggle("offline_reference_sync_hours", Number(value));
                                }
                            }}
                            setItems={() => {}}
                            placeholder="Select sync interval"
                            style={{
                                marginTop: 8,
                                borderColor: '#1E88E5',
                                borderWidth: 2,
                                borderRadius: 8,
                                backgroundColor: '#f8fafc',
                            }}
                            dropDownContainerStyle={{
                                borderColor: '#1E88E5',
                                borderWidth: 2,
                                borderRadius: 8,
                                backgroundColor: '#ffffff',
                            }}
                            zIndex={950}
                            zIndexInverse={3050}
                        />
                        <Text style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                            Default: {DEFAULT_OFFLINE_REFERENCE_SYNC_HOURS} hours (2 days) from the first unsaved record. Pending records push automatically when you reconnect.
                        </Text>
                    </View>
                    {/* Measuring Can Selector - Only for transporters */}
                    {isTransporter && (
                        <View style={{ marginVertical: 8 }}>
                            <Text style={styles.listTitle}>⚖️ Default Measuring Can</Text>
                            <Text style={styles.listSubtitle}>
                                Select the measuring can to use for offline collections. This provides the tare weight automatically.
                            </Text>
                            {loadingMeasuringCans ? (
                                <View style={{ padding: 16, alignItems: 'center' }}>
                                    <ActivityIndicator size="small" color="#16a34a" />
                                    <Text style={{ marginTop: 8, color: '#64748b', fontSize: 12 }}>
                                        Loading measuring cans...
                                    </Text>
                                </View>
                            ) : measuringCanItems.length > 0 ? (
                                <>
                                    <DropDownPicker
                                        listMode="SCROLLVIEW"
                                        open={measuringCanOpen}
                                        value={measuringCanValue}
                                        items={measuringCanItems}
                                        setOpen={setMeasuringCanOpen}
                                        setValue={(callback) => {
                                            const value = typeof callback === 'function' ? callback(measuringCanValue) : callback;
                                            if (value !== measuringCanValue) {
                                                handleMeasuringCanChange(value);
                                            }
                                        }}
                                        setItems={setMeasuringCanItems}
                                        placeholder="Select measuring can"
                                        style={{
                                            marginTop: 8,
                                            borderColor: '#16a34a',
                                            borderWidth: 2,
                                            borderRadius: 8,
                                            backgroundColor: '#f8fafc'
                                        }}
                                        dropDownContainerStyle={{
                                            borderColor: '#16a34a',
                                            borderWidth: 2,
                                            borderRadius: 8,
                                            backgroundColor: '#ffffff'
                                        }}
                                        zIndex={900}
                                        zIndexInverse={3100}
                                    />
                                    {measuringCanValue && (
                                        <View style={{ 
                                            marginTop: 8, 
                                            padding: 8, 
                                            backgroundColor: '#DEF7EC', 
                                            borderRadius: 6 
                                        }}>
                                            <Text style={{ fontSize: 11, color: '#166534', fontWeight: '600' }}>
                                                ✓ Tare Weight: {measuringCans.find((c: any) => c.id === measuringCanValue)?.tare_weight || 0} KG
                                            </Text>
                                            <Text style={{ fontSize: 10, color: '#166534', marginTop: 2 }}>
                                                This will be used automatically in offline collections
                                            </Text>
                                        </View>
                                    )}
                                </>
                            ) : (
                                <View style={{ 
                                    marginTop: 8, 
                                    padding: 12, 
                                    backgroundColor: '#FEF3C7', 
                                    borderRadius: 6 
                                }}>
                                    <Text style={{ fontSize: 12, color: '#92400E' }}>
                                        No measuring cans found. Please contact your administrator.
                                    </Text>
                                </View>
                            )}
                        </View>
                    )}
                </View>
            </View>

            <View style={styles.section}>
                <Text style={styles.sectionTitle}>Support</Text>
                <View style={styles.card}>
                    <TouchableOpacity
                        style={styles.listRow}
                        onPress={() => Alert.alert("Support", "Call support at +254 700 000 000.")}
                    >
                        <Icon name="support-agent" size={20} color="#64748b" />
                        <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={styles.listTitle}>Contact Support</Text>
                            <Text style={styles.listSubtitle}>Reach out for help with your account or devices.</Text>
                        </View>
                        <Icon name="chevron-right" size={20} color="#cbd5f5" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.listRow}
                        onPress={() => Alert.alert("About", "eDairy App v1.0. Powering dairy digitization.")}
                    >
                        <Icon name="info" size={20} color="#64748b" />
                        <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={styles.listTitle}>About eDairy</Text>
                            <Text style={styles.listSubtitle}>Learn more about this application.</Text>
                        </View>
                        <Icon name="chevron-right" size={20} color="#cbd5f5" />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={[styles.listRow, clearingData && { opacity: 0.6 }]}
                        onPress={handleClearData}
                        disabled={clearingData}
                    >
                        {clearingData ? (
                            <ActivityIndicator size="small" color="#dc2626" />
                        ) : (
                            <Icon name="delete-sweep" size={20} color="#dc2626" />
                        )}
                        <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={[styles.listTitle, { color: '#dc2626' }]}>Clear Cached Data</Text>
                            <Text style={styles.listSubtitle}>Remove all cached data to ensure fresh information.</Text>
                        </View>
                        <Icon name="chevron-right" size={20} color="#cbd5f5" />
                    </TouchableOpacity>
                </View>
            </View>

            <TouchableOpacity
                style={[styles.signOutButton, saving && { opacity: 0.6 }]}
                onPress={handleSignOut}
                disabled={saving}
            >
                <Icon name="logout" size={20} color="#fff" />
                <Text style={styles.signOutText}>Sign Out</Text>
            </TouchableOpacity>
        </ScrollView>

            <Modal
                visible={showUpdateProgress}
                transparent
                animationType="none"
                onRequestClose={() => {}}
            >
                <View style={styles.progressOverlay}>
                    <View style={styles.progressCard}>
                        <Text style={styles.progressTitle}>Updating Online Data</Text>
                        <Text style={styles.progressPercent}>
                            {updateProgress?.percent ?? 0}%
                        </Text>
                        <View style={styles.progressBarTrack}>
                            <View
                                style={[
                                    styles.progressBarFill,
                                    {
                                        width: `${Math.min(
                                            100,
                                            Math.max(0, updateProgress?.percent ?? 0)
                                        )}%`,
                                    },
                                ]}
                            />
                        </View>
                        <Text style={styles.progressStep}>
                            {updateProgress?.label || "Preparing update…"}
                        </Text>
                        {updateProgress?.total ? (
                            <Text style={styles.progressMeta}>
                                Step {updateProgress.current} of {updateProgress.total}
                            </Text>
                        ) : null}
                        <ActivityIndicator
                            color="#1E88E5"
                            style={{ marginTop: 16 }}
                        />
                    </View>
                </View>
            </Modal>

            <CustomAlert
                visible={showUpdateSuccess}
                type="success"
                icon="check-circle"
                title="Update Complete"
                message="Online data was updated successfully. Members, routes, route centers, transporters, shifts, cans, stores, and customers are ready for offline use."
                confirmText="OK"
                onClose={() => setShowUpdateSuccess(false)}
            />
        </>
    );
};

export default SettingsScreen;

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#f1f5f9" },
    contentContainer: { padding: 16, paddingBottom: 48 },
    loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#fff" },
    loadingText: { marginTop: 12, color: "#475569", fontSize: 14 },
    headerCard: {
        backgroundColor: "#fff",
        borderRadius: 16,
        padding: 16,
        marginBottom: 20,
        elevation: 1,
        gap: 6,
    },
    syncBanner: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: "#EBF5FF",
        borderWidth: 1,
        borderColor: "#1E88E5",
        borderRadius: 12,
        padding: 12,
        marginBottom: 16,
        gap: 8,
    },
    syncText: {
        flex: 1,
        fontSize: 13,
        fontWeight: "600",
        color: "#1E40AF",
    },
    headerTitle: { fontSize: 20, fontWeight: "700", color: "#0f172a" },
    headerSubtitle: { color: "#475569", fontSize: 13 },
    headerSlogan: { color: "#1E88E5", fontSize: 12, fontStyle: "italic", marginTop: 2 },
    section: { marginBottom: 24 },
    sectionTitle: { fontSize: 16, fontWeight: "700", color: "#0f172a", marginBottom: 12 },
    card: {
        backgroundColor: "#fff",
        borderRadius: 16,
        padding: 16,
        elevation: 1,
        gap: 12,
    },
    accountRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    accountName: { fontSize: 16, fontWeight: "700", color: "#0f172a" },
    accountEmail: { fontSize: 13, color: "#64748b", marginTop: 2 },
    outlineButton: {
        borderRadius: 8,
        borderWidth: 1,
        borderColor: "#94a3b8",
        paddingVertical: 8,
        paddingHorizontal: 14,
    },
    outlineButtonText: { color: "#1e293b", fontWeight: "600" },
    listRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    listTitle: { fontSize: 14, fontWeight: "600", color: "#0f172a" },
    listSubtitle: { fontSize: 12, color: "#64748b" },
    preferenceRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
    },
    serverInput: {
        borderWidth: 2,
        borderColor: '#1E88E5',
        borderRadius: 8,
        padding: 12,
        fontSize: 16,
        backgroundColor: '#f8fafc',
        marginTop: 8,
        color: '#0f172a',
    },
    saveServerButton: {
        backgroundColor: "#1E88E5",
        borderRadius: 8,
        paddingVertical: 12,
        paddingHorizontal: 16,
        alignItems: "center",
        flexDirection: "row",
        justifyContent: "center",
        gap: 8,
    },
    saveServerButtonText: { color: "#fff", fontSize: 14, fontWeight: "600" },
    signOutButton: {
        marginTop: 20,
        backgroundColor: "#dc2626",
        borderRadius: 12,
        paddingVertical: 14,
        alignItems: "center",
        flexDirection: "row",
        justifyContent: "center",
        gap: 10,
    },
    signOutText: { color: "#fff", fontSize: 15, fontWeight: "700" },
    progressOverlay: {
        flex: 1,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        justifyContent: "center",
        alignItems: "center",
        padding: 24,
    },
    progressCard: {
        width: "100%",
        maxWidth: 360,
        backgroundColor: "#ffffff",
        borderRadius: 16,
        paddingVertical: 28,
        paddingHorizontal: 24,
        alignItems: "center",
    },
    progressTitle: {
        fontSize: 17,
        fontWeight: "700",
        color: "#0f172a",
        marginBottom: 12,
    },
    progressPercent: {
        fontSize: 36,
        fontWeight: "800",
        color: "#1E88E5",
        marginBottom: 16,
    },
    progressBarTrack: {
        width: "100%",
        height: 10,
        borderRadius: 999,
        backgroundColor: "#e2e8f0",
        overflow: "hidden",
    },
    progressBarFill: {
        height: "100%",
        borderRadius: 999,
        backgroundColor: "#1E88E5",
    },
    progressStep: {
        marginTop: 16,
        fontSize: 15,
        fontWeight: "600",
        color: "#334155",
        textAlign: "center",
    },
    progressMeta: {
        marginTop: 6,
        fontSize: 12,
        color: "#64748b",
    },
});

