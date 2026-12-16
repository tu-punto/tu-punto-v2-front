import {
  Form,
  Input,
  InputNumber,
  Button,
  Card,
  Typography,
  Table,
  Row,
  Col,
  message,
  Select,
  Modal,
  Radio,
  DatePicker,
} from "antd";
import { useContext, useEffect, useState } from "react";
import dayjs from "dayjs";
import { IBoxClose } from "../../models/boxClose";
import {
  getDailySummary,
  IDailySummary,
  toLocalNaiveISOString,
} from "../../helpers/shippingHelpers";
import {
  getPendingBoxCloseOperationsAPI,
  registerPendingBoxCloseOperationAPI,
  deletePendingBoxCloseOperationAPI,
  registerBoxCloseAPI,
  updateBoxCloseAPI,
} from "../../api/boxClose";
import { getAdminsAPI } from "../../api/user";
import { UserContext } from "../../context/userContext";
const { Title } = Typography;
type Metodo = "efectivo" | "qr";
type TipoOperacion = "ingreso" | "gasto" | "delivery" | "gasto_profit" | "pago_cliente";

interface OperacionAdicional {
  source_key?: string;
  tipo: TipoOperacion;
  descripcion: string;
  concepto?: string;
  categoria?: string;
  cliente?: string;
  metodo?: Metodo;
  monto: number;
  afecta_empresa?: boolean;
  fecha?: string;
  id_vendedor?: string;
  id_sucursal?: string;
  finance_flux_id?: string;
}

const roundAmount = (value: number) => Number(value.toFixed(2));

const getDefaultOperationCategory = (tipo: string) =>
  tipo === "gasto" || tipo === "gasto_profit" ? "Gasto (Cierre)" : "Ingreso (Cierre)";

const getOperationSign = (tipo: TipoOperacion) =>
  tipo === "gasto" || tipo === "gasto_profit" ? -1 : 1;

const tipoLabel = (tipo: string) => {
  if (tipo === "gasto" || tipo === "gasto_profit") return "Gastos (Salidas)";
  return "Ingresos (Entradas)";
};

const metodoLabel = (metodo?: string) =>
  metodo === "qr" ? "QR/Bancario" : metodo === "efectivo" ? "Efectivo" : "Pendiente";

