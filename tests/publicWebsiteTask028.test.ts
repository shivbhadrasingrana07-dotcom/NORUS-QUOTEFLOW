import assert from 'node:assert/strict';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { after, describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createApp } from '../server.ts';
import type { EmailMessage, EmailProvider } from '../server/emailService.ts';
import { LocalPrivateStorageProvider } from '../server/objectStorage.ts';
import {
  buildPublicContactEmailMessage,
  validatePublicContactPayload,
} from '../server/publicContact.ts';
import { MemoryRateLimitStore } from '../server/rateLimiter.ts';
import { PublicSiteRouter } from '../src/components/public/PublicSiteRouter.tsx';
import type { PublicPagePath } from '../src/lib/publicRoutes.ts';
import type { DrizzleDb } from '../src/db/index.ts';
import { startIntegratedTestServer } from './_helpers.ts';

class MockResendEmailProvider implements EmailProvider {
  readonly mode = 'resend' as const;
  readonly sent: EmailMessage[] = [];
  shouldFail = false;

  async send(msg: EmailMessage) {
    if (this.shouldFail) {
      throw new Error('Mock Resend outage');
    }
    this.sent.push(msg);
    return { delivered: true, provider: 'resend', attempts: 1 };
  }

  getStatus() {
    return {
      mode: 'resend' as const,
      configured: true,
      senderValid: true,
    };
  }
}

