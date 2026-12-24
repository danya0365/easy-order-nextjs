# Spec: บัญชีเงินเชื่อลูกค้า (Customer credit / "ลงบัญชี") — 2026-12-14

> สถานะ: **P1 + P2 + บัตรประชาชนลูกหนี้ (PDPA) เสร็จ** · เจ้าของงาน: agent session 2026-12-14 · เอกสารนี้คือ source of truth
> ของฟีเจอร์ — อัปเดต checkbox ทุกครั้งที่ทำขั้นนั้นเสร็จ (ใช้ดู progress)
> คู่มือใช้งานสำหรับ Admin / เจ้าของร้าน / พนักงาน: [`docs/manuals/customer-credit/README.md`](../manuals/customer-credit/README.md)
> (+ [ฉบับ HTML พร้อมภาพหน้าจอ](../manuals/customer-credit/index.html))

## โจทย์

ร้านขายของเจอลูกค้าประจำที่ "ขอเซ็น / ขอติดไว้ก่อน" (สั่งก่อน จ่ายทีหลัง) แล้วบางคนไม่มาจ่าย
ระบบต้องทำให้ **ร้านกลายเป็นเจ้าหนี้ที่ตามเก็บได้จริง** ไม่ใช่สมุดจดหนี้ที่หายไปกับคน

## หลักคิดที่ใช้ตัดสินทุกดีไซน์

1. **ตัวตนก่อนเชื่อ** — เปิดบัญชีได้เฉพาะลูกค้าที่มีชื่อ+เบอร์ในระบบ และ **ร้านเป็นคนอนุมัติ**
2. **มีเพดาน + วันครบกำหนด** — ไม่มีเพดาน = หาย
3. **หยุดเชื่อทันทีเมื่อค้าง** — เลยกำหนด/เกินวงเงิน → ลงบัญชีใหม่ไม่ได้ (ซื้อสดยังได้)
4. **จ่ายง่ายกว่าหนี** — เห็นยอดชัด, จ่ายบางส่วนได้, QR พร้อมเพย์เดิม, ทวงด้วยข้อความสำเร็จรูป,
   จ่ายตรงเวลาได้แต้ม + วงเงินขึ้น
5. **ไม่คิดดอกเบี้ย/ค่าปรับ** — เลี่ยงประเด็นกฎหมายสินเชื่อ; ใช้ "ตัดสิทธิ์เชื่อ" แทน
6. **ไม่โชว์ยอดหนี้บนจอ kiosk รวม** — เป็นจอสาธารณะ (privacy)

## Decisions ที่ล็อกแล้ว (2026-12-14)

| หัวข้อ | ข้อสรุป |
|---|---|
| ใครเปิดบัญชี | **ร้านเปิดเองเท่านั้น** (เจ้าของ/พนักงานที่ได้รับสิทธิ์) — กำหนดวงเงิน + dueDays |
| ช่องทางลงบัญชี | **counter** (พนักงานกด) + **kiosk** เฉพาะเครื่องที่มี member cookie ของลูกค้าคนนั้น |
| การทวง | **in-app + `/me` + ปุ่มโทร/SMS สำเร็จรูป** (ไม่มี SMS provider ใน MVP) |
| overdue | **บล็อกเฉพาะลงบัญชีใหม่** — ซื้อสดยังทำได้ |
| กระเป๋าแต้ม | แต้มออกเมื่อ **จ่ายจริง** (เหมือนเดิม) — ออเดอร์ลงบัญชีได้แต้มตอนเคลียร์ |
| เอกสารลูกหนี้ | **บังคับรูปถ่ายบัตรประชาชน + บันทึกความยินยอม (PDPA)** ทุกบัญชี ก่อนเปิดใช้ลงบัญชีใหม่ — เจ้าของร้าน/Admin impersonate เท่านั้นที่อัปโหลด/ดู/ลบได้ (2026-12-23) |

## Non-goals (ห้ามทำใน MVP)

- ดอกเบี้ย / ค่าปรับ / ดอกเบี้ยทบต้น
- payment gateway / ตัดบัตร / ตัวกลางรับประกันหนี้
- ให้ลูกค้าตั้งวงเงินเอง หรืออนุมัติตัวเอง
- credit scoring จากบุคคลที่สาม / KYC ระดับธนาคาร
- ลงบัญชีผ่านช่องทาง online (ต้องมี KYC ก่อน — เก็บเป็น P3)
- ลบแถว ledger ทุกกรณี (แก้ผิด = void/writeoff เท่านั้น)
- เก็บตัวบัตรประชาชนจริง / ใช้รูปบัตรเพื่อการตลาด / ให้พนักงานหรือลูกค้าเข้าถึงรูปบัตร

