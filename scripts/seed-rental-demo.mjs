#!/usr/bin/env node
// Local demo seeder for the PS5 rental module.
// Seeds rental resources + history (settled/cancelled) + currently active sessions
// for the `demo` shop in local.db. Rows are prefixed `seed_rental_` so re-running
// replaces only this simulated data.
//
//   node scripts/seed-rental-demo.mjs
import { createClient } from "@libsql/client";

const db = createClient({
  url: process.env.TURSO_DATABASE_URL || "file:./local.db",
  authToken: process.env.TURSO_AUTH_TOKEN || undefined,
});

const one = async (sql, args = []) =>
  (await db.execute({ sql, args })).rows[0];
const run = async (sql, args = []) => db.execute({ sql, args });

const shop = await one("select * from shops where slug = 'demo'");
if (!shop) {
  console.error("demo shop not found");
  process.exit(2);
}
const SHOP = shop.id;
const owner = await one(
  "select id from users where shop_id = ? and role = 'shop_owner' limit 1",
  [SHOP],
);
const OWNER = owner?.id ?? null;

// ---------- reset previous simulated rental rows ----------
await run("delete from customer_credit_ledger where idempotency_key like 'charge:seed_rental_%'");
await run("delete from order_items where order_id like 'seed_rental_%'");
await run("delete from rental_sessions where id like 'seed_rental_%'");
await run("delete from orders where id like 'seed_rental_%'");
await run("delete from rental_resources where id like 'seed_rental_%'");
await run("delete from customer_credit_accounts where id like 'seed_rental_%'");
await run("delete from customers where id like 'seed_rental_%'");

// Enable the module + PromptPay target so the board/settle UI is fully usable.
await run(
  "update shops set rental_allowed_by_admin = 1, rental_enabled = 1, promptpay_target = case when coalesce(promptpay_target,'') = '' then '0812345678' else promptpay_target end where id = ?",
  [SHOP],
);

const now = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();

// ---------- billing helper (mirrors domain/services/rental-billing.ts) ----------
function quote({ startedAt, endedAt, plannedEndAt, rate, overtimeRate, unit, min, grace }) {
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  const duration = Math.ceil((end - start) / MIN);
  const graceApplied = Math.min(grace, duration);
  const effective = Math.max(0, duration - graceApplied);
  let plannedMin = null;
  if (plannedEndAt) {
    const p = Date.parse(plannedEndAt);
    if (p > start) plannedMin = Math.ceil((p - start) / MIN);
  }
  const regularRaw = plannedMin === null ? effective : Math.min(effective, plannedMin);
  const overtimeRaw = plannedMin === null ? 0 : Math.max(0, effective - plannedMin);
  const round = (m) => Math.ceil(Math.max(0, m) / unit) * unit;
  const regular = Math.max(min, round(regularRaw));
  const overtime = round(overtimeRaw);
  const charge = (m, r) => (m <= 0 || r <= 0 ? 0 : Math.ceil((m * r) / 60));
  const regularCharge = charge(regular, rate);
  const overtimeCharge = charge(overtime, overtimeRate ?? rate);
  return { duration, charge: regularCharge + overtimeCharge };
}

// ---------- customers ----------
const customers = [
  { id: "seed_rental_c1", name: "คุณฟ้า", phone: "0891112233" },
  { id: "seed_rental_c2", name: "คุณนนท์", phone: "0892223344" },
  { id: "seed_rental_c3", name: "คุณมีน", phone: "0893334455" },
  { id: "seed_rental_c4", name: "คุณเจน", phone: "0894445566" },
  { id: "seed_rental_c5", name: "คุณบีม", phone: "0895556677" },
];
for (const [i, c] of customers.entries()) {
  await run(
    `insert into customers (id, shop_id, phone, display_name, public_code, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?)`,
    [c.id, SHOP, c.phone, c.name, `SEEDRENTAL${i + 1}`, iso(now - 30 * DAY), iso(now - 30 * DAY)],
  );
}
const C = Object.fromEntries(customers.map((c) => [c.id, c]));

