import { Alert, Button, Form, Modal, Select, Space, Table, Upload, message } from "antd";
import { DownloadOutlined, UploadOutlined } from "@ant-design/icons";
import { useState } from "react";
import * as XLSX from "xlsx";
import { createCourierOrderAPI } from "../../api/paqueteriaPortal";

type ImportRow = { fila: number; comprador: string; telefono_comprador: string; descripcion_paquete: string; package_size: "estandar" | "grande"; esta_pagado: "no" | "si" | "mixto"; monto_paga_vendedor: number; vendedor_pagado: boolean };
const clean = (value: unknown) => String(value ?? "").trim();

export default function CourierImportModal({ open, onClose, routes, company, onImported }: { open: boolean; onClose: () => void; routes: any[]; company: any; onImported: () => Promise<void> }) {
  const [route, setRoute] = useState("");
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [token, setToken] = useState("");
  const [filename, setFilename] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const download = () => {
    const sheet = XLSX.utils.aoa_to_sheet([["Comprador", "Celular", "Descripcion", "Tamano", "Quien paga", "Monto mixto", "Pago recibido"], ["Ejemplo", "59170000000", "Paquete de ejemplo", "pequeno", "comprador", "", "no"]]);
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, "Paquetes"); XLSX.writeFile(book, "plantilla-paqueteria.xlsx");
  };

  const read = async (file: File) => {
    try {
      if (!/\.(xlsx|csv)$/i.test(file.name) || file.size > 5 * 1024 * 1024) throw new Error("Selecciona un archivo XLSX o CSV de hasta 5 MB");
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error("El archivo no contiene una hoja");
      const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", blankrows: true });
      const header = (data[0] || []).map((v) => clean(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
      const required = ["comprador", "celular", "descripcion", "tamano", "quien paga", "monto mixto", "pago recibido"];
      if (required.some((h) => !header.includes(h))) throw new Error("Usa la plantilla descargada sin cambiar los nombres de las columnas");
      const get = (row: unknown[], name: string) => row[header.indexOf(name)];
      const parsed: ImportRow[] = [];
      data.slice(1).forEach((values, index) => {
        if (values.every((v) => !clean(v))) return;
        const fila = index + 2; const comprador = clean(get(values, "comprador")); const telefono_comprador = clean(get(values, "celular")); const descripcion_paquete = clean(get(values, "descripcion"));
        const size = clean(get(values, "tamano")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const payer = clean(get(values, "quien paga")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); const received = clean(get(values, "pago recibido")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "no";
        const rawAmount = clean(get(values, "monto mixto")); const amount = Number(rawAmount || 0);
        if ((!comprador && !telefono_comprador) || !descripcion_paquete) throw new Error(`Fila ${fila}: ingresa comprador o celular y descripción`);
        if (!["pequeno", "grande"].includes(size) || !["comprador", "paqueteria", "mixto"].includes(payer) || !["si", "no"].includes(received)) throw new Error(`Fila ${fila}: revisa tamaño, quién paga o pago recibido`);
        if (payer === "mixto" && (!Number.isFinite(amount) || amount <= 0)) throw new Error(`Fila ${fila}: ingresa el monto mixto`);
        const price = Number(size === "grande" ? company?.tarifa_grande ?? company?.tarifa_fija : company?.tarifa_pequena ?? company?.tarifa_fija);
        if (payer === "mixto" && (!Number.isFinite(price) || amount >= price || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001)) throw new Error(`Fila ${fila}: el aporte mixto debe ser menor a la tarifa y tener máximo dos decimales`);
        if (payer === "comprador" && received === "si") throw new Error(`Fila ${fila}: el pago recibido solo aplica al aporte de la paquetería`);
        parsed.push({ fila, comprador, telefono_comprador, descripcion_paquete, package_size: size === "grande" ? "grande" : "estandar", esta_pagado: payer === "mixto" ? "mixto" : payer === "paqueteria" ? "si" : "no", monto_paga_vendedor: amount, vendedor_pagado: received === "si" });
      });
      if (!parsed.length || parsed.length > 500) throw new Error("El archivo debe tener entre 1 y 500 paquetes");
      const hash = await crypto.subtle.digest("SHA-256", buffer);
      setToken(Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join(""));
      setRows(parsed); setFilename(file.name); setProgress(0);
    } catch (error: any) { setRows([]); setToken(""); message.error(error?.message || "No se pudo leer el archivo"); }
    return false;
  };

  const submit = async () => {
    if (!route || !rows.length || !token) { message.warning("Selecciona una ruta y un archivo válido"); return; }
    setBusy(true);
    try {
      const routeHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${token}:${route}`));
      const importToken = Array.from(new Uint8Array(routeHash), (byte) => byte.toString(16).padStart(2, "0")).join("");
      for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        await createCourierOrderAPI({ ...row, ruta_id: route, importacion_token: importToken, importacion_fila: row.fila, importacion_total: rows.length });
        setProgress(index + 1);
      }
      message.success(`${rows.length} paquetes registrados`); await onImported(); setRows([]); setToken(""); setFilename(""); setProgress(0); onClose();
    } catch (error: any) { message.error(`Se detuvo la importación. Puedes reintentar el mismo archivo: ${error?.response?.data?.msg || "revisa la conexión"}`); await onImported(); }
    finally { setBusy(false); }
  };

  return <Modal title="Importar paquetes desde Excel" open={open} onCancel={() => { if (!busy) onClose(); }} closable={!busy} maskClosable={!busy} keyboard={!busy} footer={null} width={850}>
    <Space direction="vertical" size="middle" className="w-full">
      <Alert showIcon type="info" message="Revisa las filas antes de importar" description="Descarga la plantilla y elimina la fila de ejemplo. Si se interrumpe, selecciona el mismo archivo y ruta para reintentar sin duplicados. Por ahora cada fila usa la tarifa de ruta de un paquete individual." />
      <Button icon={<DownloadOutlined />} onClick={download}>Descargar plantilla</Button>
      <Form layout="vertical"><Form.Item label="Ruta para estos paquetes" required><Select value={route || undefined} disabled={busy} onChange={setRoute} placeholder="Selecciona una ruta" options={routes.map((item: any) => ({ value: String(item._id), label: item.origen_tipo === "paqueteria" ? `${company?.nombre} → ${item.destino_sucursal?.nombre}` : `${item.origen_sucursal?.nombre} → ${company?.nombre}` }))} /></Form.Item></Form>
      <Upload accept=".xlsx,.csv" showUploadList={false} disabled={busy} beforeUpload={(file) => { void read(file); return false; }}><Button icon={<UploadOutlined />} disabled={busy}>Seleccionar archivo</Button></Upload>
      {filename && <div>{filename} · {rows.length} filas {progress > 0 && `· ${progress} procesadas`}</div>}
      {rows.length > 0 && <Table size="small" rowKey="fila" dataSource={rows} pagination={{ pageSize: 8 }} scroll={{ x: 700 }} columns={[{ title: "Fila", dataIndex: "fila" }, { title: "Comprador", dataIndex: "comprador" }, { title: "Celular", dataIndex: "telefono_comprador" }, { title: "Descripción", dataIndex: "descripcion_paquete" }, { title: "Tamaño", dataIndex: "package_size" }, { title: "Pago", dataIndex: "esta_pagado" }]} />}
      <Button type="primary" onClick={() => void submit()} disabled={!route || !rows.length} loading={busy}>Importar paquetes</Button>
    </Space>
  </Modal>;
}
