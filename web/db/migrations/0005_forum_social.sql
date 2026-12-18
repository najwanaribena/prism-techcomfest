-- Dukungan (upvote) untuk topik & komentar, serta balasan berantai (threaded replies).

ALTER TABLE forum_comments
  ADD COLUMN IF NOT EXISTS parent_id UUID REFERENCES forum_comments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS idx_forum_comments_parent
  ON forum_comments (parent_id)
  WHERE parent_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS forum_topic_votes (
  topic_id UUID NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (topic_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_forum_topic_votes_user
  ON forum_topic_votes (user_id);

CREATE TABLE IF NOT EXISTS forum_comment_votes (
  comment_id UUID NOT NULL REFERENCES forum_comments(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
