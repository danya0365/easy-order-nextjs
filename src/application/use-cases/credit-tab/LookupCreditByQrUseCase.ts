import type {
  CreditBill,
  Customer,
  CustomerCreditAccount,
} from "@/src/domain/entities";
import type { ICustomerRepository } from "@/src/application/repositories/ICustomerRepository";
import type { ICustomerCreditRepository } from "@/src/application/repositories/ICustomerCreditRepository";
import { extractCustomerCode } from "@/src/domain/services/customer-claim";

export interface CreditQrLookup {
  customer: Customer;
  account: CustomerCreditAccount | null;
  bills: CreditBill[];
}

/**
 * Resolve a customer-card QR (claim URL, legacy `?c=` URL or bare opaque code)
 * to a shop-scoped customer plus their credit account and open tab bills.
 * Returns null when the code is malformed, erased, or belongs to another shop.
 */
export class LookupCreditByQrUseCase {
  constructor(
    private readonly customers: ICustomerRepository,
    private readonly credit: ICustomerCreditRepository,
  ) {}

  async execute(
    shopId: string,
    scanned: string,
    now: Date = new Date(),
  ): Promise<CreditQrLookup | null> {
    if (typeof scanned !== "string") return null;
    const code = extractCustomerCode(scanned);
    if (!code || code.length > 64 || code.startsWith("erased:")) return null;
    const customer = await this.customers.findByPublicCode(shopId, code);
    if (!customer || customer.publicCode.startsWith("erased:")) return null;
    const [account, bills] = await Promise.all([
      this.credit.findAccount(shopId, customer.id),
      this.credit.listOpenBills(shopId, customer.id, now),
    ]);
    return { customer, account, bills };
  }
}
