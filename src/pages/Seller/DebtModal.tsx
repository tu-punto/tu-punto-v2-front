import {
  Modal,
  Form,
  DatePicker,
  InputNumber,
  Button,
  Col,
  Row,
  message,
  Radio,
  Card,
  Switch,
  Alert,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { useEffect, useState } from "react";
import dayjs from "dayjs";

import { getSucursalsAPI } from "../../api/sucursal";
import { getSellerAPI, renewSellerAPI } from "../../api/seller";
import { getSellerToolsConfig } from "../../api/sellerTools";

import BranchFields from "./components/BranchFields";
import { ISucursalPago } from "../../models/sellerModels";

const parseSellerDate = (value: any) => {
  if (typeof value === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(value)) {
    const [day, month, year] = value.split("/").map(Number);
    return dayjs(new Date(year, month - 1, day));
  }
  return dayjs(value);
};

interface Props {
  visible: boolean;
  onCancel: () => void;
  onSuccess: () => void;
  seller: any; // SellerRow
}

export default function DebtModal({
  visible,
  onCancel,
  onSuccess,
  seller,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [sucursalOptions, setSucursalOptions] = useState<any[]>([]);
  const [toolCharges, setToolCharges] = useState<{ name: string; amount: number }[]>([]);
  const [form] = Form.useForm();
  const showBranchCommission = Form.useWatch("comision_diferente_por_sucursal", form);

  useEffect(() => {
    if (!visible) return;

    setToolCharges([]);
    Promise.all([getSellerAPI(String(seller._id || seller.key)), getSellerToolsConfig()]).then(([detail, result]) => {
      const config = result?.config || {};
      const accepted = Number(config.version || 0) === 0 || Number(detail?.seller_tools_offer_version || 0) === Number(config.version || 0);
      const tools = [
        { key: "dashboard", field: "can_access_seller_dashboard", name: "Mi Dashboard" },
        { key: "inventory", field: "can_access_personal_inventory", name: "Mi inventario" },
        { key: "alerts", field: "can_access_stock_alerts", name: "Alertas de stock" },
      ];
      setToolCharges(accepted ? tools.filter(tool => detail?.[tool.field] === true).map(tool => ({
        name: tool.name, amount: Number(detail?.seller_tools_prices?.[tool.key] ?? config?.prices?.[tool.key] ?? 0),
      })) : []);
    }).catch(() => message.warning("No se pudo cargar el detalle de herramientas para la renovación"));

    (async () => {
      const sucursales = await getSucursalsAPI();
      //console.log("👉 Sucursales cargadas desde API:", sucursales);
      setSucursalOptions(sucursales);

      const initSucursales = (seller.pago_sucursales || []).map(
        (p: ISucursalPago) => {
          const id = p.id_sucursal?.$oid || p.id_sucursal;
          const sucursal = sucursales.find((s) => s._id === id);
          return {
            ...p,
            id_sucursal: id,
            sucursalName:
              sucursal?.nombre || p.sucursalName || "Sucursal sin nombre",
            alquiler: p.alquiler,
            almacenamiento: p.alquiler,
            exhibicion: p.exhibicion,
            delivery: 0,
            entrega_simple: p.entrega_simple,
            fecha_ingreso: p.fecha_ingreso ? dayjs(p.fecha_ingreso) : null,
            fecha_salida: p.fecha_salida ? dayjs(p.fecha_salida) : null,
            comentario: p.comentario || "",
          };
        }
      );

      form.setFieldsValue({
        fecha_vigencia: parseSellerDate(seller.fecha_vigencia).add(1, "month"),
        meses_renovacion: 1,
        descuento_porcentaje: 0,
        comision_porcentual: seller.comision_porcentual,
        comision_fija: seller.comision_fija,
        comision_diferente_por_sucursal: seller.comision_diferente_por_sucursal === true,
        isDebt: true,
        sucursales: initSucursales.length ? initSucursales : [{ delivery: 0 }],
      });
    })();
  }, [visible]);

  const addBranch = () => {
    const list = form.getFieldValue("sucursales") || [];
    if (list.length >= sucursalOptions.length) {
      return message.warning("Ya agregaste todas las sucursales");
    }
    form.setFieldsValue({ sucursales: [...list, { delivery: 0 }] });
  };

  const onFinish = async (values: any) => {
    setLoading(true);
    try {
      const montoFinanceFlux = (values.sucursales || []).reduce(
        (tot: number, p: any) =>
          tot +
          Number(p.alquiler || 0) +
          Number(p.exhibicion || 0) +
          Number(p.entrega_simple || 0),
        0
      );

      let nuevaDeuda = Number(seller.deudaInt || 0);
      if (values.isDebt) nuevaDeuda -= montoFinanceFlux;

      const payload = {
        ...values,
        fecha_vigencia: values.fecha_vigencia.toISOString(),
        meses_renovacion: Number(values.meses_renovacion || 1),
        descuento_porcentaje: Number(values.descuento_porcentaje || 0),
        comision_diferente_por_sucursal: values.comision_diferente_por_sucursal === true,
        pago_sucursales: values.sucursales.map((formSucursal: any) => ({
          ...formSucursal,
          alquiler: formSucursal.almacenamiento,
          delivery: 0,
          comision_porcentual: values.comision_diferente_por_sucursal ? Number(formSucursal.comision_porcentual || 0) : 0,
          comision_fija: values.comision_diferente_por_sucursal ? Number(formSucursal.comision_fija || 0) : 0,
          sucursalName: sucursalOptions.find(
            (optionSucursal) => optionSucursal._id === formSucursal.id_sucursal
          )?.nombre,
        })),
        deuda: nuevaDeuda,
        esDeuda: values.isDebt,
      };

      const res = await renewSellerAPI(seller._id, payload);
      if (!res?.success) throw new Error("update fail");

      message.success("Vendedor renovado con éxito");
      onSuccess();
    } catch (err: any) {
      console.error("Error al renovar vendedor:", err);

      const msg =
        err?.response?.data?.msg || err?.message || "Error al renovar vendedor";

      message.error({
        content: (
          <div>
            <strong>No se pueden eliminar estas sucursales:</strong>
            <br />
            <span style={{ color: "#cf1322", fontWeight: 600 }}>
              {msg.split("stock:")[1]?.trim() || msg}
            </span>
          </div>
        ),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title="Renovar vendedor"
      open={visible}
      footer={null}
      onCancel={onCancel}
      width={850}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
        onValuesChange={(changed, allValues) => {
          if ("meses_renovacion" in changed) {
            const baseDate = parseSellerDate(seller.fecha_vigencia);
            form.setFieldValue(
              "fecha_vigencia",
              baseDate.add(Number(allValues.meses_renovacion || 1), "month")
            );
          }
        }}
      >
        {toolCharges.length > 0 && <Alert type="info" showIcon style={{ marginBottom: 16 }}
          message="Herramientas activas por mes"
          description={`${toolCharges.map(item => `${item.name}: Bs. ${item.amount.toFixed(2)}`).join(" · ")}. Se aplica el descuento de esta renovación.`} />}
        <Form.Item name="isDebt" label="¿Es deuda?">
          <Radio.Group>
            <Radio.Button value={true}>SI</Radio.Button>
            <Radio.Button value={false}>NO</Radio.Button>
          </Radio.Group>
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item name="meses_renovacion" label="Meses a renovar" initialValue={1}>
              <InputNumber className="w-full" min={1} precision={0} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="descuento_porcentaje" label="Descuento solo para esta renovación" initialValue={0}>
              <InputNumber className="w-full" min={0} max={100} suffix="%" />
            </Form.Item>
          </Col>
        </Row>

        <Form.Item name="comision_diferente_por_sucursal" valuePropName="checked">
          <Switch checkedChildren="Comisión por sucursal" unCheckedChildren="Comisión general" />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item
              name="fecha_vigencia"
              label="Fecha final del servicio"
              rules={[{ required: true }]}
            >
              <DatePicker className="w-full" format="DD/MM/YYYY" />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Form.Item name="comision_porcentual" label="Comisión %">
              <InputNumber className="w-full" min={0} max={100} suffix="%" />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="comision_fija" label="Comisión fija">
              <InputNumber className="w-full" prefix="Bs." />
            </Form.Item>
          </Col>
        </Row>

        {/* Sucursales dinámicas */}
        <Row justify="space-between" align="middle">
          <Col>
            <h3>Sucursales</h3>
          </Col>
          <Col>
            <Button type="dashed" icon={<PlusOutlined />} onClick={addBranch}>
              Añadir sucursal
            </Button>
          </Col>
        </Row>

        <Form.List name="sucursales">
          {(fields, { remove }) => (
            <>
              {fields.map((field) => (
                <Card key={field.key} style={{ marginTop: 16 }}>
                  <BranchFields
                    field={field}
                    remove={remove}
                    sucursalOptions={sucursalOptions}
                    form={form}
                    showBranchCommission={Boolean(showBranchCommission)}
                  />
                </Card>
              ))}
            </>
          )}
        </Form.List>

        <Form.Item className="mt-6">
          <Button type="primary" htmlType="submit" loading={loading}>
            Guardar
          </Button>
        </Form.Item>
      </Form>
    </Modal>
  );
}
