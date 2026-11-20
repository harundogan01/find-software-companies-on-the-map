import { NextResponse, type NextRequest } from "next/server";
import { isAuthed, isMisconfigured, passwordRequired } from "@/lib/auth";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  return NextResponse.json({
    authed: isAuthed(req),
    needPassword: passwordRequired(),
    misconfigured: isMisconfigured(),
  });
}
