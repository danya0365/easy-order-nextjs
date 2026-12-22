import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  crossedLowStock,
  isLowStock,
  isProductSellable,
  isRetailEffective,
  stockAfter,
} from "./retail";

describe("retail domain", () => {
  it("module gate requires admin allow AND shop enabled", () => {
    assert.equal(isRetailEffective({ retailAllowedByAdmin: true, retailEnabled: true }), true);
    assert.equal(isRetailEffective({ retailAllowedByAdmin: true, retailEnabled: false }), false);
    assert.equal(isRetailEffective({ retailAllowedByAdmin: false, retailEnabled: true }), false);
  });

  it("sellable: inactive is never sellable; untracked ignores stock", () => {
    assert.equal(isProductSellable({ isActive: false, trackStock: false, stockQty: 10 }), false);
    assert.equal(isProductSellable({ isActive: true, trackStock: false, stockQty: 0 }), true);
    assert.equal(isProductSellable({ isActive: true, trackStock: true, stockQty: 1 }), true);
    assert.equal(isProductSellable({ isActive: true, trackStock: true, stockQty: 0 }), false);
  });

  it("stockAfter applies signed delta and rejects going below zero", () => {
    assert.equal(stockAfter(10, -3), 7);
    assert.equal(stockAfter(10, 5), 15);
    assert.throws(() => stockAfter(2, -3));
  });

  it("low stock only applies to tracked items and crossing is detected", () => {
    assert.equal(isLowStock({ trackStock: false, stockQty: 0, lowStockThreshold: 5 }), false);
    assert.equal(isLowStock({ trackStock: true, stockQty: 3, lowStockThreshold: 5 }), true);
    assert.equal(isLowStock({ trackStock: true, stockQty: 6, lowStockThreshold: 5 }), false);
    assert.equal(crossedLowStock(6, 5, 5), true);
    assert.equal(crossedLowStock(5, 4, 5), false);
    assert.equal(crossedLowStock(10, 8, 5), false);
  });
});
