export type SimplePackageDraftRow = {
  key: string;
  comprador: string;
  telefono_comprador: string;
  descripcion_paquete: string;
  package_size: "estandar" | "grande";
  delivery_spaces?: number;
  destino_sucursal_id?: string;
  precio_paquete_unitario: number;
  precio_paquete: number;
  amortizacion_vendedor: number;
  saldo_por_paquete: number;
  deuda_comprador: number;
  precio_entre_sucursal: number;
  precio_total?: number;
  esta_pagado?: "si" | "no";
  metodo_pago?: "" | "efectivo" | "qr";
  _id?: string;
};

export const roundCurrency = (value: number) => +Number(value || 0).toFixed(2);

export const buildPackagePricing = (
  unitPrice: number,
  amortizacion: number,
  saldoPorPaquete: number,
  packageSize: "estandar" | "grande",
  branchRoutePrice = 0,
  largeUnitPrice?: number,
  deliverySpaces = 1
) => {
  const precioPaqueteUnitario = roundCurrency(unitPrice);
  const precioPaquete = roundCurrency(packageSize === "grande" ? Number(largeUnitPrice ?? unitPrice) : unitPrice);
  const precioEntreSucursal = roundCurrency(branchRoutePrice);
  const precioTotal = roundCurrency(precioPaquete + precioEntreSucursal);
  const deudaVendedor = roundCurrency(Math.min(Math.max(0, amortizacion), precioTotal));
  const deudaComprador = roundCurrency(Math.max(0, precioTotal - deudaVendedor));

  return {
    precio_paquete_unitario: precioPaqueteUnitario,
    precio_paquete: precioPaquete,
    amortizacion_vendedor: deudaVendedor,
    saldo_por_paquete: roundCurrency(saldoPorPaquete),
    deuda_comprador: deudaComprador,
    delivery_spaces: Math.max(1, Number(deliverySpaces || 1)),
    precio_entre_sucursal: precioEntreSucursal,
    precio_total: precioTotal,
  };
};

export const createDraftRow = (
  index: number,
  config: { precio_paquete: number; precio_paquete_grande?: number; amortizacion: number; saldo_por_paquete: number },
  existing?: Partial<SimplePackageDraftRow>
): SimplePackageDraftRow => {
  const packageSize = existing?.package_size === "grande" ? "grande" : "estandar";
  const routePrice = Number(existing?.precio_entre_sucursal || 0);
  const deliverySpaces = Math.max(1, Number(existing?.delivery_spaces || 1));
  const saldoPorPaquete = Number(existing?.saldo_por_paquete ?? config.saldo_por_paquete ?? 0);
  const amortizacion = Number(existing?.amortizacion_vendedor ?? config.amortizacion ?? 0);
  const initialPaymentMethod =
    existing?.metodo_pago === "qr" || existing?.metodo_pago === "efectivo"
      ? existing.metodo_pago
      : "efectivo";
  return {
    key: existing?.key || existing?._id || `draft-${index}-${Date.now()}`,
    comprador: existing?.comprador || "",
    telefono_comprador: existing?.telefono_comprador || "",
    descripcion_paquete: existing?.descripcion_paquete || "",
    package_size: packageSize,
    delivery_spaces: deliverySpaces,
    destino_sucursal_id: existing?.destino_sucursal_id || "",
    esta_pagado: existing?.esta_pagado || "no",
    metodo_pago: initialPaymentMethod,
    _id: existing?._id,
    ...buildPackagePricing(
      config.precio_paquete,
      amortizacion,
      saldoPorPaquete,
      packageSize,
      routePrice,
      config.precio_paquete_grande,
      deliverySpaces
    ),
  };
};

export const resizeDraftRows = (
  count: number,
  rows: SimplePackageDraftRow[],
  config: { precio_paquete: number; precio_paquete_grande?: number; amortizacion: number; saldo_por_paquete: number }
) => {
  return Array.from({ length: count }, (_, index) => createDraftRow(index, config, rows[index]));
};

