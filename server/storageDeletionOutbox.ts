import { and, asc, eq, lte, or } from 'drizzle-orm';
import type { DrizzleDb } from '../src/db/index.ts';
import { storageDeletionOutbox, storedDocuments } from '../src/db/schema.ts';
import { logEvent } from './monitoring.ts';
import { isOrgScopedDocumentStorageKey, type ObjectStorageProvider } from './objectStorage.ts';
import { redactSensitiveText } from './security.ts';

export const MAX_STORAGE_DELETE_ATTEMPTS = 10;
const BASE_RETRY_DELAY_MS = 60_000;
const MAX_RETRY_DELAY_MS = 60 * 60 * 1000;

export type OutboxEntryRow = typeof storageDeletionOutbox.$inferSelect;

export interface ProcessOutboxResult {
  outcome: 'completed' | 'retry_scheduled' | 'failed_permanent' | 'already_handled';
  error?: string;
}

export function computeStorageDeleteRetryDelayMs(nextAttemptCount: number): number {
  const exponent = Math.max(0, nextAttemptCount - 1);
  return Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, exponent));
}

export async function processStorageDeletionOutboxEntry(params: {
  db: DrizzleDb;
  storageProvider: ObjectStorageProvider;
  entry: Pick<
    OutboxEntryRow,
    'id' | 'organizationId' | 'storedDocumentId' | 'storageKey' | 'attemptCount' | 'status'
  >;
  now?: Date;
  maxAttempts?: number;
}): Promise<ProcessOutboxResult> {
  const now = params.now ?? new Date();
  const maxAttempts = params.maxAttempts ?? MAX_STORAGE_DELETE_ATTEMPTS;

  if (params.entry.status !== 'pending') {
    return { outcome: 'already_handled' };
  }

  // Tenant boundary safety check: never delete outside the organization's scoped key prefix.
  if (!isOrgScopedDocumentStorageKey(params.entry.organizationId, params.entry.storageKey)) {
    const boundaryErr = 'Storage key violates organization prefix boundary.';
    const nextAttemptCount = params.entry.attemptCount + 1;
    await params.db
      .update(storageDeletionOutbox)
      .set({
        status: 'failed_permanent',
        attemptCount: nextAttemptCount,
        lastError: boundaryErr,
        updatedAt: now,
      })
      .where(
        and(
          eq(storageDeletionOutbox.id, params.entry.id),
          eq(storageDeletionOutbox.status, 'pending')
        )
      );
    logEvent('error', 'storage_deletion_permanent_failure', {
      outboxId: params.entry.id,
      organizationId: params.entry.organizationId,
      storedDocumentId: params.entry.storedDocumentId,
      attemptCount: nextAttemptCount,
      error: boundaryErr,
    });
    return { outcome: 'failed_permanent', error: boundaryErr };
  }

  // Reference safety check: never delete an object still referenced by stored_documents.
  const [referencedDoc] = await params.db
    .select({ id: storedDocuments.id })
    .from(storedDocuments)
    .where(
      or(
        eq(storedDocuments.id, params.entry.storedDocumentId),
        eq(storedDocuments.storageKey, params.entry.storageKey)
      )
    )
    .limit(1);

  if (referencedDoc) {
    const refErr = 'Skipped deletion: storage object is still referenced in stored_documents.';
    const nextAttemptCount = params.entry.attemptCount + 1;
    await params.db
      .update(storageDeletionOutbox)
      .set({
        status: 'failed_permanent',
        attemptCount: nextAttemptCount,
        lastError: refErr,
        updatedAt: now,
      })
      .where(
        and(
          eq(storageDeletionOutbox.id, params.entry.id),
          eq(storageDeletionOutbox.status, 'pending')
        )
      );
    logEvent('error', 'storage_deletion_permanent_failure', {
      outboxId: params.entry.id,
      organizationId: params.entry.organizationId,
      storedDocumentId: params.entry.storedDocumentId,
      attemptCount: nextAttemptCount,
      error: refErr,
    });
    return { outcome: 'failed_permanent', error: refErr };
  }

  try {
    await params.storageProvider.deleteObject(params.entry.storageKey);

    const updated = await params.db
      .update(storageDeletionOutbox)
      .set({
        status: 'completed',
        attemptCount: params.entry.attemptCount + 1,
        lastError: null,
        completedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(storageDeletionOutbox.id, params.entry.id),
          eq(storageDeletionOutbox.status, 'pending')
        )
      )
      .returning({ id: storageDeletionOutbox.id });

    return { outcome: updated.length > 0 ? 'completed' : 'already_handled' };
  } catch (err) {
    const nextAttemptCount = params.entry.attemptCount + 1;
    const safeError = redactSensitiveText(
      err instanceof Error ? err.message : String(err)
    ).slice(0, 500);

    if (nextAttemptCount >= maxAttempts) {
      await params.db
        .update(storageDeletionOutbox)
        .set({
          status: 'failed_permanent',
          attemptCount: nextAttemptCount,
          lastError: safeError,
          updatedAt: now,
        })
        .where(
          and(
            eq(storageDeletionOutbox.id, params.entry.id),
            eq(storageDeletionOutbox.status, 'pending')
          )
        );
      logEvent('error', 'storage_deletion_permanent_failure', {
        outboxId: params.entry.id,
        organizationId: params.entry.organizationId,
        storedDocumentId: params.entry.storedDocumentId,
        attemptCount: nextAttemptCount,
        error: safeError,
      });
      return { outcome: 'failed_permanent', error: safeError };
    }

    const nextRetryAt = new Date(
      now.getTime() + computeStorageDeleteRetryDelayMs(nextAttemptCount)
    );
    await params.db
      .update(storageDeletionOutbox)
      .set({
        attemptCount: nextAttemptCount,
        lastError: safeError,
        nextRetryAt,
        updatedAt: now,
      })
      .where(
        and(
          eq(storageDeletionOutbox.id, params.entry.id),
          eq(storageDeletionOutbox.status, 'pending')
        )
      );
    logEvent('warn', 'storage_deletion_retry_scheduled', {
      outboxId: params.entry.id,
      organizationId: params.entry.organizationId,
      storedDocumentId: params.entry.storedDocumentId,
      attemptCount: nextAttemptCount,
      nextRetryAt: nextRetryAt.toISOString(),
      error: safeError,
    });
    return { outcome: 'retry_scheduled', error: safeError };
  }
}

