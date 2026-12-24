import { isValidEmail, stripHeaderControlChars } from './emailParser.js';

const DEFAULT_MODEL = 'gemini-2.5-flash';
const REQUEST_TIMEOUT_MS = 25000;

export function getAiConfig() {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  const model = String(process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  return { apiKey, model, configured: Boolean(apiKey) };
}

export function getAiStatus() {
  const { model, configured } = getAiConfig();
  return { configured, provider: 'gemini', model };
}

export function extractJsonFromText(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    throw new Error('AI returned an empty response.');
  }
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  return JSON.parse(candidate);
}

function buildProfileContext(profile = {}) {
  const lines = [];
  if (profile.fullName) lines.push(`Name: ${profile.fullName}`);
  if (profile.email) lines.push(`Email: ${profile.email}`);
  if (profile.phone) lines.push(`Phone: ${profile.phone}`);
  if (profile.experienceSummary) lines.push(`Experience: ${profile.experienceSummary}`);
  if (profile.portfolio) lines.push(`Portfolio: ${profile.portfolio}`);
  if (profile.github) lines.push(`GitHub: ${profile.github}`);
  if (profile.linkedin) lines.push(`LinkedIn: ${profile.linkedin}`);
  return lines.length > 0 ? lines.join('\n') : 'Not provided yet.';
}

