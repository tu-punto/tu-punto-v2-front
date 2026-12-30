import { Navigate } from "react-router-dom";
import IntegrationsPage from "../pages/Integrations/IntegrationsPage";
import { useContext } from "react";
import AppLayout from "../layout/AppLayout";
import RoleGuard from "./RoleGuard";
import FinanceFlux from "../pages/FinanceFlux/FinanceFlux";
import Product from "../pages/Product/Product";
import Sales from "../pages/Sales/Sales";
import Seller from "../pages/Seller/Seller";
import Shipping from "../pages/Shipping/Shipping";
import StockManagement from "../pages/StockManagement/StockManagement";
import ErrorPage from "../pages/ErrorPage";
import StatsPage from "../pages/Stats/StatsPage";
import SellerInfoPageWrapper from "../pages/Seller/SellerInfo";
import CashReconciliationPage from "../pages/BoxClose/BoxClosePage";
import BoxCloseSummaryPage from "../pages/BoxClose/BoxCloseSummaryPage";
import CierreCajaPage from "../pages/BoxClose/DailyBoxClose";
import BranchPage from "../pages/Branch/BranchPage";
import SalesHistoryPage from "../pages/SalesHistory/SalesHistoryPage";
import UsersPage from "../pages/Users/UsersPage";
import ServicesPage from "../pages/Service/ServicePanelPage";
import FindShipping from "../pages/Shipping/FindShipping";
import ShippingGuide from "../pages/ShippingGuide/ShippinGuide";
import SellerProductInfoPage from "../pages/SellerProductInfo/SellerProductInfoPage";
import SuperadminVariantsPage from "../pages/SuperadminVariants/SuperadminVariantsPage";
import SimplePackagesPage from "../pages/SimplePackages/SimplePackagesPage";
import AttendancePage from "../pages/Attendance/AttendancePage";
import SellerPromotionsPage from "../pages/SellerPromotions/SellerPromotionsPage";
import SellerDashboardPage from "../pages/SellerDashboard/SellerDashboardPage";
import InventoryAuditPage from "../pages/InventoryAudit/InventoryAuditPage";
import DynamicQRPage from "../pages/DynamicQR/DynamicQRPage";
import PersonalInventoryPage from "../pages/PersonalInventory/PersonalInventoryPage";
import FarmerProfilePage from "../pages/Farmer/FarmerProfilePage";
import PaqueteriaPage from "../pages/Paqueteria/PaqueteriaPage";
import PaqueteriasPage from "../pages/Paqueterias/PaqueteriasPage";
import { getAllowedRoles } from "../constants/accessControl";
import { UserContext } from "../context/userContext";
import { canAccessSellerProductInfo } from "../constants/sellerProductInfoAccess";
import { isSuperadminUser, normalizeRole } from "../utils/role";
import { canSellerAccessDashboard, canSellerAccessNormalScreens, canSellerAccessPersonalInventory, canSellerAccessInventory, canSellerAccessShop, canSellerAccessSales, canSellerAccessSimplePackages } from "../utils/sellerServiceAccess";

const guard = (path: string, element: JSX.Element) => (
  <RoleGuard allowedRoles={getAllowedRoles(path)}>{element}</RoleGuard>
);

const SellerProductInfoRoute = () => {
  const { user } = useContext(UserContext);
  const role = normalizeRole(user?.role);

  if (role === "seller" && !canAccessSellerProductInfo(user)) {
    return <Navigate to="/shop" replace />;
  }

  return <SellerProductInfoPage mode={role === "seller" ? "seller" : "admin"} />;
};

const SellerSpecialRoute = ({ feature, children }: { feature: "dashboard" | "inventory"; children: JSX.Element }) => {
  const { user } = useContext(UserContext);
  const allowed = feature === "dashboard" ? canSellerAccessDashboard(user) : canSellerAccessPersonalInventory(user);
  return allowed ? children : <Navigate to="/unauthorized" replace />;
};

const SellerNormalRoute = ({ children }: { children: JSX.Element }) => {
  const { user } = useContext(UserContext);
  return canSellerAccessNormalScreens(user) ? children : <Navigate to="/unauthorized" replace />;
};

const sellerAccessDeniedState = (reason: string) => ({
  redirectTo: "/seller-info",
  seconds: 4,
  reason,
});

const StockRoute = () => {
  const { user } = useContext(UserContext);

  if (!canSellerAccessNormalScreens(user) || !canSellerAccessInventory(user)) {
    return <Navigate to="/unauthorized" replace state={sellerAccessDeniedState("stock")} />;
  }

  return <StockManagement />;
};

const SalesRoute = () => {
  const { user } = useContext(UserContext);

  if (!canSellerAccessNormalScreens(user) || !canSellerAccessSales(user)) {
    return <Navigate to="/unauthorized" replace state={sellerAccessDeniedState("sales")} />;
  }

  return <Sales />;
};

const ShopRoute = () => {
  const { user } = useContext(UserContext);

  if (!canSellerAccessNormalScreens(user) || !canSellerAccessShop(user)) {
    return <Navigate to="/unauthorized" replace state={sellerAccessDeniedState("shop")} />;
  }

  return <Sales />;
};

const SimplePackagesRoute = () => {
  const { user } = useContext(UserContext);

  if (!canSellerAccessNormalScreens(user) || !canSellerAccessSimplePackages(user)) {
    return <Navigate to="/unauthorized" replace state={sellerAccessDeniedState("simple-packages")} />;
  }

  return <SimplePackagesPage />;
};

