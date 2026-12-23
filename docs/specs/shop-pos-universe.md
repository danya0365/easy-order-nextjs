# Spec: Shop POS Universe — ร้านเดียวขายได้ทุกอย่าง (น้ำ/ขนม · ปริ้นต์ · PS5)

> สถานะ: **ใช้งานได้แล้วเป็นส่วนใหญ่ (Phases 1–4 + Phase 5 บางส่วน)** · เอกสารนี้คือ source of truth ของทิศทาง POS ร้าน
> เติม checkbox ทุกครั้งที่ทำขั้นนั้นเสร็จ · เริ่มเขียน 2026-12-22 · อัปเดตคู่มือผู้ใช้ที่ [`docs/manuals/pos/`](../manuals/pos/README.md)
> คงค้าง (ยังไม่ทำ): ขายสินค้าปลีกผ่าน kiosk และบาร์โค้ด/เครื่องพิมพ์ ESC-POS

## โจทย์

โปรเจคนี้จะถูกใช้เป็น **POS หลักของร้าน** ที่มีรายได้หลายประเภทในที่เดียว:

1. **ขายปลีก (Retail)** — น้ำ/เครื่องดื่มในตู้เย็น, ขนม (สินค้าหยิบเอง มีสต็อก)
2. **บริการพิมพ์เอกสาร (Print)** — ลูกค้าอัปโหลด/ส่งไฟล์ → คิดราคา → เก็บเงิน → เข้าคิวพิมพ์
3. **เช่าเครื่องเล่น PS5 (Rental)** — เช่าตามเวลา เปิด-ปิดเซสชัน จับเวลา คิดเงิน
4. (ของเดิม) **เมนู/อาหาร + kiosk + ออเดอร์ + เครดิต + แต้ม + rider**

เป้าหมายปลายทาง: **บิลเดียวจบ** — ลูกค้าซื้อน้ำ + ขนม + ปริ้นต์เอกสาร + เล่น PS5 ในรายการเดียว
จ่ายครั้งเดียว (หรือแบ่งจ่าย/ลงบัญชี) ออกใบเสร็จเดียว รายงานยอดรวมแยกตามประเภทได้

## สิ่งที่มีอยู่แล้ว (2026-12-22)

| ส่วน | สถานะ |
|---|---|
| Menu (Category/Item), options, bonus points | ✅ |
| Order + OrderItem (snapshot), daily orderNo, status queue | ✅ |
| Kiosk session (PIN + cookie), counter POS `/shop/new-order`, online order | ✅ |
| Payment: PromptPay QR / cash (staff confirm) | ✅ |
| Credit tab (วงเงิน/ledger/FIFO/aging/statement/mัดจำ) | ✅ |
| Loyalty points, promotions, reviews, map, directory, analytics | ✅ |
| Rider / delivery | ✅ |
| Print service (upload, specs, queue, pricing, payment) | ✅ |
| Retail / stock / barcode | ✅ |
| PS5 rental / time billing | ✅ |
| Shift / ลิ้นชักเงิน / ปิดรอบวัน / split payment / refund | ❌ ยังไม่มี |

## หลักคิดที่ใช้ตัดสินดีไซน์

1. **Order = บิลกลาง (universal bill)** — ทุกอย่างที่เก็บเงินได้ต้องกลายเป็น order + order_item
   เพื่อให้ PromptPay/เงินสด/credit tab/แต้ม/analytics ใช้ร่วมกันได้ทันที ไม่มี "ระบบเงินที่สอง"
2. **แต่ละโมดูลเป็นเจ้าของ state ของตัวเอง** — print queue อยู่ใน `print_jobs`, PS5 อยู่ใน
   `rental_sessions`, stock อยู่ใน `inventory_movements`; order เก็บเฉพาะ **snapshot ราคา/ชื่อ**
   ตอนขาย (เหมือน OrderItem ปัจจุบัน)
3. **ราคาคิดจาก DB ฝั่ง server เท่านั้น** — client ส่งแค่ id/ตัวเลือก; สต็อก/เวลา/จำนวนหน้า
   คำนวณจากข้อมูลจริงใน server
4. **Ledger เป็น append-only** — stock movement และ payment/refund ห้ามลบ แก้ผิด = void/adjust
   (ตามแบบ `customer_credit_ledger`)
