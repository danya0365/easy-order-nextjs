import { nanoid } from "nanoid";

import type {
  CustomerCreditAccount,
} from "@/src/domain/entities";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import type { ISlipStorage } from "@/src/application/services/ISlipStorage";
import { creditIdCardKey } from "@/src/application/services/slip-media";
import {
  CREDIT_ID_CARD_CONSENT_VERSION,
  validateCreditIdCardImage,
} from "@/src/domain/services/credit-id-card";
import {
  normalizeCreditAccountInput,
  tabDueAt,
} from "@/src/domain/services/credit-tab";

/** Raw upload of a debtor's ID-card photo (validated by magic bytes). */
export interface CreditIdCardUpload {
  contentType: string;
  bytes: Uint8Array;
}

const STORED_TYPE_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
};

function requireConsent(consent: boolean): void {
  if (!consent) {
    throw new Error("ต้องบันทึกความยินยอมของลูกหนี้ก่อนบันทึกรูปบัตรประชาชน");
  }
}

export interface OpenCreditAccountInput {
  shopId: string;
  customerId: string;
  /** Owner-entered cap in satang (0 = blocked until raised). */
  creditLimitSatang: number;
  dueDays: number;
  /** Opt-in auto limit increase after consecutive on-time settled bills. */
  autoIncreaseEnabled?: boolean;
  note?: string | null;
  openedBy: string | null;
  /** Mandatory debtor ID-card photo + recorded PDPA consent. */
  idCard: CreditIdCardUpload;
  idCardConsent: boolean;
}

/**
 * The shop opens a credit line for one of its customers. Only the shop can do
 * this (no self-service request) — see docs/specs/customer-credit-tab.md.
 */
export class OpenCreditAccountUseCase {
  constructor(
    private readonly customers: ICustomerRepository,
    private readonly credit: ICustomerCreditRepository,
    private readonly storage: ISlipStorage,
  ) {}

  async execute(input: OpenCreditAccountInput): Promise<CustomerCreditAccount> {
    requireConsent(input.idCardConsent);
    const ext = validateCreditIdCardImage(
      input.idCard.contentType,
      input.idCard.bytes,
    );

    const customer = await this.customers.findById(input.shopId, input.customerId);
    if (!customer) throw new Error("ไม่พบลูกค้าในร้านนี้");
    if (customer.blockedAt) throw new Error("ลูกค้าถูกระงับสิทธิ์จากร้านอยู่");

    const existing = await this.credit.findAccount(input.shopId, input.customerId);
    if (existing) throw new Error("ลูกค้าคนนี้มีบัญชีเงินเชื่ออยู่แล้ว");

    const { creditLimitSatang, dueDays } = normalizeCreditAccountInput({
      creditLimitSatang: input.creditLimitSatang,
      dueDays: input.dueDays,
    });

    const now = new Date().toISOString();
    const key = creditIdCardKey(
      input.shopId,
      input.customerId,
      nanoid(10),
      ext,
    );
    await this.storage.saveObject({
      key,
      contentType: STORED_TYPE_BY_EXT[ext] ?? input.idCard.contentType,
      bytes: input.idCard.bytes,
    });
    try {
      return await this.credit.createAccount({
        shopId: input.shopId,
        customerId: input.customerId,
        creditLimitSatang,
        dueDays,
        autoIncreaseEnabled: input.autoIncreaseEnabled ?? false,
        note: input.note?.trim() || null,
        openedBy: input.openedBy,
        idCardPhotoKey: key,
        idCardPhotoUploadedAt: now,
        idCardPhotoUploadedBy: input.openedBy,
        idCardConsentAt: now,
        idCardConsentVersion: CREDIT_ID_CARD_CONSENT_VERSION,
      });
    } catch (e) {
      await this.storage.delete(key);
      throw e;
    }
  }
}

export interface UploadCreditIdCardInput {
  shopId: string;
  customerId: string;
  idCard: CreditIdCardUpload;
  idCardConsent: boolean;
  uploadedBy: string | null;
}

/**
 * Upload or replace the debtor's ID-card photo on an existing credit account.
 * Records a fresh PDPA consent timestamp + notice version; the previous blob is
 * deleted only after the DB row points at the new key.
 */
export class UploadCreditIdCardUseCase {
  constructor(
    private readonly credit: ICustomerCreditRepository,
    private readonly storage: ISlipStorage,
  ) {}

  async execute(
    input: UploadCreditIdCardInput,
  ): Promise<{ account: CustomerCreditAccount; replaced: boolean }> {
    requireConsent(input.idCardConsent);
    const ext = validateCreditIdCardImage(
      input.idCard.contentType,
      input.idCard.bytes,
    );
    const account = await this.credit.findAccount(
      input.shopId,
      input.customerId,
    );
    if (!account) throw new Error("ไม่พบบัญชีเงินเชื่อ");

    const now = new Date().toISOString();
    const key = creditIdCardKey(
      input.shopId,
      input.customerId,
      nanoid(10),
      ext,
    );
    await this.storage.saveObject({
      key,
      contentType: STORED_TYPE_BY_EXT[ext] ?? input.idCard.contentType,
      bytes: input.idCard.bytes,
    });
    let updated: CustomerCreditAccount;
    try {
      updated = await this.credit.updateAccount(input.shopId, input.customerId, {
        idCardPhotoKey: key,
        idCardPhotoUploadedAt: now,
        idCardPhotoUploadedBy: input.uploadedBy,
        idCardConsentAt: now,
        idCardConsentVersion: CREDIT_ID_CARD_CONSENT_VERSION,
      });
    } catch (e) {
      await this.storage.delete(key);
      throw e;
    }
    const oldKey = account.idCardPhotoKey;
    if (oldKey && oldKey !== key) {
      await this.storage.delete(oldKey);
    }
    return { account: updated, replaced: !!oldKey };
  }
}

