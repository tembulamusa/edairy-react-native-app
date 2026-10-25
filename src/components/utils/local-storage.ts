// utils/storage.ts
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getMemoryAuthToken } from "../../services/authTokenStore";
import { clearSavedSessionOnLaunch } from "../../services/launchSession";

/**
 * Single source of truth for API auth: memory (set by AuthContext.login) first,
 * then persisted user profile, then the standalone `token` key.
 */
export async function getAuthToken(): Promise<string | null> {
    try {
        const memoryToken = getMemoryAuthToken();
        if (memoryToken) {
            return memoryToken;
        }
        // Signed-in tokens live in memory; a token stored by a previous launch is never reused.
        await clearSavedSessionOnLaunch();

        const user = await getItem("user");
        const fromUser = user?.access_token || user?.token;
        if (typeof fromUser === "string" && fromUser.trim()) {
            return fromUser.trim();
        }

        const storedToken = await AsyncStorage.getItem("token");
        return storedToken?.trim() || null;
    } catch (error) {
        console.error("Failed to read auth token:", error);
        return null;
    }
}

export const setItem = async (key: string, value: any) => {
    try {
        const jsonValue = JSON.stringify(value);
        await AsyncStorage.setItem(key, jsonValue);
    } catch (e) {
        console.error("AsyncStorage set error:", e);
    }
};

export const getItem = async (key: string) => {
    try {
        const jsonValue = await AsyncStorage.getItem(key);
        return jsonValue != null ? JSON.parse(jsonValue) : null;
    } catch (e) {
        console.error("AsyncStorage get error:", e);
        return null;
    }
};

export const removeItem = async (key: string) => {
    try {
        await AsyncStorage.removeItem(key);
    } catch (e) {
        console.error("AsyncStorage remove error:", e);
    }
};