5. **ไม่ทำลายของเดิม** — flow kiosk/menu/order/credit เดิมต้องทำงานเหมือนเดิมทุกจุด;
   คอลัมน์ใหม่มี default ที่ทำให้ข้อมูลเก่าใช้ได้ทันที
6. **Module gate แบบเดียวกับ print** — `*_allowed_by_admin` + `*_enabled` (effective = AND)
   เปิด/ปิดทีละโมดูลต่อร้านได้
7. **เงินเป็น satang integer** · **วันตาม Bangkok** ผ่าน helper ใน `domain/services/credit.ts`
   · **เวลาเช่าตาม UTC instant** แล้วค่อยจัดกลุ่มรายงานตาม Bangkok day
8. **ทุก write ต้องผ่าน `requireShopWrite()` + audit + rate-limit** ตาม pattern เดิม

## สถาปัตยกรรมรวม (4 ชั้นเดิม)

```
domain/
  entities/index.ts            + Product, InventoryMovement, PrintPricing, PrintJob(ขยาย),
                                 RentalResource, RentalSession, PosShift, OrderPayment
  services/
    rental-billing.ts          (pure: คิดค่าเช่าตามเวลา/ขั้นต่ำ/เกินเวลา)
    print-pricing.ts           (pure: คิดราคาตามหน้า/สี/กระดาษ/หน้า-หลัง/ขั้นต่ำ)
    stock.ts                   (pure: ตรวจสต็อก/คำนวณยอดหลัง movement)
    (เดิม credit-tab.ts, credit.ts, ...)
application/
  repositories/                IProductRepository, IInventoryRepository, IPrintPricingRepository,
                               IRentalRepository, IPosShiftRepository, IOrderPaymentRepository
  use-cases/
    retail/                    จัดการสินค้า/สต็อก/รับเข้า/ปรับปรุง/ขาย
    print/                     (เดิม) + quote ราคา + ชำระเงิน + ผูก order
    rental/                    resource CRUD, start/extend/stop session, settle
    pos/                       checkout บิลผสม, split payment, refund/void
    shift/                     เปิด/ปิดกะ, สรุปเงินสด, Z-report
infrastructure/
  db/schema/                   products.ts, inventory.ts, print-pricing.ts,
                               rental.ts, pos-shifts.ts, order-payments.ts
  repositories/drizzle/        Drizzle* impl + register ใน container.ts
presentation/
  actions/                     retail-actions.ts, print-actions.ts (ขยาย), rental-actions.ts,
                               pos-actions.ts, shift-actions.ts
  components/                  retail/, rental/, pos/, shift/, print/ (ขยาย)
app/(shop)/shop/               pos/, products/, rental/, shifts/, reports/, print/ (ขยาย)
```

> ทุกโมดูลใหม่เป็น **🔴 Tier 3 vertical** ของโปรเจคนี้ (ดู `docs/REUSE_MAP.md`) — ไม่แตะ Tier 1
> platform core และไม่แตะ `container.generic.ts`

## Data model

### 1) ขยาย `orders` / `order_items` ให้เป็นบิลกลาง

```
orders
  + sale_type        text  food | retail | print | rental | mixed   default 'food'
  + shift_id         text null → pos_shifts.id           -- กะที่ปิดการขาย (ถ้ามี)
  + discount_satang  integer not null default 0          -- ส่วนลดท้ายบิล (อนาคต)
  (payment_method/status เดิมคงไว้ = วิธีจ่ายหลัก/สรุป)

order_items
  + line_kind        text  menu | product | print | rental   default 'menu'
  + ref_id           text null        -- product.id / print_jobs.id / rental_sessions.id
  + metadata         text null        -- JSON snapshot รายละเอียดเฉพาะประเภท
                                      -- เช่น {pages:12, colorMode:'bw', paperSize:'A4'}
  menu_item_id       → nullable อยู่แล้ว (ไม่ต้องแก้)
```

- ของเดิมทุกแถวได้ `sale_type='food'`, `line_kind='menu'` อัตโนมัติ → ไม่กระทบ flow เดิม
- `sale_type='mixed'` เมื่อบิลมีมากกว่า 1 line_kind
- `OrderStatus` เดิมใช้ต่อ: retail/print/rental ที่จ่ายแล้วและส่งมอบเลย → `completed`
  ส่วนงานที่ต้องทำต่อ (พิมพ์/อาหาร) ใช้ queue ของโมดูลนั้น ๆ

