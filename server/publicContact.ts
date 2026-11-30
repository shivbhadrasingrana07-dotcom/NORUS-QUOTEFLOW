import type { EmailProvider } from './emailService.ts';
import { isPlaceholderSecret, normalizeOptionalEnvValue } from './security.ts';

export type PublicInquiryType = 'demo' | 'pilot' | 'pricing' | 'security' | 'general';

export const VALID_PUBLIC_INQUIRY_TYPES = new Set<PublicInquiryType>([
  'demo',
  'pilot',
  'pricing',
  'security',
  'general',
]);

export interface ValidatedPublicContactInput {
  name: string;
  businessEmail: string;
  company: string;
  role: string;
  country: string;
  inquiryType: PublicInquiryType;
  message: string;
  consentAccepted: boolean;
}

export interface PublicContactValidationResult {
  ok: boolean;
  spamTriggered?: boolean;
  error?: string;
  data?: ValidatedPublicContactInput;
}

export interface PublicSiteConfigPayload {
  demoModeEnabled: boolean;
  contactEmailConfigured: boolean;
  emailProviderMode: 'resend' | 'dev_outbox';
  googleAuthEnabled: boolean;
}

export function isValidEmailAddress(email: string): boolean {
  if (!email || email.length > 254) return false;
  if (/[\r\n\0]/.test(email)) return false;
  return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(email);
}

