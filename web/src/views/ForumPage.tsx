'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  Info,
  MessageSquare,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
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
import {
  FORUM_CATEGORY_OPTIONS,
  type ForumCategory,
  type ForumEntityType,
} from '../types/forum';
import {
  EmptyState,
  ErrorPanel,
  PaginationBar,
  SkeletonRows,
  Tag,
} from '../components/ui';

function entityTypeLabel(type: ForumEntityType): string {
  switch (type) {
    case 'instansi':
      return 'Instansi';
    case 'tender':
      return 'Tender';
    case 'rup':
      return 'RUP';
    case 'penyedia':
      return 'Penyedia';
  }
}

function categoryLabel(cat: ForumCategory): string {
  return FORUM_CATEGORY_OPTIONS.find((c) => c.value === cat)?.label ?? cat;
}

export function ForumPage({
  topicId,
  params,
}: {
  topicId: string | null;
  params: URLSearchParams;
}) {
  if (topicId) return <ForumTopicDetailView topicId={topicId} />;
  return <ForumListView params={params} />;
}

function ForumListView({ params }: { params: URLSearchParams }) {
  const { user, openAuthModal } = useAuth();
  const [category, setCategory] = useState<ForumCategory | ''>('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const limit = 20;
  const debouncedQ = useDebouncedValue(q, 300);

  const initialNew = params.get('new') === '1';
  const paramEntityType = (params.get('entity_type') as ForumEntityType | null) ?? null;
  const paramEntityId = params.get('entity_id') ?? '';
  const paramEntityLabel = params.get('entity_label') ?? '';

  const [composerOpen, setComposerOpen] = useState(initialNew);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [newCategory, setNewCategory] = useState<ForumCategory>(paramEntityType ?? 'umum');
  const [entityType, setEntityType] = useState<ForumEntityType | ''>(paramEntityType ?? '');
  const [entityId, setEntityId] = useState(paramEntityId);
  const [entityLabel, setEntityLabel] = useState(paramEntityLabel);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (initialNew && paramEntityId) {
      setComposerOpen(true);
      setEntityType(paramEntityType ?? '');
      setEntityId(paramEntityId);
      setEntityLabel(paramEntityLabel);
      setNewCategory(paramEntityType ?? 'umum');
    }
  }, [initialNew, paramEntityType, paramEntityId, paramEntityLabel]);

  const listQuery = useApiQuery(
    () => getForumTopics({ category, q: debouncedQ, limit, offset }),
    [category, debouncedQ, offset]
  );

  const isDbMissing =
    listQuery.error?.status === 503 || listQuery.error?.code === 'db_not_configured';

  const handleOpenComposer = () => {
    if (!user) {
      openAuthModal('login', 'Masuk terlebih dahulu untuk membuat topik diskusi baru.');
      return;
    }
    setComposerOpen((o) => !o);
    setFormError(null);
  };

  const handleCreateTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login', 'Silakan masuk untuk mengirim topik.');
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const created = await createForumTopic({
        title,
        body,
        category: newCategory,
        entity_type: entityType && entityId.trim() ? entityType : null,
        entity_id: entityType && entityId.trim() ? entityId.trim() : null,
        entity_label: entityType && entityId.trim() ? entityLabel.trim() || null : null,
      });
      setTitle('');
      setBody('');
      setEntityType('');
      setEntityId('');
      setEntityLabel('');
      setComposerOpen(false);
      navigateTo('forum', created.id);
    } catch (err) {
      setFormError(err instanceof ApiClientError ? err.message : 'Gagal membuat topik.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Forum Diskusi</h1>
          <p className="mt-1 text-sm text-slate-600">
            Ruang diskusi publik untuk membahas data pengadaan, instansi, tender, RUP, atau penyedia
            yang ada di PRISM.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenComposer}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Buat Topik
        </button>
      </div>

      {/* Neutral guidelines */}
      <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-xs leading-relaxed text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
        <p>
          Gunakan bahasa yang netral, santun, dan berbasis data publik. Forum ini bukan tempat
          menuduh pihak mana pun; seluruh pengunjung dapat membaca diskusi tanpa login.
        </p>
      </div>

      {/* Composer */}
      {composerOpen && (
        <section className="panel p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Buat topik diskusi baru</h2>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Batal
            </button>
          </div>

          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
              <span>Anda perlu masuk dengan akun PRISM untuk mengirim topik baru.</span>
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="rounded-md bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-700"
              >
                Masuk / Daftar
              </button>
            </div>
          ) : (
            <form onSubmit={handleCreateTopic} className="space-y-3.5">
              {formError && (
                <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                <div className="sm:col-span-8 space-y-1">
                  <label htmlFor="topic-title" className="block text-xs font-medium text-slate-700">
                    Judul topik
                  </label>
                  <input
                    id="topic-title"
                    type="text"
                    required
                    minLength={5}
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Pertanyaan soal rasio realisasi 2025 Kab. Tegal"
                    className="control-input w-full px-3"
                  />
                </div>
                <div className="sm:col-span-4 space-y-1">
                  <label
                    htmlFor="topic-category"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Kategori
                  </label>
                  <select
                    id="topic-category"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value as ForumCategory)}
                    className="control-input w-full px-2.5"
                  >
                    {FORUM_CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Optional linked entity */}
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-2">
                <div className="text-xs font-medium text-slate-700">
                  Tautkan ke data PRISM (opsional)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    value={entityType}
                    onChange={(e) => setEntityType(e.target.value as ForumEntityType | '')}
                    aria-label="Jenis entitas tertaut"
                    className="control-input px-2.5 text-xs"
                  >
                    <option value="">Tidak ditautkan</option>
                    <option value="instansi">Instansi (kode K/L/PD)</option>
                    <option value="tender">Tender (OCID)</option>
                    <option value="rup">Rencana RUP (kode RUP)</option>
                    <option value="penyedia">Penyedia (ID sumber)</option>
                  </select>
                  <input
                    type="text"
                    value={entityId}
                    onChange={(e) => setEntityId(e.target.value)}
                    disabled={!entityType}
                    placeholder="Kode / ID (mis. D142)"
                    aria-label="Kode entitas tertaut"
                    className="control-input px-3 text-xs disabled:opacity-50"
                  />
                  <input
                    type="text"
                    value={entityLabel}
                    onChange={(e) => setEntityLabel(e.target.value)}
                    disabled={!entityType}
                    placeholder="Nama singkat (opsional)"
                    aria-label="Label entitas tertaut"
                    className="control-input px-3 text-xs disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="topic-body" className="block text-xs font-medium text-slate-700">
                  Isi diskusi
                </label>
                <textarea
                  id="topic-body"
                  required
                  minLength={10}
                  maxLength={4000}
                  rows={4}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Jelaskan pengamatan, pertanyaan, atau konteks data yang ingin dibahas..."
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-3 focus:ring-blue-600/15"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setComposerOpen(false)}
                  className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-55"
                >
                  {submitting ? 'Mengirim…' : 'Terbitkan Topik'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group">
          <button
            type="button"
            onClick={() => {
              setCategory('');
              setOffset(0);
            }}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              category === ''
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            Semua
          </button>
          {FORUM_CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                setCategory(opt.value);
                setOffset(0);
              }}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                category === opt.value
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOffset(0);
            }}
            placeholder="Cari topik diskusi..."
            aria-label="Cari topik diskusi"
            className="control-input w-full pl-9 pr-3 text-xs"
          />
        </div>
      </div>

      {/* Topic list */}
      <div className="panel overflow-hidden">
        {listQuery.loading ? (
          <SkeletonRows rows={5} />
        ) : isDbMissing ? (
          <EmptyState
            title="Database forum belum terhubung"
            description={
              <>
                Isi variabel <code className="font-mono text-xs">DATABASE_URL</code> di{' '}
                <code className="font-mono text-xs">web/.env</code> dan jalankan{' '}
                <code className="font-mono text-xs">npm run db:migrate</code> untuk mengaktifkan
                akun dan forum diskusi. Semua halaman data pengadaan publik tetap bisa dibuka tanpa
                database web.
              </>
            }
          />
        ) : listQuery.error ? (
          <div className="p-5">
            <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
          </div>
        ) : (listQuery.data?.data.length ?? 0) === 0 ? (
          <EmptyState
            title="Belum ada topik diskusi"
            description="Jadilah yang pertama memulai diskusi tentang data pengadaan publik di sini."
            action={
              <button
                type="button"
                onClick={handleOpenComposer}
                className="rounded-md bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                Buat topik pertama
              </button>
            }
          />
        ) : (
          <>
            <div className="divide-y divide-slate-100">
              {listQuery.data!.data.map((t) => (
                <div
                  key={t.id}
                  onClick={() => navigateTo('forum', t.id)}
                  className="flex cursor-pointer flex-col gap-2 px-5 py-4 hover:bg-slate-50 transition-colors sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag tone="blue">{categoryLabel(t.category)}</Tag>
                      {t.entity_type && t.entity_id && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigateTo(t.entity_type!, t.entity_id);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200"
                        >
                          {entityTypeLabel(t.entity_type)}:{' '}
                          <span className="font-mono">{t.entity_id}</span>
                          {t.entity_label ? ` · ${t.entity_label}` : ''}
                        </button>
                      )}
                    </div>
                    <h2 className="text-sm font-semibold text-slate-900">{t.title}</h2>
                    <p className="line-clamp-2 text-xs text-slate-600">{t.body}</p>
                    <div className="text-[11px] text-slate-500">
                      Oleh <strong className="font-medium text-slate-700">{t.author_name}</strong> ·{' '}
                      {formatDateWib(t.created_at, true)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-xs text-slate-500 tabular-nums sm:pt-1">
                    <MessageSquare className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span>{formatNumber(t.comment_count)}</span>
                  </div>
                </div>
              ))}
            </div>
            <PaginationBar
              total={listQuery.data!.meta.total}
              limit={limit}
              offset={offset}
              onChangeOffset={setOffset}
            />
          </>
        )}
      </div>
    </div>
  );
}

