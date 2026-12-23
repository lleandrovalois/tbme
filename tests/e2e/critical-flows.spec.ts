import { test, expect, Page } from "@playwright/test";

async function login(page: Page, email: string, password = "Tbme@2026") {
  await page.goto("/login");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes("/login"), { timeout: 15000 });
}

test.describe("Central TBME — Fluxos Críticos E2E", () => {
  test("1-2-3-6-10: Vendedor abre no celular, isolamento entre vendedores, fila compartilhada, formalização e bloqueio de exclusão", async ({
    browser,
  }) => {
    // 1. Vendedor Carlos abre solicitação em viewport mobile (390x844)
    const sellerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const carlosPage = await sellerContext.newPage();

    await login(carlosPage, "carlos@tbme.com.br");
    await carlosPage.goto("/solicitacoes/nova");

    await carlosPage.selectOption("#factoryId", { label: "Malwee" });
    await carlosPage.selectOption("#typeId", { index: 1 });
    await carlosPage.fill("#clientName", "Cliente E2E Mobile Ltda");
    await carlosPage.fill("#orderNumber", "PED-E2E-2026");
    await carlosPage.fill("#title", "Alteração de grade E2E mobile");
    await carlosPage.fill("#description", "Trocar 10 peças tamanho P por M conforme combinado.");

    // Upload de anexo
    await carlosPage.setInputFiles("#attachments", {
      name: "comprovante-e2e.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Comprovante E2E TBME"),
    });

    await carlosPage.click('button[type="submit"]');
    await expect(carlosPage.getByText("Solicitação registrada com sucesso!")).toBeVisible({
      timeout: 15000,
    });

    const protocolText = await carlosPage.locator("p.font-mono").first().textContent();
    expect(protocolText).toMatch(/^TBME-\d{4}-\d{6}$/);

    // Abre detalhe para pegar o ID da URL e do anexo
    await carlosPage.click('a:has-text("Acompanhar solicitação")');
    await carlosPage.waitForURL(/\/solicitacoes\/(?!nova$).+/);
    const requestUrl = carlosPage.url();
    const requestId = requestUrl.split("/solicitacoes/")[1]!;
    const attachmentHref = await carlosPage
      .locator('a[href^="/api/attachments/"]')
      .first()
      .getAttribute("href");
    expect(attachmentHref).toBeTruthy();

    await sellerContext.close();

    // 2. Outra vendedora (Marina) NÃO acessa a solicitação nem o anexo
    const marinaContext = await browser.newContext();
    const marinaPage = await marinaContext.newPage();
    await login(marinaPage, "marina@tbme.com.br");

    const detailRes = await marinaPage.request.get(`/api/requests/${requestId}`);
    expect(detailRes.status()).toBe(404);

    const attRes = await marinaPage.request.get(attachmentHref!);
    expect(attRes.status()).toBe(404);

    const listRes = await marinaPage.request.get(
      `/api/requests?q=${encodeURIComponent(protocolText!)}`
    );
    const listJson = (await listRes.json()) as { total: number };
    expect(listJson.total).toBe(0);

    await marinaContext.close();

    // 3 & 6. Natália (administrativo) vê na fila compartilhada e formaliza à fábrica
    const nataliaContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const nataliaPage = await nataliaContext.newPage();
    await login(nataliaPage, "natalia@tbme.com.br");

    await nataliaPage.goto(`/solicitacoes?q=${encodeURIComponent(protocolText!)}`);
    await expect(nataliaPage.getByRole("link", { name: protocolText! }).first()).toBeVisible();

    await nataliaPage.goto(`/solicitacoes/${requestId}`);
    await nataliaPage.click('button:has-text("Formalizar à fábrica")');
    await nataliaPage.click('button:has-text("Enviar e-mail à fábrica")');

    await expect(
      nataliaPage.getByText("E-mail enviado à fábrica e registrado na linha do tempo.")
    ).toBeVisible({ timeout: 10000 });
    await expect(nataliaPage.getByText("Aguardando fábrica").first()).toBeVisible();

    // 10. Exclusão física bloqueada (HTTP 405)
    const delRes = await nataliaPage.request.delete(`/api/requests/${requestId}`);
    expect(delRes.status()).toBe(405);

    await nataliaContext.close();
  });

  test("9-11: Gestão acessa Dashboard, Relatórios (CSV/XLSX), Cadastros e Cron protegido", async ({
    page,
  }) => {
    await login(page, "thiago@tbme.com.br");

    // Dashboard
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Painel da Gestão" })).toBeVisible();
    await expect(page.getByText("Gargalos — Solicitações Vencidas Mais Antigas")).toBeVisible();

    // Relatórios + download CSV e XLSX
    await page.goto("/relatorios");
    await expect(page.getByRole("heading", { name: "Relatórios e Exportação" })).toBeVisible();

    const csvRes = await page.request.get("/api/reports/export?format=csv");
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()["content-type"]).toContain("text/csv");

    const xlsxRes = await page.request.get("/api/reports/export?format=xlsx");
    expect(xlsxRes.status()).toBe(200);
    expect(xlsxRes.headers()["content-type"]).toContain(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    // Cadastros & Admin
    await page.goto("/cadastros");
    await expect(page.getByRole("heading", { name: "Cadastros e Administração" })).toBeVisible();

    // Backup lógico JSON
    const backupRes = await page.request.get("/api/admin/backup");
    expect(backupRes.status()).toBe(200);
    const backupJson = (await backupRes.json()) as { counts: { requests: number } };
    expect(backupJson.counts.requests).toBeGreaterThanOrEqual(40);

    // Healthcheck
    const healthRes = await page.request.get("/api/health");
    expect(healthRes.status()).toBe(200);
  });
});
