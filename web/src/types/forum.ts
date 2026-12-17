export interface AuthUser {
  id: string;
  name: string;
  email: string;
  created_at: string;
}

export type ForumCategory = 'umum' | 'instansi' | 'tender' | 'rup' | 'penyedia';
export type ForumEntityType = 'instansi' | 'tender' | 'rup' | 'penyedia';

export interface ForumTopic {
  id: string;
  author_id: string;
  author_name: string;
  title: string;
  body: string;
  category: ForumCategory;
  entity_type: ForumEntityType | null;
  entity_id: string | null;
  entity_label: string | null;
  comment_count: number;
  created_at: string;
  updated_at: string;
}

export interface ForumComment {
  id: string;
  topic_id: string;
  author_id: string;
  author_name: string;
  body: string;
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
  { value: 'penyedia', label: 'Penyedia' },
];
