import { sortDropdownItemsByLabel } from "./dropdownItems";

type RouteLike = {
    name?: string;
    description?: string;
    code?: string;
    route_name?: string;
    route_code?: string;
    location_name?: string;
};

/** Resolve the primary route label from current or legacy API shapes. */
export function getRouteName(route: RouteLike | null | undefined): string {
    if (!route) {
        return "";
    }

    return (
        route.name ||
        route.route_name ||
        route.description ||
        "Unknown"
    );
}

/** e.g. `Mweromutua` or `Mweromutua (R01)` when code is present */
export function getRouteDisplayName(route: RouteLike | null | undefined): string {
    const name = getRouteName(route);
    const code = route?.code || route?.route_code;

    if (code && String(code).trim()) {
        return `${name} (${code})`;
    }

    return name;
}

type RouteCenterLike = {
    name?: string;
    center?: string;
    description?: string;
    id?: number;
};

export function getRouteCenterDisplayName(
    routeCenter: RouteCenterLike | null | undefined
): string {
    if (!routeCenter) {
        return "";
    }

    return (
        routeCenter.name ||
        routeCenter.center ||
        routeCenter.description ||
        `Route Center ${routeCenter.id ?? ""}`
    );
}

/** Route id used by centers and most API filters (falls back to record id). */
export function getRouteLinkageId(route: any | null | undefined): number | null {
    if (!route) {
        return null;
    }

    const linkageId = route.route_id ?? route.id;
    return linkageId != null && Number.isFinite(Number(linkageId))
        ? Number(linkageId)
        : null;
}

/** Value stored in route dropdowns — aligns with center.route_id from the API. */
export function getRouteDropdownValue(route: any): number {
    return getRouteLinkageId(route) ?? Number(route.id);
}

/** All ids that can identify the same route record in mixed API shapes. */
export function getRouteMatchIds(
    routeId: number | null | undefined,
    route?: any | null
): number[] {
    const ids = new Set<number>();

    if (routeId != null && Number.isFinite(Number(routeId))) {
        ids.add(Number(routeId));
    }

    if (route?.id != null && Number.isFinite(Number(route.id))) {
        ids.add(Number(route.id));
    }

    if (route?.route_id != null && Number.isFinite(Number(route.route_id))) {
        ids.add(Number(route.route_id));
    }

    return Array.from(ids);
}

export function resolveRouteCenterRouteId(center: any): number | null {
    const routeId =
        center?.route_id ?? center?.route?.id ?? center?.routeId ?? center?.route?.route_id;
    if (routeId == null || !Number.isFinite(Number(routeId))) {
        return null;
    }
    return Number(routeId);
}

export function findRouteById(
    routes: any[] | undefined,
    routeId: number | null | undefined
): any | null {
    if (routeId == null || !Array.isArray(routes)) {
        return null;
    }

    const numeric = Number(routeId);
    return (
        routes.find(
            (item) =>
                Number(item?.id) === numeric || Number(item?.route_id) === numeric
        ) ?? null
    );
}

/** Keep only centers that belong to the selected route. */
export function filterRouteCentersForRoute(
    centers: any[] | null | undefined,
    routeId: number | null | undefined,
    route?: any | null
): any[] {
    if (!Array.isArray(centers) || routeId == null) {
        return [];
    }

    const matchIds = new Set(getRouteMatchIds(routeId, route));
    if (matchIds.size === 0) {
        return [];
    }

    return centers.filter((center) => {
        const centerRouteId = resolveRouteCenterRouteId(center);
        if (centerRouteId == null) {
            return true;
        }
        return matchIds.has(centerRouteId);
    });
}

export function toRouteDropdownItems(routes: any[]) {
    return sortDropdownItemsByLabel(
        (routes || []).map((route) => ({
            label: getRouteDisplayName(route),
            value: getRouteDropdownValue(route),
        }))
    );
}

export const ROUTE_FILTER_ALL = "all";

/** Route filter dropdown with an "All" option (no route_id filter). */
export function toRouteFilterDropdownItems(routes: any[]) {
    return [{ label: "All", value: ROUTE_FILTER_ALL }, ...toRouteDropdownItems(routes)];
}

export function toRouteCenterDropdownItems(centers: any[]) {
    return sortDropdownItemsByLabel(
        (centers || []).map((center) => ({
            label: getRouteCenterDisplayName(center),
            value: center.id,
        }))
    );
}

/** When a transporter is chosen, pick their default route if it exists in the list. */
export function autoSelectRouteForTransporter(
    selectedTransporter: any,
    routes: any[],
    setRouteValue: (value: number) => void
): number | null {
    const routeId =
        selectedTransporter?.route_id ?? selectedTransporter?.default_route_id;
    if (routeId == null || !routes?.length) {
        return null;
    }

    const matchingRoute = findRouteById(routes, routeId);
    if (matchingRoute) {
        const dropdownValue = getRouteDropdownValue(matchingRoute);
        setRouteValue(dropdownValue);
        return dropdownValue;
    }

    return null;
}
