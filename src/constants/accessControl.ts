import { roles } from "./roles";

const { ADMIN, OPERATOR, SELLER, FARMER, PAQUETERIA } = roles;

export const routeRoleMap: Record<string, string[]> = {
  "/integrations": [SELLER],
  "/product": [ADMIN],
  "/seller": [ADMIN],
  "/sales": [ADMIN, OPERATOR, FARMER],
  "/farmer-profile": [FARMER],
  "/shipping": [ADMIN, SELLER, OPERATOR],
  "/find-shipping": [ADMIN],
  "/financeFlux": [ADMIN],
  "/stock": [ADMIN, SELLER, OPERATOR],
  "/stats": [ADMIN],
  "/box-close-summary": [ADMIN],
  "/sellerFactura": [ADMIN],
  "/servicesPage": [ADMIN, OPERATOR, SELLER],
  "/simple-packages": [SELLER],
  "/seller-info": [SELLER],
  "/shop": [SELLER],
  "/my-inventory": [SELLER],
  "/cash": [ADMIN, OPERATOR],
  "/cierreCaja": [ADMIN, OPERATOR],
  "/branch": [ADMIN, SELLER, OPERATOR],
  "/sales-history": [ADMIN, OPERATOR],
  "/user": [ADMIN],
  "/attendance": [ADMIN],
  "/shipping-guide": [SELLER],
  "/seller-product-info": [ADMIN, OPERATOR, SELLER],
  "/seller-promotions": [ADMIN, OPERATOR, SELLER],
  "/seller-dashboard": [SELLER],
  "/admin-seller-product-info": [ADMIN],
  "/superadmin-variants": [ADMIN],
  "/inventory-audit": [ADMIN],
  "/dynamic-qr": [ADMIN],
  "/paqueteria": [PAQUETERIA],
  "/paqueterias": [ADMIN],
};

export const getAllowedRoles = (path: string): string[] => routeRoleMap[path] || [];

