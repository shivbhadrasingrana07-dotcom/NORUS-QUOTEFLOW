import {
  extractQuotationWithTelemetry,
  GEMINI_EXTRACTION_MODEL,
  type GenerateContentFn,
} from './geminiExtractor.ts';
import type { AiTokenUsageTelemetry, OrganizationSettings, Quotation, Rfq } from '../src/types.ts';

export interface GeminiCostPricingSchedule {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  usdToInr: number;
}

export const REFERENCE_GEMINI_PRICING_SCHEDULE: GeminiCostPricingSchedule = {
  inputPerMillionUsd: 1.5,
  outputPerMillionUsd: 7.5,
  usdToInr: 84.5,
};

export interface SyntheticBenchmarkFixture {
  id: string;
  rfq: Rfq;
  settings: OrganizationSettings;
  supplierId: string;
  documentName: string;
  mimeType: string;
  rawEmailText: string;
  expected: {
    quoteReference: string;
    currency: Quotation['currency'];
    leadTimeDays: number;
    freightCharges: number;
    lines: Array<{
      rfqItemId: string;
      quotedQty: number;
      quotedUnitRate: number;
      taxRatePct: number;
      expectMathValid: boolean;
    }>;
  };
}

export function createSyntheticGeminiBenchmarkFixture(): SyntheticBenchmarkFixture {
  const rfqId = 'task040-verify-rfq-01';
  const orgId = 'task040-verify-org';
  const supplierId = 'task040-verify-sup-01';

  const rfq: Rfq = {
    id: rfqId,
    rfqNumber: 'TASK040-RFQ-9001',
    title: 'Synthetic Staging Calibration RFQ — Precision Fluid Valves',
    status: 'collecting',
    currency: 'INR',
    incoterms: 'EXW',
    deliveryLocation: 'Pune Plant 2',
    deadlineDate: '2026-12-31',
    createdBy: 'task040-verifier',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    invitedSupplierIds: [supplierId],
    items: [
      {
        id: 'task040-item-1',
        rfqId,
        itemId: null,
        lineNo: 1,
        skuCode: 'T040-VLV-316',
        description: 'SS316 High-Pressure Needle Valve 1/2" NPT',
        quantity: 50,
        uom: 'pcs',
        targetUnitPrice: 1850,
      },
      {
        id: 'task040-item-2',
        rfqId,
        itemId: null,
        lineNo: 2,
        skuCode: 'T040-GSK-EPDM',
        description: 'EPDM Spiral Wound Flange Gasket DN50',
        quantity: 100,
        uom: 'pcs',
        targetUnitPrice: 240,
      },
    ],
  };

  const settings: OrganizationSettings = {
    id: orgId,
    name: 'Task 040 Synthetic Verification Org',
    countryCode: 'IN',
    defaultCurrency: 'INR',
    taxRegime: 'INDIA_GST',
    defaultTaxCreditable: true,
    uomAliases: {
      nos: 'pcs',
      pieces: 'pcs',
      kit: 'set',
    },
    activeUserName: 'Task 040 Verifier',
    activeUserTitle: 'Release Engineer',
    activeUserRole: 'owner',
  };

  const rawEmailText = [
    'SYNTHETIC QUOTATION — DO NOT USE FOR PRODUCTION PROCUREMENT',
    'Supplier Ref: SYN-QT-2026-040',
    'Date: 2026-12-01 | Currency: INR | Payment Terms: Net 30 | Delivery Lead Time: 10 days',
    'Line 1: SS316 High-Pressure Needle Valve 1/2" NPT | Qty: 50 pcs | Unit Rate: 1800 | GST: 18% | Line Total: 90000',
    'Line 2: EPDM Spiral Wound Flange Gasket DN50 | Qty: 100 pcs | Unit Rate: 225 | GST: 18% | Line Total: 22500',
    'Freight & Insurance Charges: INR 3500 extra',
    'Packing & Forwarding: INR 0',
  ].join('\n');

  return {
    id: 'synthetic-benchmark-v1',
    rfq,
    settings,
    supplierId,
    documentName: 'task040-verify-synthetic-quote.txt',
    mimeType: 'text/plain',
    rawEmailText,
    expected: {
      quoteReference: 'SYN-QT-2026-040',
      currency: 'INR',
      leadTimeDays: 10,
      freightCharges: 3500,
      lines: [
        {
          rfqItemId: 'task040-item-1',
          quotedQty: 50,
          quotedUnitRate: 1800,
          taxRatePct: 18,
          expectMathValid: true,
        },
        {
          rfqItemId: 'task040-item-2',
          quotedQty: 100,
          quotedUnitRate: 225,
          taxRatePct: 18,
          expectMathValid: true,
        },
      ],
    },
  };
}

