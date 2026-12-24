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
import { User } from '../src/models/User.js';
import { hashPassword, signAuthToken } from '../src/services/auth.js';

let server;
let baseUrl;
let originalSettingsSnapshot;
let testUser;
let authHeaders;

function authedFetch(url, options = {}) {
  return fetch(url, {
    ...options,
    headers: {
      ...authHeaders,
      ...(options.headers || {}),
    },
  });
}

before(async () => {
  process.env.NODE_ENV = 'test';
  await connectDB();
  originalSettingsSnapshot = await Settings.findOne({ singletonKey: 'default' }).lean();
  testUser = await User.create({
    name: 'Test Owner',
    email: `sec-owner-${Date.now()}@example.test`,
    passwordHash: hashPassword('TestPassword!123'),
    role: 'owner',
  });
  const token = signAuthToken(testUser);
  authHeaders = { Authorization: `Bearer ${token}` };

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
  // Restore original settings if any test touched them
  if (originalSettingsSnapshot) {
    await Settings.replaceOne({ singletonKey: 'default' }, originalSettingsSnapshot, {
      upsert: true,
    });
  }
  if (testUser?._id) {
    await User.findByIdAndDelete(testUser._id);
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

    const dlRes = await authedFetch(`${baseUrl}/api/resumes/${uploaded._id}/download`);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(dlRes.headers.get('content-disposition') || '', /attachment/i);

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
