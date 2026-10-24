export type QuickLink = {
    name: string;
    icon: string;
    navigateTo: string;
    screenName: string;
};

/** Screens that work offline (SQLite queue + auto-push when online). */
export const OFFLINE_CAPABLE_SCREENS = new Set([
    'MemberKilos',
    'StoreSales',
    'UserBalanceSummary',
]);

export const QUICK_LINKS: QuickLink[] = [
    { name: 'Farmer Registration', icon: 'person-add', navigateTo: 'Members', screenName: 'MemberRegistration' },
    { name: 'Member Kilos', icon: 'assignment', navigateTo: 'Members', screenName: 'MemberKilos' },
    { name: 'Cashout', icon: 'account-balance-wallet', navigateTo: 'Members', screenName: 'MemberCashout' },
    { name: 'Store Sales', icon: 'storefront', navigateTo: 'Members', screenName: 'StoreSales' },
    { name: 'Customer Milk Delivery', icon: 'local-shipping', navigateTo: 'Members', screenName: 'UserBalanceSummary' },
    { name: 'Transporter Summary', icon: 'bar-chart', navigateTo: 'Members', screenName: 'ShiftSummaryReport' },
    { name: 'Transporter Kilos', icon: 'local-shipping', navigateTo: 'Members', screenName: 'TransporterKilos' },
    { name: 'Milk Sales', icon: 'local-drink', navigateTo: 'Members', screenName: 'MilkSales' },
];

/** Preview / header menu — same six actions shown on the dashboard by default. */
export const HEADER_QUICK_ACTIONS: QuickLink[] = QUICK_LINKS.slice(0, 6);

const MEMBER_ALLOWED_SCREENS = [
    'MemberRegistration',
    'MemberKilos',
    'MemberCashout',
    'StoreSales',
    'UserBalanceSummary',
    'ShiftSummaryReport',
];

export function filterQuickLinksForUser(
    links: QuickLink[],
    userGroups: string[] = []
): QuickLink[] {
    const isMemberOnly =
        !userGroups.includes('transporter') &&
        !userGroups.includes('employee');

    if (!isMemberOnly) {
        return links;
    }

    return links.filter((link) => MEMBER_ALLOWED_SCREENS.includes(link.screenName));
}

export function isQuickLinkOfflineCapable(screenName: string): boolean {
    return OFFLINE_CAPABLE_SCREENS.has(screenName);
}
