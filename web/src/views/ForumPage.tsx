'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowBigUp,
  Clock,
  Flame,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Reply,
  Search,
  Share2,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../hooks/useAuth';
import { useApiQuery, useDebouncedValue } from '../hooks/useApi';
import { ApiClientError } from '../services/apiClient';
import { formatDateWib, formatNumber, formatRelativeTimeId } from '../services/formatters';
import { buildPath, navigateTo } from '../services/router';
import {
  createForumComment,
  createForumTopic,
  deleteForumComment,
  deleteForumTopic,
  getForumTopicDetail,
  getForumTopics,
  toggleCommentVote,
  toggleTopicVote,
} from '../services/webApi';
import {
  FORUM_CATEGORY_OPTIONS,
  type ForumCategory,
  type ForumComment,
  type ForumEntityType,
  type ForumSort,
  type ForumTopic,
} from '../types/forum';
import {
  extractForumImages,
  extractPrismLinks,
  stripForumMarkdown,
  type PrismLinkRef,
} from '../lib/prism-links';
import { ForumEditor } from '../components/ForumEditor';
import { ForumMarkdown } from '../components/ForumMarkdown';
import { PrismLinkEmbed } from '../components/PrismLinkEmbed';
import {
  Button,
  EmptyState,
  ErrorPanel,
  Input,
  PageHeader,
  PageSkeleton,
  PaginationBar,
  SkeletonRows,
  Tag,
} from '../components/ui';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Label } from '../components/ui/label';
import { Avatar, AvatarFallback, AvatarImage } from '../components/ui/avatar';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/ui/collapsible';
import { cn } from '@/lib/utils';

const ENTITY_LABEL: Record<ForumEntityType, string> = {
  instansi: 'Instansi',
  tender: 'Tender',
  rup: 'RUP',
  realisasi: 'Realisasi',
  penyedia: 'Penyedia',
};

function categoryLabel(cat: ForumCategory): string {
  return FORUM_CATEGORY_OPTIONS.find((c) => c.value === cat)?.label ?? cat;
}

