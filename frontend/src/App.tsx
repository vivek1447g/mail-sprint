import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Send,
  FileText,
  Users,
  History,
  Settings as SettingsIcon,
  Mail,
  Loader2,
  AlertCircle,
  LogOut,
} from 'lucide-react';
import { api, clearAuthToken, setAuthToken, setUnauthorizedHandler } from './api';
import type {
  AppSettings,
  AuthStatus,
  AuthUser,
  Campaign,
  Contact,
  EmailTemplate,
  RecipientInput,
  ResumeFile,
  TabKey,
} from './types';
import { ToastContainer, type ToastItem } from './components/Toast';
import { AuthPage } from './pages/AuthPage';
import { QuickSendPage } from './pages/QuickSendPage';
import { TemplatesPage } from './pages/TemplatesPage';
import { ContactsPage } from './pages/ContactsPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';

const NAV_ITEMS: Array<{ key: TabKey; label: string; icon: typeof Send }> = [
  { key: 'send', label: 'Send', icon: Send },
  { key: 'templates', label: 'Templates', icon: FileText },
  { key: 'contacts', label: 'Contacts', icon: Users },
  { key: 'history', label: 'History', icon: History },
  { key: 'settings', label: 'Settings', icon: SettingsIcon },
];

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({ hasAccount: true, openSignup: false });

  const [activeTab, setActiveTab] = useState<TabKey>('send');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [resumes, setResumes] = useState<ResumeFile[]>([]);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [recipients, setRecipients] = useState<RecipientInput[]>([]);
  const [activeCampaign, setActiveCampaign] = useState<Campaign | null>(null);
  const [aiDraft, setAiDraft] = useState<{ subject: string; body: string; key: number } | null>(
    null
  );

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(0);

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [tplData, contactData, campData, resumeData, settingsData] = await Promise.all([
        api.getTemplates(),
        api.getContacts(),
        api.getCampaigns(),
        api.getResumes(),
        api.getSettings(),
      ]);
      setTemplates(tplData);
      setContacts(contactData);
      setCampaigns(campData);
      setResumes(resumeData);
      setSettings(settingsData);

      const defaultTpl = tplData.find((t) => t.isDefault) || tplData[0];
      if (defaultTpl) setSelectedTemplateId(defaultTpl._id);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to reach backend server or MongoDB.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore network error on logout
    }
    clearAuthToken();
    setAuthUser(null);
    setAuthStatus((prev) => ({ ...prev, hasAccount: true }));
    setTemplates([]);
    setContacts([]);
    setCampaigns([]);
    setResumes([]);
    setSettings(null);
    setActiveCampaign(null);
    setRecipients([]);
    setActiveTab('send');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearAuthToken();
      setAuthUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrapAuth() {
      setAuthChecking(true);
      try {
        const status = await api.authStatus();
        if (!cancelled) setAuthStatus(status);
        try {
          const { user } = await api.me();
          if (!cancelled) setAuthUser(user);
        } catch {
          clearAuthToken();
          if (!cancelled) setAuthUser(null);
        }
      } catch {
        if (!cancelled) setAuthUser(null);
      } finally {
        if (!cancelled) setAuthChecking(false);
      }
    }
    void bootstrapAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!authUser) return;
    loadInitialData();
  }, [authUser, loadInitialData]);

  // Poll active campaign while queued or sending
  useEffect(() => {
    if (!activeCampaign) return;
    if (activeCampaign.status !== 'queued' && activeCampaign.status !== 'sending') return;

    const timer = window.setInterval(async () => {
      try {
        const latest = await api.getCampaign(activeCampaign._id);
        setActiveCampaign(latest);
        setCampaigns((prev) => {
          const exists = prev.some((c) => c._id === latest._id);
          return exists ? prev.map((c) => (c._id === latest._id ? latest : c)) : [latest, ...prev];
        });

        if (
          latest.status === 'completed' ||
          latest.status === 'partial' ||
          latest.status === 'failed'
        ) {
          const [freshContacts] = await Promise.all([api.getContacts()]);
          setContacts(freshContacts);
          if (latest.status === 'completed') {
            notify(
              `${latest.mode === 'dry-run' ? 'Test completed' : 'All emails sent'} (${latest.sentCount}/${latest.totalCount})!`,
              'success'
            );
          } else if (latest.status === 'partial') {
            notify(
              `Sent ${latest.sentCount}, failed ${latest.failedCount}. Tap Retry Failed.`,
              'info'
            );
          } else {
            notify('Campaign failed. Check error details.', 'error');
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 900);

    return () => window.clearInterval(timer);
  }, [activeCampaign, notify]);

  const handleAutoSaveContacts = useCallback(
    async (list: RecipientInput[]) => {
      const existing = new Set(contacts.map((c) => c.email.toLowerCase()));
      const newOnes = list.filter((r) => !existing.has(r.email.toLowerCase()));
      if (newOnes.length === 0) return;
      try {
        await api.bulkImportContacts(
          newOnes.map((r) => ({
            email: r.email,
            name: r.name || '',
            company: r.company || '',
            role: r.role || '',
            customNote: r.customNote || '',
            group: 'General',
          }))
        );
        setContacts(await api.getContacts());
      } catch {
        // non-blocking: backend also auto-saves recipients when sending
      }
    },
    [contacts]
  );

  const handleLaunchCampaign = async (payload: {
    templateId: string | null;
    templateName: string;
    subject: string;
    body: string;
    roleOverride: string;
    resumeId: string | null;
    mode: 'live' | 'dry-run';
    recipients: RecipientInput[];
  }) => {
    try {
      const created = await api.sendCampaign(payload);
      setActiveCampaign(created);
      setCampaigns((prev) => [created, ...prev]);
      api.getContacts().then(setContacts).catch(() => {});
      notify(
        `Sending to ${created.totalCount} email${created.totalCount > 1 ? 's' : ''}...`,
        'info'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to start sending.', 'error');
    }
  };

  const handleRetryFailed = async (campaignId: string) => {
    try {
      const updated = await api.retryFailedCampaign(campaignId);
      setActiveCampaign(updated);
      setCampaigns((prev) => prev.map((c) => (c._id === updated._id ? updated : c)));
      setActiveTab('send');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      notify('Retrying failed emails...', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Retry failed.', 'error');
    }
  };

  if (authChecking) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 text-slate-500">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="mt-3 text-sm font-medium">Checking session...</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthPage
        authStatus={authStatus}
        onAuthenticated={(user) => {
          setAuthStatus((prev) => ({ ...prev, hasAccount: true }));
          setAuthUser(user);
        }}
      />
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50 text-slate-900">
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      {/* Desktop Left Sidebar */}
      <aside className="hidden md:fixed md:inset-y-0 md:left-0 md:flex md:w-64 md:flex-col md:border-r md:border-slate-200 md:bg-white">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm shadow-indigo-200">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-extrabold tracking-tight text-slate-900">MailSprint</h1>
            <p className="text-[11px] font-medium text-slate-500">One-Click Job Mailer</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            if (authChecking) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 text-slate-500">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="mt-3 text-sm font-medium">Checking session...</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthPage
        authStatus={authStatus}
        onAuthenticated={(user) => {
          setAuthStatus((prev) => ({ ...prev, hasAccount: true }));
          setAuthUser(user);
        }}
      />
    );
  }

  return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4.5 w-4.5" />
                <span>{label}</span>
                {key === 'send' && recipients.length > 0 && (
                  <span className="ml-auto rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                    {recipients.length}
                  </span>
                )}
                {key === 'contacts' && contacts.length > 0 && (
                  <span className="ml-auto text-xs text-slate-400">{contacts.length}</span>
                )}
              </button>
            );
          })}
        </nav>

        {settings && (
          <div className="border-t border-slate-100 p-4">
            <div className="rounded-2xl bg-slate-50 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <span
                  className={`h-2 w-2 rounded-full ${
                    settings.gmail.isConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                {settings.gmail.isConfigured ? 'Gmail API Ready' : 'Dry-Run Mode'}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                {settings.gmail.user || 'Add Gmail OAuth2 keys in Settings'}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-rose-600"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        )}
      </aside>

      {/* Mobile Compact Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md safe-pt md:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-extrabold leading-none text-slate-900">MailSprint</h1>
              <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                One-Click Job Mailer
              </p>
            </div>
          </div>
          {settings && (
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                settings.gmail.isConfigured
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  settings.gmail.isConfigured ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {settings.gmail.isConfigured ? 'Gmail Ready' : 'Setup Gmail'}
            </button>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-3xl px-3.5 pt-4 pb-20 md:ml-64 md:max-w-3xl md:px-8 md:py-7 md:pb-12">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
            <p className="mt-3 text-sm font-medium">Loading MailSprint...</p>
          </div>
        ) : loadError || !settings ? (
          <div className="rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-sm">
            <AlertCircle className="mx-auto h-9 w-9 text-rose-500" />
            <h2 className="mt-3 text-base font-bold text-slate-900">Couldn't connect to server</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">{loadError}</p>
            <button
              type="button"
              onClick={loadInitialData}
              className="mt-4 h-10 rounded-xl bg-indigo-600 px-5 text-xs font-bold text-white"
            >
              Try Again
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'send' && (
              <QuickSendPage
                templates={templates}
                contacts={contacts}
                resumes={resumes}
                settings={settings}
                selectedTemplateId={selectedTemplateId}
                onSelectTemplateId={setSelectedTemplateId}
                recipients={recipients}
                onChangeRecipients={setRecipients}
                activeCampaign={activeCampaign}
                onClearActiveCampaign={() => setActiveCampaign(null)}
                onLaunchCampaign={handleLaunchCampaign}
                onAutoSaveContacts={handleAutoSaveContacts}
                onRetryFailed={handleRetryFailed}
                onNavigate={setActiveTab}
                aiDraft={aiDraft}
                onClearAiDraft={() => setAiDraft(null)}
                notify={notify}
              />
            )}

            {activeTab === 'templates' && (
              <TemplatesPage
                templates={templates}
                profile={settings.profile}
                onUseTemplate={(id) => {
                  setSelectedTemplateId(id);
                  setActiveTab('send');
                  notify('Template loaded in Quick Send', 'success');
                }}
                onCreate={async (payload) => {
                  try {
                    const created = await api.createTemplate(payload);
                    const list = await api.getTemplates();
                    setTemplates(list);
                    if (created.isDefault) setSelectedTemplateId(created._id);
                    notify('Template created', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Create failed', 'error');
                    throw err;
                  }
                }}
                onUpdate={async (id, payload) => {
                  try {
                    await api.updateTemplate(id, payload);
                    setTemplates(await api.getTemplates());
                    notify('Template updated', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Update failed', 'error');
                    throw err;
                  }
                }}
                onDelete={async (id) => {
                  try {
                    await api.deleteTemplate(id);
                    const next = templates.filter((t) => t._id !== id);
                    setTemplates(next);
                    if (selectedTemplateId === id) {
                      setSelectedTemplateId(next[0]?._id || '');
                    }
                    notify('Template deleted', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Delete failed', 'error');
                  }
                }}
                onResetDefaults={async () => {
                  try {
                    const list = await api.resetTemplates();
                    setTemplates(list);
                    notify('Predefined templates restored', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Reset failed', 'error');
                  }
                }}
                notify={notify}
              />
            )}

            {activeTab === 'contacts' && (
              <ContactsPage
                contacts={contacts}
                onCreate={async (payload) => {
                  try {
                    const created = await api.createContact(payload);
                    setContacts((prev) => [created, ...prev]);
                    notify('Contact saved', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Failed to save contact', 'error');
                    throw err;
                  }
                }}
                onUpdate={async (id, payload) => {
                  try {
                    const updated = await api.updateContact(id, payload);
                    setContacts((prev) => prev.map((c) => (c._id === id ? updated : c)));
                    notify('Contact updated', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Failed to update contact', 'error');
                    throw err;
                  }
                }}
                onDelete={async (id) => {
                  try {
                    await api.deleteContact(id);
                    setContacts((prev) => prev.filter((c) => c._id !== id));
                    notify('Contact deleted', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Failed to delete', 'error');
                  }
                }}
                onBulkDelete={async (ids) => {
                  try {
                    await api.bulkDeleteContacts(ids);
                    setContacts((prev) => prev.filter((c) => !ids.includes(c._id)));
                    notify(`Deleted ${ids.length} contact${ids.length > 1 ? 's' : ''}`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Bulk delete failed', 'error');
                  }
                }}
                onBulkParse={async (payload) => {
                  try {
                    const result = await api.bulkParseContacts(payload);
                    setContacts(await api.getContacts());
                    notify(
                      `Saved ${result.inserted} new contact${result.inserted === 1 ? '' : 's'}${result.skipped ? ` (${result.skipped} skipped)` : ''}`,
                      'success'
                    );
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Bulk parse failed', 'error');
                    throw err;
                  }
                }}
                onBulkImport={async (list) => {
                  try {
                    const result = await api.bulkImportContacts(list);
                    setContacts(await api.getContacts());
                    notify(`CSV imported: ${result.inserted} added, ${result.updated} updated`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'CSV import failed', 'error');
                  }
                }}
                onSendToSelected={(selected) => {
                  setRecipients(selected);
                  setActiveTab('send');
                  notify(`Loaded ${selected.length} contacts in Quick Send`, 'success');
                }}
                notify={notify}
              />
            )}

            {activeTab === 'history' && (
              <HistoryPage
                campaigns={campaigns}
                onRetryFailed={handleRetryFailed}
                onDelete={async (id) => {
                  try {
                    await api.deleteCampaign(id);
                    setCampaigns((prev) => prev.filter((c) => c._id !== id));
                    if (activeCampaign?._id === id) setActiveCampaign(null);
                    notify('Campaign deleted', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Delete failed', 'error');
                  }
                }}
                onReuseRecipients={(list, tplId) => {
                  setRecipients(list);
                  if (tplId && templates.some((t) => t._id === tplId)) {
                    setSelectedTemplateId(tplId);
                  }
                  setActiveTab('send');
                  notify(`Loaded ${list.length} recipients in Quick Send`, 'success');
                }}
                onAiFollowUp={(list, draft) => {
                  setRecipients(list);
                  setAiDraft({ ...draft, key: Date.now() });
                  setActiveTab('send');
                  notify('AI follow-up draft loaded in Quick Send!', 'success');
                }}
                notify={notify}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsPage
                authUser={authUser}
                onLogout={handleLogout}
                onChangePassword={async (currentPassword, newPassword) => {
                  const res = await api.changePassword({ currentPassword, newPassword });
                  setAuthToken(res.token);
                  setAuthUser(res.user);
                  notify('Password updated', 'success');
                }}
                settings={settings}
                resumes={resumes}
                onSaveSettings={async (payload) => {
                  try {
                    const updated = await api.updateSettings(payload);
                    setSettings(updated);
                    notify('Settings saved', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Save failed', 'error');
                    throw err;
                  }
                }}
                onTestEmail={async (toEmail) => {
                  try {
                    await api.testEmail(toEmail);
                    notify(`Test email sent to ${toEmail}!`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Gmail API test failed', 'error');
                  }
                }}
                onUploadResume={async (file, label) => {
                  try {
                    await api.uploadResume(file, label);
                    setResumes(await api.getResumes());
                    notify('Resume uploaded', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Upload failed', 'error');
                  }
                }}
                onSetDefaultResume={async (id) => {
                  try {
                    await api.setDefaultResume(id);
                    setResumes(await api.getResumes());
                    notify('Default resume updated', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Update failed', 'error');
                  }
                }}
                onDeleteResume={async (id) => {
                  try {
                    await api.deleteResume(id);
                    setResumes(await api.getResumes());
                    notify('Resume deleted', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Delete failed', 'error');
                  }
                }}
                notify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Bottom Tab Bar (tuned for 6.3" phones) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-md safe-pb md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => {
            const active = activeTab === key;
            if (authChecking) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 text-slate-500">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="mt-3 text-sm font-medium">Checking session...</p>
      </div>
    );
  }

  if (!authUser) {
    return (
      <AuthPage
        authStatus={authStatus}
        onAuthenticated={(user) => {
          setAuthStatus((prev) => ({ ...prev, hasAccount: true }));
          setAuthUser(user);
        }}
      />
    );
  }

  return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`relative flex h-15 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition active:scale-95 ${
                  active ? 'text-indigo-600' : 'text-slate-500'
                }`}
              >
                {active && (
                  <span className="absolute top-0 h-0.5 w-8 rounded-full bg-indigo-600" />
                )}
                <Icon className={`h-5 w-5 ${active ? 'stroke-[2.4]' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
