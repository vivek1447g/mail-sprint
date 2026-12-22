const STRICT_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
const GLOBAL_EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const MAX_BULK_TEXT_LENGTH = 100000;

export function stripHeaderControlChars(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\0\t]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length === 0 || trimmed.length > 254) return false;
  if (/[\r\n\0]/.test(trimmed)) return false;
  return STRICT_EMAIL_REGEX.test(trimmed);
}

/**
 * Parses messy pasted text (comma, newline, semicolon, "Name <a@b.com>", or raw copy-paste)
 * into unique recipient objects.
 */
export function parseBulkEmails(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];

  const bounded = rawText.slice(0, MAX_BULK_TEXT_LENGTH);
  const seen = new Set();
  const results = [];

  const chunks = bounded
    .split(/[\n\r,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const chunk of chunks) {
    const namedMatch = chunk.match(
      /^"?([^"<>]{1,120})"?\s*<\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\s*>$/
    );
    if (namedMatch) {
      const email = namedMatch[2].toLowerCase().trim();
      if (isValidEmail(email) && !seen.has(email)) {
        seen.add(email);
        results.push({
          email,
          name: stripHeaderControlChars(namedMatch[1]).slice(0, 120),
        });
      }
      continue;
    }

    const matches = chunk.match(GLOBAL_EMAIL_REGEX);
    if (matches) {
      for (const m of matches) {
        const email = m.toLowerCase().trim();
        if (isValidEmail(email) && !seen.has(email)) {
          seen.add(email);
          results.push({ email, name: '' });
        }
      }
    }
  }

  return results;
}

export function normalizeRecipients(list = []) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const output = [];

  for (const item of list) {
    const email = String(item?.email || '').toLowerCase().trim();
    if (!email || !isValidEmail(email) || seen.has(email)) continue;
    seen.add(email);
    output.push({
      email,
      name: stripHeaderControlChars(String(item?.name || '')).slice(0, 120),
      company: stripHeaderControlChars(String(item?.company || '')).slice(0, 120),
      role: stripHeaderControlChars(String(item?.role || '')).slice(0, 120),
      customNote: String(item?.customNote || '').replace(/\0/g, '').trim().slice(0, 500),
    });
  }

  return output;
}

/**
 * Validates SMTP hostnames to prevent CRLF injection and SSRF to local/cloud metadata services.
 */
export function isSafeSmtpHost(host) {
  if (typeof host !== 'string') return false;
  const h = host.trim().toLowerCase();
  if (!h || h.length > 200) return false;
  if (!/^[a-z0-9.-]+$/.test(h)) return false;

  // Block loopback, link-local, and common cloud metadata endpoints
  const blockedExact = new Set([
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '169.254.169.254',
    'metadata.google.internal',
    'metadata',
  ]);
  if (blockedExact.has(h)) return false;
  if (h.startsWith('127.') || h.startsWith('169.254.') || h.startsWith('0.')) return false;
  if (h.endsWith('.local') || h.endsWith('.internal')) return false;

  return true;
}
