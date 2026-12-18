export interface AuthUser {
  id: string;
  name: string;
  email: string;
  created_at: string;
  has_password?: boolean;
  has_google?: boolean;
  avatar_url?: string | null;
}

export type ForumCategory = 'umum' | 'instansi' | 'tender' | 'rup' | 'realisasi' | 'penyedia';
export type ForumEntityType = 'instansi' | 'tender' | 'rup' | 'realisasi' | 'penyedia';

export type ForumSort = 'newest' | 'popular' | 'active';

export interface ForumTopic {
  id: string;
  author_id: string;
  author_name: string;
  author_avatar_url?: string | null;
  /** Seeded example account (DEMO / SYNTHETIC DATA): show a "Contoh" label. */
  author_is_demo?: boolean;
  title: string;
  body: string;
  category: ForumCategory;
  entity_type: ForumEntityType | null;
  entity_id: string | null;
  entity_label: string | null;
  comment_count: number;
  vote_count: number;
  voted_by_me: boolean;
  created_at: string;
  updated_at: string;
}

export interface ForumComment {
  id: string;
  topic_id: string;
  parent_id: string | null;
  author_id: string;
  author_name: string;
  author_avatar_url?: string | null;
  /** Seeded example account (DEMO / SYNTHETIC DATA): show a "Contoh" label. */
  author_is_demo?: boolean;
  body: string;
  vote_count: number;
  voted_by_me: boolean;
  created_at: string;
}

export interface ForumTopicDetail extends ForumTopic {
  comments: ForumComment[];
}

export const FORUM_CATEGORY_OPTIONS: Array<{ value: ForumCategory; label: string }> = [
  { value: 'umum', label: 'Umum' },
  { value: 'instansi', label: 'Instansi' },
  { value: 'tender', label: 'Tender' },
  { value: 'rup', label: 'Rencana RUP' },
  { value: 'realisasi', label: 'Realisasi' },
  { value: 'penyedia', label: 'Penyedia' },
];
