"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  Bell,
  ClipboardList,
  FileBarChart2,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MailCheck,
  Menu,
  PlusCircle,
  Settings,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  SessionUser,
  ROLE_LABELS,
  canCreateRequest,
  canManageSettings,
  canOperateRequest,
  canViewDashboardAndReports,
} from "@/lib/rbac";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface AppShellProps {
  user: SessionUser;
  initialUnreadCount: number;
  pendingFactoryReturnsCount?: number;
  children: React.ReactNode;
}

export function AppShell({
  user,
  initialUnreadCount,
  pendingFactoryReturnsCount = 0,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    ...(canViewDashboardAndReports(user.role)
      ? [{ href: "/dashboard", label: "Painel", icon: LayoutDashboard }]
      : []),
    {
      href: "/solicitacoes",
      label: user.role === "VENDEDOR" ? "Minhas Solicitações" : "Fila de Solicitações",
      icon: ClipboardList,
    },
    ...(canOperateRequest(user.role)
      ? [
          {
            href: "/retornos",
            label: "Retornos das Fábricas",
            icon: MailCheck,
            badge: pendingFactoryReturnsCount,
          },
        ]
      : []),
    ...(canCreateRequest(user.role)
      ? [{ href: "/solicitacoes/nova", label: "Nova Solicitação", icon: PlusCircle }]
      : []),
    ...(canViewDashboardAndReports(user.role)
      ? [{ href: "/relatorios", label: "Relatórios", icon: FileBarChart2 }]
      : []),
    ...(canManageSettings(user.role)
      ? [{ href: "/cadastros", label: "Cadastros & Admin", icon: Settings }]
      : []),
    { href: "/notificacoes", label: "Notificações", icon: Bell, badge: initialUnreadCount },
    { href: "/perfil", label: "Minha Conta", icon: KeyRound },
  ];

  const renderNav = (onClickItem?: () => void) => (
    <nav className="flex flex-col gap-1 px-3 py-2" aria-label="Navegação principal">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active =
          item.href === "/solicitacoes"
            ? pathname === "/solicitacoes" ||
              (pathname.startsWith("/solicitacoes/") && pathname !== "/solicitacoes/nova")
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onClickItem}
            className={cn(
              "flex items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
              active
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-slate-700 hover:bg-slate-100"
            )}
          >
            <span className="flex items-center gap-2.5">
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </span>
            {item.badge && item.badge > 0 ? (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-xs font-bold",
                  active ? "bg-white/20 text-white" : "bg-red-600 text-white"
                )}
              >
                {item.badge > 99 ? "99+" : item.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r bg-white z-30">
        <div className="flex items-center gap-2.5 px-5 py-4 border-b">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="font-bold text-sm text-slate-900 truncate">Central TBME</p>
            <p className="text-xs text-muted-foreground truncate">Gestão de Solicitações</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto py-2">{renderNav()}</div>

        <div className="border-t p-4 space-y-2.5 bg-slate-50/70">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{user.name}</p>
            <p className="text-xs text-muted-foreground truncate">{ROLE_LABELS[user.role]}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={() => signOut({ callbackUrl: "/login" })}
          >
            <LogOut className="h-4 w-4" />
            Sair
          </Button>
        </div>
      </aside>

      {/* Mobile Top Bar */}
      <header className="md:hidden sticky top-0 z-30 flex items-center justify-between border-b bg-white px-4 h-14">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Abrir menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
          <span className="font-bold text-slate-900 text-sm">Central TBME</span>
        </div>

        <div className="flex items-center gap-2">
          {canCreateRequest(user.role) && (
            <Button asChild size="sm">
              <Link href="/solicitacoes/nova">
                <PlusCircle className="h-4 w-4" />
                Nova
              </Link>
            </Button>
          )}
          <Link
            href="/notificacoes"
            className="relative p-2 text-slate-700 hover:bg-slate-100 rounded-md"
            aria-label="Notificações"
          >
            <Bell className="h-5 w-5" />
            {initialUnreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                {initialUnreadCount > 9 ? "9+" : initialUnreadCount}
              </span>
            )}
          </Link>
        </div>
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 top-14 z-40 bg-black/40" onClick={() => setMobileOpen(false)}>
          <div
            className="w-72 max-w-[85vw] h-full bg-white border-r flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="overflow-y-auto py-3">{renderNav(() => setMobileOpen(false))}</div>
            <div className="border-t p-4 space-y-2">
              <p className="text-sm font-semibold">{user.name}</p>
              <p className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</p>
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => signOut({ callbackUrl: "/login" })}
              >
                <LogOut className="h-4 w-4" />
                Sair
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 md:pl-64 min-w-0">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
