import { useState } from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Empty, Form, Grid, Input, Modal, Popconfirm, Select, Space, Table, Tabs, Tag, Typography, message, theme } from "antd";
import { externalIntegrations as api, integrationErrorMessage, Integration } from "../../api/externalIntegration";
import { SERVER_URL } from "../../config/config";

const dateLabel = (value: string | null) => value ? new Date(value).toLocaleString("es-BO") : "Sin uso";

export default function IntegrationsPage() {
  const [queryClient] = useState(() => new QueryClient());
  return <QueryClientProvider client={queryClient}><IntegrationSettings /></QueryClientProvider>;
}

function IntegrationSettings() {
  const { token } = theme.useToken();
  const screens = Grid.useBreakpoint();
  const client = useQueryClient();
  const [selectedId, setSelectedId] = useState<string>();
  const [createOpen, setCreateOpen] = useState(false);
  const [mappingOpen, setMappingOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [mappingPage, setMappingPage] = useState(1);
  const [activityPage, setActivityPage] = useState(1);
  const [productPage, setProductPage] = useState(1);
  const [activeTab, setActiveTab] = useState("mappings");
  const [createForm] = Form.useForm<{ name: string }>();
  const [mappingForm] = Form.useForm<{ sku: string; option: number }>();
  const list = useQuery({ queryKey: ["external-integrations"], queryFn: api.list, retry: false });
  const selected = list.data?.find(row => row._id === selectedId) || list.data?.[0];
  const id = selected?._id;
  const mappings = useQuery({ queryKey: ["integration-mappings", id, mappingPage], queryFn: () => api.mappings(id!, mappingPage), enabled: !!id, retry: false });
  const activity = useQuery({ queryKey: ["integration-activity", id, activityPage], queryFn: () => api.activity(id!, activityPage), enabled: !!id && activeTab === "activity", retry: false });
  const options = useQuery({ queryKey: ["integration-options", productPage], queryFn: () => api.options(productPage), enabled: mappingOpen, retry: false });
  const guide = useQuery({ queryKey: ["integration-guide"], queryFn: api.guide, enabled: activeTab === "guide", retry: false });

  const refresh = () => client.invalidateQueries({ queryKey: ["external-integrations"] });
  const perform = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } catch (error) { message.error(integrationErrorMessage(error)); } finally { setBusy(false); }
  };
  const revealNewKey = async () => {
    if (!id) return;
    await perform(async () => { const data = await api.regenerate(id); setSecret(data.key); await refresh(); });
  };
  const selectIntegration = (row: Integration) => { setSelectedId(row._id); setMappingPage(1); setActivityPage(1); };
  const errorAlert = (error: unknown, retry: () => void) => <Alert type="error" showIcon message={integrationErrorMessage(error)} action={<Button onClick={retry}>Reintentar</Button>} />;

  return <div style={{ padding: screens.md ? token.paddingLG : 0, width: "100%", minWidth: 0, maxWidth: 1280, margin: "0 auto", textAlign: "left" }}>
    <Space direction="vertical" size="large" style={{ width: "100%" }}>
      <div>
        <Typography.Title level={2} style={{ marginBottom: token.marginXS }}>Integraciones</Typography.Title>
        <Typography.Paragraph type="secondary">Conecta tu tienda o sistema para registrar entregas en Tu Punto. Cada conexión tiene su propia clave y sus propios SKU.</Typography.Paragraph>
        <Space wrap>
          <Button type="primary" onClick={() => setCreateOpen(true)} disabled={list.isLoading || list.isError || (list.data?.length || 0) >= 20}>Crear integración</Button>
          <Button onClick={() => setActiveTab("guide")}>Cómo usar la API</Button>
        </Space>
      </div>
      {list.isError ? errorAlert(list.error, () => { void list.refetch(); }) : <Card title="Mis conexiones" styles={{ body: { padding: 0 } }}>
        <Table<Integration> rowKey="_id" dataSource={list.data || []} loading={list.isLoading} pagination={false} scroll={{ x: 720 }}
          locale={{ emptyText: <Empty description="Todavía no tienes conexiones. Crea una para obtener tu primera clave." /> }}
          columns={[
            { title: "Conexión", dataIndex: "name", render: (_, row) => <Button type="link" onClick={() => selectIntegration(row)} aria-pressed={row._id === id} style={{ fontWeight: row._id === id ? 600 : 400 }}>{row.name}</Button> },
            { title: "Clave", dataIndex: "keyPrefix", render: value => <Typography.Text code>{value}…</Typography.Text> },
            { title: "Estado", dataIndex: "active", render: value => <Tag color={value ? "green" : "default"}>{value ? "Activa" : "Pausada"}</Tag> },
            { title: "Último uso", dataIndex: "lastUsedAt", render: dateLabel },
            { title: "Acciones", render: (_, row) => <Popconfirm title={row.active ? "¿Pausar esta conexión?" : "¿Activar esta conexión?"} description="El cambio afecta a las próximas solicitudes." onConfirm={() => perform(async () => { await api.setActive(row._id, !row.active); await refresh(); })} okText="Confirmar" cancelText="Cancelar"><Button disabled={busy}>{row.active ? "Pausar" : "Activar"}</Button></Popconfirm> },
          ]} />
      </Card>}
      <Card title={selected ? `Configuración · ${selected.name}` : "Documentación"} extra={selected && <Popconfirm title="¿Reemplazar la clave?" description="La clave anterior dejará de funcionar. Actualiza tu sistema con la nueva." onConfirm={revealNewKey} okText="Regenerar" cancelText="Cancelar"><Button danger disabled={busy}>Regenerar clave</Button></Popconfirm>}>
        <Tabs activeKey={activeTab} onChange={setActiveTab} items={[
          { key: "mappings", label: "SKU de productos", children: !id ? <Empty description="Crea una integración para vincular tus productos." /> : <Space direction="vertical" style={{ width: "100%" }} size="middle">
            <Typography.Paragraph type="secondary">Un SKU identifica una variante en una sucursal. Solo se necesita para entregas con stock. Guardar el mismo SKU actualiza su vínculo.</Typography.Paragraph>
            <Button onClick={() => { setProductPage(1); setMappingOpen(true); }} disabled={busy}>Vincular SKU</Button>
            {mappings.isError ? errorAlert(mappings.error, () => { void mappings.refetch(); }) : <Table rowKey="_id" loading={mappings.isLoading} dataSource={mappings.data?.rows || []} scroll={{ x: 620 }} pagination={{ current: mappingPage, pageSize: 10, total: mappings.data?.total, onChange: setMappingPage, showSizeChanger: false }} columns={[
              { title: "SKU externo", dataIndex: "sku", render: value => <Typography.Text code>{value}</Typography.Text> },
              { title: "Variante", dataIndex: "variantKey", ellipsis: true },
              { title: "Sucursal (ID)", dataIndex: "branchId", ellipsis: true },
              { title: "Acción", render: (_, row) => <Popconfirm title="¿Quitar el vínculo?" description="Las nuevas solicitudes con este SKU serán rechazadas." onConfirm={() => perform(async () => { await api.removeMapping(id, row._id); await client.invalidateQueries({ queryKey: ["integration-mappings", id] }); })} okText="Quitar" cancelText="Cancelar"><Button danger disabled={busy}>Quitar</Button></Popconfirm> },
            ]} />}
          </Space> },
          { key: "activity", label: "Solicitudes recientes", children: !id ? <Empty description="Selecciona una integración." /> : <Space direction="vertical" style={{ width: "100%" }}>
            <Typography.Paragraph type="secondary">Actividad de los últimos 30 días. Las referencias de pedidos creados se conservan para evitar duplicados.</Typography.Paragraph>
            <Button onClick={() => { void activity.refetch(); }}>Actualizar</Button>
            {activity.isError ? errorAlert(activity.error, () => { void activity.refetch(); }) : <Table rowKey="_id" dataSource={activity.data?.rows || []} loading={activity.isLoading} scroll={{ x: 680 }} pagination={{ current: activityPage, pageSize: 10, total: activity.data?.total, onChange: setActivityPage, showSizeChanger: false }} columns={[
              { title: "Fecha", dataIndex: "createdAt", render: dateLabel }, { title: "Pedido externo", dataIndex: "externalOrderId", render: value => value || "Solicitud inválida" },
              { title: "Tipo", dataIndex: "type" }, { title: "Resultado", dataIndex: "status", render: value => <Tag color={value === "success" ? "green" : "red"}>{value === "success" ? "Correcto" : "Falló"}</Tag> }, { title: "Código", dataIndex: "errorCode" },
            ]} />}
          </Space> },
          { key: "guide", label: "Guía de uso", children: <Space direction="vertical" size="middle" style={{ width: "100%" }}>
            <Alert type="info" showIcon message="La clave se usa en el servidor de tu sistema" description="No la incluyas en JavaScript público, aplicaciones móviles, enlaces ni repositorios. Tu backend envía las solicitudes a Tu Punto." />
            <Typography.Paragraph>Endpoint: <Typography.Text code copyable style={{ wordBreak: "break-all" }}>{`${SERVER_URL?.replace(/\/$/, "")}/integration/deliveries`}</Typography.Text></Typography.Paragraph>
            <Space wrap><Button href={`${SERVER_URL?.replace(/\/$/, "")}/integration/docs`} target="_blank" rel="noopener noreferrer">Abrir guía completa</Button><Button href={`${SERVER_URL?.replace(/\/$/, "")}/integration/openapi.json`} target="_blank" rel="noopener noreferrer">Contrato OpenAPI</Button></Space>
            {guide.isError ? errorAlert(guide.error, () => { void guide.refetch(); }) : <Typography.Paragraph><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 620, overflowY: "auto", padding: token.padding, background: token.colorFillAlter, borderRadius: token.borderRadius }}>{guide.isLoading ? "Cargando guía…" : guide.data}</pre></Typography.Paragraph>}
          </Space> },
        ]} />
      </Card>
    </Space>
    <Modal title="Nueva integración" open={createOpen} onCancel={() => { setCreateOpen(false); createForm.resetFields(); }} onOk={() => createForm.submit()} confirmLoading={busy} okText="Crear y obtener clave" cancelText="Cancelar" destroyOnClose>
      <Form form={createForm} layout="vertical" onFinish={values => perform(async () => { const data = await api.create(values.name.trim()); setSelectedId(data.integration._id); setMappingPage(1); setActivityPage(1); setSecret(data.key); setCreateOpen(false); createForm.resetFields(); await refresh(); })}>
        <Form.Item name="name" label="Nombre de tu conexión" rules={[{ required: true, whitespace: true, max: 80, message: "Escribe un nombre de hasta 80 caracteres" }]}><Input placeholder="Ej.: Mi tienda online" maxLength={80} autoComplete="off" /></Form.Item>
      </Form>
    </Modal>
    <Modal title="Guarda tu clave de integración" open={!!secret} onCancel={() => setSecret("")} footer={<Button type="primary" onClick={() => setSecret("")}>Ya guardé mi clave</Button>} maskClosable={false}>
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        <Alert type="warning" showIcon message="Solo se muestra una vez" description="Cópiala y guárdala como secreto en el servidor de tu sistema. Si la pierdes, genera una nueva." />
        <Typography.Paragraph code copyable style={{ overflowWrap: "anywhere" }}>{secret}</Typography.Paragraph>
      </Space>
    </Modal>
    <Modal title="Vincular SKU externo" open={mappingOpen} onCancel={() => { setMappingOpen(false); mappingForm.resetFields(); }} onOk={() => mappingForm.submit()} confirmLoading={busy} okButtonProps={{ disabled: options.isLoading || options.isError }} okText="Guardar vínculo" cancelText="Cancelar" destroyOnClose>
      <Form form={mappingForm} layout="vertical" onFinish={values => perform(async () => { const variant = options.data?.variants[values.option]; if (!variant || !id) return; await api.saveMapping(id, { sku: values.sku.trim(), productId: variant.productId, variantKey: variant.variantKey, branchId: variant.branchId }); setMappingOpen(false); mappingForm.resetFields(); await client.invalidateQueries({ queryKey: ["integration-mappings", id] }); message.success("SKU vinculado"); })}>
        <Form.Item name="sku" label="SKU en tu sistema" rules={[{ required: true, whitespace: true, max: 100, message: "Escribe el SKU externo" }]}><Input maxLength={100} autoComplete="off" /></Form.Item>
        {options.isError && errorAlert(options.error, () => { void options.refetch(); })}
        <Form.Item name="option" label="Producto, variante y sucursal" rules={[{ required: true, message: "Selecciona una variante" }]}><Select showSearch optionFilterProp="label" loading={options.isLoading} placeholder="Selecciona un producto propio" options={options.data?.variants.map((v, index) => ({ value: index, label: `${v.name} · ${Object.values(v.attributes).join(" / ") || "Sin variante"} · ${options.data.branches.find(b => b.id === v.branchId)?.name || v.branchId}` }))} /></Form.Item>
        <Space><Button disabled={productPage === 1 || options.isLoading} onClick={() => { mappingForm.resetFields(["option"]); setProductPage(p => p - 1); }}>Productos anteriores</Button><Button disabled={!options.data?.hasMore || options.isLoading} onClick={() => { mappingForm.resetFields(["option"]); setProductPage(p => p + 1); }}>Más productos</Button></Space>
      </Form>
    </Modal>
  </div>;
}
