import {
  BarChart3,
  Bell,
  Bike,
  BookOpenCheck,
  Building2,
  ClipboardList,
  Clock,
  Gamepad2,
  Gift,
  KeyRound,
  LayoutDashboard,
  LifeBuoy,
  MapPinned,
  Megaphone,
  MessageSquare,
  MonitorSmartphone,
  Package,
  Printer,
  QrCode,
  ReceiptText,
  ScanLine,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Star,
  Store,
  TrendingUp,
  UserCog,
  Users,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import type { StaffPermission } from "@/src/domain/types/permissions";

export type AppNavKey = "shop" | "admin" | "staff";

export type AppNavLabelKey =
  | "navGuides"
  | "navQr"
  | "navOrders"
  | "navCollect"
  | "navNewOrder"
  | "navPos"
  | "navShifts"
  | "navDailyReport"
  | "navProfitReport"
  | "navDashboard"
  | "navMenu"
  | "navCustomers"
  | "navRiders"
  | "navReviews"
  | "navAnalytics"
  | "navPromote"
  | "navNotifications"
  | "navBilling"
  | "navBranches"
  | "navStaff"
  | "navKiosk"
  | "navLoyalty"
  | "navPrint"
  | "navProducts"
  | "navRental"
  | "navLuckyDraw"
  | "navRentalBoard"
  | "navSettings"
  | "navSecurity"
  | "navLoginLinks"
  | "navUsers"
  | "navContactAdmin"
  | "navOverview"
  | "navLeads"
  | "navShops"
  | "navPayments"
  | "navContacts"
  | "navPlatformSettings"
  | "navCredit";

export type AppNavSectionLabelKey =
  | "navSectionOverview"
  | "navSectionSales"
  | "navSectionCatalog"
  | "navSectionCustomers"
  | "navSectionFinance"
  | "navSectionSettings"
  | "navSectionStaffSettings"
  | "navSectionPlatform"
  | "navSectionSystem";

export interface AppNavItem {
  href: string;
  label: AppNavLabelKey;
  icon: LucideIcon;
  /** Staff nav only: show when the operator holds this permission. */
  staffPermission?: StaffPermission;
  /** Staff nav only: show when the operator holds ANY of these permissions. */
  staffAnyPermission?: readonly StaffPermission[];
}

export interface AppNavOptions {
  /** Hide the platform-admin settings link. */
  hideAdminNav?: boolean;
  /** Hide the shop credit link while the prepaid-credit master switch is off. */
  hideCreditNav?: boolean;
  /** Show the print queue link only when the print service is effective. */
  showPrint?: boolean;
  /** Show the retail products link only when the retail module is effective. */
  showRetail?: boolean;
  /** Show the rental board link only when the rental module is effective. */
  showRental?: boolean;
  /** Show the lucky draw link only when the lucky draw module is effective. */
  showLuckyDraw?: boolean;
  /** Staff nav only: the branch_staff's granted POS permissions. */
  staffPermissions?: readonly StaffPermission[];
}

interface AppNavSection {
  key: string;
  titleKey: AppNavSectionLabelKey;
  hrefs: readonly string[];
}

// Flat order = mobile tab order and "more" sheet order. Keep it stable: the
// first four links are the always-visible primary tabs on small screens.
export const APP_NAV_ITEMS: Record<AppNavKey, readonly AppNavItem[]> = {
  shop: [
    // Primary (daily): counter POS + live order queue + opening orders.
    { href: "/shop/pos", label: "navPos", icon: ReceiptText },
    { href: "/shop/orders", label: "navOrders", icon: ClipboardList },
    { href: "/shop/new-order", label: "navNewOrder", icon: ShoppingCart },
    { href: "/shop/menu", label: "navMenu", icon: UtensilsCrossed },
    { href: "/shop/qr", label: "navQr", icon: QrCode },
    { href: "/shop/shifts", label: "navShifts", icon: Clock },
    { href: "/shop/reports/daily", label: "navDailyReport", icon: BarChart3 },
    { href: "/shop/reports/profit", label: "navProfitReport", icon: TrendingUp },
    { href: "/shop/kiosk", label: "navKiosk", icon: MonitorSmartphone },
    { href: "/shop/print", label: "navPrint", icon: Printer },
    { href: "/shop/products", label: "navProducts", icon: Package },
    { href: "/shop/rental", label: "navRental", icon: Gamepad2 },
    { href: "/shop/loyalty", label: "navLoyalty", icon: Gift },
    { href: "/shop/lucky-draw", label: "navLuckyDraw", icon: Gift },
    { href: "/shop", label: "navDashboard", icon: LayoutDashboard },
    { href: "/shop/notifications", label: "navNotifications", icon: Bell },
    // Overflow (periodic → setup → rare)
    { href: "/shop/customers", label: "navCustomers", icon: Users },
    { href: "/shop/riders", label: "navRiders", icon: Bike },
    { href: "/shop/reviews", label: "navReviews", icon: Star },
    { href: "/shop/analytics", label: "navAnalytics", icon: BarChart3 },
    { href: "/shop/promote", label: "navPromote", icon: Megaphone },
    { href: "/shop/credit", label: "navCredit", icon: Wallet },
    { href: "/shop/branches", label: "navBranches", icon: Building2 },
    { href: "/shop/staff", label: "navStaff", icon: UserCog },
    { href: "/shop/settings", label: "navSettings", icon: Settings },
    { href: "/shop/security", label: "navSecurity", icon: ShieldAlert },
    { href: "/shop/guides", label: "navGuides", icon: BookOpenCheck },
    { href: "/shop/contact", label: "navContactAdmin", icon: LifeBuoy },
  ],
  admin: [
    // Primary: shop management + credit top-up approval are the daily admin tasks.
    { href: "/admin", label: "navOverview", icon: LayoutDashboard },
    { href: "/admin/shops", label: "navShops", icon: Store },
    { href: "/admin/credit", label: "navCredit", icon: Wallet },
    { href: "/admin/notifications", label: "navNotifications", icon: Bell },
    // Overflow
    { href: "/admin/contacts", label: "navContacts", icon: MessageSquare },
    { href: "/admin/reviews", label: "navReviews", icon: Star },
    { href: "/admin/analytics", label: "navAnalytics", icon: BarChart3 },
    { href: "/admin/leads", label: "navLeads", icon: MapPinned },
    { href: "/admin/security", label: "navSecurity", icon: ShieldAlert },
    { href: "/admin/users", label: "navUsers", icon: Users },
    { href: "/admin/login-links", label: "navLoginLinks", icon: KeyRound },
    { href: "/admin/settings", label: "navPlatformSettings", icon: Settings },
  ],
  staff: [
    { href: "/staff/pos", label: "navPos", icon: ReceiptText, staffPermission: "pos_sell" },
    {
      href: "/rental/attendant",
      label: "navRentalBoard",
      icon: Gamepad2,
      staffPermission: "rental_manage",
    },
    {
      href: "/staff/orders",
      label: "navOrders",
      icon: ClipboardList,
      staffAnyPermission: ["pos_sell", "pos_refund", "pos_shift", "credit_collect"],
    },
    {
      href: "/staff/collect",
      label: "navCollect",
      icon: ScanLine,
      staffPermission: "credit_collect",
    },
    {
      href: "/staff/shifts",
      label: "navShifts",
      icon: Clock,
      staffAnyPermission: ["pos_sell", "pos_refund", "pos_shift"],
    },
    { href: "/staff", label: "navNewOrder", icon: ShoppingCart },
    { href: "/staff/loyalty", label: "navLoyalty", icon: Gift },
    { href: "/staff/customers", label: "navCustomers", icon: Users },
    { href: "/staff/notifications", label: "navNotifications", icon: Bell },
    { href: "/staff/settings", label: "navSettings", icon: Settings },
  ],
};

// Desktop sidebar order/grouping. Every item in APP_NAV_ITEMS must appear in
// exactly one section (checked by app-nav.test.ts).
export const APP_NAV_SECTIONS: Record<AppNavKey, readonly AppNavSection[]> = {
  shop: [
    {
      key: "overview",
      titleKey: "navSectionOverview",
      hrefs: ["/shop", "/shop/notifications"],
    },
    {
      key: "sales",
      titleKey: "navSectionSales",
      hrefs: [
        "/shop/pos",
        "/shop/orders",
        "/shop/new-order",
        "/shop/qr",
        "/shop/kiosk",
        "/shop/shifts",
      ],
    },
    {
      key: "catalog",
      titleKey: "navSectionCatalog",
      hrefs: [
        "/shop/menu",
        "/shop/products",
        "/shop/print",
        "/shop/rental",
        "/shop/loyalty",
        "/shop/lucky-draw",
      ],
    },
    {
      key: "customers",
      titleKey: "navSectionCustomers",
      hrefs: [
        "/shop/customers",
        "/shop/riders",
        "/shop/reviews",
        "/shop/promote",
        "/shop/analytics",
      ],
    },
    {
      key: "finance",
      titleKey: "navSectionFinance",
      hrefs: ["/shop/reports/daily", "/shop/reports/profit", "/shop/credit"],
    },
    {
      key: "settings",
      titleKey: "navSectionSettings",
      hrefs: [
        "/shop/branches",
        "/shop/staff",
        "/shop/settings",
        "/shop/security",
        "/shop/guides",
        "/shop/contact",
      ],
    },
  ],
  admin: [
    {
      key: "overview",
      titleKey: "navSectionOverview",
      hrefs: ["/admin", "/admin/notifications"],
    },
    {
      key: "platform",
      titleKey: "navSectionPlatform",
      hrefs: [
        "/admin/shops",
        "/admin/credit",
        "/admin/contacts",
        "/admin/leads",
        "/admin/reviews",
        "/admin/analytics",
      ],
    },
    {
      key: "system",
      titleKey: "navSectionSystem",
      hrefs: [
        "/admin/security",
        "/admin/users",
        "/admin/login-links",
        "/admin/settings",
      ],
    },
  ],
  staff: [
    {
      key: "sales",
      titleKey: "navSectionSales",
      hrefs: [
        "/staff/pos",
        "/staff",
        "/rental/attendant",
        "/staff/orders",
        "/staff/collect",
        "/staff/shifts",
      ],
    },
    {
      key: "customers",
      titleKey: "navSectionCustomers",
      hrefs: ["/staff/loyalty", "/staff/customers"],
    },
    {
      key: "settings",
      titleKey: "navSectionStaffSettings",
      hrefs: ["/staff/notifications", "/staff/settings"],
    },
  ],
};

/** Visible nav links for a shell, in mobile tab order. */
export function resolveAppNav(
  nav: AppNavKey,
  options: AppNavOptions = {},
): AppNavItem[] {
  const {
    hideAdminNav = false,
    hideCreditNav = false,
    showPrint = false,
    showRetail = false,
    showRental = false,
    showLuckyDraw = false,
    staffPermissions = [],
  } = options;

  return APP_NAV_ITEMS[nav].filter((item) => {
    if (nav === "staff") {
      if (item.staffPermission) {
        return staffPermissions.includes(item.staffPermission);
      }
      if (item.staffAnyPermission) {
        return item.staffAnyPermission.some((p) =>
          staffPermissions.includes(p),
        );
      }
    }
    if (!showPrint && item.href === "/shop/print") return false;
    if (!showRetail && item.href === "/shop/products") return false;
    if (!showRental && item.href === "/shop/rental") return false;
    if (!showLuckyDraw && item.href === "/shop/lucky-draw") return false;
    if (hideCreditNav && item.href === "/shop/credit") return false;
    if (hideAdminNav && item.href === "/admin/settings") return false;
    return true;
  });
}

export interface ResolvedAppNavSection {
  key: string;
  titleKey: AppNavSectionLabelKey;
  items: AppNavItem[];
}

/** Visible nav grouped for the desktop sidebar (empty sections omitted). */
export function resolveAppNavSections(
  nav: AppNavKey,
  options: AppNavOptions = {},
): ResolvedAppNavSection[] {
  const visible = resolveAppNav(nav, options);
  const byHref = new Map(visible.map((item) => [item.href, item]));
  return APP_NAV_SECTIONS[nav].flatMap((section) => {
    const items = section.hrefs.flatMap((href) => {
      const item = byHref.get(href);
      return item ? [item] : [];
    });
    return items.length > 0
      ? [{ key: section.key, titleKey: section.titleKey, items }]
      : [];
  });
}

/** Href of the link that best matches the current path (longest prefix wins). */
export function matchActiveAppHref(
  pathname: string,
  links: readonly Pick<AppNavItem, "href">[],
): string | null {
  let best: string | null = null;
  let bestLen = -1;
  for (const link of links) {
    const isMatch =
      link.href === pathname || pathname.startsWith(link.href + "/");
    if (isMatch && link.href.length > bestLen) {
      best = link.href;
      bestLen = link.href.length;
    }
  }
  return best;
}
