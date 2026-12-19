import assert from "node:assert/strict";
import test from "node:test";

import { isPrintEffective } from "./print-gates";
import type { Shop } from "../entities";

function shopWith(overrides: Partial<Shop>): Shop {
  return {
    printAllowedByAdmin: true,
    printEnabled: false,
    ...overrides,
  } as Shop;
}

test("print effective only when admin allows and shop enables", () => {
  assert.equal(isPrintEffective(shopWith({ printAllowedByAdmin: true, printEnabled: true })), true);
  assert.equal(isPrintEffective(shopWith({ printAllowedByAdmin: true, printEnabled: false })), false);
  assert.equal(isPrintEffective(shopWith({ printAllowedByAdmin: false, printEnabled: true })), false);
  assert.equal(isPrintEffective(shopWith({ printAllowedByAdmin: false, printEnabled: false })), false);
});
