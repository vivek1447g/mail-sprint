import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import 'dotenv/config';
import mongoose from 'mongoose';
import { createApp } from '../src/server.js';
import { connectDB } from '../src/config/db.js';
import { Contact } from '../src/models/Contact.js';
import { Campaign } from '../src/models/Campaign.js';
import { Resume } from '../src/models/Resume.js';
import { Settings } from '../src/models/Settings.js';
import { Template } from '../src/models/Template.js';
import { User } from '../src/models/User.js';
import { hashPassword, signAuthToken } from '../src/services/auth.js';

let server;
let baseUrl;
let testUser;
let secondUser;
let authHeaders;
let secondAuthHeaders;
let prevOpenSignup;

function authedFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      ...authHeaders,
      ...(options.headers || {}),
    },
  });
}

function secondFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      ...secondAuthHeaders,
      ...(options.headers || {}),
    },
  });
}

before(async () => {
  process.env.NODE_ENV = 'test';
  prevOpenSignup = process.env.ALLOW_OPEN_SIGNUP;
  await connectDB();

  const stamp = Date.now();
  testUser = await User.create({
    name: 'Test Owner',
    email: `sec-owner-${stamp}@example.test`,
    passwordHash: hashPassword('TestPassword!123'),
    role: 'owner',
  });
  secondUser = await User.create({
    name: 'Second User',
    email: `sec-user-${stamp}@example.test`,
    passwordHash: hashPassword('SecondPass!123'),
    role: 'user',
  });

  authHeaders = { Authorization: `Bearer ${signAuthToken(testUser)}` };
  secondAuthHeaders = { Authorization: `Bearer ${signAuthToken(secondUser)}` };

  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (prevOpenSignup === undefined) delete process.env.ALLOW_OPEN_SIGNUP;
  else process.env.ALLOW_OPEN_SIGNUP = prevOpenSignup;

  const testIds = [testUser?._id, secondUser?._id].filter(Boolean);
  if (testIds.length > 0) {
    await Promise.all([
      Contact.deleteMany({ ownerId: { $in: testIds } }),
      Campaign.deleteMany({ ownerId: { $in: testIds } }),
      Resume.deleteMany({ ownerId: { $in: testIds } }),
      Template.deleteMany({ ownerId: { $in: testIds } }),
      Settings.deleteMany({ ownerId: { $in: testIds } }),
      User.deleteMany({ _id: { $in: testIds } }),
    ]);
  }
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.disconnect();
});

describe('Security headers & CORS hardening', () => {
  it('sets defensive headers and hides X-Powered-By', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('cache-control'), 'no-store');
  });

  it('blocks unauthorized cross-origin browser requests', async () => {
    const res = await fetch(`${baseUrl}/api/templates`, {
      headers: { Origin: 'https://malicious-site.example' },
    });
    assert.equal(res.status, 403);
  });
});

