# Spec: Lucky Draw — ลุ้นโชคลูกค้า

> สถานะ: **✅ implement แล้ว (MVP)** · อัปเดต 2026-12-23
> คู่มือผู้ใช้ (Admin/เจ้าของร้าน/พนักงาน): [`docs/manuals/lucky-draw/README.md`](../manuals/lucky-draw/README.md) · [ฉบับ HTML พร้อมภาพ](../manuals/lucky-draw/index.html)
> Decisions ที่ล็อกแล้ว: รางวัลเป็นสิ่งของ/รับที่ร้าน · ออเดอร์ต้องมีเบอร์โทร ·
> MVP แจ้งผ่านหน้าร้าน + คัดลอกข้อความ · ตารางจับ MVP = `manual` + `monthly`

## 1. โจทย์

โมดูลส่งเสริมการขายที่ให้ร้าน:

1. สร้างแคมเปญลุ้นโชคจากยอดขายจริง
2. คำนวณ **งบรางวัลแนะนำจากกำไร** ของโมดูลเดียวหรือหลายโมดูลรวมกัน
   (`menu` / `product` / `print` / `rental`)
3. จับรางวัลได้ **เมื่อไรก็ได้ (manual)** หรือ **อัตโนมัติรายเดือน (monthly)** ใน MVP
4. จับแบบตรวจสอบได้ + แจ้งผล/รับรางวัลโดยลูกค้าไม่ต้องมี account

เป็น **Tier 3 vertical** และใช้ module gate แบบเดียวกับ `print`/`rental`:
`lucky_draw_allowed_by_admin` (admin) && `lucky_draw_enabled` (ร้าน)

## 2. Decisions (MVP)

| หัวข้อ | สรุป |
|---|---|
| ประเภทรางวัล | สิ่งของ/บริการ ระบุชื่อ รายละเอียด และมูลค่า (satang) — รับที่ร้านพร้อม claim code |
| ผู้มีสิทธิ์ | ออเดอร์ `paymentStatus='paid'`, ไม่ถูกยกเลิก, มี `customerId` หรือ `customerPhone` (มีเบอร์โทร) |
| การแจ้งผู้ชนะ | หน้ารายชื่อผู้ชนะหลังบ้าน (คัดลอกข้อความ/โทร/ทำเครื่องหมายแจ้งแล้ว) + ประกาศสาธารณะแบบมาสก์ + “รางวัลของฉัน” สำหรับ member ที่ผูกอุปกรณ์ |
| ตารางจับ | `manual` (จับเมื่อไรก็ได้) + `monthly` (รายเดือน) เท่านั้นใน MVP |
| งบรางวัล | จากกำไร (`profit`) ของโมดูลที่เลือก — โหมดรวม (`combined`) หรือแยกโมดูล (`per_module`) |

### ยังไม่อยู่ใน MVP (Phase 2+)

- ตารางจับ `weekly` / `yearly` / `custom`
- LINE OA / SMS notification outbox (ต้องมี consent + provider)
- รางวัลแบบแต้ม/คูปองในระบบ
- claim สิทธิ์จากใบเสร็จ/receipt code สำหรับออเดอร์ไม่มีเบอร์
- auto redraw รางวัลที่ไม่มีผู้รับ, สิทธิ์พนักงาน (`lucky_draw_manage`)

## 3. Flow

### 3.1 เจ้าของร้าน

1. `/shop/settings` เปิดโมดูล (admin ต้องเปิด `lucky_draw_allowed_by_admin` ก่อน)
2. `/shop/lucky-draw/new` สร้างแคมเปญ:
   - ชื่อ, รายละเอียด/กติกา
   - ช่วงเวลา `startsAt`–`endsAt`
   - ตารางจับ: `manual` หรือ `monthly` (ระบุวันเวลา, เขตเวลา Bangkok)
   - โมดูลที่ร่วม + กติกาตั๋ว (`per_order` หรือ `per_spend` ทุก N บาท + cap ต่อลูกค้า)
   - รายการรางวัล (หลายรางวัล/หลายชิ้น)
   - งบรางวัล: โหมด + โมดูล + ratio% + min/max + ค่าประมาณต้นทุน print/rental
   - ระยะเวลารับรางวัล (`claimDeadlineDays`) + ตัวเลือกประกาศสาธารณะ
3. หน้า preview แสดงตารางงบต่อโมดูล + งบรวม/แยกโมดูล และตรวจ `prizeTotal ≤ งบ`
   - ถ้าเกินงบ: แสดงคำเตือน ต้องยืนยันพร้อมเหตุผล (audit) หรือแก้รางวัล/ratio
