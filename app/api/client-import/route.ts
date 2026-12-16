import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/shared/db/prisma";
import { isPlatformId } from "@/shared/agencyPlatforms";
import { verifySessionToken } from "@/shared/auth/session";
import { createClientImportToken } from "@/features/scripts/server/clientImportToken";

// GET /api/client-import?clientId=&platform= — owner only: the client's import link token.
export async function GET(req: NextRequest) {
  const cookie = req.cookies.get("cf_session")?.value;
  const session = cookie ? await verifySessionToken(cookie) : null;
  if (session?.type !== "owner") return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const clientId = parseInt(req.nextUrl.searchParams.get("clientId") || "");
  const platform = req.nextUrl.searchParams.get("platform") || "instagram";
  if (!clientId || !isPlatformId(platform)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const client = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

  return NextResponse.json({ token: createClientImportToken(clientId, platform) });
}
