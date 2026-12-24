import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encryptSecret, decryptSecret } from '../src/services/crypto.js';
import {
  hashPassword,
  verifyPassword,
  signAuthToken,
  verifyAuthToken,
} from '../src/services/auth.js';
import {
  isValidEmail,
  isSafeSmtpHost,
  normalizeRecipients,
  parseBulkEmails,
  stripHeaderControlChars,
} from '../src/services/emailParser.js';
import {
  buildHtmlFromText,
  buildRawMimeMessage,
  encodeBase64Url,
  escapeHtml,
  formatEmailAddress,
  renderTemplateString,
  sanitizeSubject,
} from '../src/services/mailer.js';
import { isAllowedOrigin } from '../src/middleware/security.js';
import { getHealthCronUrl } from '../src/services/healthCron.js';
import { extractJsonFromText } from '../src/services/ai.js';

describe('crypto service', () => {
  it('round-trips encryption and decryption', () => {
    const cipher = encryptSecret('abcd efgh ijkl mnop');
    assert.ok(cipher.includes(':'));
    assert.equal(cipher.split(':').length, 3);
    assert.equal(decryptSecret(cipher), 'abcd efgh ijkl mnop');
  });

  it('produces unique ciphertexts for identical plaintexts (random IV)', () => {
    const a = encryptSecret('same-secret');
    const b = encryptSecret('same-secret');
    assert.notEqual(a, b);
    assert.equal(decryptSecret(a), decryptSecret(b));
  });

  it('returns empty string for malformed or tampered ciphertexts', () => {
    assert.equal(decryptSecret(''), '');
    assert.equal(decryptSecret('not-valid'), '');
    assert.equal(decryptSecret('zz:yy:xx'), '');
    const valid = encryptSecret('secret-value');
    const [iv, tag, data] = valid.split(':');
    const flipped = data.slice(0, -1) + (data.endsWith('0') ? '1' : '0');
    assert.equal(decryptSecret(`${iv}:${tag}:${flipped}`), '');
  });
});

describe('auth password & JWT utilities', () => {
  it('hashes and verifies passwords with timing-safe comparison', () => {
    const hash = hashPassword('StrongPass!123');
    assert.ok(hash.includes(':'));
    assert.ok(!hash.includes('StrongPass!123'));
    assert.equal(verifyPassword('StrongPass!123', hash), true);
    assert.equal(verifyPassword('WrongPass!123', hash), false);
    assert.equal(verifyPassword('StrongPass!123', 'malformed'), false);
  });

  it('signs and verifies HS256 JWT tokens and rejects tampering', () => {
    const token = signAuthToken({
      _id: '507f1f77bcf86cd799439011',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'owner',
    });
    const decoded = verifyAuthToken(token);
    assert.equal(decoded.sub, '507f1f77bcf86cd799439011');
    assert.equal(decoded.email, 'owner@example.com');
    assert.equal(decoded.role, 'owner');

    const tampered = `${token.slice(0, -2)}${token.endsWith('aa') ? 'bb' : 'aa'}`;
    assert.equal(verifyAuthToken(tampered), null);
    assert.equal(verifyAuthToken('not.a.jwt'), null);
  });
});

