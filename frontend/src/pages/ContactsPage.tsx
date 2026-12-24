import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Trash2,
  Send,
  Upload,
  Users,
  ClipboardPaste,
  CheckCircle2,
  Pencil,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { api } from '../api';
import type { Contact, RecipientInput } from '../types';
import { parseCsvContacts, formatRelativeTime } from '../utils/emails';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';

interface ContactsPageProps {
  contacts: Contact[];
  onCreate: (payload: Partial<Contact>) => Promise<void>;
  onUpdate: (id: string, payload: Partial<Contact>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onBulkDelete: (ids: string[]) => Promise<void>;
  onBulkParse: (payload: {
    rawText: string;
    group?: string;
    company?: string;
    role?: string;
  }) => Promise<void>;
  onBulkImport: (contacts: Partial<Contact>[]) => Promise<void>;
  onSendToSelected: (recipients: RecipientInput[]) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const ContactsPage: React.FC<ContactsPageProps> = ({
  contacts,
  onCreate,
  onUpdate,
  onDelete,
  onBulkDelete,
  onBulkParse,
  onBulkImport,
  onSendToSelected,
  notify,
}) => {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('All');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [group, setGroup] = useState('General');
  const [customNote, setCustomNote] = useState('');

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkGroup, setBulkGroup] = useState('General');
  const [bulkCompany, setBulkCompany] = useState('');
  const [bulkRole, setBulkRole] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [aiParsing, setAiParsing] = useState(false);

  const handleAiSmartParse = async () => {
    if (!bulkText.trim()) {
      notify('Paste a LinkedIn post, message, or email list first.', 'error');
      return;
    }
    setAiParsing(true);
    try {
      const { contacts: extracted } = await api.aiParseContacts(bulkText);
      if (!extracted.length) {
        notify('AI could not find any valid emails in that text.', 'info');
        return;
      }
      await onBulkImport(
        extracted.map((c) => ({
          email: c.email,
          name: c.name,
          company: c.company || bulkCompany.trim(),
          role: c.role || bulkRole.trim(),
          group: bulkGroup.trim() || 'General',
        }))
      );
      setBulkText('');
      setBulkOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI smart extract failed.', 'error');
    } finally {
      setAiParsing(false);
    }
  };

  const csvInputRef = useRef<HTMLInputElement>(null);

  const groups = useMemo(() => {
    const s = new Set<string>(['All']);
    contacts.forEach((c) => s.add(c.group || 'General'));
    return Array.from(s);
  }, [contacts]);

  const filtered = useMemo(() => {
    return contacts.filter((c) => {
      if (groupFilter !== 'All' && (c.group || 'General') !== groupFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        c.email.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.role.toLowerCase().includes(q)
      );
    });
  }, [contacts, groupFilter, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    const filteredIds = filtered.map((c) => c._id);
    const allSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !filteredIds.includes(id)));
    } else {
      setSelectedIds(Array.from(new Set([...selectedIds, ...filteredIds])));
    }
  };

  const openAdd = () => {
    setEditing(null);
    setEmail('');
    setName('');
    setCompany('');
    setRole('');
    setGroup(groupFilter !== 'All' ? groupFilter : 'General');
    setCustomNote('');
    setContactModalOpen(true);
  };

  const openEdit = (c: Contact) => {
    setEditing(c);
    setEmail(c.email);
    setName(c.name);
    setCompany(c.company);
    setRole(c.role);
    setGroup(c.group || 'General');
    setCustomNote(c.customNote || '');
    setContactModalOpen(true);
  };

  const handleSaveContact = async () => {
    if (!email.trim()) {
      notify('Email address is required.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        email: email.trim(),
        name: name.trim(),
        company: company.trim(),
        role: role.trim(),
        group: group.trim() || 'General',
        customNote: customNote.trim(),
      };
      if (editing) {
        await onUpdate(editing._id, payload);
      } else {
        await onCreate(payload);
      }
      setContactModalOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkSave = async () => {
    if (!bulkText.trim()) {
      notify('Paste at least one email address.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await onBulkParse({
        rawText: bulkText,
        group: bulkGroup.trim() || 'General',
        company: bulkCompany.trim(),
        role: bulkRole.trim(),
      });
      setBulkText('');
      setBulkOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseCsvContacts(text);
      if (parsed.length === 0) {
        notify('No valid emails found in that CSV file.', 'error');
        return;
      }
      await onBulkImport(parsed);
    } catch {
      notify('Failed to read CSV file.', 'error');
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  const handleSendSelected = () => {
    const chosen = contacts
      .filter((c) => selectedIds.includes(c._id))
      .map((c) => ({
        email: c.email,
        name: c.name,
        company: c.company,
        role: c.role,
        customNote: c.customNote,
      }));
    if (chosen.length === 0) return;
    onSendToSelected(chosen);
  };

  return (
    <div className="space-y-4 pb-28 md:pb-8">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Contacts</h2>
          <p className="text-xs text-slate-500">{contacts.length} saved recruiter emails</p>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleCsvUpload}
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="flex h-10 w-10 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 active:scale-95"
            title="Import CSV (email,name,company,role,group)"
          >
            <Upload className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setBulkOpen(true)}
            className="flex h-10 items-center gap-1 rounded-2xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-bold text-indigo-700 active:scale-95"
          >
            <ClipboardPaste className="h-4 w-4" />
            Bulk
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="flex h-10 items-center gap-1 rounded-2xl bg-indigo-600 px-3 text-xs font-bold text-white active:scale-95"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>
      </div>

      {/* Search + Group Filters */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search email, name, or company..."
            className="h-11 w-full rounded-2xl border border-slate-200 bg-white pr-3.5 pl-10 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 no-scrollbar">
            {groups.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroupFilter(g)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                  groupFilter === g
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
          {filtered.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="shrink-0 text-xs font-bold text-indigo-600"
            >
              {filtered.every((c) => selectedIds.includes(c._id)) ? 'Deselect' : 'Select all'}
            </button>
          )}
        </div>
      </div>

      {/* Selected Action Bar (Desktop & Mobile) */}
      {selectedIds.length > 0 && (
        <div className="sticky top-16 z-20 flex items-center justify-between gap-2 rounded-2xl bg-slate-900 px-3.5 py-2.5 text-white shadow-lg">
          <span className="text-xs font-bold">{selectedIds.length} selected</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await onBulkDelete(selectedIds);
                setSelectedIds([]);
              }}
              className="flex h-8 items-center gap-1 rounded-xl bg-rose-600 px-2.5 text-xs font-semibold"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
            <button
              type="button"
              onClick={handleSendSelected}
              className="flex h-8 items-center gap-1 rounded-xl bg-indigo-500 px-3 text-xs font-bold"
            >
              <Send className="h-3.5 w-3.5" />
              Send Email
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No recruiter contacts yet"
          description="Save HR and hiring manager emails once, then select and apply to all of them in one click."
          action={
            <button
              type="button"
              onClick={() => setBulkOpen(true)}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white"
            >
              Bulk Paste Emails
            </button>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {filtered.map((c) => {
            const checked = selectedIds.includes(c._id);
            return (
              <div
                key={c._id}
                className={`flex items-center gap-3 rounded-2xl border p-3 transition ${
                  checked
                    ? 'border-indigo-400 bg-indigo-50/50'
                    : 'border-slate-200/80 bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSelect(c._id)}
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition ${
                    checked
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                  aria-label={`Select ${c.email}`}
                >
                  {checked && <CheckCircle2 className="h-4 w-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => toggleSelect(c._id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {c.name || c.email}
                    </p>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                      {c.group || 'General'}
                    </span>
                  </div>
                  <p className="truncate text-xs text-slate-500">{c.email}</p>
                  {(c.company || c.role || c.lastSentAt) && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-400">
                      {[
                        c.company,
                        c.role,
                        c.lastSentAt ? `Sent ${formatRelativeTime(c.lastSentAt)}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                </button>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                    aria-label="Edit contact"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(c._id)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl text-rose-500 hover:bg-rose-50"
                    aria-label="Delete contact"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Contact Modal */}
      <Modal
        open={contactModalOpen}
        onClose={() => setContactModalOpen(false)}
        title={editing ? 'Edit Contact' : 'Add Contact'}
        footer={
          <button
            type="button"
            disabled={submitting}
            onClick={handleSaveContact}
            className="flex h-11 w-full items-center justify-center rounded-2xl bg-indigo-600 text-sm font-bold text-white disabled:opacity-60"
          >
            {submitting ? 'Saving...' : editing ? 'Save Contact' : 'Add Contact'}
          </button>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Email *</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="hr@company.com"
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Recruiter name"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Company</span>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Company name"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Role</span>
              <input
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="e.g. Backend Engineer"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Group Tag</span>
              <input
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="Startups, MNC, Referrals..."
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Custom Note</span>
            <textarea
              rows={2}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Optional personal note for {{customNote}}"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>
        </div>
      </Modal>

      {/* Bulk Paste Modal */}
      <Modal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title="Bulk Paste Emails"
        subtitle="Paste messy text — we automatically extract unique emails"
        footer={
          <div className="flex gap-2">
            <button
              type="button"
              disabled={aiParsing || submitting}
              onClick={handleAiSmartParse}
              className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-2xl border border-indigo-200 bg-indigo-50 text-xs font-bold text-indigo-700 disabled:opacity-60"
            >
              {aiParsing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {aiParsing ? 'Parsing...' : 'AI Smart Extract'}
            </button>
            <button
              type="button"
              disabled={submitting || aiParsing}
              onClick={handleBulkSave}
              className="flex h-11 flex-1 items-center justify-center rounded-2xl bg-indigo-600 text-xs font-bold text-white disabled:opacity-60"
            >
              {submitting ? 'Saving...' : 'Fast Save'}
            </button>
          </div>
        }
      >
        <div className="space-y-3">
          <textarea
            rows={6}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            placeholder={`hr@startup.io\n"Riya Verma" <riya@techcorp.com>\ntalent@acme.com, careers@beta.in`}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Assign Group</span>
              <input
                type="text"
                value={bulkGroup}
                onChange={(e) => setBulkGroup(e.target.value)}
                placeholder="Startups"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">Default Role (opt.)</span>
              <input
                type="text"
                value={bulkRole}
                onChange={(e) => setBulkRole(e.target.value)}
                placeholder="Full-Stack Developer"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">
              Company (optional, if all are from one company)
            </span>
            <input
              type="text"
              value={bulkCompany}
              onChange={(e) => setBulkCompany(e.target.value)}
              placeholder="Acme Corp"
              className="h-11 w-full rounded-2xl border border-slate-200 bg-slate-50 px-3.5 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </label>
          <p className="text-[11px] text-slate-500">
            CSV upload tip: columns supported are <code>email,name,company,role,group</code>.
          </p>
        </div>
      </Modal>
    </div>
  );
};
