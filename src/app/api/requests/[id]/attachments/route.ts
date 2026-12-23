import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { addRequestAttachment } from "@/features/requests/service";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    if (!user) throw new AppError("Não autenticado", 401);

    const { id } = await context.params;
    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      throw new AppError("Nenhum arquivo enviado", 400);
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const attachment = await addRequestAttachment(
      user,
      id,
      {
        name: file.name,
        type: file.type || "application/octet-stream",
        size: file.size,
        buffer,
      },
      getClientIp(req)
    );

    return NextResponse.json(attachment, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
