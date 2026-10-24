import React, { useState, useRef } from "react";
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    StyleSheet,
    ScrollView,
    Platform,
    KeyboardAvoidingView,
} from "react-native";
import Icon from "react-native-vector-icons/MaterialIcons";
import DateTimePicker, { Event } from "@react-native-community/datetimepicker";
import DropDownPicker from "react-native-dropdown-picker";
import { getDropdownPickerModalProps } from "../../styles";
import { renderDropdownItem } from "../../assets/styles/all";
import { useFocusEffect } from "@react-navigation/native";
import type { MemberPersonalInfo } from "../../types/memberRegistration";
import { sanitizePersonalForMemberType } from "../../types/memberRegistration";
import {
    isIndividualMemberType,
    getMemberPrimaryNameLabel,
    getMemberPrimaryNamePlaceholder,
    getPersonalInfoStepTitle,
} from "../../utils/memberType";
import { showRegistrationErrorAlert } from "../../utils/registrationAlert";
import { colors, radii } from "../../theme/designTokens";

interface PersonalInfoFormProps {
    memberTypeName: string;
    memberTypeId: string;
    onNext: (data: MemberPersonalInfo) => void;
    onPrevious: () => void;
    initialData?: Partial<MemberPersonalInfo>;
}

const TITLE_OPTIONS = [
    { label: "Mr", value: "mr" },
    { label: "Mrs", value: "mrs" },
    { label: "Ms", value: "ms" },
    { label: "Dr", value: "dr" },
    { label: "Prof", value: "prof" },
];

const MARITAL_OPTIONS = [
    { label: "Single", value: "SINGLE" },
    { label: "Married", value: "MARRIED" },
    { label: "Divorced", value: "DIVORCED" },
];