function ForumTopicDetailView({ topicId }: { topicId: string }) {
  const { user, openAuthModal } = useAuth();
  const detailQuery = useApiQuery(() => getForumTopicDetail(topicId), [topicId]);
  const [reply, setReply] = useState('');
  const [posting, setPosting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (detailQuery.loading) {
    return (
      <div className="panel">
        <SkeletonRows rows={5} />
      </div>
    );
  }

  if (detailQuery.error || !detailQuery.data) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigateTo('forum')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke forum
        </button>
        <ErrorPanel error={detailQuery.error!} onRetry={detailQuery.reload} />
      </div>
    );
  }

  const topic = detailQuery.data;
  const isOwner = user?.id === topic.author_id;

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login', 'Masuk terlebih dahulu untuk mengirim komentar.');
      return;
    }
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
    if (!window.confirm('Hapus topik ini beserta seluruh komentarnya?')) return;
    setDeleting(true);
    try {
      await deleteForumTopic(topic.id);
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
    <div className="space-y-5 max-w-4xl">
      <button
        type="button"
        onClick={() => navigateTo('forum')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke forum
      </button>

      {/* Main post */}
      <article className="panel overflow-hidden">
        <div className="border-b border-slate-200 px-6 py-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Tag tone="blue">{categoryLabel(topic.category)}</Tag>
              {topic.entity_type && topic.entity_id && (
                <button
                  type="button"
                  onClick={() => navigateTo(topic.entity_type!, topic.entity_id)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                >
                  {entityTypeLabel(topic.entity_type)}: {topic.entity_label ?? topic.entity_id}
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </div>
            {isOwner && (
              <button
                type="button"
                disabled={deleting}
                onClick={handleDeleteTopic}
                className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Hapus topik
              </button>
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">{topic.title}</h1>
          <div className="text-xs text-slate-500">
            Ditulis oleh <strong className="font-medium text-slate-800">{topic.author_name}</strong>{' '}
            · {formatDateWib(topic.created_at, true)}
          </div>
        </div>
        <div className="px-6 py-5">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">{topic.body}</p>
        </div>
      </article>

      {/* Comments */}
      <section className="panel overflow-hidden">
        <div className="border-b border-slate-200 bg-slate-50 px-6 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Komentar ({formatNumber(topic.comments.length)})
          </h2>
        </div>

        {topic.comments.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500">
            Belum ada komentar. Bagikan tanggapan Anda di bawah.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {topic.comments.map((c) => (
              <li key={c.id} className="px-6 py-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div>
                    <strong className="font-semibold text-slate-900">{c.author_name}</strong>
                    <span className="ml-2 text-slate-500">{formatDateWib(c.created_at, true)}</span>
                  </div>
                  {user?.id === c.author_id && (
                    <button
                      type="button"
                      onClick={() => handleDeleteComment(c.id)}
                      className="text-slate-400 hover:text-red-600"
                      aria-label="Hapus komentar"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                  {c.body}
                </p>
              </li>
            ))}
          </ul>
        )}

        <div className="border-t border-slate-200 bg-slate-50 px-6 py-4">
          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <span>Masuk dengan akun PRISM untuk ikut berkomentar.</span>
              <button
                type="button"
                onClick={() => openAuthModal('login', 'Masuk untuk ikut berkomentar di topik ini.')}
                className="rounded-md bg-blue-600 px-3.5 py-2 font-medium text-white hover:bg-blue-700"
              >
                Masuk / Daftar
              </button>
            </div>
          ) : (
            <form onSubmit={handleReply} className="space-y-2.5">
              {replyError && (
                <div className="text-xs text-red-700">{replyError}</div>
              )}
              <textarea
                rows={3}
                required
                minLength={2}
                maxLength={2000}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Tulis komentar yang netral dan berbasis data..."
                aria-label="Tulis komentar"
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-3 focus:ring-blue-600/15"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={posting}
                  className="rounded-md bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-55"
                >
                  {posting ? 'Mengirim…' : 'Kirim Komentar'}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
