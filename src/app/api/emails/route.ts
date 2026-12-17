import { requireIdentity } from "../../../../cursor/identity";
import { listEmailsForCustomer } from "@/lib/databricks";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;

  const { searchParams } = new URL(request.url);
  const customerId = searchParams.get("customerId")?.trim();
  if (!customerId) {
    return Response.json(
      { error: "customerId is required" },
      { status: 400, headers: { "cache-control": "private, no-store" } },
    );
  }

  const result = await listEmailsForCustomer(customerId);
  return Response.json(result, {
    headers: { "cache-control": "private, no-store" },
  });
}