## กฎการคำนวณ (domain)

```
allowed  ⟺ account.status === "active"
          ∧ hasCreditIdCard(account)        // มีรูปบัตร + บันทึก consent แล้ว
          ∧ outstandingSatang + orderTotalSatang <= creditLimitSatang
          ∧ ไม่มีบิลค้างที่เลย dueAt

reason code: "ok" | "no-account" | "closed" | "suspended"
             | "missing-id-card" | "over-limit" | "overdue"
```

- `dueAt` ของออเดอร์ = วันที่วางบิล + `dueDays` โดยนับด้วย **Bangkok day boundary**
  (reuse logic เดียวกับ `src/domain/services/credit.ts` — ห้ามคำนวณ timezone ใหม่)
- ยอดค้าง (`outstandingSatang`) = ผลรวม ledger แบบ denormalised, อัปเดต atomic คู่กับ ledger row
- รับเงินตัด **FIFO** (บิลเก่าสุดก่อน) → เมื่อยอดจัดสรรของบิลครบ → `orders.payment_status = 'paid'`
- แต้ม: เรียก `EarnPointsFromOrderUseCase` ตอนบิลถูกจ่ายครบ (idempotent per orderId อยู่แล้ว)

## Data model

### ตารางใหม่

```
customer_credit_accounts          -- 1 บัญชี : 1 (shop, customer)
  id
  shop_id            → shops.id (cascade)
  customer_id        → customers.id (cascade)   unique(shop_id, customer_id)
  status             text  active | suspended | closed   default 'active'
  credit_limit_satang integer not null default 0
  due_days           integer not null default 7
  outstanding_satang integer not null default 0     -- denormalised
  note               text
  opened_by          → users.id
  opened_at          text
  suspended_at       text
  suspended_reason   text
  -- เอกสารลูกหนี้ (PDPA) — เพิ่มใน migration 0050
  id_card_photo_key           text null   -- private key: credit-ids/<shopId>/<customerId>-<nonce>.<ext>
  id_card_photo_uploaded_at   text null
  id_card_photo_uploaded_by   → users.id null
  id_card_consent_at          text null
  id_card_consent_version     text null   -- เช่น "2026-12-23" (เวอร์ชันข้อความแจ้ง/ยินยอม)
  created_at / updated_at

tab_payments                      -- หัวใบรับเงิน (1 ครั้งรับเงิน = 1 row)
  id
  shop_id, customer_id
  amount_satang      integer not null
  method             text  cash | promptpay_qr | transfer
  receipt_no         text
  note               text
  performed_by       → users.id not null
  voided_at / voided_by / void_reason
  created_at

customer_credit_ledger            -- immutable, signed
  id
  shop_id, customer_id
  type               text  charge | payment | adjust | writeoff
  amount_satang      integer not null      -- charge +, payment/writeoff −
  balance_after_satang integer not null
  order_id           → orders.id (set null)
  payment_id         → tab_payments.id (set null)
  idempotency_key    text unique           -- charge:<orderId> / pay:<paymentId>:<orderId> / writeoff:<orderId>
  note               text
  actor_user_id      → users.id
  created_at
```

### คอลัมน์เพิ่มบน `orders`

- `due_at` text null — เฉพาะออเดอร์ที่ลงบัญชี (ISO instant)
- `ORDER_PAYMENT_METHODS` เพิ่ม `"tab"` → ต้องไล่แก้ **28 จุด** ที่ switch/label เรื่องวิธีจ่าย
  (ครัว, ใบเสร็จ, รายงาน, staff UI, kiosk) ไม่งั้น label เพี้ยน

## Flow

