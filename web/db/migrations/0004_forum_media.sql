-- Penyimpanan gambar untuk forum + dukungan kategori/entitas realisasi + batas body lebih panjang.

CREATE TABLE IF NOT EXISTS forum_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  size_bytes INT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_forum_images_uploader ON forum_images (uploader_id, created_at DESC);

ALTER TABLE forum_topics DROP CONSTRAINT IF EXISTS forum_topics_category_check;
ALTER TABLE forum_topics
  ADD CONSTRAINT forum_topics_category_check
  CHECK (category IN ('umum', 'instansi', 'tender', 'rup', 'realisasi', 'penyedia'));

ALTER TABLE forum_topics DROP CONSTRAINT IF EXISTS forum_topics_entity_type_check;
ALTER TABLE forum_topics
  ADD CONSTRAINT forum_topics_entity_type_check
  CHECK (entity_type IS NULL OR entity_type IN ('instansi', 'tender', 'rup', 'realisasi', 'penyedia'));

ALTER TABLE forum_topics DROP CONSTRAINT IF EXISTS forum_topics_body_check;
ALTER TABLE forum_topics
  ADD CONSTRAINT forum_topics_body_check
  CHECK (char_length(trim(body)) BETWEEN 10 AND 12000);

ALTER TABLE forum_comments DROP CONSTRAINT IF EXISTS forum_comments_body_check;
ALTER TABLE forum_comments
  ADD CONSTRAINT forum_comments_body_check
  CHECK (char_length(trim(body)) BETWEEN 2 AND 4000);