export async function processDueStorageDeletionOutboxBatch(params: {
  db: DrizzleDb;
  storageProvider: ObjectStorageProvider;
  batchSize: number;
  now?: Date;
  maxAttempts?: number;
}): Promise<{
  completedCount: number;
  retryScheduledCount: number;
  permanentFailureCount: number;
  errors: string[];
}> {
  const now = params.now ?? new Date();
  const dueRows = await params.db
    .select()
    .from(storageDeletionOutbox)
    .where(
      and(
        eq(storageDeletionOutbox.status, 'pending'),
        lte(storageDeletionOutbox.nextRetryAt, now)
      )
    )
    .orderBy(asc(storageDeletionOutbox.nextRetryAt))
    .limit(params.batchSize);

  let completedCount = 0;
  let retryScheduledCount = 0;
  let permanentFailureCount = 0;
  const errors: string[] = [];

  for (const row of dueRows) {
    const res = await processStorageDeletionOutboxEntry({
      db: params.db,
      storageProvider: params.storageProvider,
      entry: row,
      now,
      maxAttempts: params.maxAttempts,
    });
    if (res.outcome === 'completed') {
      completedCount += 1;
    } else if (res.outcome === 'retry_scheduled') {
      retryScheduledCount += 1;
      if (res.error) errors.push(`storage_deletion_outbox(${row.id}): ${res.error}`);
    } else if (res.outcome === 'failed_permanent') {
      permanentFailureCount += 1;
      if (res.error) errors.push(`storage_deletion_outbox(${row.id}) [permanent]: ${res.error}`);
    }
  }

  return {
    completedCount,
    retryScheduledCount,
    permanentFailureCount,
    errors,
  };
}
