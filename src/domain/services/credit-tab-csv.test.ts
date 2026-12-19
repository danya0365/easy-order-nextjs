import { test } from "node:test";
import assert from "node:assert/strict";

import { toTabsCsv, type TabExportRow } from "./credit-tab-csv";

const base: TabExportRow = {
  customerName: "สมชาย",
  phone: "0812345678",
  publicCode: "C001",
  accountStatus: "active",
  orderNo: 12,
  createdAt: "2026-12-01T05:00:00.000Z",
  dueAt: "2026-12-08T16:59:59.999Z",
  totalSatang: 12000,
  paidSatang: 2000,
  outstandingSatang: 10000,
  overdue: false,
  aging: "current",
};

test("aging CSV starts with BOM + header and formats money as THB", () => {
  const csv = toTabsCsv([base]);
  assert.ok(csv.startsWith("\uFEFFcustomer,phone,member_code"));
  assert.ok(csv.includes("\r\nสมชาย,0812345678,C001,active,12,"));
  assert.ok(csv.includes(",120.00,20.00,100.00,no,current\r\n"));
});

test("aging CSV escapes quotes/commas and neutralizes formula cells", () => {
  const csv = toTabsCsv([
    {
      ...base,
      customerName: 'สมชาย "ใหญ่", สาขา 1',
      publicCode: "=HYPERLINK(1)",
      overdue: true,
      aging: "30+",
    },
  ]);
  assert.ok(csv.includes('"สมชาย ""ใหญ่"", สาขา 1"'));
  assert.ok(csv.includes("'=HYPERLINK(1)"));
  assert.ok(csv.includes(",yes,30+\r\n"));
});