async function callGemini({ systemPrompt, userPrompt, json = false, temperature = 0.6 }) {
  const { apiKey, model, configured } = getAiConfig();
  if (!configured) {
    const err = new Error(
      'AI is not configured yet. Add GEMINI_API_KEY to backend/.env (and Render Environment variables).'
    );
    err.status = 400;
    throw err;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature,
          ...(json ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        data?.error?.message || `Gemini API request failed with status ${res.status}.`;
      const err = new Error(stripHeaderControlChars(msg).slice(0, 220));
      err.status = res.status >= 400 && res.status < 500 ? 400 : 502;
      throw err;
    }

    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p?.text || '')
        .join('')
        .trim() || '';

    if (!text) {
      throw new Error('Gemini returned an empty response. Please try again.');
    }
    return text;
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error('AI request timed out. Please try again.');
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateEmailDraft({
  mode = 'jd',
  jobDescription = '',
  prompt = '',
  role = '',
  company = '',
  category = 'Custom',
  profile = {},
}) {
  const isTemplateMode = mode === 'template';
  const systemPrompt = [
    'You are an expert career coach who writes concise, natural, high-reply-rate job application emails.',
    'Rules:',
    '- Return strictly valid JSON with keys: "name", "subject", "body", "defaultRole", "suggestedCompany".',
    '- Keep the email under 160 words, human-sounding, zero fluff, no cheesy buzzwords.',
    '- Use MailSprint merge placeholders where helpful: {{name}}, {{company}}, {{role}}, {{senderName}}, {{phone}}, {{portfolio}}, {{github}}, {{linkedin}}, {{customNote}}.',
    '- Always mention that the resume is attached.',
    isTemplateMode
      ? '- Make it a reusable template using {{name}}, {{company}}, {{role}}, {{senderName}} placeholders.'
      : '- Tailor it specifically to the job description or instructions while keeping {{name}} / {{senderName}} placeholders so it works per recipient.',
  ].join('\n');

  const userPrompt = [
    `Mode: ${isTemplateMode ? 'Reusable template' : 'Tailored job application email'}`,
    category ? `Category: ${category}` : '',
    role ? `Target role: ${role}` : '',
    company ? `Company: ${company}` : '',
    jobDescription ? `Job description:\n${jobDescription}` : '',
    prompt ? `Instructions:\n${prompt}` : '',
    `Applicant profile:\n${buildProfileContext(profile)}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const text = await callGemini({ systemPrompt, userPrompt, json: true, temperature: 0.65 });
  const parsed = extractJsonFromText(text);

  return {
    name: stripHeaderControlChars(String(parsed.name || role || 'AI Draft')).slice(0, 100),
    subject: stripHeaderControlChars(
      String(parsed.subject || 'Application for {{role}} — {{senderName}}')
    ).slice(0, 200),
    body: String(parsed.body || '').trim().slice(0, 10000),
    defaultRole: stripHeaderControlChars(String(parsed.defaultRole || role || '')).slice(0, 120),
    suggestedCompany: stripHeaderControlChars(
      String(parsed.suggestedCompany || company || '')
    ).slice(0, 120),
  };
}

export async function rewriteEmail({ subject = '', body = '', action = 'shorter' }) {
  if (action === 'subjects') {
    const text = await callGemini({
      systemPrompt:
        'Generate 4 crisp, high-open-rate job application email subject lines (under 70 chars each). Preserve any {{placeholders}}. Return strictly valid JSON: {"subjects": ["...", "...", "...", "..."]}.',
      userPrompt: `Current subject: ${subject}\n\nEmail body:\n${body}`,
      json: true,
      temperature: 0.75,
    });
    const parsed = extractJsonFromText(text);
    const list = Array.isArray(parsed.subjects)
      ? parsed.subjects
          .map((s) => stripHeaderControlChars(String(s || '')).slice(0, 200))
          .filter(Boolean)
          .slice(0, 5)
      : [];
    return { subjects: list };
  }

  const instructions = {
    shorter: 'Make the email noticeably shorter and punchier (around 80-110 words) while keeping key details and all {{placeholders}}.',
    formal: 'Rewrite in a polished, formal, respectful corporate tone while keeping all {{placeholders}}.',
    friendly: 'Rewrite in a warm, natural, conversational yet professional tone while keeping all {{placeholders}}.',
    grammar: 'Fix all grammar, spelling, and awkward phrasing with minimal changes to meaning. Preserve all {{placeholders}}.',
  };

  const text = await callGemini({
    systemPrompt: `You edit job application emails. ${instructions[action] || instructions.grammar} Return strictly valid JSON with keys: "subject", "body".`,
    userPrompt: `Subject: ${subject}\n\nBody:\n${body}`,
    json: true,
    temperature: 0.4,
  });
  const parsed = extractJsonFromText(text);
  return {
    subject: stripHeaderControlChars(String(parsed.subject || subject)).slice(0, 200),
    body: String(parsed.body || body).trim().slice(0, 10000),
  };
}

export async function parseContactsWithAi(rawText) {
  const text = await callGemini({
    systemPrompt: [
      'Extract recruiter/hiring contacts from messy text (LinkedIn posts, WhatsApp messages, notes, signatures).',
      'Return strictly valid JSON: {"contacts": [{"email": "...", "name": "...", "company": "...", "role": "..."}]}.',
      'Only include entries with a real email address. Use empty string "" for unknown fields. Never invent emails.',
    ].join('\n'),
    userPrompt: rawText.slice(0, 25000),
    json: true,
    temperature: 0.1,
  });

  const parsed = extractJsonFromText(text);
  const rawList = Array.isArray(parsed.contacts) ? parsed.contacts : [];
  const seen = new Set();
  const contacts = [];

  for (const item of rawList) {
    const email = String(item?.email || '').toLowerCase().trim();
    if (!isValidEmail(email) || seen.has(email)) continue;
    seen.add(email);
    contacts.push({
      email,
      name: stripHeaderControlChars(String(item?.name || '')).slice(0, 120),
      company: stripHeaderControlChars(String(item?.company || '')).slice(0, 120),
      role: stripHeaderControlChars(String(item?.role || '')).slice(0, 120),
    });
  }

  return contacts;
}

export async function generateFollowUpDraft({
  subject = '',
  role = '',
  company = '',
  profile = {},
}) {
  const text = await callGemini({
    systemPrompt: [
      'Write a short, polite, confident follow-up email (under 90 words) for a job application sent a few days ago.',
      'Use {{name}}, {{company}}, {{role}}, {{senderName}}, {{phone}} placeholders where helpful.',
      'Return strictly valid JSON with keys: "subject", "body".',
    ].join('\n'),
    userPrompt: [
      subject ? `Original subject: ${subject}` : '',
      role ? `Role: ${role}` : '',
      company ? `Company: ${company}` : '',
      `Applicant profile:\n${buildProfileContext(profile)}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    json: true,
    temperature: 0.6,
  });

  const parsed = extractJsonFromText(text);
  return {
    subject: stripHeaderControlChars(
      String(parsed.subject || `Following up: ${subject || '{{role}} application'}`)
    ).slice(0, 200),
    body: String(parsed.body || '').trim().slice(0, 10000),
  };
}
