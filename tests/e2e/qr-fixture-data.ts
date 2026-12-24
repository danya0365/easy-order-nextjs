/**
 * Shared deterministic data for the QR credit-collection E2E spec and its seed
 * script. The seed runs once per fresh `.e2e.db` before `next dev` starts.
 */
export const QR_FIXTURE = {
  shopSlug: "qr-collect-e2e",
  shopName: "ร้าน QR Collect E2E",
  ownerEmail: "owner@qr-collect-e2e.test",
  collectorEmail: "collector@qr-collect-e2e.test",
  cashierEmail: "cashier@qr-collect-e2e.test",
  password: "password123",
  billCustomer: {
    phone: "0800000101",
    name: "ลูกค้า QR มียอดค้าง",
    code: "QrCollectBillA1",
  },
  zeroCustomer: {
    phone: "0800000102",
    name: "ลูกค้า QR ไม่มียอดค้าง",
    code: "QrCollectZeroB2",
  },
  unknownCode: "QrCollectNoSuch99",
  billAmountSatang: 12_000,
} as const;
