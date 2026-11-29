import type { AuthUser } from '../types.ts';

export interface VerificationLinkOutcome {
  verificationNotice: string | null;
  actionError: string | null;
}

export function evaluateVerificationResponse(params: {
  signedInUser: AuthUser | null;
  verifyOk: boolean;
  verifiedUser?: AuthUser | null;
  errorMessage?: string | null;
  networkError?: boolean;
}): VerificationLinkOutcome {
  if (params.networkError) {
    return {
      verificationNotice: null,
      actionError:
        'Unable to reach the server to verify your email link. Please check your connection and try again.',
    };
  }

  if (!params.verifyOk) {
    return {
      verificationNotice: null,
      actionError: params.errorMessage || 'Email verification link is invalid or has expired.',
    };
  }

  const { signedInUser, verifiedUser } = params;
  if (signedInUser && verifiedUser && verifiedUser.id !== signedInUser.id) {
    return {
      verificationNotice: null,
      actionError: `That verification link belongs to another account. Your currently signed-in account (${signedInUser.email}) remains ${
        signedInUser.emailVerified ? 'verified' : 'unverified'
      }.`,
    };
  }

  if (signedInUser && !signedInUser.emailVerified) {
    return {
      verificationNotice: null,
      actionError: `Your currently signed-in account (${signedInUser.email}) is still unverified. Please use the verification link sent to ${signedInUser.email}.`,
    };
  }

  return {
    verificationNotice: 'Your email address has been verified.',
    actionError: null,
  };
}
