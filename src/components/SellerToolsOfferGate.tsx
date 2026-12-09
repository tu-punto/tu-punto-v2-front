import { useContext, useEffect, useState } from "react";
import { Checkbox, Modal, Space, Typography, message } from "antd";
import { UserContext } from "../context/userContext";
import { normalizeRole } from "../utils/role";
import { getSellerToolsOffer, respondSellerToolsOffer } from "../api/sellerTools";
import { getUserByCookieAPI } from "../api/user";

const tools = [ { key: "dashboard", name: "Mi Dashboard" }, { key: "inventory", name: "Mi inventario" }, { key: "alerts", name: "Alertas de stock" } ];
export default function SellerToolsOfferGate() {
  const { user, setUser } = useContext(UserContext) || {};
  const [offer, setOffer] = useState<any>(null);
  const [choices, setChoices] = useState<Record<string, boolean>>({ dashboard: false, inventory: false, alerts: false });
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (normalizeRole(user?.role) !== "seller") return;
    getSellerToolsOffer().then(result => setOffer(result?.pending ? result : null)).catch(() => {});
  }, [user?._id, user?.role]);
  const submit = async () => {
    setSaving(true);
    try {
      await respondSellerToolsOffer({ version: offer.version, prices: offer.prices, choices });
      const response = await getUserByCookieAPI();
      if (response?.success) setUser((current: any) => ({ ...current, ...response.data, role: normalizeRole(response.data?.role) }));
      setOffer(null);
      message.success("Preferencias de herramientas guardadas");
    } catch (error: any) {
      message.error(error?.response?.data?.msg || "No se pudo guardar tu elección");
      const result = await getSellerToolsOffer().catch(() => null);
      setOffer(result?.pending ? result : null);
    } finally { setSaving(false); }
  };
  return <Modal title="Herramientas para tu negocio" open={Boolean(offer)} closable={false} maskClosable={false} keyboard={false}
    okText="Guardar elección" cancelButtonProps={{ style: { display: "none" } }} onOk={submit} confirmLoading={saving}>
    <Typography.Paragraph>Elige las herramientas que deseas activar. El cobro comenzará en tu próxima renovación; puedes dejar todas sin seleccionar.</Typography.Paragraph>
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      {tools.map(tool => <Checkbox key={tool.key} checked={choices[tool.key]} onChange={event => setChoices(current => ({ ...current, [tool.key]: event.target.checked }))}>
        {tool.name} — Bs. {Number(offer?.prices?.[tool.key] || 0).toFixed(2)} / mes
      </Checkbox>)}
    </Space>
  </Modal>;
}
