import type { ApiErrorBody, One, Page } from '../types/api';
import type {
  AuthUser,
  ForumCategory,
  ForumComment,
  ForumEntityType,
  ForumTopic,
  ForumTopicDetail,
} from '../types/forum';
import { ApiClientError } from './apiClient';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    let code = 'internal_error';
    let message = `Permintaan gagal (${res.status}).`;
    try {
      const body = (await res.json()) as Partial<ApiErrorBody>;
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    } catch {
      // keep default
    }
    throw new ApiClientError(res.status, code, message);
  }

  return (await res.json()) as T;
}

// --- Auth ---

export async function fetchMe(): Promise<{ user: AuthUser | null; dbConfigured: boolean; googleEnabled: boolean }> {
  const res = await requestJson<{ data: AuthUser | null; db_configured?: boolean; google_enabled?: boolean }>(
    '/api/auth/me'
  );
  return { user: res.data, dbConfigured: res.db_configured !== false, googleEnabled: res.google_enabled === true };
}

export async function signup(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<AuthUser> {
  const res = await requestJson<One<AuthUser>>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function login(payload: { email: string; password: string }): Promise<AuthUser> {
  const res = await requestJson<One<AuthUser>>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function logout(): Promise<void> {
  await requestJson('/api/auth/logout', { method: 'POST' });
}

// --- Forum ---

export interface ForumTopicsQuery {
  category?: ForumCategory | '';
  entity_type?: ForumEntityType | '';
  entity_id?: string;
  q?: string;
  limit?: number;
  offset?: number;
}

export async function getForumTopics(params: ForumTopicsQuery = {}): Promise<Page<ForumTopic>> {
  const sp = new URLSearchParams();
  if (params.category) sp.set('category', params.category);
  if (params.entity_type) sp.set('entity_type', params.entity_type);
  if (params.entity_id) sp.set('entity_id', params.entity_id);
  if (params.q && params.q.trim().length >= 2) sp.set('q', params.q.trim());
  sp.set('limit', String(params.limit ?? 20));
  sp.set('offset', String(params.offset ?? 0));
  return requestJson<Page<ForumTopic>>(`/api/forum/topics?${sp.toString()}`);
}

export async function createForumTopic(payload: {
  title: string;
  body: string;
  category: ForumCategory;
  entity_type?: ForumEntityType | null;
  entity_id?: string | null;
  entity_label?: string | null;
}): Promise<ForumTopic> {
  const res = await requestJson<One<ForumTopic>>('/api/forum/topics', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function getForumTopicDetail(id: string): Promise<ForumTopicDetail> {
  const res = await requestJson<One<ForumTopicDetail>>(
    `/api/forum/topics/${encodeURIComponent(id)}`
  );
  return res.data;
}

export async function deleteForumTopic(id: string): Promise<void> {
  await requestJson(`/api/forum/topics/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function createForumComment(topicId: string, body: string): Promise<ForumComment> {
  const res = await requestJson<One<ForumComment>>(
    `/api/forum/topics/${encodeURIComponent(topicId)}/comments`,
    {
      method: 'POST',
      body: JSON.stringify({ body }),
    }
  );
  return res.data;
}

export async function deleteForumComment(topicId: string, commentId: string): Promise<void> {
  await requestJson(
    `/api/forum/topics/${encodeURIComponent(topicId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' }
  );
}
