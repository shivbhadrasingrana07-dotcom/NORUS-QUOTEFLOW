import { useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Mail } from 'lucide-react';

interface PublicContactPageProps {
  initialTopic?: string | null;
  contactEmailConfigured?: boolean;
  onNavigate: (path: string) => void;
}

const VALID_TOPICS = new Set(['demo', 'pilot', 'pricing', 'security', 'general']);

export function PublicContactPage({
  initialTopic,
  contactEmailConfigured = false,
  onNavigate,
}: PublicContactPageProps) {
  const normalizedInitialTopic =
    initialTopic && VALID_TOPICS.has(initialTopic.toLowerCase())
      ? initialTopic.toLowerCase()
      : 'demo';

  const [name, setName] = useState('');
  const [businessEmail, setBusinessEmail] = useState('');
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('Procurement / Purchasing Manager');
  const [country, setCountry] = useState('India');
  const [inquiryType, setInquiryType] = useState(normalizedInitialTopic);
  const [message, setMessage] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [website, setWebsite] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submissionResult, setSubmissionResult] = useState<{
    deliveredByEmail: boolean;
    deliveryStatus: string;
    message: string;
    requestId?: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmissionResult(null);

    if (name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!businessEmail.trim() || !businessEmail.includes('@')) {
      setError('Please enter a valid business email address.');
      return;
    }
    if (company.trim().length < 2) {
      setCompany(company.trim());
      setError('Please enter your company or plant name.');
      return;
    }
    if (role.trim().length < 2) {
      setError('Please specify your role.');
      return;
    }
    if (country.trim().length < 2) {
      setError('Please specify your country.');
      return;
    }
    if (!consentAccepted) {
      setError('Please accept the inquiry consent notice before submitting.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          businessEmail: businessEmail.trim(),
          company: company.trim(),
          role: role.trim(),
          country: country.trim(),
          inquiryType,
          message: message.trim(),
          consentAccepted,
          website,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        deliveredByEmail?: boolean;
        deliveryStatus?: string;
        message?: string;
        requestId?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `Unable to submit inquiry (${res.status}).`);
      }

      setSubmissionResult({
        deliveredByEmail: Boolean(data.deliveredByEmail),
        deliveryStatus: data.deliveryStatus || 'recorded',
        message:
          data.message ||
          'Your inquiry was received. Check delivery details below.',
        requestId: data.requestId,
      });
      setName('');
      setBusinessEmail('');
      setCompany('');
      setMessage('');
      setConsentAccepted(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit your inquiry.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="py-14 lg:py-20">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <div className="lg:col-span-5 space-y-6">
          <div className="font-mono text-xs font-semibold uppercase tracking-wider text-[#0F4C81]">
            Demo & Commercial Inquiries
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#0F172A]">
            Schedule a product demonstration or manufacturing pilot discussion.
          </h1>
          <p className="text-base text-[#475569] leading-relaxed">
            Tell us about your RFQ volume, supplier quote formats (PDF, Excel, WhatsApp), and tax
            region. We use this information solely to follow up on your product evaluation request.
          </p>

          {!contactEmailConfigured && (
            <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-4 flex items-start gap-3 text-xs text-[#92400E]">
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
              <div className="space-y-1">
                <div className="font-semibold">Outbound Email Not Configured in This Environment</div>
                <p className="leading-relaxed">
                  This preview environment does not have live Resend delivery or a configured
                  recipient inbox. Submitting the form runs full server validation and rate
                  limiting, and honestly reports non-delivery rather than claiming an email was
                  sent.
                </p>
              </div>
            </div>
          )}

          <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 space-y-3 text-sm text-[#475569]">
            <div className="flex items-center gap-2 font-semibold text-[#0F172A]">
              <Mail className="w-4 h-4 text-[#0F4C81]" />
              <span>What happens next</span>
            </div>
            <ul className="space-y-2">
              <li>1. We review your current supplier quote formats and landed-cost rules.</li>
              <li>2. We arrange a live walkthrough on sample or redacted RFQ files.</li>
              <li>3. Pilot terms and billing readiness are confirmed directly prior to onboarding.</li>
            </ul>
          </div>
        </div>

        <div className="lg:col-span-7">
          <form
            onSubmit={handleSubmit}
            noValidate
            className="bg-white border border-[#E2E8F0] rounded-lg p-6 sm:p-8 space-y-5"
          >
            <div className="sr-only" aria-hidden="true">
              <label htmlFor="contact-website-trap">Leave this field blank</label>
              <input
                id="contact-website-trap"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-md bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#DC2626] flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {submissionResult && (
              <div
                role="status"
                className={`p-4 rounded-md border text-sm space-y-1.5 ${
                  submissionResult.deliveredByEmail
                    ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                    : 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {submissionResult.deliveredByEmail
                      ? 'Inquiry Delivered'
                      : 'Inquiry Validated (Email Delivery Not Active)'}
                  </span>
                </div>
                <p>{submissionResult.message}</p>
                {submissionResult.requestId && (
                  <div className="font-mono text-xs opacity-80">
                    Reference ID: {submissionResult.requestId}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="contact-name"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Full Name *
                </label>
                <input
                  id="contact-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Priya Sharma"
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-email"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Business Email *
                </label>
                <input
                  id="contact-email"
                  type="email"
                  required
                  value={businessEmail}
                  onChange={(e) => setBusinessEmail(e.target.value)}
                  placeholder="procurement@company.com"
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="contact-company"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Company / Plant Name *
                </label>
                <input
                  id="contact-company"
                  type="text"
                  required
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Kalyani Fluid Systems Pvt. Ltd."
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-role"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Your Role *
                </label>
                <select
                  id="contact-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                >
                  <option value="Procurement / Purchasing Manager">
                    Procurement / Purchasing Manager
                  </option>
                  <option value="Managing Director / Owner">Managing Director / Owner</option>
                  <option value="Plant Head / Operations">Plant Head / Operations</option>
                  <option value="Finance / Costing / Audit">Finance / Costing / Audit</option>
                  <option value="Engineering / Technical Buyer">
                    Engineering / Technical Buyer
                  </option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="contact-country"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Country *
                </label>
                <input
                  id="contact-country"
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="India / United Kingdom / United States"
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <label
                  htmlFor="contact-topic"
                  className="block text-xs font-semibold text-[#0F172A] mb-1.5"
                >
                  Inquiry Type
                </label>
                <select
                  id="contact-topic"
                  value={inquiryType}
                  onChange={(e) => setInquiryType(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
                >
                  <option value="demo">Product Demo Request</option>
                  <option value="pilot">Manufacturing Pilot Evaluation</option>
                  <option value="pricing">Proposed Pricing & Packaging</option>
                  <option value="security">Security & Architecture Review</option>
                  <option value="general">General Inquiry</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="contact-message"
                className="block text-xs font-semibold text-[#0F172A] mb-1.5"
              >
                Optional Context (RFQs per month, quote formats, ERP used)
              </label>
              <textarea
                id="contact-message"
                rows={4}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Example: 35 RFQs/month with 4-6 PDF/Excel supplier quotes per RFQ; currently issuing POs from Tally / Zoho Books."
                className="w-full px-3 py-2 text-sm border border-[#CBD5E1] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/25 focus:border-[#0F4C81]"
              />
            </div>

            <div className="flex items-start gap-2.5 pt-1">
              <input
                id="contact-consent"
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-1 rounded border-[#CBD5E1] text-[#0F4C81] focus:ring-[#0F4C81]"
              />
              <label htmlFor="contact-consent" className="text-xs text-[#475569] leading-relaxed">
                I agree to submit these inquiry details so the NORUS QUOTEFLOW team can respond to
                my request, in line with the{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/privacy')}
                  className="font-semibold text-[#0F4C81] underline"
                >
                  Privacy Policy (Review Draft)
                </button>
                .
              </label>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full sm:w-auto px-6 py-2.5 text-sm font-semibold text-white bg-[#0F4C81] hover:bg-[#0B3A63] rounded-md transition-colors disabled:opacity-60"
            >
              {submitting ? 'Submitting Inquiry...' : 'Submit Inquiry'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