4. เปิดใช้งาน (`active`) — กติกา/งบ/ช่วงเวลาถูกล็อก (`rulesLockedAt`)
5. จับรางวัล:
   - manual: ปุ่ม “จับรางวัลตอนนี้” (ปิดรอบ ณ เวลานั้น ถ้ายังไม่จบรอบ) + confirm dialog
   - monthly: cron จับอัตโนมัติเมื่อถึงกำหนด (ดู §6)
6. หลังจับ:
   - รายชื่อผู้ชนะ + เบอร์ + รางวัล + สถานะ
   - คัดลอกข้อความแจ้ง / `tel:` / ทำเครื่องหมาย `notified`
   - ค้นหาด้วยเบอร์/claim code → `claimed` หรือ `forfeited`
   - void ได้เฉพาะยังไม่มีผู้รับรางวัล พร้อม reason + audit

### 3.2 ลูกค้า

- `/s/[slug]` แสดงแบนเนอร์/กติกาแคมเปญที่ active
- `/s/[slug]/winners` ประกาศผู้โชคดีแบบมาสก์ (`คุณสมชาย 08x-xxx-12`)
- ถ้าผูกอุปกรณ์ (`eo_member_<slug>` เดิม) → เห็น “รางวัลของฉัน” + claim code
- ไม่มี account/login
- ลูกค้า walk-in แจ้งเบอร์ที่ร้านเพื่อรับรางวัล

## 4. กติกาสิทธิ์ / ความยุติธรรม

### 4.1 การคิดตั๋ว

- ออเดอร์ eligible: `status != 'cancelled'`, `paymentStatus = 'paid'`, ชำระแล้วภายในงวด
- ยอดที่ใช้คิด = line total ของ `order_items.lineKind` ในโมดูลที่เลือก
  - บิลผสมคิดเฉพาะบรรทัดของโมดูลที่เลือก
  - หัก refund: ถ้า order มี refund เต็ม/บางส่วน → ลด eligible spend ตาม refund (MVP:
    conservative — ตัดออเดอร์ที่มี refund ออกจาก pool จนกว่าจะมี line-level refund)
- `per_order`: 1 ตั๋วต่อออเดอร์ที่มีบรรทัด eligible
- `per_spend`: `floor(eligibleSpend / stepSatang)` ตั๋วต่อออเดอร์
- cap ต่อลูกค้าต่อรอบ (`maxTicketsPerCustomer`, default เช่น 20)
- ตัวตนลูกค้า: `order.customerId` หรือ normalize `order.customerPhone`
  - ไม่มีทั้งคู่ → ตัดสิทธิ์ + นับ `anonymousEligibleOrders` แสดงใน preview
  - NOTE: walk-in print (`CreateWalkInPrintJobUseCase`) ปัจจุบันไม่ผูก `customerId`
    แม้มีเบอร์ → ตัวคิดสิทธิ์ต้อง resolve ด้วยเบอร์ (หรือปรับ use case นั้นให้ find-or-create)
- ตั๋วต้อง idempotent (1 ออเดอร์ไม่เกิดตั๋วซ้ำ)

### 4.2 การสุ่ม

- ใช้ `crypto.randomInt` ฝั่ง server (inject RNG ใน pure service เพื่อ test)
- weighted by ticket count, **without replacement** (คนเดียวไม่ชนะหลายรางวัลในรอบเดียว)
- snapshot candidates ณ เวลาจับ (`lucky_draw_draw_candidates`)
- unique `(campaignId, periodKey)` กัน draw ซ้ำ; cron retry ต้อง idempotent
- ถ้าไม่มีผู้มีสิทธิ์ → บันทึก `skipped_no_entries` + แจ้ง owner
- no reroll; void/redraw ต้องมี reason, audit, และทำได้เฉพาะยังไม่มีผู้รับรางวัล

### 4.3 งวดเวลา (Bangkok)

- ใช้ helper `creditDayOf` / `creditDayWindow`
- `monthly`: งวด = ตามปฏิทิน (1 ถึงวันสุดท้ายของเดือน), จับตามวันที่/time ที่ตั้ง
- `manual`: ใช้ `startsAt`–`endsAt` ของแคมเปญ; ถ้ากดจับก่อนจบรอบ ให้ถือว่างวดปิด ณ เวลาที่จับ
  และงบกำไรคิดถึงเวลานั้น
- งวดที่เลยกำหนด (catch-up) จับย้อนหลังได้ครั้งเดียวต่อ period key

### 4.4 งบไม่ซ้ำซ้อน

- ห้ามเปิดแคมเปญ `active` ที่ช่วงเวลาซ้อนกันและโมดูลทับกัน (กันกำไรช่วงเดียวกันถูกใช้ตั้งงบ 2 ครั้ง)
- งบ/กำไร snapshot ณ ตอนจับ

## 5. งบรางวัลจากกำไร

### 5.1 สูตร

