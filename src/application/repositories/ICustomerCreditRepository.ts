import type {
  CreditAgingSummary,
  CreditBill,
  CreditDebtor,
  CreditLedgerEntry,
  CreditLedgerKind,
  CreditAccountStatus,
  CustomerCreditAccount,
  TabPayment,
  TabPaymentMethod,
} from "@/src/domain/entities";

export interface CreateCreditAccountInput {
  shopId: string;
  customerId: string;
  creditLimitSatang: number;
  dueDays: number;
  autoIncreaseEnabled?: boolean;
  note?: string | null;
  openedBy: string | null;
  /** Private debtor ID-card photo (mandatory for every new credit account). */
  idCardPhotoKey: string;
  idCardPhotoUploadedAt: string;
  idCardPhotoUploadedBy: string | null;
  idCardConsentAt: string;
  idCardConsentVersion: string;
}

export interface UpdateCreditAccountInput {
  creditLimitSatang?: number;
  dueDays?: number;
  autoIncreaseEnabled?: boolean;
  onTimeStreak?: number;
  note?: string | null;
  status?: CreditAccountStatus;
  suspendedAt?: string | null;
  suspendedReason?: string | null;
  idCardPhotoKey?: string | null;
  idCardPhotoUploadedAt?: string | null;
  idCardPhotoUploadedBy?: string | null;
  idCardConsentAt?: string | null;
  idCardConsentVersion?: string | null;
}

export interface AppendCreditEntryInput {
  shopId: string;
  customerId: string;
  kind: CreditLedgerKind;
  /** Signed: charge positive, payment/writeoff negative. */
  amountSatang: number;
  orderId?: string | null;
  paymentId?: string | null;
  /** Unique per logical event; a duplicate is a no-op (retry-safe). */
  idempotencyKey: string;
  note?: string | null;
  actorUserId?: string | null;
}

export interface CreateTabPaymentInput {
  shopId: string;
  customerId: string;
  amountSatang: number;
  method: TabPaymentMethod;
  note?: string | null;
  receiptNo?: string | null;
  performedBy: string;
}

/** A customer with overdue bills, as needed by the daily cron. */
export interface OverdueCreditAccount {
  shopId: string;
  customerId: string;
  accountId: string;
  billCount: number;
  oldestDueAt: string;
}

export interface ICustomerCreditRepository {
  findAccount(shopId: string, customerId: string): Promise<CustomerCreditAccount | null>;
  listAccounts(shopId: string): Promise<CustomerCreditAccount[]>;
  /** Throws when the (shop, customer) account already exists. */
  createAccount(input: CreateCreditAccountInput): Promise<CustomerCreditAccount>;
  updateAccount(
    shopId: string,
    customerId: string,
    patch: UpdateCreditAccountInput,
  ): Promise<CustomerCreditAccount>;
  /** Every stored debtor ID-card photo key (used by orphaned-file cleanup). */
  allIdCardPhotoKeys(): Promise<string[]>;

  /**
   * Append one immutable ledger row and move `outstanding_satang` in the same
   * batch. A duplicate `idempotencyKey` is skipped (`applied: false`).
   */
  appendEntry(
    input: AppendCreditEntryInput,
  ): Promise<{ applied: boolean; entry: CreditLedgerEntry | null }>;
  findEntryByKey(key: string): Promise<CreditLedgerEntry | null>;
  /** Ledger rows created by one payment (used when voiding it). */
  listEntriesByPayment(
    shopId: string,
    paymentId: string,
  ): Promise<CreditLedgerEntry[]>;
  listLedger(
    shopId: string,
    customerId: string,
    limit?: number,
  ): Promise<CreditLedgerEntry[]>;

  /** Unpaid (and not cancelled) tab bills, oldest first, with what is still owed. */
  listOpenBills(shopId: string, customerId: string, now?: Date): Promise<CreditBill[]>;
  /** Debtor list for `/shop/tabs` (accounts with any activity, newest liability first). */
  listDebtors(shopId: string, now?: Date): Promise<CreditDebtor[]>;
  /** Accounts holding at least one overdue bill — the cron's input. */
  listOverdueAccounts(now?: Date): Promise<OverdueCreditAccount[]>;
  /** Shop-wide outstanding + overdue totals split into aging buckets. */
  agingSummary(shopId: string, now?: Date): Promise<CreditAgingSummary>;

  createPayment(input: CreateTabPaymentInput): Promise<TabPayment>;
  findPayment(shopId: string, id: string): Promise<TabPayment | null>;
  listPayments(shopId: string, customerId: string, limit?: number): Promise<TabPayment[]>;
  voidPayment(
    shopId: string,
    id: string,
    voidedBy: string,
    reason: string | null,
  ): Promise<TabPayment | null>;
}
