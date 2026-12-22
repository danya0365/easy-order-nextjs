import { test, expect } from "@playwright/test";

const OWNER_EMAIL = "owner@demo.easyorder.test";
const OWNER_PASSWORD = "password123";
const PRODUCT_NAME = "น้ำเปล่า E2E";

async function loginAsOwner(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.locator("#email").fill(OWNER_EMAIL);
  await page.locator('form button[type="submit"]').click();
  // Demo owner has no LINE link → the login flow falls back to password.
  await page.locator("#password").waitFor({ state: "visible" });
  await page.locator("#password").fill(OWNER_PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/shop(\/|$)/);
}

test("retail: enable module, create product, sell at counter, deduct stock, view ledger", async ({
  page,
}) => {
  await loginAsOwner(page);

  // 1) Enable the retail module in settings.
  await page.goto("/shop/settings");
  const retailForm = page.locator("form", {
    has: page.locator('input[name="retailEnabled"]'),
  });
  await expect(retailForm).toBeVisible();
  await retailForm.locator('input[name="retailEnabled"]').check();
  await retailForm.getByRole("button", { name: "บันทึก" }).click();
  await expect(page.getByRole("link", { name: "เปิดหน้าสินค้าปลีก" })).toBeVisible();

  // 2) Create a product with initial stock 5.
  await page.goto("/shop/products");
  await expect(page.getByRole("heading", { name: "สินค้าปลีก" })).toBeVisible();
  await page.getByRole("button", { name: "เพิ่มสินค้า" }).click();
  const addForm = page.locator("form", {
    has: page.locator('input[name="name"]'),
  });
  await addForm.locator('input[name="name"]').fill(PRODUCT_NAME);
  await addForm.locator('input[name="category"]').fill("น้ำดื่ม");
  await addForm.locator('input[name="priceBaht"]').fill("10");
  await addForm.locator('input[name="stockQty"]').fill("5");
  await addForm.locator('input[name="lowStockThreshold"]').fill("2");
  await addForm.getByRole("button", { name: "บันทึก" }).click();

  await expect(page.getByText(PRODUCT_NAME)).toBeVisible();
  await expect(page.getByText(/คงเหลือ:\s*5\s*ชิ้น/)).toBeVisible();

  // 3) Sell one unit at the counter via the POS order screen.
  await page.goto("/shop/new-order");
  await expect(page.getByRole("heading", { name: "เปิดออเดอร์ให้ลูกค้า" })).toBeVisible();
  const productRow = page.locator("li", { hasText: PRODUCT_NAME });
  await expect(productRow).toBeVisible();
  await productRow.getByRole("button", { name: "เพิ่ม" }).click();
  await page.getByRole("button", { name: "เงินสด" }).click();
  await page.getByRole("button", { name: "เปิดออเดอร์" }).click();
  await expect(page.getByText(/เปิดออเดอร์แล้ว/)).toBeVisible();
  await expect(page.getByText(/รวม ฿10\.00/)).toBeVisible();

  // 4) Stock was deducted atomically.
  await page.goto("/shop/products");
  await expect(page.getByText(/คงเหลือ:\s*4\s*ชิ้น/)).toBeVisible();

  // 5) Ledger shows the sale movement.
  await page.goto("/shop/products/movements");
  await expect(page.getByText(PRODUCT_NAME).first()).toBeVisible();
  await expect(page.getByText("ขาย", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("-1", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/คงเหลือ 4/).first()).toBeVisible();

  // 6) Restock through the UI (purchase +3) and verify the new balance.
  await page.goto("/shop/products");
  await page.getByRole("button", { name: "ปรับสต็อก" }).click();
  const adjustForm = page.locator("form", {
    has: page.locator('select').filter({ has: page.locator('option[value="purchase"]') }),
  });
  await adjustForm.locator("select").selectOption("purchase");
  await adjustForm.locator('input[placeholder="จำนวน"]').fill("3");
  await adjustForm.getByRole("button", { name: "บันทึกสต็อก" }).click();
  await expect(page.getByText(/คงเหลือ:\s*7\s*ชิ้น/)).toBeVisible();
});
