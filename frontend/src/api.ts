import type {
  AppSettings,
  AuthStatus,
  AuthUser,
  Campaign,
  Contact,
  EmailTemplate,
  RecipientInput,
  ResumeFile,
} from './types';

export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

const TOKEN_STORAGE_KEY = 'mailsprint_auth_token';
let unauthorizedHandler: (() => void) | null = null;

export function getAuthToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token: string) {
  try {
    if (token) window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearAuthToken() {
  setAuthToken('');
}

export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const isFormData = options?.body instanceof FormData;
  const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
  const token = getAuthToken();

  const res = await fetch(fullUrl, {
    ...options,
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (
    res.status === 401 &&
    !url.startsWith('/api/auth/login') &&
    !url.startsWith('/api/auth/register') &&
    !url.startsWith('/api/auth/change-password') &&
    unauthorizedHandler
  ) {
    unauthorizedHandler();
  }

  if (!res.ok) {
    const message =
      data?.error || (Array.isArray(data?.details) ? data.details[0] : null) || `Request failed (${res.status})`;
    throw new Error(message);
  }

  return data as T;
}

export const api = {
  // Health
  health: () => request<{ ok: boolean; dbState: string }>('/api/health'),

  // Auth
  authStatus: () => request<AuthStatus>('/api/auth/status'),
  me: () => request<{ user: AuthUser }>('/api/auth/me'),
  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  register: (payload: { name: string; email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean; token: string; user: AuthUser }>('/api/auth/change-password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Templates
  getTemplates: () => request<EmailTemplate[]>('/api/templates'),
  createTemplate: (payload: Partial<EmailTemplate>) =>
    request<EmailTemplate>('/api/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTemplate: (id: string, payload: Partial<EmailTemplate>) =>
    request<EmailTemplate>(`/api/templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteTemplate: (id: string) =>
    request<{ deleted: boolean }>(`/api/templates/${id}`, { method: 'DELETE' }),
  resetTemplates: () =>
    request<EmailTemplate[]>('/api/templates/reset-defaults', { method: 'POST' }),

  // Contacts
  getContacts: (params?: { group?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.group && params.group !== 'All') qs.set('group', params.group);
    if (params?.search) qs.set('search', params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<Contact[]>(`/api/contacts${suffix}`);
  },
  createContact: (payload: Partial<Contact>) =>
    request<Contact>('/api/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateContact: (id: string, payload: Partial<Contact>) =>
    request<Contact>(`/api/contacts/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteContact: (id: string) =>
    request<{ deleted: boolean }>(`/api/contacts/${id}`, { method: 'DELETE' }),
  bulkDeleteContacts: (ids: string[]) =>
    request<{ deletedCount: number }>('/api/contacts/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  bulkParseContacts: (payload: {
    rawText: string;
    group?: string;
    company?: string;
    role?: string;
  }) =>
    request<{ inserted: number; skipped: number; totalFound: number; contacts: Contact[] }>(
      '/api/contacts/bulk-parse',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  bulkImportContacts: (contacts: Partial<Contact>[]) =>
    request<{ inserted: number; updated: number }>('/api/contacts/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ contacts }),
    }),

  // Campaigns
  getCampaigns: () => request<Campaign[]>('/api/campaigns'),
  getCampaign: (id: string) => request<Campaign>(`/api/campaigns/${id}`),
  sendCampaign: (payload: {
    templateId?: string | null;
    templateName?: string;
    subject: string;
    body: string;
    roleOverride?: string;
    resumeId?: string | null;
    mode?: 'live' | 'dry-run';
    delayMs?: number;
    recipients: RecipientInput[];
  }) =>
    request<Campaign>('/api/campaigns/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  retryFailedCampaign: (id: string) =>
    request<Campaign>(`/api/campaigns/${id}/retry-failed`, { method: 'POST' }),
  deleteCampaign: (id: string) =>
    request<{ deleted: boolean }>(`/api/campaigns/${id}`, { method: 'DELETE' }),

  // Settings
  getSettings: () => request<AppSettings>('/api/settings'),
  updateSettings: (payload: {
    profile?: Partial<AppSettings['profile']>;
    gmail?: Partial<AppSettings['gmail']> & {
      clientSecret?: string;
      refreshToken?: string;
      clearSecrets?: boolean;
    };
    sending?: Partial<AppSettings['sending']>;
  }) =>
    request<AppSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getGmailAuthUrl: () =>
    request<{ authUrl: string; redirectUri: string }>('/api/settings/gmail/auth-url'),
  testEmail: (toEmail: string) =>
    request<{ success: boolean; messageId: string; toEmail: string }>(
      '/api/settings/test-email',
      {
        method: 'POST',
        body: JSON.stringify({ toEmail }),
      }
    ),

  // Resumes
  getResumes: () => request<ResumeFile[]>('/api/resumes'),
  uploadResume: (file: File, label?: string, isDefault?: boolean) => {
    const fd = new FormData();
    fd.append('file', file);
    if (label) fd.append('label', label);
    if (isDefault) fd.append('isDefault', 'true');
    return request<ResumeFile>('/api/resumes', { method: 'POST', body: fd });
  },
  setDefaultResume: (id: string) =>
    request<ResumeFile>(`/api/resumes/${id}/default`, { method: 'PUT' }),
  deleteResume: (id: string) =>
    request<{ deleted: boolean }>(`/api/resumes/${id}`, { method: 'DELETE' }),
  downloadResume: async (id: string, filename: string) => {
    const token = getAuthToken();
    const res = await fetch(`${API_BASE_URL}/api/resumes/${id}/download`, {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error('Failed to download resume file.');
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  // AI Assistant (Gemini)
  aiStatus: () => request<{ configured: boolean; provider: string; model: string }>('/api/ai/status'),
  aiGenerateEmail: (payload: {
    mode?: 'jd' | 'template';
    jobDescription?: string;
    prompt?: string;
    role?: string;
    company?: string;
    category?: string;
  }) =>
    request<{
      name: string;
      subject: string;
      body: string;
      defaultRole: string;
      suggestedCompany: string;
    }>('/api/ai/generate-email', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  aiRewrite: (payload: {
    subject: string;
    body: string;
    action: 'shorter' | 'formal' | 'friendly' | 'grammar' | 'subjects';
  }) =>
    request<{ subject?: string; body?: string; subjects?: string[] }>('/api/ai/rewrite', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  aiParseContacts: (rawText: string) =>
    request<{
      contacts: Array<{ email: string; name: string; company: string; role: string }>;
      count: number;
    }>('/api/ai/parse-contacts', {
      method: 'POST',
      body: JSON.stringify({ rawText }),
    }),
  aiFollowUp: (payload: { subject?: string; role?: string; company?: string }) =>
    request<{ subject: string; body: string }>('/api/ai/follow-up', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