### 2) Retail + Stock (Phase 1)

```
products
  id, shop_id → shops.id
  sku                text            -- unique ต่อร้าน (optional)
  barcode            text null       -- unique ต่อร้าน (optional, สแกน)
  name, category     text
  price_satang       integer
  cost_satang        integer null    -- ต้นทุน (สำหรับกำไรในรายงาน)
  unit               text default 'ชิ้น'
  image_url          text null
  is_active          integer boolean default true
  track_stock        integer boolean default true
  stock_qty          integer not null default 0      -- denormalised
  low_stock_threshold integer not null default 0
  sort_order         integer default 0
  created_at, updated_at

inventory_movements              -- immutable ledger
  id, shop_id
  product_id → products.id
  type               text  purchase | sale | adjust | waste | return
  qty_delta          integer          -- + รับเข้า / − ขาย
  balance_after      integer          -- ยอดหลัง movement
  unit_cost_satang   integer null
  order_id           → orders.id (set null)
  order_item_id      → order_items.id (set null)
  note               text
  performed_by       → users.id
  idempotency_key    text unique      -- sale:<orderItemId> / adjust:<uuid>
  created_at
```

- ขาย: ใน transaction เดียว → ตรวจ `stock_qty >= qty` → insert order_item (`line_kind='product'`)
  → insert movement `sale` + ลด `stock_qty` (atomic) → ถ้าไม่พอ = ปฏิเสธ (ไม่ oversell)
- `track_stock=false` = สินค้าที่ไม่นับสต็อก (เช่น บริการ) — ขายได้ไม่ต้องเช็ค
- Kiosk/online แสดงเฉพาะ `is_active` และ (`track_stock=false` หรือ `stock_qty>0`)
- แจ้งเตือนสต็อกต่ำ (in-app notification) เมื่อขายแล้วต่ำกว่า threshold (กันแจ้งซ้ำต่อวัน)

### 3) Print pricing + payment (Phase 2)

```
print_pricing_rules              -- ต่อร้าน (1 แถว/ร้าน) หรือต่อหมวดก็ได้ — เริ่มจากต่อร้าน
  shop_id → shops.id (unique)
  bw_price_satang_per_page        integer
  color_price_satang_per_page     integer
  a3_multiplier / paper surcharge -- เก็บเป็น price ต่อ (paperSize × colorMode) ถ้าต้องการยืดหยุ่น
  double_sided_discount_percent   integer default 0
  minimum_charge_satang           integer default 0
  updated_at

print_jobs
  + page_count        integer not null default 0
  + price_satang      integer not null default 0      -- snapshot ตอนยืนยันงาน
  + payment_status    text  unpaid | paid             default 'unpaid'
  + order_id          → orders.id (set null)
  + paid_at           text null
  + quote_locked_at   text null
```

- ราคา = `ceil(page_count × copies / (double ? 2 : 1))` ตามอัตราต่อหน้า (ขาวดำ/สี) + surcharge
  กระดาษ − ส่วนลดหน้า-หลัง แล้วค่อย `max(minimum_charge)`
- **page_count**: อ่านจาก PDF (นับหน้า) / รูปภาพ = 1 หน้า; ถ้าอ่านไม่ได้ให้ลูกค้าระบุ และ
  **พนักงานแก้ไขได้ก่อนเริ่มพิมพ์** (audit `print_page_count_adjusted`)
- Flow ลูกค้า: อัปโหลด → ระบบประเมินราคา → แสดง quote → ยืนยันสร้างงาน (`unpaid`) →
  จ่าย (PromptPay QR + staff confirm / เงินสดที่เคาน์เตอร์ / credit tab ถ้าเป็นสมาชิก) →
  `paid` → เข้าคิวพิมพ์ → `completed`
- Flow เคาน์เตอร์: พนักงานสร้างงานพิมพ์แทนลูกค้า (walk-in) ได้ → คิดราคา → เก็บเงิน → เข้าคิว
- เมื่อจ่ายแล้วสร้าง/ผูก order (`sale_type='print'`, line `line_kind='print'`,
  `metadata` = specs + pages + price) เพื่อให้ analytics/แต้ม/credit ใช้ร่วมกัน
- ยังคง **ไม่เก็บไฟล์เกินจำเป็น**: ใช้ storage/route เดิม; cron orphan cleanup เดิม

