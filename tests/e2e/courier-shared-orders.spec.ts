import { test, expect } from "@playwright/test";

test("afiliada usa Pedidos y formulario compartido sin APIs administrativas", async ({ page }) => {
  test.setTimeout(120_000);
  const forbidden: string[] = [];
  const created: any[] = [];
  const company = { _id: "company1", nombre: "Aliada prueba", tipo: "operativa", tarifa_pequena: 3, tarifa_grande: 6 };
  const routes = [{ _id: "route1", origen_tipo: "paqueteria", destino_tipo: "sucursal", destino_sucursal: { _id: "branch1", nombre: "Prado" } }];
  const rows = [{ _id: "order1", numero_guia: "AA-00001-2", fecha_pedido: "2026-12-07T16:00:00Z", vendedor: "Vendedor prueba", comprador: "Cliente prueba", descripcion_paquete: "Caja", estado_pedido: "LISTO PARA RECOGER", destino_paqueteria: "company1", origen_sucursal: { _id: "branch1", nombre: "Prado" }, is_external: true, precio_paquete: 3, precio_total: 3, deuda_comprador: 3 }, { _id: "order2", numero_guia: "AA-00002-2", fecha_pedido: "2026-12-07T16:00:00Z", comprador: "Salida", descripcion_paquete: "Caja", estado_pedido: "PARA ENVIAR A OTRA SUCURSAL", origen_paqueteria: "company1", destino_sucursal: { _id: "branch1", nombre: "Prado" }, is_external: true, precio_paquete: 3, precio_total: 3, deuda_comprador: 3 }];
  rows.push({ _id: "order3", numero_guia: "AA-00003-2", fecha_pedido: "2026-12-07T16:00:00Z", comprador: "Entrada", descripcion_paquete: "Caja", estado_pedido: "En camino", destino_paqueteria: "company1", origen_sucursal: { _id: "branch1", nombre: "Prado" }, is_external: true, precio_paquete: 3, precio_total: 3, deuda_comprador: 3 });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/user/info")) return route.fulfill({ json: { success: true, data: { role: "paqueteria", nombre: "Prueba" } } });
    if (url.pathname.endsWith("/paqueterias/me")) return route.fulfill({ json: { success: true, data: company } });
    if (url.pathname.endsWith("/paqueteria-portal/routes")) return route.fulfill({ json: { success: true, data: routes } });
    if (url.pathname.endsWith("/order2/send")) { rows[1].estado_pedido = "En camino"; return route.fulfill({ json: { success: true } }); }
    if (url.pathname.endsWith("/order3/receive")) { rows[2].estado_pedido = "LISTO PARA RECOGER"; return route.fulfill({ json: { success: true } }); }
    if (url.pathname.endsWith("/paqueteria-portal/orders")) { if (route.request().method() === "POST") created.push(route.request().postDataJSON()); return route.fulfill({ json: { success: true, data: rows } }); }
    if (url.hostname === "127.0.0.1" && url.port === "4173") return route.continue();
    forbidden.push(url.pathname);
    return route.fulfill({ status: 403, json: { success: false } });
  });
  await page.goto("/#/paqueteria", { waitUntil: "domcontentloaded" });
  await expect(page.getByText("AA-00001-2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear paquete", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Registrar cobro" })).toHaveCount(0);
  await expect(page.getByText("Prado").first()).toBeVisible();
  await page.getByRole("button", { name: /Para enviar a otra sucursal/ }).click();
  await page.getByRole("button", { name: /Enviar sucursal \(1\)/ }).click();
  const transfer = page.getByRole("dialog", { name: "Confirmar envio entre sucursales" });
  await expect(transfer.getByText("Costo total del delivery")).toHaveCount(0);
  await transfer.getByRole("button", { name: "Marcar enviado" }).click();
  await expect(transfer).not.toBeVisible();
  await page.getByRole("button", { name: /En camino/ }).click();
  await page.getByRole("button", { name: /Confirmar llegada \(1\)/ }).click();
  const reception = page.getByRole("dialog", { name: "Confirmar llegada a sucursal destino" });
  await reception.getByRole("button", { name: "Confirmar llegada" }).click();
  await expect(reception).not.toBeVisible();
  await page.getByRole("button", { name: /Todos/ }).click();
  await expect(page.getByRole("button", { name: /Deliverys/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Externos" }).click();
  const dialog = page.getByRole("dialog", { name: "Registrar Entregas Externas" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Precio entre sucursal")).toHaveCount(0);
  await expect(dialog.getByText("Espacios delivery")).toHaveCount(0);
  await expect(dialog.getByText("Pago del vendedor", { exact: true })).toHaveCount(0);
  await dialog.getByLabel("Carnet del vendedor").fill("1234567");
  await dialog.getByLabel("Nombre del vendedor").fill("Vendedor prueba");
  await expect(dialog.getByLabel("Origen")).toBeDisabled();
  await dialog.getByPlaceholder("Comprador", { exact: true }).fill("Comprador prueba");
  await dialog.getByPlaceholder("Descripcion", { exact: true }).fill("Caja prueba");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(created).toHaveLength(1);
  expect(created[0]).toMatchObject({ ruta_id: "route1", vendedor: "Vendedor prueba", comprador: "Comprador prueba", package_size: "estandar" });
  await page.getByText("AA-00001-2").click();
  const detail = page.getByRole("dialog", { name: /Detalle Externo/ });
  await expect(detail).toBeVisible();
  await expect(detail.getByText("Imprimir etiqueta")).toHaveCount(0);
  await expect(detail.getByText("Precio del envio")).toHaveCount(0);
  await detail.getByText("Entregado", { exact: true }).click();
  await expect(detail.getByText("Tipo de pago del comprador")).toHaveCount(0);
  expect(forbidden.filter((path) => /shipping|seller|sucursal|simple-package|external/i.test(path))).toEqual([]);
});
