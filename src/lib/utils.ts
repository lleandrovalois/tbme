import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDateTimeBR(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(d);
}

export function formatDateBR(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
  }).format(d);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatCountdown(dueAt: Date | string, now = new Date()): {
  label: string;
  urgency: "overdue" | "warning" | "ok";
} {
  const target = typeof dueAt === "string" ? new Date(dueAt) : dueAt;
  const diffMs = target.getTime() - now.getTime();
  const absHours = Math.floor(Math.abs(diffMs) / (1000 * 60 * 60));
  const absMins = Math.floor((Math.abs(diffMs) % (1000 * 60 * 60)) / (1000 * 60));

  if (diffMs < 0) {
    if (absHours >= 24) {
      const days = Math.floor(absHours / 24);
      const remHours = absHours % 24;
      return { label: `Vencida há ${days}d ${remHours}h`, urgency: "overdue" };
    }
    return { label: `Vencida há ${absHours}h ${absMins}m`, urgency: "overdue" };
  }

  if (absHours < 4) {
    return { label: `Vence em ${absHours}h ${absMins}m`, urgency: "warning" };
  }

  if (absHours < 24) {
    return { label: `Vence em ${absHours}h ${absMins}m`, urgency: "warning" };
  }

  const days = Math.floor(absHours / 24);
  const remHours = absHours % 24;
  return { label: `Restam ${days}d ${remHours}h`, urgency: "ok" };
}
