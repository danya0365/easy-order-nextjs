import { notFound } from "next/navigation";

import { requireRentalManageAccess } from "@/src/infrastructure/auth/session";
import { container } from "@/src/infrastructure/di/container";
import { isRentalEffective } from "@/src/domain/services/rental-gates";
import { ListRentalBoardUseCase } from "@/src/application/use-cases/rental/ListRentalBoardUseCase";
import { RentalAttendantBoard } from "@/src/presentation/components/rental/RentalAttendantBoard";

export const dynamic = "force-dynamic";

export default async function RentalAttendantPage() {
  const { shopId } = await requireRentalManageAccess();
  const shop = await container.shopRepository.findById(shopId);
  if (!shop || !isRentalEffective(shop)) notFound();

  const board = await new ListRentalBoardUseCase(
    container.shopRepository,
    container.rentalRepository,
  ).execute(shopId);

  return (
    <RentalAttendantBoard
      board={{
        resources: board.resources,
        activeSessions: board.activeSessions,
        unsettledSessions: board.unsettledSessions,
        todayBookings: board.todayBookings,
      }}
      hasPromptpay={!!shop.promptpayTarget}
    />
  );
}
