import { container } from "@/src/infrastructure/di/container";
import { CleanOrphanedFilesUseCase } from "@/src/application/use-cases/maintenance/CleanOrphanedFilesUseCase";
import { ListDueFollowUpsUseCase } from "@/src/application/use-cases/lead/ListDueFollowUpsUseCase";
import { SuspendOverdueCreditAccountsUseCase } from "@/src/application/use-cases/credit-tab/SuspendOverdueCreditAccountsUseCase";
import { ListUpcomingRentalBookingsUseCase } from "@/src/application/use-cases/rental/ListUpcomingRentalBookingsUseCase";
import { ExpireRentalBookingsUseCase } from "@/src/application/use-cases/rental/ExpireRentalBookingsUseCase";
import { ExpireRentalWaitlistUseCase } from "@/src/application/use-cases/rental/ExpireRentalWaitlistUseCase";
import { ExecuteLuckyDrawUseCase } from "@/src/application/use-cases/lucky-draw/ExecuteLuckyDrawUseCase";
import { RunScheduledLuckyDrawsUseCase } from "@/src/application/use-cases/lucky-draw/RunScheduledLuckyDrawsUseCase";
import { ForfeitExpiredWinnersUseCase } from "@/src/application/use-cases/lucky-draw/ForfeitExpiredWinnersUseCase";
import { formatDateTime, formatTime } from "@/src/presentation/lib/format-date";

/**
 * A scheduled job. The registry below is run by the single `/api/cron`
 * dispatcher so the whole app fits within one Vercel cron slot (Hobby tier).
 * Each job can be toggled via its `envKey` (set to "off"/"false"/"0" to skip),
 * and triggered individually with `/api/cron?job=<id>` once you upgrade to a
 * plan with multiple cron schedules.
 */
export interface CronJob {
  id: string;
  /** Env var that disables this job when set to off/false/0. */
  envKey: string;
  /** Whether the job runs when its env var is unset. */
  defaultOn: boolean;
  run: () => Promise<unknown>;
}

export function isJobEnabled(job: CronJob): boolean {
  const v = process.env[job.envKey];
  if (v == null || v === "") return job.defaultOn;
  return !["off", "false", "0", "no"].includes(v.trim().toLowerCase());
}

/** Housekeeping: delete uploaded files no longer referenced by any DB row. */
async function runOrphanedFiles(): Promise<{
  scanned: number;
  deleted: number;
}> {
  // Menu item images ("menu/") and shop images ("shops/") live under prefixes
  // the cleanup scans, so their keys must be supplied as referenced — otherwise
  // every such photo would be treated as orphaned and deleted after the grace
  // window.
  const [menuImageKeys, shopImageKeys, printFileKeys, creditIdCardKeys] =
    await Promise.all([
      container.menuItemRepository.allImageKeys(),
      container.shopImageRepository.allStorageKeys(),
      container.printFileRepository.listAllStorageKeys(),
      container.customerCreditRepository.allIdCardPhotoKeys(),
    ]);
  return new CleanOrphanedFilesUseCase(
    container.paymentRepository,
    container.slipStorage,
  ).execute({
    extraReferencedKeys: [
      ...menuImageKeys,
      ...shopImageKeys,
      ...printFileKeys,
      ...creditIdCardKeys,
    ],
  });
}

/**
 * Notify admins about leads whose follow-up date has passed. Idempotent: each
 * due lead is announced once (the repo filters out already-notified ones), and
 * we stamp them only AFTER a successful notify so a failure simply retries next
 * run (at-least-once) rather than silently dropping the reminder.
 */
async function runLeadFollowUps(): Promise<{ processed: number }> {
  const now = new Date().toISOString();
  const due = await new ListDueFollowUpsUseCase(container.leadRepository).execute(
    now,
  );
  if (due.length === 0) return { processed: 0 };

  await container.notificationService.notifyAdmins({
    type: "lead_follow_up_due",
    title: "ลีดถึงกำหนดติดตาม",
    body: `มี ${due.length} ลีดถึงกำหนดติดตามแล้ว — เปิดดูเพื่อวางแผนลงพื้นที่`,
    linkUrl: "/admin/leads",
  });
  await container.leadRepository.markFollowUpsNotified(
    due.map((l) => l.id),
    now,
  );
  return { processed: due.length };
}

/**
 * Credit ("tab") bills past their due date: suspend the account (stop new
 * credit) and tell the shop. Idempotent because only `active` accounts are
 * picked up — a suspended account is announced once.
 */
async function runCreditTabOverdue(): Promise<{
  suspended: number;
  shops: number;
}> {
  const result = await new SuspendOverdueCreditAccountsUseCase(
    container.customerCreditRepository,
  ).execute(new Date());

  for (const shop of result.shops) {
    const users = await container.userRepository.listByShop(shop.shopId);
    for (const user of users) {
      if (user.role !== "shop_owner") continue;
      await container.notificationService.notify(user.id, {
        type: "credit_tab_overdue",
        title: "บัญชีเงินเชื่อเลยกำหนดชำระ",
        body: `มี ${shop.customerCount} บัญชีที่เลยกำหนดชำระ — ระงับการลงบัญชีใหม่แล้ว เปิดดูเพื่อทวงเงิน`,
        linkUrl: "/shop/tabs",
      });
    }
  }

  return { suspended: result.suspended, shops: result.shops.length };
}

