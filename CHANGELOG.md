# Changelog

ทุกการเปลี่ยนแปลงที่สำคัญของโปรเจคนี้จะถูกบันทึกในไฟล์นี้ — รูปแบบอิง
[Keep a Changelog](https://keepachangelog.com/) และเวอร์ชั่นอิง SemVer ตาม [`VERSIONING.md`](VERSIONING.md)

## [Unreleased]

## [0.27.0] - 2026-12-25

### Added
- **โหมดคีออสก์: hub เลือกโมดูล + สินค้าปลีก + เช่าเครื่องเกม + พิมพ์เอกสาร + สมาชิก**
  - `/kiosk` เป็นหน้า hub การ์ดโมดูล (สั่งอาหาร/เครื่องดื่ม, สินค้าปลีก, เช่าเครื่องเกม, พิมพ์เอกสาร, สมาชิก)
    โดยโมดูล retail / rental / print แสดงตาม effective module ของร้าน (Order/Member แสดงเสมอ); หน้าสั่งอาหารเดิมย้ายไป `/kiosk/order`
  - **สินค้าปลีก `/kiosk/retail`**: `KioskRetail` ใช้ `ListSellableProductsUseCase` + ตะกร้าเช็คสต็อก,
    จ่าย PromptPay/cash/ลงบัญชี (แสดงเฉพาะเครื่องที่ผูกสมาชิกที่มีวงเงินใช้ได้) ผ่าน `placeOrderAction`
    (`PlaceOrderUseCase` อนุญาต product cart สำหรับ channel `kiosk`; แจ้งเตือนสต็อกต่ำหลังขาย)
  - **เช่าเครื่องเกม `/kiosk/rental`**: ใช้ `PublicRentalBookingForm` แบบ `variant="kiosk"` +
    `kiosk-rental-actions` (`createKioskRentalBookingAction`, `joinKioskRentalWaitlistAction`) — shop มาจาก kiosk session,
    rate-limit ต่อ shop+IP, audit/แจ้งเตือนเจ้าของร้าน, ไม่ผูก member cookie บนเครื่องร่วม, เปลี่ยนวันแล้วคงอยู่ใต้ `/kiosk/rental`
  - **พิมพ์เอกสาร `/kiosk/print`**: `PrintUploadForm` แบบ `variant="kiosk"` + `kiosk-print-actions` +
    `KioskPrintUseCases` (อัปโหลดใต้ owner segment `kiosk` ที่ authorize ด้วย kiosk session,
    quote/create คิดราคาจาก DB, PromptPay QR/เงินสด/ลงบัญชีเฉพาะสมาชิกที่ผูกและมีวงเงิน, audit)
  - **สมาชิก `/kiosk/member` + `/kiosk/member/history`**: แสดงชื่อ/เบอร์ปิดบัง/QR สมาชิก/จำนวนออเดอร์และแต้ม
    (ไม่แสดงยอดหนี้คงค้างบนจอคีออสก์) + ประวัติการสั่งของสมาชิกที่ผูกกับเครื่อง
  - `src/presentation/lib/kiosk-server.ts` (`loadKioskTabOption`) ตรวจสิทธิ์ลงบัญชีฝั่ง server;
    `GROUP_NAMESPACES.kiosk` เพิ่ม `print`, `rental`; เพิ่มคีย์ i18n `kiosk.*` และเทสต์ kiosk print/rental/module/tab gating
- **E2E QA: QR settle ที่เคาน์เตอร์ (`tests/e2e/qr-collect.spec.ts`)**
  - fixture seed `tests/e2e/seed-qr-fixture.ts` (รันต่อจาก production seed ใน `migrate-e2e.mjs`):
    สร้างร้าน + พนักงาน `credit_collect` / ไม่มีสิทธิ์ + ลูกค้ามียอดค้าง/ยอดศูนย์ ผ่าน use case จริง
  - Playwright ครอบคลุม: ค้นหารหัส QR ด้วยมือ → เห็นบิลค้าง → รับชำระบางส่วนแล้วเต็มจำนวน (FIFO) → สถานะไม่มียอดค้าง,
    รหัสไม่พบ, และพนักงานไม่มี `credit_collect` ไม่เห็นเมนู + ถูก redirect ออกจาก `/staff/collect`

## [0.26.0] - 2026-12-24

### Added
- **บัญชีเงินเชื่อ: QR settle ที่เคาน์เตอร์ (สแกน QR ลูกค้า → เปิดบิลค้าง → รับชำระ)**
  - หน้าลูกค้า `/s/[slug]/orders`: การ์ด `MemberCard` แสดง QR สมาชิก (specific `publicCode`) เมื่อมียอดค้างชำระ — ลูกค้าโชว์ให้พนักงานสแกนได้ (ไม่ฝัง claim secret)
  - `LookupCreditByQrUseCase`: ถอดรหัสจาก QR ได้ทั้ง bare code, claim URL (`?code=...&sig=...`) และ legacy `?c=...`; ปฏิเสธรหัสว่าง/ยาวเกิน 64/`erased:*` และ resolve เฉพาะลูกค้าของ `shopId` ที่สแกน (tenant-scoped) + บัญชีเงินเชื่อ + บิลค้าง (`listOpenBills`)
  - หน้า `/staff/collect` (guard `requireStaffPagePermission("credit_collect")`): `StaffCreditQrScanner` เปิดกล้องด้วย `qr-scanner` (lazy) หรือพิมพ์/วางรหัส แล้ว navigate `?code=`; หน้าจอแสดง `StaffCreditCollectCard` (รับเต็ม/บางส่วน FIFO ผ่าน `settleTabPaymentAction` เดิม) เมื่อมียอดค้าง — แสดงสถานะไม่พบ QR / ไม่มียอดค้าง
  - nav staff เพิ่ม `/staff/collect` (เห็นเฉพาะผู้มี `credit_collect`); i18n `layout.navCollect`, `publicPages.memberQr*`, `tabs.staffCollect*`
  - เทสต์: `src/application/use-cases/credit-tab/LookupCreditByQrUseCase.test.ts` (bare/claim/legacy URL, no account, cross-shop, malformed/erased) + `app-nav.test.ts`
  - เอกสาร: `docs/specs/customer-credit-tab.md` อัปเดต P3 QR settle

## [0.25.0] - 2026-12-24

### Added
- **บัญชีเงินเชื่อ: พนักงานรับชำระหนี้เงินเชื่อได้ (สิทธิ์ `credit_collect`)**
  - เพิ่มสิทธิ์พนักงาน `credit_collect` (“รับชำระหนี้เงินเชื่อ”) ใน `STAFF_PERMISSIONS` + ฟอร์ม `/shop/staff`;
    เจ้าของร้าน/Admin impersonate ยังทำได้ทุกสิทธิ์โดยอัตโนมัติ
  - `settleTabPaymentAction` เปลี่ยนจาก `requireShopWrite()` → `requireShopPermission("credit_collect")` —
    พนักงานที่ได้รับสิทธิ์รับชำระบิล `tab` เต็ม/บางส่วนได้ (FIFO ผ่าน `SettleTabPaymentUseCase`), tenant-scoped,
    audit `credit_payment_received` บันทึก actor เป็นพนักงานจริง, rate-limit key ต่อ `(shopId, actor)` (`tab_settle:<shopId>:<userId>`)
  - UI `StaffCreditCollectCard` ที่ `/staff/orders/[id]` (บิล `tab`) และ `/staff/customers/[id]` (เมื่อมีสิทธิ์):
    แสดงยอดค้าง/บิลค้าง FIFO (ไฮไลต์บิลปัจจุบัน) + ฟอร์มรับเต็ม/บางส่วน (เงินสด/PromptPay/โอน + หมายเหตุ)
  - guards: `/staff/orders`, `/staff/orders/[id]`, `/staff/orders/[id]/receipt` และ nav รองรับ `credit_collect`
  - i18n: `shop.permCreditCollect`, `tabs.staffCollectTitle`, `tabs.staffCollectThisBill`
  - เทสต์: `credit-tab-actions.integration.test.ts` — owner ให้สิทธิ์ → staff รับบางส่วน/เต็ม + audit เป็น staff,
    staff ไม่มีสิทธิ์ถูกปฏิเสธ, cross-shop/overpay/zero ถูกปฏิเสธ, owner ยังทำได้
- **POS: รับชำระบิลค้างแบบบางส่วนอิสระ (order detail)**
  - `OrderPosActions` เพิ่มฟอร์ม "ระบุจำนวนเงินเอง" (จำนวนเงิน/ช่องทาง เงินสด·PromptPay·โอน/เลขอ้างอิง)
    รับได้ไม่เกินยอดค้าง; บิลยัง `unpaid` และยอดค้างลดลง, toast แจ้งยอดคงเหลือ, รับต่อได้จนครบ,
    หัวการ์ดแสดง "ชำระแล้ว · ยอดค้าง" เมื่อเคยรับบางส่วน — ปุ่มเต็มจำนวน/แบ่งจ่ายเดิมคงไว้
    (ปุ่มแบ่งจ่ายยังต้องรวมเท่ายอดค้างเพื่อปิดบิลหลายช่องทาง)
  - `TabAccountPanel` ช่องจำนวนเงินอิสระของบัญชีเงินเชื่อคงเดิม + จำกัด `max` และค่าเริ่มต้นเป็นเลขไม่มี comma
  - คีย์ i18n ใหม่ใน `pos`: `collectPaidRemaining`, `collectCustomTitle`, `collectAmount`,
    `collectMethod`, `collectReference`, `collectPartialHint`, `collectCustomAction`, `collectPartialDone`
  - เทสต์: `pos-actions.integration.test.ts` — partial payment (overpay/zero rejected, idempotent replay,
    remainder closes bill as mixed/paid) + audit
- **POS: รองรับตัวเลือกเมนู (option groups/add-ons)**
  - เมนูที่มีกลุ่มตัวเลือกจะเปิด `ItemDetailSheet` ให้เลือกตอนกด "เพิ่ม" (เลือกตัวเลือกบังคับ/ไม่บังคับได้ตามกติกา),
    ตะกร้าแยกบรรทัดตามชุดตัวเลือก (`cartLineKey`) และแสดงข้อความตัวเลือก/ราคาเพิ่ม;
    `PosPageView` โหลด `optionGroups` เมื่อฟีเจอร์ตัวเลือกมีผลกับร้าน (platform + admin เปิดทั้งสองชั้น),
    `PosWorkspace` ส่ง `optionChoiceIds` ผ่าน `posCheckoutAction` (zod รับได้สูงสุด 50 ตัวเลือก/บรรทัด)
    ไปให้ `CheckoutMixedBillUseCase` ตรวจสอบ/คิดราคาจาก DB และ snapshot ลง order item (receipt แสดงตัวเลือก)
  - เพิ่มคีย์ `pos.inCart`; เพิ่ม namespace `menuOptions` ให้ route group `staff` (และ `shop` มีอยู่แล้ว)
  - เทสต์: `pos.integration.test.ts` (บังคับเลือก/ราคา delta/snapshot/choice ปลอม),
    `pos-actions.integration.test.ts` (action ส่งตัวเลือก + ตรวจ validation)
- **คู่มือใช้งานระบบ POS ร้านค้า (Shop POS) สำหรับ Admin / เจ้าของร้าน / พนักงาน** — `docs/manuals/pos/`
  (`README.md` + ฉบับ HTML `index.html` พร้อมภาพหน้าจอจริง 18 ภาพ): ภาพรวม/ขอบเขต v0.24.0,
  บทบาทและสิทธิ์ (`pos_sell` / `pos_refund` / `pos_shift` / `rental_manage` + impersonate),
  เปิดโมดูล + เปิดกะแคชเชียร์, POS ขายรวม (สินค้าปลีก/เมนู/พิมพ์/ค่าเช่า), ส่วนลด/ข้อมูลลูกค้า,
  วิธีจ่ายเงินสด/PromptPay QR/ลงบัญชี/แบ่งจ่าย, ใบเสร็จและมุมมองผลลัพธ์, รับชำระบิลค้างและคืนเงิน,
  กะ/ผลต่าง/เงื่อนไขปิดกะ, รายงานปิดรอบวัน (Z-report), สิทธิ์พนักงาน, สูตร/ข้อจำกัด,
  troubleshooting, SOP พนักงาน และภาคผนวก Ops

### Changed
- **Desktop back-office sidebar (`lg+`) แทน bottom tab bar ใน `/shop`, `/staff`, `/admin`**
  - เพิ่ม `AppSidebar` (sticky sidebar เต็มความสูง `w-64`, จัดกลุ่มเมนู) + `app-nav.ts` เป็นแหล่ง
    config กลางของ nav (รายการ/ลำดับ/สิทธิ์/module gates/route active/กลุ่ม sidebar) ใช้ร่วมกับ
    `AppTabBar` มือถือ; เพิ่ม `app-nav.test.ts` ตรวจว่าทุกเมนูอยู่ในกลุ่มครบและ gates ทำงาน
  - เดสก์ท็อปซ่อน brand ใน `AppHeader` (ย้ายไป sidebar) และซ่อน `AppTabBar`/More sheet (`lg:hidden`);
    มือถือคง bottom tab bar + More sheet เดิมทุกอย่าง; พับ CSS `data-shop-module-fill` ของ
    `ShopModuleShell` รองรับ content wrapper ใหม่ (sidebar + full-height module ทำงานร่วมกัน)
  - ย่อ/ขยาย sidebar ได้เป็น icon rail (`w-16`) พร้อมจำสถานะใน localStorage (`sidebar.store.ts`);
    หัว/ท้าย sidebar ตรึงไว้ เลื่อนเฉพาะรายการเมนู; tooltip (`title`) ครบเมื่อย่อ
  - ย้าย theme switcher + อีเมล/ออกจากระบบไปท้าย sidebar บนเดสก์ท็อป (`ThemeSwitcher` เพิ่ม variant
    `pill`/`menu`); `AppHeader` เดสก์ท็อปเหลือแค่ป้ายเครดิต/แจ้งเตือน, มือถือยังมี brand/theme/logout เดิม
  - เพิ่มคีย์ i18n `appSidebarAria`, `sidebarCollapse`, `sidebarExpand`, `navSection*` ใน
    `messages/th.json`; อัปเดต `docs/EXTENDING.md`, `docs/FORKING.md`
- **หน้าสั่งพิมพ์สาธารณะ `/s/[slug]/print` — ฟอร์มแบบ 3 ขั้น (stepper)**
  - ขั้น 1 อัปโหลด/เลือกไฟล์, ขั้น 2 ตั้งค่าการพิมพ์ (จำนวนชุด/จำนวนหน้า/สี/กระดาษ/หน้าพิมพ์/หมายเหตุ)
    + ประเมินราคา, ขั้น 3 ตรวจสอบสรุป + ข้อมูลผู้รับ/วิธีชำระเงิน + ยืนยัน; ย้อนกลับได้โดยไฟล์และค่าไม่หาย
  - ปุ่มถัดไปล็อกจนกว่าจะมีไฟล์ (ขั้น 1) และมีใบเสนอราคาที่ตรงกับสเปกปัจจุบัน (ขั้น 2)
  - เพิ่มคีย์ i18n `step*`, `next`, `back`, `quoteEmptyHint`, `review*` ใน `messages/th.json`
- **หน้าจองเครื่องสาธารณะ `/s/[slug]/rental` — ฟอร์มแบบ 3 ขั้น (stepper)**
  - ขั้น 1 เลือกเครื่อง/วันที่/ระยะเวลา/เวลาเริ่ม (การ์ดเครื่องเลื่อนแนวนอนบนมือถือ +
    รายละเอียดเครื่องที่เลือก), ขั้น 2 ตรวจสอบสรุปยอด/เงื่อนไข (รวมโหมดจองคิวรอเมื่อช่วงเวลาไม่ว่าง),
    ขั้น 3 กรอกข้อมูลผู้จอง + ยืนยัน; ย้อนกลับได้โดยค่าที่เลือกไม่หาย และไม่ให้หน้าเกิน viewport
  - เพิ่มคีย์ i18n `publicStep*`, `publicNext`, `publicBack` ใน `messages/th.json`
- **Rental PS5 module — app shell เต็มจอ + เมนูเฉพาะโมดูล + เลื่อนแค่รายการย่อย**
  - `ShopModuleShell` กลายเป็น full-height app shell (`data-shop-module-fill`): ล็อกกรอบร้านที่
    `100dvh`, มี back link กลับ `/shop`, หัวโมดูล+เมนู `ModuleNav` ในแถวเดียว และตั้งค่าโมดูลย้ายเข้า
    `/shop/rental/settings` (คงการ์ดเดิมที่ `/shop/settings#rental` ไว้)
  - หน้าภายในโมดูลออกแบบไม่ให้หน้าเว็บเลื่อน: กระดานให้เช่าแยกแผงเครื่อง/รอเก็บเงิน/ประวัติ
    (มือถือสลับแท็บ), คิวจองย้ายฟอร์มสร้างเข้า modal + แท็บ กำลังจะมาถึง/คิวรอ/ประวัติ,
    เครื่อง/ราคาย้ายฟอร์มเพิ่ม/แก้ไขเข้า `Modal` (เพิ่ม `Modal` รองรับ `size`) — scroll เฉพาะรายการ
  - Route gates: layout ใช้ `rentalAllowedByAdmin` เพื่อให้เปิด/ปิดโมดูลในหน้า
    ตั้งค่าของโมดูลได้ ส่วนหน้า board/bookings/resources ยังเช็ค `isRentalEffective`

### Fixed
- **Drizzle journal: `0050_credit_id_card` ถูกข้ามตอน migrate** — `drizzle/meta/_journal.json`
  กำหนด `when` ของ 0050 ไว้ก่อน `0049_lucky_draw` (future-dated) ทำให้ Drizzle มองข้าม migration
  0050; แก้ `when` เป็น `1798621200000` (เรียงหลัง 0049) และยืนยัน `npm run db:migrate`
  ผ่านบนฐานข้อมูลทดสอบ (คอลัมน์เอกสารลูกหนี้/PDPA ครบ)

## [0.24.0] - 2026-12-23

### Added
- **บังคับรูปถ่ายบัตรประชาชนลูกหนี้ + ความยินยอม PDPA (บัญชีเงินเชื่อ)** — ตาม
  `docs/specs/customer-credit-tab.md` (migration `0050_credit_id_card.sql`):
  - คอลัมน์ `id_card_photo_key / id_card_photo_uploaded_at / id_card_photo_uploaded_by /
    id_card_consent_at / id_card_consent_version` บน `customer_credit_accounts`
  - เปิดบัญชีต้องแนบรูปบัตรประชาชน + บันทึกความยินยอม (หนังสือแจ้งย่อ + ลิงก์ `/privacy`);
    ตรวจ magic bytes PNG/JPG/WEBP/HEIC ≤ 5MB; เก็บ private ที่ `credit-ids/<shopId>/...`
  - `UploadCreditIdCardUseCase` / `RemoveCreditIdCardUseCase` + actions
    (`uploadCreditIdCardAction` / `removeCreditIdCardAction`, owner/admin impersonate,
    audit `credit_id_card_uploaded` / `credit_id_card_removed`, rate-limit 30/10 นาที)
  - `missing-id-card` ใน `tabDecision` — บัญชีที่ไม่มีรูป/consent ลงบัญชีใหม่ไม่ได้
    (ยังรับชำระบิลค้างเดิมได้); UI เตือน/ป้ายในหน้าลูกค้า ทะเบียนลูกหนี้ บัญชีเงินเชื่อ
    และฟอร์มเปิดบัญชี (`CreditIdCardFields`, `CreditIdCardPanel`)
  - Private API `GET /api/credit-id-cards/[customerId]` — เฉพาะเจ้าของร้านหรือ
    platform_admin ที่ impersonate ร้าน (staff/member/kiosk/public = 401/403/404,
    `Cache-Control: private, no-store`, `nosniff`)
- **คู่มือใช้งานบัญชีเงินเชื่อลูกค้า ("ลงบัญชี") v0.24.0** — เพิ่มหัวข้อรูปบัตรประชาชน/PDPA,
  missing-id-card, การชำระหนี้เดิมแยกจากสินค้าใหม่, troubleshooting, audit/rate-limit/ลบข้อมูล
- **คู่มือใช้งาน Lucky Draw สำหรับ Admin / เจ้าของร้าน / พนักงาน** — `docs/manuals/lucky-draw/`
  (`README.md` + ฉบับ HTML `index.html` พร้อมภาพหน้าจอ 14 ภาพ): สิทธิ์ 2 ชั้น, ขั้นตอนเปิดโมดูล,
  สร้าง/แก้ร่าง/เปิดแคมเปญ, สูตรสิทธิ์/งบ, จับ manual/monthly, แจ้ง/รับรางวัล, PDPA,
  SOP พนักงาน (ยังไม่มีสิทธิ์จัดการใน v0.23.1), troubleshooting และภาคผนวก Ops
- **คู่มือใช้งานบัญชีเงินเชื่อลูกค้า ("ลงบัญชี") สำหรับ Admin / เจ้าของร้าน / พนักงาน** —
  `docs/manuals/customer-credit/` (`README.md` + ฉบับ HTML `index.html` พร้อมภาพหน้าจอจริง 13 ภาพ):
  บทบาท/สิทธิ์, เปิดบัญชี, ลงบัญชีทุกช่องทาง (เคาน์เตอร์/POS/kiosk/งานพิมพ์/ค่าเช่า) + มัดจำ 30%,
  รับชำระ FIFO/void/ตัดหนี้สูญ/ใบแจ้งยอด, แจ้งเตือน 3 เทมเพลต, หน้าฝั่งลูกค้า/PDPA,
  สูตรและ auto-increase, SOP พนักงาน (อ่านอย่างเดียว), troubleshooting, cron/Ops

### Changed
- **PDPA/การลบข้อมูลลูกหนี้:** `AnonymizeCustomerUseCase` ลบไฟล์รูปบัตร + ล้างฟิลด์ consent;
  `CleanOrphanedFilesUseCase` ดูแล namespace `credit-ids/` (24 ชม.)
- เอกสาร `/privacy` เพิ่มรายละเอียดการเก็บ/ใช้รูปบัตรประชาชนลูกหนี้ วัตถุประสงค์ ระยะเวลา
  สิทธิ์เจ้าของข้อมูล และช่องทางติดต่อ
- **การชำระหนี้ค้างเดิมยืนยันพฤติกรรม:** ใช้ `/shop/tabs/[customerId]` (`SettleTabPaymentUseCase`
  FIFO/void/writeoff) — ยังไม่รองรับรวมหนี้เดิมกับสินค้าใหม่ในบิลเดียว
  (`CheckoutMixedBillUseCase` ใช้ `tab` เป็น tender ของยอดบิลใหม่เท่านั้น และปฏิเสธการผสม
  `tab` กับ tender อื่นด้วย `tab_mixed_unsupported`)

## [0.23.1] - 2026-12-23

### Fixed
- **งบรางวัล Lucky Draw เป็น 0 เมื่อไม่ได้กำหนดงบสูงสุด** — `clampBudgetSatang` ตีความ
  `maxSatang = 0` เป็นเพดานศูนย์ ทำให้แคมเปญที่เว้นช่อง "งบสูงสุด (0 = ไม่จำกัด)" ได้งบแนะนำ
  0.00 บาทและถูกบล็อกตอนเปิดใช้งาน (พบระหว่าง demo UI) → แก้ให้ `0` = ไม่จำกัด + แสดงข้อความ
  "ไม่จำกัด" ใน preview/รายละเอียด + เพิ่ม unit test ครอบคลุม

## [0.23.0] - 2026-12-23

### Added
- **โมดูลลุ้นโชคลูกค้า (Lucky Draw rewards)** — Tier 3 vertical ตาม `docs/specs/lucky-draw.md`
  เปิดใช้ 2 ชั้น (`lucky_draw_allowed_by_admin` ที่แอดมิน + `lucky_draw_enabled` ที่ร้าน):
  - หน้าเจ้าของร้าน `/shop/lucky-draw` (รายการ+สรุป), `/shop/lucky-draw/new` (ฟอร์มสร้างแคมเปญ
    พร้อม preview งบ/สิทธิ์), `/shop/lucky-draw/[campaignId]` (รายละเอียด+ล็อกกติกา+จับรางวัล+
    void/Void reason+แจ้งผู้ชนะ/คัดลอกข้อความ/โทร/รับรางวัลด้วยรหัส); เปิดโมดูลที่ `/shop/settings`
    และแอดมินเปิดallowed ที่ `/admin/shops/[shopId]`
  - งบรางวัลแนะนำจากกำไร (`combined`/`per_module`, ratio%, min/max, ค่าประมาณต้นทุน print/rental
    default 30%) + `missingCostQuantity` + บังคับ override reason เมื่อเปิดแคมเปญที่รางวัลเกินงบ
  - สิทธิ์ตั๋ว: เฉพาะออเดอร์ paid ไม่ยกเลิก/ไม่คืนเงิน และมีตัวตนลูกค้า (`customerId` หรือเบอร์โทร
    normalize) — ขาจรถูกตัดและนับ `anonymousEligibleOrders`; `per_order`/`per_spend` + cap ต่อคน;
    รวมตัวตนด้วยเบอร์โทร
  - สุ่มฝั่ง server ด้วย `crypto.randomInt` แบบ weighted without replacement, snapshot ผู้มีสิทธิ์/
    กำไร/งบ ณ วันจับ, unique `(campaignId, periodKey)` กันซ้ำ, ไม่มีผู้มีสิทธิ์ → `skipped_no_entries`
    + แจ้ง owner; ตาราง `manual` (งวด `manual`) และ `monthly` (ปฏิทิน Bangkok, จับเดือนถัดไปตาม
    `dayOfMonth`/`time` ค่าเริ่มต้นวันที่ 1 09:00)
  - Cron job `lucky-draw-scheduled` (`CRON_LUCKY_DRAW`, default on): catch-up งวดค้างสูงสุด 24
    ต่อแคมเปญ แบบ idempotent, ข้ามร้าน paused/suspended/ปิดโมดูล, forfeit ผู้ชนะที่หมดเขตรับ;
    แจ้งเตือน in-app (`lucky_draw_drawn` / `lucky_draw_skipped`)
  - ฝั่งลูกค้า `/s/[slug]`: แบนเนอร์+แคมเปญ active+“รางวัลของฉัน” (claim code เฉพาะเครื่องที่ผูก
    member), หน้า `/s/[slug]/winners` ประกาศผู้โชคดีแบบมาสก์, แท็บใน `ShopTabBar` และ `AppTabBar`
  - Schema: `lucky_draw_campaigns` / `lucky_draw_prizes` / `lucky_draw_draws` /
    `lucky_draw_draw_candidates` / `lucky_draw_winners` (migration `0049_lucky_draw.sql`),
    audit actions ครบทุก write, rate-limit ผ่าน `sensitiveActionGuard`, unit tests 17 +
    integration tests 7 (gate/lifecycle/overlap/budget guard/previews/draw idempotency/void/claim/
    forfeit/tenant isolation/cron catch-up)

## [0.22.0] - 2026-12-23

### Added
- **โหมดจอคิวออเดอร์สด (KDS)** — `/shop/orders/kds` (เจ้าของ/แอดมิน) และ `/staff/orders/kds`
  (พนักงานที่มี `pos_sell`) ใน route group ใหม่ `app/(kds-focus)` ใช้ `FocusShell` พร้อม back link
  ไปหน้าเดิม; แสดงสรุปจำนวน **รอรับ / กำลังทำ / พร้อมเสิร์ฟ**, การ์ดออเดอร์ refresh อัตโนมัติทุก 15 วิ,
  ปุ่มเลื่อนสถานะ `pending → preparing → ready → completed`, ยืนยันรับเงิน, ยกเลิก;
  ไม่มีประวัติ/ปุ่มจัดการไรเดอร์/ลิงก์หน้าลูกค้า (เหมาะกับแท็บเล็ตประจำครัว/เคาน์เตอร์)
- **ปุ่ม "โหมดจอคิว"** บนหน้า `/shop/orders` (ทุกเจ้าของ/แอดมิน) และ `/staff/orders`
  (เฉพาะพนักงานที่มี `pos_sell`)
- **โหมดพิมพ์ station** — `/shop/print` ย้ายเข้า route group ใหม่ `app/(print-focus)`
  ซ่อน chrome หลัก (ใช้ `FocusShell` back ไป `/shop` + ปุ่มตั้งราคาพิมพ์บน top bar) เหลือคิวงานพิมพ์
  + ฟอร์ม walk-in; `/shop/print/settings` ยังอยู่ใน shell ร้าน
- `OrderQueue` มีโหมด `kds`: summary counts, การ์ดปุ่มขนาดใหญ่, ซ่อน history และจัดการไรเดอร์

### Changed
- `advanceOrderStatusAction` และ `confirmOrderPaymentAction` เปลี่ยนจาก `requireShopWrite()`
  เป็น `requireShopPermission("pos_sell")` — พนักงานขายเลื่อนสถานะ/ยืนยันรับเงินในคิวได้
  (เจ้าของ/แอดมิน impersonate ใช้ได้เหมือนเดิม) + เพิ่ม rate-limit guard ผ่าน
  `sensitiveActionGuard` และ audit ยังบันทึก actor จริง (staff/เจ้าของ/แอดมิน)
- เพิ่ม integration test: staff `pos_sell` เลื่อนสถานะ/ยืนยันรับเงิน + audit, staff ไม่มีสิทธิ์ถูกปฏิเสธ,
  เจ้าของยังใช้ได้; เพิ่ม route group `kdsFocus`/`printFocus` ใน client namespace mapping

## [0.21.0] - 2026-12-23

### Added
- **ปุ่ม "ลูกค้าไม่มา / ปล่อยเครื่อง" บนจอคุมเครื่อง** (`/rental/attendant`) — การ์ดคิวจอง `booked`
  ที่ถึงเวลาแล้วมีปุ่ม no-show เรียก `markRentalBookingNoShowAction` (สิทธิ์ `rental_manage`:
  พนักงาน/เจ้าของ/แอดมิน impersonate) เปลี่ยนสถานะเป็น `no_show` + บันทึก audit + revalidate
  `/rental/attendant`; กันเรียกก่อนถึงเวลา (`errors.not_due`); action ยืนยัน/ปฏิเสธ/ยกเลิก/เลื่อนนัด/
  มัดจำ ยังเป็นเจ้าของร้านเท่านั้น; เครื่องที่ปล่อยแล้วเริ่มเซสชัน walk-in ได้ทันที
- **เตือนคิวจองบนการ์ดเครื่อง** — แสดง "ถึงเวลาจองแล้ว HH:mm–HH:mm" หรือ "มีคิวจอง ..." (เริ่มภายใน 30 นาที)
  ทั้งเครื่องว่างและเครื่องที่ใช้งานอยู่; กดเริ่มเซสชันบนเครื่องที่มีคิวจอง due/soon ต้องยืนยันก่อน
  (ยังเริ่มทับได้หลังยืนยัน — ไม่บล็อกเชิงเทคนิค)
- integration test: staff มีสิทธิ์ mark no-show + ปล่อยเครื่องให้ walk-in + audit,
  staff ไม่มีสิทธิ์ถูกปฏิเสธ, กัน no-show ก่อนถึงเวลา

## [0.20.0] - 2026-12-23

### Added
- **จอคุมเครื่องเกมผูกกับการจองล่วงหน้า** (`/rental/attendant`) — แสดงหัวข้อ "คิวจองวันนี้"
  (การจองสถานะ `pending`/`booked`/`seated` ที่ยังเกี่ยวข้องของวัน Bangkok เรียงตามเวลา)
  พร้อมปุ่ม **เช็คอิน / เริ่มใช้งาน** บนการ์ด `booked` → เริ่มเซสชันผูกกับการจอง
  (booking เป็น `seated` + `sessionId`, audit เป็นผู้กด) แล้ว refresh กระดาน;
  การ์ด `pending` แสดงข้อความรอเจ้าของร้านยืนยัน; `seated` แสดงเฉพาะเซสชันที่ยังใช้งานอยู่
- `ListRentalBoardUseCase` คืน `todayBookings` (กรองด้วย Bangkok day window + สถานะ +
  ตัดรายการที่จบเกิน 30 นาที) พร้อมพารามิเตอร์ `now` สำหรับเทสต์
- `checkInRentalBookingAction` เปิดให้พนักงานที่มี `rental_manage` ใช้ได้ (เดิม owner-only)
  + `revalidatePath("/rental/attendant")`; action จัดการจองอื่น (ยืนยัน/ปฏิเสธ/ยกเลิก/เลื่อนนัด/มัดจำ)
  ยังเป็นเจ้าของร้านเท่านั้น
- integration test: พนักงานมีสิทธิ์เช็คอิน + ผูก session/audit, พนักงานไม่มีสิทธิ์ถูกปฏิเสธ,
  เจ้าของร้านยังเช็คอินได้ และ board แสดงคิวจองวันนี้

## [0.19.0] - 2026-12-23

### Added
- **จอคุมเครื่องเกมสำหรับพนักงาน (`/rental/attendant`)** — focus screen ใน route group
  `app/(rental-focus)` ใช้ `FocusShell` (กลับกระดานให้เช่า / กลับหน้าขาย / กลับการแจ้งเตือน)
  แสดงสรุปว่าง/ใช้งาน/เกินเวลา/รอชำระ, การ์ดเครื่องพร้อม timer สด, เริ่มเซสชันพร้อมชิปเวลา
  (30 นาที–3 ชม. / ไม่กำหนดเวลา) + ข้อมูลลูกค้าแบบพับได้, ปุ่ม **หยุด + เก็บเงิน** และ **หยุดก่อน**,
  ขยายเวลา/ยกเลิก, เก็บเงินจากรายการรอชำระ, เปิดจอค้าง (Wake Lock) และ refresh อัตโนมัติทุก 30 วิ
- **สิทธิ์พนักงาน `rental_manage`** — เจ้าของให้สิทธิ์ในหน้าเพิ่ม/แก้ไขพนักงาน; 5 action เซสชันเช่า
  (เริ่ม/ขยาย/หยุด/ยกเลิก/เก็บเงิน) เปลี่ยนไปใช้ `requireShopPermission("rental_manage")`
  ส่วนตั้งค่าโมดูล/เครื่อง-ราคา/คิวจองยังเป็นเจ้าของร้านเท่านั้น; เพิ่ม nav "คุมเครื่องเกม" ในแท็บพนักงาน
  และปุ่ม "โหมดคุมเครื่อง" บนหน้า `/shop/rental` ของเจ้าของ
- แยก modal เซสชันเช่าเป็น `RentalSessionModals` ใช้ร่วมกันระหว่างกระดานเจ้าของร้านกับจอพนักงาน
- `requireRentalManageAccess()` ใน `session.ts` (owner / impersonating admin / staff ที่มีสิทธิ์)
  + `/rental` ใน `PROTECTED_PREFIXES` ของ `proxy.ts`; layout ตรวจ `isRentalEffective` และสถานะ paused/suspended
- integration test `rental-actions.integration.test.ts`: staff ที่มีสิทธิ์ทำครบ flow + audit,
  staff ไม่มีสิทธิ์ถูกปฏิเสธ, เจ้าของร้านยังใช้ได้, แก้เครื่อง/ราคาถูกปฏิเสธ

## [0.18.0] - 2026-12-23

### Added
- **Focus app shell** (`FocusShell`) — โหมดทำงานทีละงาน มี top bar บาง ๆ (ปุ่มกลับ + ชื่อหน้า + subtitle)
  ไม่แสดง header/tab bar กลางของแอป
- **หน้าจอง PS5 ฝั่งลูกค้า** ย้ายไป route group `app/(shop-customer-focus)/s/[slug]/rental`
  (URL เดิม `/s/[slug]/rental`) — ซ่อน `ShopShellHeader`/`ShopTabBar` ทั้งหมด ปุ่มกลับไปหน้าร้าน `/s/[slug]`
- **หน้าพนักงานเปิดออเดอร์ `/staff`** ย้ายไป `app/(staff-focus)/staff`
  — ซ่อน `AppHeader`/`AppTabBar` ทั้งหมด ปุ่มกลับไป `/staff/pos` (หรือ `/staff/notifications` ถ้าไม่มีสิทธิ์ขาย)
- `StaffOrderEntry` รองรับ `showTitle={false}` เมื่อ shell แสดงชื่อหน้าให้แล้ว
- เอกสาร `docs/EXTENDING.md` เพิ่มหัวข้อ Focus shell + unit test `FocusShell.test.ts`

## [0.17.1] - 2026-12-23

### Fixed
- **คิวจอง/กระดานให้เช่า**: แยก React `key` ของ modal ขยายเวลา/เก็บเงิน (`extend-*` / `settle-*`)
  กำจัด console warning "two children with the same key" ตอนเปิดหน้ากระดาน
- **deep link ตั้งค่าโมดูล**: `/shop/settings#rental` จากเมนูให้เช่าเลื่อนไปการ์ดตั้งค่าให้เช่าได้
  แม้เป็นการนำทางฝั่ง client (เพิ่ม hash scroll ใน `SettingsTabs`)
- **test**: `profit.integration.test.ts` เลิก hardcode วันที่ 2026-12-22 เทียบกับ checkout ที่ใช้เวลาจริง
  (กันเทสต์พังข้ามวัน) — ใช้ Bangkok day ปัจจุบันจาก `creditDayOf`

## [0.17.0] - 2026-12-23

### Added
- **Module shell สำหรับให้เช่า PS5 (pilot)** —
  - `app/(shop)/shop/rental/layout.tsx` เป็น shell ของโมดูล: หัวข้อโมดูล + **ปุ่ม back กลับ `/shop`**
    + เมนูของตัวเอง (กระดาน / คิวจอง / เครื่อง-ราคา / ตั้งค่า) — เดสก์ท็อปเป็นแท็บ pill, มือถือเป็นแถบล่าง
  - ซ่อน `AppTabBar` ของร้านอัตโนมัติใน `/shop/rental/*` (`src/presentation/lib/shop-modules.ts`)
    เพื่อไม่ให้มีเมนูซ้อนกัน · URL เดิมทั้งหมดไม่เปลี่ยน
  - `ShopModuleShell` + `ModuleNav` เป็น reusable component สำหรับต่อโมดูลอื่น (`print`, `pos`, `products`…)
  - ลิงก์ตั้งค่าโมดูลชี้ไป `/shop/settings#rental` (เพิ่ม anchor id ที่การ์ดตั้งค่าให้เช่า)
  - ลบปุ่ม back / ลิงก์ซ้ำในหน้า rental ออกเพราะ shell จัดการแล้ว · เอกสาร `docs/EXTENDING.md` หัวข้อ Module shell
  - unit test `isShopModulePath`

## [0.16.0] - 2026-12-22

### Added
- **ต่อยอดจอง PS5 รอบ 3** —
  - **คืน/ยึดมัดจำ**: เมื่อการจองที่ชำระมัดจำแล้วถูกยกเลิก/ปฏิเสธ/หมดอายุ/ไม่มา ระบบบันทึกผล
    (`depositResolution`: `refunded`/`forfeited`) — ร้านยกเลิก/ปฏิเสธคืนเสมอ, ไม่มาถูกยึด,
    ลูกค้ายกเลิกเองคืนถ้าเกิน 6 ชม. ก่อนเริ่ม (ภายใน 6 ชม. ยึด) · ร้าน override ผลได้ในหน้าคิวจอง
  - **เลื่อนนัด (reschedule)**: ร้านและลูกค้า (ผ่าน member cookie) เลื่อนวัน/เวลา/ระยะเวลาได้
    ตรวจช่วงเวลาซ้ำแบบ atomic + นับ `rescheduleCount` · ปล่อยช่วงเวลาเดิมให้คิวรอทันที
  - **คิวรอแจ้งอัตโนมัติ**: เมื่อช่วงเวลาว่าง (ยกเลิก/ปฏิเสธ/หมดอายุ/เลื่อนนัด/หยุด-ยกเลิกเซสชัน)
    คิวรอที่รอช่วงเวลานั้นถูกเปลี่ยนเป็น `notified` พร้อมแจ้งเตือนเจ้าของร้าน
  - **ติดตาม no-show**: หน้าคิวจองแสดงจำนวนครั้งที่ไม่มาใน 90 วัน ต่อเบอร์โทร
  - migration `0048`: `rental_bookings.deposit_resolution`, `deposit_resolved_at`, `reschedule_count`
  - integration tests: deposit resolution, reschedule/customer identity, auto-notify, no-show counts

## [0.15.1] - 2026-12-22

### Added
- **สคริปต์จัด timestamp ของ `__drizzle_migrations` ก่อน apply migration บน prod** —
  `npm run db:align-migrations` (dry-run) และ `-- --apply` จับคู่ hash กับ
  `drizzle/meta/_journal.json` แล้วแก้ `created_at` ที่คลาดเคลื่อน/ล้ำหน้า
  (ต้นเหตุที่ทำให้ drizzle ข้าม migration ใหม่) พร้อมรายงาน pending/unknown hash
  และคำเตือนถ้ายังมี migration ที่จะถูกข้าม · เอกสาร runbook ใน `docs/DEPLOYMENT.md` §3.1.

### Fixed
- **`npm run lint:all` เขียวครบ 0 error / 0 warning** — แก้หนี้เดิมในไฟล์นอกขอบเขตฟีเจอร์:
  หน้า guides/checklist เปลี่ยน neutral palette เป็น semantic token, `AdminUserActions`
  ย้าย component `OpForm` ออกนอก render, `MenuManager` sync props แบบไม่ใช้ setState
  ใน effect, `CustomersListView` ใช้ `serverNowMs()` จาก server-only helper,
  `scripts/retry-nanara-menu.ts` เลิกใช้ `any`, `worker/entry.ts` ตั้งชื่อ default export,
  และล้าง unused import / hook dependency warnings.

## [0.15.0] - 2026-12-22

### Added
- **คิวรอจอง + รอยืนยันจากร้าน + มัดจำ PromptPay QR (ต่อยอด PS5 booking รอบ 2)** —
  หน้าจองลูกค้าเลือกช่องเวลาที่ไม่ว่างเพื่อ "เข้าคิวรอ" ได้ (ฝากชื่อ/เบอร์ ร้านเห็นคิวจองรอ
  ที่ `/shop/rental/bookings` แจ้งลูกค้าแล้ว หรือแปลงเป็นการจองเมื่อช่วงเวลาว่าง) ·
  ร้านตั้งนโยบายการจองล่วงหน้าในหน้าตั้งค่า: ต้องรอยืนยันจากร้าน และ/หรือเก็บมัดจำผ่าน
  PromptPay QR (ลูกค้าเห็น QR + เดดไลน์ชำระ 60 นาที) · การจองที่รอชำระ/รอยืนยันกันช่วงเวลาไว้
  และหมดอายุอัตโนมัติผ่าน cron เมื่อเลยกำหนดหรือถึงเวลาเริ่ม · ร้านกดยืนยัน/ปฏิเสธ/
  ยืนยันรับมัดจำได้ และลูกค้าเห็นสถานะใน "การจองของฉัน" + คิวรอของฉัน.

### Technical
- migration `0047`: shop policy `rental_booking_require_approval` /
  `rental_booking_deposit_satang`; booking workflow snapshot `approval_required`,
  `confirmed_at`, `deposit_satang`, `deposit_status`, `deposit_paid_at`,
  `deposit_payment_method`, `payment_due_at`; table `rental_waitlist_entries`
  (status `waiting|notified|converted|cancelled|expired`, indexes).
- domain: `pending|booked|seated|cancelled|rejected|expired|no_show`,
  `RENTAL_DEPOSIT_PAYMENT_WINDOW_MINUTES`, `BLOCKING_BOOKING_STATUSES`,
  `ACTIVE_WAITLIST_STATUSES`, helpers for approval/deposit/expiry/waitlist.
- repository: blocking statuses include `pending`; `confirmBooking`,
  `markBookingDepositPaid`, `listBookingsForExpiry`, `findSlotConflict`, waitlist
  CRUD/list/expiry; reminders remain `booked` only.
- use cases: `ConfirmRentalBookingUseCase`, `RejectRentalBookingUseCase`,
  `MarkRentalBookingDepositPaidUseCase`, `ExpireRentalBookingsUseCase`,
  `JoinRentalWaitlistUseCase`, `NotifyRentalWaitlistUseCase`,
  `ConvertRentalWaitlistUseCase`, `CancelRentalWaitlistUseCase`,
  `CancelCustomerRentalWaitlistUseCase`, `ExpireRentalWaitlistUseCase`,
  `GetCustomerRentalDepositUseCase`; `CreateRentalBookingUseCase` applies shop
  booking policy; `UpdateRentalModuleSettingsUseCase` handles approval/deposit.
- actions: public booking returns pending/deposit + QR; `joinPublicRentalWaitlistAction`,
  `cancelPublicRentalWaitlistAction`, `getPublicRentalDepositQrAction`; shop actions
  `confirmRentalBookingAction`, `rejectRentalBookingAction`,
  `markRentalBookingDepositPaidAction`, `notifyRentalWaitlistAction`,
  `convertRentalWaitlistAction`, `cancelRentalWaitlistAction`; audit actions +
  notification type `rental_waitlist_joined`.
- cron job `rental-booking-expiry` (`CRON_RENTAL_EXPIRY`) expires overdue pending
  bookings + stale waitlist entries.
- UI: `RentalModuleForm` policy fields; `PublicRentalBookingForm` busy-slot
  waitlist selection, pending/deposit success + QR; `CustomerRentalBookings`
  deposit QR + waitlist list/cancel; `RentalBookingsManager` pending confirm/reject/
  deposit-paid + waitlist notify/convert/cancel; i18n `rental` keys.
- tests: `rental-workflow.integration.test.ts` (approval, deposit + expiry,
  combined flow, waitlist notify/convert/cancel/expiry/tenant isolation) and public
  action deposit QR + waitlist flow; `eslint.config.mjs` ignores `.cloudflare/**`.

## [0.14.0] - 2026-12-22

### Added
- **หน้าจองลูกค้าแบบ slot picker ผูกกับตารางว่าง** — วันที่ในตารางเครื่องว่างเปลี่ยนแล้ว
  อัปเดตทั้งตารางและฟอร์มทันทีผ่าน URL (`?date=`) · เลือกเวลาเริ่มจากช่องเวลา 30 นาทีที่
  ระบบเช็คกับเครื่องที่เลือกและระยะเวลาให้ (ช่องที่ไม่ว่างถูกล็อก, มีตัวเลขจำนวนช่วงว่าง,
  เตือนถ้าเปลี่ยนเครื่อง/ระยะเวลาแล้วเวลาที่เลือกชน) · แสดงสถานะ "ช่วงเวลาที่เลือก" ของ
  ทุกเครื่องในตาราง + สรุปการจองพร้อมค่าเช่าประมาณก่อนยืนยัน.

### Technical
- `presentation/lib/rental-public.ts` + unit tests: serializable day availability,
  30-min `PUBLIC_SLOT_TIMES`, `publicSlotWindow` (Bangkok→UTC), `isSlotFreeForResource`,
  `findFirstFreeSlot`, `estimateRentalChargeSatang`, date range guard.
- `PublicRentalBookingForm` now owns the availability table + date input + slot grid;
  `/s/[slug]/rental` resolves `?date=` within today..+30d and passes initial day.
- i18n `rental` keys for slot picker/summary/loading states.

## [0.13.0] - 2026-12-22

### Added
- **ลูกค้าจัดการการจองเอง + แจ้งเตือนร้าน/เตือนคิว (ต่อยอด PS5 booking)** — หลังจองจากหน้า
  `/s/[slug]/rental` ระบบผูกอุปกรณ์เป็นสมาชิกร้านให้อัตโนมัติ และแสดงหัวข้อ "การจองของฉัน"
  (การจองที่กำลังมาถึง + ประวัติ) ให้ลูกค้าดูและยกเลิกการจองล่วงหน้าที่สถานะ `booked` ได้เอง
  (ก่อนเวลาเริ่ม, ยืนยันผ่าน cookie สมาชิกเท่านั้น) · ร้านเจ้าของได้รับการแจ้งเตือนในแอป/LINE/อีเมล
  ทุกครั้งที่มีการจองใหม่จากหน้าลูกค้า · เพิ่ม cron job `rental-booking-reminders` เตือนคิวจองที่
  จะเริ่มภายใน 24 ชม. (ส่งครั้งเดียวต่อการจอง, ปิดได้ด้วย `CRON_RENTAL_REMINDERS`).

### Technical
- notification types `rental_booking_created` / `rental_booking_reminder` (+ icons ใน
  `NotificationList`); audit action `rental_booking_customer_cancelled`.
- repository: `listBookingsByCustomer`, `listBookingsForReminder`; domain helpers
  `canCustomerCancelBooking`, `RENTAL_BOOKING_REMINDER_WINDOW_MINUTES`.
- use cases: `GetCustomerRentalBookingsUseCase`, `CancelCustomerRentalBookingUseCase`,
  `ListUpcomingRentalBookingsUseCase`; public action `cancelPublicRentalBookingAction`
  (member cookie, rate-limited 20/10min per shop+IP) + member auto-link/notify in
  `createPublicRentalBookingAction`.
- UI: `CustomerRentalBookings` section on `/s/[slug]/rental`, success hint in
  `PublicRentalBookingForm`; i18n `rental` keys.
- tests: member own-bookings isolation/cancel rules, reminder 24h window + module gate,
  cron dedupe notification, public action cookie/notification/cancel flow.

## [0.12.0] - 2026-12-22

### Added
- **จอง/คิวเครื่องเช่าล่วงหน้า + หน้าเช็คเครื่องว่างฝั่งลูกค้า (Phase 5)** — ลูกค้าเปิด
  `/s/[slug]/rental` ดูตารางเครื่องว่างรายวัน (แสดงเฉพาะช่วงเวลาที่ไม่ว่าง ไม่มีข้อมูลลูกค้า)
  และจองล่วงหน้าได้ไม่เกิน 30 วัน (30–480 นาที, ชำระเงินที่ร้าน) · ร้านจัดการคิวจองที่
  `/shop/rental/bookings` — สร้างการจองหน้าร้าน เช็คอินเพื่อเริ่มจับเวลา (ผูก `sessionId`),
  ยกเลิก หรือบันทึกไม่มา · เพิ่มแท็บ "ให้เช่า (PS5)" ในแถบนำทางลูกค้าและปุ่มทางเข้าในหน้าแรกของร้าน.

### Technical
- schema migration `0046`: `rental_bookings` (shop/resource/customer, UTC window, status
  `booked|seated|cancelled|no_show`, optional `session_id`, created/updated by).
- `domain/services/rental-booking.ts`: half-open overlap check, booking window validation
  (future, 30–480 min, ≤30 days), effective session end for overrun sessions + unit tests.
- `DrizzleRentalRepository`: transactional `createBooking` (resource active + overlap with
  `booked` bookings and active sessions), `listBookingsByShop`, `updateBookingStatus`,
  `attachBookingSession`; `IRentalRepository` extended.
- use cases: `CreateRentalBookingUseCase` (validates window/name/phone, optional customer link),
  `ListRentalAvailabilityUseCase` (public busy intervals, PII stripped),
  `ListShopRentalBookingsUseCase`, `CheckInRentalBookingUseCase`, `CancelRentalBookingUseCase`;
  new error codes `slot_taken`/`slot_unavailable`.
- actions: `createRentalBookingAction`, `checkInRentalBookingAction`, `cancelRentalBookingAction`
  (shop, `requireShopWrite` + `guardRentalWrite` + audit) and public
  `createPublicRentalBookingAction` (slug lookup, rate-limited 10/10min per shop+IP).
- UI: `/shop/rental/bookings` + `RentalBookingsManager`, `/s/[slug]/rental` +
  `PublicRentalBookingForm`, link from `/shop/rental`, `ShopTabBar` rental tab gated by
  `isRentalEffective`, customer home CTA, i18n `rental` keys (`rental` added to
  `shopCustomer` client namespaces).
- integration tests `rental-booking.integration.test.ts`: create/overlap/adjacent/other-resource,
  active-session conflict, availability hides PII, check-in → session, cancel/no-show,
  upcoming/history split, tenant isolation, customer linking.

## [0.11.0] - 2026-12-22

### Added
- **ต้นทุนเมนูอาหาร + กำไรครบทุกประเภท (Phase 5)** — เพิ่มช่องต้นทุนต่อหน่วยในฟอร์มเพิ่ม/แก้เมนู
  (`/shop/menu`) และแสดงต้นทุนในรายการเมนู · รายงานกำไร `/shop/reports/profit` คำนวณ COGS
  ของเมนูอาหารจากต้นทุน ณ เวลาที่ขาย รวมตาราง "กำไรต่อเมนู / สินค้าปลีก" ที่มีคอลัมน์ประเภท ·
  ต้นทุนเมนูถูก snapshot ลง `order_items.unit_cost_satang` เหมือนสินค้าปลีก.

### Technical
- schema migration `0045`: `menu_items.cost_satang` (nullable integer, satang).
- `MenuItem.costSatang` (optional, satang) + `IMenuItemRepository` create/update, validation in
  `CreateMenuItemUseCase`/`UpdateMenuItemUseCase` (non-negative integer), `menu-actions` parse
  optional `costBaht` (empty = clear).
- `DrizzleOrderRepository.create` snapshots menu item cost into `order_items.unit_cost_satang`
  inside the order transaction (product + menu); profit report falls back to current menu cost
  for pre-snapshot rows, tracks missing-cost menu lines, and returns `byItem` (menu + product)
  instead of retail-only `byProduct`.
- public/kiosk read models (`GetKioskMenuUseCase`, `GetPublicMenuItemUseCase`) strip internal
  `costSatang` so cost never reaches customer clients.
- tests updated/added: menu cost snapshot stability, menu fallback cost, validation, cost stripped
  from public read models, profit byItem assertions.

## [0.10.0] - 2026-12-22

### Added
- **รายงานกำไร + มูลค่าสต็อก (Phase 5)** — หน้า `/shop/reports/profit` เลือกช่วงวันที่ (เวลาไทย)
  แสดงยอดขายสุทธิ ส่วนลด คืนเงิน ต้นทุนขาย (COGS) กำไรขั้นต้น อัตรากำไร กำไรแยกตามประเภทรายการ
  และกำไรต่อสินค้าปลีก (พร้อม badge สินค้าที่ไม่มีต้นทุน) · ส่วน **มูลค่าสต็อกคงเหลือ** คำนวณจาก
  สต็อก × ราคาทุนปัจจุบัน แสดงยอดรวม จำนวนชิ้น จำนวนรายการที่ติดตาม และ badge สต็อกต่ำ ·
  เพิ่มลิงก์ในเมนูร้านและหน้ารายงานปิดรอบวัน.

### Technical
- schema migration `0044`: `order_items.unit_cost_satang` snapshot ต้นทุนต่อหน่วยจาก DB ตอนขาย
  (ไม่เชื่อ client; แก้ราคาทุนสินค้าทีหลังไม่กระทบกำไรย้อนหลัง) — แถวเก่าที่ไม่มี snapshot
  fallback ไปใช้ `products.cost_satang` ปัจจุบัน.
- `domain/services/profit.ts` (pure: effective unit cost, inventory value, margin %) + unit tests;
  entities `ProfitReport` / `InventoryValuation`.
- use cases `GetProfitReportUseCase` (Bangkok date range, cap 366 วัน, excludes cancelled bills,
  partial refunds reduce revenue not COGS, tenant-scoped, tracks missing-cost quantity/revenue) และ
  `GetInventoryValuationUseCase` (tracked products only, low-stock + missing-cost flags).
- `DrizzleOrderRepository.create` snapshots product cost inside the order transaction;
  `DrizzleOrderRepository.toItem` reads `unitCostSatang`.
- integration tests `profit.integration.test.ts` (cost snapshot stability, missing cost, partial
  refund, cancelled exclusion, fallback cost, date range/tenant isolation, valuation totals/flags).
- i18n namespace `profit` + `layout.navProfitReport` + `shift.profitReportLink`.

## [0.9.0] - 2026-12-22

### Added
- **สิทธิ์พนักงานรายโมดูล POS + หน้าขาย/กะสำหรับพนักงาน (Phase 5)** — เจ้าของกำหนดสิทธิ์
  `pos_sell` (ขายหน้าร้าน/รับชำระ), `pos_refund` (คืนเงิน), `pos_shift` (เปิด-ปิดกะ) รายพนักงาน
  ที่ `/shop/staff` (และเลือกตอนเพิ่มพนักงาน; ค่าเริ่มต้น `pos_sell`) · พนักงานเข้าใช้งาน
  `/staff/pos`, `/staff/orders`, `/staff/orders/[id]`, `/staff/orders/[id]/receipt`,
  `/staff/shifts` ได้ตามสิทธิ์ · แถบนำทางพนักงานแสดงเฉพาะโมดูลที่มีสิทธิ์ · ปุ่ม/ฟอร์มที่ไม่มีสิทธิ์
  ถูกซ่อน (ปุ่มเปิด-ปิดกะ, รับชำระ, คืนเงิน) · หน้าออเดอร์/ใบเสร็จใช้ร่วมกับเจ้าของผ่าน view กลาง.

### Technical
- schema migration `0043`: `users.permissions` JSON array (default `["pos_sell"]`),
  `domain/types/permissions.ts` (`STAFF_PERMISSIONS`, `hasStaffPermission`, normalize).
- `IUserRepository.setPermissions`, `CreateStaffUseCase` accepts permissions,
  `UpdateStaffPermissionsUseCase` (owner-only, tenant-scoped, validates keys), audit
  `staff_permissions_updated`.
- `requireShopPermission()` / `requireStaffPagePermission()` in `session.ts`; `pos-actions.ts`
  (`pos_sell` / `pos_refund`) and `shift-actions.ts` (`pos_shift`) now allow permitted branch_staff
  while keeping owner/impersonating-admin access and audit attribution.
- shared views `PosPageView`, `ShiftPageView`, `OrderReceiptView`; staff routes `/staff/pos`,
  `/staff/shifts`, `/staff/orders`, `/staff/orders/[id]`, `/staff/orders/[id]/receipt`;
  `OrderPosActions`/`ShiftManager`/`PosWorkspace` permission props; i18n keys for permissions +
  staff POS/orders + read-only shift notice.
- integration tests `pos-actions.integration.test.ts` (staff permission matrix allow/deny,
  cross-shop isolation, owner implicit access, impersonating admin audit attribution, rate limit +
  velocity audit, permission update audit/validation).

## [0.8.0] - 2026-12-22

### Added
- **POS รวม + แบ่งจ่าย/คืนเงิน + กะแคชเชียร์ + รายงานปิดรอบวัน (Phase 4)** — หน้าขายหน้าร้าน
  `/shop/pos` รวมสินค้าปลีก เมนู งานพิมพ์ที่รอชำระ และค่าเช่า PS5 ที่หยุดแล้วไว้ในตะกร้าเดียว
  (บิลผสม `sale_type='mixed'`, `line_kind` แยกตามรายการ) · ส่วนลดท้ายบิล · ชำระเงินสด /
  PromptPay QR / ลงบัญชีเครดิต / **แบ่งจ่ายหลายวิธี** (เช่น เงินสด 100 + QR 50 → `order_payments`
  2 แถว, `orders.payment_method='mixed'`) · รับชำระเพิ่ม/แบ่งจ่ายบนหน้าออเดอร์ที่ยังไม่ชำระ ·
  **คืนเงินบางส่วน/เต็มจำนวน** (`order_refunds`, เต็มจำนวนยกเลิกบิล) · เปิด-ปิดกะที่ `/shop/shifts`
  พร้อมเงินทนตั้งต้น ยอดเงินสดที่ควรมี และผลต่างนับจริง (ปิดกะไม่ได้ถ้ายังมีบิลค้างชำระหรือเซสชันเช่าค้าง) ·
  รายงานปิดรอบวัน/Z-report ที่ `/shop/reports/daily` แยก `sale_type` / `line_kind` / วิธีจ่าย /
  ส่วนลด / คืนเงิน / เงินสดในลิ้นชัก · ใบเสร็จพิมพ์ได้ที่ `/shop/orders/[id]/receipt` ·
  analytics เพิ่มยอดขายตามประเภทการขายและประเภทรายการ.

### Technical
- schema migration `0042`: `pos_shifts` (unique partial index open ต่อร้าน), `order_payments`
  (idempotency_key unique, void fields), `order_refunds`, `orders.discount_satang`, `orders.shift_id`
  + enum `mixed`/`transfer` ใน `ORDER_PAYMENT_METHODS`.
- `IPosShiftRepository`/`DrizzlePosShiftRepository`, `IOrderPaymentRepository`/
  `DrizzleOrderPaymentRepository`, `IOrderRepository` extensions (`setPaymentMethod`,
  `listByCreatedRange`, `countUnpaidByShift`), registered in `container.ts`.
- use-cases `application/use-cases/pos/*` (`CheckoutMixedBillUseCase` — ราคาจาก DB, stock ตัดใน
  transaction, rollback void tenders/คืนสต็อก/คืน print/rental, idempotency; `RecordOrderPaymentUseCase`,
  `SplitPaymentUseCase`, `RefundOrderUseCase`) + `application/use-cases/shift/*`
  (`OpenShiftUseCase`, `CloseShiftUseCase`, `GetShiftOverviewUseCase`, `GetDailyReportUseCase`).
- server actions `pos-actions.ts` / `shift-actions.ts` (`requireShopWrite`, `sensitiveActionGuard`,
  audit actions `pos_checkout`/`pos_payment_recorded`/`pos_refunded`/`shift_opened`/`shift_closed`).
- UI: `PosWorkspace` (แท็บสินค้า/เมนู/พิมพ์/เช่า + split tender editor), `OrderPosActions`
  (collect/split/refund บนหน้าออเดอร์), `ShiftManager`, daily report + receipt print views,
  nav entries `/shop/pos`, `/shop/shifts`, `/shop/reports/daily`; i18n `pos` + `shift` namespaces.
- analytics `bySaleType` / `byLineKind` in `IAnalyticsRepository`, `DrizzleAnalyticsRepository`,
  `GetShopAnalyticsUseCase` + `/shop/analytics` sections.
- integration tests `pos.integration.test.ts` (mixed bill, split payment + idempotent retry + overpay,
  partial/full refund, shift variance 500+1200−200=1500 vs counted 1450 → −50, close blocked by
  unpaid bills/active rentals, daily report breakdown).

## [0.7.0] - 2026-12-22

### Added
- **ให้เช่า PS5 / อุปกรณ์รายชั่วโมง (Phase 3)** — โมดูลให้เช่าแบบจับเวลา: แอดมินอนุญาตต่อร้าน
  (ค่าเริ่มต้นอนุญาต) แล้วเจ้าของร้านเปิด/ปิดเองในหน้าตั้งค่า · จัดการเครื่องและอัตราค่าเช่า
  (ราคา/ชม., อัตราเกินเวลา, หน่วยคิดเงินเป็นบล็อก, เวลาขั้นต่ำ, เวลาเผื่อฟรี) ที่ `/shop/rental/resources` ·
  กระดาน `/shop/rental` แสดงเครื่องว่าง/ใช้งานพร้อมเวลาที่ใช้และ countdown/แจ้งเกินเวลา ·
  เปิดเซสชัน (เลือกเครื่อง/ลูกค้า/เวลาที่วางแผน), ขยายเวลา, หยุดเวลา (ใช้เวลาจาก server คิดค่าเช่า),
  ยกเลิกก่อนชำระ (ไม่คิดเงิน) · เก็บเงินสด / PromptPay QR / ลงบัญชีเครดิต แล้วสร้าง order
  `sale_type='rental'` (`line_kind='rental'`, metadata snapshot เครื่อง/เวลา/นาที/อัตรา) แบบ idempotent ·
  กันเปิดเซสชันซ้อนบนเครื่องเดียวกันด้วย unique partial index + transaction · audit ทุก action.

### Technical
- schema migration `0041`: `rental_resources`, `rental_sessions` (unique partial index
  `rental_sessions_active_resource_unique` where status='active'), `shops.rental_allowed_by_admin|rental_enabled`;
  `RentalResource`/`RentalSession`/`RentalSessionView` entities; `isRentalEffective()` gate.
- `domain/services/rental-billing.ts` — `quoteRentalCharge()` (ปัดขึ้นเป็นบล็อก, ขั้นต่ำ, grace หักเฉพาะ
  ส่วนเกินก่อนปัดบล็อก, แยกช่วงปกติ/เกินเวลาตาม `plannedEndAt` และอัตราเกินเวลา) + `normalizeRentalResourceRule()`.
- `IRentalRepository`/`DrizzleRentalRepository` (transactional start + atomic finish/cancel/attachOrder),
  use-cases `application/use-cases/rental/*` (resource CRUD, start/extend/stop/cancel/settle, board/list,
  module settings), `rental-actions.ts` (guard/rate-limit/audit; settle ผ่าน `sensitiveActionGuard`),
  i18n `rental` namespace (client allowlist shop), admin `ShopRentalToggle`, nav `navRental` gated by module.
- integration tests `rental.integration.test.ts` (gates, CRUD, double-start, extend, stop billing/grace/overtime,
  cancel, settle cash/QR/tab + order metadata/idempotency/tenant scope) + unit tests `rental-billing.test.ts`.

## [0.6.0] - 2026-12-22

### Added
- **พิมพ์เอกสาร: คิดราคา + ชำระเงิน (Phase 2)** — ตั้งอัตราค่าพิมพ์ต่อร้านที่ `/shop/print/settings`
  (ขาวดำ/สีต่อหน้า, ค่ากระดาษ A3/A5/Letter, ส่วนลดพิมพ์สองหน้า, ราคาขั้นต่ำ) · ลูกค้าเห็น quote
  ก่อนยืนยันสร้างงาน (นับหน้าจาก PDF/รูปอัตโนมัติ หรือระบุเองถ้าอ่านไม่ได้) เลือกชำระเงินสดที่เคาน์เตอร์ /
  PromptPay QR / ลงบัญชีเครดิตสมาชิก · พนักงานสร้างงาน walk-in ได้ที่ `/shop/print` · แก้จำนวนหน้าก่อนพิมพ์
  (audit `print_page_count_adjusted`) · ยืนยันรับชำระเงินแล้วสร้าง/ผูก order `sale_type='print'`
  (`line_kind='print'`, metadata snapshot) แบบ idempotent · ต้องชำระก่อนเริ่มพิมพ์ (`unpaid` guard) ·
  งานที่ชำระผ่าน PromptPay แสดง QR ให้ลูกค้าสแกนในหน้า `/s/[slug]/print` และ `/print/jobs`.

### Fixed
- **migration journal timestamp ordering** — normalize `when` ของ migration `0035`–`0039` ให้เรียงขึ้นและไม่ล้ำหน้า
  เพื่อให้ `drizzle-kit migrate` apply migration ใหม่บน DB เดิมได้ (เดิม `0035` ตั้ง `when` ล่วงหน้าไว้ ทำให้
  `0036`–`0039` ถูก skip บน DB ที่ migrate ผ่าน `0035` แล้ว) — local DB ผ่าน `db:migrate` + `db:seed` + smoke test แล้ว

## [0.5.0] - 2026-12-22

### Added
- **ขายปลีก + สต็อก (Phase 1)** — โมดูลน้ำ/เครื่องดื่ม/ขนมสำหรับขายที่เคาน์เตอร์: แอดมินอนุญาตต่อร้าน
  (ค่าเริ่มต้นอนุญาต) แล้วเจ้าของร้านเปิด/ปิดเองในหน้าตั้งค่า · จัดการสินค้า (SKU/บาร์โค้ด/ราคา/ต้นทุน/
  หน่วย/เกณฑ์สต็อกต่ำ) ที่ `/shop/products` · ดูประวัติสต็อกที่ `/shop/products/movements` · รับเข้า/คืน/
  ตัดของเสีย/ปรับยอดผ่าน append-only ledger · ขายสินค้าปลีกในหน้าเปิดออเดอร์ที่เคาน์เตอร์
  (ตัดสต็อกอัตโนมัติแบบ atomic กันขายเกิน, บันทึก `line_kind='product'` + snapshot) · แจ้งเตือนสต็อกต่ำ
  (dedupe 24 ชม. ต่อสินค้า).
- **บริการพิมพ์เอกสารต่อร้าน** — ร้านเปิด/ปิดเองได้ในหน้าตั้งค่า (ต้องได้รับอนุญาตจากแอดมินก่อน; ค่าเริ่มต้น
  admin อนุญาต, ร้านปิดไว้) ลูกค้าที่ผูกเครื่องเป็นสมาชิกของร้านแล้วอัปโหลดไฟล์ (PDF/รูปภาพ/Office,
  ≤20 ไฟล์ ไฟล์ละ ≤50 MB) เลือกสเปก (จำนวนชุด/สี/กระดาษ/หน้าเดียว-สองหน้า) ผ่าน `/s/[slug]/print`
  แล้วติดตามสถานะงานได้ที่ `/s/[slug]/print/jobs`; ร้านจัดการคิวที่ `/shop/print`
  (`received → printing → ready → completed` หรือ `cancelled`). ไม่คิดราคา/ไม่เก็บเงินในระบบ.

### Technical
- retail schema (migration `0039`): `products`, `inventory_movements`, `shops.retail_allowed_by_admin|
  retail_enabled`, `orders.sale_type`, `order_items.line_kind|ref_id|metadata_json`; `Product`/
  `InventoryMovement` entities + `domain/services/retail.ts` (`isRetailEffective`, stock helpers) +
  `IProductRepository`/`IInventoryRepository` + Drizzle impls; retail use-cases/actions with
  `requireShopWrite` + audit + rate-limit; `PlaceOrderUseCase`/`DrizzleOrderRepository` support product
  lines (counter-only) with atomic stock deduction in one transaction; low-stock notification type
  `low_stock`; i18n `retail` namespace (client allowlist shop + staff); admin `ShopRetailToggle`.
- print schema: `shops.print_allowed_by_admin|print_enabled` (migration `0037`), `print_jobs` + `print_files`
  (migration `0038`); `Shop` entity + `isPrintEffective()` gate; `print-job` state machine + `print-media`
  validation; `IPrintJobRepository`/`IPrintFileRepository` + Drizzle impls.
- use-cases `application/use-cases/print/*` (upload targets, create job, my jobs, lookup by code, shop
  queue, status update, file access) + server actions `print-actions.ts` (rate-limited customer actions,
  `requireShopWrite` shop actions + audit).
- storage: optional `ISlipStorage.createUploadUrl()` (R2 presigned PUT) with auth-gated fallback
  `/api/print-upload/[...key]`; auth-gated download `/api/print-files/[fileId]` (admin / owning shop /
  owning member).
- print-only shop support: static join gate no longer requires `onlineOrderingEnabled` when print is
  effective; approved members redirect to `/s/[slug]/print`.
- i18n `print` namespace (client allowlisted), shop/admin UI integration, QR hub card, orphan cleanup
  scans `print/` keys, integration tests.

## [0.4.0] - 2026-12-14

### Added
- **แต้มพิเศษต่อเมนู (per-item bonus points)** — ตั้งได้รายชิ้นในหน้าเมนู: เปิด/ปิด + จำนวนแต้มต่อชิ้น +
  ช่วงเวลาโปร (ไม่บังคับ) ใช้เคลียร์ของใกล้หมดอายุ. แต้มพิเศษ**รวมเข้ากระเป๋าแต้มเดิม** (ไม่แยกกระเป๋า/ไม่มี
  วันหมดอายุ) และได้พร้อมแต้มจากการใช้จ่ายตอนออเดอร์ถูกมาร์คจ่ายแล้ว. ลูกค้าเห็นป้าย "+N แต้ม" ที่จอ kiosk
  และหน้าสั่งออนไลน์.

### Technical
- schema: `menu_items.bonus_points_enabled|bonus_points|bonus_starts_at|bonus_ends_at`,
  `order_items.bonus_points_snapshot` (migration `0034`).
- `activeBonusPoints()` (`src/domain/services/menu-item-bonus.ts`) = single source of truth ของการตัดสินใจ
  "โปรยัง active ไหม" — `PlaceOrderUseCase` snapshot ค่าลง order line, `EarnPointsFromOrderUseCase` บวก
  `base + Σ(bonusSnapshot × qty)` แบบ idempotent ต่อ order.
- `GetKioskMenuUseCase` แนบ `bonusPointsActive` (คำนวณฝั่ง server — เลี่ยง hydration mismatch จาก `new Date()`
  ใน render) ให้ kiosk + หน้าสั่งออนไลน์.

## [0.3.0] - 2026-06-29

### Added
- **โหมดบริการตัวเอง (Self-service) สำหรับ kiosk** — toggle ต่อร้านในตั้งค่า > หน้าร้าน. เมื่อเปิด: ลูกค้าสั่ง →
  โชว์ QR/ยอดเงิน + ปุ่ม **"ชำระเงินแล้ว"** → ลูกค้ากดยืนยันเอง → ออเดอร์ถูกมาร์ค **จ่ายแล้ว + เสร็จ
  อัตโนมัติ** → ขึ้น **เลขคิว + "รับของได้เลย"** → รีเซ็ตเองสำหรับคนถัดไป. เหมาะกับร้านที่ไม่มีพนักงานเฝ้าจอ
  (เดิมออเดอร์ค้าง `unpaid`/`pending` รอพนักงานกดยืนยันที่ `/shop/orders`). หน้า checkout ในโหมดนี้ยุบ
  ช่อง "หมายเหตุ/ชื่อ-เบอร์" ไว้หลังปุ่มขยาย ให้ flow walk-in สั้นที่สุด.
- ร้านที่มีพนักงาน (ไม่เปิดโหมดนี้) ใช้ flow เดิมทุกอย่าง (จ่ายที่เคาน์เตอร์ พนักงานกดยืนยัน/ไล่สถานะ).

### Technical
- schema: `shops.self_service` (migration `0009`); `SelfServeCompleteOrderUseCase` (markPaid + completed);
  `selfConfirmOrderAction` (ดึง shop จาก kiosk session, **gate เฉพาะร้าน self-service**, rate-limited);
  `setSelfServiceAction` (+ audit `shop_self_service_set`). เทส integration ของทั้งสอง action.

## [0.2.0] - 2026-06-28

### Security
- **ล็อกโหมด kiosk ไว้ที่หน้าสั่งอาหาร (URL containment)** — เดิมลูกค้าบนเครื่อง kiosk พิมพ์ URL
  ในเบราว์เซอร์เพื่อออกไปหน้าอื่นในแอปได้ (/, /shops, /s/[slug], /me, /login ฯลฯ). ตอนนี้ `proxy.ts`
  เด้งทุกเส้นทางในแอปกลับไป `/kiosk` เมื่อมี cookie `eo_kiosk` (ความปลอดภัยการสั่งของเดิมแน่นอยู่แล้ว
  ผ่าน `requireKioskShop` — นี่คือการกันการนำทางออกนอกจอสั่ง). กันลูปกรณี cookie ค้าง: ปุ่มออกใน
  หน้า "ยังไม่ได้เปิดโหมด" + `exitKioskAction` เคลียร์ cookie ก่อนไป `/login`. **นอกขอบเขต**: การไป
  โดเมนอื่น (ต้องใช้ OS/MDM kiosk lock — ทำจากเว็บไม่ได้)

### Added
- **แดชบอร์ดร้าน: checklist เริ่มต้นใช้งาน + แบนเนอร์ไฮไลต์ฟีเจอร์** — `FeatureCarousel`
  (สไลด์อัตโนมัติ: สถิติ/โปรโมท/รีวิว/ปิดร้านชั่วคราว) + `OnboardingSuggestions` (checklist
  อัจฉริยะ โชว์เฉพาะขั้นที่ยังไม่ได้ทำ: เพิ่มเมนู/ตั้ง kiosk+PromptPay/เชื่อม LINE/เพิ่มพนักงาน,
  ปิดทีละข้อได้ เก็บใน localStorage) — แสดงเฉพาะเจ้าของร้านจริง
- **บันทึกผู้เปิดออเดอร์ + audit (staff accountability)** — เพิ่มคอลัมน์ `orders.performed_by`
  (migration 0008): ออเดอร์ที่เปิดจากเคาน์เตอร์ (POS) บันทึกพนักงาน/เจ้าของที่เปิด + ลง audit log
  `order_placed`; ออเดอร์จาก kiosk (ลูกค้าสั่งเอง) เป็น null
- **แก้รูปหน้าร้านแบบ inline สำหรับเจ้าของ** — เจ้าของที่เปิดหน้า `/s/[slug]` ของร้านตัวเองเห็น
  ปุ่มเปลี่ยน/เพิ่มรูปปก-โปรไฟล์ + แกลเลอรี่แก้ไขได้ทันที (สไตล์ Facebook) — ลูกค้าทั่วไปไม่เห็น,
  การเขียนยังถูก guard ฝั่ง server
- **ปิดช่องโหว่จาก clone audit (Phase 9): บัญชี/ความปลอดภัยของ owner + staff** — เจ้าของร้าน
  จัดการบัญชีตัวเองได้แล้วที่ `/shop/security` (เปลี่ยนรหัสผ่าน, เปิด 2FA/TOTP, ดู/ออกจากระบบ
  อุปกรณ์, ผูก LINE) — แสดงเฉพาะเซสชันเจ้าของจริง (แอดมินที่ impersonate จัดการบัญชีตัวเองที่
  แดชบอร์ดแอดมิน); พนักงานได้ 2FA + รายการอุปกรณ์เพิ่มที่ `/staff/settings` (คอมโพเนนต์มีอยู่แล้ว
  แต่ wire ไว้แค่หน้าแอดมิน)
- **แจ้งเตือนเจ้าของเมื่อมีรีวิวใหม่** — `submitReviewAction` ยิง notification `shop_received_review`
  (รีวิวใหม่เท่านั้น ไม่ยิงตอนแก้)
- **Cron ติดตามลีด** — เพิ่มงาน `lead-follow-ups` ใน `/api/cron` (env `CRON_LEAD_FOLLOWUPS`):
  แจ้งแอดมินถึงลีดที่ถึงกำหนดติดตาม + stamp กันแจ้งซ้ำ (idempotent) + คืน notification type
  `lead_follow_up_due`
- **PWA + metadata + loading** — per-shop `site.webmanifest` (ติดตั้งเป็นแอปต่อร้าน scoped `/s/<slug>`),
  `generateMetadata` (title + manifest) บน `/s/[slug]` และ `/me`, และ loading skeleton ของ
  `/s/[slug]`, `/me`, `/admin/analytics`, `/admin/reviews`
- **การ์ดสถิติบนแดชบอร์ดร้าน** `/shop` — ออเดอร์ในคิว / เมนู / ลูกค้า / สาขา (แตะไปหน้านั้นได้)
- **หน้า public ของร้าน `/s/[slug]` เทียบเท่า Easy Stamp (พาริตี้): ข้อมูลร้าน + แผนที่สาขา** —
  เพิ่ม **`ShopProfile`** (ตาราง `shop_profiles`, migration 0007): เจ้าของกรอก
  เกี่ยวกับร้าน / เวลาทำการ / เบอร์โทร / LINE / Facebook / Instagram / เว็บไซต์ ในหน้า
  `/shop/settings` (section "รายละเอียดร้าน") → แสดงบนหน้า public เป็นการ์ด About /
  เวลาทำการ+ติดต่อ / ที่อยู่ + ปุ่ม **นำทางด้วย Google Maps**. คอมโพเนนต์หน้า public
  ทำใหม่ให้เทียบเท่าต้นฉบับ: `ShopHero` (ปก+โปรไฟล์+เรตติ้ง), `ShopGallery`, `ShopDetails`
  (ตัดการ์ดรางวัลแสตมป์ออก), รีวิวแบบ **โหลดเพิ่ม** (`ShopReviewsSection`/`PublicReviewList`/
  `ReviewItem` + `loadMorePublicReviewsAction`), PWA add-to-home, แจ้งเตือนร้านปิดชั่วคราว
  และลิงก์ privacy/tos ท้ายหน้า — ประวัติการสั่ง (แทนบัตรแสตมป์) ยังอยู่ครบ
- **ตัวแก้ตำแหน่งสาขาบนแผนที่ (`BranchLocationEditor`)** — หน้า `/shop/branches` เพิ่มแผนที่
  maplibre ปักหมุด/ลากหมุด/ใช้ตำแหน่งปัจจุบัน + กรอกที่อยู่ ต่อสาขา (action
  `updateBranchLocationAction` มีอยู่แล้วแต่ไม่มี UI — ตอนนี้ใช้งานได้) → พิกัดไหลไปขึ้น
  หมุดบนแผนที่หน้าแรกและปุ่มนำทางบนหน้าร้านอัตโนมัติ
- **พอร์ต generic ที่ตกหล่น (Phase 7/7): เครื่องมือลีดของแอดมิน (leads CRM) + geocoding** —
  `/admin/leads` (รายการ/สร้าง/รายละเอียด/แผนที่): เก็บร้านที่จะ onboard, ปักหมุด/ค้นหาตำแหน่ง
  (OSM Nominatim/Overpass ผ่าน `/api/geo/*`), บันทึกการเข้าพบ + สถานะ (new→won/lost), อัปรูปสถานที่,
  และ **แปลงลีดเป็นร้านจริง** (สร้าง shop+owner+สาขา พร้อมพิกัด); ตาราง `leads`+`lead_visit_logs`
  (migration 0006); geocoder อยู่ใน container.generic อยู่แล้ว (dangling) — ตอนนี้ใช้งานจริง
- **พอร์ต generic ที่ตกหล่น (Phase 6/7): สตูดิโอโปสเตอร์โปรโมท (promote)** — หน้า `/shop/promote`
  สร้างโปสเตอร์ (เทมเพลต/พรอมต์ AI แบบ copy-to-clipboard/อัปรูปเอง) หลายขนาด แล้ว export PNG;
  **reframe จาก "สะสมแสตมป์→รางวัล" ของเดิมเป็น domain การสั่งอาหาร** — ชูชื่อร้าน + ข้อความโปรอิสระ
  (พิมพ์เอง) + QR ไป `/s/[slug]` (ไม่มี reward/threshold)
- **พอร์ต generic ที่ตกหล่น (Phase 5/7): แดชบอร์ดสถิติ (analytics)** — หน้า `/shop/analytics`
  (เจ้าของ) + `/admin/analytics` (แอดมิน) ด้วย recharts: สรุปยอด (ออเดอร์/ยอดขาย/ลูกค้า),
  กราฟแนวโน้มรายวัน (ออเดอร์ + รายได้ แกนคู่, บัคเก็ตเป็นวันเวลากรุงเทพ), แยกตามสถานะ + ลูกค้า/ร้าน
  ขายดี, เลือกช่วง 7/30/90 วัน — **metric เป็นออเดอร์/รายได้** (ไม่ใช่แสตมป์แบบ Easy Stamp)
- **พอร์ต generic ที่ตกหล่น (Phase 4/7): รีวิวร้าน (reviews)** — ลูกค้าที่ผูกอุปกรณ์แล้วให้ดาว
  1–5 + คอมเมนต์ (1 รีวิว/ร้าน แก้ได้) ในหน้า `/s/[slug]`, เจ้าของตอบกลับที่ `/shop/reviews`,
  แอดมินซ่อนรีวิวไม่เหมาะสมที่ `/admin/reviews`; **คืนการแสดงเรตติ้ง (ดาว) ใน popup แผนที่และการ์ด
  `/shops`** (ตาราง `shop_reviews`, migration 0005)
- **พอร์ต generic ที่ตกหล่น (Phase 3/7): หน้าจัดการลูกค้า `/shop/customers` + PDPA** — รายชื่อลูกค้า
  (ค้นหาชื่อ/เบอร์), ดาวน์โหลดข้อมูลลูกค้าเป็น JSON (`/api/shop/customers/[id]/data-export`,
  รวมประวัติออเดอร์), และลบข้อมูลส่วนตัว (anonymize — ตัดชื่อ/เบอร์/QR + อุปกรณ์ผูก แต่เก็บออเดอร์
  แบบไม่ระบุตัวตน); คืน tab "ลูกค้า" ในเมนูร้าน
- **พอร์ต generic ที่ตกหล่น (Phase 2/7): รูปภาพร้าน (shop images)** — รูปโปรไฟล์/ปก/แกลเลอรี่
  อัปโหลดผ่านหน้าตั้งค่าร้าน (ครอป+ย่อขนาดด้วย `ImageCropField`, เก็บใน R2/local ผ่าน `slipStorage`),
  เสิร์ฟผ่าน `/api/shop-images/[id]`, แสดงในการ์ด `/shops`, popup แผนที่ และ hero/แกลเลอรี่หน้า
  `/s/[slug]`; orphaned-file cron รู้จัก prefix `shops/` แล้ว
- **พอร์ตฟีเจอร์ generic ที่ตกหล่นตอน clone กลับมา (Phase 1/7): หมวดร้าน (shop categories)** —
  ตาราง `shop_categories` + `shops.categoryId`, seed 7 หมวด (กาแฟ/เบเกอรี่/อาหาร/เครื่องดื่ม/ของหวาน/
  สตรีทฟู้ด/อื่นๆ), เลือกหมวดในหน้าตั้งค่าร้าน, **คืน filter chips ตามหมวดในหน้า `/shops`** และโชว์
  หมวดใน popup แผนที่
- เริ่มต้นโปรเจค **Easy Order** โดย clone จาก Easy Stamp (SaaS starter) — เก็บแกน generic
  (auth / billing / multi-tenant / notifications / audit / ops / i18n / theme) แล้วเปลี่ยน domain
  เป็นระบบสั่งอาหารหน้าร้านบนแท็บเล็ต (kiosk)
- **แผนที่ร้านค้าหน้าแรก + directory `/shops`** (พอร์ตกลับจาก Easy Stamp ที่ตกหล่นตอน clone):
  หน้าแรก `/` แสดงแผนที่ maplibre ปักหมุดสาขาที่เปิดอยู่ (popup → ดูร้านที่ `/s/[slug]`),
  `/shops` เป็นรายการร้านที่เปิดอยู่ — เวอร์ชั่นเรียบ (ไม่มีรีวิว/หมวด/รูปโปรไฟล์แบบ Easy Stamp);
  คืน tab Map/Shops ใน `CustomerTabBar`

### Changed
- **ล้าง domain "แสตมป์/แต้ม" ที่หลงเหลือจากการ clone ออกทั้งหมด** — เขียนหน้า marketing/legal
  (`/tutorial`, `/info`, `/privacy`) ใหม่ให้เป็น domain การสั่งอาหาร, reword ข้อความ live ที่ยัง
  พูดถึงแสตมป์ (billing/pause/security/paused notice), เปลี่ยนชื่อไฟล์ recovery codes และโดเมน
  อีเมล seed `easystamp.test` → `easyorder.test`, และเขียน social alt-text ใหม่

### Removed
- โค้ด/i18n ที่ตายแล้วจากยุคแสตมป์: i18n namespaces `stamp`/`reviews`/`analytics`/`promote`/`leads`
  + 61 dead keys, component `StampDots` และ `SettingsTabs` ที่ไม่ถูกใช้งาน

### Tests
- **ยกระดับ test coverage ให้พร้อม prod** — clone จาก Easy Stamp ทำเทสหล่นไป ~10 ไฟล์; พอร์ตกลับมา
  พร้อม adapt เป็น domain การสั่งอาหาร และเพิ่มเทสของ vertical ใหม่ (146 → 211 tests):
  `tenant-isolation` (กันข้อมูลข้ามร้าน — orders/menu/customers/reviews/kiosk, มี bite-check),
  `repos` contract, `auth-actions`, PDPA `anonymize-customer`/`export-customer-data`, `review-flow`,
  `promo-poster`, `analytics`, และเทส action ของ `order`/`menu`/`kiosk`/`customer`
  (รวม kiosk PIN/session invariants + การกันสั่งนอกร้าน + `performedBy`)

### Added
- **PWA manifest ของหน้า `/me`** (`/me/site.webmanifest`) — ติดตั้งหน้า "ออเดอร์ของฉัน" เป็นไอคอนได้
  (parity กับ `/s/[slug]`)

### Fixed
- **บันทึก audit `customer_erased`** ตอนลบข้อมูลลูกค้า (PDPA) — แต่เดิม action นี้ไม่ได้ลง audit;
  ตอนนี้ผูกกับ actor ตัวจริง (รวมถึง admin ที่ impersonate)

## [0.1.0] - 2026-06-27
- จุดเริ่มต้น (bootstrap จาก easy-stamp v1.19.0)
