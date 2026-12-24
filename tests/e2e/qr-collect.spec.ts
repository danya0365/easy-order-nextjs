import { test, expect, type Page } from "@playwright/test";

import { QR_FIXTURE } from "./qr-fixture-data";

async function loginAs(page: Page, email: string) {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator('form button[type="submit"]').click();
  // Seeded accounts have no LINE link → the login flow falls back to password.
  await page.locator("#password").waitFor({ state: "visible" });
  await page.locator("#password").fill(QR_FIXTURE.password);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL((url) => url.pathname === "/staff");
}

function settleForm(page: Page) {
  return page.locator('form:has(input[name="customerId"])');
}

test("QR collect: credit_collect staff scans a code, sees the open bill, and collects partial then full payment", async ({
  page,
}) => {
  await loginAs(page, QR_FIXTURE.collectorEmail);
  await page.goto("/staff/orders");

  // The dedicated nav entry is visible in the staff shell for credit_collect.
  const navLink = page.getByRole("link", { name: "รับชำระด้วย QR" });
  await expect(navLink).toBeVisible();
  await navLink.click();
  await expect(page).toHaveURL(/\/staff\/collect$/);
  await expect(
    page.getByRole("heading", { name: "รับชำระหนี้เงินเชื่อ (สแกน QR)" }),
  ).toBeVisible();

  // Manual code entry (camera scan is covered by the component/lookup flow;
  // headless E2E has no physical camera).
  await page.locator("#staff-collect-code").fill(QR_FIXTURE.billCustomer.code);
  await page.getByRole("button", { name: "ค้นหาลูกค้า" }).click();
  await expect(page).toHaveURL(
    new RegExp(
      `/staff/collect\\?code=${encodeURIComponent(QR_FIXTURE.billCustomer.code)}`,
    ),
  );

  await expect(page.getByText(QR_FIXTURE.billCustomer.name).first()).toBeVisible();
  await expect(page.getByText("บิลค้างชำระ", { exact: true })).toBeVisible();
  await expect(page.getByText("บิล #1")).toBeVisible();
  await expect(page.locator("text=฿120.00").first()).toBeVisible();
  await expect(page.getByRole("link", { name: "ดูโปรไฟล์ลูกค้า" })).toBeVisible();

  // Partial collection: 50 baht leaves 70 baht outstanding on the same bill.
  const firstForm = settleForm(page);
  await expect(firstForm.locator('input[name="amountBaht"]')).toHaveValue("120.00");
  await firstForm.locator('input[name="amountBaht"]').fill("50");
  await firstForm.locator('select[name="method"]').selectOption("cash");
  await firstForm.locator('input[name="note"]').fill("รับบางส่วน E2E");
  await firstForm.getByRole("button", { name: "บันทึกรับเงิน" }).click();

  await expect(page.getByText("บันทึกรับเงินแล้ว")).toBeVisible();
  await expect(page.locator("text=฿70.00").first()).toBeVisible();
  await expect(page.getByText("บิล #1")).toBeVisible();

  // Final collection: 70 baht closes the bill → page shows the empty state.
  const secondForm = settleForm(page);
  await expect(secondForm.locator('input[name="amountBaht"]')).toHaveValue("70.00");
  await secondForm.locator('select[name="method"]').selectOption("transfer");
  await secondForm.locator('input[name="note"]').fill("ปิดยอด E2E");
  await secondForm.getByRole("button", { name: "บันทึกรับเงิน" }).click();

  await expect(page.getByText("ไม่มีบิลค้างชำระ")).toBeVisible();
  await expect(
    page.getByText(
      `ลูกค้า ${QR_FIXTURE.billCustomer.name} ไม่มียอดค้างชำระในบัญชีเงินเชื่อของร้านนี้`,
    ),
  ).toBeVisible();
  await expect(settleForm(page)).toHaveCount(0);
});

test("QR collect: unknown code shows not found, zero-balance customer shows no outstanding", async ({
  page,
}) => {
  await loginAs(page, QR_FIXTURE.collectorEmail);

  await page.goto(`/staff/collect?code=${QR_FIXTURE.unknownCode}`);
  await expect(page.getByText("ไม่พบลูกค้าจาก QR นี้")).toBeVisible();
  await expect(settleForm(page)).toHaveCount(0);

  await page.locator("#staff-collect-code").fill(QR_FIXTURE.zeroCustomer.code);
  await page.getByRole("button", { name: "ค้นหาลูกค้า" }).click();
  await expect(page).toHaveURL(
    new RegExp(
      `/staff/collect\\?code=${encodeURIComponent(QR_FIXTURE.zeroCustomer.code)}`,
    ),
  );

  await expect(page.getByText("ไม่มีบิลค้างชำระ")).toBeVisible();
  await expect(
    page.getByText(
      `ลูกค้า ${QR_FIXTURE.zeroCustomer.name} ไม่มียอดค้างชำระในบัญชีเงินเชื่อของร้านนี้`,
    ),
  ).toBeVisible();
  await expect(settleForm(page)).toHaveCount(0);
});

test("QR collect: staff without credit_collect has no nav entry and is redirected away", async ({
  page,
}) => {
  await loginAs(page, QR_FIXTURE.cashierEmail);
  await page.goto("/staff/orders");

  await expect(
    page.getByRole("link", { name: "รับชำระด้วย QR" }),
  ).toHaveCount(0);

  await page.goto(`/staff/collect?code=${QR_FIXTURE.billCustomer.code}`);
  await expect(page).toHaveURL(/\/staff$/);
  await expect(page).not.toHaveURL(/\/staff\/collect/);
  await expect(settleForm(page)).toHaveCount(0);
});
