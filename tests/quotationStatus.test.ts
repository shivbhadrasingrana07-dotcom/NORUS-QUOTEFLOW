import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getQuotationStatusLabel,
  isQuotationLoadingStatus,
  resolveQuotationDisplayStatus,
} from '../src/lib/quotationStatus.ts';

test('resolveQuotationDisplayStatus resolves active extraction, verification, and error states deterministically', () => {
  assert.equal(
    resolveQuotationDisplayStatus({ parseStatus: 'queued', isVerified: false, mathErrorCount: 0 }),
    'queued'
  );
  assert.equal(
    resolveQuotationDisplayStatus({ parseStatus: 'parsing', isVerified: false, mathErrorCount: 0 }),
    'parsing'
  );
  assert.equal(
    resolveQuotationDisplayStatus({ parseStatus: 'extracting', isVerified: false, mathErrorCount: 0 }),
    'extracting'
  );
  assert.equal(
    resolveQuotationDisplayStatus({
      parseStatus: 'needs_review',
      isVerified: false,
      mathErrorCount: 0,
      verifying: true,
    }),
    'verifying'
  );
  assert.equal(
    resolveQuotationDisplayStatus({ parseStatus: 'failed', isVerified: false, mathErrorCount: 0 }),
    'failed'
  );
  assert.equal(
    resolveQuotationDisplayStatus({ parseStatus: 'needs_review', isVerified: false, mathErrorCount: 2 }),
    'math_mismatch'
  );
  assert.equal(
    resolveQuotationDisplayStatus({ parseStatus: 'needs_review', isVerified: false, mathErrorCount: 0 }),
    'needs_review'
  );
  assert.equal(
    resolveQuotationDisplayStatus({ parseStatus: 'verified', isVerified: true, mathErrorCount: 0 }),
    'verified'
  );
});

test('isQuotationLoadingStatus and getQuotationStatusLabel match UI badge states', () => {
  assert.equal(isQuotationLoadingStatus('queued'), true);
  assert.equal(isQuotationLoadingStatus('parsing'), true);
  assert.equal(isQuotationLoadingStatus('extracting'), true);
  assert.equal(isQuotationLoadingStatus('verifying'), true);
  assert.equal(isQuotationLoadingStatus('needs_review'), false);
  assert.equal(isQuotationLoadingStatus('math_mismatch'), false);
  assert.equal(isQuotationLoadingStatus('verified'), false);
  assert.equal(isQuotationLoadingStatus('failed'), false);

  assert.equal(getQuotationStatusLabel('queued'), 'Queued');
  assert.equal(getQuotationStatusLabel('parsing'), 'Parsing Document');
  assert.equal(getQuotationStatusLabel('extracting'), 'Extracting Lines');
  assert.equal(getQuotationStatusLabel('verifying'), 'Verifying');
  assert.equal(getQuotationStatusLabel('needs_review'), 'Needs Review');
  assert.equal(getQuotationStatusLabel('math_mismatch', 3), '3 Math Mismatch');
  assert.equal(getQuotationStatusLabel('verified'), 'Verified');
  assert.equal(getQuotationStatusLabel('failed'), 'Extraction Failed');
});
