import makeRequest from "../components/utils/makeRequest";
import { buildReceiptCompanyHeaderBlock } from "../utils/receiptHeader";
import { getDairyName } from "../utils/userPreferences";

export type CashoutType = "dbu" | "loan" | "cash";

export type CashoutRequestResult = {
    success: boolean;
    loan?: Record<string, any>;
    errorMessage?: string;
    errors?: string[];
};

export type CashoutOtpResult = {
    success: boolean;
    message?: string;
    errors?: string[];
    networkError?: boolean;
};

export type CashoutReceiptData = {
    memberName: string;
    memberPhone: string;
    amount: string;
    cashoutType: CashoutType;
    reference: string;
    statusLabel: string;
    createdAt: string;
    footerNote?: string;
};

const CASHOUT_TYPE_LABELS: Record<CashoutType, string> = {
    dbu: "DBU",
    loan: "Loan",
    cash: "Cash",
};

const NETWORK_ERROR_MESSAGE =
    "Could not reach the server. Check your internet connection and try again.";

export function getCashoutTypeLabel(type: CashoutType): string {
    return CASHOUT_TYPE_LABELS[type];
}

/** Cashout types that must be accepted by the member with an OTP before payout. */
export function cashoutRequiresOtp(type: CashoutType): boolean {
    return type === "loan" || type === "cash" || type === "dbu";
}

/** Read the cashout type from a `user-loans` / `loan-request` record, if present. */
export function resolveCashoutType(
    record: Record<string, any> | null | undefined
): CashoutType | null {
    const raw = String(record?.customer_type ?? record?.cashout_type ?? record?.type ?? "")
        .trim()
        .toLowerCase();
    return raw === "dbu" || raw === "loan" || raw === "cash" ? raw : null;
}

/** Flatten API `errors` (array, Laravel-style field map, or string) into display strings. */
export function normalizeApiErrors(errors: unknown): string[] {
    if (!errors) {
        return [];
    }
    if (typeof errors === "string") {
        return errors.trim() ? [errors.trim()] : [];
    }
    if (Array.isArray(errors)) {
        return errors.flatMap((item) => normalizeApiErrors(item));
    }
    if (typeof errors === "object") {
        return Object.values(errors as Record<string, unknown>).flatMap((item) =>
            normalizeApiErrors(item)
        );
    }
    return [String(errors)];
}

function resolveFailureMessage(response: any, fallback: string): string {
    if (response?.networkError) {
        return NETWORK_ERROR_MESSAGE;
    }
    const message = response?.message || response?.error;
    return typeof message === "string" && message.trim() ? message.trim() : fallback;
}

export async function fetchMemberCreditLimit(memberId: number): Promise<number | null> {
    const [status, response] = await makeRequest({
        url: `member-credit-limit?member=${memberId}`,
        method: "GET",
        suppressNetworkAlert: true,
    });

    const raw = response?.data?.credit_limit;
    if (status === 200 && raw !== null && raw !== undefined && Number.isFinite(Number(raw))) {
        return Number(raw);
    }

    console.warn(`[MemberBalances] credit limit unavailable for member ${memberId} (HTTP ${status})`);
    return null;
}

export type MemberCreditEligibility = {
    /** member_registrations.credit_limit as returned by the API; null if the API sent none. */
    creditLimit: number | null;
    availableCredit: number;
    /** Minimum borrowable amount (default member loan product's Min Amount). */
    minLoanAmount: number;
    /** member_registrations.can_borrow, recomputed by the API on milk and loan changes. */
    canBorrow: boolean;
    /** Why the member cannot borrow; null when canBorrow is true. */
    reason: string | null;
    /** MEMBER_STATUS | PENDING_APPLICATION | LIMIT_INSUFFICIENT | NO_CREDIT_LIMIT; null when canBorrow. */
    code: string | null;
    pendingApplication: { id: number; status: string; requested_amount: number } | null;
    /** When the stored credit_limit was last updated by the API. */
    updatedAt: string | null;
    /** Member loan product's per-litre charge (KES), configured on Loan Products. */
    chargePerLitre: number;
    /** KES per litre of confirmed milk counted for advances (Default Milk Rates → Advance Rate); 0 = none. */
    advanceRate: number;
    /** Two rates: credit rate (lend) and default rate (milk payout). */
    creditRate: number;
    defaultRate: number;
    /** Same balance valued at the default rate (null when rates are missing). */
    creditLimitDefault: number | null;
    /** Largest request the credit limit covers after charges, what the member receives for it, and the fee/repayable at that amount. */
    maxRequest: number;
    maxReceive: number;
    processingFeeAtMax: number;
    repayableAtMax: number;
    /** Number to call when a cashout stays in Processing (admin: Loans → Cashout settings). */
    supportPhone: string;
};

/** Used until the API sends one (same default as the API). */
export const DEFAULT_CASHOUT_SUPPORT_PHONE = "0705182016";

