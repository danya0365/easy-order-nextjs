import test from "node:test";
import assert from "node:assert/strict";

import {
  APP_NAV_ITEMS,
  APP_NAV_SECTIONS,
  matchActiveAppHref,
  resolveAppNav,
  resolveAppNavSections,
  type AppNavKey,
} from "./app-nav";

const NAV_KEYS: AppNavKey[] = ["shop", "admin", "staff"];

test("app-nav: every nav item belongs to exactly one sidebar section", () => {
  for (const nav of NAV_KEYS) {
    const itemHrefs = APP_NAV_ITEMS[nav].map((item) => item.href);
    const sectionHrefs = APP_NAV_SECTIONS[nav].flatMap((s) => s.hrefs);
    assert.equal(new Set(itemHrefs).size, itemHrefs.length, `${nav}: duplicate item`);
    assert.equal(new Set(sectionHrefs).size, sectionHrefs.length, `${nav}: duplicate section href`);
    assert.deepEqual(
      [...sectionHrefs].sort(),
      [...itemHrefs].sort(),
      `${nav}: section hrefs must cover all items`,
    );
  }
});

test("app-nav: shop options hide gated modules and credit nav", () => {
  const defaults = resolveAppNav("shop", {
    showPrint: true,
    showRetail: true,
    showRental: true,
    showLuckyDraw: true,
  }).map((item) => item.href);
  assert.ok(defaults.includes("/shop/print"));
  assert.ok(defaults.includes("/shop/products"));
  assert.ok(defaults.includes("/shop/rental"));
  assert.ok(defaults.includes("/shop/lucky-draw"));
  assert.ok(defaults.includes("/shop/credit"));

  const gated = resolveAppNav("shop", {
    hideCreditNav: true,
    showPrint: true,
    showRetail: false,
    showRental: false,
    showLuckyDraw: false,
  }).map((item) => item.href);
  assert.ok(gated.includes("/shop/print"));
  assert.ok(!gated.includes("/shop/products"));
  assert.ok(!gated.includes("/shop/rental"));
  assert.ok(!gated.includes("/shop/lucky-draw"));
  assert.ok(!gated.includes("/shop/credit"));
});

test("app-nav: staff items follow granted permissions", () => {
  const posOnly = resolveAppNav("staff", {
    staffPermissions: ["pos_sell"],
  }).map((item) => item.href);
  assert.deepEqual(posOnly, ["/staff/pos", "/staff/orders", "/staff/shifts", "/staff", "/staff/loyalty", "/staff/customers", "/staff/notifications", "/staff/settings"]);
  assert.ok(!posOnly.includes("/rental/attendant"));
  assert.ok(!posOnly.includes("/staff/collect"));

  const creditCollectOnly = resolveAppNav("staff", {
    staffPermissions: ["credit_collect"],
  }).map((item) => item.href);
  assert.ok(creditCollectOnly.includes("/staff/collect"));
  assert.ok(creditCollectOnly.includes("/staff/orders"));
  assert.ok(!creditCollectOnly.includes("/staff/pos"));

  const rentalOnly = resolveAppNav("staff", {
    staffPermissions: ["rental_manage"],
  }).map((item) => item.href);
  assert.ok(rentalOnly.includes("/rental/attendant"));
  assert.ok(!rentalOnly.includes("/staff/pos"));
});

test("app-nav: admin settings hidden when requested", () => {
  const visible = resolveAppNav("admin").map((item) => item.href);
  assert.ok(visible.includes("/admin/settings"));
  const hidden = resolveAppNav("admin", { hideAdminNav: true }).map(
    (item) => item.href,
  );
  assert.ok(!hidden.includes("/admin/settings"));
});

test("app-nav: sections drop empty groups after filtering", () => {
  const sections = resolveAppNavSections("staff", {
    staffPermissions: ["pos_sell"],
  });
  const hrefs = sections.flatMap((s) => s.items.map((item) => item.href));
  assert.ok(!hrefs.includes("/rental/attendant"));
  for (const section of sections) assert.ok(section.items.length > 0);
});

test("app-nav: longest-prefix active match", () => {
  const links = APP_NAV_ITEMS.shop;
  assert.equal(matchActiveAppHref("/shop", links), "/shop");
  assert.equal(matchActiveAppHref("/shop/orders", links), "/shop/orders");
  assert.equal(matchActiveAppHref("/shop/reports/daily", links), "/shop/reports/daily");
  assert.equal(matchActiveAppHref("/shop/rental/bookings", links), "/shop/rental");
});
