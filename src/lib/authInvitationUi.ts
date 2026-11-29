import type { AuthStatePayload, OrganizationSummary } from '../types.ts';

export interface InvitationAcceptEvaluation {
  accepted: boolean;
  errorMessage: string | null;
}

export interface InvitationAcceptSessionOutcome {
  accepted: boolean;
  session: AuthStatePayload;
  errorMessage: string | null;
}

function sanitizeInvitationErrorMessage(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/([?&]invite=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\b[0-9a-f]{40,}\b/gi, '[REDACTED]');
  return cleaned || null;
}

export function evaluateInvitationAcceptResponse(params: {
  ok: boolean;
  status?: number;
  errorMessage?: string | null;
  networkError?: boolean;
}): InvitationAcceptEvaluation {
  if (params.networkError) {
    return {
      accepted: false,
      errorMessage:
        'Signed in successfully, but we could not reach the server to accept your organization invitation. Check your connection and retry, or continue to your workspace.',
    };
  }

  if (params.ok) {
    return {
      accepted: true,
      errorMessage: null,
    };
  }

  const safeServerMsg = sanitizeInvitationErrorMessage(params.errorMessage);
  if (safeServerMsg) {
    return {
      accepted: false,
      errorMessage: safeServerMsg,
    };
  }

  if (params.status === 403) {
    return {
      accepted: false,
      errorMessage:
        'This invitation was issued to a different email address and cannot be accepted by your signed-in account.',
    };
  }

  return {
    accepted: false,
    errorMessage: 'This organization invitation is invalid, expired, or has already been used.',
  };
}

export function mergeAcceptedInvitationIntoAuthPayload(
  payload: AuthStatePayload,
  organization?: OrganizationSummary | null
): AuthStatePayload {
  if (!organization) return payload;
  const existing = payload.organizations.filter((o) => o.id !== organization.id);
  return {
    ...payload,
    activeOrganization: organization,
    organizations: [...existing, organization],
  };
}

export async function acceptInvitationWithAuthenticatedSession(params: {
  fetchFn: typeof fetch;
  session: AuthStatePayload;
  inviteToken: string;
}): Promise<InvitationAcceptSessionOutcome> {
  const { fetchFn, session, inviteToken } = params;
  if (!inviteToken || !session.csrfToken) {
    return {
      accepted: true,
      session,
      errorMessage: null,
    };
  }

  try {
    const inviteRes = await fetchFn('/api/invitations/accept', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': session.csrfToken,
      },
      credentials: 'include',
      body: JSON.stringify({ token: inviteToken }),
    });
    const inviteBody = (await inviteRes.json().catch(() => null)) as {
      ok?: boolean;
      organization?: OrganizationSummary;
      error?: string;
    } | null;

    const evaluated = evaluateInvitationAcceptResponse({
      ok: inviteRes.ok,
      status: inviteRes.status,
      errorMessage: inviteBody?.error ?? null,
    });

    if (!evaluated.accepted) {
      return {
        accepted: false,
        session,
        errorMessage: evaluated.errorMessage,
      };
    }

    return {
      accepted: true,
      session: mergeAcceptedInvitationIntoAuthPayload(session, inviteBody?.organization ?? null),
      errorMessage: null,
    };
  } catch {
    const evaluated = evaluateInvitationAcceptResponse({
      ok: false,
      networkError: true,
    });
    return {
      accepted: false,
      session,
      errorMessage: evaluated.errorMessage,
    };
  }
}
