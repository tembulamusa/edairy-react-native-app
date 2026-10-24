/**
 * Visual design tokens aligned with eDairyApp mockups.
 * Primary blue header, pale page background, soft white cards.
 */
export const colors = {
  primary: '#1E88E5',
  primaryDark: '#1565C0',
  primaryLight: '#E3F2FD',
  primaryMuted: '#BBDEFB',
  accent: '#007BFF',
  pageBg: '#F5F7FA',
  cardBg: '#FFFFFF',
  headerBlue: '#1E88E5',
  textPrimary: '#1A2332',
  textSecondary: '#6B7280',
  textMuted: '#9CA3AF',
  textOnPrimary: '#FFFFFF',
  border: '#E5E7EB',
  borderLight: '#F0F2F5',
  danger: '#EF4444',
  badgeRed: '#F44336',
  femaleAccent: '#EC407A',
  success: '#22C55E',
  successDark: '#16A34A',
  warning: '#F59E0B',
  chartLine: '#1E88E5',
  chartFill: 'rgba(30, 136, 229, 0.22)',
  tabInactive: '#9CA3AF',
  shadow: '#0F172A',
  disabledBg: '#D1D5DB',
  disabledText: '#9CA3AF',
  switchTrackOff: '#D1D5DB',
  switchTrackOn: '#BBDEFB',
  switchThumbOff: '#F4F4F5',
} as const;

export const radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

export const shadows = {
  card: {
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
  },
  soft: {
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
} as const;

/** Shared interactive chrome — prefer these over one-off hex values. */
export const buttonStyles = {
  primary: {
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
    paddingVertical: 13,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  primaryText: {
    color: colors.textOnPrimary,
    fontSize: 14,
    fontWeight: '600' as const,
  },
  secondary: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderRadius: radii.pill,
    paddingVertical: 13,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  secondaryText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '600' as const,
  },
  disabled: {
    opacity: 0.55,
  },
  disabledSolid: {
    backgroundColor: colors.disabledBg,
  },
} as const;

export const switchColors = {
  track: { false: colors.switchTrackOff, true: colors.switchTrackOn },
  thumbOn: colors.primary,
  thumbOff: colors.switchThumbOff,
} as const;