/**
 * Remove the debtor's ID-card photo + consent record (PDPA erasure / withdrawal).
 * Existing outstanding bills stay payable; new credit stops until a photo and
 * fresh consent are recorded again.
 */
export class RemoveCreditIdCardUseCase {
  constructor(
    private readonly credit: ICustomerCreditRepository,
    private readonly storage: ISlipStorage,
  ) {}

  async execute(
    shopId: string,
    customerId: string,
  ): Promise<{ account: CustomerCreditAccount; removed: boolean }> {
    const account = await this.credit.findAccount(shopId, customerId);
    if (!account) throw new Error("ไม่พบบัญชีเงินเชื่อ");
    const updated = await this.credit.updateAccount(shopId, customerId, {
      idCardPhotoKey: null,
      idCardPhotoUploadedAt: null,
      idCardPhotoUploadedBy: null,
      idCardConsentAt: null,
      idCardConsentVersion: null,
    });
    if (account.idCardPhotoKey) {
      await this.storage.delete(account.idCardPhotoKey);
    }
    return { account: updated, removed: !!account.idCardPhotoKey };
  }
}

export interface UpdateCreditAccountInput {
  creditLimitSatang?: number;
  dueDays?: number;
  autoIncreaseEnabled?: boolean;
  note?: string | null;
}

/** Owner edits the cap / due window. Outstanding debt is never touched here. */
export class UpdateCreditAccountUseCase {
  constructor(private readonly credit: ICustomerCreditRepository) {}

  async execute(
    shopId: string,
    customerId: string,
    input: UpdateCreditAccountInput,
  ): Promise<CustomerCreditAccount> {
    const account = await this.credit.findAccount(shopId, customerId);
    if (!account) throw new Error("ไม่พบบัญชีเงินเชื่อ");
    const next = normalizeCreditAccountInput({
      creditLimitSatang: input.creditLimitSatang ?? account.creditLimitSatang,
      dueDays: input.dueDays ?? account.dueDays,
    });
    if (next.creditLimitSatang < account.outstandingSatang) {
      throw new Error("วงเงินใหม่ต้องไม่น้อยกว่ายอดค้างปัจจุบัน");
    }
    return this.credit.updateAccount(shopId, customerId, {
      ...next,
      ...(input.autoIncreaseEnabled !== undefined
        ? { autoIncreaseEnabled: input.autoIncreaseEnabled }
        : {}),
      ...(input.note !== undefined ? { note: input.note?.trim() || null } : {}),
    });
  }
}

/** Suspend (stop new tabs) or resume an account. Overdue bills stay payable. */
export class SetCreditAccountStatusUseCase {
  constructor(private readonly credit: ICustomerCreditRepository) {}

  async suspend(
    shopId: string,
    customerId: string,
    reason: string | null,
  ): Promise<CustomerCreditAccount> {
    const account = await this.credit.findAccount(shopId, customerId);
    if (!account) throw new Error("ไม่พบบัญชีเงินเชื่อ");
    return this.credit.updateAccount(shopId, customerId, {
      status: "suspended",
      suspendedAt: new Date().toISOString(),
      suspendedReason: reason?.trim() || null,
    });
  }

  async resume(
    shopId: string,
    customerId: string,
  ): Promise<CustomerCreditAccount> {
    const account = await this.credit.findAccount(shopId, customerId);
    if (!account) throw new Error("ไม่พบบัญชีเงินเชื่อ");
    if (account.status === "closed") throw new Error("บัญชีนี้ปิดแล้ว");
    return this.credit.updateAccount(shopId, customerId, {
      status: "active",
      suspendedAt: null,
      suspendedReason: null,
    });
  }
}

/**
 * What the checkout screens need to decide whether to offer "ลงบัญชี":
 * the account (if any) plus the earliest due date among open bills.
 */
export async function loadTabAvailability(
  credit: ICustomerCreditRepository,
  shopId: string,
  customerId: string,
  now: Date = new Date(),
): Promise<{
  account: CustomerCreditAccount | null;
  hasOverdueBill: boolean;
  availableSatang: number;
  nextDueAt: string | null;
}> {
  const [account, bills] = await Promise.all([
    credit.findAccount(shopId, customerId),
    credit.listOpenBills(shopId, customerId, now),
  ]);
  const open = bills.filter((b) => b.outstandingSatang > 0);
  const hasOverdueBill = open.some((b) => b.overdue);
  const available = account
    ? Math.max(0, account.creditLimitSatang - account.outstandingSatang)
    : 0;
  return {
    account,
    hasOverdueBill,
    availableSatang: available,
    nextDueAt: open[0]?.dueAt ?? (account ? tabDueAt(now, account.dueDays) : null),
  };
}
