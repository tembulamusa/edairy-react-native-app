export type MilkDeliveryPaymentStatus = "paid" | "half_paid" | "not_paid";

export type MilkDeliveryPaymentStatusMeta = {
    status: MilkDeliveryPaymentStatus;
    icon: string;
    color: string;
    label: string;
};

function parseMoneyAmount(value: unknown): number {
    const parsed = parseFloat(String(value ?? "0"));
    return Number.isFinite(parsed) ? parsed : 0;
}

export function getMilkDeliveryAmount(item: {
    amount?: unknown;
}): number {
    return parseMoneyAmount(item.amount);
}

export function getMilkDeliveryAmountPaid(item: {
    amount_paid?: unknown;
}): number {
    return parseMoneyAmount(item.amount_paid);
}

export function getMilkDeliveryUnpaid(item: {
    amount?: unknown;
    amount_paid?: unknown;
}): number {
    const amount = parseMoneyAmount(item.amount);
    const amountPaid = parseMoneyAmount(item.amount_paid);
    return Math.max(0, amount - amountPaid);
}

export function sumMilkDeliveryAmounts(items: Array<{
    amount?: unknown;
    amount_paid?: unknown;
}>): { totalAmount: number; totalUnpaid: number } {
    return items.reduce(
        (totals, item) => ({
            totalAmount: totals.totalAmount + getMilkDeliveryAmount(item),
            totalUnpaid: totals.totalUnpaid + getMilkDeliveryUnpaid(item),
        }),
        { totalAmount: 0, totalUnpaid: 0 }
    );
}

export function getMilkDeliveryPaymentStatus(item: {
    amount?: unknown;
    amount_paid?: unknown;
}): MilkDeliveryPaymentStatus {
    const amount = parseMoneyAmount(item.amount);
    const amountPaid = parseMoneyAmount(item.amount_paid);

    if (amount <= 0) {
        return amountPaid <= 0 ? "not_paid" : "paid";
    }

    if (amountPaid >= amount || Math.abs(amountPaid - amount) < 0.01) {
        return "paid";
    }

    if (amountPaid > 0) {
        return "half_paid";
    }

    return "not_paid";
}

export function getMilkDeliveryPaymentStatusMeta(item: {
    amount?: unknown;
    amount_paid?: unknown;
}): MilkDeliveryPaymentStatusMeta {
    const status = getMilkDeliveryPaymentStatus(item);

    switch (status) {
        case "paid":
            return {
                status,
                icon: "check-circle",
                color: "#16a34a",
                label: "Paid",
            };
        case "half_paid":
            return {
                status,
                icon: "pie-chart",
                color: "#d97706",
                label: "Half paid",
            };
        default:
            return {
                status: "not_paid",
                icon: "money-off",
                color: "#dc2626",
                label: "Not paid",
            };
    }
}
