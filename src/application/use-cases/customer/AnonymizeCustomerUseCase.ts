import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import type { ICustomerDeviceRepository } from "@/src/application/repositories/ICustomerDeviceRepository";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import type { ISlipStorage } from "@/src/application/services/ISlipStorage";

/**
 * PDPA erasure (by anonymization): strip a customer's personal data (phone,
 * name, public QR code) and drop their device bindings, while KEEPING the order
 * rows (which only reference the now-anonymous customer) so the shop's order
 * history/aggregates stay consistent. Irreversible. Scoped by `shopId` — a shop
 * can only erase its own customers.
 */
export class AnonymizeCustomerUseCase {
  constructor(
    private readonly customers: ICustomerRepository,
    private readonly devices: ICustomerDeviceRepository,
    private readonly credit?: ICustomerCreditRepository,
    private readonly storage?: ISlipStorage,
  ) {}

  async execute(shopId: string, customerId: string): Promise<void> {
    const customer = await this.customers.findById(shopId, customerId);
    if (!customer) throw new Error("ไม่พบลูกค้าในร้านนี้");

    // PDPA erasure includes the private debtor ID-card photo + consent record.
    if (this.credit) {
      const account = await this.credit.findAccount(shopId, customerId);
      if (account) {
        await this.credit.updateAccount(shopId, customerId, {
          idCardPhotoKey: null,
          idCardPhotoUploadedAt: null,
          idCardPhotoUploadedBy: null,
          idCardConsentAt: null,
          idCardConsentVersion: null,
        });
        if (account.idCardPhotoKey) {
          await this.storage?.delete(account.idCardPhotoKey);
        }
      }
    }

    await this.customers.anonymize(customerId);
    await this.devices.deleteByCustomer(customerId);
  }
}