### 4) PS5 rental (Phase 3)

```
rental_resources
  id, shop_id
  name               text            -- "PS5 #1"
  kind               text default 'ps5' | other
  hourly_rate_satang integer
  overtime_rate_satang integer null   -- null = ใช้อัตราปกติ
  billing_unit_minutes integer default 60   -- คิดเป็นบล็อก (เช่น 30/60 นาที)
  minimum_minutes    integer default 60
  grace_minutes      integer default 0
  is_active          integer boolean default true
  sort_order         integer default 0
  created_at, updated_at

rental_sessions
  id, shop_id
  resource_id → rental_resources.id
  customer_id → customers.id (set null, optional)
  customer_name / customer_phone snapshot (optional)
  status             text  active | ended | cancelled
  rate_snapshot_satang        integer   -- อัตราต่อชั่วโมง ณ ตอนเริ่ม
  billing_unit_minutes_snapshot integer
  minimum_minutes_snapshot    integer
  grace_minutes_snapshot      integer
  planned_end_at     text null           -- เวลาที่คาดว่าจะจบ (แสดง countdown)
  started_at         text not null       -- UTC instant
  ended_at           text null
  duration_minutes   integer null        -- คำนวณตอน stop
  charge_satang      integer null        -- คำนวณตอน stop (snapshot)
  note               text
  order_id           → orders.id (set null) -- บิลที่เก็บเงินตอน settle
  performed_by       → users.id           -- พนักงานที่เปิด/ปิด
  created_at, updated_at
```

- `domain/services/rental-billing.ts` (pure, รับ `now` เข้ามา):
  `quoteRentalCharge({startedAt, endedAt, rate, unitMinutes, minimumMinutes, graceMinutes})`
  → คิดตามบล็อก (ปัดขึ้น), ไม่ต่ำกว่า minimum, grace ฟรีเฉพาะส่วนเกิน (นิยามชัดใน test)
- Resource ใช้งานได้เมื่อไม่มี session `active` ของ resource นั้น (กันเปิดซ้อน — unique partial
  index / ตรวจใน transaction)
- Flow: `/shop/rental` เห็นการ์ดเครื่อง (ว่าง/ใช้งาน + เวลา) → เปิดเซสชัน (เลือกเครื่อง/ลูกค้า/
  เวลาที่คาด) → นับเวลา → **ขยายเวลา** (อัปเดต `planned_end_at`) → **หยุด** →
  ระบบคำนวณ `charge_satang` → เก็บเงิน (cash/QR/tab) → สร้าง order (`sale_type='rental'`,
  line `line_kind='rental'`, `metadata` = resource, startedAt, endedAt, minutes, rate) → `ended`
- ยกเลิกเซสชันก่อนเริ่มใช้งานได้ (`cancelled`, ไม่คิดเงิน) — audit ทุก action
- P3 (ยังไม่ทำ): จองล่วงหน้า/คิวรอเครื่อง, หน้าเช็คเครื่องว่างฝั่งลูกค้า, ค่าปรับ/มัดจำ

### 5) POS payment / shift / refund (Phase 4)

```
pos_shifts
  id, shop_id
  opened_by → users.id, opened_at
  opening_float_satang  integer
  closed_by → users.id, closed_at
  expected_cash_satang  integer null    -- คำนวณจาก payments ของกะ
  counted_cash_satang   integer null
  variance_satang       integer null
  status                text  open | closed
  note                  text

order_payments                   -- 1 บิลมีได้หลายรายการจ่าย (split)
  id, shop_id, order_id → orders.id
  method                text  cash | promptpay_qr | tab | transfer
  amount_satang         integer
  shift_id              → pos_shifts.id (set null)
  reference             text null       -- เลขอ้างอิง/สลิป (manual)
  performed_by          → users.id
  voided_at / voided_by / void_reason
  idempotency_key       text unique
  created_at

order_refunds                    -- คืนเงิน/ยกเลิกบิล (append-only)
  id, shop_id, order_id
  amount_satang, reason
  method (คืนตามวิธีจ่าย)
  shift_id, performed_by, created_at
```