export const calculateSimplePackageTotals = (rows: SimplePackageDraftRow[]) =>
  rows.reduce(
    (acc, row) => ({
      precio_paquete: roundCurrency(acc.precio_paquete + Number(row?.precio_paquete || 0)),
      amortizacion_vendedor: roundCurrency(
        acc.amortizacion_vendedor + Number(row?.amortizacion_vendedor || 0)
      ),
      saldo_por_paquete: roundCurrency(acc.saldo_por_paquete + Number(row?.saldo_por_paquete || 0)),
      deuda_comprador: roundCurrency(acc.deuda_comprador + Number(row?.deuda_comprador || 0)),
      precio_entre_sucursal: roundCurrency(
        acc.precio_entre_sucursal + Number(row?.precio_entre_sucursal || 0)
      ),
      precio_total: roundCurrency(acc.precio_total + Number(row?.precio_total || 0)),
    }),
    {
      precio_paquete: 0,
      amortizacion_vendedor: 0,
      saldo_por_paquete: 0,
      deuda_comprador: 0,
      precio_entre_sucursal: 0,
      precio_total: 0,
    }
  );

export const applyPackagePatch = (
  row: any,
  patch: Record<string, unknown>,
  config?: { precio_paquete?: number; precio_paquete_grande?: number; amortizacion?: number; saldo_por_paquete?: number }
) => {
  const nextSize =
    patch.package_size === "grande"
      ? "grande"
      : patch.package_size === "estandar"
        ? "estandar"
        : row.package_size;
  const currentPackagePrice = Number(row?.precio_paquete || 0);
  const currentUnitPrice = Number(row?.precio_paquete_unitario || 0);
  const sizeChanged = nextSize !== row.package_size;
  const hasConfigSmallPrice = config?.precio_paquete !== undefined && config?.precio_paquete !== null;
  const hasConfigLargePrice =
    config?.precio_paquete_grande !== undefined &&
    config?.precio_paquete_grande !== null;
  const unitPrice = !sizeChanged && nextSize === "estandar"
    ? currentPackagePrice
    : sizeChanged && hasConfigSmallPrice
    ? Number(config?.precio_paquete)
    : currentUnitPrice || (nextSize === "estandar" ? currentPackagePrice : 0);
  const largeUnitPrice = sizeChanged && hasConfigLargePrice
    ? Number(config?.precio_paquete_grande)
    : nextSize === "grande" && !sizeChanged
      ? currentPackagePrice
      : undefined;
  const amortizacion = Number(
    patch.amortizacion_vendedor ?? row?.amortizacion_vendedor ?? config?.amortizacion ?? 0
  );
  const saldoPorPaquete = Number(
    patch.saldo_por_paquete ?? row?.saldo_por_paquete ?? config?.saldo_por_paquete ?? 0
  );
  const branchRoutePrice = Number(patch.precio_entre_sucursal ?? (row?.precio_entre_sucursal || 0));
  const deliverySpaces = Math.max(1, Number(patch.delivery_spaces ?? row?.delivery_spaces ?? 1));
  const pricing = buildPackagePricing(
    unitPrice,
    amortizacion,
    saldoPorPaquete,
    nextSize,
    branchRoutePrice,
    largeUnitPrice,
    deliverySpaces
  );
  const paid = patch.esta_pagado === "si" || patch.esta_pagado === "no" ? patch.esta_pagado : row.esta_pagado;
  const metodoPago =
    paid === "si"
      ? String(patch.metodo_pago ?? row.metodo_pago ?? "").trim().toLowerCase()
      : String(patch.metodo_pago ?? row.metodo_pago ?? "efectivo").trim().toLowerCase();

  return {
    ...row,
    ...patch,
    package_size: nextSize,
    ...pricing,
    ...(!sizeChanged && row?.precio_paquete_unitario != null
      ? { precio_paquete_unitario: row.precio_paquete_unitario }
      : {}),
    esta_pagado: paid,
    metodo_pago: metodoPago === "qr" ? "qr" : metodoPago === "efectivo" ? "efectivo" : "",
    saldo_cobrar: paid === "si" ? 0 : roundCurrency(pricing.deuda_comprador + pricing.saldo_por_paquete),
  };
};
