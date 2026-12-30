import { test, expect, Page } from "@playwright/test";

// UI contract tests only: every API call is fulfilled locally. No real account,
// production backend, delivery, secret or notification is used.
async function mockApi(page: Page, failList = false) {
  const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
  let rows: Record<string, unknown>[] = [];
  let mappings: Record<string, unknown>[] = [];
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const isApi = ["xhr", "fetch"].includes(request.resourceType());
    if (!isApi) {
      if (["127.0.0.1", "localhost"].includes(url.hostname)) return route.continue();
      return route.abort();
    }
    let body: unknown = { success: true, rows: [], data: [], enabled: false, blocked: false };
    let status = 200;
    if (pathname.endsWith("/user/info")) body = { success: true, data: { _id: "user", id: "user", role: "seller", nombre: "Vendedor de prueba", id_vendedor: id, seller_is_external: false, seller_has_commission_service: true, seller_has_simple_package_service: true, must_change_password: false } };
    else if (pathname.endsWith("/user-tour-progress/mine")) body = { success: true, progress: Object.fromEntries(["seller-welcome", "seller-simple-deliveries", "seller-stock-shipping-guide", "seller-stock-deliveries", "seller-stock-withdrawal-request", "seller-catalog-product-info", "seller-promotions-create"].map(key => [key, { status: "seen" }])) };
    else if (pathname.endsWith("/external-integrations/options/products")) body = { success: true, variants: [{ productId: id, name: "Camisa de prueba", branchId: id, variantKey: "vk_test", attributes: { Color: "Azul", Talla: "M" } }], branches: [{ id, name: "Centro" }], hasMore: false };
    else if (/\/external-integrations\/?$/.test(pathname)) {
      if (request.method() === "POST") {
        const input = request.postDataJSON();
        const integration = { _id: id, name: input.name, active: true, keyPrefix: "tp_live_test", lastUsedAt: null, createdAt: new Date().toISOString() };
        rows.push(integration); body = { success: true, integration, key: "tp_live_test_secret_visible_once" }; status = 201;
      } else if (failList) { status = 503; body = { success: false, error: { code: "API_DISABLED", message: "La API de entregas no esta habilitada" } }; }
      else body = { success: true, rows };
    } else if (pathname.endsWith("/mappings")) {
      if (request.method() === "PUT") { const input = request.postDataJSON(); mappings = [{ ...input, _id: id }]; }
      body = { success: true, rows: mappings, total: mappings.length };
    } else if (/\/mappings\//.test(pathname)) { mappings = []; }
    else if (pathname.endsWith("/activity")) body = { success: true, rows: [{ _id: id, externalOrderId: "pedido:1001", type: "stock", status: "success", createdAt: new Date().toISOString() }], total: 1 };
    else if (pathname.endsWith("/regenerate")) body = { success: true, key: "tp_live_rotated_secret_visible_once" };
    else if (request.method() === "PATCH" && /\/external-integrations\//.test(pathname)) { rows[0].active = request.postDataJSON().active; body = { success: true }; }
    else if (pathname.endsWith("/integration/docs")) return route.fulfill({ status: 200, contentType: "text/markdown", body: "# API de entregas de Tu Punto\n\nGuía de uso para vendedores.\n\nPOST /integration/deliveries" });
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
}

test("integraciones: crear, guardar secreto una vez, mapear SKU, pausar y consultar guía", async ({ page }) => {
  await mockApi(page);
  await page.goto("/#/integrations");
  await expect(page.getByRole("heading", { name: "Integraciones", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Crear integración", exact: true }).click();
  await page.getByLabel("Nombre de tu conexión").fill("Mi tienda de prueba");
  await page.getByRole("button", { name: "Crear y obtener clave" }).click();
  await expect(page.getByText("tp_live_test_secret_visible_once", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ya guardé mi clave" }).click();
  await expect(page.getByText("tp_live_test_secret_visible_once", { exact: true })).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain("tp_live_test_secret");
  await page.getByRole("button", { name: "Vincular SKU" }).click();
  await page.getByLabel("SKU en tu sistema").fill("CAM-AZ-M");
  await page.getByLabel("Producto, variante y sucursal").click();
  await page.getByTitle("Camisa de prueba · Azul / M · Centro").click();
  await page.getByRole("button", { name: "Guardar vínculo" }).click();
  await expect(page.getByText("CAM-AZ-M", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pausar", exact: true }).click();
  await page.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(page.getByText("Pausada", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Regenerar clave" }).click();
  await page.getByRole("button", { name: "Regenerar", exact: true }).click();
  await expect(page.getByText("tp_live_rotated_secret_visible_once", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ya guardé mi clave" }).click();
  await page.getByRole("tab", { name: "Solicitudes recientes" }).click();
  await expect(page.getByText("pedido:1001", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Guía de uso" }).click();
  await expect(page.getByRole("link", { name: "Contrato OpenAPI" })).toBeVisible();
  await page.screenshot({ path: "test-results/integrations-desktop.png", fullPage: true, animations: "disabled" });
});

test("integraciones: móvil sin desborde de página y formulario accesible", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/#/integrations");
  await expect(page.getByRole("heading", { name: "Integraciones", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.getByRole("button", { name: "Crear integración", exact: true }).click();
  await page.getByLabel("Nombre de tu conexión").fill("Tienda móvil");
  await page.getByRole("button", { name: "Crear y obtener clave" }).click();
  await expect(page.getByRole("dialog", { name: "Guarda tu clave de integración" })).toBeVisible();
  await page.getByRole("button", { name: "Ya guardé mi clave" }).click();
  await expect(page.getByRole("dialog", { name: "Guarda tu clave de integración" })).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.screenshot({ path: "test-results/integrations-mobile.png", fullPage: true, animations: "disabled" });
});

test("integraciones: error de API visible con reintento y sin habilitar creación", async ({ page }) => {
  await mockApi(page, true);
  await page.goto("/#/integrations");
  await expect(page.getByText("La API de entregas no esta habilitada", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reintentar", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Crear integración", exact: true })).toBeDisabled();
});