- `orders.payment_status` ยังเป็นตัวสรุป (`paid` เมื่อยอดจ่ายรวม >= total − คืน)
- split payment: เช่น cash 100 + QR 50 → 2 แถวใน `order_payments`; `orders.payment_method`
  = `mixed` (เพิ่ม enum + ไล่แก้ label ตามที่ credit spec เตือนไว้)
- shift: เปิดกะด้วยเงินทอนตั้งต้น → ทุกการรับเงินบันทึก `shift_id` → ปิดกะนับเงินสดจริง →
  ระบบเทียบ `expected = opening + cash_in − cash_refund` → เก็บ variance + audit
- ปิดกะไม่ได้ถ้ามีบิล/เซสชันที่ยังไม่จ่ายค้างของกะ (หรือเตือนชัดเจน)
- Z-report รายวัน: ยอดแยกตาม `sale_type`/`line_kind`, วิธีจ่าย, จำนวนบิล, ส่วนลด, refund,
  เงินสดในลิ้นชัก, สต็อกที่ขายได้ (ต่อยอด analytics เดิม)

## Module gates (บน `shops`)

ทำตาม pattern ของ print (`print_allowed_by_admin` + `print_enabled`):

- `retail_allowed_by_admin` / `retail_enabled` (default: admin allow = true, shop enabled = false)
- `rental_allowed_by_admin` / `rental_enabled`
- print pricing ใช้ `print_enabled` เดิม (ไม่เพิ่ม gate ใหม่)

migration แรกของแต่ละเฟสเพิ่มคอลัมน์ + default ให้ร้านเดิม (ปิดไว้ก่อน ยกเว้น retail
เปิดได้ในหน้าตั้งค่า)

## Routes / UI

| Path | บทบาท | เฟส |
|---|---|---|
| `/shop/pos` | หน้าขายหน้าร้านแบบรวม (แท็บ สินค้า/เมนู/พิมพ์/เช่า) + ตะกร้าผสม + ชำระเงิน | 4 (เริ่ม skeleton 1) |
| `/shop/new-order` | POS เดิม (คงไว้; ลิงก์เข้าสู่ POS รวม) | เดิม |
| `/shop/products` | จัดการสินค้าปลีก + ราคา + เปิด/ปิด + สต็อก | 1 |
| `/shop/products/movements` | ประวัติรับเข้า/ปรับ/ขาย + รับเข้าสต็อก | 1 |
| `/shop/print` | คิวพิมพ์ (มีอยู่) + คิดราคา/ยืนยันชำระ + ตั้งราคา | 2 |
| `/shop/print/settings` | อัตราค่าพิมพ์ต่อร้าน | 2 |
| `/s/[slug]/print` | ลูกค้า: อัปโหลด → เห็น quote → จ่าย/รอชำระ (มีอยู่ ขยาย) | 2 |
| `/shop/rental` | แดชบอร์ดเครื่อง + เปิด/ขยาย/หยุด + เก็บเงิน | 3 |
| `/shop/rental/resources` | ตั้งค่าเครื่อง/ราคา/ขั้นต่ำ | 3 |
| `/shop/shifts` | เปิด/ปิดกะ + ประวัติ | 4 |
| `/shop/reports/daily` | รายงานปิดรอบวัน / Z-report | 4 |
| `/shop/settings` | toggle โมดูล (retail/rental) | 1/3 |
| `/kiosk` | (เฟสหลัง) เปิดขายสินค้าปลีก/ดูเครื่องว่าง — ไม่ทำใน MVP | P3 |

## Use cases (รายการหลัก)

**Retail:** `CreateProductUseCase`, `UpdateProductUseCase`, `ArchiveProductUseCase`,
`RestockProductUseCase` (purchase + movement), `AdjustStockUseCase`, `ListProductsUseCase`,
`ListInventoryMovementsUseCase`, `SellRetailLineUseCase` (ตรวจ/ตัดสต็อก atomic, เรียกจาก checkout),
`NotifyLowStockUseCase`

**Print:** `SetPrintPricingUseCase`, `QuotePrintJobUseCase` (อ่าน page_count + rules → ราคา),
`EstimatePrintPagesUseCase` (PDF/image), `MarkPrintJobPaidUseCase` (สร้าง/ผูก order + audit),
`CreateWalkInPrintJobUseCase`, `AdjustPrintPageCountUseCase` (ก่อนเริ่มพิมพ์)

