import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
    View,
    Text,
    TouchableOpacity,
    TextInput,
    StyleSheet,
    SafeAreaView,
    Alert,
    ActivityIndicator,
    Modal,
    ScrollView,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
// @ts-ignore
import Icon from 'react-native-vector-icons/MaterialIcons';
import DropDownPicker from 'react-native-dropdown-picker';
import fetchCommonData from '../../components/utils/fetchCommonData';
import useBluetoothService from '../../hooks/useBluetoothService';
import BluetoothConnectionModal from '../../components/modals/BluetoothConnectionModal';
import CustomerMilkDeliveryModal from '../../components/modals/CustomerMilkDeliveryModal';
import SuccessModal from '../../components/modals/SuccessModal';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useCan from '../../hooks/useCan';
import {
    CUSTOMER_FILTER_ALL,
    toCustomerFilterDropdownItems,
    getCustomerRecordName,
    type CustomerFilterValue,
} from '../../utils/referenceDataFetch';
import { getMilkDeliveryPaymentStatusMeta, sumMilkDeliveryAmounts } from '../../utils/milkDeliveryPaymentStatus';
import { getMilkDeliveryNoteNumber } from '../../utils/milkDeliveryDisplay';
import { buildReceiptCompanyHeaderBlock } from '../../utils/receiptHeader';
import { getDairyName, DEFAULT_DAIRY_NAME } from '../../utils/userPreferences';
import { getDropdownPickerModalProps } from '../../styles';
import { resolveDropDownPickerValue } from '../../utils/dropdownItems';
import {
    loadMilkDeliveryReferenceDataFromSQLite,
    hasMilkDeliveryReferenceData,
    buildMilkDeliveriesListParams,
    fetchMilkDeliveriesList,
    refreshMilkDeliveryReferenceDataFromServer,
} from '../../services/milkDeliveryReferenceData';
import { CORE_DATA_SETTINGS_MESSAGE } from '../../services/coreData';
import { checkConnectivity } from '../../services/connectivity';
import { useSync } from '../../context/SyncContext';
import ReferenceDataMissingBanner from '../../components/ReferenceDataMissingBanner';

const PERM_MILK_DELIVERIES_CREATE = 'milk-deliveries.create';

function getStartOfCurrentMonth(): Date {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
}