const PersonalInfoForm: React.FC<PersonalInfoFormProps> = ({
    memberTypeName,
    memberTypeId,
    onNext,
    onPrevious,
    initialData,
}) => {
    const firstNameInputRef = useRef<TextInput>(null);
    const isIndividual = isIndividualMemberType(memberTypeName);

    const [titleOpen, setTitleOpen] = useState(false);
    const [titleValue, setTitleValue] = useState<string | null>(initialData?.title || null);
    const [titleItems, setTitleItems] = useState(TITLE_OPTIONS);

    const [maritalOpen, setMaritalOpen] = useState(false);
    const [maritalValue, setMaritalValue] = useState<string | null>(
        initialData?.marital_status || null
    );
    const [maritalItems, setMaritalItems] = useState(MARITAL_OPTIONS);

    const [form, setForm] = useState<MemberPersonalInfo>({
        member_type_id: memberTypeId,
        member_type_name: memberTypeName,
        first_name: initialData?.first_name || "",
        last_name: initialData?.last_name || "",
        other_names: initialData?.other_names || "",
        id_no: initialData?.id_no || "",
        gender: initialData?.gender || "",
        marital_status: initialData?.marital_status || "",
        date_of_birth: initialData?.date_of_birth || "",
        primary_phone: initialData?.primary_phone || "",
        secondary_phone: initialData?.secondary_phone || "",
        birth_city: initialData?.birth_city || "",
        id_date_of_issue: initialData?.id_date_of_issue || "",
        tax_number: initialData?.tax_number || "",
        email: initialData?.email || "",
        title: initialData?.title || "",
    });

    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showIdDateOfIssuePicker, setShowIdDateOfIssuePicker] = useState(false);

    const handleChange = (field: keyof MemberPersonalInfo, value: string) => {
        setForm((prev) => ({ ...prev, [field]: value }));
    };

    useFocusEffect(
        React.useCallback(() => {
            const timer = setTimeout(() => firstNameInputRef.current?.focus(), 300);
            return () => clearTimeout(timer);
        }, [])
    );

    const isAtLeast18YearsOld = (dateOfBirth: string): boolean => {
        const today = new Date();
        const birthDate = new Date(dateOfBirth);
        let age = today.getFullYear() - birthDate.getFullYear();
        const monthDiff = today.getMonth() - birthDate.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
            age--;
        }
        return age >= 18;
    };

    const handleNext = () => {
        // First name, last name and gender are required for every member type (the API needs them).
        const nameValid = Boolean(form.first_name.trim() && form.last_name.trim() && form.gender);

        const sharedRequired = isIndividual
            ? nameValid && form.date_of_birth && form.birth_city
            : nameValid;

        const maritalStatus = maritalValue || form.marital_status;
        const individualRequired = !isIndividual || Boolean(maritalStatus);

        if (!sharedRequired || !individualRequired) {
            showRegistrationErrorAlert("Missing Fields", "Please fill in all required fields.");
            return;
        }

        if (isIndividual && !isAtLeast18YearsOld(form.date_of_birth)) {
            showRegistrationErrorAlert(
                "Age Requirement",
                "You must be at least 18 years old to register as a member."
            );
            return;
        }

        onNext(
            sanitizePersonalForMemberType(
                {
                    ...form,
                    member_type_id: memberTypeId,
                    member_type_name: memberTypeName,
                    title: isIndividual ? titleValue || form.title : "",
                    last_name: form.last_name,
                    other_names: isIndividual ? form.other_names : "",
                    date_of_birth: isIndividual ? form.date_of_birth : "",
                    birth_city: form.birth_city,
                    id_no: isIndividual ? form.id_no : "",
                    id_date_of_issue: isIndividual ? form.id_date_of_issue : "",
                    gender: form.gender,
                    marital_status: isIndividual ? maritalStatus : "",
                },
                memberTypeName
            )
        );
    };

    const onDateChange = (event: Event, selectedDate?: Date) => {
        setShowDatePicker(Platform.OS === "ios");
        if (selectedDate) {
            handleChange("date_of_birth", selectedDate.toISOString().split("T")[0]);
        }
    };

    const onIdDateOfIssueChange = (event: Event, selectedDate?: Date) => {
        setShowIdDateOfIssuePicker(Platform.OS === "ios");
        if (selectedDate) {
            handleChange("id_date_of_issue", selectedDate.toISOString().split("T")[0]);
        }
    };

    const renderGenderCard = (value: "MALE" | "FEMALE", label: string) => {
        const selected = form.gender.toUpperCase() === value;
        const accent = value === "MALE" ? colors.primary : colors.femaleAccent;

        return (
            <TouchableOpacity
                key={value}
                style={[styles.genderCard, selected && { borderColor: colors.primary }]}
                onPress={() => handleChange("gender", value)}
                activeOpacity={0.85}
            >
                <View
                    style={[
                        styles.genderRadio,
                        selected && styles.genderRadioSelected,
                    ]}
                >
                    {selected ? <View style={styles.genderRadioInner} /> : null}
                </View>
                <Icon name="person" size={22} color={selected ? colors.primary : accent} />
                <Text style={[styles.genderLabel, selected && { color: colors.primary }]}>
                    {label}
                </Text>
            </TouchableOpacity>
        );
    };

    const Required = () => <Text style={styles.required}> *</Text>;

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "padding"}>
            <ScrollView
                nestedScrollEnabled
                contentContainerStyle={styles.container}
                keyboardShouldPersistTaps="handled"
                onScrollBeginDrag={() => {
                    if (titleOpen) setTitleOpen(false);
                    if (maritalOpen) setMaritalOpen(false);
                }}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.sectionHeader}>
                    <View style={styles.sectionAccent} />
                    <Icon name="person-outline" size={20} color={colors.primary} />
                    <Text style={styles.sectionTitle}>{getPersonalInfoStepTitle(memberTypeName)}</Text>
                </View>
                <Text style={styles.typeBadge}>{memberTypeName}</Text>

                {isIndividual && (
                    <View style={[styles.fieldBlock, styles.dropdownCol]}>
                        <Text style={styles.label}>Title</Text>
                        <DropDownPicker
                            {...getDropdownPickerModalProps("Select title")}
                            open={titleOpen}
                            value={titleValue}
                            items={titleItems}
                            setOpen={(open) => {
                                setTitleOpen(open);
                                if (open) setMaritalOpen(false);
                            }}
                            setValue={setTitleValue}
                            setItems={setTitleItems}
                            placeholder="Select title"
                            searchable
                            searchPlaceholder="Search title..."
                            renderListItem={renderDropdownItem}
                            style={styles.dropdown}
                            dropDownContainerStyle={[styles.dropdown, styles.dropdownList]}
                            placeholderStyle={styles.placeholder}
                            zIndex={7000}
                            zIndexInverse={2000}
                        />
                    </View>
                )}

                    <View style={styles.nameRow}>
                        <View style={styles.nameCol}>
                            <Text style={styles.label}>
                                First Name
                                <Required />
                            </Text>
                            <TextInput
                                ref={firstNameInputRef}
                                style={styles.input}
                                value={form.first_name}
                                onChangeText={(v) => handleChange("first_name", v)}
                                placeholder="Enter first name"
                                placeholderTextColor={colors.textMuted}
                            />
                        </View>
                        <View style={styles.nameCol}>
                            <Text style={styles.label}>
                                Last Name
                                <Required />
                            </Text>
                            <TextInput
                                style={styles.input}
                                value={form.last_name}
                                onChangeText={(v) => handleChange("last_name", v)}
                                placeholder="Enter last name"
                                placeholderTextColor={colors.textMuted}
                            />
                        </View>
                    </View>

                {isIndividual && (
                    <View style={styles.fieldBlock}>
                        <Text style={styles.label}>Other Names</Text>
                        <TextInput
                            style={styles.input}
                            value={form.other_names}
                            onChangeText={(v) => handleChange("other_names", v)}
                            placeholder="Enter other names"
                            placeholderTextColor={colors.textMuted}
                        />
                    </View>
                )}

                {isIndividual && (
                    <View style={styles.fieldBlock}>
                        <Text style={styles.label}>ID No. (Optional)</Text>
                        <TextInput
                            style={styles.input}
                            value={form.id_no}
                            onChangeText={(v) => handleChange("id_no", v)}
                            placeholder="Enter ID number"
                            placeholderTextColor={colors.textMuted}
                            keyboardType="default"
                        />
                    </View>
                )}

                <Text style={[styles.label, { marginTop: 4 }]}>
                    Gender
                    <Required />
                </Text>
                <View style={styles.genderRow}>
                    {renderGenderCard("MALE", "Male")}
                    {renderGenderCard("FEMALE", "Female")}
                </View>

                {isIndividual && (
                    <>

                        <View style={[styles.fieldBlock, styles.dropdownCol, { zIndex: 6000 }]}>
                            <Text style={styles.label}>
                                Marital Status
                                <Required />
                            </Text>
                            <DropDownPicker
                                {...getDropdownPickerModalProps("Select marital status")}
                                open={maritalOpen}
                                value={maritalValue}
                                items={maritalItems}
                                setOpen={(open) => {
                                    setMaritalOpen(open);
                                    if (open) setTitleOpen(false);
                                }}
                                setValue={setMaritalValue}
                                setItems={setMaritalItems}
                                placeholder="Select marital status"
                                renderListItem={renderDropdownItem}
                                style={styles.dropdown}
                                dropDownContainerStyle={[styles.dropdown, styles.dropdownList]}
                                placeholderStyle={styles.placeholder}
                                zIndex={6000}
                                zIndexInverse={3000}
                            />
                        </View>
                    </>
                )}

                {isIndividual && (
                    <View style={styles.fieldBlock}>
                        <Text style={styles.label}>
                            Date of Birth
                            <Required />
                        </Text>
                        <TouchableOpacity style={styles.inputWithIcon} onPress={() => setShowDatePicker(true)}>
                            <Icon name="cake" size={18} color={colors.textMuted} style={styles.leadingIcon} />
                            <Text style={{ flex: 1, color: form.date_of_birth ? colors.textPrimary : colors.textMuted }}>
                                {form.date_of_birth || "Select date"}
                            </Text>
                            <Icon name="calendar-today" size={18} color={colors.primary} />
                        </TouchableOpacity>
                        {showDatePicker && (
                            <DateTimePicker
                                value={form.date_of_birth ? new Date(form.date_of_birth) : new Date()}
                                mode="date"
                                display="spinner"
                                onChange={onDateChange}
                            />
                        )}
                    </View>
                )}

                {isIndividual && (
                    <View style={styles.fieldBlock}>
                        <Text style={styles.label}>ID Date of Issue (Optional)</Text>
                        <TouchableOpacity
                            style={styles.inputWithIcon}
                            onPress={() => setShowIdDateOfIssuePicker(true)}
                        >
                            <Icon name="badge" size={18} color={colors.textMuted} style={styles.leadingIcon} />
                            <Text style={{ flex: 1, color: form.id_date_of_issue ? colors.textPrimary : colors.textMuted }}>
                                {form.id_date_of_issue || "Select ID issue date"}
                            </Text>
                            <Icon name="calendar-today" size={18} color={colors.primary} />
                        </TouchableOpacity>
                        {showIdDateOfIssuePicker && (
                            <DateTimePicker
                                value={form.id_date_of_issue ? new Date(form.id_date_of_issue) : new Date()}
                                mode="date"
                                display="spinner"
                                onChange={onIdDateOfIssueChange}
                            />
                        )}
                    </View>
                )}

                <View style={styles.fieldBlock}>
                    <Text style={styles.label}>
                        {isIndividual ? "Birth City" : "City / Location"}
                        {isIndividual ? <Required /> : null}
                    </Text>
                    <TextInput
                        style={styles.input}
                        value={form.birth_city}
                        onChangeText={(v) => handleChange("birth_city", v)}
                        placeholder="Enter city"
                        placeholderTextColor={colors.textMuted}
                    />
                </View>

                <View style={styles.fieldBlock}>
                    <Text style={styles.label}>Tax Number (KRA PIN)</Text>
                    <TextInput
                        style={styles.input}
                        value={form.tax_number}
                        onChangeText={(v) => handleChange("tax_number", v)}
                        placeholder="Enter tax number"
                        placeholderTextColor={colors.textMuted}
                    />
                </View>

                <View style={styles.navRow}>
                    <TouchableOpacity style={styles.navButtonOutline} onPress={onPrevious}>
                        <Text style={[styles.navButtonText, { color: colors.primary }]}>← Previous</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.navButtonFilled} onPress={handleNext}>
                        <Text style={styles.navButtonText}>Next →</Text>
                    </TouchableOpacity>
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
};

