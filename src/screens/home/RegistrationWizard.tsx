import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { useNavigation } from "@react-navigation/native";
import Icon from "react-native-vector-icons/MaterialIcons";
import CustomAlert from "../../components/utils/customAlert";
import MemberTypeStep from "../../components/forms/MemberTypeStep";
import PersonalInfoForm from "../../components/forms/PersonalInfo";
import DBUInfoForm from "../../components/forms/DBUInfo";
import BankingInfoForm from "../../components/forms/BankingInfoForm";
import NextOfKin from "../../components/forms/NextOfKin";
import MemberPhotosForm from "../../components/forms/MemberPhotosForm";
import MemberPinStep from "../../components/forms/MemberPinStep";
import ConfirmationScreen from "./ConfirmationScreen";
import makeRequest from "../../components/utils/makeRequest";
import { buildMemberRegistrationFormData } from "../../utils/memberRegistrationPayload";
import {
    createEmptyNextOfKin,
    EMPTY_MEMBER_REGISTRATION,
    sanitizeNextOfKinsForMemberType,
    sanitizePersonalForMemberType,
    sanitizePhotosForMemberType,
    type MemberRegistrationData,
} from "../../types/memberRegistration";
import { isIndividualMemberType } from "../../utils/memberType";
import { serverErrorMessage } from "../../utils/serverError";
import {
    bindRegistrationAlertListener,
    showRegistrationErrorAlert,
} from "../../utils/registrationAlert";
import { colors, radii, shadows } from "../../theme/designTokens";

const STEP_LABELS = [
    "Type",
    "Personal",
    "Farm & Route",
    "Banking",
    "Contacts",
    "Photos",
    "PIN",
    "Review",
];

