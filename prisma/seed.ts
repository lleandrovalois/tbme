import {
  PrismaClient,
  UserRole,
  RequestPriority,
  RequestStatus,
  RequestOrigin,
  RequestEventType,
  EmailStatus,
  EmailDirection,
  InboundEmailStatus,
  FactoryReplyDisposition,
} from "@prisma/client";
import bcrypt from "bcryptjs";
import fs from "fs/promises";
import path from "path";

const prisma = new PrismaClient();

async function main() {
  console.log("[seed] Iniciando seed da Central TBME...");

  const passwordHash = await bcrypt.hash("Tbme@2026", 10);

  // 1. Usuários
  const usersData = [
    { name: "Thiago Almeida", email: "thiago@tbme.com.br", role: UserRole.ADMIN_GESTAO },
    { name: "Natália Ferreira", email: "natalia@tbme.com.br", role: UserRole.ADMINISTRATIVO },
    { name: "Lúcia Santos", email: "lucia@tbme.com.br", role: UserRole.ADMINISTRATIVO },
    {
      name: "Carlos Mendes",
      email: "carlos@tbme.com.br",
      role: UserRole.VENDEDOR,
      seller: { code: "VEND-01", region: "Interior SP", phone: "(11) 98111-1001" },
    },
    {
      name: "Marina Costa",
      email: "marina@tbme.com.br",
      role: UserRole.VENDEDOR,
      seller: { code: "VEND-02", region: "Grande SP", phone: "(11) 98111-1002" },
    },
    {
      name: "Rafael Lima",
      email: "rafael@tbme.com.br",
      role: UserRole.VENDEDOR,
      seller: { code: "VEND-03", region: "Sul de MG", phone: "(35) 98111-1003" },
    },
    { name: "Auditoria TBME", email: "auditoria@tbme.com.br", role: UserRole.LEITURA },
  ];

  const usersByEmail: Record<string, { id: string; name: string; email: string; role: UserRole }> =
    {};

  for (const u of usersData) {
    const user = await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role, active: true },
      create: {
        name: u.name,
        email: u.email,
        passwordHash,
        role: u.role,
        active: true,
      },
    });
    usersByEmail[u.email] = user;

    if (u.seller) {
      await prisma.sellerProfile.upsert({
        where: { userId: user.id },
        update: u.seller,
        create: { userId: user.id, ...u.seller },
      });
    }
  }

  // 2. Fábricas / Representadas
  const factoriesData = [
    {
      name: "Malwee",
      formalizationEmail: "pedidos.malwee@fabrica-demo.local",
      contactName: "Atendimento Comercial Malwee",
      contactPhone: "(47) 3372-0001",
    },
    {
      name: "Teka",
      formalizationEmail: "comercial.teka@fabrica-demo.local",
      contactName: "Mesa de Pedidos Teka",
      contactPhone: "(47) 3321-0002",
    },
    {
      name: "Altenburg",
      formalizationEmail: "alteracoes.altenburg@fabrica-demo.local",
      contactName: "Relacionamento Altenburg",
      contactPhone: "(47) 3331-0003",
    },
    {
      name: "Inconfral",
      formalizationEmail: "pedidos.inconfral@fabrica-demo.local",
      contactName: "Suporte Pedidos Inconfral",
      contactPhone: "(19) 3406-0004",
    },
  ];

  const factories: Record<string, { id: string; name: string; formalizationEmail: string }> = {};
  for (const f of factoriesData) {
    const factory = await prisma.factory.upsert({
      where: { name: f.name },
      update: f,
      create: f,
    });
    factories[f.name] = factory;
  }

  // 3. Tipos de Solicitação
  const typesData = [
    {
      name: "Alteração de grade/tamanho",
      description: "Ajuste de quantidades por tamanho ou grade de cores em pedido já transmitido.",
      defaultSlaHours: 24,
    },
    {
      name: "Alteração de prazo de entrega",
      description: "Antecipação, prorrogação ou reagendamento de janela de faturamento/entrega.",
      defaultSlaHours: 48,
    },
    {
      name: "Cancelamento de pedido",
      description: "Cancelamento parcial ou total de pedido com justificativa formal.",
      defaultSlaHours: 12,
    },
    {
      name: "Correção de dados do cliente",
      description: "Ajuste de CNPJ, endereço de entrega, inscrição estadual ou transportadora.",
      defaultSlaHours: 24,
    },
    {
      name: "Alteração de preço/condição comercial",
      description: "Revisão de desconto, tabela de preços ou condição de pagamento negociada.",
      defaultSlaHours: 36,
    },
    {
      name: "Outro",
      description: "Demais solicitações operacionais junto às representadas.",
      defaultSlaHours: 48,
    },
  ];

  const types: Record<string, { id: string; name: string; defaultSlaHours: number }> = {};
  for (const t of typesData) {
    const reqType = await prisma.requestType.upsert({
      where: { name: t.name },
      update: t,
      create: t,
    });
    types[t.name] = reqType;
  }

  // 4. Regras específicas de SLA por fábrica
  const specificRules = [
    {
      requestTypeId: types["Cancelamento de pedido"]!.id,
      factoryId: factories["Malwee"]!.id,
      slaHours: 8,
    },
    {
      requestTypeId: types["Alteração de grade/tamanho"]!.id,
      factoryId: factories["Altenburg"]!.id,
      slaHours: 16,
    },
    {
      requestTypeId: types["Alteração de prazo de entrega"]!.id,
      factoryId: factories["Teka"]!.id,
      slaHours: 24,
    },
  ];

  for (const rule of specificRules) {
    await prisma.slaRule.upsert({
      where: {
        requestTypeId_factoryId: {
          requestTypeId: rule.requestTypeId,
          factoryId: rule.factoryId,
        },
      },
      update: { slaHours: rule.slaHours },
      create: rule,
    });
  }

  // 5. Modelos de E-mail editáveis
  const templatesData = [
    {
      key: "FORMALIZACAO_FABRICA",
      name: "Formalização de Solicitação à Fábrica",
      subject: "[TBME] {{protocolo}} — {{tipo}} | Cliente {{cliente}} (Pedido {{pedido}})",
      body: [
        "Prezados da equipe {{fabrica}},",
        "",
        "Formalizamos abaixo a solicitação registrada na Central TBME:",
        "",
        "Protocolo: {{protocolo}}",
        "Tipo: {{tipo}}",
        "Vendedor: {{vendedor}}",
        "Cliente: {{cliente}}",
        "Nº do Pedido: {{pedido}}",
        "Assunto: {{titulo}}",
        "",
        "Detalhes da solicitação:",
        "{{descricao}}",
        "",
        "Por favor, confirmar o recebimento e nos retornar com a posição para atualização do vendedor.",
        "",
        "Atenciosamente,",
        "Equipe Administrativa — TBME Representação Comercial",
      ].join("\n"),
    },
    {
      key: "COBRANCA_FABRICA",
      name: "Cobrança de Retorno à Fábrica",
      subject: "[COBRANÇA TBME] {{protocolo}} — Aguardando retorno | {{cliente}}",
      body: [
        "Prezados da equipe {{fabrica}},",
        "",
        "Reforçamos o pedido de retorno referente à solicitação abaixo, formalizada anteriormente:",
        "",
        "Protocolo: {{protocolo}}",
        "Cliente: {{cliente}}",
        "Nº do Pedido: {{pedido}}",
        "Tipo: {{tipo}}",
        "",
        "Aguardamos posição com brevidade para repasse ao cliente.",
        "",
        "Atenciosamente,",
        "Equipe Administrativa — TBME Representação Comercial",
      ].join("\n"),
    },
  ];

  for (const tpl of templatesData) {
    await prisma.emailTemplate.upsert({
      where: { key: tpl.key },
      update: { name: tpl.name, subject: tpl.subject, body: tpl.body },
      create: tpl,
    });
  }

  // 6. Parâmetros do Sistema
  const settings = [
    {
      key: "escalation_hours",
      value: "24",
      description: "Horas após o vencimento do SLA para escalar alerta à gestão",
    },
    {
      key: "warning_hours_before_due",
      value: "4",
      description: "Horas antes do vencimento para disparar alerta preventivo",
    },
    {
      key: "daily_summary_hour",
      value: "08:00",
      description: "Horário de referência para disparo do resumo diário",
    },
    {
      key: "auto_assign_least_loaded",
      value: "true",
      description: "Atribuir automaticamente ao administrativo com menor fila ativa",
    },
    {
      key: "sla_mode",
      value: "CORRIDAS",
      description: "Modo de cálculo de SLA (CORRIDAS no MVP; UTEIS reservado para fase futura)",
    },
    {
      key: "retention_days",
      value: "1825",
      description: "Prazo de retenção de evidências em dias (LGPD — padrão 5 anos)",
    },
    {
      key: "factory_silence_hours",
      value: "24",
      description: "Horas sem retorno da fábrica (em Aguardando fábrica) para alertar o administrativo",
    },
  ];

  for (const s of settings) {
    await prisma.systemSetting.upsert({
      where: { key: s.key },
      update: { description: s.description },
      create: s,
    });
  }

  // 7. Solicitações de demonstração (~40) — só cria se ainda não existirem
  const existingCount = await prisma.request.count();
  if (existingCount > 0) {
    console.log(`[seed] Já existem ${existingCount} solicitações. Pulando criação de solicitações de demo.`);
    return;
  }

  const thiago = usersByEmail["thiago@tbme.com.br"]!;
  const natalia = usersByEmail["natalia@tbme.com.br"]!;
  const lucia = usersByEmail["lucia@tbme.com.br"]!;
  const sellers = [
    usersByEmail["carlos@tbme.com.br"]!,
    usersByEmail["marina@tbme.com.br"]!,
    usersByEmail["rafael@tbme.com.br"]!,
  ];
  const factoryList = [
    factories["Malwee"]!,
    factories["Teka"]!,
    factories["Altenburg"]!,
    factories["Inconfral"]!,
  ];
  const typeList = Object.values(types);

  const clients = [
    "Lojas Primavera Ltda",
    "Magazine Central Paulista",
    "Casa & Conforto Enxovais",
    "Moda Jovem Express",
    "Comercial Santa Clara",
    "Varejo Sul Mineiro",
    "Atacadão do Lar",
    "Boutique Estação",
    "Enxovais São José",
    "Rede Veste Bem",
    "Empório Têxtil Brasil",
    "Distribuidora Horizonte",
  ];

  const statusesPool: RequestStatus[] = [
    // Vencidas (abertas)
    RequestStatus.AGUARDANDO_FABRICA,
    RequestStatus.EM_TRIAGEM,
    RequestStatus.AGUARDANDO_VENDEDOR,
    RequestStatus.FORMALIZADA_FABRICA,
    RequestStatus.AGUARDANDO_FABRICA,
    RequestStatus.NOVA,
    // Vencendo hoje (abertas)
    RequestStatus.EM_TRIAGEM,
    RequestStatus.AGUARDANDO_FABRICA,
    RequestStatus.FORMALIZADA_FABRICA,
    RequestStatus.NOVA,
    RequestStatus.AGUARDANDO_VENDEDOR,
    // No prazo (abertas)
    RequestStatus.NOVA,
    RequestStatus.NOVA,
    RequestStatus.EM_TRIAGEM,
    RequestStatus.EM_TRIAGEM,
    RequestStatus.AGUARDANDO_VENDEDOR,
    RequestStatus.AGUARDANDO_VENDEDOR,
    RequestStatus.FORMALIZADA_FABRICA,
    RequestStatus.FORMALIZADA_FABRICA,
    RequestStatus.AGUARDANDO_FABRICA,
    RequestStatus.AGUARDANDO_FABRICA,
    RequestStatus.RETORNO_FABRICA,
    RequestStatus.RETORNO_FABRICA,
    RequestStatus.RETORNO_FABRICA,
    RequestStatus.NOVA,
    // Concluídas (12)
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    RequestStatus.CONCLUIDA,
    // Canceladas (2) & Recusadas (2)
    RequestStatus.CANCELADA,
    RequestStatus.CANCELADA,
    RequestStatus.RECUSADA_FABRICA,
    RequestStatus.RECUSADA_FABRICA,
  ];

  const priorities: RequestPriority[] = [
    RequestPriority.NORMAL,
    RequestPriority.ALTA,
    RequestPriority.URGENTE,
    RequestPriority.BAIXA,
  ];

  const now = new Date();
  const year = now.getFullYear();

  // Garantir diretório de storage para anexo de exemplo
  const storageDir = path.resolve(process.cwd(), process.env.STORAGE_LOCAL_DIR || "./storage");
  await fs.mkdir(storageDir, { recursive: true });

  for (let i = 0; i < statusesPool.length; i++) {
    const seq = i + 1;
    const protocol = `TBME-${year}-${String(seq).padStart(6, "0")}`;
    const status = statusesPool[i]!;
    const factory = factoryList[i % factoryList.length]!;
    const reqType = typeList[i % typeList.length]!;
    const seller = sellers[i % sellers.length]!;
    const clientName = clients[i % clients.length]!;
    const priority = priorities[i % priorities.length]!;

    // Distribui responsáveis (alguns NOVA sem responsável para demonstrar fila "Sem responsável")
    const assignee =
      status === RequestStatus.NOVA && i % 2 === 0
        ? null
        : i % 2 === 0
          ? natalia
          : lucia;

    const hoursAgoCreated = i < 6 ? 72 + i * 12 : i < 11 ? 20 + i : i < 24 ? 6 + i : 48 + i * 8;
    const createdAt = new Date(now.getTime() - hoursAgoCreated * 3600 * 1000);

    let dueAt: Date;
    if (i < 6) {
      // Vencidas (entre 6h e 48h atrás)
      dueAt = new Date(now.getTime() - (8 + i * 8) * 3600 * 1000);
    } else if (i < 11) {
      // Vencendo hoje (entre 1h e 5h à frente)
      dueAt = new Date(now.getTime() + (1.5 + (i - 6) * 0.8) * 3600 * 1000);
    } else if (i < 24) {
      // No prazo (entre 18h e 72h à frente)
      dueAt = new Date(now.getTime() + (18 + (i - 11) * 4) * 3600 * 1000);
    } else {
      dueAt = new Date(createdAt.getTime() + reqType.defaultSlaHours * 3600 * 1000);
    }

    const wasFormalized =
      status === RequestStatus.FORMALIZADA_FABRICA ||
      status === RequestStatus.AGUARDANDO_FABRICA ||
      status === RequestStatus.RETORNO_FABRICA ||
      status === RequestStatus.CONCLUIDA ||
      status === RequestStatus.RECUSADA_FABRICA;

    const lastFormalizedAt = wasFormalized
      ? new Date(createdAt.getTime() + 2.5 * 3600 * 1000)
      : null;

    const hasFactoryReply =
      status === RequestStatus.RETORNO_FABRICA ||
      status === RequestStatus.CONCLUIDA ||
      status === RequestStatus.RECUSADA_FABRICA;

    // Tempo de resposta simulado variando por fábrica para enriquecer o gráfico gerencial
    const factoryLatencyBase = [4, 14, 7, 19][i % 4]!;
    const lastFactoryReplyAt =
      hasFactoryReply && lastFormalizedAt
        ? new Date(lastFormalizedAt.getTime() + (factoryLatencyBase + (i % 5)) * 3600 * 1000)
        : null;

    const completedAt =
      status === RequestStatus.CONCLUIDA
        ? new Date(
            (lastFactoryReplyAt?.getTime() ?? createdAt.getTime()) + (2 + (i % 4)) * 3600 * 1000
          )
        : null;
    const canceledAt =
      status === RequestStatus.CANCELADA
        ? new Date(createdAt.getTime() + 5 * 3600 * 1000)
        : null;

    const request = await prisma.request.create({
      data: {
        protocol,
        typeId: reqType.id,
        factoryId: factory.id,
        sellerId: seller.id,
        createdById: i % 7 === 0 ? natalia.id : seller.id,
        assigneeId: assignee?.id ?? null,
        clientName,
        orderNumber: `PED-${year}-${4100 + seq}`,
        title: `${reqType.name} — ${clientName}`,
        description: `Solicitação de ${reqType.name.toLowerCase()} para o cliente ${clientName} na fábrica ${factory.name}. Favor validar disponibilidade e retornar com confirmação formal.`,
        priority,
        status,
        origin: i % 7 === 0 ? RequestOrigin.ADMINISTRATIVO : RequestOrigin.PORTAL,
        dueAt,
        lastFormalizedAt,
        lastFactoryReplyAt,
        hasUnreadFactoryReply: status === RequestStatus.RETORNO_FABRICA,
        factoryReplyCount: hasFactoryReply ? 1 : 0,
        completedAt,
        canceledAt,
        cancelReason:
          status === RequestStatus.CANCELADA
            ? "Cliente desistiu da alteração após conferência de estoque."
            : null,
        refusalReason:
          status === RequestStatus.RECUSADA_FABRICA
            ? "Pedido já faturado e expedido pela fábrica; sem possibilidade de alteração."
            : null,
        createdAt,
      },
    });

    // Evento CRIADA
    await prisma.requestEvent.create({
      data: {
        requestId: request.id,
        authorId: request.createdById,
        type: RequestEventType.CRIADA,
        afterData: { status: RequestStatus.NOVA, protocol },
        comment: "Solicitação aberta na Central TBME.",
        createdAt,
      },
    });

    if (assignee) {
      await prisma.requestEvent.create({
        data: {
          requestId: request.id,
          authorId: assignee.id,
          type: RequestEventType.RESPONSAVEL_ALTERADO,
          afterData: { assigneeId: assignee.id, assigneeName: assignee.name },
          comment: `Atribuída a ${assignee.name}.`,
          isInternal: true,
          createdAt: new Date(createdAt.getTime() + 15 * 60 * 1000),
        },
      });
    }

    if (status !== RequestStatus.NOVA) {
      await prisma.requestEvent.create({
        data: {
          requestId: request.id,
          authorId: assignee?.id ?? natalia.id,
          type: RequestEventType.STATUS_ALTERADO,
          beforeData: { status: RequestStatus.NOVA },
          afterData: { status },
          comment:
            status === RequestStatus.CONCLUIDA
              ? "Fábrica confirmou o ajuste e pedido foi atualizado."
              : status === RequestStatus.AGUARDANDO_VENDEDOR
                ? "Favor confirmar grade correta dos tamanhos M e G com o cliente."
                : "Atualização de andamento registrada.",
          createdAt: new Date(createdAt.getTime() + 2 * 3600 * 1000),
        },
      });
    }

    // Comentário interno e público em algumas solicitações
    if (i % 3 === 0) {
      await prisma.requestEvent.create({
        data: {
          requestId: request.id,
          authorId: natalia.id,
          type: RequestEventType.COMENTARIO,
          comment: "Conferido histórico do pedido no portal da fábrica; aguardando retorno do analista.",
          isInternal: true,
          createdAt: new Date(createdAt.getTime() + 3 * 3600 * 1000),
        },
      });
    }

    // EmailLog de formalização para solicitações já formalizadas/aguardando fábrica/retorno/concluídas
    if (wasFormalized && lastFormalizedAt) {
      const outboundMsgId = `<tbme-${protocol.toLowerCase()}-seed@central.tbme.local>`;
      await prisma.emailLog.create({
        data: {
          requestId: request.id,
          direction: EmailDirection.OUTBOUND,
          fromAddress: "Central TBME <noreply@tbme.local>",
          to: factory.formalizationEmail,
          replyTo: `respostas+${protocol}@central.tbme.local`,
          subject: `[TBME] ${protocol} — ${reqType.name} | Cliente ${clientName}`,
          body: `Formalização da solicitação ${protocol} referente ao pedido PED-${year}-${4100 + seq} (${clientName}).`,
          status: EmailStatus.SIMULADO_DEV,
          providerId: outboundMsgId,
          createdAt: lastFormalizedAt,
        },
      });

      if (status === RequestStatus.RETORNO_FABRICA && lastFactoryReplyAt) {
        const replyMsgId = `<factory-reply-${seq}@fabrica-demo.local>`;
        const replyText =
          seq % 2 === 0
            ? `Olá equipe TBME, confirmamos o ajuste solicitado no pedido PED-${year}-${4100 + seq} (${clientName}). Nova previsão de faturamento liberada para próxima terça-feira.`
            : `Prezado administrativo, validamos o pedido PED-${year}-${4100 + seq} (${clientName}). Podemos atender parcialmente a grade solicitada — favor confirmar com o vendedor se segue com 80% no tamanho M.`;

        await prisma.emailLog.create({
          data: {
            requestId: request.id,
            direction: EmailDirection.INBOUND,
            fromAddress: factory.formalizationEmail,
            to: `respostas+${protocol}@central.tbme.local`,
            inReplyTo: outboundMsgId,
            subject: `Re: [TBME] ${protocol} — ${reqType.name} | Cliente ${clientName}`,
            body: replyText,
            status: EmailStatus.RECEBIDO,
            providerId: replyMsgId,
            createdAt: lastFactoryReplyAt,
          },
        });

        await prisma.inboundEmail.create({
          data: {
            messageId: replyMsgId,
            fromAddress: factory.formalizationEmail,
            fromName: factory.name,
            toAddress: `respostas+${protocol}@central.tbme.local`,
            subject: `Re: [TBME] ${protocol} — ${reqType.name} | Cliente ${clientName}`,
            bodyText: replyText,
            inReplyTo: outboundMsgId,
            matchedBy: "REPLY_TO_TOKEN",
            status: InboundEmailStatus.MATCHED,
            disposition:
              seq % 2 === 0
                ? FactoryReplyDisposition.APROVADO
                : FactoryReplyDisposition.APROVADO_COM_RESSALVA,
            requestId: request.id,
            receivedAt: lastFactoryReplyAt,
            processedAt: lastFactoryReplyAt,
          },
        });

        await prisma.requestEvent.create({
          data: {
            requestId: request.id,
            authorId: null,
            type: RequestEventType.RETORNO_FABRICA,
            afterData: {
              fromAddress: factory.formalizationEmail,
              matchedBy: "REPLY_TO_TOKEN",
              disposition:
                seq % 2 === 0 ? "APROVADO" : "APROVADO_COM_RESSALVA",
            },
            comment: `Retorno recebido de ${factory.formalizationEmail}:\n${replyText}`,
            isInternal: false,
            createdAt: lastFactoryReplyAt,
          },
        });
      }
    }

    // Anexo de exemplo nas 5 primeiras solicitações
    if (i < 5) {
      const storageKey = `requests/${request.id}/comprovante-pedido-${seq}.txt`;
      const content = Buffer.from(
        `Comprovante de Pedido TBME\nProtocolo: ${protocol}\nCliente: ${clientName}\nFábrica: ${factory.name}\nPedido: PED-${year}-${4100 + seq}\n`,
        "utf-8"
      );
      const fullPath = path.join(storageDir, storageKey);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content);

      await prisma.attachment.create({
        data: {
          requestId: request.id,
          originalName: `comprovante-pedido-${seq}.txt`,
          mimeType: "text/plain",
          size: content.length,
          storageKey,
          authorId: seller.id,
        },
      });
    }
  }

  // E-mails recebidos sem protocolo identificado (para demonstrar triagem manual)
  await prisma.inboundEmail.createMany({
    data: [
      {
        messageId: `<unmatched-malwee-01@fabrica-demo.local>`,
        fromAddress: "pedidos.malwee@fabrica-demo.local",
        fromName: "Atendimento Comercial Malwee",
        toAddress: "respostas@central.tbme.local",
        subject: "Retorno sobre alteração de grade — Lojas Primavera",
        bodyText:
          "Bom dia pessoal da TBME! Referente ao pedido da Lojas Primavera que vocês mandaram ontem, conseguimos segurar o faturamento até amanhã às 14h para ajustar os tamanhos P e M. Aguardamos confirmação final.",
        status: InboundEmailStatus.UNMATCHED,
        receivedAt: new Date(now.getTime() - 45 * 60 * 1000),
      },
      {
        messageId: `<unmatched-teka-02@fabrica-demo.local>`,
        fromAddress: "comercial.teka@fabrica-demo.local",
        fromName: "Mesa de Pedidos Teka",
        toAddress: "respostas@central.tbme.local",
        subject: "Posição de entrega — Casa & Conforto Enxovais",
        bodyText:
          "Olá! A transportadora confirmou coleta do pedido da Casa & Conforto para quinta-feira pela manhã. Caso precisem alterar o endereço de entrega, avisar ainda hoje.",
        status: InboundEmailStatus.UNMATCHED,
        receivedAt: new Date(now.getTime() - 120 * 60 * 1000),
      },
    ],
    skipDuplicates: true,
  });

  // Atualiza sequência anual de protocolo
  await prisma.protocolSequence.upsert({
    where: { year },
    update: { lastNumber: statusesPool.length },
    create: { year, lastNumber: statusesPool.length },
  });

  // Notificações iniciais
  await prisma.notification.createMany({
    data: [
      {
        userId: natalia.id,
        type: "FILA_INFO",
        title: "Central TBME pronta para operação",
        message: "Você possui solicitações na fila compartilhada aguardando acompanhamento.",
      },
      {
        userId: thiago.id,
        type: "GESTAO_ALERTA",
        title: "Atenção a prazos vencidos",
        message: "Há solicitações com SLA vencido no painel da gestão.",
      },
    ],
  });

  await prisma.auditLog.create({
    data: {
      userId: thiago.id,
      action: "SEED_INITIALIZED",
      entity: "System",
      details: { requestsCreated: statusesPool.length },
    },
  });

  console.log(`[seed] Concluído com sucesso! (${statusesPool.length} solicitações criadas)`);
}

main()
  .catch((e) => {
    console.error("[seed] Erro:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
