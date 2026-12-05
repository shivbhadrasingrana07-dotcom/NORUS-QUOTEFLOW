import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import type { DrizzleDb } from '../src/db/index.ts';
import {
  aiExtractionReservations,
  aiTokenUsageLogs,
  auditLogs,
  awardAllocations,
  awards,
  catalogItems,
  invitations,
  organizationMemberships,
  organizationMonthlyUsage,
  organizations,
  priceHistory,
  quotationLines,
  quotations,
  rfqItems,
  rfqs,
  sessions,
  storageDeletionOutbox,
  storedDocuments,
  suppliers,
  users,
} from '../src/db/schema.ts';
import { AwardValidationError, validateAwardSubmission } from '../src/lib/awardValidation.ts';
import type {
  AiTokenUsageTelemetry,
  AuditLogEntry,
  AuditLogPageResponse,
  AuthUser,
  AwardAllocation,
  AwardDecision,
  CatalogItem,
  OrganizationInvitation,
  OrganizationMember,
  OrganizationSettings,
  OrganizationSummary,
  OrganizationUsageSummary,
  Quotation,
  QuotationLine,
  Rfq,
  SessionInfo,
  Supplier,
  TaxRegime,
  UserRole,
  WorkspaceState,
} from '../src/types.ts';
import {
  DEFAULT_RESERVATION_TTL_MS,
  QuotaExceededError,
  evaluateExtractionQuota,
  evaluateStorageQuota,
  evaluateTokenBudget,
  formatBytesCompact,
  getUtcPeriodBounds,
  normalizePlanTier,
  resolveDefaultNewOrgPlan,
  resolveEffectiveOrganizationPolicy,
  resolveMonthlyTokenBudget,
} from './usagePolicy.ts';
import { recomputeQuotation, validateQuotationDiscounts } from './normalization.ts';
import { canAssignRole, INVITABLE_ROLES, VALID_ORG_ROLES } from './rbac.ts';
import {
  generateSecureToken,
  hashPassword,
  redactSensitiveText,
  SESSION_TTL_MS,
  sha256Hex,
  slugifyOrgName,
  validatePasswordStrength,
  verifyPassword,
} from './security.ts';
import { createSampleRfqAndQuotes } from './seedData.ts';

export class StoreError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'StoreError';
    this.statusCode = statusCode;
  }
}

const DEFAULT_UOM_ALIASES: Record<string, string> = {
  nos: 'pcs',
  units: 'pcs',
  pc: 'pcs',
  kgs: 'kg',
  mtr: 'm',
  mtrs: 'm',
};

const VALID_CURRENCIES = new Set(['INR', 'USD', 'GBP', 'EUR']);
const VALID_TAX_REGIMES = new Set(['INDIA_GST', 'UK_VAT', 'US_TAX', 'NONE']);
const VALID_MATCH_STATUSES = new Set(['matched', 'unmapped', 'not_quoted', 'alternate_spec']);
const VALID_MANUAL_RFQ_STATUSES = new Set(['draft', 'collecting', 'in_review', 'closed']);
const WORKFLOW_MANAGED_RFQ_STATUSES = new Set(['pending_approval', 'approved', 'awarded']);
const VALID_AUDIT_ENTITY_TYPES = new Set<AuditLogEntry['entityType']>([
  'rfq',
  'quotation',
  'quotation_line',
  'award',
  'supplier',
  'catalog_item',
  'settings',
  'auth',
  'membership',
  'document',
]);

export function encodeAuditCursor(createdAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ createdAt, id }), 'utf8').toString('base64url');
}

export function decodeAuditCursor(raw: string): { createdAt: string; id: string } {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 512) {
    throw new StoreError(400, 'Invalid audit log pagination cursor.');
  }
  try {
    const parsed = JSON.parse(Buffer.from(raw.trim(), 'base64url').toString('utf8')) as {
      createdAt?: unknown;
      id?: unknown;
    };
    if (
      !parsed ||
      typeof parsed.createdAt !== 'string' ||
      !parsed.createdAt.trim() ||
      Number.isNaN(Date.parse(parsed.createdAt)) ||
      typeof parsed.id !== 'string' ||
      !parsed.id.trim()
    ) {
      throw new Error('Malformed cursor fields');
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    throw new StoreError(400, 'Invalid audit log pagination cursor.');
  }
}

function escapeSqlLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${generateSecureToken(6)}`;
}

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;
}

function isNonNegativeFinite(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function isPositiveFinite(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0;
}

function parseOptionalNonNegativeInt(val: unknown): number | null {
  if (val === null || val === '') return null;
  if (typeof val === 'boolean') {
    throw new StoreError(400, 'leadTimeDays must be a non-negative whole integer.');
  }
  const n = typeof val === 'number' ? val : typeof val === 'string' ? Number(val.trim()) : NaN;
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) {
    throw new StoreError(400, 'leadTimeDays must be a non-negative whole integer.');
  }
  return n;
}

function handleDbError(err: unknown, context: string): never {
  if (err instanceof StoreError) throw err;
  if (err instanceof QuotaExceededError) throw err;
  if (err instanceof AwardValidationError) {
    throw new StoreError(err.statusCode, err.message);
  }
  const rawMsg = err instanceof Error ? err.message : String(err);
  const safeMsg = redactSensitiveText(rawMsg);
  if (process.env.NODE_ENV !== 'test') {
    console.error(`[pgStore:${context}]`, safeMsg);
  }
  const pgCode = (err as { code?: string })?.code;
  if (pgCode === '23505') {
    throw new StoreError(409, 'A conflicting record already exists.');
  }
  if (pgCode === '23503') {
    throw new StoreError(400, 'Referenced record does not exist or cannot be removed.');
  }
  throw new StoreError(500, `Database operation failed during ${context}.`);
}

function mapUserRow(row: typeof users.$inferSelect): AuthUser {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    title: row.title,
    emailVerified: row.emailVerified,
    hasPassword: Boolean(row.passwordHash),
    hasGoogleLinked: Boolean(row.firebaseUid),
  };
}

function mapOrgSummary(
  org: typeof organizations.$inferSelect,
  role: UserRole
): OrganizationSummary {
  return {
    id: org.id,
    slug: org.slug,
    name: org.name,
    countryCode: org.countryCode,
    defaultCurrency: (VALID_CURRENCIES.has(org.defaultCurrency)
      ? org.defaultCurrency
      : 'INR') as OrganizationSummary['defaultCurrency'],
    taxRegime: (VALID_TAX_REGIMES.has(org.taxRegime)
      ? org.taxRegime
      : 'INDIA_GST') as TaxRegime,
    defaultTaxCreditable: org.defaultTaxCreditable,
    role,
    planTier: normalizePlanTier(org.planTier),
  };
}

export interface SessionAuthContext {
  sessionId: string;
  csrfToken: string;
  user: AuthUser;
  activeOrganization: OrganizationSummary | null;
  organizations: OrganizationSummary[];
}

export interface StoredDocumentRecord {
  id: string;
  organizationId: string;
  uploadedByUserId: string | null;
  storageProvider: 's3' | 'local';
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  createdAt: string;
}

export class PgDataStore {
  private readonly db: DrizzleDb;

  constructor(db: DrizzleDb) {
    this.db = db;
  }

  private async appendAuditTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0] | DrizzleDb,
    params: {
      organizationId: string;
      actorUserId?: string | null;
      actorName: string;
      actorRole: UserRole;
      entityType: AuditLogEntry['entityType'];
      entityId: string;
      action: string;
      detail: string;
    }
  ): Promise<void> {
    await tx.insert(auditLogs).values({
      id: makeId('aud'),
      organizationId: params.organizationId,
      actorUserId: params.actorUserId ?? null,
      actorName: params.actorName,
      actorRole: params.actorRole,
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      detail: params.detail,
      createdAt: new Date().toISOString(),
    });
  }

  private async redeemInvitationTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0],
    params: {
      rawToken: string;
      userEmail: string;
      invalidMessage: string;
      emailMismatchMessage: (invEmail: string) => string;
    }
  ): Promise<typeof invitations.$inferSelect> {
    const inviteHash = sha256Hex(params.rawToken);
    const now = new Date();
    const [inv] = await tx
      .update(invitations)
      .set({
        status: 'accepted',
        acceptedAt: now,
      })
      .where(
        and(
          eq(invitations.tokenHash, inviteHash),
          eq(invitations.status, 'pending'),
          gt(invitations.expiresAt, now)
        )
      )
      .returning();

    if (!inv) {
      throw new StoreError(400, params.invalidMessage);
    }

    if (normalizeEmail(inv.email) !== normalizeEmail(params.userEmail)) {
      // Throwing inside the transaction rolls back the conditional UPDATE so the invitation remains pending.
      throw new StoreError(403, params.emailMismatchMessage(inv.email));
    }

    return inv;
  }

  private async getUserOrganizations(
    txOrDb: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0] | DrizzleDb,
    userId: string
  ): Promise<OrganizationSummary[]> {
    const rows = await txOrDb
      .select({
        org: organizations,
        membership: organizationMemberships,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
      .where(
        and(
          eq(organizationMemberships.userId, userId),
          eq(organizationMemberships.status, 'active')
        )
      )
      .orderBy(asc(organizations.createdAt));

    return rows.map((r) => mapOrgSummary(r.org, r.membership.role as UserRole));
  }

  private async createSessionTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0],
    params: {
      userId: string;
      activeOrganizationId: string | null;
      authMethod: string;
      ipAddress?: string | null;
      userAgent?: string | null;
    }
  ): Promise<{ rawSessionToken: string; csrfToken: string; sessionId: string }> {
    const MAX_ACTIVE_SESSIONS_PER_USER = 10;
    const rawSessionToken = generateSecureToken(32);
    const csrfToken = generateSecureToken(24);
    const sessionId = makeId('sess');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);

    const activeSessions = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, params.userId),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now)
        )
      )
      .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt));

    const excess = activeSessions.slice(Math.max(0, MAX_ACTIVE_SESSIONS_PER_USER - 1));
    if (excess.length > 0) {
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          inArray(
            sessions.id,
            excess.map((s) => s.id)
          )
        );
    }

    await tx.insert(sessions).values({
      id: sessionId,
      userId: params.userId,
      activeOrganizationId: params.activeOrganizationId,
      tokenHash: sha256Hex(rawSessionToken),
      csrfToken,
      authMethod: params.authMethod,
      ipAddress: params.ipAddress ? params.ipAddress.slice(0, 64) : null,
      userAgent: params.userAgent ? params.userAgent.slice(0, 240) : null,
      expiresAt,
      lastSeenAt: now,
      createdAt: now,
    });

    return { rawSessionToken, csrfToken, sessionId };
  }

  async registerWithPassword(params: {
    email: string;
    password: string;
    fullName: string;
    title?: string;
    organizationName?: string;
    inviteToken?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<SessionAuthContext & { rawSessionToken: string; rawVerificationToken: string }> {
    try {
      const email = normalizeEmail(params.email);
      if (!isValidEmail(email)) {
        throw new StoreError(400, 'Please enter a valid email address.');
      }
      const pwErr = validatePasswordStrength(params.password);
      if (pwErr) {
        throw new StoreError(400, pwErr);
      }
      const fullName = String(params.fullName || '').trim();
      if (fullName.length < 2 || fullName.length > 120) {
        throw new StoreError(400, 'Full name must be between 2 and 120 characters.');
      }
      const title = String(params.title || '').trim().slice(0, 80) || 'Procurement Lead';

      const existing = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (existing.length > 0) {
        throw new StoreError(409, 'An account with this email already exists.');
      }

      const passwordHash = await hashPassword(params.password);
      const rawVerificationToken = generateSecureToken(32);
      const verificationExpiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const userId = makeId('usr');

      const result = await this.db.transaction(async (tx) => {
        let activeOrgId: string | null = null;
        let joinedRole: UserRole = 'owner';

        if (params.inviteToken) {
          const inv = await this.redeemInvitationTx(tx, {
            rawToken: params.inviteToken,
            userEmail: email,
            invalidMessage: 'This organization invitation is invalid or has expired.',
            emailMismatchMessage: () =>
              'Invitation email does not match the registering email address.',
          });

          await tx.insert(users).values({
            id: userId,
            email,
            passwordHash,
            fullName,
            title,
            emailVerified: false,
            emailVerificationTokenHash: sha256Hex(rawVerificationToken),
            emailVerificationExpiresAt: verificationExpiresAt,
            lastActiveOrgId: inv.organizationId,
          });

          joinedRole = inv.role as UserRole;
          activeOrgId = inv.organizationId;

          await tx.insert(organizationMemberships).values({
            id: makeId('mem'),
            organizationId: inv.organizationId,
            userId,
            role: joinedRole,
            status: 'active',
          });

          await this.appendAuditTx(tx, {
            organizationId: inv.organizationId,
            actorUserId: userId,
            actorName: fullName,
            actorRole: joinedRole,
            entityType: 'membership',
            entityId: userId,
            action: 'INVITATION_ACCEPTED',
            detail: `${fullName} (${email}) joined organization as ${joinedRole}.`,
          });
        } else {
          const orgName =
            String(params.organizationName || '').trim().slice(0, 120) ||
            `${fullName.split(' ')[0]}'s Procurement Workspace`;
          const orgId = makeId('org');
          activeOrgId = orgId;

          await tx.insert(users).values({
            id: userId,
            email,
            passwordHash,
            fullName,
            title,
            emailVerified: false,
            emailVerificationTokenHash: sha256Hex(rawVerificationToken),
            emailVerificationExpiresAt: verificationExpiresAt,
            lastActiveOrgId: orgId,
          });

          await tx.insert(organizations).values({
            id: orgId,
            slug: slugifyOrgName(orgName),
            name: orgName,
            countryCode: 'IN',
            defaultCurrency: 'INR',
            taxRegime: 'INDIA_GST',
            defaultTaxCreditable: true,
            uomAliases: { ...DEFAULT_UOM_ALIASES },
            planTier: resolveDefaultNewOrgPlan(),
            createdByUserId: userId,
          });

          await tx.insert(organizationMemberships).values({
            id: makeId('mem'),
            organizationId: orgId,
            userId,
            role: 'owner',
            status: 'active',
          });

          await this.appendAuditTx(tx, {
            organizationId: orgId,
            actorUserId: userId,
            actorName: fullName,
            actorRole: 'owner',
            entityType: 'auth',
            entityId: orgId,
            action: 'ORGANIZATION_CREATED',
            detail: `Created organization "${orgName}" with ${fullName} as owner.`,
          });
        }

        const [userRow] = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
        const orgs = await this.getUserOrganizations(tx, userId);
        const activeOrg = orgs.find((o) => o.id === activeOrgId) || orgs[0] || null;

        const sess = await this.createSessionTx(tx, {
          userId,
          activeOrganizationId: activeOrg?.id ?? null,
          authMethod: 'password',
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });

        return {
          sessionId: sess.sessionId,
          rawSessionToken: sess.rawSessionToken,
          csrfToken: sess.csrfToken,
          rawVerificationToken,
          user: mapUserRow(userRow),
          activeOrganization: activeOrg,
          organizations: orgs,
        };
      });

      return result;
    } catch (err) {
      handleDbError(err, 'registerWithPassword');
    }
  }

  async loginWithPassword(params: {
    email: string;
    password: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<SessionAuthContext & { rawSessionToken: string }> {
    try {
      const email = normalizeEmail(params.email);
      if (!email || !params.password) {
        throw new StoreError(400, 'Email and password are required.');
      }

      const [userRow] = await this.db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (!userRow || !userRow.passwordHash) {
        throw new StoreError(401, 'Invalid email or password.');
      }

      const ok = await verifyPassword(params.password, userRow.passwordHash);
      if (!ok) {
        throw new StoreError(401, 'Invalid email or password.');
      }

      return await this.db.transaction(async (tx) => {
        const orgs = await this.getUserOrganizations(tx, userRow.id);
        const activeOrg =
          orgs.find((o) => o.id === userRow.lastActiveOrgId) || orgs[0] || null;

        if (activeOrg && activeOrg.id !== userRow.lastActiveOrgId) {
          await tx
            .update(users)
            .set({ lastActiveOrgId: activeOrg.id, updatedAt: new Date() })
            .where(eq(users.id, userRow.id));
        }

        const sess = await this.createSessionTx(tx, {
          userId: userRow.id,
          activeOrganizationId: activeOrg?.id ?? null,
          authMethod: 'password',
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });

        return {
          sessionId: sess.sessionId,
          rawSessionToken: sess.rawSessionToken,
          csrfToken: sess.csrfToken,
          user: mapUserRow(userRow),
          activeOrganization: activeOrg,
          organizations: orgs,
        };
      });
    } catch (err) {
      handleDbError(err, 'loginWithPassword');
    }
  }

  async loginWithGoogle(params: {
    firebaseUid: string;
    email: string;
    fullName: string;
    emailVerified: boolean;
    inviteToken?: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<SessionAuthContext & { rawSessionToken: string }> {
    try {
      const email = normalizeEmail(params.email);
      if (!isValidEmail(email) || !params.firebaseUid) {
        throw new StoreError(400, 'Valid Google email and identity UID are required.');
      }
      const displayName = String(params.fullName || '').trim() || email.split('@')[0];

      return await this.db.transaction(async (tx) => {
        let [userRow] = await tx
          .select()
          .from(users)
          .where(eq(users.firebaseUid, params.firebaseUid))
          .for('update')
          .limit(1);

        if (!userRow) {
          [userRow] = await tx
            .select()
            .from(users)
            .where(eq(users.email, email))
            .for('update')
            .limit(1);
        }

        if (!userRow) {
          const userId = makeId('usr');
          let targetOrgId: string | null = null;
          let joinedRole: UserRole = 'owner';

          if (params.inviteToken) {
            const inv = await this.redeemInvitationTx(tx, {
              rawToken: params.inviteToken,
              userEmail: email,
              invalidMessage: 'This invitation is invalid or has expired.',
              emailMismatchMessage: () =>
                'Your Google email does not match the invited email address.',
            });
            targetOrgId = inv.organizationId;
            joinedRole = inv.role as UserRole;

            await tx.insert(users).values({
              id: userId,
              firebaseUid: params.firebaseUid,
              email,
              passwordHash: null,
              fullName: displayName.slice(0, 120),
              title: 'Procurement Member',
              emailVerified: Boolean(params.emailVerified),
              lastActiveOrgId: targetOrgId,
            });

            await tx.insert(organizationMemberships).values({
              id: makeId('mem'),
              organizationId: targetOrgId,
              userId,
              role: joinedRole,
              status: 'active',
            });

            await this.appendAuditTx(tx, {
              organizationId: targetOrgId,
              actorUserId: userId,
              actorName: displayName,
              actorRole: joinedRole,
              entityType: 'membership',
              entityId: userId,
              action: 'INVITATION_ACCEPTED',
              detail: `${displayName} (${email}) joined via Google Sign-In as ${joinedRole}.`,
            });
          } else {
            const orgId = makeId('org');
            const orgName = `${displayName.split(' ')[0]}'s Procurement Workspace`;
            targetOrgId = orgId;

            await tx.insert(users).values({
              id: userId,
              firebaseUid: params.firebaseUid,
              email,
              passwordHash: null,
              fullName: displayName.slice(0, 120),
              title: 'Workspace Owner',
              emailVerified: Boolean(params.emailVerified),
              lastActiveOrgId: orgId,
            });

            await tx.insert(organizations).values({
              id: orgId,
              slug: slugifyOrgName(orgName),
              name: orgName,
              countryCode: 'IN',
              defaultCurrency: 'INR',
              taxRegime: 'INDIA_GST',
              defaultTaxCreditable: true,
              uomAliases: { ...DEFAULT_UOM_ALIASES },
              planTier: resolveDefaultNewOrgPlan(),
              createdByUserId: userId,
            });

            await tx.insert(organizationMemberships).values({
              id: makeId('mem'),
              organizationId: orgId,
              userId,
              role: 'owner',
              status: 'active',
            });

            await this.appendAuditTx(tx, {
              organizationId: orgId,
              actorUserId: userId,
              actorName: displayName,
              actorRole: 'owner',
              entityType: 'auth',
              entityId: orgId,
              action: 'ORGANIZATION_CREATED',
              detail: `Created workspace "${orgName}" via Google Sign-In.`,
            });
          }

          [userRow] = await tx.select().from(users).where(eq(users.id, userId)).limit(1);
        } else {
          if (userRow.firebaseUid && userRow.firebaseUid !== params.firebaseUid) {
            throw new StoreError(
              409,
              'This email address is already linked to a different Google account.'
            );
          }
          if (!userRow.firebaseUid && !params.emailVerified) {
            throw new StoreError(
              403,
              'Google account email must be verified before linking to an existing account.'
            );
          }
          if (!userRow.firebaseUid && !userRow.emailVerified) {
            throw new StoreError(
              409,
              'An unverified account with this email already exists. Verify your email or reset your password before linking Google Sign-In.'
            );
          }

          let invitedOrgId: string | null = null;
          if (params.inviteToken) {
            const inv = await this.redeemInvitationTx(tx, {
              rawToken: params.inviteToken,
              userEmail: email,
              invalidMessage: 'This invitation is invalid or has expired.',
              emailMismatchMessage: () =>
                'Your Google email does not match the invited email address.',
            });

            const [existingMem] = await tx
              .select()
              .from(organizationMemberships)
              .where(
                and(
                  eq(organizationMemberships.organizationId, inv.organizationId),
                  eq(organizationMemberships.userId, userRow.id)
                )
              )
              .limit(1);

            if (!existingMem) {
              await tx.insert(organizationMemberships).values({
                id: makeId('mem'),
                organizationId: inv.organizationId,
                userId: userRow.id,
                role: inv.role as UserRole,
                status: 'active',
              });
            }

            await this.appendAuditTx(tx, {
              organizationId: inv.organizationId,
              actorUserId: userRow.id,
              actorName: userRow.fullName,
              actorRole: (existingMem?.role || inv.role) as UserRole,
              entityType: 'membership',
              entityId: userRow.id,
              action: 'INVITATION_ACCEPTED',
              detail: `${userRow.fullName} (${email}) accepted invitation via Google Sign-In as ${
                existingMem?.role || inv.role
              }.`,
            });

            invitedOrgId = inv.organizationId;
          }

          const patch: Partial<typeof users.$inferInsert> = { updatedAt: new Date() };
          if (!userRow.firebaseUid) patch.firebaseUid = params.firebaseUid;
          if (!userRow.emailVerified && params.emailVerified) patch.emailVerified = true;
          if (invitedOrgId) patch.lastActiveOrgId = invitedOrgId;
          await tx.update(users).set(patch).where(eq(users.id, userRow.id));
          [userRow] = await tx.select().from(users).where(eq(users.id, userRow.id)).limit(1);
        }

        const orgs = await this.getUserOrganizations(tx, userRow.id);
        const activeOrg =
          orgs.find((o) => o.id === userRow.lastActiveOrgId) || orgs[0] || null;

        const sess = await this.createSessionTx(tx, {
          userId: userRow.id,
          activeOrganizationId: activeOrg?.id ?? null,
          authMethod: 'google',
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
        });

        return {
          sessionId: sess.sessionId,
          rawSessionToken: sess.rawSessionToken,
          csrfToken: sess.csrfToken,
          user: mapUserRow(userRow),
          activeOrganization: activeOrg,
          organizations: orgs,
        };
      });
    } catch (err) {
      handleDbError(err, 'loginWithGoogle');
    }
  }

  async getSessionContext(rawSessionToken: string): Promise<SessionAuthContext | null> {
    if (!rawSessionToken) return null;
    try {
      const tokenHash = sha256Hex(rawSessionToken);
      const now = new Date();
      const [row] = await this.db
        .select({
          session: sessions,
          user: users,
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(
          and(
            eq(sessions.tokenHash, tokenHash),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now)
          )
        )
        .limit(1);

      if (!row) return null;

      const orgs = await this.getUserOrganizations(this.db, row.user.id);
      const activeOrg =
        orgs.find((o) => o.id === row.session.activeOrganizationId) ||
        orgs.find((o) => o.id === row.user.lastActiveOrgId) ||
        orgs[0] ||
        null;

      if (now.getTime() - row.session.lastSeenAt.getTime() > 60_000) {
        await this.db
          .update(sessions)
          .set({ lastSeenAt: now })
          .where(eq(sessions.id, row.session.id));
      }

      return {
        sessionId: row.session.id,
        csrfToken: row.session.csrfToken,
        user: mapUserRow(row.user),
        activeOrganization: activeOrg,
        organizations: orgs,
      };
    } catch (err) {
      handleDbError(err, 'getSessionContext');
    }
  }

  async revokeSessionByToken(rawSessionToken: string): Promise<void> {
    if (!rawSessionToken) return;
    try {
      await this.db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(eq(sessions.tokenHash, sha256Hex(rawSessionToken)));
    } catch (err) {
      handleDbError(err, 'revokeSessionByToken');
    }
  }

  async listUserSessions(userId: string, currentSessionId: string): Promise<SessionInfo[]> {
    try {
      const now = new Date();
      const rows = await this.db
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now)
          )
        )
        .orderBy(desc(sessions.lastSeenAt));

      return rows.map((s) => ({
        id: s.id,
        authMethod: s.authMethod,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        expiresAt: s.expiresAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
        isCurrent: s.id === currentSessionId,
      }));
    } catch (err) {
      handleDbError(err, 'listUserSessions');
    }
  }

  async revokeSessionById(userId: string, sessionId: string): Promise<void> {
    try {
      const updated = await this.db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
        .returning({ id: sessions.id });

      if (updated.length === 0) {
        throw new StoreError(404, 'Session not found.');
      }
    } catch (err) {
      handleDbError(err, 'revokeSessionById');
    }
  }

  async verifyEmailByToken(rawToken: string): Promise<AuthUser> {
    try {
      if (!rawToken) throw new StoreError(400, 'Verification token is required.');
      const hash = sha256Hex(rawToken);
      const now = new Date();
      const [updated] = await this.db
        .update(users)
        .set({
          emailVerified: true,
          emailVerificationTokenHash: null,
          emailVerificationExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(users.emailVerificationTokenHash, hash),
            isNotNull(users.emailVerificationExpiresAt),
            gt(users.emailVerificationExpiresAt, now)
          )
        )
        .returning();

      if (!updated) {
        throw new StoreError(400, 'Verification link is invalid or has expired.');
      }

      return mapUserRow(updated);
    } catch (err) {
      handleDbError(err, 'verifyEmailByToken');
    }
  }

  async createEmailVerificationToken(userId: string): Promise<{ email: string; fullName: string; rawToken: string }> {
    try {
      const rawToken = generateSecureToken(32);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      const [updated] = await this.db
        .update(users)
        .set({
          emailVerificationTokenHash: sha256Hex(rawToken),
          emailVerificationExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userId))
        .returning();

      if (!updated) throw new StoreError(404, 'User not found.');
      return { email: updated.email, fullName: updated.fullName, rawToken };
    } catch (err) {
      handleDbError(err, 'createEmailVerificationToken');
    }
  }

  async createPasswordResetToken(rawEmail: string): Promise<{
    email: string;
    fullName: string;
    rawToken: string;
  } | null> {
    try {
      const email = normalizeEmail(rawEmail);
      if (!isValidEmail(email)) return null;
      const [userRow] = await this.db
        .select()
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (!userRow) return null;

      const rawToken = generateSecureToken(32);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await this.db
        .update(users)
        .set({
          passwordResetTokenHash: sha256Hex(rawToken),
          passwordResetExpiresAt: expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userRow.id));

      return { email: userRow.email, fullName: userRow.fullName, rawToken };
    } catch (err) {
      handleDbError(err, 'createPasswordResetToken');
    }
  }

  async resetPasswordByToken(rawToken: string, newPassword: string): Promise<void> {
    try {
      if (!rawToken) throw new StoreError(400, 'Reset token is required.');
      const pwErr = validatePasswordStrength(newPassword);
      if (pwErr) throw new StoreError(400, pwErr);

      const hash = sha256Hex(rawToken);
      const newHash = await hashPassword(newPassword);
      const now = new Date();

      await this.db.transaction(async (tx) => {
        const [updatedUser] = await tx
          .update(users)
          .set({
            passwordHash: newHash,
            passwordResetTokenHash: null,
            passwordResetExpiresAt: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(users.passwordResetTokenHash, hash),
              isNotNull(users.passwordResetExpiresAt),
              gt(users.passwordResetExpiresAt, now)
            )
          )
          .returning({ id: users.id });

        if (!updatedUser) {
          throw new StoreError(400, 'Password reset token is invalid or has expired.');
        }

        // Revoke all existing sessions on password reset
        await tx
          .update(sessions)
          .set({ revokedAt: now })
          .where(and(eq(sessions.userId, updatedUser.id), isNull(sessions.revokedAt)));
      });
    } catch (err) {
      handleDbError(err, 'resetPasswordByToken');
    }
  }

  async createOrganization(params: {
    userId: string;
    userName: string;
    sessionId: string;
    name: string;
    countryCode?: string;
    defaultCurrency?: OrganizationSettings['defaultCurrency'];
    taxRegime?: TaxRegime;
  }): Promise<OrganizationSummary> {
    try {
      const name = String(params.name || '').trim().slice(0, 120);
      if (name.length < 2) {
        throw new StoreError(400, 'Organization name must be at least 2 characters.');
      }
      const currency = VALID_CURRENCIES.has(params.defaultCurrency || '')
        ? params.defaultCurrency!
        : 'INR';
      const taxRegime = VALID_TAX_REGIMES.has(params.taxRegime || '')
        ? params.taxRegime!
        : 'INDIA_GST';
      const countryCode = String(params.countryCode || 'IN').trim().slice(0, 8) || 'IN';

      return await this.db.transaction(async (tx) => {
        const orgId = makeId('org');
        const [org] = await tx
          .insert(organizations)
          .values({
            id: orgId,
            slug: slugifyOrgName(name),
            name,
            countryCode,
            defaultCurrency: currency,
            taxRegime,
            defaultTaxCreditable: true,
            uomAliases: { ...DEFAULT_UOM_ALIASES },
            planTier: resolveDefaultNewOrgPlan(),
            createdByUserId: params.userId,
          })
          .returning();

        await tx.insert(organizationMemberships).values({
          id: makeId('mem'),
          organizationId: orgId,
          userId: params.userId,
          role: 'owner',
          status: 'active',
        });

        await tx
          .update(users)
          .set({ lastActiveOrgId: orgId, updatedAt: new Date() })
          .where(eq(users.id, params.userId));

        await tx
          .update(sessions)
          .set({ activeOrganizationId: orgId })
          .where(and(eq(sessions.id, params.sessionId), eq(sessions.userId, params.userId)));

        await this.appendAuditTx(tx, {
          organizationId: orgId,
          actorUserId: params.userId,
          actorName: params.userName,
          actorRole: 'owner',
          entityType: 'auth',
          entityId: orgId,
          action: 'ORGANIZATION_CREATED',
          detail: `Created organization "${name}" (${currency} · ${taxRegime}).`,
        });

        return mapOrgSummary(org, 'owner');
      });
    } catch (err) {
      handleDbError(err, 'createOrganization');
    }
  }

  async switchActiveOrganization(params: {
    sessionId: string;
    userId: string;
    organizationId: string;
  }): Promise<OrganizationSummary> {
    try {
      const [row] = await this.db
        .select({ org: organizations, membership: organizationMemberships })
        .from(organizationMemberships)
        .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
        .where(
          and(
            eq(organizationMemberships.organizationId, params.organizationId),
            eq(organizationMemberships.userId, params.userId),
            eq(organizationMemberships.status, 'active')
          )
        )
        .limit(1);

      if (!row) {
        throw new StoreError(403, 'You are not an active member of the requested organization.');
      }

      await this.db.transaction(async (tx) => {
        await tx
          .update(sessions)
          .set({ activeOrganizationId: params.organizationId })
          .where(and(eq(sessions.id, params.sessionId), eq(sessions.userId, params.userId)));
        await tx
          .update(users)
          .set({ lastActiveOrgId: params.organizationId, updatedAt: new Date() })
          .where(eq(users.id, params.userId));
      });

      return mapOrgSummary(row.org, row.membership.role as UserRole);
    } catch (err) {
      handleDbError(err, 'switchActiveOrganization');
    }
  }

  async listOrganizationMembers(organizationId: string): Promise<OrganizationMember[]> {
    try {
      const rows = await this.db
        .select({
          membership: organizationMemberships,
          user: users,
        })
        .from(organizationMemberships)
        .innerJoin(users, eq(organizationMemberships.userId, users.id))
        .where(eq(organizationMemberships.organizationId, organizationId))
        .orderBy(asc(organizationMemberships.createdAt));

      return rows.map((r) => ({
        membershipId: r.membership.id,
        userId: r.user.id,
        email: r.user.email,
        fullName: r.user.fullName,
        title: r.user.title,
        role: r.membership.role as UserRole,
        status: r.membership.status as 'active' | 'suspended',
        emailVerified: r.user.emailVerified,
        createdAt: r.membership.createdAt.toISOString(),
      }));
    } catch (err) {
      handleDbError(err, 'listOrganizationMembers');
    }
  }

  async updateMemberRole(params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    targetUserId: string;
    newRole: UserRole;
  }): Promise<OrganizationMember> {
    try {
      if (!VALID_ORG_ROLES.has(params.newRole)) {
        throw new StoreError(400, 'Invalid organization role specified.');
      }

      return await this.db.transaction(async (tx) => {
        const [orgRow] = await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, params.organizationId))
          .for('update')
          .limit(1);

        if (!orgRow) {
          throw new StoreError(404, 'Organization not found.');
        }

        const [target] = await tx
          .select({ membership: organizationMemberships, user: users })
          .from(organizationMemberships)
          .innerJoin(users, eq(organizationMemberships.userId, users.id))
          .where(
            and(
              eq(organizationMemberships.organizationId, params.organizationId),
              eq(organizationMemberships.userId, params.targetUserId)
            )
          )
          .limit(1);

        if (!target) {
          throw new StoreError(404, 'Organization member not found.');
        }

        const currentRole = target.membership.role as UserRole;
        const permCheck = canAssignRole(params.actorRole, currentRole, params.newRole);
        if (!permCheck.allowed) {
          throw new StoreError(403, permCheck.reason || 'Insufficient permission to assign role.');
        }

        if (currentRole === 'owner' && params.newRole !== 'owner') {
          const owners = await tx
            .select({ id: organizationMemberships.id })
            .from(organizationMemberships)
            .where(
              and(
                eq(organizationMemberships.organizationId, params.organizationId),
                eq(organizationMemberships.role, 'owner'),
                eq(organizationMemberships.status, 'active')
              )
            );
          if (owners.length <= 1) {
            throw new StoreError(
              409,
              'Organization must retain at least one active owner. Promote another owner first.'
            );
          }
        }

        const [updated] = await tx
          .update(organizationMemberships)
          .set({ role: params.newRole, updatedAt: new Date() })
          .where(eq(organizationMemberships.id, target.membership.id))
          .returning();

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'membership',
          entityId: target.user.id,
          action: 'MEMBER_ROLE_UPDATED',
          detail: `Updated ${target.user.fullName} (${target.user.email}) role from ${currentRole} to ${params.newRole}.`,
        });

        return {
          membershipId: updated.id,
          userId: target.user.id,
          email: target.user.email,
          fullName: target.user.fullName,
          title: target.user.title,
          role: updated.role as UserRole,
          status: updated.status as 'active' | 'suspended',
          emailVerified: target.user.emailVerified,
          createdAt: updated.createdAt.toISOString(),
        };
      });
    } catch (err) {
      handleDbError(err, 'updateMemberRole');
    }
  }

  async removeMember(params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    targetUserId: string;
  }): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const [orgRow] = await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, params.organizationId))
          .for('update')
          .limit(1);

        if (!orgRow) {
          throw new StoreError(404, 'Organization not found.');
        }

        const [target] = await tx
          .select({ membership: organizationMemberships, user: users })
          .from(organizationMemberships)
          .innerJoin(users, eq(organizationMemberships.userId, users.id))
          .where(
            and(
              eq(organizationMemberships.organizationId, params.organizationId),
              eq(organizationMemberships.userId, params.targetUserId)
            )
          )
          .limit(1);

        if (!target) {
          throw new StoreError(404, 'Organization member not found.');
        }

        const targetRole = target.membership.role as UserRole;
        if (targetRole === 'owner' && params.actorRole !== 'owner') {
          throw new StoreError(403, 'Only an Owner can remove another Owner.');
        }

        if (targetRole === 'owner') {
          const owners = await tx
            .select({ id: organizationMemberships.id })
            .from(organizationMemberships)
            .where(
              and(
                eq(organizationMemberships.organizationId, params.organizationId),
                eq(organizationMemberships.role, 'owner'),
                eq(organizationMemberships.status, 'active')
              )
            );
          if (owners.length <= 1) {
            throw new StoreError(409, 'Cannot remove the last owner of an organization.');
          }
        }

        await tx
          .delete(organizationMemberships)
          .where(eq(organizationMemberships.id, target.membership.id));

        await tx
          .update(sessions)
          .set({ activeOrganizationId: null })
          .where(
            and(
              eq(sessions.userId, params.targetUserId),
              eq(sessions.activeOrganizationId, params.organizationId)
            )
          );

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'membership',
          entityId: params.targetUserId,
          action: 'MEMBER_REMOVED',
          detail: `Removed ${target.user.fullName} (${target.user.email}) from organization.`,
        });
      });
    } catch (err) {
      handleDbError(err, 'removeMember');
    }
  }

  async listInvitations(organizationId: string): Promise<OrganizationInvitation[]> {
    try {
      const rows = await this.db
        .select()
        .from(invitations)
        .where(eq(invitations.organizationId, organizationId))
        .orderBy(desc(invitations.createdAt));

      const now = Date.now();
      return rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        email: r.email,
        role: r.role as UserRole,
        status:
          (r.status === 'pending' || r.status === 'delivery_failed') &&
          r.expiresAt.getTime() <= now
            ? 'expired'
            : (r.status as OrganizationInvitation['status']),
        expiresAt: r.expiresAt.toISOString(),
        createdAt: r.createdAt.toISOString(),
      }));
    } catch (err) {
      handleDbError(err, 'listInvitations');
    }
  }

  async createInvitation(params: {
    organizationId: string;
    email: string;
    role: UserRole;
    invitedByUserId: string;
    actorName: string;
    actorRole: UserRole;
    initialStatus?: 'pending' | 'sending';
  }): Promise<{ invitation: OrganizationInvitation; rawToken: string; organizationName: string }> {
    try {
      const email = normalizeEmail(params.email);
      if (!isValidEmail(email)) {
        throw new StoreError(400, 'Please enter a valid recipient email address.');
      }
      if (!INVITABLE_ROLES.has(params.role)) {
        throw new StoreError(400, 'Invited role must be admin, buyer, approver, or viewer.');
      }

      const initialStatus = params.initialStatus ?? 'pending';
      const rawToken = generateSecureToken(24);
      const tokenHash = sha256Hex(rawToken);
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      return await this.db.transaction(async (tx) => {
        const [org] = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.id, params.organizationId))
          .for('update')
          .limit(1);
        if (!org) throw new StoreError(404, 'Organization not found.');

        // Check if user is already an active member
        const [existingUser] = await tx
          .select()
          .from(users)
          .where(eq(users.email, email))
          .limit(1);
        if (existingUser) {
          const [existingMem] = await tx
            .select()
            .from(organizationMemberships)
            .where(
              and(
                eq(organizationMemberships.organizationId, params.organizationId),
                eq(organizationMemberships.userId, existingUser.id)
              )
            )
            .limit(1);
          if (existingMem) {
            throw new StoreError(409, `${email} is already a member of this organization.`);
          }
        }

        // Prevent concurrent duplicate in-flight dispatches to the same email within 60 seconds
        const inFlightCutoff = new Date(Date.now() - 60_000);
        const [inFlight] = await tx
          .select({ id: invitations.id, createdAt: invitations.createdAt })
          .from(invitations)
          .where(
            and(
              eq(invitations.organizationId, params.organizationId),
              eq(invitations.email, email),
              eq(invitations.status, 'sending')
            )
          )
          .for('update')
          .limit(1);
        if (inFlight && inFlight.createdAt > inFlightCutoff) {
          throw new StoreError(
            409,
            'An invitation email dispatch is already in progress for this recipient. Please wait briefly and try again.'
          );
        }

        // Revoke previous pending, delivery_failed, or stale sending invites for same org + email
        await tx
          .update(invitations)
          .set({ status: 'revoked' })
          .where(
            and(
              eq(invitations.organizationId, params.organizationId),
              eq(invitations.email, email),
              inArray(invitations.status, ['pending', 'delivery_failed', 'sending'])
            )
          );

        const [created] = await tx
          .insert(invitations)
          .values({
            id: makeId('inv'),
            organizationId: params.organizationId,
            email,
            role: params.role,
            tokenHash,
            invitedByUserId: params.invitedByUserId,
            status: initialStatus,
            expiresAt,
          })
          .returning();

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.invitedByUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'membership',
          entityId: created.id,
          action: 'INVITATION_CREATED',
          detail: `Created invitation for ${email} as ${params.role}.`,
        });

        return {
          invitation: {
            id: created.id,
            organizationId: created.organizationId,
            email: created.email,
            role: created.role as UserRole,
            status: initialStatus,
            expiresAt: created.expiresAt.toISOString(),
            createdAt: created.createdAt.toISOString(),
          },
          rawToken,
          organizationName: org.name,
        };
      });
    } catch (err) {
      handleDbError(err, 'createInvitation');
    }
  }

  async markInvitationDelivered(params: {
    organizationId: string;
    invitationId: string;
  }): Promise<OrganizationInvitation> {
    try {
      const [updated] = await this.db
        .update(invitations)
        .set({ status: 'pending' })
        .where(
          and(
            eq(invitations.id, params.invitationId),
            eq(invitations.organizationId, params.organizationId),
            inArray(invitations.status, ['sending', 'pending'])
          )
        )
        .returning();

      if (!updated) {
        throw new StoreError(404, 'Invitation not found.');
      }

      return {
        id: updated.id,
        organizationId: updated.organizationId,
        email: updated.email,
        role: updated.role as UserRole,
        status: updated.status as OrganizationInvitation['status'],
        expiresAt: updated.expiresAt.toISOString(),
        createdAt: updated.createdAt.toISOString(),
      };
    } catch (err) {
      handleDbError(err, 'markInvitationDelivered');
    }
  }

  async markInvitationDeliveryFailed(params: {
    organizationId: string;
    invitationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<OrganizationInvitation> {
    try {
      return await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(invitations)
          .set({ status: 'delivery_failed' })
          .where(
            and(
              eq(invitations.id, params.invitationId),
              eq(invitations.organizationId, params.organizationId),
              inArray(invitations.status, ['sending', 'pending'])
            )
          )
          .returning();

        if (!updated) {
          throw new StoreError(404, 'Invitation not found.');
        }

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'membership',
          entityId: updated.id,
          action: 'INVITATION_EMAIL_FAILED',
          detail: `Email delivery failed for invitation ${updated.id} (${updated.email}); marked delivery_failed for retry.`,
        });

        return {
          id: updated.id,
          organizationId: updated.organizationId,
          email: updated.email,
          role: updated.role as UserRole,
          status: 'delivery_failed',
          expiresAt: updated.expiresAt.toISOString(),
          createdAt: updated.createdAt.toISOString(),
        };
      });
    } catch (err) {
      handleDbError(err, 'markInvitationDeliveryFailed');
    }
  }

  async prepareInvitationForRetry(params: {
    organizationId: string;
    invitationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<{ invitation: OrganizationInvitation; rawToken: string; organizationName: string }> {
    try {
      const rawToken = generateSecureToken(24);
      const tokenHash = sha256Hex(rawToken);
      const now = new Date();
      const newExpiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      return await this.db.transaction(async (tx) => {
        const [org] = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.id, params.organizationId))
          .limit(1);
        if (!org) throw new StoreError(404, 'Organization not found.');

        const [inv] = await tx
          .select()
          .from(invitations)
          .where(
            and(
              eq(invitations.id, params.invitationId),
              eq(invitations.organizationId, params.organizationId)
            )
          )
          .for('update')
          .limit(1);

        if (!inv) {
          throw new StoreError(404, 'Invitation not found.');
        }
        if (inv.status === 'accepted') {
          throw new StoreError(409, 'This invitation has already been accepted.');
        }
        if (inv.status === 'revoked') {
          throw new StoreError(409, 'This invitation has been revoked. Issue a new invitation.');
        }
        if (inv.status === 'sending') {
          throw new StoreError(409, 'Invitation email delivery is already in progress.');
        }
        if (inv.status === 'expired' || inv.expiresAt <= now) {
          if (inv.status !== 'expired') {
            await tx
              .update(invitations)
              .set({ status: 'expired' })
              .where(eq(invitations.id, inv.id));
          }
          throw new StoreError(409, 'This invitation has expired. Issue a new invitation.');
        }
        if (inv.status !== 'delivery_failed' && inv.status !== 'pending') {
          throw new StoreError(409, `Cannot retry invitation in "${inv.status}" state.`);
        }

        const [updated] = await tx
          .update(invitations)
          .set({
            status: 'sending',
            tokenHash,
            expiresAt: newExpiresAt,
          })
          .where(eq(invitations.id, inv.id))
          .returning();

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'membership',
          entityId: updated.id,
          action: 'INVITATION_RETRY_INITIATED',
          detail: `Retrying invitation email dispatch for ${updated.email}.`,
        });

        return {
          invitation: {
            id: updated.id,
            organizationId: updated.organizationId,
            email: updated.email,
            role: updated.role as UserRole,
            status: 'sending',
            expiresAt: updated.expiresAt.toISOString(),
            createdAt: updated.createdAt.toISOString(),
          },
          rawToken,
          organizationName: org.name,
        };
      });
    } catch (err) {
      handleDbError(err, 'prepareInvitationForRetry');
    }
  }

  async revokeInvitation(params: {
    organizationId: string;
    invitationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(invitations)
          .set({ status: 'revoked' })
          .where(
            and(
              eq(invitations.id, params.invitationId),
              eq(invitations.organizationId, params.organizationId),
              inArray(invitations.status, ['pending', 'delivery_failed', 'sending'])
            )
          )
          .returning();

        if (!updated) {
          throw new StoreError(404, 'Pending invitation not found.');
        }

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'membership',
          entityId: updated.id,
          action: 'INVITATION_REVOKED',
          detail: `Revoked pending invitation for ${updated.email}.`,
        });
      });
    } catch (err) {
      handleDbError(err, 'revokeInvitation');
    }
  }

  async acceptInvitation(params: {
    userId: string;
    userEmail: string;
    userName: string;
    sessionId: string;
    rawToken: string;
  }): Promise<OrganizationSummary> {
    try {
      if (!params.rawToken) {
        throw new StoreError(400, 'Invitation token is required.');
      }

      return await this.db.transaction(async (tx) => {
        const inv = await this.redeemInvitationTx(tx, {
          rawToken: params.rawToken,
          userEmail: params.userEmail,
          invalidMessage: 'This invitation is invalid or has expired.',
          emailMismatchMessage: (invEmail) =>
            `This invitation was issued to ${invEmail} and cannot be accepted by ${params.userEmail}.`,
        });

        const [org] = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.id, inv.organizationId))
          .limit(1);
        if (!org) throw new StoreError(404, 'Target organization no longer exists.');

        const [existingMem] = await tx
          .select()
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, inv.organizationId),
              eq(organizationMemberships.userId, params.userId)
            )
          )
          .limit(1);

        const role = (existingMem?.role || inv.role) as UserRole;
        if (!existingMem) {
          await tx.insert(organizationMemberships).values({
            id: makeId('mem'),
            organizationId: inv.organizationId,
            userId: params.userId,
            role,
            status: 'active',
          });
        }

        await tx
          .update(sessions)
          .set({ activeOrganizationId: org.id })
          .where(and(eq(sessions.id, params.sessionId), eq(sessions.userId, params.userId)));

        await tx
          .update(users)
          .set({ lastActiveOrgId: org.id, updatedAt: new Date() })
          .where(eq(users.id, params.userId));

        await this.appendAuditTx(tx, {
          organizationId: org.id,
          actorUserId: params.userId,
          actorName: params.userName,
          actorRole: role,
          entityType: 'membership',
          entityId: params.userId,
          action: 'INVITATION_ACCEPTED',
          detail: `${params.userName} (${params.userEmail}) accepted invitation as ${role}.`,
        });

        return mapOrgSummary(org, role);
      });
    } catch (err) {
      handleDbError(err, 'acceptInvitation');
    }
  }

  async loadTenantWorkspace(
    organizationId: string,
    user: AuthUser,
    activeRole: UserRole
  ): Promise<WorkspaceState> {
    try {
      const [org] = await this.db
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);

      if (!org) {
        throw new StoreError(404, 'Organization workspace not found.');
      }

      const [
        supplierRows,
        itemRows,
        priceHistRows,
        rfqRows,
        rfqItemRows,
        quoteRows,
        quoteLineRows,
        awardRows,
        allocRows,
        auditRows,
      ] = await Promise.all([
        this.db
          .select()
          .from(suppliers)
          .where(eq(suppliers.organizationId, organizationId))
          .orderBy(desc(suppliers.createdAt)),
        this.db
          .select()
          .from(catalogItems)
          .where(eq(catalogItems.organizationId, organizationId)),
        this.db
          .select()
          .from(priceHistory)
          .where(eq(priceHistory.organizationId, organizationId))
          .orderBy(desc(priceHistory.awardedAt)),
        this.db
          .select()
          .from(rfqs)
          .where(eq(rfqs.organizationId, organizationId))
          .orderBy(desc(rfqs.createdAt)),
        this.db
          .select()
          .from(rfqItems)
          .where(eq(rfqItems.organizationId, organizationId))
          .orderBy(asc(rfqItems.lineNo)),
        this.db
          .select()
          .from(quotations)
          .where(eq(quotations.organizationId, organizationId))
          .orderBy(desc(quotations.createdAt)),
        this.db
          .select()
          .from(quotationLines)
          .where(eq(quotationLines.organizationId, organizationId))
          .orderBy(asc(quotationLines.vendorLineNo)),
        this.db
          .select()
          .from(awards)
          .where(eq(awards.organizationId, organizationId))
          .orderBy(desc(awards.createdAt)),
        this.db
          .select()
          .from(awardAllocations)
          .where(eq(awardAllocations.organizationId, organizationId)),
        this.db
          .select()
          .from(auditLogs)
          .where(eq(auditLogs.organizationId, organizationId))
          .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
          .limit(300),
      ]);

      const settings: OrganizationSettings = {
        id: org.id,
        slug: org.slug,
        name: org.name,
        countryCode: org.countryCode,
        defaultCurrency: (VALID_CURRENCIES.has(org.defaultCurrency)
          ? org.defaultCurrency
          : 'INR') as OrganizationSettings['defaultCurrency'],
        taxRegime: (VALID_TAX_REGIMES.has(org.taxRegime)
          ? org.taxRegime
          : 'INDIA_GST') as TaxRegime,
        defaultTaxCreditable: org.defaultTaxCreditable,
        uomAliases:
          org.uomAliases && Object.keys(org.uomAliases).length > 0
            ? org.uomAliases
            : { ...DEFAULT_UOM_ALIASES },
        activeUserName: user.fullName,
        activeUserTitle: user.title,
        activeUserRole: activeRole,
      };

      const histByItem = new Map<string, CatalogItem['priceHistory']>();
      for (const h of priceHistRows) {
        const list = histByItem.get(h.catalogItemId) || [];
        list.push({
          rfqId: h.rfqId,
          rfqNumber: h.rfqNumber,
          supplierId: h.supplierId,
          supplierName: h.supplierName,
          unitLandedPrice: h.unitLandedPrice,
          currency: h.currency,
          awardedAt: h.awardedAt,
        });
        histByItem.set(h.catalogItemId, list);
      }

      const itemsList: CatalogItem[] = itemRows.map((ci) => ({
        id: ci.id,
        skuCode: ci.skuCode,
        name: ci.name,
        normalizedName: ci.normalizedName,
        defaultUom: ci.defaultUom,
        hsnSacCode: ci.hsnSacCode,
        lastAwardedUnitPrice: ci.lastAwardedUnitPrice,
        lastAwardedCurrency: ci.lastAwardedCurrency,
        lastAwardedAt: ci.lastAwardedAt,
        lastSupplierId: ci.lastSupplierId,
        priceHistory: histByItem.get(ci.id) || [],
      }));

      const rfqItemsMap = new Map<string, Rfq['items']>();
      for (const it of rfqItemRows) {
        const arr = rfqItemsMap.get(it.rfqId) || [];
        arr.push({
          id: it.id,
          rfqId: it.rfqId,
          itemId: it.itemId,
          lineNo: it.lineNo,
          skuCode: it.skuCode,
          description: it.description,
          quantity: it.quantity,
          uom: it.uom,
          targetUnitPrice: it.targetUnitPrice,
        });
        rfqItemsMap.set(it.rfqId, arr);
      }

      const rfqList: Rfq[] = rfqRows.map((r) => ({
        id: r.id,
        rfqNumber: r.rfqNumber,
        title: r.title,
        status: r.status as Rfq['status'],
        currency: r.currency as Rfq['currency'],
        incoterms: r.incoterms,
        deliveryLocation: r.deliveryLocation,
        deadlineDate: r.deadlineDate,
        createdBy: r.createdBy,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        invitedSupplierIds: r.invitedSupplierIds || [],
        items: rfqItemsMap.get(r.id) || [],
      }));

      const linesByQuote = new Map<string, QuotationLine[]>();
      for (const l of quoteLineRows) {
        const arr = linesByQuote.get(l.quotationId) || [];
        arr.push({
          id: l.id,
          quotationId: l.quotationId,
          rfqItemId: l.rfqItemId,
          vendorLineNo: l.vendorLineNo,
          rawDescription: l.rawDescription,
          quotedQty: l.quotedQty,
          quotedUom: l.quotedUom,
          uomConversionFactor: l.uomConversionFactor,
          quotedUnitRate: l.quotedUnitRate,
          discountAmount: l.discountAmount,
          taxRatePct: l.taxRatePct,
          taxCreditable: l.taxCreditable,
          allocatedOverhead: l.allocatedOverhead,
          normalizedUnitBase: l.normalizedUnitBase,
          normalizedUnitLanded: l.normalizedUnitLanded,
          normalizedUnitGross: l.normalizedUnitGross,
          lineTotalQuoted: l.lineTotalQuoted,
          expectedLineTotal: l.expectedLineTotal,
          mathValid: l.mathValid,
          mathErrorDetail: l.mathErrorDetail,
          matchStatus: l.matchStatus as QuotationLine['matchStatus'],
          confidenceScore: l.confidenceScore,
          humanEdited: l.humanEdited,
          verifiedField: l.verifiedField,
          sourceTrace: l.sourceTrace,
        });
        linesByQuote.set(l.quotationId, arr);
      }

      const quoteList: Quotation[] = quoteRows.map((q) => ({
        id: q.id,
        rfqId: q.rfqId,
        supplierId: q.supplierId,
        documentId: q.documentId,
        documentName: q.documentName,
        documentKind: q.documentKind as Quotation['documentKind'],
        mimeType: q.mimeType,
        rawEmailText: q.rawEmailText ?? undefined,
        sheetPreview: q.sheetPreview ?? undefined,
        parseStatus: q.parseStatus as Quotation['parseStatus'],
        quoteReference: q.quoteReference,
        quoteDate: q.quoteDate,
        validUntil: q.validUntil,
        currency: q.currency as Quotation['currency'],
        exchangeRateToRfq: q.exchangeRateToRfq,
        leadTimeDays: q.leadTimeDays,
        paymentTerms: q.paymentTerms,
        freightCharges: q.freightCharges,
        packingForwarding: q.packingForwarding,
        otherCharges: q.otherCharges,
        globalDiscount: q.globalDiscount,
        taxIncludedInRates: q.taxIncludedInRates,
        missingFreightWarning: q.missingFreightWarning,
        subtotalBase: q.subtotalBase,
        totalTax: q.totalTax,
        totalLandedCost: q.totalLandedCost,
        totalGrossPayable: q.totalGrossPayable,
        completenessRatio: q.completenessRatio,
        isVerified: q.isVerified,
        verifiedBy: q.verifiedBy,
        verifiedAt: q.verifiedAt,
        headerTraces: q.headerTraces || {},
        lines: linesByQuote.get(q.id) || [],
        createdAt: q.createdAt,
      }));

      const allocByAward = new Map<string, AwardAllocation[]>();
      for (const al of allocRows) {
        const arr = allocByAward.get(al.awardId) || [];
        arr.push({
          rfqItemId: al.rfqItemId,
          quotationId: al.quotationId,
          quotationLineId: al.quotationLineId,
          supplierId: al.supplierId,
          awardedQty: al.awardedQty,
          awardedUnitLanded: al.awardedUnitLanded,
        });
        allocByAward.set(al.awardId, arr);
      }

      const awardList: AwardDecision[] = awardRows.map((a) => ({
        id: a.id,
        rfqId: a.rfqId,
        isSplitAward: a.isSplitAward,
        recommendedBy: a.recommendedBy,
        approvedBy: a.approvedBy,
        approvalStatus: a.approvalStatus as AwardDecision['approvalStatus'],
        nonL1Justification: a.nonL1Justification,
        approverNotes: a.approverNotes,
        totalAwardedLanded: a.totalAwardedLanded,
        allocations: allocByAward.get(a.id) || [],
        decidedAt: a.decidedAt,
        createdAt: a.createdAt,
      }));

      const suppliersList: Supplier[] = supplierRows.map((s) => ({
        id: s.id,
        name: s.name,
        taxId: s.taxId,
        city: s.city,
        contactName: s.contactName,
        email: s.email,
        phoneWhatsapp: s.phoneWhatsapp,
        defaultPaymentTerms: s.defaultPaymentTerms,
        categories: s.categories || [],
        isActive: s.isActive,
        archivedAt: s.archivedAt,
        createdAt: s.createdAt,
      }));

      const auditList: AuditLogEntry[] = auditRows.map((a) => ({
        id: a.id,
        actorName: a.actorName,
        actorRole: a.actorRole as UserRole,
        entityType: a.entityType as AuditLogEntry['entityType'],
        entityId: a.entityId,
        action: a.action,
        detail: a.detail,
        createdAt: a.createdAt,
      }));

      return {
        settings,
        suppliers: suppliersList,
        items: itemsList,
        rfqs: rfqList,
        quotations: quoteList,
        awards: awardList,
        auditLogs: auditList,
      };
    } catch (err) {
      handleDbError(err, 'loadTenantWorkspace');
    }
  }

  async updateOrganizationSettings(params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    patch: {
      name?: unknown;
      defaultCurrency?: unknown;
      taxRegime?: unknown;
      defaultTaxCreditable?: unknown;
    };
  }): Promise<OrganizationSettings> {
    try {
      const updates: Partial<typeof organizations.$inferInsert> = {
        updatedAt: new Date(),
      };

      if (params.patch.name !== undefined) {
        if (typeof params.patch.name !== 'string' || !params.patch.name.trim()) {
          throw new StoreError(400, 'Organization name cannot be empty.');
        }
        updates.name = params.patch.name.trim().slice(0, 120);
      }
      if (params.patch.defaultCurrency !== undefined) {
        if (!VALID_CURRENCIES.has(String(params.patch.defaultCurrency))) {
          throw new StoreError(400, 'Unsupported currency.');
        }
        updates.defaultCurrency = String(params.patch.defaultCurrency);
      }
      if (params.patch.taxRegime !== undefined) {
        if (!VALID_TAX_REGIMES.has(String(params.patch.taxRegime))) {
          throw new StoreError(400, 'Unsupported tax regime.');
        }
        updates.taxRegime = String(params.patch.taxRegime);
      }
      if (typeof params.patch.defaultTaxCreditable === 'boolean') {
        updates.defaultTaxCreditable = params.patch.defaultTaxCreditable;
      }

      return await this.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(organizations)
          .set(updates)
          .where(eq(organizations.id, params.organizationId))
          .returning();

        if (!updated) throw new StoreError(404, 'Organization not found.');

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'settings',
          entityId: updated.id,
          action: 'SETTINGS_UPDATED',
          detail: `Updated workspace settings (${updated.name} · ${updated.defaultCurrency} · ${updated.taxRegime}).`,
        });

        return {
          id: updated.id,
          slug: updated.slug,
          name: updated.name,
          countryCode: updated.countryCode,
          defaultCurrency: updated.defaultCurrency as OrganizationSettings['defaultCurrency'],
          taxRegime: updated.taxRegime as TaxRegime,
          defaultTaxCreditable: updated.defaultTaxCreditable,
          uomAliases:
            updated.uomAliases && Object.keys(updated.uomAliases).length > 0
              ? updated.uomAliases
              : { ...DEFAULT_UOM_ALIASES },
          activeUserName: params.actorName,
          activeUserTitle: '',
          activeUserRole: params.actorRole,
        };
      });
    } catch (err) {
      handleDbError(err, 'updateOrganizationSettings');
    }
  }

  private nextSequentialRfqNumber(existingRfqs: Array<{ rfqNumber: string }>): string {
    const year = new Date().getFullYear();
    let maxSeq = 42;
    for (const r of existingRfqs) {
      const m = r.rfqNumber.match(/^RFQ-\d{4}-(\d+)$/);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxSeq) {
          maxSeq = n;
        }
      }
    }
    return `RFQ-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
  }

  async createRfq(params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    input: {
      title?: unknown;
      currency?: unknown;
      incoterms?: unknown;
      deliveryLocation?: unknown;
      deadlineDate?: unknown;
      items?: unknown;
      invitedSupplierIds?: unknown;
    };
  }): Promise<Rfq> {
    try {
      const { title, currency, incoterms, deliveryLocation, deadlineDate, items, invitedSupplierIds } =
        params.input;

      if (typeof title !== 'string' || !title.trim() || !Array.isArray(items) || items.length === 0) {
        throw new StoreError(400, 'RFQ title and at least one line item are required.');
      }

      for (const it of items) {
        if (!it || typeof it.description !== 'string' || !it.description.trim()) {
          throw new StoreError(400, 'Every RFQ item needs a description.');
        }
        const q = Number(it.quantity);
        if (!Number.isFinite(q) || q <= 0) {
          throw new StoreError(400, `Item "${it.description}" must have quantity > 0.`);
        }
        if (it.targetUnitPrice !== null && it.targetUnitPrice !== undefined && it.targetUnitPrice !== '') {
          const tp = Number(it.targetUnitPrice);
          if (!Number.isFinite(tp) || tp < 0) {
            throw new StoreError(400, 'Target unit price cannot be negative.');
          }
        }
      }

      return await this.db.transaction(async (tx) => {
        const [org] = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.id, params.organizationId))
          .for('update')
          .limit(1);
        if (!org) throw new StoreError(404, 'Organization not found.');

        const orgSuppliers = await tx
          .select({ id: suppliers.id })
          .from(suppliers)
          .where(
            and(
              eq(suppliers.organizationId, params.organizationId),
              eq(suppliers.isActive, true)
            )
          );
        const validSupplierSet = new Set(orgSuppliers.map((s) => s.id));
        const safeSuppliers = Array.isArray(invitedSupplierIds)
          ? invitedSupplierIds.filter(
              (id): id is string => typeof id === 'string' && validSupplierSet.has(id)
            )
          : [];

        const existingRfqs = await tx
          .select({ rfqNumber: rfqs.rfqNumber })
          .from(rfqs)
          .where(eq(rfqs.organizationId, params.organizationId));

        const orgItems = await tx
          .select()
          .from(catalogItems)
          .where(eq(catalogItems.organizationId, params.organizationId));

        const safeCurrency = VALID_CURRENCIES.has(String(currency))
          ? (String(currency) as Rfq['currency'])
          : (org.defaultCurrency as Rfq['currency']);

        const rfqId = makeId('rfq');
        const rfqNumber = this.nextSequentialRfqNumber(existingRfqs);
        const nowIso = new Date().toISOString();

        const newRfq: Rfq = {
          id: rfqId,
          rfqNumber,
          title: title.trim().slice(0, 200),
          status: 'collecting',
          currency: safeCurrency,
          incoterms:
            typeof incoterms === 'string' && incoterms.trim()
              ? incoterms.trim()
              : 'FOR Destination',
          deliveryLocation:
            typeof deliveryLocation === 'string' && deliveryLocation.trim()
              ? deliveryLocation.trim()
              : 'Main Manufacturing Plant',
          deadlineDate:
            typeof deadlineDate === 'string' && deadlineDate.trim()
              ? deadlineDate.trim()
              : new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
          createdBy: params.actorName,
          createdAt: nowIso,
          updatedAt: nowIso,
          invitedSupplierIds: safeSuppliers,
          items: items.map((it, idx) => {
            const sku = typeof it.skuCode === 'string' ? it.skuCode.trim() : '';
            const desc = String(it.description).trim();
            const matchedCatalog = orgItems.find(
              (cat) =>
                (sku && cat.skuCode.toLowerCase() === sku.toLowerCase()) ||
                cat.normalizedName === desc.toLowerCase()
            );
            return {
              id: `${rfqId}-item-${idx + 1}`,
              rfqId,
              itemId: matchedCatalog?.id ?? null,
              lineNo: idx + 1,
              skuCode: sku,
              description: desc,
              quantity: Number(it.quantity),
              uom: typeof it.uom === 'string' && it.uom.trim() ? it.uom.trim() : 'pcs',
              targetUnitPrice:
                it.targetUnitPrice !== null &&
                it.targetUnitPrice !== undefined &&
                it.targetUnitPrice !== ''
                  ? Number(it.targetUnitPrice)
                  : matchedCatalog?.lastAwardedUnitPrice ?? null,
            };
          }),
        };

        await tx.insert(rfqs).values({
          id: newRfq.id,
          organizationId: params.organizationId,
          rfqNumber: newRfq.rfqNumber,
          title: newRfq.title,
          status: newRfq.status,
          currency: newRfq.currency,
          incoterms: newRfq.incoterms,
          deliveryLocation: newRfq.deliveryLocation,
          deadlineDate: newRfq.deadlineDate,
          createdBy: newRfq.createdBy,
          createdByUserId: params.actorUserId,
          invitedSupplierIds: newRfq.invitedSupplierIds,
          createdAt: newRfq.createdAt,
          updatedAt: newRfq.updatedAt,
        });

        await tx.insert(rfqItems).values(
          newRfq.items.map((it) => ({
            id: it.id,
            organizationId: params.organizationId,
            rfqId: newRfq.id,
            itemId: it.itemId,
            lineNo: it.lineNo,
            skuCode: it.skuCode,
            description: it.description,
            quantity: it.quantity,
            uom: it.uom,
            targetUnitPrice: it.targetUnitPrice,
          }))
        );

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'rfq',
          entityId: newRfq.id,
          action: 'RFQ_CREATED',
          detail: `Created ${newRfq.rfqNumber} (${newRfq.title}) with ${newRfq.items.length} line items.`,
        });

        return newRfq;
      });
    } catch (err) {
      handleDbError(err, 'createRfq');
    }
  }

  async loadSampleRfq(params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<{ rfq: Rfq; quotes: Quotation[] }> {
    try {
      const suffix = `${params.organizationId.slice(-5)}-${String(Date.now()).slice(-4)}`;
      const sample = createSampleRfqAndQuotes(suffix);

      return await this.db.transaction(async (tx) => {
        const orgSuppliers = await tx
          .select()
          .from(suppliers)
          .where(eq(suppliers.organizationId, params.organizationId));

        const defaultTemplates: Array<{
          key: string;
          name: string;
          taxId: string;
          city: string;
          contactName: string;
          email: string;
          phoneWhatsapp: string;
          defaultPaymentTerms: string;
          categories: string[];
        }> = [
          {
            key: 'sup-ganesh',
            name: 'Shree Ganesh Precision Works',
            taxId: '27AABCS4821M1Z5',
            city: 'Pune, MH',
            contactName: 'Suresh Kulkarni',
            email: 'quotes@shreeganeshprecision.in',
            phoneWhatsapp: '+91 98220 44120',
            defaultPaymentTerms: 'Net 30 Days',
            categories: ['CNC Machining', 'Manifolds', 'Hydraulic Fittings'],
          },
          {
            key: 'sup-bharat',
            name: 'Bharat Industrial Fasteners Pvt. Ltd.',
            taxId: '24AAACB7732R1Z9',
            city: 'Rajkot, GJ',
            contactName: 'Kiran Patel',
            email: 'sales@bharatfasteners.co.in',
            phoneWhatsapp: '+91 98980 71204',
            defaultPaymentTerms: '50% Advance',
            categories: ['Fasteners', 'SS Hardware', 'Seals'],
          },
          {
            key: 'sup-apex',
            name: 'Apex Alloys & Hardware',
            taxId: '27AADCA9104K1Z2',
            city: 'Mumbai, MH',
            contactName: 'Vikram Mehta',
            email: 'vikram@apexalloys.in',
            phoneWhatsapp: '+91 98201 33981',
            defaultPaymentTerms: 'Net 45 Days',
            categories: ['SS304/316', 'Instrumentation', 'Fasteners'],
          },
        ];

        const supplierIdMap = new Map<string, string>();
        for (const tpl of defaultTemplates) {
          const existing = orgSuppliers.find(
            (s) =>
              s.id === tpl.key ||
              s.name.toLowerCase() === tpl.name.toLowerCase() ||
              (s.taxId && s.taxId === tpl.taxId)
          );
          if (existing) {
            supplierIdMap.set(tpl.key, existing.id);
          } else {
            const newSupId = makeId('sup');
            await tx.insert(suppliers).values({
              id: newSupId,
              organizationId: params.organizationId,
              name: tpl.name,
              taxId: tpl.taxId,
              city: tpl.city,
              contactName: tpl.contactName,
              email: tpl.email,
              phoneWhatsapp: tpl.phoneWhatsapp,
              defaultPaymentTerms: tpl.defaultPaymentTerms,
              categories: tpl.categories,
              createdAt: new Date().toISOString(),
            });
            supplierIdMap.set(tpl.key, newSupId);
          }
        }

        const existingItems = await tx
          .select()
          .from(catalogItems)
          .where(eq(catalogItems.organizationId, params.organizationId));
        const validItemIds = new Set(existingItems.map((i) => i.id));

        const rfq: Rfq = {
          ...sample.rfq,
          createdBy: params.actorName,
          invitedSupplierIds: sample.rfq.invitedSupplierIds.map(
            (id) => supplierIdMap.get(id) || id
          ),
          items: sample.rfq.items.map((it) => ({
            ...it,
            itemId: it.itemId && validItemIds.has(it.itemId) ? it.itemId : null,
          })),
        };

        const quotes: Quotation[] = sample.quotes.map((q) => ({
          ...q,
          supplierId: supplierIdMap.get(q.supplierId) || q.supplierId,
        }));

        await tx.insert(rfqs).values({
          id: rfq.id,
          organizationId: params.organizationId,
          rfqNumber: rfq.rfqNumber,
          title: rfq.title,
          status: rfq.status,
          currency: rfq.currency,
          incoterms: rfq.incoterms,
          deliveryLocation: rfq.deliveryLocation,
          deadlineDate: rfq.deadlineDate,
          createdBy: rfq.createdBy,
          createdByUserId: params.actorUserId,
          invitedSupplierIds: rfq.invitedSupplierIds,
          createdAt: rfq.createdAt,
          updatedAt: rfq.updatedAt,
        });

        await tx.insert(rfqItems).values(
          rfq.items.map((it) => ({
            id: it.id,
            organizationId: params.organizationId,
            rfqId: rfq.id,
            itemId: it.itemId,
            lineNo: it.lineNo,
            skuCode: it.skuCode,
            description: it.description,
            quantity: it.quantity,
            uom: it.uom,
            targetUnitPrice: it.targetUnitPrice,
          }))
        );

        for (const q of quotes) {
          await tx.insert(quotations).values({
            id: q.id,
            organizationId: params.organizationId,
            rfqId: rfq.id,
            supplierId: q.supplierId,
            documentId: null,
            documentName: q.documentName,
            documentKind: q.documentKind,
            mimeType: q.mimeType,
            rawEmailText: q.rawEmailText ?? null,
            sheetPreview: q.sheetPreview ?? null,
            parseStatus: q.parseStatus,
            quoteReference: q.quoteReference,
            quoteDate: q.quoteDate,
            validUntil: q.validUntil,
            currency: q.currency,
            exchangeRateToRfq: q.exchangeRateToRfq,
            leadTimeDays: q.leadTimeDays,
            paymentTerms: q.paymentTerms,
            freightCharges: q.freightCharges,
            packingForwarding: q.packingForwarding,
            otherCharges: q.otherCharges,
            globalDiscount: q.globalDiscount,
            taxIncludedInRates: q.taxIncludedInRates,
            missingFreightWarning: q.missingFreightWarning,
            subtotalBase: q.subtotalBase,
            totalTax: q.totalTax,
            totalLandedCost: q.totalLandedCost,
            totalGrossPayable: q.totalGrossPayable,
            completenessRatio: q.completenessRatio,
            isVerified: q.isVerified,
            verifiedBy: q.verifiedBy,
            verifiedAt: q.verifiedAt,
            headerTraces: q.headerTraces,
            createdAt: q.createdAt,
          });

          if (q.lines.length > 0) {
            await tx.insert(quotationLines).values(
              q.lines.map((l) => ({
                id: l.id,
                organizationId: params.organizationId,
                quotationId: q.id,
                rfqItemId: l.rfqItemId,
                vendorLineNo: l.vendorLineNo,
                rawDescription: l.rawDescription,
                quotedQty: l.quotedQty,
                quotedUom: l.quotedUom,
                uomConversionFactor: l.uomConversionFactor,
                quotedUnitRate: l.quotedUnitRate,
                discountAmount: l.discountAmount,
                taxRatePct: l.taxRatePct,
                taxCreditable: l.taxCreditable,
                allocatedOverhead: l.allocatedOverhead,
                normalizedUnitBase: l.normalizedUnitBase,
                normalizedUnitLanded: l.normalizedUnitLanded,
                normalizedUnitGross: l.normalizedUnitGross,
                lineTotalQuoted: l.lineTotalQuoted,
                expectedLineTotal: l.expectedLineTotal,
                mathValid: l.mathValid,
                mathErrorDetail: l.mathErrorDetail,
                matchStatus: l.matchStatus,
                confidenceScore: l.confidenceScore,
                humanEdited: l.humanEdited,
                verifiedField: l.verifiedField,
                sourceTrace: l.sourceTrace,
              }))
            );
          }
        }

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'rfq',
          entityId: rfq.id,
          action: 'SAMPLE_RFQ_LOADED',
          detail: `Loaded sample RFQ ${rfq.rfqNumber} with 3 multi-format supplier quotes.`,
        });

        return { rfq, quotes };
      });
    } catch (err) {
      handleDbError(err, 'loadSampleRfq');
    }
  }

  async createSupplier(params: {
    organizationId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    input: {
      name?: unknown;
      taxId?: unknown;
      city?: unknown;
      contactName?: unknown;
      email?: unknown;
      phoneWhatsapp?: unknown;
      defaultPaymentTerms?: unknown;
      categories?: unknown;
    };
  }): Promise<Supplier> {
    try {
      const { name, taxId, city, contactName, email, phoneWhatsapp, defaultPaymentTerms, categories } =
        params.input;
      if (typeof name !== 'string' || !name.trim()) {
        throw new StoreError(400, 'Supplier name is required.');
      }
      const trimmedName = name.trim();
      const trimmedTaxId = typeof taxId === 'string' ? taxId.trim() : '';

      return await this.db.transaction(async (tx) => {
        const existing = await tx
          .select()
          .from(suppliers)
          .where(eq(suppliers.organizationId, params.organizationId));

        const duplicate = existing.find(
          (s) =>
            s.name.toLowerCase() === trimmedName.toLowerCase() ||
            (trimmedTaxId && s.taxId && s.taxId.toLowerCase() === trimmedTaxId.toLowerCase())
        );
        if (duplicate) {
          if (!duplicate.isActive) {
            throw new StoreError(
              409,
              `Duplicate supplier detected: "${duplicate.name}" matches this name or Tax ID/GSTIN and is currently archived. Reactivate that supplier from the Archived filter instead.`
            );
          }
          throw new StoreError(
            409,
            `Duplicate supplier detected: "${duplicate.name}" matches this name or Tax ID/GSTIN.`
          );
        }

        const supplier: Supplier = {
          id: makeId('sup'),
          name: trimmedName,
          taxId: trimmedTaxId,
          city: typeof city === 'string' ? city.trim() : '',
          contactName: typeof contactName === 'string' ? contactName.trim() : '',
          email: typeof email === 'string' ? email.trim() : '',
          phoneWhatsapp: typeof phoneWhatsapp === 'string' ? phoneWhatsapp.trim() : '',
          defaultPaymentTerms:
            typeof defaultPaymentTerms === 'string' && defaultPaymentTerms.trim()
              ? defaultPaymentTerms.trim()
              : 'Net 30 Days',
          categories: Array.isArray(categories)
            ? categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            : [],
          isActive: true,
          archivedAt: null,
          createdAt: new Date().toISOString(),
        };

        await tx.insert(suppliers).values({
          id: supplier.id,
          organizationId: params.organizationId,
          name: supplier.name,
          taxId: supplier.taxId,
          city: supplier.city,
          contactName: supplier.contactName,
          email: supplier.email,
          phoneWhatsapp: supplier.phoneWhatsapp,
          defaultPaymentTerms: supplier.defaultPaymentTerms,
          categories: supplier.categories,
          isActive: true,
          archivedAt: null,
          createdAt: supplier.createdAt,
        });

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'supplier',
          entityId: supplier.id,
          action: 'SUPPLIER_CREATED',
          detail: `Added supplier ${supplier.name} (${supplier.taxId || 'No Tax ID'}).`,
        });

        return supplier;
      });
    } catch (err) {
      handleDbError(err, 'createSupplier');
    }
  }

  async updateSupplier(params: {
    organizationId: string;
    supplierId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    patch: {
      name?: unknown;
      taxId?: unknown;
      city?: unknown;
      contactName?: unknown;
      email?: unknown;
      phoneWhatsapp?: unknown;
      defaultPaymentTerms?: unknown;
      categories?: unknown;
      isActive?: unknown;
    };
  }): Promise<Supplier> {
    try {
      const { patch } = params;
      if (patch.name !== undefined && (typeof patch.name !== 'string' || !patch.name.trim())) {
        throw new StoreError(400, 'Supplier name cannot be empty.');
      }
      if (patch.isActive !== undefined && typeof patch.isActive !== 'boolean') {
        throw new StoreError(400, 'isActive must be a boolean.');
      }

      return await this.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(suppliers)
          .where(
            and(
              eq(suppliers.id, params.supplierId),
              eq(suppliers.organizationId, params.organizationId)
            )
          )
          .for('update')
          .limit(1);

        if (!existing) {
          throw new StoreError(404, 'Supplier not found.');
        }

        const nextName =
          patch.name !== undefined ? String(patch.name).trim() : existing.name;
        const nextTaxId =
          patch.taxId !== undefined ? String(patch.taxId || '').trim() : existing.taxId;

        const others = await tx
          .select()
          .from(suppliers)
          .where(
            and(
              eq(suppliers.organizationId, params.organizationId),
              ne(suppliers.id, existing.id)
            )
          );

        const duplicate = others.find(
          (s) =>
            s.name.toLowerCase() === nextName.toLowerCase() ||
            (nextTaxId && s.taxId && s.taxId.toLowerCase() === nextTaxId.toLowerCase())
        );
        if (duplicate) {
          throw new StoreError(
            409,
            `Duplicate supplier detected: "${duplicate.name}" already uses this name or Tax ID/GSTIN.`
          );
        }

        const nextIsActive: boolean =
          typeof patch.isActive === 'boolean' ? patch.isActive : Boolean(existing.isActive);
        const nextArchivedAt =
          nextIsActive === false
            ? existing.archivedAt || new Date().toISOString()
            : null;

        const nextValues = {
          name: nextName,
          taxId: nextTaxId,
          city:
            patch.city !== undefined ? String(patch.city || '').trim() : existing.city,
          contactName:
            patch.contactName !== undefined
              ? String(patch.contactName || '').trim()
              : existing.contactName,
          email:
            patch.email !== undefined ? String(patch.email || '').trim() : existing.email,
          phoneWhatsapp:
            patch.phoneWhatsapp !== undefined
              ? String(patch.phoneWhatsapp || '').trim()
              : existing.phoneWhatsapp,
          defaultPaymentTerms:
            patch.defaultPaymentTerms !== undefined &&
            typeof patch.defaultPaymentTerms === 'string' &&
            patch.defaultPaymentTerms.trim()
              ? patch.defaultPaymentTerms.trim()
              : existing.defaultPaymentTerms,
          categories:
            patch.categories !== undefined
              ? Array.isArray(patch.categories)
                ? patch.categories.filter(
                    (c): c is string => typeof c === 'string' && c.trim().length > 0
                  )
                : existing.categories || []
              : existing.categories || [],
          isActive: nextIsActive,
          archivedAt: nextArchivedAt,
        };

        const [updated] = await tx
          .update(suppliers)
          .set(nextValues)
          .where(
            and(
              eq(suppliers.id, existing.id),
              eq(suppliers.organizationId, params.organizationId)
            )
          )
          .returning();

        const action =
          existing.isActive && !nextIsActive
            ? 'SUPPLIER_ARCHIVED'
            : !existing.isActive && nextIsActive
            ? 'SUPPLIER_REACTIVATED'
            : 'SUPPLIER_UPDATED';

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'supplier',
          entityId: updated.id,
          action,
          detail:
            action === 'SUPPLIER_ARCHIVED'
              ? `Archived supplier ${updated.name}.`
              : action === 'SUPPLIER_REACTIVATED'
              ? `Reactivated supplier ${updated.name}.`
              : `Updated supplier ${updated.name} (${updated.taxId || 'No Tax ID'}).`,
        });

        return {
          id: updated.id,
          name: updated.name,
          taxId: updated.taxId,
          city: updated.city,
          contactName: updated.contactName,
          email: updated.email,
          phoneWhatsapp: updated.phoneWhatsapp,
          defaultPaymentTerms: updated.defaultPaymentTerms,
          categories: updated.categories || [],
          isActive: updated.isActive,
          archivedAt: updated.archivedAt,
          createdAt: updated.createdAt,
        };
      });
    } catch (err) {
      handleDbError(err, 'updateSupplier');
    }
  }

  async deleteSupplier(params: {
    organizationId: string;
    supplierId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(suppliers)
          .where(
            and(
              eq(suppliers.id, params.supplierId),
              eq(suppliers.organizationId, params.organizationId)
            )
          )
          .for('update')
          .limit(1);

        if (!existing) {
          throw new StoreError(404, 'Supplier not found.');
        }

        const [referencedQuote] = await tx
          .select({ id: quotations.id })
          .from(quotations)
          .where(
            and(
              eq(quotations.organizationId, params.organizationId),
              eq(quotations.supplierId, existing.id)
            )
          )
          .limit(1);

        const [referencedAlloc] = await tx
          .select({ id: awardAllocations.id })
          .from(awardAllocations)
          .where(
            and(
              eq(awardAllocations.organizationId, params.organizationId),
              eq(awardAllocations.supplierId, existing.id)
            )
          )
          .limit(1);

        const [referencedPrice] = await tx
          .select({ id: priceHistory.id })
          .from(priceHistory)
          .where(
            and(
              eq(priceHistory.organizationId, params.organizationId),
              eq(priceHistory.supplierId, existing.id)
            )
          )
          .limit(1);

        const orgRfqs = await tx
          .select({
            id: rfqs.id,
            rfqNumber: rfqs.rfqNumber,
            invitedSupplierIds: rfqs.invitedSupplierIds,
          })
          .from(rfqs)
          .where(eq(rfqs.organizationId, params.organizationId))
          .for('update');
        const referencingRfqs = orgRfqs.filter(
          (r) => Array.isArray(r.invitedSupplierIds) && r.invitedSupplierIds.includes(existing.id)
        );

        if (referencedQuote || referencedAlloc || referencedPrice || referencingRfqs.length > 0) {
          const rfqPreview = referencingRfqs
            .slice(0, 3)
            .map((r) => r.rfqNumber)
            .join(', ');
          throw new StoreError(
            409,
            `Cannot permanently delete supplier "${existing.name}" because it is referenced by ${
              referencingRfqs.length > 0
                ? `active RFQ invitation(s) (${rfqPreview}), `
                : ''
            }quotations, award allocations, or price history. Archive the supplier instead.`
          );
        }

        await tx
          .delete(suppliers)
          .where(
            and(
              eq(suppliers.id, existing.id),
              eq(suppliers.organizationId, params.organizationId)
            )
          );

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'supplier',
          entityId: existing.id,
          action: 'SUPPLIER_DELETED',
          detail: `Deleted unreferenced supplier ${existing.name}.`,
        });
      });
    } catch (err) {
      handleDbError(err, 'deleteSupplier');
    }
  }

  async createCatalogItem(params: {
    organizationId: string;
    actorUserId?: string | null;
    actorName?: string;
    actorRole?: UserRole;
    input: { skuCode?: unknown; name?: unknown; defaultUom?: unknown; hsnSacCode?: unknown };
  }): Promise<CatalogItem> {
    try {
      const { skuCode, name, defaultUom, hsnSacCode } = params.input;
      if (typeof name !== 'string' || !name.trim()) {
        throw new StoreError(400, 'Item name is required.');
      }

      const trimmedSku = typeof skuCode === 'string' ? skuCode.trim() : '';
      const trimmedName = name.trim();
      const normalized = trimmedName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
      if (!normalized) {
        throw new StoreError(400, 'Item name must include alphanumeric characters.');
      }

      return await this.db.transaction(async (tx) => {
        const existingItems = await tx
          .select()
          .from(catalogItems)
          .where(eq(catalogItems.organizationId, params.organizationId));

        const duplicate = existingItems.find(
          (ci) =>
            ci.normalizedName === normalized ||
            (trimmedSku && ci.skuCode && ci.skuCode.toLowerCase() === trimmedSku.toLowerCase())
        );
        if (duplicate) {
          throw new StoreError(
            409,
            `Duplicate catalog item detected: "${duplicate.name}" matches this SKU or item name.`
          );
        }

        const item: CatalogItem = {
          id: makeId('item'),
          skuCode: trimmedSku,
          name: trimmedName,
          normalizedName: normalized,
          defaultUom:
            typeof defaultUom === 'string' && defaultUom.trim() ? defaultUom.trim() : 'pcs',
          hsnSacCode: typeof hsnSacCode === 'string' ? hsnSacCode.trim() : '',
          lastAwardedUnitPrice: null,
          lastAwardedCurrency: null,
          lastAwardedAt: null,
          lastSupplierId: null,
          priceHistory: [],
        };

        await tx.insert(catalogItems).values({
          id: item.id,
          organizationId: params.organizationId,
          skuCode: item.skuCode,
          name: item.name,
          normalizedName: item.normalizedName,
          defaultUom: item.defaultUom,
          hsnSacCode: item.hsnSacCode,
          lastAwardedUnitPrice: null,
          lastAwardedCurrency: null,
          lastAwardedAt: null,
          lastSupplierId: null,
        });

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId ?? null,
          actorName: params.actorName || 'Workspace Member',
          actorRole: params.actorRole || 'buyer',
          entityType: 'catalog_item',
          entityId: item.id,
          action: 'CATALOG_ITEM_CREATED',
          detail: `Created catalog item ${item.name}${item.skuCode ? ` (${item.skuCode})` : ''}.`,
        });

        return item;
      });
    } catch (err) {
      handleDbError(err, 'createCatalogItem');
    }
  }

  async updateCatalogItem(params: {
    organizationId: string;
    itemId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    patch: { skuCode?: unknown; name?: unknown; defaultUom?: unknown; hsnSacCode?: unknown };
  }): Promise<CatalogItem> {
    try {
      const { patch } = params;
      if (patch.name !== undefined && (typeof patch.name !== 'string' || !patch.name.trim())) {
        throw new StoreError(400, 'Item name cannot be empty.');
      }

      return await this.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(catalogItems)
          .where(
            and(
              eq(catalogItems.id, params.itemId),
              eq(catalogItems.organizationId, params.organizationId)
            )
          )
          .for('update')
          .limit(1);

        if (!existing) {
          throw new StoreError(404, 'Catalog item not found.');
        }

        const nextName = patch.name !== undefined ? String(patch.name).trim() : existing.name;
        const nextNormalized = nextName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim();
        if (!nextNormalized) {
          throw new StoreError(400, 'Item name must include alphanumeric characters.');
        }
        const nextSku =
          patch.skuCode !== undefined ? String(patch.skuCode || '').trim() : existing.skuCode;
        const nextUom =
          patch.defaultUom !== undefined &&
          typeof patch.defaultUom === 'string' &&
          patch.defaultUom.trim()
            ? patch.defaultUom.trim()
            : existing.defaultUom;
        const nextHsn =
          patch.hsnSacCode !== undefined
            ? String(patch.hsnSacCode || '').trim()
            : existing.hsnSacCode;

        const others = await tx
          .select()
          .from(catalogItems)
          .where(
            and(
              eq(catalogItems.organizationId, params.organizationId),
              ne(catalogItems.id, existing.id)
            )
          );

        const duplicate = others.find(
          (ci) =>
            ci.normalizedName === nextNormalized ||
            (nextSku && ci.skuCode && ci.skuCode.toLowerCase() === nextSku.toLowerCase())
        );
        if (duplicate) {
          throw new StoreError(
            409,
            `Duplicate catalog item detected: "${duplicate.name}" already uses this SKU or name.`
          );
        }

        const [updated] = await tx
          .update(catalogItems)
          .set({
            skuCode: nextSku,
            name: nextName,
            normalizedName: nextNormalized,
            defaultUom: nextUom,
            hsnSacCode: nextHsn,
          })
          .where(
            and(
              eq(catalogItems.id, existing.id),
              eq(catalogItems.organizationId, params.organizationId)
            )
          )
          .returning();

        const histRows = await tx
          .select()
          .from(priceHistory)
          .where(
            and(
              eq(priceHistory.organizationId, params.organizationId),
              eq(priceHistory.catalogItemId, updated.id)
            )
          )
          .orderBy(desc(priceHistory.awardedAt));

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'catalog_item',
          entityId: updated.id,
          action: 'CATALOG_ITEM_UPDATED',
          detail: `Updated catalog item ${updated.name}${updated.skuCode ? ` (${updated.skuCode})` : ''}.`,
        });

        return {
          id: updated.id,
          skuCode: updated.skuCode,
          name: updated.name,
          normalizedName: updated.normalizedName,
          defaultUom: updated.defaultUom,
          hsnSacCode: updated.hsnSacCode,
          lastAwardedUnitPrice: updated.lastAwardedUnitPrice,
          lastAwardedCurrency: updated.lastAwardedCurrency,
          lastAwardedAt: updated.lastAwardedAt,
          lastSupplierId: updated.lastSupplierId,
          priceHistory: histRows.map((h) => ({
            rfqId: h.rfqId,
            rfqNumber: h.rfqNumber,
            supplierId: h.supplierId,
            supplierName: h.supplierName,
            unitLandedPrice: h.unitLandedPrice,
            currency: h.currency,
            awardedAt: h.awardedAt,
          })),
        };
      });
    } catch (err) {
      handleDbError(err, 'updateCatalogItem');
    }
  }

  async deleteCatalogItem(params: {
    organizationId: string;
    itemId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(catalogItems)
          .where(
            and(
              eq(catalogItems.id, params.itemId),
              eq(catalogItems.organizationId, params.organizationId)
            )
          )
          .for('update')
          .limit(1);

        if (!existing) {
          throw new StoreError(404, 'Catalog item not found.');
        }

        const [referencedRfqItem] = await tx
          .select({ id: rfqItems.id })
          .from(rfqItems)
          .where(
            and(
              eq(rfqItems.organizationId, params.organizationId),
              eq(rfqItems.itemId, existing.id)
            )
          )
          .limit(1);

        const [referencedPriceHistory] = await tx
          .select({ id: priceHistory.id })
          .from(priceHistory)
          .where(
            and(
              eq(priceHistory.organizationId, params.organizationId),
              eq(priceHistory.catalogItemId, existing.id)
            )
          )
          .limit(1);

        if (referencedRfqItem || referencedPriceHistory) {
          throw new StoreError(
            409,
            `Cannot delete catalog item "${existing.name}" because it is referenced by RFQ line items or price history records.`
          );
        }

        await tx
          .delete(catalogItems)
          .where(
            and(
              eq(catalogItems.id, existing.id),
              eq(catalogItems.organizationId, params.organizationId)
            )
          );

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'catalog_item',
          entityId: existing.id,
          action: 'CATALOG_ITEM_DELETED',
          detail: `Deleted catalog item ${existing.name}${existing.skuCode ? ` (${existing.skuCode})` : ''}.`,
        });
      });
    } catch (err) {
      handleDbError(err, 'deleteCatalogItem');
    }
  }

  async getRfqById(organizationId: string, rfqId: string): Promise<Rfq> {
    try {
      const [rfqRow] = await this.db
        .select()
        .from(rfqs)
        .where(and(eq(rfqs.id, rfqId), eq(rfqs.organizationId, organizationId)))
        .limit(1);
      if (!rfqRow) throw new StoreError(404, 'RFQ not found.');

      const itemRows = await this.db
        .select()
        .from(rfqItems)
        .where(and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, organizationId)))
        .orderBy(asc(rfqItems.lineNo));

      return {
        id: rfqRow.id,
        rfqNumber: rfqRow.rfqNumber,
        title: rfqRow.title,
        status: rfqRow.status as Rfq['status'],
        currency: rfqRow.currency as Rfq['currency'],
        incoterms: rfqRow.incoterms,
        deliveryLocation: rfqRow.deliveryLocation,
        deadlineDate: rfqRow.deadlineDate,
        createdBy: rfqRow.createdBy,
        createdAt: rfqRow.createdAt,
        updatedAt: rfqRow.updatedAt,
        invitedSupplierIds: rfqRow.invitedSupplierIds || [],
        items: itemRows.map((it) => ({
          id: it.id,
          rfqId: it.rfqId,
          itemId: it.itemId,
          lineNo: it.lineNo,
          skuCode: it.skuCode,
          description: it.description,
          quantity: it.quantity,
          uom: it.uom,
          targetUnitPrice: it.targetUnitPrice,
        })),
      };
    } catch (err) {
      handleDbError(err, 'getRfqById');
    }
  }

  async updateRfq(params: {
    organizationId: string;
    rfqId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
    patch: {
      title?: unknown;
      currency?: unknown;
      incoterms?: unknown;
      deliveryLocation?: unknown;
      deadlineDate?: unknown;
      status?: unknown;
      invitedSupplierIds?: unknown;
      items?: unknown;
    };
  }): Promise<Rfq> {
    try {
      const { patch } = params;
      if (patch.title !== undefined && (typeof patch.title !== 'string' || !patch.title.trim())) {
        throw new StoreError(400, 'RFQ title cannot be empty.');
      }
      if (patch.currency !== undefined && !VALID_CURRENCIES.has(String(patch.currency))) {
        throw new StoreError(400, 'Unsupported RFQ currency.');
      }
      if (patch.status !== undefined) {
        const s = String(patch.status);
        if (WORKFLOW_MANAGED_RFQ_STATUSES.has(s)) {
          throw new StoreError(
            400,
            `Status "${s}" is managed by the award approval workflow and cannot be set manually.`
          );
        }
        if (!VALID_MANUAL_RFQ_STATUSES.has(s)) {
          throw new StoreError(400, 'Unsupported RFQ status.');
        }
      }
      if (patch.items !== undefined) {
        if (!Array.isArray(patch.items) || patch.items.length === 0) {
          throw new StoreError(400, 'RFQ must include at least one BOM line item.');
        }
        for (const it of patch.items) {
          if (!it || typeof it.description !== 'string' || !it.description.trim()) {
            throw new StoreError(400, 'Every RFQ item needs a description.');
          }
          const q = Number(it.quantity);
          if (!Number.isFinite(q) || q <= 0) {
            throw new StoreError(400, `Item "${it.description}" must have quantity > 0.`);
          }
          if (
            it.targetUnitPrice !== null &&
            it.targetUnitPrice !== undefined &&
            it.targetUnitPrice !== ''
          ) {
            const tp = Number(it.targetUnitPrice);
            if (!Number.isFinite(tp) || tp < 0) {
              throw new StoreError(400, 'Target unit price cannot be negative.');
            }
          }
        }
      }

      return await this.db.transaction(async (tx) => {
        const [rfqRow] = await tx
          .select()
          .from(rfqs)
          .where(and(eq(rfqs.id, params.rfqId), eq(rfqs.organizationId, params.organizationId)))
          .for('update')
          .limit(1);

        if (!rfqRow) {
          throw new StoreError(404, 'RFQ not found.');
        }

        const existingQuotes = await tx
          .select({ id: quotations.id })
          .from(quotations)
          .where(and(eq(quotations.rfqId, rfqRow.id), eq(quotations.organizationId, params.organizationId)));

        const existingAwards = await tx
          .select({ id: awards.id, approvalStatus: awards.approvalStatus })
          .from(awards)
          .where(and(eq(awards.rfqId, rfqRow.id), eq(awards.organizationId, params.organizationId)));

        const hasPendingAward = existingAwards.some((a) => a.approvalStatus === 'pending');
        const hasApprovedAward = existingAwards.some((a) => a.approvalStatus === 'approved');

        if (hasPendingAward) {
          throw new StoreError(
            409,
            'Cannot edit an RFQ while an award recommendation is pending approval. Withdraw the pending award first.'
          );
        }

        const hasNonStatusEdits =
          patch.title !== undefined ||
          patch.currency !== undefined ||
          patch.incoterms !== undefined ||
          patch.deliveryLocation !== undefined ||
          patch.deadlineDate !== undefined ||
          patch.invitedSupplierIds !== undefined ||
          patch.items !== undefined;

        if (hasApprovedAward) {
          const isClosingOnly =
            !hasNonStatusEdits &&
            patch.status === 'closed' &&
            (rfqRow.status === 'awarded' || rfqRow.status === 'closed');
          if (!isClosingOnly) {
            throw new StoreError(
              409,
              'Cannot modify an RFQ with an approved award decision. Only closing an awarded RFQ is permitted.'
            );
          }
        }

        if (existingQuotes.length > 0) {
          if (patch.currency !== undefined && String(patch.currency) !== rfqRow.currency) {
            throw new StoreError(
              409,
              'Cannot change RFQ currency after supplier quotations have been uploaded.'
            );
          }
          if (patch.items !== undefined) {
            throw new StoreError(
              409,
              'Cannot modify RFQ Bill of Materials after supplier quotations have been uploaded. Delete the quotations first or create a new RFQ.'
            );
          }
        }

        let nextInvitedIds = rfqRow.invitedSupplierIds || [];
        if (patch.invitedSupplierIds !== undefined) {
          const orgSuppliers = await tx
            .select({ id: suppliers.id, isActive: suppliers.isActive })
            .from(suppliers)
            .where(eq(suppliers.organizationId, params.organizationId));
          const existingInvitedSet = new Set(rfqRow.invitedSupplierIds || []);
          const allowedSet = new Set(
            orgSuppliers
              .filter((s) => s.isActive || existingInvitedSet.has(s.id))
              .map((s) => s.id)
          );
          nextInvitedIds = Array.isArray(patch.invitedSupplierIds)
            ? patch.invitedSupplierIds.filter(
                (id): id is string => typeof id === 'string' && allowedSet.has(id)
              )
            : [];
        }

        const nowIso = new Date().toISOString();
        const nextTitle =
          patch.title !== undefined ? String(patch.title).trim().slice(0, 200) : rfqRow.title;
        const nextCurrency =
          patch.currency !== undefined ? String(patch.currency) : rfqRow.currency;
        const nextIncoterms =
          patch.incoterms !== undefined && typeof patch.incoterms === 'string' && patch.incoterms.trim()
            ? patch.incoterms.trim()
            : rfqRow.incoterms;
        const nextDeliveryLocation =
          patch.deliveryLocation !== undefined &&
          typeof patch.deliveryLocation === 'string' &&
          patch.deliveryLocation.trim()
            ? patch.deliveryLocation.trim()
            : rfqRow.deliveryLocation;
        const nextDeadlineDate =
          patch.deadlineDate !== undefined &&
          typeof patch.deadlineDate === 'string' &&
          patch.deadlineDate.trim()
            ? patch.deadlineDate.trim()
            : rfqRow.deadlineDate;
        const nextStatus =
          patch.status !== undefined ? String(patch.status) : rfqRow.status;

        await tx
          .update(rfqs)
          .set({
            title: nextTitle,
            currency: nextCurrency,
            incoterms: nextIncoterms,
            deliveryLocation: nextDeliveryLocation,
            deadlineDate: nextDeadlineDate,
            status: nextStatus,
            invitedSupplierIds: nextInvitedIds,
            updatedAt: nowIso,
          })
          .where(and(eq(rfqs.id, rfqRow.id), eq(rfqs.organizationId, params.organizationId)));

        if (patch.items !== undefined && Array.isArray(patch.items)) {
          const orgItems = await tx
            .select()
            .from(catalogItems)
            .where(eq(catalogItems.organizationId, params.organizationId));

          await tx
            .delete(rfqItems)
            .where(
              and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, params.organizationId))
            );

          const itemToken = generateSecureToken(3);
          const nextItems = patch.items.map((it, idx) => {
            const sku = typeof it.skuCode === 'string' ? it.skuCode.trim() : '';
            const desc = String(it.description).trim();
            const matchedCatalog = orgItems.find(
              (cat) =>
                (sku && cat.skuCode.toLowerCase() === sku.toLowerCase()) ||
                cat.normalizedName === desc.toLowerCase()
            );
            return {
              id: `${rfqRow.id}-item-${idx + 1}-${itemToken}`,
              organizationId: params.organizationId,
              rfqId: rfqRow.id,
              itemId: matchedCatalog?.id ?? null,
              lineNo: idx + 1,
              skuCode: sku,
              description: desc,
              quantity: Number(it.quantity),
              uom: typeof it.uom === 'string' && it.uom.trim() ? it.uom.trim() : 'pcs',
              targetUnitPrice:
                it.targetUnitPrice !== null &&
                it.targetUnitPrice !== undefined &&
                it.targetUnitPrice !== ''
                  ? Number(it.targetUnitPrice)
                  : matchedCatalog?.lastAwardedUnitPrice ?? null,
            };
          });

          await tx.insert(rfqItems).values(nextItems);
        }

        const finalItems = await tx
          .select()
          .from(rfqItems)
          .where(and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, params.organizationId)))
          .orderBy(asc(rfqItems.lineNo));

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'rfq',
          entityId: rfqRow.id,
          action: 'RFQ_UPDATED',
          detail: `Updated ${rfqRow.rfqNumber} (${nextTitle}, status: ${nextStatus}).`,
        });

        return {
          id: rfqRow.id,
          rfqNumber: rfqRow.rfqNumber,
          title: nextTitle,
          status: nextStatus as Rfq['status'],
          currency: nextCurrency as Rfq['currency'],
          incoterms: nextIncoterms,
          deliveryLocation: nextDeliveryLocation,
          deadlineDate: nextDeadlineDate,
          createdBy: rfqRow.createdBy,
          createdAt: rfqRow.createdAt,
          updatedAt: nowIso,
          invitedSupplierIds: nextInvitedIds,
          items: finalItems.map((it) => ({
            id: it.id,
            rfqId: it.rfqId,
            itemId: it.itemId,
            lineNo: it.lineNo,
            skuCode: it.skuCode,
            description: it.description,
            quantity: it.quantity,
            uom: it.uom,
            targetUnitPrice: it.targetUnitPrice,
          })),
        };
      });
    } catch (err) {
      handleDbError(err, 'updateRfq');
    }
  }

  async deleteRfq(params: {
    organizationId: string;
    rfqId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<void> {
    try {
      await this.db.transaction(async (tx) => {
        const [rfqRow] = await tx
          .select()
          .from(rfqs)
          .where(and(eq(rfqs.id, params.rfqId), eq(rfqs.organizationId, params.organizationId)))
          .for('update')
          .limit(1);

        if (!rfqRow) {
          throw new StoreError(404, 'RFQ not found.');
        }

        const existingQuotes = await tx
          .select({ id: quotations.id })
          .from(quotations)
          .where(
            and(eq(quotations.rfqId, rfqRow.id), eq(quotations.organizationId, params.organizationId))
          );

        const existingAwards = await tx
          .select({ id: awards.id })
          .from(awards)
          .where(and(eq(awards.rfqId, rfqRow.id), eq(awards.organizationId, params.organizationId)));

        if (existingAwards.length > 0) {
          throw new StoreError(
            409,
            `Cannot delete RFQ ${rfqRow.rfqNumber} because it has ${existingAwards.length} award decision record(s) in the audit trail.`
          );
        }

        if (existingQuotes.length > 0) {
          throw new StoreError(
            409,
            `Cannot delete RFQ ${rfqRow.rfqNumber} because ${existingQuotes.length} supplier quotation(s) are attached. Delete the quotations first.`
          );
        }

        await tx
          .delete(rfqs)
          .where(and(eq(rfqs.id, rfqRow.id), eq(rfqs.organizationId, params.organizationId)));

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'rfq',
          entityId: rfqRow.id,
          action: 'RFQ_DELETED',
          detail: `Deleted RFQ ${rfqRow.rfqNumber} (${rfqRow.title}).`,
        });
      });
    } catch (err) {
      handleDbError(err, 'deleteRfq');
    }
  }

  async getExtractionContext(params: {
    organizationId: string;
    rfqId: string;
    supplierId: string;
  }): Promise<{ rfq: Rfq; settings: OrganizationSettings; supplierName: string }> {
    try {
      const [org] = await this.db
        .select()
        .from(organizations)
        .where(eq(organizations.id, params.organizationId))
        .limit(1);
      if (!org) throw new StoreError(404, 'Organization not found.');

      const [rfqRow] = await this.db
        .select()
        .from(rfqs)
        .where(and(eq(rfqs.id, params.rfqId), eq(rfqs.organizationId, params.organizationId)))
        .limit(1);
      if (!rfqRow) throw new StoreError(404, 'RFQ not found.');

      const [supRow] = await this.db
        .select()
        .from(suppliers)
        .where(
          and(
            eq(suppliers.id, params.supplierId),
            eq(suppliers.organizationId, params.organizationId)
          )
        )
        .limit(1);
      if (!supRow) throw new StoreError(400, 'Valid supplierId is required.');
      if (!supRow.isActive) {
        throw new StoreError(
          409,
          `Supplier "${supRow.name}" is archived. Reactivate this supplier before extracting new quotations.`
        );
      }

      const itemRows = await this.db
        .select()
        .from(rfqItems)
        .where(
          and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, params.organizationId))
        )
        .orderBy(asc(rfqItems.lineNo));

      const rfq: Rfq = {
        id: rfqRow.id,
        rfqNumber: rfqRow.rfqNumber,
        title: rfqRow.title,
        status: rfqRow.status as Rfq['status'],
        currency: rfqRow.currency as Rfq['currency'],
        incoterms: rfqRow.incoterms,
        deliveryLocation: rfqRow.deliveryLocation,
        deadlineDate: rfqRow.deadlineDate,
        createdBy: rfqRow.createdBy,
        createdAt: rfqRow.createdAt,
        updatedAt: rfqRow.updatedAt,
        invitedSupplierIds: rfqRow.invitedSupplierIds || [],
        items: itemRows.map((it) => ({
          id: it.id,
          rfqId: it.rfqId,
          itemId: it.itemId,
          lineNo: it.lineNo,
          skuCode: it.skuCode,
          description: it.description,
          quantity: it.quantity,
          uom: it.uom,
          targetUnitPrice: it.targetUnitPrice,
        })),
      };

      const settings: OrganizationSettings = {
        id: org.id,
        slug: org.slug,
        name: org.name,
        countryCode: org.countryCode,
        defaultCurrency: org.defaultCurrency as OrganizationSettings['defaultCurrency'],
        taxRegime: org.taxRegime as TaxRegime,
        defaultTaxCreditable: org.defaultTaxCreditable,
        uomAliases:
          org.uomAliases && Object.keys(org.uomAliases).length > 0
            ? org.uomAliases
            : { ...DEFAULT_UOM_ALIASES },
        activeUserName: '',
        activeUserTitle: '',
        activeUserRole: 'buyer',
      };

      return { rfq, settings, supplierName: supRow.name };
    } catch (err) {
      handleDbError(err, 'getExtractionContext');
    }
  }

  private async loadQuotationByIdTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0],
    organizationId: string,
    quoteId: string
  ): Promise<Quotation | null> {
    const [qRow] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, quoteId), eq(quotations.organizationId, organizationId)))
      .limit(1);
    if (!qRow) return null;

    const qLines = await tx
      .select()
      .from(quotationLines)
      .where(
        and(
          eq(quotationLines.quotationId, qRow.id),
          eq(quotationLines.organizationId, organizationId)
        )
      )
      .orderBy(asc(quotationLines.vendorLineNo));

    return {
      id: qRow.id,
      rfqId: qRow.rfqId,
      supplierId: qRow.supplierId,
      documentId: qRow.documentId,
      documentName: qRow.documentName,
      documentKind: qRow.documentKind as Quotation['documentKind'],
      mimeType: qRow.mimeType,
      rawEmailText: qRow.rawEmailText ?? undefined,
      sheetPreview: qRow.sheetPreview ?? undefined,
      parseStatus: qRow.parseStatus as Quotation['parseStatus'],
      quoteReference: qRow.quoteReference,
      quoteDate: qRow.quoteDate,
      validUntil: qRow.validUntil,
      currency: qRow.currency as Quotation['currency'],
      exchangeRateToRfq: qRow.exchangeRateToRfq,
      leadTimeDays: qRow.leadTimeDays,
      paymentTerms: qRow.paymentTerms,
      freightCharges: qRow.freightCharges,
      packingForwarding: qRow.packingForwarding,
      otherCharges: qRow.otherCharges,
      globalDiscount: qRow.globalDiscount,
      taxIncludedInRates: qRow.taxIncludedInRates,
      missingFreightWarning: qRow.missingFreightWarning,
      subtotalBase: qRow.subtotalBase,
      totalTax: qRow.totalTax,
      totalLandedCost: qRow.totalLandedCost,
      totalGrossPayable: qRow.totalGrossPayable,
      completenessRatio: qRow.completenessRatio,
      isVerified: qRow.isVerified,
      verifiedBy: qRow.verifiedBy,
      verifiedAt: qRow.verifiedAt,
      headerTraces: qRow.headerTraces || {},
      createdAt: qRow.createdAt,
      lines: qLines.map((l) => ({
        id: l.id,
        quotationId: l.quotationId,
        rfqItemId: l.rfqItemId,
        vendorLineNo: l.vendorLineNo,
        rawDescription: l.rawDescription,
        quotedQty: l.quotedQty,
        quotedUom: l.quotedUom,
        uomConversionFactor: l.uomConversionFactor,
        quotedUnitRate: l.quotedUnitRate,
        discountAmount: l.discountAmount,
        taxRatePct: l.taxRatePct,
        taxCreditable: l.taxCreditable,
        allocatedOverhead: l.allocatedOverhead,
        normalizedUnitBase: l.normalizedUnitBase,
        normalizedUnitLanded: l.normalizedUnitLanded,
        normalizedUnitGross: l.normalizedUnitGross,
        lineTotalQuoted: l.lineTotalQuoted,
        expectedLineTotal: l.expectedLineTotal,
        mathValid: l.mathValid,
        mathErrorDetail: l.mathErrorDetail,
        matchStatus: l.matchStatus as QuotationLine['matchStatus'],
        confidenceScore: l.confidenceScore,
        humanEdited: l.humanEdited,
        verifiedField: l.verifiedField,
        sourceTrace: l.sourceTrace,
      })),
    };
  }

  private async upsertMonthlyUsageDeltaTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0],
    params: {
      organizationId: string;
      periodMonth: string;
      committedExtractionsDelta: number;
      tokenUsage?: AiTokenUsageTelemetry | null;
      now: Date;
    }
  ): Promise<void> {
    const promptDelta =
      params.tokenUsage?.usageAvailable ? (params.tokenUsage.promptTokenCount ?? 0) : 0;
    const candidatesDelta =
      params.tokenUsage?.usageAvailable ? (params.tokenUsage.candidatesTokenCount ?? 0) : 0;
    const totalDelta =
      params.tokenUsage?.usageAvailable ? (params.tokenUsage.totalTokenCount ?? 0) : 0;
    const unavailableDelta =
      params.tokenUsage && !params.tokenUsage.usageAvailable ? 1 : 0;

    const [existing] = await tx
      .select()
      .from(organizationMonthlyUsage)
      .where(
        and(
          eq(organizationMonthlyUsage.organizationId, params.organizationId),
          eq(organizationMonthlyUsage.periodMonth, params.periodMonth)
        )
      )
      .limit(1);

    if (!existing) {
      await tx.insert(organizationMonthlyUsage).values({
        id: makeId('usage'),
        organizationId: params.organizationId,
        periodMonth: params.periodMonth,
        committedExtractions: Math.max(0, params.committedExtractionsDelta),
        totalPromptTokens: promptDelta,
        totalCandidatesTokens: candidatesDelta,
        totalTokens: totalDelta,
        unavailableEventsCount: unavailableDelta,
        updatedAt: params.now,
      });
    } else {
      await tx
        .update(organizationMonthlyUsage)
        .set({
          committedExtractions: existing.committedExtractions + params.committedExtractionsDelta,
          totalPromptTokens: existing.totalPromptTokens + promptDelta,
          totalCandidatesTokens: existing.totalCandidatesTokens + candidatesDelta,
          totalTokens: existing.totalTokens + totalDelta,
          unavailableEventsCount: existing.unavailableEventsCount + unavailableDelta,
          updatedAt: params.now,
        })
        .where(eq(organizationMonthlyUsage.id, existing.id));
    }
  }

  async reserveExtractionAndStorageQuota(params: {
    organizationId: string;
    rfqId: string;
    supplierId: string;
    reservedBytes: number;
    idempotencyKey?: string | null;
    now?: Date;
    ttlMs?: number;
  }): Promise<
    | { kind: 'reserved'; reservationId: string; periodMonth: string }
    | { kind: 'idempotent_hit'; quotation: Quotation }
  > {
    try {
      const now = params.now ?? new Date();
      const ttlMs = params.ttlMs ?? DEFAULT_RESERVATION_TTL_MS;
      const incomingBytes = Math.max(0, Math.floor(params.reservedBytes || 0));
      const { periodMonth, resetAtIso } = getUtcPeriodBounds(now);

      return await this.db.transaction(async (tx) => {
        // Lock organization row first (acyclic lock hierarchy: organizations -> rfqs -> quotations -> awards)
        const [org] = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.id, params.organizationId))
          .for('update')
          .limit(1);
        if (!org) throw new StoreError(404, 'Organization not found.');

        // Expire stale in-flight reservations before counting active slots/bytes
        await tx
          .update(aiExtractionReservations)
          .set({ status: 'released', finalizedAt: now })
          .where(
            and(
              eq(aiExtractionReservations.organizationId, params.organizationId),
              eq(aiExtractionReservations.status, 'reserved'),
              lte(aiExtractionReservations.expiresAt, now)
            )
          );

        if (params.idempotencyKey) {
          const [existingRes] = await tx
            .select()
            .from(aiExtractionReservations)
            .where(
              and(
                eq(aiExtractionReservations.organizationId, params.organizationId),
                eq(aiExtractionReservations.idempotencyKey, params.idempotencyKey),
                inArray(aiExtractionReservations.status, ['reserved', 'committed'])
              )
            )
            .limit(1);

          if (existingRes) {
            if (
              existingRes.rfqId !== params.rfqId ||
              existingRes.supplierId !== params.supplierId
            ) {
              throw new StoreError(
                409,
                'Idempotency-Key was already used for a different RFQ or supplier.'
              );
            }
            if (existingRes.status === 'reserved') {
              throw new StoreError(
                409,
                'An extraction request with this Idempotency-Key is already in progress.'
              );
            }
            if (existingRes.status === 'committed') {
              if (!existingRes.quotationId) {
                throw new StoreError(
                  409,
                  'Committed Idempotency-Key does not reference an available quotation. Retry with a new Idempotency-Key.'
                );
              }
              const existingQuote = await this.loadQuotationByIdTx(
                tx,
                params.organizationId,
                existingRes.quotationId
              );
              if (
                !existingQuote ||
                existingQuote.rfqId !== params.rfqId ||
                existingQuote.supplierId !== params.supplierId
              ) {
                throw new StoreError(
                  409,
                  'The quotation created by this Idempotency-Key was deleted or no longer matches this RFQ and supplier. Retry with a new Idempotency-Key.'
                );
              }
              return { kind: 'idempotent_hit', quotation: existingQuote };
            }
          }
        }

        const policy = resolveEffectiveOrganizationPolicy(org);

        const [monthlyRow] = await tx
          .select()
          .from(organizationMonthlyUsage)
          .where(
            and(
              eq(organizationMonthlyUsage.organizationId, params.organizationId),
              eq(organizationMonthlyUsage.periodMonth, periodMonth)
            )
          )
          .limit(1);

        const activeReservations = await tx
          .select({
            periodMonth: aiExtractionReservations.periodMonth,
            reservedBytes: aiExtractionReservations.reservedBytes,
          })
          .from(aiExtractionReservations)
          .where(
            and(
              eq(aiExtractionReservations.organizationId, params.organizationId),
              eq(aiExtractionReservations.status, 'reserved'),
              gt(aiExtractionReservations.expiresAt, now)
            )
          );

        const committedCount = monthlyRow?.committedExtractions ?? 0;
        let activeReservedCount = 0;
        let activeReservedBytes = 0;
        for (const r of activeReservations) {
          if (r.periodMonth === periodMonth) {
            activeReservedCount += 1;
          }
          activeReservedBytes += Number(r.reservedBytes || 0);
        }

        const [storageAgg] = await tx
          .select({
            totalBytes: sql<string>`COALESCE(SUM(${storedDocuments.byteSize}), 0)`,
          })
          .from(storedDocuments)
          .where(eq(storedDocuments.organizationId, params.organizationId));
        const storedBytes = Number(storageAgg?.totalBytes ?? 0);

        const extractionEval = evaluateExtractionQuota({
          monthlyLimit: policy.monthlyExtractionLimit,
          committedCount,
          activeReservedCount,
        });
        if (!extractionEval.allowed && policy.monthlyExtractionLimit !== null) {
          throw new QuotaExceededError(
            `Monthly AI extraction limit (${policy.monthlyExtractionLimit} documents for ${periodMonth} UTC) reached on ${policy.label} plan. Resets on ${resetAtIso}.`,
            {
              code: 'MONTHLY_EXTRACTION_QUOTA_EXCEEDED',
              organizationId: params.organizationId,
              planTier: policy.tier,
              isUnvalidatedHypothesis: policy.isUnvalidatedHypothesis,
              periodMonth,
              resetAt: resetAtIso,
              limit: policy.monthlyExtractionLimit,
              used: committedCount,
              reserved: activeReservedCount,
              remaining: extractionEval.remaining ?? 0,
            }
          );
        }

        const storageEval = evaluateStorageQuota({
          storageLimitBytes: policy.storageLimitBytes,
          storedBytes,
          activeReservedBytes,
          incomingBytes,
        });
        if (!storageEval.allowed && policy.storageLimitBytes !== null) {
          throw new QuotaExceededError(
            `Organization storage limit (${formatBytesCompact(policy.storageLimitBytes)}) exceeded. Delete older quotations or contact support before uploading more documents.`,
            {
              code: 'STORAGE_QUOTA_EXCEEDED',
              organizationId: params.organizationId,
              planTier: policy.tier,
              isUnvalidatedHypothesis: policy.isUnvalidatedHypothesis,
              periodMonth,
              resetAt: resetAtIso,
              limit: policy.storageLimitBytes,
              used: storedBytes,
              reserved: activeReservedBytes,
              remaining: storageEval.remainingBytes ?? 0,
              requestedBytes: incomingBytes,
            }
          );
        }

        const monthlyTokenBudget = resolveMonthlyTokenBudget(process.env);
        const tokenEval = evaluateTokenBudget({
          monthlyTokenBudget,
          usedTokens: monthlyRow?.totalTokens ?? 0,
        });
        if (!tokenEval.allowed && monthlyTokenBudget !== null) {
          throw new QuotaExceededError(
            `Monthly AI token budget (${monthlyTokenBudget.toLocaleString('en-US')} tokens for ${periodMonth} UTC) reached. Resets on ${resetAtIso}.`,
            {
              code: 'MONTHLY_TOKEN_BUDGET_EXCEEDED',
              organizationId: params.organizationId,
              planTier: policy.tier,
              isUnvalidatedHypothesis: policy.isUnvalidatedHypothesis,
              periodMonth,
              resetAt: resetAtIso,
              limit: monthlyTokenBudget,
              used: monthlyRow?.totalTokens ?? 0,
              reserved: 0,
              remaining: tokenEval.remainingTokens ?? 0,
            }
          );
        }

        const reservationId = makeId('res');
        await tx.insert(aiExtractionReservations).values({
          id: reservationId,
          organizationId: params.organizationId,
          periodMonth,
          rfqId: params.rfqId,
          supplierId: params.supplierId,
          idempotencyKey: params.idempotencyKey ?? null,
          reservedBytes: incomingBytes,
          status: 'reserved',
          quotationId: null,
          documentId: null,
          expiresAt: new Date(now.getTime() + ttlMs),
          createdAt: now,
          finalizedAt: null,
        });

        return {
          kind: 'reserved',
          reservationId,
          periodMonth,
        };
      });
    } catch (err) {
      handleDbError(err, 'reserveExtractionAndStorageQuota');
    }
  }

  async releaseExtractionReservation(params: {
    organizationId: string;
    reservationId: string;
    tokenUsage?: AiTokenUsageTelemetry | null;
    now?: Date;
  }): Promise<void> {
    try {
      const now = params.now ?? new Date();
      await this.db.transaction(async (tx) => {
        const [org] = await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, params.organizationId))
          .for('update')
          .limit(1);
        if (!org) return;

        const [resRow] = await tx
          .select()
          .from(aiExtractionReservations)
          .where(
            and(
              eq(aiExtractionReservations.id, params.reservationId),
              eq(aiExtractionReservations.organizationId, params.organizationId)
            )
          )
          .limit(1);
        if (!resRow) return;

        if (resRow.status === 'reserved') {
          await tx
            .update(aiExtractionReservations)
            .set({ status: 'released', finalizedAt: now })
            .where(
              and(
                eq(aiExtractionReservations.id, resRow.id),
                eq(aiExtractionReservations.status, 'reserved')
              )
            );
        }

        if (params.tokenUsage) {
          await this.upsertMonthlyUsageDeltaTx(tx, {
            organizationId: params.organizationId,
            periodMonth: resRow.periodMonth,
            committedExtractionsDelta: 0,
            tokenUsage: params.tokenUsage,
            now,
          });
          await tx.insert(aiTokenUsageLogs).values({
            id: makeId('tok'),
            organizationId: params.organizationId,
            documentId: null,
            quotationId: null,
            reservationId: resRow.id,
            model: params.tokenUsage.model,
            outcome: 'failed',
            usageAvailable: params.tokenUsage.usageAvailable,
            promptTokenCount: params.tokenUsage.promptTokenCount,
            candidatesTokenCount: params.tokenUsage.candidatesTokenCount,
            totalTokenCount: params.tokenUsage.totalTokenCount,
            thoughtsTokenCount: params.tokenUsage.thoughtsTokenCount,
            createdAt: now.toISOString(),
          });
        }
      });
    } catch (err) {
      handleDbError(err, 'releaseExtractionReservation');
    }
  }

  async getOrganizationUsageSummary(
    organizationId: string,
    now: Date = new Date()
  ): Promise<OrganizationUsageSummary> {
    try {
      const { periodMonth, periodStartIso, resetAtIso } = getUtcPeriodBounds(now);
      const [org] = await this.db
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      if (!org) throw new StoreError(404, 'Organization not found.');

      const policy = resolveEffectiveOrganizationPolicy(org);

      const [monthlyRow] = await this.db
        .select()
        .from(organizationMonthlyUsage)
        .where(
          and(
            eq(organizationMonthlyUsage.organizationId, organizationId),
            eq(organizationMonthlyUsage.periodMonth, periodMonth)
          )
        )
        .limit(1);

      const activeReservations = await this.db
        .select({
          periodMonth: aiExtractionReservations.periodMonth,
          reservedBytes: aiExtractionReservations.reservedBytes,
        })
        .from(aiExtractionReservations)
        .where(
          and(
            eq(aiExtractionReservations.organizationId, organizationId),
            eq(aiExtractionReservations.status, 'reserved'),
            gt(aiExtractionReservations.expiresAt, now)
          )
        );

      const committed = monthlyRow?.committedExtractions ?? 0;
      let activeReservedCount = 0;
      let activeReservedBytes = 0;
      for (const r of activeReservations) {
        if (r.periodMonth === periodMonth) activeReservedCount += 1;
        activeReservedBytes += Number(r.reservedBytes || 0);
      }

      const [storageAgg] = await this.db
        .select({
          totalBytes: sql<string>`COALESCE(SUM(${storedDocuments.byteSize}), 0)`,
        })
        .from(storedDocuments)
        .where(eq(storedDocuments.organizationId, organizationId));
      const storedBytes = Number(storageAgg?.totalBytes ?? 0);

      const extractionEval = evaluateExtractionQuota({
        monthlyLimit: policy.monthlyExtractionLimit,
        committedCount: committed,
        activeReservedCount,
      });
      const storageEval = evaluateStorageQuota({
        storageLimitBytes: policy.storageLimitBytes,
        storedBytes,
        activeReservedBytes,
        incomingBytes: 0,
      });

      return {
        organizationId,
        planTier: policy.tier,
        planLabel: policy.label,
        isUnvalidatedHypothesis: policy.isUnvalidatedHypothesis,
        periodMonth,
        periodStart: periodStartIso,
        resetAt: resetAtIso,
        extractions: {
          limit: policy.monthlyExtractionLimit,
          committed,
          activeReserved: activeReservedCount,
          remaining: extractionEval.remaining,
          isCustomOverride: policy.isMonthlyLimitOverride,
        },
        storage: {
          limitBytes: policy.storageLimitBytes,
          usedBytes: storedBytes,
          activeReservedBytes,
          remainingBytes: storageEval.remainingBytes,
          isCustomOverride: policy.isStorageLimitOverride,
        },
        tokens: {
          periodMonth,
          promptTokens: Number(monthlyRow?.totalPromptTokens ?? 0),
          candidatesTokens: Number(monthlyRow?.totalCandidatesTokens ?? 0),
          totalTokens: Number(monthlyRow?.totalTokens ?? 0),
          unavailableEventsCount: Number(monthlyRow?.unavailableEventsCount ?? 0),
          costVerified: false,
        },
      };
    } catch (err) {
      handleDbError(err, 'getOrganizationUsageSummary');
    }
  }

  async saveExtractedQuotation(params: {
    organizationId: string;
    rfqId: string;
    supplierName: string;
    quotation: Quotation;
    storedDoc?: StoredDocumentRecord | null;
    reservationId?: string | null;
    tokenUsage?: AiTokenUsageTelemetry | null;
    now?: Date;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<Quotation> {
    try {
      const now = params.now ?? new Date();
      const defaultPeriodMonth = getUtcPeriodBounds(now).periodMonth;

      return await this.db.transaction(async (tx) => {
        // Lock organization row FIRST when finalizing reservation/monthly usage to keep lock order organizations -> rfqs
        if (params.reservationId || params.tokenUsage) {
          const [orgRow] = await tx
            .select({ id: organizations.id })
            .from(organizations)
            .where(eq(organizations.id, params.organizationId))
            .for('update')
            .limit(1);
          if (!orgRow) throw new StoreError(404, 'Organization not found.');
        }

        const [targetRfq] = await tx
          .select()
          .from(rfqs)
          .where(and(eq(rfqs.id, params.rfqId), eq(rfqs.organizationId, params.organizationId)))
          .for('update')
          .limit(1);

        if (!targetRfq) {
          throw new StoreError(404, 'RFQ was removed while extracting.');
        }

        if (params.storedDoc) {
          await tx.insert(storedDocuments).values({
            id: params.storedDoc.id,
            organizationId: params.organizationId,
            uploadedByUserId: params.actorUserId,
            storageProvider: params.storedDoc.storageProvider,
            storageKey: params.storedDoc.storageKey,
            originalFilename: params.storedDoc.originalFilename,
            mimeType: params.storedDoc.mimeType,
            byteSize: params.storedDoc.byteSize,
            sha256: params.storedDoc.sha256,
            createdAt: params.storedDoc.createdAt,
          });
        }

        const q = {
          ...params.quotation,
          documentId: params.storedDoc?.id ?? null,
          fileDataUrl: undefined,
        };

        await tx.insert(quotations).values({
          id: q.id,
          organizationId: params.organizationId,
          rfqId: q.rfqId,
          supplierId: q.supplierId,
          documentId: q.documentId,
          documentName: q.documentName,
          documentKind: q.documentKind,
          mimeType: q.mimeType,
          rawEmailText: q.rawEmailText ?? null,
          sheetPreview: q.sheetPreview ?? null,
          parseStatus: q.parseStatus,
          quoteReference: q.quoteReference,
          quoteDate: q.quoteDate,
          validUntil: q.validUntil,
          currency: q.currency,
          exchangeRateToRfq: q.exchangeRateToRfq,
          leadTimeDays: q.leadTimeDays,
          paymentTerms: q.paymentTerms,
          freightCharges: q.freightCharges,
          packingForwarding: q.packingForwarding,
          otherCharges: q.otherCharges,
          globalDiscount: q.globalDiscount,
          taxIncludedInRates: q.taxIncludedInRates,
          missingFreightWarning: q.missingFreightWarning,
          subtotalBase: q.subtotalBase,
          totalTax: q.totalTax,
          totalLandedCost: q.totalLandedCost,
          totalGrossPayable: q.totalGrossPayable,
          completenessRatio: q.completenessRatio,
          isVerified: q.isVerified,
          verifiedBy: q.verifiedBy,
          verifiedAt: q.verifiedAt,
          headerTraces: q.headerTraces,
          createdAt: q.createdAt,
        });

        if (q.lines.length > 0) {
          await tx.insert(quotationLines).values(
            q.lines.map((l) => ({
              id: l.id,
              organizationId: params.organizationId,
              quotationId: q.id,
              rfqItemId: l.rfqItemId,
              vendorLineNo: l.vendorLineNo,
              rawDescription: l.rawDescription,
              quotedQty: l.quotedQty,
              quotedUom: l.quotedUom,
              uomConversionFactor: l.uomConversionFactor,
              quotedUnitRate: l.quotedUnitRate,
              discountAmount: l.discountAmount,
              taxRatePct: l.taxRatePct,
              taxCreditable: l.taxCreditable,
              allocatedOverhead: l.allocatedOverhead,
              normalizedUnitBase: l.normalizedUnitBase,
              normalizedUnitLanded: l.normalizedUnitLanded,
              normalizedUnitGross: l.normalizedUnitGross,
              lineTotalQuoted: l.lineTotalQuoted,
              expectedLineTotal: l.expectedLineTotal,
              mathValid: l.mathValid,
              mathErrorDetail: l.mathErrorDetail,
              matchStatus: l.matchStatus,
              confidenceScore: l.confidenceScore,
              humanEdited: l.humanEdited,
              verifiedField: l.verifiedField,
              sourceTrace: l.sourceTrace,
            }))
          );
        }

        if (targetRfq.status === 'draft' || targetRfq.status === 'collecting') {
          await tx
            .update(rfqs)
            .set({ status: 'in_review', updatedAt: new Date().toISOString() })
            .where(
              and(eq(rfqs.id, targetRfq.id), eq(rfqs.organizationId, params.organizationId))
            );
        }

        let usagePeriodMonth = defaultPeriodMonth;
        let committedIncrement = 0;

        if (params.reservationId) {
          const [resRow] = await tx
            .select()
            .from(aiExtractionReservations)
            .where(
              and(
                eq(aiExtractionReservations.id, params.reservationId),
                eq(aiExtractionReservations.organizationId, params.organizationId)
              )
            )
            .for('update')
            .limit(1);

          if (!resRow || resRow.status !== 'reserved') {
            throw new StoreError(
              409,
              'Extraction quota reservation expired or was already finalized.'
            );
          }

          usagePeriodMonth = resRow.periodMonth;
          committedIncrement = 1;

          const updatedRes = await tx
            .update(aiExtractionReservations)
            .set({
              status: 'committed',
              quotationId: q.id,
              documentId: q.documentId,
              finalizedAt: now,
            })
            .where(
              and(
                eq(aiExtractionReservations.id, resRow.id),
                eq(aiExtractionReservations.status, 'reserved')
              )
            )
            .returning({ id: aiExtractionReservations.id });

          if (updatedRes.length !== 1) {
            throw new StoreError(
              409,
              'Extraction quota reservation expired or was already finalized.'
            );
          }
        }

        if (committedIncrement > 0 || params.tokenUsage) {
          await this.upsertMonthlyUsageDeltaTx(tx, {
            organizationId: params.organizationId,
            periodMonth: usagePeriodMonth,
            committedExtractionsDelta: committedIncrement,
            tokenUsage: params.tokenUsage,
            now,
          });
        }

        if (params.tokenUsage) {
          await tx.insert(aiTokenUsageLogs).values({
            id: makeId('tok'),
            organizationId: params.organizationId,
            documentId: q.documentId,
            quotationId: q.id,
            reservationId: params.reservationId ?? null,
            model: params.tokenUsage.model,
            outcome: 'succeeded',
            usageAvailable: params.tokenUsage.usageAvailable,
            promptTokenCount: params.tokenUsage.promptTokenCount,
            candidatesTokenCount: params.tokenUsage.candidatesTokenCount,
            totalTokenCount: params.tokenUsage.totalTokenCount,
            thoughtsTokenCount: params.tokenUsage.thoughtsTokenCount,
            createdAt: now.toISOString(),
          });
        }

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'quotation',
          entityId: q.id,
          action: 'QUOTATION_EXTRACTED',
          detail: `Extracted ${q.lines.length} lines from ${q.documentName} (${params.supplierName}) for ${targetRfq.rfqNumber}.`,
        });

        return q;
      });
    } catch (err) {
      handleDbError(err, 'saveExtractedQuotation');
    }
  }

  private async loadQuotationWithRfqTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0],
    organizationId: string,
    quoteId: string
  ): Promise<{ quote: Quotation; rfq: Rfq }> {
    const [qLookup] = await tx
      .select({ id: quotations.id, rfqId: quotations.rfqId })
      .from(quotations)
      .where(and(eq(quotations.id, quoteId), eq(quotations.organizationId, organizationId)))
      .limit(1);
    if (!qLookup) throw new StoreError(404, 'Quotation not found.');

    // Lock parent rfqs row FIRST so quotation edits/verifications serialize with submitAward/withdrawAward/decideAward
    const [rfqRow] = await tx
      .select()
      .from(rfqs)
      .where(and(eq(rfqs.id, qLookup.rfqId), eq(rfqs.organizationId, organizationId)))
      .for('update')
      .limit(1);
    if (!rfqRow) throw new StoreError(404, 'Parent RFQ not found.');

    const [qRow] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.id, quoteId), eq(quotations.organizationId, organizationId)))
      .for('update')
      .limit(1);
    if (!qRow) throw new StoreError(404, 'Quotation not found.');

    const rItems = await tx
      .select()
      .from(rfqItems)
      .where(and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, organizationId)))
      .orderBy(asc(rfqItems.lineNo));
    const qLines = await tx
      .select()
      .from(quotationLines)
      .where(
        and(
          eq(quotationLines.quotationId, qRow.id),
          eq(quotationLines.organizationId, organizationId)
        )
      )
      .orderBy(asc(quotationLines.vendorLineNo));

    const rfq: Rfq = {
      id: rfqRow.id,
      rfqNumber: rfqRow.rfqNumber,
      title: rfqRow.title,
      status: rfqRow.status as Rfq['status'],
      currency: rfqRow.currency as Rfq['currency'],
      incoterms: rfqRow.incoterms,
      deliveryLocation: rfqRow.deliveryLocation,
      deadlineDate: rfqRow.deadlineDate,
      createdBy: rfqRow.createdBy,
      createdAt: rfqRow.createdAt,
      updatedAt: rfqRow.updatedAt,
      invitedSupplierIds: rfqRow.invitedSupplierIds || [],
      items: rItems.map((it) => ({
        id: it.id,
        rfqId: it.rfqId,
        itemId: it.itemId,
        lineNo: it.lineNo,
        skuCode: it.skuCode,
        description: it.description,
        quantity: it.quantity,
        uom: it.uom,
        targetUnitPrice: it.targetUnitPrice,
      })),
    };

    const quote: Quotation = {
      id: qRow.id,
      rfqId: qRow.rfqId,
      supplierId: qRow.supplierId,
      documentId: qRow.documentId,
      documentName: qRow.documentName,
      documentKind: qRow.documentKind as Quotation['documentKind'],
      mimeType: qRow.mimeType,
      rawEmailText: qRow.rawEmailText ?? undefined,
      sheetPreview: qRow.sheetPreview ?? undefined,
      parseStatus: qRow.parseStatus as Quotation['parseStatus'],
      quoteReference: qRow.quoteReference,
      quoteDate: qRow.quoteDate,
      validUntil: qRow.validUntil,
      currency: qRow.currency as Quotation['currency'],
      exchangeRateToRfq: qRow.exchangeRateToRfq,
      leadTimeDays: qRow.leadTimeDays,
      paymentTerms: qRow.paymentTerms,
      freightCharges: qRow.freightCharges,
      packingForwarding: qRow.packingForwarding,
      otherCharges: qRow.otherCharges,
      globalDiscount: qRow.globalDiscount,
      taxIncludedInRates: qRow.taxIncludedInRates,
      missingFreightWarning: qRow.missingFreightWarning,
      subtotalBase: qRow.subtotalBase,
      totalTax: qRow.totalTax,
      totalLandedCost: qRow.totalLandedCost,
      totalGrossPayable: qRow.totalGrossPayable,
      completenessRatio: qRow.completenessRatio,
      isVerified: qRow.isVerified,
      verifiedBy: qRow.verifiedBy,
      verifiedAt: qRow.verifiedAt,
      headerTraces: qRow.headerTraces || {},
      createdAt: qRow.createdAt,
      lines: qLines.map((l) => ({
        id: l.id,
        quotationId: l.quotationId,
        rfqItemId: l.rfqItemId,
        vendorLineNo: l.vendorLineNo,
        rawDescription: l.rawDescription,
        quotedQty: l.quotedQty,
        quotedUom: l.quotedUom,
        uomConversionFactor: l.uomConversionFactor,
        quotedUnitRate: l.quotedUnitRate,
        discountAmount: l.discountAmount,
        taxRatePct: l.taxRatePct,
        taxCreditable: l.taxCreditable,
        allocatedOverhead: l.allocatedOverhead,
        normalizedUnitBase: l.normalizedUnitBase,
        normalizedUnitLanded: l.normalizedUnitLanded,
        normalizedUnitGross: l.normalizedUnitGross,
        lineTotalQuoted: l.lineTotalQuoted,
        expectedLineTotal: l.expectedLineTotal,
        mathValid: l.mathValid,
        mathErrorDetail: l.mathErrorDetail,
        matchStatus: l.matchStatus as QuotationLine['matchStatus'],
        confidenceScore: l.confidenceScore,
        humanEdited: l.humanEdited,
        verifiedField: l.verifiedField,
        sourceTrace: l.sourceTrace,
      })),
    };

    return { quote, rfq };
  }

  private async persistRecomputedQuotationTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0],
    organizationId: string,
    q: Quotation
  ): Promise<void> {
    await tx
      .update(quotations)
      .set({
        quoteReference: q.quoteReference,
        leadTimeDays: q.leadTimeDays,
        paymentTerms: q.paymentTerms,
        freightCharges: q.freightCharges,
        packingForwarding: q.packingForwarding,
        otherCharges: q.otherCharges,
        globalDiscount: q.globalDiscount,
        taxIncludedInRates: q.taxIncludedInRates,
        missingFreightWarning: q.missingFreightWarning,
        exchangeRateToRfq: q.exchangeRateToRfq,
        validUntil: q.validUntil,
        parseStatus: q.parseStatus,
        subtotalBase: q.subtotalBase,
        totalTax: q.totalTax,
        totalLandedCost: q.totalLandedCost,
        totalGrossPayable: q.totalGrossPayable,
        completenessRatio: q.completenessRatio,
        isVerified: q.isVerified,
        verifiedBy: q.verifiedBy,
        verifiedAt: q.verifiedAt,
      })
      .where(and(eq(quotations.id, q.id), eq(quotations.organizationId, organizationId)));

    for (const l of q.lines) {
      await tx
        .update(quotationLines)
        .set({
          rfqItemId: l.rfqItemId,
          matchStatus: l.matchStatus,
          quotedQty: l.quotedQty,
          quotedUnitRate: l.quotedUnitRate,
          uomConversionFactor: l.uomConversionFactor,
          taxRatePct: l.taxRatePct,
          taxCreditable: l.taxCreditable,
          discountAmount: l.discountAmount,
          lineTotalQuoted: l.lineTotalQuoted,
          expectedLineTotal: l.expectedLineTotal,
          allocatedOverhead: l.allocatedOverhead,
          normalizedUnitBase: l.normalizedUnitBase,
          normalizedUnitLanded: l.normalizedUnitLanded,
          normalizedUnitGross: l.normalizedUnitGross,
          mathValid: l.mathValid,
          mathErrorDetail: l.mathErrorDetail,
          humanEdited: l.humanEdited,
          verifiedField: l.verifiedField,
        })
        .where(
          and(
            eq(quotationLines.id, l.id),
            eq(quotationLines.quotationId, q.id),
            eq(quotationLines.organizationId, organizationId)
          )
        );
    }
  }

  private async assertQuotationMutableTx(
    tx: Parameters<Parameters<DrizzleDb['transaction']>[0]>[0],
    organizationId: string,
    quotationId: string
  ): Promise<void> {
    const linkedAwards = await tx
      .select({
        approvalStatus: awards.approvalStatus,
      })
      .from(awardAllocations)
      .innerJoin(awards, eq(awardAllocations.awardId, awards.id))
      .where(
        and(
          eq(awardAllocations.quotationId, quotationId),
          eq(awardAllocations.organizationId, organizationId)
        )
      );

    if (linkedAwards.some((row) => row.approvalStatus === 'approved')) {
      throw new StoreError(
        409,
        'Cannot modify or re-verify a quotation locked by an approved award decision.'
      );
    }
    if (linkedAwards.some((row) => row.approvalStatus === 'pending')) {
      throw new StoreError(
        409,
        'Cannot modify or re-verify a quotation while an award recommendation referencing it is pending approval. Withdraw the pending award first.'
      );
    }
  }

  async updateQuotationHeader(params: {
    organizationId: string;
    quoteId: string;
    body: Record<string, unknown>;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<Quotation> {
    try {
      const body = params.body;
      for (const numField of [
        'freightCharges',
        'packingForwarding',
        'otherCharges',
        'globalDiscount',
      ] as const) {
        if (body[numField] !== undefined && !isNonNegativeFinite(body[numField])) {
          throw new StoreError(400, `${numField} must be a non-negative finite number.`);
        }
      }
      if (body.exchangeRateToRfq !== undefined && !isPositiveFinite(body.exchangeRateToRfq)) {
        throw new StoreError(400, 'exchangeRateToRfq must be greater than 0.');
      }
      const parsedLeadTimeDays =
        body.leadTimeDays !== undefined
          ? parseOptionalNonNegativeInt(body.leadTimeDays)
          : undefined;
      if (body.quoteReference !== undefined) {
        if (typeof body.quoteReference !== 'string' || !body.quoteReference.trim()) {
          throw new StoreError(400, 'quoteReference cannot be empty.');
        }
      }

      return await this.db.transaction(async (tx) => {
        const { quote, rfq } = await this.loadQuotationWithRfqTx(
          tx,
          params.organizationId,
          params.quoteId
        );
        await this.assertQuotationMutableTx(tx, params.organizationId, quote.id);

        const updated: Quotation = {
          ...quote,
          isVerified: false,
          verifiedBy: null,
          verifiedAt: null,
        };
        if (body.quoteReference !== undefined) {
          updated.quoteReference = String(body.quoteReference).trim().slice(0, 120);
        }
        if (parsedLeadTimeDays !== undefined) {
          updated.leadTimeDays = parsedLeadTimeDays;
        }
        if (body.paymentTerms !== undefined) {
          updated.paymentTerms =
            typeof body.paymentTerms === 'string' && body.paymentTerms.trim()
              ? body.paymentTerms.trim()
              : null;
        }
        if (body.freightCharges !== undefined) {
          updated.freightCharges = body.freightCharges as number;
        }
        if (body.packingForwarding !== undefined) {
          updated.packingForwarding = body.packingForwarding as number;
        }
        if (body.otherCharges !== undefined) {
          updated.otherCharges = body.otherCharges as number;
        }
        if (body.globalDiscount !== undefined) {
          updated.globalDiscount = body.globalDiscount as number;
        }
        if (body.taxIncludedInRates !== undefined) {
          updated.taxIncludedInRates = Boolean(body.taxIncludedInRates);
        }
        if (body.missingFreightWarning !== undefined) {
          updated.missingFreightWarning = Boolean(body.missingFreightWarning);
        }
        if (body.exchangeRateToRfq !== undefined) {
          updated.exchangeRateToRfq = body.exchangeRateToRfq as number;
        }
        if (body.validUntil !== undefined) {
          updated.validUntil =
            typeof body.validUntil === 'string' && body.validUntil.trim()
              ? body.validUntil.trim()
              : null;
        }

        if (
          body.freightCharges !== undefined ||
          body.packingForwarding !== undefined ||
          body.otherCharges !== undefined ||
          body.globalDiscount !== undefined ||
          body.exchangeRateToRfq !== undefined ||
          body.taxIncludedInRates !== undefined
        ) {
          const discountError = validateQuotationDiscounts(updated);
          if (discountError) {
            throw new StoreError(400, discountError);
          }
        }

        const recomputed = recomputeQuotation(updated, rfq);
        await this.persistRecomputedQuotationTx(tx, params.organizationId, recomputed);

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'quotation',
          entityId: quote.id,
          action: 'QUOTATION_HEADER_EDITED',
          detail: `Updated commercial terms on ${quote.quoteReference} (Freight: ${recomputed.freightCharges}, P&F: ${recomputed.packingForwarding}, FX: ${recomputed.exchangeRateToRfq}).`,
        });

        return recomputed;
      });
    } catch (err) {
      handleDbError(err, 'updateQuotationHeader');
    }
  }

  async updateQuotationLine(params: {
    organizationId: string;
    quoteId: string;
    lineId: string;
    body: Record<string, unknown>;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<Quotation> {
    try {
      const body = params.body;
      if (
        body.quotedQty !== undefined &&
        body.quotedQty !== null &&
        body.quotedQty !== '' &&
        !isPositiveFinite(body.quotedQty)
      ) {
        throw new StoreError(400, 'quotedQty must be greater than 0.');
      }
      if (
        body.quotedUnitRate !== undefined &&
        body.quotedUnitRate !== null &&
        body.quotedUnitRate !== '' &&
        !isNonNegativeFinite(body.quotedUnitRate)
      ) {
        throw new StoreError(400, 'quotedUnitRate cannot be negative.');
      }
      if (
        body.uomConversionFactor !== undefined &&
        !isPositiveFinite(body.uomConversionFactor)
      ) {
        throw new StoreError(400, 'uomConversionFactor must be greater than 0.');
      }
      if (
        body.taxRatePct !== undefined &&
        (!isNonNegativeFinite(body.taxRatePct) || Number(body.taxRatePct) > 100)
      ) {
        throw new StoreError(400, 'taxRatePct must be between 0 and 100.');
      }
      if (body.discountAmount !== undefined && !isNonNegativeFinite(body.discountAmount)) {
        throw new StoreError(400, 'discountAmount cannot be negative.');
      }
      if (
        body.lineTotalQuoted !== undefined &&
        body.lineTotalQuoted !== null &&
        body.lineTotalQuoted !== '' &&
        !isNonNegativeFinite(body.lineTotalQuoted)
      ) {
        throw new StoreError(400, 'lineTotalQuoted cannot be negative.');
      }
      if (
        body.matchStatus !== undefined &&
        (typeof body.matchStatus !== 'string' || !VALID_MATCH_STATUSES.has(body.matchStatus))
      ) {
        throw new StoreError(
          400,
          'matchStatus must be one of: matched, unmapped, not_quoted, alternate_spec.'
        );
      }

      return await this.db.transaction(async (tx) => {
        const { quote, rfq } = await this.loadQuotationWithRfqTx(
          tx,
          params.organizationId,
          params.quoteId
        );
        await this.assertQuotationMutableTx(tx, params.organizationId, quote.id);

        const lineIndex = quote.lines.findIndex((l) => l.id === params.lineId);
        if (lineIndex === -1) throw new StoreError(404, 'Quotation line not found.');

        if (body.rfqItemId !== undefined && body.rfqItemId !== null) {
          if (!rfq.items.some((it) => it.id === body.rfqItemId)) {
            throw new StoreError(400, 'rfqItemId does not belong to this RFQ.');
          }
        }

        const prevLine = quote.lines[lineIndex];
        const nextMatchStatus = (
          body.matchStatus !== undefined ? body.matchStatus : prevLine.matchStatus
        ) as QuotationLine['matchStatus'];
        const nextVerifiedField =
          typeof body.verifiedField === 'boolean'
            ? body.verifiedField
            : nextMatchStatus === 'alternate_spec'
            ? false
            : true;

        const updatedLine: QuotationLine = {
          ...prevLine,
          ...(body.rfqItemId !== undefined ? { rfqItemId: body.rfqItemId as string | null } : {}),
          ...(body.matchStatus !== undefined ? { matchStatus: nextMatchStatus } : {}),
          ...(body.quotedQty !== undefined
            ? { quotedQty: body.quotedQty === '' ? null : (body.quotedQty as number | null) }
            : {}),
          ...(body.quotedUnitRate !== undefined
            ? {
                quotedUnitRate:
                  body.quotedUnitRate === '' ? null : (body.quotedUnitRate as number | null),
              }
            : {}),
          ...(body.uomConversionFactor !== undefined
            ? { uomConversionFactor: body.uomConversionFactor as number }
            : {}),
          ...(body.taxRatePct !== undefined ? { taxRatePct: body.taxRatePct as number } : {}),
          ...(body.taxCreditable !== undefined
            ? { taxCreditable: Boolean(body.taxCreditable) }
            : {}),
          ...(body.discountAmount !== undefined
            ? { discountAmount: body.discountAmount as number }
            : {}),
          ...(body.lineTotalQuoted !== undefined
            ? {
                lineTotalQuoted:
                  body.lineTotalQuoted === '' ? null : (body.lineTotalQuoted as number | null),
              }
            : {}),
          humanEdited: true,
          verifiedField: nextVerifiedField,
        };

        const nextQuote: Quotation = {
          ...quote,
          isVerified: false,
          verifiedBy: null,
          verifiedAt: null,
          lines: quote.lines.map((l, idx) => (idx === lineIndex ? updatedLine : l)),
        };

        if (
          updatedLine.matchStatus !== 'not_quoted' &&
          updatedLine.quotedQty !== null &&
          updatedLine.quotedUnitRate !== null &&
          updatedLine.discountAmount > updatedLine.quotedQty * updatedLine.quotedUnitRate + 1e-6 &&
          (body.discountAmount !== undefined ||
            body.quotedQty !== undefined ||
            body.quotedUnitRate !== undefined)
        ) {
          throw new StoreError(
            400,
            `Line "${updatedLine.rawDescription}" discount exceeds qty × quoted unit rate.`
          );
        }

        const prevDiscountValid = validateQuotationDiscounts(quote) === null;
        const nextDiscountError = validateQuotationDiscounts(nextQuote);
        if (nextDiscountError && (prevDiscountValid || body.discountAmount !== undefined)) {
          throw new StoreError(400, nextDiscountError);
        }

        const recomputed = recomputeQuotation(nextQuote, rfq);
        await this.persistRecomputedQuotationTx(tx, params.organizationId, recomputed);

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'quotation_line',
          entityId: prevLine.id,
          action: 'LINE_HUMAN_OVERRIDE',
          detail: `Edited line "${prevLine.rawDescription}" on ${quote.quoteReference}: rate ${prevLine.quotedUnitRate} -> ${updatedLine.quotedUnitRate}, UOM factor ${prevLine.uomConversionFactor} -> ${updatedLine.uomConversionFactor}.`,
        });

        return recomputed;
      });
    } catch (err) {
      handleDbError(err, 'updateQuotationLine');
    }
  }

  async verifyQuotation(params: {
    organizationId: string;
    quoteId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<Quotation> {
    try {
      return await this.db.transaction(async (tx) => {
        const { quote, rfq } = await this.loadQuotationWithRfqTx(
          tx,
          params.organizationId,
          params.quoteId
        );
        await this.assertQuotationMutableTx(tx, params.organizationId, quote.id);

        const recomputedPre = recomputeQuotation(quote, rfq);
        const discountError = validateQuotationDiscounts(recomputedPre);
        if (discountError) {
          throw new StoreError(422, discountError);
        }
        const unresolvedMath = recomputedPre.lines.filter((l) => !l.mathValid);
        if (unresolvedMath.length > 0) {
          throw new StoreError(
            422,
            `Cannot verify quotation: ${unresolvedMath.length} line item(s) still have unresolved arithmetic mismatches.`
          );
        }

        const verifiedQuote = recomputeQuotation(
          {
            ...recomputedPre,
            isVerified: true,
            parseStatus: 'verified',
            verifiedBy: params.actorName,
            verifiedAt: new Date().toISOString(),
            lines: recomputedPre.lines.map((l) => ({ ...l, verifiedField: true })),
          },
          rfq
        );

        await this.persistRecomputedQuotationTx(tx, params.organizationId, verifiedQuote);

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'quotation',
          entityId: verifiedQuote.id,
          action: 'QUOTATION_VERIFIED',
          detail: `Verified ${verifiedQuote.quoteReference} (${verifiedQuote.documentName}) for ${rfq.rfqNumber}.`,
        });

        return verifiedQuote;
      });
    } catch (err) {
      handleDbError(err, 'verifyQuotation');
    }
  }

  async deleteQuotation(params: {
    organizationId: string;
    quoteId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<{ deletedDocument?: { id: string; storageKey: string; outboxId: string } }> {
    try {
      return await this.db.transaction(async (tx) => {
        const [targetLookup] = await tx
          .select({ id: quotations.id, rfqId: quotations.rfqId })
          .from(quotations)
          .where(
            and(eq(quotations.id, params.quoteId), eq(quotations.organizationId, params.organizationId))
          )
          .limit(1);

        if (!targetLookup) throw new StoreError(404, 'Quotation not found.');

        // Lock parent rfqs row FIRST, then quotations row, matching submitAward lock hierarchy
        const [rfqRow] = await tx
          .select({ id: rfqs.id })
          .from(rfqs)
          .where(
            and(eq(rfqs.id, targetLookup.rfqId), eq(rfqs.organizationId, params.organizationId))
          )
          .for('update')
          .limit(1);
        if (!rfqRow) throw new StoreError(404, 'Parent RFQ not found.');

        const [target] = await tx
          .select()
          .from(quotations)
          .where(
            and(eq(quotations.id, params.quoteId), eq(quotations.organizationId, params.organizationId))
          )
          .for('update')
          .limit(1);

        if (!target) throw new StoreError(404, 'Quotation not found.');

        const linkedAllocs = await tx
          .select({
            award: awards,
          })
          .from(awardAllocations)
          .innerJoin(awards, eq(awardAllocations.awardId, awards.id))
          .where(
            and(
              eq(awardAllocations.quotationId, target.id),
              eq(awardAllocations.organizationId, params.organizationId)
            )
          );

        if (linkedAllocs.some((row) => row.award.approvalStatus === 'approved')) {
          throw new StoreError(
            409,
            'Cannot delete a quotation that is part of an approved award decision.'
          );
        }

        if (linkedAllocs.some((row) => row.award.approvalStatus === 'pending')) {
          throw new StoreError(
            409,
            'Cannot delete a quotation referenced by a pending award recommendation. Withdraw the pending award first.'
          );
        }

        if (linkedAllocs.some((row) => row.award.approvalStatus === 'rejected')) {
          throw new StoreError(
            409,
            'Cannot delete a quotation referenced by a historical rejected award decision to preserve procurement auditability.'
          );
        }

        await tx
          .delete(quotations)
          .where(
            and(eq(quotations.id, target.id), eq(quotations.organizationId, params.organizationId))
          );

        let deletedDoc: { id: string; storageKey: string; outboxId: string } | undefined;
        if (target.documentId) {
          const [stillReferenced] = await tx
            .select({ id: quotations.id })
            .from(quotations)
            .where(
              and(
                eq(quotations.documentId, target.documentId),
                eq(quotations.organizationId, params.organizationId)
              )
            )
            .limit(1);

          if (!stillReferenced) {
            const [doc] = await tx
              .select()
              .from(storedDocuments)
              .where(
                and(
                  eq(storedDocuments.id, target.documentId),
                  eq(storedDocuments.organizationId, params.organizationId)
                )
              )
              .limit(1);

            if (doc) {
              await tx
                .delete(storedDocuments)
                .where(
                  and(
                    eq(storedDocuments.id, doc.id),
                    eq(storedDocuments.organizationId, params.organizationId)
                  )
                );

              const outboxId = makeId('delbox');
              await tx
                .insert(storageDeletionOutbox)
                .values({
                  id: outboxId,
                  organizationId: params.organizationId,
                  storedDocumentId: doc.id,
                  storageProvider: doc.storageProvider,
                  storageKey: doc.storageKey,
                  status: 'pending',
                  attemptCount: 0,
                  nextRetryAt: new Date(),
                })
                .onConflictDoNothing();

              deletedDoc = { id: doc.id, storageKey: doc.storageKey, outboxId };
            }
          }
        }

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'quotation',
          entityId: target.id,
          action: 'QUOTATION_DELETED',
          detail: `Removed quotation ${target.quoteReference} (${target.documentName}).`,
        });

        return { deletedDocument: deletedDoc };
      });
    } catch (err) {
      handleDbError(err, 'deleteQuotation');
    }
  }

  async submitAward(params: {
    organizationId: string;
    rfqId: string;
    isSplitAward: boolean;
    nonL1Justification?: string | null;
    acceptedAlternateLineIds?: string[];
    commercialExceptionAccepted?: boolean;
    allocations: Array<{
      rfqItemId: string;
      quotationId: string;
      quotationLineId: string;
      awardedQty?: number;
    }>;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<AwardDecision> {
    try {
      if (!Array.isArray(params.allocations) || params.allocations.length === 0) {
        throw new StoreError(
          400,
          'Award recommendation must include at least one item allocation.'
        );
      }

      return await this.db.transaction(async (tx) => {
        const [rfqRow] = await tx
          .select()
          .from(rfqs)
          .where(and(eq(rfqs.id, params.rfqId), eq(rfqs.organizationId, params.organizationId)))
          .for('update')
          .limit(1);
        if (!rfqRow) throw new StoreError(404, 'RFQ not found.');

        const existingAwards = await tx
          .select({ id: awards.id, approvalStatus: awards.approvalStatus })
          .from(awards)
          .where(and(eq(awards.rfqId, rfqRow.id), eq(awards.organizationId, params.organizationId)));

        const existingApproved = existingAwards.some((a) => a.approvalStatus === 'approved');
        const existingPending = existingAwards.some((a) => a.approvalStatus === 'pending');

        const rItems = await tx
          .select()
          .from(rfqItems)
          .where(and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, params.organizationId)))
          .orderBy(asc(rfqItems.lineNo));

        const qRows = await tx
          .select()
          .from(quotations)
          .where(
            and(eq(quotations.rfqId, rfqRow.id), eq(quotations.organizationId, params.organizationId))
          )
          .orderBy(asc(quotations.id))
          .for('update');

        const qLineRows =
          qRows.length > 0
            ? await tx
                .select()
                .from(quotationLines)
                .where(
                  and(
                    eq(quotationLines.organizationId, params.organizationId),
                    inArray(
                      quotationLines.quotationId,
                      qRows.map((q) => q.id)
                    )
                  )
                )
            : [];

        const linesByQuote = new Map<string, QuotationLine[]>();
        for (const l of qLineRows) {
          const arr = linesByQuote.get(l.quotationId) || [];
          arr.push({
            id: l.id,
            quotationId: l.quotationId,
            rfqItemId: l.rfqItemId,
            vendorLineNo: l.vendorLineNo,
            rawDescription: l.rawDescription,
            quotedQty: l.quotedQty,
            quotedUom: l.quotedUom,
            uomConversionFactor: l.uomConversionFactor,
            quotedUnitRate: l.quotedUnitRate,
            discountAmount: l.discountAmount,
            taxRatePct: l.taxRatePct,
            taxCreditable: l.taxCreditable,
            allocatedOverhead: l.allocatedOverhead,
            normalizedUnitBase: l.normalizedUnitBase,
            normalizedUnitLanded: l.normalizedUnitLanded,
            normalizedUnitGross: l.normalizedUnitGross,
            lineTotalQuoted: l.lineTotalQuoted,
            expectedLineTotal: l.expectedLineTotal,
            mathValid: l.mathValid,
            mathErrorDetail: l.mathErrorDetail,
            matchStatus: l.matchStatus as QuotationLine['matchStatus'],
            confidenceScore: l.confidenceScore,
            humanEdited: l.humanEdited,
            verifiedField: l.verifiedField,
            sourceTrace: l.sourceTrace,
          });
          linesByQuote.set(l.quotationId, arr);
        }

        const rfqQuotes: Quotation[] = qRows.map((q) => ({
          id: q.id,
          rfqId: q.rfqId,
          supplierId: q.supplierId,
          documentId: q.documentId,
          documentName: q.documentName,
          documentKind: q.documentKind as Quotation['documentKind'],
          mimeType: q.mimeType,
          parseStatus: q.parseStatus as Quotation['parseStatus'],
          quoteReference: q.quoteReference,
          quoteDate: q.quoteDate,
          validUntil: q.validUntil,
          currency: q.currency as Quotation['currency'],
          exchangeRateToRfq: q.exchangeRateToRfq,
          leadTimeDays: q.leadTimeDays,
          paymentTerms: q.paymentTerms,
          freightCharges: q.freightCharges,
          packingForwarding: q.packingForwarding,
          otherCharges: q.otherCharges,
          globalDiscount: q.globalDiscount,
          taxIncludedInRates: q.taxIncludedInRates,
          missingFreightWarning: q.missingFreightWarning,
          subtotalBase: q.subtotalBase,
          totalTax: q.totalTax,
          totalLandedCost: q.totalLandedCost,
          totalGrossPayable: q.totalGrossPayable,
          completenessRatio: q.completenessRatio,
          isVerified: q.isVerified,
          verifiedBy: q.verifiedBy,
          verifiedAt: q.verifiedAt,
          headerTraces: q.headerTraces || {},
          lines: linesByQuote.get(q.id) || [],
          createdAt: q.createdAt,
        }));

        const domainRfq: Rfq = {
          id: rfqRow.id,
          rfqNumber: rfqRow.rfqNumber,
          title: rfqRow.title,
          status: rfqRow.status as Rfq['status'],
          currency: rfqRow.currency as Rfq['currency'],
          incoterms: rfqRow.incoterms,
          deliveryLocation: rfqRow.deliveryLocation,
          deadlineDate: rfqRow.deadlineDate,
          createdBy: rfqRow.createdBy,
          createdAt: rfqRow.createdAt,
          updatedAt: rfqRow.updatedAt,
          invitedSupplierIds: rfqRow.invitedSupplierIds || [],
          items: rItems.map((it) => ({
            id: it.id,
            rfqId: it.rfqId,
            itemId: it.itemId,
            lineNo: it.lineNo,
            skuCode: it.skuCode,
            description: it.description,
            quantity: it.quantity,
            uom: it.uom,
            targetUnitPrice: it.targetUnitPrice,
          })),
        };

        const validated = validateAwardSubmission({
          rfq: domainRfq,
          rfqQuotes,
          isSplitAward: Boolean(params.isSplitAward),
          allocations: params.allocations,
          nonL1Justification: params.nonL1Justification,
          acceptedAlternateLineIds: params.acceptedAlternateLineIds,
          commercialExceptionAccepted: params.commercialExceptionAccepted,
          hasApprovedAward: existingApproved,
          hasPendingAward: existingPending,
        });

        const verifiedAllocations = validated.allocations;
        const computedTotalLanded = validated.totalAwardedLanded;
        const trimmedJust = validated.nonL1Justification;

        const nowIso = new Date().toISOString();
        const awardId = makeId('award');
        const award: AwardDecision = {
          id: awardId,
          rfqId: rfqRow.id,
          isSplitAward: Boolean(params.isSplitAward),
          recommendedBy: params.actorName,
          approvedBy: null,
          approvalStatus: 'pending',
          nonL1Justification: trimmedJust,
          approverNotes: null,
          totalAwardedLanded: computedTotalLanded,
          allocations: verifiedAllocations,
          decidedAt: null,
          createdAt: nowIso,
        };

        await tx.insert(awards).values({
          id: award.id,
          organizationId: params.organizationId,
          rfqId: award.rfqId,
          isSplitAward: award.isSplitAward,
          recommendedBy: award.recommendedBy,
          recommendedByUserId: params.actorUserId,
          approvedBy: null,
          approvedByUserId: null,
          approvalStatus: 'pending',
          nonL1Justification: award.nonL1Justification,
          approverNotes: null,
          totalAwardedLanded: award.totalAwardedLanded,
          decidedAt: null,
          createdAt: award.createdAt,
        });

        await tx.insert(awardAllocations).values(
          verifiedAllocations.map((al) => ({
            id: makeId('al'),
            organizationId: params.organizationId,
            awardId: award.id,
            rfqItemId: al.rfqItemId,
            quotationId: al.quotationId,
            quotationLineId: al.quotationLineId,
            supplierId: al.supplierId,
            awardedQty: al.awardedQty,
            awardedUnitLanded: al.awardedUnitLanded,
          }))
        );

        await tx
          .update(rfqs)
          .set({ status: 'pending_approval', updatedAt: nowIso })
          .where(and(eq(rfqs.id, rfqRow.id), eq(rfqs.organizationId, params.organizationId)));

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'award',
          entityId: award.id,
          action: 'AWARD_RECOMMENDED',
          detail: `Submitted ${award.isSplitAward ? 'Split' : 'Full'} award recommendation for ${rfqRow.rfqNumber} (Landed total: ${award.totalAwardedLanded}).`,
        });

        return award;
      });
    } catch (err) {
      handleDbError(err, 'submitAward');
    }
  }

  async withdrawAward(params: {
    organizationId: string;
    awardId: string;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<{ withdrawnAwardId: string; rfq: Rfq }> {
    try {
      return await this.db.transaction(async (tx) => {
        const [awardLookup] = await tx
          .select({ id: awards.id, rfqId: awards.rfqId })
          .from(awards)
          .where(
            and(eq(awards.id, params.awardId), eq(awards.organizationId, params.organizationId))
          )
          .limit(1);

        if (!awardLookup) throw new StoreError(404, 'Award recommendation not found.');

        // Acquire rfqs FOR UPDATE BEFORE awards FOR UPDATE (matches submitAward lock order)
        const [rfqRow] = await tx
          .select()
          .from(rfqs)
          .where(
            and(eq(rfqs.id, awardLookup.rfqId), eq(rfqs.organizationId, params.organizationId))
          )
          .for('update')
          .limit(1);
        if (!rfqRow) throw new StoreError(404, 'Parent RFQ not found.');

        const [awardRow] = await tx
          .select()
          .from(awards)
          .where(
            and(
              eq(awards.id, params.awardId),
              eq(awards.organizationId, params.organizationId),
              eq(awards.rfqId, rfqRow.id)
            )
          )
          .for('update')
          .limit(1);

        if (!awardRow) throw new StoreError(404, 'Award recommendation not found.');
        if (awardRow.approvalStatus !== 'pending') {
          throw new StoreError(
            409,
            'Only pending award recommendations can be withdrawn; finalized decisions are preserved for audit.'
          );
        }

        const rItems = await tx
          .select()
          .from(rfqItems)
          .where(
            and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, params.organizationId))
          )
          .orderBy(asc(rfqItems.lineNo));

        await tx
          .delete(awards)
          .where(
            and(
              eq(awards.id, awardRow.id),
              eq(awards.organizationId, params.organizationId),
              eq(awards.approvalStatus, 'pending')
            )
          );

        const nowIso = new Date().toISOString();
        const nextStatus: Rfq['status'] =
          rfqRow.status === 'pending_approval' ? 'in_review' : (rfqRow.status as Rfq['status']);
        await tx
          .update(rfqs)
          .set({ status: nextStatus, updatedAt: nowIso })
          .where(and(eq(rfqs.id, rfqRow.id), eq(rfqs.organizationId, params.organizationId)));

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'award',
          entityId: awardRow.id,
          action: 'AWARD_WITHDRAWN',
          detail: `Withdrew pending award recommendation for ${rfqRow.rfqNumber}.`,
        });

        return {
          withdrawnAwardId: awardRow.id,
          rfq: {
            id: rfqRow.id,
            rfqNumber: rfqRow.rfqNumber,
            title: rfqRow.title,
            status: nextStatus,
            currency: rfqRow.currency as Rfq['currency'],
            incoterms: rfqRow.incoterms,
            deliveryLocation: rfqRow.deliveryLocation,
            deadlineDate: rfqRow.deadlineDate,
            createdBy: rfqRow.createdBy,
            createdAt: rfqRow.createdAt,
            updatedAt: nowIso,
            invitedSupplierIds: rfqRow.invitedSupplierIds || [],
            items: rItems.map((it) => ({
              id: it.id,
              rfqId: it.rfqId,
              itemId: it.itemId,
              lineNo: it.lineNo,
              skuCode: it.skuCode,
              description: it.description,
              quantity: it.quantity,
              uom: it.uom,
              targetUnitPrice: it.targetUnitPrice,
            })),
          },
        };
      });
    } catch (err) {
      handleDbError(err, 'withdrawAward');
    }
  }

  async decideAward(params: {
    organizationId: string;
    awardId: string;
    decision: 'approved' | 'rejected';
    approverNotes?: string | null;
    actorUserId: string;
    actorName: string;
    actorRole: UserRole;
  }): Promise<{ award: AwardDecision; rfq: Rfq }> {
    try {
      if (params.decision !== 'approved' && params.decision !== 'rejected') {
        throw new StoreError(400, 'Decision must be "approved" or "rejected".');
      }

      return await this.db.transaction(async (tx) => {
        const [awardLookup] = await tx
          .select({ id: awards.id, rfqId: awards.rfqId })
          .from(awards)
          .where(
            and(eq(awards.id, params.awardId), eq(awards.organizationId, params.organizationId))
          )
          .limit(1);

        if (!awardLookup) throw new StoreError(404, 'Award decision not found.');

        // Acquire rfqs FOR UPDATE BEFORE awards FOR UPDATE (matches submitAward lock order)
        const [rfqRow] = await tx
          .select()
          .from(rfqs)
          .where(
            and(eq(rfqs.id, awardLookup.rfqId), eq(rfqs.organizationId, params.organizationId))
          )
          .for('update')
          .limit(1);
        if (!rfqRow) throw new StoreError(404, 'Parent RFQ not found.');

        const [awardRow] = await tx
          .select()
          .from(awards)
          .where(
            and(
              eq(awards.id, params.awardId),
              eq(awards.organizationId, params.organizationId),
              eq(awards.rfqId, rfqRow.id)
            )
          )
          .for('update')
          .limit(1);

        if (!awardRow) throw new StoreError(404, 'Award decision not found.');
        if (awardRow.approvalStatus !== 'pending') {
          throw new StoreError(409, 'This award decision has already been finalized.');
        }

        const rItems = await tx
          .select()
          .from(rfqItems)
          .where(
            and(eq(rfqItems.rfqId, rfqRow.id), eq(rfqItems.organizationId, params.organizationId))
          )
          .orderBy(asc(rfqItems.lineNo));
        const allocRows = await tx
          .select()
          .from(awardAllocations)
          .where(
            and(
              eq(awardAllocations.awardId, awardRow.id),
              eq(awardAllocations.organizationId, params.organizationId)
            )
          );
        const orgSuppliers = await tx
          .select()
          .from(suppliers)
          .where(eq(suppliers.organizationId, params.organizationId));
        const orgCatalog = await tx
          .select()
          .from(catalogItems)
          .where(eq(catalogItems.organizationId, params.organizationId));

        const nowIso = new Date().toISOString();
        const notes =
          typeof params.approverNotes === 'string' && params.approverNotes.trim()
            ? params.approverNotes.trim()
            : null;

        const updatedAwardRows = await tx
          .update(awards)
          .set({
            approvalStatus: params.decision,
            approvedBy: params.actorName,
            approvedByUserId: params.actorUserId,
            approverNotes: notes,
            decidedAt: nowIso,
          })
          .where(
            and(
              eq(awards.id, awardRow.id),
              eq(awards.organizationId, params.organizationId),
              eq(awards.approvalStatus, 'pending')
            )
          )
          .returning({ id: awards.id });

        if (updatedAwardRows.length === 0) {
          throw new StoreError(409, 'This award decision has already been finalized.');
        }

        const nextStatus: Rfq['status'] =
          params.decision === 'approved' ? 'awarded' : 'in_review';
        await tx
          .update(rfqs)
          .set({ status: nextStatus, updatedAt: nowIso })
          .where(and(eq(rfqs.id, rfqRow.id), eq(rfqs.organizationId, params.organizationId)));

        if (params.decision === 'approved') {
          for (const alloc of allocRows) {
            const rfqItem = rItems.find((it) => it.id === alloc.rfqItemId);
            if (!rfqItem) continue;

            const supplier = orgSuppliers.find((s) => s.id === alloc.supplierId);
            let catItem = orgCatalog.find(
              (ci) =>
                ci.id === rfqItem.itemId ||
                (rfqItem.skuCode && ci.skuCode.toLowerCase() === rfqItem.skuCode.toLowerCase()) ||
                ci.normalizedName === rfqItem.description.toLowerCase().trim()
            );

            if (!catItem) {
              const newCatId = makeId('item');
              const [insertedCat] = await tx
                .insert(catalogItems)
                .values({
                  id: newCatId,
                  organizationId: params.organizationId,
                  skuCode: rfqItem.skuCode || `SKU-${rfqItem.lineNo}`,
                  name: rfqItem.description,
                  normalizedName: rfqItem.description.toLowerCase().trim(),
                  defaultUom: rfqItem.uom,
                  hsnSacCode: '',
                  lastAwardedUnitPrice: alloc.awardedUnitLanded,
                  lastAwardedCurrency: rfqRow.currency,
                  lastAwardedAt: nowIso,
                  lastSupplierId: alloc.supplierId,
                })
                .returning();
              catItem = insertedCat;
              orgCatalog.push(insertedCat);

              await tx
                .update(rfqItems)
                .set({ itemId: newCatId })
                .where(
                  and(eq(rfqItems.id, rfqItem.id), eq(rfqItems.organizationId, params.organizationId))
                );
            } else {
              await tx
                .update(catalogItems)
                .set({
                  lastAwardedUnitPrice: alloc.awardedUnitLanded,
                  lastAwardedCurrency: rfqRow.currency,
                  lastAwardedAt: nowIso,
                  lastSupplierId: alloc.supplierId,
                })
                .where(
                  and(
                    eq(catalogItems.id, catItem.id),
                    eq(catalogItems.organizationId, params.organizationId)
                  )
                );
            }

            await tx.insert(priceHistory).values({
              id: makeId('ph'),
              organizationId: params.organizationId,
              catalogItemId: catItem.id,
              rfqId: rfqRow.id,
              rfqNumber: rfqRow.rfqNumber,
              supplierId: alloc.supplierId,
              supplierName: supplier?.name || 'Supplier',
              unitLandedPrice: alloc.awardedUnitLanded,
              currency: rfqRow.currency,
              awardedAt: nowIso,
            });
          }
        }

        await this.appendAuditTx(tx, {
          organizationId: params.organizationId,
          actorUserId: params.actorUserId,
          actorName: params.actorName,
          actorRole: params.actorRole,
          entityType: 'award',
          entityId: awardRow.id,
          action: params.decision === 'approved' ? 'AWARD_APPROVED' : 'AWARD_REJECTED',
          detail: `${params.decision === 'approved' ? 'Approved' : 'Returned for revision'} award for ${rfqRow.rfqNumber}. ${notes || ''}`.trim(),
        });

        const award: AwardDecision = {
          id: awardRow.id,
          rfqId: awardRow.rfqId,
          isSplitAward: awardRow.isSplitAward,
          recommendedBy: awardRow.recommendedBy,
          approvedBy: params.actorName,
          approvalStatus: params.decision,
          nonL1Justification: awardRow.nonL1Justification,
          approverNotes: notes,
          totalAwardedLanded: awardRow.totalAwardedLanded,
          allocations: allocRows.map((al) => ({
            rfqItemId: al.rfqItemId,
            quotationId: al.quotationId,
            quotationLineId: al.quotationLineId,
            supplierId: al.supplierId,
            awardedQty: al.awardedQty,
            awardedUnitLanded: al.awardedUnitLanded,
          })),
          decidedAt: nowIso,
          createdAt: awardRow.createdAt,
        };

        const rfq: Rfq = {
          id: rfqRow.id,
          rfqNumber: rfqRow.rfqNumber,
          title: rfqRow.title,
          status: nextStatus,
          currency: rfqRow.currency as Rfq['currency'],
          incoterms: rfqRow.incoterms,
          deliveryLocation: rfqRow.deliveryLocation,
          deadlineDate: rfqRow.deadlineDate,
          createdBy: rfqRow.createdBy,
          createdAt: rfqRow.createdAt,
          updatedAt: nowIso,
          invitedSupplierIds: rfqRow.invitedSupplierIds || [],
          items: rItems.map((it) => ({
            id: it.id,
            rfqId: it.rfqId,
            itemId: it.itemId,
            lineNo: it.lineNo,
            skuCode: it.skuCode,
            description: it.description,
            quantity: it.quantity,
            uom: it.uom,
            targetUnitPrice: it.targetUnitPrice,
          })),
        };

        return { award, rfq };
      });
    } catch (err) {
      handleDbError(err, 'decideAward');
    }
  }

  async getStoredDocumentForOrg(
    organizationId: string,
    documentId: string
  ): Promise<StoredDocumentRecord | null> {
    try {
      const [doc] = await this.db
        .select()
        .from(storedDocuments)
        .where(
          and(
            eq(storedDocuments.id, documentId),
            eq(storedDocuments.organizationId, organizationId)
          )
        )
        .limit(1);

      if (!doc) return null;
      return {
        id: doc.id,
        organizationId: doc.organizationId,
        uploadedByUserId: doc.uploadedByUserId,
        storageProvider: doc.storageProvider as 's3' | 'local',
        storageKey: doc.storageKey,
        originalFilename: doc.originalFilename,
        mimeType: doc.mimeType,
        byteSize: doc.byteSize,
        sha256: doc.sha256,
        createdAt: doc.createdAt,
      };
    } catch (err) {
      handleDbError(err, 'getStoredDocumentForOrg');
    }
  }

  private buildAuditBaseConditions(params: {
    organizationId: string;
    entityType?: string;
    action?: string;
    q?: string;
  }) {
    const conditions = [eq(auditLogs.organizationId, params.organizationId)];
    if (params.entityType !== undefined && params.entityType !== '') {
      if (!VALID_AUDIT_ENTITY_TYPES.has(params.entityType as AuditLogEntry['entityType'])) {
        throw new StoreError(400, 'Invalid audit log entityType filter.');
      }
      conditions.push(eq(auditLogs.entityType, params.entityType));
    }
    if (params.action !== undefined && params.action.trim() !== '') {
      conditions.push(eq(auditLogs.action, params.action.trim()));
    }
    if (params.q !== undefined && params.q.trim() !== '') {
      const pattern = `%${escapeSqlLikePattern(params.q.trim())}%`;
      const searchCond = or(
        ilike(auditLogs.action, pattern),
        ilike(auditLogs.detail, pattern),
        ilike(auditLogs.actorName, pattern),
        ilike(auditLogs.entityId, pattern)
      );
      if (searchCond) conditions.push(searchCond);
    }
    return conditions;
  }

  async queryAuditLogs(params: {
    organizationId: string;
    limit?: unknown;
    cursor?: string;
    entityType?: string;
    action?: string;
    q?: string;
  }): Promise<AuditLogPageResponse> {
    try {
      let limit = 50;
      if (params.limit !== undefined && params.limit !== '') {
        const parsed = Number(params.limit);
        if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
          throw new StoreError(400, 'limit must be a positive integer.');
        }
        limit = Math.min(100, parsed);
      }

      const decodedCursor =
        params.cursor && params.cursor.trim() ? decodeAuditCursor(params.cursor) : null;
      const baseConditions = this.buildAuditBaseConditions({
        organizationId: params.organizationId,
        entityType: params.entityType,
        action: params.action,
        q: params.q,
      });

      const [countRow] = await this.db
        .select({ count: sql<string>`COUNT(*)` })
        .from(auditLogs)
        .where(and(...baseConditions));
      const totalMatching = Number(countRow?.count ?? 0);

      const pageConditions = [...baseConditions];
      if (decodedCursor) {
        const keysetCond = or(
          lt(auditLogs.createdAt, decodedCursor.createdAt),
          and(
            eq(auditLogs.createdAt, decodedCursor.createdAt),
            lt(auditLogs.id, decodedCursor.id)
          )
        );
        if (keysetCond) pageConditions.push(keysetCond);
      }

      const rows = await this.db
        .select()
        .from(auditLogs)
        .where(and(...pageConditions))
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const slice = hasMore ? rows.slice(0, limit) : rows;
      const last = slice[slice.length - 1];
      const nextCursor =
        hasMore && last ? encodeAuditCursor(last.createdAt, last.id) : null;

      return {
        entries: slice.map((a) => ({
          id: a.id,
          actorName: a.actorName,
          actorRole: a.actorRole as UserRole,
          entityType: a.entityType as AuditLogEntry['entityType'],
          entityId: a.entityId,
          action: a.action,
          detail: a.detail,
          createdAt: a.createdAt,
        })),
        nextCursor,
        hasMore,
        totalMatching,
        limit,
      };
    } catch (err) {
      handleDbError(err, 'queryAuditLogs');
    }
  }

  async *streamAuditLogs(params: {
    organizationId: string;
    entityType?: string;
    action?: string;
    q?: string;
    batchSize?: number;
  }): AsyncGenerator<AuditLogEntry[], void, unknown> {
    try {
      const baseConditions = this.buildAuditBaseConditions({
        organizationId: params.organizationId,
        entityType: params.entityType,
        action: params.action,
        q: params.q,
      });

      const batchSize = Math.max(1, Math.min(500, params.batchSize ?? 500));
      let cursor: { createdAt: string; id: string } | null = null;

      while (true) {
        const batchConditions = [...baseConditions];
        if (cursor) {
          const keysetCond = or(
            lt(auditLogs.createdAt, cursor.createdAt),
            and(eq(auditLogs.createdAt, cursor.createdAt), lt(auditLogs.id, cursor.id))
          );
          if (keysetCond) batchConditions.push(keysetCond);
        }

        const rows = await this.db
          .select()
          .from(auditLogs)
          .where(and(...batchConditions))
          .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
          .limit(batchSize);

        if (rows.length === 0) break;

        yield rows.map((a) => ({
          id: a.id,
          actorName: a.actorName,
          actorRole: a.actorRole as UserRole,
          entityType: a.entityType as AuditLogEntry['entityType'],
          entityId: a.entityId,
          action: a.action,
          detail: a.detail,
          createdAt: a.createdAt,
        }));

        if (rows.length < batchSize) break;
        const last = rows[rows.length - 1];
        cursor = { createdAt: last.createdAt, id: last.id };
      }
    } catch (err) {
      handleDbError(err, 'streamAuditLogs');
    }
  }

  async exportAuditLogs(params: {
    organizationId: string;
    entityType?: string;
    action?: string;
    q?: string;
  }): Promise<AuditLogEntry[]> {
    const allEntries: AuditLogEntry[] = [];
    for await (const batch of this.streamAuditLogs(params)) {
      allEntries.push(...batch);
    }
    return allEntries;
  }
}