```
กำไรโมดูล = ยอดขายสุทธิ (paid, non-cancelled, หัก refund) − ต้นทุนขาย
งบแนะนำ = clamp(floor(กำไรที่เลือก × ratio%), minSatang, maxSatang)
```

- `combined`: รวมกำไรของโมดูลที่เลือกทั้งหมด แล้วคูณ ratio
- `per_module`: คำนวณต่อโมดูล (ratio/cap ต่อโมดูล) แล้วรวมเป็นเพดาน
- `prizeTotal = Σ(valueSatang × quantity)` ต้อง ≤ งบ (ถ้าเกินต้องยืนยัน override + audit)
- เงินทั้งหมดเป็น satang integer

### 5.2 ข้อควรระวัง (ต้องแก้ใน implementation)

`GetProfitReportUseCase` ปัจจุบัน:
- `menu` / `product` มี `unitCostSatang` → กำไรค่อนข้างจริง
- `print` / `rental` ไม่มีต้นทุน → รายงานเป็นกำไร 100% ของยอดขาย (เสี่ยงตั้งงบสูงเกินจริง)

MVP:
1. เพิ่ม **ค่าประมาณต้นทุนต่อโมดูล** สำหรับ `print`/`rental` ใน budget config
   (สัดส่วน % ของยอดขาย, default ระมัดระวัง เช่น 30%) แสดงป้าย “ต้นทุนประมาณ”
2. แยกการหัก refund ตามออเดอร์/โมดูล (ขยาย report หรือทำ use case เฉพาะ lucky draw)
3. แสดง `missingCostQuantity` / คำเตือนเมื่อข้อมูลต้นทุนไม่ครบ
4. งบแนะนำเป็นเพดาน ไม่ใช่ยอดที่ต้องใช้ทั้งหมด

## 6. Cron

- เพิ่ม job `lucky-draw-scheduled` ใน `app/api/cron/jobs.ts`
  toggle: `CRON_LUCKY_DRAW` (default on)
- `vercel.json` ปัจจุบันรันวันละครั้ง ~08:00 น. เวลาไทย → monthly draw จะทำงานในรอบ cron
  ถัดไปหลังถึงกำหนด (แสดงเวลาที่คาดหมายให้เจ้าของเห็น)
- job ต้อง:
  - idempotent (unique draw ต่อ campaign+periodKey)
  - catch-up งวดที่ค้าง
  - ข้ามร้าน paused/suspended (กลับมาแล้วจับเอง/รอบถัดไป)
  - แจ้ง owner เมื่อจับสำเร็จ/ข้าม

## 7. Data Model — migration `0049_lucky_draw.sql`

### `shops` (alter)
- `lucky_draw_allowed_by_admin` boolean default true
- `lucky_draw_enabled` boolean default false

### `lucky_draw_campaigns`
- id, shopId
- title, description
- status: `draft | active | paused | ended | archived`
- scheduleType: `manual | monthly` (เผื่อ enum weekly/yearly/custom อนาคต)
- scheduleConfig (JSON)
- startsAt, endsAt
- eligibilityConfig (JSON): modules[], ticketBasis, stepSatang, maxTicketsPerCustomer
- budgetConfig (JSON): mode, modules[], ratioPercent, moduleRatios, estimatedCostPercents,
  minSatang, maxSatang, overrideReason
- claimDeadlineDays, announcePublicly
- rulesLockedAt, createdBy, timestamps

### `lucky_draw_prizes`
- id, shopId, campaignId, rank, name, description, quantity, valueSatang, sortOrder

### `lucky_draw_draws`
- id, shopId, campaignId, periodKey, periodStart, periodEnd, scheduledFor
- status: `scheduled | drawn | voided | skipped_no_entries`
- trigger: `manual | cron`
- drawnAt, drawnBy
- candidateCount, eligibleOrderCount, anonymousEligibleOrders, totalTickets
- budgetSnapshot (JSON), profitSnapshot (JSON), rngMetadata (JSON)
- voidedAt, voidedBy, voidReason
- unique `(campaignId, periodKey)`

### `lucky_draw_draw_candidates`
- id, drawId, shopId, customerId nullable, orderId, lineKind, spendSatang, ticketCount

### `lucky_draw_winners`
- id, shopId, drawId, campaignId, prizeId
- customerId nullable, customerNameSnapshot, customerPhoneSnapshot
- ticketCount, claimCode unique
- status: `pending_notify | notified | claimed | forfeited`
- notifiedAt, notifiedBy, claimDeadlineAt, claimedAt, claimedBy, claimNote, createdAt

> หมายเหตุ: prod migrations 0036–0048 ยังค้างรอ Turso quota — 0049 ต้องต่อจากชุดนั้น

## 8. Architecture