### 1) เปิดบัญชี (ร้านทำ)
`/shop/customers/[id]` → section "บัญชีเงินเชื่อ" → วงเงิน (บาท) + dueDays + **รูปถ่ายบัตรประชาชนลูกหนี้ + ติ๊กยืนยันความยินยอม** → เปิด
- write ผ่าน `requireShopWrite()` + audit + `sensitiveActionGuard`
- **บังคับ:** ไม่มีรูป/ไม่ยินยอม → เปิดบัญชีไม่ได้; รูปต้องเป็น PNG/JPG/WEBP/HEIC จริง (ตรวจ magic bytes) ≤ 5MB; บันทึก `id_card_consent_at` + `id_card_consent_version`
- เก็บไฟล์แบบ private ที่ `credit-ids/<shopId>/<customerId>-<nonce>.<ext>` ไม่มี public URL
- เปิดซ้ำไม่ได้ (unique) — แก้วงเงิน/ระงับได้ภายหลัง
- บัญชีเก่าที่ไม่มีรูป/ความยินยอม (ก่อน migration 0050) **ลงบัญชีใหม่ไม่ได้** (`missing-id-card`) แต่ยังรับชำระบิลค้างเดิมได้; เจ้าของอัปโหลดรูป+ความยินยอมที่หน้าบัญชีเพื่อปลดล็อก

### 1.1) จัดการ/ลบรูปบัตรประชาชน (PDPA)
- `/shop/tabs/[customerId]` มีการ์ด **"รูปถ่ายบัตรประชาชนลูกหนี้"** (เจ้าของร้าน/Admin impersonate): preview ผ่าน private route, เปลี่ยนรูป (ต้องยินยอมใหม่ + บันทึก consent version ใหม่), ลบรูป (ล้าง key/timestamp/consent; บิลค้างเดิมยังชำระได้ แต่ลงบัญชีใหม่ไม่ได้จนกว่าจะเพิ่มใหม่)
- เปลี่ยนรูป: บันทึก key ใหม่ก่อน แล้วลบ blob เก่า; ถ้า DB error ให้ลบ blob ใหม่ทิ้ง
- `AnonymizeCustomerUseCase` (PDPA erasure) ลบรูป + ล้างฟิลด์ consent ของบัญชีเงินเชื่อด้วย
- `CleanOrphanedFilesUseCase` ดูแล namespace `credit-ids/` (24h grace; referenced keys จาก `allIdCardPhotoKeys()`)
- **legal/PDPA note:** บัตรประชาชนไทยอาจแสดงศาสนา = ข้อมูลอ่อนไหวตาม PDPA มาตรา 26 ต้องมี **ความยินยอมชัดแจ้ง** (หรือฐานอื่นตามกฎหมาย) + แจ้งวัตถุประสงค์ตามมาตรา 23 + เก็บเท่าที่จำเป็น (มาตรา 22) + มาตรการความมั่นคงปลอดภัย (มาตรา 37) + สิทธิ์เจ้าของข้อมูล/ลบ; แนะนำปิดทับศาสนาก่อนถ่าย/ถ่ายเฉพาะด้านที่จำเป็น, ไม่เก็บตัวบัตรจริง, ปรึกษาที่ปรึกษากฎหมายไทยก่อนใช้จริง

### 2) ลงบัญชี
- **counter** (`/shop/new-order`, `/staff`): ตัวเลือกวิธีจ่าย "ลงบัญชี" แสดงเฉพาะเมื่อลูกค้าที่เลือกมีบัญชี active
- **kiosk**: ปุ่ม "จ่ายทีหลัง" แสดงเฉพาะเมื่อเครื่องมี `eo_member_<slug>` ของลูกค้าที่มีบัญชี active
  และไม่ติด overdue — ข้อความสั้น ๆ "ยอดนี้จะลงบัญชี · ครบกำหนด <วันที่>" (ไม่โชว์ยอดค้างเดิม)
- `PlaceOrderUseCase` ตรวจ policy จาก DB เท่านั้น (ไม่เชื่อ client) แล้ว:
  1. insert order (`payment_method='tab'`, `payment_status='unpaid'`, `due_at`)
  2. insert ledger `charge` + bump `outstanding_satang` (atomic)
  3. order เข้าครัวตามปกติ (ไม่ block การทำอาหาร)

