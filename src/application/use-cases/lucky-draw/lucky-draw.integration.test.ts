import { before, test } from "node:test";
import assert from "node:assert/strict";

import { migrateTestDb, seedShop } from "@/src/test/helpers";
import { container } from "@/src/infrastructure/di/container";
import type { Shop } from "@/src/domain/entities";
import { UpdateLuckyDrawModuleSettingsUseCase } from "./UpdateLuckyDrawModuleSettingsUseCase";
import { CreateLuckyDrawCampaignUseCase } from "./CreateLuckyDrawCampaignUseCase";
import { UpdateLuckyDrawCampaignUseCase } from "./UpdateLuckyDrawCampaignUseCase";
import { SetLuckyDrawCampaignStatusUseCase } from "./SetLuckyDrawCampaignStatusUseCase";
import { PreviewLuckyDrawBudgetUseCase } from "./PreviewLuckyDrawBudgetUseCase";
import { PreviewLuckyDrawEntriesUseCase } from "./PreviewLuckyDrawEntriesUseCase";
import { ExecuteLuckyDrawUseCase } from "./ExecuteLuckyDrawUseCase";
import { RunScheduledLuckyDrawsUseCase } from "./RunScheduledLuckyDrawsUseCase";
import { VoidLuckyDrawUseCase } from "./VoidLuckyDrawUseCase";
import { MarkWinnerNotifiedUseCase } from "./MarkWinnerNotifiedUseCase";
import { ClaimWinnerUseCase } from "./ClaimWinnerUseCase";
import { ForfeitExpiredWinnersUseCase } from "./ForfeitExpiredWinnersUseCase";
import { GetPublicWinnersUseCase } from "./GetPublicWinnersUseCase";
import { GetCustomerLuckyDrawOverviewUseCase } from "./GetCustomerLuckyDrawOverviewUseCase";
import { GetShopLuckyDrawCampaignUseCase, ListShopLuckyDrawCampaignsUseCase } from "./GetShopLuckyDrawCampaignUseCase";
import { LuckyDrawServiceError } from "./lucky-draw-errors";

before(async () => {
  await migrateTestDb();
});

function budget(
  overrides: Partial<{
    mode: "combined" | "per_module";
    modules: ("menu" | "product" | "print" | "rental")[];
    ratioPercent: number;
    minSatang: number;
    maxSatang: number;
    estimatedCostPercents: Record<string, number>;
    overrideReason: string | null;
  }> = {},
) {
  return {
    mode: "combined" as const,
    modules: ["menu"] as ("menu" | "product" | "print" | "rental")[],
    ratioPercent: 10,
    minSatang: 0,
    maxSatang: 0,
    ...overrides,
  };
}

function eligibility(overrides: Record<string, unknown> = {}) {
  return {
    modules: ["menu"],
    ticketBasis: "per_order",
    stepSatang: 10_000,
    maxTicketsPerCustomer: 20,
    ...overrides,
  };
}

async function luckyShop(slug: string): Promise<{ shop: Shop; ownerId: string }> {
  const seeded = await seedShop(slug);
  const shop = await new UpdateLuckyDrawModuleSettingsUseCase(
    container.shopRepository,
  ).execute(seeded.shop.id, { luckyDrawEnabled: true });
  return { shop, ownerId: seeded.ownerId };
}

function createCampaign(
  shopId: string,
  extra: Partial<{
    title: string;
    scheduleType: "manual" | "monthly";
    scheduleConfig: Record<string, unknown>;
    startsAt: string;
    endsAt: string;
    eligibilityConfig: unknown;
    budgetConfig: unknown;
    prizes: unknown[];
    claimDeadlineDays: number;
  }> = {},
) {
  const now = Date.now();
  return new CreateLuckyDrawCampaignUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
  ).execute({
    shopId,
    title: extra.title ?? "ลุ้นโชคเดือนนี้",
    description: "กติกา",
    scheduleType: extra.scheduleType ?? "manual",
    scheduleConfig: extra.scheduleConfig ?? {},
    startsAt: extra.startsAt ?? new Date(now - 3600_000).toISOString(),
    endsAt: extra.endsAt ?? new Date(now + 3600_000).toISOString(),
    eligibilityConfig: extra.eligibilityConfig ?? eligibility(),
    budgetConfig: extra.budgetConfig ?? budget(),
    claimDeadlineDays: extra.claimDeadlineDays ?? 7,
    announcePublicly: true,
    prizes: extra.prizes ?? [
      { name: "รางวัลที่ 1", quantity: 1, valueSatang: 5_000 },
      { name: "รางวัลที่ 2", quantity: 1, valueSatang: 2_000 },
    ],
    createdBy: null,
  });
}