**Rental:** `CreateRentalResourceUseCase`, `UpdateRentalResourceUseCase`,
`StartRentalSessionUseCase` (ตรวจเครื่องว่างใน transaction), `ExtendRentalSessionUseCase`,
`StopRentalSessionUseCase` (คำนวณ charge), `CancelRentalSessionUseCase`,
`SettleRentalSessionUseCase` (สร้าง order + payment), `ListRentalBoardUseCase`

**POS / Shift:** `CheckoutMixedBillUseCase` (ประกอบ order + items + stock + payment),
`SplitPaymentUseCase` / `RecordOrderPaymentUseCase`, `RefundOrderUseCase`,
`OpenShiftUseCase`, `CloseShiftUseCase` (คำนวณ expected/variance),
`GetDailyReportUseCase`

## Security / invariants

- ราคา/ยอด/ส่วนลด/ค่าเช่า/จำนวนหน้า **คำนวณฝั่ง server จาก DB** — ห้ามเชื่อ client
- สต็อกตัดใน transaction เดียวกับ order item + `idempotency_key` กัน double-submit
- เปิด rental session ซ้อนเครื่องเดียวกันไม่ได้ (transaction/unique constraint)
- `StopRentalSession` ใช้เวลาจาก server clock เท่านั้น (client ส่งแค่ action "หยุด")
- kiosk ยังใช้ `requireKioskShop()` เหมือนเดิม; POS counter ใช้ session เจ้าของ/พนักงาน
- สิทธิ์พนักงาน (`users.permissions`): `pos_sell` (ขาย/รับชำระ), `pos_refund` (คืนเงิน),
  `pos_shift` (เปิด-ปิดกะ) — เจ้าของ/แอดมิน impersonate ได้ทุกสิทธิ์; write POS/shift ใช้
  `requireShopPermission()` + audit (`actor.id`) + `sensitiveActionGuard` สำหรับ
  รับเงิน/คืนเงิน/เปิด-ปิดกะ
- PDPA: ข้อมูลลูกค้าใน rental/print ใช้ snapshot ชื่อ/เบอร์เหมือน order เดิม; ไม่เพิ่มข้อมูลอ่อนไหว
- ไฟล์พิมพ์ยังผ่าน auth-gated route เดิม; ไม่ public URL

## i18n

namespace ใหม่: `retail`, `rental`, `pos`, `shift` (เพิ่มใน `messages/th.json` +
`src/i18n/client-messages.ts` ตามที่ client component ใช้) · `print` namespace เดิมขยาย keys
ราคา/ชำระเงิน · ห้าม hardcode ข้อความ

## Phases + Progress

### Phase 1 — Retail + Stock (น้ำ/ขนม)
- [x] migration `0039`: `products`, `inventory_movements`, gate `shops.retail_*`
- [x] domain: entity + `stock.ts` + unit tests
- [x] repo interface + Drizzle impl + register container
- [x] use-cases retail + actions (permission/audit/rate-limit) + i18n `retail`
- [x] UI `/shop/products`, `/shop/products/movements`, toggle ใน settings
- [x] ขายผ่าน POS: เพิ่ม line `product` ใน order + ตัดสต็อก atomic + integration test
- [x] low-stock notification
- [x] gate: `tsc` ผ่าน · `npm test` ผ่านทั้งหมด · `next build` ผ่าน · depcruise/stylelint ผ่าน · ไฟล์ใหม่ผ่าน ESLint (repo-wide ESLint ยังมี error เดิมในไฟล์อื่นนอกขอบเขต)

### Phase 2 — Print pricing + payment
- [x] migration `0040`: `print_pricing_rules`, `print_jobs.page_count/price_satang/payment_status/order_id/...`
- [x] domain: `print-pricing.ts` + unit tests (ทุกชุดสี/กระดาษ/หน้า-หลัง/ขั้นต่ำ)
- [x] page count estimator (PDF/รูป) + fallback ให้ลูกค้าระบุ/พนักงานแก้
- [x] use-cases quote + paid + walk-in + adjust + actions + i18n
- [x] UI ตั้งราคา `/shop/print/settings`, ขยาย `/s/[slug]/print` (quote → จ่าย),
      `/shop/print` (ยืนยันชำระ/แก้จำนวนหน้า)
- [x] สร้าง order `sale_type='print'` เมื่อชำระแล้ว + integration test
- [x] gate เขียว

