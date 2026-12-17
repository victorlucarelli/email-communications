import { requireIdentity } from "../../../../cursor/identity";
import { searchCustomers } from "@/lib/databricks";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? "";

  const result = await searchCustomers(q);
  return Response.json(
    {
      ...result,
      viewer: identity.kind === "person" ? identity.name : identity.name,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
