import { Alert, Linking, NativeModules, PermissionsAndroid, Platform } from "react-native";
import RNBluetoothClassic from "react-native-bluetooth-classic";

type BleLocationNativeModule = {
    isLocationEnabled?: () => Promise<boolean>;
    promptEnableLocation?: () => Promise<boolean>;
};

const BleLocation = NativeModules.BleLocation as BleLocationNativeModule | undefined;

function getAndroidApiLevel(): number {
    return typeof Platform.Version === "number"
        ? Platform.Version
        : parseInt(String(Platform.Version), 10);
}

/**
 * Runtime permissions for BLE / Classic Bluetooth on Android.
 * Android 12+ (API 31): BLUETOOTH_SCAN + BLUETOOTH_CONNECT + ACCESS_FINE_LOCATION
 * Older Android: legacy Bluetooth + fine location
 */
export async function requestAndroidBluetoothPermissions(): Promise<boolean> {
    if (Platform.OS !== "android") {
        return true;
    }

    try {
        const apiLevel = getAndroidApiLevel();
        const permissionsToRequest =
            apiLevel >= 31
                ? [
                      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
                      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
                      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
                  ]
                : [
                      PermissionsAndroid.PERMISSIONS.BLUETOOTH,
                      PermissionsAndroid.PERMISSIONS.BLUETOOTH_ADMIN,
                      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
                      PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION,
                  ];

        const result = await PermissionsAndroid.requestMultiple(permissionsToRequest);
        const allGranted = Object.values(result).every(
            (value) => value === PermissionsAndroid.RESULTS.GRANTED
        );

        if (!allGranted) {
            console.warn("[Bluetooth] Denied permissions:", result);
        }

        return allGranted;
    } catch (error) {
        console.warn("[Bluetooth] Permission request failed:", error);
        return false;
    }
}

/**
 * Ensure device Location services are on. Android 12–14 often will not
 * return BLE scan results while Location is disabled, even with permissions granted.
 * Shows the system "Turn on location" resolution dialog when possible.
 */
export async function ensureAndroidLocationEnabledForBle(
    options: { promptIfDisabled?: boolean } = {}
): Promise<boolean> {
    const { promptIfDisabled = true } = options;

    if (Platform.OS !== "android") {
        return true;
    }

    try {
        if (typeof BleLocation?.isLocationEnabled === "function") {
            const alreadyOn = await BleLocation.isLocationEnabled();
            if (alreadyOn) {
                return true;
            }

            if (!promptIfDisabled) {
                return false;
            }

            if (typeof BleLocation.promptEnableLocation === "function") {
                const enabled = await BleLocation.promptEnableLocation();
                if (enabled) {
                    return true;
                }
            }
        }

        if (!promptIfDisabled) {
            return false;
        }

        await new Promise<void>((resolve) => {
            Alert.alert(
                "Location required",
                "Turn on Location so this phone can find nearby Bluetooth scales. Location is used only for Bluetooth scanning, not GPS tracking.",
                [
                    { text: "Cancel", style: "cancel", onPress: () => resolve() },
                    {
                        text: "Open Settings",
                        onPress: () => {
                            Linking.openSettings().catch(() => {});
                            resolve();
                        },
                    },
                ],
                { cancelable: true, onDismiss: () => resolve() }
            );
        });

        if (typeof BleLocation?.isLocationEnabled === "function") {
            return await BleLocation.isLocationEnabled();
        }
        return false;
    } catch (error) {
        console.warn("[Bluetooth] Location enable check failed:", error);
        return false;
    }
}

/**
 * Full Android BLE readiness gate used before scale/printer scan or connect:
 * 1) BLUETOOTH_SCAN / BLUETOOTH_CONNECT / ACCESS_FINE_LOCATION
 * 2) Location services enabled (with system prompt)
 */
export async function ensureAndroidBleReadyForScale(
    options: { promptIfDisabled?: boolean } = {}
): Promise<boolean> {
    const { promptIfDisabled = true } = options;

    if (Platform.OS !== "android") {
        return true;
    }

    const permitted = await requestAndroidBluetoothPermissions();
    if (!permitted) {
        if (promptIfDisabled) {
            Alert.alert(
                "Permissions required",
                "Allow Bluetooth Scan, Bluetooth Connect, and Location so the app can find and connect to your scale."
            );
        }
        return false;
    }

    return ensureAndroidLocationEnabledForBle({ promptIfDisabled });
}

type EnsureBluetoothEnabledOptions = {
    /** When false, only checks state without showing a prompt. */
    promptIfDisabled?: boolean;
};

/**
 * Check Classic adapter state after permissions are granted.
 * Avoids requestBluetoothEnabled() which crashes on many Android 12+ devices
 * when BLUETOOTH_CONNECT is missing or the activity result fails.
 */
export async function ensureClassicBluetoothEnabled(
    options: EnsureBluetoothEnabledOptions = {}
): Promise<boolean> {
    const { promptIfDisabled = true } = options;

    const ready = await ensureAndroidBleReadyForScale({ promptIfDisabled });
    if (!ready) {
        return false;
    }

    try {
        const enabled = RNBluetoothClassic?.isBluetoothEnabled
            ? await RNBluetoothClassic.isBluetoothEnabled()
            : false;

        if (enabled) {
            return true;
        }

        if (!promptIfDisabled) {
            return false;
        }

        await new Promise<void>((resolve) => {
            Alert.alert(
                "Bluetooth is off",
                "Turn on Bluetooth in your device settings, then return to the app and try again.",
                [
                    { text: "Cancel", style: "cancel", onPress: () => resolve() },
                    {
                        text: "Open Settings",
                        onPress: () => {
                            Linking.openSettings().catch(() => {});
                            resolve();
                        },
                    },
                ],
                { cancelable: true, onDismiss: () => resolve() }
            );
        });

        return RNBluetoothClassic?.isBluetoothEnabled
            ? await RNBluetoothClassic.isBluetoothEnabled()
            : false;
    } catch (error) {
        console.warn("[Bluetooth] Classic enable check failed:", error);
        return false;
    }
}
