import { Modal, Form, Input, InputNumber, Button, Radio, Col, Row, DatePicker, TimePicker, Card, message, Select, Switch } from 'antd';
import { UserOutlined, PhoneOutlined, CommentOutlined, PlusOutlined, MinusOutlined } from '@ant-design/icons';
import {useContext, useEffect, useMemo, useState} from 'react';
import { UserContext } from '../../context/userContext';
import { normalizeRole } from '../../utils/role';
import { registerShippingAPI, updateShippingAPI  } from '../../api/shipping';
import { sendMessageAPI } from '../../api/whatsapp';
import { useWatch } from 'antd/es/form/Form';
import { getSucursalsAPI } from "../../api/sucursal";
import { COUNTRY_CODES } from '../../constants/countryCodes';
import ReactCountryFlag from "react-country-flag";
import moment from "moment-timezone";
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import dayjs from 'dayjs';
import { applySellerCommissionCap } from '../../utils/commissionCap';
dayjs.extend(utc);
dayjs.extend(timezone);

const getSellerBranchCommission = (seller: any, branchId?: string) => {
    const useBranchCommission = Boolean(seller?.comision_diferente_por_sucursal);
    const branch = Array.isArray(seller?.pago_sucursales)
        ? seller.pago_sucursales.find((item: any) => String(item?.id_sucursal?._id || item?.id_sucursal || "").trim() === String(branchId || "").trim())
        : null;

    if (useBranchCommission && branch) {
        return {
            percent: Number(branch?.comision_porcentual || 0),
            fixed: Number(branch?.comision_fija || 0),
        };
    }

    return {
        percent: Number(seller?.comision_porcentual || 0),
        fixed: Number(seller?.comision_fija || 0),
    };
};

const normalizeDeliveryPayer = (value: unknown): "comprador" | "vendedor" =>
    value === "vendedor" ? "vendedor" : "comprador";

const buildGoogleMapsSearchUrl = (query: string) =>
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

const getDeliveryCutoffDayGroup = (value?: any): "weekdays" | "saturday" | "sunday" => {
    const date = value && dayjs.isDayjs(value) ? value : dayjs(value || undefined);
    const day = date.day();

    if (day >= 1 && day <= 5) return "weekdays";
    if (day === 6) return "saturday";
    return "sunday";
};

const getDeliveryCutoffLabel = (dayGroup: "weekdays" | "saturday" | "sunday") => {
    if (dayGroup === "weekdays") return "Lunes a viernes";
    if (dayGroup === "saturday") return "Sábado";
    return "Domingo";
};

const getBranchDeliveryCutoffConfig = (branch: any, dateValue?: any) => {
    const dayGroup = getDeliveryCutoffDayGroup(dateValue);
    const legacyRegistration = String(branch?.delivery_cutoff_start_time || branch?.delivery_cutoff_time || "").trim();
    const legacyClosing = String(branch?.delivery_cutoff_end_time || branch?.delivery_cutoff_time || "").trim();

    const registrationTimeByGroup = {
        weekdays: String(branch?.delivery_cutoff_weekdays_registration_time || legacyRegistration || "").trim(),
        saturday: String(branch?.delivery_cutoff_saturday_registration_time || legacyRegistration || "").trim(),
        sunday: String(branch?.delivery_cutoff_sunday_registration_time || legacyRegistration || "").trim(),
    };

    const closingTimeByGroup = {
        weekdays: String(branch?.delivery_cutoff_weekdays_closing_time || legacyClosing || "").trim(),
        saturday: String(branch?.delivery_cutoff_saturday_closing_time || legacyClosing || "").trim(),
        sunday: String(branch?.delivery_cutoff_sunday_closing_time || legacyClosing || "").trim(),
    };

    return {
        enabled: Boolean(branch?.delivery_cutoff_enabled),
        dayGroup,
        dayLabel: getDeliveryCutoffLabel(dayGroup),
        registrationTime: registrationTimeByGroup[dayGroup],
        closingTime: closingTimeByGroup[dayGroup],
    };
};


