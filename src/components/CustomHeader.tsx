import React, { useState, useContext, useRef, useEffect, useCallback, useMemo } from 'react';
import { View, Text, Image, StyleSheet, TouchableOpacity, Modal, ScrollView, ActivityIndicator, Alert, StatusBar } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import Icon from 'react-native-vector-icons/FontAwesome';
import MaterialIcon from 'react-native-vector-icons/MaterialIcons';
import { AuthContext } from '../AuthContext';
import { useSync } from '../context/SyncContext';
import { useConnectivity } from '../context/ConnectivityContext';
import { checkConnectivity } from '../services/offlineSync';
import { getRetryableSyncQueueCount, getFailedSyncQueueCount } from '../services/offlineDatabase';
import { getDairyName, DEFAULT_DAIRY_NAME } from '../utils/userPreferences';
import { subscribeHeaderRefresh } from '../utils/headerRefresh';
import { isNetworkOnlineFromFlags } from '../utils/networkState';
import HeaderWave from './HeaderWave';
import { colors, shadows } from '../theme/designTokens';
import {
    HEADER_QUICK_ACTIONS,
    filterQuickLinksForUser,
    isQuickLinkOfflineCapable,
    type QuickLink,
} from '../constants/quickActions';

function getTimeGreeting(): string {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning,';
    if (hour < 17) return 'Good afternoon,';
    return 'Good evening,';
}