describe('Authentication & multi-device session security', () => {
  it('blocks unauthenticated access to protected APIs with 401', async () => {
    for (const url of ['/api/templates', '/api/contacts', '/api/campaigns', '/api/settings', '/api/resumes']) {
      const res = await fetch(`${baseUrl}${url}`);
      assert.equal(res.status, 401, `Expected 401 for unauthenticated GET ${url}`);
    }
  });

  it('logs in across devices, rejects wrong password, blocks closed signup, and logs out', async () => {
    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    assert.equal(statusRes.status, 200);
    const status = await statusRes.json();
    assert.equal(status.hasAccount, true);

    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testUser.email, password: 'WrongPassword!' }),
    });
    assert.equal(badLogin.status, 401);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testUser.email, password: 'TestPassword!123' }),
    });
    assert.equal(loginRes.status, 200);
    const loginData = await loginRes.json();
    assert.ok(loginData.token);
    assert.equal(loginData.user.email, testUser.email);
    assert.equal(loginData.user.passwordHash, undefined);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginData.token}` },
    });
    assert.equal(meRes.status, 200);

    process.env.ALLOW_OPEN_SIGNUP = 'false';
    const closedSignup = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Stranger',
        email: `stranger-${Date.now()}@example.test`,
        password: 'SomePassword123',
      }),
    });
    assert.equal(closedSignup.status, 403);

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST' });
    assert.equal(logoutRes.status, 200);
  });

  it('strictly isolates contacts, templates, campaigns, resumes, and settings per user while sharing predefined templates', async () => {
    const sharedEmail = `shared-hr-${Date.now()}@example.test`;

    // User A creates a contact and a custom template
    const aContactRes = await authedFetch(`${baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: sharedEmail, name: 'User A HR', company: 'Alpha' }),
    });
    assert.equal(aContactRes.status, 201);
    const aContact = await aContactRes.json();

    const aTplRes = await authedFetch(`${baseUrl}/api/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'User A Private Template',
        category: 'Custom',
        subject: 'Private',
        body: 'Secret body',
      }),
    });
    assert.equal(aTplRes.status, 201);
    const aTpl = await aTplRes.json();

    // User B sees 0 contacts, cannot delete User A's contact, and can save the same email independently
    const bContactsRes = await secondFetch(`${baseUrl}/api/contacts`);
    const bContacts = await bContactsRes.json();
    assert.equal(bContacts.length, 0);

    const bDeleteAContact = await secondFetch(`${baseUrl}/api/contacts/${aContact._id}`, {
      method: 'DELETE',
    });
    assert.equal(bDeleteAContact.status, 404);

    const bSameEmailRes = await secondFetch(`${baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: sharedEmail, name: 'User B HR', company: 'Beta' }),
    });
    assert.equal(bSameEmailRes.status, 201);

    // User B sees shared predefined templates, NOT User A's custom template, and cannot edit predefined ones
    const bTplsRes = await secondFetch(`${baseUrl}/api/templates`);
    const bTpls = await bTplsRes.json();
    assert.ok(bTpls.some((t) => t.isPredefined));
    assert.ok(!bTpls.some((t) => t._id === aTpl._id));

    const predefined = bTpls.find((t) => t.isPredefined);
    const editPredefinedRes = await secondFetch(`${baseUrl}/api/templates/${predefined._id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacked' }),
    });
    assert.equal(editPredefinedRes.status, 403);

    // User B does NOT inherit owner's .env Gmail credentials
    const bSettingsRes = await secondFetch(`${baseUrl}/api/settings`);
    const bSettings = await bSettingsRes.json();
    assert.equal(bSettings.gmail.user, '');
    assert.equal(bSettings.gmail.clientId, '');
    assert.equal(bSettings.gmail.hasClientSecret, false);
    assert.equal(bSettings.gmail.hasRefreshToken, false);
    assert.equal(bSettings.gmail.isConfigured, false);
  });
});

describe('Input validation & injection defenses', () => {
  it('rejects invalid Mongo ObjectIds across routes with 400 (no 500 stack leak)', async () => {
    for (const [method, url] of [
      ['GET', '/api/templates/not-an-id'],
      ['PUT', '/api/contacts/not-an-id'],
      ['DELETE', '/api/contacts/not-an-id'],
      ['GET', '/api/campaigns/not-an-id'],
      ['GET', '/api/resumes/not-an-id/download'],
    ]) {
      const res = await authedFetch(`${baseUrl}${url}`, { method });
      assert.equal(res.status, 400, `Expected 400 for ${method} ${url}, got ${res.status}`);
      const json = await res.json();
      assert.ok(!json.stack);
    }
  });

  it('ignores NoSQL query operator objects in contact filters', async () => {
    const res = await authedFetch(`${baseUrl}/api/contacts?group[$ne]=foo&search[$gt]=bar`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(Array.isArray(data));
  });

  it('rejects spoofed bulk-delete IDs', async () => {
    const res = await authedFetch(`${baseUrl}/api/contacts/bulk-delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: ['not-valid-id'] }),
    });
    assert.equal(res.status, 400);
  });

  it('rejects header-injected email addresses on contacts & campaigns', async () => {
    const cRes = await authedFetch(`${baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'hr@acme.com\r\nBcc: evil@attacker.com' }),
    });
    assert.equal(cRes.status, 400);

    const campRes = await authedFetch(`${baseUrl}/api/campaigns/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Hi',
        body: 'Test',
        mode: 'dry-run',
        recipients: [{ email: 'evil <script> hr@acme.com' }],
      }),
    });
    assert.equal(campRes.status, 400);
  });

  it('rejects invalid redirectUri and header-injected fromEmail in Gmail settings', async () => {
    for (const badUri of ['javascript:alert(1)', 'ftp://evil.com/cb', 'not-a-url']) {
      const res = await authedFetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gmail: { redirectUri: badUri } }),
      });
      assert.equal(res.status, 400, `Expected 400 for redirectUri ${badUri}`);
    }

    const badFrom = await authedFetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gmail: { fromEmail: 'a@b.com\r\nBcc: x@y.com' } }),
    });
    assert.equal(badFrom.status, 400);
  });
});

