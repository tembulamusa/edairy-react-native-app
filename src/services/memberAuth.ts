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

/** Same rules as the API (ValidateNewMemberPin): 4 digits, not easy to guess. Returns an error or null. */
export function validateNewPin(pin: string, phone?: string, idNumber?: string): string | null {
    const p = String(pin || "").trim();
    if (!/^\d{4}$/.test(p)) return "The PIN must be exactly 4 digits.";
    if (/^(\d)\1{3}$/.test(p)) return "Choose a PIN that is harder to guess (not the same digit 4 times).";
    if ("0123456789".includes(p) || "9876543210".includes(p)) {
        return "Choose a PIN that is harder to guess (not 1234, 4321 and similar).";
    }
    const last4 = (v?: string) => {
        const d = String(v || "").replace(/\D/g, "");
        return d.length >= 4 ? d.slice(-4) : "";
    };
    if (last4(phone) && last4(phone) === p) return "The PIN cannot be the last 4 digits of the phone number.";
    if (last4(idNumber) && last4(idNumber) === p) return "The PIN cannot be the last 4 digits of the ID number.";
    return null;
}

export type MemberLoginResult =
    | { success: true; profile: MemberProfile }
    | { success: false; errorMessage: string; needsPinSetup?: boolean };

function isUnreachable(status: number, response: any): boolean {
    return Boolean(response?.networkError) || [0, 502, 503, 504].includes(status);
}

const UNREACHABLE = "Could not reach the server. Check your internet connection and try again.";

/** Saves the session from a /member-login or /member-pin/reset response (account type "member"). */
async function startMemberSession(response: any, fallback: { phone: string; idNumber?: string }, login: AuthLoginFn): Promise<MemberProfile> {
    const token: string = response.token;
    const m = response?.member ?? {};
    const profile: MemberProfile = {
        id: Number(m.id),
        member_no: String(m.member_no ?? ""),
        name: String(m.name ?? ""),
        phone: String(m.phone ?? fallback.phone),
        id_number: String(m.id_number ?? fallback.idNumber ?? ""),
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
    await login(token, { offlineSession: false });
    return profile;
}

/** POST /api/member-login with phone + 4-digit PIN. */
export async function signInMember(options: {
    phone: string;
    pin: string;
    login: AuthLoginFn;
}): Promise<MemberLoginResult> {
    const phone = normalizeKenyanPhone(options.phone);
    if (!phone) {
        return { success: false, errorMessage: "Enter a valid phone number, e.g. 0712345678, 712345678 or 254712345678." };
    }
    const pin = String(options.pin || "").trim();
    if (!/^\d{4}$/.test(pin)) {
        return { success: false, errorMessage: "Enter your 4-digit PIN." };
    }
    const [status, response] = await makeRequest({
        url: "member-login",
        method: "POST",
        data: { phone, pin } as any,
        skipAuth: true,
        suppressNetworkAlert: true,
    });
    if (isUnreachable(status, response)) {
        return { success: false, errorMessage: UNREACHABLE };
    }
    if (![200, 201].includes(status) || !response?.token) {
        return {
            success: false,
            errorMessage: String(response?.error || response?.message || "Phone number or PIN is incorrect."),
            // 409 = no PIN yet, 423 = locked after too many wrong PINs.
            needsPinSetup: status === 409 || status === 423,
        };
    }
    return { success: true, profile: await startMemberSession(response, { phone }, options.login) };
}

/** POST /api/member-pin/otp — SMS code to set or reset the PIN (phone + ID number). */
export async function requestPinCode(phoneInput: string, idNumberInput: string): Promise<
    { success: true; maskedPhone: string; resendAfterSeconds: number } | { success: false; errorMessage: string }
> {
    const phone = normalizeKenyanPhone(phoneInput);
    if (!phone) return { success: false, errorMessage: "Enter a valid phone number, e.g. 0712345678." };
    const idNumber = normalizeIdNumber(idNumberInput);
    if (!idNumber) return { success: false, errorMessage: "Enter your ID number (or member number)." };
    const [status, response] = await makeRequest({
        url: "member-pin/otp",
        method: "POST",
        data: { phone, id_number: idNumber } as any,
        skipAuth: true,
        suppressNetworkAlert: true,
    });
    if (isUnreachable(status, response)) return { success: false, errorMessage: UNREACHABLE };
    if (status !== 200) {
        return { success: false, errorMessage: String(response?.error || response?.message || "Could not send the code.") };
    }
    return {
        success: true,
        maskedPhone: String(response?.data?.masked_phone ?? ""),
        resendAfterSeconds: Number(response?.data?.resend_after_seconds ?? 60) || 60,
    };
}

/** POST /api/member-pin/reset — checks the SMS code, sets the new PIN and signs the member in. */
export async function resetPinWithCode(options: {
    phone: string;
    idNumber: string;
    otp: string;
    pin: string;
    login: AuthLoginFn;
}): Promise<MemberLoginResult> {
    const phone = normalizeKenyanPhone(options.phone);
    const idNumber = normalizeIdNumber(options.idNumber);
    if (!phone || !idNumber) return { success: false, errorMessage: "Enter your phone number and ID number." };
    const pinError = validateNewPin(options.pin, phone, idNumber);
    if (pinError) return { success: false, errorMessage: pinError };
    const [status, response] = await makeRequest({
        url: "member-pin/reset",
        method: "POST",
        data: { phone, id_number: idNumber, otp: String(options.otp || "").trim(), pin: options.pin } as any,
        skipAuth: true,
        suppressNetworkAlert: true,
    });
    if (isUnreachable(status, response)) return { success: false, errorMessage: UNREACHABLE };
    if (![200, 201].includes(status) || !response?.token) {
        return { success: false, errorMessage: String(response?.error || response?.message || "Could not set the PIN.") };
    }
    return { success: true, profile: await startMemberSession(response, { phone, idNumber }, options.login) };
}

/** POST /api/member-pin/change — signed-in member changes their PIN. */
export async function changeMemberPin(currentPin: string, newPin: string, profile?: MemberProfile | null): Promise<string | null> {
    const pinError = validateNewPin(newPin, profile?.phone, profile?.id_number);
    if (pinError) return pinError;
    const [status, response] = await makeRequest({
        url: "member-pin/change",
        method: "POST",
        data: { current_pin: currentPin, new_pin: newPin } as any,
        suppressNetworkAlert: true,
    });
    if (isUnreachable(status, response)) return UNREACHABLE;
    if (status !== 200) return String(response?.error || response?.message || "Could not change the PIN.");
    return null;
}
