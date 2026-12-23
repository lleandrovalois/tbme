"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, ExternalLink } from "lucide-react";
import { cn, formatDateTimeBR } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  readAt: string | null;
  createdAt: string;
  request: { id: string; protocol: string; title: string } | null;
}

export function NotificationsView({ notifications }: { notifications: NotificationItem[] }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  async function markRead(id?: string) {
    setLoading(true);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : { markAll: true }),
      });
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bell className="h-6 w-6 text-primary" />
            Central de Notificações
          </h1>
          <p className="text-sm text-muted-foreground">
            {unreadCount > 0
              ? `${unreadCount} não ${unreadCount === 1 ? "lida" : "lidas"}`
              : "Todas as notificações lidas."}
          </p>
        </div>

        {unreadCount > 0 && (
          <Button variant="outline" size="sm" disabled={loading} onClick={() => markRead()}>
            <CheckCheck className="h-4 w-4" />
            Marcar todas como lidas
          </Button>
        )}
      </div>

      {notifications.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Nenhuma notificação registrada até o momento.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {notifications.map((n) => (
            <Card
              key={n.id}
              className={cn(
                "transition-colors",
                !n.readAt ? "border-primary/40 bg-blue-50/30" : "bg-white"
              )}
            >
              <CardContent className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.readAt && <Badge variant="info">Nova</Badge>}
                    <span className="font-semibold text-sm text-slate-900">{n.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTimeBR(n.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">{n.message}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {n.request && (
                    <Button asChild size="sm" variant="outline">
                      <Link href={`/solicitacoes/${n.request.id}`}>
                        <ExternalLink className="h-3.5 w-3.5" />
                        {n.request.protocol}
                      </Link>
                    </Button>
                  )}
                  {!n.readAt && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={loading}
                      onClick={() => markRead(n.id)}
                    >
                      Marcar lida
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
