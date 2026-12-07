import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AutoComplete, Button, Card, Collapse, Form, Grid, Input, InputNumber, Modal, Segmented, Select, Space, Tag, Upload, message } from "antd";
import {
  ExternalContactSuggestion,
  getExternalContactSuggestionsAPI,
  registerExternalPackagesAPI,
} from "../../api/externalSale";
import {
  getPackageEscalationConfigAPI,
  getSimplePackageBranchPricesAPI,
  PackageDeliverySpace,
  PackageEscalationRange,
} from "../../api/simplePackage";
import { getSucursalsBasicAPI } from "../../api/sucursal";
import { createPixelConfig, qzPrint, resolvePreferredQzPrinter } from "../../utils/qzTray";
import QzPrinterSelector from "./QzPrinterSelector";
import {
  buildDirectShippingLabelImageData,
  DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS,
  ShippingLabelPrintOptions,
  toBase64Png,
} from "./shippingQrLabel";
import { DownloadOutlined, InboxOutlined, UploadOutlined } from "@ant-design/icons";
import PhoneCountryInput from "../../components/PhoneCountryInput";
import { createCourierOrderAPI } from "../../api/paqueteriaPortal";
import {
  downloadExternalPackagesTemplate,
  parseExternalPackagesFile,
  type ImportedExternalPackageRow,
} from "./externalPackagesImport";

interface ExternalPackagesFormModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated: () => void;
  currentSucursal?: { _id?: string; nombre?: string } | null;
  courier?: { company: any; routes: any[]; onImport: () => void };
}

const MIN_PACKAGES = 1;
const getBranchId = (value: any) => String(value?._id || value || "").trim();
const DEFAULT_EXTERNAL_RANGES: PackageEscalationRange[] = [
  { from: 1, to: 5, small_price: 5, large_price: 10 },
  { from: 6, to: 15, small_price: 4, large_price: 8 },
  { from: 16, to: null, small_price: 3, large_price: 6 },
];
const DEFAULT_DELIVERY_RANGES: PackageEscalationRange[] = [
  { from: 1, to: 5, small_price: 5, large_price: 5 },
  { from: 6, to: 15, small_price: 4, large_price: 4 },
  { from: 16, to: null, small_price: 3, large_price: 3 },
];
const DEFAULT_DELIVERY_SPACES: PackageDeliverySpace[] = [
  { size: "estandar", spaces: 1 },
  { size: "grande", spaces: 2 },
];
const PAYMENT_STATE_OPTIONS = [
  { label: "Pagado por vendedor", value: "si" },
  { label: "No pagado", value: "no" },
  { label: "Mixto", value: "mixto" },
];
const roundCurrency = (value: number) => +Number(value || 0).toFixed(2);
const getTotalPaymentAmount = (packagePrice: number, branchRoutePrice: number) =>
  roundCurrency(Number(packagePrice || 0) + Number(branchRoutePrice || 0));
const waitMs = (delayMs: number) => new Promise((resolve) => window.setTimeout(resolve, delayMs));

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
  ticketWidthMm: Number(localStorage.getItem("shippingLabelTicketWidthMm")) || DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS.ticketWidthMm,
  qrSizeMm: Number(localStorage.getItem("shippingLabelQrSizeMm")) || DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS.qrSizeMm,
  printDelayMs: Number(localStorage.getItem("shippingLabelPrintDelayMs")) || DEFAULT_SHIPPING_LABEL_PRINT_OPTIONS.printDelayMs,
});

const persistLabelPrintOptions = (options: ShippingLabelPrintOptions) => {
  localStorage.setItem("shippingLabelTicketWidthMm", String(options.ticketWidthMm));
  localStorage.setItem("shippingLabelQrSizeMm", String(options.qrSizeMm));
  localStorage.setItem("shippingLabelPrintDelayMs", String(options.printDelayMs));
};

type SuggestionField = "seller_carnet" | "name" | "phone";
type SuggestionOption = {
  value: string;
  label: JSX.Element;
  contact: ExternalContactSuggestion;
};

const buildPackages = (count: number, existing: any[] = []) =>
  Array.from({ length: count }, (_, index) => ({
    comprador: existing[index]?.comprador || "",
    descripcion_paquete: existing[index]?.descripcion_paquete || "",
    telefono_comprador: existing[index]?.telefono_comprador || "",
    package_size: existing[index]?.package_size || "estandar",
    precio_paquete: existing[index]?.precio_paquete ?? undefined,
    esta_pagado: existing[index]?.esta_pagado ?? "no",
    monto_paga_vendedor: existing[index]?.monto_paga_vendedor ?? 0,
    monto_paga_comprador: existing[index]?.monto_paga_comprador ?? 0,
    destino_sucursal_id: existing[index]?.destino_sucursal_id || "",
    precio_entre_sucursal: existing[index]?.precio_entre_sucursal ?? 0,
    delivery_spaces: existing[index]?.delivery_spaces ?? 1,
  }));

const getSuggestionValue = (contact: ExternalContactSuggestion, field: SuggestionField) => {
  if (field === "seller_carnet") return contact.carnet_vendedor || "";
  if (field === "phone") return contact.telefono || "";
  return contact.nombre || "";
};

const normalizeSearchText = (value: string) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

const buildSuggestionLabel = (contact: ExternalContactSuggestion) => (
  <div style={{ display: "flex", flexDirection: "column" }}>
    <span>{contact.nombre || "Sin nombre"}</span>
    <small style={{ color: "#666" }}>
      {[contact.carnet_vendedor ? `CI: ${contact.carnet_vendedor}` : "", contact.telefono ? `Cel: ${contact.telefono}` : ""]
        .filter(Boolean)
        .join(" | ")}
      {contact.source === "buyer" ? " comprador historico" : " vendedor historico"}
    </small>
  </div>
);

