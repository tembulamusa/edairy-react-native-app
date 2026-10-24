/** Keywords that indicate a non-person member type (school, company, etc.). */
const NON_INDIVIDUAL_KEYWORDS = [
    "institution",
    "company",
    "organization",
    "organisation",
    "school",
    "sacco",
    "group",
    "church",
    "cooperative",
    "co-operative",
    "society",
    "trust",
    "foundation",
    "ngo",
    "business",
    "firm",
    "corporate",
    "partnership",
    "limited",
    "ltd",
];

/**
 * True when the member type is a person (Individual, Ordinary, Farmer, …) — uses first + last name,
 * ID number and ID photos. Only types that name an organisation (school, company, group, …) are not.
 */
export function isIndividualMemberType(memberTypeName?: string): boolean {
    if (!memberTypeName) return true;
    const normalized = memberTypeName.trim().toLowerCase();
    const words = normalized.split(/[^a-z-]+/).filter(Boolean);
    return !NON_INDIVIDUAL_KEYWORDS.some((keyword) => words.includes(keyword));
}

export function getMemberPrimaryNameLabel(memberTypeName?: string): string {
    return isIndividualMemberType(memberTypeName) ? "First Name" : "Name";
}

export function getMemberPrimaryNamePlaceholder(memberTypeName?: string): string {
    return isIndividualMemberType(memberTypeName)
        ? "First name"
        : "School or organization name";
}

export function getPersonalInfoStepTitle(memberTypeName?: string): string {
    return isIndividualMemberType(memberTypeName) ? "Personal Info" : "Organization Info";
}

import fetchCommonData from "../components/utils/fetchCommonData";
import { getMemberTypes, initDatabase, saveMemberTypes } from "../services/offlineDatabase";
import { checkConnectivity } from "../services/connectivity";

export type MemberTypeRecord = {
    id: number;
    name: string;
    description?: string;
};

function toMemberTypeRecords(types: unknown): MemberTypeRecord[] {
    return (Array.isArray(types) ? types : [])
        .filter((type: any) => type?.id != null && type?.name)
        .map((type: any) => ({
            id: Number(type.id),
            name: String(type.name),
            description: type.description ? String(type.description) : undefined,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Core data step: download member types (GET /member-types) and keep them in SQLite so
 * registration works offline. Returns how many were saved.
 */
export async function refreshMemberTypesFromServer(options?: {
    logContext?: string;
    onStep?: (step: { key: string; label: string }) => void | Promise<void>;
}): Promise<number> {
    await initDatabase();
    await options?.onStep?.({ key: "member_types", label: "Updating member types…" });
    const types = await fetchCommonData({
        name: "member-types",
        direct: true,
        cachable: false,
        logContext: options?.logContext ?? "MemberTypes",
        params: { limit: 300 },
    });
    if (types && typeof types === "object" && "error" in (types as any)) {
        throw new Error(String((types as any).error || "Could not download member types"));
    }
    return saveMemberTypes(Array.isArray(types) ? types : []);
}

/** Member types for registration: from the server when online (and saved), else the offline copy. */
export async function fetchMemberTypes(): Promise<MemberTypeRecord[]> {
    if (await checkConnectivity().catch(() => false)) {
        try {
            await refreshMemberTypesFromServer({ logContext: "MemberRegistration" });
        } catch (error) {
            console.warn("[MemberTypes] download failed, using offline copy:", error);
        }
    }
    const stored = toMemberTypeRecords(await getMemberTypes());
    if (stored.length > 0) {
        return stored;
    }
    // Nothing saved yet (e.g. first run before Update Online Data): try the API directly.
    const types = await fetchCommonData({
        name: "member-types",
        direct: true,
        cachable: true,
        logContext: "MemberRegistration",
    });
    return toMemberTypeRecords(types);
}
