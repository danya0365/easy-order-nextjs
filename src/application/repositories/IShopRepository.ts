import type { MemberPolicy } from "@/src/domain/services/member-policy";
import type { CustomerLinkMode, Shop, ShopStatus } from "@/src/domain/entities";

export interface CreateShopInput {
  name: string;
  slug: string;
  categoryId?: string | null;
  logoUrl?: string | null;
  promptpayTarget?: string | null;
}

export interface UpdateShopSettingsInput {
  name?: string;
  categoryId?: string | null;
  logoUrl?: string | null;
  promptpayTarget?: string | null;
  /** Bcrypt hash of the kiosk PIN; pass null to clear it. */
  kioskPinHash?: string | null;
  /** Online-order settings (toggles + delivery charge/notes/minimum). */
  onlineOrderingEnabled?: boolean;
  pickupEnabled?: boolean;
  deliveryEnabled?: boolean;
  deliveryFeeSatang?: number;
  deliveryNotes?: string | null;
  minOrderSatang?: number | null;
  loyaltyEnabled?: boolean;
  stampCardEnabled?: boolean;
  spendPointsEnabled?: boolean;
  /** Promotions module (mirrors loyalty gates). */
  promotionsEnabled?: boolean;
  /** Document printing service shop toggle (effective = admin allowed && this). */
  printEnabled?: boolean;
  /** Retail (drinks/snacks) module shop toggle. */
  retailEnabled?: boolean;
  /** Rental (PS5 / hourly equipment) module shop toggle. */
  rentalEnabled?: boolean;
  /** Lucky draw rewards module shop toggle (effective = admin allowed && this). */
  luckyDrawEnabled?: boolean;
  /** Public booking workflow: require shop approval. */
  rentalBookingRequireApproval?: boolean;
  /** Public booking deposit in satang (0 = none). */
  rentalBookingDepositSatang?: number;
  /** Shop toggle for OTP verification on static member registration. Default false. */
  memberOtpEnabled?: boolean;
  /** Pause new static-QR member signups. */
  memberSignupPaused?: boolean;
  customerLinkMode?: CustomerLinkMode;
  /** Full per-shop membership policy (validated by the use case). */
  memberPolicy?: MemberPolicy;
}

export interface IShopRepository {
  create(input: CreateShopInput): Promise<Shop>;
  findById(id: string): Promise<Shop | null>;
  findBySlug(slug: string): Promise<Shop | null>;
  list(): Promise<Shop[]>;
  updateSettings(id: string, input: UpdateShopSettingsInput): Promise<Shop>;
  setStatus(id: string, status: ShopStatus): Promise<Shop>;
  /** Toggle self-service mode (customers self-pay + self-complete on the kiosk). */
  setSelfService(id: string, on: boolean): Promise<Shop>;
  /** Platform admin allow/deny menu options/add-ons for a shop. */
  setMenuOptionsAllowedByAdmin(id: string, on: boolean): Promise<Shop>;
  /** Platform admin allow/deny the loyalty module for a shop. */
  setLoyaltyAllowedByAdmin(id: string, on: boolean): Promise<Shop>;
  /** Platform admin allow/deny the promotions module for a shop. */
  setPromotionsAllowedByAdmin(id: string, on: boolean): Promise<Shop>;
  /** Platform admin allow/deny the document printing service for a shop. */
  setPrintAllowedByAdmin(id: string, on: boolean): Promise<Shop>;
  /** Platform admin allow/deny the retail (drinks/snacks) module for a shop. */
  setRetailAllowedByAdmin(id: string, on: boolean): Promise<Shop>;
  /** Platform admin allow/deny the rental (PS5 / hourly) module for a shop. */
  setRentalAllowedByAdmin(id: string, on: boolean): Promise<Shop>;
  /** Platform admin allow/deny the lucky draw rewards module for a shop. */
  setLuckyDrawAllowedByAdmin(id: string, on: boolean): Promise<Shop>;
  /** Returns the stored kiosk PIN hash (or null) — infra-only, for verification. */
  getKioskPinHash(id: string): Promise<string | null>;
  /** Static-QR join secret (lazily generated if missing). Infra-only, never public. */
  getStaticJoinToken(id: string): Promise<string | null>;
  /** Replace the static-QR join secret; old printed QR stops working. */
  rotateStaticJoinToken(
    id: string,
    newToken: string,
    nowIso: string,
  ): Promise<void>;
}
