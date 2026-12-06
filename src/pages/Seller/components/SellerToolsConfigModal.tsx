import { useEffect, useState } from "react";
import { Alert, Form, InputNumber, Modal, Switch, message } from "antd";
import { getSellerToolsConfig, saveSellerToolsConfig } from "../../../api/sellerTools";

export default function SellerToolsConfigModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    getSellerToolsConfig().then(result => { form.setFieldsValue(result.config); setLoaded(true); }).catch(() => message.error("No se pudo cargar la configuración"));
  }, [open, form]);
  const save = async () => {
    try {
      const values = await form.validateFields(); setLoading(true);
      await saveSellerToolsConfig(values); message.success("Configuración guardada"); onClose();
    } catch (error: any) { if (!error?.errorFields) message.error(error?.response?.data?.msg || "No se pudo guardar"); }
    finally { setLoading(false); }
  };
  return <Modal title="Herramientas para vendedores" open={open} onCancel={onClose} onOk={save} confirmLoading={loading} okButtonProps={{ disabled: !loaded }} okText="Guardar">
    <Alert type="info" showIcon message="Al activar la oferta, los vendedores elegirán sus herramientas al entrar. Los permisos anteriores quedarán deshabilitados hasta que respondan." style={{ marginBottom: 16 }} />
    <Form form={form} layout="vertical">
      <Form.Item name="enabled" label="Ofrecer herramientas" valuePropName="checked"><Switch /></Form.Item>
      {[["dashboard", "Mi Dashboard"], ["inventory", "Mi inventario"], ["alerts", "Alertas de stock"]].map(([key, name]) =>
        <Form.Item key={key} name={["prices", key]} label={`${name} — precio mensual predeterminado`} rules={[{ required: true, message: "Ingresa el precio" }]}>
          <InputNumber min={0} precision={2} addonBefore="Bs." style={{ width: "100%" }} />
        </Form.Item>)}
    </Form>
  </Modal>;
}