async function activate(shopId: string, campaignId: string) {
  return new SetLuckyDrawCampaignStatusUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
  ).execute({ shopId, campaignId, action: "activate" });
}

async function paidOrder(
  shopId: string,
  extra: {
    phone?: string;
    name?: string;
    customerId?: string;
    lines?: Array<{ lineKind: "menu" | "product" | "print" | "rental"; unitPriceSatang: number; quantity?: number }>;
  } = {},
) {
  const order = await container.orderRepository.create({
    shopId,
    paymentMethod: "cash",
    customerId: extra.customerId ?? null,
    customerName: extra.name ?? null,
    customerPhone: extra.phone ?? null,
    channel: "counter",
    items: (extra.lines ?? [{ lineKind: "menu", unitPriceSatang: 20_000 }]).map(
      (l) => ({
        menuItemId: null,
        nameSnapshot: "รายการ",
        unitPriceSatang: l.unitPriceSatang,
        quantity: l.quantity ?? 1,
        lineKind: l.lineKind,
        refId: null,
      }),
    ),
  });
  return container.orderRepository.markPaid(shopId, order.id);
}

function executor() {
  return new ExecuteLuckyDrawUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
    container.orderRepository,
    container.orderPaymentRepository,
    container.productRepository,
    container.menuItemRepository,
    container.notificationService,
  );
}

function isCode(code: string) {
  return (e: unknown) => e instanceof LuckyDrawServiceError && e.code === code;
}

test("module gate + campaign lifecycle + rules lock + overlap", async () => {
  const seeded = await seedShop("ld-gate");
  // Shop toggle off → blocked.
  await assert.rejects(
    () => createCampaign(seeded.shop.id),
    isCode("module_disabled"),
  );
  // Admin allow off → cannot enable.
  await container.shopRepository.setLuckyDrawAllowedByAdmin(seeded.shop.id, false);
  await assert.rejects(
    () =>
      new UpdateLuckyDrawModuleSettingsUseCase(container.shopRepository).execute(
        seeded.shop.id,
        { luckyDrawEnabled: true },
      ),
    isCode("module_disabled"),
  );
  await container.shopRepository.setLuckyDrawAllowedByAdmin(seeded.shop.id, true);
  const shop = await new UpdateLuckyDrawModuleSettingsUseCase(
    container.shopRepository,
  ).execute(seeded.shop.id, { luckyDrawEnabled: true });
  assert.equal(shop.luckyDrawEnabled, true);

  const { campaign, prizes } = await createCampaign(shop.id);
  assert.equal(campaign.status, "draft");
  assert.equal(prizes.length, 2);

  // Update draft then activate.
  await new UpdateLuckyDrawCampaignUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
  ).execute({ shopId: shop.id, campaignId: campaign.id, title: "ชื่อใหม่" });
  const active = await activate(shop.id, campaign.id);
  assert.equal(active.status, "active");
  assert.ok(active.rulesLockedAt);

  // Locked rules cannot be edited; title still can.
  await assert.rejects(
    () =>
      new UpdateLuckyDrawCampaignUseCase(
        container.shopRepository,
        container.luckyDrawRepository,
      ).execute({
        shopId: shop.id,
        campaignId: campaign.id,
        budgetConfig: budget({ ratioPercent: 20 }),
      }),
    isCode("rules_locked"),
  );
  const renamed = await new UpdateLuckyDrawCampaignUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
  ).execute({ shopId: shop.id, campaignId: campaign.id, title: "แก้ชื่อได้" });
  assert.equal(renamed.campaign.title, "แก้ชื่อได้");

  // Overlapping active campaign using the same module is rejected.
  const second = await createCampaign(shop.id, { title: "ซ้อน" });
  await assert.rejects(() => activate(shop.id, second.campaign.id), isCode("overlap"));
  // Non-overlapping period allowed.
  const day = 24 * 3600_000;
  const now = Date.now();
  const later = await createCampaign(shop.id, {
    title: "คนละงวด",
    startsAt: new Date(now + 2 * day).toISOString(),
    endsAt: new Date(now + 3 * day).toISOString(),
  });
  const activated = await activate(shop.id, later.campaign.id);
  assert.equal(activated.status, "active");

  const summaries = await new ListShopLuckyDrawCampaignsUseCase(
    container.luckyDrawRepository,
  ).execute(shop.id);
  assert.equal(summaries.length, 3);
});

