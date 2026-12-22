export type TemplateCategory =
  | 'Backend'
  | 'Frontend'
  | 'Full-Stack'
  | 'Internship'
  | 'Referral'
  | 'Follow-Up'
  | 'Custom';

export interface EmailTemplate {
  _id: string;
  name: string;
  category: TemplateCategory;
  subject: string;
  body: string;
  defaultRole: string;
  isPredefined: boolean;
  isDefault: boolean;
  usageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Contact {
  _id: string;
  email: string;
  name: string;
  company: string;
  role: string;
  group: string;
  customNote: string;
  lastSentAt: string | null;
  sendCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecipientInput {
  email: string;
  name?: string;
  company?: string;
  role?: string;
  customNote?: string;
}

export interface RecipientLog {
  _id: string;
  email: string;
  name: string;
  company: string;
  role: string;
  customNote: string;
  renderedSubject: string;
  status: 'pending' | 'sending' | 'sent' | 'simulated' | 'failed';
  error: string;
  messageId: string;
  sentAt: string | null;
}

export interface Campaign {
  _id: string;
  templateId: string | null;
  templateName: string;
  subject: string;
  body: string;
  roleOverride: string;
  resumeId: string | null;
  resumeName: string;
  mode: 'live' | 'dry-run';
  delayMs: number;
  status: 'queued' | 'sending' | 'completed' | 'partial' | 'failed';
  totalCount: number;
  sentCount: number;
  failedCount: number;
  recipients: RecipientLog[];
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResumeFile {
  _id: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  label: string;
  isDefault: boolean;
  createdAt: string;
}

export interface UserProfile {
  fullName: string;
  email: string;
  phone: string;
  linkedin: string;
  github: string;
  portfolio: string;
  experienceSummary: string;
}

export interface SmtpSettings {
  provider: 'gmail' | 'outlook' | 'custom';
  host: string;
  port: number;
  secure: boolean;
  user: string;
  fromName: string;
  fromEmail: string;
  hasPassword: boolean;
  isConfigured: boolean;
}

export interface SendingSettings {
  dryRunMode: boolean;
  delayMs: number;
  signature: string;
}

export interface AppSettings {
  profile: UserProfile;
  smtp: SmtpSettings;
  sending: SendingSettings;
}

export type TabKey = 'send' | 'templates' | 'contacts' | 'history' | 'settings';
