# Central de Solicitações e Automação — TBME

Aplicação web responsiva (PWA-ready) para registrar, acompanhar, formalizar e cobrar alterações de pedidos junto às fábricas representadas pela **TBME Representação Comercial**.

A Central TBME é a **fonte única da verdade**: toda solicitação recebe protocolo único (`TBME-AAAA-NNNNNN`), cálculo automático de SLA, responsável, linha do tempo imutável, anexos com download autorizado, formalização padronizada por e-mail e trilha de auditoria.

---

## 1. Como Rodar (Um Comando)

### Opção A — Docker Compose (Recomendado)
Pré-requisitos: Docker + Docker Compose.

```bash
cp .env.example .env
docker compose up --build
```

O Compose sobe o **PostgreSQL 16**, aplica as migrations do Prisma (`prisma migrate deploy`), executa o seed idempotente (`prisma/seed.ts`) e inicia a aplicação em `http://localhost:3000`.

### Opção B — Desenvolvimento Local sem Docker (Node.js 20+)
O projeto inclui um servidor PostgreSQL 16 embutido (`embedded-postgres`) para rodar localmente mesmo em máquinas sem Docker ou PostgreSQL instalado:

```bash
cp .env.example .env
npm install
npm run db:local          # Em um terminal: sobe PostgreSQL 16 em localhost:5432/tbme
npx prisma migrate deploy # Em outro terminal: aplica migrations
npm run db:seed           # Popula usuários, fábricas, tipos, SLAs e 40 solicitações
npm run dev               # Inicia em http://localhost:3000
```

---

## 2. Usuários de Demonstração (Seed)

> **Importante:** troque todas as senhas antes de ir para produção!

| Nome | E-mail | Papel | Senha (demo) |
| :--- | :--- | :--- | :--- |
| Thiago Almeida | `thiago@tbme.com.br` | `ADMIN_GESTAO` (acesso total) | `Tbme@2026` |
| Natália Ferreira | `natalia@tbme.com.br` | `ADMINISTRATIVO` (fila compartilhada) | `Tbme@2026` |
| Lúcia Santos | `lucia@tbme.com.br` | `ADMINISTRATIVO` (fila compartilhada) | `Tbme@2026` |
| Carlos Mendes | `carlos@tbme.com.br` | `VENDEDOR` (somente próprias) | `Tbme@2026` |
| Marina Costa | `marina@tbme.com.br` | `VENDEDOR` (somente próprias) | `Tbme@2026` |
| Rafael Lima | `rafael@tbme.com.br` | `VENDEDOR` (somente próprias) | `Tbme@2026` |
| Auditoria TBME | `auditoria@tbme.com.br` | `LEITURA` (consulta total, sem edição) | `Tbme@2026` |

---

## 3. Variáveis de Ambiente

Consulte [`.env.example`](.env.example) para a lista completa comentada:

- `DATABASE_URL`: string de conexão PostgreSQL.
- `AUTH_SECRET`, `AUTH_URL`, `AUTH_TRUST_HOST`, `APP_URL`: configuração do Auth.js v5.
- `CRON_SECRET`: segredo para autenticar chamadas aos jobs (`/api/cron/*`).
- `STORAGE_DRIVER`: `local` (disco em `./storage`) ou `s3` (AWS S3, Cloudflare R2, MinIO).
- `EMAIL_PROVIDER`: `dev` (grava em `email_logs` sem disparo externo, visível em **Cadastros → Logs E-mail**), `smtp` ou `resend`.
- `MAX_ATTACHMENT_SIZE_MB`: limite de upload de anexos (padrão `10`).

---

## 4. Arquitetura e Organização

- **Stack:** Next.js 15 (App Router) + TypeScript strict + Tailwind CSS + shadcn/ui + Prisma ORM + PostgreSQL 16 + Auth.js v5 + Zod + React Hook Form + Recharts + ExcelJS.
- **Domínios (`src/features/`):**
  - `requests/`: máquina de estados, schemas Zod compartilhados, serviço de domínio (SLA, protocolo sequencial transacional, RBAC, comentários, anexos) e componentes de fila/abertura/detalhe.
  - `formalization/`: envio de e-mail padronizado à fábrica com anexos, log e transição automática.
  - `jobs/`: alertas preventivos/vencidos/escalonamento (idempotentes via `dedupeKey`) e resumo diário.
  - `dashboard/`: KPIs executivos, gráficos e lista de gargalos.
  - `reports/`: consultas filtradas, exportação CSV (UTF-8 BOM) e XLSX, e backup lógico JSON.
  - `admin/` e `notifications/`: console administrativo e central de notificações.
