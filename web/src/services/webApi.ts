import type { ApiErrorBody, One, Page } from '../types/api';
import type {
  AuthUser,
  ForumCategory,
  ForumComment,
  ForumEntityType,
  ForumSort,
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

export interface SignupResult {
  email: string;
  verificationRequired: boolean;
  resendAfterSeconds: number;
  user: AuthUser | null;
}

export async function signup(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<SignupResult> {
  const res = await requestJson<{
    data: {
      email: string;
      verification_required?: boolean;
      resend_after_seconds?: number;
      id?: string;
      name?: string;
      created_at?: string;
    };
  }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const d = res.data;
  if (d.verification_required) {
    return {
      email: d.email,
      verificationRequired: true,
      resendAfterSeconds: d.resend_after_seconds ?? 60,
      user: null,
    };
  }
  return {
    email: d.email,
    verificationRequired: false,
    resendAfterSeconds: 0,
    user: d.id ? { id: d.id, name: d.name ?? '', email: d.email, created_at: d.created_at ?? '' } : null,
  };
}

export async function verifyEmail(payload: { email: string; code: string }): Promise<AuthUser> {
  const res = await requestJson<One<AuthUser>>('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function resendVerification(payload: {
  email: string;
}): Promise<{ resendAfterSeconds: number }> {
  const res = await requestJson<{ data: { sent: boolean; resend_after_seconds: number } }>(
    '/api/auth/resend-verification',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return { resendAfterSeconds: res.data.resend_after_seconds ?? 60 };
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

export async function updateAccount(payload: {
  name?: string;
  current_password?: string;
  new_password?: string;
}): Promise<AuthUser> {
  const res = await requestJson<One<AuthUser>>('/api/auth/account', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.data;
}

export async function deleteAccount(confirmEmail: string): Promise<void> {
  await requestJson('/api/auth/account', {
    method: 'DELETE',
    body: JSON.stringify({ confirm_email: confirmEmail }),
  });
}

// --- Forum ---

export interface ForumTopicsQuery {
  category?: ForumCategory | '';
  entity_type?: ForumEntityType | '';
  entity_id?: string;
  q?: string;
  sort?: ForumSort;
  mine?: boolean;
  voted?: boolean;
  limit?: number;
  offset?: number;
}

export async function getForumTopics(params: ForumTopicsQuery = {}): Promise<Page<ForumTopic>> {
  const sp = new URLSearchParams();
  if (params.category) sp.set('category', params.category);
  if (params.entity_type) sp.set('entity_type', params.entity_type);
  if (params.entity_id) sp.set('entity_id', params.entity_id);
  if (params.q && params.q.trim().length >= 2) sp.set('q', params.q.trim());
  if (params.sort) sp.set('sort', params.sort);
  if (params.mine) sp.set('mine', '1');
  if (params.voted) sp.set('voted', '1');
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

export async function createForumComment(
  topicId: string,
  body: string,
  parentId?: string | null
): Promise<ForumComment> {
  const res = await requestJson<One<ForumComment>>(
    `/api/forum/topics/${encodeURIComponent(topicId)}/comments`,
    {
      method: 'POST',
      body: JSON.stringify({ body, ...(parentId ? { parent_id: parentId } : {}) }),
    }
  );
  return res.data;
}

export async function toggleTopicVote(
  topicId: string
): Promise<{ voted: boolean; vote_count: number }> {
  const res = await requestJson<One<{ voted: boolean; vote_count: number }>>(
    `/api/forum/topics/${encodeURIComponent(topicId)}/vote`,
    { method: 'POST' }
  );
  return res.data;
}

export async function toggleCommentVote(
  topicId: string,
  commentId: string
): Promise<{ voted: boolean; vote_count: number }> {
  const res = await requestJson<One<{ voted: boolean; vote_count: number }>>(
    `/api/forum/topics/${encodeURIComponent(topicId)}/comments/${encodeURIComponent(commentId)}/vote`,
    { method: 'POST' }
  );
  return res.data;
}

export async function deleteForumComment(topicId: string, commentId: string): Promise<void> {
  await requestJson(
    `/api/forum/topics/${encodeURIComponent(topicId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' }
  );
}

export async function uploadForumImage(file: File): Promise<{
  id: string;
  url: string;
  mime_type: string;
  size_bytes: number;
}> {
  const form = new FormData();
  form.append('file', file);
  const res = await fetch('/api/forum/images', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    let code = 'upload_failed';
    let message = `Gagal mengunggah gambar (${res.status}).`;
    try {
      const body = (await res.json()) as Partial<ApiErrorBody>;
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    } catch {
      // keep default
    }
    throw new ApiClientError(res.status, code, message);
  }
  const json = (await res.json()) as One<{
    id: string;
    url: string;
    mime_type: string;
    size_bytes: number;
  }>;
  return json.data;
}