/** Marks posts by seeded example accounts (DEMO / SYNTHETIC DATA), so they are never read as real discussion. */
function DemoTag() {
  return (
    <span
      title="Akun dan diskusi contoh untuk demo, bukan pengguna sungguhan"
      className="shrink-0 rounded border px-1 py-px text-[10px] font-medium leading-none text-muted-foreground"
    >
      Contoh
    </span>
  );
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

function shareTopicUrl(topicId: string) {
  const url = `${window.location.origin}${buildPath('forum', topicId)}`;
  void navigator.clipboard
    ?.writeText(url)
    .then(() => toast.success('Tautan disalin'))
    .catch(() => toast.info(url));
}

export function ForumPage({ topicId, params }: { topicId: string | null; params: URLSearchParams }) {
  if (topicId) return <ForumTopicDetailView topicId={topicId} />;
  return <ForumFeedView params={params} />;
}

/* ------------------------------------------------------------------------------------------ */
/* Feed (Reddit / X / Threads style)                                                          */
/* ------------------------------------------------------------------------------------------ */

const SORT_OPTIONS: Array<{ value: ForumSort; label: string; icon: typeof Clock }> = [
  { value: 'newest', label: 'Terbaru', icon: Clock },
  { value: 'popular', label: 'Populer', icon: Flame },
  { value: 'active', label: 'Aktif', icon: TrendingUp },
];

function ForumFeedView({ params }: { params: URLSearchParams }) {
  const { user, openAuthModal } = useAuth();
  const [category, setCategory] = useState<string>('all');
  const [sort, setSort] = useState<ForumSort>('newest');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const debouncedQ = useDebouncedValue(q, 300);

  // Optimistic local vote overrides keyed by topic id
  const [voteOverrides, setVoteOverrides] = useState<Record<string, { voted: boolean; count: number }>>({});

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
    () =>
      getForumTopics({
        category: category === 'all' ? '' : (category as ForumCategory),
        q: debouncedQ,
        sort,
        limit,
        offset,
      }),
    [category, debouncedQ, sort, limit, offset]
  );

  const isDbMissing = listQuery.error?.status === 503 || listQuery.error?.code === 'db_not_configured';

  const openComposer = () => {
    if (!user) {
      openAuthModal('login', 'Masuk dulu untuk membuat topik.');
      return;
    }
    setComposerOpen(true);
  };

  const handleVoteTopic = async (topic: ForumTopic) => {
    if (!user) {
      openAuthModal('login', 'Masuk untuk memberi dukungan.');
      return;
    }
    const cur = voteOverrides[topic.id] ?? { voted: topic.voted_by_me, count: topic.vote_count };
    const optimistic = {
      voted: !cur.voted,
      count: Math.max(0, cur.count + (cur.voted ? -1 : 1)),
    };
    setVoteOverrides((prev) => ({ ...prev, [topic.id]: optimistic }));
    try {
      const res = await toggleTopicVote(topic.id);
      setVoteOverrides((prev) => ({ ...prev, [topic.id]: { voted: res.voted, count: res.vote_count } }));
    } catch {
      setVoteOverrides((prev) => ({ ...prev, [topic.id]: cur }));
    }
  };

  const topics = listQuery.data?.data ?? [];

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Forum"
        actions={
          <Button size="sm" onClick={openComposer}>
            <Plus />
            Topik baru
          </Button>
        }
      />

      {/* Quick composer bar (ala X / Threads) */}
      <button
        type="button"
        onClick={openComposer}
        className="mb-4 flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left shadow-xs transition-colors hover:border-primary/40 hover:bg-muted/30"
      >
        <Avatar className="size-8 shrink-0">
          <AvatarImage src={user?.avatar_url ?? undefined} alt="" referrerPolicy="no-referrer" />
          <AvatarFallback className="bg-blue-50 text-xs font-medium text-primary dark:bg-blue-950/60">
            {user ? initials(user.name) : '?'}
          </AvatarFallback>
        </Avatar>
        <span className="flex-1 text-sm text-muted-foreground">
          {user ? 'Bagikan temuan, gambar, atau tautan data…' : 'Masuk untuk mulai berdiskusi…'}
        </span>
        <span className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground">Tulis</span>
      </button>

      {/* Sort + Search */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center rounded-lg border bg-card p-0.5 shadow-2xs">
          {SORT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = sort === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setSort(opt.value);
                  setOffset(0);
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                  active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Cari diskusi"
            aria-label="Cari diskusi"
            className="h-8 bg-background pl-8.5 text-xs"
          />
        </div>
      </div>

      {/* Category pills */}
      <div className="mb-4 flex items-center gap-1.5 overflow-x-auto pb-1">
        {[{ value: 'all', label: 'Semua' }, ...FORUM_CATEGORY_OPTIONS].map((o) => {
          const active = category === o.value;
          return (
            <button
              key={o.value}
              type="button"
              onClick={() => {
                setCategory(o.value);
                setOffset(0);
              }}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                active
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground'
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>

      {/* Feed stream */}
      {listQuery.loading ? (
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <SkeletonRows rows={5} />
        </div>
      ) : isDbMissing ? (
        <div className="rounded-xl border bg-card shadow-xs">
          <EmptyState title="Forum belum aktif" description="Database forum belum terhubung di server ini." />
        </div>
      ) : listQuery.error ? (
        <div className="rounded-xl border bg-card p-5 shadow-xs">
          <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
        </div>
      ) : topics.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-xs">
          <EmptyState
            icon={<MessageSquare className="size-5" aria-hidden="true" />}
            title="Belum ada diskusi"
            description="Mulai topik pertama tentang data pengadaan."
            action={
              <Button size="sm" onClick={openComposer}>
                Topik baru
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-3">
          {topics.map((t) => {
            const vote = voteOverrides[t.id] ?? { voted: t.voted_by_me, count: t.vote_count };
            return (
              <FeedPostCard
                key={t.id}
                topic={t}
                voted={vote.voted}
                voteCount={vote.count}
                onToggleVote={() => void handleVoteTopic(t)}
              />
            );
          })}

          {listQuery.data!.meta.total > limit && (
            <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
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
            </div>
          )}
        </div>
      )}

      <ComposerDialog
        open={composerOpen}
        onOpenChange={setComposerOpen}
        initialEntity={
          initialNew && paramEntityType && paramEntityId
            ? { type: paramEntityType, id: paramEntityId, label: paramEntityLabel }
            : null
        }
      />
    </div>
  );
}

export function FeedPostCard({
  topic,
  voted,
  voteCount,
  onToggleVote,
}: {
  topic: ForumTopic;
  voted: boolean;
  voteCount: number;
  onToggleVote: () => void;
}) {
  const { preview } = useMemo(() => stripForumMarkdown(topic.body), [topic.body]);
  const images = useMemo(() => extractForumImages(topic.body, 4), [topic.body]);
  const primaryEmbed: PrismLinkRef | null = useMemo(() => {
    const inBody = extractPrismLinks(topic.body, 1)[0];
    if (inBody) return inBody;
    if (topic.entity_type && topic.entity_id) {
      return {
        type: topic.entity_type,
        id: topic.entity_id,
        raw: `/${topic.entity_type}/${topic.entity_id}`,
      };
    }
    return null;
  }, [topic.body, topic.entity_type, topic.entity_id]);

  const openThread = () => navigateTo('forum', topic.id);

  return (
    <article className="rounded-xl border bg-card p-4 shadow-xs transition-colors hover:border-border/80 sm:p-5">
      {/* Post header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Avatar className="size-7 shrink-0">
            <AvatarImage src={topic.author_avatar_url ?? undefined} alt="" referrerPolicy="no-referrer" />
            <AvatarFallback className="bg-blue-50 text-[11px] font-medium text-primary dark:bg-blue-950/60">
              {initials(topic.author_name)}
            </AvatarFallback>
          </Avatar>
          <span className="truncate font-medium text-foreground">{topic.author_name}</span>
          {topic.author_is_demo && <DemoTag />}
          <span>·</span>
          <time dateTime={topic.created_at} title={formatDateWib(topic.created_at, true)} className="shrink-0">
            {formatRelativeTimeId(topic.created_at)}
          </time>
        </div>
        <Tag tone="blue">{categoryLabel(topic.category)}</Tag>
      </div>

      {/* Clickable title & text excerpt */}
      <button type="button" onClick={openThread} className="mt-2.5 block w-full text-left">
        <h3 className="text-[16px] leading-snug font-semibold text-foreground hover:text-primary">{topic.title}</h3>
        {preview && <p className="mt-1.5 line-clamp-3 text-sm leading-relaxed text-foreground/80">{preview}</p>}
      </button>

      {/* Inline image preview(s) */}
      {images.length > 0 && (
        <button
          type="button"
          onClick={openThread}
          className={cn(
            'mt-3 grid w-full gap-1.5 overflow-hidden rounded-xl border bg-muted/20',
            images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          )}
        >
          {images.slice(0, 2).map((src, idx) => (
            <div key={src} className="relative overflow-hidden bg-muted/30">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt=""
                loading="lazy"
                className={cn(
                  'w-full object-cover',
                  images.length === 1 ? 'max-h-80 object-contain' : 'h-44'
                )}
              />
              {idx === 1 && images.length > 2 && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-base font-semibold text-white">
                  +{images.length - 2}
                </div>
              )}
            </div>
          ))}
        </button>
      )}

      {/* Rich PRISM entity embed card right in the feed */}
      {primaryEmbed && (
        <div className="mt-3">
          <PrismLinkEmbed link={primaryEmbed} />
        </div>
      )}

      {/* Action bar (Reddit / X / Threads style) */}
      <div className="mt-3.5 flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
        <button
          type="button"
          onClick={onToggleVote}
          aria-pressed={voted}
          className={cn(
            'inline-flex h-8 items-center gap-1 rounded-full border px-3 font-medium transition-colors tabular-nums',
            voted
              ? 'border-primary/40 bg-primary/10 text-primary'
              : 'border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
          )}
        >
          <ArrowBigUp className={cn('size-4', voted && 'fill-primary')} aria-hidden="true" />
          <span>{formatNumber(voteCount)}</span>
        </button>

        <button
          type="button"
          onClick={openThread}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-muted/50 px-3 font-medium text-muted-foreground transition-colors tabular-nums hover:bg-muted hover:text-foreground"
        >
          <MessageSquare className="size-3.5" aria-hidden="true" />
          <span>{formatNumber(topic.comment_count)}</span>
        </button>

        <button
          type="button"
          onClick={() => shareTopicUrl(topic.id)}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Bagikan tautan"
        >
          <Share2 className="size-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Bagikan</span>
        </button>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------------------------------ */
/* Composer Dialog                                                                            */
/* ------------------------------------------------------------------------------------------ */

export function ComposerDialog({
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
  const [detectedLinks, setDetectedLinks] = useState<PrismLinkRef[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!initialEntity) return;
    setEntityType(initialEntity.type);
    setEntityId(initialEntity.id);
    setEntityLabel(initialEntity.label);
    setCategory(initialEntity.type);
  }, [initialEntity?.type, initialEntity?.id, initialEntity?.label]); // eslint-disable-line react-hooks/exhaustive-deps

  const linked = Boolean(entityType && entityId.trim());
  const autoEntity = !linked ? (detectedLinks[0] ?? null) : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (body.trim().length < 10) {
      setError('Isi diskusi minimal 10 karakter.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const resolvedType = linked ? (entityType as ForumEntityType) : (autoEntity?.type ?? null);
      const resolvedId = linked ? entityId.trim() : (autoEntity?.id ?? null);
      const resolvedLabel = linked ? entityLabel.trim() || null : null;
      const created = await createForumTopic({
        title,
        body,
        category: category === 'umum' && resolvedType ? resolvedType : category,
        entity_type: resolvedType,
        entity_id: resolvedId,
        entity_label: resolvedLabel,
      });
      setTitle('');
      setBody('');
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Topik baru</DialogTitle>
          </DialogHeader>

          {linked ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-blue-50 px-3 py-2 text-sm dark:bg-blue-950/50">
              <span className="flex min-w-0 items-center gap-2">
                <Link2 className="size-4 shrink-0 text-primary" />
                <span className="truncate">
                  {entityLabel || `${ENTITY_LABEL[entityType as ForumEntityType]} ${entityId}`}
                </span>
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
            <Input
              id="topic-title"
              required
              minLength={5}
              maxLength={160}
              placeholder="Tulis judul singkat"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="topic-body">Isi</Label>
            <ForumEditor id="topic-body" value={body} onChange={setBody} onDetectedLinks={setDetectedLinks} />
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

          {!linked && !autoEntity && (
            <Collapsible>
              <CollapsibleTrigger className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
                <Link2 className="size-3.5" />
                Tautkan ke data (opsional)
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-2 grid gap-2 sm:grid-cols-2">
                <Select
                  value={entityType || 'none'}
                  onValueChange={(v) => setEntityType(v === 'none' ? '' : (v as ForumEntityType))}
                >
                  <SelectTrigger className="w-full" aria-label="Jenis data">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Pilih jenis</SelectItem>
                    <SelectItem value="instansi">Instansi (kode K/L/PD)</SelectItem>
                    <SelectItem value="tender">Tender (OCID)</SelectItem>
                    <SelectItem value="rup">RUP (kode RUP)</SelectItem>
                    <SelectItem value="realisasi">Realisasi (kode paket)</SelectItem>
                    <SelectItem value="penyedia">Penyedia (ID)</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={entityId}
                  onChange={(e) => setEntityId(e.target.value)}
                  disabled={!entityType}
                  placeholder="Kode, mis. D142"
                  aria-label="Kode"
                />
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

/* ------------------------------------------------------------------------------------------ */
/* Thread Detail View (Threaded replies + Upvotes)                                            */
/* ------------------------------------------------------------------------------------------ */

function ForumTopicDetailView({ topicId }: { topicId: string }) {
  const { user, openAuthModal } = useAuth();
  const detailQuery = useApiQuery(() => getForumTopicDetail(topicId), [topicId]);

  const [reply, setReply] = useState('');
  const [posting, setPosting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [replyingTo, setReplyingTo] = useState<{ id: string; authorName: string } | null>(null);
  const [nestedReply, setNestedReply] = useState('');
  const [postingNested, setPostingNested] = useState(false);

  const [topicVote, setTopicVote] = useState<{ voted: boolean; count: number } | null>(null);
  const [commentVotes, setCommentVotes] = useState<Record<string, { voted: boolean; count: number }>>({});

  useEffect(() => {
    setTopicVote(null);
    setCommentVotes({});
    setReplyingTo(null);
  }, [topicId]);

  const back = { label: 'Forum', onClick: () => navigateTo('forum') };

  if (detailQuery.loading) return <PageSkeleton />;
  if (detailQuery.error || !detailQuery.data) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Topik" back={back} />
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const topic = detailQuery.data;
  const isOwner = user?.id === topic.author_id;
  const effectiveTopicVote = topicVote ?? { voted: topic.voted_by_me, count: topic.vote_count };

  // Build 2-level thread structure: top-level comments + all nested replies grouped under their root parent.
  const commentById = new Map(topic.comments.map((c) => [c.id, c]));
  const rootIdOf = (c: ForumComment): string => {
    let cur: ForumComment | undefined = c;
    let guard = 0;
    while (cur?.parent_id && commentById.has(cur.parent_id) && guard < 10) {
      cur = commentById.get(cur.parent_id);
      guard++;
    }
    return cur?.id ?? c.id;
  };
  const topComments = topic.comments.filter((c) => !c.parent_id || !commentById.has(c.parent_id));
  const repliesByRoot = new Map<string, ForumComment[]>();
  for (const c of topic.comments) {
    if (c.parent_id && commentById.has(c.parent_id)) {
      const root = rootIdOf(c);
      const list = repliesByRoot.get(root) ?? [];
      list.push(c);
      repliesByRoot.set(root, list);
    }
  }

  const handleToggleTopicVote = async () => {
    if (!user) {
      openAuthModal('login', 'Masuk untuk memberi dukungan.');
      return;
    }
    const prev = effectiveTopicVote;
    const optimistic = { voted: !prev.voted, count: Math.max(0, prev.count + (prev.voted ? -1 : 1)) };
    setTopicVote(optimistic);
    try {
      const res = await toggleTopicVote(topic.id);
      setTopicVote({ voted: res.voted, count: res.vote_count });
    } catch {
      setTopicVote(prev);
    }
  };

  const handleToggleCommentVote = async (c: ForumComment) => {
    if (!user) {
      openAuthModal('login', 'Masuk untuk memberi dukungan.');
      return;
    }
    const prev = commentVotes[c.id] ?? { voted: c.voted_by_me, count: c.vote_count };
    const optimistic = { voted: !prev.voted, count: Math.max(0, prev.count + (prev.voted ? -1 : 1)) };
    setCommentVotes((m) => ({ ...m, [c.id]: optimistic }));
    try {
      const res = await toggleCommentVote(topic.id, c.id);
      setCommentVotes((m) => ({ ...m, [c.id]: { voted: res.voted, count: res.vote_count } }));
    } catch {
      setCommentVotes((m) => ({ ...m, [c.id]: prev }));
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    setReplyError(null);
    setPosting(true);
    try {
      await createForumComment(topic.id, reply);
      setReply('');
      detailQuery.reload();
    } catch (err) {
      setReplyError(err instanceof ApiClientError ? err.message : 'Gagal mengirim balasan.');
    } finally {
      setPosting(false);
    }
  };

  const handleNestedReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyingTo) return;
    setPostingNested(true);
    try {
      await createForumComment(topic.id, nestedReply, replyingTo.id);
      setNestedReply('');
      setReplyingTo(null);
      detailQuery.reload();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Gagal mengirim balasan.');
    } finally {
      setPostingNested(false);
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
    <div className="mx-auto max-w-2xl">
      <PageHeader
        back={back}
        eyebrow={<Tag tone="blue">{categoryLabel(topic.category)}</Tag>}
        title={topic.title}
        actions={
          isOwner ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={deleting}
              onClick={handleDeleteTopic}
              className="text-destructive hover:text-destructive"
            >
              <Trash2 />
              Hapus
            </Button>
          ) : undefined
        }
      />

      {/* Main post */}
      <article className="rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
          <Avatar className="size-8">
            <AvatarImage src={topic.author_avatar_url ?? undefined} alt="" referrerPolicy="no-referrer" />
            <AvatarFallback className="bg-blue-50 text-xs font-medium text-primary dark:bg-blue-950/60">
              {initials(topic.author_name)}
            </AvatarFallback>
          </Avatar>
          <div>
            <div className="flex items-center gap-1.5 font-medium text-foreground">
              {topic.author_name}
              {topic.author_is_demo && <DemoTag />}
            </div>
            <time dateTime={topic.created_at}>{formatDateWib(topic.created_at, true)}</time>
          </div>
        </div>

        <ForumMarkdown content={topic.body} className="mt-4" />

        {topic.entity_type &&
          topic.entity_id &&
          !extractPrismLinks(topic.body).some(
            (l) => l.type === topic.entity_type && l.id === topic.entity_id
          ) && (
            <div className="mt-4">
              <PrismLinkEmbed
                link={{
                  type: topic.entity_type,
                  id: topic.entity_id,
                  raw: `/${topic.entity_type}/${topic.entity_id}`,
                }}
              />
            </div>
          )}

        {/* Action bar */}
        <div className="mt-5 flex items-center gap-2 border-t pt-3.5 text-xs">
          <button
            type="button"
            onClick={() => void handleToggleTopicVote()}
            aria-pressed={effectiveTopicVote.voted}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-full border px-3 font-medium transition-colors tabular-nums',
              effectiveTopicVote.voted
                ? 'border-primary/40 bg-primary/10 text-primary'
                : 'border-transparent bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            <ArrowBigUp className={cn('size-4', effectiveTopicVote.voted && 'fill-primary')} aria-hidden="true" />
            <span>{formatNumber(effectiveTopicVote.count)}</span>
          </button>

          <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-muted/50 px-3 font-medium text-muted-foreground tabular-nums">
            <MessageSquare className="size-3.5" aria-hidden="true" />
            <span>{formatNumber(topic.comments.length)}</span>
          </span>

          <button
            type="button"
            onClick={() => shareTopicUrl(topic.id)}
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Share2 className="size-3.5" aria-hidden="true" />
            Bagikan
          </button>
        </div>
      </article>

      {/* Main reply box right below post (X / Threads style) */}
      <div className="mt-4 rounded-xl border bg-card p-4 shadow-xs">
        {!user ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
            <span>Masuk untuk membalas.</span>
            <Button size="sm" onClick={() => openAuthModal('login', 'Masuk untuk ikut berkomentar.')}>
              Masuk
            </Button>
          </div>
        ) : (
          <form onSubmit={handleReply} className="space-y-2.5">
            <ForumEditor
              value={reply}
              onChange={setReply}
              compact
              minRows={3}
              maxLength={4000}
              placeholder="Tulis balasan…"
            />
            {replyError && <p className="text-sm text-destructive">{replyError}</p>}
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={posting || reply.trim().length < 2}>
                {posting && <Loader2 className="animate-spin" />}
                Balas
              </Button>
            </div>
          </form>
        )}
      </div>

      {/* Threaded comments */}
      {topComments.length > 0 && (
        <div className="mt-6 space-y-4">
          <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {formatNumber(topic.comments.length)} balasan
          </h2>
          <ul className="space-y-4">
            {topComments.map((c) => {
              const children = repliesByRoot.get(c.id) ?? [];
              const cVote = commentVotes[c.id] ?? { voted: c.voted_by_me, count: c.vote_count };
              return (
                <li key={c.id} className="rounded-xl border bg-card p-4 shadow-2xs">
                  <CommentRow
                    comment={c}
                    voted={cVote.voted}
                    voteCount={cVote.count}
                    isOwner={user?.id === c.author_id}
                    onVote={() => void handleToggleCommentVote(c)}
                    onReply={() => {
                      if (!user) {
                        openAuthModal('login', 'Masuk untuk membalas.');
                        return;
                      }
                      setReplyingTo({ id: c.id, authorName: c.author_name });
                      setNestedReply('');
                    }}
                    onDelete={() => void handleDeleteComment(c.id)}
                  />

                  {/* Nested replies with vertical thread rail */}
                  {children.length > 0 && (
                    <ul className="mt-3 ml-3.5 space-y-3 border-l-2 border-border/70 pl-4">
                      {children.map((child) => {
                        const chVote = commentVotes[child.id] ?? {
                          voted: child.voted_by_me,
                          count: child.vote_count,
                        };
                        const parentComment = child.parent_id ? commentById.get(child.parent_id) : null;
                        return (
                          <li key={child.id}>
                            <CommentRow
                              comment={child}
                              replyToName={
                                parentComment && parentComment.id !== c.id ? parentComment.author_name : undefined
                              }
                              voted={chVote.voted}
                              voteCount={chVote.count}
                              isOwner={user?.id === child.author_id}
                              onVote={() => void handleToggleCommentVote(child)}
                              onReply={() => {
                                if (!user) {
                                  openAuthModal('login', 'Masuk untuk membalas.');
                                  return;
                                }
                                setReplyingTo({ id: child.id, authorName: child.author_name });
                                setNestedReply('');
                              }}
                              onDelete={() => void handleDeleteComment(child.id)}
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {/* Inline nested reply box */}
                  {replyingTo && (replyingTo.id === c.id || children.some((ch) => ch.id === replyingTo.id)) && (
                    <form
                      onSubmit={handleNestedReply}
                      className="mt-3 ml-3.5 space-y-2 border-l-2 border-primary/40 pl-4"
                    >
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>
                          Membalas <span className="font-medium text-foreground">{replyingTo.authorName}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setReplyingTo(null)}
                          className="text-muted-foreground hover:text-foreground"
                          aria-label="Batal balas"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                      <ForumEditor
                        value={nestedReply}
                        onChange={setNestedReply}
                        compact
                        minRows={2}
                        maxLength={4000}
                        placeholder={`Balas ${replyingTo.authorName}…`}
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button type="button" variant="ghost" size="sm" onClick={() => setReplyingTo(null)}>
                          Batal
                        </Button>
                        <Button type="submit" size="sm" disabled={postingNested || nestedReply.trim().length < 2}>
                          {postingNested && <Loader2 className="animate-spin" />}
                          Balas
                        </Button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

function CommentRow({
  comment,
  replyToName,
  voted,
  voteCount,
  isOwner,
  onVote,
  onReply,
  onDelete,
}: {
  comment: ForumComment;
  replyToName?: string;
  voted: boolean;
  voteCount: number;
  isOwner: boolean;
  onVote: () => void;
  onReply: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group/c">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <Avatar className="size-6 shrink-0">
            <AvatarImage src={comment.author_avatar_url ?? undefined} alt="" referrerPolicy="no-referrer" />
            <AvatarFallback className="bg-blue-50 text-[10px] font-medium text-primary dark:bg-blue-950/60">
              {initials(comment.author_name)}
            </AvatarFallback>
          </Avatar>
          <span className="truncate font-medium text-foreground">{comment.author_name}</span>
          {comment.author_is_demo && <DemoTag />}
          {replyToName && (
            <span className="truncate text-[11px] text-muted-foreground">→ {replyToName}</span>
          )}
          <span>·</span>
          <time dateTime={comment.created_at} title={formatDateWib(comment.created_at, true)} className="shrink-0">
            {formatRelativeTimeId(comment.created_at)}
          </time>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={onDelete}
            className="text-muted-foreground opacity-0 transition-opacity group-hover/c:opacity-100 hover:text-destructive focus:opacity-100"
            aria-label="Hapus komentar"
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>

      <ForumMarkdown content={comment.body} compact className="mt-1.5 pl-8" />

      <div className="mt-2 flex items-center gap-3 pl-8 text-xs text-muted-foreground">
        <button
          type="button"
          onClick={onVote}
          aria-pressed={voted}
          className={cn(
            'inline-flex items-center gap-1 font-medium transition-colors tabular-nums',
            voted ? 'text-primary' : 'hover:text-foreground'
          )}
        >
          <ArrowBigUp className={cn('size-4', voted && 'fill-primary')} aria-hidden="true" />
          {voteCount > 0 && <span>{formatNumber(voteCount)}</span>}
        </button>
        <button
          type="button"
          onClick={onReply}
          className="inline-flex items-center gap-1 font-medium transition-colors hover:text-foreground"
        >
          <Reply className="size-3.5" aria-hidden="true" />
          Balas
        </button>
      </div>
    </div>
  );
}
