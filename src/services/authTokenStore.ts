/**
 * In-memory auth token shared by AuthContext and API helpers.
 * Survives brief AsyncStorage races during login and is cleared on logout.
 */
let memoryAuthToken: string | null = null;

export function setMemoryAuthToken(token: string | null | undefined): void {
    if (typeof token === "string" && token.trim()) {
        memoryAuthToken = token.trim();
        return;
    }
    memoryAuthToken = null;
}

export function getMemoryAuthToken(): string | null {
    return memoryAuthToken;
}

export function clearMemoryAuthToken(): void {
    memoryAuthToken = null;
}

type SessionInvalidListener = (message: string) => void;
const sessionInvalidListeners = new Set<SessionInvalidListener>();

/** Lets AuthContext react when background work finds the session is rejected by the server. */
export function onAuthSessionInvalid(listener: SessionInvalidListener): () => void {
    sessionInvalidListeners.add(listener);
    return () => {
        sessionInvalidListeners.delete(listener);
    };
}

export function notifyAuthSessionInvalid(message: string): void {
    sessionInvalidListeners.forEach((listener) => listener(message));
}