const styles = StyleSheet.create({
    container: {
        paddingHorizontal: 20,
        paddingTop: 8,
        paddingBottom: 100,
    },
    sectionHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        marginBottom: 10,
    },
    sectionAccent: {
        width: 4,
        height: 20,
        borderRadius: 2,
        backgroundColor: colors.primary,
    },
    sectionTitle: {
        fontSize: 16,
        fontWeight: "700",
        color: colors.textPrimary,
    },
    typeBadge: {
        alignSelf: "flex-start",
        backgroundColor: colors.primaryLight,
        color: colors.primaryDark,
        paddingHorizontal: 12,
        paddingVertical: 5,
        borderRadius: radii.pill,
        fontSize: 12,
        fontWeight: "600",
        marginBottom: 18,
        overflow: "hidden",
    },
    fieldBlock: {
        marginBottom: 4,
    },
    dropdownCol: {
        zIndex: 7000,
        elevation: 7,
        marginBottom: 12,
    },
    label: {
        fontSize: 13,
        color: colors.textSecondary,
        marginBottom: 6,
        fontWeight: "500",
    },
    required: {
        color: colors.danger,
    },
    input: {
        backgroundColor: colors.cardBg,
        borderRadius: radii.md,
        borderWidth: 1,
        borderColor: colors.border,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 14,
        color: colors.textPrimary,
        marginBottom: 14,
    },
    inputWithIcon: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: colors.cardBg,
        borderRadius: radii.md,
        borderWidth: 1,
        borderColor: colors.border,
        paddingHorizontal: 12,
        paddingVertical: 12,
        marginBottom: 14,
    },
    leadingIcon: {
        marginRight: 8,
    },
    dropdown: {
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radii.md,
        backgroundColor: colors.cardBg,
        minHeight: 48,
    },
    dropdownList: {
        maxHeight: 280,
    },
    placeholder: {
        color: colors.textMuted,
    },
    nameRow: {
        flexDirection: "row",
        gap: 12,
        marginBottom: 2,
    },
    nameCol: {
        flex: 1,
    },
    genderRow: {
        flexDirection: "row",
        gap: 12,
        marginBottom: 16,
    },
    genderCard: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        borderWidth: 1.5,
        borderColor: colors.border,
        borderRadius: radii.lg,
        paddingVertical: 14,
        paddingHorizontal: 12,
        backgroundColor: colors.cardBg,
    },
    genderRadio: {
        width: 18,
        height: 18,
        borderRadius: 9,
        borderWidth: 2,
        borderColor: colors.border,
        alignItems: "center",
        justifyContent: "center",
    },
    genderRadioSelected: {
        borderColor: colors.primary,
    },
    genderRadioInner: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: colors.primary,
    },
    genderLabel: {
        fontSize: 14,
        fontWeight: "600",
        color: colors.textPrimary,
    },
    navRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        width: "100%",
        marginTop: 8,
        gap: 10,
    },
    navButtonOutline: {
        flex: 1,
        borderWidth: 1.5,
        borderColor: colors.primary,
        paddingVertical: 13,
        borderRadius: radii.pill,
        alignItems: "center",
    },
    navButtonFilled: {
        flex: 1,
        backgroundColor: colors.primary,
        paddingVertical: 13,
        borderRadius: radii.pill,
        alignItems: "center",
    },
    navButtonText: {
        color: colors.textOnPrimary,
        fontSize: 14,
        fontWeight: "600",
    },
});

export default PersonalInfoForm;
