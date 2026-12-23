import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { createRequestSchema, listRequestsQuerySchema } from "@/features/requests/schemas";
import { createRequest, listRequests } from "@/features/requests/service";

export async function GET(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const sp = req.nextUrl.searchParams;
    const raw: Record<string, string> = {};
    sp.forEach((value, key) => {
      if (value !== "") raw[key] = value;
    });

    const query = listRequestsQuerySchema.parse(raw);
    const result = await listRequests(user, query);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const body = await req.json();
    const input = createRequestSchema.parse(body);
    const created = await createRequest(user, input, getClientIp(req));
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