/** GET /api/member-credit-limit — the member's stored credit_limit, can_borrow flag and reason (read-only). */
export async function fetchMemberCreditEligibility(
    memberId: number
): Promise<MemberCreditEligibility | null> {
    const [status, response] = await makeRequest({
        url: `member-credit-limit?member=${memberId}`,
        method: "GET",
        suppressNetworkAlert: true,
    });

    const data = response?.data;
    if (status !== 200 || !data) {
        return null;
    }

    const canBorrow = Boolean(data.can_borrow ?? data.eligible_for_loan);
    return {
        // Missing value stays null ("N/A") instead of being shown as 0.00.
        creditLimit:
            data.credit_limit === null || data.credit_limit === undefined || !Number.isFinite(Number(data.credit_limit))
                ? null
                : Number(data.credit_limit),
        availableCredit: Number(data.available_credit ?? data.credit_limit ?? 0) || 0,
        minLoanAmount: Number(data.min_loan_amount ?? 0) || 0,
        canBorrow,
        reason: canBorrow
            ? null
            : String(
                  data.cannot_borrow_reason ||
                      data.ineligible_reason ||
                      "This member cannot borrow right now."
              ),
        code: canBorrow ? null : data.cannot_borrow_code || data.ineligible_code || null,
        pendingApplication: data.pending_application ?? null,
        updatedAt: data.credit_limit_updated_at ?? null,
        chargePerLitre: Number(data.charge_per_litre ?? 0) || 0,
        advanceRate: Number(data.advance_rate ?? 0) || 0,
        creditRate: Number(data.credit_rate ?? data.advance_rate ?? 0) || 0,
        defaultRate: Number(data.default_rate ?? 0) || 0,
        // member_balance (stored on the member) = the balance at the default rate.
        creditLimitDefault:
            data.member_balance != null && Number(data.member_balance)
                ? Number(data.member_balance)
                : data.credit_limit_default === null || data.credit_limit_default === undefined || !Number(data.credit_limit_default)
                  ? null
                  : Number(data.credit_limit_default),
        maxRequest: Number(data.max_request ?? data.max_loan_amount ?? 0) || 0,
        maxReceive: Number(data.max_receive ?? 0) || 0,
        processingFeeAtMax: Number(data.processing_fee_at_max ?? 0) || 0,
        repayableAtMax: Number(data.repayable_at_max ?? 0) || 0,
        supportPhone: String(data.support_phone || "").trim() || DEFAULT_CASHOUT_SUPPORT_PHONE,
    };
}

export async function submitCashoutRequest(options: {
    memberId: number;
    amount: string;
    cashoutType: CashoutType;
}): Promise<CashoutRequestResult> {
    const [status, response] = await makeRequest({
        url: "loan-request/",
        method: "POST",
        data: {
            amount: options.amount,
            member_id: options.memberId,
            customer_type: options.cashoutType,
        },
        suppressNetworkAlert: true,
    });

    if (![200, 201].includes(status)) {
        return {
            success: false,
            errorMessage: resolveFailureMessage(response, "Failed to submit cashout request."),
            errors: normalizeApiErrors(response?.errors),
        };
    }

    const loan = response?.loan ?? response?.data ?? response;
    return { success: true, loan };
}

export async function requestCashoutOtp(cashoutUuid: string): Promise<CashoutOtpResult> {
    const [status, response] = await makeRequest({
        url: `loan-acceptance-otp-request?id=${cashoutUuid}`,
        method: "GET",
        suppressNetworkAlert: true,
    });

    if ([200, 201].includes(status)) {
        return {
            success: true,
            message:
                response?.message ||
                "OTP sent to the farmer's registered phone number.",
        };
    }

    return {
        success: false,
        message: resolveFailureMessage(response, "Failed to send OTP."),
        errors: normalizeApiErrors(response?.errors),
        networkError: Boolean(response?.networkError),
    };
}

export async function confirmCashoutOtp(options: {
    cashoutUuid: string;
    otp: string;
}): Promise<CashoutOtpResult> {
    const [status, response] = await makeRequest({
        url: "loan-acceptance-otp-confirm/",
        method: "POST",
        data: { otp: options.otp, id: options.cashoutUuid },
        suppressNetworkAlert: true,
    });

    if ([200, 201].includes(status)) {
        return {
            success: true,
            message: response?.message || "OTP confirmed successfully.",
        };
    }

    return {
        success: false,
        message: resolveFailureMessage(response, "Failed to confirm OTP."),
        errors: normalizeApiErrors(response?.errors),
        networkError: Boolean(response?.networkError),
    };
}

/** Message shown once the member has accepted the request with a valid OTP. */
export function getCashoutConfirmedMessage(type: CashoutType, memberPhone?: string): string {
    if (type === "loan") {
        const destination = memberPhone
            ? `the member's M-Pesa number (${memberPhone})`
            : "the member's registered M-Pesa number";
        return `Loan confirmed. The money will be sent to ${destination} shortly.`;
    }
    if (type === "cash") {
        return "Cashout confirmed. The cash payout will be released after final approval.";
    }
    return "DBU cashout confirmed. The amount will be paid out from the member's DBU balance shortly.";
}

export async function buildCashoutReceiptText(data: CashoutReceiptData): Promise<string> {
    const dairyName = await getDairyName();
    const date = new Date(data.createdAt);
    const dateStr = date.toLocaleDateString();
    const timeStr = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    let receipt = "";
    receipt += buildReceiptCompanyHeaderBlock(dairyName);
    receipt += "         CASHOUT RECEIPT\n";
    receipt += "================================\n";
    receipt += `Date: ${dateStr} ${timeStr}\n`;
    receipt += `Member: ${data.memberName}\n`;
    receipt += `Phone: ${data.memberPhone || "N/A"}\n`;
    receipt += `Type: ${getCashoutTypeLabel(data.cashoutType)}\n`;
    receipt += `Amount: ${data.amount} KES\n`;
    receipt += `Reference: ${data.reference}\n`;
    receipt += `Status: ${data.statusLabel}\n`;
    receipt += "--------------------------------\n";
    receipt += `${data.footerNote || "Pending final confirmation."}\n`;
    receipt += "Please keep this receipt.\n";
    receipt += "================================\n";
    receipt += "Powered by eDairy.africa\n\n\n";
    return receipt;
}

export function resolveCashoutReference(loan: Record<string, any> | undefined): string {
    return (
        loan?.uuid ||
        loan?.reference ||
        loan?.id?.toString?.() ||
        "N/A"
    );
}