function sanitizeSingleLineText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\r\n\t\0\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function sanitizeMultilineText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/[\0\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function resolveContactNotificationEmail(
  env: Record<string, string | undefined> = process.env
): string | null {
  const raw = normalizeOptionalEnvValue(env.CONTACT_NOTIFICATION_EMAIL);
  if (!raw || isPlaceholderSecret(raw)) return null;
  const lower = raw.toLowerCase();
  if (
    lower.endsWith('@example.com') ||
    lower.endsWith('@example.test') ||
    lower.endsWith('.local')
  ) {
    return null;
  }
  return isValidEmailAddress(lower) ? lower : null;
}

export function isContactEmailDeliveryConfigured(
  emailProvider: EmailProvider,
  env: Record<string, string | undefined> = process.env
): boolean {
  const status = emailProvider.getStatus();
  if (status.mode !== 'resend' || !status.configured || !status.senderValid) {
    return false;
  }
  return resolveContactNotificationEmail(env) !== null;
}

export function validatePublicContactPayload(rawBody: unknown): PublicContactValidationResult {
  if (!rawBody || typeof rawBody !== 'object') {
    return { ok: false, error: 'Invalid request payload.' };
  }
  const body = rawBody as Record<string, unknown>;

  // Honeypot anti-spam trap (bots often populate hidden "website" / "companyWebsite" fields)
  const honeypot =
    typeof body.website === 'string'
      ? body.website.trim()
      : typeof body.companyWebsite === 'string'
      ? body.companyWebsite.trim()
      : '';
  if (honeypot.length > 0) {
    return {
      ok: false,
      spamTriggered: true,
      error: 'Unable to submit inquiry. Please verify your entries and try again.',
    };
  }

  const name = sanitizeSingleLineText(body.name, 120);
  if (name.length < 2) {
    return { ok: false, error: 'Please enter your full name (at least 2 characters).' };
  }

  const rawEmail = typeof body.businessEmail === 'string' ? body.businessEmail.trim().toLowerCase() : '';
  if (!isValidEmailAddress(rawEmail)) {
    return { ok: false, error: 'Please enter a valid business email address.' };
  }

  const company = sanitizeSingleLineText(body.company, 160);
  if (company.length < 2) {
    return { ok: false, error: 'Please enter your company or plant name.' };
  }

  const role = sanitizeSingleLineText(body.role, 100);
  if (role.length < 2) {
    return { ok: false, error: 'Please specify your role or department.' };
  }

  const country = sanitizeSingleLineText(body.country, 80);
  if (country.length < 2) {
    return { ok: false, error: 'Please enter or select your country.' };
  }

  const rawType = typeof body.inquiryType === 'string' ? body.inquiryType.trim().toLowerCase() : 'demo';
  const inquiryType: PublicInquiryType = VALID_PUBLIC_INQUIRY_TYPES.has(rawType as PublicInquiryType)
    ? (rawType as PublicInquiryType)
    : 'demo';

  const message = sanitizeMultilineText(body.message, 2000);

  if (body.consentAccepted !== true) {
    return {
      ok: false,
      error: 'Please confirm the inquiry consent checkbox before submitting.',
    };
  }

  return {
    ok: true,
    data: {
      name,
      businessEmail: rawEmail,
      company,
      role,
      country,
      inquiryType,
      message,
      consentAccepted: true,
    },
  };
}

export function buildPublicContactEmailMessage(params: {
  recipient: string;
  requestId: string;
  submittedAtIso: string;
  data: ValidatedPublicContactInput;
}) {
  const { recipient, requestId, submittedAtIso, data } = params;
  const typeLabelMap: Record<PublicInquiryType, string> = {
    demo: 'Demo Request',
    pilot: 'Pilot Evaluation',
    pricing: 'Pricing & Packaging Inquiry',
    security: 'Security & Architecture Review',
    general: 'General Commercial Inquiry',
  };
  const label = typeLabelMap[data.inquiryType];
  const subject = `[NORUS QUOTEFLOW] ${label} — ${data.company} (${data.country})`;

  const text = [
    `NORUS QUOTEFLOW — Public Website Inquiry (${label})`,
    `Request ID: ${requestId}`,
    `Submitted At: ${submittedAtIso}`,
    '',
    `Name: ${data.name}`,
    `Business Email: ${data.businessEmail}`,
    `Company: ${data.company}`,
    `Role: ${data.role}`,
    `Country: ${data.country}`,
    `Consent Accepted: Yes`,
    '',
    'Message:',
    data.message || '(No additional message provided)',
  ].join('\n');

  const html = [
    `<div style="font-family:Arial,sans-serif;color:#0f172a;line-height:1.5;">`,
    `<h2 style="margin:0 0 12px;">NORUS QUOTEFLOW — ${escapeHtml(label)}</h2>`,
    `<p style="font-size:13px;color:#475569;margin:0 0 16px;">Request ID: <code>${escapeHtml(requestId)}</code> · Submitted: ${escapeHtml(submittedAtIso)}</p>`,
    `<table style="border-collapse:collapse;width:100%;max-width:600px;font-size:14px;">`,
    `<tr><td style="padding:6px 10px;border:1px solid #e2e8f0;font-weight:bold;">Name</td><td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(data.name)}</td></tr>`,
    `<tr><td style="padding:6px 10px;border:1px solid #e2e8f0;font-weight:bold;">Business Email</td><td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(data.businessEmail)}</td></tr>`,
    `<tr><td style="padding:6px 10px;border:1px solid #e2e8f0;font-weight:bold;">Company</td><td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(data.company)}</td></tr>`,
    `<tr><td style="padding:6px 10px;border:1px solid #e2e8f0;font-weight:bold;">Role</td><td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(data.role)}</td></tr>`,
    `<tr><td style="padding:6px 10px;border:1px solid #e2e8f0;font-weight:bold;">Country</td><td style="padding:6px 10px;border:1px solid #e2e8f0;">${escapeHtml(data.country)}</td></tr>`,
    `</table>`,
    `<div style="margin-top:16px;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;">`,
    `<strong>Message:</strong><br/>`,
    `<p style="white-space:pre-wrap;margin:6px 0 0;">${escapeHtml(data.message || '(No additional message provided)')}</p>`,
    `</div>`,
    `</div>`,
  ].join('');

  return {
    to: recipient,
    subject,
    text,
    html,
  };
}
