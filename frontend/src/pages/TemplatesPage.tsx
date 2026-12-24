import React, { useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  Send,
  Star,
  RotateCcw,
  Sparkles,
  Copy,
  Loader2,
} from 'lucide-react';
import { api } from '../api';
import type { EmailTemplate, TemplateCategory, UserProfile } from '../types';
import { TEMPLATE_VARIABLES, renderPreview } from '../utils/template';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';

interface TemplatesPageProps {
  templates: EmailTemplate[];
  profile: UserProfile;
  onUseTemplate: (templateId: string) => void;
  onCreate: (payload: Partial<EmailTemplate>) => Promise<void>;
  onUpdate: (id: string, payload: Partial<EmailTemplate>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const CATEGORIES: Array<TemplateCategory | 'All'> = [
  'All',
  'Full-Stack',
  'Backend',
  'Frontend',
  'Internship',
  'Referral',
  'Follow-Up',
  'Custom',
];

export const TemplatesPage: React.FC<TemplatesPageProps> = ({
  templates,
  profile,
  onUseTemplate,
  onCreate,
  onUpdate,
  onDelete,
  onResetDefaults,
  notify,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<TemplateCategory | 'All'>('All');
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<EmailTemplate | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<TemplateCategory>('Custom');
  const [defaultRole, setDefaultRole] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [previewTpl, setPreviewTpl] = useState<EmailTemplate | null>(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);

  const handleGenerateTemplate = async () => {
    if (!aiPrompt.trim() && !defaultRole.trim()) {
      notify('Enter a short prompt or default role for AI.', 'error');
      return;
    }
    setAiGenerating(true);
    try {
      const draft = await api.aiGenerateEmail({
        mode: 'template',
        prompt: aiPrompt.trim() || `Write a ${category} job application template`,
        role: defaultRole.trim(),
        category,
      });
      if (!name.trim()) setName(draft.name);
      if (draft.defaultRole) setDefaultRole(draft.defaultRole);
      setSubject(draft.subject);
      setBody(draft.body);
      notify('Template drafted with AI!', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI generation failed.', 'error');
    } finally {
      setAiGenerating(false);
    }
  };

  const filtered = useMemo(
    () =>
      templates.filter((t) => categoryFilter === 'All' || t.category === categoryFilter),
    [templates, categoryFilter]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setCategory('Custom');
    setDefaultRole('Software Developer');
    setSubject('Application for {{role}} at {{company}} — {{senderName}}');
    setBody(
      `Hi {{name}},\n\nI'm applying for the {{role}} role at {{company}}.\n\n{{customNote}}\n\nI've attached my resume for your review.\n\nBest regards,\n{{senderName}}\n{{phone}}`
    );
    setIsDefault(false);
    setEditorOpen(true);
  };

  const openEdit = (tpl: EmailTemplate) => {
    setEditing(tpl);
    setName(tpl.name);
    setCategory(tpl.category);
    setDefaultRole(tpl.defaultRole || '');
    setSubject(tpl.subject);
    setBody(tpl.body);
    setIsDefault(tpl.isDefault);
    setEditorOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !subject.trim() || !body.trim()) {
      notify('Name, subject, and body are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        category,
        defaultRole: defaultRole.trim(),
        subject: subject.trim(),
        body,
        isDefault,
      };
      if (editing) {
        await onUpdate(editing._id, payload);
      } else {
        await onCreate(payload);
      }
      setEditorOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (tpl: EmailTemplate) => {
    await onCreate({
      name: `${tpl.name} (Copy)`,
      category: tpl.category,
      defaultRole: tpl.defaultRole,
      subject: tpl.subject,
      body: tpl.body,
      isDefault: false,
    });
  };

  return (
    <div className="space-y-4 pb-8">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Templates</h2>
          <p className="text-xs text-slate-500">
            {templates.length} ready-to-send job email templates
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetDefaults}
            className="flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 active:scale-95"
            title="Restore predefined templates"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-indigo-600 px-3.5 text-xs font-bold text-white shadow-sm active:scale-95"
          >
            <Plus className="h-4 w-4" />
            New
          </button>
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 no-scrollbar">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              categoryFilter === cat
                ? 'bg-slate-900 text-white'
                : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No templates in this category"
          description="Create a custom job application template or restore the predefined templates."
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white"
            >
              Create Template
            </button>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((tpl) => (
            <article
              key={tpl._id}
              className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-2xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-bold text-slate-900">{tpl.name}</h3>
                    {tpl.isDefault && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        <Star className="h-2.5 w-2.5 fill-amber-600" />
                        Default
                      </span>
                    )}
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {tpl.category}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs font-medium text-slate-700">{tpl.subject}</p>
                </div>
              </div>

              <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-500">
                {tpl.body}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => onUseTemplate(tpl._id)}
                  className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 text-xs font-bold text-white active:scale-[0.98]"
                >
                  <Send className="h-3.5 w-3.5" />
                  Use Template
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTpl(tpl)}
                  className="flex h-9 items-center justify-center rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700"
                >
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(tpl)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600"
                  aria-label="Edit template"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDuplicate(tpl)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-600"
                  aria-label="Duplicate template"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(tpl._id)}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600"
                  aria-label="Delete template"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editing ? 'Edit Template' : 'New Template'}
        subtitle="Use {{variables}} to personalize every email automatically"
        footer={
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex h-11 w-full items-center justify-center rounded-2xl bg-indigo-600 text-sm font-bold text-white disabled:opacity-60"
          >
            {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Template'}
          </button>
        }
      >
        <div className="space-y-3">
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3">
            <span className="mb-1.5 flex items-center gap-1 text-[11px] font-bold text-indigo-800">
              <Sparkles className="h-3.5 w-3.5" />
              Generate Template with AI
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="e.g. Node.js backend internship cold mail"
                className="h-9 flex-1 rounded-xl border border-indigo-200 bg-white px-3 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={aiGenerating}
                onClick={handleGenerateTemplate}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 text-xs font-bold text-white disabled:opacity-60"
              >
                {aiGenerating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Draft
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Template Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Startup Backend Outreach"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TemplateCategory)}
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              >
                {CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Default Role</span>
            <input
              type="text"
              value={defaultRole}
              onChange={(e) => setDefaultRole(e.target.value)}
              placeholder="e.g. Full-Stack Developer"
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Subject Line</span>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>

          <div>
            <span className="mb-1.5 block text-[11px] font-semibold text-slate-500">
              Tap a variable to insert into body
            </span>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATE_VARIABLES.map((v) => (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => setBody((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') || !prev ? '' : ' '}${v.key}`)}
                  className="rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 active:scale-95"
                >
                  {v.key}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Email Body</span>
            <textarea
              rows={9}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>

          <label className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600"
            />
            Set as default template on Quick Send
          </label>
        </div>
      </Modal>

      {/* Preview Modal */}
      <Modal
        open={previewTpl !== null}
        onClose={() => setPreviewTpl(null)}
        title={previewTpl?.name || 'Preview'}
        subtitle="Sample preview using Acme Corp"
        footer={
          previewTpl && (
            <button
              type="button"
              onClick={() => {
                const id = previewTpl._id;
                setPreviewTpl(null);
                onUseTemplate(id);
              }}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 text-sm font-bold text-white"
            >
              <Send className="h-4 w-4" />
              Use in Quick Send
            </button>
          )
        }
      >
        {previewTpl && (
          <div className="space-y-3">
            <div className="rounded-2xl bg-slate-50 px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-slate-500">Subject: </span>
              <span className="font-semibold text-slate-900">
                {renderPreview(
                  previewTpl.subject,
                  { name: 'Priya', company: 'Acme Corp', role: previewTpl.defaultRole },
                  profile,
                  previewTpl.defaultRole
                )}
              </span>
            </div>
            <pre className="whitespace-pre-wrap rounded-2xl border border-slate-200 bg-white p-3.5 font-sans text-xs leading-relaxed text-slate-800">
              {renderPreview(
                previewTpl.body,
                {
                  name: 'Priya',
                  company: 'Acme Corp',
                  role: previewTpl.defaultRole,
                  customNote: 'I recently built a full-stack app using React, TypeScript, and Node.js.',
                },
                profile,
                previewTpl.defaultRole
              )}
            </pre>
          </div>
        )}
      </Modal>
    </div>
  );
};
