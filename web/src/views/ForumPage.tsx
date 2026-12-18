'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, Link2, Loader2, MessageSquare, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import { ApiClientError } from '../services/apiClient';
import { formatDateWib, formatNumber } from '../services/formatters';
import { navigateTo } from '../services/router';
import {
  createForumComment,
  createForumTopic,
  deleteForumComment,
  deleteForumTopic,
  getForumTopicDetail,
  getForumTopics,
} from '../services/webApi';
import { FORUM_CATEGORY_OPTIONS, type ForumCategory, type ForumEntityType } from '../types/forum';
import { Button, EmptyState, ErrorPanel, Input, PageHeader, PageSkeleton, PaginationBar, SkeletonRows, Tag } from '../components/ui';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '../components/ui/toggle-group';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Avatar, AvatarFallback } from '../components/ui/avatar';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import { toast } from 'sonner';

const ENTITY_LABEL: Record<ForumEntityType, string> = {
  instansi: 'Instansi',
  tender: 'Tender',
  rup: 'RUP',
  penyedia: 'Penyedia',
};

function categoryLabel(cat: ForumCategory): string {
  return FORUM_CATEGORY_OPTIONS.find((c) => c.value === cat)?.label ?? cat;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

function Author({ name, date }: { name: string; date: string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <Avatar className="size-6">
        <AvatarFallback className="bg-blue-50 text-[10px] font-medium text-primary dark:bg-blue-950/60">{initials(name)}</AvatarFallback>
      </Avatar>
      <span className="font-medium text-foreground">{name}</span>
      <span>·</span>
      <span>{formatDateWib(date, true)}</span>
    </div>
  );
}

export function ForumPage({ topicId, params }: { topicId: string | null; params: URLSearchParams }) {
  if (topicId) return <ForumTopicDetailView topicId={topicId} />;
  return <ForumListView params={params} />;
}

function ForumListView({ params }: { params: URLSearchParams }) {
  const { user, openAuthModal } = useAuth();
  const [category, setCategory] = useState<string>('all');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const debouncedQ = useDebouncedValue(q, 300);

  const initialNew = params.get('new') === '1';
  const paramEntityType = (params.get('entity_type') as ForumEntityType | null) ?? null;
  const paramEntityId = params.get('entity_id') ?? '';
  const paramEntityLabel = params.get('entity_label') ?? '';

  const [composerOpen, setComposerOpen] = useState(false);

  useEffect(() => {
    if (!initialNew) return;
    if (user) setComposerOpen(true);
  }, [initialNew, user]);

  const listQuery = useApiQuery(
    () => getForumTopics({ category: category === 'all' ? '' : (category as ForumCategory), q: debouncedQ, limit, offset }),
    [category, debouncedQ, limit, offset]
  );
  const isDbMissing = listQuery.error?.status === 503 || listQuery.error?.code === 'db_not_configured';

  const openComposer = () => {
    if (!user) {
      openAuthModal('login', 'Masuk dulu untuk membuat topik.');
      return;
    }
    setComposerOpen(true);
  };

  return (
    <div>
      <PageHeader
        title="Forum"
        description="Diskusikan data pengadaan dengan bahasa netral. Semua orang bisa membaca."
        actions={
          <Button onClick={openComposer}>
            <Plus />
            Topik baru
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={category}
          onValueChange={(v) => {
            if (!v) return;
            setCategory(v);
            setOffset(0);
          }}
          className="bg-background"
        >
          <ToggleGroupItem value="all" className="px-3">
            Semua
          </ToggleGroupItem>
          {FORUM_CATEGORY_OPTIONS.map((o) => (
            <ToggleGroupItem key={o.value} value={o.value} className="px-3">
              {o.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="relative max-w-xs min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Cari topik"
            aria-label="Cari topik"
            className="bg-background pl-9"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {listQuery.loading ? (
          <SkeletonRows rows={5} />
        ) : isDbMissing ? (
          <EmptyState title="Forum belum aktif" description="Database forum belum terhubung di server ini. Halaman data tetap bisa dipakai." />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : (listQuery.data?.data.length ?? 0) === 0 ? (
          <EmptyState
            icon={<MessageSquare className="size-5" aria-hidden="true" />}
            title="Belum ada topik"
            description="Mulai diskusi pertama tentang data pengadaan."
            action={
              <Button size="sm" onClick={openComposer}>
                Buat topik
              </Button>
            }
          />
        ) : (
          <>
            <ul className="divide-y">
              {listQuery.data!.data.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => navigateTo('forum', t.id)}
                    className="flex w-full items-start justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-muted/40"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="font-medium">{t.title}</div>
                      <p className="line-clamp-1 text-sm text-muted-foreground">{t.body}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Tag tone="blue">{categoryLabel(t.category)}</Tag>
                        {t.entity_type && t.entity_id && (
                          <span className="inline-flex items-center gap-1">
                            <Link2 className="size-3" />
                            {t.entity_label ?? `${ENTITY_LABEL[t.entity_type]} ${t.entity_id}`}
                          </span>
                        )}
                        <span>
                          {t.author_name} · {formatDateWib(t.created_at)}
                        </span>
                      </div>
                    </div>
                    <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-sm text-muted-foreground tabular-nums">
                      <MessageSquare className="size-4" aria-hidden="true" />
                      {formatNumber(t.comment_count)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <PaginationBar
              total={listQuery.data!.meta.total}
              limit={limit}
              offset={offset}
              onChangeOffset={setOffset}
              onChangeLimit={(next) => {
                setLimit(next);
                setOffset(0);
              }}
            />
          </>
        )}
      </div>

      <ComposerDialog
        open={composerOpen}
        onOpenChange={setComposerOpen}
        initialEntity={initialNew && paramEntityType && paramEntityId ? { type: paramEntityType, id: paramEntityId, label: paramEntityLabel } : null}
      />
    </div>
  );
}

function ComposerDialog({
  open,
  onOpenChange,
  initialEntity,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialEntity: { type: ForumEntityType; id: string; label: string } | null;
}) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<ForumCategory>(initialEntity?.type ?? 'umum');
  const [entityType, setEntityType] = useState<ForumEntityType | ''>(initialEntity?.type ?? '');
  const [entityId, setEntityId] = useState(initialEntity?.id ?? '');
  const [entityLabel, setEntityLabel] = useState(initialEntity?.label ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialEntity) return;
    setEntityType(initialEntity.type);
    setEntityId(initialEntity.id);
    setEntityLabel(initialEntity.label);
    setCategory(initialEntity.type);
  }, [initialEntity?.type, initialEntity?.id, initialEntity?.label]); // eslint-disable-line react-hooks/exhaustive-deps

  const linked = entityType && entityId.trim();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await createForumTopic({
        title,
        body,
        category,
        entity_type: linked ? (entityType as ForumEntityType) : null,
        entity_id: linked ? entityId.trim() : null,
        entity_label: linked ? entityLabel.trim() || null : null,
      });
      onOpenChange(false);
      toast.success('Topik diterbitkan');
      navigateTo('forum', created.id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal membuat topik.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Topik baru</DialogTitle>
            <DialogDescription>Tulis pertanyaan atau pengamatan berdasarkan data.</DialogDescription>
          </DialogHeader>

          {linked ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm dark:bg-blue-950/50">
              <span className="flex min-w-0 items-center gap-2">
                <Link2 className="size-4 shrink-0 text-primary" />
                <span className="truncate">{entityLabel || `${ENTITY_LABEL[entityType as ForumEntityType]} ${entityId}`}</span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setEntityType('');
                  setEntityId('');
                  setEntityLabel('');
                }}
                aria-label="Lepas tautan"
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="topic-title">Judul</Label>
            <Input id="topic-title" required minLength={5} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="topic-body">Isi</Label>
            <Textarea id="topic-body" required minLength={10} maxLength={4000} rows={5} value={body} onChange={(e) => setBody(e.target.value)} className="min-h-28" />
          </div>
          <div className="space-y-1.5">
            <Label>Kategori</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as ForumCategory)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FORUM_CATEGORY_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {!linked && (
            <Collapsible>
              <CollapsibleTrigger className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
                <Link2 className="size-3.5" />
                Tautkan ke data (opsional)
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 grid gap-2 sm:grid-cols-2">
                <Select value={entityType || 'none'} onValueChange={(v) => setEntityType(v === 'none' ? '' : (v as ForumEntityType))}>
                  <SelectTrigger className="w-full" aria-label="Jenis data">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Pilih jenis</SelectItem>
                    <SelectItem value="instansi">Instansi (kode K/L/PD)</SelectItem>
                    <SelectItem value="tender">Tender (OCID)</SelectItem>
                    <SelectItem value="rup">RUP (kode RUP)</SelectItem>
                    <SelectItem value="penyedia">Penyedia (ID)</SelectItem>
                  </SelectContent>
                </Select>
                <Input value={entityId} onChange={(e) => setEntityId(e.target.value)} disabled={!entityType} placeholder="Kode, mis. D142" aria-label="Kode" />
              </CollapsibleContent>
            </Collapsible>
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              Terbitkan
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ForumTopicDetailView({ topicId }: { topicId: string }) {
  const { user, openAuthModal } = useAuth();
  const detailQuery = useApiQuery(() => getForumTopicDetail(topicId), [topicId]);
  const [reply, setReply] = useState('');
  const [posting, setPosting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const back = { label: 'Forum', onClick: () => navigateTo('forum') };

  if (detailQuery.loading) return <PageSkeleton />;
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div>
        <PageHeader title="Topik" back={back} />
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const topic = detailQuery.data;
  const isOwner = user?.id === topic.author_id;

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    setReplyError(null);
    setPosting(true);
    try {
      await createForumComment(topic.id, reply);
      setReply('');
      detailQuery.reload();
    } catch (err) {
      setReplyError(err instanceof ApiClientError ? err.message : 'Gagal mengirim komentar.');
    } finally {
      setPosting(false);
    }
  };

  const handleDeleteTopic = async () => {
    if (!window.confirm('Hapus topik ini beserta semua komentarnya?')) return;
    setDeleting(true);
    try {
      await deleteForumTopic(topic.id);
      toast.success('Topik dihapus');
      navigateTo('forum');
    } catch {
      setDeleting(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!window.confirm('Hapus komentar ini?')) return;
    await deleteForumComment(topic.id, commentId);
    detailQuery.reload();
  };

  return (
    <div className="max-w-3xl">
      <PageHeader
        back={back}
        eyebrow={<Tag tone="blue">{categoryLabel(topic.category)}</Tag>}
        title={topic.title}
        actions={
          isOwner ? (
            <Button variant="ghost" size="sm" disabled={deleting} onClick={handleDeleteTopic} className="text-destructive hover:text-destructive">
              <Trash2 />
              Hapus
            </Button>
          ) : undefined
        }
      />

      <article className="rounded-xl border bg-card p-5 shadow-xs">
        <Author name={topic.author_name} date={topic.created_at} />
        <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-wrap">{topic.body}</p>
        {topic.entity_type && topic.entity_id && (
          <button
            type="button"
            onClick={() => navigateTo(topic.entity_type!, topic.entity_id)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm hover:bg-muted/50"
          >
            <Link2 className="size-3.5 text-primary" />
            {topic.entity_label ?? `${ENTITY_LABEL[topic.entity_type]} ${topic.entity_id}`}
            <ArrowUpRight className="size-3.5 text-muted-foreground" />
          </button>
        )}
      </article>

      <h2 className="mt-8 mb-3 text-sm font-semibold">{formatNumber(topic.comments.length)} komentar</h2>

      {topic.comments.length > 0 && (
        <ul className="space-y-4">
          {topic.comments.map((c) => (
            <li key={c.id} className="group/c">
              <div className="flex items-center justify-between gap-2">
                <Author name={c.author_name} date={c.created_at} />
                {user?.id === c.author_id && (
                  <button
                    type="button"
                    onClick={() => handleDeleteComment(c.id)}
                    className="text-muted-foreground opacity-0 transition-opacity group-hover/c:opacity-100 hover:text-destructive focus:opacity-100"
                    aria-label="Hapus komentar"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
              <p className="mt-1.5 pl-8 text-sm leading-relaxed whitespace-pre-wrap">{c.body}</p>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 rounded-xl border bg-card p-4 shadow-xs">
        {!user ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>Masuk untuk ikut berkomentar.</span>
            <Button size="sm" onClick={() => openAuthModal('login', 'Masuk untuk ikut berkomentar.')}>
              Masuk
            </Button>
          </div>
        ) : (
          <form onSubmit={handleReply} className="space-y-2.5">
            <Textarea
              rows={3}
              required
              minLength={2}
              maxLength={2000}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Tulis komentar"
              aria-label="Tulis komentar"
            />
            {replyError && <p className="text-sm text-destructive">{replyError}</p>}
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={posting}>
                {posting && <Loader2 className="animate-spin" />}
                Kirim
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