describe('Task 028: Owned Commercial Website, Lead Capture & Trust Pages', () => {
  const cleanups: Array<() => Promise<void>> = [];

  after(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('validates public contact payloads, rejects honeypot spam, and strips header-injection characters', () => {
    const missingConsent = validatePublicContactPayload({
      name: 'Priya Sharma',
      businessEmail: 'priya@acme-valves.com',
      company: 'Acme Valves Pvt Ltd',
      role: 'Procurement Manager',
      country: 'India',
      consentAccepted: false,
    });
    assert.equal(missingConsent.ok, false);
    assert.match(missingConsent.error || '', /consent/i);

    const botSubmission = validatePublicContactPayload({
      name: 'Bot Name',
      businessEmail: 'bot@spam.example',
      company: 'Spam Corp',
      role: 'Buyer',
      country: 'US',
      consentAccepted: true,
      website: 'https://spam-site.invalid',
    });
    assert.equal(botSubmission.ok, false);
    assert.equal(botSubmission.spamTriggered, true);

    const badEmail = validatePublicContactPayload({
      name: 'Priya',
      businessEmail: 'priya@evil.com\r\nBcc:victim@test.com',
      company: 'Acme Valves',
      role: 'Buyer',
      country: 'India',
      consentAccepted: true,
    });
    assert.equal(badEmail.ok, false);

    const clean = validatePublicContactPayload({
      name: 'Priya\r\nSharma',
      businessEmail: 'PRIYA@ACME-VALVES.COM',
      company: 'Acme <Valves> Pvt Ltd',
      role: 'Procurement Manager',
      country: 'India',
      inquiryType: 'pilot',
      message: 'Need <script>alert(1)</script> demo for 40 RFQs/mo',
      consentAccepted: true,
      website: '',
    });
    assert.equal(clean.ok, true);
    assert.equal(clean.data?.name, 'Priya Sharma');
    assert.equal(clean.data?.businessEmail, 'priya@acme-valves.com');
    assert.equal(clean.data?.inquiryType, 'pilot');

    const built = buildPublicContactEmailMessage({
      recipient: 'sales@norus.test',
      requestId: 'req-123',
      submittedAtIso: '2026-11-30T10:00:00.000Z',
      data: clean.data!,
    });
    assert.ok(built.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.equal(built.html.includes('<script>'), false);
  });

  it('serves /api/public/config without secrets and handles honest non-delivery on DevOutboxEmailProvider', async () => {
    const srv = await startIntegratedTestServer({ demoMode: true });
    cleanups.push(() => srv.close());

    const cfgRes = await fetch(`${srv.baseUrl}/api/public/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = (await cfgRes.json()) as {
      demoModeEnabled: boolean;
      contactEmailConfigured: boolean;
      emailProviderMode: string;
    };
    assert.equal(cfg.demoModeEnabled, true);
    assert.equal(cfg.contactEmailConfigured, false);
    assert.equal(cfg.emailProviderMode, 'dev_outbox');

    const contactRes = await fetch(`${srv.baseUrl}/api/public/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Rohan Kulkarni',
        businessEmail: 'rohan@kulkarni-precision.in',
        company: 'Kulkarni Precision Engineering',
        role: 'Managing Director / Owner',
        country: 'India',
        inquiryType: 'demo',
        message: 'Interested in testing 30 valve RFQs/month.',
        consentAccepted: true,
        website: '',
      }),
    });
    assert.equal(contactRes.status, 202);
    const body = (await contactRes.json()) as {
      ok: boolean;
      deliveredByEmail: boolean;
      deliveryStatus: string;
      message: string;
    };
    assert.equal(body.ok, true);
    assert.equal(body.deliveredByEmail, false);
    assert.equal(body.deliveryStatus, 'dev_outbox_not_sent');
    assert.match(body.message, /not configured|No external email was sent/i);
    assert.equal(srv.emailProvider.sent.length, 1);

    // Honeypot must return 400 and never queue email
    const spamRes = await fetch(`${srv.baseUrl}/api/public/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Spam Bot',
        businessEmail: 'spam@bot.test',
        company: 'Bot Co',
        role: 'Other',
        country: 'India',
        consentAccepted: true,
        website: 'http://spam.example',
      }),
    });
    assert.equal(spamRes.status, 400);
    assert.equal(srv.emailProvider.sent.length, 1);
  });

  it('delivers via Resend when configured, handles unconfigured recipient honestly, enforces rate limits, and avoids PII in logs', async () => {
    const mockResend = new MockResendEmailProvider();
    const rateLimitStore = new MemoryRateLimitStore();
    const app = await createApp({
      enableVite: false,
      demoMode: true,
      db: {} as DrizzleDb,
      storageProvider: new LocalPrivateStorageProvider('/tmp/norus-test-public-contact-unused'),
      emailProvider: mockResend,
      rateLimitStore,
      contactNotificationEmail: 'team-inbox@norus-quoteflow.example',
      publicContactRateLimitMax: 2,
    });

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    cleanups.push(
      () =>
        new Promise<void>((resolve, reject) => {
          server.closeAllConnections?.();
          server.close((err) => (err ? reject(err) : resolve()));
        })
    );

    const cfgRes = await fetch(`${baseUrl}/api/public/config`);
    const cfg = (await cfgRes.json()) as { contactEmailConfigured: boolean; emailProviderMode: string };
    assert.equal(cfg.contactEmailConfigured, true);
    assert.equal(cfg.emailProviderMode, 'resend');
    assert.equal(JSON.stringify(cfg).includes('team-inbox@'), false);

    // Intercept console.info briefly with NODE_ENV='development' to assert zero PII is logged
    const capturedInfoLogs: string[] = [];
    const origConsoleInfo = console.info;
    const origNodeEnv = process.env.NODE_ENV;
    console.info = (...args: unknown[]) => {
      capturedInfoLogs.push(args.map((a) => String(a)).join(' '));
    };
    process.env.NODE_ENV = 'development';
    try {
      const okRes = await fetch(`${baseUrl}/api/public/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Meera Iyer SecretName',
          businessEmail: 'meera.secret@iyer-machining.example',
          company: 'Iyer Machining SecretCo',
          role: 'Procurement Manager',
          country: 'India',
          inquiryType: 'pricing',
          message: 'Confidential RFQ volume details here',
          consentAccepted: true,
        }),
      });
      assert.equal(okRes.status, 201);
      const okBody = (await okRes.json()) as { deliveredByEmail: boolean; deliveryStatus: string };
      assert.equal(okBody.deliveredByEmail, true);
      assert.equal(okBody.deliveryStatus, 'sent');
      assert.equal(mockResend.sent.length, 1);
      assert.equal(mockResend.sent[0].to, 'team-inbox@norus-quoteflow.example');
    } finally {
      console.info = origConsoleInfo;
      process.env.NODE_ENV = origNodeEnv;
    }

    const joinedLogs = capturedInfoLogs.join('\n');
    assert.ok(joinedLogs.includes('public_contact_inquiry_submitted'));
    assert.equal(joinedLogs.includes('SecretName'), false);
    assert.equal(joinedLogs.includes('meera.secret@'), false);
    assert.equal(joinedLogs.includes('SecretCo'), false);
    assert.equal(joinedLogs.includes('Confidential RFQ'), false);

    // Second request triggers failure path cleanly -> 502
    mockResend.shouldFail = true;
    const failRes = await fetch(`${baseUrl}/api/public/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Two',
        businessEmail: 'two@machining.example',
        company: 'Machining Two',
        role: 'Buyer',
        country: 'UK',
        consentAccepted: true,
      }),
    });
    assert.equal(failRes.status, 502);

    // Third request within window hits rate limit (max 2) -> 429
    const limitedRes = await fetch(`${baseUrl}/api/public/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Three',
        businessEmail: 'three@machining.example',
        company: 'Machining Three',
        role: 'Buyer',
        country: 'UK',
        consentAccepted: true,
      }),
    });
    assert.equal(limitedRes.status, 429);

    // Unknown /api/* route returns JSON 404 rather than HTML
    const api404 = await fetch(`${baseUrl}/api/non-existent-public-check`);
    assert.equal(api404.status, 404);
    const api404Json = (await api404.json()) as { error: string };
    assert.match(api404Json.error, /not found/i);
  });

  it('renders all public marketing, pricing, demo, contact, and draft legal pages with truthful disclosures', () => {
    const pages: PublicPagePath[] = [
      '/',
      '/product',
      '/features',
      '/pricing',
      '/demo',
      '/contact',
      '/privacy',
      '/terms',
      '/refund-policy',
      '/security',
    ];

    for (const p of pages) {
      const html = renderToStaticMarkup(
        React.createElement(PublicSiteRouter, {
          pagePath: p,
          demoModeEnabled: p === '/demo',
          contactEmailConfigured: false,
          authenticated: false,
          onNavigate: () => undefined,
          onOpenWorkspace: () => undefined,
        })
      );
      assert.ok(html.includes('NORUS QUOTEFLOW'), `Expected brand wordmark on ${p}`);
    }

    const pricingHtml = renderToStaticMarkup(
      React.createElement(PublicSiteRouter, {
        pagePath: '/pricing',
        demoModeEnabled: false,
        contactEmailConfigured: false,
        authenticated: false,
        onNavigate: () => undefined,
      })
    );
    assert.ok(pricingHtml.includes('₹2,999'));
    assert.ok(pricingHtml.includes('₹7,999'));
    assert.ok(pricingHtml.includes('₹18,999'));
    assert.ok(pricingHtml.includes('60 AI quotation extractions'));
    assert.ok(pricingHtml.includes('250 AI quotation extractions'));
    assert.ok(pricingHtml.includes('800 AI quotation extractions'));
    assert.match(pricingHtml, /Proposed Pricing Hypotheses/i);
    assert.match(pricingHtml, /not yet active/i);

    const legalPages: PublicPagePath[] = ['/privacy', '/terms', '/refund-policy', '/security'];
    for (const lp of legalPages) {
      const html = renderToStaticMarkup(
        React.createElement(PublicSiteRouter, {
          pagePath: lp,
          demoModeEnabled: false,
          contactEmailConfigured: false,
          authenticated: false,
          onNavigate: () => undefined,
        })
      );
      assert.match(html, /REVIEW DRAFT/i, `${lp} must display REVIEW DRAFT notice`);
      assert.match(html, /NOT FINAL LEGAL ADVICE/i, `${lp} must disclaim final legal advice`);
    }

    const securityHtml = renderToStaticMarkup(
      React.createElement(PublicSiteRouter, {
        pagePath: '/security',
        demoModeEnabled: false,
        contactEmailConfigured: false,
        authenticated: false,
        onNavigate: () => undefined,
      })
    );
    assert.match(securityHtml, /not.*currently hold SOC 2 Type II/is);
  });

  it('serves /robots.txt and /sitemap.xml with public route indexing and internal route disallows', async () => {
    const srv = await startIntegratedTestServer({ demoMode: true });
    cleanups.push(() => srv.close());

    const robotsRes = await fetch(`${srv.baseUrl}/robots.txt`);
    assert.equal(robotsRes.status, 200);
    assert.match(robotsRes.headers.get('content-type') || '', /text\/plain/i);
    const robotsText = await robotsRes.text();
    assert.match(robotsText, /User-agent:\s*\*/i);
    assert.match(robotsText, /Disallow:\s*\/api\//i);
    assert.match(robotsText, /Disallow:\s*\/app/i);
    assert.match(robotsText, /Sitemap:\s*https?:\/\/.+\/sitemap\.xml/i);

    const sitemapRes = await fetch(`${srv.baseUrl}/sitemap.xml`);
    assert.equal(sitemapRes.status, 200);
    assert.match(sitemapRes.headers.get('content-type') || '', /application\/xml/i);
    const sitemapXml = await sitemapRes.text();
    for (const route of ['/product', '/features', '/pricing', '/demo', '/contact', '/security']) {
      assert.ok(sitemapXml.includes(route), `sitemap.xml should include ${route}`);
    }
    assert.equal(sitemapXml.includes('/api/'), false);
  });
});
