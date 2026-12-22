import type { RentalBooking } from "@/src/domain/entities";
import type { IShopRepository } from "@/src/application/repositories/IShopRepository";
import type { IRentalRepository } from "@/src/application/repositories/IRentalRepository";
import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import {
  RENTAL_DEPOSIT_PAYMENT_WINDOW_MINUTES,
  validateBookingWindow,
} from "@/src/domain/services/rental-booking";
import { RentalServiceError } from "./rental-errors";

export interface CreateRentalBookingInput {
  shopId: string;
  resourceId: string;
  customerId?: string | null;
  customerName: string;
  customerPhone: string;
  startsAt: string;
  durationMinutes: number;
  note?: string | null;
  createdBy?: string | null;
  /** When true (and no customerId given), find/create the shop customer by phone. */
  linkCustomer?: boolean;
  /** Apply the shop's public booking policy (approval + deposit snapshot). */
  applyShopBookingPolicy?: boolean;
  /** Explicit workflow overrides (used by tests / callers without shop policy). */
  approvalRequired?: boolean;
  depositSatang?: number;
  /** Server clock (tests may pin it). */
  now?: Date;
}

/** Create an advance booking for an active rental resource. */
export class CreateRentalBookingUseCase {
  constructor(
    private readonly shops: IShopRepository,
    private readonly rental: IRentalRepository,
    private readonly customers?: ICustomerRepository,
  ) {}

  async execute(input: CreateRentalBookingInput): Promise<RentalBooking> {
    const shop = await this.shops.findById(input.shopId);
    if (!shop) throw new RentalServiceError("not_found");
    if (!isRentalEffective(shop)) throw new RentalServiceError("rental_disabled");

    const resource = await this.rental.findResourceById(
      input.shopId,
      input.resourceId,
    );
    if (!resource) throw new RentalServiceError("not_found");
    if (!resource.isActive) throw new RentalServiceError("resource_inactive");

    const now = input.now ?? new Date();
    let window;
    try {
      window = validateBookingWindow({
        startsAt: input.startsAt,
        durationMinutes: input.durationMinutes,
        now,
      });
    } catch (e) {
      throw new RentalServiceError(
        "invalid_input",
        e instanceof Error ? e.message : undefined,
      );
    }

    const customerName = input.customerName.trim();
    if (customerName.length < 1 || customerName.length > 80) {
      throw new RentalServiceError("invalid_input", "ชื่อลูกค้าต้องยาว 1–80 ตัวอักษร");
    }
    const customerPhone = input.customerPhone.trim();
    if (customerPhone.length < 1 || customerPhone.length > 30) {
      throw new RentalServiceError("invalid_input", "เบอร์โทรไม่ถูกต้อง");
    }
    const note = input.note?.trim() || null;
    if (note && note.length > 300) {
      throw new RentalServiceError("invalid_input", "บันทึกยาวเกินไป");
    }

    let approvalRequired = input.approvalRequired ?? false;
    let depositSatang = Math.trunc(input.depositSatang ?? 0);
    if (input.applyShopBookingPolicy) {
      approvalRequired = shop.rentalBookingRequireApproval;
      depositSatang = shop.rentalBookingDepositSatang;
    }
    if (!Number.isFinite(depositSatang) || depositSatang < 0) {
      throw new RentalServiceError("invalid_input", "จำนวนมัดจำไม่ถูกต้อง");
    }
    depositSatang = Math.max(0, depositSatang);
    if (depositSatang > 0 && input.applyShopBookingPolicy && !shop.promptpayTarget) {
      throw new RentalServiceError("promptpay_unavailable");
    }
    const needsDeposit = depositSatang > 0;
    const pending = approvalRequired || needsDeposit;
    const paymentDueAt = needsDeposit
      ? new Date(
          now.getTime() + RENTAL_DEPOSIT_PAYMENT_WINDOW_MINUTES * 60_000,
        ).toISOString()
      : null;

    let customerId = input.customerId?.trim() || null;
    if (customerId && this.customers) {
      const customer = await this.customers.findById(input.shopId, customerId);
      if (!customer) throw new RentalServiceError("not_found");
    } else if (!customerId && input.linkCustomer && this.customers) {
      const customer = await this.customers.findOrCreate(
        input.shopId,
        customerPhone,
        customerName,
      );
      customerId = customer.id;
    }

    try {
      return await this.rental.createBooking({
        shopId: input.shopId,
        resourceId: resource.id,
        customerId,
        customerName,
        customerPhone,
        startsAt: window.startsAt,
        endsAt: window.endsAt,
        durationMinutes: window.durationMinutes,
        note,
        createdBy: input.createdBy ?? null,
        status: pending ? "pending" : "booked",
        approvalRequired,
        depositSatang,
        depositStatus: needsDeposit ? "unpaid" : "none",
        paymentDueAt,
        now,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (message.includes("ถูกจอง")) {
        throw new RentalServiceError("slot_taken", message);
      }
      if (message.includes("กำลังถูกใช้งาน")) {
        throw new RentalServiceError("slot_unavailable", message);
      }
      if (message.includes("ปิดให้บริการ")) {
        throw new RentalServiceError("resource_inactive", message);
      }
      if (message.includes("ไม่พบเครื่อง")) {
        throw new RentalServiceError("not_found", message);
      }
      throw e;
    }
  }
}
