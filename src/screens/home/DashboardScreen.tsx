import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Dimensions,
    Alert,
    ActivityIndicator,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialIcons';
import { LineChart } from 'react-native-gifted-charts';
import { useNavigation } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { colors, radii, shadows } from '../../theme/designTokens';
import {
    QUICK_LINKS,
    filterQuickLinksForUser,
    isQuickLinkOfflineCapable,
    type QuickLink,
} from '../../constants/quickActions';
import {
    fetchMilkCollectionOverview,
    MILK_OVERVIEW_PERIODS,
    type MilkCollectionOverview,
    type MilkOverviewPeriod,
} from '../../services/milkCollectionOverviewService';

const screenWidth = Dimensions.get('window').width;
const QUICK_ACTIONS_PREVIEW = 6;
const QUICK_ACTIONS_COLUMNS = 3;
const QUICK_ACTIONS_GAP = 12;
/** Content padding is 16 on each side — keep card widths in sync with the grid. */
const QUICK_ACTIONS_CARD_WIDTH =
    (screenWidth - 32 - QUICK_ACTIONS_GAP * (QUICK_ACTIONS_COLUMNS - 1)) /
    QUICK_ACTIONS_COLUMNS;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-10-18" → "Oct 18" (parsed as a calendar date, no timezone shift). */
function formatShortDate(isoDate: string): string {
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) {
        return isoDate;
    }
    return `${MONTHS[m - 1]} ${d}`;
}

function formatKg(value: number): string {
    const rounded = Math.round(value * 10) / 10;
    return `${rounded.toLocaleString('en-US', { maximumFractionDigits: 1 })} kg`;
}

/** Round the chart ceiling up to a tidy number so axis labels stay readable. */
function niceMax(value: number): number {
    if (value <= 0) {
        return 10;
    }
    const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
    const step = magnitude / 2;
    return Math.ceil((value * 1.15) / step) * step;
}