test("activation requires override reason when prizes exceed recommended budget", async () => {
  const { shop } = await luckyShop("ld-budget-guard");
  const { campaign } = await createCampaign(shop.id, {
    title: "งบไม่พอ",
    prizes: [{ name: "รางวัลใหญ่", quantity: 2, valueSatang: 50_000 }],
  });
  const guarded = () =>
    new SetLuckyDrawCampaignStatusUseCase(
      container.shopRepository,
      container.luckyDrawRepository,
      container.orderRepository,
      container.orderPaymentRepository,
      container.productRepository,
      container.menuItemRepository,
    ).execute({ shopId: shop.id, campaignId: campaign.id, action: "activate" });

  await assert.rejects(guarded, isCode("override_reason_required"));

  await new UpdateLuckyDrawCampaignUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
  ).execute({
    shopId: shop.id,
    campaignId: campaign.id,
    budgetConfig: budget({ overrideReason: "เปิดตัวสาขาใหม่" }),
  });
  const active = await guarded();
  assert.equal(active.status, "active");
  assert.equal(active.budgetConfig.overrideReason, "เปิดตัวสาขาใหม่");
});

test("budget preview + eligibility preview include refund/anonymous/phone rules", async () => {
  const { shop } = await luckyShop("ld-preview");
  const now = Date.now();
  const startsAt = new Date(now - 3600_000).toISOString();
  const endsAt = new Date(now + 3600_000).toISOString();
  await paidOrder(shop.id, {
    phone: "081-234-5678",
    name: "สมชาย",
    lines: [{ lineKind: "menu", unitPriceSatang: 100_000 }],
  });
  const refunded = await paidOrder(shop.id, {
    phone: "0899999999",
    lines: [{ lineKind: "menu", unitPriceSatang: 50_000 }],
  });
  await container.orderPaymentRepository.createRefund({
    shopId: shop.id,
    orderId: refunded.id,
    amountSatang: 50_000,
    reason: "คืนเต็ม",
    method: "cash",
  });
  await paidOrder(shop.id, {
    lines: [{ lineKind: "menu", unitPriceSatang: 30_000 }],
  }); // anonymous
  await paidOrder(shop.id, {
    phone: "0822222222",
    lines: [{ lineKind: "print", unitPriceSatang: 80_000 }],
  });

  const preview = await new PreviewLuckyDrawBudgetUseCase(
    container.orderRepository,
    container.orderPaymentRepository,
    container.productRepository,
    container.menuItemRepository,
  ).execute({
    shopId: shop.id,
    budgetConfig: budget({ modules: ["menu"], ratioPercent: 10, maxSatang: 50_000 }),
    startsAt,
    endsAt,
    prizes: [{ valueSatang: 5_000, quantity: 2 }],
    now: new Date(),
  });
  // menu revenue 100k + 50k + 30k; refund 50k → net 130k → 10% = 13,000.
  assert.equal(preview.budget.recommendedBudgetSatang, 13_000);
  assert.equal(preview.budget.prizeTotalSatang, 10_000);
  assert.equal(preview.budget.overBudget, false);

  const entries = await new PreviewLuckyDrawEntriesUseCase(
    container.orderRepository,
    container.orderPaymentRepository,
    container.productRepository,
    container.menuItemRepository,
  ).execute({
    shopId: shop.id,
    eligibilityConfig: eligibility({
      ticketBasis: "per_spend",
      stepSatang: 20_000,
      maxTicketsPerCustomer: 4,
    }),
    startsAt,
    endsAt,
    now: new Date(),
  });
  // refunded order excluded; anonymous counted; 100k → 5 tickets capped to 4.
  assert.equal(entries.pool.entries.length, 1);
  assert.equal(entries.pool.entries[0].tickets, 4);
  assert.equal(entries.pool.anonymousEligibleOrders, 1);
  assert.equal(entries.pool.refundedExcludedOrders, 1);
});