export function createDeterministicSyntheticGeminiGenerator(
  fixture: SyntheticBenchmarkFixture,
  options: { simulateDefects?: boolean } = {}
): GenerateContentFn {
  return async () => {
    if (options.simulateDefects) {
      return {
        text: JSON.stringify({
          quoteReference: '',
          currency: 'XYZ',
          leadTimeDays: -3,
          paymentTerms: null,
          freightCharges: -50,
          packingForwarding: 0,
          otherCharges: 0,
          globalDiscount: 0,
          taxIncludedInRates: false,
          missingFreightWarning: false,
          lines: [
            {
              vendorLineNo: 1,
              rawDescription: 'Unmatched Weird Valve',
              matchedRfqItemId: 'non-existent-id',
              matchStatus: 'matched',
              quotedQty: -10,
              quotedUom: 'pcs',
              uomConversionFactor: 1,
              quotedUnitRate: null,
              discountAmount: 0,
              taxRatePct: 18,
              lineTotalQuoted: 500,
              confidenceScore: 0.4,
              snippet: 'Unmatched Weird Valve',
            },
          ],
        }),
        usageMetadata: {
          promptTokenCount: 412,
          candidatesTokenCount: 145,
          thoughtsTokenCount: 80,
          totalTokenCount: 637,
        },
      };
    }

    return {
      text: JSON.stringify({
        quoteReference: fixture.expected.quoteReference,
        quoteDate: '2026-12-01',
        currency: fixture.expected.currency,
        leadTimeDays: fixture.expected.leadTimeDays,
        paymentTerms: 'Net 30',
        freightCharges: fixture.expected.freightCharges,
        packingForwarding: 0,
        otherCharges: 0,
        globalDiscount: 0,
        taxIncludedInRates: false,
        missingFreightWarning: false,
        freightSnippet: 'Freight & Insurance Charges: INR 3500 extra',
        paymentSnippet: 'Payment Terms: Net 30',
        lines: fixture.expected.lines.map((exp, idx) => {
          const rfqItem = fixture.rfq.items.find((i) => i.id === exp.rfqItemId)!;
          return {
            vendorLineNo: idx + 1,
            rawDescription: rfqItem.description,
            matchedRfqItemId: exp.rfqItemId,
            matchStatus: 'matched',
            quotedQty: exp.quotedQty,
            quotedUom: rfqItem.uom,
            uomConversionFactor: 1,
            quotedUnitRate: exp.quotedUnitRate,
            discountAmount: 0,
            taxRatePct: exp.taxRatePct,
            lineTotalQuoted: exp.quotedQty * exp.quotedUnitRate,
            confidenceScore: 0.98,
            snippet: rfqItem.description,
          };
        }),
      }),
      usageMetadata: {
        promptTokenCount: 520,
        candidatesTokenCount: 210,
        thoughtsTokenCount: 95,
        totalTokenCount: 825,
      },
    };
  };
}

export interface EstimatedTokenCostRange {
  pricingReference: GeminiCostPricingSchedule;
  minUsd: number | null;
  maxUsd: number | null;
  minInr: number | null;
  maxInr: number | null;
  note: string;
}

