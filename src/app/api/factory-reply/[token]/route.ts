import { NextRequest, NextResponse } from "next/server";
import { AppError, getClientIp, handleApiError } from "@/lib/http";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  getFactoryReplyTokenInfo,
  publicFactoryReplySchema,
  submitFactoryReplyByToken,
} from "@/features/inbound/service";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const info = await getFactoryReplyTokenInfo(token);
    return NextResponse.json(info);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const ip = getClientIp(req);
    const rl = checkRateLimit(`factory-reply:${ip}`, 15, 60_000);
    if (!rl.allowed) {
      throw new AppError("Muitas tentativas. Aguarde um minuto e tente novamente.", 429);
    }

    const { token } = await context.params;
    const contentType = req.headers.get("content-type") || "";

    let rawFields: Record<string, unknown>;
    let uploadedFile: { filename: string; contentType: string; buffer: Buffer } | null = null;

    if (contentType.includes("multipart/form-data")) {
      const fd = await req.formData();
      rawFields = {
        senderName: fd.get("senderName"),
        senderEmail: fd.get("senderEmail") || "",
        disposition: fd.get("disposition"),
        message: fd.get("message"),
      };
      const fileEntry = fd.get("file");
      if (fileEntry && fileEntry instanceof File && fileEntry.size > 0) {
        uploadedFile = {
          filename: fileEntry.name,
          contentType: fileEntry.type || "application/octet-stream",
          buffer: Buffer.from(await fileEntry.arrayBuffer()),
        };
      }
    } else {
      rawFields = (await req.json()) as Record<string, unknown>;
    }

    const input = publicFactoryReplySchema.parse(rawFields);
    const result = await submitFactoryReplyByToken(token, input, uploadedFile, ip);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
