import { container } from "@/src/infrastructure/di/container";
import { getCrmAccess } from "@/src/infrastructure/auth/crm-access";
import { maskPhone } from "@/src/domain/services/customer-crm";
import { toTabsCsv, type TabExportRow } from "@/src/domain/services/credit-tab-csv";
import { AUDIT_ACTIONS } from "@/src/application/services/AuditLogger";
import { getClientIp } from "@/src/presentation/lib/request-ip";

/** Server-side cap for one aging export (one row per open bill). */
const EXPORT_MAX = 10_000;

/**
 * Aging report CSV: one row per open tab bill (customer, phone, due date,
 * aging bucket, outstanding). Owner-only like `/shop/tabs`. Full phone only for
 * the real shop owner; impersonating admins get masked phones.
 */
export async function GET() {
  const access = await getCrmAccess();
  if (!access || access.role !== "owner") {
    return new Response("Forbidden", { status: 403 });
  }
  const { actor, shopId, fullPhone } = access;

  const debtors = await container.customerCreditRepository.listDebtors(shopId);
  const rows: TabExportRow[] = [];
  for (const debtor of debtors) {
    const bills = await container.customerCreditRepository.listOpenBills(
      shopId,
      debtor.customer.id,
    );
    for (const bill of bills) {
      rows.push({
        customerName: debtor.customer.displayName ?? "",
        phone: fullPhone
          ? debtor.customer.phone
          : maskPhone(debtor.customer.phone),
        publicCode: debtor.customer.publicCode,
        accountStatus: debtor.account.status,
        orderNo: bill.orderNo,
        createdAt: bill.createdAt,
        dueAt: bill.dueAt,
        totalSatang: bill.totalSatang,
        paidSatang: bill.paidSatang,
        outstandingSatang: bill.outstandingSatang,
        overdue: bill.overdue,
        aging: bill.aging,
      });
      if (rows.length > EXPORT_MAX) {
        return new Response(
          `Too many rows (max ${EXPORT_MAX}); settle old bills first`,
          { status: 413 },
        );
      }
    }
  }

  await container.auditLogger.record({
    actorUserId: actor.id,
    actorRole: actor.role,
    action: AUDIT_ACTIONS.tabsExported,
    targetType: "shop",
    targetId: shopId,
    shopId,
    ip: await getClientIp(),
    metadata: { count: rows.length, fullPhone },
  });

  const date = new Date().toISOString().slice(0, 10);
  return new Response(toTabsCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tabs-aging-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
