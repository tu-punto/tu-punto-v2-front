import "./Header.css";
import logoImg from "../../../public/logo-no-letter-dark-bg.png";
import { useBranchHeaderInfo } from "../../hooks/useBranchHeaderInfo";
import NotificationBell from "../../components/NotificationBell";
import TourQuickMenu from "../../components/TourQuickMenu";
import { useContext, useEffect, useState } from "react";
import { Button } from "antd";
import { QrcodeOutlined } from "@ant-design/icons";
import { UserContext } from "../../context/userContext";
import { getSucursalsBasicAPI } from "../../api/sucursal";
import StockQRInfoModal from "../../pages/StockManagement/StockQRInfoModal";

const HeaderXS = ({ toggleSidebar }: { toggleSidebar: () => void }) => {
  const { sucursalNombre, sucursalImagenHeader, pillLabel } = useBranchHeaderInfo();
  const { user } = useContext(UserContext) || {};
  const [qrOpen, setQrOpen] = useState(false);
  const [sellerBranch, setSellerBranch] = useState<any>(null);
  useEffect(() => {
    if (!qrOpen || user?.role !== "seller") return;
    let active = true;
    getSucursalsBasicAPI().then((branches) => {
      if (active) setSellerBranch(Array.isArray(branches) ? branches[0] : null);
    }).catch(() => { if (active) setSellerBranch(null); });
    return () => { active = false; };
  }, [qrOpen, user?.role]);
  const branchId = user?.role === "seller" ? sellerBranch?._id : localStorage.getItem("sucursalId");

  const cardStyle = sucursalImagenHeader
    ? {
        backgroundImage: `linear-gradient(92deg, rgba(8,46,84,0.96) 0%, rgba(8,46,84,0.88) 56%, rgba(8,46,84,0.18) 100%), url(${sucursalImagenHeader})`,
      }
    : undefined;

  return (
    <div className="flex items-center gap-2 py-2 px-3 bg-blue border-light-gray">
      <button className="tp-menu-btn" onClick={toggleSidebar} aria-label="Abrir menu" data-tour-id="mobile-header-menu-trigger">
        &#9776;
      </button>

      <div className="tp-brand-card tp-brand-card--mobile" style={cardStyle}>
        <img src={logoImg} alt="logo" className="tp-brand-card__logo tp-brand-card__logo--xs" />
        <div className="tp-brand-card__text">
          <h1 className="tp-brand-card__title tp-brand-card__title--xs">TU PUNTO</h1>
          <div className="tp-branch-pill tp-branch-pill--xs">
            <span className="tp-branch-pill__dot" />
            <span className="tp-branch-pill__label">{pillLabel}</span>
            <span className="tp-branch-pill__name">{sucursalNombre}</span>
          </div>
        </div>
      </div>

      <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
        <Button type="text" aria-label="Información QR" title="Información QR" className="tp-header-qr" icon={<QrcodeOutlined />} onClick={() => setQrOpen(true)} />
        <TourQuickMenu compact />
        <NotificationBell compact />
      </div>
      <StockQRInfoModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        sucursalId={branchId || undefined}
        sucursalLabel={user?.role === "seller" ? sellerBranch?.nombre : sucursalNombre}
        canUseProduct={(item) => user?.role !== "farmer" || (user?.vendedores_autorizados || []).some((seller: any) => String(seller?._id || seller) === String(item?.id_vendedor || item?.sellerId || ""))}
      />
    </div>
  );
};

export default HeaderXS;
