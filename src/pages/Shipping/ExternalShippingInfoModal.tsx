import { useEffect, useMemo, useState } from "react";
import { CloseOutlined, EditOutlined, PrinterOutlined, SaveOutlined, WhatsAppOutlined } from "@ant-design/icons";
import { Button, Card, Col, Form, Input, InputNumber, List, Modal, Radio, Row, Select, Space, message } from "antd";
import moment from "moment-timezone";
import { annulExternalSaleAPI, getExternalGuideWhatsappPreviewAPI, sendExternalGuideWhatsappWithTargetAPI, updateExternalSaleAPI } from "../../api/externalSale";
import { createPixelConfig, qzPrint, resolvePreferredQzPrinter } from "../../utils/qzTray";
import { isDeliveryEditLockedAfterFiveDays } from "../../utils/deliveryEditGuard";
import {
  buildDirectShippingLabelImageData,
  DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS,
  ShippingLabelPrintOptions,
  toBase64Png,
} from "./shippingQrLabel";
import QzPrinterSelector from "./QzPrinterSelector";
import DeliveryDateMetadata from "./DeliveryDateMetadata";
import { PICKED_UP_BY_VENDOR_LABEL, isDeliveredLikeStatus, resolvePickupStatus } from "./shippingStatus";
import { deliverCourierOrderAPI } from "../../api/paqueteriaPortal";

interface ExternalShippingInfoModalProps {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
  externalShipping: any;
  isAdmin: boolean;
  canViewAnnulledBy?: boolean;
  canSendGuideWhatsapp: boolean;
  sucursals?: any[];
  courierMode?: boolean;
}

const roundCurrency = (value: number) => +Number(value || 0).toFixed(2);
const TZ = "America/La_Paz";
const LATE_PICKUP_GRACE_DAYS = 200;
const getBranchId = (value: any): string => String(value?._id ?? value?.$oid ?? value ?? "").trim();
const calculateEstimatedBranchPickupDate = (value?: unknown) => {
  const createdAt = value ? moment.tz(value as any, TZ) : moment.tz(TZ);
  if (!createdAt.isValid()) return null;

  const day = createdAt.isoWeekday();
  const daysToAdd = day === 2 ? 2 : day === 3 ? 1 : day === 4 ? 5 : day === 5 ? 4 : day === 6 ? 3 : day === 7 ? 2 : 1;
  return createdAt.add(daysToAdd, "days");
};
const resolveBranchPickupFeeStart = (row: any) => {
  const scheduleBaseAt = row?.public_tracking_schedule_base_at || row?.fecha_pedido;
  return calculateEstimatedBranchPickupDate(scheduleBaseAt) || scheduleBaseAt || row?.fecha_pedido;
};
const calculateLatePickupFee = (startAt?: unknown, pickedUpAt: Date = new Date()) => {
  if (!startAt) return 0;
  const start = moment.tz(startAt as any, TZ);
  const pickedUp = moment.tz(pickedUpAt as any, TZ);
  if (!start.isValid() || !pickedUp.isValid()) return 0;
  return Math.max(0, pickedUp.startOf("day").diff(start.startOf("day"), "days") - LATE_PICKUP_GRACE_DAYS);
};

const calculateV2PickupFee = (row: any, pickedUpAt: Date = new Date()) => {
  if (row?.pricing_version !== "package-pricing-v2" || row?.service_origin !== "external") return null;
  const start = row?.pickup_fee_started_at;
  const snapshot = row?.external_pricing_snapshot;
  if (!start || !snapshot) return 0;
  const elapsedDays = moment.tz(pickedUpAt, TZ).diff(moment.tz(start, TZ), "days");
  const firstFeeDay = Number(row?.pickup_fee_first_after_days) === 14 ? 14 : 7;
  const weeks = elapsedDays < firstFeeDay ? 0 : 1 + Math.floor((elapsedDays - firstFeeDay) / 7);
  const base = Number(row?.precio_paquete || 0);
  return roundCurrency(Math.max(0, Math.min(Number(snapshot.fee_cap || 0), base + weeks * Number(snapshot.weekly_fee || 0)) - base));
};

const isSameBusinessDay = (value?: unknown) => {
  const date = moment.tz(value as any, TZ);
  return date.isValid() && date.isSame(moment.tz(TZ), "day");
};

const normalizePaidStatus = (value: unknown): "si" | "no" | "mixto" => {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "si" || normalized === "sí" || normalized === "pagado") return "si";
  if (normalized === "mixto" || normalized === "mixed" || normalized === "parcial") return "mixto";
  return "no";
};

const ticketWidthOptions = [
  { value: 40, label: "40 mm (papel pequeno)" },
  { value: 58, label: "58 mm" },
  { value: 80, label: "80 mm" },
];

const qrSizeOptions = [
  { value: 14, label: "14 mm" },
  { value: 16, label: "16 mm" },
  { value: 18, label: "18 mm" },
  { value: 20, label: "20 mm" },
  { value: 22, label: "22 mm" },
];

const printDelayOptions = [
  { value: 0, label: "Sin pausa" },
  { value: 250, label: "250 ms" },
  { value: 500, label: "500 ms" },
  { value: 800, label: "800 ms" },
];

const getStoredLabelPrintOptions = (): ShippingLabelPrintOptions => ({
  ticketWidthMm:
    Number(localStorage.getItem("shippingLabelTicketWidthMm")) ||
    DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS.ticketWidthMm,
  qrSizeMm:
    Number(localStorage.getItem("shippingLabelQrSizeMm")) ||
    DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS.qrSizeMm,
  printDelayMs:
    Number(localStorage.getItem("shippingLabelPrintDelayMs")) ||
    DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS.printDelayMs,
});

const persistLabelPrintOptions = (options: ShippingLabelPrintOptions) => {
  localStorage.setItem("shippingLabelTicketWidthMm", String(options.ticketWidthMm));
  localStorage.setItem("shippingLabelQrSizeMm", String(options.qrSizeMm));
  localStorage.setItem("shippingLabelPrintDelayMs", String(options.printDelayMs));
};

const DELIVERY_PAYMENT_LABEL_BY_CODE: Record<string, string> = {
  "1": "Transferencia o QR",
  "2": "Efectivo",
  "4": "Efectivo + QR",
};

const normalizeDeliveryPaymentCode = (value: unknown): "1" | "2" | "4" | "" => {
  const trimmed = String(value ?? "").trim();
  if (trimmed === "1" || trimmed === "2" || trimmed === "4") return trimmed;

  const normalized = trimmed.toLowerCase();
  if (normalized === "transferencia o qr") return "1";
  if (normalized === "efectivo") return "2";
  if (normalized === "efectivo + qr") return "4";
  return "";
};