// ---------- resources ----------
const resources = [
  {
    id: "seed_rental_r1", name: "PS5 เครื่อง 1", kind: "ps5", rate: 10000,
    overtime: 15000, unit: 60, min: 60, grace: 5, sort: 1,
  },
  {
    id: "seed_rental_r2", name: "PS5 เครื่อง 2", kind: "ps5", rate: 10000,
    overtime: 15000, unit: 60, min: 60, grace: 5, sort: 2,
  },
  {
    id: "seed_rental_r3", name: "PS5 เครื่อง 3", kind: "ps5", rate: 8000,
    overtime: null, unit: 30, min: 60, grace: 0, sort: 3,
  },
  {
    id: "seed_rental_r4", name: "Nintendo Switch", kind: "other", rate: 6000,
    overtime: null, unit: 60, min: 60, grace: 0, sort: 4,
  },
];
for (const r of resources) {
  await run(
    `insert into rental_resources
      (id, shop_id, name, kind, hourly_rate_satang, overtime_rate_satang,
       billing_unit_minutes, minimum_minutes, grace_minutes, is_active, sort_order, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
    [r.id, SHOP, r.name, r.kind, r.rate, r.overtime, r.unit, r.min, r.grace, r.sort, iso(now - 30 * DAY), iso(now - 30 * DAY)],
  );
}
const R = Object.fromEntries(resources.map((r) => [r.id, r]));

// Track daily order numbers like the real repo (per-shop per Bangkok day).
const bkkDay = (ms) => new Date(ms + 7 * HOUR).toISOString().slice(0, 10);
const dayCounters = new Map();
const nextOrderNo = (ms) => {
  const d = bkkDay(ms);
  const n = (dayCounters.get(d) ?? 0) + 1;
  dayCounters.set(d, n);
  return n;
};

async function insertSession(s) {
  await run(
    `insert into rental_sessions
      (id, shop_id, resource_id, customer_id, customer_name, customer_phone, status,
       rate_snapshot_satang, overtime_rate_snapshot_satang, billing_unit_minutes_snapshot,
       minimum_minutes_snapshot, grace_minutes_snapshot, planned_end_at, started_at, ended_at,
       duration_minutes, charge_satang, note, order_id, performed_by, created_at, updated_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      s.id, SHOP, s.resourceId, s.customerId ?? null, s.customerName ?? null,
      s.customerPhone ?? null, s.status, s.rate, s.overtime ?? null, s.unit,
      s.min, s.grace, s.plannedEndAt ?? null, s.startedAt, s.endedAt ?? null,
      s.durationMinutes ?? null, s.chargeSatang ?? null, s.note ?? null,
      s.orderId ?? null, OWNER, s.startedAt, s.endedAt ?? s.startedAt,
    ],
  );
}

// ---------- settled / cancelled history ----------
const history = [
  { id: "seed_rental_h1", res: "seed_rental_r1", cust: "seed_rental_c4", startAgo: 26 * HOUR, durationMin: 120, plannedMin: 120, method: "cash", note: "เล่น EA FC" },
  { id: "seed_rental_h2", res: "seed_rental_r2", cust: null, name: "ลูกค้าทั่วไป", phone: "0890000001", startAgo: 27 * HOUR, durationMin: 75, plannedMin: 60, method: "promptpay_qr", note: "เล่น Tekken" },
  { id: "seed_rental_h3", res: "seed_rental_r3", cust: "seed_rental_c1", startAgo: 2 * DAY + 3 * HOUR, durationMin: 65, plannedMin: 60, method: "cash" },
  { id: "seed_rental_h4", res: "seed_rental_r4", cust: "seed_rental_c2", startAgo: 3 * DAY + 2 * HOUR, durationMin: 90, plannedMin: 90, method: "promptpay_qr", note: "Mario Kart" },
  { id: "seed_rental_h5", res: "seed_rental_r1", cust: "seed_rental_c5", startAgo: 4 * DAY + 5 * HOUR, durationMin: 180, plannedMin: 180, method: "tab", note: "ลงบัญชี" },
  { id: "seed_rental_h6", res: "seed_rental_r2", cust: null, name: "ลูกค้าทั่วไป", phone: "0890000002", startAgo: 5 * DAY + 4 * HOUR, durationMin: 55, plannedMin: 60, method: "cash" },
  { id: "seed_rental_h7", res: "seed_rental_r1", cust: "seed_rental_c4", startAgo: 6 * DAY + 6 * HOUR, durationMin: 90, plannedMin: 60, method: "cash", note: "ต่อเวลา 30 นาที" },
  { id: "seed_rental_h8", res: "seed_rental_r3", cust: "seed_rental_c3", startAgo: 7 * DAY + 2 * HOUR, durationMin: 150, plannedMin: 150, method: "promptpay_qr" },
  { id: "seed_rental_h9", res: "seed_rental_r1", cust: null, name: "ลูกค้าทั่วไป", phone: "0890000003", startAgo: 4 * HOUR, durationMin: 90, plannedMin: 60, method: "cash" },
];

