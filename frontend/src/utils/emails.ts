import type { RecipientInput } from '../types';

const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const GLOBAL_EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

function cleanText(value: string): string {
  return value.replace(/[\r\n\0\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  return trimmed.length > 0 && trimmed.length <= 254 && STRICT_EMAIL_REGEX.test(trimmed);
}

export function parseRecipientsText(raw: string): RecipientInput[] {
  if (!raw.trim()) return [];

  const seen = new Set<string>();
  const out: RecipientInput[] = [];

  const chunks = raw
    .slice(0, 100000)
    .split(/[\n\r,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const chunk of chunks) {
    const named = chunk.match(
      /^"?([^"<>]{1,120})"?\s*<\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\s*>$/
    );
    if (named) {
      const email = named[2].toLowerCase().trim();
      if (isValidEmail(email) && !seen.has(email)) {
        seen.add(email);
        out.push({ email, name: cleanText(named[1]) });
      }
      continue;
    }

    const matches = chunk.match(GLOBAL_EMAIL_REGEX);
    if (matches) {
      for (const match of matches) {
        const email = match.toLowerCase().trim();
        if (isValidEmail(email) && !seen.has(email)) {
          seen.add(email);
          out.push({ email, name: '' });
        }
      }
    }
  }

  return out;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * RFC-4180 aware CSV row parser so quoted cells containing commas (e.g. "Acme, Inc.") work properly.
 */
function parseCsvRow(row: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '"') {
      if (inQuotes && row[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(cleanText(current));
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(cleanText(current));
  return cells;
}

export function parseCsvContacts(csvText: string): Array<{
  email: string;
  name: string;
  company: string;
  role: string;
  group: string;
}> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const firstCols = parseCsvRow(lines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCols.some((c) => c.includes('email') || c === 'name' || c === 'company');

  const emailIdx = hasHeader ? firstCols.findIndex((c) => c.includes('email')) : 0;
  const nameIdx = hasHeader ? firstCols.findIndex((c) => c.includes('name')) : 1;
  const companyIdx = hasHeader ? firstCols.findIndex((c) => c.includes('company')) : 2;
  const roleIdx = hasHeader ? firstCols.findIndex((c) => c.includes('role') || c.includes('position')) : 3;
  const groupIdx = hasHeader ? firstCols.findIndex((c) => c.includes('group') || c.includes('tag')) : 4;

  const startIdx = hasHeader ? 1 : 0;
  const seen = new Set<string>();
  const results: Array<{
    email: string;
    name: string;
    company: string;
    role: string;
    group: string;
  }> = [];

  for (let i = startIdx; i < lines.length; i++) {
    const cols = parseCsvRow(lines[i]);
    const rawEmail = cols[emailIdx >= 0 ? emailIdx : 0] || '';
    const match = rawEmail.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (!match) continue;
    const email = match[0].toLowerCase();
    if (!isValidEmail(email) || seen.has(email)) continue;
    seen.add(email);

    results.push({
      email,
      name: nameIdx >= 0 ? cols[nameIdx] || '' : '',
      company: companyIdx >= 0 ? cols[companyIdx] || '' : '',
      role: roleIdx >= 0 ? cols[roleIdx] || '' : '',
      group: groupIdx >= 0 ? cols[groupIdx] || 'General' : 'General',
    });
  }

  return results;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