### Domain
- `src/domain/entities/index.ts`: entities + enums ใหม่
- `src/domain/services/lucky-draw-period.ts` — งวด manual/monthly ตาม Bangkok
- `src/domain/services/lucky-draw-budget.ts` — คำนวณงบ/ตรวจ prize total
- `src/domain/services/lucky-draw-eligibility.ts` — order → tickets
- `src/domain/services/lucky-draw-draw.ts` — weighted draw without replacement (inject RNG)
- `src/domain/services/lucky-draw-gates.ts` — `isLuckyDrawEffective(shop)`

### Application
- repository interfaces + Drizzle impl + register ใน `src/infrastructure/di/container.ts`
- `src/application/use-cases/lucky-draw/`:
  - Campaign CRUD / activate / pause / archive
  - `PreviewLuckyDrawBudgetUseCase`
  - `PreviewLuckyDrawEntriesUseCase`
  - `ExecuteLuckyDrawUseCase`
  - `RunScheduledLuckyDrawsUseCase`
  - `VoidLuckyDrawUseCase`
  - `MarkWinnerNotifiedUseCase`
  - `ClaimWinnerUseCase`
  - `ForfeitExpiredWinnersUseCase`
  - `GetCustomerRewardsUseCase` / `GetPublicWinnersUseCase`

### Presentation
- `src/presentation/actions/lucky-draw-actions.ts`:
  - `requireShopWrite()` (owner/admin impersonate; MVP owner-only)
  - rate-limit ผ่าน `sensitiveActionGuard`
  - audit: campaign created/updated/activated/paused/archived,
    draw executed/voided, winner notified/claimed/forfeited
- routes:
  - `/shop/lucky-draw`
  - `/shop/lucky-draw/new`
  - `/shop/lucky-draw/[campaignId]`
  - `/shop/settings` (toggle โมดูล)
  - `/admin/shops/[shopId]` (toggle allowed)
  - `/s/[slug]/winners`
  - `/s/[slug]` (banner)
  - ส่วน “รางวัลของฉัน” ในหน้าลูกค้าที่ผูกอุปกรณ์
- components: `src/presentation/components/lucky-draw/`
  - CampaignForm, BudgetPreview, PrizeEditor, DrawConfirmDialog,
    WinnerList, WinnerClaimPanel, PublicWinners, MyRewardsCard
- i18n: namespace `luckyDraw` ใน `messages/th.json` + `client-namespaces.ts`

## 9. Edge cases / Policy

- **Refund/cancel ก่อนจับ** → ตัดออกจาก snapshot
- **ผู้ชนะ refund หลังจับ** → เจ้าของ void/ระงับการรับรางวัลพร้อม audit
- **PDPA/anonymize** → ลบ/มาสก์ข้อมูลติดต่อใน winner snapshot, คงประวัติแบบไม่ระบุตัวตน
- **匿名 orders** → ไม่ได้สิทธิ์ + แสดงจำนวนใน preview
- **ร้าน paused/suspended** → cron ข้าม; เจ้าของจับ manual ได้เมื่อกลับมา active
- **แคมเปญถูกแก้หลังเปิดใช้** → ล็อกกฎ/งบ/ช่วงเวลา; แก้ได้แค่ชื่อ/รายละเอียดที่ไม่กระทบสิทธิ์
- **ผู้ชนะน้อยกว่าจำนวนรางวัล** → รับเท่าที่มี, รางวัลเหลือบันทึกว่าไม่ถูกจับ
- **claim code** → ไม่แสดงบนหน้าสาธารณะ; แสดงเฉพาะ member ที่ผูกอุปกรณ์หรือให้พนักงานตรวจที่ร้าน
- **หลักฐานความยุติธรรม** → snapshot candidates + counts + RNG metadata + audit

## 10. Tests / Gate

- unit: period (monthly + manual, Bangkok boundary), budget (combined/per_module,
  min/max, estimated cost, over-budget), eligibility (mixed bill, per_order/per_spend,
  refund, anonymous, cap), weighted draw (inject RNG, without replacement, fewer prizes)
- integration: module gate, campaign lifecycle, entries preview, draw idempotent,
  cron dispatch/catch-up/skip paused, winner notify/claim/forfeit, tenant isolation,
  permissions, audit
- gate: `npx tsc --noEmit` · `npm run lint:all` · `npm test` · `npx next build`

## 11. Implementation phases

1. **Schema + domain services + unit tests**
2. **Repositories + use cases + integration tests**
3. **Shop UI + admin/settings gate**
4. **Customer pages (banner/winners/my rewards)**
5. **Cron job + winner claim flow**
6. **i18n/docs/CHANGELOG + verify + release (minor)**

Phase 2 backlog: weekly/yearly/custom schedule, LINE/SMS outbox, points/coupon payout,
receipt claim code, auto redraw, staff permission, campaign performance report.
