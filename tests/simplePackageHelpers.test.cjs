const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const filename = path.resolve(__dirname, '../src/pages/SimplePackages/simplePackageHelpers.ts');
const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = module.paths;
loaded._compile(compiled, filename);
const { applyPackagePatch } = loaded.exports;

const row = {
  package_size: 'estandar', precio_paquete: 10, precio_paquete_unitario: 10,
  precio_entre_sucursal: 5, amortizacion_vendedor: 4, saldo_por_paquete: 80,
  deuda_comprador: 11, esta_pagado: 'no', metodo_pago: '', delivery_spaces: 1,
};
const sellerConfig = { precio_paquete: 0, precio_paquete_grande: 20, amortizacion: 0, saldo_por_paquete: 0 };

test('editing delivery preserves the package balance, seller share and package price', () => {
  const result = applyPackagePatch(row, { precio_entre_sucursal: 6 }, sellerConfig);
  assert.equal(result.precio_paquete, 10);
  assert.equal(result.saldo_por_paquete, 80);
  assert.equal(result.amortizacion_vendedor, 4);
  assert.equal(result.deuda_comprador, 12);
  assert.equal(result.saldo_cobrar, 92);
  assert.equal(result.metodo_pago, '');
});

test('changing package size uses the new price but keeps the chosen balances', () => {
  const result = applyPackagePatch(row, { package_size: 'grande', delivery_spaces: 3 }, sellerConfig);
  assert.equal(result.precio_paquete, 20);
  assert.equal(result.saldo_por_paquete, 80);
  assert.equal(result.amortizacion_vendedor, 4);
  assert.equal(result.deuda_comprador, 21);
  assert.equal(result.saldo_cobrar, 101);
});

test('explicit zero values remain zero rather than being replaced by seller defaults', () => {
  const result = applyPackagePatch(row, { amortizacion_vendedor: 0, saldo_por_paquete: 0 }, { ...sellerConfig, amortizacion: 9, saldo_por_paquete: 12 });
  assert.equal(result.amortizacion_vendedor, 0);
  assert.equal(result.saldo_por_paquete, 0);
});
