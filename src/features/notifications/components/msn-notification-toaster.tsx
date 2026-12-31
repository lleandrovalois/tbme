"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Bell, ExternalLink, MailCheck, MessageSquare, X } from "lucide-react";
import { cn, formatDateTimeBR } from "@/lib/utils";

interface NotificationRecord {
  id: string;
  type: string;
  title: string;
  message: string;
  requestId: string | null;
  readAt: string | null;
  createdAt: string;
  request?: { id: string; protocol: string; title: string } | null;
}

interface ActiveToast extends NotificationRecord {
  paused?: boolean;
}

interface MsnNotificationToasterProps {
  soundEnabled: boolean;
  onUnreadCountChange: (count: number) => void;
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Toca um toque cristalino de 3 notas ascendentes inspirado no clássico alerta do MSN Messenger.
 */
export function playMsnNotificationSound() {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    // Notas inspiradas no chime ascendente clássico (G5 -> C6 -> E6)
    const notes = [
      { freq: 783.99, start: 0, duration: 0.14, peak: 0.18 },
      { freq: 1046.5, start: 0.11, duration: 0.16, peak: 0.2 },
      { freq: 1318.51, start: 0.23, duration: 0.34, peak: 0.16 },
    ];

    for (const n of notes) {
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      const harmonicGain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      harmonic.type = "triangle";
      harmonic.frequency.setValueAtTime(n.freq * 2, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(n.peak, now + n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);

      harmonicGain.gain.setValueAtTime(0.0001, now + n.start);
      harmonicGain.gain.exponentialRampToValueAtTime(n.peak * 0.22, now + n.start + 0.012);
      harmonicGain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration * 0.7);

      osc.connect(gain);
      harmonic.connect(harmonicGain);
      gain.connect(ctx.destination);
      harmonicGain.connect(ctx.destination);

      osc.start(now + n.start);
      osc.stop(now + n.start + n.duration + 0.02);
      harmonic.start(now + n.start);
      harmonic.stop(now + n.start + n.duration + 0.02);
    }
  } catch {
    // Ignora silenciosamente caso o navegador bloqueie áudio antes de interação do usuário
  }
}

function getToastVisual(type: string) {
  if (type === "RETORNO_FABRICA") {
    return {
      icon: MailCheck,
      headerBg: "from-teal-600 via-cyan-600 to-sky-600",
      iconBg: "bg-teal-100 text-teal-800",
      label: "Retorno da Fábrica",
    };
  }
  if (
    type === "SLA_VENCIDA" ||
    type === "SLA_ESCALONAMENTO" ||
    type === "FABRICA_SEM_RETORNO"
  ) {
    return {
      icon: AlertTriangle,
      headerBg: "from-red-600 via-rose-600 to-orange-600",
      iconBg: "bg-red-100 text-red-700",
      label: "Alerta Prioritário",
    };
  }
  if (type === "COMENTARIO_VENDEDOR" || type === "COMENTARIO_EQUIPE") {
    return {
      icon: MessageSquare,
      headerBg: "from-blue-600 via-sky-600 to-indigo-600",
      iconBg: "bg-blue-100 text-blue-700",
      label: "Nova Mensagem",
    };
  }
  return {
    icon: Bell,
    headerBg: "from-sky-600 via-blue-600 to-indigo-600",
    iconBg: "bg-sky-100 text-sky-800",
    label: "Nova Notificação",
  };
}