- **Infraestrutura (`src/lib/`):** `db.ts`, `auth.ts`, `rbac.ts`, `storage.ts`, `email.ts`, `notifications.ts`, `audit.ts`, `rate-limit.ts`, `http.ts`.

### Máquina de Estados Validada no Servidor
```text
NOVA ──► EM_TRIAGEM ──► AGUARDANDO_VENDEDOR ──► FORMALIZADA_FABRICA ──► AGUARDANDO_FABRICA ──► CONCLUIDA
              ▲                  │                                               │
              └──────────────────┘ (retorno)                                     │
              ▲──────────────────────────────────────────────────────────────────┘ (ajuste pedido pela fábrica)

Estados finais alternativos (exigem motivo obrigatório): CANCELADA, RECUSADA_FABRICA.
Exclusão física proibida (HTTP 405) para preservação de evidências.
```

---

## 5. Modelo de Dados e Índices

Definido em [`prisma/schema.prisma`](prisma/schema.prisma):
- `User`, `SellerProfile`, `PasswordResetToken`
- `Factory`, `RequestType`, `SlaRule`, `ProtocolSequence`
- `Request`, `RequestEvent` (imutável), `Attachment`
- `EmailTemplate`, `EmailLog`, `Notification`, `AuditLog`, `JobRun`, `SystemSetting`

Índices principais em `Request`: `(status, dueAt)`, `(assigneeId, status)`, `(sellerId, status)`, `(factoryId)`, `protocol` (único), `clientName`, `orderNumber`, `title`, `createdAt`.

---

## 6. Jobs Agendados (Cron)

Rotas protegidas por header `x-cron-secret: <CRON_SECRET>` (ou `Authorization: Bearer <CRON_SECRET>`), idempotentes e com registro em `JobRun`:

```bash
# Alertas de SLA e escalonamento (ex.: a cada 30 minutos)
curl -X POST http://localhost:3000/api/cron/sla-alerts \
  -H "x-cron-secret: $CRON_SECRET"

# Resumo diário (ex.: todo dia às 08:00)
curl -X POST http://localhost:3000/api/cron/daily-summary \
  -H "x-cron-secret: $CRON_SECRET"
```

A gestão também pode executar ambos manualmente em **Cadastros & Admin → Parâmetros & Jobs**.

---

## 7. Backup e Restauração

### Backup do PostgreSQL (`pg_dump` — produção / Docker)
```bash
# Backup completo em formato customizado
docker exec tbme-postgres pg_dump -U postgres -Fc tbme > backups/tbme-$(date +%F).dump

# Restauração em banco limpo
docker exec -i tbme-postgres pg_restore -U postgres -d tbme --clean --if-exists < backups/tbme-2026-12-23.dump
```

### Backup Lógico (Interface ou CLI)
- **Via interface (restrito à gestão):** **Relatórios → Backup Lógico (JSON)** ou **Cadastros & Admin → Auditoria & Backup** (`GET /api/admin/backup`).
- **Via CLI:** `npm run db:backup` (salva em `./backups/tbme-backup-<timestamp>.json` sem hashes de senha).

### Healthcheck
`GET /api/health` retorna status da aplicação e latência do PostgreSQL (`200 OK` ou `503`).

---

## 8. Testes e Qualidade

```bash
npm run typecheck  # TypeScript strict
npm run lint       # ESLint (sem any injustificado)
npm test           # Vitest (unitários + integração PostgreSQL)
npm run test:e2e   # Playwright (fluxos críticos E2E com app rodando)
npm run build      # Build de produção Next.js
```

---

## 9. Decisões e Premissas do MVP

1. **Cálculo de SLA em horas corridas (`sla_mode=CORRIDAS`):** prazo calculado como `criação + SLA` (precedência: regra `Tipo + Fábrica` → regra `Tipo` → padrão do `Tipo`). Suporte a horas úteis/feriados fica preparado via `SystemSetting("sla_mode")`.
2. **Atribuição automática configurável (`auto_assign_least_loaded=true`):** ao abrir solicitação, atribui ao administrativo ativo com menor fila aberta; pode ser desativado em Parâmetros para deixar novas solicitações sem responsável na triagem.
3. **Notificações extensíveis (`src/lib/notifications.ts`):** canais ativos `INTERNAL` e `EMAIL`; tipo `WHATSAPP_FUTURO` reservado para integração oficial com a Meta Cloud API na Fase 2.
4. **Sem exclusão física de solicitações/eventos:** `DELETE /api/requests/[id]` retorna `405 Method Not Allowed`; usuários são desativados (`active=false`) preservando todo o histórico e auditoria (LGPD / retenção configurável em `retention_days`).