const ExternalPackagesFormModal = ({ visible, onClose, onCreated, currentSucursal, courier }: ExternalPackagesFormModalProps) => {
  const [form] = Form.useForm();
  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
  const [loading, setLoading] = useState(false);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [packageCount, setPackageCount] = useState<number>(MIN_PACKAGES);
  const [suggestionOptions, setSuggestionOptions] = useState<Record<string, SuggestionOption[]>>({});
  const [branchOptions, setBranchOptions] = useState<{ value: string; label: string }[]>([]);
  const [branchPrices, setBranchPrices] = useState<any[]>([]);
  const [escalationRanges] = useState<PackageEscalationRange[]>(DEFAULT_EXTERNAL_RANGES);
  const [escalationConfigs, setEscalationConfigs] = useState<any[]>([]);
  const [labelPrintOptions, setLabelPrintOptions] = useState<ShippingLabelPrintOptions>(getStoredLabelPrintOptions);
  const [importedFileName, setImportedFileName] = useState<string>("");
  const [importedRowsCount, setImportedRowsCount] = useState(0);
  const [importingFile, setImportingFile] = useState(false);
  const suggestionRequestIds = useRef<Record<string, number>>({});
  const courierImportToken = useRef("");
  const [courierProcessed, setCourierProcessed] = useState(0);
  const [courierAttempted, setCourierAttempted] = useState(false);

  const packageRows = useMemo(() => Array.from({ length: packageCount }, (_, i) => i), [packageCount]);
  const watchedPackages = Form.useWatch("paquetes", form) || [];
  const totalsSummary = useMemo(() => {
    const rows = buildPackages(packageCount, watchedPackages).slice(0, packageCount);
    const delivery = rows.reduce((sum, row) => sum + roundCurrency(Number(row?.precio_entre_sucursal || 0)), 0);
    const total = rows.reduce(
      (sum, row) => sum + getTotalPaymentAmount(Number(row?.precio_paquete || 0), Number(row?.precio_entre_sucursal || 0)),
      0
    );
    const sellerDebt = rows.reduce((sum, row) => {
      const rowTotal = getTotalPaymentAmount(Number(row?.precio_paquete || 0), Number(row?.precio_entre_sucursal || 0));
      const mode = String(row?.esta_pagado || "no").trim().toLowerCase();
      if (mode === "si") return sum + rowTotal;
      if (mode === "mixto") return sum + roundCurrency(Number(row?.monto_paga_vendedor || 0));
      return sum;
    }, 0);
    const buyerDebt = rows.reduce((sum, row) => {
      const rowTotal = getTotalPaymentAmount(Number(row?.precio_paquete || 0), Number(row?.precio_entre_sucursal || 0));
      const mode = String(row?.esta_pagado || "no").trim().toLowerCase();
      if (mode === "no") return sum + rowTotal;
      if (mode === "mixto") return sum + roundCurrency(Number(row?.monto_paga_comprador || 0));
      return sum;
    }, 0);

    return { delivery, total, sellerDebt, buyerDebt };
  }, [packageCount, watchedPackages]);
  const hasSellerPayment = useMemo(
    () =>
      watchedPackages
        .slice(0, packageCount)
        .some((row: any) => row?.esta_pagado !== "no" && Number(row?.monto_paga_vendedor || 0) > 0),
    [packageCount, watchedPackages]
  );
  const watchedOriginBranchId = Form.useWatch("origen_sucursal_id", form);
  const watchedDestinationBranchId = Form.useWatch("destino_sucursal_id", form);
  const currentSucursalId = String(currentSucursal?._id || localStorage.getItem("sucursalId") || "").trim();
  const currentSucursalName = String(
    currentSucursal?.nombre || localStorage.getItem("sucursalNombre") || "Sucursal actual"
  ).trim();

  const getEscalatedPackagePrice = (position = packageCount, packageSize = "estandar", routeId = "") => {
    if (courier) return Number(packageSize === "grande" ? courier.company?.tarifa_grande ?? courier.company?.tarifa_fija ?? 0 : courier.company?.tarifa_pequena ?? courier.company?.tarifa_fija ?? 0);
    const courierRoute = branchPrices.find((row: any) => String(row?._id || "") === String(routeId) && row?.destino_tipo === "paqueteria");
    if (courierRoute) return Number(packageSize === "grande" ? courierRoute?.destino_paqueteria?.tarifa_grande ?? courierRoute?.destino_paqueteria?.tarifa_fija ?? 0 : courierRoute?.destino_paqueteria?.tarifa_pequena ?? courierRoute?.destino_paqueteria?.tarifa_fija ?? 0);
    const config = escalationConfigs.find(
      (row: any) => String(row?.route?._id || row?.route || "") === String(routeId) && row?.service_origin === "external"
    );
    const matrix = config?.external_pricing;
    if (matrix) {
      return roundCurrency(Number(packageSize === "grande" ? matrix.large_price : matrix.small_price) || 0);
    }
    const ranges = Array.isArray(config?.ranges) && config.ranges.length ? config.ranges : escalationRanges;
    const safeCount = Math.max(MIN_PACKAGES, Number(position || MIN_PACKAGES));
    const range =
      ranges.find((row: PackageEscalationRange) => safeCount >= row.from && (row.to === null || row.to === undefined || safeCount <= row.to)) ||
      ranges[ranges.length - 1] ||
      DEFAULT_EXTERNAL_RANGES[0];
    return roundCurrency(packageSize === "grande" ? Number(range.large_price || 0) : Number(range.small_price || 0));
  };

  const getSmallSpaceLimit = (routeId = "") => {
    const globalConfig = escalationConfigs.find(
      (row: any) => !String(row?.route?._id || row?.route || "") && row?.service_origin === "delivery"
    );
    const config = escalationConfigs.find(
      (row: any) => String(row?.route?._id || row?.route || "") === String(routeId) && row?.service_origin === "delivery"
    );
    const spacesRows =
      Array.isArray(globalConfig?.delivery_spaces) && globalConfig.delivery_spaces.length
        ? globalConfig.delivery_spaces
        : Array.isArray(config?.delivery_spaces) && config.delivery_spaces.length
        ? config.delivery_spaces
        : DEFAULT_DELIVERY_SPACES;
    return Math.max(
      1,
      Number(
        spacesRows.find((row: PackageDeliverySpace) => String(row.size).toLowerCase() === "small_limit")?.spaces ??
          spacesRows.find((row: PackageDeliverySpace) => String(row.size).toLowerCase() === "estandar")?.spaces ??
          1
      )
    );
  };

  const getPackageSizeBySpaces = (spaces = 1, routeId = "") =>
    Math.max(1, Number(spaces || 1)) > getSmallSpaceLimit(routeId) ? "grande" : "estandar";

  const getEffectiveDeliverySpaces = (originId: string, destinationId?: string, spaces = 1) =>
    Math.max(1, Number(spaces || 1));

  const getDeliveryRoutePrice = (originId?: string, destinationId?: string, spaces = 1, escalationSpaces = spaces) => {
    if (String(originId || "") === String(destinationId || "")) return 0;
    const routeId = getRouteId(originId, destinationId);
    if (branchPrices.some((row: any) => String(row?._id || "") === routeId && row?.destino_tipo === "paqueteria")) return 0;
    const config = escalationConfigs.find(
      (row: any) =>
        row?.service_origin === "delivery" &&
        (
          String(row?.route?._id || row?.route || "") === String(routeId) ||
          (
            String(getBranchId(row?.route?.origen_sucursal)) === String(originId || "") &&
            String(getBranchId(row?.route?.destino_sucursal)) === String(destinationId || "")
          )
        )
    ) || escalationConfigs.find(
      (row: any) => row?.service_origin === "delivery" && !row?.route
    );
    if (!config) return roundCurrency(getBranchRoutePrice(originId, destinationId) * Math.max(1, Number(spaces || 1)));
    const ranges = Array.isArray(config?.ranges) && config.ranges.length ? config.ranges : DEFAULT_DELIVERY_RANGES;
    const safeCount = Math.max(MIN_PACKAGES, Number(escalationSpaces || spaces || MIN_PACKAGES));
    const range =
      ranges.find((row: PackageEscalationRange) => safeCount >= row.from && (row.to === null || row.to === undefined || safeCount <= row.to)) ||
      ranges[ranges.length - 1] ||
      DEFAULT_DELIVERY_RANGES[0];
    return roundCurrency(Number(range.small_price || 0) * Math.max(1, Number(spaces || 1)));
  };

  const getTotalDeliverySpacesForRows = (rows: any[], originId?: string) =>
    (rows || [])
      .reduce(
        (sum, row) => {
          const destinationId = String(row.destino_sucursal_id || "");
          if (!destinationId || String(originId || "") === destinationId) return sum;
          return sum + getEffectiveDeliverySpaces(originId || "", destinationId, row.delivery_spaces);
        },
        0
      );

  const applyPaymentAmounts = (row: any, packagePrice: number, branchRoutePrice: number) => {
    const totalAmount = getTotalPaymentAmount(packagePrice, branchRoutePrice);
    const mode = row.esta_pagado || "no";
    if (mode === "si") {
      return { ...row, monto_paga_vendedor: totalAmount, monto_paga_comprador: 0 };
    }
    if (mode === "mixto" && totalAmount > 0) {
      const half = roundCurrency(totalAmount / 2);
      return { ...row, monto_paga_vendedor: half, monto_paga_comprador: roundCurrency(totalAmount - half) };
    }
    return { ...row, monto_paga_vendedor: 0, monto_paga_comprador: totalAmount };
  };

  const recalculateRowsByDeliverySpaces = (sourceRows: any[], count = packageCount) => {
    if (courier) return buildPackages(count, sourceRows).map((row) => {
      const price = getEscalatedPackagePrice(count, row.package_size);
      const seller = row.esta_pagado === "si" ? price : row.esta_pagado === "mixto" ? Math.min(Number(row.monto_paga_vendedor || 0), price) : 0;
      return { ...row, precio_paquete: price, precio_entre_sucursal: 0, monto_paga_vendedor: seller, monto_paga_comprador: roundCurrency(price - seller) };
    });
    const originId = String(
      form.getFieldValue("origen_sucursal_id") || watchedOriginBranchId || currentSucursalId || ""
    );
    const generalDestinationId = String(
      form.getFieldValue("destino_sucursal_id") || watchedDestinationBranchId || originId
    );
    const normalizedRows = buildPackages(count, sourceRows).map((row) => ({
      ...row,
      destino_sucursal_id: row.destino_sucursal_id || generalDestinationId,
    }));

    const totalDeliverySpaces = getTotalDeliverySpacesForRows(normalizedRows, originId);

    return normalizedRows.map((row) => {
      const destinationId = row.destino_sucursal_id || generalDestinationId;
      const routeId = getRouteId(originId, destinationId);
      const deliverySpaces = getEffectiveDeliverySpaces(originId, destinationId, row.delivery_spaces);
      const packageSize = getPackageSizeBySpaces(deliverySpaces, routeId);
      const branchRoutePrice = getDeliveryRoutePrice(originId, destinationId, deliverySpaces, totalDeliverySpaces);
      const packagePrice = getEscalatedPackagePrice(count, packageSize, routeId);

      return applyPaymentAmounts(
        {
          ...row,
          destino_sucursal_id: destinationId,
          package_size: packageSize,
          delivery_spaces: deliverySpaces,
          precio_entre_sucursal: branchRoutePrice,
          precio_paquete: packagePrice,
        },
        packagePrice,
        branchRoutePrice
      );
    });
  };

  const setCalculatedPackageRows = (rows: any[]) => {
    form.setFieldsValue({ paquetes: rows });
    form.setFields(
      rows.flatMap((row, index) => [
        { name: ["paquetes", index, "destino_sucursal_id"], value: row.destino_sucursal_id },
        { name: ["paquetes", index, "precio_entre_sucursal"], value: row.precio_entre_sucursal },
        { name: ["paquetes", index, "package_size"], value: row.package_size },
        { name: ["paquetes", index, "delivery_spaces"], value: row.delivery_spaces },
        { name: ["paquetes", index, "precio_paquete"], value: row.precio_paquete },
        { name: ["paquetes", index, "monto_paga_vendedor"], value: row.monto_paga_vendedor },
        { name: ["paquetes", index, "monto_paga_comprador"], value: row.monto_paga_comprador },
      ])
    );
  };

  const routePriceMap = useMemo(() => {
    const map = new Map<string, number>();
    branchPrices.forEach((row: any) => {
      const originId = String(row?.origen_sucursal?._id || row?.origen_sucursal || "");
      const destinationId = String(row?.destino_tipo === "paqueteria" ? row?.destino_paqueteria?._id || row?.destino_paqueteria || "" : row?.destino_sucursal?._id || row?.destino_sucursal || "");
      if (!originId || !destinationId) return;
      map.set(`${originId}::${destinationId}`, Number(row?.precio || 0));
    });
    return map;
  }, [branchPrices]);

  const routeIdMap = useMemo(() => {
    const map = new Map<string, string>();
    if (courier) { courier.routes.forEach((row: any) => { const origin = row.origen_tipo === "paqueteria" ? String(courier.company?._id) : getBranchId(row.origen_sucursal); const destination = row.destino_tipo === "paqueteria" ? String(courier.company?._id) : getBranchId(row.destino_sucursal); map.set(`${origin}::${destination}`, String(row._id)); }); return map; }
    branchPrices.forEach((row: any) => {
      const originId = String(row?.origen_sucursal?._id || row?.origen_sucursal || "");
      const destinationId = String(row?.destino_tipo === "paqueteria" ? row?.destino_paqueteria?._id || row?.destino_paqueteria || "" : row?.destino_sucursal?._id || row?.destino_sucursal || "");
      if (!originId || !destinationId) return;
      map.set(`${originId}::${destinationId}`, String(row?._id || ""));
    });
    return map;
  }, [branchPrices, courier?.routes, courier?.company]);

  const destinationOptions = useMemo(() => {
    const originId = String(watchedOriginBranchId || "");
    if (!originId) return [];
    if (courier) return courier.routes.filter((row: any) => (row.origen_tipo === "paqueteria" ? String(courier.company?._id) : getBranchId(row.origen_sucursal)) === originId).map((row: any) => ({ value: row.destino_tipo === "paqueteria" ? String(courier.company?._id) : getBranchId(row.destino_sucursal), label: row.destino_tipo === "paqueteria" ? courier.company?.nombre : row.destino_sucursal?.nombre || "Sucursal" }));
    const pricedOptions = branchPrices
      .filter((row: any) => String(row?.origen_sucursal?._id || row?.origen_sucursal || "") === originId && (row?.destino_tipo !== "paqueteria" || (row?.destino_paqueteria?.activo !== false && row?.destino_paqueteria?.tipo !== "externa")))
      .map((row: any) => ({
        value: String(row?.destino_tipo === "paqueteria" ? row?.destino_paqueteria?._id || "" : row?.destino_sucursal?._id || row?.destino_sucursal || ""),
        label: row?.destino_tipo === "paqueteria" ? `${row?.destino_paqueteria?.nombre || "Paquetería"} (paquetería)` : String(row?.destino_sucursal?.nombre || "Sucursal destino"),
      }))
      .filter((option) => option.value);

    const options = new Map<string, { value: string; label: string }>();
    pricedOptions.forEach((option) => options.set(String(option.value), option));
    return Array.from(options.values());
  }, [branchPrices, watchedOriginBranchId, courier?.routes, courier?.company]);

  const getBranchRoutePrice = (originId?: string, destinationId?: string) =>
    String(originId || "") === String(destinationId || "")
      ? 0
      : Number(routePriceMap.get(`${originId || ""}::${destinationId || ""}`) || 0);
  const getRouteId = (originId?: string, destinationId?: string) =>
    String(routeIdMap.get(`${originId || ""}::${destinationId || ""}`) || "");

  const searchContactSuggestions = async (key: string, field: SuggestionField, value: string) => {
    if (courier) return;
    const query = String(value || "").trim();
    if (query.length < 2) {
      setSuggestionOptions((current) => ({ ...current, [key]: [] }));
      return;
    }

    const requestId = (suggestionRequestIds.current[key] || 0) + 1;
    suggestionRequestIds.current[key] = requestId;

    const response = await getExternalContactSuggestionsAPI({ query, field, limit: 8 });
    if (suggestionRequestIds.current[key] !== requestId) return;

    const normalizedQuery = normalizeSearchText(query);
    const contacts: ExternalContactSuggestion[] = response?.success ? response.data || [] : [];
    const options = contacts
      .map((contact) => ({
        value: getSuggestionValue(contact, field),
        label: buildSuggestionLabel(contact),
        contact,
      }))
      .filter((option) => normalizeSearchText(option.value).includes(normalizedQuery));

    setSuggestionOptions((current) => ({ ...current, [key]: options }));
  };

  const applySellerSuggestion = (contact: ExternalContactSuggestion) => {
    form.setFieldsValue({
      carnet_vendedor: contact.carnet_vendedor || form.getFieldValue("carnet_vendedor"),
      vendedor: contact.nombre || form.getFieldValue("vendedor"),
      telefono_vendedor: contact.telefono || form.getFieldValue("telefono_vendedor"),
    });
  };

  const applyBuyerSuggestion = (rowIndex: number, contact: ExternalContactSuggestion) => {
    form.setFieldValue(["paquetes", rowIndex, "comprador"], contact.nombre || "");
    form.setFieldValue(["paquetes", rowIndex, "telefono_comprador"], contact.telefono || "");
  };

  const handlePackageDestinationChange = (rowIndex: number, destinationId: string) => {
    const currentRows = buildPackages(packageCount, form.getFieldValue("paquetes") || []).map((currentRow, index) =>
      index === rowIndex ? { ...currentRow, destino_sucursal_id: destinationId } : currentRow
    );
    setCalculatedPackageRows(recalculateRowsByDeliverySpaces(currentRows, packageCount));
  };

  const applyDestinationToAll = () => {
    const destinationId = String(form.getFieldValue("destino_sucursal_id") || "").trim();
    if (!destinationId) {
      message.warning("Selecciona una sucursal destino para aplicarla");
      return;
    }

    const currentRows = buildPackages(packageCount, form.getFieldValue("paquetes") || []).map((row) => ({
      ...row,
      destino_sucursal_id: destinationId,
    }));
    setCalculatedPackageRows(recalculateRowsByDeliverySpaces(currentRows, packageCount));
  };

  const applyDescriptionToAll = () => {
    const description = String(form.getFieldValue("bulk_descripcion_paquete") || "").trim();
    if (!description) {
      message.warning("Ingresa una descripcion para aplicarla");
      return;
    }

    const currentRows = form.getFieldValue("paquetes") || [];
    form.setFieldValue(
      "paquetes",
      buildPackages(packageCount, currentRows).map((row) => ({
        ...row,
        descripcion_paquete: description,
      }))
    );
  };

  const applyPaymentStateToAll = () => {
    const paymentState = String(form.getFieldValue("bulk_esta_pagado") || "").trim().toLowerCase();
    if (!["si", "no", "mixto"].includes(paymentState)) {
      message.warning("Selecciona un estado de pago para aplicarlo");
      return;
    }

    const currentRows = form.getFieldValue("paquetes") || [];
    const nextRows = buildPackages(packageCount, currentRows).map((row) => ({
      ...row,
      esta_pagado: paymentState,
    }));
    setCalculatedPackageRows(recalculateRowsByDeliverySpaces(nextRows, packageCount));
  };

  const handlePaymentModeChange = (rowIndex: number, mode: "si" | "no" | "mixto") => {
    const price = Number(form.getFieldValue(["paquetes", rowIndex, "precio_paquete"]) || 0);
    const branchRoutePrice = Number(form.getFieldValue(["paquetes", rowIndex, "precio_entre_sucursal"]) || 0);
    const totalAmount = getTotalPaymentAmount(price, branchRoutePrice);
    if (price <= 0) {
      message.warning("Primero ingresa el precio del paquete");
      form.setFieldValue(["paquetes", rowIndex, "esta_pagado"], "no");
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], 0);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], 0);
      return;
    }

    if (mode === "si") {
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], totalAmount);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], 0);
      return;
    }
    if (mode === "no") {
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], 0);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], totalAmount);
      return;
    }

    const half = roundCurrency(totalAmount / 2);
    form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], half);
    form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], roundCurrency(totalAmount - half));
  };

  const handlePackagePriceChange = (rowIndex: number, value: number | null) => {
    const price = roundCurrency(Number(value || 0));
    const branchRoutePrice = roundCurrency(Number(form.getFieldValue(["paquetes", rowIndex, "precio_entre_sucursal"]) || 0));
    const totalAmount = getTotalPaymentAmount(price, branchRoutePrice);
    const mode = form.getFieldValue(["paquetes", rowIndex, "esta_pagado"]) || "no";
    const currentSellerAmount = roundCurrency(
      Number(form.getFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"]) || 0)
    );
    const currentBuyerAmount = roundCurrency(
      Number(form.getFieldValue(["paquetes", rowIndex, "monto_paga_comprador"]) || 0)
    );

    if (price <= 0) {
      form.setFieldValue(["paquetes", rowIndex, "esta_pagado"], "no");
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], 0);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], 0);
      return;
    }

    if (mode === "si") {
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], totalAmount);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], 0);
      return;
    }

    if (mode === "no") {
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], 0);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], totalAmount);
      return;
    }

    if (mode === "mixto") {
      const hasManualSplit = currentSellerAmount > 0 && currentBuyerAmount > 0;

      if (hasManualSplit) {
        const nextSellerAmount = Math.min(currentSellerAmount, roundCurrency(Math.max(0, totalAmount - 0.01)));
        form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], nextSellerAmount);
        form.setFieldValue(
          ["paquetes", rowIndex, "monto_paga_comprador"],
          roundCurrency(totalAmount - nextSellerAmount)
        );
        return;
      }

      const half = roundCurrency(totalAmount / 2);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], half);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], roundCurrency(totalAmount - half));
    }
  };

  const handleMixedSellerChange = (rowIndex: number, value: number | null) => {
    const price = roundCurrency(Number(form.getFieldValue(["paquetes", rowIndex, "precio_paquete"]) || 0));
    const branchRoutePrice = roundCurrency(Number(form.getFieldValue(["paquetes", rowIndex, "precio_entre_sucursal"]) || 0));
    const totalAmount = getTotalPaymentAmount(price, branchRoutePrice);
    if (price <= 0) {
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], 0);
      form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], 0);
      return;
    }

    let seller = roundCurrency(Number(value || 0));
    if (seller < 0) seller = 0;
    if (seller > totalAmount) seller = totalAmount;

    form.setFieldValue(["paquetes", rowIndex, "monto_paga_vendedor"], seller);
    form.setFieldValue(["paquetes", rowIndex, "monto_paga_comprador"], roundCurrency(totalAmount - seller));
  };

  const handlePackageCountChange = (value: number | null) => {
    const nextCount = courier ? Math.min(500, Math.max(MIN_PACKAGES, Math.floor(Number(value || MIN_PACKAGES)))) : Math.max(MIN_PACKAGES, Number(value || MIN_PACKAGES));
    const currentRows = form.getFieldValue("paquetes") || [];
    form.setFieldsValue({
      numero_paquetes: nextCount,
      paquetes: recalculateRowsByDeliverySpaces(currentRows, nextCount),
    });
    setPackageCount(nextCount);
  };

  const resetModal = () => {
    setPackageCount(MIN_PACKAGES);
    setCourierProcessed(0);
    setCourierAttempted(false);
    form.resetFields();
    setImportedFileName("");
    setImportedRowsCount(0);
  };

  const applyImportedRows = (rows: ImportedExternalPackageRow[], sourceName: string) => {
    const sellerCarnet = String(rows[0]?.carnet_vendedor || "").trim();
    const sellerName = String(rows[0]?.vendedor || "").trim();
    const sellerPhone = String(rows[0]?.telefono_vendedor || "").trim();
    if (!sellerCarnet || !sellerName || !sellerPhone) {
      throw new Error("La primera fila debe incluir los datos del vendedor");
    }

    const inconsistentRow = rows.slice(1).find((row) => {
      const rowCarnet = String(row.carnet_vendedor || "").trim();
      const rowName = String(row.vendedor || "").trim();
      const rowPhone = String(row.telefono_vendedor || "").trim();
      return (
        (rowCarnet && rowCarnet !== sellerCarnet) ||
        (rowName && rowName !== sellerName) ||
        (rowPhone && rowPhone !== sellerPhone)
      );
    });

    if (inconsistentRow) {
      throw new Error("Todas las filas del archivo deben tener el mismo vendedor");
    }

    const resolveDestinationId = (destinationName: string) => {
      const normalized = String(destinationName || "").trim().toLowerCase();
      const directMatch = branchOptions.find((option) => String(option.label || "").trim().toLowerCase() === normalized);
      return directMatch?.value || "";
    };

    const invalidDestination = rows.find((row) => {
      const destinationId = resolveDestinationId(row.destino_sucursal);
      return !destinationId;
    });
    if (invalidDestination) {
      throw new Error(`Fila ${invalidDestination.rowNumber}: debes elegir una sucursal valida de la lista desplegable`);
    }

    const paidMethods = Array.from(new Set(rows.map((row) => row.metodo_pago).filter(Boolean)));
    if (paidMethods.length > 1) {
      throw new Error("Usa un solo metodo de pago vendedor por archivo");
    }

    const topLevelMethod = paidMethods[0] || "";
    const paymentStates = Array.from(new Set(rows.map((row) => String(row.esta_pagado || "").trim()).filter(Boolean)));
    const bulkPaymentState = paymentStates.length === 1 ? paymentStates[0] : "no";
      const basePackages = rows.map((row) => ({
        comprador: row.comprador,
        descripcion_paquete: row.descripcion_paquete,
        telefono_comprador: row.telefono_comprador,
        package_size: "estandar",
        precio_paquete: undefined,
        esta_pagado: row.esta_pagado || "no",
        monto_paga_vendedor: 0,
        monto_paga_comprador: 0,
        destino_sucursal_id: resolveDestinationId(row.destino_sucursal),
      precio_entre_sucursal: 0,
      delivery_spaces: row.delivery_spaces || 1,
    }));

    const nextRows = recalculateRowsByDeliverySpaces(basePackages, rows.length);
    setPackageCount(rows.length);
    form.setFieldsValue({
      carnet_vendedor: sellerCarnet,
      vendedor: sellerName,
      telefono_vendedor: sellerPhone,
      destino_sucursal_id: resolveDestinationId(rows[0]?.destino_sucursal) || currentSucursalId,
      numero_paquetes: rows.length,
      metodo_pago: topLevelMethod,
      bulk_esta_pagado: bulkPaymentState,
      paquetes: nextRows,
    });
    setCalculatedPackageRows(nextRows);
    setImportedFileName(sourceName);
    setImportedRowsCount(rows.length);
  };

  const handleImportFile = async (file: File) => {
    if (loadingBranches || branchOptions.length === 0) {
      message.warning("Espera a que carguen las sucursales antes de importar");
      return;
    }

    setImportingFile(true);
    try {
      const rows = await parseExternalPackagesFile(file);
      applyImportedRows(rows, file.name);
      message.success(`Archivo importado con ${rows.length} paquete(s)`);
    } catch (error) {
      console.error(error);
      message.error(error instanceof Error ? error.message : "No se pudo importar el archivo");
    } finally {
      setImportingFile(false);
    }
  };

  const buildPrintOptionsContent = (draftOptions: ShippingLabelPrintOptions) => (
    <div>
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
    </div>
    <QzPrinterSelector />
    </div>
  );

  const printExternalRows = async (rowsToPrint: any[], options = labelPrintOptions) => {
    const printerName = await resolvePreferredQzPrinter();
    if (!printerName) {
      message.warning("No se encontraron impresoras en QZ Tray");
      return false;
    }

    for (const [index, row] of rowsToPrint.entries()) {
      const labelImage = await buildDirectShippingLabelImageData({
        guideNumber: String(row?.numero_guia || ""),
        clientName: row?.comprador,
        clientPhone: row?.telefono_comprador,
        clientCi: row?.carnet_comprador,
        origin: row?.origen_sucursal?.nombre || row?.sucursal?.nombre || currentSucursalName || "Externo",
        destination: row?.destino_sucursal?.nombre || row?.lugar_entrega || currentSucursalName || "Externo",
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

      if (options.printDelayMs > 0 && index < rowsToPrint.length - 1) {
        await waitMs(options.printDelayMs);
      }
    }

    return true;
  };

  useEffect(() => {
    if (!visible) return;
    if (courier) {
      const choices = new Map<string, string>();
      courier.routes.forEach((route: any) => { const branch = route.origen_tipo === "paqueteria" ? route.destino_sucursal : route.origen_sucursal; if (branch?._id) choices.set(String(branch._id), branch.nombre); });
      choices.set(String(courier.company?._id), courier.company?.nombre || "Paquetería");
      setBranchOptions(Array.from(choices, ([value, label]) => ({ value, label })));
      const bytes = new Uint8Array(32); crypto.getRandomValues(bytes); courierImportToken.current = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
      form.setFieldsValue({ numero_paquetes: 1, bulk_esta_pagado: "no", paquetes: buildPackages(1).map((row) => ({ ...row, precio_paquete: getEscalatedPackagePrice(1, row.package_size) })) });
      return;
    }
    const loadBranches = async () => {
      setLoadingBranches(true);
      try {
        const [sucursalesResponse, pricesResponse, escalationResponse] = await Promise.all([
          getSucursalsBasicAPI(),
          getSimplePackageBranchPricesAPI(),
          getPackageEscalationConfigAPI(),
        ]);

        const sucursales = Array.isArray(sucursalesResponse) ? sucursalesResponse : [];
        setBranchOptions(
          sucursales
            .map((branch: any) => ({
              value: String(branch?._id || ""),
              label: String(branch?.nombre || "Sucursal"),
            }))
            .filter((option) => option.value)
        );
        setBranchPrices(Array.isArray(pricesResponse?.rows) ? pricesResponse.rows : []);
        setEscalationConfigs(Array.isArray(escalationResponse?.data) ? escalationResponse.data : []);
      } catch (error) {
        console.error(error);
        message.error("No se pudieron cargar las sucursales");
      } finally {
        setLoadingBranches(false);
      }
    };

    void loadBranches();
    form.setFieldsValue({
      origen_sucursal_id: currentSucursalId,
      destino_sucursal_id: currentSucursalId,
      numero_paquetes: MIN_PACKAGES,
      metodo_pago: "efectivo",
      bulk_esta_pagado: "no",
      paquetes: buildPackages(MIN_PACKAGES).map((row) => ({
        ...row,
        destino_sucursal_id: currentSucursalId,
        delivery_spaces: 1,
        precio_entre_sucursal: 0,
        precio_paquete: getEscalatedPackagePrice(MIN_PACKAGES, row.package_size),
      })),
    });
  }, [currentSucursalId, form, visible, courier?.routes, courier?.company]);

  useEffect(() => {
    if (!visible || !watchedOriginBranchId) return;

    const nextGeneralDestination = destinationOptions.some(
      (option) => String(option.value) === String(watchedDestinationBranchId)
    )
      ? watchedDestinationBranchId
      : destinationOptions[0]?.value || "";
    form.setFieldValue("destino_sucursal_id", nextGeneralDestination);

    const currentRows = buildPackages(packageCount, form.getFieldValue("paquetes") || []).map((row) => ({
      ...row,
      destino_sucursal_id: destinationOptions.some((option) => String(option.value) === String(row.destino_sucursal_id))
        ? row.destino_sucursal_id
        : nextGeneralDestination,
    }));
    setCalculatedPackageRows(recalculateRowsByDeliverySpaces(currentRows, packageCount));
  }, [destinationOptions, escalationConfigs, escalationRanges, form, packageCount, visible, watchedDestinationBranchId, watchedOriginBranchId, routePriceMap]);

  const onFinish = async (values: any) => {
    if (courier) {
      const origin = String(values.origen_sucursal_id || "");
      const rows = buildPackages(packageCount, values.paquetes || []);
      for (const [index, row] of rows.entries()) {
        if (!getRouteId(origin, row.destino_sucursal_id)) { message.error(`Paquete ${index + 1}: selecciona una ruta habilitada`); return; }
        const price = getEscalatedPackagePrice(1, row.package_size);
        if (row.esta_pagado === "mixto" && !(Number(row.monto_paga_vendedor) > 0 && Number(row.monto_paga_vendedor) < price)) { message.error(`Paquete ${index + 1}: revisa el monto mixto`); return; }
      }
      setLoading(true);
      setCourierAttempted(true);
      try {
        for (const [index, row] of rows.entries()) { await createCourierOrderAPI({ ...row, ruta_id: getRouteId(origin, row.destino_sucursal_id), carnet_vendedor: values.carnet_vendedor, vendedor: values.vendedor, telefono_vendedor: values.telefono_vendedor, importacion_token: courierImportToken.current, importacion_fila: index + 1, importacion_total: rows.length }); setCourierProcessed(index + 1); }
        message.success(`${rows.length} paquete(s) registrado(s)`); resetModal(); onCreated();
      } catch (error: any) { message.error(`No se completó el registro. Reintenta sin cerrar el formulario: ${error?.response?.data?.msg || "revisa la conexión"}`); }
      finally { setLoading(false); }
      return;
    }
    const originBranchId = currentSucursalId;
    if (!originBranchId) {
      message.error("No se pudo identificar la sucursal origen");
      return;
    }

    const formRows = buildPackages(packageCount, values.paquetes || []);
    const totalDeliverySpaces = getTotalDeliverySpacesForRows(formRows, originBranchId);
    const paquetes = formRows.slice(0, packageCount).map((row: any, index: number) => {
      const routeId = getRouteId(originBranchId, row.destino_sucursal_id);
      const deliverySpaces = getEffectiveDeliverySpaces(originBranchId, row.destino_sucursal_id, row.delivery_spaces);
      const packageSize = getPackageSizeBySpaces(deliverySpaces, routeId);
      const price = getEscalatedPackagePrice(packageCount, packageSize, routeId);
      const branchRoutePrice = roundCurrency(
        getDeliveryRoutePrice(originBranchId, row.destino_sucursal_id, deliverySpaces, totalDeliverySpaces)
      );
      const paidStatus = row.esta_pagado || "no";
      let sellerAmount = roundCurrency(Number(row.monto_paga_vendedor || 0));
      let buyerAmount = roundCurrency(Number(row.monto_paga_comprador || 0));
      const totalAmount = getTotalPaymentAmount(price, branchRoutePrice);

      if (paidStatus === "si") {
        sellerAmount = totalAmount;
        buyerAmount = 0;
      } else if (paidStatus === "no") {
        sellerAmount = 0;
        buyerAmount = totalAmount;
      }

      return {
        numero_paquete: index + 1,
        comprador: row.comprador || "",
        descripcion_paquete: row.descripcion_paquete,
        telefono_comprador: row.telefono_comprador || "",
        destino_sucursal_id: row.destino_sucursal_id || "",
        package_size: packageSize,
        delivery_spaces: deliverySpaces,
        precio_entre_sucursal: branchRoutePrice,
        precio_paquete: price,
        esta_pagado: paidStatus,
        monto_paga_vendedor: sellerAmount,
        monto_paga_comprador: buyerAmount,
      };
    });

    for (const [index, p] of paquetes.entries()) {
      if (!p.destino_sucursal_id) {
        message.error(`Paquete ${index + 1}: selecciona la sucursal donde recogera el comprador`);
        return;
      }
      if (p.esta_pagado === "mixto") {
        const price = Number(p.precio_paquete || 0);
        const totalAmount = getTotalPaymentAmount(price, Number(p.precio_entre_sucursal || 0));
        const montoVendedor = Number(p.monto_paga_vendedor || 0);
        const montoComprador = Number(p.monto_paga_comprador || 0);
        const suma = roundCurrency(montoVendedor + montoComprador);

        if (price <= 0) {
          message.error("Para pago mixto el precio del paquete debe ser mayor a 0");
          return;
        }
        if (montoVendedor <= 0 || montoComprador <= 0) {
          message.error("En pago mixto ambos deben pagar un monto mayor a 0");
          return;
        }
        if (montoVendedor >= totalAmount || montoComprador >= totalAmount) {
          message.error("En pago mixto ninguna parte puede pagar todo el monto");
          return;
        }
        if (Math.abs(suma - totalAmount) > 0.01) {
          message.error("En pago mixto la suma debe ser igual al precio del paquete mas el precio entre sucursal");
          return;
        }
      }
    }

    const totalSellerPayment = roundCurrency(
      paquetes.reduce((sum: number, p: any) => sum + Number(p.monto_paga_vendedor || 0), 0)
    );
    const sellerPaymentMethod = totalSellerPayment > 0 ? String(values.metodo_pago || "").trim().toLowerCase() : "";
    if (totalSellerPayment > 0 && sellerPaymentMethod !== "efectivo" && sellerPaymentMethod !== "qr") {
      message.error("Debes indicar si el pago del vendedor sera en efectivo o QR");
      return;
    }

    const payload = {
      carnet_vendedor: values.carnet_vendedor,
      vendedor: values.vendedor,
      telefono_vendedor: values.telefono_vendedor,
      id_sucursal: originBranchId,
      origen_sucursal_id: originBranchId,
      lugar_entrega:
        destinationOptions.find((option) => String(option.value) === String(values.destino_sucursal_id))?.label ||
        currentSucursalName ||
        "Externo",
      metodo_pago: sellerPaymentMethod,
      numero_paquetes: packageCount,
      paquetes,
    };

    const draftPrintOptions = { ...labelPrintOptions };
    Modal.confirm({
      title: "Registrar e imprimir entregas externas",
      width: 900,
      content: (
        <div>
          <div>
            Se registraran {packageCount} entrega(s) externa(s), se asignara su numero de guia y se imprimiran sus etiquetas.
            Continuar?
          </div>
          {buildPrintOptionsContent(draftPrintOptions)}
        </div>
      ),
      okText: "Guardar e imprimir",
      cancelText: "Cancelar",
      onOk: async () => {
        persistLabelPrintOptions(draftPrintOptions);
        setLabelPrintOptions({ ...draftPrintOptions });
        setLoading(true);
        let createdRows: any[] = [];
        try {
          const response = await registerExternalPackagesAPI(payload);
          if (!response.success) {
            message.error(response.message || "No se pudieron registrar las entregas externas");
            return;
          }

          createdRows = Array.isArray(response.data) ? response.data : [];
          if (!createdRows.length) {
            throw new Error("No se recibieron las etiquetas generadas");
          }
          if (createdRows.some((row) => !row?.numero_guia)) {
            throw new Error("No se pudieron generar todas las guias");
          }

          const printed = await printExternalRows(createdRows, draftPrintOptions);
          if (!printed) {
            throw new Error("No se pudo imprimir las etiquetas");
          }

          message.success(`Se imprimieron y registraron ${response.createdCount || createdRows.length} entregas externas`);
          resetModal();
          onCreated();
        } catch (error) {
          console.error(error);
          if (createdRows.length) {
            message.error("Las entregas se registraron, pero no se pudieron imprimir. Puedes reimprimir desde el detalle.");
            resetModal();
            onCreated();
          } else {
            message.error("Error registrando entregas externas");
          }
        } finally {
          setLoading(false);
        }
      },
    });
  };

  const importPanel = (
    <div style={{ padding: 12, borderRadius: 14, background: "#fafafa" }}>
      <Space direction="vertical" size={10} style={{ width: "100%" }}>
        <Space wrap align="center" style={{ width: "100%", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontWeight: 700 }}>Plantilla e importación</div>
            <div style={{ color: "#6b7280", fontSize: 12 }}>
              Descarga la plantilla, llena una fila por paquete y sube el archivo o un CSV.
            </div>
            {importedFileName && (
              <Tag color="green" style={{ marginTop: 8 }}>
                {importedFileName} · {importedRowsCount} paquete(s)
              </Tag>
            )}
          </div>
          <Button
            icon={<DownloadOutlined />}
            onClick={() =>
              void downloadExternalPackagesTemplate(
                branchOptions.map((branch) => ({ id: branch.value, name: branch.label }))
              )
            }
            disabled={loadingBranches}
          >
            Descargar plantilla
          </Button>
        </Space>

          <Upload.Dragger
            accept=".xlsx,.csv"
            multiple={false}
          showUploadList={false}
          beforeUpload={(file) => {
            void handleImportFile(file as File);
            return false;
          }}
          disabled={importingFile || loadingBranches}
          style={{ padding: "12px 0" }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">Arrastra el archivo aqui o haz clic para examinar</p>
          <p className="ant-upload-hint">
            La primera hoja debe usar la plantilla descargada. La sucursal destino se elige por nombre.
            Los campos Espacios delivery, Estado pago y Metodo de pago pueden dejarse en blanco.
          </p>
          <Button icon={<UploadOutlined />} loading={importingFile} type="primary" ghost>
            Examinar archivo
          </Button>
        </Upload.Dragger>
      </Space>
    </div>
  );

  return (
    <Modal
      title="Registrar Entregas Externas"
      open={visible}
      onCancel={() => {
        if (courier && courierAttempted) { Modal.confirm({ title: "El registro podría estar incompleto", content: "Algunos paquetes podrían haberse registrado incluso si falló la conexión. Si cierras y vuelves a crearlos, podrían duplicarse. Es más seguro reintentar aquí.", okText: "Cerrar de todos modos", cancelText: "Seguir y reintentar", onOk: () => { resetModal(); onClose(); } }); return; }
        resetModal(); onClose();
      }}
      footer={null}
      width={1320}
      style={{ maxWidth: "98vw" }}
      destroyOnClose
    >
      <div data-tour-id="shipping-external-delivery-modal">
      <Form form={form} layout="vertical" onFinish={onFinish} disabled={Boolean(courier && courierAttempted)}>
        {!courier && <Collapse
          style={{ marginBottom: 16 }}
          ghost
          defaultActiveKey={[]}
          items={[
            {
              key: "import",
              label: "Importar desde archivo",
              children: importPanel
            }
          ]}
        />}
        {courier && <Button style={{ marginBottom: 16 }} onClick={courier.onImport}>Importar desde Excel</Button>}
        {courier && courierAttempted && <div role="status" style={{ marginBottom: 16 }}>Se confirmaron {courierProcessed} de {packageCount} paquetes. Si se interrumpe, reintenta sin cerrar para completar el registro sin duplicarlos.</div>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-tour-id="external-delivery-seller">
          <Form.Item
            name="carnet_vendedor"
            label="Carnet del vendedor"
            rules={[{ required: true, message: "El carnet es obligatorio" }]}
          >
            <AutoComplete
              options={suggestionOptions.sellerCarnet || []}
              onSearch={(value) => searchContactSuggestions("sellerCarnet", "seller_carnet", value)}
              onSelect={(_, option) => applySellerSuggestion((option as SuggestionOption).contact)}
            >
              <Input placeholder="Ej: 1234567" />
            </AutoComplete>
          </Form.Item>
          <Form.Item
            name="vendedor"
            label="Nombre del vendedor"
            rules={[{ required: true, message: "El nombre es obligatorio" }]}
          >
            <AutoComplete
              options={suggestionOptions.sellerName || []}
              onSearch={(value) => searchContactSuggestions("sellerName", "name", value)}
              onSelect={(_, option) => applySellerSuggestion((option as SuggestionOption).contact)}
            >
              <Input placeholder="Nombre completo" />
            </AutoComplete>
          </Form.Item>
          <Form.Item
            name="telefono_vendedor"
            label="Celular del vendedor"
          >
            <PhoneCountryInput placeholder="Ej: 7XXXXXXX" />
          </Form.Item>
          <Form.Item
            name="numero_paquetes"
            label="Número de paquetes"
            rules={[{ required: true, message: "Debe indicar la cantidad de paquetes" }]}
          >
            <InputNumber min={MIN_PACKAGES} max={courier ? 500 : undefined} precision={courier ? 0 : undefined} style={{ width: "100%" }} onChange={handlePackageCountChange} />
          </Form.Item>
        </div>

        {!courier && <div className="grid grid-cols-1 md:grid-cols-2 gap-3" data-tour-id="external-delivery-seller-payment">
          <Form.Item
            name="metodo_pago"
            label="Pago del vendedor"
            rules={hasSellerPayment ? [{ required: true, message: "Selecciona efectivo o QR" }] : []}
          >
            <Segmented
              block
              className="external-seller-payment-segmented"
              options={[
                { label: "Efectivo", value: "efectivo" },
                { label: "QR", value: "qr" },
              ]}
            />
          </Form.Item>
        </div>}

        <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end" data-tour-id="external-delivery-route">
          <Form.Item
            name="origen_sucursal_id"
            label="Sucursal origen (donde el vendedor dejara el producto)"
            rules={[{ required: true, message: "Selecciona sucursal origen" }]}
          >
            <Select
              loading={loadingBranches}
              options={branchOptions}
              placeholder="Origen"
              showSearch
              optionFilterProp="label"
              disabled={!courier}
            />
          </Form.Item>
          <Form.Item
            name="destino_sucursal_id"
            label="Sucursal destino (donde recogera el comprador)"
          >
            <Select
              loading={loadingBranches}
              options={destinationOptions}
              placeholder="Destino"
              disabled={!watchedOriginBranchId}
              showSearch
              optionFilterProp="label"
            />
          </Form.Item>
          <Button
            style={{ marginBottom: 24 }}
            disabled={!watchedOriginBranchId || !watchedDestinationBranchId}
            onClick={applyDestinationToAll}
          >
            Usar destino en todos
          </Button>
        </div>

        <Space wrap size={[8, 8]} style={{ marginBottom: 12 }}>
          <Form.Item name="bulk_descripcion_paquete" style={{ marginBottom: 0 }}>
            <Input placeholder="Descripcion para todos" style={{ width: 240 }} />
          </Form.Item>
          <Button onClick={applyDescriptionToAll}>
            Usar descripcion en todos
          </Button>
        </Space>

        <Space wrap size={[8, 8]} style={{ marginBottom: 12 }}>
          <Form.Item name="bulk_esta_pagado" style={{ marginBottom: 0 }}>
            <Select options={PAYMENT_STATE_OPTIONS} placeholder="Estado pago para todos" style={{ width: 240 }} />
          </Form.Item>
          <Button onClick={applyPaymentStateToAll}>
            Usar estado pago en todos
          </Button>
        </Space>

        <div style={{ overflowX: "auto", marginTop: 8 }} data-tour-id="external-delivery-packages">
          <table style={{ width: "100%", minWidth: isMobile ? 1140 : 1260, borderCollapse: "collapse", tableLayout: "fixed" }}>
            <thead>
              <tr>
                <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Nombre del comprador</th>
                <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Descripcion del paquete</th>
                <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Celular</th>
                <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Sucursal destino</th>
                {!courier && <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Precio entre sucursal</th>}
                <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Tamano</th>
                {!courier && <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Espacios delivery</th>}
                <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Precio paquete</th>
                <th style={{ border: "1px solid #d9d9d9", padding: 8 }}>Estado pago</th>
              </tr>
            </thead>
            <tbody>
              {packageRows.map((rowIndex) => {
                const isMixedRow = watchedPackages?.[rowIndex]?.esta_pagado === "mixto";
                return (
                  <Fragment key={rowIndex}>
                    <tr>
                      <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item
                          name={["paquetes", rowIndex, "comprador"]}
                          dependencies={[["paquetes", rowIndex, "telefono_comprador"]]}
                          rules={[
                            {
                              validator: async (_, value) => {
                                const phone = String(form.getFieldValue(["paquetes", rowIndex, "telefono_comprador"]) || "").trim();
                                const name = String(value || "").trim();
                                if (name || phone) return;
                                throw new Error("Ingrese nombre o celular");
                              },
                            },
                          ]}
                          style={{ marginBottom: 0 }}
                        >
                          <AutoComplete
                            options={suggestionOptions[`buyerName-${rowIndex}`] || []}
                            onSearch={(value) => searchContactSuggestions(`buyerName-${rowIndex}`, "name", value)}
                            onSelect={(_, option) => applyBuyerSuggestion(rowIndex, (option as SuggestionOption).contact)}
                          >
                            <Input placeholder="Comprador" />
                          </AutoComplete>
                        </Form.Item>
                      </td>
                      <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item
                          name={["paquetes", rowIndex, "descripcion_paquete"]}
                          rules={[{ required: true, message: "Requerido" }]}
                          style={{ marginBottom: 0 }}
                        >
                          <Input.TextArea
                            placeholder="Descripcion"
                            autoSize={{ minRows: 1, maxRows: 8 }}
                            style={{ resize: "vertical", overflow: "auto" }}
                          />
                        </Form.Item>
                      </td>
                      <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item
                          name={["paquetes", rowIndex, "telefono_comprador"]}
                          dependencies={[["paquetes", rowIndex, "comprador"]]}
                          rules={[
                            {
                              validator: async (_, value) => {
                                const name = String(form.getFieldValue(["paquetes", rowIndex, "comprador"]) || "").trim();
                                const phone = String(value || "").trim();
                                if (name || phone) return;
                                throw new Error("Ingrese nombre o celular");
                              },
                            },
                          ]}
                          style={{ marginBottom: 0 }}
                        >
                          <PhoneCountryInput compact placeholder="Celular" />
                        </Form.Item>
                      </td>
                      <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item
                          name={["paquetes", rowIndex, "destino_sucursal_id"]}
                          rules={[{ required: true, message: "Requerido" }]}
                          style={{ marginBottom: 0 }}
                        >
                          <Select
                            options={destinationOptions}
                            placeholder="Destino"
                            disabled={!watchedOriginBranchId}
                            onChange={(value) => handlePackageDestinationChange(rowIndex, String(value || ""))}
                          />
                        </Form.Item>
                      </td>
                      {!courier && <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item name={["paquetes", rowIndex, "precio_entre_sucursal"]} style={{ marginBottom: 0 }}>
                          <InputNumber prefix="Bs." min={0} style={{ width: "100%" }} readOnly />
                        </Form.Item>
                      </td>}
                      <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item name={["paquetes", rowIndex, "package_size"]} initialValue="estandar" style={{ marginBottom: 0 }}>
                          <Select
                            disabled={!courier}
                            onChange={(value) => { if (courier) { const rows = buildPackages(packageCount, form.getFieldValue("paquetes") || []).map((row, index) => index === rowIndex ? { ...row, package_size: value } : row); setCalculatedPackageRows(recalculateRowsByDeliverySpaces(rows, packageCount)); } }}
                            options={[
                              { label: "Estandar", value: "estandar" },
                              { label: "Grande", value: "grande" },
                            ]}
                          />
                        </Form.Item>
                      </td>
                      {!courier && <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item name={["paquetes", rowIndex, "delivery_spaces"]} initialValue={1} style={{ marginBottom: 0 }}>
                          <InputNumber
                            min={1}
                            style={{ width: "100%" }}
                            disabled={!watchedOriginBranchId}
                            onChange={(value) => {
                              const originId = String(
                                form.getFieldValue("origen_sucursal_id") || watchedOriginBranchId || currentSucursalId || ""
                              );
                              const destinationId = form.getFieldValue(["paquetes", rowIndex, "destino_sucursal_id"]);
                              const spaces = getEffectiveDeliverySpaces(originId, destinationId, Number(value || 1));
                              const rowsWithNextSpaces = buildPackages(packageCount, form.getFieldValue("paquetes") || []).map((row, index) =>
                                index === rowIndex ? { ...row, delivery_spaces: spaces } : row
                              );
                              setCalculatedPackageRows(recalculateRowsByDeliverySpaces(rowsWithNextSpaces, packageCount));
                            }}
                          />
                        </Form.Item>
                      </td>}
                      <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item
                          name={["paquetes", rowIndex, "precio_paquete"]}
                          rules={[{ required: true, message: "Requerido" }]}
                          style={{ marginBottom: 0 }}
                        >
                          <InputNumber
                            prefix="Bs."
                            min={0}
                            style={{ width: "100%" }}
                            readOnly
                            onChange={(value) => handlePackagePriceChange(rowIndex, value)}
                          />
                        </Form.Item>
                      </td>
                      <td style={{ border: "1px solid #d9d9d9", padding: 6 }}>
                        <Form.Item
                          name={["paquetes", rowIndex, "esta_pagado"]}
                          initialValue="no"
                          style={{ marginBottom: 0 }}
                        >
                          <Select
                            options={PAYMENT_STATE_OPTIONS}
                            onChange={(value) => handlePaymentModeChange(rowIndex, value as "si" | "no" | "mixto")}
                          />
                        </Form.Item>
                      </td>
                    </tr>
                    {isMixedRow && (
                      <tr>
                        <td colSpan={courier ? 7 : 9} style={{ border: "1px solid #d9d9d9", padding: 8, background: "#fafafa" }}>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <Form.Item
                              label="Paga vendedor"
                              name={["paquetes", rowIndex, "monto_paga_vendedor"]}
                              style={{ marginBottom: 0 }}
                            >
                              <InputNumber
                                min={0}
                                max={Math.max(
                                  0,
                                  roundCurrency(
                                    getTotalPaymentAmount(
                                      Number(watchedPackages?.[rowIndex]?.precio_paquete || 0),
                                      Number(watchedPackages?.[rowIndex]?.precio_entre_sucursal || 0)
                                    ) - 0.01
                                  )
                                )}
                                precision={2}
                                prefix="Bs."
                                style={{ width: "100%" }}
                                onChange={(value) => handleMixedSellerChange(rowIndex, value)}
                              />
                            </Form.Item>
                            <Form.Item
                              label="Paga comprador"
                              name={["paquetes", rowIndex, "monto_paga_comprador"]}
                              style={{ marginBottom: 0 }}
                            >
                              <InputNumber min={0} precision={2} prefix="Bs." style={{ width: "100%" }} disabled />
                            </Form.Item>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        <Card size="small" style={{ marginTop: 16, background: "#fafafa" }} title="Totales">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {!courier && <div><strong>Delivery:</strong> Bs. {totalsSummary.delivery.toFixed(2)}</div>}
            <div><strong>Monto total:</strong> Bs. {totalsSummary.total.toFixed(2)}</div>
            <div><strong>Deuda vendedor:</strong> Bs. {totalsSummary.sellerDebt.toFixed(2)}</div>
            <div><strong>Deuda comprador:</strong> Bs. {totalsSummary.buyerDebt.toFixed(2)}</div>
          </div>
        </Card>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <Button
            onClick={() => {
              if (courier && courierAttempted) return;
              resetModal(); onClose();
            }}
          >
            Cancelar
          </Button>
          <Button type="primary" htmlType="submit" disabled={false} loading={loading} data-tour-id="external-delivery-submit">
            Guardar
          </Button>
        </div>
      </Form>
      </div>
    </Modal>
  );
};

export default ExternalPackagesFormModal;