export function MsnNotificationToaster({
  soundEnabled,
  onUnreadCountChange,
}: MsnNotificationToasterProps) {
  const router = useRouter();
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  const lastFocusRefreshRef = useRef<number>(0);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Libera o AudioContext na primeira interação do usuário na página
  useEffect(() => {
    const unlock = () => {
      const ctx = getAudioContext();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume();
      }
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const scheduleAutoDismiss = useCallback(
    (id: string, delayMs = 12000) => {
      const existing = timersRef.current.get(id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        dismissToast(id);
      }, delayMs);
      timersRef.current.set(id, timer);
    },
    [dismissToast]
  );

  const pollNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications?limit=15", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications?: NotificationRecord[];
        unreadCount?: number;
      };
      const list = data.notifications ?? [];
      if (typeof data.unreadCount === "number") {
        onUnreadCountChange(data.unreadCount);
      }

      if (!initializedRef.current) {
        for (const n of list) {
          knownIdsRef.current.add(n.id);
        }
        initializedRef.current = true;
        return;
      }

      const freshUnread = list.filter((n) => !n.readAt && !knownIdsRef.current.has(n.id));
      for (const n of list) {
        knownIdsRef.current.add(n.id);
      }

      if (freshUnread.length > 0) {
        if (soundEnabledRef.current) {
          playMsnNotificationSound();
        }

        // Mostra da mais antiga para a mais recente entre as novas, limitando a 3 janelas simultâneas
        const toShow = freshUnread.slice(0, 3).reverse();
        setToasts((prev) => {
          const merged = [...prev, ...toShow];
          return merged.slice(-3);
        });

        for (const item of toShow) {
          scheduleAutoDismiss(item.id, 12000);
        }

        // Atualiza automaticamente os dados da página atual (fila, detalhe, retornos, dashboard)
        router.refresh();
      }
    } catch {
      // Falha transitória de rede não deve interromper o polling
    }
  }, [onUnreadCountChange, router, scheduleAutoDismiss]);

  useEffect(() => {
    void pollNotifications();
    const interval = setInterval(() => {
      void pollNotifications();
    }, 5000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void pollNotifications();
        const now = Date.now();
        if (now - lastFocusRefreshRef.current > 5000) {
          lastFocusRefreshRef.current = now;
          router.refresh();
        }
      }
    };
    window.addEventListener("focus", onVisibility);
    document.addEventListener("visibilitychange", onVisibility);

    const timersMap = timersRef.current;
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onVisibility);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const t of timersMap.values()) {
        clearTimeout(t);
      }
      timersMap.clear();
    };
  }, [pollNotifications, router]);

  async function handleOpenNotification(toast: ActiveToast) {
    dismissToast(toast.id);
    try {
      await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: toast.id }),
      });
    } catch {
      // segue para navegação mesmo se falhar marcação
    }

    if (toast.requestId) {
      router.push(`/solicitacoes/${toast.requestId}`);
    } else if (toast.type === "INBOUND_NAO_IDENTIFICADO") {
      router.push("/retornos");
    } else {
      router.push("/notificacoes");
    }
    router.refresh();
  }

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex flex-col-reverse gap-2.5 w-[340px] max-w-[calc(100vw-2rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        const visual = getToastVisual(toast.type);
        const Icon = visual.icon;
        return (
          <div
            key={toast.id}
            role="alert"
            onMouseEnter={() => {
              const t = timersRef.current.get(toast.id);
              if (t) clearTimeout(t);
            }}
            onMouseLeave={() => scheduleAutoDismiss(toast.id, 6000)}
            className="pointer-events-auto animate-msn-toast overflow-hidden rounded-lg border border-sky-300/80 bg-white shadow-2xl ring-1 ring-slate-900/10"
          >
            {/* Barra de título estilo janela MSN Messenger */}
            <div
              className={cn(
                "flex items-center justify-between bg-gradient-to-r px-3 py-1.5 text-white",
                visual.headerBg
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-300 ring-2 ring-white/40 animate-pulse shrink-0" />
                <span className="text-xs font-bold tracking-tight truncate">
                  Central TBME — {visual.label}
                </span>
              </div>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label="Fechar notificação"
                className="rounded p-0.5 text-white/80 hover:bg-white/20 hover:text-white transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Corpo estilo popup MSN */}
            <div className="p-3 bg-gradient-to-b from-sky-50/60 to-white">
              <div className="flex items-start gap-2.5">
                <div
                  className={cn(
                    "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white shadow-sm",
                    visual.iconBg
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                    {toast.title}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed line-clamp-3">
                    {toast.message}
                  </p>
                </div>
              </div>

              <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-400">
                  {formatDateTimeBR(toast.createdAt)}
                </span>
                <button
                  type="button"
                  onClick={() => void handleOpenNotification(toast)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:text-sky-900 hover:underline"
                >
                  {toast.request?.protocol ? `Abrir ${toast.request.protocol}` : "Abrir agora"}
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
