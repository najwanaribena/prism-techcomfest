'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { extractPrismLinks, parsePrismLink, type PrismLinkRef } from '../lib/prism-links';
import { navigateTo } from '../services/router';
import { PrismLinkEmbed } from './PrismLinkEmbed';
import { cn } from '@/lib/utils';

const FORUM_IMAGE_RE = /^!\[([^\]]*)\]\((\/api\/forum\/images\/[0-9a-f-]{36})\)$/i;
const INLINE_TOKEN_RE =
  /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`|\[[^\]]+\]\((?:https?:\/\/[^\s)]+|\/[^\s)]+)\)|https?:\/\/[^\s<>()[\]"']+|(?<=^|[\s(])\/(?:instansi|tender|rup|realisasi|penyedia)\/[^\s<>()[\]"']+)/gi;

function isSafeHref(href: string): boolean {
  return href.startsWith('/') || /^https?:\/\//i.test(href);
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const idx = match.index ?? 0;
    const token = match[0];
    if (idx > lastIndex) {
      nodes.push(<Fragment key={key++}>{text.slice(lastIndex, idx)}</Fragment>);
    }

    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-foreground">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key++} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.88em]">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m && isSafeHref(m[2]!)) {
        const label = m[1]!;
        const href = m[2]!;
        const prism = parsePrismLink(href);
        if (prism) {
          nodes.push(
            <button
              key={key++}
              type="button"
              onClick={() => navigateTo(prism.type, prism.id, prism.year ? { year: prism.year } : undefined)}
              className="font-medium text-primary hover:underline"
            >
              {label}
            </button>
          );
        } else {
          nodes.push(
            <a
              key={key++}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
            >
              {label}
              <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
            </a>
          );
        }
      } else {
        nodes.push(<Fragment key={key++}>{token}</Fragment>);
      }
    } else {
      const prism = parsePrismLink(token);
      if (prism) {
        nodes.push(
          <button
            key={key++}
            type="button"
            onClick={() => navigateTo(prism.type, prism.id, prism.year ? { year: prism.year } : undefined)}
            className="break-all font-medium text-primary hover:underline"
          >
            /{prism.type}/{prism.id}
          </button>
        );
      } else if (/^https?:\/\//i.test(token)) {
        const cleanUrl = token.replace(/[),.;:!?]+$/, '');
        const trailing = token.slice(cleanUrl.length);
        nodes.push(
          <Fragment key={key++}>
            <a
              href={cleanUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-primary hover:underline"
            >
              {cleanUrl}
            </a>
            {trailing}
          </Fragment>
        );
      } else {
        nodes.push(<Fragment key={key++}>{token}</Fragment>);
      }
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(<Fragment key={key++}>{text.slice(lastIndex)}</Fragment>);
  }
  return nodes;
}

type Block =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'image'; alt: string; url: string }
  | { kind: 'embed'; link: PrismLinkRef }
  | { kind: 'paragraph'; lines: string[] };

function parseBlocks(markdown: string): { blocks: Block[]; inlineEmbedKeys: Set<string> } {
  const rawLines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  const inlineEmbedKeys = new Set<string>();
  let i = 0;

  while (i < rawLines.length) {
    const line = rawLines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Standalone uploaded forum image
    const imgMatch = trimmed.match(FORUM_IMAGE_RE);
    if (imgMatch) {
      blocks.push({ kind: 'image', alt: imgMatch[1] || 'Gambar lampiran', url: imgMatch[2]! });
      i++;
      continue;
    }

    // Standalone PRISM link on its own line -> render inline as rich embed card
    if (!trimmed.includes(' ')) {
      const prism = parsePrismLink(trimmed);
      if (prism) {
        blocks.push({ kind: 'embed', link: prism });
        inlineEmbedKeys.add(`${prism.type}:${prism.id}`);
        i++;
        continue;
      }
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push({
        kind: 'heading',
        level: headingMatch[1]!.length as 1 | 2 | 3,
        text: headingMatch[2]!.trim(),
      });
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const lines: string[] = [];
      while (i < rawLines.length && rawLines[i]!.trim().startsWith('>')) {
        lines.push(rawLines[i]!.trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ kind: 'quote', lines });
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < rawLines.length && /^[-*]\s+/.test(rawLines[i]!.trim())) {
        items.push(rawLines[i]!.trim().replace(/^[-*]\s+/, ''));
        i++;
      }
      blocks.push({ kind: 'ul', items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < rawLines.length && /^\d+\.\s+/.test(rawLines[i]!.trim())) {
        items.push(rawLines[i]!.trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push({ kind: 'ol', items });
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (i < rawLines.length) {
      const cur = rawLines[i]!;
      const curTrim = cur.trim();
      if (
        !curTrim ||
        FORUM_IMAGE_RE.test(curTrim) ||
        /^#{1,3}\s+/.test(curTrim) ||
        curTrim.startsWith('>') ||
        /^[-*]\s+/.test(curTrim) ||
        /^\d+\.\s+/.test(curTrim) ||
        (!curTrim.includes(' ') && parsePrismLink(curTrim))
      ) {
        break;
      }
      paraLines.push(cur);
      i++;
    }
    if (paraLines.length > 0) {
      blocks.push({ kind: 'paragraph', lines: paraLines });
    }
  }

  return { blocks, inlineEmbedKeys };
}

export function ForumMarkdown({
  content,
  compact = false,
  excludeEntityKey,
  className,
}: {
  content: string;
  compact?: boolean;
  /** Optional "type:id" key already rendered externally so we don't duplicate its embed card. */
  excludeEntityKey?: string | null;
  className?: string;
}) {
  const [zoomSrc, setZoomSrc] = useState<{ url: string; alt: string } | null>(null);

  const { blocks, trailingEmbeds } = useMemo(() => {
    const parsed = parseBlocks(content);
    const allLinks = extractPrismLinks(content);
    const trailing = allLinks.filter((l) => {
      const k = `${l.type}:${l.id}`;
      return !parsed.inlineEmbedKeys.has(k) && k !== excludeEntityKey;
    });
    return { blocks: parsed.blocks, trailingEmbeds: trailing };
  }, [content, excludeEntityKey]);

  return (
    <>
      <div
        className={cn(
          'space-y-3 leading-relaxed break-words',
          compact ? 'text-sm' : 'text-[15px]',
          className
        )}
      >
        {blocks.map((block, idx) => {
          if (block.kind === 'heading') {
            const cls =
              block.level === 1
                ? 'text-lg font-semibold tracking-tight'
                : block.level === 2
                  ? 'text-base font-semibold tracking-tight'
                  : 'text-[15px] font-semibold';
            return (
              <h3 key={idx} className={cls}>
                {renderInline(block.text)}
              </h3>
            );
          }

          if (block.kind === 'quote') {
            return (
              <blockquote
                key={idx}
                className="border-l-2 border-primary/40 pl-3.5 text-muted-foreground italic"
              >
                {block.lines.map((l, li) => (
                  <p key={li}>{renderInline(l)}</p>
                ))}
              </blockquote>
            );
          }

          if (block.kind === 'ul') {
            return (
              <ul key={idx} className="list-disc space-y-1 pl-5">
                {block.items.map((item, ii) => (
                  <li key={ii}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          }

          if (block.kind === 'ol') {
            return (
              <ol key={idx} className="list-decimal space-y-1 pl-5">
                {block.items.map((item, ii) => (
                  <li key={ii}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          }

          if (block.kind === 'image') {
            return (
              <figure key={idx} className="my-2">
                <button
                  type="button"
                  onClick={() => setZoomSrc({ url: block.url, alt: block.alt })}
                  className="block overflow-hidden rounded-xl border bg-muted/20 transition-opacity hover:opacity-95"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={block.url}
                    alt={block.alt}
                    loading="lazy"
                    className={cn('max-w-full cursor-zoom-in object-contain', compact ? 'max-h-64' : 'max-h-[420px]')}
                  />
                </button>
              </figure>
            );
          }

          if (block.kind === 'embed') {
            return <PrismLinkEmbed key={idx} link={block.link} />;
          }

          return (
            <p key={idx} className="whitespace-pre-wrap">
              {block.lines.map((l, li) => (
                <Fragment key={li}>
                  {li > 0 && '\n'}
                  {renderInline(l)}
                </Fragment>
              ))}
            </p>
          );
        })}

        {trailingEmbeds.length > 0 && (
          <div className="space-y-2 pt-1">
            {trailingEmbeds.map((link) => (
              <PrismLinkEmbed key={`${link.type}:${link.id}`} link={link} />
            ))}
          </div>
        )}
      </div>

      {/* Simple image lightbox */}
      {zoomSrc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau gambar"
          onClick={() => setZoomSrc(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <button
            type="button"
            onClick={() => setZoomSrc(null)}
            aria-label="Tutup gambar"
            className="absolute top-4 right-4 flex size-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="size-5" />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={zoomSrc.url}
            alt={zoomSrc.alt}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  );
}
