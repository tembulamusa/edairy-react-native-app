import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    Dimensions,
    ScrollView,
    Linking,
} from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import DropDownPicker from "react-native-dropdown-picker";
import { getDropdownPickerModalProps } from "../../styles";
import { resolveDropDownPickerValue } from "../../utils/dropdownItems";
import makeRequest from "../../components/utils/makeRequest";
import CashoutRequestModal from "../modals/CashoutRequestModal";
import { DEFAULT_CASHOUT_SUPPORT_PHONE, fetchMemberCreditEligibility } from "../../services/cashoutService";

type Props = {
    memberId: number;
    /** Increment to refetch now (e.g. right after a cashout request or pull-to-refresh). */
    refreshKey?: number;
};

type Tab = "cashouts" | "transactions";

type Cashout = {
    id: string;
    applicationNo: string;
    amount: number;
    date: string | null;
    rawStatus: string;
    label: string;
    message: string;
};

type Transaction = {
    id: string;
    date: string | null;
    kind: string; // disbursed | cost | repaid
    label: string;
    amount: number;
    status: string;
    contractNo: string;
    reference: string;
};

type TransactionTotals = {
    disbursed: number;
    cost: number;
    repaid: number;
    outstanding: number;
};

/** The selected tab's list scrolls inside this height, so filters and totals stay on screen. */
const LIST_MAX_HEIGHT = Math.round(Dimensions.get("window").height * 0.4);

const CASHOUT_STATES = ["Any", "Awaiting OTP", "Processing", "Disbursed", "Settled", "Cancelled", "Rejected"];
const CASHOUT_STATE_ITEMS = CASHOUT_STATES.map((s) => ({ label: s === "Any" ? "Any status" : s, value: s }));