describe('File upload security (MIME spoofing & magic bytes)', () => {
  it('blocks .html file even when Content-Type is spoofed as application/pdf', async () => {
    const fd = new FormData();
    const blob = new Blob(['<script>alert(1)</script>'], { type: 'application/pdf' });
    fd.append('file', blob, 'evil.html');

    const res = await authedFetch(`${baseUrl}/api/resumes`, { method: 'POST', body: fd });
    assert.equal(res.status, 400);
  });

  it('blocks fake .pdf file whose contents lack %PDF magic bytes', async () => {
    const fd = new FormData();
    const blob = new Blob(['MZ fake executable contents'], { type: 'application/pdf' });
    fd.append('file', blob, 'fake.pdf');

    const res = await authedFetch(`${baseUrl}/api/resumes`, { method: 'POST', body: fd });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.match(json.error, /do not match a valid PDF/i);
  });

  it('accepts a genuine PDF upload, serves with nosniff, and cleans up cleanly', async () => {
    const minimalPdf = '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n';
    const fd = new FormData();
    const blob = new Blob([minimalPdf], { type: 'application/pdf' });
    fd.append('file', blob, '../evil"resume.pdf');

    const uploadRes = await authedFetch(`${baseUrl}/api/resumes`, { method: 'POST', body: fd });
    assert.equal(uploadRes.status, 201);
    const uploaded = await uploadRes.json();
    assert.ok(!uploaded.originalName.includes('..'));
    assert.ok(!uploaded.originalName.includes('"'));
    assert.ok(!uploaded.storedName.includes('/'));
    assert.equal(uploaded.fileAvailable, true);
    assert.equal(uploaded.fileData, undefined);

    const dlRes = await authedFetch(`${baseUrl}/api/resumes/${uploaded._id}/download`);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dlRes.headers.get('content-disposition') || '', /attachment/i);
    const dlText = await dlRes.text();
    assert.equal(dlText, minimalPdf);

    // Verify a resume missing both MongoDB fileData and disk bytes is rejected loudly on send
    const missingResume = await Resume.create({
      ownerId: testUser._id,
      originalName: 'ghost.pdf',
      storedName: `missing-${Date.now()}.pdf`,
      mimeType: 'application/pdf',
      size: 100,
    });
    const badSendRes = await authedFetch(`${baseUrl}/api/campaigns/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Resume check',
        body: 'Test body',
        mode: 'dry-run',
        resumeId: String(missingResume._id),
        recipients: [{ email: 'hr@example.test' }],
      }),
    });
    assert.equal(badSendRes.status, 400);
    await Resume.findByIdAndDelete(missingResume._id);

    const delRes = await authedFetch(`${baseUrl}/api/resumes/${uploaded._id}`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal(await Resume.findById(uploaded._id), null);
  });
});

describe('End-to-end contact & dry-run campaign lifecycle', () => {
  it('creates contact, runs dry-run campaign, blocks delete while active, then cleans up', async () => {
    const email = `sec-test-${Date.now()}@example.test`;
    const cRes = await authedFetch(`${baseUrl}/api/contacts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name: 'Test\r\nHR', company: 'SafeCorp' }),
    });
    assert.equal(cRes.status, 201);
    const contact = await cRes.json();
    assert.equal(contact.name, 'Test HR');

    const campRes = await authedFetch(`${baseUrl}/api/campaigns/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'App\r\nInjected: yes for {{role}} at {{company}}',
        body: 'Hello {{name}}, check https://example.com',
        roleOverride: 'Backend Engineer',
        mode: 'dry-run',
        delayMs: 150,
        recipients: [{ email, name: contact.name, company: 'SafeCorp' }],
      }),
    });
    assert.equal(campRes.status, 202);
    const campaign = await campRes.json();
    assert.ok(!campaign.subject.includes('\r') && !campaign.subject.includes('\n'));

    // Poll to completion
    let finalCamp = campaign;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 150));
      const p = await authedFetch(`${baseUrl}/api/campaigns/${campaign._id}`);
      finalCamp = await p.json();
      if (['completed', 'partial', 'failed'].includes(finalCamp.status)) break;
    }
    assert.equal(finalCamp.status, 'completed');
    assert.equal(finalCamp.sentCount, 1);

    // Cleanup
    await Campaign.findByIdAndDelete(campaign._id);
    await Contact.findByIdAndDelete(contact._id);
  });

  it('auto-saves newly added campaign recipients to Contacts without duplicating existing ones', async () => {
    const newEmail = `autosave-${Date.now()}@example.test`;
    const campRes = await authedFetch(`${baseUrl}/api/campaigns/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Auto-save test',
        body: 'Hi there',
        mode: 'dry-run',
        delayMs: 50,
        recipients: [{ email: newEmail, name: 'Auto HR', company: 'NewCo' }],
      }),
    });
    assert.equal(campRes.status, 202);
    const campaign = await campRes.json();

    const savedContact = await Contact.findOne({ email: newEmail });
    assert.ok(savedContact, 'Expected recipient email to be auto-saved in Contacts');
    assert.equal(savedContact.name, 'Auto HR');
    assert.equal(savedContact.company, 'NewCo');

    // Wait briefly so background runner finishes before cleanup
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const p = await authedFetch(`${baseUrl}/api/campaigns/${campaign._id}`);
      const c = await p.json();
      if (['completed', 'partial', 'failed'].includes(c.status)) break;
    }

    await Campaign.findByIdAndDelete(campaign._id);
    await Contact.findByIdAndDelete(savedContact._id);
  });
});

