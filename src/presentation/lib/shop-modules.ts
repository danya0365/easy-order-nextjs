/**
 * Routes that own a dedicated module shell (their own module nav + back link to
 * the main shop shell). The global shop tab bar is hidden on these paths so the
 * module's nav is the single navigation chrome.
 */
export const SHOP_MODULE_PREFIXES = ["/shop/rental"] as const;

export function isShopModulePath(pathname: string): boolean {
  return SHOP_MODULE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
  );
}
