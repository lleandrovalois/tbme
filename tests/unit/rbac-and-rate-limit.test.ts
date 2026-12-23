import { describe, it, expect } from "vitest";
import { UserRole } from "@prisma/client";
import {
  canAccessRequest,
  canCreateRequest,
  canManageSettings,
  canOperateRequest,
  canViewInternalComments,
} from "@/lib/rbac";
import { checkRateLimit, resetRateLimit } from "@/lib/rate-limit";

describe("RBAC permissions", () => {
  it("allows seller to access only own requests", () => {
    const seller = {
      id: "seller-1",
      name: "Carlos",
      email: "carlos@tbme.com.br",
      role: UserRole.VENDEDOR,
    };
    expect(canAccessRequest(seller, { sellerId: "seller-1" })).toBe(true);
    expect(canAccessRequest(seller, { sellerId: "seller-2" })).toBe(false);
    expect(canViewInternalComments(seller.role)).toBe(false);
    expect(canOperateRequest(seller.role)).toBe(false);
    expect(canCreateRequest(seller.role)).toBe(true);
  });

  it("allows administrativo and admin to operate shared queue", () => {
    expect(canOperateRequest(UserRole.ADMINISTRATIVO)).toBe(true);
    expect(canOperateRequest(UserRole.ADMIN_GESTAO)).toBe(true);
    expect(canOperateRequest(UserRole.LEITURA)).toBe(false);
    expect(canManageSettings(UserRole.ADMIN_GESTAO)).toBe(true);
    expect(canManageSettings(UserRole.ADMINISTRATIVO)).toBe(false);
  });
});

describe("Rate limiting", () => {
  it("blocks after exceeding max attempts and resets cleanly", () => {
    const key = "test-login-key";
    resetRateLimit(key);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(false);
    resetRateLimit(key);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
  });
});
