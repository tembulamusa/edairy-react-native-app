import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * No automatic sign-in: every app launch starts at the login screen. The first call (per launch)
 * removes the saved session token and session flags. Saved offline credentials (SQLite) are kept,
 * so "Login offline" still works without internet; queued offline records sync after the next sign-in.
 */
let cleared: Promise<void> | null = null;

export function clearSavedSessionOnLaunch(): Promise<void> {
    if (!cleared) {
        cleared = (async () => {
            try {
                const rawUser = await AsyncStorage.getItem("user");
                if (rawUser) {
                    try {
                        const user = JSON.parse(rawUser);
                        if (user && typeof user === "object") {
                            delete user.token;
                            delete user.access_token;
                            await AsyncStorage.setItem("user", JSON.stringify(user));
                        }
                    } catch {
                        await AsyncStorage.removeItem("user");
                    }
                }
                await AsyncStorage.multiRemove([
                    "token",
                    "@edairyApp:offline_session",
                    "@edairyApp:account_type",
                    "@edairyApp:member_profile",
                ]);
                console.log("[AUTH] App launch: saved session cleared — sign in required");
            } catch (error) {
                console.warn("[AUTH] Could not clear the saved session at launch:", error);
            }
        })();
    }
    return cleared;
}