const DashboardScreen = () => {
    const navigation = useNavigation();
    const [filteredLinks, setFilteredLinks] = useState(QUICK_LINKS);
    const [isOnline, setIsOnline] = useState(true);
    const [showAllActions, setShowAllActions] = useState(false);
    const [overviewDays, setOverviewDays] = useState<MilkOverviewPeriod>(7);
    const [overview, setOverview] = useState<MilkCollectionOverview | null>(null);
    const [overviewLoading, setOverviewLoading] = useState(false);
    const [overviewError, setOverviewError] = useState<string | null>(null);

    const loadOverview = useCallback(async (days: MilkOverviewPeriod) => {
        setOverviewLoading(true);
        setOverviewError(null);
        try {
            setOverview(await fetchMilkCollectionOverview(days));
        } catch (error: any) {
            console.warn('[Dashboard] Milk overview failed:', error);
            setOverviewError(error?.message || 'Could not load milk overview.');
        } finally {
            setOverviewLoading(false);
        }
    }, []);

    useEffect(() => {
        if (isOnline) {
            void loadOverview(overviewDays);
        }
    }, [isOnline, overviewDays, loadOverview]);

    const cycleOverviewPeriod = () => {
        const index = MILK_OVERVIEW_PERIODS.indexOf(overviewDays);
        setOverviewDays(MILK_OVERVIEW_PERIODS[(index + 1) % MILK_OVERVIEW_PERIODS.length]);
    };

    useEffect(() => {
        const unsubscribe = NetInfo.addEventListener((state) => {
            const online =
                state.isConnected === true && state.isInternetReachable !== false;
            setIsOnline(online);
        });

        NetInfo.fetch().then((state) => {
            const online =
                state.isConnected === true && state.isInternetReachable !== false;
            setIsOnline(online);
        });

        return () => unsubscribe();
    }, []);

    useEffect(() => {
        const checkUserType = async () => {
            try {
                const userDataString = await AsyncStorage.getItem('user');
                if (!userDataString) {
                    setFilteredLinks(QUICK_LINKS);
                    return;
                }

                const userData = JSON.parse(userDataString);
                const userGroups = userData?.user_groups || [];
                setFilteredLinks(filterQuickLinksForUser(QUICK_LINKS, userGroups));
            } catch (error) {
                console.error('Error checking user type:', error);
                setFilteredLinks(QUICK_LINKS);
            }
        };

        checkUserType();
    }, []);

    const visibleLinks = useMemo(() => {
        if (showAllActions || filteredLinks.length <= QUICK_ACTIONS_PREVIEW) {
            return filteredLinks;
        }
        return filteredLinks.slice(0, QUICK_ACTIONS_PREVIEW);
    }, [filteredLinks, showAllActions]);

    const handleQuickLinkPress = (item: QuickLink) => {
        const offlineCapable = isQuickLinkOfflineCapable(item.screenName);

        if (!isOnline && !offlineCapable) {
            Alert.alert(
                'Internet Required',
                'This feature requires an internet connection. Please check your connection and try again.',
                [{ text: 'OK' }]
            );
            return;
        }

        if (item.navigateTo) {
            navigation.navigate(
                item.navigateTo as never,
                { screen: item.screenName } as never
            );
        }
    };

    const chartWidth = screenWidth - 72;

    // Render order is intentional: Quick Actions ABOVE, Milk Delivery Overview BELOW.
    const quickActionsSection = (
        <>
            <View style={styles.quickActionsHeader}>
                <Text style={styles.quickActionsTitle}>Quick Actions</Text>
                {filteredLinks.length > QUICK_ACTIONS_PREVIEW ? (
                    <TouchableOpacity onPress={() => setShowAllActions((v) => !v)}>
                        <Text style={styles.viewAllText}>
                            {showAllActions ? 'Show less' : 'View all'}
                        </Text>
                    </TouchableOpacity>
                ) : (
                    <Text style={styles.viewAllText}>View all</Text>
                )}
            </View>

            <View style={styles.actionsGrid}>
                {visibleLinks.map((item) => {
                    const offlineCapable = isQuickLinkOfflineCapable(item.screenName);
                    const disabledOffline = !isOnline && !offlineCapable;

                    return (
                        <TouchableOpacity
                            key={item.screenName}
                            style={[
                                styles.actionCard,
                                disabledOffline && styles.offlineDisabled,
                            ]}
                            activeOpacity={0.7}
                            onPress={() => handleQuickLinkPress(item)}
                        >
                            <View style={styles.actionIconWrap}>
                                <Icon name={item.icon} size={26} color={colors.primary} />
                            </View>
                            <Text style={styles.actionLabel} numberOfLines={2}>
                                {item.name}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>
        </>
    );

    const chartData = useMemo(() => {
        const points = overview?.trend ?? [];
        // Label roughly 7 points so longer periods stay legible.
        const labelEvery = Math.max(1, Math.ceil(points.length / 7));
        return points.map((p, i) => {
            const isLast = i === points.length - 1;
            const showLabel = i % labelEvery === 0 || isLast;
            return {
                value: p.quantity,
                label: showLabel ? formatShortDate(p.date) : '',
                dataPointText:
                    points.length <= 7 && p.quantity > 0 ? String(Math.round(p.quantity)) : '',
            };
        });
    }, [overview]);

    const chartMax = useMemo(
        () => niceMax(Math.max(0, ...(overview?.trend ?? []).map((p) => p.quantity))),
        [overview]
    );

    const renderDelta = () => {
        if (!overview) {
            return null;
        }
        if (overview.change_percent === null) {
            return (
                <Text style={styles.deltaMuted}>
                    No collections in the previous {overview.period_days} days
                </Text>
            );
        }
        const up = overview.change_percent >= 0;
        const tint = up ? colors.successDark : colors.danger;
        return (
            <View style={styles.deltaRow}>
                <Icon name={up ? 'arrow-upward' : 'arrow-downward'} size={14} color={tint} />
                <Text style={[styles.deltaText, { color: tint }]}>
                    {Math.abs(overview.change_percent).toFixed(1)}% vs previous {overview.period_days} days
                </Text>
            </View>
        );
    };

    const renderOverviewBody = () => {
        if (!isOnline && !overview) {
            return (
                <View style={styles.overviewState}>
                    <Icon name="cloud-off" size={28} color={colors.textMuted} />
                    <Text style={styles.overviewStateText}>
                        Connect to the internet to see the milk overview.
                    </Text>
                </View>
            );
        }
        if (overviewLoading && !overview) {
            return (
                <View style={styles.overviewState}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={styles.overviewStateText}>Loading milk overview…</Text>
                </View>
            );
        }
        if (overviewError && !overview) {
            return (
                <View style={styles.overviewState}>
                    <Icon name="error-outline" size={28} color={colors.danger} />
                    <Text style={styles.overviewStateText}>{overviewError}</Text>
                    <TouchableOpacity
                        style={styles.retryButton}
                        onPress={() => void loadOverview(overviewDays)}
                    >
                        <Text style={styles.retryButtonText}>Retry</Text>
                    </TouchableOpacity>
                </View>
            );
        }
        if (!overview) {
            return null;
        }

        return (
            <>
                <View style={styles.statsRow}>
                    <View style={styles.primaryStat}>
                        <Text style={styles.primaryStatValue}>{formatKg(overview.total_quantity)}</Text>
                        <Text style={styles.primaryStatLabel}>
                            {overview.scope === 'member'
                                ? `Your milk deliveries${overview.scope_name ? ` · ${overview.scope_name}` : ''}`
                                : overview.scope === 'transporter'
                                ? `Milk you collected${overview.scope_name ? ` (${overview.scope_name})` : ''} · ${overview.active_members} member${overview.active_members === 1 ? '' : 's'}`
                                : `Collected from members · ${overview.active_members} member${overview.active_members === 1 ? '' : 's'}`}
                        </Text>
                        {renderDelta()}
                    </View>
                    <View style={styles.avgBox}>
                        <Icon name="show-chart" size={18} color={colors.primary} />
                        <Text style={styles.avgLabel}>Daily Average</Text>
                        <Text style={styles.avgValue}>{formatKg(overview.daily_average)}</Text>
                        <Text style={styles.avgSubLabel}>Today: {formatKg(overview.today_quantity)}</Text>
                    </View>
                </View>

                <Text style={styles.chartTitle}>Daily Collection (kg)</Text>
                <LineChart
                    key={`milk-overview-${overview.period_days}`}
                    data={chartData}
                    width={chartWidth}
                    height={160}
                    spacing={Math.max(
                        overview.period_days > 7 ? 18 : 28,
                        (chartWidth - 40) / Math.max(1, chartData.length)
                    )}
                    initialSpacing={12}
                    color={colors.chartLine}
                    thickness={3}
                    areaChart
                    startFillColor={colors.primary}
                    endFillColor={colors.primary}
                    startOpacity={0.25}
                    endOpacity={0.02}
                    hideDataPoints={overview.period_days > 14}
                    dataPointsColor={colors.primary}
                    dataPointsRadius={4}
                    textColor={colors.textSecondary}
                    textFontSize={11}
                    textShiftY={-8}
                    textShiftX={-6}
                    yAxisColor="transparent"
                    xAxisColor={colors.border}
                    yAxisThickness={0}
                    xAxisThickness={1}
                    rulesColor={colors.border}
                    rulesType="dashed"
                    dashWidth={4}
                    dashGap={4}
                    noOfSections={4}
                    maxValue={chartMax}
                    yAxisTextStyle={styles.axisText}
                    xAxisLabelTextStyle={styles.axisText}
                    curved
                />

                <View style={styles.cardFooter}>
                    <View style={styles.legendRow}>
                        <Icon name="block" size={14} color={colors.danger} />
                        <Text style={styles.legendText}>
                            Rejected: {formatKg(overview.rejected_quantity)}
                        </Text>
                    </View>
                    <View style={styles.dateRangeChip}>
                        <Icon name="calendar-today" size={14} color={colors.textSecondary} />
                        <Text style={styles.dateRangeText}>
                            {formatShortDate(overview.start_date)} – {formatShortDate(overview.end_date)}
                            {overview.end_date ? `, ${overview.end_date.slice(0, 4)}` : ''}
                        </Text>
                    </View>
                </View>
            </>
        );
    };

    const milkDeliveryOverviewSection = (
        <View style={styles.statsCard}>
            <View style={styles.statsCardHeader}>
                <View style={styles.statsTitleRow}>
                    <Icon name="local-drink" size={22} color={colors.primary} />
                    <Text style={styles.statsTitle}>Milk Delivery Overview</Text>
                    {overviewLoading && overview ? (
                        <ActivityIndicator size="small" color={colors.primary} style={{ marginLeft: 6 }} />
                    ) : null}
                </View>
                <TouchableOpacity
                    style={styles.periodChip}
                    onPress={cycleOverviewPeriod}
                    disabled={!isOnline}
                    accessibilityLabel="Change overview period"
                >
                    <Text style={styles.periodChipText}>Last {overviewDays} days</Text>
                    <Icon name="keyboard-arrow-down" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
            </View>

            {renderOverviewBody()}
        </View>
    );

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={styles.contentContainer}
            showsVerticalScrollIndicator={false}
        >
            {quickActionsSection}
            {milkDeliveryOverviewSection}
        </ScrollView>
    );
};

export default DashboardScreen;

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.pageBg,
    },
    contentContainer: {
        flexGrow: 1,
        paddingHorizontal: 16,
        paddingTop: 4,
        paddingBottom: 120,
    },
    statsCard: {
        backgroundColor: colors.cardBg,
        borderRadius: radii.xl,
        paddingVertical: 16,
        paddingHorizontal: 16,
        marginTop: 8,
        marginBottom: 20,
        ...shadows.card,
    },
    statsCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 16,
        gap: 8,
    },
    statsTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flex: 1,
    },
    statsTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: colors.textPrimary,
        flexShrink: 1,
    },
    periodChip: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radii.sm,
        paddingHorizontal: 8,
        paddingVertical: 4,
        gap: 2,
    },
    periodChipText: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    statsRow: {
        flexDirection: 'row',
        alignItems: 'stretch',
        justifyContent: 'space-between',
        marginBottom: 18,
        gap: 12,
    },
    primaryStat: {
        flex: 1,
    },
    primaryStatValue: {
        fontSize: 32,
        fontWeight: '800',
        color: colors.textPrimary,
        letterSpacing: -0.5,
    },
    primaryStatLabel: {
        fontSize: 13,
        color: colors.textSecondary,
        marginTop: 2,
    },
    deltaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 6,
        gap: 2,
    },
    deltaText: {
        fontSize: 12,
        color: colors.primary,
        fontWeight: '600',
    },
    avgBox: {
        backgroundColor: colors.primaryLight,
        borderRadius: radii.md,
        paddingHorizontal: 14,
        paddingVertical: 12,
        minWidth: 110,
        alignItems: 'flex-start',
        justifyContent: 'center',
    },
    avgLabel: {
        fontSize: 12,
        color: colors.textSecondary,
        marginTop: 4,
    },
    avgValue: {
        fontSize: 20,
        fontWeight: '700',
        color: colors.textPrimary,
        marginTop: 2,
    },
    chartTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.textPrimary,
        marginBottom: 8,
    },
    axisText: {
        color: colors.textMuted,
        fontSize: 10,
    },
    cardFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 8,
        gap: 8,
    },
    legendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    legendDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: colors.primary,
    },
    legendText: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    dateRangeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radii.sm,
        paddingHorizontal: 8,
        paddingVertical: 5,
        gap: 6,
    },
    dateRangeText: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    deltaMuted: {
        marginTop: 6,
        fontSize: 12,
        color: colors.textMuted,
    },
    avgSubLabel: {
        marginTop: 4,
        fontSize: 11,
        color: colors.textSecondary,
    },
    overviewState: {
        alignItems: 'center',
        paddingVertical: 28,
        gap: 8,
    },
    overviewStateText: {
        fontSize: 13,
        color: colors.textSecondary,
        textAlign: 'center',
    },
    retryButton: {
        marginTop: 4,
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 999,
        backgroundColor: colors.primaryLight,
    },
    retryButtonText: {
        color: colors.primary,
        fontWeight: '600',
    },
    quickActionsHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    quickActionsTitle: {
        fontSize: 17,
        fontWeight: '700',
        color: colors.textPrimary,
    },
    viewAllText: {
        fontSize: 14,
        fontWeight: '600',
        color: colors.primary,
    },
    actionsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        justifyContent: 'flex-start',
        columnGap: QUICK_ACTIONS_GAP,
        rowGap: QUICK_ACTIONS_GAP,
        marginBottom: 16,
    },
    actionCard: {
        width: QUICK_ACTIONS_CARD_WIDTH,
        backgroundColor: colors.cardBg,
        borderRadius: radii.lg,
        paddingVertical: 14,
        paddingHorizontal: 6,
        alignItems: 'center',
        ...shadows.soft,
    },
    actionIconWrap: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: colors.primaryLight,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 8,
    },
    actionLabel: {
        fontSize: 11,
        fontWeight: '600',
        color: colors.textPrimary,
        textAlign: 'center',
        lineHeight: 14,
    },
    offlineDisabled: {
        opacity: 0.5,
    },
});