function ShippingFormModal({
                               visible, onCancel, onSuccess, selectedProducts,
                               totalAmount, handleSales, sucursals,
                               //handleDebt,
                               clearSelectedProducts, isAdmin, isFarmer = false, sellers, suc
                           }: any) {
    const { user }: any = useContext(UserContext);
    const isSeller = normalizeRole(user?.role) === 'seller';
    const branchIdFromProps = suc || localStorage.getItem("sucursalId");
    const [loading, setLoading] = useState(false);
    const [qrInput, setQrInput] = useState<number>(0);
    const [efectivoInput, setEfectivoInput] = useState<number>(0);
    const [adelantoClienteInput, setAdelantoClienteInput] = useState<number>(0);
    const [adelantoVisible, setAdelantoVisible] = useState(false);
    const [advanceMethod, setAdvanceMethod] = useState<"efectivo" | "qr" | "mixto">("efectivo");
    const [montoCobradoDelivery, setMontoCobradoDelivery] = useState<number>(0);
    const [costoRealizarDelivery, setCostoRealizarDelivery] = useState<number>(0);
    const [codigoCelular, setCodigoCelular] = useState<string | null>(COUNTRY_CODES[0]?.code || null)
    const [estadoPedido, setEstadoPedido] = useState<string | null>(null);
    const [tipoPago, setTipoPago] = useState<string | null>(null);
    const [form] = Form.useForm();
    const [showWarning, setShowWarning] = useState(false);
    const [quienPaga, setQuienPaga] = useState<string | null>(null);
    const [estaPagado, setEstaPagado] = useState<string | null>(null);
    const [isRangeHour, setIsRangeHour] = useState(false);
    const [allSucursals, setAllSucursals] = useState([]);
    const sucursalId = localStorage.getItem('sucursalId');
    const sucursalLogueada = allSucursals.find((s: any) => s._id === sucursalId);
    const sucursalSeleccionada = sucursals.find((s: any) =>
        isAdmin
            ? s._id === localStorage.getItem("sucursalId")
            : s._id === branchIdFromProps
    );
    const fechaPedidoInput = useWatch('fecha_pedido', form);
    const deliveryCutoffConfig = useMemo(() => (
        getBranchDeliveryCutoffConfig(sucursalSeleccionada, fechaPedidoInput)
    ), [sucursalSeleccionada, fechaPedidoInput]);
    const nombreSucursal = sucursalSeleccionada?.nombre || '';

    useEffect(() => {
        const fetchSucursals = async () => {
            const res = await getSucursalsAPI();
            if (res.success) setAllSucursals(res.sucursals);
        };
        fetchSucursals();
    }, []);

    const saldoACobrar = useMemo(() => {
        if (estaPagado === "si") return 0;

        const deliveryAdicional = quienPaga === "comprador" ? montoCobradoDelivery : 0;
        return parseFloat((totalAmount - adelantoClienteInput + deliveryAdicional).toFixed(2));
    }, [estaPagado, totalAmount, adelantoClienteInput, montoCobradoDelivery, quienPaga]);
    useEffect(() => {
        if (estaPagado === "si") {
            setQrInput(0);
            setEfectivoInput(0);
            form.setFieldsValue({
                subtotal_qr: 0,
                subtotal_efectivo: 0,
            });
        }
    }, [estaPagado]);

    useEffect(() => {
        if (!visible || !isFarmer) return;
        setEstaPagado("adelanto_tu_punto");
        setAdelantoVisible(true);
        form.setFieldsValue({ esta_pagado: "adelanto_tu_punto" });
    }, [visible, isFarmer, form]);

    useEffect(() => {
        if (estaPagado !== "adelanto_tu_punto") return;
        const advance = Number(adelantoClienteInput || 0);
        const qr = advanceMethod === "qr" ? advance : advanceMethod === "mixto" ? Number((advance / 2).toFixed(2)) : 0;
        form.setFieldsValue({
            adelanto_tu_punto_qr: qr,
            adelanto_tu_punto_efectivo: Number((advance - qr).toFixed(2)),
        });
    }, [estaPagado, adelantoClienteInput, advanceMethod, form]);

    useEffect(() => {
        if (adelantoClienteInput < 0) {
            message.warning("El adelanto no puede ser negativo.");
            setAdelantoClienteInput(0);
        }

        if (saldoACobrar <= 0) {
            //message.warning("El saldo a cobrar debe ser mayor a 0.");
        }
    }, [adelantoClienteInput, saldoACobrar]);

    useEffect(() => {
        if (tipoPago === '3') {
            setAdelantoClienteInput(0);
            form.setFieldValue("adelanto_cliente", 0);
        }
    }, [tipoPago]);

    useEffect(() => {
        const estado = form.getFieldValue("estado_pedido");

        if (estado === "Entregado") {
            const now = dayjs().tz("America/La_Paz");

            form.setFieldsValue({
                fecha_pedido: now,
                hora_entrega_acordada: now,
            });
        }
    }, [estadoPedido]);

    useEffect(() => {
        if (estadoPedido === "Entregado") {
            const paidStatus = form.getFieldValue("esta_pagado");
            if (paidStatus === "si") {
                setTipoPago("3");
                setQrInput(0);
                setEfectivoInput(0);
                form.setFieldsValue({
                    tipo_de_pago: "3",
                    subtotal_qr: 0,
                    subtotal_efectivo: 0,
                });
            }
        }
    }, [estadoPedido, form]);

    useEffect(() => {
        if (visible) {
            const now = dayjs().tz("America/La_Paz");
            setCodigoCelular(COUNTRY_CODES[0]?.code || null);
            setIsRangeHour(false);
            form.setFieldsValue({
                celular_cliente: COUNTRY_CODES[0]?.code,
                fecha_pedido: now,
                hora_entrega_acordada: now,
            });
        }
    }, [visible, form]);

    const hideDeliveryCosts = !isAdmin;
    const hayMultiplesVendedores = useMemo(() => {
        const vendedores = selectedProducts.map((p: any) => p.id_vendedor);
        const unicos = [...new Set(vendedores)];
        return unicos.length > 1;
    }, [selectedProducts]);
    const tipoDestino = useWatch('tipo_destino', form);
    const destinoSucursalId = useWatch('destino_sucursal_id', form);
    const lugarEntregaInput = useWatch('lugar_entrega_input', form);
    const ubicacionLinkInput = useWatch('ubicacion_link', form);
    const effectiveDestinationBranchId = tipoDestino === 'esta_sucursal' ? branchIdFromProps : destinoSucursalId;
    const destinoSucursalSeleccionada = useMemo(
        () => sucursals.find((s: any) => String(s._id) === String(effectiveDestinationBranchId)),
        [sucursals, effectiveDestinationBranchId]
    );
    const origenEsIgualADestino = useMemo(() => {
        if (tipoDestino === 'esta_sucursal') return true;
        if (tipoDestino !== 'sucursal') return false;
        return String(effectiveDestinationBranchId || '') === String(branchIdFromProps || '');
    }, [tipoDestino, effectiveDestinationBranchId, branchIdFromProps]);
    const requiereConfigDelivery = useMemo(() => {
        if (tipoDestino === 'sucursal') {
            return !origenEsIgualADestino;
        }
        return Boolean(tipoDestino === 'otro_lugar' && (lugarEntregaInput || '').trim());
    }, [tipoDestino, origenEsIgualADestino, lugarEntregaInput]);
    const mapsPreviewUrl = useMemo(() => {
        const link = String(ubicacionLinkInput || '').trim();
        if (link) return link;
        const query = (lugarEntregaInput || '').trim();
        return query ? buildGoogleMapsSearchUrl(query) : '';
    }, [lugarEntregaInput, ubicacionLinkInput]);

    const handleFinish = async (values: any) => {
        //console.log(" selectedProducts:", selectedProducts);
        if (saldoACobrar < 0) {
            message.error("El saldo a cobrar no puede ser menor a 0.");
            setLoading(false);
            return;
        }
        setLoading(true);
        const tipoPagoMap: Record<number, string> = {
            1: 'Transferencia o QR',
            2: 'Efectivo',
            3: 'Pagado al dueño',
            4: 'Efectivo + QR',
            5: 'Correctivo'
        };
        try {
            const fechaSeleccionada = values.fecha_pedido?.format("YYYY-MM-DD") || moment().tz("America/La_Paz").format("YYYY-MM-DD");
            const horaSeleccionada = values.hora_entrega_acordada?.format("HH:mm:ss") || "00:00:00";
            const effectivePaidStatus = values.esta_pagado;
            const effectivePaymentType =
                values.estado_pedido === "Entregado" && values.esta_pagado === "si" && values.tipo_de_pago !== "5"
                    ? "3"
                    : values.tipo_de_pago;
            const effectiveAdvance = ["adelanto", "adelanto_tu_punto"].includes(effectivePaidStatus)
                ? (values.adelanto_cliente || 0)
                : 0;
            const effectiveDestinationType = values.tipo_destino === "otro_lugar" ? "otro_lugar" : "sucursal";
            const destinationBranchId =
                values.tipo_destino === "esta_sucursal" ? branchIdFromProps : values.destino_sucursal_id;
            const destinationBranch = sucursals.find((s: any) => String(s._id) === String(destinationBranchId));
            const lugarEntregaFinal = effectiveDestinationType === "sucursal"
                ? destinationBranch?.nombre || nombreSucursal
                : String(values.lugar_entrega_input || "").trim();
            const ubicacionLinkFinal = String(values.ubicacion_link || "").trim() ||
                (effectiveDestinationType === "otro_lugar" && lugarEntregaFinal
                    ? buildGoogleMapsSearchUrl(lugarEntregaFinal)
                    : "");
            const paymentBranchId = effectiveDestinationType === "sucursal" && destinationBranchId
                ? destinationBranchId
                : branchIdFromProps;

            if (!lugarEntregaFinal) {
                message.error("Debes definir el lugar de entrega.");
                setLoading(false);
                return;
            }

            const fechaPedido = moment.tz("America/La_Paz").toDate();
            const horaEntregaAcordada = moment.tz(`${fechaSeleccionada} ${horaSeleccionada}`, "America/La_Paz").toDate();
            const horaEntregaReal = moment.tz("America/La_Paz").toDate(); // si querés registrar el momento actual

            const isDeliveryToCustomer = effectiveDestinationType === "otro_lugar";
            if (isDeliveryToCustomer && deliveryCutoffConfig.enabled && (deliveryCutoffConfig.registrationTime || deliveryCutoffConfig.closingTime)) {
                const now = moment().tz("America/La_Paz");
                const selectedDeliveryDate = moment.tz(fechaSeleccionada, "YYYY-MM-DD", "America/La_Paz");
                const scheduledDelivery = moment.tz(`${fechaSeleccionada} ${horaSeleccionada}`, "YYYY-MM-DD HH:mm:ss", "America/La_Paz");
                const registrationLimit = moment.tz(
                    `${selectedDeliveryDate.format("YYYY-MM-DD")} ${deliveryCutoffConfig.registrationTime || deliveryCutoffConfig.closingTime || "00:00"}`,
                    "YYYY-MM-DD HH:mm",
                    "America/La_Paz"
                );
                const closingLimit = moment.tz(
                    `${selectedDeliveryDate.format("YYYY-MM-DD")} ${deliveryCutoffConfig.closingTime || deliveryCutoffConfig.registrationTime || "00:00"}`,
                    "YYYY-MM-DD HH:mm",
                    "America/La_Paz"
                );
                const selectedDateIsToday = selectedDeliveryDate.format("YYYY-MM-DD") === now.format("YYYY-MM-DD");

                if (selectedDateIsToday && now.isAfter(registrationLimit)) {
                    message.error(`La sucursal ${nombreSucursal || "esta sucursal"} ya cerró el registro para hoy. Solo puedes programar entregas para fechas futuras.`);
                    setLoading(false);
                    return;
                }

                if (scheduledDelivery.isValid() && scheduledDelivery.isAfter(closingLimit)) {
                    message.error(`La entrega programada no puede superar la hora de cierre operativo (${closingLimit.format("HH:mm")}) en ${nombreSucursal || "esta sucursal"}.`);
                    setLoading(false);
                    return;
                }
            }

            const selectedCountryCode = String(form.getFieldValue("celular_cliente") || codigoCelular || COUNTRY_CODES[0]?.code || "");

            const response = await registerShippingAPI({
                ...values,
                tipo_destino: effectiveDestinationType,
                lugar_entrega: lugarEntregaFinal,
                ubicacion_link: ubicacionLinkFinal,
                esta_pagado: effectivePaidStatus,
                adelanto_cliente: effectiveAdvance,
                adelanto_tu_punto_efectivo: values.adelanto_tu_punto_efectivo || 0,
                adelanto_tu_punto_qr: values.adelanto_tu_punto_qr || 0,
                telefono_cliente: selectedCountryCode ? `${selectedCountryCode}${values.telefono_cliente}` : "",
                fecha_pedido: fechaPedido,
                hora_entrega_acordada: horaEntregaAcordada,
                hora_entrega_real: horaEntregaReal,
                tipo_de_pago: tipoPagoMap[parseInt(effectivePaymentType)],
                pagado_al_vendedor: effectivePaymentType === "3",
                sucursal: paymentBranchId,
                lugar_origen: branchIdFromProps,
                hora_entrega_rango_final: isRangeHour
                    ? moment.tz(`${fechaSeleccionada} ${values.hora_entrega_rango_final?.format?.("HH:mm:ss") || horaSeleccionada}`, "America/La_Paz").toDate()
                    : undefined,
            });

            if (!response.success) {
                message.error("Error al registrar el pedido");
                setLoading(false);
                return;
            }

            const ventas = selectedProducts.map((p: any) => {
                const vendedor = p.id_vendedor || p.vendedor;
                const sellerData = sellers?.find((s: any) => s._id === vendedor);
                const branchCommission = getSellerBranchCommission(sellerData, paymentBranchId);
                const utilidad = parseFloat(p.utilidad);
                const utilidadCalculada = applySellerCommissionCap(
                    vendedor,
                    parseFloat((((p.precio_unitario * p.cantidad * branchCommission.percent) / 100) + branchCommission.fixed).toFixed(2))
                );

                return {
                    id_producto: p.key.split("-")[0],
                    producto: p.key.split("-")[0],
                    id_vendedor: vendedor,
                    vendedor,
                    id_pedido: response.newShipping._id,
                    sucursal: suc || localStorage.getItem("sucursalId"),
                    cantidad: p.cantidad,
                    precio_unitario: p.precio_unitario,
                    precio_original: Number(p.precio_original ?? p.precio_unitario ?? 0),
                    utilidad: applySellerCommissionCap(
                        vendedor,
                        isNaN(utilidad) || utilidad === 1 ? utilidadCalculada : utilidad
                    ),
                    deposito_realizado: false,
                    pricingPromotion: p.pricingPromotion ?? null,
                    promoAccepted: Boolean(p.promoAccepted),
                    promoLabel: p.pricingPromotion?.label || p.pricingPromotion?.title || null,
                    promoQuestion: p.pricingPromotion?.conditionalQuestion || null,
                    variantes: p.variantes,
                    variantKey: p.variantKey,
                    nombre_variante: `${p.producto}`,
                    stockActual: p.stockActual,
                    quien_paga_delivery: normalizeDeliveryPayer(form.getFieldValue("quien_paga_delivery"))

                };
            });

            if (ventas.length > 0) {
                //await handleDebt(ventas, response.newShipping.adelanto_cliente);
                await handleSales(response.newShipping, ventas);
            } else {
                throw new Error("La entrega requiere al menos un producto");
            }

            clearSelectedProducts();
            form.resetFields();
            setTipoPago(null);
            setQrInput(0);
            setEfectivoInput(0);
            onSuccess();
        } catch (error) {
            console.error("Error en handleFinish:", error);
            message.error(error instanceof Error ? error.message : "Error al procesar la entrega");
        }

        setLoading(false);
    };

    const handleIncrement = (setter: React.Dispatch<React.SetStateAction<number>>, value: number) => {
        setter(prev => parseFloat((prev + value).toFixed(2)));
    };

    const handleDecrement = (setter: React.Dispatch<React.SetStateAction<number>>, value: number) => {
        setter(prev => parseFloat((prev - value).toFixed(2)));
    };
    useEffect(() => {
        const monto = saldoACobrar || 0;
        const suma = (qrInput || 0) + (efectivoInput || 0);
        if (tipoPago === '4') {
            setShowWarning(suma !== monto);
        } else {
            setShowWarning(false);
        }
    }, [qrInput, efectivoInput, tipoPago, totalAmount]);
    useEffect(() => {
        const estado = form.getFieldValue('estado_pedido');
        const pago = form.getFieldValue('tipo_de_pago');
        if (estado !== undefined) {
            setEstadoPedido(estado?.toString());
        }
        if (pago !== undefined) {
            setTipoPago(pago?.toString());
        }
    }, [form, form.getFieldValue('estado_pedido'), form.getFieldValue('tipo_de_pago')]);

    useEffect(() => {
        if (tipoPago === '1') {
            form.setFieldsValue({ subtotal_qr: saldoACobrar });
            setQrInput(saldoACobrar);
            setEfectivoInput(0);
        } else if (tipoPago === '2' || tipoPago === '3') {
            form.setFieldsValue({ subtotal_efectivo: saldoACobrar });
            setQrInput(0);
            setEfectivoInput(saldoACobrar);
        } else if (tipoPago === '4') {
            const mitad = parseFloat((saldoACobrar / 2).toFixed(2));
            form.setFieldsValue({
                subtotal_qr: mitad,
                subtotal_efectivo: saldoACobrar - mitad
            });
            setQrInput(mitad);
            setEfectivoInput(saldoACobrar - mitad);
        } else if (tipoPago === '5') {
            form.setFieldsValue({ subtotal_qr: 0, subtotal_efectivo: 0, subtotal_correctivo: saldoACobrar });
            setQrInput(0);
            setEfectivoInput(0);
        }
    }, [tipoPago, saldoACobrar, form]);

    return (
        <Modal title="Realizar Entrega" open={visible} onCancel={onCancel} footer={null} width={800}>
            <div data-tour-id="sales-delivery-modal">
            <Form
                form={form}
                name="shippingForm"
                onFinish={handleFinish}
                layout="vertical"
                initialValues={{
                    celular_cliente: COUNTRY_CODES[0]?.code,
                    tipo_destino: "esta_sucursal",
                    estado_pedido: "En Espera"
                }}
            >
                {/* El destino se define antes de solicitar los datos del cliente. */}
                <Card title="Destino de la Entrega" bordered={false} data-tour-id="delivery-form-destination">
                    <Row gutter={16}>
                        <Col span={24}>
                            <Form.Item name="tipo_destino" label="Destino de la entrega" rules={[{ required: true }]}>
                                <Radio.Group
                                    disabled={isFarmer}
                                    onChange={(e) => {
                                        const nextType = e.target.value;
                                        if (nextType === "otro_lugar") {
                                            form.setFieldsValue({
                                                destino_sucursal_id: undefined,
                                                fecha_pedido: undefined,
                                                hora_entrega_acordada: undefined,
                                                hora_entrega_rango_final: undefined,
                                            });
                                            setIsRangeHour(false);
                                        } else if (nextType === "esta_sucursal") {
                                            const now = dayjs().tz("America/La_Paz");
                                            form.setFieldsValue({
                                                destino_sucursal_id: branchIdFromProps,
                                                lugar_entrega_input: undefined,
                                                ubicacion_link: undefined,
                                                fecha_pedido: now,
                                                hora_entrega_acordada: now,
                                                hora_entrega_rango_final: undefined,
                                            });
                                            setIsRangeHour(false);
                                        }
                                    }}
                                >
                                    <Radio.Button value="esta_sucursal">Esta sucursal</Radio.Button>
                                    <Radio.Button value="otro_lugar">Otro lugar</Radio.Button>
                                    <Radio.Button value="sucursal" disabled style={{ color: "rgba(0,0,0,0.25)", background: "#f5f5f5", borderColor: "#d9d9d9" }}>
                                        Otra sucursal
                                    </Radio.Button>
                                </Radio.Group>
                            </Form.Item>
                        </Col>
                    </Row>
                    {tipoDestino === "otro_lugar" ? (
                        <>
                            <Form.Item name="lugar_entrega_input" label="Dirección o referencia de entrega" rules={[{ required: true, message: "Escribe la dirección o referencia" }]}>
                                <Input placeholder="Ej. Av. Busch #123, frente a la plaza" />
                            </Form.Item>
                            <Row gutter={16}>
                                <Col span={18}>
                                    <Form.Item name="ubicacion_link" label="Link de ubicación">
                                        <Input placeholder="Pega aquí el link de Google Maps o Waze" />
                                    </Form.Item>
                                </Col>
                                <Col span={6}>
                                    <Button style={{ marginTop: 30, width: "100%" }} onClick={() => {
                                        if (!mapsPreviewUrl) { message.warning("Escribe primero la dirección para abrir Maps."); return; }
                                        window.open(mapsPreviewUrl, "_blank", "noopener,noreferrer");
                                    }}>
                                        Abrir Maps
                                    </Button>
                                </Col>
                            </Row>
                        </>
                    ) : (
                        <div style={{ marginBottom: 8, color: "#6b7280", fontSize: 12 }}>
                            El pedido quedará asignado a <strong>{nombreSucursal || "esta sucursal"}</strong> y el stock se descontará de esta sucursal.
                        </div>
                    )}
                </Card>

                {/* INFORMACIÓN DEL CLIENTE */}
                <Card title="Información del Cliente" bordered={false} data-tour-id="delivery-form-client">
                    <Row gutter={16}>
                        <Col span={18}>
                            <Form.Item name="cliente" label="Nombre Cliente" rules={[{ required: true, message: "Escribe el nombre del cliente" }]}>
                                <Input prefix={<UserOutlined />} />
                            </Form.Item>
                        </Col>
                    </Row>
                    <Row gutter={16}>
                        <Col span={6}>
                            <Form.Item name="celular_cliente" label="Celular">
                                <Select
                                    placeholder="Código celular"
                                    allowClear
                                    onChange={(value) => setCodigoCelular(value || null)}
                                >
                                    {COUNTRY_CODES.map((codigo) => (
                                        <Select.Option key={codigo.code} value={codigo.code} >
                                            <ReactCountryFlag
                                                countryCode={codigo.flag}
                                                svg
                                                style={{
                                                    width: '20px',
                                                    height: '20px',
                                                    marginRight: '8px',
                                                }}
                                                aria-label={codigo.name}
                                            />
                                            {codigo.name}
                                        </Select.Option>
                                    ))}
                                </Select>
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item
                                name="telefono_cliente"
                                label
                                rules={tipoDestino === "otro_lugar" ? [{ required: true, message: "Escribe el celular del cliente" }] : []}
                            >
                                <Input
                                    prefix={<PhoneOutlined />}
                                    onKeyDown={(e) => {
                                        if (!/[0-9]/.test(e.key) && !['Backspace', 'Tab', 'ArrowLeft', 'ArrowRight', 'Delete', 'Enter'].includes(e.key)) {
                                            e.preventDefault();
                                        }
                                    }}
                                />
                            </Form.Item>
                        </Col>
                    </Row>
                </Card>

                {/* DATOS DEL PEDIDO */}
                <Card title="Datos del Pedido" bordered={false} style={{ marginTop: 16 }} data-tour-id="delivery-form-order">
                    {tipoDestino === "otro_lugar" && <>
                    <Row gutter={16}>
                        <Col span={12}>
                            <Form.Item
                                name='fecha_pedido'
                                label='Fecha de la Entrega'
                                rules={tipoDestino === "otro_lugar" ? [{ required: true, message: "Selecciona la fecha de entrega" }] : []}
                            >
                                <DatePicker style={{ width: '100%' }} />
                            </Form.Item>
                            {deliveryCutoffConfig.enabled && (deliveryCutoffConfig.registrationTime || deliveryCutoffConfig.closingTime) && (
                                <div style={{ marginTop: -8, marginBottom: 12, color: "#7c3aed", fontSize: 12 }}>
                                    {deliveryCutoffConfig.dayLabel}: registro hasta {deliveryCutoffConfig.registrationTime || deliveryCutoffConfig.closingTime} y cierre operativo hasta {deliveryCutoffConfig.closingTime || deliveryCutoffConfig.registrationTime}.
                                </div>
                            )}
                        </Col>
                    </Row>
                    <Row gutter={16}>
                        <div style={{ margin:8 }}>
                            <span style={{ marginRight:8 }}>
                                - ¿Acordar entrega en un rango de horas?
                            </span>
                            <Switch
                                checked={isRangeHour}
                                onChange={(checked) => { setIsRangeHour(checked); }}
                                unCheckedChildren="Hora específica"
                                checkedChildren="Rango de horas"
                            />
                        </div>
                        <Col span={12}>
                            <Form.Item 
                                name="hora_entrega_acordada" 
                                label={isRangeHour? "Inicio del Rango Horario":"Hora de Entrega"}
                                rules={tipoDestino === "otro_lugar" ? [{ required: true, message: "Selecciona la hora de entrega" }] : []}
                            >
                                <TimePicker format='HH:mm' style={{ width: '100%' }} />
                            </Form.Item>
                        </Col>
                        {isRangeHour && (
                            <Col span={12}>
                                <Form.Item name="hora_entrega_rango_final" label="Fin del Rango Horario">
                                    <TimePicker format='HH:mm' style={{ width: '100%' }} />
                                </Form.Item>
                            </Col>
                        )}
                    </Row>
                    </>}
                    {false && (<>
                    <Row gutter={16} data-tour-id="legacy-delivery-form-destination">
                        <Col span={24}>
                            <Form.Item
                                name="tipo_destino"
                                label="Destino de la entrega"
                                initialValue="esta_sucursal"
                                rules={[{ required: true }]}
                            >
                                <Radio.Group
                                    onChange={(e) => {
                                        const nextType = e.target.value;
                                        if (nextType === "otro_lugar") {
                                            form.setFieldsValue({
                                                destino_sucursal_id: undefined
                                            });
                                        } else if (nextType === "esta_sucursal") {
                                            form.setFieldsValue({
                                                destino_sucursal_id: branchIdFromProps,
                                                lugar_entrega_input: undefined,
                                                ubicacion_link: undefined
                                            });
                                        } else if (nextType !== "sucursal") {
                                            form.setFieldsValue({
                                                destino_sucursal_id: undefined,
                                                lugar_entrega_input: undefined,
                                                ubicacion_link: undefined
                                            });
                                        }
                                    }}
                                >
                                    <Radio.Button value="esta_sucursal">Esta sucursal</Radio.Button>
                                    <Radio.Button value="otro_lugar">Otro lugar</Radio.Button>
                                    <Radio.Button
                                        value="sucursal"
                                        disabled
                                        style={{
                                            color: "rgba(0,0,0,0.25)",
                                            background: "#f5f5f5",
                                            borderColor: "#d9d9d9",
                                        }}
                                    >
                                        Otra sucursal
                                    </Radio.Button>
                                </Radio.Group>
                            </Form.Item>
                        </Col>
                    </Row>
                    {tipoDestino === "sucursal" ? (
                        <Row gutter={16}>
                            <Col span={24}>
                                <Form.Item
                                    name="destino_sucursal_id"
                                    label="Sucursal destino"
                                    rules={[{ required: true, message: "Selecciona la sucursal destino" }]}
                                >
                                    <Select
                                        placeholder="Seleccione la sucursal destino"
                                        allowClear
                                        style={{ width: '100%' }}
                                        options={sucursals
                                            .filter((s: any) => String(s._id) !== String(branchIdFromProps))
                                            .map((s: any) => ({
                                                value: s._id,
                                                label: s.nombre,
                                            }))}
                                    />
                                </Form.Item>
                            </Col>
                        </Row>
                    ) : tipoDestino === "otro_lugar" ? (
                        <>
                            <Row gutter={16}>
                                <Col span={24}>
                                    <Form.Item
                                        name="lugar_entrega_input"
                                        label="Dirección o referencia de entrega"
                                        rules={[{ required: true, message: "Escribe la dirección o referencia" }]}
                                    >
                                        <Input placeholder="Ej. Av. Busch #123, frente a la plaza" />
                                    </Form.Item>
                                </Col>
                            </Row>
                            <Row gutter={16}>
                                <Col span={18}>
                                    <Form.Item name="ubicacion_link" label="Link de ubicación">
                                        <Input placeholder="Pega aquí el link de Google Maps o Waze" />
                                    </Form.Item>
                                </Col>
                                <Col span={6}>
                                    <Button
                                        style={{ marginTop: 30, width: "100%" }}
                                        onClick={() => {
                                            if (!mapsPreviewUrl) {
                                                message.warning("Escribe primero la dirección para abrir Maps.");
                                                return;
                                            }
                                            window.open(mapsPreviewUrl, "_blank", "noopener,noreferrer");
                                        }}
                                    >
                                        Abrir Maps
                                    </Button>
                                </Col>
                            </Row>
                            {mapsPreviewUrl && (
                                <Row gutter={16}>
                                    <Col span={24}>
                                        <div style={{ marginBottom: 8, color: "#6b7280", fontSize: 12 }}>
                                            Puedes abrir Google Maps con la dirección escrita y luego pegar el link exacto si lo prefieres.
                                        </div>
                                    </Col>
                                </Row>
                            )}
                        </>
                    ) : (
                        <Row gutter={16}>
                            <Col span={24}>
                                <div style={{ marginBottom: 8, color: "#6b7280", fontSize: 12 }}>
                                    El pedido quedará asignado a <strong>{nombreSucursal || "esta sucursal"}</strong>.
                                </div>
                            </Col>
                        </Row>
                    )}
                    {(tipoDestino === "sucursal" || tipoDestino === "esta_sucursal") && destinoSucursalSeleccionada && (
                        <Row gutter={16}>
                            <Col span={24}>
                                <div style={{ marginBottom: 8, color: "#6b7280", fontSize: 12 }}>
                                    El stock se descontará de <strong>{nombreSucursal || "la sucursal origen"}</strong> y el cobro quedará en <strong>{destinoSucursalSeleccionada.nombre}</strong>.
                                </div>
                            </Col>
                        </Row>
                    )}
                    </>)}
                    <Row gutter={16}>
                        <Col span={24}>
                            <Form.Item name="observaciones" label="Observaciones">
                                <Input prefix={<CommentOutlined />} />
                            </Form.Item>
                        </Col>
                    </Row>
                </Card>

                {/* DETALLES DEL PAGO */}
                <Card
                    data-tour-id="delivery-form-payment"
                    title={
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span>Detalles del Pago</span>
                            <span style={{ fontWeight: 'bold' }}>Monto total: Bs. {totalAmount.toFixed(2)}</span>
                        </div>
                    }
                    bordered={false}
                    style={{ marginTop: 16 }}
                >
                    {/* ¿Está ya pagado? */}
                    <Row gutter={16}>
                        <Col span={24}>
                            <Form.Item name="esta_pagado" label="¿Está ya pagado?" rules={[{ required: true }]}>
                                <Radio.Group
                                    onChange={(e) => {
                                        const value = e.target.value;
                                        setEstaPagado(value);
                                        setAdelantoVisible(value === 'adelanto' || value === 'adelanto_tu_punto');

                                        if (value !== 'adelanto' && value !== 'adelanto_tu_punto') {
                                            setAdelantoClienteInput(0);
                                            form.setFieldValue("adelanto_cliente", 0);
                                        }

                                        if (value === 'si') {
                                            setTipoPago("3");
                                            form.setFieldValue("tipo_de_pago", "3");
                                        }
                                    }}
                                >
                                    <Radio.Button value="si">Sí</Radio.Button>
                                    <Radio.Button value="no">No</Radio.Button>
                                    <Radio.Button value="adelanto" disabled={hayMultiplesVendedores}>Pago Adelanto</Radio.Button>
                                    {!isSeller && (
                                      <Radio.Button value="adelanto_tu_punto">Adelanto a Tu Punto</Radio.Button>
                                    )}
                                </Radio.Group>
                            </Form.Item>
                        </Col>
                    </Row>

                    {adelantoVisible && (
                        <Row gutter={16}>
                            <Col span={24}>
                                <Form.Item name="adelanto_cliente" label="Monto del adelanto" rules={[{ required: true }]}>
                                    <InputNumber
                                        prefix="Bs."
                                        min={0}
                                        value={adelantoClienteInput}
                                        onChange={value => setAdelantoClienteInput(value ?? 0)}
                                        style={{ width: '100%' }}
                                    />
                                </Form.Item>
                            </Col>
                            {estaPagado === "adelanto_tu_punto" && (
                              <Col span={24}>
                                <Form.Item label="Método del adelanto a Tu Punto" required>
                                  <Radio.Group value={advanceMethod} onChange={(event) => setAdvanceMethod(event.target.value)}>
                                    <Radio.Button value="efectivo">Efectivo</Radio.Button>
                                    <Radio.Button value="qr">QR</Radio.Button>
                                    <Radio.Button value="mixto">Efectivo + QR</Radio.Button>
                                  </Radio.Group>
                                </Form.Item>
                                <Form.Item name="adelanto_tu_punto_efectivo" hidden><InputNumber /></Form.Item>
                                <Form.Item name="adelanto_tu_punto_qr" hidden><InputNumber /></Form.Item>
                              </Col>
                            )}
                        </Row>
                    )}

                    {/* Estado del Pedido */}
                    <Row gutter={16}>
                        <Col span={24}>
                            <Form.Item name="estado_pedido" label="Estado del Pedido" rules={[{ required: true }]}>
                                <Radio.Group onChange={(e) => setEstadoPedido(e.target.value.toString())} value={estadoPedido || "En Espera"}>
                                    <Radio.Button value="En Espera">En espera</Radio.Button>
                                    {isAdmin && <Radio.Button value="Entregado">Entregado</Radio.Button>}
                                </Radio.Group>
                            </Form.Item>
                        </Col>
                    </Row>

                    {/* ¿Quién paga el delivery? */}
                    {requiereConfigDelivery && (
                        <>
                            <Row gutter={16}>
                                <Col span={24}>
                                    <Form.Item
                                        name="quien_paga_delivery"
                                        label="¿Quién paga el delivery?"
                                        rules={[{ required: true, message: "Selecciona quién paga el delivery" }]}
                                    >
                                        <Radio.Group
                                            onChange={(e) => {
                                                const value = normalizeDeliveryPayer(e.target.value);
                                                setQuienPaga(value);
                                                form.setFieldValue("quien_paga_delivery", value);

                                                // Recalcular saldo al cambiar a comprador si ya había monto ingresado
                                                if (value === "comprador") {
                                                    setMontoCobradoDelivery(prev => prev); // forzar re-render de saldo
                                                }
                                            }}
                                        >
                                            <Radio.Button value="comprador" disabled={hayMultiplesVendedores}>COMPRADOR</Radio.Button>
                                            <Radio.Button value="vendedor">VENDEDOR</Radio.Button>
                                        </Radio.Group>
                                    </Form.Item>
                                </Col>
                            </Row>

                            <Row gutter={16}>
                                {!hideDeliveryCosts && (
                                    <Col span={12}>
                                        <Form.Item
                                            name="costo_delivery"
                                            label="Costo de realizar el Delivery"
                                            rules={[{ required: true }]}
                                        >
                                            <InputNumber
                                                prefix="Bs."
                                                value={costoRealizarDelivery}
                                                onChange={val => setCostoRealizarDelivery(val ?? 0)}
                                                style={{ width: '100%' }}
                                            />
                                        </Form.Item>
                                    </Col>
                                )}
                                {["comprador", "vendedor"].includes(quienPaga || "") && (
                                    <Col span={12}>
                                        <Form.Item
                                            name="cargo_delivery"
                                            label="Monto cobrado por el Delivery"
                                            rules={
                                                (!isAdmin && (quienPaga === 'vendedor' ||quienPaga === 'comprador') )
                                                    ? [] // No requerido si es vendedor (no admin)
                                                    : [{ required: true, message: "Este campo es obligatorio" }]
                                            }
                                        >
                                            <InputNumber
                                                prefix="Bs."
                                                value={montoCobradoDelivery}
                                                onChange={val => setMontoCobradoDelivery(val ?? 0)}
                                                style={{ width: '100%' }}
                                                disabled={!isAdmin}
                                            />
                                        </Form.Item>
                                    </Col>
                                )}
                            </Row>
                        </>
                    )}

                    {/* Saldo a cobrar */}
                    <Row gutter={16}>
                        <Col span={24}>
                            <Form.Item label="Saldo a Cobrar">
                                <Input
                                    prefix="Bs."
                                    readOnly
                                    value={saldoACobrar.toFixed(2)}
                                    style={{ width: '100%', backgroundColor: '#fffbe6', fontWeight: 'bold' }}
                                />
                            </Form.Item>
                        </Col>
                    </Row>

                    {/* Tipo de pago */}
                    {estadoPedido === "Entregado" && (
                        <>
                            <Row gutter={16}>
                                <Col span={24}>
                                    <Form.Item name="tipo_de_pago" label="Tipo de pago" rules={[{ required: true }]}>
                                        <Radio.Group
                                            onChange={(e) => setTipoPago(e.target.value.toString())}
                                            value={tipoPago}
                                            disabled={estaPagado === "si"}
                                        >

                                        <Radio.Button value="1">Transferencia o QR</Radio.Button>
                                            <Radio.Button value="2">Efectivo</Radio.Button>
                                            <Radio.Button value="3">Pagado al dueño</Radio.Button>
                                            <Radio.Button value="4">Efectivo + QR</Radio.Button>
                                            <Radio.Button value="5">Correctivo</Radio.Button>
                                        </Radio.Group>
                                    </Form.Item>
                                </Col>
                            </Row>

                            {/* Subtotales */}
                            {["1", "2"].includes(tipoPago || "") && (
                                <Row gutter={16}>
                                    <Col span={24}>
                                        <Form.Item label={tipoPago === "1" ? "Subtotal QR" : "Subtotal Efectivo"}>
                                            <InputNumber
                                                prefix="Bs."
                                                value={saldoACobrar}
                                                readOnly
                                                style={{ width: '100%', backgroundColor: '#fffbe6', fontWeight: 'bold' }}
                                            />
                                        </Form.Item>
                                    </Col>
                                </Row>
                            )}

                            {tipoPago === "4" && (
                                <Row gutter={16}>
                                    <Col span={12}>
                                        <Form.Item label="Subtotal QR" name="subtotal_qr">
                                            <InputNumber
                                                prefix="Bs."
                                                value={qrInput}
                                                min={0.01}
                                                max={saldoACobrar}
                                                onChange={(val) => {
                                                    const qr = val ?? 0;
                                                    const efectivo = parseFloat((saldoACobrar - qr).toFixed(2));
                                                    setQrInput(qr);
                                                    setEfectivoInput(efectivo);
                                                    form.setFieldsValue({ subtotal_efectivo: efectivo });
                                                }}
                                                style={{ width: '100%' }}
                                            />
                                        </Form.Item>
                                    </Col>
                                    <Col span={12}>
                                        <Form.Item label="Subtotal Efectivo" name="subtotal_efectivo">
                                            <InputNumber
                                                prefix="Bs."
                                                value={efectivoInput}
                                                readOnly
                                                style={{ width: '100%', backgroundColor: '#fffbe6', fontWeight: 'bold' }}
                                            />
                                        </Form.Item>
                                    </Col>
                                    {showWarning && (
                                        <Col span={24}>
                                            <div style={{ color: 'red', fontWeight: 'bold' }}>
                                                La suma de QR + Efectivo debe ser igual al saldo a cobrar.
                                            </div>
                                        </Col>
                                    )}
                                </Row>
                            )}
                        </>
                    )}
                </Card>

                <Form.Item style={{ marginTop: 16 }}>
                    <Button type="primary" htmlType="submit" loading={loading} data-tour-id="delivery-form-submit">
                        Guardar
                    </Button>
                </Form.Item>
            </Form>
            </div>
        </Modal>
    );

}

export default ShippingFormModal;