describe('emailParser & SSRF checks', () => {
  it('validates strict emails and rejects header/garbage injection', () => {
    assert.equal(isValidEmail('hr@acme.com'), true);
    assert.equal(isValidEmail('first.last+job@sub.domain.co.in'), true);
    assert.equal(isValidEmail(''), false);
    assert.equal(isValidEmail('not-an-email'), false);
    assert.equal(isValidEmail('evil <script>alert(1)</script> hr@acme.com'), false);
    assert.equal(isValidEmail('hr@acme.com\r\nBcc: victim@evil.com'), false);
    assert.equal(isValidEmail('hr@acme.com\0extra'), false);
    assert.equal(isValidEmail(`${'a'.repeat(250)}@example.com`), false);
  });

  it('strips CRLF/control chars from header values', () => {
    assert.equal(stripHeaderControlChars("Priya\r\nBcc: evil@x.com\tJr"), 'Priya Bcc: evil@x.com Jr');
    assert.equal(stripHeaderControlChars('a\0b\nc'), 'a b c');
  });

  it('extracts unique emails from messy text and strips CRLF in display names', () => {
    const res = parseBulkEmails(
      'hr@acme.com, HR@ACME.COM;\n"Alex\r\nBoss" <alex@startup.io>\ntalent@corp.org'
    );
    assert.equal(res.length, 3);
    assert.equal(res[0].email, 'hr@acme.com');
    assert.equal(res[1].email, 'alex@startup.io');
    assert.ok(!res[1].name.includes('\r') && !res[1].name.includes('\n'));
    assert.equal(res[2].email, 'talent@corp.org');
  });

  it('normalizes and deduplicates recipient lists safely', () => {
    const out = normalizeRecipients([
      { email: 'HR@Company.com', name: 'A\r\nB', company: 'Acme\0Corp' },
      { email: 'hr@company.com', name: 'Duplicate' },
      { email: 'garbage foo@bar.com' },
    ]);
    assert.equal(out.length, 1);
    assert.equal(out[0].email, 'hr@company.com');
    assert.equal(out[0].name, 'A B');
    assert.equal(out[0].company, 'Acme Corp');
  });

  it('blocks loopback, link-local, metadata, and malformed SMTP hosts (SSRF defense)', () => {
    assert.equal(isSafeSmtpHost('smtp.gmail.com'), true);
    assert.equal(isSafeSmtpHost('smtp.office365.com'), true);
    assert.equal(isSafeSmtpHost('mail.mycompany.dev'), true);

    assert.equal(isSafeSmtpHost('localhost'), false);
    assert.equal(isSafeSmtpHost('127.0.0.1'), false);
    assert.equal(isSafeSmtpHost('127.0.0.5'), false);
    assert.equal(isSafeSmtpHost('169.254.169.254'), false);
    assert.equal(isSafeSmtpHost('metadata.google.internal'), false);
    assert.equal(isSafeSmtpHost('0.0.0.0'), false);
    assert.equal(isSafeSmtpHost('smtp.gmail.com\r\nEHLO evil'), false);
    assert.equal(isSafeSmtpHost('::1'), false);
  });
});

describe('mailer rendering & XSS/header injection defenses', () => {
  it('renders templates cleanly without interpreting $& replacement patterns', () => {
    const rendered = renderTemplateString(
      'Hi {{name}}, applying for {{role}} at {{company}}. {{customNote}}\n• GitHub: {{github}}',
      { name: 'Riya', company: 'Acme', role: 'Node $& Dev', github: '' }
    );
    assert.ok(rendered.includes('Node $& Dev'));
    assert.ok(!rendered.includes('GitHub:'));
  });

  it('escapes HTML special chars and prevents attribute injection in links', () => {
    const html = escapeHtml(`<script>alert("x")</script> 'test' & more`);
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('&quot;x&quot;'));
    assert.ok(html.includes('&#39;test&#39;'));

    const bodyHtml = buildHtmlFromText(
      'Check <img src=x onerror=alert(1)> and https://example.com/cv).'
    );
    assert.ok(!bodyHtml.includes('<img'));
    assert.ok(bodyHtml.includes('href="https://example.com/cv"'));
    assert.ok(bodyHtml.includes('rel="noopener noreferrer"'));
  });

  it('sanitizes email headers and subjects against CRLF/quote breaking', () => {
    assert.equal(
      formatEmailAddress('Vivek\r\n"\\<evil>', 'vk@example.com'),
      '"Vivek evil" <vk@example.com>'
    );
    assert.equal(
      sanitizeSubject('Hello\r\nBcc: victim@evil.com'),
      'Hello Bcc: victim@evil.com'
    );
  });

  it('builds valid RFC 2822 MIME messages with UTF-8 subjects, HTML, and attachments', () => {
    const raw = buildRawMimeMessage({
      from: '"MailSprint" <me@gmail.com>',
      to: '"HR" <hr@acme.com>',
      subject: 'Job Application — Vivek',
      text: 'Hello plain text',
      html: '<p>Hello HTML</p>',
      attachments: [
        {
          filename: 'resume.pdf',
          contentType: 'application/pdf',
          content: Buffer.from('%PDF-1.4 test'),
        },
      ],
    });

    assert.ok(raw.includes('From: "MailSprint" <me@gmail.com>'));
    assert.ok(raw.includes('To: "HR" <hr@acme.com>'));
    assert.ok(raw.includes('Subject: =?UTF-8?B?'));
    assert.ok(raw.includes('multipart/mixed'));
    assert.ok(raw.includes('multipart/alternative'));
    assert.ok(raw.includes('filename="resume.pdf"'));
    assert.ok(raw.includes(Buffer.from('%PDF-1.4 test').toString('base64')));

    const b64url = encodeBase64Url(raw);
    assert.ok(!b64url.includes('+'));
    assert.ok(!b64url.includes('/'));
    assert.ok(!b64url.endsWith('='));
  });
});

