import { useEffect, useState } from "react";
import { Alert, Checkbox, Form, InputNumber, Space, Typography } from "antd";
import { getSellerToolsConfig } from "../../../api/sellerTools";

const tools = [
  { key: "dashboard", field: "can_access_seller_dashboard", label: "Mi Dashboard" },
  { key: "inventory", field: "can_access_personal_inventory", label: "Mi inventario" },
  { key: "alerts", field: "can_access_stock_alerts", label: "Alertas de stock" },
];

export default function SellerToolFields({ creating = false, offerVersion }: { creating?: boolean; offerVersion?: number | null }) {
  const [defaults, setDefaults] = useState<Record<string, number> | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => { getSellerToolsConfig().then(result => { setDefaults(result?.config?.prices || {}); setVersion(Number(result?.config?.version || 0)); }).catch(() => {}); }, []);
  return <Space direction="vertical" size={8} style={{ width: "100%" }}>
    {!creating && offerVersion != null && version > 0 && Number(offerVersion) !== version &&
      <Alert type="warning" showIcon message="La elección del vendedor está pendiente; las herramientas permanecerán deshabilitadas hasta que responda." />}
    {tools.map(tool => <Space key={tool.key} wrap align="center">
      <Form.Item name={tool.field} valuePropName="checked" style={{ marginBottom: 0 }}><Checkbox>{tool.label}</Checkbox></Form.Item>
      <Form.Item name={["seller_tools_prices", tool.key]} style={{ marginBottom: 0 }}>
        <InputNumber min={0} precision={2} addonBefore="Bs." placeholder={defaults ? `Predeterminado: ${Number(defaults[tool.key] || 0).toFixed(2)}` : "Predeterminado"} aria-label={`Precio mensual ${tool.label}`} />
      </Form.Item>
    </Space>)}
    <Typography.Text type="secondary">Deja el precio vacío para usar el predeterminado. {creating ? "Las herramientas activadas se cobran en el alta." : "Los cambios se cobran desde la siguiente renovación."}</Typography.Text>
  </Space>;
}
