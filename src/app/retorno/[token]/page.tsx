import { AppError } from "@/lib/http";
import { getFactoryReplyTokenInfo } from "@/features/inbound/service";
import { PublicFactoryReplyForm } from "@/features/inbound/components/public-factory-reply-form";

export default async function PublicFactoryReplyPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  try {
    const info = await getFactoryReplyTokenInfo(token);
    return (
      <PublicFactoryReplyForm
        token={token}
        factoryEmail={info.factoryEmail}
        isTerminal={info.isTerminal}
        request={info.request}
      />
    );
  } catch (err) {
    const message =
      err instanceof AppError
        ? err.message
        : "Link de resposta inválido ou expirado. Responda diretamente ao e-mail da TBME.";
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-lg border bg-white p-6 text-center space-y-2 shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">Link indisponível</h1>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>
      </div>
    );
  }
}
