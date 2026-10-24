import * as React from 'react';
import { SafeAreaView, StatusBar, View, StyleSheet } from 'react-native';
import ConnectivityToast from '../../components/ConnectivityToast';
import { colors } from '../../theme/designTokens';

type Props = { children: React.ReactNode };

export default function DashboardLayout({ children }: Props) {
    return (
        <View style={styles.root}>
            <SafeAreaView style={styles.topSafe}>
                <StatusBar barStyle="light-content" backgroundColor={colors.headerBlue} />
            </SafeAreaView>
            <ConnectivityToast />
            <View style={styles.container}>{children}</View>
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        backgroundColor: colors.pageBg,
    },
    topSafe: {
        backgroundColor: colors.headerBlue,
    },
    container: {
        flex: 1,
        backgroundColor: colors.pageBg,
    },
});