const CustomHeader = ({ scene, previous, navigation }) => {
    const [notificationsVisible, setNotificationsVisible] = useState(false);
    const [actionsMenuVisible, setActionsMenuVisible] = useState(false);
    const [headerQuickActions, setHeaderQuickActions] = useState(HEADER_QUICK_ACTIONS);
    const [firstName, setFirstName] = useState('');
    const [dairyName, setDairyName] = useState(DEFAULT_DAIRY_NAME);
    const { logout, userToken } = useContext(AuthContext);
    const { isConnected, isInternetReachable } = useConnectivity();
    const isOnline = isNetworkOnlineFromFlags(isConnected, isInternetReachable);
    const {
        isSyncing,
        lastSyncResult,
        performMandatoryOfflineSync,
        enableCollectionGateCheck,
        refreshCollectionGate,
    } = useSync();
    const [hasPendingSync, setHasPendingSync] = useState(false);
    const [hasFailedSync, setHasFailedSync] = useState(false);
    const bellIconRef = useRef(null);
    const pushInFlightRef = useRef(false);
    const wasOnlineRef = useRef(isOnline);

    const loadHeaderInfo = useCallback(async () => {
        try {
            const storedUser = await AsyncStorage.getItem('user');
            if (storedUser) {
                const userData = JSON.parse(storedUser);
                const name =
                    userData?.first_name ||
                    userData?.member_details?.first_name ||
                    (userData?.member_details?.full_name || '').split(' ')[0] ||
                    userData?.username ||
                    '';
                setFirstName(String(name).trim());
                setHeaderQuickActions(
                    filterQuickLinksForUser(HEADER_QUICK_ACTIONS, userData?.user_groups || [])
                );
            } else {
                setFirstName('');
                setHeaderQuickActions(HEADER_QUICK_ACTIONS);
            }

            const savedDairyName = await getDairyName();
            setDairyName(savedDairyName);
        } catch (error) {
            console.error('[Header] Failed to load header info:', error);
        }
    }, []);

    const refreshPendingSyncState = useCallback(async (): Promise<number> => {
        try {
            const [pendingCount, failedCount] = await Promise.all([
                getRetryableSyncQueueCount(),
                getFailedSyncQueueCount(),
            ]);
            setHasPendingSync(pendingCount > 0);
            setHasFailedSync(failedCount > 0);
            return pendingCount;
        } catch (error) {
            console.error('[Header] Error checking pending syncs:', error);
            return 0;
        }
    }, []);

    /** Single entry point for pushing offline sync_queue data online. */
    const pushPendingOfflineData = useCallback(
        async (source: 'auto' | 'manual') => {
            if (pushInFlightRef.current || isSyncing) {
                return null;
            }

            const online = await checkConnectivity();
            if (!online) {
                return null;
            }

            const storedUser = await AsyncStorage.getItem('user');
            if (!storedUser && !userToken) {
                return null;
            }

            const pendingCount = await getRetryableSyncQueueCount();
            if (pendingCount === 0) {
                await refreshPendingSyncState();
                return null;
            }

            pushInFlightRef.current = true;
            console.log(`[Header] Pushing ${pendingCount} offline record(s) (${source})`);

            try {
                enableCollectionGateCheck();
                const result = await performMandatoryOfflineSync(true);
                await refreshCollectionGate();
                return result;
            } finally {
                pushInFlightRef.current = false;
                await refreshPendingSyncState();
            }
        },
        [
            isSyncing,
            userToken,
            performMandatoryOfflineSync,
            enableCollectionGateCheck,
            refreshCollectionGate,
            refreshPendingSyncState,
        ]
    );

    useEffect(() => {
        loadHeaderInfo();
        return subscribeHeaderRefresh(() => {
            void loadHeaderInfo();
            void refreshPendingSyncState().then((count) => {
                if (count > 0 && isOnline) {
                    void pushPendingOfflineData('auto');
                }
            });
        });
    }, [loadHeaderInfo, refreshPendingSyncState, pushPendingOfflineData, isOnline]);

    useFocusEffect(
        useCallback(() => {
            void loadHeaderInfo();
            void refreshPendingSyncState();
        }, [loadHeaderInfo, refreshPendingSyncState])
    );

    useEffect(() => {
        if (!navigation?.addListener) {
            return;
        }
        const unsubscribe = navigation.addListener('focus', loadHeaderInfo);
        return unsubscribe;
    }, [navigation, loadHeaderInfo]);

    useEffect(() => {
        void refreshPendingSyncState();
    }, [isSyncing, refreshPendingSyncState]);

    useEffect(() => {
        if (!userToken || !isOnline) {
            wasOnlineRef.current = isOnline;
            return;
        }

        const cameOnline = !wasOnlineRef.current && isOnline;
        wasOnlineRef.current = isOnline;

        if (cameOnline) {
            void pushPendingOfflineData('auto');
        }
    }, [isOnline, userToken, pushPendingOfflineData]);

    const previousUserTokenRef = useRef<string | null>(null);
    useEffect(() => {
        if (userToken && !previousUserTokenRef.current && isOnline) {
            void pushPendingOfflineData('auto');
        }
        previousUserTokenRef.current = userToken;
    }, [userToken, isOnline, pushPendingOfflineData]);

    const handleLogout = async () => {
        console.log('Logout button pressed, closing dropdown...');
        setNotificationsVisible(false);
        setActionsMenuVisible(false);
        console.log('Calling logout function...');
        await logout();
        console.log('Logout function completed');
    };

    const toggleNotifications = () => {
        setActionsMenuVisible(false);
        setNotificationsVisible((visible) => !visible);
    };

    const toggleActionsMenu = () => {
        setNotificationsVisible(false);
        setActionsMenuVisible((visible) => !visible);
    };

    const handleQuickActionPress = (item: QuickLink) => {
        const offlineCapable = isQuickLinkOfflineCapable(item.screenName);

        if (!isOnline && !offlineCapable) {
            Alert.alert(
                'Internet Required',
                'This feature requires an internet connection. Please check your connection and try again.',
                [{ text: 'OK' }]
            );
            return;
        }

        setActionsMenuVisible(false);
        if (item.navigateTo && navigation?.navigate) {
            navigation.navigate(item.navigateTo, { screen: item.screenName });
        }
    };

    const handleSyncPress = async () => {
        try {
            const pendingCount = await getRetryableSyncQueueCount();
            if (pendingCount > 0) {
                const result = await pushPendingOfflineData('manual');
                const collectionsResult = result?.collectionsResult ?? { success: 0, failed: 0 };

                if (collectionsResult.success > 0 && collectionsResult.failed === 0) {
                    Alert.alert('Sync Complete', `Successfully synced ${collectionsResult.success} record(s).`);
                } else if (collectionsResult.failed > 0) {
                    Alert.alert(
                        'Sync Partially Failed',
                        `Successfully synced ${collectionsResult.success} record(s), but ${collectionsResult.failed} failed.`
                    );
                }
            } else if (hasFailedSync) {
                navigation.navigate('Members', { screen: 'FailedSyncs' });
            } else {
                Alert.alert('All Synced', 'All your offline records are already synced.');
            }
        } catch (error) {
            console.error('Error during sync:', error);
            Alert.alert('Sync Error', 'An error occurred during sync. Please try again.');
        }
    };

    const greeting = useMemo(() => getTimeGreeting(), []);

    return (
        <View style={styles.headerShell}>
            <StatusBar barStyle="light-content" backgroundColor={colors.headerBlue} />
            <View style={styles.header}>
                <Image
                    source={require('../assets/images/friesian-cow.png')}
                    style={styles.profileImage}
                />

                <View style={styles.headerTextBlock}>
                    <Text style={styles.greetingLine} numberOfLines={1}>
                        {greeting}
                    </Text>
                    <Text style={styles.headerText} numberOfLines={1}>
                        {firstName || 'Member'}
                    </Text>
                    <Text style={styles.brandLine} numberOfLines={1}>
                        {dairyName || DEFAULT_DAIRY_NAME}
                    </Text>
                </View>

                <TouchableOpacity
                    style={[styles.iconContainer, isSyncing && styles.iconContainerDisabled]}
                    onPress={handleSyncPress}
                    disabled={isSyncing}
                    accessibilityLabel="Sync offline data"
                >
                    {isSyncing ? (
                        <ActivityIndicator size={20} color={colors.textOnPrimary} />
                    ) : (
                        <Icon name="refresh" size={20} color={colors.textOnPrimary} />
                    )}
                    {hasPendingSync && !isSyncing && (
                        <View style={styles.pendingSyncBadge}>
                            <Text style={styles.pendingSyncBadgeText}>!</Text>
                        </View>
                    )}
                    {lastSyncResult && (lastSyncResult.success > 0 || lastSyncResult.failed > 0) && !isSyncing && !hasPendingSync && (
                        <View style={[
                            styles.syncBadge,
                            lastSyncResult.failed > 0 && styles.syncBadgeError
                        ]}>
                            <Text style={styles.syncBadgeText}>
                                {lastSyncResult.success > 0 && lastSyncResult.failed === 0 ? '✓' :
                                 lastSyncResult.failed > 0 ? '!' : ''}
                            </Text>
                        </View>
                    )}
                </TouchableOpacity>

                <TouchableOpacity
                    ref={bellIconRef}
                    style={styles.iconContainer}
                    onPress={toggleNotifications}
                    accessibilityLabel="Notifications"
                >
                    <Icon name="bell" size={20} color={colors.textOnPrimary} />
                    <View style={styles.badge}>
                        <Text style={styles.badgeText}>1</Text>
                    </View>
                </TouchableOpacity>

                <TouchableOpacity
                    style={styles.iconContainer}
                    onPress={toggleActionsMenu}
                    accessibilityLabel="Quick actions menu"
                >
                    <Icon name="caret-down" size={22} color={colors.textOnPrimary} />
                </TouchableOpacity>
            </View>
            <HeaderWave />

            <Modal
                visible={actionsMenuVisible}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setActionsMenuVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setActionsMenuVisible(false)}
                >
                    <View style={styles.dropdownContainer}>
                        <View style={styles.dropdownHeader}>
                            <Text style={styles.dropdownTitle}>Quick Actions</Text>
                            <TouchableOpacity onPress={() => setActionsMenuVisible(false)}>
                                <Icon name="times" size={20} color="#333" />
                            </TouchableOpacity>
                        </View>

                        <ScrollView style={styles.actionsList}>
                            {headerQuickActions.map((item) => {
                                const offlineCapable = isQuickLinkOfflineCapable(item.screenName);
                                const disabledOffline = !isOnline && !offlineCapable;

                                return (
                                    <TouchableOpacity
                                        key={item.screenName}
                                        style={[
                                            styles.actionMenuItem,
                                            disabledOffline && styles.actionMenuItemDisabled,
                                        ]}
                                        onPress={() => handleQuickActionPress(item)}
                                        activeOpacity={0.7}
                                    >
                                        <View style={styles.actionMenuIconWrap}>
                                            <MaterialIcon
                                                name={item.icon}
                                                size={20}
                                                color={colors.primary}
                                            />
                                        </View>
                                        <Text style={styles.actionMenuText}>{item.name}</Text>
                                        <Icon name="chevron-right" size={14} color={colors.textMuted} />
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>

                        <TouchableOpacity
                            style={styles.logoutButton}
                            onPress={handleLogout}
                        >
                            <Icon name="sign-out" size={18} color={colors.danger} />
                            <Text style={styles.logoutText}>Logout</Text>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            </Modal>

            <Modal
                visible={notificationsVisible}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setNotificationsVisible(false)}
            >
                <TouchableOpacity
                    style={styles.modalOverlay}
                    activeOpacity={1}
                    onPress={() => setNotificationsVisible(false)}
                >
                    <View style={styles.dropdownContainer}>
                        <View style={styles.dropdownHeader}>
                            <Text style={styles.dropdownTitle}>Notifications</Text>
                            <TouchableOpacity onPress={() => setNotificationsVisible(false)}>
                                <Icon name="times" size={20} color="#333" />
                            </TouchableOpacity>
                        </View>

                        <ScrollView style={styles.notificationsList}>
                            <View style={styles.notificationItem}>
                                <Icon name="info-circle" size={16} color={colors.primary} style={styles.notificationIcon} />
                                <View style={styles.notificationContent}>
                                    <Text style={styles.notificationText}>You have a new update</Text>
                                    <Text style={styles.notificationTime}>2 hours ago</Text>
                                </View>
                            </View>

                            <View style={styles.emptyNotifications}>
                                <Text style={styles.emptyText}>No more notifications</Text>
                            </View>
                        </ScrollView>
                    </View>
                </TouchableOpacity>
            </Modal>
        </View>
    );
};

const styles = StyleSheet.create({
    headerShell: {
        backgroundColor: colors.pageBg,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.headerBlue,
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 10,
    },
    profileImage: {
        width: 48,
        height: 48,
        borderRadius: 24,
        marginRight: 12,
        borderWidth: 2,
        borderColor: 'rgba(255,255,255,0.35)',
        backgroundColor: colors.primaryLight,
    },
    headerTextBlock: {
        flex: 1,
        minWidth: 0,
    },
    greetingLine: {
        color: colors.textOnPrimary,
        fontSize: 13,
        opacity: 0.9,
    },
    headerText: {
        color: colors.textOnPrimary,
        fontSize: 20,
        fontWeight: '700',
        marginTop: 1,
    },
    brandLine: {
        color: colors.textOnPrimary,
        fontSize: 12,
        opacity: 0.85,
        marginTop: 2,
        fontWeight: '500',
    },
    iconContainer: {
        position: 'relative',
        padding: 8,
    },
    iconContainerDisabled: {
        opacity: 0.6,
    },
    badge: {
        position: 'absolute',
        right: 2,
        top: 4,
        backgroundColor: colors.badgeRed,
        borderRadius: 8,
        minWidth: 16,
        height: 16,
        paddingHorizontal: 3,
        justifyContent: 'center',
        alignItems: 'center',
    },
    badgeText: {
        color: colors.textOnPrimary,
        fontSize: 9,
        fontWeight: 'bold',
    },
    syncBadge: {
        position: 'absolute',
        right: 2,
        top: 5,
        backgroundColor: colors.success,
        borderRadius: 6,
        width: 12,
        height: 12,
        justifyContent: 'center',
        alignItems: 'center',
    },
    syncBadgeError: {
        backgroundColor: colors.badgeRed,
    },
    syncBadgeText: {
        color: colors.textOnPrimary,
        fontSize: 8,
        fontWeight: 'bold',
    },
    pendingSyncBadge: {
        position: 'absolute',
        right: 2,
        top: 5,
        backgroundColor: colors.danger,
        borderRadius: 6,
        width: 12,
        height: 12,
        justifyContent: 'center',
        alignItems: 'center',
    },
    pendingSyncBadgeText: {
        color: colors.textOnPrimary,
        fontSize: 8,
        fontWeight: 'bold',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-start',
        alignItems: 'flex-end',
        paddingTop: 90,
        paddingRight: 10,
    },
    dropdownContainer: {
        backgroundColor: colors.cardBg,
        borderRadius: 12,
        width: 320,
        maxHeight: 500,
        ...shadows.card,
        elevation: 8,
    },
    dropdownHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    dropdownTitle: {
        fontSize: 18,
        fontWeight: 'bold',
        color: colors.textPrimary,
    },
    notificationsList: {
        maxHeight: 350,
    },
    actionsList: {
        maxHeight: 420,
    },
    actionMenuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 14,
        paddingHorizontal: 16,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderLight,
    },
    actionMenuItemDisabled: {
        opacity: 0.5,
    },
    actionMenuIconWrap: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: colors.primaryLight,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    actionMenuText: {
        flex: 1,
        fontSize: 15,
        fontWeight: '600',
        color: colors.textPrimary,
    },
    notificationItem: {
        flexDirection: 'row',
        padding: 16,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderLight,
        alignItems: 'flex-start',
    },
    notificationIcon: {
        marginRight: 12,
        marginTop: 2,
    },
    notificationContent: {
        flex: 1,
    },
    notificationText: {
        fontSize: 14,
        color: colors.textPrimary,
        marginBottom: 4,
    },
    notificationTime: {
        fontSize: 12,
        color: colors.textMuted,
    },
    emptyNotifications: {
        padding: 20,
        alignItems: 'center',
    },
    emptyText: {
        fontSize: 14,
        color: colors.textMuted,
    },
    logoutButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: '#FAFAFA',
        borderBottomLeftRadius: 12,
        borderBottomRightRadius: 12,
    },
    logoutText: {
        fontSize: 16,
        fontWeight: '600',
        color: colors.danger,
        marginLeft: 8,
    },
});

export default CustomHeader;
