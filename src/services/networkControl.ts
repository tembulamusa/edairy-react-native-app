import { Linking, NativeModules, Platform } from "react-native";

export type PrepareDeviceOfflineResult = {
  wifiAttempted: boolean;
  wifiDisabled: boolean;
  mobileDataToggleSupported: boolean;
  silentToggleSupported: boolean;
  settingsOpened: boolean;
  settingsAction?: string;
  message: string;
};

type NetworkControlNative = {
  prepareDeviceOffline: () => Promise<PrepareDeviceOfflineResult>;
  openNetworkSettings: () => Promise<{ settingsOpened: boolean }>;
  getNetworkControlCapabilities?: () => Promise<{
    canAttemptWifiDisable: boolean;
    canToggleMobileData: boolean;
    canOpenSettings: boolean;
  }>;
};

const NativeNetworkControl = NativeModules.NetworkControl as
  | NetworkControlNative
  | undefined;

/**
 * Best-effort: try to disable Wi‑Fi when the OS still allows it, otherwise
 * open system settings so the user can turn off Wi‑Fi / mobile data.
 */
export async function prepareDeviceOffline(): Promise<PrepareDeviceOfflineResult> {
  if (Platform.OS === "android" && NativeNetworkControl?.prepareDeviceOffline) {
    try {
      return await NativeNetworkControl.prepareDeviceOffline();
    } catch (error: any) {
      console.warn("[NETWORK-CONTROL] Native prepareDeviceOffline failed:", error);
    }
  }

  const settingsOpened = await openNetworkSettingsFallback();
  return {
    wifiAttempted: false,
    wifiDisabled: false,
    mobileDataToggleSupported: false,
    silentToggleSupported: false,
    settingsOpened,
    settingsAction: settingsOpened ? "app_settings" : undefined,
    message: settingsOpened
      ? "Open Settings and turn off Wi‑Fi and mobile data, then return to the app to continue offline."
      : "Please turn off Wi‑Fi and mobile data in your device settings, then return to the app.",
  };
}

export async function openNetworkSettings(): Promise<boolean> {
  if (Platform.OS === "android" && NativeNetworkControl?.openNetworkSettings) {
    try {
      const result = await NativeNetworkControl.openNetworkSettings();
      return result.settingsOpened === true;
    } catch (error) {
      console.warn("[NETWORK-CONTROL] openNetworkSettings failed:", error);
    }
  }

  return openNetworkSettingsFallback();
}

async function openNetworkSettingsFallback(): Promise<boolean> {
  try {
    await Linking.openSettings();
    return true;
  } catch {
    return false;
  }
}
