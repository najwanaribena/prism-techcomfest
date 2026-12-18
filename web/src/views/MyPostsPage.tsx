'use client';

import { useState } from 'react';
import { ArrowBigUp, MessageSquare, Plus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useApiQuery } from '../hooks/useApi';
import { getForumTopics, toggleTopicVote } from '../services/webApi';
import { goToAuth } from '../services/router';
import type { ForumTopic } from '../types/forum';
import { ComposerDialog, FeedPostCard } from './ForumPage';
import {
  Button,
  EmptyState,
  ErrorPanel,
  PageHeader,
  PageSkeleton,
  PaginationBar,
  Section,
  SkeletonRows,
} from '../components/ui';
import { cn } from '@/lib/utils';

type TabMode = 'mine' | 'voted';

export function MyPostsPage() {
  const { user, loading } = useAuth();
  const [tab, setTab] = useState<TabMode>('mine');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(20);
  const [composerOpen, setComposerOpen] = useState(false);
  const [voteOverrides, setVoteOverrides] = useState<Record<string, { voted: boolean; count: number }>>({});

  const listQuery = useApiQuery(
    () =>
      getForumTopics({
        mine: tab === 'mine',
        voted: tab === 'voted',
        sort: 'newest',
        limit,
        offset,
      }),
    [tab, limit, offset, user?.id],
    Boolean(user)
  );

  if (loading) return <PageSkeleton />;

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title="Postingan saya" />
        <Section>
          <EmptyState
            title="Belum masuk"
            description="Masuk untuk melihat topik yang Anda buat atau dukung."
            action={<Button onClick={() => goToAuth('masuk')}>Masuk</Button>}
          />
        </Section>
      </div>
    );
  }

  const handleVoteTopic = async (topic: ForumTopic) => {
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
        title="Postingan saya"
        actions={
          <Button size="sm" onClick={() => setComposerOpen(true)}>
            <Plus />
            Topik baru
          </Button>
        }
      />

      <div className="mb-4 inline-flex items-center rounded-lg border bg-card p-0.5 shadow-2xs">
        <button
          type="button"
          onClick={() => {
            setTab('mine');
            setOffset(0);
          }}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
            tab === 'mine' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <MessageSquare className="size-3.5" aria-hidden="true" />
          Topik saya
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('voted');
            setOffset(0);
          }}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
            tab === 'voted' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <ArrowBigUp className="size-4" aria-hidden="true" />
          Didukung
        </button>
      </div>

      {listQuery.loading ? (
        <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
          <SkeletonRows rows={4} />
        </div>
      ) : listQuery.error ? (
        <div className="rounded-xl border bg-card p-5 shadow-xs">
          <ErrorPanel error={listQuery.error} onRetry={listQuery.reload} />
        </div>
      ) : topics.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-xs">
          <EmptyState
            title={tab === 'mine' ? 'Belum ada postingan' : 'Belum ada topik yang didukung'}
            description={
              tab === 'mine'
                ? 'Topik yang Anda buat di forum akan muncul di sini.'
                : 'Topik yang Anda beri dukungan di forum akan muncul di sini.'
            }
            action={
              tab === 'mine' ? (
                <Button size="sm" onClick={() => setComposerOpen(true)}>
                  Topik baru
                </Button>
              ) : undefined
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

      <ComposerDialog open={composerOpen} onOpenChange={setComposerOpen} initialEntity={null} />
    </div>
  );
}
