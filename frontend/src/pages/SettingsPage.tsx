import React, { useEffect, useRef, useState } from 'react';
import {
  Save,
  Upload,
  FileText,
  Trash2,
  Star,
  MailCheck,
  ShieldCheck,
  User,
  Sliders,
  Download,
} from 'lucide-react';
import type { AppSettings, ResumeFile } from '../types';
import { API_BASE_URL } from '../api';
import { formatBytes } from '../utils/emails';

interface SettingsPageProps {
  settings: AppSettings;
  resumes: ResumeFile[];
  onSaveSettings: (payload: {
    profile?: Partial<AppSettings['profile']>;
    smtp?: Partial<AppSettings['smtp']> & { pass?: string; clearPassword?: boolean };
    sending?: Partial<AppSettings['sending']>;
  }) => Promise<void>;
  onTestSmtp: (toEmail: string) => Promise<void>;
  onUploadResume: (file: File, label?: string) => Promise<void>;
  onSetDefaultResume: (id: string) => Promise<void>;
  onDeleteResume: (id: string) => Promise<void>;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const SMTP_PRESETS = {
  gmail: { host: 'smtp.gmail.com', port: 465, secure: true },
  outlook: { host: 'smtp.office365.com', port: 587, secure: false },
};

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  resumes,
  onSaveSettings,
  onTestSmtp,
  onUploadResume,
  onSetDefaultResume,
  onDeleteResume,
  notify,
}) => {
  const [profile, setProfile] = useState(settings.profile);
  const [provider, setProvider] = useState<'gmail' | 'outlook' | 'custom'>(settings.smtp.provider);
  const [host, setHost] = useState(settings.smtp.host);
  const [port, setPort] = useState(String(settings.smtp.port));
  const [secure, setSecure] = useState(settings.smtp.secure);
  const [user, setUser] = useState(settings.smtp.user);
  const [pass, setPass] = useState('');
  const [fromName, setFromName] = useState(settings.smtp.fromName);
  const [fromEmail, setFromEmail] = useState(settings.smtp.fromEmail);

  const [dryRunMode, setDryRunMode] = useState(settings.sending.dryRunMode);
  const [delayMs, setDelayMs] = useState(settings.sending.delayMs);
  const [signature, setSignature] = useState(settings.sending.signature);

  const [testEmail, setTestEmail] = useState(settings.profile.email || settings.smtp.user || '');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setProfile(settings.profile);
    setProvider(settings.smtp.provider);
    setHost(settings.smtp.host);
    setPort(String(settings.smtp.port));
    setSecure(settings.smtp.secure);
    setUser(settings.smtp.user);
    setFromName(settings.smtp.fromName);
    setFromEmail(settings.smtp.fromEmail);
    setDryRunMode(settings.sending.dryRunMode);
    setDelayMs(settings.sending.delayMs);
    setSignature(settings.sending.signature);
    if (!testEmail) {
      setTestEmail(settings.profile.email || settings.smtp.user || '');
    }
  }, [settings]);

  const applyPreset = (p: 'gmail' | 'outlook' | 'custom') => {
    setProvider(p);
    if (p === 'gmail' || p === 'outlook') {
      setHost(SMTP_PRESETS[p].host);
      setPort(String(SMTP_PRESETS[p].port));
      setSecure(SMTP_PRESETS[p].secure);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings({
        profile,
        smtp: {
          provider,
          host: host.trim(),
          port: Number(port) || 465,
          secure,
          user: user.trim(),
          ...(pass.trim() ? { pass: pass.trim() } : {}),
          fromName: fromName.trim(),
          fromEmail: fromEmail.trim(),
        },
        sending: {
          dryRunMode,
          delayMs: Number(delayMs),
          signature,
        },
      });
      setPass('');
    } catch {
      // toast already displayed by App.tsx
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!testEmail.trim()) {
      notify('Enter an email address to receive the test message.', 'error');
      return;
    }
    setTesting(true);
    try {
      // Save any unsaved SMTP / profile changes first so Send Test uses what is currently on screen
      const hasUnsavedSmtp =
        Boolean(pass.trim()) ||
        user.trim() !== settings.smtp.user ||
        host.trim() !== settings.smtp.host ||
        Number(port) !== settings.smtp.port ||
        secure !== settings.smtp.secure ||
        fromName.trim() !== settings.smtp.fromName ||
        fromEmail.trim() !== settings.smtp.fromEmail ||
        provider !== settings.smtp.provider;

      if (hasUnsavedSmtp) {
        try {
          await onSaveSettings({
            profile,
            smtp: {
              provider,
              host: host.trim(),
              port: Number(port) || 465,
              secure,
              user: user.trim(),
              ...(pass.trim() ? { pass: pass.trim() } : {}),
              fromName: fromName.trim(),
              fromEmail: fromEmail.trim(),
            },
            sending: {
              dryRunMode,
              delayMs: Number(delayMs),
              signature,
            },
          });
          setPass('');
        } catch {
          return;
        }
      }

      await onTestSmtp(testEmail.trim());
    } finally {
      setTesting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadResume(file);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4 pb-10">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Settings</h2>
        <p className="text-xs text-slate-500">
          Your profile, resume PDF, and Gmail/SMTP sender setup
        </p>
      </div>

      {/* 1. Resume Library */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <FileText className="h-4 w-4 text-indigo-600" />
            Resumes (PDF / DOCX)
          </h3>
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.doc,.docx"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-bold text-white active:scale-95 disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
        </div>

        {resumes.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-500">
            No resume uploaded yet. Max file size: 5 MB.
          </p>
        ) : (
          <div className="space-y-2">
            {resumes.map((r) => (
              <div
                key={r._id}
                className={`flex items-center justify-between gap-2 rounded-2xl border p-3 ${
                  r.isDefault ? 'border-indigo-300 bg-indigo-50/50' : 'border-slate-200 bg-slate-50/50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-slate-900">{r.originalName}</p>
                  <p className="text-[11px] text-slate-500">
                    {formatBytes(r.size)} {r.isDefault ? '· Default attachment' : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!r.isDefault && (
                    <button
                      type="button"
                      onClick={() => onSetDefaultResume(r._id)}
                      className="flex h-8 w-8 items-center justify-center rounded-xl bg-white border border-slate-200 text-amber-600"
                      title="Set as default"
                    >
                      <Star className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <a
                    href={`${API_BASE_URL}/api/resumes/${r._id}/download`}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-600"
                    title="Download"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </a>
                  <button
                    type="button"
                    onClick={() => onDeleteResume(r._id)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-50 border border-rose-200 text-rose-600"
                    title="Delete"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Applicant Profile */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <h3 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <User className="h-4 w-4 text-indigo-600" />
          Your Profile (auto-fills templates)
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(
            [
              ['fullName', 'Full Name', 'e.g. Vivek Kumar', 'text'],
              ['email', 'Your Email', 'you@gmail.com', 'email'],
              ['phone', 'Phone Number', '+91 98765 43210', 'tel'],
              ['portfolio', 'Portfolio URL', 'https://yourportfolio.dev', 'url'],
              ['github', 'GitHub URL', 'https://github.com/username', 'url'],
              ['linkedin', 'LinkedIn URL', 'https://linkedin.com/in/username', 'url'],
            ] as const
          ).map(([key, label, placeholder, type]) => (
            <label key={key} className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">{label}</span>
              <input
                type={type}
                value={profile[key] || ''}
                onChange={(e) => setProfile((prev) => ({ ...prev, [key]: e.target.value }))}
                placeholder={placeholder}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          ))}
        </div>
      </section>

      {/* 3. SMTP Setup */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-indigo-600" />
            Email Sender (SMTP)
          </h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              settings.smtp.isConfigured
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            {settings.smtp.isConfigured ? 'Configured' : 'Not set'}
          </span>
        </div>

        <div className="mb-3 grid grid-cols-3 gap-2">
          {(['gmail', 'outlook', 'custom'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => applyPreset(p)}
              className={`h-9 rounded-xl text-xs font-bold capitalize transition ${
                provider === p
                  ? 'bg-indigo-600 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-600'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        {provider === 'gmail' && (
          <div className="mb-3 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs leading-relaxed text-indigo-900">
            <strong>Gmail Tip:</strong> Enable 2-Step Verification on your Google Account, then
            generate a 16-character <strong>App Password</strong> and paste it below (never use your
            normal Gmail password).
          </div>
        )}

        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-2 block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">SMTP Host</span>
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Port</span>
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(e.target.value)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={secure}
              onChange={(e) => setSecure(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600"
            />
            Use SSL/TLS (checked for port 465, unchecked for STARTTLS port 587)
          </label>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                SMTP Username / Email
              </span>
              <input
                type="email"
                value={user}
                onChange={(e) => setUser(e.target.value)}
                placeholder="you@gmail.com"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                App Password{' '}
                {settings.smtp.hasPassword && (
                  <span className="font-normal text-emerald-600">(Saved · encrypted)</span>
                )}
              </span>
              <input
                type="password"
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                placeholder={
                  settings.smtp.hasPassword
                    ? 'Leave blank to keep saved password'
                    : '16-char Gmail App Password'
                }
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">From Name</span>
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder={profile.fullName || 'Your Name'}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">From Email</span>
              <input
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder={user || 'you@gmail.com'}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* Test SMTP */}
        <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:flex-row">
          <input
            type="email"
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            placeholder="Send test email to..."
            className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={testing}
            onClick={handleTest}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 text-xs font-bold text-white disabled:opacity-60"
          >
            <MailCheck className="h-4 w-4" />
            {testing ? 'Testing...' : 'Send Test'}
          </button>
        </div>
      </section>

      {/* 4. Sending Preferences */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <h3 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <Sliders className="h-4 w-4 text-indigo-600" />
          Sending Controls
        </h3>

        <div className="space-y-3">
          <label className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            <div>
              <p className="text-xs font-bold text-slate-900">Default to Dry-Run Test Mode</p>
              <p className="text-[11px] text-slate-500">
                Simulates sending safely without delivering real emails
              </p>
            </div>
            <input
              type="checkbox"
              checked={dryRunMode}
              onChange={(e) => setDryRunMode(e.target.checked)}
              className="h-5 w-5 rounded accent-indigo-600"
            />
          </label>

          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Delay between emails (spam protection)</span>
              <span className="font-bold text-indigo-600">{(delayMs / 1000).toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={500}
              max={6000}
              step={500}
              value={delayMs}
              onChange={(e) => setDelayMs(Number(e.target.value))}
              className="w-full accent-indigo-600"
            />
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Optional Extra Signature
            </span>
            <textarea
              rows={2}
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              placeholder="e.g. Available for immediate joining · Open to remote/hybrid"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>
        </div>
      </section>

      <button
        type="button"
        disabled={saving}
        onClick={handleSave}
        className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 text-sm font-bold text-white shadow-lg shadow-indigo-200 transition active:scale-[0.98] disabled:opacity-60"
      >
        <Save className="h-4.5 w-4.5" />
        {saving ? 'Saving Settings...' : 'Save All Settings'}
      </button>
    </div>
  );
};