### 2.1) การชำระหนี้เดิมกับสินค้าใหม่ (สถานะปัจจุบัน — ตรวจ 2026-12-23)
- **มีระบบชำระหนี้ค้างแล้ว:** `/shop/tabs/[customerId]` → `SettleTabPaymentUseCase` รับชำระเต็ม/บางส่วน FIFO ต่อบิล, void, write-off; สถานะ `suspended` ก็รับชำระได้; ชำระครบ 0 แล้ว auto-reactivate
- **ยังไม่รองรับการชำระหนี้เก่ารวมกับสินค้าใหม่ในบิลเดียว:** `CheckoutMixedBillUseCase` ทำ mixed bill ได้เฉพาะรายการใหม่ (เมนู/retail/print/rental) และใช้ `tab` เป็นวิธีจ่ายของ **ยอดบิลใหม่เท่านั้น** — ถ้าเอา `tab` ผสมกับ tender อื่นจะ reject `tab_mixed_unsupported`; ไม่มีการ allocate เงินไปบิลเงินเชื่อเก่า
- **วิธีปฏิบัติ:** ชำระหนี้เก่าแยกที่ `/shop/tabs/[customerId]` ก่อน/หลัง แล้วจึงขายสินค้าใหม่ด้วย cash/PromptPay/โอน/ลงบัญชี (ถ้าลงบัญชีใหม่จะเพิ่มบิลใหม่); ถ้าต้องการ "จ่ายหนี้เก่า + ซื้อของใหม่" ในใบเสร็จเดียว ต้องออกแบบ use case/ledger allocation + UI ใหม่ (ยังไม่ทำ)
- บิลลงบัญชีรับเงินได้ที่หน้าบัญชีเงินเชื่อเท่านั้น (ไม่ใช่ confirm payment ในคิวออเดอร์)

### 3) เห็นยอด
- ร้าน: `/shop/tabs` — รายชื่อลูกหนี้ (ยอดค้าง, บิลเก่าสุด, due, สถานะ) + aging buckets 0–7 / 8–30 / 30+
  + ปุ่มรับเงิน / โทร (`tel:`) / ส่ง SMS (`sms:` พร้อมข้อความสำเร็จรูป)
- ลูกค้า: `/s/[slug]/member` + `/me` — ยอดค้าง + กำหนดชำระ + ปุ่มจ่าย (โชว์ QR พร้อมเพย์ของร้าน)
- หน้า `/shop/customers/[id]`: ledger ย้อนหลัง + ประวัติรับเงิน

### 4) รับเงิน (เต็ม/บางส่วน)
`/shop/tabs/[customerId]/settle` → ระบุจำนวน + วิธี → allocate FIFO → void ได้ถ้ากดผิด
- บิลที่ครบ → `paid` (+ แต้ม) · บิลที่ยังไม่ครบ → ค้างต่อ
- `/staff/collect` (พนักงาน `credit_collect`): สแกน QR ลูกค้า (แสดงบน `/s/[slug]/orders` เมื่อมียอดค้าง) หรือกรอกรหัส → `LookupCreditByQrUseCase` resolve เฉพาะร้านที่สแกน → แสดง `StaffCreditCollectCard` แล้ว settle ผ่าน `settleTabPaymentAction` เดิม

### 5) overdue (cron)
`CRON_TABS` (เพิ่มใน `app/api/cron/jobs.ts`, default on) รายวัน:
- บิลเลย `due_at` + ยัง unpaid → ถือว่า overdue
- ระงับบัญชีอัตโนมัติ (`status='suspended'`, `suspended_reason='overdue'`) + แจ้งเตือนร้าน (in-app/LINE)
- ร้านกด "ผ่อนผัน/เปิดต่อ" ได้ (audit)

## Routes / UI

| Path | บทบาท |
|---|---|
| `/shop/tabs` | ทะเบียนลูกหนี้ + aging + ทางลัดทวง |
| `/shop/tabs/[customerId]` | ledger + รับเงิน + ตั้งค่า/ระงับ |
| `/shop/customers/[id]` | section เปิด/แก้วงเงินบัญชีเงินเชื่อ |
| `/shop/new-order`, `/staff` | เลือกวิธีจ่าย "ลงบัญชี" |
| `/kiosk` | ปุ่มจ่ายทีหลัง (gate ด้วย member cookie) |
| `/s/[slug]/member`, `/me` | ยอดค้างของลูกค้า |
| `/api/credit-id-cards/[customerId]` | รูปบัตรประชาชนลูกหนี้ (private; เจ้าของร้าน/Admin impersonate เท่านั้น; `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`) |

## Security / tenancy / PDPA

- ทุก query scope `shopId`; repo + secret service มี `import "server-only"`
- write: `requireShopWrite()` + audit (`actor.id`) + `sensitiveActionGuard` สำหรับเปิด/แก้/ระงับ/void/writeoff;
  `settleTabPaymentAction` ใช้ `requireShopPermission("credit_collect")` (owner/admin ผ่านอัตโนมัติ; `branch_staff` ต้องได้สิทธิ์) + audit actor เป็น staff + rate-limit key `tab_settle:<shopId>:<actorId>`
