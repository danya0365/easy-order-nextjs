import { NextResponse } from "next/server";

import { container } from "@/src/infrastructure/di/container";
import { getAllMemberTokens } from "@/src/infrastructure/auth/member";
import { getKioskShopId } from "@/src/infrastructure/auth/kiosk";
import { isPrintEffective } from "@/src/domain/services/print-gates";
import {
  PRINT_KEY_PREFIX,
  PRINT_MAX_FILE_BYTES,
  isAllowedPrintContentType,
} from "@/src/application/services/print-media";

/**
 * Fallback upload endpoint for storage backends without presigned PUT (local
 * disk / Workers R2 binding). Gated by the customer's bound member cookie for
 * the shop named in the key: print/<shopId>/<customerId>/<batch>/<name>.
 */
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ key: string[] }> },
) {
  const { key: parts } = await params;
  const key = parts.join("/");
  if (
    !key.startsWith(PRINT_KEY_PREFIX) ||
    key.includes("..") ||
    !/^[A-Za-z0-9/_.-]+$/.test(key)
  ) {
    return new NextResponse("bad key", { status: 400 });
  }

  const segments = key.split("/");
  // print / shopId / customerId / batch / file
  if (segments.length !== 5 || segments.some((s) => !s)) {
    return new NextResponse("bad key", { status: 400 });
  }
  const [, shopId, customerId] = segments;

  const shop = await container.shopRepository.findById(shopId);
  if (!shop || !isPrintEffective(shop)) {
    return new NextResponse("not found", { status: 404 });
  }

  // Authorize: the caller must hold a member device token for this customer,
  // or (for the reserved kiosk owner segment) be this shop's active kiosk device.
  let authorized = false;
  if (customerId === "kiosk") {
    authorized = (await getKioskShopId()) === shopId;
  } else {
    const tokens = await getAllMemberTokens();
    for (const { token } of tokens) {
      const device = await container.customerDeviceRepository.findByToken(token);
      if (
        device &&
        device.customer.id === customerId &&
        device.customer.shopId === shopId &&
        !device.customer.blockedAt
      ) {
        authorized = true;
        break;
      }
    }
  }
  if (!authorized) return new NextResponse("forbidden", { status: 403 });

  const contentType = (request.headers.get("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!isAllowedPrintContentType(contentType)) {
    return new NextResponse("unsupported file type", { status: 415 });
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > PRINT_MAX_FILE_BYTES) {
    return new NextResponse("file too large", { status: 413 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > PRINT_MAX_FILE_BYTES) {
    return new NextResponse("file size invalid", { status: 413 });
  }

  await container.slipStorage.saveObject({
    key,
    contentType,
    bytes,
  });
  return NextResponse.json({ ok: true, size: bytes.byteLength });
}
