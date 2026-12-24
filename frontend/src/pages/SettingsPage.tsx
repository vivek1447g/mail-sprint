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
  Link2,
  LogOut,
  KeyRound,
} from 'lucide-react';
import type { AppSettings, AuthUser, ResumeFile } from '../types';
import { api, API_BASE_URL } from '../api';
import { formatBytes } from '../utils/emails';

interface SettingsPageProps {
  authUser: AuthUser;
  onLogout: () => Promise<void>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  settings: AppSettings;
  resumes: ResumeFile[];
  onSaveSettings: (payload: {
    profile?: Partial<AppSettings['profile']>;
    gmail?: Partial<AppSettings['gmail']> & {
      clientSecret?: string;
      refreshToken?: string;
      clearSecrets?: boolean;
    };
    sending?: Partial<AppSettings['sending']>;
  }) => Promise<void>;
  onTestEmail: (toEmail: string) => Promise<void>;
  onUploadResume: (file: File, label?: string) => Promise<void>;
  onSetDefaultResume: (id: string) => Promise<void>;
  onDeleteResume: (id: string) => Promise<void>;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  authUser,
  onLogout,
  onChangePassword,
  settings,
  resumes,
  onSaveSettings,
  onTestEmail,
  onUploadResume,
  onSetDefaultResume,
  onDeleteResume,
  notify,
}) => {
  const [profile, setProfile] = useState(settings.profile);
  const [user, setUser] = useState(settings.gmail.user);
  const [clientId, setClientId] = useState(settings.gmail.clientId);
  const [clientSecret, setClientSecret] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [redirectUri, setRedirectUri] = useState(settings.gmail.redirectUri);
  const [fromName, setFromName] = useState(settings.gmail.fromName);
  const [fromEmail, setFromEmail] = useState(settings.gmail.fromEmail);

  const [dryRunMode, setDryRunMode] = useState(settings.sending.dryRunMode);
  const [delayMs, setDelayMs] = useState(settings.sending.delayMs);
  const [signature, setSignature] = useState(settings.sending.signature);

  const [testEmail, setTestEmail] = useState(settings.profile.email || settings.gmail.user || '');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [callbackUri, setCallbackUri] = useState('');
  const [uploading, setUploading] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setProfile(settings.profile);
    setUser(settings.gmail.user);
    setClientId(settings.gmail.clientId);
    setRedirectUri(settings.gmail.redirectUri);
    setFromName(settings.gmail.fromName);
    setFromEmail(settings.gmail.fromEmail);
    setDryRunMode(settings.sending.dryRunMode);
    setDelayMs(settings.sending.delayMs);
    setSignature(settings.sending.signature);
    if (!testEmail) {
      setTestEmail(settings.profile.email || settings.gmail.user || '');
    }
  }, [settings]);

  const buildPayload = () => ({
    profile,
    gmail: {
      user: user.trim(),
      clientId: clientId.trim(),
      ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
      ...(refreshToken.trim() ? { refreshToken: refreshToken.trim() } : {}),
      redirectUri: redirectUri.trim(),
      fromName: fromName.trim(),
      fromEmail: fromEmail.trim(),
    },
    sending: {
      dryRunMode,
      delayMs: Number(delayMs),
      signature,
    },
  });

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(buildPayload());
      setClientSecret('');
      setRefreshToken('');
    } catch {
      // toast already displayed by App.tsx
    } finally {
      setSaving(false);
    }
  };

  const handleConnectGoogle = async () => {
    setConnecting(true);
    try {
      const hasUnsavedCreds =
        Boolean(clientSecret.trim()) ||
        clientId.trim() !== settings.gmail.clientId ||
        user.trim() !== settings.gmail.user;
      if (hasUnsavedCreds) {
        await onSaveSettings(buildPayload());
        setClientSecret('');
        setRefreshToken('');
      }
      const { authUrl, redirectUri: cbUri } = await api.getGmailAuthUrl();
      setCallbackUri(cbUri);
      window.open(authUrl, '_blank', 'noopener,noreferrer');
      notify('Complete Google sign-in in the new tab to generate your refresh token.', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to start Google sign-in.', 'error');
    } finally {
      setConnecting(false);
    }
  };

  const handleTest = async () => {
    if (!testEmail.trim()) {
      notify('Enter an email address to receive the test message.', 'error');
      return;
    }
    setTesting(true);
    try {
      const hasUnsavedGmail =
        Boolean(clientSecret.trim()) ||
        Boolean(refreshToken.trim()) ||
        user.trim() !== settings.gmail.user ||
        clientId.trim() !== settings.gmail.clientId ||
        redirectUri.trim() !== settings.gmail.redirectUri ||
        fromName.trim() !== settings.gmail.fromName ||
        fromEmail.trim() !== settings.gmail.fromEmail;

      if (hasUnsavedGmail) {
        try {
          await onSaveSettings(buildPayload());
          setClientSecret('');
          setRefreshToken('');
        } catch {
          return;
        }
      }

      await onTestEmail(testEmail.trim());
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
          Your profile, resume PDF, and Gmail API (OAuth2) sender setup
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
                    {r.fileAvailable === false && (
                      <span className="ml-1.5 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        File missing — re-upload
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {!r.isDefault && (
                    <button
                      type="button"
                      onClick={() => onSetDefaultResume(r._id)}
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-amber-600"
                      title="Set as default"
                    >
                      <Star className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.downloadResume(r._id, r.originalName);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Download failed', 'error');
                      }
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600"
                    title="Download"
                  >
                    <Download className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteResume(r._id)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600"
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

      {/* 3. Gmail API (OAuth2) Setup */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-indigo-600" />
            Email Sender (Gmail API / OAuth2)
          </h3>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              settings.gmail.isConfigured
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}
          >
            {settings.gmail.isConfigured ? 'Configured' : 'Not set'}
          </span>
        </div>

        <div className="mb-3 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-3 text-xs leading-relaxed text-indigo-900">
          Sends emails via the <strong>Gmail API over HTTPS (port 443)</strong> — works on Render
          Free with no App Password needed. Enter your Client ID &amp; Secret, then click{' '}
          <strong>Connect with Google</strong> to automatically generate a matching Refresh Token.
        </div>

        <button
          type="button"
          disabled={connecting}
          onClick={handleConnectGoogle}
          className="mb-2 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-4 text-xs font-bold text-white shadow-sm transition active:scale-[0.98] disabled:opacity-60"
        >
          <Link2 className="h-4 w-4" />
          {connecting ? 'Opening Google...' : 'Connect with Google (Auto-Generate Refresh Token)'}
        </button>
        <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
          Make sure this callback URL is added under <strong>Authorized redirect URIs</strong> in
          Google Cloud Console:{' '}
          <code className="break-all rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] text-slate-700">
            {callbackUri || `${(API_BASE_URL || window.location.origin).replace(/\/+$/, '')}/api/settings/gmail/callback`}
          </code>
        </p>

        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                Sender Gmail (MAILER_USER)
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
                Google Client ID
              </span>
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="xxx.apps.googleusercontent.com"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                Google Client Secret{' '}
                {settings.gmail.hasClientSecret && (
                  <span className="font-normal text-emerald-600">(Set)</span>
                )}
              </span>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={
                  settings.gmail.hasClientSecret
                    ? 'Leave blank to keep current secret'
                    : 'Paste Google Client Secret'
                }
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                Google Refresh Token{' '}
                {settings.gmail.hasRefreshToken && (
                  <span className="font-normal text-emerald-600">(Set)</span>
                )}
              </span>
              <input
                type="password"
                value={refreshToken}
                onChange={(e) => setRefreshToken(e.target.value)}
                placeholder={
                  settings.gmail.hasRefreshToken
                    ? 'Leave blank to keep current token'
                    : 'Paste Google OAuth2 Refresh Token'
                }
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Google Redirect URI
            </span>
            <input
              type="url"
              value={redirectUri}
              onChange={(e) => setRedirectUri(e.target.value)}
              placeholder="https://developers.google.com/oauthplayground"
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>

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
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                From Email (optional)
              </span>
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

        {/* Test Gmail API */}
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

      {/* 5. Account & Multi-Device Session */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900">Account</h3>
            <p className="truncate text-xs text-slate-500">
              {authUser.name} · {authUser.email}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPasswordForm((prev) => !prev)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {showPasswordForm && (
          <form
            className="mt-3 space-y-2.5 border-t border-slate-100 pt-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setChangingPassword(true);
              try {
                await onChangePassword(currentPassword, newPassword);
                setCurrentPassword('');
                setNewPassword('');
                setShowPasswordForm(false);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Password update failed', 'error');
              } finally {
                setChangingPassword(false);
              }
            }}
          >
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Current password"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={changingPassword}
              className="h-10 w-full rounded-xl bg-slate-900 text-xs font-bold text-white disabled:opacity-60"
            >
              {changingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
};
