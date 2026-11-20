import { NextResponse, type NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { usageStats } from "@/lib/usage";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const denied = requireAuth(req);
  if (denied) return denied;
  return NextResponse.json(await usageStats());
}
