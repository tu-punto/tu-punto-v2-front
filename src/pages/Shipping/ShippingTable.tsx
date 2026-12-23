import { ArrowRightOutlined, InboxOutlined } from '@ant-design/icons';
import { Alert, Button, Checkbox, Input, InputNumber, message, Modal, Pagination, Radio, Select, Spin, Table, Tooltip } from 'antd';
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getShippingDashboardListAPI, getShippingByIdAPI, markSellerWithdrawalAPI, rejectCatalogOrderAPI, updateShippingAPI } from '../../api/shipping';
import { getExternalSaleByIdAPI, updateExternalSaleAPI } from '../../api/externalSale';
import ShippingInfoModal from './ShippingInfoModal';
import ShippingStateModal from './ShippingStateModal';
import ExternalPackagesFormModal from './ExternalPackagesFormModal';
import ExternalShippingInfoModal from './ExternalShippingInfoModal';
import SimplePackageManagerModal from './SimplePackageManagerModal';
import { getSucursalsBasicAPI } from '../../api/sucursal';
import { getSellersBasicAPI } from "../../api/seller";
import { registerBranchTransferBoxCloseOperationAPI } from '../../api/boxClose';
import { UserContext } from "../../context/userContext.tsx";
import { isSuperadminUser } from "../../utils/role";
import {
    IN_TRANSIT_STATUS,
    INTERNAL_SALE_STATUS,
    READY_FOR_PICKUP_STATUS,
    SEND_TO_BRANCH_STATUS,
    WAITING_RAW_STATUS,
    isPickedUpByVendorVisualStatus,
    resolvePickupStatus,
} from "./shippingStatus";
import moment from "moment-timezone";
import { includesNormalized } from "../../utils/search";
import "./ShippingTable.css";
import { sendCourierOrderAPI, receiveCourierOrderAPI } from "../../api/paqueteriaPortal";

const { Option } = Select;
const EXTERNAL_VENDOR_FILTER = "__EXTERNO__";
const VISUAL_IN_TRANSIT_THRESHOLD_MINUTES = 30;
const MOBILE_CARD_PAGE_SIZE = 12;
const WAITING_STATUSES = new Set([WAITING_RAW_STATUS, READY_FOR_PICKUP_STATUS]);
const FILTER_ALL = "todos";
const FILTER_PENDING_SEND = "para_enviar";
const FILTER_DELIVERIES = "deliverys";

type ShippingHeaderAction = {
    label: string;
    count: number;
    visible: boolean;
    disabled: boolean;
    loading: boolean;
    tone?: "orange" | "green";
    onClick: () => void;
} | null;

const normalizeText = (value: unknown) => String(value || "").trim().toLowerCase();

const normalizeStatus = (value: unknown) => String(value || "").trim();
const isWaitingStatus = (value: unknown) => WAITING_STATUSES.has(normalizeStatus(value));
const isReadyForPickupStatus = (value: unknown) => normalizeStatus(value) === READY_FOR_PICKUP_STATUS;
const isSendToBranchStatus = (value: unknown) => normalizeStatus(value) === SEND_TO_BRANCH_STATUS;
const isDeliveredStatus = (value: unknown) => normalizeStatus(value) === "Entregado";
const isInternalSaleOrder = (pedido: any) =>
    normalizeStatus(pedido?.estado_pedido).toLowerCase() === INTERNAL_SALE_STATUS;

const isSimplePackageOrder = (pedido: any) =>
    Boolean(
        pedido?.simple_package_order ||
        pedido?.simple_package_source_id ||
        String(pedido?.service_origin || "").trim() === "simple_package"
    );

const isRegularOrder = (pedido: any) =>
    !pedido?.is_external && !isSimplePackageOrder(pedido) && !isInternalSaleOrder(pedido);

const getScheduledDeliveryMoment = (pedido: any) => {
    const value = pedido?.hora_entrega_acordada;
    if (!value) return null;

    const scheduledAt = moment.parseZone(value);
    return scheduledAt.isValid() ? scheduledAt : null;
};

const shouldDisplayInTransit = (pedido: any, now: moment.Moment) => {
    const estadoReal = normalizeStatus(pedido?.estado_pedido);
    if (estadoReal === IN_TRANSIT_STATUS) return true;
    if (estadoReal !== WAITING_RAW_STATUS) return false;
    if (!isRegularOrder(pedido)) return false;

    const scheduledAt = getScheduledDeliveryMoment(pedido);
    if (!scheduledAt) return false;

    return now.isSameOrAfter(scheduledAt.clone().subtract(VISUAL_IN_TRANSIT_THRESHOLD_MINUTES, "minutes"));
};

const isInterbranchTransferOrder = (pedido: any) => {
    const originId = resolveBranchId(pedido?.origen_paqueteria) || resolveBranchId(pedido?.lugar_origen) || resolveBranchId(pedido?.origen_sucursal) || resolveBranchId(pedido?.sucursal);
    const destinationId = resolveBranchId(pedido?.destino_paqueteria) || resolveBranchId(pedido?.destino_sucursal) || resolveBranchId(pedido?.sucursal) || resolveBranchId(pedido?.lugar_entrega);
    return Boolean(originId && destinationId && String(originId) !== String(destinationId));
};

const resolveBranchId = (value: any) => {
    if (!value) return "";
    if (typeof value === "string") return value;
    if (typeof value === "object") {
        return String(value?._id || value?.id_sucursal || value?.id || "");
    }
    return "";
};

const getVisualStatusMeta = (pedido: any, now: moment.Moment, allowVisualInTransit = false) => {
    const estadoReal = normalizeStatus(pedido?.estado_pedido);
    const isPendingBranchSend = estadoReal === SEND_TO_BRANCH_STATUS;

    if (estadoReal === "Anulado" || pedido?.anulado === true) {
        return {
            label: "Anulado",
            tone: {
                text: "#a8071a",
                border: "#ffccc7",
                background: "#fff1f0",
                dot: "#f5222d",
            },
            tooltip: undefined,
            isVisualOnly: false,
        };
    }

    if (isPickedUpByVendorVisualStatus(estadoReal, pedido)) {
        return {
            label: "Recogido por vendedor",
            tone: {
                text: "#6f19ff",
                border: "#d3adf7",
                background: "#f9f0ff",
                dot: "#9254de",
            },
            tooltip: undefined,
            isVisualOnly: false,
        };
    }

    if (estadoReal === "Entregado") {
        return {
            label: "Entregado",
            tone: {
                text: "#237804",
                border: "#b7eb8f",
                background: "#f6ffed",
                dot: "#52c41a",
            },
            tooltip: undefined,
            isVisualOnly: false,
        };
    }

    const shouldShowVisualInTransit = allowVisualInTransit && shouldDisplayInTransit(pedido, now);

    if (estadoReal === IN_TRANSIT_STATUS || shouldShowVisualInTransit) {
        return {
            label: "En camino",
            tone: {
                text: "#ad6800",
                border: "#ffd591",
                background: "#fff7e6",
                dot: "#fa8c16",
            },
            tooltip: undefined,
            isVisualOnly: shouldShowVisualInTransit,
        };
    }

    if (isPendingBranchSend) {
        return {
            label: "Para enviar a otra sucursal",
            tone: {
                text: "#c2410c",
                border: "#fdba74",
                background: "#fff7ed",
                dot: "#f97316",
            },
            tooltip: undefined,
            isVisualOnly: true,
        };
    }

    return {
        label: isWaitingStatus(estadoReal) ? "Listo para recoger" : estadoReal || "Listo para recoger",
        tone: {
            text: "#1d39c4",
            border: "#adc6ff",
            background: "#f0f5ff",
            dot: "#2f54eb",
        },
        tooltip: undefined,
        isVisualOnly: false,
    };
};

const formatShippingDate = (value: unknown) => {
    if (!value) return "-";
    const parsed = moment.parseZone(String(value));
    return parsed.isValid() ? parsed.format("DD/MM/YYYY") : "-";
};

const getShippingDateSortValue = (value: unknown) => {
    if (!value) return 0;
    const parsed = moment.parseZone(String(value));
    return parsed.isValid() ? parsed.valueOf() : 0;
};

