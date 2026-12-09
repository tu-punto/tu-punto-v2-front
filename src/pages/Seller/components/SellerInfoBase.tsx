import {
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  Alert,
  Checkbox,
  Image,
  Input,
  InputNumber,
  message,
  Modal,
  Row,
  Space,
  Tag,
  Table,
  Upload,
} from "antd";
import {
  PlusOutlined,
  PhoneOutlined,
  MailOutlined,
  PercentageOutlined,
  DeleteOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import { useContext, useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";

import {
  getProductsEntryAmount,
  updateEntry,
  deleteEntryProductsAPI,
} from "../../../api/entry";
import {
  getSalesBySellerIdAPI,
  updateSale,
  deleteSalesAPI,
  deleteSaleByIdAPI,
  updateSaleByIdAPI,
} from "../../../api/sales";
import {
  getPaymentProofsBySellerIdAPI,
  getSellerPaymentLimitAPI,
  getSellerAPI,
  getSellerDebtsAPI,
  declineSellerServiceAPI,
  adminDeclineSellerServiceAPI,
  cancelSellerServiceDeclineAPI,
  requestSellerPaymentAPI,
  updateSellerAPI,
  createSellerRecoveryChargeAPI,
} from "../../../api/seller";
import { getSucursalsAPI } from "../../../api/sucursal";
import { getShipingByIdsAPI } from "../../../api/shipping";
import {
  getSellerAccountingSimplePackagesAPI,
  getSellerHistorySimplePackagesAPI,
} from "../../../api/simplePackage";
import { resetSellerPasswordAPI } from "../../../api/user";
import { generateContractAPI, generateServiceOrderAPI, getContractGenerationDownloadAPI, getSellerContractHistoryAPI, getSellerSendDocumentsAPI } from "../../../api/contractDocuments";

import { UserContext } from "../../../context/userContext";

import BranchFields from "./BranchFields";
import SellerToolFields from "./SellerToolFields";
import SellerHeader from "./SellerHeader";
import StatsCards from "./StatsCards";
import SalesSection from "./SalesSection";
import EntryHistorySection from "./EntryHistorySection";
import PaymentProofSection from "./PaymentProofSection";
import ActionButtons from "./ActionButtons";
import SellerDebtTable from "./SellerDebtTable";
import DeclineServiceReasonModal from "../../../components/DeclineServiceReasonModal";
import {
  branchesEnableCommissionService,
  branchesEnableSimplePackageService,
} from "../../../utils/sellerServiceAccess";

const parseSellerDate = (value: any) => {
  if (typeof value === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(value)) {
    const [day, month, year] = value.split("/").map(Number);
    return dayjs(new Date(year, month - 1, day));
  }
  return dayjs(value);
};

const parsePaymentDate = (value: any) => {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return dayjs(value.slice(0, 10));
  }
  return parseSellerDate(value);
};

const formatPaymentDate = (value: any) =>
  value ? parsePaymentDate(value).format("DD/MM/YYYY") : "";

const DECLINE_REASON_LABELS: Record<string, string> = {
  no_lo_que_necesitaba: "El servicio no es lo que necesitaba ahora.",
  costo_alto: "No vendo lo suficiente para justificar el costo.",
  mejor_alternativa: "Encontré una alternativa mejor.",
  entregas_propia: "Prefiero hacer las entregas por mi cuenta.",
  poco_uso: "No utilizaba el servicio lo suficiente.",
  problemas_servicio: "Tuve problemas con el servicio o la atención.",
  problemas_plataforma: "Tuve problemas con la plataforma o la aplicación.",
  pausa_temporal: "Necesito una pausa temporal (volveré más adelante).",
  cerrar_negocio: "Cerraré mi negocio.",
};

const DECLINE_RETURN_LABELS: Record<string, string> = {
  muy_probable: "Muy probable",
  probable: "Probable",
  no_estoy_seguro: "No estoy seguro",
  poco_probable: "Poco probable",
  nunca: "Nunca",
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const SellerInfoPage = ({ visible, onSuccess, onCancel, onRefresh, seller }: any) => {
  const [form] = Form.useForm();

  /* ───── estado global para submit ───── */
  const [loading, setLoading] = useState(false);
  const [sucursales, setSucursales] = useState<any[]>([]);
  const [sucursalesLoaded, setSucursalesLoaded] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  /* datos agregados de sub-componentes */
  const [salesData, setSalesData] = useState<any[]>([]);
  const [deletedSales] = useState<any[]>([]);
  const [entryData, setEntryData] = useState<any[]>([]);
  const [deletedEntryData] = useState<any[]>([]);
  const [paymentProofs, setPaymentProofs] = useState<any[]>([]);
  const [sellerDebts, setSellerDebts] = useState<any[]>([]);
  const [sellerMetrics, setSellerMetrics] = useState<{
    saldo_pendiente: number;
    deuda: number;
    pago_pendiente: number;
  } | null>(null);
  const [sellerDetail, setSellerDetail] = useState<any>(null);
  const [paymentRequest, setPaymentRequest] = useState({
    qr_pago_url: seller?.qr_pago_url || "",
    fecha_solicitud_pago: seller?.fecha_solicitud_pago || null,
    fecha_pago_asignada: seller?.fecha_pago_asignada || null,
  });
  const [paymentRequestModalOpen, setPaymentRequestModalOpen] = useState(false);
  const [paymentAvailability, setPaymentAvailability] = useState<{ amount: number | null; nextDate?: string | null; occupiedDates: string[] } | null>(null);
  const [paymentRequestLoading, setPaymentRequestLoading] = useState(false);
  const [declineServiceModalOpen, setDeclineServiceModalOpen] = useState(false);
  const [adminDeclineServiceModalOpen, setAdminDeclineServiceModalOpen] = useState(false);
  const [recoveryChargeModalOpen, setRecoveryChargeModalOpen] = useState(false);
  const [recoveryChargeLoading, setRecoveryChargeLoading] = useState(false);
  const [declineServiceLoading, setDeclineServiceLoading] = useState(false);
  const [resetPasswordModalOpen, setResetPasswordModalOpen] = useState(false);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetPasswordLoading, setResetPasswordLoading] = useState(false);
  const [deliveryChargesModalOpen, setDeliveryChargesModalOpen] = useState(false);
  const [pickupReceived, setPickupReceived] = useState(Boolean(seller?.declinacion_servicio_retiro_realizado));
  const [pickupObservations, setPickupObservations] = useState(
    String(seller?.declinacion_servicio_retiro_observaciones || "")
  );
  const [pickupSavedAt, setPickupSavedAt] = useState<Date | string | null>(
    seller?.declinacion_servicio_retiro_fecha || null
  );
  const [pickupSaving, setPickupSaving] = useState(false);
  const [declineServiceDate, setDeclineServiceDate] = useState(
    seller?.declinacion_servicio_fecha || null
  );
  const [qrFileList, setQrFileList] = useState<any[]>([]);
  const [recoveryChargeForm] = Form.useForm();
  const [contractForm] = Form.useForm();
  const [serviceOrderForm] = Form.useForm();
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [serviceOrderModalOpen, setServiceOrderModalOpen] = useState(false);
  const [sendDocumentsModalOpen, setSendDocumentsModalOpen] = useState(false);
  const [sendDocuments, setSendDocuments] = useState<any[]>([]);
  const [selectedSendDocumentIds, setSelectedSendDocumentIds] = useState<string[]>([]);
  const [contractLoading, setContractLoading] = useState(false);
  const [contractHistoryOpen, setContractHistoryOpen] = useState(false);
  const [contractHistory, setContractHistory] = useState<any[]>([]);
  const [contractHistoryLoading, setContractHistoryLoading] = useState(false);

  const { user } = useContext(UserContext);
  const isSeller = user?.role === "seller";
  const canManageContracts = user?.role === "admin" || user?.role === "operator";
  const isSuperadmin = user?.is_superadmin === true;
  const activeBranches = (seller?.pago_sucursales || []).filter(
    (branch: any) => branch?.activo !== false
  );
  const hasActiveCommissionService = branchesEnableCommissionService(activeBranches);
  const hasActiveSimplePackageService = branchesEnableSimplePackageService(activeBranches);
  const isExternalSeller = user?.seller_is_external === true || seller?.is_external === true;
  const [serviceFlags, setServiceFlags] = useState({
    hasCommissionService: false,
    hasSimplePackageServiceEnabled: false,
  });
  const showBranchCommission = Form.useWatch("comision_diferente_por_sucursal", form);

  const syncServiceFlags = (branches: any[] = []) => {
    setServiceFlags({
      hasCommissionService: branchesEnableCommissionService(branches),
      hasSimplePackageServiceEnabled: branchesEnableSimplePackageService(branches),
    });
  };

  const buildSellerFormValues = (sellerData: any) => {
    const branches = sellerData?.pago_sucursales?.length
      ? sellerData.pago_sucursales.map((sucursal: any) => ({
          ...sucursal,
          almacenamiento: sucursal.alquiler,
          delivery: 0,
          fecha_ingreso: sucursal.fecha_ingreso ? dayjs(sucursal.fecha_ingreso) : null,
          fecha_salida: sucursal.fecha_salida ? dayjs(sucursal.fecha_salida) : null,
        }))
      : [];

    return {
      telefono: sellerData?.telefono,
      fecha_vigencia: sellerData?.fecha_vigencia ? dayjs(sellerData.fecha_vigencia, "D-M-YYYY") : null,
      mail: sellerData?.mail || "",
      comision_porcentual: sellerData?.comision_porcentual || 0,
      comision_diferente_por_sucursal: sellerData?.comision_diferente_por_sucursal === true,
      amortizacion: sellerData?.amortizacion ?? null,
      precio_paquete: sellerData?.precio_paquete ?? null,
      is_external: sellerData?.is_external === true,
      can_access_seller_dashboard: sellerData?.can_access_seller_dashboard === true,
      can_access_personal_inventory: sellerData?.can_access_personal_inventory === true,
      can_access_stock_alerts: sellerData?.can_access_stock_alerts === true,
      seller_tools_prices: sellerData?.seller_tools_prices || {},
      sucursales: branches,
    };
  };

  /* ───── cargar sucursales y luego todo ───── */
  useEffect(() => {
    if (seller.key) fetchSucursales();
  }, [seller]);

  useEffect(() => {
    if (sucursalesLoaded) {
      fetchSales();
      fetchEntryProducts();
      fetchPaymentProofs(seller.key);
      fetchSellerDebts(seller.key);
    }
  }, [sucursalesLoaded, refreshKey]);

  useEffect(() => {
    const fetchSellerMetrics = async () => {
      if (!seller?.key) return;
      try {
        const detail = await getSellerAPI(String(seller.key));
        if (!detail) {
          setSellerMetrics(null);
          setSellerDetail(null);
          return;
        }

        setSellerDetail(detail);
        // El listado puede estar desactualizado; cargar los permisos desde el
        // detalle sin sobrescribir un cambio que el administrador ya haya hecho.
        ["is_external", "can_access_seller_dashboard", "can_access_personal_inventory", "can_access_stock_alerts"].forEach((field) => {
          if (!form.isFieldTouched(field)) form.setFieldValue(field, detail[field] === true);
        });
        ["dashboard", "inventory", "alerts"].forEach((key) => {
          const field = ["seller_tools_prices", key];
          if (!form.isFieldTouched(field)) form.setFieldValue(field, detail.seller_tools_prices?.[key] ?? null);
        });

        const saldoPendiente = Number(detail.saldo_pendiente ?? 0);
        const deuda = Number(detail.deuda ?? 0);
        const pagoPendiente = Number(detail.pago_pendiente ?? saldoPendiente - deuda);
        const breakdown = (detail as any)?.metrics_breakdown;

        if (breakdown) {
          console.groupCollapsed(
            `[SellerMetrics] ${seller.nombre || ""} ${seller.apellido || ""}`.trim()
          );
          console.log("Totales", breakdown.totals);
          console.table(breakdown.regularSales || []);
          console.table(breakdown.simplePackages || []);
          console.table(breakdown.debts || []);
          console.groupEnd();
        }

        setSellerMetrics({
          saldo_pendiente: Number.isFinite(saldoPendiente) ? saldoPendiente : 0,
          deuda: Number.isFinite(deuda) ? deuda : 0,
          pago_pendiente: Number.isFinite(pagoPendiente) ? pagoPendiente : 0,
        });
      } catch (e) {
        console.error("Error al cargar metricas del vendedor", e);
        setSellerMetrics(null);
      }
    };

    fetchSellerMetrics();
  }, [seller?.key, refreshKey]);

  useEffect(() => {
    const values = buildSellerFormValues(seller);
    form.resetFields();
    form.setFieldsValue(values);
    syncServiceFlags(values.sucursales || []);
    setPaymentRequest({
      qr_pago_url: seller?.qr_pago_url || "",
      fecha_solicitud_pago: seller?.fecha_solicitud_pago || null,
      fecha_pago_asignada: seller?.fecha_pago_asignada || null,
    });
    setDeclineServiceDate(seller?.declinacion_servicio_fecha || null);
    setPickupReceived(Boolean(seller?.declinacion_servicio_retiro_realizado));
    setPickupObservations(String(seller?.declinacion_servicio_retiro_observaciones || ""));
    setPickupSavedAt(seller?.declinacion_servicio_retiro_fecha || null);
  }, [form, seller]);


  /* ─────────── solicitudes ─────────── */
  const fetchSucursales = async () => {
    try {
      setSucursales(await getSucursalsAPI());
      setSucursalesLoaded(true);
    } catch (e) {
      console.error("Error sucursales", e);
    }
  };

  const fetchSellerDebts = async (sellerId: string) => {
    try {
      const res = await getSellerDebtsAPI(sellerId);
      if (res?.success) setSellerDebts(res.data);
    } catch (e) {
      console.error("Error al cargar deudas del vendedor", e);
    }
  };

  const fetchSales = async () => {
    try {
      const [res, simpleRes, simpleHistoryRes] = await Promise.all([
        getSalesBySellerIdAPI(seller.key),
        getSellerAccountingSimplePackagesAPI({ sellerId: String(seller.key) }),
        getSellerHistorySimplePackagesAPI({ sellerId: String(seller.key) }),
      ]);
      const simpleAccountingRows = Array.isArray(simpleRes?.rows) ? simpleRes.rows : [];
      const simpleHistoryRows = Array.isArray(simpleHistoryRes?.rows) ? simpleHistoryRes.rows : [];
      const simplePackagePedidoIds = new Set(
        simpleAccountingRows
          .map((row: any) => String(row?.pedido_ref?._id || row?.pedido_ref || row?._id || "").trim())
          .filter(Boolean)
      );
      const simplePackageIds = new Set(
        simpleAccountingRows
          .map((row: any) => String(row?._id || "").trim())
          .filter(Boolean)
      );
      const regularSales: any[] = Array.isArray(res)
        ? res.filter(
            (sale) =>
              sale.id_pedido.estado_pedido !== "En Espera" &&
              sale.id_pedido.simple_package_order !== true &&
              !simplePackagePedidoIds.has(String(sale?.id_pedido?._id || sale?.id_pedido || "").trim())
          )
        : [];
      const mapSimplePackageRow = (row: any, options?: { historyOnly?: boolean }) => ({
        key: `simple-${row._id}`,
        producto: "Entrega simple",
        nombre_variante: row.descripcion_paquete || "Paquete simple",
        esTemporal: false,
        precio_unitario: Number(
          row.saldo_por_paquete ??
          Math.max(
            0,
            Number(row.saldo_cobrar ?? 0) - Number(row.amortizacion_vendedor ?? 0)
          )
        ),
        cantidad: 1,
        utilidad: 0,
        id_venta: `simple-${row._id}`,
        id_vendedor: seller.key,
        id_pedido: {
          _id: `simple-${row._id}`,
          estado_pedido: row.estado_pedido || "Entregado",
          pagado_al_vendedor: false,
          cargo_delivery: 0,
          adelanto_cliente: 0,
        },
        id_sucursal:
          String(row?.origen_sucursal?._id || row?.origen_sucursal || row?.sucursal || ""),
        deposito_realizado: !!row.deposito_realizado,
        cliente: row.comprador || "",
        fecha_pedido: row.fecha_pedido,
        fecha_creacion: row.fecha_pedido,
        fecha_entrega: row.hora_entrega_real || row.fecha_entrega || row.fecha_pedido,
        tipo: "Simple",
        es_entrega_simple: true,
        historyOnly: options?.historyOnly === true,
        sucursal: row?.origen_sucursal?.nombre || "Sucursal no encontrada",
      });
      const simpleSales: any[] = simpleAccountingRows.map((row: any) =>
        mapSimplePackageRow(row)
      );
      const simpleHistorySales: any[] = simpleHistoryRows
        .filter((row: any) => !simplePackageIds.has(String(row?._id || "").trim()))
        .map((row: any) => ({
          ...mapSimplePackageRow(row, { historyOnly: true }),
          key: `simple-history-${row._id}`,
          id_venta: `simple-history-${row._id}`,
          deposito_realizado: true,
        }));
      const pedidosIds = regularSales.map((s) => s.id_pedido);
      const uniquePedidos = Array.from(new Set(pedidosIds));

      const shipRes =
        uniquePedidos.length > 0
          ? await getShipingByIdsAPI(uniquePedidos.map((pedido) => pedido._id))
          : { success: true, data: [] };

      const finalRegular = regularSales.map((sale) => {
        const lugarEntrega =
          shipRes.success &&
          shipRes.data.find((s: any) => s.id_pedido === sale.id_pedido)
            ?.lugar_entrega;

        const esVenta =
          lugarEntrega &&
          sucursales.some(
            (s) => s.nombre.toLowerCase() === lugarEntrega.toLowerCase()
          );

        return {
          ...sale,
          tipo: esVenta ? "Venta" : "Pedido",
          subtotal: sale.precio_unitario * sale.cantidad,
          comision_porcentual: seller.comision_porcentual || 0,
          esTemporal: Boolean(sale?.esTemporal || sale?.producto?.esTemporal),
          sucursal:
            sucursales.find((s) => s._id === sale.id_sucursal)?.nombre ||
            "Sucursal no encontrada",
          key: `${sale.id_producto}-${sale.fecha_pedido}`,
          fecha_creacion: sale?.id_pedido?.fecha_pedido || sale.fecha_pedido,
          fecha_entrega: sale?.id_pedido?.hora_entrega_real || sale?.id_pedido?.hora_entrega_acordada || sale.hora_entrega_real,
        };
      });

      setSalesData([...finalRegular, ...simpleSales, ...simpleHistorySales]);
    } catch (e) {
      console.error("Error ventas", e);
    }
  };

  const handleUpdateSale = async (id: string, fields: any) => {
    const sucursalId = localStorage.getItem("sucursalId");
    const res = await updateSaleByIdAPI(id, {
      ...fields,
      id_sucursal: sucursalId,
    });
    if (res?.success) {
      message.success("Venta actualizada correctamente");
      await fetchSales(); // Refresca ventas
      onRefresh?.();
    } else {
      message.error("Error al actualizar la venta");
    }
  };

  const handleDeleteSale = async (id: string) => {
    const id_sucursal = localStorage.getItem("sucursalId");
    const res = await deleteSaleByIdAPI(id, id_sucursal);
    if (res?.success) {
      message.success("Venta eliminada correctamente");
      await fetchSales(); // Refresca ventas
      onRefresh?.();
    } else {
      message.error("Error al eliminar la venta");
    }
  };

  const fetchEntryProducts = async () => {
    try {
      const res = await getProductsEntryAmount(seller.key);
      setEntryData(
        res.map((p: any) => ({
          ...p,
          key: p.id_ingreso,
          nombreSucursal:
            sucursales.find((s) => s._id === p.sucursal).nombre ||
            "Sucursal no encontrada",
        }))
      );
    } catch (e) {
      console.error("Error entry", e);
    }
  };

  const fetchPaymentProofs = async (sellerId: string) => {
    try {
      const res = await getPaymentProofsBySellerIdAPI(sellerId);
      setPaymentProofs(Array.isArray(res) ? res : []);
    } catch (e) {
      console.error("Error proofs", e);
    }
  };

  const paymentDateLabel = formatPaymentDate(paymentRequest.fecha_pago_asignada);
  const hasPendingPaymentRequest = Boolean(paymentRequest.fecha_pago_asignada);
  const selectedQrFile = qrFileList?.[0]?.originFileObj;
  const declineReasonLabel = seller?.declinacion_servicio_motivo_principal_otro
    || DECLINE_REASON_LABELS[seller?.declinacion_servicio_motivo_principal || ""]
    || null;
  const declineSourceLabel =
    seller?.declinacion_servicio_origen === "seller"
      ? "Vendedor"
      : seller?.declinacion_servicio_origen === "admin"
      ? "Encargado/Admin"
      : null;
  const serviceEndDate = parseSellerDate(seller?.fecha_vigencia);
  const serviceDeclineDeadline = serviceEndDate.isValid()
    ? serviceEndDate.subtract(5, "day").endOf("day")
    : null;
  const serviceStockPickupDeadline = serviceEndDate.isValid()
    ? serviceEndDate.add(5, "day")
    : null;
  const canDeclineService =
    isSeller &&
    serviceEndDate.isValid() &&
    !declineServiceDate &&
    (!serviceDeclineDeadline || !dayjs().isAfter(serviceDeclineDeadline));
  const serviceDeclineDisabledReason = declineServiceDate
    ? "Ya informaste que declinaras el servicio."
    : serviceDeclineDeadline
    ? `Disponible hasta el ${serviceDeclineDeadline.format("DD/MM/YYYY")}.`
    : "Fecha de vigencia no valida.";

  const handleRequestPayment = async () => {
    if (!seller?.key) return;
    if (!selectedQrFile && !paymentRequest.qr_pago_url) {
      message.warning("Carga tu QR para solicitar el cobro.");
      return;
    }

    const payload = new FormData();
    if (selectedQrFile) {
      payload.append("qr_pago", selectedQrFile);
    }

    setPaymentRequestLoading(true);
    try {
      const res = await requestSellerPaymentAPI(String(seller.key), payload);
      if (!res?.success) throw new Error("No se pudo registrar la solicitud");

      const updatedSeller = res.data?.seller || {};
      setPaymentRequest({
        qr_pago_url: updatedSeller.qr_pago_url || paymentRequest.qr_pago_url,
        fecha_solicitud_pago: updatedSeller.fecha_solicitud_pago || new Date().toISOString(),
        fecha_pago_asignada: updatedSeller.fecha_pago_asignada || res.data?.fecha_pago_asignada,
      });
      setQrFileList([]);
      setPaymentRequestModalOpen(false);

      const assignedDate = formatPaymentDate(
        updatedSeller.fecha_pago_asignada || res.data?.fecha_pago_asignada
      );
      message.success(`Solicitud registrada. Tu pago fue asignado para el ${assignedDate}.`);
    } catch (error) {
      console.error(error);
      message.error("No se pudo solicitar el cobro.");
    } finally {
      setPaymentRequestLoading(false);
    }
  };

  const handleDeclineService = async (payload: {
    motivo_principal?: string;
    motivo_principal_otro?: string;
    probabilidad_retorno?: string;
    omitir_motivo_principal?: boolean;
    omitir_probabilidad_retorno?: boolean;
  }) => {
    if (!seller?.key) return;

    setDeclineServiceLoading(true);
    try {
      const res = await declineSellerServiceAPI(String(seller.key), payload);
      if (!res?.success) throw new Error("No se pudo registrar la declinacion");

      const updatedSeller = res.data?.seller || {};
      setDeclineServiceDate(
        updatedSeller.declinacion_servicio_fecha || new Date().toISOString()
      );
      setDeclineServiceModalOpen(false);
      message.success("Declinacion del servicio registrada");
      onSuccess();
    } catch (error) {
      console.error(error);
      message.error("No se pudo declinar el servicio.");
    } finally {
      setDeclineServiceLoading(false);
    }
  };

  const handleAdminDeclineService = async (payload: {
    motivo_principal?: string;
    motivo_principal_otro?: string;
    probabilidad_retorno?: string;
    omitir_motivo_principal?: boolean;
    omitir_probabilidad_retorno?: boolean;
  }) => {
    if (!seller?.key) return;

    setDeclineServiceLoading(true);
    try {
      const res = await adminDeclineSellerServiceAPI(String(seller.key), payload);
      if (!res?.success) throw new Error("No se pudo registrar la declinacion");
      const updatedSeller = res.data?.seller || {};
      setDeclineServiceDate(
        updatedSeller.declinacion_servicio_fecha || new Date().toISOString()
      );
      message.success("Declinacion del servicio registrada");
      onSuccess();
      return true;
    } catch (error) {
      console.error(error);
      message.error("No se pudo declinar el servicio.");
      return false;
    } finally {
      setDeclineServiceLoading(false);
    }
  };

  const handleCancelDeclineService = async () => {
    if (!seller?.key) return;

    setDeclineServiceLoading(true);
    try {
      const res = await cancelSellerServiceDeclineAPI(String(seller.key));
      if (!res?.success) throw new Error("No se pudo anular la declinacion");
      setDeclineServiceDate(null);
      message.success("Declinacion del servicio anulada");
      onSuccess();
    } catch (error) {
      console.error(error);
      message.error("No se pudo anular la declinacion.");
    } finally {
      setDeclineServiceLoading(false);
    }
  };

  const handleCreateRecoveryCharge = async () => {
    if (!seller?.key) return;

    const values = await recoveryChargeForm.validateFields();
    setRecoveryChargeLoading(true);
    try {
      const res = await createSellerRecoveryChargeAPI(String(seller.key), {
        monto: Number(values.monto || 0),
        concepto: values.concepto,
        fecha: values.fecha?.toISOString(),
      });
      if (!res?.success) throw new Error("No se pudo registrar el cobro");

      message.success("Cobro de recuperacion registrado");
      recoveryChargeForm.resetFields();
      setRecoveryChargeModalOpen(false);
      setRefreshKey((prev) => prev + 1);
      onSuccess();
    } catch (error) {
      console.error(error);
      message.error("No se pudo registrar el cobro de recuperacion.");
    } finally {
      setRecoveryChargeLoading(false);
    }
  };

  const downloadGeneratedDocument = (blob: Blob, fileName: string) => {
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = fileName; link.click();
    window.URL.revokeObjectURL(url);
  };

  const handleGenerateContract = async () => {
    try {
      const values = await contractForm.validateFields();
      setContractLoading(true);
      const response = await generateContractAPI(String(seller?._id || seller?.id), {
        city: values.city,
        signatureDate: values.signatureDate.format("DD/MM/YYYY"),
      });
      downloadGeneratedDocument(response.data, "contrato.pdf");
      setContractModalOpen(false); message.success("Contrato generado");
    } catch (error: any) { message.error(error?.response?.data?.message || "No se pudo generar el contrato"); }
    finally { setContractLoading(false); }
  };

  const handleGenerateServiceOrder = async () => {
    try {
      const values = await serviceOrderForm.validateFields();
      setContractLoading(true);
      const response = await generateServiceOrderAPI(String(seller?._id || seller?.id), {
        activationDate: values.activationDate.format("DD/MM/YYYY"),
        promotion: values.promotion || "",
        promotionStart: values.promotion ? values.promotionStart?.format("DD/MM/YYYY") : "",
        promotionEnd: values.promotion ? values.promotionEnd?.format("DD/MM/YYYY") : "",
      });
      downloadGeneratedDocument(response.data, "orden-de-servicio.docx");
      setServiceOrderModalOpen(false); message.success("Orden de servicio generada");
    } catch (error: any) { message.error(error?.response?.data?.message || "No se pudo generar la Orden de Servicio"); }
    finally { setContractLoading(false); }
  };

  const openSendDocuments = async () => {
    try {
      const response = await getSellerSendDocumentsAPI(String(seller?._id || seller?.id));
      setSendDocuments(Array.isArray(response?.data) ? response.data : []);
      setSelectedSendDocumentIds([]);
      setSendDocumentsModalOpen(true);
    } catch (error: any) { message.error(error?.response?.data?.message || "No se pudieron cargar los documentos vigentes"); }
  };

  const openContractHistory = async () => {
    setContractHistoryOpen(true); setContractHistoryLoading(true);
    try {
      const response = await getSellerContractHistoryAPI(String(seller?._id || seller?.id));
      setContractHistory(Array.isArray(response?.data) ? response.data : []);
    } catch { message.error("No se pudo cargar el historial documental"); }
    finally { setContractHistoryLoading(false); }
  };

  const downloadFromContractHistory = async (generation: any) => {
    try {
      const response = await getContractGenerationDownloadAPI(generation._id);
      if (!response?.url) throw new Error();
      window.open(response.url, "_blank", "noopener,noreferrer");
    } catch { message.warning("Este archivo fue generado antes de habilitar el almacenamiento privado o ya no está disponible"); }
  };

  const openSellerChatWithDocuments = () => {
    const selected = sendDocuments.filter((document) => selectedSendDocumentIds.includes(document._id));
    if (!selected.length) return message.warning("Selecciona al menos un documento");
    const phone = String(seller?.telefono || "").replace(/\D/g, "");
    if (!phone) return message.warning("El vendedor no tiene teléfono registrado");
    const body = ["Hola, te compartimos los siguientes documentos de Tu Punto:", ...selected.map((document) => `• ${document.label} (${document.version}): ${document.url}`)].join("\n");
    window.open(`https://wa.me/${phone.startsWith("591") ? phone : `591${phone}`}?text=${encodeURIComponent(body)}`, "_blank", "noopener,noreferrer");
    setSendDocumentsModalOpen(false);
  };

  const handleSavePickupInfo = async () => {
    if (!seller?.key) return;

    setPickupSaving(true);
    try {
      const res = await updateSellerAPI(String(seller.key), {
        declinacion_servicio_retiro_realizado: pickupReceived,
        declinacion_servicio_retiro_observaciones: String(pickupObservations || "").trim(),
      });
      if (!res?.success) throw new Error("No se pudo guardar el seguimiento");

      message.success("Seguimiento actualizado");
      setPickupSavedAt(pickupReceived ? new Date() : null);
      setRefreshKey((prev) => prev + 1);
      onSuccess?.();
    } catch (error) {
      console.error(error);
      message.error("No se pudo guardar el seguimiento.");
    } finally {
      setPickupSaving(false);
    }
  };

  const pendingDeliveryCharges = useMemo(() => {
    const byOrder = new Map<string, any>();

    (Array.isArray(salesData) ? salesData : []).forEach((sale: any) => {
      const deliveryAmount = Number(sale?.id_pedido?.cargo_delivery ?? sale?.cargo_delivery ?? 0);
      const deposited = sale?.id_pedido?.deposito_realizado === true || sale?.deposito_realizado === true;

      if (!Number.isFinite(deliveryAmount) || deliveryAmount <= 0 || deposited) return;

      const orderId = String(sale?.id_pedido?._id || sale?.id_pedido || sale?.key || sale?.id_venta || "").trim();
      if (!orderId || byOrder.has(orderId)) return;

      byOrder.set(orderId, {
        key: orderId,
        fecha: sale?.fecha_pedido || sale?.id_pedido?.fecha_pedido || null,
        cliente: String(sale?.cliente || sale?.id_pedido?.cliente || "").trim() || "Sin cliente",
        sucursal: String(sale?.sucursal || sale?.id_pedido?.lugar_entrega || "").trim() || "Sin sucursal",
        estado: String(sale?.id_pedido?.estado_pedido || sale?.tipo || "").trim() || "Sin estado",
        monto: Number(deliveryAmount.toFixed(2)),
      });
    });

    return Array.from(byOrder.values()).sort((a, b) => {
      const left = new Date(a.fecha || 0).getTime();
      const right = new Date(b.fecha || 0).getTime();
      return right - left;
    });
  }, [salesData]);

  const pendingDeliveryTotal = Number(
    pendingDeliveryCharges.reduce((sum, item) => sum + Number(item.monto || 0), 0).toFixed(2)
  );

  const openResetPasswordModal = () => {
    setResetPasswordValue("");
    setResetPasswordModalOpen(true);
  };

  const handleResetPassword = () => {
    Modal.confirm({
      title: "Restablecer contraseña",
      content: "¿Estás seguro de que deseas restablecer esta contraseña?",
      okText: "Sí, restablecer",
      cancelText: "Cancelar",
      okButtonProps: { danger: true },
      onOk: async () => {
        setResetPasswordLoading(true);
        try {
          const res = await resetSellerPasswordAPI(String(seller?.key || seller?._id || ""), {
            newPassword: resetPasswordValue,
          });

          if (!res?.success) {
            throw new Error(res?.msg || "No se pudo restablecer la contraseña");
          }

          message.success("Contraseña restablecida");
          setResetPasswordModalOpen(false);
          setResetPasswordValue("");
        } finally {
          setResetPasswordLoading(false);
        }
      },
    });
  };

  /* ─────────── submit final ─────────── */
  const handleFinish = async (formValues: any) => {
    setLoading(true);
    try {
      const sellerValues = { ...formValues };
      if (isSeller) {
        ["is_external", "can_access_seller_dashboard", "can_access_personal_inventory", "can_access_stock_alerts", "seller_tools_prices"].forEach(key => delete sellerValues[key]);
      }
      /* 1) seller */
      const resSeller = await updateSellerAPI(seller.key, {
        ...sellerValues,
        comision_diferente_por_sucursal: formValues.comision_diferente_por_sucursal === true,
        pago_sucursales: (formValues.sucursales || []).map((sucursal: any) => ({
          ...sucursal,
          alquiler: sucursal.almacenamiento,
          delivery: 0,
          comision_porcentual: formValues.comision_diferente_por_sucursal ? Number(sucursal.comision_porcentual || 0) : 0,
          comision_fija: formValues.comision_diferente_por_sucursal ? Number(sucursal.comision_fija || 0) : 0,
        })),
      });
      if (!resSeller?.success) {
        message.error("Error al editar vendedor");
        setLoading(false);
        return;
      }
      setRefreshKey((prev) => prev + 1);

      /* 2) ventas */
      await updateSale(salesData.filter((sale) => !sale?.historyOnly));
      if (deletedSales.length) await deleteSalesAPI(deletedSales);

      /* 3) ingresos */
      await updateEntry(entryData);
      if (deletedEntryData.length)
        await deleteEntryProductsAPI(deletedEntryData);

      message.success("Cambios guardados");
      onSuccess();
    } catch (e) {
      console.error(e);
      message.error("Error al guardar");
    } finally {
      setLoading(false);
    }
  };

  /* ─────────── render ─────────── */
  const saldoPendienteValue = Number(
    sellerMetrics?.saldo_pendiente ?? (seller as any)?.saldo_pendiente ?? 0
  );
  const saldoAcumuladoValue = Number(saldoPendienteValue.toFixed(2));
  const deudaValue = Number(
    sellerMetrics?.deuda ?? (seller as any)?.deuda ?? 0
  );
  const pagoPendienteValue = Number((saldoAcumuladoValue - deudaValue).toFixed(2));
  const ultimaFechaPago = paymentProofs.reduce<dayjs.Dayjs | null>(
    (latestProofDate, proof) => {
      const rawDate = proof?.createdAt ?? proof?.fecha_emision;
      if (!rawDate) return latestProofDate;

      const currentProofDate = dayjs(rawDate);
      if (!currentProofDate.isValid()) return latestProofDate;

      if (!latestProofDate || currentProofDate.isAfter(latestProofDate)) {
        return currentProofDate;
      }

      return latestProofDate;
    },
    null
  );
  const ultimaFechaPagoLabel = ultimaFechaPago
    ? ultimaFechaPago.format("DD/MM/YYYY")
    : null;
  const sellerHeaderName = isSeller
    ? String(user?.nombre_vendedor || seller.nombre || "").trim()
    : seller.nombre;

  return (
    <div>
      <SellerHeader name={sellerHeaderName} isSeller={isSeller} />

      <StatsCards
        pagoPendiente={pagoPendienteValue}
        deuda={deudaValue}
        saldoPendiente={saldoAcumuladoValue}
        ultimaFechaPago={ultimaFechaPagoLabel}
      />

      {pendingDeliveryCharges.length > 0 && (
        <Card
          className="mb-5 overflow-hidden border border-amber-200 shadow-[0_10px_30px_rgba(245,158,11,0.10)] transition hover:shadow-[0_12px_36px_rgba(245,158,11,0.16)]"
          bodyStyle={{ padding: 0 }}
          onClick={() => setDeliveryChargesModalOpen(true)}
        >
          <div className="bg-gradient-to-r from-amber-50 via-orange-50 to-white px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-[220px]">
                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-700">
                  Cobros de delivery pendientes
                </div>
                <div className="mt-1 text-3xl font-black tracking-tight text-slate-900">
                  Bs. {pendingDeliveryTotal.toFixed(2)}
                </div>
                <div className="mt-2 text-sm text-slate-600">
                  {pendingDeliveryCharges.length} entrega{pendingDeliveryCharges.length === 1 ? "" : "s"} por descontar
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Tag color="gold" className="m-0 px-3 py-1 text-[11px] font-semibold">
                  Pendiente
                </Tag>
                <Button type="primary" onClick={() => setDeliveryChargesModalOpen(true)}>
                  Ver detalle
                </Button>
              </div>
            </div>

            <div className="mt-3 text-sm text-slate-600">
              Toca el bloque o usa "Ver detalle" para abrir el desglose.
            </div>
          </div>
        </Card>
      )}

      <Modal
        title="Detalle de cobros de delivery"
        open={deliveryChargesModalOpen}
        onCancel={() => setDeliveryChargesModalOpen(false)}
        footer={null}
        width={760}
      >
        <Table
          size="small"
          pagination={false}
          dataSource={pendingDeliveryCharges}
          columns={[
            {
              title: "Fecha",
              dataIndex: "fecha",
              render: (value: any) => (value ? dayjs(value).format("DD/MM/YYYY") : "-"),
            },
            { title: "Cliente", dataIndex: "cliente" },
            { title: "Sucursal", dataIndex: "sucursal" },
            { title: "Estado", dataIndex: "estado" },
            {
              title: "Delivery",
              dataIndex: "monto",
              align: "right" as const,
              render: (value: number) => `Bs. ${Number(value || 0).toFixed(2)}`,
            },
          ]}
        />
      </Modal>

      {!isSeller && declineServiceDate ? (
        <Card
          className="mb-5 overflow-hidden border border-rose-200 bg-gradient-to-br from-rose-50 via-white to-rose-100 shadow-[0_12px_32px_rgba(244,63,94,0.12)]"
          bodyStyle={{ padding: 0 }}
        >
          <div className="border-b border-rose-100 px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-[220px]">
                <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-rose-700">
                  Salida de cliente en seguimiento
                </div>
                <div className="mt-1 text-2xl font-black tracking-tight text-slate-900">
                  {isSeller ? "Tu baja fue registrada" : "Baja registrada"}
                </div>
                <div className="mt-2 text-sm text-slate-600">
                  {serviceStockPickupDeadline?.isValid()
                    ? `Retiro permitido hasta el ${serviceStockPickupDeadline.format("DD/MM/YYYY")}.`
                    : "Retiro pendiente de fecha valida."}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Tag color="red" className="m-0 px-3 py-1 text-[11px] font-semibold">
                  {declineSourceLabel || "Seguimiento activo"}
                </Tag>
                <Tag color={pickupReceived ? "green" : "volcano"} className="m-0 px-3 py-1 text-[11px] font-semibold">
                  {pickupReceived ? "Retiró sus cosas: Sí" : "Retiró sus cosas: No"}
                </Tag>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-rose-100 bg-rose-50/60 px-4 py-3">
                <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Motivo</div>
                <div className="mt-1 font-semibold text-slate-900">{declineReasonLabel || "No especificado"}</div>
              </div>
              <div className="rounded-2xl border border-rose-100 bg-rose-50/60 px-4 py-3">
                <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Retiro de stock</div>
                <div className="mt-1 font-semibold text-slate-900">
                  {serviceStockPickupDeadline?.isValid()
                    ? serviceStockPickupDeadline.format("DD/MM/YYYY")
                    : "Pendiente"}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-100 bg-rose-50/60 px-4 py-3">
                <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Posibilidad de retorno</div>
                <div className="mt-1 font-semibold text-slate-900">
                  {seller?.declinacion_servicio_probabilidad_retorno
                    ? DECLINE_RETURN_LABELS[seller.declinacion_servicio_probabilidad_retorno] || seller.declinacion_servicio_probabilidad_retorno
                    : "No registrada"}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-100 bg-rose-50/60 px-4 py-3">
                <div className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Fecha de retiro</div>
                <div className="mt-1 font-semibold text-slate-900">
                  {pickupSavedAt
                    ? dayjs(pickupSavedAt).format("DD/MM/YYYY HH:mm")
                    : "Pendiente"}
                </div>
              </div>
            </div>

            <div className="mt-4 border-t border-rose-100 px-5 pb-5 pt-4">
              <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4">
                <div className="grid gap-4 lg:grid-cols-[240px_1fr_auto] lg:items-start">
                  <Checkbox
                    checked={pickupReceived}
                    onChange={(event) => setPickupReceived(event.target.checked)}
                    className="font-semibold text-slate-800"
                  >
                    Ya recogió sus cosas
                  </Checkbox>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                      Observaciones
                    </div>
                    <Input.TextArea
                      value={pickupObservations}
                      onChange={(event) => setPickupObservations(event.target.value)}
                      placeholder="Observaciones del retiro..."
                      autoSize={{ minRows: 2, maxRows: 6 }}
                      showCount
                      maxLength={500}
                    />
                  </div>

                  <Button
                    type="primary"
                    loading={pickupSaving}
                    onClick={handleSavePickupInfo}
                    className="h-12 self-start"
                  >
                    Guardar retiro
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      {isSeller && (
        <div className="mb-5 flex flex-col items-center gap-3">
          {hasPendingPaymentRequest && (
            <Alert
              type="info"
              showIcon
              message={`Tu pago esta pendiente y fue asignado para el ${paymentDateLabel}.`}
              style={{ width: "100%", maxWidth: 620 }}
            />
          )}
          <Button
            type="primary"
            size="large"
            disabled={hasPendingPaymentRequest}
            onClick={async () => {
              try {
                const response = await getSellerPaymentLimitAPI();
                setPaymentAvailability({
                  amount: typeof response?.data?.visibleAvailableAmount === "number" ? response.data.visibleAvailableAmount : null,
                  nextDate: response?.data?.nextAvailableDate || null,
                  occupiedDates: Array.isArray(response?.data?.occupiedDates) ? response.data.occupiedDates : [],
                });
              } catch { setPaymentAvailability(null); }
              setPaymentRequestModalOpen(true);
            }}
          >
            Solicitar cobro
          </Button>
          {!declineServiceDate ? (
            <Button
              danger
              size="large"
              disabled={!canDeclineService}
              onClick={() => setDeclineServiceModalOpen(true)}
            >
              Declinar servicio
            </Button>
          ) : null}
          {!canDeclineService && !declineServiceDate ? (
            <Tag color="default">{serviceDeclineDisabledReason}</Tag>
          ) : null}
        </div>
      )}

      {!isSeller && (
        <div className="mb-5 flex justify-center gap-3">
          <Button onClick={() => setRecoveryChargeModalOpen(true)}>
            Cobro recuperacion
          </Button>
          {canManageContracts && <>
            <Button type="primary" onClick={() => { contractForm.setFieldsValue({ signatureDate: dayjs() }); setContractModalOpen(true); }}>
              Generar contrato
            </Button>
            <Button onClick={openSendDocuments}>Enviar documentos</Button>
            <Button onClick={() => { serviceOrderForm.setFieldsValue({ activationDate: dayjs() }); setServiceOrderModalOpen(true); }}>
              Orden de servicio
            </Button>
            <Button type="text" onClick={openContractHistory}>Historial documental</Button>
          </>}
          {declineServiceDate ? (
            <Button loading={declineServiceLoading} onClick={handleCancelDeclineService}>
              Anular declinacion
            </Button>
          ) : (
            <Button
              danger
              loading={declineServiceLoading}
              disabled={!serviceEndDate.isValid()}
              onClick={() => setAdminDeclineServiceModalOpen(true)}
            >
              Declinar servicio
            </Button>
          )}
        </div>
      )}

      <Modal
        title="Cobro de recuperacion"
        open={recoveryChargeModalOpen}
        onCancel={() => {
          setRecoveryChargeModalOpen(false);
          recoveryChargeForm.resetFields();
        }}
        onOk={handleCreateRecoveryCharge}
        okText="Registrar cobro"
        cancelText="Cancelar"
        confirmLoading={recoveryChargeLoading}
      >
        <Form form={recoveryChargeForm} layout="vertical" initialValues={{ fecha: dayjs() }}>
          <Form.Item
            name="monto"
            label="Monto"
            rules={[{ required: true, message: "Ingresa el monto" }]}
          >
            <InputNumber min={0.01} precision={2} addonBefore="Bs." style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item
            name="concepto"
            label="Concepto"
            rules={[{ required: true, message: "Ingresa el concepto" }]}
          >
            <Input placeholder="Ej. Recuperacion por error de envio" />
          </Form.Item>
          <Form.Item name="fecha" label="Fecha" rules={[{ required: true }]}>
            <DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="Generar contrato" open={contractModalOpen} onCancel={() => setContractModalOpen(false)} onOk={handleGenerateContract} okText="Generar PDF" confirmLoading={contractLoading}>
        <p className="mb-4 text-slate-500">Se usará la información actual del vendedor y los documentos vigentes.</p>
        <Form form={contractForm} layout="vertical">
          <Form.Item name="city" label="Ciudad de firma" rules={[{ required: true, message: "Ingresa la ciudad" }]}><Input placeholder="Ej. La Paz" /></Form.Item>
          <Form.Item name="signatureDate" label="Fecha de firma" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} /></Form.Item>
        </Form>
      </Modal>

      <Modal title="Orden de servicio" open={serviceOrderModalOpen} onCancel={() => setServiceOrderModalOpen(false)} onOk={handleGenerateServiceOrder} okText="Generar Word" confirmLoading={contractLoading}>
        <p className="mb-4 text-slate-500">Solo se incluirán las sucursales activas del vendedor.</p>
        <Form form={serviceOrderForm} layout="vertical">
          <Form.Item name="activationDate" label="Fecha de activación" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="promotion" label="Promoción o descuento"><Input placeholder="Déjalo vacío si no aplica" /></Form.Item>
          <Form.Item noStyle shouldUpdate={(prev, next) => prev.promotion !== next.promotion}>
            {({ getFieldValue }) => getFieldValue("promotion") ? <Row gutter={12}><Col span={12}><Form.Item name="promotionStart" label="Inicio de promoción" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} /></Form.Item></Col><Col span={12}><Form.Item name="promotionEnd" label="Fin de promoción" rules={[{ required: true }]}><DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} /></Form.Item></Col></Row> : null}
          </Form.Item>
        </Form>
      </Modal>

      <Modal title="Enviar documentos" open={sendDocumentsModalOpen} onCancel={() => setSendDocumentsModalOpen(false)} footer={<Space><Button onClick={() => setSendDocumentsModalOpen(false)}>Cancelar</Button><Button type="primary" onClick={openSellerChatWithDocuments}>Abrir chat para enviar</Button></Space>}>
        <p className="text-slate-500">Selecciona los documentos. Se abrirá el chat con el texto preparado; el envío sigue siendo manual.</p>
        <Space direction="vertical" style={{ width: "100%" }}>
          {sendDocuments.map((document) => <Card size="small" key={document._id} title={`${document.label} · ${document.version}`} extra={<a href={document.url} target="_blank" rel="noreferrer">Ver</a>}><Checkbox checked={selectedSendDocumentIds.includes(document._id)} onChange={(event) => setSelectedSendDocumentIds((current) => event.target.checked ? [...current, document._id] : current.filter((id) => id !== document._id))}>Incluir en el mensaje</Checkbox></Card>)}
          {!sendDocuments.length && <Alert type="warning" showIcon message="No hay documentos vigentes para enviar" />}
        </Space>
      </Modal>

      <Modal title="Historial documental" open={contractHistoryOpen} onCancel={() => setContractHistoryOpen(false)} footer={<Button onClick={() => setContractHistoryOpen(false)}>Cerrar</Button>} width={720}>
        <Table size="small" rowKey="_id" loading={contractHistoryLoading} pagination={{ pageSize: 6 }} dataSource={contractHistory} columns={[
          { title: "Documento", dataIndex: "kind", render: (kind) => kind === "contract" ? "Contrato" : "Orden de servicio" },
          { title: "Archivo", dataIndex: "fileName" },
          { title: "Generado", dataIndex: "createdAt", render: (value) => value ? dayjs(value).format("DD/MM/YYYY HH:mm") : "-" },
          { title: "Por", dataIndex: ["generatedBy", "email"], render: (value) => value || "-" },
          { title: "", render: (_, row) => <Button type="link" disabled={!row.s3Key} onClick={() => downloadFromContractHistory(row)}>Descargar</Button> },
        ]} />
      </Modal>

      <Modal
        title="Solicitar cobro"
        open={paymentRequestModalOpen}
        onCancel={() => {
          setPaymentRequestModalOpen(false);
          setQrFileList([]);
        }}
        onOk={handleRequestPayment}
        okText="Enviar solicitud"
        cancelText="Cancelar"
        confirmLoading={paymentRequestLoading}
      >
        <Space direction="vertical" size="middle" style={{ width: "100%" }}>
          {paymentAvailability?.amount !== null && paymentAvailability && (
            <Alert
              type="info"
              showIcon
              message={<div>Cupo disponible para pagos<div style={{ marginTop: 8, fontSize: 24, fontWeight: 800, color: "#0958d9" }}>Bs. {paymentAvailability.amount.toFixed(2)}</div></div>}
              description={<div style={{ marginTop: 8 }}>
                <div><strong>Siguiente fecha disponible:</strong> {paymentAvailability.nextDate ? dayjs(paymentAvailability.nextDate).format("DD/MM/YYYY") : "Por definir"}</div>
                {paymentAvailability.occupiedDates.length > 0 && <div style={{ marginTop: 4 }}><strong>Fechas ocupadas:</strong> {paymentAvailability.occupiedDates.map((date) => dayjs(date).format("DD/MM/YYYY")).join(", ")}</div>}
                <div style={{ marginTop: 10 }}>Tu fecha de pago se asignará automáticamente según la disponibilidad.</div>
                <div style={{ marginTop: 10 }}>En caso de que requieras tu cobro en otra fecha, puedes pasar a la tienda a recoger en efectivo.</div>
              </div>}
            />
          )}
          <Alert
            type="warning"
            showIcon
            message="El QR debe tener una vigencia de al menos 6 meses y en la descripcion del QR debe figurar tu nombre."
          />

          {paymentRequest.qr_pago_url && (
            <div>
              <div className="mb-2 font-medium">QR cargado actualmente</div>
              <Image
                src={paymentRequest.qr_pago_url}
                alt="QR de pago del vendedor"
                width={220}
                style={{ borderRadius: 8, border: "1px solid #e5e7eb" }}
              />
            </div>
          )}

          <Upload
            accept="image/png,image/jpeg,image/jpg,image/webp"
            beforeUpload={() => false}
            maxCount={1}
            fileList={qrFileList}
            onChange={({ fileList }) => setQrFileList(fileList)}
          >
            <Button icon={<UploadOutlined />}>
              {paymentRequest.qr_pago_url ? "Reemplazar QR" : "Cargar QR"}
            </Button>
          </Upload>

          {paymentRequest.qr_pago_url && (
            <Tag color="blue">Puedes enviar la solicitud con el QR guardado si sigue vigente.</Tag>
          )}
        </Space>
      </Modal>

      <DeclineServiceReasonModal
        open={declineServiceModalOpen}
        loading={declineServiceLoading}
        title="Declinar el servicio"
      description={`Esta acción notificará a los encargados. Tendrás hasta el ${
          serviceStockPickupDeadline?.isValid()
            ? serviceStockPickupDeadline.format("DD/MM/YYYY")
            : "[fecha de vigencia + 5 días]"
        } para recoger tu stock y pedidos.`}
        okText="Declinar el servicio"
        allowSkip={false}
        onCancel={() => setDeclineServiceModalOpen(false)}
        onConfirm={handleDeclineService}
      />

      <DeclineServiceReasonModal
        open={adminDeclineServiceModalOpen}
        loading={declineServiceLoading}
        title="Declinar el servicio"
        description={`Registra el motivo interno de la baja. El vendedor tendrá hasta el ${
          serviceStockPickupDeadline?.isValid()
            ? serviceStockPickupDeadline.format("DD/MM/YYYY")
            : "[fecha de vigencia + 5 días]"
        } para retirar su stock.`}
        okText="Declinar servicio"
        allowSkip
        onCancel={() => setAdminDeclineServiceModalOpen(false)}
        onConfirm={async (payload) => {
          const ok = await handleAdminDeclineService(payload);
          if (ok) setAdminDeclineServiceModalOpen(false);
        }}
      />

      <Form
        form={form}
        onFinish={handleFinish}
        layout="vertical"
        onValuesChange={(_, allValues) => {
          syncServiceFlags(allValues?.sucursales || []);
        }}
        initialValues={{
          telefono: seller.telefono,
          fecha_vigencia: dayjs(seller.fecha_vigencia, "D-M-YYYY"),
          mail: seller.mail || "",
          comision_porcentual: seller.comision_porcentual || 0,
          comision_diferente_por_sucursal: seller.comision_diferente_por_sucursal === true,
          amortizacion: seller.amortizacion ?? null,
          precio_paquete: seller.precio_paquete ?? null,
          is_external: seller.is_external === true,
          can_access_seller_dashboard: seller.can_access_seller_dashboard === true,
          can_access_personal_inventory: seller.can_access_personal_inventory === true,
          can_access_stock_alerts: seller.can_access_stock_alerts === true,
          seller_tools_prices: seller.seller_tools_prices || {},
          sucursales: seller.pago_sucursales.length
            ? seller.pago_sucursales.map((sucursal: any) => ({
                ...sucursal,
                almacenamiento: sucursal.alquiler,
                delivery: 0,
                fecha_ingreso: sucursal.fecha_ingreso
                  ? dayjs(sucursal.fecha_ingreso)
                  : null,
                fecha_salida: sucursal.fecha_salida
                  ? dayjs(sucursal.fecha_salida)
                  : null,
              }))
            : [],
        }}
      >
        {/* Información del vendedor */}
        <Card style={{ marginBottom: 24 }} className="seller-info-card">
          <Row gutter={[16, 16]}>
            <Col xs={24}>
              <Form.Item name="mail" label="Correo electrónico">
                <Input
                  prefix={<MailOutlined />}
                  style={{ width: "100%" }}
                  placeholder="correo@ejemplo.com"
                  type="email"
                />
              </Form.Item>
              {isSuperadmin && (
                <div style={{ marginTop: -8, marginBottom: 16, color: "#6b7280" }}>
                  Ultimo login: <span style={{ fontWeight: 600 }}>{(sellerDetail?.last_login_at || seller?.last_login_at) ? dayjs(sellerDetail?.last_login_at || seller?.last_login_at).format("DD/MM/YYYY HH:mm") : "Sin registro"}</span>
                </div>
              )}
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item name="telefono" label="Teléfono">
                <InputNumber
                  prefix={<PhoneOutlined />}
                  style={{ width: "100%" }}
                  placeholder="Número de teléfono"
                />
              </Form.Item>
            </Col>

            <Col xs={24} sm={12} md={6}>
              <Form.Item name="fecha_vigencia" label="Fecha de vigencia">
                <DatePicker
                  format="DD/MM/YYYY"
                  disabled={isSeller}
                  style={{ width: "100%" }}
                  placeholder="Seleccionar fecha"
                />
              </Form.Item>
            </Col>

            <Col xs={24} sm={12} md={6}>
                <Form.Item name="comision_porcentual" label="Comisión">
                <InputNumber
                  prefix={<PercentageOutlined />}
                  min={0}
                  max={100}
                  disabled={isSeller || !serviceFlags.hasCommissionService || Boolean(showBranchCommission)}
                  style={{ width: "100%" }}
                  placeholder="0"
                  addonAfter="%"
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item name="comision_diferente_por_sucursal" valuePropName="checked" label="Comisión por sucursal">
                <Checkbox disabled={isSeller}>Usar comisión distinta por sucursal</Checkbox>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item
                name="amortizacion"
                label="Amortización"
                dependencies={["precio_paquete"]}
                rules={[
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!serviceFlags.hasSimplePackageServiceEnabled) {
                        return Promise.resolve();
                      }
                      const precioPaquete = getFieldValue("precio_paquete");
                      if (value === null || value === undefined || precioPaquete === null || precioPaquete === undefined) {
                        return Promise.resolve();
                      }
                      if (Number(value || 0) <= precioPaquete) {
                        return Promise.resolve();
                      }
                      return Promise.reject(
                        new Error("La amortización no puede ser mayor al precio por paquete")
                      );
                    },
                  }),
                ]}
              >
                <InputNumber
                  min={0}
                  disabled={isSeller || !serviceFlags.hasSimplePackageServiceEnabled}
                  style={{ width: "100%" }}
                  placeholder="Vacío"
                  addonBefore="Bs."
                  addonAfter={
                  <Button
                    type="text"
                    aria-label="Borrar amortización"
                    title="Borrar amortización"
                    icon={<DeleteOutlined />}
                    disabled={isSeller || !serviceFlags.hasSimplePackageServiceEnabled}
                    onClick={() => form.setFieldValue("amortizacion", null)}
                  />
                  }
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12} md={6}>
              <Form.Item name="precio_paquete" label="Precio por paquete">
                <InputNumber
                  min={0}
                  disabled={isSeller || !serviceFlags.hasSimplePackageServiceEnabled}
                  style={{ width: "100%" }}
                  placeholder="Vacío"
                  addonBefore="Bs."
                  addonAfter={
                  <Button
                    type="text"
                    aria-label="Borrar precio por paquete"
                    title="Borrar precio por paquete"
                    icon={<DeleteOutlined />}
                    disabled={isSeller || !serviceFlags.hasSimplePackageServiceEnabled}
                    onClick={() => form.setFieldValue("precio_paquete", null)}
                  />
                  }
                />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        {!isSeller && <Card title="Pantallas especiales" style={{ marginBottom: 24 }}>
          <Form.Item name="is_external" valuePropName="checked" style={{ marginBottom: 8 }}>
            <Checkbox>Externo — oculta las pantallas habituales</Checkbox>
          </Form.Item>
          <SellerToolFields offerVersion={sellerDetail ? Number(sellerDetail.seller_tools_offer_version || 0) : null} />
        </Card>}

        {/* Servicios por sucursal */}
        <Card
          title="Servicios por sucursal"
          style={{ marginBottom: 24 }}
          extra={
            <Button
              type="dashed"
              icon={<PlusOutlined />}
              onClick={() => {
                const curr = form.getFieldValue("sucursales") || [];
                form.setFieldsValue({ sucursales: [...curr, { delivery: 0 }] });
              }}
              disabled={isSeller}
            >
              Añadir sucursal
            </Button>
          }
        >
          <Form.List name="sucursales">
            {(fields, { remove }) => (
              <Space direction="vertical" style={{ width: "100%" }}>
                {fields.map((field) => (
                  <Card
                    key={field.key}
                    size="small"
                    style={{
                      backgroundColor: "#fafafa",
                      border: "1px solid #e8e8e8",
                    }}
                  >
                    <BranchFields
                      field={field}
                      remove={remove}
                      sucursalOptions={sucursales}
                      form={form}
                      isSeller={isSeller}
                      showBranchCommission={Boolean(showBranchCommission)}
                    />
                  </Card>
                ))}
              </Space>
            )}
          </Form.List>
        </Card>

        {/* Secciones independientes */}
        {(!isSeller || (isExternalSeller
          ? !serviceFlags.hasSimplePackageServiceEnabled
          : hasActiveCommissionService || hasActiveSimplePackageService)) && (
          <SalesSection
            initialSales={salesData}
            onSalesChange={setSalesData}
            onDeletedSalesChange={() => {}}
            onUpdateNoPagadasTotal={() => {}}
            onUpdateHistorialTotal={() => {}}
            isSeller={isSeller}
            onUpdateOneSale={handleUpdateSale}
            onDeleteOneSale={handleDeleteSale}
          />
        )}

        {(!isSeller || (isExternalSeller
          ? !serviceFlags.hasSimplePackageServiceEnabled
          : hasActiveCommissionService)) && (
          <EntryHistorySection initialEntries={entryData} />
        )}

        <SellerDebtTable
          data={sellerDebts}
          setRefreshKey={setRefreshKey}
          isSeller={isSeller}
          sellerName={`${seller?.nombre || ""} ${seller?.apellido || ""}`.trim()}
        />

        <PaymentProofSection proofs={paymentProofs} sellerId={seller.key} />

        {isSuperadmin && (
          <div className="mb-5 flex justify-end">
            <Button danger onClick={openResetPasswordModal}>
              Restablecer contraseña
            </Button>
          </div>
        )}

        {/* Botones */}
        <Form.Item>
          <ActionButtons
            loading={loading}
            isSeller={isSeller}
            onCancel={onCancel}
          />
        </Form.Item>
      </Form>

      <Modal
        title="Restablecer contraseña"
        open={resetPasswordModalOpen}
        onCancel={() => setResetPasswordModalOpen(false)}
        footer={null}
        destroyOnClose
      >
        <Space direction="vertical" style={{ width: "100%" }} size="middle">
          <div>Escribe la contraseña nueva o usa el carnet del vendedor.</div>
          <Input.Password
            value={resetPasswordValue}
            onChange={(event) => setResetPasswordValue(event.target.value)}
            placeholder="Nueva contraseña"
          />
          <Space>
            <Button onClick={() => setResetPasswordValue(String(seller?.carnet ?? ""))}>
              Usar carnet
            </Button>
            <Button onClick={() => setResetPasswordModalOpen(false)}>Cancelar</Button>
            <Button
              type="primary"
              danger
              loading={resetPasswordLoading}
              onClick={handleResetPassword}
            >
              Restablecer
            </Button>
          </Space>
        </Space>
      </Modal>
    </div>
  );
};

export default SellerInfoPage;
