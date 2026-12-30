-- AlterEnum
ALTER TYPE "RequestStatus" ADD VALUE IF NOT EXISTS 'RETORNO_FABRICA';
ALTER TYPE "RequestEventType" ADD VALUE IF NOT EXISTS 'RETORNO_FABRICA';
ALTER TYPE "EmailStatus" ADD VALUE IF NOT EXISTS 'RECEBIDO';

-- CreateEnum
CREATE TYPE "EmailDirection" AS ENUM ('OUTBOUND', 'INBOUND');
CREATE TYPE "InboundEmailStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'IGNORED');
CREATE TYPE "FactoryReplyDisposition" AS ENUM (
  'APROVADO',
  'APROVADO_COM_RESSALVA',
  'PRECISA_AJUSTE',
  'RECUSADO',
  'INFORMATIVO'
);

-- AlterTable Request
ALTER TABLE "Request"
  ADD COLUMN "lastFormalizedAt" TIMESTAMP(3),
  ADD COLUMN "lastFactoryReplyAt" TIMESTAMP(3),
  ADD COLUMN "hasUnreadFactoryReply" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "factoryReplyCount" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "Request_hasUnreadFactoryReply_status_idx" ON "Request"("hasUnreadFactoryReply", "status");

-- AlterTable Attachment
ALTER TABLE "Attachment"
  ALTER COLUMN "authorId" DROP NOT NULL,
  ADD COLUMN "externalSender" TEXT;

-- AlterTable EmailLog
ALTER TABLE "EmailLog"
  ADD COLUMN "direction" "EmailDirection" NOT NULL DEFAULT 'OUTBOUND',
  ADD COLUMN "fromAddress" TEXT,
  ADD COLUMN "replyTo" TEXT,
  ADD COLUMN "inReplyTo" TEXT;

CREATE INDEX "EmailLog_providerId_idx" ON "EmailLog"("providerId");

-- CreateTable InboundEmail
CREATE TABLE "InboundEmail" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "fromAddress" TEXT NOT NULL,
    "fromName" TEXT,
    "toAddress" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "inReplyTo" TEXT,
    "matchedBy" TEXT,
    "status" "InboundEmailStatus" NOT NULL DEFAULT 'UNMATCHED',
    "disposition" "FactoryReplyDisposition",
    "attachmentsMeta" JSONB,
    "requestId" TEXT,
    "assignedById" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "InboundEmail_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InboundEmail_messageId_key" ON "InboundEmail"("messageId");
CREATE INDEX "InboundEmail_status_receivedAt_idx" ON "InboundEmail"("status", "receivedAt");
CREATE INDEX "InboundEmail_requestId_idx" ON "InboundEmail"("requestId");

ALTER TABLE "InboundEmail" ADD CONSTRAINT "InboundEmail_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "InboundEmail" ADD CONSTRAINT "InboundEmail_assignedById_fkey"
  FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable FactoryReplyToken
CREATE TABLE "FactoryReplyToken" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "factoryEmail" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FactoryReplyToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FactoryReplyToken_tokenHash_key" ON "FactoryReplyToken"("tokenHash");
CREATE INDEX "FactoryReplyToken_requestId_idx" ON "FactoryReplyToken"("requestId");

ALTER TABLE "FactoryReplyToken" ADD CONSTRAINT "FactoryReplyToken_requestId_fkey"
  FOREIGN KEY ("requestId") REFERENCES "Request"("id") ON DELETE CASCADE ON UPDATE CASCADE;
