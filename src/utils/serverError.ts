/** Readable label for a Go struct field name, e.g. "PrimaryPhone" → "Primary phone", "IDNo" → "ID number". */
function fieldLabel(field: string): string {
    const known: Record<string, string> = {
        IDNo: "ID number",
        MemberNo: "Member number",
        MemberTypeID: "Member type",
        RouteID: "Route",
        DOB: "Date of birth",
        PrimaryPhone: "Primary phone",
        FirstName: "First name / Name",
        LastName: "Last name",
        Pin: "PIN",
        id_no: "ID number",
        member_no: "Member number",
        member_type_id: "Member type",
        route_id: "Route",
        primary_phone: "Primary phone",
        first_name: "First name / Name",
        last_name: "Last name",
        pin: "PIN",
    };
    if (known[field]) return known[field];
    const words = field.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").trim().toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

const TAG_TEXT: Record<string, string> = {
    required: "is required",
    max: "is too long",
    min: "is too short",
    email: "must be a valid email address",
    numeric: "must be a number",
};

/** Turns Go validator text ("Key: 'X.FirstName' Error:Field validation for 'FirstName' failed on the 'required' tag") into sentences. */
function humanizeValidation(text: string): string {
    const re = /Field validation for '([^']+)' failed on the '([^']+)' tag/g;
    const lines: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
        lines.push(`${fieldLabel(m[1])} ${TAG_TEXT[m[2]] ?? `is not valid (${m[2]})`}.`);
    }
    return lines.length ? lines.join("\n") : text;
}

function flatten(value: unknown): string {
    if (value == null) return "";
    if (typeof value === "string") return value.trim();
    if (Array.isArray(value)) return value.map(flatten).filter(Boolean).join("\n");
    if (typeof value === "object") {
        return Object.entries(value as Record<string, unknown>)
            .map(([key, v]) => {
                const text = flatten(v);
                return text ? (/^\d+$/.test(key) ? text : `${fieldLabel(key)}: ${text}`) : "";
            })
            .filter(Boolean)
            .join("\n");
    }
    return String(value);
}

/**
 * The error message the server sent, made readable. Looks at error / Error / message / errors /
 * detail; falls back to the HTTP status so the user never sees a bare "failed".
 */
export function serverErrorMessage(status: number, response: any, fallback = "The request failed."): string {
    if (response?.networkError) {
        return "Could not reach the server. Check your internet connection and try again.";
    }
    const raw =
        flatten(response?.error) ||
        flatten(response?.Error) ||
        flatten(response?.errors) ||
        flatten(response?.message) ||
        flatten(response?.detail) ||
        (typeof response === "string" ? response.trim() : "");
    const text = raw ? humanizeValidation(raw) : "";
    if (text) return text;
    return status ? `${fallback} (server returned HTTP ${status})` : fallback;
}