### Phase 3 — PS5 rental
- [x] migration `0041`: `rental_resources`, `rental_sessions`, gate `shops.rental_*`
- [x] domain: `rental-billing.ts` + unit tests (ปัดบล็อก, ขั้นต่ำ, grace, เกินเวลา)
- [x] repo + use-cases start/extend/stop/cancel/settle + actions + i18n `rental`
- [x] UI `/shop/rental` (board + timer), `/shop/rental/resources`, toggle settings
- [x] settle → order `sale_type='rental'` + integration test
- [x] gate เขียว

### Phase 4 — Unified POS + shift + report
- [x] migration `0042`: `pos_shifts`, `order_payments`, `order_refunds`, `orders.sale_type/shift_id`,
      `order_items.line_kind/ref_id/metadata`, enum `mixed`
- [x] use-cases checkout ผสม / split payment / refund / open-close shift / daily report
- [x] UI `/shop/pos` (ตะกร้าผสมทุกประเภท), `/shop/shifts`, `/shop/reports/daily`
- [x] ใบเสร็จรวม (print view) + audit ครบ
- [x] analytics ขยายแยกตาม `sale_type`/`line_kind`
- [x] integration tests: split payment, refund, shift variance, mixed bill
- [x] gate เขียว

### Phase 5 — ต่อยอด (ยังไม่ล็อก)
- [x] จอง/คิว PS5 ล่วงหน้า + หน้าเช็คเครื่องว่างฝั่งลูกค้า (slot picker ผูกตารางว่าง, ดู/ยกเลิกการจองเอง, แจ้งเตือนร้าน/เตือนคิว)
- [x] ต่อยอดจอง PS5 รอบ 2 — คิวรอ (waitlist), สถานะรอยืนยันจากร้าน, มัดจำ PromptPay QR พร้อมหมดอายุอัตโนมัติ
- [x] ต่อยอดจอง PS5 รอบ 3 — คืน/ยึดมัดจำตอนยกเลิก/ปฏิเสธ/ไม่มา (พร้อม override), เลื่อนนัดได้ทั้งร้านและลูกค้า,
      คิวรอถูกแจ้งอัตโนมัติเมื่อช่วงเวลาว่าง (ยกเลิก/ปฏิเสธ/หมดอายุ/เลื่อนนัด/ปิดเซสชัน), นับสถิติไม่มาต่อเบอร์ (90 วัน)
- [x] module shell ของให้เช่า — `app/(shop)/shop/rental/layout.tsx` + `ShopModuleShell`/`ModuleNav`
      (ปุ่ม back ไป `/shop`, เมนูกระดาน/คิวจอง/เครื่อง-ราคา/ตั้งค่า, ซ่อน `AppTabBar` ร้านใน `/shop/rental/*`)
- [x] focus shell แยกสำหรับงานเดี่ยว — ลูกค้าจอง PS5 (`app/(shop-customer-focus)/s/[slug]/rental`,
      back ไป `/s/[slug]`) และพนักงานเปิดออเดอร์ (`app/(staff-focus)/staff`, back ไป `/staff/pos`)
      ใช้ `FocusShell` top bar บาง ๆ ไม่มี header/tab bar กลางปน
- [x] จอคุมเครื่องเกมสำหรับพนักงาน (`app/(rental-focus)/rental/attendant`) — สิทธิ์ใหม่
      `rental_manage` (เจ้าของ/แอดมิน impersonate ใช้ได้), ปุ่ม `หยุด + เก็บเงิน` / `หยุดก่อน`,
      เริ่ม/ขยาย/ยกเลิก/เก็บเงิน, timer สด, สรุปว่าง/ใช้งาน/เกินเวลา/รอชำระ, เปิดจอค้าง + refresh อัตโนมัติ,
      แสดงคิวจองวันนี้พร้อมเช็คอินเริ่มเซสชันผูกกับการจอง, พนักงานกด "ไม่มา / ปล่อยเครื่อง" ได้
      และมีการ์ดเครื่องเตือนคิวจองถึงเวลา/ใกล้ถึงเวลา
