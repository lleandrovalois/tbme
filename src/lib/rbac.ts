import { UserRole } from "@prisma/client";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN_GESTAO: "Gestão / Admin",
  ADMINISTRATIVO: "Administrativo",
  VENDEDOR: "Vendedor",
  LEITURA: "Leitura / Auditoria",
};

export function isAdmin(role: UserRole): boolean {
  return role === UserRole.ADMIN_GESTAO;
}

export function isBackoffice(role: UserRole): boolean {
  return role === UserRole.ADMIN_GESTAO || role === UserRole.ADMINISTRATIVO;
}

export function isSeller(role: UserRole): boolean {
  return role === UserRole.VENDEDOR;
}

export function isReadOnly(role: UserRole): boolean {
  return role === UserRole.LEITURA;
}

export function canCreateRequest(role: UserRole): boolean {
  return (
    role === UserRole.ADMIN_GESTAO ||
    role === UserRole.ADMINISTRATIVO ||
    role === UserRole.VENDEDOR
  );
}

export function canOperateRequest(role: UserRole): boolean {
  return role === UserRole.ADMIN_GESTAO || role === UserRole.ADMINISTRATIVO;
}

export function canViewAllRequests(role: UserRole): boolean {
  return role !== UserRole.VENDEDOR;
}

export function canAccessRequest(
  user: SessionUser,
  request: { sellerId: string }
): boolean {
  if (user.role === UserRole.VENDEDOR) {
    return request.sellerId === user.id;
  }
  return true;
}

export function canViewInternalComments(role: UserRole): boolean {
  return role !== UserRole.VENDEDOR;
}

export function canManageSettings(role: UserRole): boolean {
  return role === UserRole.ADMIN_GESTAO;
}

export function canViewDashboardAndReports(role: UserRole): boolean {
  return (
    role === UserRole.ADMIN_GESTAO ||
    role === UserRole.ADMINISTRATIVO ||
    role === UserRole.LEITURA
  );
}
