export function getMilkDeliveryNoteNumber(item: {
    delivery_note_number?: unknown;
    delivery_note?: unknown;
    deliveryNote?: unknown;
} | null | undefined): string | null {
    const value =
        item?.delivery_note_number ?? item?.delivery_note ?? item?.deliveryNote;

    if (value == null) {
        return null;
    }

    const trimmed = String(value).trim();
    return trimmed || null;
}