const AdminSellerProductInfoRoute = () => {
  return <SellerProductInfoPage mode="admin" />;
};

const SuperadminVariantsRoute = () => {
  const { user } = useContext(UserContext);

  if (normalizeRole(user?.role) !== "admin") {
    return <Navigate to="/stock" replace />;
  }

  return <SuperadminVariantsPage />;
};

const BoxCloseSummaryRoute = () => {
  const { user } = useContext(UserContext);

  if (!isSuperadminUser(user)) {
    return <Navigate to="/stats" replace />;
  }

  return <BoxCloseSummaryPage />;
};

const AttendanceRoute = () => {
  const { user } = useContext(UserContext);

  if (normalizeRole(user?.role) !== "admin") {
    return <Navigate to="/unauthorized" replace />;
  }

  return <AttendancePage />;
};

const InventoryAuditRoute = () => {
  const { user } = useContext(UserContext);

  if (normalizeRole(user?.role) !== "admin") {
    return <Navigate to="/stock" replace />;
  }

  return <InventoryAuditPage />;
};

const protectedRoutes = [
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { path: "/integrations", element: guard("/integrations", <SellerNormalRoute><IntegrationsPage /></SellerNormalRoute>) },
      {
        index: true,
        element: <Navigate to="/login-admin" replace />,
      },
      {
        path: "/product",
        element: guard("/product", <Product />),
      },
      {
        path: "/seller",
        element: guard("/seller", <Seller isFactura={false} />),
      },
      {
        path: "/sales",
        element: guard("/sales", <SalesRoute />),
      },
      { path: "/farmer-profile", element: guard("/farmer-profile", <FarmerProfilePage />) },
      {
        path: "/shipping",
        element: guard("/shipping", <SellerNormalRoute><Shipping /></SellerNormalRoute>),
      },
      { path: "/paqueteria", element: guard("/paqueteria", <PaqueteriaPage />) },
      { path: "/paqueterias", element: guard("/paqueterias", <PaqueteriasPage />) },
      {
        path: "/find-shipping",
        element: guard("/find-shipping", <FindShipping />),
      },
      {
        path: "/financeFlux",
        element: guard("/financeFlux", <FinanceFlux />),
      },
      {
        path: "/stock",
        element: guard("/stock", <StockRoute />),
      },
      {
        path: "/stats",
        element: guard("/stats", <StatsPage />),
      },
      {
        path: "/box-close-summary",
        element: guard("/box-close-summary", <BoxCloseSummaryRoute />),
      },
      {
        path: "/sellerFactura",
        element: guard("/sellerFactura", <Seller isFactura={true} />),
      },
      {
        path: "/servicesPage",
        element: guard("/servicesPage", <ServicesPage isFactura={false} />),
      },
      {
        path: "/seller-info",
        element: guard("/seller-info", <SellerNormalRoute><SellerInfoPageWrapper /></SellerNormalRoute>),
      },
      {
        path: "/shop",
        element: guard("/shop", <ShopRoute />),
      },
      {
        path: "/my-inventory",
        element: guard("/my-inventory", <SellerSpecialRoute feature="inventory"><PersonalInventoryPage /></SellerSpecialRoute>),
      },
      {
        path: "/simple-packages",
        element: guard("/simple-packages", <SimplePackagesRoute />),
      },
      {
        path: "/cash",
        element: guard("/cash", <CashReconciliationPage />),
      },
      {
        path: "/cierreCaja",
        element: guard("/cierreCaja", <CierreCajaPage />),
      },
      {
        path: "/branch",
        element: guard("/branch", <BranchPage />),
      },
      {
        path: "/sales-history",
        element: guard("/sales-history", <SalesHistoryPage />),
      },
      {
        path: "/user",
        element: guard("/user", <UsersPage />),
      },
      {
        path: "/attendance",
        element: guard("/attendance", <AttendanceRoute />),
      },
      {
        path: "/shipping-guide",
        element: guard("/shipping-guide", <SellerNormalRoute><ShippingGuide /></SellerNormalRoute>),
      },
      {
        path: "/seller-product-info",
        element: guard("/seller-product-info", <SellerNormalRoute><SellerProductInfoRoute /></SellerNormalRoute>),
      },
      {
        path: "/seller-promotions",
        element: guard("/seller-promotions", <SellerNormalRoute><SellerPromotionsPage /></SellerNormalRoute>),
      },
      {
        path: "/seller-dashboard",
        element: guard("/seller-dashboard", <SellerSpecialRoute feature="dashboard"><SellerDashboardPage /></SellerSpecialRoute>),
      },
      {
        path: "/admin-seller-product-info",
        element: guard("/admin-seller-product-info", <AdminSellerProductInfoRoute />),
      },
      {
        path: "/superadmin-variants",
        element: guard("/superadmin-variants", <SuperadminVariantsRoute />),
      },
      {
        path: "/inventory-audit",
        element: guard("/inventory-audit", <InventoryAuditRoute />),
      },
      {
        path: "/dynamic-qr",
        element: guard("/dynamic-qr", <DynamicQRPage />),
      },
      {
        path: "*",
        element: <ErrorPage />,
      },
    ],
  },
];

export default protectedRoutes;