const buildOperationSourceKey = (branchId: string, businessDate: string) =>
  `boxclose-${branchId}-${businessDate}-${window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`}`;

interface Props {
  onSuccess: () => void;
  onCancel: () => void;
  lastClosingBalance?: any;
  selectedDate?: dayjs.Dayjs | null;
  mode?: "create" | "edit" | "view";
  initialData?: IBoxClose;
}

const BoxCloseForm = ({
  onSuccess,
  onCancel,
  lastClosingBalance = { efectivo_real: 0 },
  selectedDate,
  mode = "create",
  initialData,
}: Props) => {
  const [coinTotals, setCoinTotals] = useState(0);
  const [billTotals, setBillTotals] = useState(0);
  const [salesSummary, setSalesSummary] = useState<IDailySummary>();
  const [closingAtISO, setClosingAtISO] = useState(() => toLocalNaiveISOString(new Date()));
  const [form] = Form.useForm<IBoxClose>();
  const coins = Form.useWatch("coins", form) || {};
  const bills = Form.useWatch("bills", form) || {};
  const [admins, setAdmins] = useState<{ _id: string; name: string }[]>([]);
  const [operations, setOperations] = useState<OperacionAdicional[]>([]);
  const [modalVisible, setModalVisible] = useState(false);
  const [editingOperationIndex, setEditingOperationIndex] = useState<number | null>(null);
  const [operationForm] = Form.useForm();
  const operationAffectsCompany = Form.useWatch("afecta_empresa", operationForm);
  const operationType = Form.useWatch("tipo", operationForm);
  const { user } = useContext(UserContext) || {};
  const currentSucursalId = localStorage.getItem("sucursalId") || "";
  const currentUserId = user?._id || user?.id;
  const currentUserAdmin = admins.find((admin) => String(admin._id) === String(currentUserId));
  const currentUserOption = currentUserId
    ? {
        label: currentUserAdmin?.name || user?.nombre_vendedor || user?.name || user?.email || "Usuario actual",
        value: currentUserId,
      }
    : undefined;
  const responsibleOptions =
    currentUserOption && !admins.some((admin) => String(admin._id) === String(currentUserOption.value))
      ? [currentUserOption, ...admins.map((admin) => ({ label: admin.name, value: admin._id }))]
      : admins.map((admin) => ({ label: admin.name, value: admin._id }));

  const getOperationTotals = (ops: OperacionAdicional[]) => {
    let deltaEf = 0;
    let deltaQr = 0;
    let cambiosExternos = 0;

    for (const operation of ops) {
      if (!operation.metodo) continue;
      const delta = getOperationSign(operation.tipo) * operation.monto;

      if (operation.metodo === "efectivo") deltaEf += delta;
      else deltaQr += delta;

      cambiosExternos += delta;
    }

    return {
      deltaEf: roundAmount(deltaEf),
      deltaQr: roundAmount(deltaQr),
      cambiosExternos: roundAmount(cambiosExternos),
    };
  };
  function recalcExpectedAndDiffs(ops: OperacionAdicional[]) {
    return applyExpectedAndDiffs(ops);
    const iniEf   = Number(form.getFieldValue("efectivo_inicial") || 0);
    const ventasE = Number(form.getFieldValue("ventas_efectivo")   || 0);

    const iniQr   = Number(form.getFieldValue("bancario_inicial")  || 0);
    const ventasQ = Number(form.getFieldValue("ventas_qr")         || 0);

    // deltas por método, según tipo
    let deltaEf = 0;
    let deltaQr = 0;
    let cambiosExternos = 0; // visible en el UI si quieres mantenerlo

    for (const o of ops) {
      const sign = getOperationSign(o.tipo);
      if (o.metodo === "efectivo") deltaEf += sign * o.monto;
      else                         deltaQr += sign * o.monto;

      cambiosExternos += sign * o.monto; // agregas como resumen visible
    }

    const efectivoEsperado = iniEf + ventasE + cambiosExternos + deltaEf;
    const bancarioEsperado = iniQr + ventasQ + deltaQr;

    form.setFieldValue("cambios_externos", Number(cambiosExternos.toFixed(2)));
    form.setFieldValue("efectivo_esperado", Number(efectivoEsperado.toFixed(2)));
    form.setFieldValue("bancario_esperado", Number(bancarioEsperado.toFixed(2)));

    // actualizar diferencias contra los reales actuales
    const efectivoReal  = Number(form.getFieldValue("efectivo_real")  || 0);
    const bancarioReal  = Number(form.getFieldValue("bancario_real")  || 0);

    form.setFieldValue("diferencia_efectivo", Number((efectivoReal - efectivoEsperado).toFixed(2)));
    form.setFieldValue("diferencia_bancario", Number((bancarioReal - bancarioEsperado).toFixed(2)));
  }

  function applyExpectedAndDiffs(ops: OperacionAdicional[]) {
    const iniEf = Number(form.getFieldValue("efectivo_inicial") || 0);
    const ventasE = Number(form.getFieldValue("ventas_efectivo") || 0);
    const ventasQ = Number(form.getFieldValue("ventas_qr") || 0);
    const { deltaEf, deltaQr, cambiosExternos } = getOperationTotals(ops);

    const efectivoEsperado = iniEf + ventasE + deltaEf;
    const bancarioEsperado = ventasQ + deltaQr;
    const efectivoReal = Number(form.getFieldValue("efectivo_real") || 0);
    const bancarioReal = Number(form.getFieldValue("bancario_real") || 0);

    form.setFieldValue("cambios_externos", cambiosExternos);
    form.setFieldValue("efectivo_esperado", roundAmount(efectivoEsperado));
    form.setFieldValue("bancario_esperado", roundAmount(bancarioEsperado));
    form.setFieldValue("diferencia_efectivo", roundAmount(efectivoReal - efectivoEsperado));
    form.setFieldValue("diferencia_bancario", roundAmount(bancarioReal - bancarioEsperado));
  }

  useEffect(() => {
    const loadModalData = async () => {
      const adminsData = await getAdminsAPI();
      if (adminsData) setAdmins(adminsData);
    };
    void loadModalData();
  }, []);

  useEffect(() => {
    if (mode !== "create" || !currentUserOption || form.getFieldValue("responsable")) return;
    form.setFieldValue("responsable", currentUserOption);
  }, [mode, currentUserOption?.value, currentUserOption?.label, form]);

  useEffect(() => {
    if (mode !== "create" || !currentSucursalId) return;

    const loadPendingOperations = async () => {
      const businessDate = (selectedDate || dayjs()).format("YYYY-MM-DD");
      const response = await getPendingBoxCloseOperationsAPI({
        branchId: currentSucursalId,
        businessDate,
      });

      const pendingOperations = Array.isArray(response?.operations) ? response.operations : [];
      setOperations(pendingOperations);
      recalcExpectedAndDiffs(pendingOperations);
    };

    void loadPendingOperations();
  }, [mode, currentSucursalId, selectedDate?.valueOf()]);

  const buildClosingAtISO = () => {
    const now = new Date();
    const selected = selectedDate?.toDate();
    const closingAt = selected
      ? new Date(
          selected.getFullYear(),
          selected.getMonth(),
          selected.getDate(),
          now.getHours(),
          now.getMinutes(),
          now.getSeconds(),
          now.getMilliseconds()
        )
      : now;

    return toLocalNaiveISOString(closingAt);
  };

  const fetchSalesSummary = async () => {
    try {
      const nextClosingAtISO = buildClosingAtISO();
      setClosingAtISO(nextClosingAtISO);
      const summary = await getDailySummary(selectedDate?.format("YYYY-MM-DD"), nextClosingAtISO);
      setSalesSummary(summary || { cash: 0, bank: 0, corrective: 0, total: 0 });
      const efectivoInicial = parseFloat(lastClosingBalance.efectivo_real) || 0;

      form.setFieldsValue({
        efectivo_inicial: efectivoInicial,
        bancario_inicial: 0,
        ventas_efectivo: summary?.cash || 0,
        ventas_qr: summary?.bank || 0,
        ventas_correctivo: summary?.corrective || 0,
        adelantos_tu_punto_efectivo: summary?.tuPuntoAdvanceCash || 0,
        adelantos_tu_punto_qr: summary?.tuPuntoAdvanceQr || 0,
        efectivo_esperado: roundAmount(efectivoInicial + (summary?.cash || 0)),
        bancario_esperado: roundAmount(summary?.bank || 0),
      });
      recalcExpectedAndDiffs(operations);
    } catch (error) {
      console.error("Error while fetching sales summary", error);
      setSalesSummary({ cash: 0, bank: 0, corrective: 0, total: 0 });
    }
  };

  const efectivoInicial = Form.useWatch("efectivo_inicial", form) || 0;
  const ventas = Form.useWatch("ventas_efectivo", form) || 0;

  useEffect(() => {
    const { deltaEf } = getOperationTotals(operations);
    form.setFieldValue("efectivo_esperado", roundAmount(efectivoInicial + ventas + deltaEf));
  }, [efectivoInicial, ventas, operations]);

  useEffect(() => {
    const total = Object.entries(coins).reduce(
        (sum, [denom, qty]) => sum + (parseFloat(denom) * (qty || 0)),
        0
    );
    setCoinTotals(total);
  }, [coins]);

  useEffect(() => {
    const total = Object.entries(bills).reduce(
        (sum, [denom, qty]) => sum + (parseFloat(denom) * (qty || 0)),
        0
    );
    setBillTotals(total);
  }, [bills]);
  useEffect(() => {
    const efectivoReal = coinTotals + billTotals;
    form.setFieldValue("efectivo_real", Number(efectivoReal.toFixed(2)));
    recalcExpectedAndDiffs(operations);
  }, [coinTotals, billTotals]);
  useEffect(() => {
    recalcExpectedAndDiffs(operations);
  }, [Form.useWatch("bancario_real", form)]);
  useEffect(() => {
    recalcExpectedAndDiffs(operations);
  }, [Form.useWatch("efectivo_inicial", form), Form.useWatch("ventas_efectivo", form),
    Form.useWatch("ventas_qr", form)]);

  useEffect(() => {
    if (mode !== "edit") {
      fetchSalesSummary();
    }
  }, [mode, selectedDate?.valueOf(), lastClosingBalance?.efectivo_real]);

  useEffect(() => {
    if (mode !== "edit" || !initialData) return;

    setClosingAtISO(initialData.closed_at || initialData.created_at || toLocalNaiveISOString(new Date()));

    const efectivo_diario = initialData.efectivo_diario || [];
    const coinsValues: Record<string, number> = {};
    const billsValues: Record<string, number> = {};

    efectivo_diario.forEach((item: any) => {
      const key = String(item.corte);
      if (item.corte < 10) coinsValues[key] = item.cantidad || 0;
      else billsValues[key] = item.cantidad || 0;
    });

    const responsableValue = initialData.responsable
      ? {
          value: (initialData.responsable as any).id || (initialData.responsable as any)._id,
          label: (initialData.responsable as any).nombre || (initialData.responsable as any).name || "",
        }
      : undefined;

    setOperations(initialData.operaciones_adicionales || []);
    setSalesSummary({
      cash: initialData.ventas_efectivo || 0,
      bank: initialData.ventas_qr || 0,
      total: (initialData.ventas_efectivo || 0) + (initialData.ventas_qr || 0),
      corrective: initialData.ventas_correctivo || 0,
    });

    form.setFieldsValue({
      responsable: responsableValue,
      efectivo_inicial: initialData.efectivo_inicial || 0,
      bancario_inicial: 0,
      ventas_efectivo: initialData.ventas_efectivo || 0,
      ventas_qr: initialData.ventas_qr || 0,
      ventas_correctivo: initialData.ventas_correctivo || 0,
      efectivo_esperado: initialData.efectivo_esperado || 0,
      bancario_esperado: initialData.bancario_esperado || 0,
      efectivo_real: initialData.efectivo_real || 0,
      bancario_real: initialData.bancario_real || 0,
      diferencia_efectivo: initialData.diferencia_efectivo || 0,
      diferencia_bancario: initialData.diferencia_bancario || 0,
      cambios_externos: initialData.cambios_externos || 0,
      observaciones: initialData.observaciones || "",
      coins: coinsValues,
      bills: billsValues,
    });

    const totalCoins = Object.entries(coinsValues).reduce(
      (sum, [denom, qty]) => sum + parseFloat(denom) * (qty || 0),
      0
    );
    const totalBills = Object.entries(billsValues).reduce(
      (sum, [denom, qty]) => sum + parseFloat(denom) * (qty || 0),
      0
    );
    setCoinTotals(totalCoins);
    setBillTotals(totalBills);
    recalcExpectedAndDiffs(initialData.operaciones_adicionales || []);
  }, [mode, initialData, form]);

  useEffect(() => {
    const efectivoEsperado = form.getFieldValue("efectivo_esperado") || 0;
    const efectivoReal = coinTotals + billTotals;
    const bancarioEsperado = form.getFieldValue("bancario_esperado") || 0;
    const bancarioReal = form.getFieldValue("bancario_real") || 0;

    form.setFieldValue("efectivo_real", efectivoReal.toFixed(2));
    form.setFieldValue("diferencia_efectivo", (efectivoReal - efectivoEsperado).toFixed(2));
    form.setFieldValue("diferencia_bancario", (bancarioReal - bancarioEsperado).toFixed(2));
  }, [coinTotals, billTotals, Form.useWatch("bancario_real", form), Form.useWatch("bancario_esperado", form)]);

  const openOperationModal = () => {
    setEditingOperationIndex(null);
    operationForm.setFieldsValue({
      afecta_empresa: undefined,
      tipo: undefined,
      metodo: "efectivo",
      categoria: undefined,
      fecha: selectedDate || dayjs(),
      id_sucursal: currentSucursalId || undefined,
      id_vendedor: undefined,
    });
    setModalVisible(true);
  };

  const closeOperationModal = () => {
    setModalVisible(false);
    setEditingOperationIndex(null);
    operationForm.resetFields();
  };

  const openEditOperationModal = (index: number) => {
    const operation = operations[index];
    if (!operation) return;

    setEditingOperationIndex(index);
    operationForm.setFieldsValue({
      ...operation,
      concepto: operation.concepto || operation.descripcion,
      fecha: operation.fecha ? dayjs(operation.fecha) : selectedDate || dayjs(),
    });
    setModalVisible(true);
  };

  const handleAddOperation = async () => {
    try {
      const newOp = await operationForm.validateFields();
      if (!currentSucursalId) {
        message.error("No se pudo identificar la sucursal actual.");
        return;
      }
      const businessDate = (selectedDate || dayjs()).format("YYYY-MM-DD");
      const existingOperation = editingOperationIndex === null ? undefined : operations[editingOperationIndex];
      const sourceKey = existingOperation?.source_key || buildOperationSourceKey(currentSucursalId, businessDate);
      const op: OperacionAdicional = {
        ...existingOperation,
        ...newOp,
        tipo: newOp.tipo || "ingreso",
        categoria: getDefaultOperationCategory(newOp.tipo || "ingreso"),
        descripcion: String(newOp.concepto || "").trim(),
        fecha: newOp.fecha?.toDate?.()?.toISOString?.() || newOp.fecha,
        monto: Math.abs(Number(newOp.monto || 0)), // siempre positivo
        id_sucursal: currentSucursalId || undefined,
        id_vendedor: undefined,
        source_key: sourceKey,
      };

      const response = await registerPendingBoxCloseOperationAPI({
        sourceKey,
        branchId: currentSucursalId,
        businessDate,
        operation: op,
      });

      if (!response?.success) {
        message.error("No se pudo guardar la operación adicional.");
        return;
      }

      const updatedOperations = editingOperationIndex === null
        ? [...operations, op]
        : operations.map((item, index) => index === editingOperationIndex ? op : item);
      setOperations(updatedOperations);

      // recalcular campos derivados
      recalcExpectedAndDiffs(updatedOperations);

      closeOperationModal();
    } catch (err) {
      console.error("Error al añadir operación:", err);
    }
  };
  const handleDeleteOperation = (index: number) => {
    const op = operations[index];
    const updated = operations.filter((_, i) => i !== index);

    const removeLocally = () => {
      setOperations(updated);
      recalcExpectedAndDiffs(updated);
    };

    if (mode !== "create" || !op?.source_key) {
      removeLocally();
      return;
    }

    void deletePendingBoxCloseOperationAPI(String(op.source_key)).then((response) => {
      if (!response?.success) {
        message.error("No se pudo eliminar la operación guardada.");
        return;
      }

      removeLocally();
    });
  };

  const handleSubmit = async (values: any) => {
    if (operations.some((operation) => operation.metodo !== "efectivo" && operation.metodo !== "qr")) {
      message.error("Selecciona el método de pago de todas las acciones adicionales antes de cerrar la caja.");
      return;
    }
    try {
      const { coins, bills, ...boxCloseValues } = values;

      const efectivo_diario = [
        ...Object.entries(coins).map(([denom, qty]) => ({
          corte: parseFloat(denom),
          cantidad: qty || 0,
        })),
        ...Object.entries(bills).map(([denom, qty]) => ({
          corte: parseFloat(denom),
          cantidad: qty || 0,
        })),
      ];
      const operationsPayload = operations.map((op) => ({
        ...op,
        descripcion: op.descripcion || op.concepto || "",
      }));

      if (mode === "edit" && initialData?._id) {
        const updatePayload = {
          responsable: values.responsable
            ? {
                id: values.responsable.value,
                nombre: values.responsable.label,
              }
            : initialData.responsable,
          closed_at: closingAtISO,
          efectivo_inicial: form.getFieldValue("efectivo_inicial"),
          bancario_inicial: 0,
          ventas_efectivo: form.getFieldValue("ventas_efectivo"),
          ventas_qr: form.getFieldValue("ventas_qr"),
          ventas_correctivo: form.getFieldValue("ventas_correctivo"),
          ingresos_efectivo: form.getFieldValue("ventas_efectivo"),
          efectivo_esperado: form.getFieldValue("efectivo_esperado"),
          efectivo_real: form.getFieldValue("efectivo_real"),
          bancario_esperado: form.getFieldValue("bancario_esperado"),
          bancario_real: form.getFieldValue("bancario_real"),
          diferencia_efectivo: form.getFieldValue("diferencia_efectivo"),
          diferencia_bancario: form.getFieldValue("diferencia_bancario"),
          cambios_externos: form.getFieldValue("cambios_externos") || 0,
          observaciones: form.getFieldValue("observaciones") || "",
          id_sucursal: localStorage.getItem("sucursalId"),
          efectivo_diario,
          operaciones_adicionales: operationsPayload,
        };

        await updateBoxCloseAPI(initialData._id, updatePayload);
      } else {
        const newBoxClose = {
          ...boxCloseValues,
          responsable: {
            id: values.responsable.value,
            nombre: values.responsable.label,
          },
          cambios_externos: form.getFieldValue("cambios_externos") || 0,
          closed_at: closingAtISO,
          bancario_inicial: 0,
          ingresos_efectivo: form.getFieldValue("ventas_efectivo"),
          ventas_efectivo: salesSummary?.cash ?? 0,
          ventas_qr:       salesSummary?.bank ?? 0,
          ventas_correctivo: salesSummary?.corrective ?? 0,
          adelantos_tu_punto_efectivo: salesSummary?.tuPuntoAdvanceCash ?? 0,
          adelantos_tu_punto_qr: salesSummary?.tuPuntoAdvanceQr ?? 0,
          id_sucursal: localStorage.getItem("sucursalId"),
          efectivo_diario,
          operaciones_adicionales: operationsPayload,
        };

        await registerBoxCloseAPI(newBoxClose);
      }

      message.success("Proceso completado con éxito.");
      onSuccess();
    } catch (error) {
      console.error("Error saving reconciliation:", error);
      message.error((error as { error?: string })?.error || "Error al intentar registrar el cierre de caja.");
    }
  };
  const coinDenominations = {
    "0.1": "10 ctvs.",
    "0.2": "20 ctvs.",
    "0.5": "50 ctvs.",
    "1": "Bs. 1",
    "2": "Bs 2",
    "5": "Bs 5",
  };
  const billDenominations = {
    "10": "Bs. 10",
    "20": "Bs. 20",
    "50": "Bs. 50",
    "100": "Bs. 100",
    "200": "Bs. 200",
  };

  return (
      <>
        <Button onClick={openOperationModal}>Añadir operación adicional</Button>
        {operations.length > 0 && (
            <Table
                dataSource={operations}
                columns={[
                  { title: "Tipo", dataIndex: "tipo", key: "tipo", render: (v) => tipoLabel(String(v || "")) },
                  { title: "Método", dataIndex: "metodo", key: "metodo", render: (v) => metodoLabel(v) },
                  { title: "Empresa", dataIndex: "afecta_empresa", key: "afecta_empresa", render: (v) => (v === false ? "No" : "Si") },
                  { title: "Categoria", dataIndex: "categoria", key: "categoria", render: (v) => v || "-" },
                  { title: "Descripción", dataIndex: "descripcion", key: "descripcion" },
                  { title: "Monto", dataIndex: "monto", key: "monto", render: (monto) => `Bs. ${Number(monto).toFixed(2)}` },
                  {
                    title: "Acciones",
                    key: "acciones",
                    render: (_, __, index) => (
                      <div className="flex gap-2">
                        <Button size="small" onClick={() => openEditOperationModal(index)}>
                          Editar
                        </Button>
                        <Button danger size="small" onClick={() => handleDeleteOperation(index)}>
                          Eliminar
                        </Button>
                      </div>
                    )
                  }
                ]}
                rowKey={(_, i) => i!.toString()}
                pagination={false}
                size="small"
                style={{ marginTop: 16 }}
            />
        )}
        <Modal
            title={editingOperationIndex === null ? "Nueva operación" : "Editar operación"}
            open={modalVisible}
            onOk={handleAddOperation}
            onCancel={closeOperationModal}
        >
          <Form form={operationForm} layout="vertical">
            <Form.Item name="tipo" label="Tipo" rules={[{ required: true }]}>
              <Radio.Group
                buttonStyle="solid"
                className="flex w-full"
                onChange={(event) => {
                  operationForm.setFieldsValue({ categoria: getDefaultOperationCategory(event.target.value), afecta_empresa: undefined });
                }}
              >
                <Radio.Button value="ingreso" className="!flex !h-auto min-h-[44px] min-w-0 flex-1 items-center justify-center !whitespace-normal !px-2 !py-1 !text-center !text-xs !leading-tight">
                  INGRESO (ENTRADA DE DINERO)
                </Radio.Button>
                <Radio.Button value="gasto" className="!flex !h-auto min-h-[44px] min-w-0 flex-1 items-center justify-center !whitespace-normal !px-2 !py-1 !text-center !text-xs !leading-tight">
                  GASTO (SALIDA DE DINERO)
                </Radio.Button>
              </Radio.Group>
            </Form.Item>

            {operationType && (
              <Form.Item name="afecta_empresa" label={operationType === "ingreso" ? "¿Es un ingreso propio de la empresa?" : "¿Es un gasto propio de la empresa?"} rules={[{ required: true, message: "Selecciona una opción" }]}>
                <Radio.Group buttonStyle="solid" className="w-full flex flex-wrap gap-2">
                  <Radio.Button value={true} className="flex-1 !h-auto !whitespace-normal !text-center">
                    {operationType === "ingreso" ? "SÍ (COBRO EXTRA, SERVICIO EXTRA)" : "SÍ (COMPRA DE MATERIAL, PAGO DE SERVICIO)"}
                  </Radio.Button>
                  <Radio.Button value={false} className="flex-1 !h-auto !whitespace-normal !text-center">
                    {operationType === "ingreso" ? "NO (DINERO DE OTRA SUCURSAL, COBRO INTERNO NO REGISTRADO, PAGO DE UN VENDEDOR)" : "NO (PAGO DE DELIVERY, ENVÍO A OTRA SUCURSAL, DEPÓSITO AL BANCO, PAGO A UN VENDEDOR)"}
                  </Radio.Button>
                </Radio.Group>
              </Form.Item>
            )}

            <Form.Item name="fecha" label="Fecha" rules={[{ required: true }]}>
              <DatePicker format="DD/MM/YYYY" style={{ width: "100%" }} />
            </Form.Item>

            <Form.Item name="metodo" label="Metodo" rules={[{ required: true }]}>
              <Radio.Group buttonStyle="solid" className="w-full">
                <Radio.Button value="efectivo" style={{ width: "50%", textAlign: "center" }}>
                  Efectivo
                </Radio.Button>
                <Radio.Button value="qr" style={{ width: "50%", textAlign: "center" }}>
                  QR/Bancario
                </Radio.Button>
              </Radio.Group>
            </Form.Item>

            <Form.Item name="concepto" label="Concepto" rules={[{ required: true }]}>
              <Input />
            </Form.Item>

            <Form.Item name="monto" label="Monto" rules={[{ required: true }]}>
              <InputNumber min={0} className="w-full" />
            </Form.Item>
            {operationAffectsCompany === false && (
              <Typography.Text type="secondary">
                Esta operacion solo ajustara la caja de la sucursal y no aparecera en Gastos e Ingresos.
              </Typography.Text>
            )}
          </Form>
        </Modal>
        <Form form={form} layout="vertical" onFinish={handleSubmit} className="space-y-4">
        <Card>
          <Title level={5}>Información General</Title>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                label="Responsable"
                name="responsable"
                rules={[{ required: true, message: "Campo requerido" }]}
              >
                <Select
                  placeholder="Responsable"
                  labelInValue
                  disabled
                  onChange={(option) => {
                    form.setFieldValue("responsable", option); // <- ¡simplemente esto!
                  }}
                  options={responsibleOptions}
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Fecha">
                <Input
                  readOnly
                  disabled={mode === "edit"}
                  value={
                    mode === "edit" && (initialData?.closed_at || initialData?.created_at)
                      ? dayjs(initialData.closed_at || initialData.created_at).format("DD/MM/YYYY")
                      : dayjs().format("DD/MM/YYYY")
                  }
                  className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        <Card>
          <Title level={5}>Resumen de Ventas</Title>
          <Row gutter={16}>
            <Col span={6}>
              <Form.Item label="Último cierre de caja (Efectivo)">
                <InputNumber
                    value={lastClosingBalance.efectivo_real}
                    readOnly
                    prefix="Bs. "
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="Efectivo">
                <InputNumber
                    value={salesSummary?.cash}
                    readOnly
                    prefix="Bs. "
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            {/* Control bancario temporalmente deshabilitado */}
            {/* <Col span={6}>
              <Form.Item label="Bancario">
                <InputNumber
                    value={salesSummary?.bank}
                    readOnly
                    prefix="Bs. "
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="Total">
                <InputNumber
                    value={salesSummary?.total}
                    readOnly
                    prefix="Bs. "
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col> */}
            <Col span={6}>
              <Form.Item
                  label="Cambios Externos"
                  name="cambios_externos"
                  rules={[{ required: true, message: "Campo requerido" }]}
              >
                <InputNumber
                    min={0}
                    prefix="Bs. "
                    className="w-full"

                />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="Ventas correctivas" name="ventas_correctivo">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="Adelanto a Tu Punto · efectivo" name="adelantos_tu_punto_efectivo">
                <InputNumber prefix="Bs. " readOnly className="w-full bg-gray-200 text-gray-700" />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="Adelanto a Tu Punto · QR" name="adelantos_tu_punto_qr">
                <InputNumber prefix="Bs. " readOnly className="w-full bg-gray-200 text-gray-700" />
              </Form.Item>
            </Col>

          </Row>
        </Card>

        <Card>
          <Title level={5}>Recuento de Efectivo</Title>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Efectivo inicial" name="efectivo_inicial">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Ingresos en efectivo" name="ventas_efectivo">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Efectivo esperado" name="efectivo_esperado">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Efectivo real" name="efectivo_real">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item label="Diferencia" name="diferencia_efectivo">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        <Row gutter={16}>
          <Col span={12}>
            <Card>
              <Title level={5}>Monedas</Title>
              <Table
                  dataSource={Object.entries(coinDenominations).map(([value, name]) => ({
                    value,
                    name,
                  }))}
                  columns={[
                    { title: "Denominación", dataIndex: "name", key: "name" },
                    {
                      title: "Cantidad",
                      key: "cantidad",
                      render: (_, record) => (
                          <Form.Item name={["coins", record.value]} noStyle>
                            <InputNumber min={0} />
                          </Form.Item>
                      ),
                    },
                    {
                      title: "Total",
                      key: "total",
                      render: (_, record) => {
                        const qty = form.getFieldValue(["coins", record.value]) || 0;
                        return `Bs. ${(qty * parseFloat(record.value)).toFixed(2)}`;
                      },
                    },
                  ]}
                  pagination={false}
                  size="small"
                  summary={() => (
                      <Table.Summary.Row>
                        <Table.Summary.Cell colSpan={2}>
                          <strong>Total</strong>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell>
                          <strong>Bs. {coinTotals.toFixed(2)}</strong>
                        </Table.Summary.Cell>
                      </Table.Summary.Row>
                  )}
              />
            </Card>
          </Col>
          <Col span={12}>
            <Card>
              <Title level={5}>Billetes</Title>
              <Table
                  dataSource={Object.entries(billDenominations).map(([value, name]) => ({
                    value,
                    name,
                  }))}
                  columns={[
                    { title: "Denominación", dataIndex: "name", key: "name" },
                    {
                      title: "Cantidad",
                      key: "cantidad",
                      render: (_, record) => (
                          <Form.Item name={["bills", record.value]} noStyle>
                            <InputNumber min={0} />
                          </Form.Item>
                      ),
                    },
                    {
                      title: "Total",
                      key: "total",
                      render: (_, record) => {
                        const qty = form.getFieldValue(["bills", record.value]) || 0;
                        return `Bs. ${(qty * parseFloat(record.value)).toFixed(2)}`;
                      },
                    },
                  ]}
                  pagination={false}
                  size="small"
                  summary={() => (
                      <Table.Summary.Row>
                        <Table.Summary.Cell colSpan={2}>
                          <strong>Total</strong>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell>
                          <strong>Bs. {billTotals.toFixed(2)}</strong>
                        </Table.Summary.Cell>
                      </Table.Summary.Row>
                  )}
              />
            </Card>
          </Col>
        </Row>

        <Card>
          <Title level={5}>{"Conciliaci\u00f3n QR"}</Title>
          <Row gutter={16}>
            <Col span={8}>
              <Form.Item label={"Ventas QR del d\u00eda"} name="ventas_qr">
                <InputNumber
                  prefix="Bs. "
                  readOnly
                  className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item label="QR esperado" name="bancario_esperado">
                <InputNumber
                  prefix="Bs. "
                  readOnly
                  className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                label="QR recibido hoy"
                name="bancario_real"
                rules={[{ required: true, message: "Ingresa el total QR recibido hoy" }]}
              >
                <InputNumber min={0} precision={2} prefix="Bs. " className="w-full" />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item label="Diferencia QR" name="diferencia_bancario">
                <InputNumber
                  prefix="Bs. "
                  readOnly
                  className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
          </Row>
        </Card>

        {/* Control bancario temporalmente deshabilitado
        <Card>
          <Title level={5}>Recuento Bancario</Title>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item label="Bancario inicial" name="bancario_inicial">
                <InputNumber prefix="Bs. " className="w-full" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Ingresos bancarios" name="ventas_qr">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Bancario esperado" name="bancario_esperado">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="Bancario real" name="bancario_real">
                <InputNumber prefix="Bs. " className="w-full" />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item label="Diferencia" name="diferencia_bancario">
                <InputNumber
                    prefix="Bs. "
                    readOnly
                    className="w-full bg-gray-200 text-gray-700"
                />
              </Form.Item>
            </Col>
          </Row>
        </Card>
        */}

        <Card>
          <Title level={5}>Observaciones</Title>
          <Form.Item
              name="observaciones"
          >
            <Input.TextArea rows={4} />
          </Form.Item>
        </Card>

        <div className="flex justify-end gap-2">
          <Button onClick={onCancel}>Cancelar</Button>
          <Button type="primary" htmlType="submit">
            Guardar
          </Button>
        </div>
      </Form>
      </>
  );
};

export default BoxCloseForm;
