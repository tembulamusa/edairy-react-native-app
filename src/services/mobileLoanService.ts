import makeRequest from "../components/utils/makeRequest";

/** Smallest cashout the API accepts (mobileLoanMinRequestAmount in the API). */
export const MIN_CASHOUT_AMOUNT = 100;
/** Seconds before another OTP can be requested (mobileOTPResendCooldown in the API). */
export const OTP_RESEND_COOLDOWN_SECONDS = 60;

const BASE = "loan-module/mobile/loan-requests";

export type MobileLoanRequest = {
    applicationId: number;
    applicationNo: string;
    amount: number;
    totalRepayable: number;
    maskedPhone: string;
    otpExpiresAt: string | null;
    resendAvailableAt: string | null;
};

export type MobileLoanVerifyResult = {
    applicationNo: string;
    amount: number;
    applicationStatus: string;
    disbursementStatus: string | null;
    contractNo: string | null;
};

export class MobileLoanError extends Error {
    status: number;
    constructor(message: string, status: number) {
        super(message);
        this.status = status;
    }
}

function errorFrom(status: number, response: any, fallback: string): MobileLoanError {
    const message =
        response?.error || response?.Error || response?.message || `${fallback} (HTTP ${status}).`;
    return new MobileLoanError(String(message), status);
}

function toRequest(data: any): MobileLoanRequest {
    return {
        applicationId: Number(data?.application_id),
        applicationNo: String(data?.application_no ?? ""),
        amount: Number(data?.amount ?? 0) || 0,
        totalRepayable: Number(data?.total_repayable ?? 0) || 0,
        maskedPhone: String(data?.masked_phone ?? ""),
        otpExpiresAt: data?.otp_expires_at ?? null,
        resendAvailableAt: data?.resend_available_at ?? null,
    };
}

/** POST /loan-module/mobile/loan-requests — creates the request and texts the OTP in the same call. */
export async function requestMobileLoan(memberId: number, amount: number): Promise<MobileLoanRequest> {
    const [status, response] = await makeRequest({
        url: BASE,
        method: "POST",
        data: { member_id: memberId, amount },
        suppressNetworkAlert: true,
    });
    if (status !== 200 && status !== 201) {
        throw errorFrom(status, response, "Could not request the cashout");
    }
    return toRequest(response?.data);
}

/** POST /loan-module/mobile/loan-requests/:id/resend-otp — 60s cooldown, limited resends. */
export async function resendMobileLoanOtp(applicationId: number): Promise<MobileLoanRequest> {
    const [status, response] = await makeRequest({
        url: `${BASE}/${applicationId}/resend-otp`,
        method: "POST",
        suppressNetworkAlert: true,
    });
    if (status !== 200 && status !== 201) {
        throw errorFrom(status, response, "Could not resend the OTP");
    }
    return toRequest(response?.data);
}

/** POST /loan-module/mobile/loan-requests/:id/verify-otp — approves the loan and starts disbursement. */
export async function verifyMobileLoanOtp(
    applicationId: number,
    otp: string
): Promise<MobileLoanVerifyResult> {
    const [status, response] = await makeRequest({
        url: `${BASE}/${applicationId}/verify-otp`,
        method: "POST",
        data: { otp },
        suppressNetworkAlert: true,
    });
    if (status !== 200 && status !== 201) {
        throw errorFrom(status, response, "Could not verify the OTP");
    }
    const data = response?.data ?? {};
    return {
        applicationNo: String(data.application_no ?? ""),
        amount: Number(data.amount ?? 0) || 0,
        applicationStatus: String(data.application_status ?? ""),
        disbursementStatus: data.disbursement_status ?? null,
        contractNo: data.contract_no ?? null,
    };
}

/** Seconds until another OTP may be requested, from the server's resend_available_at. */
export function secondsUntilResend(resendAvailableAt: string | null): number {
    if (!resendAvailableAt) {
        return OTP_RESEND_COOLDOWN_SECONDS;
    }
    const diff = Math.ceil((new Date(resendAvailableAt).getTime() - Date.now()) / 1000);
    // Guard against a phone clock that disagrees with the server.
    if (!Number.isFinite(diff) || diff < 0 || diff > OTP_RESEND_COOLDOWN_SECONDS * 2) {
        return OTP_RESEND_COOLDOWN_SECONDS;
    }
    return diff;
}

/** GET /api/loan-module/mobile/quote — the advance price (total the member repays from milk). */
export type CashoutQuote = {
    amount: number;
    processingFee: number;
    youReceive: number;
    repayable: number;
    cost: number;
    costPercent: number;
    advanceRate: number;
    creditRate: number;
    defaultRate: number;
    creditUsed: number;
};

export async function fetchCashoutQuote(memberId: number, amount: number): Promise<CashoutQuote | null> {
    const [status, response] = await makeRequest({
        url: `loan-module/mobile/quote?member_id=${memberId}&amount=${amount}`,
        method: "GET",
        suppressNetworkAlert: true,
    });
    const d = response?.data;
    if (status !== 200 || !d) {
        return null;
    }
    return {
        amount: Number(d.amount) || amount,
        repayable: Number(d.repayable) || 0,
        cost: Number(d.cost) || 0,
        costPercent: Number(d.cost_percent) || 0,
        advanceRate: Number(d.advance_rate) || 0,
        processingFee: Number(d.processing_fee) || 0,
        youReceive: Number(d.you_receive) || 0,
        creditRate: Number(d.credit_rate ?? d.advance_rate) || 0,
        defaultRate: Number(d.default_rate) || 0,
        creditUsed: Number(d.credit_used) || 0,
    };
}