export function estimateGeminiCallCostRange(
  usage: AiTokenUsageTelemetry,
  schedule: GeminiCostPricingSchedule = REFERENCE_GEMINI_PRICING_SCHEDULE
): EstimatedTokenCostRange {
  if (!usage.usageAvailable || usage.promptTokenCount === null) {
    return {
      pricingReference: schedule,
      minUsd: null,
      maxUsd: null,
      minInr: null,
      maxInr: null,
      note: 'Token usage telemetry unavailable; cost cannot be estimated.',
    };
  }
  const inputCost = (usage.promptTokenCount / 1_000_000) * schedule.inputPerMillionUsd;
  const candidateTokens = usage.candidatesTokenCount ?? 0;
  const thoughtsTokens = usage.thoughtsTokenCount ?? 0;
  const minOutCost = (candidateTokens / 1_000_000) * schedule.outputPerMillionUsd;
  const maxOutCost =
    ((candidateTokens + thoughtsTokens) / 1_000_000) * schedule.outputPerMillionUsd;

  const minUsd = Math.round((inputCost + minOutCost) * 1_000_000) / 1_000_000;
  const maxUsd = Math.round((inputCost + maxOutCost) * 1_000_000) / 1_000_000;
  const minInr = Math.round(minUsd * schedule.usdToInr * 10000) / 10000;
  const maxInr = Math.round(maxUsd * schedule.usdToInr * 10000) / 10000;

  return {
    pricingReference: schedule,
    minUsd,
    maxUsd,
    minInr,
    maxInr,
    note: 'Reference schedule estimate only ($1.50/1M in, $7.50/1M out; range spans thoughts billed inside vs separate from candidates). Confirm against actual Google AI / GCP billing invoice.',
  };
}

export interface GeminiQualityEvaluationResult {
  model: string;
  fixtureId: string;
  liveApiCalled: boolean;
  costVerified: boolean;
  latencyMs: number;
  accuracy: {
    matchedItems: number;
    expectedItems: number;
    itemMatchRate: number;
    headerChecksPassed: number;
    headerChecksTotal: number;
    lineFieldChecksPassed: number;
    lineFieldChecksTotal: number;
    overallFieldAccuracyPct: number;
  };
  missingFields: string[];
  invalidValues: string[];
  tokenUsage: AiTokenUsageTelemetry;
  estimatedCostRange: EstimatedTokenCostRange;
}

function numericNear(a: number | null | undefined, b: number, eps = 0.01): boolean {
  return typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= eps;
}

