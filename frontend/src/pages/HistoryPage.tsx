import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Trash2,
  History,
  Paperclip,
  Send,
  FlaskConical,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { api } from '../api';
import type { Campaign, RecipientInput } from '../types';
import { formatRelativeTime } from '../utils/emails';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';

interface HistoryPageProps {
  campaigns: Campaign[];
  onRetryFailed: (campaignId: string) => Promise<void>;
  onDelete: (campaignId: string) => Promise<void>;
  onReuseRecipients: (recipients: RecipientInput[], templateId: string | null) => void;
  onAiFollowUp: (
    recipients: RecipientInput[],
    draft: { subject: string; body: string }
  ) => void;
  notify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({
  campaigns,
  onRetryFailed,
  onDelete,
  onReuseRecipients,
  onAiFollowUp,
  notify,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [followUpLoadingId, setFollowUpLoadingId] = useState<string | null>(null);

  const handleFollowUp = async (c: Campaign) => {
    setFollowUpLoadingId(c._id);
    try {
      const first = c.recipients[0];
      const draft = await api.aiFollowUp({
        subject: c.subject,
        role: c.roleOverride || first?.role || '',
        company: first?.company || '',
      });
      onAiFollowUp(
        c.recipients.map((r) => ({
          email: r.email,
          name: r.name,
          company: r.company,
          role: r.role,
          customNote: r.customNote,
        })),
        draft
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI follow-up failed.', 'error');
    } finally {
      setFollowUpLoadingId(null);
    }
  };

  const totals = campaigns.reduce(
    (acc, c) => {
      acc.sent += c.sentCount;
      acc.failed += c.failedCount;
      return acc;
    },
    { sent: 0, failed: 0 }
  );

  return (
    <div className="space-y-4 pb-8">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Send History</h2>
        <p className="text-xs text-slate-500">Track every job application email batch</p>
      </div>

      {/* Compact Stats Row */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3 text-center">
          <p className="text-xl font-extrabold text-slate-900">{campaigns.length}</p>
          <p className="text-[11px] font-medium text-slate-500">Batches</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-center">
          <p className="text-xl font-extrabold text-emerald-700">{totals.sent}</p>
          <p className="text-[11px] font-medium text-emerald-700">Delivered</p>
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-center">
          <p className="text-xl font-extrabold text-rose-700">{totals.failed}</p>
          <p className="text-[11px] font-medium text-rose-700">Failed</p>
        </div>
      </div>

      {campaigns.length === 0 ? (
        <EmptyState
          icon={History}
          title="No campaigns sent yet"
          description="Your sent job applications and per-recipient delivery logs will show up here."
        />
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => {
            const expanded = expandedId === c._id;
            return (
              <article
                key={c._id}
                className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xs"
              >
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : c._id)}
                  className="flex w-full items-start justify-between gap-2 p-4 text-left"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="truncate text-sm font-bold text-slate-900">
                        {c.templateName}
                      </h3>
                      {c.mode === 'dry-run' && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                          <FlaskConical className="h-2.5 w-2.5" />
                          Test
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-xs text-slate-500">{c.subject}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <StatusBadge status={c.status} />
                      <span>
                        <strong className="text-slate-700">{c.sentCount}</strong>/{c.totalCount} sent
                      </span>
                      {c.failedCount > 0 && (
                        <span className="font-semibold text-rose-600">{c.failedCount} failed</span>
                      )}
                      <span>· {formatRelativeTime(c.createdAt)}</span>
                    </div>
                    {c.resumeName && (
                      <p className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-slate-500">
                        <Paperclip className="h-3 w-3" />
                        {c.resumeName}
                      </p>
                    )}
                  </div>
                  <div className="mt-1 text-slate-400">
                    {expanded ? (
                      <ChevronUp className="h-5 w-5" />
                    ) : (
                      <ChevronDown className="h-5 w-5" />
                    )}
                  </div>
                </button>

                {expanded && (
                  <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                    <div className="max-h-60 space-y-2 overflow-y-auto">
                      {c.recipients.map((r) => (
                        <div
                          key={r._id}
                          className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/70 bg-white px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {r.email}
                            </p>
                            {r.error ? (
                              <p className="text-[11px] text-rose-600">{r.error}</p>
                            ) : (
                              <p className="truncate text-[11px] text-slate-500">
                                {r.renderedSubject || [r.name, r.company].filter(Boolean).join(' · ')}
                              </p>
                            )}
                          </div>
                          <StatusBadge status={r.status} />
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      {c.failedCount > 0 && c.status !== 'sending' && (
                        <button
                          type="button"
                          onClick={() => onRetryFailed(c._id)}
                          className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-bold text-white"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Retry Failed
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={followUpLoadingId === c._id}
                        onClick={() => handleFollowUp(c)}
                        className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 text-xs font-bold text-violet-700 disabled:opacity-60"
                      >
                        {followUpLoadingId === c._id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        AI Follow-Up
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onReuseRecipients(
                            c.recipients.map((r) => ({
                              email: r.email,
                              name: r.name,
                              company: r.company,
                              role: r.role,
                              customNote: r.customNote,
                            })),
                            c.templateId
                          )
                        }
                        className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 text-xs font-bold text-indigo-700"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Reuse List
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(c._id)}
                        className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-rose-600"
                        aria-label="Delete campaign"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
