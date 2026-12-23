import test from "node:test";
import assert from "node:assert/strict";

import { isShopModulePath } from "./shop-modules";

test("isShopModulePath matches module routes and their subpaths only", () => {
  assert.equal(isShopModulePath("/shop/rental"), true);
  assert.equal(isShopModulePath("/shop/rental/bookings"), true);
  assert.equal(isShopModulePath("/shop/rental/resources"), true);
  assert.equal(isShopModulePath("/shop/rental/settings"), true);
  assert.equal(isShopModulePath("/shop/rentalx"), false);
  assert.equal(isShopModulePath("/shop"), false);
  assert.equal(isShopModulePath("/shop/orders"), false);
});
