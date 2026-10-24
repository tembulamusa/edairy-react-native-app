import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { checkConnectivity } from "../services/connectivity";
import {
    describeFailedBalanceFields,
    emptyMemberBalances,
    fetchMemberBalances,
    getCachedMemberBalances,
    type MemberBalanceField,
    type MemberBalances,
} from "../services/memberBalanceService";

type UseMemberBalancesOptions = {
    fields: MemberBalanceField[];
    /** Silent background refresh interval while the screen is focused. */
    pollIntervalMs?: number;
};

type RefreshOptions = {
    /** Background refresh: no spinner, no error banner. */
    silent?: boolean;
};

export default function useMemberBalances(
    memberId: number | null | undefined,
    { fields, pollIntervalMs }: UseMemberBalancesOptions
) {
    const [balances, setBalances] = useState<MemberBalances | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const balancesRef = useRef<MemberBalances | null>(null);
    const requestIdRef = useRef(0);
    const inFlightRef = useRef(false);
    const fieldsKey = fields.join(",");

    const applyBalances = useCallback((next: MemberBalances | null) => {
        balancesRef.current = next;
        setBalances(next);
    }, []);

    const refresh = useCallback(
        async ({ silent = false }: RefreshOptions = {}) => {
            if (!memberId) {
                return;
            }
            if (inFlightRef.current && silent) {
                return;
            }

            const requestId = ++requestIdRef.current;
            inFlightRef.current = true;
            if (!silent) {
                setRefreshing(true);
                setError(null);
            }

            try {
                const online = await checkConnectivity();
                if (!online) {
                    // Offline: the on-device cache is the only source, and it is labelled as such.
                    const cached = await getCachedMemberBalances(memberId);
                    if (requestId === requestIdRef.current) {
                        if (cached && !balancesRef.current?.updatedAt) {
                            applyBalances(cached);
                        }
                        if (!silent) {
                            setError(
                                cached
                                    ? "You are offline. Showing last known balances."
                                    : "You are offline. Balances will load when you reconnect."
                            );
                        }
                    }
                    return;
                }

                const { balances: next, failed } = await fetchMemberBalances(
                    memberId,
                    fieldsKey.split(",") as MemberBalanceField[],
                    balancesRef.current?.memberId === memberId ? balancesRef.current : null
                );

                if (requestId !== requestIdRef.current) {
                    return;
                }

                applyBalances(next);
                if (failed.length > 0) {
                    if (!silent) {
                        setError(describeFailedBalanceFields(failed));
                    }
                } else {
                    setError(null);
                }
            } catch (err) {
                console.error("[useMemberBalances] Refresh failed:", err);
                if (!silent && requestId === requestIdRef.current) {
                    setError("Failed to refresh balances. Pull down or tap refresh to retry.");
                }
            } finally {
                if (requestId === requestIdRef.current) {
                    inFlightRef.current = false;
                    if (!silent) {
                        setRefreshing(false);
                    }
                }
            }
        },
        [memberId, fieldsKey, applyBalances]
    );

    // Member changed: drop the previous member's values and fetch this member live from the API.
    useEffect(() => {
        setError(null);
        // Invalidate any in-flight request for the previous member.
        requestIdRef.current += 1;
        inFlightRef.current = false;

        if (!memberId) {
            applyBalances(null);
            return;
        }

        applyBalances(emptyMemberBalances(memberId));
        void refresh();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [memberId]);

    useFocusEffect(
        useCallback(() => {
            if (balancesRef.current?.updatedAt) {
                // Returning to the screen: refresh the member already shown.
                void refresh({ silent: true });
            }

            if (!pollIntervalMs) {
                return undefined;
            }
            const interval = setInterval(() => {
                void refresh({ silent: true });
            }, pollIntervalMs);
            return () => clearInterval(interval);
        }, [refresh, pollIntervalMs])
    );

    const isInitialLoad = refreshing && !balances?.updatedAt;

    return { balances, refreshing, isInitialLoad, error, refresh };
}