describe('CORS origin validation', () => {
  it('allows localhost and private LAN origins in dev, blocks arbitrary origins', () => {
    assert.equal(isAllowedOrigin(undefined, ['http://localhost:5173'], false), true);
    assert.equal(isAllowedOrigin('http://localhost:5173', ['http://localhost:5173'], false), true);
    assert.equal(isAllowedOrigin('http://192.168.1.42:5173', ['http://localhost:5173'], false), true);
    assert.equal(isAllowedOrigin('https://evil.example.com', ['http://localhost:5173'], false), false);
    assert.equal(isAllowedOrigin('http://192.168.1.42:5173', ['http://localhost:5173'], true), false);
  });
});

describe('healthCron URL resolution', () => {
  it('resolves local, RENDER_EXTERNAL_URL, and explicit HEALTH_CRON_URL', () => {
    const prevCron = process.env.HEALTH_CRON_URL;
    const prevRender = process.env.RENDER_EXTERNAL_URL;
    try {
      delete process.env.HEALTH_CRON_URL;
      delete process.env.RENDER_EXTERNAL_URL;
      assert.equal(getHealthCronUrl(5000), 'http://127.0.0.1:5000/api/health');

      process.env.RENDER_EXTERNAL_URL = 'https://mail-sprint.onrender.com/';
      assert.equal(getHealthCronUrl(5000), 'https://mail-sprint.onrender.com/api/health');

      process.env.HEALTH_CRON_URL = 'https://custom.example.com';
      assert.equal(getHealthCronUrl(5000), 'https://custom.example.com/api/health');

      process.env.HEALTH_CRON_URL = 'https://custom.example.com/api/health';
      assert.equal(getHealthCronUrl(5000), 'https://custom.example.com/api/health');
    } finally {
      if (prevCron === undefined) delete process.env.HEALTH_CRON_URL;
      else process.env.HEALTH_CRON_URL = prevCron;
      if (prevRender === undefined) delete process.env.RENDER_EXTERNAL_URL;
      else process.env.RENDER_EXTERNAL_URL = prevRender;
    }
  });
});

describe('AI JSON parsing helper', () => {
  it('parses raw and markdown-fenced JSON cleanly', () => {
    assert.deepEqual(extractJsonFromText('{"subject":"Hi","body":"Test"}'), {
      subject: 'Hi',
      body: 'Test',
    });
    assert.deepEqual(
      extractJsonFromText('```json\n{"contacts":[{"email":"hr@acme.com"}]}\n```'),
      { contacts: [{ email: 'hr@acme.com' }] }
    );
    assert.throws(() => extractJsonFromText(''));
  });
});