test("execute draw: snapshot, weighted without replacement, idempotent, notifications", async () => {
  const { shop, ownerId } = await luckyShop("ld-draw");
  const now = Date.now();
  const startsAt = new Date(now - 3600_000).toISOString();
  const endsAt = new Date(now + 3600_000).toISOString();
  await paidOrder(shop.id, { phone: "0811111111", name: "เอ" });
  await paidOrder(shop.id, { phone: "0811111111", name: "เอ" }); // same customer
  await paidOrder(shop.id, { phone: "0822222222", name: "บี" });
  const { campaign } = await createCampaign(shop.id, {
    startsAt,
    endsAt,
    eligibilityConfig: eligibility({ maxTicketsPerCustomer: 1 }),
    prizes: [
      { name: "รางวัล 1", quantity: 1, valueSatang: 1_000 },
      { name: "รางวัล 2", quantity: 1, valueSatang: 1_000 },
    ],
  });
  await activate(shop.id, campaign.id);

  // rng returns 0 every time → always picks first remaining customer.
  const out = await executor().execute({
    shopId: shop.id,
    campaignId: campaign.id,
    trigger: "manual",
    actorId: ownerId,
    now: new Date(),
    rng: () => 0,
  });
  assert.equal(out.draw.status, "drawn");
  assert.equal(out.draw.trigger, "manual");
  assert.equal(out.draw.candidateCount, 2); // 2 unique customers, cap 1
  assert.equal(out.draw.eligibleOrderCount, 2);
  assert.equal(out.draw.totalTickets, 2);
  assert.equal(out.winners.length, 2);
  assert.equal(new Set(out.winners.map((w) => w.customerPhoneSnapshot)).size, 2);
  assert.ok(out.winners.every((w) => /^LD-[A-Z0-9]{8}$/.test(w.claimCode)));
  assert.ok(out.draw.budgetSnapshot);
  assert.ok(out.draw.profitSnapshot);
  assert.equal(out.draw.rngMetadata?.drawOrder.length, 2);

  // Idempotent: second execution is rejected.
  await assert.rejects(
    () =>
      executor().execute({
        shopId: shop.id,
        campaignId: campaign.id,
        trigger: "manual",
        actorId: ownerId,
        now: new Date(),
      }),
    isCode("already_drawn"),
  );

  const detail = await new GetShopLuckyDrawCampaignUseCase(
    container.luckyDrawRepository,
  ).execute(shop.id, campaign.id);
  assert.equal(detail.draws.length, 1);
  assert.equal(detail.draws[0].winners.length, 2);
  assert.equal(detail.latestCandidates.length, 2);

  // Winner list has claim codes; public list masks them.
  const publicView = await new GetPublicWinnersUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
  ).execute(shop.slug);
  assert.equal(publicView?.winners.length, 2);
  assert.ok(publicView!.winners.every((w) => w.maskedPhone.startsWith("08x-xxx-")));
  assert.equal("claimCode" in publicView!.winners[0], false);
});

test("no eligible entries → skipped_no_entries", async () => {
  const { shop } = await luckyShop("ld-empty");
  const { campaign } = await createCampaign(shop.id);
  await activate(shop.id, campaign.id);
  const out = await executor().execute({
    shopId: shop.id,
    campaignId: campaign.id,
    trigger: "manual",
    now: new Date(),
  });
  assert.equal(out.draw.status, "skipped_no_entries");
  assert.equal(out.winners.length, 0);
  assert.equal(out.draw.candidateCount, 0);
});