/** YYYY-MM-DD in local time (the API filters on this). */
function toApiDate(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function kes(value: number): string {
    return `KES ${value.toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function shortDate(value: string | null): string {
    if (!value) return "";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}

/** Loan application status (as on the admin) → cashout state label and note. */
function describeApplicationStatus(r: any): { label: string; message: string } {
    if (String(r?.contract_status || "").toUpperCase() === "SETTLED") {
        return { label: "Settled", message: "This cashout has been fully repaid and settled." };
    }
    const reason = String(r?.rejected_reason || "").trim();
    switch (String(r?.status || "").toUpperCase()) {
        case "DRAFT":
            return { label: "Awaiting OTP", message: "Waiting for OTP confirmation. Tap to resend the OTP and confirm it." };
        case "SUBMITTED":
        case "UNDER_REVIEW":
            return { label: "Processing", message: "The request is being reviewed." };
        case "APPROVED":
            return { label: "Processing", message: "Approved and queued; the money is being sent via M-Pesa." };
        case "DISBURSED":
            return { label: "Disbursed", message: "Money sent to the member." };
        case "REJECTED":
            return { label: "Rejected", message: reason || "The request was rejected." };
        case "CANCELLED":
            return { label: "Cancelled", message: reason || "The request was cancelled." };
        default:
            return { label: String(r?.status || "Unknown"), message: reason };
    }
}

/** Same palette as the desktop: draft (awaiting OTP) orange, approved/processing blue, disbursed green,
 * settled diminished grey, rejected/cancelled greyed red. */
const STATE_COLOR: Record<string, string> = {
    "Awaiting OTP": "#EA580C",
    Processing: "#1E88E5",
    Disbursed: "#16A34A",
    Settled: "#9CA3AF",
    Cancelled: "#C08484",
    Rejected: "#C08484",
};

const KIND_SIGN: Record<string, string> = {
    disbursed: "",
    cost: "+",
    repaid: "−",
};

const CashoutsListComponent: React.FC<Props> = ({ memberId, refreshKey }) => {
    const [tab, setTab] = useState<Tab>("cashouts");
    const [fromDate, setFromDate] = useState<Date | null>(null);
    const [toDate, setToDate] = useState<Date | null>(null);
    const [picker, setPicker] = useState<"from" | "to" | null>(null);
    // Status filter applies to cashouts only; transactions are filtered by date only.
    const [cashoutState, setCashoutState] = useState("Any");
    const [stateOpen, setStateOpen] = useState(false);

    const [cashouts, setCashouts] = useState<Cashout[]>([]);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [txTotals, setTxTotals] = useState<TransactionTotals | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [resume, setResume] = useState<Cashout | null>(null);
    // Who to call when a cashout stays in Processing (from the API's cashout settings).
    const [supportPhone, setSupportPhone] = useState(DEFAULT_CASHOUT_SUPPORT_PHONE);

    useEffect(() => {
        let alive = true;
        fetchMemberCreditEligibility(memberId)
            .then((e) => {
                if (alive && e?.supportPhone) setSupportPhone(e.supportPhone);
            })
            .catch(() => {});
        return () => {
            alive = false;
        };
    }, [memberId]);

    const callSupport = () => {
        const tel = `tel:${supportPhone.replace(/[^0-9+]/g, "")}`;
        Linking.openURL(tel).catch(() => Alert.alert("Call support", `Please call ${supportPhone}.`));
    };

    // Polling reads filters through refs so it always uses the current values.
    const filtersRef = useRef({ from: fromDate, to: toDate });
    filtersRef.current = { from: fromDate, to: toDate };

    const dateQuery = () => {
        const { from, to } = filtersRef.current;
        return (from ? `&date_from=${toApiDate(from)}` : "") + (to ? `&date_to=${toApiDate(to)}` : "");
    };

    const fetchCashouts = async () => {
        // Same endpoint as the admin frontend's Loan Applications list, filtered to this member.
        const [status, response] = await makeRequest({
            url: `loan-module/applications?member_id=${memberId}&limit=200${dateQuery()}`,
            method: "GET",
            suppressNetworkAlert: true,
        });
        if (![200, 201].includes(status) || !Array.isArray(response?.data)) {
            throw new Error(response?.error || response?.Error || `Could not load cashouts (HTTP ${status}).`);
        }
        setCashouts(
            response.data
                .filter((r: any) => !r.source || String(r.source).toUpperCase() === "MOBILE")
                .map((r: any) => {
                    const { label, message } = describeApplicationStatus(r);
                    return {
                        id: String(r.id),
                        applicationNo: String(r.application_no ?? ""),
                        amount: Number(r.requested_amount ?? r.approved_amount ?? 0) || 0,
                        date: r.date_applied || r.created_at || null,
                        rawStatus: String(r.status ?? ""),
                        label,
                        message,
                    };
                })
        );
    };

    const fetchTransactions = async () => {
        // GET /api/loan-module/mobile/transactions — money only: loan disbursed, cost on loan, loan repaid.
        const [status, response] = await makeRequest({
            url: `loan-module/mobile/transactions?member_id=${memberId}${dateQuery()}`,
            method: "GET",
            suppressNetworkAlert: true,
        });
        if (![200, 201].includes(status) || !Array.isArray(response?.data)) {
            throw new Error(response?.error || response?.Error || `Could not load transactions (HTTP ${status}).`);
        }
        setTransactions(
            response.data.map((t: any) => ({
                id: String(t.id),
                date: t.date ?? null,
                kind: String(t.kind ?? ""),
                label: String(t.label ?? t.type ?? ""),
                amount: Number(t.amount ?? 0) || 0,
                status: String(t.status ?? ""),
                contractNo: String(t.contract_no ?? ""),
                reference: String(t.reference ?? ""),
            }))
        );
        const tt = response?.totals ?? {};
        setTxTotals({
            disbursed: Number(tt.disbursed ?? 0) || 0,
            cost: Number(tt.cost ?? 0) || 0,
            repaid: Number(tt.repaid ?? 0) || 0,
            outstanding: Number(tt.outstanding ?? 0) || 0,
        });
    };

    const load = async (showSpinner: boolean) => {
        if (!memberId) return;
        if (showSpinner) setLoading(true);
        try {
            await Promise.all([fetchCashouts(), fetchTransactions()]);
            setError(null);
        } catch (e: any) {
            console.warn("[Cashouts]", e);
            setError(e?.message || "Could not load cashouts.");
        } finally {
            if (showSpinner) setLoading(false);
        }
    };

    useEffect(() => {
        setCashouts([]);
        setTransactions([]);
        setTxTotals(null);
        void load(true);
        const interval = setInterval(() => void load(false), 15000);
        return () => clearInterval(interval);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [memberId]);

    useEffect(() => {
        void load(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fromDate, toDate]);

    useEffect(() => {
        if (refreshKey) void load(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refreshKey]);

    const visibleCashouts = useMemo(
        () => (cashoutState === "Any" ? cashouts : cashouts.filter((c) => c.label === cashoutState)),
        [cashouts, cashoutState]
    );
    const visibleTransactions = transactions;

    const onPickDate = (_e: any, selected?: Date) => {
        const which = picker;
        setPicker(null);
        if (!selected || !which) return;
        const day = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate());
        if (which === "from") {
            setFromDate(day);
            if (toDate && day > toDate) setToDate(day);
        } else {
            setToDate(day);
            if (fromDate && day < fromDate) setFromDate(day);
        }
    };

    const openCashout = (c: Cashout) => {
        if (c.label === "Awaiting OTP") {
            setResume(c);
            return;
        }
        const details = [c.message, c.applicationNo ? `Ref: ${c.applicationNo}` : ""].filter(Boolean);
        if (c.label === "Processing") {
            Alert.alert(
                `${kes(c.amount)} — ${c.label}`,
                [...details, "", `In case you need support, contact ${supportPhone}.`].join("\n"),
                [
                    { text: "Close", style: "cancel" },
                    { text: `Call ${supportPhone}`, onPress: callSupport },
                ]
            );
            return;
        }
        Alert.alert(`${kes(c.amount)} — ${c.label}`, details.join("\n"));
    };

    /* ---------- filters ---------- */
    const renderFilters = () => (
        <View style={styles.filters}>
            <View style={styles.filterRow}>
                <TouchableOpacity style={styles.dateChip} onPress={() => setPicker("from")}>
                    <Text style={styles.chipLabel}>From</Text>
                    <Text style={styles.chipValue} numberOfLines={1}>{fromDate ? fromDate.toDateString() : "Any date"}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.dateChip} onPress={() => setPicker("to")}>
                    <Text style={styles.chipLabel}>To</Text>
                    <Text style={styles.chipValue} numberOfLines={1}>{toDate ? toDate.toDateString() : "Any date"}</Text>
                </TouchableOpacity>
                {fromDate || toDate ? (
                    <TouchableOpacity
                        onPress={() => {
                            setFromDate(null);
                            setToDate(null);
                        }}
                        style={styles.clearButton}
                    >
                        <Text style={styles.clearText}>✕</Text>
                    </TouchableOpacity>
                ) : null}
            </View>
            {tab === "cashouts" ? (
                <View style={styles.statusRow}>
                    <View style={{ flex: 1 }}>
                        <DropDownPicker
                            {...getDropdownPickerModalProps("Cashout status")}
                            open={stateOpen}
                            value={cashoutState}
                            items={CASHOUT_STATE_ITEMS}
                            setOpen={setStateOpen}
                            setValue={(cb) => setCashoutState(resolveDropDownPickerValue(cb, cashoutState) ?? "Any")}
                            style={styles.statusDropdown}
                            textStyle={{ fontSize: 13 }}
                        />
                    </View>
                </View>
            ) : null}
            {picker ? (
                <DateTimePicker
                    value={(picker === "from" ? fromDate : toDate) ?? new Date()}
                    mode="date"
                    display="default"
                    maximumDate={new Date()}
                    onChange={onPickDate}
                />
            ) : null}
        </View>
    );

    /* ---------- lists (plain scroll views: no nested VirtualizedList) ---------- */
    const renderCashoutRow = (c: Cashout) => (
        <TouchableOpacity key={c.id} style={styles.row} onPress={() => openCashout(c)} activeOpacity={0.7}>
            <View style={{ flex: 1 }}>
                <Text style={styles.rowAmount}>{kes(c.amount)}</Text>
                <Text style={styles.rowSub}>{shortDate(c.date)}</Text>
            </View>
            <View style={styles.rowRight}>
                <Text style={[styles.rowState, { color: STATE_COLOR[c.label] ?? "#374151" }]}>{c.label}</Text>
                <Text style={styles.rowAction}>{c.label === "Awaiting OTP" ? "Confirm OTP ›" : "View ›"}</Text>
            </View>
        </TouchableOpacity>
    );

    const renderTransactionRow = (t: Transaction) => (
        <TouchableOpacity
            key={t.id}
            style={styles.row}
            activeOpacity={0.7}
            onPress={() =>
                Alert.alert(
                    t.label,
                    [kes(t.amount), shortDate(t.date), t.status, t.contractNo ? `Loan ${t.contractNo}` : "", t.reference ? `Ref ${t.reference}` : ""]
                        .filter(Boolean)
                        .join("\n")
                )
            }
        >
            <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t.label}</Text>
                <Text style={styles.rowSub}>{shortDate(t.date)}</Text>
            </View>
            <Text
                style={[
                    styles.rowAmount,
                    t.kind === "repaid" && { color: "#16a34a" },
                    t.kind === "cost" && { color: "#b45309" },
                ]}
            >
                {KIND_SIGN[t.kind] ?? ""}
                {kes(t.amount)}
            </Text>
        </TouchableOpacity>
    );

    const renderList = () => {
        if (loading) {
            return (
                <View style={styles.center}>
                    <ActivityIndicator size="large" color="#1E88E5" />
                </View>
            );
        }
        const rows = tab === "cashouts" ? visibleCashouts : visibleTransactions;
        if (rows.length === 0) {
            return (
                <View style={styles.center}>
                    <Text style={styles.emptyText}>
                        {error ??
                            (tab === "cashouts" ? "No cashouts for the selected filters." : "No transactions for the selected dates.")}
                    </Text>
                </View>
            );
        }
        return (
            <ScrollView style={{ maxHeight: LIST_MAX_HEIGHT }} nestedScrollEnabled showsVerticalScrollIndicator>
                {tab === "cashouts"
                    ? visibleCashouts.map(renderCashoutRow)
                    : visibleTransactions.map(renderTransactionRow)}
            </ScrollView>
        );
    };

    /* ---------- totals (per tab, for the selected period/status) ---------- */
    const TotalRow = ({ label, value, color, bold }: { label: string; value: string; color?: string; bold?: boolean }) => (
        <View style={[styles.totalRow, bold && styles.totalGrand]}>
            <Text style={bold ? styles.totalGrandLabel : styles.totalLabel}>{label}</Text>
            <Text style={[bold ? styles.totalGrandValue : styles.totalValue, color ? { color } : null]}>{value}</Text>
        </View>
    );

    const renderCashoutTotals = () => {
        const sum = (label?: string) =>
            visibleCashouts.filter((c) => !label || c.label === label).reduce((t, c) => t + c.amount, 0);
        const count = (label: string) => visibleCashouts.filter((c) => c.label === label).length;
        return (
            <View style={styles.totals}>
                <Text style={styles.totalsTitle}>
                    Cashout totals{fromDate || toDate || cashoutState !== "Any" ? " (filtered)" : ""} · {visibleCashouts.length}
                </Text>
                <TotalRow label={`Disbursed (${count("Disbursed")})`} value={kes(sum("Disbursed"))} color="#16a34a" />
                <TotalRow label={`Processing (${count("Processing")})`} value={kes(sum("Processing"))} />
                <TotalRow label={`Awaiting OTP (${count("Awaiting OTP")})`} value={kes(sum("Awaiting OTP"))} color="#d97706" />
                <TotalRow
                    label={`Cancelled / rejected (${count("Cancelled") + count("Rejected")})`}
                    value={kes(sum("Cancelled") + sum("Rejected"))}
                    color="#9ca3af"
                />
                <TotalRow label="Total raised" value={kes(sum())} bold />
            </View>
        );
    };

    const renderTransactionTotals = () => {
        const sumKind = (kind: string) => visibleTransactions.filter((t) => t.kind === kind).reduce((s, t) => s + t.amount, 0);
        const disbursed = sumKind("disbursed");
        const cost = sumKind("cost");
        const repaid = sumKind("repaid");
        return (
            <View style={styles.totals}>
                <Text style={styles.totalsTitle}>
                    Transaction totals{fromDate || toDate ? " (filtered)" : ""} ·{" "}
                    {visibleTransactions.length}
                </Text>
                <TotalRow label="Loan disbursed" value={kes(disbursed)} />
                <TotalRow label="Cost on loan" value={kes(cost)} color="#b45309" />
                <TotalRow label="Loan repaid" value={kes(repaid)} color="#16a34a" />
                <TotalRow label="Total owed (disbursed + cost − repaid)" value={kes(disbursed + cost - repaid)} bold />
                {txTotals ? <TotalRow label="Outstanding now (all loans)" value={kes(txTotals.outstanding)} /> : null}
            </View>
        );
    };

    return (
        <View style={styles.container}>
            {renderFilters()}

            <View style={styles.tabs}>
                {(["cashouts", "transactions"] as Tab[]).map((t) => (
                    <TouchableOpacity key={t} style={[styles.tab, tab === t && styles.tabActive]} onPress={() => setTab(t)}>
                        <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
                            {t === "cashouts" ? "Cashouts" : "Transactions"}
                        </Text>
                    </TouchableOpacity>
                ))}
            </View>

            {renderList()}
            {!loading ? (tab === "cashouts" ? renderCashoutTotals() : renderTransactionTotals()) : null}

            <CashoutRequestModal
                visible={!!resume}
                memberId={memberId}
                creditLimit={null}
                resumeRequest={
                    resume
                        ? { applicationId: Number(resume.id), applicationNo: resume.applicationNo, amount: resume.amount }
                        : null
                }
                onClose={() => {
                    setResume(null);
                    void load(false);
                }}
                onSubmit={() => void load(false)}
                supportPhone={supportPhone}
            />
        </View>
    );
};

export default CashoutsListComponent;

const styles = StyleSheet.create({
    container: {
        backgroundColor: "#fff",
        padding: 12,
        borderWidth: 1,
        borderColor: "#e5e7eb",
        borderRadius: 12,
        marginHorizontal: 4,
        marginVertical: 8,
    },
    filters: { marginBottom: 8, gap: 8 },
    filterRow: { flexDirection: "row", alignItems: "stretch", gap: 8 },
    dateChip: { flex: 1, flexBasis: 0, minWidth: 0, borderWidth: 1, borderColor: "#d1d5db", borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
    chipLabel: { fontSize: 11, color: "#6b7280" },
    chipValue: { fontSize: 13, color: "#111827", fontWeight: "600" },
    clearButton: { justifyContent: "center", paddingHorizontal: 6 },
    clearText: { color: "#1E88E5", fontWeight: "600" },
    statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    statusDropdown: { minHeight: 40, borderColor: "#d1d5db", borderRadius: 10 },
    tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#e5e7eb", marginBottom: 8 },
    tab: { flex: 1, alignItems: "center", paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: "transparent" },
    tabActive: { borderBottomColor: "#1E88E5" },
    tabText: { fontSize: 14, color: "#6b7280", fontWeight: "500" },
    tabTextActive: { color: "#1E88E5", fontWeight: "700" },
    center: { alignItems: "center", justifyContent: "center", paddingVertical: 24 },
    emptyText: { color: "#6b7280", textAlign: "center" },
    row: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 10,
        paddingHorizontal: 4,
        borderBottomWidth: 1,
        borderBottomColor: "#f3f4f6",
    },
    rowTitle: { fontSize: 14, color: "#111827", fontWeight: "500" },
    rowAmount: { fontSize: 15, color: "#111827", fontWeight: "700" },
    rowSub: { fontSize: 12, color: "#6b7280", marginTop: 2 },
    rowRight: { alignItems: "flex-end" },
    rowState: { fontSize: 13, fontWeight: "700" },
    rowAction: { fontSize: 12, color: "#1E88E5", marginTop: 2 },
    totals: {
        marginTop: 10,
        backgroundColor: "#f9fafb",
        borderWidth: 1,
        borderColor: "#e5e7eb",
        borderRadius: 10,
        padding: 12,
        gap: 6,
    },
    totalsTitle: { fontSize: 13, fontWeight: "700", color: "#374151", marginBottom: 2 },
    totalRow: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
    totalLabel: { fontSize: 13, color: "#4b5563", flexShrink: 1 },
    totalValue: { fontSize: 13, color: "#111827", fontWeight: "600" },
    totalGrand: { borderTopWidth: 1, borderTopColor: "#e5e7eb", paddingTop: 8, marginTop: 2 },
    totalGrandLabel: { fontSize: 14, fontWeight: "700", color: "#111827", flexShrink: 1 },
    totalGrandValue: { fontSize: 14, fontWeight: "700", color: "#1E88E5" },
});
