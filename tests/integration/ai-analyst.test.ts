import { describe, it, expect, beforeAll } from "vitest";
import { UserRole } from "@prisma/client";
import { db } from "@/lib/db";
import { SessionUser } from "@/lib/rbac";
import { executeAnalystTool } from "@/features/ai/tools";
import {
  generateExecutiveBriefing,
  runExecutiveAnalystQuery,
} from "@/features/ai/analyst-agent";

describe("Integration: Executive AI Analyst (Option 4)", () => {
  let thiago: SessionUser;
  let carlos: SessionUser;
  let sampleProtocol: string;

  beforeAll(async () => {
    const [uThiago, uCarlos, sampleReq] = await Promise.all([
      db.user.findUniqueOrThrow({ where: { email: "thiago@tbme.com.br" } }),
      db.user.findUniqueOrThrow({ where: { email: "carlos@tbme.com.br" } }),
      db.request.findFirstOrThrow({ orderBy: { createdAt: "asc" }, select: { protocol: true } }),
    ]);

    thiago = {
      id: uThiago.id,
      name: uThiago.name,
      email: uThiago.email,
      role: UserRole.ADMIN_GESTAO,
    };
    carlos = {
      id: uCarlos.id,
      name: uCarlos.name,
      email: uCarlos.email,
      role: UserRole.VENDEDOR,
    };
    sampleProtocol = sampleReq.protocol;
  });

  it("blocks VENDEDOR role from accessing the executive analyst agent", async () => {
    await expect(
      runExecutiveAnalystQuery(carlos, "Quais fábricas demoram mais?")
    ).rejects.toThrow(/restrito/i);
  });

  it("executes all 6 read-only analytical tools against PostgreSQL", async () => {
    const overview = await executeAnalystTool("get_executive_overview");
    expect((overview.result as { kpis: { openCount: number } }).kpis.openCount).toBeGreaterThanOrEqual(0);

    const factories = await executeAnalystTool("get_factory_performance", { days: 90 });
    expect((factories.result as { factories: unknown[] }).factories.length).toBeGreaterThanOrEqual(4);

    const sellers = await executeAnalystTool("get_seller_performance", { days: 90 });
    expect((sellers.result as { sellers: unknown[] }).sellers.length).toBeGreaterThanOrEqual(3);

    const workload = await executeAnalystTool("get_admin_workload");
    expect((workload.result as { team: unknown[] }).team.length).toBeGreaterThanOrEqual(2);

    const search = await executeAnalystTool("search_requests", { onlyOverdue: true, limit: 5 });
    expect(Array.isArray((search.result as { requests: unknown[] }).requests)).toBe(true);

    const timeline = await executeAnalystTool("get_request_timeline", { protocol: sampleProtocol });
    expect((timeline.result as { protocol: string }).protocol).toBe(sampleProtocol);
  });

  it("generates executive briefing with full tool trace and audit log", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevGoogleKey = process.env.GOOGLE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    try {
      const briefing = await generateExecutiveBriefing(thiago);
      expect(briefing.mode).toBe("local_demo");
      expect(briefing.answer).toContain("Briefing Executivo");
      expect(briefing.toolTrace.length).toBeGreaterThanOrEqual(3);

      const audit = await db.auditLog.findFirst({
        where: { userId: thiago.id, action: "AI_BRIEFING_GENERATED" },
        orderBy: { createdAt: "desc" },
      });
      expect(audit).not.toBeNull();
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
      if (prevGoogleKey !== undefined) process.env.GOOGLE_API_KEY = prevGoogleKey;
    }
  });
});