- kiosk: `requireKioskShop()` + ตรวจบัญชีจาก DB; ไม่รับ `customerId` ดิบจาก client โดยไม่ตรวจ cookie
- action รับเงินต้อง idempotent (double-submit ไม่ทำให้ยอดติดลบ)
- PDPA (ข้อมูลหนี้): เก็บเท่าที่จำเป็น (ชื่อ/เบอร์/ยอด); ไม่ลบ customer ที่มียอดค้าง (soft) ; ระบุใน privacy ว่ามีข้อมูลหนี้
- PDPA (รูปบัตรประชาชนลูกหนี้):
  - **เข้าถึง:** เจ้าของร้าน (`shop_owner` ของร้านนั้น) หรือ `platform_admin` ที่ impersonate ร้านนั้นเท่านั้น; `branch_staff` / ลูกค้า / kiosk / public = 401/403/404 — ไม่มี public URL, ไม่มีใน CSV export/statement/member pages, staff customer detail แสดงแค่สรุปยอด (ไม่ใช่รูป/ฟิลด์บัตร)
  - **การเก็บ:** ไฟล์ private ใต้ `credit-ids/<shopId>/`; key ตรวจ prefix ตาม `shopId` ก่อนอ่าน; route ตรวจ `ID_RE` กัน path traversal; ตรวจ magic bytes + 5MB; bug/DB error ลบไฟล์ใหม่ทิ้ง
  - **ความยินยอม/แจ้ง:** ฟอร์มมีลิงก์ `/privacy`, กล่องหนังสือแจ้ง PDPA และ checkbox ยืนยันว่าลูกหนี้ได้รับแจ้ง+ยินยอม; บันทึก `id_card_consent_at` + `id_card_consent_version`; เปลี่ยนรูปต้องยินยอมใหม่; ลบรูป = ถอนความยินยอมและหยุดใช้ลงบัญชีใหม่
  - **สิทธิ์เจ้าของข้อมูล:** ลบรูป/ล้าง consent ได้; `AnonymizeCustomerUseCase` ลบรูป+ล้างฟิลด์; เอกสารสาธารณะ `/privacy` อธิบายวัตถุประสงค์/สิทธิ์/การลบ
  - **กฎหมายไทย (ไม่ใช่คำปรึกษากฎหมาย):** บัตรประชาชนไทยมีข้อมูลอ่อนไหว (ศาสนา) ตาม PDPA มาตรา 26 → ต้องมีความยินยอมชัดแจ้ง/ฐานกฎหมายที่เหมาะสม, แจ้งวัตถุประสงค์ตามมาตรา 23, เก็บเท่าที่จำเป็น (มาตรา 22), รักษาความมั่นคงปลอดภัย (มาตรา 37), รองรับสิทธิ์/ลบ และแจ้งเหตุละเมิดถ้าเกิด; แนะนำปิดทับศาสนา, ไม่เก็บตัวบัตรจริง, กำหนดระยะเก็บ/ลบเมื่อสิ้นสุดบัญชี, ตรวจ DPA ถ้าใช้ R2/ผู้ให้บริการ และปรึกษาที่ปรึกษากฎหมาย/DPO ก่อนนำไปใช้เชิงพาณิชย์

## i18n

namespace ใหม่ **`tabs`** ใน `messages/th.json` + เติม `src/i18n/client-namespaces.ts` (shop/staff/kiosk ตามที่ใช้จริง)

## Progress