const UserBalanceSummaryScreen = () => {
    const [fromDate, setFromDate] = useState(getStartOfCurrentMonth);
    const [toDate, setToDate] = useState(() => new Date());
    const [showFromPicker, setShowFromPicker] = useState(false);
    const [showToPicker, setShowToPicker] = useState(false);
    const [commonData, setCommonData] = useState<any>({});
    const [userSummary, setUserSummary] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [reportRefreshKey, setReportRefreshKey] = useState(0);
    const [deliveryModalVisible, setDeliveryModalVisible] = useState(false);
    const [deliverySuccessVisible, setDeliverySuccessVisible] = useState(false);
    const canCreateDelivery = useCan(PERM_MILK_DELIVERIES_CREATE);
    const { enableCollectionGateCheck, refreshCollectionGate } = useSync();
    const [memberTotals, setMemberTotals] = useState<any>([]);
    const [transactionType, setTransactionType] = useState<"all" | "delivery" | "deduction">("all");
    const [customerOpen, setCustomerOpen] = useState(false);
    const [customerValue, setCustomerValue] = useState<CustomerFilterValue>(CUSTOMER_FILTER_ALL);
    const [customerItems, setCustomerItems] = useState<any[]>([]);
    const [transactionDetailsModalVisible, setTransactionDetailsModalVisible] = useState(false);
    const [selectedTransactionDetails, setSelectedTransactionDetails] = useState<any>(null);
    const [loadingTransactionDetails, setLoadingTransactionDetails] = useState(false);
    const [printerModalVisible, setPrinterModalVisible] = useState(false);
    const [isPrinting, setIsPrinting] = useState(false);
    const [referenceDataMissing, setReferenceDataMissing] = useState(false);
    const [dairyName, setDairyName] = useState(DEFAULT_DAIRY_NAME);

    // Printer hook
    const printerBluetooth = useBluetoothService({ deviceType: "printer" });
    const {
        devices: printerDevices,
        connectToDevice: connectToPrinterDevice,
        scanForDevices: scanForPrinterDevices,
        connectedDevice: connectedPrinterDevice,
        isScanning: isScanningPrinter,
        isConnecting: isConnectingPrinter,
        disconnect: disconnectPrinter,
        printText: printTextToPrinter,
    } = printerBluetooth;

    const printerDevicesRef = useRef<any[]>(printerDevices || []);
    const isMountedRef = useRef(true);

    useEffect(() => {
        printerDevicesRef.current = printerDevices || [];
    }, [printerDevices]);

    useEffect(() => {
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const handleDeliverySaved = useCallback((savedDelivery?: any) => {
        setCustomerOpen(false);

        setTimeout(() => {
            if (!isMountedRef.current) {
                return;
            }

            setReportRefreshKey((key) => key + 1);
            setDeliverySuccessVisible(true);
        }, 500);
    }, []);

    const resolveCustomerForDelivery = useCallback(
        (deliveryData: any) => {
            if (deliveryData?.customer) {
                return deliveryData.customer;
            }

            const customerId = deliveryData?.customer_id;
            if (customerId == null) {
                return null;
            }

            return (
                (commonData?.customers || []).find(
                    (customer: any) => Number(customer?.id) === Number(customerId)
                ) || null
            );
        },
        [commonData?.customers]
    );


    const loadReferenceData = useCallback(async () => {
        try {
            let referenceData = await loadMilkDeliveryReferenceDataFromSQLite();

            // Offline copy empty → fetch customers / transporters / shifts straight from the API
            // (this also saves them for offline use).
            if (!hasMilkDeliveryReferenceData(referenceData)) {
                try {
                    referenceData = await refreshMilkDeliveryReferenceDataFromServer('UserBalance');
                } catch (fetchError) {
                    console.warn('[UserBalance] direct reference data fetch failed:', fetchError);
                }
            }

            if (!hasMilkDeliveryReferenceData(referenceData)) {
                setReferenceDataMissing(true);
                return;
            }

            setReferenceDataMissing(false);
            const allData = {
                customers: referenceData.customers,
                transporters: referenceData.transporters,
                shifts: referenceData.shifts,
            };
            setCommonData(allData);
            setCustomerItems(toCustomerFilterDropdownItems(referenceData.customers || []));
        } catch (error: any) {
            Alert.alert('Error', `Failed to load common data: ${error.message || error}`);
        }
    }, []);

    useEffect(() => {
        loadReferenceData();
        enableCollectionGateCheck();
        void refreshCollectionGate();
        void getDairyName().then(setDairyName);
    }, []);

    useFocusEffect(
        useCallback(() => {
            loadReferenceData();
        }, [loadReferenceData])
    );

    const onChangeFromDate = (event: any, selectedDate?: Date) => {
        setShowFromPicker(false);
        if (selectedDate && selectedDate <= new Date()) {
            setFromDate(selectedDate);
            if (selectedDate > toDate) {
                setToDate(selectedDate);
            }
        }
    };

    const onChangeToDate = (event: any, selectedDate?: Date) => {
        setShowToPicker(false);
        if (selectedDate && selectedDate <= new Date() && selectedDate >= fromDate) {
            setToDate(selectedDate);
        }
    };

    const periodTotals = useMemo(
        () => sumMilkDeliveryAmounts(userSummary),
        [userSummary]
    );

    useEffect(() => {
        let cancelled = false;

        const loadReport = async () => {
            try {
                if (!cancelled && isMountedRef.current) {
                    setUserSummary([]);
                    setLoading(true);
                }

                const online = await checkConnectivity();
                if (!online) {
                    if (!cancelled && isMountedRef.current) {
                        setUserSummary([]);
                        setMemberTotals([]);
                    }
                    return;
                }

                const params = buildMilkDeliveriesListParams(
                    fromDate,
                    toDate,
                    customerValue
                );

                const records = await fetchMilkDeliveriesList(params);

                if (cancelled || !isMountedRef.current) {
                    return;
                }

                setUserSummary(records);
                setMemberTotals(records);
            } catch (error) {
                console.error("Error loading user summary:", error);
                if (!cancelled && isMountedRef.current) {
                    Alert.alert("Error", "Failed to load delivery summary.");
                }
            } finally {
                if (!cancelled && isMountedRef.current) {
                    setLoading(false);
                }
            }
        };

        loadReport();

        return () => {
            cancelled = true;
        };
    }, [fromDate, toDate, customerValue, reportRefreshKey]);

    // Helper: Connect to saved printer or scan and connect to first InnerPrinter
    const connectToPrinterForPrinting = useCallback(async (): Promise<boolean> => {
        try {
            console.log('[PRINT] Checking for saved printer...');
            const lastPrinter = await AsyncStorage.getItem('last_device_printer');
            if (lastPrinter) {
                try {
                    const printerData = JSON.parse(lastPrinter);
                    const deviceId = printerData.id || printerData.address || printerData.address_or_id;
                    if (deviceId) {
                        console.log('[PRINT] Found saved printer:', printerData.name || deviceId);
                        const result = await connectToPrinterDevice(deviceId);
                        if (result) {
                            console.log('[PRINT] Connected to saved printer');
                            return true;
                        }
                    }
                } catch (parseErr) {
                    console.warn('[PRINT] Error with saved printer:', parseErr);
                }
            }

            console.log('[PRINT] Scanning for InnerPrinter devices...');
            await scanForPrinterDevices();
            await new Promise<void>(resolve => setTimeout(() => resolve(), 2000));

            const innerPrinters = printerDevices.filter(device => {
                const deviceName = (device.name || '').toLowerCase();
                return deviceName.includes('innerprinter') || deviceName.includes('inner');
            });

            if (innerPrinters.length > 0) {
                const firstInnerPrinter = innerPrinters[0];
                const deviceId = firstInnerPrinter.id || firstInnerPrinter.address;
                console.log('[PRINT] Found InnerPrinter:', firstInnerPrinter.name || deviceId);
                const result = await connectToPrinterDevice(deviceId);
                if (result) {
                    const printerInfo = {
                        id: firstInnerPrinter.id,
                        address: firstInnerPrinter.id,
                        name: firstInnerPrinter.name || 'InnerPrinter',
                        type: 'classic',
                        address_or_id: firstInnerPrinter.id,
                        saved_at: new Date().toISOString()
                    };
                    await AsyncStorage.setItem('last_device_printer', JSON.stringify(printerInfo));
                    console.log('[PRINT] Connected to InnerPrinter');
                    return true;
                }
            }
            return false;
        } catch (error) {
            console.error('[PRINT] Error connecting to printer:', error);
            return false;
        }
    }, [connectToPrinterDevice, scanForPrinterDevices, printerDevices]);

    // Helper: Print receipt using connected printer
    const printReceipt = useCallback(async (receiptText: string, deviceOverride?: any): Promise<boolean> => {
        console.log('[PRINTER] Printing receipt...');
        let printerDevice = deviceOverride || connectedPrinterDevice;

        if (!printerDevice) {
            console.error('[PRINT] No printer connected');
            Alert.alert("Printer Not Available", "No printer connected. Please connect a printer to print the receipt.");
            return false;
        }

        if (!printTextToPrinter) {
            console.error('[PRINT] Print function not available');
            Alert.alert("Printer Not Available", "Print function is not available. Please check printer connection.");
            return false;
        }

        try {
            await printTextToPrinter(receiptText);
            console.log('[PRINT] Receipt printed successfully');
            return true;
        } catch (error) {
            console.error('[PRINT] Print error:', error);
            Alert.alert("Print Error", "An error occurred while printing. Please check the printer and try again.");
            return false;
        }
    }, [connectedPrinterDevice, printTextToPrinter]);

    const handleTransactionClick = async (transactionItem: any) => {
        try {
            setLoadingTransactionDetails(true);
            setTransactionDetailsModalVisible(true);

            // Fetch detailed transaction data including shift details
            const transactionDetails = await fetchCommonData({
                cachable: false,
                name: "transaction_details",
                params: {
                    transaction_id: transactionItem.id,
                    ...(transactionItem?.customer_id != null
                        ? { customer_id: transactionItem.customer_id }
                        : {}),
                },
            });

            if (transactionDetails && !transactionDetails['error']) {
                setSelectedTransactionDetails({
                    ...transactionItem,
                    details: transactionDetails,
                });
            } else {
                // If API doesn't exist or fails, show basic info
                setSelectedTransactionDetails(transactionItem);
            }
        } catch (error) {
            console.error("Error loading transaction details:", error);
            // Show basic info even if detailed fetch fails
            setSelectedTransactionDetails(transactionItem);
        } finally {
            setLoadingTransactionDetails(false);
        }
    };

    const formatTransactionReceipt = (deliveryData: any) => {
        const customer = resolveCustomerForDelivery(deliveryData);
        const deliveryDate = deliveryData?.created_at || deliveryData?.transaction_date
            ? new Date(deliveryData.created_at || deliveryData.transaction_date).toLocaleDateString()
            : 'N/A';
        const shiftName = deliveryData?.shift?.name || deliveryData?.shift_name || 'N/A';
        const quantity = parseFloat(deliveryData?.quantity || deliveryData?.kgs || deliveryData?.total_quantity || 0);
        const cans = deliveryData?.details?.cans || deliveryData?.cans || [];
        const transporter = deliveryData?.transporter || deliveryData?.details?.transporter;
        const route = deliveryData?.route || deliveryData?.details?.route;
        const center = deliveryData?.center || deliveryData?.details?.center;

        let receipt = "";
        receipt += buildReceiptCompanyHeaderBlock(dairyName);
        receipt += "      MILK DELIVERY RECEIPT\n";
        receipt += "================================\n";
        const now = new Date();
        const dateStr = now.toISOString().split("T")[0];
        const timeStr = now.toTimeString().split(" ")[0];
        receipt += `Date: ${dateStr} ${timeStr}\n`;
        receipt += `Customer: ${customer ? getCustomerRecordName(customer) : 'N/A'}\n`;
        const deliveryNote = getMilkDeliveryNoteNumber(deliveryData);
        if (deliveryNote) {
            receipt += `Delivery Note: ${deliveryNote}\n`;
        }
        receipt += `Transporter: ${transporter?.full_names || transporter?.name || 'N/A'}\n`;
        receipt += `Shift: ${shiftName}\n`;
        receipt += `Route: ${route?.route_name || route?.name || 'N/A'}\n`;
        receipt += `Center: ${center?.center || center?.name || 'N/A'}\n`;
        receipt += "--------------------------------\n";
        receipt += `Total Cans: ${cans.length || 0}\n`;
        receipt += `Total Quantity: ${quantity.toFixed(2)} KG\n`;
        receipt += "--------------------------------\n";
        receipt += "Cans Details:\n";

        (cans || []).forEach((can: any, index: number) => {
            const canLabel = can.can_label || can.can_id || `Can ${can.can_number || index + 1}`;
            const netWeight = parseFloat(can.net || can.net_weight || can.quantity || 0);
            receipt += `${index + 1}. ${canLabel} - Net: ${netWeight.toFixed(2)} KG\n`;
        });

        receipt += "--------------------------------\n";
        receipt += `TOTAL NET WEIGHT: ${quantity.toFixed(2)} KG\n`;
        receipt += "================================\n";
        receipt += "Thank you for your delivery!\n";
        receipt += "================================\n";
        receipt += "Powered by eDairy.africa\n";
        receipt += "\n\n";

        return receipt;
    };

    const handlePrintTransactionDetails = async () => {
        if (!selectedTransactionDetails) return;

        const receiptText = formatTransactionReceipt(selectedTransactionDetails);
        setIsPrinting(true);

        try {
            let connectedPrinter: any = null;

            if (connectedPrinterDevice) {
                try {
                    let isStillConnected = false;
                    if (connectedPrinterDevice.type === 'ble' && connectedPrinterDevice.bleDevice) {
                        isStillConnected = (connectedPrinterDevice.bleDevice as any).isConnected === true;
                    } else if (connectedPrinterDevice.type === 'classic' && connectedPrinterDevice.classicDevice) {
                        isStillConnected = await connectedPrinterDevice.classicDevice.isConnected();
                    }
                    if (isStillConnected) {
                        connectedPrinter = connectedPrinterDevice;
                    }
                } catch (checkErr) {
                    console.warn('[PRINT] Error checking existing connection:', checkErr);
                }
            }

            if (!connectedPrinter) {
                try {
                    const connected = await connectToPrinterForPrinting();
                    if (connected) {
                        await new Promise<void>(resolve => setTimeout(() => resolve(), 500));
                        if (connectedPrinterDevice) {
                            connectedPrinter = connectedPrinterDevice;
                        }
                    }
                } catch (connectErr) {
                    console.error('[PRINT] Error connecting:', connectErr);
                }
            }

            if (!connectedPrinter) {
                setIsPrinting(false);
                setPrinterModalVisible(true);
                await AsyncStorage.setItem('pending_receipt', receiptText);
                return;
            }

            await new Promise<void>(resolve => setTimeout(() => resolve(), 1000));

            const printSuccess = await printReceipt(receiptText, connectedPrinter);
            if (printSuccess) {
                Alert.alert("Success", "Delivery receipt printed successfully!");
                setTransactionDetailsModalVisible(false);
            }
        } catch (error) {
            console.error("[PRINT] Error:", error);
            Alert.alert("Error", "Failed to print. Please try again.");
        } finally {
            setIsPrinting(false);
        }
    };

    const handleGenerate = () => {
        const filters = {
            from: fromDate.toDateString(),
            to: toDate.toDateString(),
            customer: customerValue,
            transactionType,
        };
        console.log('Generate Report with filters:', filters);
        Alert.alert('Success', 'Report Generated!');
    };

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView 
                style={styles.scrollView}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={true}
            >
                <View style={styles.headerRow}>
                    <Text style={styles.title}>Customer Milk Delivery</Text>
                    {canCreateDelivery && (
                        <TouchableOpacity
                            style={styles.newDeliveryButton}
                            onPress={() => setDeliveryModalVisible(true)}
                        >
                            <Icon name="add-circle-outline" size={22} color="#fff" />
                            <Text style={styles.newDeliveryText}>New Delivery</Text>
                        </TouchableOpacity>
                    )}
                </View>

                <ReferenceDataMissingBanner
                    visible={referenceDataMissing}
                    message={CORE_DATA_SETTINGS_MESSAGE}
                />

                <View style={styles.filtersContainer}>
                    <View style={styles.row}>
                        <View style={styles.col}>
                            <Text style={styles.label}>From</Text>
                            <View style={styles.inputWithIcon}>
                                <TextInput
                                    style={styles.input}
                                    placeholder="Select From Date"
                                    value={fromDate.toDateString()}
                                    editable={false}
                                />
                                <TouchableOpacity
                                    style={styles.iconInside}
                                    onPress={() => setShowFromPicker(true)}
                                >
                                    <Icon name="calendar-today" size={20} color="#666" />
                                </TouchableOpacity>
                            </View>
                            {showFromPicker && (
                                <DateTimePicker
                                    value={fromDate}
                                    mode="date"
                                    maximumDate={new Date()}
                                    display="default"
                                    onChange={onChangeFromDate}
                                />
                            )}
                        </View>

                        <View style={styles.col}>
                            <Text style={styles.label}>To</Text>
                            <View style={styles.inputWithIcon}>
                                <TextInput
                                    style={styles.input}
                                    placeholder="Select To Date"
                                    value={toDate.toDateString()}
                                    editable={false}
                                />
                                <TouchableOpacity
                                    style={styles.iconInside}
                                    onPress={() => setShowToPicker(true)}
                                >
                                    <Icon name="calendar-today" size={20} color="#666" />
                                </TouchableOpacity>
                            </View>
                            {showToPicker && (
                                <DateTimePicker
                                    value={toDate}
                                    mode="date"
                                    minimumDate={fromDate}
                                    maximumDate={new Date()}
                                    display="default"
                                    onChange={onChangeToDate}
                                />
                            )}
                        </View>
                    </View>

                    <View
                        style={[
                            styles.col,
                            {
                                marginHorizontal: 0,
                                marginBottom: 0,
                                zIndex: deliveryModalVisible ? 1 : 2000,
                            },
                        ]}
                    >
                        <Text style={styles.label}>Customer</Text>
                        <DropDownPicker
                            {...getDropdownPickerModalProps("Select customer")}
                            open={customerOpen}
                            value={customerValue}
                            items={customerItems}
                            setOpen={setCustomerOpen}
                            setValue={(callback) => {
                                const next = resolveDropDownPickerValue(callback, customerValue);
                                setCustomerValue(next as CustomerFilterValue);
                            }}
                            setItems={setCustomerItems}
                            searchable
                            searchPlaceholder="Search customer..."
                            placeholder="All"
                            style={styles.dropdown}
                            dropDownContainerStyle={styles.dropdownBox}
                            zIndex={deliveryModalVisible ? 1 : 2000}
                            zIndexInverse={deliveryModalVisible ? 1 : 2500}
                        />
                    </View>
                </View>

                {/* Milk Deliveries List */}
                <View style={styles.summarySection}>
                    <Text style={styles.sectionTitle}>Milk Deliveries</Text>
                    {loading ? (
                        <ActivityIndicator size="large" color="#1b7f74" style={{ marginTop: 20 }} />
                    ) : (
                        <>
                            {userSummary.length === 0 ? (
                                <Text style={styles.noDataText}>
                                    No deliveries found for the selected filters
                                </Text>
                            ) : (
                                userSummary.map((item, idx) => {
                                const deliveryDate = item?.created_at || item?.transaction_date
                                    ? new Date(item.created_at || item.transaction_date).toLocaleDateString()
                                    : 'N/A';
                                const shiftName = item?.shift?.name || item?.shift_name || 'N/A';
                                const quantity = parseFloat(item?.quantity || item?.kgs || item?.quantity_accepted || 0);
                                const customer = resolveCustomerForDelivery(item);
                                const customerName = customer
                                    ? getCustomerRecordName(customer)
                                    : item?.customer_id != null
                                      ? `Customer #${item.customer_id}`
                                      : 'N/A';
                                const paymentStatus = getMilkDeliveryPaymentStatusMeta(item);

                                return (
                                    <TouchableOpacity
                                        key={String(item?.id ?? idx)}
                                        style={styles.deliveryRow}
                                        onPress={() => handleTransactionClick(item)}
                                        activeOpacity={0.7}
                                    >
                                        <View style={styles.deliveryLeft}>
                                            <Text style={styles.deliveryDate}>{deliveryDate}</Text>
                                            <Text style={styles.deliveryShift}>{customerName}</Text>
                                            <Text style={styles.deliveryMeta}>{shiftName}</Text>
                                        </View>
                                        <View style={styles.deliveryRight}>
                                            <Icon
                                                name={paymentStatus.icon}
                                                size={22}
                                                color={paymentStatus.color}
                                                accessibilityLabel={paymentStatus.label}
                                            />
                                            <Text style={styles.deliveryQuantity}>
                                                {quantity.toFixed(2)} KG
                                            </Text>
                                            <Icon name="chevron-right" size={20} color="#999" />
                                        </View>
                                    </TouchableOpacity>
                                );
                            })
                            )}
                            {userSummary.length > 0 && (
                                <View style={styles.totalRow}>
                                    <Text style={styles.totalLabel}>Total Milk Delivered:</Text>
                                    <Text style={styles.totalValue}>
                                        {userSummary
                                            .reduce((sum, item) => {
                                                const quantity = parseFloat(
                                                    item?.quantity ||
                                                        item?.kgs ||
                                                        item?.quantity_accepted ||
                                                        0
                                                );
                                                return sum + (Number.isFinite(quantity) ? quantity : 0);
                                            }, 0)
                                            .toFixed(2)}{' '}
                                        KG
                                    </Text>
                                </View>
                            )}
                            <View style={styles.totalRow}>
                                <Text style={styles.totalLabel}>Total Amount:</Text>
                                <Text style={styles.totalValue}>
                                    {periodTotals.totalAmount.toFixed(2)} KES
                                </Text>
                            </View>
                            <View style={[styles.totalRow, styles.totalRowHighlight]}>
                                <Text style={[styles.totalLabel, styles.totalUnpaidLabel]}>
                                    Unpaid:
                                </Text>
                                <Text style={[styles.totalValue, styles.totalUnpaidValue]}>
                                    {periodTotals.totalUnpaid.toFixed(2)} KES
                                </Text>
                            </View>
                        </>
                    )}
                </View>

                {/* Print Button */}
                <TouchableOpacity 
                    style={[styles.printReportButton, (loading || userSummary.length === 0) && { opacity: 0.5 }]} 
                    onPress={handleGenerate}
                    disabled={loading || userSummary.length === 0}
                >
                    <Icon name="print" size={20} color="#fff" />
                    <Text style={styles.printReportButtonText}>Print Report</Text>
                </TouchableOpacity>
            </ScrollView>

            {/* Transaction Details Modal */}
            <Modal
                visible={transactionDetailsModalVisible}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setTransactionDetailsModalVisible(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.modalContainer}>
                        {/* Modal Header */}
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Delivery Details</Text>
                            <TouchableOpacity onPress={() => setTransactionDetailsModalVisible(false)}>
                                <Icon name="close" size={24} color="#333" />
                            </TouchableOpacity>
                        </View>

                        {loadingTransactionDetails ? (
                            <View style={styles.modalLoading}>
                                <ActivityIndicator size="large" color="#1b7f74" />
                                <Text style={styles.loadingText}>Loading delivery details...</Text>
                            </View>
                        ) : selectedTransactionDetails ? (
                            <ScrollView style={styles.modalContent}>
                                {/* Delivery Information */}
                                <View style={styles.detailSection}>
                                    <Text style={styles.detailSectionTitle}>Delivery Information</Text>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Date:</Text>
                                        <Text style={styles.detailValue}>
                                            {selectedTransactionDetails.created_at || selectedTransactionDetails.transaction_date
                                                ? new Date(selectedTransactionDetails.created_at || selectedTransactionDetails.transaction_date).toLocaleDateString()
                                                : 'N/A'}
                                        </Text>
                                    </View>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Customer:</Text>
                                        <Text style={styles.detailValue}>
                                            {getCustomerRecordName(
                                                resolveCustomerForDelivery(selectedTransactionDetails)
                                            ) || 'N/A'}
                                        </Text>
                                    </View>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Delivery Note:</Text>
                                        <Text style={styles.detailValue}>
                                            {getMilkDeliveryNoteNumber(selectedTransactionDetails) || 'N/A'}
                                        </Text>
                                    </View>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Shift:</Text>
                                        <Text style={styles.detailValue}>
                                            {selectedTransactionDetails.shift?.name || selectedTransactionDetails.shift_name || 'N/A'}
                                        </Text>
                                    </View>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Total Quantity:</Text>
                                        <Text style={[styles.detailValue, styles.detailHighlight]}>
                                            {parseFloat(selectedTransactionDetails.quantity || selectedTransactionDetails.kgs || selectedTransactionDetails.total_quantity || 0).toFixed(2)} KG
                                        </Text>
                                    </View>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Payment:</Text>
                                        <View style={styles.paymentStatusDetail}>
                                            {(() => {
                                                const paymentStatus =
                                                    getMilkDeliveryPaymentStatusMeta(
                                                        selectedTransactionDetails
                                                    );
                                                return (
                                                    <>
                                                        <Icon
                                                            name={paymentStatus.icon}
                                                            size={20}
                                                            color={paymentStatus.color}
                                                        />
                                                        <Text
                                                            style={[
                                                                styles.detailValue,
                                                                { color: paymentStatus.color },
                                                            ]}
                                                        >
                                                            {paymentStatus.label}
                                                        </Text>
                                                    </>
                                                );
                                            })()}
                                        </View>
                                    </View>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Amount:</Text>
                                        <Text style={styles.detailValue}>
                                            {parseFloat(
                                                selectedTransactionDetails.amount ?? 0
                                            ).toFixed(2)}
                                        </Text>
                                    </View>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Amount Paid:</Text>
                                        <Text style={styles.detailValue}>
                                            {parseFloat(
                                                selectedTransactionDetails.amount_paid ?? 0
                                            ).toFixed(2)}
                                        </Text>
                                    </View>
                                    {(selectedTransactionDetails.transporter || selectedTransactionDetails.details?.transporter) && (
                                        <View style={styles.detailRow}>
                                            <Text style={styles.detailLabel}>Transporter:</Text>
                                            <Text style={styles.detailValue}>
                                                {selectedTransactionDetails.transporter?.full_names || selectedTransactionDetails.transporter?.name || selectedTransactionDetails.details?.transporter?.full_names || 'N/A'}
                                            </Text>
                                        </View>
                                    )}
                                    {(selectedTransactionDetails.route || selectedTransactionDetails.details?.route) && (
                                        <View style={styles.detailRow}>
                                            <Text style={styles.detailLabel}>Route:</Text>
                                            <Text style={styles.detailValue}>
                                                {selectedTransactionDetails.route?.route_name || selectedTransactionDetails.route?.name || selectedTransactionDetails.details?.route?.route_name || 'N/A'}
                                            </Text>
                                        </View>
                                    )}
                                    {(selectedTransactionDetails.center || selectedTransactionDetails.details?.center) && (
                                        <View style={styles.detailRow}>
                                            <Text style={styles.detailLabel}>Center:</Text>
                                            <Text style={styles.detailValue}>
                                                {selectedTransactionDetails.center?.center || selectedTransactionDetails.center?.name || selectedTransactionDetails.details?.center?.center || 'N/A'}
                                            </Text>
                                        </View>
                                    )}
                                </View>

                                {/* Cans Delivered */}
                                {((selectedTransactionDetails.details?.cans && selectedTransactionDetails.details.cans.length > 0) ||
                                    (selectedTransactionDetails.cans && selectedTransactionDetails.cans.length > 0)) ? (
                                    <View style={styles.detailSection}>
                                        <Text style={styles.detailSectionTitle}>Cans Delivered</Text>
                                        {(selectedTransactionDetails.details?.cans || selectedTransactionDetails.cans || []).map((can: any, index: number) => {
                                            const canLabel = can.can_label || can.can_id || `Can ${can.can_number || index + 1}`;
                                            const netWeight = parseFloat(can.net || can.net_weight || can.quantity || can.kgs || 0);
                                            return (
                                                <View key={index} style={styles.canItem}>
                                                    <View style={styles.canNumberBadge}>
                                                        <Text style={styles.canNumberText}>
                                                            {canLabel}
                                                        </Text>
                                                    </View>
                                                    <Text style={styles.canQuantity}>
                                                        {netWeight.toFixed(2)} KG
                                                    </Text>
                                                </View>
                                            );
                                        })}
                                    </View>
                                ) : (
                                    <View style={styles.detailSection}>
                                        <Text style={styles.detailSectionTitle}>Cans Delivered</Text>
                                        <Text style={styles.noDataText}>No can details available for this delivery</Text>
                                    </View>
                                )}
                            </ScrollView>
                        ) : null}

                        {/* Print Button */}
                        {!loadingTransactionDetails && selectedTransactionDetails && (
                            <View style={styles.modalFooter}>
                                <TouchableOpacity
                                    style={[styles.printButton, isPrinting && { opacity: 0.6 }]}
                                    onPress={handlePrintTransactionDetails}
                                    disabled={isPrinting}
                                >
                                    {isPrinting ? (
                                        <ActivityIndicator color="#fff" />
                                    ) : (
                                        <>
                                            <Icon name="print" size={20} color="#fff" />
                                            <Text style={styles.printButtonText}>Print Delivery Receipt</Text>
                                        </>
                                    )}
                                </TouchableOpacity>
                            </View>
                        )}
                    </View>
                </View>
            </Modal>

            <CustomerMilkDeliveryModal
                visible={deliveryModalVisible}
                onClose={() => setDeliveryModalVisible(false)}
                onSave={handleDeliverySaved}
                commonData={commonData}
            />

            <SuccessModal
                visible={deliverySuccessVisible}
                title="Success"
                message="Milk delivery recorded successfully."
                onClose={() => setDeliverySuccessVisible(false)}
            />

            {/* Printer Connection Modal */}
            <BluetoothConnectionModal
                visible={printerModalVisible}
                onClose={() => setPrinterModalVisible(false)}
                type="device-list"
                deviceType="printer"
                title="Select Printer"
                devices={printerDevices}
                connectToDevice={async (id: string) => {
                    try {
                        const result = await connectToPrinterDevice(id);
                        if (result) {
                            const printerInfo = {
                                id: result.id,
                                address: result.id,
                                name: result.name || 'Printer',
                                type: result.type || 'classic',
                                address_or_id: result.id,
                                saved_at: new Date().toISOString()
                            };
                            await AsyncStorage.setItem('last_device_printer', JSON.stringify(printerInfo));

                            const pendingReceipt = await AsyncStorage.getItem('pending_receipt');
                            if (pendingReceipt) {
                                setIsPrinting(true);
                                const printSuccess = await printReceipt(pendingReceipt);
                                if (printSuccess) {
                                    await AsyncStorage.removeItem('pending_receipt');
                                    Alert.alert("Success", "Delivery receipt printed successfully!");
                                }
                                setIsPrinting(false);
                            }
                            setPrinterModalVisible(false);
                        }
                        return result;
                    } catch (err) {
                        console.error('[PRINT] Error in printer modal connect:', err);
                        return null;
                    }
                }}
                scanForDevices={scanForPrinterDevices}
                isScanning={isScanningPrinter}
                isConnecting={isConnectingPrinter}
                connectedDevice={connectedPrinterDevice}
                disconnect={disconnectPrinter}
            />
        </SafeAreaView>
    );

};

export default UserBalanceSummaryScreen;

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#fff',
    },
    scrollView: {
        flex: 1,
    },
    scrollContent: {
        padding: 16,
        paddingBottom: 40,
    },
    title: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#333',
        flexShrink: 1,
        marginRight: 12,
    },
    headerRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 20,
    },
    newDeliveryButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#1E88E5',
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 8,
    },
    newDeliveryText: {
        marginLeft: 6,
        fontSize: 14,
        color: '#fff',
        fontWeight: '600',
    },
    filtersContainer: {
        marginBottom: 20,
    },
    row: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    col: {
        flex: 1,
        marginHorizontal: 4,
    },
    label: {
        fontSize: 14,
        marginBottom: 6,
        color: '#444',
    },
    inputWithIcon: {
        flexDirection: 'row',
        alignItems: 'center',
        position: 'relative',
    },
    input: {
        flex: 1,
        borderWidth: 1,
        borderColor: '#ddd',
        borderRadius: 6,
        padding: 8,
        paddingRight: 40,
        backgroundColor: '#fff',
        fontSize: 14,
        color: '#333',
    },
    iconInside: {
        position: 'absolute',
        right: 8,
        padding: 4,
    },
    dropdown: {
        borderRadius: 6,
        borderColor: '#ddd',
        backgroundColor: '#fff',
        minHeight: 40,
    },
    dropdownBox: {
        borderColor: '#ddd',
        backgroundColor: '#fff',
        borderRadius: 6,
    },
    summarySection: {
        marginTop: 20,
        backgroundColor: '#fff',
        borderRadius: 8,
        padding: 12,
        borderWidth: 1,
        borderColor: '#eee',
    },
    sectionTitle: {
        fontSize: 16,
        fontWeight: '600',
        marginBottom: 12,
        color: '#333',
    },
    noDataText: {
        textAlign: 'center',
        marginVertical: 20,
        color: '#666',
        fontSize: 14,
    },
    radioContainer: {
        flexDirection: 'row',
        marginVertical: 10,
    },
    radioOption: {
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: 20,
    },
    radioCircle: {
        height: 18,
        width: 18,
        borderRadius: 9,
        borderWidth: 2,
        borderColor: '#1b7f74',
        marginRight: 6,
    },
    radioCircleSelected: {
        backgroundColor: '#1b7f74',
    },
    radioLabel: {
        fontSize: 14,
        color: '#444',
    },
    deliveryRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 4,
        borderBottomWidth: 1,
        borderColor: '#eee',
    },
    deliveryLeft: {
        flex: 1,
    },
    deliveryDate: {
        fontSize: 14,
        color: '#333',
        fontWeight: '500',
        marginBottom: 2,
    },
    deliveryShift: {
        fontSize: 13,
        color: '#333',
        fontWeight: '500',
        marginBottom: 2,
    },
    deliveryMeta: {
        fontSize: 12,
        color: '#666',
    },
    deliveryRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    paymentStatusDetail: {
        flex: 2,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    deliveryQuantity: {
        fontSize: 14,
        fontWeight: '600',
        color: '#1b7f74',
        minWidth: 80,
        textAlign: 'right',
    },
    totalRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 12,
        paddingHorizontal: 4,
        borderTopWidth: 2,
        borderColor: '#1b7f74',
        marginTop: 6,
        backgroundColor: '#f0f9ff',
    },
    totalLabel: {
        fontSize: 15,
        fontWeight: '700',
        color: '#222',
    },
    totalValue: {
        fontSize: 16,
        fontWeight: '700',
        color: '#1b7f74',
    },
    totalRowHighlight: {
        backgroundColor: '#fef2f2',
        borderColor: '#dc2626',
    },
    totalUnpaidLabel: {
        color: '#991b1b',
    },
    totalUnpaidValue: {
        color: '#dc2626',
    },
    printReportButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1b7f74',
        paddingVertical: 14,
        borderRadius: 8,
        marginTop: 20,
        gap: 8,
    },
    printReportButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: '600',
        marginLeft: 8,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalContainer: {
        backgroundColor: '#fff',
        borderRadius: 12,
        width: '100%',
        maxHeight: '80%',
        shadowColor: '#000',
        shadowOffset: {
            width: 0,
            height: 4,
        },
        shadowOpacity: 0.3,
        shadowRadius: 4.65,
        elevation: 8,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: 16,
        borderBottomWidth: 1,
        borderBottomColor: '#E0E0E0',
    },
    modalTitle: {
        fontSize: 20,
        fontWeight: 'bold',
        color: '#333',
    },
    modalLoading: {
        padding: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    loadingText: {
        marginTop: 12,
        fontSize: 14,
        color: '#666',
    },
    modalContent: {
        padding: 16,
        maxHeight: 400,
    },
    detailSection: {
        marginBottom: 20,
    },
    detailSectionTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
        marginBottom: 12,
        paddingBottom: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#E0E0E0',
    },
    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#F5F5F5',
    },
    detailLabel: {
        fontSize: 14,
        color: '#666',
        fontWeight: '500',
    },
    detailValue: {
        fontSize: 14,
        color: '#333',
        fontWeight: '600',
    },
    detailHighlight: {
        color: '#1b7f74',
        fontSize: 16,
    },
    canItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 12,
        marginBottom: 8,
        backgroundColor: '#F9FAFB',
        borderRadius: 8,
        borderLeftWidth: 3,
        borderLeftColor: '#1b7f74',
    },
    canNumberBadge: {
        backgroundColor: '#1b7f74',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 6,
    },
    canNumberText: {
        color: '#fff',
        fontSize: 14,
        fontWeight: '600',
    },
    canQuantity: {
        fontSize: 16,
        fontWeight: '600',
        color: '#333',
    },
    descriptionText: {
        fontSize: 14,
        color: '#666',
        lineHeight: 20,
    },
    modalFooter: {
        padding: 16,
        borderTopWidth: 1,
        borderTopColor: '#E0E0E0',
    },
    printButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#1b7f74',
        paddingVertical: 14,
        borderRadius: 8,
        gap: 8,
    },
    printButtonText: {
        color: '#fff',
        fontSize: 16,
        fontWeight: '600',
        marginLeft: 8,
    },
});
