'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  Loader2,
  Quote,
} from 'lucide-react';
import { toast } from 'sonner';
import { ApiClientError } from '../services/apiClient';
import { uploadForumImage } from '../services/webApi';
import { extractPrismLinks, type PrismLinkRef } from '../lib/prism-links';
import { ForumMarkdown } from './ForumMarkdown';
import { PrismLinkEmbed } from './PrismLinkEmbed';
import { cn } from '@/lib/utils';

export function ForumEditor({
  id,
  value,
  onChange,
  placeholder = 'Tulis isi diskusi… (bisa tempel gambar atau tautan PRISM)',
  minRows = 6,
  maxLength = 12000,
  compact = false,
  onDetectedLinks,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  minRows?: number;
  maxLength?: number;
  compact?: boolean;
  onDetectedLinks?: (links: PrismLinkRef[]) => void;
}) {
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const detectedLinks = useMemo(() => {
    const links = extractPrismLinks(value, 4);
    return links;
  }, [value]);

  const onDetectedRef = useRef(onDetectedLinks);
  onDetectedRef.current = onDetectedLinks;
  const linkKey = detectedLinks.map((l) => `${l.type}:${l.id}`).join(',');
  useEffect(() => {
    onDetectedRef.current?.(detectedLinks);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkKey]);

  const updateWithCursor = (nextText: string, selStart: number, selEnd: number) => {
    onChange(nextText);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(selStart, selEnd);
    });
  };

  const wrapSelection = (before: string, after: string, fallback: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end) || fallback;
    const next = value.slice(0, start) + before + selected + after + value.slice(end);
    updateWithCursor(next, start + before.length, start + before.length + selected.length);
  };

  const prefixLine = (prefix: string, fallback: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end) || fallback;
    const needsLeadingNewline = start > 0 && value[start - 1] !== '\n';
    const insertion = `${needsLeadingNewline ? '\n' : ''}${prefix}${selected}`;
    const next = value.slice(0, start) + insertion + value.slice(end);
    const cursorStart = start + (needsLeadingNewline ? 1 : 0) + prefix.length;
    updateWithCursor(next, cursorStart, cursorStart + selected.length);
  };

  const insertImageFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Berkas harus berupa gambar (PNG, JPG, WebP, atau GIF).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Ukuran gambar maksimal 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const uploaded = await uploadForumImage(file);
      const alt = file.name.replace(/\.[^.]+$/, '').replace(/[\[\]]/g, '').trim() || 'gambar';
      const el = textareaRef.current;
      const start = el?.selectionStart ?? value.length;
      const end = el?.selectionEnd ?? value.length;
      const prefix = start > 0 && value[start - 1] !== '\n' ? '\n\n' : '';
      const suffix = end < value.length && value[end] !== '\n' ? '\n\n' : '\n';
      const snippet = `${prefix}![${alt}](${uploaded.url})${suffix}`;
      const next = value.slice(0, start) + snippet + value.slice(end);
      updateWithCursor(next, start + snippet.length, start + snippet.length);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Gagal mengunggah gambar.');
    } finally {
      setUploading(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void insertImageFile(file);
          return;
        }
      }
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void insertImageFile(file);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key.toLowerCase() === 'b') {
      e.preventDefault();
      wrapSelection('**', '**', 'teks tebal');
    } else if (e.key.toLowerCase() === 'i') {
      e.preventDefault();
      wrapSelection('*', '*', 'teks miring');
    }
  };

  const toolBtn =
    'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40';

  return (
    <div className="space-y-2.5">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          'overflow-hidden rounded-lg border bg-background transition-colors focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30',
          dragging && 'border-primary ring-[3px] ring-primary/20'
        )}
      >
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-2 py-1.5">
          <div className="flex items-center gap-0.5 rounded-md bg-muted/60 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('write')}
              className={cn(
                'rounded px-2.5 py-1 font-medium transition-colors',
                tab === 'write' ? 'bg-background text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Tulis
            </button>
            <button
              type="button"
              onClick={() => setTab('preview')}
              className={cn(
                'rounded px-2.5 py-1 font-medium transition-colors',
                tab === 'preview' ? 'bg-background text-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              Pratinjau
            </button>
          </div>

          {tab === 'write' && (
            <div className="flex items-center gap-0.5">
              <button type="button" className={toolBtn} title="Tebal (Ctrl+B)" onClick={() => wrapSelection('**', '**', 'teks')}>
                <Bold className="size-3.5" />
              </button>
              <button type="button" className={toolBtn} title="Miring (Ctrl+I)" onClick={() => wrapSelection('*', '*', 'teks')}>
                <Italic className="size-3.5" />
              </button>
              {!compact && (
                <button type="button" className={toolBtn} title="Subjudul" onClick={() => prefixLine('## ', 'Subjudul')}>
                  <Heading2 className="size-3.5" />
                </button>
              )}
              <button type="button" className={toolBtn} title="Daftar" onClick={() => prefixLine('- ', 'Poin')}>
                <List className="size-3.5" />
              </button>
              <button type="button" className={toolBtn} title="Kutipan" onClick={() => prefixLine('> ', 'Kutipan')}>
                <Quote className="size-3.5" />
              </button>
              <button
                type="button"
                className={toolBtn}
                title="Tautan"
                onClick={() => wrapSelection('[', '](https://)', 'teks tautan')}
              >
                <Link2 className="size-3.5" />
              </button>
              <span className="mx-1 h-4 w-px bg-border" />
              <button
                type="button"
                className={cn(toolBtn, 'w-auto gap-1 px-2 text-xs')}
                title="Unggah gambar (PNG, JPG, WebP, GIF, maks 5 MB)"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
                <span className="hidden sm:inline">{uploading ? 'Mengunggah…' : 'Gambar'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void insertImageFile(file);
                }}
              />
            </div>
          )}
        </div>

        {/* Editor or Preview */}
        {tab === 'write' ? (
          <textarea
            ref={textareaRef}
            id={id}
            rows={minRows}
            maxLength={maxLength}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className={cn(
              'block w-full resize-y bg-transparent px-3.5 py-2.5 text-sm leading-relaxed outline-none placeholder:text-muted-foreground',
              compact ? 'min-h-24' : 'min-h-40'
            )}
          />
        ) : (
          <div className={cn('px-3.5 py-3', compact ? 'min-h-24' : 'min-h-40')}>
            {value.trim() ? (
              <ForumMarkdown content={value} compact={compact} />
            ) : (
              <p className="text-sm text-muted-foreground">Belum ada isi.</p>
            )}
          </div>
        )}
      </div>

      {/* Auto-detected PRISM link previews while writing */}
      {tab === 'write' && detectedLinks.length > 0 && (
        <div className="space-y-1.5">
          {detectedLinks.map((link) => (
            <PrismLinkEmbed key={`${link.type}:${link.id}`} link={link} />
          ))}
        </div>
      )}
    </div>
  );
}
