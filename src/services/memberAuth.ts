import AsyncStorage from "@react-native-async-storage/async-storage";
import makeRequest from "../components/utils/makeRequest";
import { setMemoryAuthToken } from "./authTokenStore";
import type { AuthLoginFn } from "./authSession";

/** "member" for farmer logins (phone + ID number); anything else = staff. */
export const ACCOUNT_TYPE_KEY = "@edairyApp:account_type";
export const MEMBER_PROFILE_KEY = "@edairyApp:member_profile";

export type MemberProfile = {
    id: number;
    member_no: string;
    name: string;
    phone: string;
    id_number: string;
    status?: string;
};

/**
 * Kenyan mobile number in any common form → 2547XXXXXXXX / 2541XXXXXXXX, or null.
 * Accepts 0712345678, 712345678, 254712345678, +254 712 345 678 (also 01… numbers).
 */
const KENYAN_PHONE = /^(?:\+?254|0)?([71]\d{8})$/;

export function normalizeKenyanPhone(input: string): string | null {
    const compact = String(input || "").replace(/[\s\-()]/g, "");
    const match = KENYAN_PHONE.exec(compact);
    return match ? `254${match[1]}` : null;
}

export function normalizeIdNumber(input: string): string {
    return String(input || "").replace(/\s+/g, "").toUpperCase();
}

export async function getAccountType(): Promise<"member" | "staff"> {
    try {
        return (await AsyncStorage.getItem(ACCOUNT_TYPE_KEY)) === "member" ? "member" : "staff";
    } catch {
        return "staff";
    }
}

export async function getStoredMemberProfile(): Promise<MemberProfile | null> {
    try {
        const raw = await AsyncStorage.getItem(MEMBER_PROFILE_KEY);
        return raw ? (JSON.parse(raw) as MemberProfile) : null;
    } catch {
        return null;
    }
}

export async function clearMemberSession(): Promise<void> {
    await AsyncStorage.multiRemove([ACCOUNT_TYPE_KEY, MEMBER_PROFILE_KEY]);
}

/** Staff sign-in must not inherit a previous farmer session flag. */
export async function markStaffSession(): Promise<void> {
    await clearMemberSession();
}

export type MemberLoginResult =
    | { success: true; profile: MemberProfile }
    | { success: false; errorMessage: string };

/** POST /api/member-login, then starts the session (account type "member"). */
export async function signInMember(options: {
    phone: string;
    idNumber: string;
    login: AuthLoginFn;
}): Promise<MemberLoginResult> {
    const phone = normalizeKenyanPhone(options.phone);
    if (!phone) {
        return { success: false, errorMessage: "Enter a valid phone number, e.g. 0712345678, 712345678 or 254712345678." };
    }
    const idNumber = normalizeIdNumber(options.idNumber);
    if (!idNumber) {
        return { success: false, errorMessage: "Enter your ID number." };
    }

    const [status, response] = await makeRequest({
        url: "member-login",
        method: "POST",
        data: { phone, id_number: idNumber } as any,
        skipAuth: true,
        suppressNetworkAlert: true,
    });

    if (response?.networkError || status === 0 || status === 502 || status === 503 || status === 504) {
        return { success: false, errorMessage: "Could not reach the server. Check your internet connection and try again." };
    }
    const token: string | undefined = response?.token;
    if (![200, 201].includes(status) || !token) {
        return {
            success: false,
            errorMessage: String(response?.error || response?.message || "Phone number or ID number is incorrect."),
        };
    }

    const m = response?.member ?? {};
    const profile: MemberProfile = {
        id: Number(m.id),
        member_no: String(m.member_no ?? ""),
        name: String(m.name ?? ""),
        phone: String(m.phone ?? phone),
        id_number: String(m.id_number ?? idNumber),
        status: m.status ?? undefined,
    };

    // Account type first: navigation reads it as soon as the token is set.
    await AsyncStorage.multiSet([
        [ACCOUNT_TYPE_KEY, "member"],
        [MEMBER_PROFILE_KEY, JSON.stringify(profile)],
        ["user", JSON.stringify({ ...response, token, access_token: token })],
        ["@edairyApp:user_phone_number", profile.phone],
    ]);
    setMemoryAuthToken(token);
    await options.login(token, { offlineSession: false });
    return { success: true, profile };
}
