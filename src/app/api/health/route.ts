import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const started = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: "ok",
      service: "central-tbme",
      timestamp: new Date().toISOString(),
      dbLatencyMs: Date.now() - started,
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        service: "central-tbme",
        timestamp: new Date().toISOString(),
        error: err instanceof Error ? err.message : "DB unavailable",
      },
      { status: 503 }
    );
  }
}
