import React, { useMemo, useState } from 'react';
import {
  Send,
  Plus,
  Users,
  X,
  Paperclip,
  Eye,
  EyeOff,
  ChevronDown,
  FlaskConical,
  Zap,
  CheckCircle2,
  RotateCcw,
  Sparkles,
  FileText,
  UserPen,
  Loader2,
  Wand2,
} from 'lucide-react';
import { api } from '../api';
import type {
  AppSettings,
  Campaign,
  Contact,
  EmailTemplate,
  RecipientInput,
  ResumeFile,
  TabKey,
} from '../types';
import { parseRecipientsText } from '../utils/emails';
import { renderPreview } from '../utils/template';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';

interface QuickSendPageProps {
  templates: EmailTemplate[];
  contacts: Contact[];
  resumes: ResumeFile[];
  settings: AppSettings;
  selectedTemplateId: string;
  onSelectTemplateId: (id: string) => void;
  recipients: RecipientInput[];
  onChangeRecipients: (next: RecipientInput[]) => void;
  activeCampaign: Campaign | null;
  onClearActiveCampaign: () => void;
  onLaunchCampaign: (payload: {
    templateId: string | null;
    templateName: string;
    subject: string;
    body: string;
    roleOverride: string;
    resumeId: string | null;
    mode: 'live' | 'dry-run';
    recipients: RecipientInput[];
  }) => Promise<void>;
  onAutoSaveContacts: (list: RecipientInput[]) => Promise<void>;
  onRetryFailed: (campaignId: string) => Promise<void>;
  onNavigate: (tab: TabKey) => void;
  aiDraft?: { subject: string; body: string; key: number } | null;
  onClearAiDraft?: () => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const QuickSendPage: React.FC<QuickSendPageProps> = ({
  templates,
  contacts,
  resumes,
  settings,
  selectedTemplateId,
  onSelectTemplateId,
  recipients,
  onChangeRecipients,
  activeCampaign,
  onClearActiveCampaign,
  onLaunchCampaign,
  onAutoSaveContacts,
  onRetryFailed,
  onNavigate,
  aiDraft,
  onClearAiDraft,
  notify,
}) => {
  const activeTemplate = useMemo(
    () => templates.find((t) => t._id === selectedTemplateId) || templates[0] || null,
    [templates, selectedTemplateId]
  );

  const [roleOverride, setRoleOverride] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [useCustomText, setUseCustomText] = useState(false);

  const defaultResume = useMemo(
    () => resumes.find((r) => r.isDefault) || resumes[0] || null,
    [resumes]
  );
  const [resumeId, setResumeId] = useState<string>('__default__');
  const resolvedResumeId =
    resumeId === '__none__' ? null : resumeId === '__default__' ? defaultResume?._id || null : resumeId;
  const selectedResume = resumes.find((r) => r._id === resolvedResumeId) || null;

  const [modeOverride, setModeOverride] = useState<'live' | 'dry-run' | null>(null);
  const sendMode: 'live' | 'dry-run' =
    modeOverride || (settings.sending.dryRunMode ? 'dry-run' : 'live');

  const [pasteInput, setPasteInput] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [contactGroup, setContactGroup] = useState('All');
  const [editingRecipientIdx, setEditingRecipientIdx] = useState<number | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiJdText, setAiJdText] = useState('');
  const [aiPromptText, setAiPromptText] = useState('');
  const [aiCompany, setAiCompany] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [subjectIdeas, setSubjectIdeas] = useState<string[]>([]);

  React.useEffect(() => {
    if (!aiDraft) return;
    setCustomSubject(aiDraft.subject);
    setCustomBody(aiDraft.body);
    setUseCustomText(true);
    setShowPreview(true);
    setSubjectIdeas([]);
    onClearAiDraft?.();
  }, [aiDraft, onClearAiDraft]);

