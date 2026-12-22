import React from 'react';
import { CheckCircle2, Clock, Loader2, XCircle, AlertTriangle, FlaskConical } from 'lucide-react';

export const StatusBadge: React.FC<{
  status: 'queued' | 'pending' | 'sending' | 'sent' | 'simulated' | 'completed' | 'partial' | 'failed';
  size?: 'sm' | 'xs';
}> = ({ status, size = 'xs' }) => {
  const configs = {
    sent: {
      label: 'Sent',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      Icon: CheckCircle2,
      spin: false,
    },
    completed: {
      label: 'Completed',
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      Icon: CheckCircle2,
      spin: false,
    },
    simulated: {
      label: 'Dry-Run',
      cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      Icon: FlaskConical,
      spin: false,
    },
    partial: {
      label: 'Partial',
      cls: 'bg-amber-50 text-amber-700 border-amber-200',
      Icon: AlertTriangle,
      spin: false,
    },
    failed: {
      label: 'Failed',
      cls: 'bg-rose-50 text-rose-700 border-rose-200',
      Icon: XCircle,
      spin: false,
    },
    sending: {
      label: 'Sending',
      cls: 'bg-sky-50 text-sky-700 border-sky-200',
      Icon: Loader2,
      spin: true,
    },
    queued: {
      label: 'Queued',
      cls: 'bg-slate-100 text-slate-700 border-slate-200',
      Icon: Clock,
      spin: false,
    },
    pending: {
      label: 'Pending',
      cls: 'bg-slate-100 text-slate-600 border-slate-200',
      Icon: Clock,
      spin: false,
    },
  };

  const c = configs[status] || configs.pending;
  const Icon = c.Icon;
  const pad = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';

  return (
    <span className={`inline-flex items-center gap-1 rounded-full border font-semibold ${pad} ${c.cls}`}>
      <Icon className={`h-3 w-3 ${c.spin ? 'animate-spin' : ''}`} />
      {c.label}
    </span>
  );
};
