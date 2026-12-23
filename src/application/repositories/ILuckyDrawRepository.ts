import type {
  LuckyDrawBudgetConfig,
  LuckyDrawCampaign,
  LuckyDrawCampaignStatus,
  LuckyDrawCampaignSummary,
  LuckyDrawDraw,
  LuckyDrawDrawCandidate,
  LuckyDrawDrawStatus,
  LuckyDrawEligibilityConfig,
  LuckyDrawModule,
  LuckyDrawPrize,
  LuckyDrawRngMetadata,
  LuckyDrawBudgetSnapshot,
  LuckyDrawProfitSnapshot,
  LuckyDrawScheduleConfig,
  LuckyDrawScheduleType,
  LuckyDrawTrigger,
  LuckyDrawWinner,
  LuckyDrawWinnerStatus,
  LuckyDrawWinnerView,
} from "@/src/domain/entities";

export interface LuckyDrawPrizeInput {
  rank?: number;
  name: string;
  description?: string | null;
  quantity: number;
  valueSatang: number;
  sortOrder?: number;
}

export interface CreateLuckyDrawCampaignInput {
  shopId: string;
  title: string;
  description?: string | null;
  scheduleType: LuckyDrawScheduleType;
  scheduleConfig: LuckyDrawScheduleConfig;
  startsAt: string;
  endsAt: string;
  eligibilityConfig: LuckyDrawEligibilityConfig;
  budgetConfig: LuckyDrawBudgetConfig;
  claimDeadlineDays: number;
  announcePublicly: boolean;
  createdBy?: string | null;
}

export interface UpdateLuckyDrawCampaignInput {
  title?: string;
  description?: string | null;
  scheduleType?: LuckyDrawScheduleType;
  scheduleConfig?: LuckyDrawScheduleConfig;
  startsAt?: string;
  endsAt?: string;
  eligibilityConfig?: LuckyDrawEligibilityConfig;
  budgetConfig?: LuckyDrawBudgetConfig;
  claimDeadlineDays?: number;
  announcePublicly?: boolean;
  rulesLockedAt?: string | null;
}

export interface PersistLuckyDrawCandidateInput {
  customerId: string | null;
  orderId: string;
  lineKind: LuckyDrawModule;
  spendSatang: number;
  ticketCount: number;
}

export interface PersistLuckyDrawWinnerInput {
  prizeId: string;
  customerId: string | null;
  customerNameSnapshot: string | null;
  customerPhoneSnapshot: string | null;
  ticketCount: number;
  claimCode: string;
  claimDeadlineAt: string | null;
}

export interface PersistLuckyDrawInput {
  shopId: string;
  campaignId: string;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  scheduledFor: string | null;
  status: LuckyDrawDrawStatus;
  trigger: LuckyDrawTrigger;
  drawnAt: string | null;
  drawnBy: string | null;
  candidateCount: number;
  eligibleOrderCount: number;
  anonymousEligibleOrders: number;
  totalTickets: number;
  budgetSnapshot: LuckyDrawBudgetSnapshot | null;
  profitSnapshot: LuckyDrawProfitSnapshot | null;
  rngMetadata: LuckyDrawRngMetadata | null;
  candidates: PersistLuckyDrawCandidateInput[];
  winners: PersistLuckyDrawWinnerInput[];
}

export interface UpdateLuckyDrawWinnerInput {
  status?: LuckyDrawWinnerStatus;
  notifiedAt?: string | null;
  notifiedBy?: string | null;
  claimedAt?: string | null;
  claimedBy?: string | null;
  claimNote?: string | null;
}

export interface ILuckyDrawRepository {
  // --- Campaigns ---
  createCampaign(input: CreateLuckyDrawCampaignInput): Promise<LuckyDrawCampaign>;
  findCampaignById(shopId: string, id: string): Promise<LuckyDrawCampaign | null>;
  listCampaignsByShop(shopId: string): Promise<LuckyDrawCampaign[]>;
  listActiveCampaignsByShop(shopId: string): Promise<LuckyDrawCampaign[]>;
  listActiveMonthlyCampaigns(): Promise<LuckyDrawCampaign[]>;
  updateCampaign(
    shopId: string,
    id: string,
    input: UpdateLuckyDrawCampaignInput,
  ): Promise<LuckyDrawCampaign | null>;
  setCampaignStatus(
    shopId: string,
    id: string,
    status: LuckyDrawCampaignStatus,
    opts?: { rulesLockedAt?: string | null },
  ): Promise<LuckyDrawCampaign | null>;
  listCampaignSummaries(shopId: string): Promise<LuckyDrawCampaignSummary[]>;

  // --- Prizes ---
  listPrizes(shopId: string, campaignId: string): Promise<LuckyDrawPrize[]>;
  replacePrizes(
    shopId: string,
    campaignId: string,
    prizes: LuckyDrawPrizeInput[],
  ): Promise<LuckyDrawPrize[]>;

  // --- Draws ---
  findDrawByPeriod(
    shopId: string,
    campaignId: string,
    periodKey: string,
  ): Promise<LuckyDrawDraw | null>;
  listDrawsByCampaign(shopId: string, campaignId: string): Promise<LuckyDrawDraw[]>;
  findDrawById(shopId: string, id: string): Promise<LuckyDrawDraw | null>;
  /** Insert draw + candidates + winners atomically. Returns null if period already exists. */
  persistDraw(
    input: PersistLuckyDrawInput,
  ): Promise<{ draw: LuckyDrawDraw; winners: LuckyDrawWinner[] } | null>;
  listCandidates(
    shopId: string,
    drawId: string,
  ): Promise<LuckyDrawDrawCandidate[]>;
  voidDraw(
    shopId: string,
    drawId: string,
    input: { voidedAt: string; voidedBy: string | null; voidReason: string },
  ): Promise<LuckyDrawDraw | null>;

  // --- Winners ---
  listWinnerViewsByDraw(
    shopId: string,
    drawId: string,
  ): Promise<LuckyDrawWinnerView[]>;
  listWinnerViewsByCampaign(
    shopId: string,
    campaignId: string,
  ): Promise<LuckyDrawWinnerView[]>;
  findWinnerById(shopId: string, id: string): Promise<LuckyDrawWinner | null>;
  findWinnerViewByClaimCode(
    shopId: string,
    claimCode: string,
  ): Promise<LuckyDrawWinnerView | null>;
  updateWinner(
    shopId: string,
    id: string,
    input: UpdateLuckyDrawWinnerInput,
  ): Promise<LuckyDrawWinner | null>;
  listWinnerViewsForCustomer(
    shopId: string,
    opts: { customerId: string; phone: string },
  ): Promise<LuckyDrawWinnerView[]>;
  listPublicWinnerViews(
    shopId: string,
    limit?: number,
  ): Promise<LuckyDrawWinnerView[]>;
  /** Mark pending/notified winners whose claim deadline passed as forfeited. */
  forfeitExpiredWinners(nowIso: string): Promise<number>;
}