export function scoreExtractedQuotationQuality(params: {
  quotation: Quotation;
  rawTextCurrencyCheck?: string;
  fixture: SyntheticBenchmarkFixture;
  tokenUsage: AiTokenUsageTelemetry;
  latencyMs: number;
  liveApiCalled: boolean;
}): GeminiQualityEvaluationResult {
  const { quotation, fixture, tokenUsage, latencyMs, liveApiCalled } = params;
  const expected = fixture.expected;
  const missingFields: string[] = [];
  const invalidValues: string[] = [];

  if (!quotation.quoteReference || quotation.quoteReference.startsWith('EXT-')) {
    missingFields.push('quoteReference');
  }
  if (quotation.leadTimeDays === null) {
    missingFields.push('leadTimeDays');
  } else if (quotation.leadTimeDays < 0) {
    invalidValues.push(`leadTimeDays=${quotation.leadTimeDays}`);
  }
  if (!quotation.paymentTerms) {
    missingFields.push('paymentTerms');
  }
  if (quotation.freightCharges < 0) {
    invalidValues.push(`freightCharges=${quotation.freightCharges}`);
  }
  if (quotation.packingForwarding < 0) {
    invalidValues.push(`packingForwarding=${quotation.packingForwarding}`);
  }
  if (quotation.globalDiscount < 0) {
    invalidValues.push(`globalDiscount=${quotation.globalDiscount}`);
  }
  if (quotation.currency !== expected.currency) {
    invalidValues.push(`currency=${quotation.currency} (expected ${expected.currency})`);
  }

  let headerChecksPassed = 0;
  const headerChecksTotal = 4;
  if (quotation.quoteReference === expected.quoteReference) headerChecksPassed += 1;
  if (quotation.currency === expected.currency) headerChecksPassed += 1;
  if (quotation.leadTimeDays === expected.leadTimeDays) headerChecksPassed += 1;
  if (numericNear(quotation.freightCharges, expected.freightCharges, 1)) headerChecksPassed += 1;

  let matchedItems = 0;
  let lineFieldChecksPassed = 0;
  const lineFieldChecksTotal = expected.lines.length * 3; // qty, rate, tax

  for (const expLine of expected.lines) {
    const line = quotation.lines.find((l) => l.rfqItemId === expLine.rfqItemId);
    if (!line || line.matchStatus === 'not_quoted') {
      missingFields.push(`line:${expLine.rfqItemId}`);
      continue;
    }
    matchedItems += 1;
    if (line.quotedQty === null) missingFields.push(`line:${expLine.rfqItemId}.quotedQty`);
    else if (line.quotedQty < 0) invalidValues.push(`line:${expLine.rfqItemId}.quotedQty=${line.quotedQty}`);

    if (line.quotedUnitRate === null) {
      missingFields.push(`line:${expLine.rfqItemId}.quotedUnitRate`);
    } else if (line.quotedUnitRate < 0) {
      invalidValues.push(`line:${expLine.rfqItemId}.quotedUnitRate=${line.quotedUnitRate}`);
    }

    if (numericNear(line.quotedQty, expLine.quotedQty)) lineFieldChecksPassed += 1;
    if (numericNear(line.quotedUnitRate, expLine.quotedUnitRate)) lineFieldChecksPassed += 1;
    if (numericNear(line.taxRatePct, expLine.taxRatePct)) lineFieldChecksPassed += 1;

    if (expLine.expectMathValid && !line.mathValid) {
      invalidValues.push(`line:${expLine.rfqItemId}.mathValid=false`);
    }
  }

  for (const l of quotation.lines) {
    if (l.matchStatus === 'unmapped') {
      invalidValues.push(`unmapped_line:${l.rawDescription}`);
    }
  }

  const totalChecks = headerChecksTotal + lineFieldChecksTotal;
  const passedChecks = headerChecksPassed + lineFieldChecksPassed;
  const overallFieldAccuracyPct =
    totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 1000) / 10 : 0;

  return {
    model: GEMINI_EXTRACTION_MODEL,
    fixtureId: fixture.id,
    liveApiCalled,
    // Strictly never true unless an actual live Gemini API call returned usage telemetry
    costVerified: liveApiCalled && tokenUsage.usageAvailable,
    latencyMs,
    accuracy: {
      matchedItems,
      expectedItems: expected.lines.length,
      itemMatchRate:
        expected.lines.length > 0
          ? Math.round((matchedItems / expected.lines.length) * 1000) / 1000
          : 0,
      headerChecksPassed,
      headerChecksTotal,
      lineFieldChecksPassed,
      lineFieldChecksTotal,
      overallFieldAccuracyPct,
    },
    missingFields,
    invalidValues,
    tokenUsage,
    estimatedCostRange: estimateGeminiCallCostRange(tokenUsage),
  };
}

export async function runGeminiQualityEvaluation(options: {
  fixture?: SyntheticBenchmarkFixture;
  generateContentOverride?: GenerateContentFn;
  timeoutMs?: number;
} = {}): Promise<GeminiQualityEvaluationResult> {
  const fixture = options.fixture ?? createSyntheticGeminiBenchmarkFixture();
  const liveApiCalled = !options.generateContentOverride;
  const startedAt = Date.now();
  const { quotation, tokenUsage } = await extractQuotationWithTelemetry({
    rfq: fixture.rfq,
    supplierId: fixture.supplierId,
    settings: fixture.settings,
    documentName: fixture.documentName,
    mimeType: fixture.mimeType,
    rawEmailText: fixture.rawEmailText,
    skipInlineDataUrl: true,
    generateContentOverride: options.generateContentOverride,
    timeoutMs: options.timeoutMs ?? 45_000,
  });
  const latencyMs = Math.max(0, Date.now() - startedAt);

  return scoreExtractedQuotationQuality({
    quotation,
    fixture,
    tokenUsage,
    latencyMs,
    liveApiCalled,
  });
}