/**
 * Rental bookings starting within the next 24h: nudge the shop owner (in-app +
 * LINE/email) so the machine is ready. Deduped once per booking via the
 * rate-limit store (7-day window), so running the cron daily/hourly is safe.
 */
async function runRentalBookingReminders(): Promise<{ reminded: number }> {
  const due = await new ListUpcomingRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(new Date());
  let reminded = 0;
  for (const b of due) {
    const gate = await container.rateLimitRepository.hit(
      `rental_booking_reminder:${b.shopId}:${b.id}`,
      1,
      7 * 24 * 60 * 60_000,
    );
    if (!gate.allowed) continue;
    await container.notificationService.notifyShopOwner(b.shopId, {
      type: "rental_booking_reminder",
      title: `คิวจองใกล้ถึงเวลา: ${b.resourceName}`,
      body: `${b.customerName} โทร ${b.customerPhone} · ${formatDateTime(b.startsAt)}–${formatTime(b.endsAt)} (${b.durationMinutes} นาที)`,
      linkUrl: "/shop/rental/bookings",
    });
    reminded++;
  }
  return { reminded };
}

/**
 * Rental workflow holds: expire pending bookings whose deposit deadline passed
 * (or whose slot started while still pending) and waitlist entries whose window
 * already ended, freeing the calendar slots.
 */
async function runRentalBookingExpiry(): Promise<{
  expiredBookings: number;
  expiredWaitlist: number;
}> {
  const now = new Date();
  const bookings = await new ExpireRentalBookingsUseCase(
    container.shopRepository,
    container.rentalRepository,
    container.notificationService,
  ).execute(now);
  const waitlist = await new ExpireRentalWaitlistUseCase(
    container.rentalRepository,
  ).execute(now);
  return {
    expiredBookings: bookings.expired,
    expiredWaitlist: waitlist.expired,
  };
}

/**
 * Lucky Draw: catch up due monthly campaigns (Bangkok period keys are
 * idempotent so a daily cron tick runs each period once) and forfeit expired
 * unclaimed winners. Runs oldest-first up to 24 periods per campaign; skips
 * disabled/paused/suspended shops.
 */
async function runLuckyDrawScheduled() {
  const executor = new ExecuteLuckyDrawUseCase(
    container.shopRepository,
    container.luckyDrawRepository,
    container.orderRepository,
    container.orderPaymentRepository,
    container.productRepository,
    container.menuItemRepository,
    container.notificationService,
  );
  const now = new Date();
  const run = await new RunScheduledLuckyDrawsUseCase(
    container.shopRepository,
    container.subscriptionRepository,
    container.luckyDrawRepository,
    executor,
  ).execute(now);
  const forfeited = await new ForfeitExpiredWinnersUseCase(
    container.luckyDrawRepository,
  ).execute(now);
  return { ...run, forfeited: forfeited.forfeited };
}

/** Housekeeping: purge expired sessions so the table doesn't grow unbounded. */
async function runCleanup(): Promise<{ deletedSessions: number }> {
  const deletedSessions = await container.sessionRepository.deleteExpired(
    new Date(),
  );
  return { deletedSessions };
}

/**
 * Prepaid credit: settle every shop's closed business day(s) — deduct the
 * daily fee where sales reached the threshold. Idempotent (unique shop+date),
 * so the Cloudflare cron can run it hourly.
 */
async function runCreditDailySettle() {
  return container.creditService.settleAllDue(new Date());
}

export const CRON_JOBS: CronJob[] = [
  {
    id: "credit-daily-settle",
    envKey: "CRON_CREDIT_DAILY",
    defaultOn: true,
    run: runCreditDailySettle,
  },
  {
    id: "credit-tab-overdue",
    envKey: "CRON_TABS",
    defaultOn: true,
    run: runCreditTabOverdue,
  },
  {
    id: "lead-follow-ups",
    envKey: "CRON_LEAD_FOLLOWUPS",
    defaultOn: true,
    run: runLeadFollowUps,
  },
  {
    id: "rental-booking-reminders",
    envKey: "CRON_RENTAL_REMINDERS",
    defaultOn: true,
    run: runRentalBookingReminders,
  },
  {
    id: "rental-booking-expiry",
    envKey: "CRON_RENTAL_EXPIRY",
    defaultOn: true,
    run: runRentalBookingExpiry,
  },
  {
    id: "cleanup",
    envKey: "CRON_CLEANUP",
    defaultOn: true,
    run: runCleanup,
  },
  {
    id: "lucky-draw-scheduled",
    envKey: "CRON_LUCKY_DRAW",
    defaultOn: true,
    run: runLuckyDrawScheduled,
  },
  {
    id: "orphaned-files",
    envKey: "CRON_ORPHANED_FILES",
    defaultOn: true,
    run: runOrphanedFiles,
  },
];
