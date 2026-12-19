/**
 * CSV formatter for the customer-credit aging export (`/api/shop/tabs/export`).
 * One row per open tab bill. Pure so the spreadsheet escaping and number
 * formatting can be unit-tested without a DB.
 */

import type { AgingBucket } from "./credit-tab";
import type { CreditAccountStatus } from "./credit-tab";

export interface TabExportRow {
  customerName: string;
  phone: string;
  publicCode: string;
  accountStatus: CreditAccountStatus;
  orderNo: number;
  createdAt: string;
  dueAt: string | null;
  totalSatang: number;
  paidSatang: number;
  outstandingSatang: number;
  overdue: boolean;
  aging: AgingBucket;
}

function csvCell(v: string | number | null): string {
  let s = v == null ? "" : String(v);
  // Neutralize spreadsheet formula injection (same rule as the CRM export).
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function thb(satang: number): string {
  return (satang / 100).toFixed(2);
}

export function toTabsCsv(rows: TabExportRow[]): string {
  const header = [
    "customer",
    "phone",
    "member_code",
    "account_status",
    "bill_no",
    "order_date",
    "due_date",
    "bill_total_thb",
    "paid_thb",
    "outstanding_thb",
    "overdue",
    "aging",
  ];
  const lines = rows.map((r) =>
    [
      r.customerName,
      r.phone,
      r.publicCode,
      r.accountStatus,
      r.orderNo,
      r.createdAt,
      r.dueAt ?? "",
      thb(r.totalSatang),
      thb(r.paidSatang),
      thb(r.outstandingSatang),
      r.overdue ? "yes" : "no",
      r.aging,
    ]
      .map(csvCell)
      .join(","),
  );
  // BOM so Excel opens Thai correctly.
  return "\uFEFF" + [header.join(","), ...lines].join("\r\n") + "\r\n";
}