### P1 — MVP (ใช้งานได้จริง) — เสร็จ
- [x] 1. schema 3 ตาราง + `orders.due_at` + enum `tab` (+ migration `0035`) + entity types
- [x] 2. `src/domain/services/credit-tab.ts` (policy: decision / dueDate / overdue / aging) + unit test
- [x] 3. repository interfaces + Drizzle impl + register container
- [x] 4. use cases: Open/Update/Suspend account, Settle tab payment (FIFO, void), WriteOff, ListDebtors
- [x] 5. `PlaceOrderUseCase` รองรับ `tab` (policy จาก DB + charge ledger atomic + dueAt)
- [x] 6. actions + permission/rate-limit/audit (open/update/suspend/settle/writeoff)
- [x] 7. UI `/shop/tabs` + `/shop/tabs/[customerId]` + section ใน `/shop/customers/[id]`
- [x] 8. counter/staff: เลือกวิธีจ่าย "ลงบัญชี"
- [x] 9. kiosk: ปุ่มจ่ายทีหลัง (member cookie gate, server-computed flag)
- [x] 10. `/s/[slug]/orders` (member) + `/me`: ยอดค้างลูกค้า
- [x] 11. cron `CRON_TABS` (overdue → suspend + notify) + i18n `tabs`
- [x] 12. integration tests + gate เขียว (`tsc`, `lint:all`, `npm test`, `next build`)
  - `tsc` / `npm test` (435 passed) / `next build` / `depcruise` เขียว; eslint ไฟล์ใหม่สะอาด (repo-wide `lint:all` ยังมี error เดิม ~100 รายการนอกขอบเขตฟีเจอร์)

### P2 — เก็บเงินเก่งขึ้น — เสร็จ
- [x] aging report export (CSV) + สรุปยอดค้างรายวันใน analytics
  - `agingSummary()` (buckets current/1–7/8–30/30+) → การ์ดใน `/shop/analytics` + `/shop/tabs`; CSV ต่อบิลที่ `/api/shop/tabs/export` (owner-only, เบอร์ถูก mask สำหรับ admin impersonate, audit `tabs_exported`)
- [x] ข้อความทวงสำเร็จรูปหลายแบบ (ก่อนครบกำหนด/เลยกำหนด/ขอบคุณ) + คัดลอก/แชร์ผ่าน LINE
  - `TabReminderBox` ในหน้า `/shop/tabs/[customerId]` มีปุ่มคัดลอก, SMS, แชร์ LINE (`line.me/R/msg/text/`) และโทร
- [x] มัดจำก่อน (จ่าย 30% แล้วลงบัญชีส่วนที่เหลือ)
  - `orders.deposit_satang` (migration `0036`), เฉพาะออเดอร์เคาน์เตอร์ (`channel: counter`) + paymentMethod `tab`; ตรวจวงเงินจากยอดคงเหลือหลังหักมัดจำ; ledger charge = total − deposit; ปุ่ม "มัดจำ 30%" ใน `/shop/new-order`
- [x] ปรับวงเงินอัตโนมัติเมื่อจ่ายตรงเวลาติดกัน N ครั้ง
  - opt-in ต่อบัญชี (`auto_increase_enabled`, `on_time_streak`); ครบ 3 บิลที่ปิดตรงเวลา → +10% ปัดขึ้นขั้นละ ฿100 (ไม่เกิน ฿1,000,000); บิลที่ปิดสายรีเซ็ต streak เป็น 0
- [x] ใบเสร็จ/statement ต่อลูกค้า (print/PDF)
  - หน้า `/shop/tabs/[customerId]/statement` พิมพ์/บันทึก PDF ผ่าน browser print (ใบแจ้งยอด + บิลค้าง + ประวัติรับชำระ)

### P2.5 — บัตรประชาชนลูกหนี้ + PDPA — เสร็จ (2026-12-23)
- [x] schema: คอลัมน์ `id_card_*` + consent version (migration `0050_credit_id_card.sql`)
- [x] domain: `validateCreditIdCardImage` + `hasCreditIdCard` + reason `missing-id-card`
- [x] use cases: `OpenCreditAccountUseCase` บังคับรูป+consent; `UploadCreditIdCardUseCase`; `RemoveCreditIdCardUseCase`; `AnonymizeCustomerUseCase` ลบรูป
- [x] actions: `openCreditAccountAction`, `uploadCreditIdCardAction`, `removeCreditIdCardAction` (owner/admin + audit + rate-limit)
- [x] private route `/api/credit-id-cards/[customerId]` + UI `CreditIdCardFields` / `CreditIdCardPanel` + badges/คำเตือน
- [x] eligibility: `/shop/new-order`, `/shop/pos`, `/staff/pos`, kiosk, print, rental, POS checkout ใช้ `tabDecision`/`hasCreditIdCard`
- [x] cleanup orphan `credit-ids/` + cron wiring + tests (unit/integration/route/anonymize/cleanup)
- [x] เอกสาร: spec, `/privacy`, คู่มือ README/HTML, CHANGELOG