const ExternalShippingInfoModal = ({
  visible,
  onClose,
  onSaved,
  externalShipping,
  isAdmin,
  canViewAnnulledBy = false,
  canSendGuideWhatsapp,
  sucursals = [],
  courierMode = false,
}: ExternalShippingInfoModalProps) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [chargeSaving, setChargeSaving] = useState(false);
  const [chargeEditing, setChargeEditing] = useState(false);
  const [chargeOverride, setChargeOverride] = useState<any>(null);
  const [printingQr, setPrintingQr] = useState(false);
  const [sendingBuyerWhatsapp, setSendingBuyerWhatsapp] = useState(false);
  const [sendingSellerWhatsapp, setSendingSellerWhatsapp] = useState(false);
  const [sellerWhatsappModalVisible, setSellerWhatsappModalVisible] = useState(false);
  const [sellerWhatsappMode, setSellerWhatsappMode] = useState<"single" | "grouped">("single");
  const [sellerWhatsappPreview, setSellerWhatsappPreview] = useState<any>(null);
  const [sellerWhatsappLoading, setSellerWhatsappLoading] = useState(false);
  const [sellerWhatsappExcludedIds, setSellerWhatsappExcludedIds] = useState<string[]>([]);
  const [annulling, setAnnulling] = useState(false);
  const [annulModalVisible, setAnnulModalVisible] = useState(false);
  const [annulReason, setAnnulReason] = useState("");
  const chargeSource = chargeOverride ? { ...externalShipping, ...chargeOverride } : externalShipping;

  const packagePrice = useMemo(
    () => Number(externalShipping?.precio_paquete ?? externalShipping?.precio_total ?? 0),
    [externalShipping]
  );
  const shippingPrice = useMemo(
    () => Number(externalShipping?.precio_entre_sucursal ?? externalShipping?.cargo_delivery ?? 0),
    [externalShipping]
  );
  const packageSaldo = useMemo(() => Number(externalShipping?.saldo_por_paquete ?? 0), [externalShipping]);
  const amortizacion = useMemo(
    () => Number(externalShipping?.amortizacion_vendedor ?? 0),
    [externalShipping]
  );
  const totalServicePrice = useMemo(
    () => Number(externalShipping?.precio_total ?? packagePrice + shippingPrice),
    [externalShipping, packagePrice, shippingPrice]
  );
  const isSimplePackage = String(externalShipping?.service_origin || "") === "simple_package";
  const totalAmountToCharge = useMemo(() => {
    if (isSimplePackage) {
      return Math.max(0, roundCurrency(packagePrice + packageSaldo + shippingPrice - amortizacion));
    }
    return roundCurrency(externalShipping?.precio_total ?? packagePrice);
  }, [packagePrice, packageSaldo, shippingPrice, amortizacion, externalShipping, isSimplePackage]);
  const estadoPedido = Form.useWatch("estado_pedido", form);
  const tipoPagoEntrega = Form.useWatch("tipo_de_pago", form);
  const editablePaidStatus = normalizePaidStatus(Form.useWatch("esta_pagado", form) ?? chargeSource?.esta_pagado);
  const editableSellerAmount = Number(Form.useWatch("monto_paga_vendedor", form) || 0);
  const subtotalEfectivo = Number(Form.useWatch("subtotal_efectivo", form) || 0);
  const baseBuyerDebt = useMemo(
    () =>
      chargeSource?.liquidacion_paqueteria?.pagada ? 0 : roundCurrency(
        Number(
          chargeSource?.deuda_comprador ??
            chargeSource?.monto_paga_comprador ??
            chargeSource?.saldo_cobrar ??
            totalAmountToCharge
        )
      ),
    [chargeSource, totalAmountToCharge]
  );
  const latePickupFee = useMemo(
    () => {
      if (chargeSource?.paqueteria_pricing_snapshot) {
        if (chargeSource?.estado_pedido === "Entregado") return roundCurrency(Number(chargeSource?.late_pickup_fee || 0));
        if (!chargeSource?.pickup_fee_started_at || chargeSource?.estado_pedido !== "LISTO PARA RECOGER") return 0;
        const snapshot = chargeSource.paqueteria_pricing_snapshot;
        const days = Math.max(0, moment().diff(moment(chargeSource.pickup_fee_started_at), "days"));
        return roundCurrency(Math.floor(days / Math.max(1, Number(snapshot.fine_every_days || 1))) * Number(snapshot.fine_amount || 0));
      }
      const v2Fee = calculateV2PickupFee(chargeSource);
      if (v2Fee !== null) return chargeSource?.estado_pedido === "Entregado" ? roundCurrency(Number(chargeSource?.late_pickup_fee || v2Fee)) : v2Fee;
      if (chargeSource?.pricing_version === "package-pricing-v2") return 0;
      if (chargeSource?.estado_pedido === "En camino") {
        return 0;
      }
      if (chargeSource?.estado_pedido === "Entregado") {
        return roundCurrency(Number(chargeSource?.late_pickup_fee || 0));
      }
      if (chargeSource?.public_tracking_frozen === true) {
        return roundCurrency(Number(chargeSource?.late_pickup_fee || 0));
      }
      const originId = getBranchId(chargeSource?.origen_sucursal) || getBranchId(chargeSource?.sucursal);
      const destinationId = getBranchId(chargeSource?.destino_sucursal) || getBranchId(chargeSource?.sucursal);
      const feeStartAt =
        originId && destinationId && originId !== destinationId
          ? chargeSource?.public_tracking_frozen === true
            ? null
            : resolveBranchPickupFeeStart(chargeSource)
          : chargeSource?.fecha_pedido;
      return calculateLatePickupFee(feeStartAt);
    },
    [chargeSource]
  );
  const buyerDebt = useMemo(
    () => roundCurrency(baseBuyerDebt + (chargeSource?.estado_pedido === "Entregado" ? 0 : latePickupFee)),
    [baseBuyerDebt, latePickupFee, chargeSource]
  );
  const serviceLabel = isSimplePackage ? "Simple" : "Externo";
  const isAnnulled = Boolean(externalShipping?.anulado);
  const isDeliveredExternal =
    String(externalShipping?.estado_pedido || "").trim() === "Entregado" || externalShipping?.delivered === true;
  const isDeliveryLocked = isDeliveryEditLockedAfterFiveDays(externalShipping);
  const canEditDelivery = courierMode ? Boolean(externalShipping?.destino_paqueteria && externalShipping?.estado_pedido === "LISTO PARA RECOGER" && !isAnnulled) : isAdmin && !isDeliveryLocked && !isAnnulled;
  const canEditCreatedToday = !courierMode && canEditDelivery && isSameBusinessDay(externalShipping?.fecha_pedido);
  const canEditBuyerName = canEditCreatedToday && !isSimplePackage;
  const canEditChargeSummary = canEditCreatedToday && !externalShipping?.destino_paqueteria;
  const canEditDestination = !courierMode && canEditDelivery;
  const canAnnulExternal =
    !courierMode && isAdmin &&
    !isSimplePackage &&
    !isAnnulled &&
    !isDeliveredExternal &&
    isSameBusinessDay(externalShipping?.fecha_pedido);
  const shouldAskBuyerPayment = !courierMode && !externalShipping?.destino_paqueteria && isDeliveredLikeStatus(estadoPedido) && buyerDebt > 0;

  const externalPaidStatus = String(chargeSource?.esta_pagado || "no").trim().toLowerCase();
  const sellerPaymentLabel =
    String(chargeSource?.metodo_pago || "").trim().toLowerCase() === "qr"
      ? "QR"
      : String(chargeSource?.metodo_pago || "").trim().toLowerCase() === "efectivo"
        ? "Efectivo"
        : "Sin registro";
  const sellerAmount = roundCurrency(Number(chargeSource?.monto_paga_vendedor || 0));
  const buyerAmount = roundCurrency(Number(chargeSource?.monto_paga_comprador || 0));
  const chargePreview = useMemo(() => {
    const total = roundCurrency(totalServicePrice);
    if (editablePaidStatus === "si") {
      return {
        sellerAmount: total,
        buyerAmount: 0,
        buyerDebt: 0,
      };
    }
    if (editablePaidStatus === "no") {
      return {
        sellerAmount: 0,
        buyerAmount: 0,
        buyerDebt: total,
      };
    }

    const seller = roundCurrency(Math.max(0, Math.min(total, editableSellerAmount)));
    const buyer = roundCurrency(Math.max(0, total - seller));
    return {
      sellerAmount: seller,
      buyerAmount: buyer,
      buyerDebt: buyer,
    };
  }, [editablePaidStatus, editableSellerAmount, totalServicePrice]);
  const displayedSellerAmount = chargeEditing ? chargePreview.sellerAmount : sellerAmount;
  const displayedBuyerAmount = chargeEditing ? chargePreview.buyerAmount : buyerAmount;
  const displayedBuyerDebt = chargeEditing
    ? roundCurrency(chargePreview.buyerDebt + (chargeSource?.estado_pedido === "Entregado" ? 0 : latePickupFee))
    : buyerDebt;

  const loadSellerWhatsappPreview = async (mode: "single" | "grouped") => {
    if (!externalShipping?._id) return;

    setSellerWhatsappLoading(true);
    try {
      const response = await getExternalGuideWhatsappPreviewAPI(String(externalShipping._id), {
        target: "seller",
        mode,
      });
      if (!response?.success) {
        message.error(response?.message || "No se pudo cargar la vista previa");
        return;
      }

      setSellerWhatsappPreview(response);
      setSellerWhatsappMode(mode);
      setSellerWhatsappExcludedIds([]);
    } catch (error) {
      console.error(error);
      message.error("No se pudo cargar la vista previa");
    } finally {
      setSellerWhatsappLoading(false);
    }
  };

  const handleSendBuyerGuideWhatsapp = async () => {
    if (!canSendGuideWhatsapp) {
      message.warning("Solo superadmins pueden enviar la guia por WhatsApp");
      return;
    }
    if (!externalShipping?._id) {
      message.warning("No se pudo identificar el pedido");
      return;
    }
    if (!externalShipping?.numero_guia) {
      message.warning("El pedido debe tener numero de guia antes de enviar WhatsApp");
      return;
    }

    setSendingBuyerWhatsapp(true);
    try {
      const response = await sendExternalGuideWhatsappWithTargetAPI(String(externalShipping._id), {
        target: "buyer",
        mode: "single",
      });
      if (!response?.success) {
        message.error(response.message || "No se pudo enviar WhatsApp");
        return;
      }

      const sentCount = Number(response.sentCount || 0);
      const failedCount = Number(response.failedCount || 0);
      const skippedCount = Number(response.skippedCount || 0);
      if (failedCount || skippedCount) {
        message.warning(`WhatsApp enviados: ${sentCount}. Fallidos/omitidos: ${failedCount + skippedCount}`);
        return;
      }
      message.success(`WhatsApp enviados: ${sentCount}`);
    } catch (error) {
      console.error(error);
      message.error("No se pudo enviar WhatsApp");
    } finally {
      setSendingBuyerWhatsapp(false);
    }
  };

  const handleOpenSellerWhatsappModal = async () => {
    if (!canSendGuideWhatsapp) {
      message.warning("Solo superadmins pueden enviar la guia por WhatsApp");
      return;
    }
    if (!externalShipping?._id) {
      message.warning("No se pudo identificar el pedido");
      return;
    }
    if (!externalShipping?.numero_guia) {
      message.warning("El pedido debe tener numero de guia antes de enviar WhatsApp");
      return;
    }

    setSellerWhatsappModalVisible(true);
    setSellerWhatsappExcludedIds([]);
    await loadSellerWhatsappPreview("single");
  };

  const handleSendSellerGuideWhatsapp = async () => {
    if (!externalShipping?._id) return;

    setSendingSellerWhatsapp(true);
    try {
      const selectedGuideIds = sellerWhatsappVisibleRows.map((item: any) => String(item?._id || item?.id || "").trim()).filter(Boolean);
      if (selectedGuideIds.length === 0) {
        message.warning("No hay guias seleccionadas para enviar");
        return;
      }

      const response = await sendExternalGuideWhatsappWithTargetAPI(String(externalShipping._id), {
        target: "seller",
        mode: sellerWhatsappMode,
        selectedGuideIds,
      });
      if (!response?.success) {
        message.error(response.message || "No se pudo enviar WhatsApp");
        return;
      }

      const sentCount = Number(response.sentCount || 0);
      const failedCount = Number(response.failedCount || 0);
      const skippedCount = Number(response.skippedCount || 0);
      if (failedCount || skippedCount) {
        message.warning(`WhatsApp enviados: ${sentCount}. Fallidos/omitidos: ${failedCount + skippedCount}`);
        return;
      }
      message.success(`WhatsApp enviados: ${sentCount}`);
      setSellerWhatsappModalVisible(false);
    } catch (error) {
      console.error(error);
      message.error("No se pudo enviar WhatsApp");
    } finally {
      setSendingSellerWhatsapp(false);
    }
  };

  const sellerWhatsappPreviewRows = Array.isArray(sellerWhatsappPreview?.rows)
    ? sellerWhatsappPreview.rows
    : Array.isArray(sellerWhatsappPreview?.data)
      ? sellerWhatsappPreview.data
      : [];

  const sellerWhatsappVisibleRows = sellerWhatsappPreviewRows.filter((item: any) => {
    const id = String(item?._id || item?.id || "").trim();
    return id && !sellerWhatsappExcludedIds.includes(id);
  });

  const handleBuyerPaymentTypeChange = (nextType: "1" | "2" | "4") => {
    form.setFieldValue("tipo_de_pago", nextType);

    if (nextType === "1") {
      form.setFieldValue("subtotal_qr", buyerDebt);
      form.setFieldValue("subtotal_efectivo", 0);
      return;
    }

    if (nextType === "2") {
      form.setFieldValue("subtotal_qr", 0);
      form.setFieldValue("subtotal_efectivo", buyerDebt);
      return;
    }

    const currentQr = roundCurrency(Number(form.getFieldValue("subtotal_qr") || 0));
    if (currentQr > 0 && currentQr < buyerDebt) {
      form.setFieldValue("subtotal_qr", currentQr);
      form.setFieldValue("subtotal_efectivo", roundCurrency(buyerDebt - currentQr));
      return;
    }

    const half = roundCurrency(buyerDebt / 2);
    form.setFieldValue("subtotal_qr", half);
    form.setFieldValue("subtotal_efectivo", roundCurrency(buyerDebt - half));
  };

  const handleChargeStatusChange = (value: "si" | "no" | "mixto") => {
    form.setFieldValue("esta_pagado", value);
    if (value === "si") {
      form.setFieldValue("monto_paga_vendedor", roundCurrency(totalServicePrice));
      if (!form.getFieldValue("metodo_pago")) form.setFieldValue("metodo_pago", "efectivo");
    } else if (value === "no") {
      form.setFieldValue("monto_paga_vendedor", 0);
      form.setFieldValue("metodo_pago", "");
    } else if (!form.getFieldValue("metodo_pago")) {
      form.setFieldValue("metodo_pago", "efectivo");
    }
  };

  const handleSaveChargeSummary = async () => {
    if (!externalShipping?._id || !canEditChargeSummary) return;

    const paidStatus = normalizePaidStatus(form.getFieldValue("esta_pagado"));
    const sellerAmountToSave =
      paidStatus === "si"
        ? roundCurrency(totalServicePrice)
        : paidStatus === "no"
          ? 0
          : roundCurrency(Number(form.getFieldValue("monto_paga_vendedor") || 0));
    const buyerAmountToSave =
      paidStatus === "mixto" ? roundCurrency(totalServicePrice - sellerAmountToSave) : 0;
    const sellerMethodToSave =
      sellerAmountToSave > 0 ? String(form.getFieldValue("metodo_pago") || "").trim().toLowerCase() : "";

    if (paidStatus === "mixto" && (sellerAmountToSave <= 0 || buyerAmountToSave <= 0)) {
      message.error("En pago mixto el monto vendedor debe ser mayor a 0 y menor al total");
      return;
    }
    if (sellerAmountToSave > 0 && sellerMethodToSave !== "efectivo" && sellerMethodToSave !== "qr") {
      message.error("Debe indicar si el pago del vendedor fue efectivo o QR");
      return;
    }

    setChargeSaving(true);
    try {
      const response = await updateExternalSaleAPI(externalShipping._id, {
        esta_pagado: paidStatus,
        monto_paga_vendedor: sellerAmountToSave,
        monto_paga_comprador: buyerAmountToSave,
        metodo_pago: sellerMethodToSave,
      });

      if (!response.success) {
        message.error(response.message || "No se pudo actualizar el resumen del cobro");
        return;
      }

      setChargeOverride({
        esta_pagado: paidStatus,
        monto_paga_vendedor: sellerAmountToSave,
        monto_paga_comprador: buyerAmountToSave,
        deuda_comprador: buyerAmountToSave,
        saldo_cobrar: buyerAmountToSave,
        metodo_pago: sellerMethodToSave,
      });
      message.success("Resumen del cobro actualizado");
      setChargeEditing(false);
    } catch (error) {
      console.error(error);
      message.error("Error actualizando el resumen del cobro");
    } finally {
      setChargeSaving(false);
    }
  };

  const handleSubtotalQrChange = (value: number | null) => {
    if (tipoPagoEntrega !== "4") return;

    let nextQr = roundCurrency(Number(value || 0));
    if (nextQr < 0) nextQr = 0;
    if (nextQr > buyerDebt) nextQr = buyerDebt;

    form.setFieldValue("subtotal_qr", nextQr);
    form.setFieldValue("subtotal_efectivo", roundCurrency(Math.max(0, buyerDebt - nextQr)));
  };

  const handleAnnulExternalSale = async () => {
    if (!externalShipping?._id || !canAnnulExternal) return;

    const trimmedReason = String(annulReason || "").trim();
    if (!trimmedReason) {
      message.error("Debes indicar el motivo de la anulacion");
      return;
    }

    setAnnulling(true);
    try {
      const response = await annulExternalSaleAPI(String(externalShipping._id), trimmedReason);
      if (!response.success) {
        message.error(response.message || "No se pudo anular el pedido externo");
        return;
      }

      message.success("Pedido externo anulado");
      setAnnulModalVisible(false);
      setAnnulReason("");
      onSaved();
    } catch (error) {
      console.error(error);
      message.error("No se pudo anular el pedido externo");
    } finally {
      setAnnulling(false);
    }
  };

  const handlePrintExternalQRDirect = async (options: ShippingLabelPrintOptions) => {
    if (!externalShipping?.numero_guia) {
      message.warning("Esta entrega no tiene numero de guia para imprimir");
      return;
    }

    setPrintingQr(true);
    try {
      const printerName = await resolvePreferredQzPrinter();
      if (!printerName) {
        message.warning("No se encontraron impresoras en QZ Tray");
        return;
      }

      const labelImage = await buildDirectShippingLabelImageData({
        guideNumber: String(externalShipping.numero_guia || ""),
        clientName: externalShipping.comprador,
        clientPhone: externalShipping.telefono_comprador,
        clientCi: externalShipping.carnet_comprador,
        origin: externalShipping?.sucursal?.nombre || "Externo",
        destination: externalShipping?.lugar_entrega || externalShipping?.sucursal?.nombre || "Externo",
        ticketWidthMm: options.ticketWidthMm,
        qrSizeMm: options.qrSizeMm,
      });

      const pixelConfig = await createPixelConfig(printerName, {
        widthMm: labelImage.widthMm,
        heightMm: labelImage.heightMm,
      });

      await qzPrint(pixelConfig, [
        {
          type: "pixel",
          format: "image",
          flavor: "base64",
          data: toBase64Png(labelImage.dataUrl),
          options: { interpolation: "nearest-neighbor" },
        },
      ]);

      message.success("Etiqueta enviada a la impresora");
    } catch (error) {
      console.error(error);
      message.error("No se pudo imprimir. Revisa QZ Tray o la impresora.");
    } finally {
      setPrintingQr(false);
    }
  };

  const handleOpenPrintOptions = () => {
    const draftOptions = getStoredLabelPrintOptions();

    Modal.confirm({
      title: `Imprimir etiqueta ${serviceLabel.toLowerCase()}`,
      width: 900,
      content: (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, marginTop: 12 }}>
          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Ancho ticket</div>
            <Select
              defaultValue={draftOptions.ticketWidthMm}
              style={{ width: "100%" }}
              options={ticketWidthOptions}
              onChange={(value) => {
                draftOptions.ticketWidthMm = value;
              }}
            />
          </div>
          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Tamano QR</div>
            <Select
              defaultValue={draftOptions.qrSizeMm}
              style={{ width: "100%" }}
              options={qrSizeOptions}
              onChange={(value) => {
                draftOptions.qrSizeMm = value;
              }}
            />
          </div>
          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Pausa</div>
            <Select
              defaultValue={draftOptions.printDelayMs}
              style={{ width: "100%" }}
              options={printDelayOptions}
              onChange={(value) => {
                draftOptions.printDelayMs = value;
              }}
            />
          </div>
          <div style={{ gridColumn: "1 / -1" }}>
            <QzPrinterSelector />
          </div>
        </div>
      ),
      okText: "Imprimir",
      cancelText: "Cancelar",
      onOk: async () => {
        persistLabelPrintOptions(draftOptions);
        await handlePrintExternalQRDirect(draftOptions);
      },
    });
  };

  useEffect(() => {
    if (!visible || !externalShipping) return;

    const initialDeliveryType = normalizeDeliveryPaymentCode(externalShipping.tipo_de_pago);
    const initialQr = roundCurrency(Number(externalShipping.subtotal_qr || 0));
    const initialEfectivo = roundCurrency(Number(externalShipping.subtotal_efectivo || 0));
    let nextDeliveryType: "1" | "2" | "4" | "" = initialDeliveryType;
    let nextSubtotalQr = initialQr;
    let nextSubtotalEfectivo = initialEfectivo;

    if (isDeliveredLikeStatus(externalShipping.estado_pedido || "En Espera") && buyerDebt > 0) {
      if (initialDeliveryType === "1") {
        nextSubtotalQr = buyerDebt;
        nextSubtotalEfectivo = 0;
      } else if (initialDeliveryType === "2") {
        nextSubtotalQr = 0;
        nextSubtotalEfectivo = buyerDebt;
      } else if (initialDeliveryType === "4") {
        if (Math.abs(roundCurrency(initialQr + initialEfectivo) - buyerDebt) > 0.01) {
          const half = roundCurrency(buyerDebt / 2);
          nextSubtotalQr = half;
          nextSubtotalEfectivo = roundCurrency(buyerDebt - half);
        }
      } else {
        nextDeliveryType = "2";
        nextSubtotalQr = 0;
        nextSubtotalEfectivo = buyerDebt;
      }
    } else {
      nextDeliveryType = "";
      nextSubtotalQr = 0;
      nextSubtotalEfectivo = 0;
    }

    form.setFieldsValue({
      carnet_vendedor: externalShipping.carnet_vendedor || "",
      vendedor: externalShipping.vendedor || "",
      telefono_vendedor: externalShipping.telefono_vendedor || "",
      comprador: externalShipping.comprador || "",
      telefono_comprador: externalShipping.telefono_comprador || "",
      destino_sucursal_id:
        getBranchId(externalShipping?.destino_sucursal_id) ||
        getBranchId(externalShipping?.destino_sucursal) ||
        getBranchId(externalShipping?.sucursal) ||
        undefined,
      descripcion_paquete: externalShipping.descripcion_paquete || "",
      precio_paquete: packagePrice,
      esta_pagado: externalShipping.esta_pagado || "no",
      metodo_pago: externalShipping.metodo_pago || "",
      monto_paga_vendedor: roundCurrency(Number(externalShipping.monto_paga_vendedor || 0)),
      estado_pedido: resolvePickupStatus(externalShipping.estado_pedido || "LISTO PARA RECOGER", externalShipping),
      tipo_de_pago: nextDeliveryType,
      subtotal_qr: nextSubtotalQr,
      subtotal_efectivo: nextSubtotalEfectivo,
    });
    setChargeOverride(null);
    setChargeEditing(false);
    setAnnulModalVisible(false);
    setAnnulReason("");
  }, [externalShipping?._id, form, packagePrice, visible]);

  const handleSave = async (values: any) => {
    if (!externalShipping?._id) return;
    if (courierMode) {
      if (!canEditDelivery || values.estado_pedido !== "Entregado") { message.info("Selecciona Entregado para confirmar la entrega"); return; }
      setLoading(true);
      try { await deliverCourierOrderAPI(externalShipping._id); message.success("Paquete entregado"); onSaved(); }
      catch (error: any) { message.error(error?.response?.data?.msg || "No se pudo confirmar la entrega"); }
      finally { setLoading(false); }
      return;
    }
    if (isDeliveryLocked) {
      message.warning("Esta entrega ya supero los 5 dias como entregada. Solo se puede ver.");
      return;
    }
    setLoading(true);
    try {
      if (!externalShipping?.destino_paqueteria && isDeliveredLikeStatus(values.estado_pedido) && buyerDebt > 0) {
        const deliveryType = normalizeDeliveryPaymentCode(values.tipo_de_pago);
        const qrAmount = deliveryType === "1" ? buyerDebt : roundCurrency(Number(form.getFieldValue("subtotal_qr") || 0));
        const efectivoAmount = deliveryType === "2" ? buyerDebt : roundCurrency(Number(form.getFieldValue("subtotal_efectivo") || 0));

        if (!deliveryType) {
          message.error("Debes indicar como pago el comprador al entregar");
          return;
        }

        if (deliveryType === "4") {
          if (qrAmount <= 0 || efectivoAmount <= 0) {
            message.error("En entrega mixta ambos montos deben ser mayores a 0");
            return;
          }
          if (Math.abs(roundCurrency(qrAmount + efectivoAmount) - buyerDebt) > 0.01) {
            message.error("La suma de QR + efectivo debe ser igual a la deuda del comprador");
            return;
          }
        } else if (deliveryType === "1" && Math.abs(qrAmount - buyerDebt) > 0.01) {
          message.error("El subtotal QR debe ser igual a la deuda del comprador");
          return;
        } else if (deliveryType === "2" && Math.abs(efectivoAmount - buyerDebt) > 0.01) {
          message.error("El subtotal efectivo debe ser igual a la deuda del comprador");
          return;
        }
      }

      const normalizedType = normalizeDeliveryPaymentCode(values.tipo_de_pago);
      const nextDestinationBranchId = String(values.destino_sucursal_id || "").trim();
      const currentDestinationBranchId = String(
        externalShipping?.destino_sucursal_id ||
        getBranchId(externalShipping?.destino_sucursal) ||
        getBranchId(externalShipping?.sucursal) ||
        ""
      ).trim();
      const pickedUpBySeller = values.estado_pedido === PICKED_UP_BY_VENDOR_LABEL;
      const deliveredLikeStatus = isDeliveredLikeStatus(values.estado_pedido);
      const payload = {
        ...(canEditBuyerName ? { comprador: String(values.comprador || "").trim() } : {}),
        ...(canEditDestination && !externalShipping?.destino_paqueteria && nextDestinationBranchId && nextDestinationBranchId !== currentDestinationBranchId
          ? { destino_sucursal_id: nextDestinationBranchId }
          : {}),
        estado_pedido: deliveredLikeStatus ? "Entregado" : values.estado_pedido,
        mostrar_recogido_por_vendedor: pickedUpBySeller,
        delivered: deliveredLikeStatus,
        tipo_de_pago:
          !externalShipping?.destino_paqueteria && deliveredLikeStatus && buyerDebt > 0 && normalizedType
            ? DELIVERY_PAYMENT_LABEL_BY_CODE[normalizedType]
            : "",
        subtotal_qr:
          !externalShipping?.destino_paqueteria && deliveredLikeStatus && buyerDebt > 0
            ? normalizedType === "1" ? buyerDebt : normalizedType === "4" ? Number(form.getFieldValue("subtotal_qr") || 0) : 0
            : 0,
        subtotal_efectivo:
          !externalShipping?.destino_paqueteria && deliveredLikeStatus && buyerDebt > 0
            ? normalizedType === "2" ? buyerDebt : normalizedType === "4" ? Number(form.getFieldValue("subtotal_efectivo") || 0) : 0
            : 0,
      };

      const response = await updateExternalSaleAPI(externalShipping._id, payload);
      if (!response.success) {
        message.error(response.message || "No se pudo actualizar la entrega externa");
        return;
      }

      message.success(`Entrega ${serviceLabel.toLowerCase()} actualizada`);
      onSaved();
    } catch (error) {
      console.error(error);
      message.error("Error actualizando la entrega externa");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Modal
        title={`Detalle ${serviceLabel} ${externalShipping?.numero_guia || externalShipping?._id || ""}`}
        open={visible}
        onCancel={onClose}
        footer={null}
        width={860}
        destroyOnClose
      >
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
          <Space wrap>
          {canAnnulExternal && (
            <Button danger disabled={printingQr || sendingBuyerWhatsapp || sendingSellerWhatsapp || loading} onClick={() => setAnnulModalVisible(true)}>
              Anular pedido
            </Button>
          )}
          {!courierMode && <Button
            icon={<PrinterOutlined />}
            loading={printingQr}
            disabled={!externalShipping?.numero_guia || sendingBuyerWhatsapp || sendingSellerWhatsapp}
            onClick={handleOpenPrintOptions}
          >
            Imprimir etiqueta
          </Button>}
          {canSendGuideWhatsapp && !externalShipping?.destino_paqueteria && (
            <>
              <Button
                icon={<WhatsAppOutlined />}
                loading={sendingBuyerWhatsapp}
                disabled={!externalShipping?.numero_guia || printingQr || sendingSellerWhatsapp}
                onClick={() => void handleSendBuyerGuideWhatsapp()}
              >
                WhatsApp comprador
              </Button>
              <Button
                icon={<WhatsAppOutlined />}
                loading={sendingSellerWhatsapp}
                disabled={!externalShipping?.numero_guia || printingQr || sendingBuyerWhatsapp}
                onClick={() => void handleOpenSellerWhatsappModal()}
              >
                WhatsApp vendedor
              </Button>
            </>
          )}
          </Space>
        </div>
        {isAnnulled && (
          <div style={{ marginBottom: 12, padding: 12, borderRadius: 10, background: "#fff1f0", border: "1px solid #ffccc7", color: "#a8071a" }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>
              Este pedido fue anulado y ya no genera impacto economico ni operativo.
            </div>
            <div style={{ color: "#5c0011" }}>
              <strong>Motivo:</strong> {String(externalShipping?.motivo_anulacion || "Sin motivo registrado")}
            </div>
            {canViewAnnulledBy && externalShipping?.anulado_por && (
              <div style={{ marginTop: 4, color: "#5c0011" }}>
                <strong>Anulado por:</strong> {String(externalShipping.anulado_por)}
              </div>
            )}
          </div>
        )}
        {isDeliveryLocked && (
          <div style={{ marginBottom: 12, padding: 12, borderRadius: 10, background: "#fff7e6", border: "1px solid #ffd591", color: "#ad6800" }}>
            Esta entrega ya supero los 5 dias como entregada. Solo se puede ver.
          </div>
        )}
        <Form form={form} layout="vertical" onFinish={handleSave} onFinishFailed={({ errorFields }) => {
          const firstError = errorFields[0];
          message.error(firstError?.errors?.[0] || "Revisa los campos obligatorios antes de guardar");
          if (firstError) form.scrollToField(firstError.name);
        }}>
        <DeliveryDateMetadata
          createdAt={externalShipping?.fecha_pedido}
          pickedUpAt={externalShipping?.hora_entrega_real}
        />
        <Card title="Informacion del Vendedor" bordered={false}>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Numero de guia">
                <Input value={externalShipping?.numero_guia || "Sin guia"} readOnly />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item label="Carnet" name="carnet_vendedor">
                <Input readOnly />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Nombre" name="vendedor">
                <Input readOnly />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Celular" name="telefono_vendedor">
                <Input readOnly />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        <Card title="Informacion del Cliente" bordered={false}>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Nombre Cliente" name="comprador">
                <Input readOnly={!canEditBuyerName} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Celular" name="telefono_comprador">
                <Input readOnly />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        <Card title="Detalle del Paquete" bordered={false} style={{ marginTop: 16 }}>
          <Row gutter={16}>
            <Col span={24}>
              <Form.Item label="Descripcion del paquete" name="descripcion_paquete">
                <Input.TextArea rows={3} readOnly />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="Precio del paquete" name="precio_paquete">
                <InputNumber prefix="Bs." style={{ width: "100%" }} readOnly />
              </Form.Item>
            </Col>
            {!courierMode && <Col span={8}>
              <Form.Item label="Precio del envio">
                <Input value={`Bs. ${shippingPrice.toFixed(2)}`} readOnly />
              </Form.Item>
            </Col>}
            <Col span={8}>
              <Form.Item label="Precio total del servicio">
                <Input value={`Bs. ${totalServicePrice.toFixed(2)}`} readOnly />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item label="Saldo del paquete">
                <Input value={`Bs. ${packageSaldo.toFixed(2)}`} readOnly />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        {canEditDestination && !externalShipping?.destino_paqueteria && (
          <Card title="Sucursal destino" bordered={false} style={{ marginTop: 16 }}>
            <Row gutter={16}>
              <Col span={24}>
                <Form.Item
                  label="Sucursal destino"
                  name="destino_sucursal_id"
                  rules={[{ required: true, message: "Selecciona la sucursal destino" }]}
    >
                  <Select
                    disabled={!canEditDestination}
                    placeholder="Selecciona la sucursal destino"
                    options={sucursals.map((branch: any) => ({
                      value: String(branch?._id || ""),
                      label: String(branch?.nombre || ""),
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col span={24}>
                <div style={{ marginBottom: 8, color: "#6b7280", fontSize: 12 }}>
                  Disponible para usuarios con permiso de edicion.
                </div>
              </Col>
            </Row>
          </Card>
        )}

        <Card
          title="Resumen del Cobro"
          bordered={false}
          style={{ marginTop: 16 }}
          extra={
            canEditChargeSummary ? (
              <Space>
                {chargeEditing && (
                  <Button
                    size="small"
                    icon={<SaveOutlined />}
                    loading={chargeSaving}
                    onClick={() => void handleSaveChargeSummary()}
                  >
                    Guardar
                  </Button>
                )}
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  disabled={chargeSaving}
                  onClick={() => {
                    if (chargeEditing) {
                      form.setFieldsValue({
                        esta_pagado: externalShipping?.esta_pagado || "no",
                        metodo_pago: externalShipping?.metodo_pago || "",
                        monto_paga_vendedor: roundCurrency(Number(externalShipping?.monto_paga_vendedor || 0)),
                      });
                    }
                    setChargeEditing((prev) => !prev);
                  }}
                />
              </Space>
            ) : undefined
          }
        >
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item label="Estado inicial del cobro">
                {chargeEditing ? (
                  <Form.Item name="esta_pagado" noStyle>
                    <Select
                      onChange={handleChargeStatusChange}
                      options={[
                        { value: "no", label: "No pagado" },
                        { value: "si", label: "Ya pagado" },
                        { value: "mixto", label: "Mixto" },
                      ]}
                    />
                  </Form.Item>
                ) : (
                  <Input
                    value={
                      externalPaidStatus === "mixto"
                        ? "Mixto"
                        : externalPaidStatus === "si"
                          ? "Ya pagado"
                          : "No pagado"
                    }
                    readOnly
                  />
                )}
              </Form.Item>
            </Col>
            {!courierMode && <Col span={8}>
              <Form.Item label="Pago del vendedor registrado">
                {chargeEditing ? (
                  <Form.Item name="metodo_pago" noStyle>
                    <Select
                      disabled={displayedSellerAmount <= 0}
                      options={[
                        { value: "efectivo", label: "Efectivo" },
                        { value: "qr", label: "QR" },
                      ]}
                      placeholder="Selecciona tipo de pago"
                    />
                  </Form.Item>
                ) : (
                  <Input value={sellerPaymentLabel} readOnly />
                )}
              </Form.Item>
            </Col>}
            <Col span={8}>
              <Form.Item label="Monto vendedor">
                {chargeEditing ? (
                  <Form.Item name="monto_paga_vendedor" noStyle>
                    <InputNumber
                      prefix="Bs."
                      min={0}
                      max={totalServicePrice}
                      precision={2}
                      disabled={editablePaidStatus !== "mixto"}
                      style={{ width: "100%" }}
                    />
                  </Form.Item>
                ) : (
                  <Input value={`Bs. ${displayedSellerAmount.toFixed(2)}`} readOnly />
                )}
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Monto comprador">
                <Input value={`Bs. ${displayedBuyerAmount.toFixed(2)}`} readOnly />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Deuda comprador en el pedido">
                <Input value={`Bs. ${displayedBuyerDebt.toFixed(2)}`} readOnly />
              </Form.Item>
            </Col>
            {latePickupFee > 0 && (
              <Col span={12}>
                <Form.Item label="Multa por recojo tardio">
                  <Input value={`Bs. ${latePickupFee.toFixed(2)}`} readOnly style={{ backgroundColor: "#fff7e6", fontWeight: 700 }} />
                </Form.Item>
              </Col>
            )}
          </Row>
        </Card>

        <Card title="Entrega" bordered={false} style={{ marginTop: 16 }}>
          {courierMode && canEditDelivery && <div style={{ marginBottom: 12 }}>Al marcar entregado se registrará como cobrado por la paquetería el saldo pendiente del comprador, incluida la multa.</div>}
          <Row gutter={16}>
            <Col span={24}>
              <Form.Item name="estado_pedido" label="Estado del pedido" rules={[{ required: true }]}>
                <Radio.Group disabled={!canEditDelivery}>
                  <Radio.Button value="LISTO PARA RECOGER">Listo para recoger</Radio.Button>
                  {!courierMode && !externalShipping?.destino_paqueteria && <Radio.Button value="En camino">En camino</Radio.Button>}
                  <Radio.Button value="Entregado">Entregado</Radio.Button>
                  {isSimplePackage && !externalShipping?.destino_paqueteria && (
                    <Radio.Button value={PICKED_UP_BY_VENDOR_LABEL}>{PICKED_UP_BY_VENDOR_LABEL}</Radio.Button>
                  )}
                </Radio.Group>
              </Form.Item>
            </Col>
          </Row>

          {shouldAskBuyerPayment && (
            <>
              <Row gutter={16}>
                <Col span={24}>
                  <Form.Item name="tipo_de_pago" label="Tipo de pago del comprador" rules={[{ required: true }]}>
                    <Radio.Group
                      disabled={!canEditDelivery}
                      onChange={(event) => handleBuyerPaymentTypeChange(event.target.value)}
                    >
                      <Radio.Button value="1">Transferencia o QR</Radio.Button>
                      <Radio.Button value="2">Efectivo</Radio.Button>
                      <Radio.Button value="4">Efectivo + QR</Radio.Button>
                    </Radio.Group>
                  </Form.Item>
                </Col>
              </Row>

              {tipoPagoEntrega === "1" && (
                <Row gutter={16}>
                  <Col span={24}>
                    <Form.Item label="Subtotal QR">
                      <InputNumber
                        prefix="Bs."
                        value={buyerDebt}
                        readOnly
                        style={{ width: "100%", backgroundColor: "#fffbe6", fontWeight: "bold" }}
                      />
                    </Form.Item>
                  </Col>
                </Row>
              )}

              {tipoPagoEntrega === "2" && (
                <Row gutter={16}>
                  <Col span={24}>
                    <Form.Item label="Subtotal efectivo">
                      <InputNumber
                        prefix="Bs."
                        value={buyerDebt}
                        readOnly
                        style={{ width: "100%", backgroundColor: "#fffbe6", fontWeight: "bold" }}
                      />
                    </Form.Item>
                  </Col>
                </Row>
              )}

              {tipoPagoEntrega === "4" && (
                <Row gutter={16}>
                  <Col span={12}>
                    <Form.Item name="subtotal_qr" label="Subtotal QR">
                      <InputNumber
                        prefix="Bs."
                        min={0.01}
                        max={Math.max(0, roundCurrency(buyerDebt - 0.01))}
                        precision={2}
                        style={{ width: "100%" }}
                        disabled={!canEditDelivery}
                        onChange={handleSubtotalQrChange}
                      />
                    </Form.Item>
                  </Col>
                  <Col span={12}>
                    <Form.Item name="subtotal_efectivo" label="Subtotal efectivo">
                      <InputNumber
                        prefix="Bs."
                        value={subtotalEfectivo}
                        readOnly
                        style={{ width: "100%", backgroundColor: "#fffbe6", fontWeight: "bold" }}
                      />
                    </Form.Item>
                  </Col>
                </Row>
              )}
            </>
          )}

          <Row gutter={16}>
            <Col span={24}>
              <Form.Item label="Monto comprador a registrar">
                <Input value={`Bs. ${buyerDebt.toFixed(2)}`} readOnly />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        <div style={{ marginTop: 16, textAlign: "right" }}>
          <Button onClick={onClose} style={{ marginRight: 8 }}>
            Cerrar
          </Button>
          {canEditDelivery && (
            <Button type="primary" htmlType="submit" loading={loading}>
              Guardar cambios
            </Button>
          )}
        </div>
        </Form>
      </Modal>
      <Modal
        title="Enviar guia al vendedor"
        open={sellerWhatsappModalVisible}
        onCancel={() => setSellerWhatsappModalVisible(false)}
        onOk={() => void handleSendSellerGuideWhatsapp()}
        okText="Enviar WhatsApp"
        confirmLoading={sendingSellerWhatsapp || sellerWhatsappLoading}
        destroyOnClose
        width={720}
      >
        <Space direction="vertical" style={{ width: "100%" }} size="middle">
          <Radio.Group
            value={sellerWhatsappMode}
            onChange={(event) => {
              void loadSellerWhatsappPreview(event.target.value as "single" | "grouped");
            }}
          >
            <Radio.Button value="single">Solo esta</Radio.Button>
            <Radio.Button value="grouped">Agrupadas del dia</Radio.Button>
          </Radio.Group>

          <Card size="small" style={{ background: "#fafafa" }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>
              {sellerWhatsappMode === "grouped" ? "Guias que se enviaran" : "Guia que se enviara"}
            </div>
            <List
              loading={sellerWhatsappLoading}
              dataSource={sellerWhatsappVisibleRows}
              locale={{ emptyText: "No hay guias para mostrar" }}
              renderItem={(item: any) => (
                <List.Item>
                  <List.Item.Meta
                    title={`Guia ${item?.guia || item?.numero_guia || "Sin guia"}`}
                    description={[
                      item?.comprador || item?.nombre_comprador || "Sin comprador",
                      item?.telefono_comprador || item?.telefono || "Sin telefono",
                      item?.fecha_pedido ? moment(item.fecha_pedido).format("DD/MM/YYYY HH:mm") : "Sin fecha",
                    ].join(" · ")}
                  />
                  {sellerWhatsappMode === "grouped" && (
                    <Button
                      danger
                      type="text"
                      icon={<CloseOutlined />}
                      onClick={() => {
                        const id = String(item?._id || item?.id || "").trim();
                        if (!id) return;
                        setSellerWhatsappExcludedIds((current) => (current.includes(id) ? current : [...current, id]));
                      }}
                    />
                  )}
                </List.Item>
              )}
            />
          </Card>
        </Space>
      </Modal>
      <Modal
        title="Anular pedido externo"
        open={annulModalVisible}
        onCancel={() => {
          if (annulling) return;
          setAnnulModalVisible(false);
        }}
        onOk={() => void handleAnnulExternalSale()}
        okText="Anular"
        okButtonProps={{ danger: true, loading: annulling }}
        cancelText="Cancelar"
        destroyOnClose
      >
        <div style={{ marginBottom: 12, color: "#595959" }}>
          Esta accion no borra el pedido, pero lo dejara anulado y sin impacto en caja ni reportes.
        </div>
        <Input.TextArea
          rows={4}
          maxLength={500}
          placeholder="Motivo de la anulacion"
          value={annulReason}
          onChange={(event) => setAnnulReason(event.target.value)}
        />
      </Modal>
    </>
  );
};

export default ExternalShippingInfoModal;