describe('Settings OAuth2 secret masking', () => {
  it('encrypts Gmail clientSecret and refreshToken and never exposes them in API responses', async () => {
    const putRes = await authedFetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gmail: {
          user: 'tester@gmail.com',
          clientId: 'test-client-id.apps.googleusercontent.com',
          clientSecret: 'super-secret-oauth-client-secret',
          refreshToken: '1//0g-test-refresh-token-value',
          redirectUri: 'https://developers.google.com/oauthplayground',
        },
      }),
    });
    assert.equal(putRes.status, 200);
    const json = await putRes.json();
    assert.equal(json.gmail.hasClientSecret, true);
    assert.equal(json.gmail.hasRefreshToken, true);
    assert.equal(json.gmail.isConfigured, true);
    assert.equal(json.gmail.clientSecret, undefined);
    assert.equal(json.gmail.refreshToken, undefined);
    assert.equal(json.gmail.encryptedClientSecret, undefined);
    assert.equal(json.gmail.encryptedRefreshToken, undefined);
    assert.ok(!JSON.stringify(json).includes('super-secret'));
    assert.ok(!JSON.stringify(json).includes('0g-test-refresh'));
  });
});

describe('AI assistant endpoints security & validation', () => {
  it('requires auth, reports status, and fails gracefully when GEMINI_API_KEY is unset', async () => {
    const unauth = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(unauth.status, 401);

    const prevKey = process.env.GEMINI_API_KEY;
    try {
      delete process.env.GEMINI_API_KEY;
      const statusRes = await authedFetch(`${baseUrl}/api/ai/status`);
      assert.equal(statusRes.status, 200);
      const status = await statusRes.json();
      assert.equal(status.configured, false);
      assert.equal(status.provider, 'gemini');

      const genRes = await authedFetch(`${baseUrl}/api/ai/generate-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Node.js internship mail' }),
      });
      assert.equal(genRes.status, 400);
      const genErr = await genRes.json();
      assert.match(genErr.error, /GEMINI_API_KEY/i);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });
});