### P2.6 — พนักงานรับชำระหนี้เงินเชื่อ — เสร็จ (2026-12-24)
- [x] สิทธิ์ `credit_collect` ใน `STAFF_PERMISSIONS` + labels `/shop/staff`; owner/admin impersonate ผ่านอัตโนมัติ
- [x] `settleTabPaymentAction` ใช้ `requireShopPermission("credit_collect")` + rate-limit key `tab_settle:<shopId>:<userId>` + audit actor เป็น staff
- [x] `StaffCreditCollectCard` ที่ `/staff/orders/[id]` (บิล `tab`) และ `/staff/customers/[id]` (เต็ม/บางส่วน FIFO, แสดงบิลค้าง/ไฮไลต์บิลนี้)
- [x] guards/nav `/staff/orders`, `/staff/orders/[id]`, `/staff/orders/[id]/receipt` รองรับ `credit_collect` + i18n (`shop.permCreditCollect`, `tabs.staffCollect*`)
- [x] tests: `src/presentation/actions/credit-tab-actions.integration.test.ts` (partial/full + audit staff, no-permission/cross-shop/overpay/zero, owner implicit)

### P3 — QR settle ที่เคาน์เตอร์ — เสร็จ (2026-12-24)
- [x] ลูกค้า: `MemberCard` บน `/s/[slug]/orders` แสดง QR (เฉพาะ `publicCode`) เมื่อมียอดค้าง — ไม่ใส่ claim secret
- [x] `LookupCreditByQrUseCase`: รองรับ bare code / claim URL / legacy `?c=` · ปฏิเสธ erased/malformed · scope `shopId`
- [x] `/staff/collect` (`requireStaffPagePermission("credit_collect")`): สแกนกล้อง (`qr-scanner` lazy) หรือกรอกรหัส → แสดง `StaffCreditCollectCard` (settle เดิมผ่าน `settleTabPaymentAction`, FIFO; ไม่มี write ตอนสแกน)
- [x] nav staff `/staff/collect` (gate `credit_collect`) + i18n `layout.navCollect`, `publicPages.memberQr*`, `tabs.staffCollect*`
- [x] tests: `LookupCreditByQrUseCase.test.ts` (bare/claim/legacy, no-account, cross-shop, malformed/erased) + `app-nav.test.ts`
- [x] E2E (Playwright): `tests/e2e/qr-collect.spec.ts` + fixture seed — manual code → open bill → partial/full settle, not-found / zero-balance states, `credit_collect` permission redirect/nav; camera scan remains a manual device check

### P3 — ทางเลือก
- [ ] SMS/LINE หาลูกค้าโดยตรง (ต้องมี provider + consent)
- [ ] ลงบัญชีผ่าน online ordering (ต้องมี KYC)

## Test plan / Acceptance

- policy: ไม่เกินวงเงิน → allowed · เกิน → `over-limit` · overdue → `overdue` · ระงับ → `suspended`
- dueAt: วางบิล 23:30 Bangkok + 7 วัน → วันที่ถูกต้อง (ไม่เพี้ยนข้ามวัน/timezone)
- settle: จ่ายบางส่วน 2 ครั้ง → บิลครบ → `paid` + แต้มออกครั้งเดียว
- idempotency: กดรับเงินซ้ำ (network retry) → ยอดไม่ติดลบ, ledger ไม่ซ้ำ
- void: ยกเลิกการรับเงิน → ยอดคืน + สถานะบิลกลับเป็น unpaid
- tenancy: ร้าน A รับเงิน/เห็นยอดของร้าน B ไม่ได้
- kiosk: ไม่มี cookie / cookie ของคนอื่น → ลงบัญชีไม่ได้
- overdue cron: ระงับเฉพาะบัญชีที่มีบิลเลยกำหนด, ไม่แตะบัญชีที่ปกติ
- ID card: เปิดบัญชีไม่มีรูป/ไม่ยินยอม/ไฟล์ปลอม → reject; เปิดสำเร็จเก็บ key ใต้ `credit-ids/<shopId>/` + consent version; เปลี่ยนรูปแล้ว blob เก่าถูกลบ; remove ล้างฟิลด์+ลบ blob; บัญชีไม่มี ID card ลงบัญชีใหม่ไม่ได้แต่ settle ได้; route private: owner 200 / staff 403 / admin ต้อง impersonate / ร้านอื่น 404 / malformed 404; erasure + orphan cleanup ลบรูป; UTF/tenant isolation ครบ

