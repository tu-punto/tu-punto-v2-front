import { useEffect, useState } from "react";
import { Alert, Button, Modal, Select, Table, Typography, message } from "antd";
import { apiClient } from "../../api/apiClient";
import { getProductsAPI } from "../../api/product";

export default function LinkProductsModal({ open, onClose, onSuccess }: { open: boolean; onClose: () => void; onSuccess: () => void }) {
  const [products, setProducts] = useState<any[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const [primaryId, setPrimaryId] = useState<string>();
  const [preview, setPreview] = useState<any>();
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!open) return;
    setIds([]); setPrimaryId(undefined); setPreview(undefined);
    void getProductsAPI().then((data: any) => setProducts(Array.isArray(data) ? data : []));
  }, [open]);
  const selected = products.filter((p) => ids.includes(String(p._id)));
  const options = products.map((p) => ({ value: String(p._id), label: `${p.nombre_producto} · ${String(p._id)}` }));
  const review = async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.post("/product/merge/preview", { primaryId, productIds: ids });
      setPreview(data.preview);
    } catch (error: any) { message.error(error?.response?.data?.message || "No se pudo revisar la unión"); }
    finally { setLoading(false); }
  };
  const link = async () => {
    setLoading(true);
    try {
      await apiClient.post("/product/merge/link", { primaryId, productIds: ids, revision: preview.revision });
      message.success("Productos vinculados. El catálogo se actualizará en la próxima sincronización.");
      onSuccess(); onClose();
    } catch (error: any) { message.error(error?.response?.data?.message || "No se pudo vincular los productos"); setPreview(undefined); }
    finally { setLoading(false); }
  };
  return <Modal title="Vincular productos" open={open} onCancel={onClose} width={820} footer={null} destroyOnClose>
    <Typography.Paragraph>Selecciona productos del mismo vendedor y elige el principal para la ficha del catálogo. Cada producto conserva su stock.</Typography.Paragraph>
    <Typography.Text strong>Productos</Typography.Text>
    <Select mode="multiple" showSearch optionFilterProp="label" className="w-full" placeholder="Busca por nombre o ID" options={options} value={ids} onChange={(value) => { setIds(value); setPrimaryId(undefined); setPreview(undefined); }} />
    <div className="mt-4"><Typography.Text strong>Producto principal</Typography.Text></div>
    <Select showSearch optionFilterProp="label" className="w-full" placeholder="Elige el producto principal" options={options.filter((o) => ids.includes(o.value))} value={primaryId} onChange={(value) => { setPrimaryId(value); setPreview(undefined); }} />
    <div className="mt-4"><Button disabled={ids.length < 2 || !primaryId} loading={loading} onClick={review}>Revisar productos</Button></div>
    {preview && <div className="mt-4">
      <Alert type="warning" showIcon message={!preview.catalogReservationCheckAvailable ? "No se pudieron comprobar las reservas del catálogo." : preview.hasReservations ? `Hay reservas activas en: ${selected.filter((p) => preview.reservedProductIds?.includes(String(p._id))).map((p) => p.nombre_producto).join(", ")}. Finaliza o cancela los pedidos antes de vincular.` : `Se revisaron ${selected.length} productos. La vinculación todavía no está disponible.`} />
      <Table className="mt-3" size="small" rowKey={(_, i) => String(i)} pagination={{ pageSize: 8 }} dataSource={preview.variants} scroll={{ x: 600 }} columns={[
        { title: "Sucursal", dataIndex: "branchId" },
        { title: "Variante", render: (_: any, row: any) => Object.values(row.attributes || {}).join(" / ") || "Sin variantes" },
        { title: "Productos y stock", render: (_: any, row: any) => row.sources.map((s: any) => `${s.name}: ${s.stock}`).join(" · ") },
      ]} />
      <div className="flex justify-end mt-4"><Button type="primary" loading={loading} disabled onClick={link}>Confirmar vínculo</Button></div>
    </div>}
  </Modal>;
}
