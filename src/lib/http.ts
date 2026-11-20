import { NextResponse } from "next/server";

export function jsonError(detail: string, status: number): NextResponse {
  return NextResponse.json({ detail }, { status });
}

/** Dinamik yol parametresinden şirket kimliğini okur. */
export async function readId(params: Promise<{ id: string }>): Promise<number | null> {
  const { id } = await params;
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? n : null;
}
