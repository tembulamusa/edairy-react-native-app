type RegistrationAlertType = "success" | "error" | "info";

type RegistrationAlertPayload = {
    title: string;
    message: string;
    type: RegistrationAlertType;
};

type RegistrationAlertListener = (payload: RegistrationAlertPayload) => void;

let registrationAlertListener: RegistrationAlertListener | null = null;

export function bindRegistrationAlertListener(listener: RegistrationAlertListener | null) {
    registrationAlertListener = listener;
}

export function showRegistrationErrorAlert(title: string, message: string) {
    registrationAlertListener?.({ title, message, type: "error" });
}

export function showRegistrationSuccessAlert(title: string, message: string) {
    registrationAlertListener?.({ title, message, type: "success" });
}

export function showRegistrationInfoAlert(title: string, message: string) {
    registrationAlertListener?.({ title, message, type: "info" });
}