let tabOrder = null;
for (const [i, h] of history.entries()) {
  const r = R[h.res];
  const startedMs = now - h.startAgo;
  const endedMs = startedMs + h.durationMin * MIN;
  const plannedEndAt = iso(startedMs + h.plannedMin * MIN);
  const startedAt = iso(startedMs);
  const endedAt = iso(endedMs);
  const q = quote({
    startedAt, endedAt, plannedEndAt,
    rate: r.rate, overtimeRate: r.overtime, unit: r.unit, min: r.min, grace: r.grace,
  });
  const cust = h.cust ? C[h.cust] : null;
  const customerName = cust?.name ?? h.name ?? null;
  const customerPhone = cust?.phone ?? h.phone ?? null;
  const orderId = `seed_rental_ord_${i + 1}`;
  const sessionId = h.id;
  const orderNo = nextOrderNo(endedMs);
  const isTab = h.method === "tab";
  const dueAt = isTab ? iso(endedMs + 7 * DAY) : null;

  await run(
    `insert into orders
      (id, shop_id, order_no, sale_type, status, payment_method, payment_status, channel,
       fulfillment_type, subtotal_satang, total_satang, deposit_satang, note,
       customer_id, customer_name, customer_phone, performed_by, paid_at, due_at,
       ready_at, completed_at, created_at, updated_at)
     values (?, ?, ?, 'rental', 'completed', ?, ?, 'counter', 'pickup', ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      orderId, SHOP, orderNo, h.method, isTab ? "unpaid" : "paid",
      q.charge, q.charge, h.note ?? null,
      h.cust ?? null, customerName, customerPhone, OWNER,
      isTab ? null : endedAt, dueAt, endedAt, endedAt, endedAt, endedAt,
    ],
  );

  const metadata = {
    sessionId,
    resourceId: r.id,
    resourceName: r.name,
    startedAt,
    endedAt,
    plannedEndAt,
    minutes: q.duration,
    durationMinutes: q.duration,
    rateSatangPerHour: r.rate,
    overtimeRateSatangPerHour: r.overtime,
    billingUnitMinutes: r.unit,
    minimumMinutes: r.min,
    graceMinutes: r.grace,
    chargeSatang: q.charge,
  };
  await run(
    `insert into order_items
      (id, order_id, shop_id, menu_item_id, line_kind, ref_id, metadata_json,
       name_snapshot, unit_price_satang, quantity, line_total_satang, bonus_points_snapshot, options_json)
     values (?, ?, ?, null, 'rental', ?, ?, ?, ?, 1, ?, 0, null)`,
    [
      `seed_rental_item_${i + 1}`, orderId, SHOP, sessionId, JSON.stringify(metadata),
      `ค่าเช่า ${r.name} (${q.duration} นาที)`, q.charge, q.charge,
    ],
  );

  await insertSession({
    id: sessionId,
    resourceId: r.id,
    customerId: h.cust ?? null,
    customerName,
    customerPhone,
    status: "ended",
    rate: r.rate,
    overtime: r.overtime,
    unit: r.unit,
    min: r.min,
    grace: r.grace,
    plannedEndAt,
    startedAt,
    endedAt,
    durationMinutes: q.duration,
    chargeSatang: q.charge,
    note: h.note ?? null,
    orderId,
  });

  if (isTab) tabOrder = { orderId, charge: q.charge, customerId: h.cust, endedMs, note: h.note };
}

// Credit account + ledger for the tab history order (คุณบีม).
if (tabOrder) {
  const openedAt = iso(now - 20 * DAY);
  await run(
    `insert into customer_credit_accounts
      (id, shop_id, customer_id, status, credit_limit_satang, due_days, outstanding_satang,
       note, opened_by, opened_at, created_at, updated_at, auto_increase_enabled, on_time_streak)
     values ('seed_rental_acc_1', ?, ?, 'active', 100000, 7, ?, 'บัญชีเครดิตเดโม', ?, ?, ?, ?, 0, 0)`,
    [SHOP, tabOrder.customerId, tabOrder.charge, OWNER, openedAt, openedAt, openedAt],
  );
  await run(
    `insert into customer_credit_ledger
      (id, shop_id, customer_id, kind, amount_satang, balance_after_satang, order_id,
       payment_id, idempotency_key, note, actor_user_id, created_at)
     values ('seed_rental_led_1', ?, ?, 'charge', ?, ?, ?, null, ?, ?, ?, ?)`,
    [
      SHOP, tabOrder.customerId, tabOrder.charge, tabOrder.charge, tabOrder.orderId,
      `charge:${tabOrder.orderId}`, `ลงบัญชีค่าเช่า PS5 เครื่อง 1`, OWNER, iso(tabOrder.endedMs),
    ],
  );
}

// Cancelled session (before use) — no charge, no order.
{
  const r = R["seed_rental_r2"];
  const startedMs = now - 50 * HOUR;
  await insertSession({
    id: "seed_rental_h10",
    resourceId: r.id,
    customerId: "seed_rental_c4",
    customerName: C["seed_rental_c4"].name,
    customerPhone: C["seed_rental_c4"].phone,
    status: "cancelled",
    rate: r.rate,
    overtime: r.overtime,
    unit: r.unit,
    min: r.min,
    grace: r.grace,
    plannedEndAt: iso(startedMs + 60 * MIN),
    startedAt: iso(startedMs),
    endedAt: iso(startedMs + 4 * MIN),
    durationMinutes: 0,
    chargeSatang: 0,
    note: "ลูกค้ายกเลิกก่อนเล่น",
  });
}

// ---------- ended but unsettled (awaiting payment) ----------
{
  const r = R["seed_rental_r3"];
  const startedMs = now - 190 * MIN;
  const endedMs = startedMs + 65 * MIN;
  const q = quote({
    startedAt: iso(startedMs),
    endedAt: iso(endedMs),
    plannedEndAt: iso(startedMs + 60 * MIN),
    rate: r.rate, overtimeRate: r.overtime, unit: r.unit, min: r.min, grace: r.grace,
  });
  await insertSession({
    id: "seed_rental_unsettled1",
    resourceId: r.id,
    customerId: "seed_rental_c3",
    customerName: C["seed_rental_c3"].name,
    customerPhone: C["seed_rental_c3"].phone,
    status: "ended",
    rate: r.rate,
    overtime: r.overtime,
    unit: r.unit,
    min: r.min,
    grace: r.grace,
    plannedEndAt: iso(startedMs + 60 * MIN),
    startedAt: iso(startedMs),
    endedAt: iso(endedMs),
    durationMinutes: q.duration,
    chargeSatang: q.charge,
    note: "รอเก็บเงิน",
  });
}

// ---------- currently active sessions ----------
{
  const r1 = R["seed_rental_r1"];
  const startedMs = now - 25 * MIN;
  await insertSession({
    id: "seed_rental_active1",
    resourceId: r1.id,
    customerId: "seed_rental_c1",
    customerName: C["seed_rental_c1"].name,
    customerPhone: C["seed_rental_c1"].phone,
    status: "active",
    rate: r1.rate, overtime: r1.overtime, unit: r1.unit, min: r1.min, grace: r1.grace,
    plannedEndAt: iso(startedMs + 60 * MIN),
    startedAt: iso(startedMs),
    note: "เล่น EA FC",
  });

  const r2 = R["seed_rental_r2"];
  const started2 = now - 95 * MIN;
  await insertSession({
    id: "seed_rental_active2",
    resourceId: r2.id,
    customerId: "seed_rental_c2",
    customerName: C["seed_rental_c2"].name,
    customerPhone: C["seed_rental_c2"].phone,
    status: "active",
    rate: r2.rate, overtime: r2.overtime, unit: r2.unit, min: r2.min, grace: r2.grace,
    plannedEndAt: iso(started2 + 60 * MIN),
    startedAt: iso(started2),
    note: "เล่น Tekken (เลยเวลา)",
  });
}

const summary = await db.execute(
  `select status, count(*) as n from rental_sessions where shop_id = ? and id like 'seed_rental_%' group by status`,
  [SHOP],
);
const orders = await db.execute(
  `select count(*) as n from orders where shop_id = ? and id like 'seed_rental_%'`,
  [SHOP],
);
console.log("seeded rental demo:", summary.rows, "orders:", orders.rows[0]?.n);