test("winner notify/claim/forfeit + void only when unclaimed", async () => {
  const { shop, ownerId } = await luckyShop("ld-claim");
  await paidOrder(shop.id, { phone: "0812345678", name: "สมชาย" });
  const { campaign } = await createCampaign(shop.id, {
    prizes: [{ name: "ของรางวัล", quantity: 1, valueSatang: 1_000 }],
  });
  await activate(shop.id, campaign.id);
  const out = await executor().execute({
    shopId: shop.id,
    campaignId: campaign.id,
    trigger: "manual",
    actorId: ownerId,
    now: new Date(),
    rng: () => 0,
  });
  const winner = out.winners[0];
  assert.equal(winner.status, "pending_notify");

  const notified = await new MarkWinnerNotifiedUseCase(
    container.luckyDrawRepository,
  ).execute({
    shopId: shop.id,
    winnerId: winner.id,
    actorId: ownerId,
    now: new Date(),
  });
  assert.equal(notified.status, "notified");

  const claimed = await new ClaimWinnerUseCase(
    container.luckyDrawRepository,
  ).execute({
    shopId: shop.id,
    claimCode: winner.claimCode,
    claimedBy: ownerId,
    claimNote: "มารับที่ร้าน",
    now: new Date(),
  });
  assert.equal(claimed.status, "claimed");
  await assert.rejects(
    () =>
      new ClaimWinnerUseCase(container.luckyDrawRepository).execute({
        shopId: shop.id,
        winnerId: winner.id,
        claimedBy: ownerId,
        now: new Date(),
      }),
    isCode("winner_already_claimed"),
  );
  // Claimed draw cannot be voided.
  await assert.rejects(
    () =>
      new VoidLuckyDrawUseCase(container.luckyDrawRepository).execute({
        shopId: shop.id,
        drawId: out.draw.id,
        reason: "ผิดพลาด",
        voidedBy: ownerId,
      }),
    isCode("draw_not_voidable"),
  );
  // Tenant isolation: another shop can't read/claim this winner.
  const other = await luckyShop("ld-claim-other");
  await assert.rejects(
    () =>
      new ClaimWinnerUseCase(container.luckyDrawRepository).execute({
        shopId: other.shop.id,
        winnerId: winner.id,
        claimedBy: other.ownerId,
        now: new Date(),
      }),
    isCode("winner_not_found"),
  );

  // Expired claim → forfeited on claim attempt.
  await paidOrder(shop.id, { phone: "0855555555", name: "ซี" });
  const { campaign: c2 } = await createCampaign(shop.id, {
    title: "แคมเปญ 2",
    prizes: [{ name: "ของรางวัล 2", quantity: 1, valueSatang: 1_000 }],
    claimDeadlineDays: 1,
  });
  // Need to activate c2; same period/module overlaps with active c1 → pause c1 first.
  await new SetLuckyDrawCampaignStatusUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
  ).execute({ shopId: shop.id, campaignId: campaign.id, action: "pause" });
  await activate(shop.id, c2.id);
  const out2 = await executor().execute({
    shopId: shop.id,
    campaignId: c2.id,
    trigger: "manual",
    actorId: ownerId,
    now: new Date(),
    rng: () => 0,
  });
  const w2 = out2.winners[0];
  const later = new Date(Date.now() + 2 * 24 * 3600_000);
  const forfeited = await new ForfeitExpiredWinnersUseCase(
    container.luckyDrawRepository,
  ).execute(later);
  assert.ok(forfeited.forfeited >= 1);
  await assert.rejects(
    () =>
      new ClaimWinnerUseCase(container.luckyDrawRepository).execute({
        shopId: shop.id,
        winnerId: w2.id,
        claimedBy: ownerId,
        now: later,
      }),
    isCode("winner_forfeited"),
  );

  // Void an unclaimed draw → winners become forfeited.
  const { shop: shop3, ownerId: owner3 } = await luckyShop("ld-void");
  await paidOrder(shop3.id, { phone: "0833333333", name: "ดี" });
  const { campaign: c3 } = await createCampaign(shop3.id, {
    prizes: [{ name: "รางวัล", quantity: 1, valueSatang: 500 }],
  });
  await activate(shop3.id, c3.id);
  const out3 = await executor().execute({
    shopId: shop3.id,
    campaignId: c3.id,
    trigger: "manual",
    actorId: owner3,
    now: new Date(),
    rng: () => 0,
  });
  await assert.rejects(
    () =>
      new VoidLuckyDrawUseCase(container.luckyDrawRepository).execute({
        shopId: shop3.id,
        drawId: out3.draw.id,
        reason: " ",
        voidedBy: owner3,
      }),
    isCode("invalid_input"),
  );
  const voided = await new VoidLuckyDrawUseCase(
    container.luckyDrawRepository,
  ).execute({
    shopId: shop3.id,
    drawId: out3.draw.id,
    reason: "สุ่มผิดรอบ",
    voidedBy: owner3,
  });
  assert.equal(voided.status, "voided");
  assert.equal(voided.voidReason, "สุ่มผิดรอบ");
  const views = await container.luckyDrawRepository.listWinnerViewsByDraw(
    shop3.id,
    out3.draw.id,
  );
  assert.equal(views[0].status, "forfeited");
});