const ShippingTable = ({
    refreshKey,
    onHeaderActionChange,
    courier,
}: {
    refreshKey: number;
    onHeaderActionChange?: (action: ShippingHeaderAction) => void;
    courier?: { company: any; rows: any[]; onCreate: () => void; onReload: () => void; renderActions: (row: any) => React.ReactNode };
}) => {
    const { user }: any = useContext(UserContext);
    const [shippingData, setShippingData] = useState<any[]>([]);
    const [tabCounts, setTabCounts] = useState({
        todos: 0,
        listo_para_recoger: 0,
        para_enviar: 0,
        en_camino: 0,
        deliverys: 0,
        entregado: 0,
    });
    const [selectedStatus, setSelectedStatus] = useState<'todos' | 'En Espera' | 'para_enviar' | 'en_camino' | 'deliverys' | 'entregado'>(FILTER_ALL);
    const [tablePage, setTablePage] = useState(1);
    const [tablePageSize, setTablePageSize] = useState(30);
    const [tableTotal, setTableTotal] = useState(0);
    const [dateRange, setDateRange] = useState<[Date | null, Date | null]>([null, null]);
    const [isModalVisible, setIsModalVisible] = useState(false);
    const [isModaStatelVisible, setIsModalStateVisible] = useState(false);
    const [selectedShipping, setSelectedShipping] = useState(null);
    const [selectedExternalShipping, setSelectedExternalShipping] = useState<any>(null);
    const [isExternalInfoVisible, setIsExternalInfoVisible] = useState(false);
    const [isExternalCreateVisible, setIsExternalCreateVisible] = useState(false);
    const [isSimplePackageManagerVisible, setIsSimplePackageManagerVisible] = useState(false);
    const [selectedLocation, setSelectedLocation] = useState('');
    const [otherLocation, setOtherLocation] = useState('');
    const [sucursal, setSucursal] = useState([] as any[]);
    const [vendedores, setVendedores] = useState<any[]>([]);
    const [globalVendorIds, setGlobalVendorIds] = useState<string[]>([]);
    const [selectedVendedor, setSelectedVendedor] = useState("");
    const [externalSellerSearch, setExternalSellerSearch] = useState("");
    const [searchCliente, setSearchCliente] = useState(""); // Nuevo estado para búsqueda de cliente
    const normalizedUserRole = String(user?.role || "").toLowerCase();
    const isAdmin = normalizedUserRole === 'admin';
    const isVendedor = normalizedUserRole === 'seller' || normalizedUserRole === 'vendedor';
    const isOperator = normalizedUserRole === 'operator';
    //console.log("Usuario:", user);
    const [sortOrder, setSortOrder] = useState<'ascend' | 'descend'>('descend');
    const [loadingTable, setLoadingTable] = useState(false);
    const [statusNow, setStatusNow] = useState(() => moment().tz("America/La_Paz"));
    const [mobilePage, setMobilePage] = useState(1);
    const [selectedRowKeys, setSelectedRowKeys] = useState<any[]>([]);
    const [markingSellerWithdrawal, setMarkingSellerWithdrawal] = useState(false);
    const [markingBranchTransfer, setMarkingBranchTransfer] = useState(false);
    const [rejectingCatalogOrderId, setRejectingCatalogOrderId] = useState("");
    const [branchTransferRows, setBranchTransferRows] = useState<any[]>([]);
    const [branchTransferLoading, setBranchTransferLoading] = useState(false);
    const [branchTransferModal, setBranchTransferModal] = useState<{
        open: boolean;
        mode: "send" | "receive" | null;
        selectedRowKeys: string[];
        totalDeliveryCost: number;
        paymentMethod: "1" | "2";
    }>({
        open: false,
        mode: null,
        selectedRowKeys: [],
        totalDeliveryCost: 0,
        paymentMethod: "2",
    });
    const [branchTransferError, setBranchTransferError] = useState("");
    const branchTransferFetchRef = useRef(0);
    const lastDeliveryCountFilterKeyRef = useRef("");

    const [isMobile, setIsMobile] = useState(false);
    const isCourier = Boolean(courier);
    const canManageExternal = !isCourier && (isAdmin || isOperator || isSuperadminUser(user));
    const currentSucursalId = localStorage.getItem("sucursalId") || "";
    const currentSucursal = sucursal.find((s: any) =>
        String(s._id) === String(currentSucursalId) ||
        String(s.id_sucursal) === String(currentSucursalId)
    );
    const pendingSendCount = tabCounts.para_enviar;
    const inTransitCount = tabCounts.en_camino;
    const deliveriesCount = tabCounts.deliverys;
    const allCount = tabCounts.todos;
    const readyForPickupCount = tabCounts.listo_para_recoger;
    const deliveredCount = tabCounts.entregado;
    const pendingSendLabel = isVendedor ? "En sucursal de origen" : "Para enviar a otra sucursal";
    const currentRows = shippingData;
    const branchTransferMode = selectedStatus === "para_enviar" ? "send" : selectedStatus === "en_camino" ? "receive" : null;
    const deliveryCountFilterKey = useMemo(
        () => JSON.stringify({
            selectedStatus,
            selectedLocation,
            otherLocation,
            dateRange: dateRange.map((item) => item ? item.toISOString() : null),
            selectedVendedor,
            externalSellerSearch,
            searchCliente,
            currentSucursalId,
            refreshKey,
            userId: user?.id_vendedor || "",
            canManageExternal,
        }),
        [
            selectedStatus,
            selectedLocation,
            otherLocation,
            dateRange,
            selectedVendedor,
            externalSellerSearch,
            searchCliente,
            currentSucursalId,
            refreshKey,
            user?.id_vendedor,
            canManageExternal,
        ]
    );

    const getOriginBranchId = (pedido: any) =>
        resolveBranchId(pedido?.origen_paqueteria) ||
        resolveBranchId(pedido?.lugar_origen) ||
        resolveBranchId(pedido?.origen_sucursal) ||
        resolveBranchId(pedido?.sucursal);

    const getDestinationBranchId = (pedido: any) =>
        resolveBranchId(pedido?.destino_paqueteria) ||
        resolveBranchId(pedido?.destino_sucursal) ||
        resolveBranchId(pedido?.sucursal) ||
        resolveBranchId(pedido?.lugar_entrega);

    const isInterbranchTransfer = (pedido: any) => {
        const originId = getOriginBranchId(pedido);
        const destinationId = getDestinationBranchId(pedido);
        return Boolean(originId && destinationId && String(originId) !== String(destinationId));
    };

    const isBranchTransferManagedOrder = (pedido: any) =>
        Boolean(pedido?.is_external || isSimplePackageOrder(pedido));

    const isPendingSend = (pedido: any) =>
        isSendToBranchStatus(pedido?.estado_pedido) &&
        isBranchTransferManagedOrder(pedido) &&
        isInterbranchTransfer(pedido) &&
        String(getOriginBranchId(pedido)) === String(currentSucursalId);

    const isPendingReceive = (pedido: any) =>
        normalizeStatus(pedido?.estado_pedido) === IN_TRANSIT_STATUS &&
        isBranchTransferManagedOrder(pedido) &&
        isInterbranchTransfer(pedido) &&
        String(getDestinationBranchId(pedido)) === String(currentSucursalId);

    const isSellerWithdrawalCandidate = (pedido: any) =>
        canManageExternal &&
        isWaitingStatus(pedido?.estado_pedido) &&
        !isSendToBranchStatus(pedido?.estado_pedido) &&
        (pedido?.is_external || pedido?.simple_package_order || pedido?.simple_package_source_id);
    const getCurrentSellerWithdrawalRows = () => {
        const activeRows = shippingData;
        const selectedKeys = new Set(selectedRowKeys.map(String));
        return (activeRows as any[]).filter((row: any) => {
            const rowKey = String(row?.key ?? row?._id ?? "");
            return selectedKeys.has(rowKey) && isSellerWithdrawalCandidate(row);
        });
    };
    const selectedSellerWithdrawalCount = getCurrentSellerWithdrawalRows().length;
    const selectedBranchTransferRows = branchTransferRows.filter((row: any) =>
        branchTransferModal.selectedRowKeys.includes(String(row?._id || row?.key || ""))
    );
    const isDeliveryCostApplicable = (row: any, mode: "send" | "receive") => {
        if (!row?.paqueteria) return true;
        if (row?.paqueteria_pricing_snapshot?.paga_delivery !== "tupunto") return false;
        return row?.origen_paqueteria ? mode === "receive" : mode === "send";
    };
    const selectedCostRows = branchTransferModal.mode ? selectedBranchTransferRows.filter((row: any) => isDeliveryCostApplicable(row, branchTransferModal.mode!)) : [];

    const getDashboardBaseParams = () => {
        const from = dateRange[0] ? moment(dateRange[0]).startOf("day").toISOString() : undefined;
        const to = dateRange[1] ? moment(dateRange[1]).endOf("day").toISOString() : undefined;
        const sellerIdToQuery =
            selectedVendedor && selectedVendedor !== EXTERNAL_VENDOR_FILTER
                ? selectedVendedor
                : (!isAdmin && !isOperator ? user?.id_vendedor : undefined);
        const isDeliveryTab = selectedStatus === FILTER_DELIVERIES;
        const destinationMode =
            isDeliveryTab
                ? "other"
                : selectedLocation === "other"
                    ? "other"
                    : selectedLocation
                        ? "branch"
                        : "any";
        const destinationQuery =
            isDeliveryTab
                ? undefined
                : selectedLocation === "other"
                    ? otherLocation.trim() || undefined
                    : selectedLocation || undefined;

        return {
            from,
            to,
            currentBranchId: currentSucursalId || undefined,
            sellerId:
                selectedVendedor === EXTERNAL_VENDOR_FILTER
                    ? EXTERNAL_VENDOR_FILTER
                    : sellerIdToQuery,
            client: searchCliente.trim() || undefined,
            destinationMode: destinationMode as "any" | "branch" | "other",
            destinationQuery,
        };
    };

    const loadBranchTransferRows = async (mode: "send" | "receive") => {
        const fetchId = ++branchTransferFetchRef.current;
        setBranchTransferLoading(true);
        setBranchTransferError("");

        try {
            if (courier) {
                const companyId = String(courier.company?._id || "");
                const transferRows = courier.rows.filter((row: any) => !row.anulado && (mode === "send" ? row.estado_pedido === SEND_TO_BRANCH_STATUS && resolveBranchId(row.origen_paqueteria) === companyId : row.estado_pedido === IN_TRANSIT_STATUS && resolveBranchId(row.destino_paqueteria) === companyId) && (!selectedLocation || (row.destino_paqueteria ? courier.company?.nombre : row.destino_sucursal?.nombre || row.sucursal?.nombre || row.lugar_entrega) === selectedLocation) && (!searchCliente || [row.numero_guia, row.comprador, row.telefono_comprador, row.vendedor, row.carnet_vendedor].some((v) => includesNormalized(v, searchCliente))));
                setBranchTransferRows(transferRows);
                setBranchTransferModal((current) => ({ ...current, selectedRowKeys: transferRows.map((row: any) => String(row._id)), totalDeliveryCost: 0 }));
                if (!transferRows.length) setBranchTransferError("No hay paquetes disponibles para esta operación");
                return;
            }
            const baseParams = getDashboardBaseParams();
            const tab = mode === "send" ? "para_enviar" : "en_camino";
            const limit = 100;
            let page = 1;
            let total = 0;
            let rows: any[] = [];

            while (true) {
                const response = await getShippingDashboardListAPI({
                    ...baseParams,
                    page,
                    limit,
                    tab,
                });

                if (branchTransferFetchRef.current !== fetchId) return;

                const pageRows = Array.isArray(response?.rows) ? response.rows : [];
                rows = rows.concat(pageRows);
                total = Number(response?.total || total || pageRows.length);

                if (!pageRows.length || rows.length >= total) {
                    break;
                }

                page += 1;
            }

            const transferRows = rows.filter((row: any) => (mode === "send" ? isPendingSend(row) : isPendingReceive(row)));

            if (branchTransferFetchRef.current !== fetchId) return;

            setBranchTransferRows(transferRows);
            setBranchTransferModal((current) => ({
                ...current,
                selectedRowKeys: transferRows.map((row: any) => String(row?._id || row?.key || "")).filter(Boolean),
                totalDeliveryCost: Number(transferRows.reduce((sum: number, row: any) => sum + (row?.paqueteria && isDeliveryCostApplicable(row, mode) ? Number(row?.paqueteria_pricing_snapshot?.tarifa_ruta || 0) : 0), 0).toFixed(2)),
            }));

            if (!transferRows.length) {
                setBranchTransferError(
                    mode === "send"
                        ? "No hay paquetes pendientes por enviar para tu sucursal"
                        : "No hay paquetes pendientes por recibir para tu sucursal"
                );
            }
        } catch (error) {
            if (branchTransferFetchRef.current !== fetchId) return;
            const errorMessage = error instanceof Error ? error.message : "No se pudo cargar la lista de sucursal";
            setBranchTransferRows([]);
            setBranchTransferError(errorMessage);
            message.error(errorMessage);
        } finally {
            if (branchTransferFetchRef.current === fetchId) {
                setBranchTransferLoading(false);
            }
        }
    };

    const handleMarkSellerWithdrawal = () => {
        if (!selectedSellerWithdrawalCount) {
            message.warning("Selecciona entregas simples o externas en espera");
            return;
        }

        Modal.confirm({
            title: "Marcar retiro por vendedor",
            content: `Se marcaran ${selectedSellerWithdrawalCount} entrega(s) como retiradas por el vendedor. Se cobraran igual que una entrega normal.`,
            okText: "Marcar retiro",
            cancelText: "Cancelar",
            onOk: async () => {
                setMarkingSellerWithdrawal(true);
                try {
                    const rowsToMark = getCurrentSellerWithdrawalRows();
                    if (!rowsToMark.length) {
                        setSelectedRowKeys([]);
                        message.warning("La seleccion ya no tiene entregas en espera para marcar");
                        return;
                    }
                    const externalSaleIds = rowsToMark
                        .filter((row: any) => row.is_external)
                        .map((row: any) => String(row._id));
                    const shippingIds = rowsToMark
                        .filter((row: any) => !row.is_external)
                        .map((row: any) => String(row._id));
                    const response = await markSellerWithdrawalAPI({
                        shippingIds,
                        externalSaleIds,
                        withdrawnAt: moment().tz("America/La_Paz").toISOString(),
                    });

                    if (!response?.success && !response?.updatedCount) {
                        message.error(response?.message || "No se pudo marcar el retiro");
                        return;
                    }

                    if (response.failedCount > 0) {
                        message.warning(`Se marcaron ${response.updatedCount || 0}; ${response.failedCount} fallaron`);
                    } else {
                        message.success(`Se marcaron ${response.updatedCount || rowsToMark.length} entrega(s)`);
                    }
                    setSelectedRowKeys([]);
                    fetchShippings();
                } finally {
                    setMarkingSellerWithdrawal(false);
                }
            },
        });
    };

    const handleBranchTransfer = async (mode: "send" | "receive") => {
        const hasLoadedRowsForMode = branchTransferMode === mode && branchTransferRows.length > 0;

        setBranchTransferModal((current) => ({
            ...current,
            open: true,
            mode,
            selectedRowKeys: [],
            totalDeliveryCost: 0,
            paymentMethod: "2",
        }));

        if (!hasLoadedRowsForMode && !branchTransferLoading) {
            await loadBranchTransferRows(mode);
        } else if (hasLoadedRowsForMode) {
            setBranchTransferModal((current) => ({
                ...current,
                selectedRowKeys: branchTransferRows.map((row: any) => String(row?._id || row?.key || "")).filter(Boolean),
            }));
        }
    };

    const closeBranchTransferModal = () => {
        if (markingBranchTransfer) return;
        if (courier) { setBranchTransferModal({ open: false, mode: null, selectedRowKeys: [], totalDeliveryCost: 0, paymentMethod: "2" }); return; }
        branchTransferFetchRef.current += 1;
        setBranchTransferError("");
        setBranchTransferRows([]);
        setBranchTransferLoading(false);
        setBranchTransferModal({ open: false, mode: null, selectedRowKeys: [], totalDeliveryCost: 0, paymentMethod: "2" });
    };

    const submitBranchTransfer = async () => {
        const { mode, selectedRowKeys } = branchTransferModal;
        if (!mode || !branchTransferRows.length) return;

        const selectedSet = new Set(selectedRowKeys.map(String));
        const selectedRows = branchTransferRows.filter((row: any) => selectedSet.has(String(row?._id || row?.key || "")));
        if (!selectedRows.length) {
            message.warning("Selecciona al menos un paquete para continuar");
            return;
        }

        if (courier) {
            setMarkingBranchTransfer(true); setBranchTransferError("");
            try {
                const results = await Promise.allSettled(selectedRows.map((row: any) => mode === "send" ? sendCourierOrderAPI(String(row._id)) : receiveCourierOrderAPI(String(row._id))));
                const failed = results.filter((item) => item.status === "rejected").length;
                const succeeded = results.length - failed;
                setBranchTransferModal({ open: false, mode: null, selectedRowKeys: [], totalDeliveryCost: 0, paymentMethod: "2" });
                setBranchTransferRows([]); courier.onReload();
                if (failed) message.warning(`Se procesaron ${succeeded} paquete(s); ${failed} no se pudieron actualizar. Revisa la lista antes de reintentar.`);
                else message.success(`Se actualizaron ${succeeded} paquete(s)`);
            } finally { setMarkingBranchTransfer(false); }
            return;
        }

        const costRows = selectedRows.filter((row: any) => isDeliveryCostApplicable(row, mode));
        const totalDeliveryCost = costRows.length ? Number(branchTransferModal.totalDeliveryCost || 0) : 0;
        const totalCents = Math.round(totalDeliveryCost * 100);
        const routeWeights = costRows.map((row: any) => Math.max(0, Number(row?.paqueteria_pricing_snapshot?.tarifa_ruta || 0)));
        const useRouteWeights = costRows.every((row: any) => Boolean(row?.paqueteria)) && routeWeights.reduce((sum: number, value: number) => sum + value, 0) > 0;
        const weights = useRouteWeights ? routeWeights : costRows.map(() => 1);
        const weightTotal = weights.reduce((sum: number, value: number) => sum + value, 0);
        let remainingCents = totalCents;
        let remainingWeight = weightTotal;
        const costsById = new Map<string, number>();
        costRows.forEach((row: any, index: number) => {
            const allocated = index === costRows.length - 1 ? remainingCents : Math.min(remainingCents, Math.round(remainingWeight > 0 ? remainingCents * weights[index] / remainingWeight : 0));
            remainingCents -= allocated; remainingWeight -= weights[index];
            costsById.set(String(row?._id || row?.key || ""), allocated / 100);
        });
        const nowIso = moment().tz("America/La_Paz").toISOString();

        setMarkingBranchTransfer(true);
        setBranchTransferError("");
        try {
            const updates = await Promise.all(
                selectedRows.map((row: any) => {
                    const rowCost = isDeliveryCostApplicable(row, mode) ? { costo_delivery: costsById.get(String(row?._id || row?.key || "")) || 0 } : {};
                    const payload =
                        mode === "send"
                            ? {
                                estado_pedido: "En camino",
                                ...rowCost,
                                tipo_de_pago: branchTransferModal.paymentMethod,
                            }
                            : {
                                estado_pedido: READY_FOR_PICKUP_STATUS,
                                public_tracking_ready_for_pickup_at: nowIso,
                                ...rowCost,
                                tipo_de_pago: branchTransferModal.paymentMethod,
                            };

                    return row.is_external
                        ? updateExternalSaleAPI(String(row._id),
                            mode === "send"
                                ? {
                                    ...payload,
                                    delivered: false,
                                    public_tracking_ready_for_pickup_at: undefined,
                                }
                                : {
                                    estado_pedido: READY_FOR_PICKUP_STATUS,
                                    public_tracking_ready_for_pickup_at: nowIso,
                                    delivered: false,
                                    ...rowCost,
                                }
                        )
                        : updateShippingAPI(payload, String(row._id));
                })
            );

            const failedRows = updates.filter((item: any) => !item?.success);
            if (failedRows.length > 0) {
                const firstFailure = failedRows[0];
                const failureMessage = String(firstFailure?.message || firstFailure?.msg || "No se pudo actualizar el envio");
                setBranchTransferError(failureMessage);
                message.error(failureMessage);
            } else {
                if (totalDeliveryCost > 0 && currentSucursalId) {
                    const sourceKey = [
                        "branch-transfer",
                        mode,
                        currentSucursalId,
                        branchTransferModal.paymentMethod === "1" ? "qr" : "efectivo",
                        costRows.map((row: any) => String(row?._id || row?.key || "")).sort().join(","),
                    ].join(":");

                    await registerBranchTransferBoxCloseOperationAPI({
                        sourceKey,
                        branchId: currentSucursalId,
                        amount: totalDeliveryCost,
                        method: branchTransferModal.paymentMethod === "1" ? "qr" : "efectivo",
                        mode,
                        occurredAt: nowIso,
                        packageCount: costRows.length,
                    });
                }

                message.success(
                    mode === "send"
                        ? `Se marcaron ${selectedRows.length} paquete(s) como enviados`
                        : `Se confirmaron ${selectedRows.length} llegada(s)`
                );
                setBranchTransferError("");
                setBranchTransferRows([]);
                setBranchTransferModal({ open: false, mode: null, selectedRowKeys: [], totalDeliveryCost: 0, paymentMethod: "2" });
                fetchShippings();
            }
            setSelectedRowKeys([]);
        } finally {
            setMarkingBranchTransfer(false);
        }
    };

    const toggleBranchTransferRow = (rowKey: string, checked: boolean) => {
        setBranchTransferModal((current) => {
            const selectedRowKeys = checked
                ? Array.from(new Set([...current.selectedRowKeys, rowKey]))
                : current.selectedRowKeys.filter((key) => key !== rowKey);
            const selected = new Set(selectedRowKeys);
            const courierRows = branchTransferRows.filter((row: any) => selected.has(String(row?._id || row?.key || "")) && row?.paqueteria && current.mode && isDeliveryCostApplicable(row, current.mode));
            const onlyCourierRows = branchTransferRows.every((row: any) => Boolean(row?.paqueteria));
            return { ...current, selectedRowKeys, totalDeliveryCost: onlyCourierRows ? Number(courierRows.reduce((sum: number, row: any) => sum + Number(row?.paqueteria_pricing_snapshot?.tarifa_ruta || 0), 0).toFixed(2)) : current.totalDeliveryCost };
        });
    };

    const fetchShippings = async () => {
        setLoadingTable(true);
        try {
            if (courier) {
                const mapped = courier.rows.map((row: any) => ({ ...row, hora_entrega_acordada: row.fecha_pedido, cliente: row.comprador, telefono_cliente: row.telefono_comprador, carnet_cliente: row.carnet_vendedor, lugar_origen: row.origen_paqueteria ? { nombre: courier.company?.nombre } : row.origen_sucursal, lugar_entrega: row.destino_paqueteria ? courier.company?.nombre : row.destino_sucursal?.nombre || row.sucursal?.nombre || row.lugar_entrega }));
                const filtered = mapped.filter((row: any) => (!selectedLocation || row.lugar_entrega === selectedLocation) && (!searchCliente || [row.numero_guia, row.comprador, row.telefono_comprador, row.carnet_vendedor, row.vendedor].some((v) => includesNormalized(v, searchCliente))));
                const counts = { todos: filtered.length, listo_para_recoger: filtered.filter((r: any) => r.estado_pedido === READY_FOR_PICKUP_STATUS).length, para_enviar: filtered.filter((r: any) => r.estado_pedido === SEND_TO_BRANCH_STATUS).length, en_camino: filtered.filter((r: any) => r.estado_pedido === IN_TRANSIT_STATUS).length, deliverys: 0, entregado: filtered.filter((r: any) => r.estado_pedido === "Entregado").length };
                const statusMap: Record<string, string> = { "En Espera": READY_FOR_PICKUP_STATUS, para_enviar: SEND_TO_BRANCH_STATUS, en_camino: IN_TRANSIT_STATUS, entregado: "Entregado" };
                const selected = selectedStatus === FILTER_ALL ? filtered : filtered.filter((r: any) => r.estado_pedido === statusMap[selectedStatus]);
                setTabCounts(counts); setTableTotal(selected.length); setShippingData(selected.slice((tablePage - 1) * tablePageSize, tablePage * tablePageSize));
                setSucursal(Array.from(new Set(mapped.map((r: any) => r.lugar_entrega).filter(Boolean))).map((nombre) => ({ _id: nombre, nombre })));
                return;
            }
            const from = dateRange[0] ? moment(dateRange[0]).startOf("day").toISOString() : undefined;
            const to = dateRange[1] ? moment(dateRange[1]).endOf("day").toISOString() : undefined;
            const sellerIdToQuery =
                selectedVendedor && selectedVendedor !== EXTERNAL_VENDOR_FILTER
                    ? selectedVendedor
                    : (!isAdmin && !isOperator ? user?.id_vendedor : undefined);
            const isDeliveryTab = selectedStatus === FILTER_DELIVERIES;
            const destinationMode =
                isDeliveryTab
                    ? "other"
                    : selectedLocation === "other"
                        ? "other"
                        : selectedLocation
                            ? "branch"
                            : "any";
            const destinationQuery =
                isDeliveryTab
                    ? undefined
                    : selectedLocation === "other"
                        ? otherLocation.trim() || undefined
                        : selectedLocation || undefined;
            const commonParams = {
                from,
                to,
                currentBranchId: currentSucursalId || undefined,
                sellerId:
                    selectedVendedor === EXTERNAL_VENDOR_FILTER
                        ? EXTERNAL_VENDOR_FILTER
                        : sellerIdToQuery,
                client: searchCliente.trim() || undefined,
                externalSellerSearch:
                    selectedVendedor === EXTERNAL_VENDOR_FILTER
                        ? externalSellerSearch.trim() || undefined
                        : undefined,
            };
            const shouldRefreshDeliveryCount = lastDeliveryCountFilterKeyRef.current !== deliveryCountFilterKey;

            const [dashboardData, deliveryDashboardData] = await Promise.all([
                getShippingDashboardListAPI({
                    page: tablePage,
                    limit: tablePageSize,
                    tab: isDeliveryTab ? FILTER_ALL : selectedStatus,
                    ...commonParams,
                    destinationMode: destinationMode as "any" | "branch" | "other",
                    destinationQuery,
                }),
                shouldRefreshDeliveryCount
                    ? getShippingDashboardListAPI({
                        page: 1,
                        limit: 1,
                        tab: FILTER_ALL,
                        ...commonParams,
                        destinationMode: "other",
                        destinationQuery: undefined,
                    })
                    : Promise.resolve(null)
            ]);

            const rows = Array.isArray(dashboardData?.rows) ? dashboardData.rows : [];
            setShippingData(rows);
            setTabCounts((prev) => ({
                todos: Number(dashboardData?.counts?.todos || 0),
                listo_para_recoger: Number(dashboardData?.counts?.listo_para_recoger || 0),
                para_enviar: Number(dashboardData?.counts?.para_enviar || 0),
                en_camino: Number(dashboardData?.counts?.en_camino || 0),
                deliverys: shouldRefreshDeliveryCount
                    ? Number(deliveryDashboardData?.total || deliveryDashboardData?.counts?.todos || 0)
                    : prev.deliverys,
                entregado: Number(dashboardData?.counts?.entregado || 0),
            }));
            setTableTotal(Number(dashboardData?.total || 0));
            if (shouldRefreshDeliveryCount) {
                lastDeliveryCountFilterKeyRef.current = deliveryCountFilterKey;
            }
        } catch (error) {
            console.error("Error fetching shipping data:", error);
        } finally {
            setLoadingTable(false);
        }
    };
    const getFilteredVendedores = () => {
        const vendedoresDisponiblesSet = new Set(globalVendorIds.map(String));
        return vendedores.filter((vendedor: any) => vendedoresDisponiblesSet.has(String(vendedor._id)));
    };
    const hasExternalInCurrentStatus = () => canManageExternal;


    const filterByLocationAndDate = (data: any) => data;
    /* Legacy local filter kept only as reference while dashboard pagination is server-side.
        return data.filter((pedido: any) => {
            const isOtherLocation = selectedLocation === 'other';
            const isExternal = !!pedido.is_external;
            const lugarEntregaLower = String(pedido.lugar_entrega || "").toLowerCase();

            const matchesLocation = isExternal
                ? (isOtherLocation
                    ? (!otherLocation || lugarEntregaLower.includes(otherLocation.toLowerCase()))
                    : (!selectedLocation || lugarEntregaLower.includes(selectedLocation.toLowerCase())))
                : (isOtherLocation
                    ? !sucursal.some((suc) => suc.nombre.toLowerCase() === lugarEntregaLower) &&
                    (!otherLocation || lugarEntregaLower.includes(otherLocation.toLowerCase()))
                    : !selectedLocation || lugarEntregaLower.includes(selectedLocation.toLowerCase()));
            const matchesDateRange =
                dateRange[0] && dateRange[1]
                    ? toSimpleDate(new Date(pedido.hora_entrega_acordada)) >= toSimpleDate(dateRange[0]) &&
                    toSimpleDate(new Date(pedido.hora_entrega_acordada)) <= toSimpleDate(dateRange[1])
                    : true;
            // Lógica actualizada para el filtro de vendedor
            const matchesVendedor = (isAdmin || isOperator)
                ? (isExternal
                    ? (selectedVendedor === EXTERNAL_VENDOR_FILTER || selectedVendedor === "Todos" || !selectedVendedor)
                    : (selectedVendedor === "Todos" || !selectedVendedor
                        ? true
                        : selectedVendedor === EXTERNAL_VENDOR_FILTER
                            ? false
                            : (pedido.venta?.some((v: any) => {
                                const vendedorId = typeof v.vendedor === 'object' ? v.vendedor._id : v.vendedor;
                                return vendedorId === selectedVendedor || v.id_vendedor === selectedVendedor;
                            }) ||
                                pedido.productos_temporales?.some((p: any) => p.id_vendedor === selectedVendedor))))
                : (!isExternal && (
                    pedido.venta?.some((v: any) => {
                        const vendedorId = typeof v.vendedor === 'object' ? v.vendedor._id : v.vendedor;
                        return v.id_vendedor === user?.id_vendedor || vendedorId === user?.id_vendedor;
                    }) ||
                    pedido.productos_temporales?.some((p: any) => p.id_vendedor === user?.id_vendedor)
                ));

            const searchValue = searchCliente.trim().toLowerCase();
            const matchesCliente = !searchValue || [
                pedido.cliente,
                pedido.telefono_cliente,
                pedido.carnet_cliente,
                pedido.numero_guia,
            ].some((value: any) => includesNormalized(value, searchValue));

            return matchesLocation && matchesDateRange && matchesVendedor && matchesCliente;
        });
    */
    useEffect(() => {
        if (isVendedor && user?.id_vendedor) {
            setSelectedVendedor(user.id_vendedor);
        }
    }, [isVendedor, user]);

    useEffect(() => {
        const handleResize = () => setIsMobile(window.innerWidth < 640);
        handleResize();
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    useEffect(() => {
        const intervalId = window.setInterval(() => {
            setStatusNow(moment().tz("America/La_Paz"));
        }, 60000);

        return () => window.clearInterval(intervalId);
    }, []);

    useEffect(() => {
        setMobilePage(1);
        setTablePage(1);
        setSelectedRowKeys([]);
    }, [selectedStatus, selectedLocation, otherLocation, dateRange, selectedVendedor, externalSellerSearch, searchCliente]);

    useEffect(() => {
        if (branchTransferMode) {
            void loadBranchTransferRows(branchTransferMode);
            return;
        }

        branchTransferFetchRef.current += 1;
        setBranchTransferRows([]);
        setBranchTransferLoading(false);
        setBranchTransferError("");
        setBranchTransferModal((current) => ({
            ...current,
            open: false,
            mode: null,
            selectedRowKeys: [],
        }));
    }, [branchTransferMode, selectedLocation, otherLocation, dateRange, selectedVendedor, externalSellerSearch, searchCliente, currentSucursalId, refreshKey, isCourier ? courier?.rows : undefined]);

    const toggleStatus = () => {
        setSelectedStatus(prev => prev === 'entregado' ? 'En Espera' : 'entregado');
    };

    const columns = [
        {
            title: 'Fecha Pedido',
            dataIndex: 'hora_entrega_acordada',
            key: 'hora_entrega_acordada',
            render: (text: string) => formatShippingDate(text),
            sorter: (a: any, b: any) =>
                getShippingDateSortValue(a.hora_entrega_acordada) -
                getShippingDateSortValue(b.hora_entrega_acordada),
            sortOrder,
            onHeaderCell: () => ({
                onClick: () => {
                    setSortOrder(prev => (prev === 'ascend' ? 'descend' : 'ascend'));
                },
            }),
        },
        {
            title: 'Guia',
            dataIndex: 'numero_guia',
            key: 'numero_guia',
            render: (value: any) => value || '-',
        },
        {
            title: 'Lugar de Origen',
            dataIndex: 'lugar_origen',
            key: 'lugar_origen',
            render: (_: any, record: any) => {
                const lugar = record.lugar_origen;
                if (typeof lugar === 'object' && lugar !== null) {
                    return lugar.nombre || '—';
                }
                const suc = sucursal.find((s) => s._id === lugar || s._id === record.id_sucursal);
                return suc?.nombre || '—';
            }
        },
        {
            title: 'Lugar de entrega',
            dataIndex: 'lugar_entrega',
            key: 'lugar_entrega'
        },
        {
            title: 'Estado',
            key: 'estado_visual',
            width: 150,
            render: (_: any, record: any) => {
                const statusMeta = getVisualStatusMeta(record, statusNow, isVendedor);

                return (
                    <Tooltip title={statusMeta.tooltip}>
                        <span
                            style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 8,
                                padding: "4px 10px",
                                borderRadius: 999,
                                border: `1px solid ${statusMeta.tone.border}`,
                                background: statusMeta.tone.background,
                                color: statusMeta.tone.text,
                                fontSize: 12,
                                fontWeight: 600,
                                whiteSpace: "nowrap",
                            }}
                        >
                            <span
                                className={statusMeta.isVisualOnly ? "animate-pulse" : ""}
                                style={{
                                    width: 8,
                                    height: 8,
                                    borderRadius: "50%",
                                    background: statusMeta.tone.dot,
                                    flexShrink: 0,
                                }}
                            />
                            {statusMeta.label}
                        </span>
                    </Tooltip>
                );
            }
        },
        {
            title: 'Vendedor',
            dataIndex: 'vendedor',
            key: 'vendedor',
            render: (_: any, record: any) => {
                if (isCourier) return record.vendedor || 'Sin vendedor';
                if (record.is_external) {
                    if (String(record?.service_origin || "") === "simple_package") {
                        return record?.vendedor || 'Sin vendedor';
                    }
                    return <span style={{ color: '#cf1322', fontWeight: 700 }}>Externo</span>;
                }

                const vendedoresUnicos = new Map();

                // 1. De ventas normales
                (record.venta || []).forEach((v: any) => {
                    if (v.vendedor) {
                        vendedoresUnicos.set(v.vendedor._id, `${v.vendedor.nombre} ${v.vendedor.apellido}`);
                    } else if (v.id_vendedor) {
                        const vend = vendedores.find(vend => vend._id === v.id_vendedor);
                        if (vend) {
                            vendedoresUnicos.set(vend._id, `${vend.nombre} ${vend.apellido}`);
                        }
                    }
                });

                // 2. De productos temporales
                (record.productos_temporales || []).forEach((p: any) => {
                    const vend = vendedores.find(vend => vend._id === p.id_vendedor);
                    if (vend) {
                        vendedoresUnicos.set(vend._id, `${vend.nombre} ${vend.apellido}`);
                    }
                });

                const vendedorArray = Array.from(vendedoresUnicos.values());

                if (vendedorArray.length === 0) return 'Sin vendedor';
                if (vendedorArray.length <= 3) return vendedorArray.join(', ');

                return (
                    <>
                        {vendedorArray.slice(0, 2).join(', ')}{' '}
                        <span style={{ color: '#1890ff', cursor: 'pointer' }} title={vendedorArray.join(', ')}>
                            +{vendedorArray.length - 2} más
                        </span>
                    </>
                );
            }
        },
        {
            title: 'Canal',
            key: 'origen_pedido',
            render: (_: any, record: any) =>
                record?.origen_pedido === "catalogo"
                    ? <span style={{ color: "#0958d9", background: "#e6f4ff", border: "1px solid #91caff", borderRadius: 999, padding: "3px 9px", fontWeight: 700 }}>Catalogo</span>
                    : <span>Interno</span>,
        },
        {
            title: 'Cliente',
            dataIndex: 'cliente',
            key: 'cliente',
        },
        {
            title: 'Celular',
            dataIndex: 'telefono_cliente',
            key: 'telefono_cliente',
            render: (value: any) => value || '—',
        },
        {
            title: 'Carnet',
            dataIndex: 'carnet_cliente',
            key: 'carnet_cliente',
            render: (value: any) => value || '—',
        },
        {
            title: 'Acciones',
            key: 'catalog_actions',
            render: (_: any, record: any) =>
                courier ? <span onClick={(event) => event.stopPropagation()}>{courier.renderActions(record)}</span> :
                record?.origen_pedido === "catalogo" && isWaitingStatus(record?.estado_pedido) && canManageExternal ? (
                    <Button
                        danger
                        loading={rejectingCatalogOrderId === String(record._id)}
                        onClick={(event) => {
                            event.stopPropagation();
                            let reason = "";
                            Modal.confirm({
                                title: "Rechazar pedido de catalogo",
                                content: (
                                    <Input
                                        placeholder="Motivo del rechazo"
                                        onChange={(inputEvent) => { reason = inputEvent.target.value; }}
                                    />
                                ),
                                okText: "Rechazar",
                                okButtonProps: { danger: true },
                                cancelText: "Cancelar",
                                onOk: async () => {
                                    setRejectingCatalogOrderId(String(record._id));
                                    try {
                                        const result = await rejectCatalogOrderAPI(String(record._id), reason);
                                        if (!result?.success) throw new Error(result?.message || "No se pudo rechazar");
                                        message.success("Pedido rechazado y notificado al catalogo");
                                        await fetchShippings();
                                    } catch (error: any) {
                                        message.error(error?.message || "No se pudo rechazar el pedido");
                                    } finally {
                                        setRejectingCatalogOrderId("");
                                    }
                                },
                            });
                        }}
                    >
                        Rechazar
                    </Button>
                ) : null,
        },
    ];
    const visibleColumns = columns.filter(Boolean);

    const openShippingDetail = async (record: any) => {
        if (isCourier) { setSelectedExternalShipping(record); setIsExternalInfoVisible(true); return; }
        if (record.is_external) {
            const fullExternal = await getExternalSaleByIdAPI(record._id);
            if (fullExternal?.success === false) {
                message.error(fullExternal.message || "No se pudo cargar la entrega externa");
                return;
            }
            setSelectedExternalShipping(fullExternal);
            setIsExternalInfoVisible(true);
            return;
        }
        const fullShipping = await getShippingByIdAPI(record._id);
        console.log("Pedido completo con ventas:", fullShipping);
        setSelectedShipping(fullShipping);
        setIsModalVisible(true);
    };

    const fetchSucursal = async () => {
        try {
            const response = await getSucursalsBasicAPI();
            setSucursal(Array.isArray(response) ? response : []);
        } catch (error) {
            message.error('Error al obtener las sucursales');
        }
    };

    useEffect(() => {
        if (!isCourier) fetchSucursal();
    }, [isCourier]);

    useEffect(() => {
        fetchShippings();
    }, [
        refreshKey,
        canManageExternal,
        currentSucursalId,
        selectedStatus,
        tablePage,
        tablePageSize,
        selectedLocation,
        otherLocation,
        dateRange,
        selectedVendedor,
        externalSellerSearch,
        searchCliente,
        user?.id_vendedor,
        isCourier ? courier?.rows : sucursal.length
    ]);
    useEffect(() => {
        if (isCourier) return;
        const fetchVendedores = async () => {
            try {
                const response = await getSellersBasicAPI();
                setVendedores(Array.isArray(response) ? response : []);
            } catch (error) {
                message.error("Error al obtener vendedores");
            }
        };
        fetchVendedores();
    }, [isCourier]);

    useEffect(() => {
        if (isCourier || !(isAdmin || isOperator)) return;

        let cancelled = false;

        const fetchGlobalVendorIds = async () => {
            try {
                const response = await getShippingDashboardListAPI({
                    page: 1,
                    limit: 1,
                    tab: FILTER_ALL,
                    includeGlobalVendorIds: true,
                });

                if (cancelled) return;

                setGlobalVendorIds(
                    Array.isArray(response?.globalVendorIds)
                        ? response.globalVendorIds.map((value: any) => String(value))
                        : []
                );
            } catch (error) {
                console.error("Error al obtener vendedores globales:", error);
            }
        };

        void fetchGlobalVendorIds();

        return () => {
            cancelled = true;
        };
    }, [
        isAdmin,
        isOperator,
        isCourier,
        refreshKey,
    ]);

    useEffect(() => {
        if (!onHeaderActionChange) return;

        if (!canManageExternal) {
            onHeaderActionChange(null);
            return;
        }

        if (selectedStatus === "para_enviar") {
            onHeaderActionChange({
                label: "Enviar sucursal",
                count: branchTransferMode === "send" ? branchTransferRows.length : 0,
                visible: true,
                disabled: branchTransferMode === "send" ? branchTransferRows.length === 0 : true,
                loading: markingBranchTransfer || (branchTransferMode === "send" && branchTransferLoading),
                tone: "orange",
                onClick: () => handleBranchTransfer("send"),
            });
            return;
        }

        if (selectedStatus === "en_camino") {
            onHeaderActionChange({
                label: "Confirmar llegada",
                count: branchTransferMode === "receive" ? branchTransferRows.length : 0,
                visible: true,
                disabled: branchTransferMode === "receive" ? branchTransferRows.length === 0 : true,
                loading: markingBranchTransfer || (branchTransferMode === "receive" && branchTransferLoading),
                tone: "green",
                onClick: () => handleBranchTransfer("receive"),
            });
            return;
        }

        onHeaderActionChange(null);
    }, [
        canManageExternal,
        selectedStatus,
        markingBranchTransfer,
        branchTransferLoading,
        branchTransferRows.length,
        branchTransferMode,
        onHeaderActionChange,
    ]);

    useEffect(() => {
        const closeShippingDemoModals = () => {
            setIsExternalCreateVisible(false);
            setBranchTransferModal({ open: false, mode: null, selectedRowKeys: [], totalDeliveryCost: 0, paymentMethod: "2" });
        };
        const openExternalDemoModal = () => setIsExternalCreateVisible(true);
        const openTransferSendDemoModal = () =>
            setBranchTransferModal({ open: true, mode: "send", selectedRowKeys: [], totalDeliveryCost: 0, paymentMethod: "2" });
        const openTransferReceiveDemoModal = () =>
            setBranchTransferModal({ open: true, mode: "receive", selectedRowKeys: [], totalDeliveryCost: 0, paymentMethod: "2" });

        window.addEventListener("tp-tour-close-shipping-demo-modals", closeShippingDemoModals);
        window.addEventListener("tp-tour-open-external-delivery-modal", openExternalDemoModal);
        window.addEventListener("tp-tour-open-transfer-send-modal", openTransferSendDemoModal);
        window.addEventListener("tp-tour-open-transfer-receive-modal", openTransferReceiveDemoModal);

        return () => {
            window.removeEventListener("tp-tour-close-shipping-demo-modals", closeShippingDemoModals);
            window.removeEventListener("tp-tour-open-external-delivery-modal", openExternalDemoModal);
            window.removeEventListener("tp-tour-open-transfer-send-modal", openTransferSendDemoModal);
            window.removeEventListener("tp-tour-open-transfer-receive-modal", openTransferReceiveDemoModal);
        };
    }, []);
    //console.log("Rol", user?.role?.toLowerCase());
    return (
        <div>
            <style>{`
                @keyframes shippingStatusPanelFade {
                    from {
                        opacity: 0;
                        transform: translateY(6px) scale(0.995);
                    }
                    to {
                        opacity: 1;
                        transform: translateY(0) scale(1);
                    }
                }

                .branch-transfer-modal .ant-modal-content {
                    border-radius: 18px;
                }

                .branch-transfer-modal .ant-modal-body {
                    padding-top: 18px;
                }

                .branch-transfer-scroll {
                    max-height: 260px;
                    overflow: auto;
                    padding-right: 6px;
                    scrollbar-width: thin;
                    scrollbar-color: #94a3b8 #eef2f7;
                }

                .branch-transfer-scroll::-webkit-scrollbar {
                    width: 10px;
                }

                .branch-transfer-scroll::-webkit-scrollbar-track {
                    background: #eef2f7;
                    border-radius: 999px;
                }

                .branch-transfer-scroll::-webkit-scrollbar-thumb {
                    background: linear-gradient(180deg, #94a3b8 0%, #64748b 100%);
                    border-radius: 999px;
                    border: 2px solid #eef2f7;
                }
            `}</style>
            {isCourier && branchTransferMode && <div className="flex justify-end mb-4"><Button type="primary" loading={branchTransferLoading || markingBranchTransfer} disabled={!branchTransferRows.length} onClick={() => void handleBranchTransfer(branchTransferMode)} style={{ background: branchTransferMode === "send" ? "#f97316" : "#16a34a", borderColor: "transparent" }}>{branchTransferMode === "send" ? "Enviar sucursal" : "Confirmar llegada"} ({branchTransferRows.length})</Button></div>}
            <div className="shipping-filter-panel mb-4 bg-white rounded-xl border border-gray-200 p-3" data-tour-id="shipping-filters">
                <div className="shipping-filter-grid">
                {(isAdmin || isOperator) && (
                    <>
                        <Select
                            className="shipping-filter-vendor"
                            placeholder="Vendedores"
                            value={selectedVendedor || undefined}
                            onChange={(value) => {
                                const nextValue = value || "";
                                setSelectedVendedor(nextValue);
                                if (nextValue !== EXTERNAL_VENDOR_FILTER) {
                                    setExternalSellerSearch("");
                                }
                            }}
                            allowClear
                            showSearch
                            filterOption={(input, option) => includesNormalized(option?.children ?? (option as any)?.label, input)}
                        >
                            {hasExternalInCurrentStatus() && (
                                <Option value={EXTERNAL_VENDOR_FILTER}>Externo</Option>
                            )}
                            {getFilteredVendedores().map((vendedor: any) => (
                                <Option key={vendedor._id} value={vendedor._id}>
                                    {vendedor.nombre} {vendedor.apellido}
                                </Option>
                            ))}
                        </Select>
                        {selectedVendedor === EXTERNAL_VENDOR_FILTER && (
                            <Input
                                className="shipping-filter-search"
                                placeholder="Buscar vendedor externo por nombre, carnet o celular..."
                                value={externalSellerSearch}
                                onChange={(e) => setExternalSellerSearch(e.target.value)}
                                allowClear
                            />
                        )}
                    </>
                )}
                <Input
                    className="shipping-filter-search"
                    placeholder="Buscar nombre, carnet, celular o guia..."
                    value={searchCliente}
                    onChange={(e) => setSearchCliente(e.target.value)}
                    allowClear
                />
                <Select
                    className="shipping-filter-destination"
                    placeholder="Sucursal De Destino"
                    onChange={(value) => {
                        setSelectedLocation(value || '');
                        if (value !== 'other') {
                            setOtherLocation('');
                        }
                    }}
                    allowClear
                >
                    {!isCourier && <Option value="other">Otro lugar</Option>}
                    {sucursal.map((suc: any) => (
                        <Option key={suc._id || suc.id_sucursal} value={suc.nombre}>
                            {suc.nombre}
                        </Option>
                    ))}
                </Select>
                {selectedLocation === 'other' && (
                    <Input
                        className="shipping-filter-other"
                        placeholder="Especificar otro lugar"
                        value={otherLocation}
                        onChange={(e) => setOtherLocation(e.target.value)}
                    />
                )}
                {(canManageExternal || isCourier) && (
                    <Tooltip title="Registrar entrega externa">
                        <Button
                            data-tour-id="shipping-external-create-button"
                            className="shipping-filter-action shipping-filter-create"
                            type="primary"
                            icon={<span className="inline-flex items-center gap-0.5"><InboxOutlined /><ArrowRightOutlined /></span>}
                            onClick={() => courier ? courier.onCreate() : setIsExternalCreateVisible(true)}
                            style={{ height: 46, borderRadius: 10, fontWeight: 700 }}
                        >
                            Externos
                        </Button>
                    </Tooltip>
                )}
                {canManageExternal && (
                    <Tooltip title="Gestionar paquetes del servicio">
                        <Button
                            className="shipping-filter-action shipping-filter-packages"
                            type="default"
                            icon={<InboxOutlined />}
                            onClick={() => setIsSimplePackageManagerVisible(true)}
                            style={{ height: 46, borderRadius: 10, fontWeight: 700 }}
                        >
                            Paquetes
                        </Button>
                    </Tooltip>
                )}
                {canManageExternal && selectedStatus !== "entregado" && (
                    <Tooltip title="Marcar entregas simples o externas como retiradas por el vendedor">
                        <Button
                            className="shipping-filter-action shipping-filter-withdrawal"
                            type="default"
                            onClick={handleMarkSellerWithdrawal}
                            loading={markingSellerWithdrawal}
                            disabled={!selectedSellerWithdrawalCount}
                            style={{ height: 46, borderRadius: 10, fontWeight: 700 }}
                        >
                            Retiro vendedor{selectedSellerWithdrawalCount ? ` (${selectedSellerWithdrawalCount})` : ""}
                        </Button>
                    </Tooltip>
                )}
                </div>
            </div>

            {/*selectedStatus === 'En Espera' && (
                <>
                    <h2 className="text-mobile-sm xl:text-desktop-3xl text-center mb-4 font-bold">En Espera</h2>
                    <Table
                        columns={columns}
                        dataSource={filteredEsperaData}
                        pagination={false}
                        scroll={{ x: "max-content" }}
                        onRow={(record) => ({
                            onClick: async () => {
                                const fullShipping = await getShippingByIdAPI(record._id);
                                console.log("📦 Pedido completo con ventas:", fullShipping);
                                setSelectedShipping(fullShipping);
                                setIsModalVisible(true);
                            },
                        })}
                    />
                </>
            )*/}

            {/*selectedStatus === 'entregado' && (
                <>
                    <h2 className="text-mobile-sm xl:text-desktop-3xl text-center mb-4 font-bold">Entregado</h2>
                    <Table
                        columns={columns}
                        dataSource={filteredEntregadoData}
                        pagination={false}
                        scroll={{ x: "max-content" }}
                        onRow={(record) => ({
                            onClick: async () => {
                                const fullShipping = await getShippingByIdAPI(record._id);
                                console.log("📦 Pedido completo con ventas:", fullShipping);
                                setSelectedShipping(fullShipping);
                                setIsModalVisible(true);
                            },
                        })}
                    />
                </>
            )*/}

            <div className="mb-5 flex justify-center">
                <div
                    style={{
                        display: "flex",
                        flexWrap: isMobile ? "nowrap" : "wrap",
                        overflowX: isMobile ? "auto" : "visible",
                        alignItems: "center",
                        justifyContent: isMobile ? "flex-start" : "center",
                        gap: 10,
                        padding: "10px 14px",
                        paddingBottom: isMobile ? 14 : 10,
                        borderRadius: 999,
                        background: "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)",
                        border: "1px solid #e5e7eb",
                        boxShadow: "0 10px 30px rgba(15, 23, 42, 0.08)",
                    }}
                >
                    <button
                        type="button"
                        onClick={() => setSelectedStatus(FILTER_ALL)}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            borderRadius: 999,
                            padding: "10px 16px",
                            border: selectedStatus === FILTER_ALL ? "1px solid #93c5fd" : "1px solid #d1d5db",
                            background: selectedStatus === FILTER_ALL ? "#eff6ff" : "#ffffff",
                            color: selectedStatus === FILTER_ALL ? "#1d4ed8" : "#111827",
                            fontWeight: 700,
                            boxShadow: selectedStatus === FILTER_ALL ? "0 8px 22px rgba(59, 130, 246, 0.16)" : "none",
                            transform: selectedStatus === FILTER_ALL ? "translateY(-1px)" : "translateY(0)",
                            transition: "all 220ms ease",
                        }}
                    >
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: selectedStatus === FILTER_ALL ? "#2563eb" : "#9ca3af", transition: "all 220ms ease" }} />
                        <span>Todos</span>
                        {allCount > 0 && (
                            <span style={{ borderRadius: 999, padding: "2px 8px", background: selectedStatus === FILTER_ALL ? "#dbeafe" : "#f3f4f6", fontSize: 12, transition: "all 220ms ease" }}>
                                {allCount}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => setSelectedStatus('En Espera')}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            borderRadius: 999,
                            padding: "10px 16px",
                            border: selectedStatus === "En Espera" ? "1px solid #93c5fd" : "1px solid #d1d5db",
                            background: selectedStatus === "En Espera" ? "#eff6ff" : "#ffffff",
                            color: selectedStatus === "En Espera" ? "#1d4ed8" : "#111827",
                            fontWeight: 700,
                            boxShadow: selectedStatus === "En Espera" ? "0 8px 22px rgba(59, 130, 246, 0.16)" : "none",
                            transform: selectedStatus === "En Espera" ? "translateY(-1px)" : "translateY(0)",
                            transition: "all 220ms ease",
                        }}
                    >
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: selectedStatus === "En Espera" ? "#2563eb" : "#9ca3af", transition: "all 220ms ease" }} />
                        <span>Listo para recoger</span>
                        {readyForPickupCount > 0 && (
                            <span style={{ borderRadius: 999, padding: "2px 8px", background: selectedStatus === "En Espera" ? "#dbeafe" : "#f3f4f6", fontSize: 12, transition: "all 220ms ease" }}>
                                {readyForPickupCount}
                            </span>
                        )}
                    </button>

                    <button
                        data-tour-id="shipping-status-send"
                        type="button"
                        onClick={() => setSelectedStatus('para_enviar')}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            borderRadius: 999,
                            padding: "10px 16px",
                            border: selectedStatus === "para_enviar" ? "1px solid #93c5fd" : "1px solid #d1d5db",
                            background: selectedStatus === "para_enviar" ? "#eff6ff" : "#ffffff",
                            color: selectedStatus === "para_enviar" ? "#1d4ed8" : "#111827",
                            fontWeight: 700,
                            boxShadow: selectedStatus === "para_enviar" ? "0 8px 22px rgba(59, 130, 246, 0.16)" : "none",
                            transform: selectedStatus === "para_enviar" ? "translateY(-1px)" : "translateY(0)",
                            transition: "all 220ms ease",
                        }}
                    >
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: selectedStatus === "para_enviar" ? "#2563eb" : "#9ca3af", transition: "all 220ms ease" }} />
                        <span>{pendingSendLabel}</span>
                        {pendingSendCount > 0 && (
                            <span style={{ borderRadius: 999, padding: "2px 8px", background: selectedStatus === "para_enviar" ? "#dbeafe" : "#f3f4f6", fontSize: 12, transition: "all 220ms ease" }}>
                                {pendingSendCount}
                            </span>
                        )}
                    </button>

                    <button
                        data-tour-id="shipping-status-transit"
                        type="button"
                        onClick={() => setSelectedStatus('en_camino')}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            borderRadius: 999,
                            padding: "10px 16px",
                            border: selectedStatus === "en_camino" ? "1px solid #fdba74" : "1px solid #d1d5db",
                            background: selectedStatus === "en_camino" ? "#fff7ed" : "#ffffff",
                            color: selectedStatus === "en_camino" ? "#c2410c" : "#111827",
                            fontWeight: 700,
                            boxShadow: selectedStatus === "en_camino" ? "0 8px 22px rgba(249, 115, 22, 0.16)" : "none",
                            transform: selectedStatus === "en_camino" ? "translateY(-1px)" : "translateY(0)",
                            transition: "all 220ms ease",
                            flex: "0 0 auto",
                        }}
                    >
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: selectedStatus === "en_camino" ? "#f97316" : "#9ca3af", transition: "all 220ms ease" }} />
                        <span>En camino</span>
                        {inTransitCount > 0 && (
                            <span style={{ borderRadius: 999, padding: "2px 8px", background: selectedStatus === "en_camino" ? "#ffedd5" : "#f3f4f6", fontSize: 12, transition: "all 220ms ease" }}>
                                {inTransitCount}
                            </span>
                        )}
                    </button>

                    {!isCourier && <button
                        type="button"
                        onClick={() => setSelectedStatus(FILTER_DELIVERIES)}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            borderRadius: 999,
                            padding: "10px 16px",
                            border: selectedStatus === FILTER_DELIVERIES ? "1px solid #c4b5fd" : "1px solid #d1d5db",
                            background: selectedStatus === FILTER_DELIVERIES ? "#f5f3ff" : "#ffffff",
                            color: selectedStatus === FILTER_DELIVERIES ? "#6d28d9" : "#111827",
                            fontWeight: 700,
                            boxShadow: selectedStatus === FILTER_DELIVERIES ? "0 8px 22px rgba(124, 58, 237, 0.16)" : "none",
                            transform: selectedStatus === FILTER_DELIVERIES ? "translateY(-1px)" : "translateY(0)",
                            transition: "all 220ms ease",
                            flex: "0 0 auto",
                        }}
                    >
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: selectedStatus === FILTER_DELIVERIES ? "#7c3aed" : "#9ca3af", transition: "all 220ms ease" }} />
                        <span>Deliverys</span>
                        {deliveriesCount > 0 && (
                            <span style={{ borderRadius: 999, padding: "2px 8px", background: selectedStatus === FILTER_DELIVERIES ? "#ede9fe" : "#f3f4f6", fontSize: 12, transition: "all 220ms ease" }}>
                                {deliveriesCount}
                            </span>
                        )}
                    </button>}

                    <button
                        type="button"
                        onClick={() => setSelectedStatus('entregado')}
                        style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 8,
                            borderRadius: 999,
                            padding: "10px 16px",
                            border: selectedStatus === "entregado" ? "1px solid #86efac" : "1px solid #d1d5db",
                            background: selectedStatus === "entregado" ? "#f0fdf4" : "#ffffff",
                            color: selectedStatus === "entregado" ? "#15803d" : "#111827",
                            fontWeight: 700,
                            boxShadow: selectedStatus === "entregado" ? "0 8px 22px rgba(34, 197, 94, 0.16)" : "none",
                            transform: selectedStatus === "entregado" ? "translateY(-1px)" : "translateY(0)",
                            transition: "all 220ms ease",
                            flex: "0 0 auto",
                        }}
                    >
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: selectedStatus === "entregado" ? "#22c55e" : "#9ca3af", transition: "all 220ms ease" }} />
                        <span>Entregado</span>
                        {deliveredCount > 0 && (
                            <span style={{ borderRadius: 999, padding: "2px 8px", background: selectedStatus === "entregado" ? "#dcfce7" : "#f3f4f6", fontSize: 12, transition: "all 220ms ease" }}>
                                {deliveredCount}
                            </span>
                        )}
                    </button>
                </div>
            </div>

            <div className="hidden flex items-center justify-center gap-3 mb-4">
                <h2
                    className={`
            text-mobile-sm xl:text-desktop-3xl font-bold
            transition-all duration-300
            ${selectedStatus === 'En Espera' ? 'text-blue-700' : 'text-green-700'}
        `}
                >
                    {selectedStatus === 'En Espera' ? 'Listo para recoger' : 'Entregado'}
                </h2>

                <button
                    type="button"
                    onClick={toggleStatus}
                    className={`
            relative flex items-center gap-1 rounded-full border px-3 py-1
            text-xs xl:text-sm font-medium
            transition-all duration-300
            shadow-sm
            ${selectedStatus === 'En Espera'
                        ? 'bg-blue-50 border-blue-300 text-blue-600 hover:bg-blue-100'
                        : 'bg-green-50 border-green-300 text-green-600 hover:bg-green-100'
                    }
        `}
                >
        <span
            className={`
                inline-flex items-center justify-center w-5 h-5 rounded-full
                bg-white/80
                text-[10px]
                transition-transform duration-300
                ${selectedStatus === 'En Espera' ? '' : 'rotate-180'}
            `}
        >
            ⇆
        </span>
                    <span>
            {selectedStatus === 'En Espera' ? 'Ver entregados' : 'Ver listos para recoger'}
        </span>
                </button>
            </div>

            <div key={selectedStatus} style={{ animation: "shippingStatusPanelFade 220ms ease" }}>
            {isMobile && (
                <div className="shipping-mobile-list">
                    {currentRows.map((record: any) => {
                        const statusMeta = getVisualStatusMeta(record, statusNow, isVendedor);
                        return (
                            <div key={record.key || record._id}><button
                                type="button"
                                className="shipping-mobile-card"
                                onClick={() => openShippingDetail(record)}
                            >
                                <div className="shipping-mobile-card-header">
                                    <strong>{record.cliente || "Sin cliente"}</strong>
                                    <span
                                        style={{
                                            borderColor: statusMeta.tone.border,
                                            background: statusMeta.tone.background,
                                            color: statusMeta.tone.text,
                                        }}
                                    >
                                        {statusMeta.label}
                                    </span>
                                </div>
                                <div className="shipping-mobile-grid">
                                    <span>Fecha</span>
                                    <strong>{formatShippingDate(record.hora_entrega_acordada)}</strong>
                                    <span>Guia</span>
                                    <strong>{record.numero_guia || "-"}</strong>
                                    <span>Destino</span>
                                    <strong>{record.lugar_entrega || "-"}</strong>
                                    <span>Celular</span>
                                    <strong>{record.telefono_cliente || "-"}</strong>
                                    <span>Vendedor</span>
                                    <strong>{(() => {
                                        if (record.vendedor) return record.vendedor;
                                        if (record.is_external) return "Externo";
                                        const names = new Set<string>();
                                        [...(record.venta || []), ...(record.productos_temporales || [])].forEach((item: any) => {
                                            const embedded = item.vendedor && typeof item.vendedor === "object" ? item.vendedor : null;
                                            const id = embedded?._id || item.id_vendedor || item.vendedor;
                                            const seller = embedded || vendedores.find((v: any) => String(v._id) === String(id));
                                            const name = [seller?.nombre, seller?.apellido].filter(Boolean).join(" ");
                                            if (name) names.add(name);
                                        });
                                        return Array.from(names).join(", ") || "Sin vendedor";
                                    })()}</strong>
                                </div>
                            </button>{courier && <div className="flex flex-wrap gap-2 py-2">{courier.renderActions(record)}</div>}</div>
                        );
                    })}
                    <Pagination
                        className="shipping-mobile-pagination"
                        current={tablePage}
                        pageSize={tablePageSize}
                        total={tableTotal}
                        showSizeChanger={false}
                        onChange={(page) => setTablePage(page)}
                        size="small"
                    />
                </div>
            )}
            <Table
                className="shipping-desktop-table"
                loading={loadingTable}
                columns={visibleColumns}
                rowKey={(record: any) => record.key || record._id}
                dataSource={currentRows}
                pagination={{
                    current: tablePage,
                    pageSize: tablePageSize,
                    total: tableTotal,
                    showSizeChanger: true,
                    pageSizeOptions: ["15", "30", "50", "100"],
                    onChange: (page, pageSize) => {
                        setTablePage(page);
                        setTablePageSize(pageSize);
                    }
                }}
                rowSelection={
                    canManageExternal && selectedStatus !== "entregado"
                        ? {
                            selectedRowKeys,
                            onChange: (keys) => {
                                setSelectedRowKeys(keys);
                            },
                            getCheckboxProps: (record: any) => ({
                                disabled: !isSellerWithdrawalCandidate(record),
                            }),
                        }
                        : undefined
                }
                scroll={{ x: "max-content" }}
                onRow={(record) => ({
                    onClick: async () => {
                        if (isCourier) { void openShippingDetail(record); return; }
                        if ((record as any).is_external) {
                            const fullExternal = await getExternalSaleByIdAPI((record as any)._id);
                            if (fullExternal?.success === false) {
                                message.error(fullExternal.message || "No se pudo cargar la entrega externa");
                                return;
                            }
                            setSelectedExternalShipping(fullExternal);
                            setIsExternalInfoVisible(true);
                            return;
                        }
                        const fullShipping = await getShippingByIdAPI(record._id);
                        console.log("📦 Pedido completo con ventas:", fullShipping);
                        setSelectedShipping(fullShipping);
                        setIsModalVisible(true);
                    },
                })}
            />


            <Modal
                className="branch-transfer-modal"
                open={branchTransferModal.open}
                title={branchTransferModal.mode === "send" ? "Confirmar envio entre sucursales" : "Confirmar llegada a sucursal destino"}
                onCancel={closeBranchTransferModal}
                onOk={submitBranchTransfer}
                okText={branchTransferModal.mode === "send" ? "Marcar enviado" : "Confirmar llegada"}
                cancelText="Cancelar"
                confirmLoading={markingBranchTransfer}
                okButtonProps={{ disabled: branchTransferLoading || branchTransferRows.length === 0 || markingBranchTransfer }}
                destroyOnClose
                width={960}
            >
                <div className="space-y-4" data-tour-id="shipping-transfer-modal">
                    {branchTransferError ? (
                        <Alert
                            type="error"
                            showIcon
                            message="No se pudo completar la operación"
                            description={branchTransferError}
                        />
                    ) : null}

                    <div className="rounded-2xl bg-slate-50 p-4">
                        <div className="text-sm text-slate-500">Paquetes seleccionados</div>
                        <div className="text-2xl font-bold text-slate-900">{branchTransferLoading ? "..." : selectedBranchTransferRows.length}</div>
                        <div className="mt-1 text-sm text-slate-600">
                            {branchTransferModal.mode === "send"
                                ? "Se marcarán como saliendo hacia la sucursal destino."
                                : "Se confirmará su llegada y el cliente podrá retirarlo."}
                        </div>
                    </div>

                    <div className="rounded-2xl border border-slate-200 p-3">
                        <div className="text-xs uppercase tracking-wide text-slate-500">Paquetes detectados</div>
                        <div className="branch-transfer-scroll mt-2 text-sm text-slate-700">
                            {branchTransferLoading ? (
                                <div className="flex min-h-[180px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8">
                                    <div className="text-center">
                                        <Spin size="large" />
                                        <div className="mt-4 text-sm font-medium text-slate-700">Cargando paquetes</div>
                                        <div className="mt-1 text-xs text-slate-500">Buscando en todas las páginas del filtro actual</div>
                                    </div>
                                </div>
                            ) : branchTransferRows.length ? (
                                branchTransferRows.map((row: any, index: number) => (
                                    <div
                                        key={String(row?._id || index)}
                                        className={`flex items-start justify-between gap-3 rounded-xl border px-3 py-3 transition ${
                                            branchTransferModal.selectedRowKeys.includes(String(row?._id || row?.key || ""))
                                                ? "border-blue-200 bg-blue-50/60"
                                                : "border-slate-100 bg-white"
                                        }`}
                                    >
                                        <label className="flex flex-1 items-start gap-3 cursor-pointer">
                                            <Checkbox
                                                checked={branchTransferModal.selectedRowKeys.includes(String(row?._id || row?.key || ""))}
                                                onChange={(event) => toggleBranchTransferRow(String(row?._id || row?.key || ""), event.target.checked)}
                                            />
                                            <div>
                                                <div className="font-medium">{row?.cliente || row?.comprador || "Sin cliente"}</div>
                                                <div className="text-xs text-slate-500">{row?.numero_guia || row?._id || "Sin guia"}</div>
                                            </div>
                                        </label>
                                        <div className="text-xs font-medium text-orange-600">{row?.lugar_entrega || "Sucursal"}</div>
                                    </div>
                                ))
                            ) : (
                                <div className="flex min-h-[140px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-sm text-slate-500">
                                    No hay paquetes para mostrar
                                </div>
                            )}
                        </div>
                    </div>

                    {!isCourier && selectedBranchTransferRows.some((row: any) => row?.paqueteria && !row?.paqueteria_pricing_snapshot?.paga_delivery) && <Alert type="warning" showIcon message="Hay paquetes anteriores sin responsable de delivery registrado. No se incluirá su costo automáticamente." />}
                    {!isCourier && selectedCostRows.length > 0 && <><div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-2xl border border-slate-200 p-3">
                            <div className="text-xs uppercase tracking-wide text-slate-500">Costo total</div>
                            <div className="mt-1 text-lg font-semibold text-slate-900">Bs. {Number(branchTransferModal.totalDeliveryCost || 0).toFixed(2)}</div>
                        </div>
                        <div className="rounded-2xl border border-slate-200 p-3">
                            <div className="text-xs uppercase tracking-wide text-slate-500">Promedio por paquete</div>
                            <div className="mt-1 text-lg font-semibold text-slate-900">Bs. {(Number(branchTransferModal.totalDeliveryCost || 0) / selectedCostRows.length).toFixed(2)}</div>
                        </div>
                        <div className="rounded-2xl border border-slate-200 p-3">
                            <div className="text-xs uppercase tracking-wide text-slate-500">Impacto</div>
                            <div className="mt-1 text-sm font-medium text-slate-700">Se registrará en <code className="rounded bg-slate-100 px-1 py-0.5">costo_delivery</code> y alimentará los reportes.</div>
                        </div>
                    </div>

                    <div>
                        <div className="mb-1 text-sm font-medium text-neutral-700">Costo total del delivery</div>
                        <InputNumber
                            min={0}
                            precision={2}
                            prefix="Bs."
                            style={{ width: "100%" }}
                            value={branchTransferModal.totalDeliveryCost}
                            onChange={(value) =>
                                setBranchTransferModal((current) => ({
                                    ...current,
                                    totalDeliveryCost: Number(value || 0),
                                }))
                            }
                        />
                    </div>

                    <div>
                        <div className="mb-1 text-sm font-medium text-neutral-700">Método de pago</div>
                        <Radio.Group
                            value={branchTransferModal.paymentMethod}
                            onChange={(event) =>
                                setBranchTransferModal((current) => ({
                                    ...current,
                                    paymentMethod: event.target.value,
                                }))
                            }
                        >
                            <Radio.Button value="2">Efectivo</Radio.Button>
                            <Radio.Button value="1">Transferencia o QR</Radio.Button>
                        </Radio.Group>
                    </div></>}
                </div>
            </Modal>

            {!isCourier && <ShippingInfoModal
                visible={isModalVisible && !isModaStatelVisible}
                shipping={selectedShipping}
                sucursals={sucursal} // <-- esta línea es clave
                onClose={() => setIsModalVisible(false)}
                onSave={() => {
                    setIsModalVisible(false);
                    fetchShippings();
                }}
                isAdmin={canManageExternal}

            />}
            </div>

            {isCourier && <ExternalShippingInfoModal courierMode visible={isExternalInfoVisible} externalShipping={selectedExternalShipping} isAdmin={false} canSendGuideWhatsapp={false} onClose={() => { setIsExternalInfoVisible(false); setSelectedExternalShipping(null); }} onSaved={() => { setIsExternalInfoVisible(false); setSelectedExternalShipping(null); courier?.onReload(); }} />}
            {!isCourier && <><ShippingStateModal
                visible={isModaStatelVisible}
                order={selectedShipping}
                onClose={() => {
                    setIsModalStateVisible(false);
                    setIsModalVisible(false);
                }}
                onSave={() => {
                    setIsModalStateVisible(false);
                    fetchShippings();
                }}
                shipping={selectedShipping}
            />

            <ExternalPackagesFormModal
                visible={isExternalCreateVisible}
                currentSucursal={currentSucursal}
                onClose={() => setIsExternalCreateVisible(false)}
                onCreated={() => {
                    setIsExternalCreateVisible(false);
                    fetchShippings();
                }}
            />

            <ExternalShippingInfoModal
                visible={isExternalInfoVisible}
                externalShipping={selectedExternalShipping}
                sucursals={sucursal}
                isAdmin={canManageExternal}
                canViewAnnulledBy={isSuperadminUser(user)}
                canSendGuideWhatsapp={isSuperadminUser(user)}
                onClose={() => {
                    setIsExternalInfoVisible(false);
                    setSelectedExternalShipping(null);
                }}
                onSaved={() => {
                    setIsExternalInfoVisible(false);
                    setSelectedExternalShipping(null);
                    fetchShippings();
                }}
            />
            <SimplePackageManagerModal
                visible={isSimplePackageManagerVisible}
                onClose={() => setIsSimplePackageManagerVisible(false)}
                onChanged={() => {
                    fetchShippings();
                }}
            /></>}
        </div>
    );
};

export default ShippingTable;