  const handleAiGenerate = async () => {
    if (!aiJdText.trim() && !aiPromptText.trim() && !roleOverride.trim()) {
      notify('Paste a job description or enter a short prompt.', 'error');
      return;
    }
    setAiBusy(true);
    try {
      const draft = await api.aiGenerateEmail({
        mode: 'jd',
        jobDescription: aiJdText.trim(),
        prompt: aiPromptText.trim(),
        role: roleOverride.trim() || effectiveRole,
        company: aiCompany.trim(),
      });
      setCustomSubject(draft.subject);
      setCustomBody(draft.body);
      if (draft.defaultRole && !roleOverride.trim()) {
        setRoleOverride(draft.defaultRole);
      }
      setUseCustomText(true);
      setShowPreview(true);
      setSubjectIdeas([]);
      setAiModalOpen(false);
      notify('AI tailored email ready! Review before sending.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI generation failed.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleAiRewrite = async (
    action: 'shorter' | 'formal' | 'friendly' | 'grammar' | 'subjects'
  ) => {
    const subj = effectiveSubject;
    const bodyText = effectiveBody;
    if (!bodyText.trim()) {
      notify('Write or select an email body first.', 'error');
      return;
    }
    setAiBusy(true);
    try {
      const result = await api.aiRewrite({ subject: subj, body: bodyText, action });
      if (action === 'subjects') {
        setSubjectIdeas(result.subjects || []);
        setUseCustomText(true);
        setShowPreview(true);
        notify('Pick a subject line below!', 'success');
      } else {
        setCustomSubject(result.subject || subj);
        setCustomBody(result.body || bodyText);
        setUseCustomText(true);
        setShowPreview(true);
        notify('Email polished with AI!', 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI rewrite failed.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const effectiveSubject = useCustomText
    ? customSubject
    : activeTemplate?.subject || 'Job Application — {{senderName}}';
  const effectiveBody = useCustomText ? customBody : activeTemplate?.body || '';
  const effectiveRole = roleOverride.trim() || activeTemplate?.defaultRole || 'Software Developer';

  const previewRecipient = recipients[0] || {
    email: 'hr@acme.com',
    name: 'Hiring Manager',
    company: 'Acme Corp',
    role: effectiveRole,
  };

  const renderedPreviewSubject = renderPreview(
    effectiveSubject,
    previewRecipient,
    settings.profile,
    effectiveRole
  );
  const renderedPreviewBody = renderPreview(
    effectiveBody,
    previewRecipient,
    settings.profile,
    effectiveRole
  );

  const groups = useMemo(() => {
    const set = new Set<string>(['All']);
    contacts.forEach((c) => set.add(c.group || 'General'));
    return Array.from(set);
  }, [contacts]);

  const filteredContacts = useMemo(() => {
    return contacts.filter((c) => {
      if (contactGroup !== 'All' && (c.group || 'General') !== contactGroup) return false;
      if (!contactSearch.trim()) return true;
      const q = contactSearch.toLowerCase();
      return (
        c.email.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q)
      );
    });
  }, [contacts, contactGroup, contactSearch]);

  const handleAddFromPaste = () => {
    const parsed = parseRecipientsText(pasteInput);
    if (parsed.length === 0) {
      notify('No valid email addresses detected.', 'error');
      return;
    }

    const existingSet = new Set(recipients.map((r) => r.email.toLowerCase()));
    const fresh: RecipientInput[] = [];
    let dupCount = 0;

    for (const item of parsed) {
      if (existingSet.has(item.email)) {
        dupCount++;
        continue;
      }
      const savedContact = contacts.find((c) => c.email.toLowerCase() === item.email);
      fresh.push({
        email: item.email,
        name: item.name || savedContact?.name || '',
        company: savedContact?.company || '',
        role: savedContact?.role || '',
        customNote: savedContact?.customNote || '',
      });
      existingSet.add(item.email);
    }

    if (fresh.length > 0) {
      onChangeRecipients([...recipients, ...fresh]);
      void onAutoSaveContacts(fresh);
      const savedSet = new Set(contacts.map((c) => c.email.toLowerCase()));
      const newContactCount = fresh.filter((r) => !savedSet.has(r.email.toLowerCase())).length;
      notify(
        `Added ${fresh.length} email${fresh.length > 1 ? 's' : ''}${
          newContactCount ? ` · ${newContactCount} saved to Contacts` : ''
        }${dupCount ? ` (${dupCount} already added)` : ''}`,
        'success'
      );
    } else {
      notify('All pasted emails are already in the list.', 'info');
    }
    setPasteInput('');
  };

  const toggleContact = (c: Contact) => {
    const exists = recipients.some((r) => r.email.toLowerCase() === c.email.toLowerCase());
    if (exists) {
      onChangeRecipients(recipients.filter((r) => r.email.toLowerCase() !== c.email.toLowerCase()));
    } else {
      onChangeRecipients([
        ...recipients,
        {
          email: c.email,
          name: c.name,
          company: c.company,
          role: c.role,
          customNote: c.customNote,
        },
      ]);
    }
  };

  const selectAllFilteredContacts = () => {
    const map = new Map(recipients.map((r) => [r.email.toLowerCase(), r]));
    filteredContacts.forEach((c) => {
      if (!map.has(c.email.toLowerCase())) {
        map.set(c.email.toLowerCase(), {
          email: c.email,
          name: c.name,
          company: c.company,
          role: c.role,
          customNote: c.customNote,
        });
      }
    });
    onChangeRecipients(Array.from(map.values()));
    notify(`Selected ${filteredContacts.length} contacts`, 'success');
  };

  const handleSelectTemplate = (tpl: EmailTemplate) => {
    onSelectTemplateId(tpl._id);
    setUseCustomText(false);
    setCustomSubject(tpl.subject);
    setCustomBody(tpl.body);
  };

  const handlePrimarySendClick = () => {
    // Auto-extract any emails still sitting inside the paste box on 1-click!
    let finalRecipients = recipients;
    if (pasteInput.trim()) {
      const parsed = parseRecipientsText(pasteInput);
      if (parsed.length > 0) {
        const existingSet = new Set(recipients.map((r) => r.email.toLowerCase()));
        const extras = parsed.filter((p) => !existingSet.has(p.email));
        if (extras.length > 0) {
          finalRecipients = [...recipients, ...extras];
          onChangeRecipients(finalRecipients);
          setPasteInput('');
        }
      }
    }

    if (finalRecipients.length === 0) {
      notify('Add at least one recipient email first.', 'error');
      return;
    }

    if (!effectiveSubject.trim() || !effectiveBody.trim()) {
      notify('Select a template or enter a subject & message.', 'error');
      return;
    }

    if (sendMode === 'live' && !settings.gmail.isConfigured) {
      notify('Configure Gmail API OAuth2 in Settings first, or switch to Dry-Run mode.', 'error');
      return;
    }

    if (finalRecipients.length >= 2 && sendMode === 'live') {
      setConfirmOpen(true);
      return;
    }

    executeSend(finalRecipients);
  };

  const executeSend = async (list: RecipientInput[]) => {
    setConfirmOpen(false);
    setIsSending(true);
    try {
      await onLaunchCampaign({
        templateId: useCustomText ? null : activeTemplate?._id || null,
        templateName: useCustomText ? 'Edited Template' : activeTemplate?.name || 'Custom Email',
        subject: effectiveSubject,
        body: effectiveBody,
        roleOverride: effectiveRole,
        resumeId: resolvedResumeId,
        mode: sendMode,
        recipients: list,
      });
    } finally {
      setIsSending(false);
    }
  };

  const editingRecipient = editingRecipientIdx !== null ? recipients[editingRecipientIdx] : null;

  const progressPct = activeCampaign
    ? Math.round(
        ((activeCampaign.sentCount + activeCampaign.failedCount) /
          Math.max(activeCampaign.totalCount, 1)) *
          100
      )
    : 0;

  return (
    <div className="space-y-4 pb-32 md:pb-10">
      {/* Live Campaign Progress Banner */}
      {activeCampaign && (
        <section className="overflow-hidden rounded-3xl border border-indigo-200 bg-white shadow-sm">
          <div className="flex items-center justify-between bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-white">
            <div className="flex min-w-0 items-center gap-2">
              <Zap className="h-4.5 w-4.5 shrink-0" />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{activeCampaign.templateName}</p>
                <p className="text-[11px] text-indigo-100">
                  {activeCampaign.mode === 'dry-run' ? 'Test / Dry-Run' : 'Gmail API'} ·{' '}
                  {activeCampaign.sentCount + activeCampaign.failedCount}/{activeCampaign.totalCount}{' '}
                  processed
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <StatusBadge status={activeCampaign.status} />
              {(activeCampaign.status === 'completed' ||
                activeCampaign.status === 'partial' ||
                activeCampaign.status === 'failed') && (
                <button
                  onClick={onClearActiveCampaign}
                  className="rounded-full bg-white/15 p-1.5 text-white transition hover:bg-white/25"
                  aria-label="Dismiss progress"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <div className="p-4">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            <div className="mt-3 max-h-48 space-y-2 overflow-y-auto pr-0.5">
              {activeCampaign.recipients.map((r) => (
                <div
                  key={r._id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900">{r.email}</p>
                    {r.error ? (
                      <p className="truncate text-[11px] text-rose-600">{r.error}</p>
                    ) : r.company || r.name ? (
                      <p className="truncate text-[11px] text-slate-500">
                        {[r.name, r.company].filter(Boolean).join(' · ')}
                      </p>
                    ) : null}
                  </div>
                  <StatusBadge status={r.status} />
                </div>
              ))}
            </div>

            {activeCampaign.failedCount > 0 && activeCampaign.status !== 'sending' && (
              <button
                onClick={() => onRetryFailed(activeCampaign._id)}
                className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-sm font-semibold text-white transition active:scale-[0.98]"
              >
                <RotateCcw className="h-4 w-4" />
                Retry {activeCampaign.failedCount} Failed Email
                {activeCampaign.failedCount > 1 ? 's' : ''}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Mode Switch + Setup Status */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xs">
        <button
          type="button"
          onClick={() => setModeOverride('dry-run')}
          className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
            sendMode === 'dry-run'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FlaskConical className="h-3.5 w-3.5" />
          Dry-Run Test
        </button>
        <button
          type="button"
          onClick={() => setModeOverride('live')}
          className={`flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition ${
            sendMode === 'live'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <Zap className="h-3.5 w-3.5" />
          Live Send
        </button>
      </div>

      {sendMode === 'live' && !settings.gmail.isConfigured && (
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="flex w-full items-center justify-between rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-left text-xs font-medium text-amber-900"
        >
          <span>Add your Gmail API OAuth2 credentials in Settings (or env vars) to send live emails.</span>
          <span className="ml-2 shrink-0 font-bold text-amber-700 underline">Setup</span>
        </button>
      )}

      {/* Step 1: Template Picker */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="mb-2.5 flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            1. Choose Template
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('templates')}
            className="text-xs font-semibold text-indigo-600"
          >
            Manage
          </button>
        </div>

        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 no-scrollbar">
          {templates.map((tpl) => {
            const active = activeTemplate?._id === tpl._id && !useCustomText;
            return (
              <button
                key={tpl._id}
                type="button"
                onClick={() => handleSelectTemplate(tpl)}
                className={`shrink-0 rounded-2xl border px-3.5 py-2 text-left transition active:scale-[0.98] ${
                  active
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm shadow-indigo-200'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-200'
                }`}
              >
                <div className="text-xs font-bold">{tpl.name}</div>
                <div className={`text-[10px] ${active ? 'text-indigo-100' : 'text-slate-500'}`}>
                  {tpl.category}
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Target Role (optional override)
            </span>
            <input
              type="text"
              value={roleOverride}
              onChange={(e) => setRoleOverride(e.target.value)}
              placeholder={activeTemplate?.defaultRole || 'e.g. Full-Stack Developer'}
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Attach Resume
            </span>
            <div className="relative">
              <Paperclip className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <select
                value={resumeId}
                onChange={(e) => setResumeId(e.target.value)}
                className="h-11 w-full appearance-none rounded-2xl border border-slate-200 bg-slate-50 pr-9 pl-9 text-sm text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              >
                <option value="__default__">
                  {defaultResume ? `Default: ${defaultResume.label || defaultResume.originalName}` : 'No resume uploaded'}
                </option>
                {resumes
                  .filter((r) => r._id !== defaultResume?._id)
                  .map((r) => (
                    <option key={r._id} value={r._id}>
                      {r.label || r.originalName}
                    </option>
                  ))}
                <option value="__none__">Don't attach a resume</option>
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </label>
        </div>

        {!selectedResume && resumes.length === 0 && (
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="mt-2.5 flex w-full items-center gap-2 rounded-2xl border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-600 hover:border-indigo-300 hover:text-indigo-600"
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>Upload your resume PDF in Settings to auto-attach it</span>
          </button>
        )}
      </section>

      {/* Step 2: Multiple Recipients */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Users className="h-4 w-4 text-indigo-600" />
            2. Recipients
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
              {recipients.length}
            </span>
          </h2>
          <div className="flex items-center gap-2">
            {recipients.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeRecipients([])}
                className="text-xs font-semibold text-rose-600"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowContactsModal(true)}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" />
              Saved ({contacts.length})
            </button>
          </div>
        </div>

        <textarea
          rows={3}
          value={pasteInput}
          onChange={(e) => setPasteInput(e.target.value)}
          placeholder="Paste multiple emails (comma, space, newline, or Name <hr@co.com>)..."
          className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
        />

        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={handleAddFromPaste}
            disabled={!pasteInput.trim()}
            className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-slate-900 px-4 text-xs font-semibold text-white transition active:scale-[0.98] disabled:opacity-40"
          >
            <Plus className="h-4 w-4" />
            Extract & Add Emails
          </button>
        </div>

        {recipients.length > 0 && (
          <div className="mt-3">
            <p className="mb-1.5 text-[11px] text-slate-500">
              Each person gets a separate private email. Tap a chip to personalize name/company.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {recipients.map((r, idx) => (
                <div
                  key={r.email}
                  className="group flex max-w-full items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/70 py-1 pr-1 pl-2.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setEditingRecipientIdx(idx)}
                    className="flex min-w-0 items-center gap-1 text-left font-medium text-indigo-900"
                  >
                    <span className="truncate max-w-[190px] sm:max-w-[260px]">
                      {r.name ? `${r.name} (${r.company || r.email})` : r.email}
                    </span>
                    <UserPen className="h-3 w-3 shrink-0 opacity-60" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeRecipients(recipients.filter((_, i) => i !== idx))
                    }
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/80 text-indigo-700 hover:bg-rose-100 hover:text-rose-700"
                    aria-label={`Remove ${r.email}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Step 3: Preview / Customize */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((p) => !p)}
            className="flex flex-1 items-center gap-1.5 text-left text-sm font-bold text-slate-900"
          >
            {showPreview ? (
              <EyeOff className="h-4 w-4 text-indigo-600" />
            ) : (
              <Eye className="h-4 w-4 text-indigo-600" />
            )}
            3. Preview & Tweak Email
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-indigo-50 px-2.5 text-[11px] font-bold text-indigo-700 active:scale-95"
            >
              <Sparkles className="h-3 w-3" />
              AI Tailor
            </button>
            <button
              type="button"
              onClick={() => {
                if (!useCustomText) {
                  setCustomSubject(effectiveSubject);
                  setCustomBody(effectiveBody);
                }
                setUseCustomText((prev) => !prev);
                setShowPreview(true);
              }}
              className="text-xs font-semibold text-indigo-600"
            >
              {useCustomText ? 'Reset to template' : 'Edit text'}
            </button>
          </div>
        </div>

        <p className="mt-2 truncate rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <span className="font-semibold text-slate-500">Subject: </span>
          {renderedPreviewSubject}
        </p>

        {showPreview && (
          <div className="mt-3 space-y-3">
            {useCustomText ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['shorter', 'Shorter'],
                      ['formal', 'Formal'],
                      ['friendly', 'Friendly'],
                      ['grammar', 'Fix Grammar'],
                      ['subjects', 'Subject Ideas'],
                    ] as const
                  ).map(([action, label]) => (
                    <button
                      key={action}
                      type="button"
                      disabled={aiBusy}
                      onClick={() => handleAiRewrite(action)}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/70 px-2.5 text-[11px] font-semibold text-indigo-700 active:scale-95 disabled:opacity-50"
                    >
                      {aiBusy ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Wand2 className="h-3 w-3" />
                      )}
                      {label}
                    </button>
                  ))}
                </div>
                {subjectIdeas.length > 0 && (
                  <div className="space-y-1 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-2.5">
                    <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                      Tap a subject line to use it
                    </p>
                    {subjectIdeas.map((idea) => (
                      <button
                        key={idea}
                        type="button"
                        onClick={() => {
                          setCustomSubject(idea);
                          setSubjectIdeas([]);
                        }}
                        className="block w-full rounded-xl bg-white px-2.5 py-1.5 text-left text-xs font-medium text-slate-800 hover:bg-indigo-100/60"
                      >
                        {idea}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
                <textarea
                  rows={8}
                  value={customBody}
                  onChange={(e) => setCustomBody(e.target.value)}
                  className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </>
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    Preview for <strong className="text-slate-700">{previewRecipient.email}</strong>
                  </span>
                  {selectedResume && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 border border-slate-200">
                      <Paperclip className="h-2.5 w-2.5" />
                      {selectedResume.originalName}
                    </span>
                  )}
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-800">
                  {renderedPreviewBody}
                </pre>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Desktop inline send button */}
      <div className="hidden md:block">
        <button
          type="button"
          onClick={handlePrimarySendClick}
          disabled={isSending}
          className={`flex h-13 w-full items-center justify-center gap-2 rounded-2xl px-6 text-base font-bold text-white shadow-lg transition active:scale-[0.99] disabled:opacity-60 ${
            sendMode === 'live'
              ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-200'
              : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-200'
          }`}
        >
          <Send className="h-5 w-5" />
          {isSending
            ? 'Launching...'
            : sendMode === 'dry-run'
              ? `Test Send to ${recipients.length || 0} Email${recipients.length === 1 ? '' : 's'}`
              : `Send to ${recipients.length || 0} Email${recipients.length === 1 ? '' : 's'} Now`}
        </button>
      </div>

      {/* Sticky Thumb-Friendly One-Click Send Bar on 6.3" Phone */}
      <div className="fixed inset-x-0 z-30 px-3 bottom-cta-offset md:hidden">
        <button
          type="button"
          onClick={handlePrimarySendClick}
          disabled={isSending}
          className={`flex h-14 w-full items-center justify-center gap-2 rounded-2xl px-5 text-base font-bold text-white shadow-xl transition active:scale-[0.98] disabled:opacity-60 ${
            sendMode === 'live'
              ? 'bg-emerald-600 shadow-emerald-900/20'
              : 'bg-indigo-600 shadow-indigo-900/20'
          }`}
        >
          <Send className="h-5 w-5" />
          {isSending
            ? 'Starting...'
            : sendMode === 'dry-run'
              ? `Test Send (${recipients.length})`
              : `Send to ${recipients.length} Email${recipients.length === 1 ? '' : 's'}`}
        </button>
      </div>

      {/* Pick Saved Contacts Modal */}
      <Modal
        open={showContactsModal}
        onClose={() => setShowContactsModal(false)}
        title="Pick Saved Contacts"
        subtitle={`${recipients.length} selected for this send`}
        footer={
          <button
            type="button"
            onClick={() => setShowContactsModal(false)}
            className="flex h-11 w-full items-center justify-center rounded-2xl bg-indigo-600 text-sm font-bold text-white"
          >
            Done ({recipients.length} selected)
          </button>
        }
      >
        {contacts.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm text-slate-600">No saved contacts yet.</p>
            <button
              type="button"
              onClick={() => {
                setShowContactsModal(false);
                onNavigate('contacts');
              }}
              className="mt-3 rounded-xl bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700"
            >
              Go to Contacts to add emails
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <input
              type="search"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Search name, company, or email..."
              className="h-10 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {groups.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setContactGroup(g)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                      contactGroup === g
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={selectAllFilteredContacts}
                className="shrink-0 text-xs font-bold text-indigo-600"
              >
                Select all
              </button>
            </div>

            <div className="space-y-2">
              {filteredContacts.map((c) => {
                const checked = recipients.some(
                  (r) => r.email.toLowerCase() === c.email.toLowerCase()
                );
                return (
                  <button
                    key={c._id}
                    type="button"
                    onClick={() => toggleContact(c)}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3 text-left transition ${
                      checked
                        ? 'border-indigo-400 bg-indigo-50/70'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {c.name || c.email}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {c.company ? `${c.company} · ` : ''}
                        {c.email}
                      </p>
                    </div>
                    <div
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${
                        checked
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {checked && <CheckCircle2 className="h-4 w-4" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </Modal>

      {/* Personalize Individual Recipient Modal */}
      <Modal
        open={editingRecipient !== null}
        onClose={() => setEditingRecipientIdx(null)}
        title="Personalize Recipient"
        subtitle={editingRecipient?.email}
        footer={
          <button
            type="button"
            onClick={() => setEditingRecipientIdx(null)}
            className="flex h-11 w-full items-center justify-center rounded-2xl bg-indigo-600 text-sm font-bold text-white"
          >
            Save Personalization
          </button>
        }
      >
        {editingRecipient && editingRecipientIdx !== null && (
          <div className="space-y-3">
            {(
              [
                ['name', 'Recruiter / Contact Name', 'e.g. Priya Sharma'],
                ['company', 'Company Name', 'e.g. Razorpay'],
                ['role', 'Role Override', 'e.g. Node.js Backend Engineer'],
                ['customNote', 'Custom Sentence (replaces {{customNote}})', 'e.g. Loved your recent engineering post!'],
              ] as const
            ).map(([field, label, placeholder]) => (
              <label key={field} className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">{label}</span>
                {field === 'customNote' ? (
                  <textarea
                    rows={3}
                    value={editingRecipient[field] || ''}
                    onChange={(e) => {
                      const next = [...recipients];
                      next[editingRecipientIdx] = {
                        ...next[editingRecipientIdx],
                        [field]: e.target.value,
                      };
                      onChangeRecipients(next);
                    }}
                    placeholder={placeholder}
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                ) : (
                  <input
                    type="text"
                    value={editingRecipient[field] || ''}
                    onChange={(e) => {
                      const next = [...recipients];
                      next[editingRecipientIdx] = {
                        ...next[editingRecipientIdx],
                        [field]: e.target.value,
                      };
                      onChangeRecipients(next);
                    }}
                    placeholder={placeholder}
                    className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                )}
              </label>
            ))}
          </div>
        )}
      </Modal>

      {/* Confirm Live Blast Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`Send ${recipients.length} Live Emails?`}
        subtitle="Each recipient receives a separate personalized email"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="flex h-11 flex-1 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => executeSend(recipients)}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 text-sm font-bold text-white"
            >
              <Send className="h-4 w-4" />
              Yes, Send All
            </button>
          </div>
        }
      >
        <div className="space-y-2.5 text-sm text-slate-700">
          <p>
            <strong>Template:</strong> {useCustomText ? 'Edited Template' : activeTemplate?.name}
          </p>
          <p>
            <strong>From:</strong> {settings.gmail.fromEmail || settings.gmail.user}
          </p>
          <p>
            <strong>Attachment:</strong> {selectedResume ? selectedResume.originalName : 'None'}
          </p>
          <p>
            <strong>Throttle delay:</strong> {(settings.sending.delayMs / 1000).toFixed(1)}s between
            emails
          </p>
        </div>
      </Modal>

      {/* AI JD-to-Email Tailor Modal */}
      <Modal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        title="Tailor Email with AI"
        subtitle="Paste a job description or quick note — Gemini drafts a personalized email"
        footer={
          <button
            type="button"
            disabled={aiBusy}
            onClick={handleAiGenerate}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 text-sm font-bold text-white disabled:opacity-60"
          >
            {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {aiBusy ? 'Generating...' : 'Generate Tailored Email'}
          </button>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Company (optional)
            </span>
            <input
              type="text"
              value={aiCompany}
              onChange={(e) => setAiCompany(e.target.value)}
              placeholder="e.g. Acme Corp"
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Paste Job Description (optional)
            </span>
            <textarea
              rows={5}
              value={aiJdText}
              onChange={(e) => setAiJdText(e.target.value)}
              placeholder="Paste the LinkedIn / Naukri / Indeed JD here..."
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Extra instructions (optional)
            </span>
            <input
              type="text"
              value={aiPromptText}
              onChange={(e) => setAiPromptText(e.target.value)}
              placeholder="e.g. Highlight Node.js APIs & MongoDB, keep under 100 words"
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>
        </div>
      </Modal>
    </div>
  );
};
