"use client";

import Link from "next/link";
import { Fragment } from "react";

const PROTOCOL_SPLIT_REGEX = /(\bTBME-\d{4}-\d{6}\b)/g;

function renderInlineFormatting(text: string) {
  // Primeiro separa negrito **...**, depois destaca protocolos clicáveis e código `...`
  const boldParts = text.split(/(\*\*[^*]+\*\*)/g);
  return boldParts.map((part, i) => {
    const isBold = part.startsWith("**") && part.endsWith("**");
    const content = isBold ? part.slice(2, -2) : part;

    const protoParts = content.split(PROTOCOL_SPLIT_REGEX);
    const rendered = protoParts.map((sub, j) => {
      if (/^TBME-\d{4}-\d{6}$/.test(sub)) {
        return (
          <Link
            key={`${i}-${j}`}
            href={`/solicitacoes/${sub}`}
            className="font-mono font-bold text-primary underline hover:text-primary/80"
          >
            {sub}
          </Link>
        );
      }
      const codeParts = sub.split(/(`[^`]+`|\*[^*\n]+\*)/g);
      return codeParts.map((c, k) => {
        if (c.startsWith("`") && c.endsWith("`")) {
          return (
            <code
              key={`${i}-${j}-${k}`}
              className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs text-slate-800"
            >
              {c.slice(1, -1)}
            </code>
          );
        }
        if (c.startsWith("*") && c.endsWith("*") && c.length > 2) {
          return (
            <em key={`${i}-${j}-${k}`} className="italic text-slate-600">
              {c.slice(1, -1)}
            </em>
          );
        }
        return <Fragment key={`${i}-${j}-${k}`}>{c}</Fragment>;
      });
    });

    return isBold ? (
      <strong key={i} className="font-semibold text-slate-900">
        {rendered}
      </strong>
    ) : (
      <Fragment key={i}>{rendered}</Fragment>
    );
  });
}

export function FormattedAgentText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 text-sm text-slate-700 leading-relaxed">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith("#### ")) {
          return (
            <h4 key={idx} className="text-sm font-bold text-slate-800 pt-1.5">
              {renderInlineFormatting(trimmed.slice(5))}
            </h4>
          );
        }
        if (trimmed.startsWith("### ")) {
          return (
            <h3 key={idx} className="text-base font-bold text-slate-900 pt-1">
              {renderInlineFormatting(trimmed.slice(4))}
            </h3>
          );
        }
        if (trimmed.startsWith("## ")) {
          return (
            <h2 key={idx} className="text-base font-bold text-slate-900 pt-1">
              {renderInlineFormatting(trimmed.slice(3))}
            </h2>
          );
        }
        if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={idx} className="flex gap-2 pl-1">
              <span className="text-primary font-bold">•</span>
              <span className="flex-1">{renderInlineFormatting(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineFormatting(trimmed)}</p>;
      })}
    </div>
  );
}
