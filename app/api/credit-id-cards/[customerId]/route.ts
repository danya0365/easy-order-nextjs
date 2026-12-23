import { container } from "@/src/infrastructure/di/container";
import { getSession, getImpersonation } from "@/src/infrastructure/auth/session";

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Private debtor ID-card image. PDPA-restricted: only the owning shop_owner or
 * a platform_admin currently impersonating that shop may read it. Branch staff,
 * members, kiosks and the public get 401/403 — never a public URL.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ customerId: string }> },
) {
  const user = await getSession();
  if (!user) return new Response("Unauthorized", { status: 401 });

  let shopId: string | null = null;
  if (user.role === "shop_owner") {
    shopId = user.shopId ?? null;
  } else if (user.role === "platform_admin") {
    const imp = await getImpersonation();
    shopId = imp?.shopId ?? null;
  }
  if (!shopId) return new Response("Forbidden", { status: 403 });

  const { customerId } = await params;
  if (!ID_RE.test(customerId)) return new Response("Not found", { status: 404 });

  const account = await container.customerCreditRepository.findAccount(
    shopId,
    customerId,
  );
  const key = account?.idCardPhotoKey;
  if (!key || !key.startsWith(`credit-ids/${shopId}/`)) {
    return new Response("Not found", { status: 404 });
  }

  const file = await container.slipStorage.read(key);
  if (!file) return new Response("Not found", { status: 404 });

  return new Response(Buffer.from(file.bytes), {
    headers: {
      "Content-Type": file.contentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
