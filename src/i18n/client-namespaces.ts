/**
 * Message namespaces shipped to the browser, PER ROUTE GROUP. Serialising the
 * whole client catalog (~140 KB) into every page's HTML + RSC payload was a large
 * share of per-request CPU, so each route-group layout wraps its subtree in a
 * NextIntlClientProvider with only what its client components use. The root
 * layout ships BASE only. `client-namespaces.test.ts` traces the imports of every
 * group and fails if a client component's `useTranslations("ns")` isn't covered.
 *
 * Nested providers REPLACE (not merge) messages, so every group includes BASE.
 */
export const BASE_NAMESPACES = ["common", "error", "layout", "theme"] as const;

export const GROUP_NAMESPACES = {
  auth: ["auth", "admin"],
  kiosk: ["kiosk", "menuOptions", "print", "rental"],
  platform: ["admin", "adminConfig", "adminUsers", "analytics", "auth", "channels", "credit", "leads", "loyalty", "promotions", "reviews"],
  public: ["map", "auth"],
  rider: ["rider"],
  shop: [
    "admin", "analytics", "auth", "billing", "channels", "credit", "customerDetail", "customersCrm", "kiosk", "loyalty", "luckyDraw", "map",
    "menu", "menuBulk", "menuOptions", "order", "pos", "print", "promote", "promotions", "publicMenu", "qrHub", "rental", "retail", "reviews", "rider", "shift", "shop", "shopPages",
    "tabs",
  ],
  shopCustomer: ["loyalty", "luckyDraw", "map", "menuOptions", "order", "print", "publicMenu", "rental", "reviews", "shop", "shopPages"],
  staff: ["auth", "channels", "customerDetail", "customersCrm", "loyalty", "menuOptions", "order", "pos", "retail", "shift", "shop", "shopPages", "tabs"],
  rentalFocus: ["rental"],
  kdsFocus: ["order", "rider"],
  printFocus: ["print"],
} as const;

export type ClientGroup = keyof typeof GROUP_NAMESPACES;

/** Route-group folders (one group can own several, e.g. main shell + focus mode). */
export const GROUP_DIRS: Record<ClientGroup, string[]> = {
  auth: ["(auth)"],
  kiosk: ["(kiosk)"],
  platform: ["(platform)"],
  public: ["(public)"],
  rider: ["(rider)"],
  shop: ["(shop)"],
  shopCustomer: ["(shop-customer)", "(shop-customer-focus)"],
  staff: ["(staff)", "(staff-focus)"],
  rentalFocus: ["(rental-focus)"],
  kdsFocus: ["(kds-focus)"],
  printFocus: ["(print-focus)"],
};