- [x] จอคิวออเดอร์สด (KDS) — `/shop/orders/kds` (เจ้าของ/แอดมิน) และ `/staff/orders/kds`
      (พนักงานที่มี `pos_sell`) ใน `app/(kds-focus)` ใช้ `FocusShell` (back ไป `/shop/orders`
      หรือ `/staff/orders`), สรุปจำนวนรอรับ/กำลังทำ/พร้อมเสิร์ฟ, การ์ด `OrderQueue` โหมด KDS
      (refresh 15 วิ, ปุ่มเลื่อนสถานะ + ยืนยันรับเงิน + ยกเลิก, ไม่มี history/ปุ่มจัดการไรเดอร์)
      และปุ่ม "โหมดจอคิว" บนหน้า `/shop/orders` / `/staff/orders`
- [x] โหมดพิมพ์ station — `/shop/print` ย้ายเข้า `app/(print-focus)` ใช้ `FocusShell`
      (back ไป `/shop`, ปุ่มตั้งราคาพิมพ์ใน top bar), เหลือคิวงานพิมพ์ + ฟอร์ม walk-in;
      `/shop/print/settings` ยังอยู่ใน shell ร้าน
- [x] action คิวออเดอร์เปิดให้พนักงาน `pos_sell` — `advanceOrderStatusAction` และ
      `confirmOrderPaymentAction` เปลี่ยนเป็น `requireShopPermission("pos_sell")` +
      rate-limit guard ผ่าน `sensitiveActionGuard` (audit เป็น actor จริง)
- [ ] kiosk ขายสินค้าปลีก (ตู้เย็น self-pickup) — ต้องคิดเรื่อง trust/สต็อกก่อน
- [ ] barcode scanner + เครื่องพิมพ์ใบเสร็จ ESC/POS
- [x] สิทธิ์พนักงานรายโมดูล (ขาย/คืนเงิน/ปิดกะ/คุมเครื่องเช่า)
- [x] รายงานกำไร (ใช้ `cost_satang`) + มูลค่าสต็อก

## Decisions ที่ยังต้องยืนยันก่อนลงโค้ดแต่ละเฟส

1. **Print:** คิดราคาแบบไหน (ต่อหน้า ขาวดำ/สี × กระดาษ, หน้า-หลังลดไหม, ขั้นต่ำเท่าไร)?
   ลูกค้าจ่ายก่อนพิมพ์หรือจ่ายตอนรับงาน? ให้ลูกค้าระบุจำนวนหน้าเองได้ไหม?
2. **PS5:** มีกี่เครื่อง? คิดเป็นชั่วโมงหรือบล็อก 30 นาที? ขั้นต่ำ/grace/อัตราเกินเวลา?
   ต้องมีระบบจองล่วงหน้าใน MVP ไหม? เก็บมัดจำไหม?
3. **Retail:** ใช้บาร์โค้ดสแกนเนอร์ไหม? ต้องตัดสต็อกทุกชิ้นไหม (มีของที่ไม่นับสต็อก)?
   ต้องการขายผ่าน kiosk หรือขายที่เคาน์เตอร์อย่างเดียว?
4. **POS/Shift:** ต้อง split payment/refund ในเฟสแรกไหม? ต้องพิมพ์ใบเสร็จหรือโชว์บนจอพอ?
   ใครเปิด-ปิดกะได้ (เจ้าของ/พนักงาน)?

## Test plan / Acceptance (ภาพรวม)

- stock: ขายเกินสต็อก → ปฏิเสธ · ขาย 2 ครั้งพร้อมกัน → ตัดครั้งเดียว (idempotent) · adjust/waste เพิ่ม ledger ถูก
- print: 10 หน้า ขาวดำ A4 2 ชุด หน้า-หลัง → ราคาตรงตามสูตร · ขั้นต่ำทำงาน · ชำระแล้วสร้าง order ครั้งเดียว
- rental: เริ่ม 10:00 หยุด 11:05 อัตรา 100/ชม. บล็อก 60 ขั้นต่ำ 60 → คิด 2 บล็อก ·
  เปิดซ้อนเครื่องเดียวกันไม่ได้ · หยุดแล้ว settle สร้าง order ครั้งเดียว
- shift: เปิดกะ 500 + ขายสด 1,200 − คืน 200 → expected 1,500 · นับจริง 1,450 → variance −50
- mixed bill: น้ำ + ปริ้นต์ + PS5 ในบิลเดียว → order เดียว, line_kind ถูก, ยอดรวม/analytics แยกถูก
- regression: kiosk/menu/order/credit tab เดิมต้องผ่านเทสเดิมทั้งหมด
