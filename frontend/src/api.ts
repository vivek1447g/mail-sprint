import type {
  AppSettings,
  Campaign,
  Contact,
  EmailTemplate,
  RecipientInput,
  ResumeFile,
} from './types';

export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const isFormData = options?.body instanceof FormData;
  const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
  const res = await fetch(fullUrl, {
    ...options,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options?.headers || {}),
    },
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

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
};