test("monthly cron: catch-up, idempotent, skip paused/suspended, customer rewards", async () => {
  const { shop, ownerId } = await luckyShop("ld-cron");
  // Customer + device for "my rewards".
  const customer = await container.customerRepository.findOrCreate(
    shop.id,
    "0844444444",
    "ลูกค้าประจำ",
  );
  const device = await container.customerDeviceRepository.create(customer.id);
  await paidOrder(shop.id, {
    customerId: customer.id,
    phone: "0844444444",
    name: "ลูกค้าประจำ",
  });

  // Monthly campaign covering current Bangkok month; draw on day 1 next month 09:00.
  const now = new Date();
  const currentMonth = new Date(now.getTime() + 7 * 3600_000)
    .toISOString()
    .slice(0, 7);
  const [y, mo] = currentMonth.split("-").map(Number);
  const monthStart = new Date(`${currentMonth}-01T00:00:00+07:00`);
  const nextMonthDate = new Date(Date.UTC(y, mo, 1));
  const nextMonth = `${nextMonthDate.getUTCFullYear()}-${String(
    nextMonthDate.getUTCMonth() + 1,
  ).padStart(2, "0")}`;
  const monthEnd = new Date(`${nextMonth}-01T00:00:00+07:00`);
  const { campaign } = await createCampaign(shop.id, {
    title: "รายเดือน",
    scheduleType: "monthly",
    scheduleConfig: { dayOfMonth: 1, time: "09:00" },
    startsAt: monthStart.toISOString(),
    endsAt: monthEnd.toISOString(),
    prizes: [{ name: "รายเดือนรางวัล", quantity: 1, valueSatang: 1_000 }],
  });
  await activate(shop.id, campaign.id);

  const dueTime = new Date(
    `${nextMonth}-01T09:00:00+07:00`,
  );
  const run = () =>
    new RunScheduledLuckyDrawsUseCase(
      container.shopRepository,
      container.subscriptionRepository,
      container.luckyDrawRepository,
      executor(),
    ).execute(dueTime);

  // Pause the shop → cron skips it.
  const sub = await container.subscriptionRepository.findByShop(shop.id);
  await container.subscriptionRepository.pause(
    sub!.id,
    new Date().toISOString(),
  );
  const paused = await run();
  assert.equal(
    paused.skippedShopInactive >= 1 || paused.campaignsChecked >= 1,
    true,
  );
  const drawsWhilePaused =
    await container.luckyDrawRepository.listDrawsByCampaign(
      shop.id,
      campaign.id,
    );
  assert.equal(drawsWhilePaused.length, 0);
  await container.subscriptionRepository.resume(
    sub!.id,
    new Date().toISOString(),
  );

  const first = await run();
  assert.equal(first.drawn, 1);
  const afterFirst = await container.luckyDrawRepository.listDrawsByCampaign(
    shop.id,
    campaign.id,
  );
  assert.equal(afterFirst.length, 1);
  assert.equal(afterFirst[0].periodKey, currentMonth);
  assert.equal(afterFirst[0].trigger, "cron");

  // Idempotent re-run does nothing.
  const second = await run();
  assert.equal(second.drawn, 0);
  const afterSecond = await container.luckyDrawRepository.listDrawsByCampaign(
    shop.id,
    campaign.id,
  );
  assert.equal(afterSecond.length, 1);

  // Member sees own reward with claim code.
  const overview = await new GetCustomerLuckyDrawOverviewUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
    container.customerDeviceRepository,
  ).execute(shop.slug, device.token);
  assert.ok(overview);
  assert.equal(overview!.myRewards.length, 1);
  assert.match(overview!.myRewards[0].claimCode, /^LD-/);
  assert.equal(overview!.myRewards[0].prizeName, "รายเดือนรางวัล");
  // No token or wrong token → no rewards.
  const anon = await new GetCustomerLuckyDrawOverviewUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
    container.customerDeviceRepository,
  ).execute(shop.slug, "bogus");
  assert.equal(anon!.myRewards.length, 0);
  void ownerId;
});
