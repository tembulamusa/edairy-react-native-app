import { DEFAULT_DAIRY_NAME, getDairyName } from "./userPreferences";

/** Standard company header block for thermal receipts. */
export function buildReceiptCompanyHeaderBlock(dairyName?: string | null): string {
    const name = (dairyName || DEFAULT_DAIRY_NAME).trim() || DEFAULT_DAIRY_NAME;
    return `      ${name}\n      P.O. Box [P.O. Box Number]\n\n\n`;
}

export async function resolveReceiptCompanyHeaderBlock(): Promise<string> {
    const dairyName = await getDairyName();
    return buildReceiptCompanyHeaderBlock(dairyName);
}
