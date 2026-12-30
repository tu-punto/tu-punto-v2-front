import { useContext, useEffect, useState, useMemo } from 'react';
import { UserContext } from '../../context/userContext';
import { normalizeRole } from '../../utils/role';
import { Modal, Button, message, Table, Form, Tag, InputNumber, Radio, Card, Row, Col, Input } from 'antd';
import { EditOutlined, DeleteOutlined } from "@ant-design/icons";
import EditProductsModal from '../Shipping/EditProductsModal';
import useRawProducts from "../../hooks/useRawProducts.tsx";
import { deleteShippingAPI, updateShippingAPI } from '../../api/shipping';
import { deleteProductsByShippingAPI, updateProductsByShippingAPI } from '../../api/sales';
import { getSellersAPI } from '../../api/seller.ts';
import dayjs from "dayjs";
import { applySellerCommissionCap } from '../../utils/commissionCap';
import PromotionPrice from "../../components/PromotionPrice";

const resolveBranchId = (value: any): string => {
  if (!value) return "";
  if (typeof value === "string") return value;
  return String(value?._id || value?.id_sucursal || value?.$oid || "");
};

const ModalSalesHistory = ({ visible, onClose, shipping, onSave, isAdmin }: any) => {
  const { user }: any = useContext(UserContext);
  const isSeller = normalizeRole(user?.role) === 'seller';
  const [products, setProducts] = useState<any[]>([]);
  const [originalProducts, setOriginalProducts] = useState<any[]>([]);
  const [editProductsModalVisible, setEditProductsModalVisible] = useState(false);
  const { rawProducts: data } = useRawProducts();
  const [internalForm] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [deletedProducts, setDeletedProducts] = useState<string[]>([]);
  const [tipoPago, setTipoPago] = useState<string | null>(null);
  const [qrInput, setQrInput] = useState<number>(0);
  const [efectivoInput, setEfectivoInput] = useState<number>(0);
  const [showWarning, setShowWarning] = useState(false);
  const [estaPagado, setEstaPagado] = useState<string | null>(null);
  const [adelantoVisible, setAdelantoVisible] = useState(false);
  const [adelantoCliente, setAdelantoCliente] = useState<number>(0);
  const [adelantoTuPuntoMetodo, setAdelantoTuPuntoMetodo] = useState<'efectivo' | 'qr' | 'mixto'>('efectivo');
  const [adelantoTuPuntoEfectivo, setAdelantoTuPuntoEfectivo] = useState<number>(0);
  const [adelantoTuPuntoQr, setAdelantoTuPuntoQr] = useState<number>(0);
  const [sellers, setSellers] = useState([]);
  const isSimplePackageOrder = Boolean(shipping?.simple_package_order || shipping?.simple_package_source_id);
  const buyerDebt = Number(shipping?.deuda_comprador ?? 0);
  const originBranchId = resolveBranchId(shipping?.lugar_origen) || resolveBranchId(shipping?.sucursal);

  const normalizarTipoPago = (valor: string): string | null => {
    const mapping: Record<string, string> = {
      'transferencia o qr': '1',
      'efectivo': '2',
      'pagado al dueño': '3',
      'efectivo + qr': '4',
      'correctivo': '5',
      '1': '1',
      '2': '2',
      '3': '3',
      '4': '4',
      '5': '5',
    };

    const clave = valor.trim().toLowerCase();
    return mapping[clave] || null;
  };

  const montoBase = products.reduce(
    (acc, item) => acc + (item.precio_unitario || 0) * (item.cantidad || 0),
    0
  );
  const montoTotal = montoBase + (isSimplePackageOrder ? buyerDebt : 0);

  const saldoACobrar = useMemo(() => {
    if (estaPagado === 'si') return 0;
    return parseFloat((montoTotal - adelantoCliente).toFixed(2));
  }, [montoTotal, adelantoCliente, estaPagado]);

  const pedidoFecha = shipping?.fecha_pedido
    ? dayjs(shipping.fecha_pedido).add(4, "hour").format("DD/MM/YYYY")
    : "";

  const fechaEntrega = shipping?.hora_entrega_acordada
    ? dayjs(shipping.hora_entrega_acordada).add(4, "hour").format("DD/MM/YYYY")
    : "";

  const hoy = dayjs().add(4, "hour").format("DD/MM/YYYY");
  const esHoy = pedidoFecha === hoy;

  const puedeEditar = fechaEntrega === hoy || shipping?.estado_pedido === "En Espera";

  useEffect(() => {
    if (!visible || !shipping) return;

    const ventasNormales = (shipping.venta || []).map((p: any) => ({
      ...p,
      id_venta: p._id ?? null,
      key: p._id || `${p.id_producto}-${Object.values(p.variantes || {}).join("-") || "default"}`,
      producto: p.nombre_variante || p.nombre_producto || p.producto || "Sin nombre",
      precio_original: p.precio_original ?? p.precio_unitario,
      esTemporal: Boolean(p?.esTemporal || p?.producto?.esTemporal),
      fecha_creacion: p?.id_pedido?.fecha_pedido || p.fecha_pedido || shipping?.fecha_pedido,
      fecha_entrega: p?.id_pedido?.hora_entrega_real || p?.id_pedido?.hora_entrega_acordada || p.hora_entrega_real || shipping?.hora_entrega_real,
    }));

    setProducts(ventasNormales);
    setOriginalProducts(JSON.parse(JSON.stringify(ventasNormales)));

    // Inicializar estado de pago
    const pagoEstado = shipping.esta_pagado || (shipping.adelanto_cliente ? "adelanto" : "no");
    setEstaPagado(pagoEstado);
    setAdelantoVisible(pagoEstado === "adelanto" || pagoEstado === "adelanto_tu_punto");
    setAdelantoCliente(shipping.adelanto_cliente || 0);
    const advanceCash = Number(shipping.adelanto_tu_punto_efectivo || 0);
    const advanceQr = Number(shipping.adelanto_tu_punto_qr || 0);
    setAdelantoTuPuntoEfectivo(advanceCash);
    setAdelantoTuPuntoQr(advanceQr);
    setAdelantoTuPuntoMetodo(advanceCash > 0 && advanceQr > 0 ? 'mixto' : advanceQr > 0 ? 'qr' : 'efectivo');

    // Inicializar tipo de pago
    if (shipping?.tipo_de_pago) {
      const tipoPagoId = normalizarTipoPago(shipping.tipo_de_pago);
      setTipoPago(tipoPagoId);
    }
  }, [visible, shipping]);

  useEffect(() => {
    const fetchSellers = async () => {
      try {
        const response = await getSellersAPI();
        const hoy = new Date().setHours(0, 0, 0, 0);

        const vigentes = response.filter((v: any) => {
          if (!v.fecha_vigencia) return true;
          const fecha = new Date(v.fecha_vigencia).getTime();
          return fecha >= hoy;
        });

        setSellers(vigentes);
        console.log("Sellers cargados en ModalSalesHistory:", vigentes);
      } catch (error) {
        console.error("Error al cargar vendedores:", error);
      }
    };
    fetchSellers();
  }, []);

  useEffect(() => {
    const monto = saldoACobrar || 0;
    const suma = (qrInput || 0) + (efectivoInput || 0);
    if (tipoPago === '4') {
      setShowWarning(suma !== monto);
    } else {
      setShowWarning(false);
    }
  }, [qrInput, efectivoInput, tipoPago, saldoACobrar]);

  useEffect(() => {
    if (tipoPago === '1') {
      setQrInput(saldoACobrar);
      setEfectivoInput(0);
    } else if (tipoPago === '2' || tipoPago === '3') {
      setQrInput(0);
      setEfectivoInput(saldoACobrar);
    } else if (tipoPago === '4') {
      const mitad = parseFloat((saldoACobrar / 2).toFixed(2));
      setQrInput(mitad);
      setEfectivoInput(saldoACobrar - mitad);
    } else if (tipoPago === '5') {
      setQrInput(0);
      setEfectivoInput(0);
    }
  }, [tipoPago, saldoACobrar]);
  const enrichedProducts = useMemo(() => {
    const sucursalId = originBranchId || localStorage.getItem("sucursalId");
    if (!data) return [];

    return data.flatMap((p: any) => {
      const sucursal = p.sucursales?.find((s: any) => String(s.id_sucursal) === String(sucursalId));
      if (!sucursal) return [];

      return sucursal.combinaciones.map((combo: any, index: number) => {
        const varianteNombre = Object.values(combo.variantes || {}).join(" / ");
        return {
          ...p,
          key: `${p._id}-${index}`,
          producto: `${p.nombre_producto} - ${varianteNombre}`,
          nombre_variante: `${p.nombre_producto} - ${varianteNombre}`,
          precio: combo.precio,
          precio_original: combo.precio,
          stockActual: combo.stock,
          stockEnReserva: [...(combo.catalog_reservations || []), ...(combo.internal_reservations || [])].reduce(
            (total: number, reservation: any) => total + Number(reservation?.quantity || 0),
            0
          ),
          variantes: combo.variantes,
          sucursalId,
          id_vendedor: p.id_vendedor, // Asegurar que esté disponible
          fecha_creacion: shipping?.fecha_pedido,
          fecha_entrega: shipping?.hora_entrega_real || shipping?.hora_entrega_acordada,
        };
      });
    });
  }, [data, originBranchId]);

  const id_shipping = shipping?._id || '';

  const handleDeleteProduct = (key: any) => {
    const toDelete = products.find((p: any) => p.key === key);
    if (toDelete?.id_venta) {
      setDeletedProducts((prevDels) => [...prevDels, toDelete.id_venta]);
    }
    setProducts((prev: any) => prev.filter((p: any) => p.key !== key));
  };

  const handleValueChange = (key: string, field: string, value: any) => {
    setProducts((prev: any[]) =>
      prev.map((p) => {
        if (p.key !== key) return p;

        const updated = { ...p, [field]: value };

        // Recalcular utilidad cuando cambia cantidad o precio_unitario
        if (field === 'cantidad' || field === 'precio_unitario') {
          // Buscar el vendedor por diferentes campos posibles
          const vendedorId = p.id_vendedor || p.vendedor?._id || p.vendedor;
          const vendedor = sellers.find((v: any) => v._id === vendedorId);

          if (vendedor) {
            const comision = Number(vendedor.comision_porcentual || 0);
            const cantidad = Number(updated.cantidad || 0);
            const precio = Number(updated.precio_unitario || 0);
            const utilidadCalculada = applySellerCommissionCap(
              vendedorId,
              parseFloat(((precio * cantidad * comision) / 100).toFixed(2))
            );
            updated.utilidad = utilidadCalculada;

            console.log("Recalculando utilidad:", {
              vendedor: vendedor.nombre,
              comision,
              cantidad,
              precio,
              utilidadCalculada
            });
          } else {
            console.warn("No se encontró vendedor para:", vendedorId);
            updated.utilidad = 0;
          }
        }

        return updated;
      })
    );
  };

  const handleCancelChanges = () => {
    setProducts(originalProducts);
    setDeletedProducts([]);
    onClose();
  };

  const handleSave = async () => {
    if (estaPagado === 'adelanto_tu_punto') {
      const advance = Number(adelantoCliente || 0);
      const cash = Number(adelantoTuPuntoEfectivo || 0);
      const qr = Number(adelantoTuPuntoQr || 0);
      if (advance <= 0 || Math.abs(cash + qr - advance) > 0.01) {
        message.error('El efectivo y QR del Adelanto a Tu Punto deben sumar exactamente el monto adelantado.');
        return;
      }
    }
    setLoading(true);
    try {
      const updateData = {
        ...shipping,
        tipo_de_pago: tipoPago,
        esta_pagado: estaPagado,
        adelanto_cliente: ['si', 'no'].includes(estaPagado) ? 0 : adelantoCliente,
        adelanto_tu_punto_efectivo: estaPagado === 'adelanto_tu_punto' ? adelantoTuPuntoEfectivo : 0,
        adelanto_tu_punto_qr: estaPagado === 'adelanto_tu_punto' ? adelantoTuPuntoQr : 0,
        subtotal_qr: tipoPago === '1' || tipoPago === '4' ? qrInput : 0,
        subtotal_efectivo: tipoPago === '2' || tipoPago === '4' ? efectivoInput : 0,
        subtotal_correctivo: tipoPago === '5' ? saldoACobrar : 0,
      };

      const res = await updateShippingAPI(updateData, shipping._id);
      if (!res.success) {
        throw new Error('Error al actualizar el pedido');
      }

      const originalMap = new Map();
      originalProducts.forEach((p) => {
        originalMap.set(p.key, p);
      });

      const changedProducts = products.filter((p) => {
        const original = originalMap.get(p.key);
        if (!original) return false;
        return (
          Number(p.cantidad) !== Number(original.cantidad) ||
          Number(p.precio_unitario) !== Number(original.precio_unitario) ||
          Number(p.utilidad) !== Number(original.utilidad)
        );
      });

      if (changedProducts.length > 0) {
        await updateProductsByShippingAPI(
          shipping._id,
          changedProducts.map((p) => ({
            id_venta: p.id_venta,
            cantidad: p.cantidad,
            precio_unitario: p.precio_unitario,
            utilidad: p.utilidad,
            id_producto: p.id_producto,
          }))
        );
      }

      if (deletedProducts.length > 0) {
        await deleteProductsByShippingAPI(shipping._id, deletedProducts);
      }

      message.success('Pedido actualizado con exito');
      onSave();
      onClose();
    } catch (error) {
      console.error('Error al guardar:', error);
      message.error('Ocurrio un error al guardar los cambios');
    } finally {
      setLoading(false);
    }
  };

  const EmptySalesTable = ({ products, monto = 0, isAdmin }: any) => {
    if (products.length === 0) {
      return (
        <div style={{ textAlign: "center", padding: 32 }}>
          <p>No hay productos en esta venta.</p>
          <p>Monto total: <b>Bs {monto.toFixed(2)}</b></p>
        </div>
      );
    }

    const columns = [
      {
        title: "Producto",
        dataIndex: "nombre_variante",
        key: "nombre_variante",
        render: (text: any, record: any) => (
          <div>
            {text}
            {record.esTemporal && <Tag color="orange" style={{ marginLeft: 8 }}>Temporal</Tag>}
          </div>
        )
      },
      {
        title: "Cantidad",
        dataIndex: "cantidad",
        key: "cantidad",
        render: (value: any, record: any) => {
          if (isAdmin) {
            return (
              <InputNumber
                min={1}
                value={value}
                onChange={(newValue) => handleValueChange(record.key, 'cantidad', newValue)}
                style={{ width: '100%' }}
              />
            );
          }
          return value;
        }
      },
      {
        title: "Precio Unitario",
        dataIndex: "precio_unitario",
        key: "precio_unitario",
        render: (value: any, record: any) => {
          if (isAdmin) {
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <PromotionPrice
                  price={record.precio_unitario}
                  basePrice={record.precio_original ?? record.originalPrice ?? record.precio_base}
                  promotion={record.pricingPromotion}
                  quantity={record.cantidad}
                  compact
                />
                <InputNumber
                  prefix="Bs."
                  min={0}
                  value={value}
                  onChange={(newValue) => handleValueChange(record.key, 'precio_unitario', newValue)}
                  style={{ width: '100%' }}
                />
              </div>
            );
          }
          return (
            <PromotionPrice
              price={record.precio_unitario}
              basePrice={record.precio_original ?? record.originalPrice ?? record.precio_base}
              promotion={record.pricingPromotion}
              quantity={record.cantidad}
              compact
            />
          );
        }
      },
      {
        title: "Utilidad",
        dataIndex: "utilidad",
        key: "utilidad",
        render: (value: any) => `Bs ${(value || 0).toFixed(2)}`
      },
      {
        title: "Subtotal",
        key: "subtotal",
        render: (_, record: any) => `Bs ${(record.cantidad * record.precio_unitario).toFixed(2)}`,
      }
    ];

    return (
      <Table
        dataSource={products}
        pagination={false}
        rowKey="key"
        columns={columns}
      />
    );
  };

  return (
    <Modal
      title="Detalles de Venta"
      open={visible}
      onCancel={onClose}
      footer={null}
      width={800}
      closable={false}
    >
      {isAdmin && (
        <div style={{ position: 'absolute', top: 12, right: 12, zIndex: 10 }}>
          <Button
            danger
            shape="circle"
            icon={<DeleteOutlined />}
            disabled={!puedeEditar || !shipping?.hora_entrega_acordada} // Usar puedeEditar
            title={
              !puedeEditar
                ? "Solo se puede eliminar el día de la entrega o si está en espera"
                : "Eliminar entrega"
            }
            onClick={() => {
              Modal.confirm({
                title: "¿Desea eliminar esta entrega?",
                content: "Esta acción no se puede deshacer.",
                okText: "Sí, eliminar",
                okType: "danger",
                cancelText: "Cancelar",
                onOk: async () => {
                  try {

                    const response = await deleteShippingAPI(shipping._id);
                    if (response.success) {
                      message.success("Entrega eliminada correctamente");
                      onSave();
                      onClose();
                    } else {
                      message.error("No se pudo eliminar la entrega");
                    }
                  } catch (err) {
                    message.error("Error al eliminar la entrega");
                    console.error("❌ Error en eliminación:", err);
                  }
                }
              });
            }}
          />
        </div>
      )}
      {isAdmin && puedeEditar && ( // Solo mostrar botón editar si puede editar
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
          <Button
            icon={<EditOutlined />}
            onClick={() => {
              setEditProductsModalVisible(true);
            }}
            type="link"
          >
            Editar Productos
          </Button>
        </div>
      )}

      <EmptySalesTable
        products={products}
        monto={montoTotal}
        onDeleteProduct={isAdmin && puedeEditar ? handleDeleteProduct : undefined}
        handleValueChange={isAdmin && puedeEditar ? handleValueChange : undefined}
        isAdmin={isAdmin && puedeEditar}
      />

      {/* SECCIÓN DE TIPO DE PAGO - Similar a ShippingInfoModal */}
      {isAdmin && puedeEditar && (
        <Card title="Detalles del Pago" bordered={false} style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <span>Monto total:</span>
            <span style={{ fontWeight: 'bold' }}>Bs. {montoTotal.toFixed(2)}</span>
          </div>

          {isSimplePackageOrder && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <span>Deuda del comprador:</span>
              <span style={{ fontWeight: 'bold' }}>Bs. {buyerDebt.toFixed(2)}</span>
            </div>
          )}

          {/* ¿Está ya pagado? */}
          <Row gutter={16}>
            <Col span={24}>
              <div style={{ marginBottom: 16 }}>
                <span style={{ display: 'block', marginBottom: 8 }}>¿Está ya pagado?</span>
                <Radio.Group
                  value={estaPagado}
                  onChange={(e) => {
                    const value = e.target.value;
                    setEstaPagado(value);
                    setAdelantoVisible(value === 'adelanto' || value === 'adelanto_tu_punto');
                    if (value === 'adelanto_tu_punto' && adelantoCliente > 0 && adelantoTuPuntoEfectivo + adelantoTuPuntoQr === 0) {
                      setAdelantoTuPuntoEfectivo(adelantoCliente);
                      setAdelantoTuPuntoQr(0);
                      setAdelantoTuPuntoMetodo('efectivo');
                    }
                    if (value !== 'adelanto' && value !== 'adelanto_tu_punto') {
                      setAdelantoCliente(0);
                    }
                    if (value === 'si') {
                      setTipoPago("3");
                    }
                  }}
                >
                  <Radio.Button value="si">Sí</Radio.Button>
                  <Radio.Button value="no">No</Radio.Button>
                  <Radio.Button value="adelanto">Pago Adelanto</Radio.Button>
                  {!isSeller && <Radio.Button value="adelanto_tu_punto">Adelanto a Tu Punto</Radio.Button>}
                </Radio.Group>
              </div>
            </Col>
          </Row>

          {adelantoVisible && (
            <Row gutter={16}>
              <Col span={24}>
                <div style={{ marginBottom: 16 }}>
                  <span style={{ display: 'block', marginBottom: 8 }}>Monto del adelanto</span>
                  <InputNumber
                    prefix="Bs."
                    min={0}
                    value={adelantoCliente}
                    onChange={(val) => {
                      const next = Number(val || 0);
                      setAdelantoCliente(next);
                      if (estaPagado === 'adelanto_tu_punto') {
                        if (adelantoTuPuntoMetodo === 'efectivo') { setAdelantoTuPuntoEfectivo(next); setAdelantoTuPuntoQr(0); }
                        if (adelantoTuPuntoMetodo === 'qr') { setAdelantoTuPuntoEfectivo(0); setAdelantoTuPuntoQr(next); }
                      }
                    }}
                    style={{ width: '100%' }}
                  />
                </div>
              </Col>
            </Row>
          )}

          {estaPagado === 'adelanto_tu_punto' && (
            <Card size="small" title="Cobro del Adelanto a Tu Punto" style={{ marginBottom: 16, background: '#fafcff' }}>
              <Radio.Group
                value={adelantoTuPuntoMetodo}
                onChange={(e) => {
                  const method = e.target.value as 'efectivo' | 'qr' | 'mixto';
                  setAdelantoTuPuntoMetodo(method);
                  if (method === 'efectivo') { setAdelantoTuPuntoEfectivo(adelantoCliente); setAdelantoTuPuntoQr(0); }
                  if (method === 'qr') { setAdelantoTuPuntoEfectivo(0); setAdelantoTuPuntoQr(adelantoCliente); }
                  if (method === 'mixto') { const half = Number((adelantoCliente / 2).toFixed(2)); setAdelantoTuPuntoEfectivo(adelantoCliente - half); setAdelantoTuPuntoQr(half); }
                }}
              >
                <Radio.Button value="efectivo">Efectivo</Radio.Button>
                <Radio.Button value="qr">QR</Radio.Button>
                <Radio.Button value="mixto">Mixto</Radio.Button>
              </Radio.Group>
              <Row gutter={12} style={{ marginTop: 12 }}>
                <Col span={12}><InputNumber prefix="Bs." min={0} disabled={adelantoTuPuntoMetodo === 'qr'} value={adelantoTuPuntoEfectivo} onChange={(v) => setAdelantoTuPuntoEfectivo(Number(v || 0))} style={{ width: '100%' }} placeholder="Efectivo" /></Col>
                <Col span={12}><InputNumber prefix="Bs." min={0} disabled={adelantoTuPuntoMetodo === 'efectivo'} value={adelantoTuPuntoQr} onChange={(v) => setAdelantoTuPuntoQr(Number(v || 0))} style={{ width: '100%' }} placeholder="QR" /></Col>
              </Row>
            </Card>
          )}

          {/* Saldo a cobrar */}
          <Row gutter={16}>
            <Col span={24}>
              <div style={{ marginBottom: 16 }}>
                <span style={{ display: 'block', marginBottom: 8 }}>Saldo a Cobrar</span>
                <Input
                  prefix="Bs."
                  readOnly
                  value={saldoACobrar.toFixed(2)}
                  style={{ width: '100%', backgroundColor: '#fffbe6', fontWeight: 'bold' }}
                />
              </div>
            </Col>
          </Row>

          {/* Tipo de pago */}
          <Row gutter={16}>
            <Col span={24}>
              <div style={{ marginBottom: 16 }}>
                <span style={{ display: 'block', marginBottom: 8 }}>Tipo de pago</span>
                <Radio.Group
                  value={tipoPago}
                  onChange={(e) => {
                    const value = e.target.value;
                    setTipoPago(value);
                  }}
                  disabled={estaPagado === "si"}
                >
                  <Radio.Button value="1">Transferencia o QR</Radio.Button>
                  <Radio.Button value="2">Efectivo</Radio.Button>
                  <Radio.Button value="3">Pagado al dueño</Radio.Button>
                  <Radio.Button value="4">Efectivo + QR</Radio.Button>
                  <Radio.Button value="5">Correctivo</Radio.Button>
                </Radio.Group>
              </div>
            </Col>
          </Row>

          {["1", "2"].includes(tipoPago || "") && (
            <Row gutter={16}>
              <Col span={24}>
                <div style={{ marginBottom: 16 }}>
                  <span style={{ display: 'block', marginBottom: 8 }}>
                    {tipoPago === "1" ? "Subtotal QR" : "Subtotal Efectivo"}
                  </span>
                  <InputNumber
                    prefix="Bs."
                    value={saldoACobrar}
                    readOnly
                    style={{ width: '100%', backgroundColor: '#fffbe6', fontWeight: 'bold' }}
                  />
                </div>
              </Col>
            </Row>
          )}

          {tipoPago === "4" && (
            <>
              <Row gutter={16}>
                <Col span={12}>
                  <div style={{ marginBottom: 16 }}>
                    <span style={{ display: 'block', marginBottom: 8 }}>Subtotal QR</span>
                    <InputNumber
                      prefix="Bs."
                      min={0.01}
                      max={saldoACobrar - 0.01}
                      value={qrInput}
                      onChange={(val) => {
                        const qr = val ?? 0;
                        const efectivo = parseFloat((saldoACobrar - qr).toFixed(2));
                        setQrInput(qr);
                        setEfectivoInput(efectivo);
                      }}
                      style={{ width: '100%' }}
                    />
                  </div>
                </Col>
                <Col span={12}>
                  <div style={{ marginBottom: 16 }}>
                    <span style={{ display: 'block', marginBottom: 8 }}>Subtotal Efectivo</span>
                    <InputNumber
                      prefix="Bs."
                      value={efectivoInput}
                      readOnly
                      style={{ width: '100%', backgroundColor: '#fffbe6', fontWeight: 'bold' }}
                    />
                  </div>
                </Col>
              </Row>
              {showWarning && (
                <Row gutter={16}>
                  <Col span={24}>
                    <div style={{ color: 'red', fontWeight: 'bold' }}>
                      La suma de QR + Efectivo debe ser igual al saldo a cobrar.
                    </div>
                  </Col>
                </Row>
              )}
            </>
          )}
        </Card>
      )}

      {isAdmin && puedeEditar && (
        <div style={{ marginTop: 24, textAlign: 'right' }}>
          <Button style={{ marginRight: 8 }} onClick={handleCancelChanges}>
            Cancelar
          </Button>
          <Button type="primary" loading={loading} onClick={handleSave}>
            Guardar Cambios
          </Button>
        </div>
      )}

      {puedeEditar && (
        <EditProductsModal
          visible={editProductsModalVisible}
          onCancel={() => setEditProductsModalVisible(false)}
          products={products}
          setProducts={setProducts}
          allProducts={enrichedProducts}
          sellers={sellers}
          isAdmin={isAdmin}
          shippingId={id_shipping}
          sucursalId={originBranchId || localStorage.getItem("sucursalId")}
          allowAddProducts={false}
          onSave={() => {
            setEditProductsModalVisible(false);
            message.success("Cambios guardados");
            onSave();
          }}
        />
      )}
    </Modal>
  );
};

export default ModalSalesHistory;