export default function RegistrationWizard() {
    const navigation = useNavigation();
    const [step, setStep] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [data, setData] = useState<MemberRegistrationData>(EMPTY_MEMBER_REGISTRATION);
    const [alertState, setAlertState] = useState({
        visible: false,
        title: "",
        message: "",
        type: "info" as "success" | "error" | "info",
        onConfirm: undefined as (() => void) | undefined,
    });

    useEffect(() => {
        bindRegistrationAlertListener((payload) => {
            setAlertState({
                visible: true,
                title: payload.title,
                message: payload.message,
                type: payload.type,
                onConfirm: undefined,
            });
        });

        return () => bindRegistrationAlertListener(null);
    }, []);

    const memberTypeName = data.member_type.member_type_name;
    const isIndividual = isIndividualMemberType(memberTypeName);

    const updateSection = <K extends keyof MemberRegistrationData>(
        section: K,
        sectionData: MemberRegistrationData[K]
    ) => {
        setData((prev) => ({ ...prev, [section]: sectionData }));
    };

    const registerMember = async () => {
        if (submitting) return;
        setSubmitting(true);
        try {
            const formData = buildMemberRegistrationFormData(data);
            const [status, response] = await makeRequest({
                url: "members",
                method: "POST",
                data: formData,
                isFormData: true,
                suppressNetworkAlert: true,
            });

            if (status === 200 || status === 201) {
                setAlertState({
                    visible: true,
                    title: "Success",
                    message: (response as any)?.warning
                        ? `Member registered successfully.\n\n${(response as any).warning}`
                        : "Member registered successfully.",
                    type: "success",
                    onConfirm: () => {
                        setData(EMPTY_MEMBER_REGISTRATION);
                        setStep(0);
                        navigation.goBack();
                    },
                });
            } else {
                // Show exactly why the server refused it (duplicate ID number, PIN rules, missing fields, …).
                showRegistrationErrorAlert(
                    "Registration Failed",
                    serverErrorMessage(status, response, "The member could not be registered.")
                );
            }
        } catch (error: any) {
            showRegistrationErrorAlert("Registration Failed", error?.message || "Failed to register member.");
        } finally {
            setSubmitting(false);
        }
    };

    const renderStep = () => {
        switch (step) {
            case 0:
                return (
                    <MemberTypeStep
                        initialData={data.member_type}
                        onNext={(member_type) => {
                            const nextIsIndividual = isIndividualMemberType(member_type.member_type_name);
                            updateSection("member_type", member_type);
                            updateSection(
                                "personal",
                                sanitizePersonalForMemberType(
                                    {
                                        ...data.personal,
                                        member_type_id: member_type.member_type_id,
                                        member_type_name: member_type.member_type_name,
                                        first_name: "",
                                        last_name: "",
                                    },
                                    member_type.member_type_name
                                )
                            );
                            updateSection(
                                "next_of_kins",
                                nextIsIndividual && data.next_of_kins.length === 0
                                    ? [createEmptyNextOfKin(true)]
                                    : sanitizeNextOfKinsForMemberType(
                                          data.next_of_kins,
                                          member_type.member_type_name
                                      )
                            );
                            updateSection(
                                "photos",
                                sanitizePhotosForMemberType(data.photos, member_type.member_type_name)
                            );
                            setStep(1);
                        }}
                    />
                );
            case 1:
                return (
                    <PersonalInfoForm
                        memberTypeId={data.member_type.member_type_id}
                        memberTypeName={data.member_type.member_type_name}
                        initialData={data.personal}
                        onPrevious={() => setStep(0)}
                        onNext={(personal) => {
                            updateSection("personal", personal);
                            setStep(2);
                        }}
                    />
                );
            case 2:
                return (
                    <DBUInfoForm
                        initialData={data.farm}
                        onPrevious={() => setStep(1)}
                        onNext={(farm) => {
                            updateSection("farm", farm);
                            setStep(3);
                        }}
                    />
                );
            case 3:
                return (
                    <BankingInfoForm
                        initialData={data.banking}
                        onPrevious={() => setStep(2)}
                        onNext={(banking) => {
                            updateSection("banking", banking);
                            setStep(4);
                        }}
                    />
                );
            case 4:
                return (
                    <NextOfKin
                        isIndividual={isIndividual}
                        initialContacts={{
                            primary_phone: data.personal.primary_phone,
                            secondary_phone: data.personal.secondary_phone,
                            email: data.personal.email,
                        }}
                        initialData={data.next_of_kins}
                        onPrevious={() => setStep(3)}
                        onNext={(contactsStep) => {
                            updateSection("personal", {
                                ...data.personal,
                                primary_phone: contactsStep.primary_phone,
                                secondary_phone: contactsStep.secondary_phone,
                                email: contactsStep.email,
                            });
                            updateSection("next_of_kins", contactsStep.next_of_kins);
                            setStep(5);
                        }}
                    />
                );
            case 5:
                return (
                    <MemberPhotosForm
                        isIndividual={isIndividual}
                        initialData={data.photos}
                        onPrevious={() => setStep(4)}
                        onNext={(photos) => {
                            updateSection("photos", photos);
                            setStep(6);
                        }}
                    />
                );
            case 6:
                return (
                    <MemberPinStep
                        initialPin={data.login_pin}
                        primaryPhone={data.personal.primary_phone}
                        idNo={data.personal.id_no}
                        onPrevious={() => setStep(5)}
                        onNext={(pin) => {
                            updateSection("login_pin", pin);
                            setStep(7);
                        }}
                    />
                );
            case 7:
                return (
                    <ConfirmationScreen
                        data={data}
                        onEditMemberType={() => setStep(0)}
                        onEditPersonal={() => setStep(1)}
                        onEditFarm={() => setStep(2)}
                        onEditBanking={() => setStep(3)}
                        onEditNextOfKin={() => setStep(4)}
                        onEditPhotos={() => setStep(5)}
                        onEditPin={() => setStep(6)}
                        onFinish={registerMember}
                    />
                );
            default:
                return null;
        }
    };

    return (
        <View style={styles.container}>
            <CustomAlert
                visible={alertState.visible}
                title={alertState.title}
                message={alertState.message}
                type={alertState.type}
                confirmText="OK"
                onClose={() => {
                    const confirmAction = alertState.onConfirm;
                    setAlertState((prev) => ({
                        ...prev,
                        visible: false,
                        onConfirm: undefined,
                    }));
                    confirmAction?.();
                }}
            />
            <View style={styles.panel}>
                <View style={styles.progressRow}>
                    {STEP_LABELS.map((label, index) => {
                        const isComplete = index < step;
                        const isCurrent = index === step;
                        return (
                            <View
                                key={label}
                                style={[
                                    styles.progressDot,
                                    isComplete && styles.progressDotComplete,
                                    isCurrent && styles.progressDotCurrent,
                                ]}
                            />
                        );
                    })}
                </View>

                <View style={styles.titleRow}>
                    <View style={styles.titleIcon}>
                        <Icon name="groups" size={22} color={colors.textOnPrimary} />
                    </View>
                    <View style={styles.titleTextBlock}>
                        <Text style={styles.pageTitle}>Member Registration</Text>
                        <Text style={styles.stepMeta}>
                            Step {step + 1} of {STEP_LABELS.length}
                        </Text>
                    </View>
                </View>

                <View style={styles.stepBody}>{renderStep()}</View>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.pageBg,
    },
    panel: {
        flex: 1,
        backgroundColor: colors.cardBg,
        borderTopLeftRadius: radii.xxl,
        borderTopRightRadius: radii.xxl,
        marginTop: -16,
        paddingTop: 16,
        ...shadows.card,
    },
    progressRow: {
        flexDirection: "row",
        justifyContent: "center",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 20,
        marginBottom: 14,
    },
    progressDot: {
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: colors.border,
    },
    progressDotComplete: {
        backgroundColor: colors.primary,
    },
    progressDotCurrent: {
        backgroundColor: "transparent",
        borderWidth: 2,
        borderColor: colors.primary,
    },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 20,
        marginBottom: 8,
        gap: 12,
    },
    titleIcon: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
    },
    titleTextBlock: {
        flex: 1,
    },
    pageTitle: {
        fontSize: 20,
        fontWeight: "700",
        color: colors.textPrimary,
    },
    stepMeta: {
        fontSize: 13,
        color: colors.textSecondary,
        marginTop: 2,
    },
    stepBody: {
        flex: 1,
    },
});