## ไฟล์หลักที่ต้องแตะ

- schema: `src/infrastructure/db/schema/customer-credit.ts` (ใหม่), `orders.ts`, `index.ts`
- domain: `src/domain/services/credit-tab.ts` (ใหม่), `src/domain/services/credit-id-card.ts` (ใหม่)
- presentation (ID card): `CreditIdCardFields.tsx`, `CreditIdCardPanel.tsx`, `app/api/credit-id-cards/[customerId]/route.ts`
- repos: `ICustomerCreditRepository` (ใหม่), `DrizzleCustomerCreditRepository` (ใหม่), `IOrderRepository`/`DrizzleOrderRepository` (dueAt)
- use cases: `src/application/use-cases/credit-tab/*`
- order: `PlaceOrderUseCase`, `ConfirmOrderPaymentUseCase` (ห้ามให้ confirm เงินสดทับบิล tab)
- presentation: `src/presentation/actions/credit-tab-actions.ts`, components `src/presentation/components/tabs/*`
- cron: `app/api/cron/jobs.ts`
- i18n: `messages/th.json`, `src/i18n/client-namespaces.ts`

## บันทึกการตัดสินใจ (log)

- 2026-12-14: ล็อก 4 ข้อ (ร้านเปิดเอง, counter+kiosk cookie, in-app+tel/sms, บล็อกเฉพาะลงบัญชีใหม่)
- 2026-12-14: ไม่คิดดอกเบี้ย; เก็บ ledger เป็น immutable + void/writeoff; แต้มออกตอนจ่ายจริง
- 2026-12-24: เพิ่มสิทธิ์ `credit_collect` ให้พนักงานรับชำระบิล `tab` เต็ม/บางส่วนผ่าน UI ที่ `/staff/orders/[id]` และ `/staff/customers/[id]`; ยังไม่ให้ void/writeoff/แก้บัญชี/ดูรูปบัตร และไม่ใช่ payment gateway
- 2026-12-24: P3 QR settle — `/staff/collect` สแกน QR สมาชิก (จาก `/s/[slug]/orders` เฉพาะเมื่อมียอดค้าง) หรือกรอกรหัส → `LookupCreditByQrUseCase` + `StaffCreditCollectCard`; QR เก็บเฉพาะ `publicCode` (ไม่ใช่ claim secret), lookup scope `shopId`, ไม่มี write ตอนสแกน
- 2026-12-15: `listOpenBills` คิด settled จาก `payment|writeoff|adjust` และ **ไม่กรอง `paymentStatus`** — จำเป็นเพื่อให้ void แล้วบิลที่เคย `paid` กลับมาแสดง/เปิด unpaid ได้ (กรองด้วย `outstanding > 0` แทน)
- 2026-12-15: หน้าลูกค้าดูยอดค้างที่ `/s/[slug]/orders` (member) + `/me`; kiosk ไม่โชว์ยอดค้างเดิมเด็ดขาด
- 2026-12-16: P2 — aging summary/export, reminder templates, statement print, deposit, auto limit increase
- 2026-12-16: มัดจำรองรับเฉพาะออเดอร์เคาน์เตอร์ (`channel=counter`) และเก็บใน `orders.deposit_satang`; ledger ลงเฉพาะส่วนที่เหลือ และยกเลิกออเดอร์ที่ยังไม่จ่ายจะ reverse เฉพาะส่วนเครดิต (มัดจำคืน/จัดการแยกโดยร้าน)
- 2026-12-16: auto limit increase เป็น opt-in ต่อบัญชี (3 บิลตรงเวลา → +10% ปัดขึ้น ฿100, cap ฿1,000,000); บิลที่ปิดหลังเลยกำหนดรีเซ็ต streak; ทำงานตอน settle เท่านั้น
- 2026-12-23: ทบทวนการชำระหนี้ค้าง — มีระบบ settle FIFO/void/writeoff ที่ `/shop/tabs/[customerId]` แล้ว; ยังไม่รองรับรวมหนี้เก่ากับสินค้าใหม่ในบิลเดียว (mixed POS bill = รายการใหม่ + tab เฉพาะยอดใหม่, ห้าม tab ผสม tender อื่น); งานที่แก้รอบนี้ = บังคับรูปบัตรประชาชนลูกหนี้ + consent/PDPA + private route + cleanup/anonymize
