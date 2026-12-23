import fs from 'fs/promises';
import net from 'net';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  ProductResearchMatchCandidate,
  ProductResearchMeta,
  ProductResearchSource,
} from '../types/orliva.ts';
import { buildProductResearchFingerprint } from '../utils/productLocalization.ts';
import { getOrlivaDataDir } from './dataDir.ts';
import {
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  extractTokenUsageFromResponse,
  getEffectiveGeminiRuntime,
  recordGeminiUsageEvent,
  sanitizeGeminiLogText,
} from './geminiConfigService.ts';

export const PRODUCT_VISION_MODEL = DEFAULT_GEMINI_PRIMARY_MODEL;
export const PRODUCT_FALLBACK_MODEL = DEFAULT_GEMINI_FALLBACK_MODEL;
export const PRODUCT_SEARCH_INTEGRATION = 'Google Search grounding (@google/genai googleSearch tool)';

export type ProductAiErrorCode =
  | 'INVALID_API_KEY'
  | 'MODEL_UNAVAILABLE'
  | 'VISION_INPUT_ERROR'
  | 'SEARCH_INTEGRATION_ERROR'
  | 'NETWORK_TIMEOUT'
  | 'RATE_LIMIT_EXCEEDED'
  | 'PERMISSION_DENIED'
  | 'INVALID_RESPONSE_FORMAT'
  | 'SERVICE_UNAVAILABLE'
  | 'VALIDATION_ERROR';

export type ProductAiStage =
  | 'config'
  | 'image_input'
  | 'vision'
  | 'web_research'
  | 'synthesis'
  | 'translation';

export class ProductAiError extends Error {
  readonly code: ProductAiErrorCode;
  readonly httpStatus: number;
  readonly stage: ProductAiStage;

  constructor(
    code: ProductAiErrorCode,
    httpStatus: number,
    stage: ProductAiStage,
    message: string
  ) {
    super(message);
    this.name = 'ProductAiError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.stage = stage;
  }
}

export interface GenerateProductContentInput {
  nameEn: string;
  titleEn?: string;
  tagsEn?: string[];
  brand?: string;
  category?: string;
  productType?: string;
  size?: string;
  countryOfOrigin?: string;
  keyIngredients?: string;
  targetAudience?: string;
  suitableFor?: string;
  existingNotes?: string;
  existingDescriptionEn?: string;
  action?: 'generate_full' | 'rewrite_en' | 'generate_bn_from_en';
}

export interface GeneratedProductContentPayload {
  nameBn: string;
  titleEn: string;
  titleBn: string;
  tagsEn: string[];
  tagsBn: string[];
  shortDescriptionEn: string;
  shortDescriptionBn: string;
  descriptionEn: string;
  descriptionBn: string;
  aboutProductEn: string;
  aboutProductBn: string;
  benefitsEn: string[];
  benefitsBn: string[];
  featuresEn: string[];
  featuresBn: string[];
  howToUseEn: string;
  whenToUseEn: string;
  recommendedFrequencyEn: string;
  importantNotesEn: string;
  howToUseBn: string;
  whenToUseBn: string;
  recommendedFrequencyBn: string;
  importantNotesBn: string;
  whyChooseThisEn: string;
  whyChooseThisBn: string;
  skinTypeEn: string;
  skinTypeBn: string;
  hairTypeEn: string;
  hairTypeBn: string;
  purposeEn: string;
  purposeBn: string;
  textureEn: string;
  textureBn: string;
  ingredientsEn: string;
  ingredientsBn: string;
  ingredientBenefitsEn: string;
  ingredientBenefitsBn: string;
  seoSummaryEn: string;
  seoSummaryBn: string;
}

export interface TranslateProductFieldsInput {
  direction: 'en_to_bn' | 'bn_to_en';
  name?: string;
  title?: string;
  tags?: string[];
  brand?: string;
  category?: string;
  shortDescription?: string;
  description?: string;
  aboutProduct?: string;
  benefits?: string[];
  features?: string[];
  ingredients?: string;
  ingredientBenefits?: string;
  howToUse?: string;
  whenToUse?: string;
  recommendedFrequency?: string;
  importantNotes?: string;
  whyChooseThis?: string;
  skinType?: string;
  hairType?: string;
  purpose?: string;
  texture?: string;
  seoSummary?: string;
}

export interface TranslatedProductFieldsPayload {
  name: string;
  title: string;
  tags: string[];
  shortDescription: string;
  description: string;
  aboutProduct: string;
  benefits: string[];
  features: string[];
  ingredients: string;
  ingredientBenefits: string;
  howToUse: string;
  whenToUse: string;
  recommendedFrequency: string;
  importantNotes: string;
  whyChooseThis: string;
  skinType: string;
  hairType: string;
  purpose: string;
  texture: string;
  seoSummary: string;
}

export interface ResearchProductInput {
  productId?: string;
  nameEn: string;
  imageUrl?: string;
  imageStoragePath?: string;
  galleryImages?: string[];
  brand?: string;
  category?: string;
  productType?: string;
  size?: string;
  countryOfOrigin?: string;
  titleEn?: string;
  tagsEn?: string[];
  selectedMatchCandidate?: ProductResearchMatchCandidate;
  refineInstructions?: string;
  existingDraftForRefine?: Partial<GeneratedProductContentPayload>;
  mode?: 'research_and_generate' | 'regenerate' | 'refine';
  fingerprint?: string;
}

export interface ResearchProductResponsePayload {
  productId: string;
  fingerprint: string;
  content: GeneratedProductContentPayload;
  researchMeta: ProductResearchMeta;
}

interface VisionExtractionResult {
  imageClarity: 'clear' | 'partially_clear' | 'unclear';
  unclearImageReason: string;
  detectedBrand: string;
  detectedProductName: string;
  detectedVariant: string;
  detectedProductType: string;
  detectedSize: string;
  visiblePackagingText: string;
  visibleIngredients: string;
  visibleManufacturerOrOrigin: string;
  visualSummary: string;
  visualMismatchWithAdminInput: boolean;
  mismatchExplanation: string;
}

interface ResolvedImagePart {
  mimeType: string;
  data: string;
  sourceKind: 'firebase_storage' | 'data_uri' | 'remote_https' | 'local_asset';
}

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_LOCAL_ASSET_DIRS = [
  path.resolve(process.cwd(), 'src/assets'),
  path.resolve(process.cwd(), 'public'),
  getOrlivaDataDir(),
];

const modelDailyQuotaCooldownUntil = new Map<string, number>();
let searchGroundingCooldownUntil = 0;

function getGeminiRuntimeClient(): {
  ai: GoogleGenAI;
  primaryModel: string;
  fallbackModel: string;
  apiKey: string;
} {
  const runtime = getEffectiveGeminiRuntime();
  if (!runtime.enabled) {
    throw new ProductAiError(
      'PERMISSION_DENIED',
      403,
      'config',
      'Gemini AI is disabled in Admin Panel → Settings → Gemini AI Configuration. Manual product entry remains available.'
    );
  }
  const apiKey = runtime.apiKey;
  if (!apiKey) {
    throw new ProductAiError(
      'INVALID_API_KEY',
      503,
      'config',
      'Gemini API key is not configured on the server. Set GEMINI_API_KEY in server .env or save an encrypted API key in Admin Panel → Settings → Gemini AI Configuration.'
    );
  }
  return {
    ai: new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 55_000,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }),
    primaryModel: runtime.model || PRODUCT_VISION_MODEL,
    fallbackModel: runtime.fallbackModel || PRODUCT_FALLBACK_MODEL,
    apiKey,
  };
}

function getGeminiErrorStatusCode(err: unknown): number {
  if (!err || typeof err !== 'object') return 0;
  const obj = err as Record<string, unknown>;
  if (typeof obj.status === 'number') return obj.status;
  if (typeof obj.code === 'number') return obj.code;
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('"code":400') || msg.includes('INVALID_ARGUMENT')) return 400;
  if (msg.includes('"code":401') || msg.includes('UNAUTHENTICATED') || msg.includes('API_KEY_INVALID')) return 401;
  if (msg.includes('"code":403') || msg.includes('PERMISSION_DENIED')) return 403;
  if (msg.includes('"code":404') || msg.includes('NOT_FOUND')) return 404;
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('"code":503') || msg.includes('UNAVAILABLE')) return 503;
  if (msg.includes('"code":504') || msg.includes('DEADLINE_EXCEEDED')) return 504;
  return 0;
}

function isDailyFreeTierQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('GenerateRequestsPerDayPerProjectPerModel-FreeTier') ||
    msg.includes('requests per day limit exceeded') ||
    msg.includes('free_tier_requests')
  );
}

function isTransientOrQuotaGeminiError(err: unknown): boolean {
  const status = getGeminiErrorStatusCode(err);
  return status === 429 || status === 503 || status === 504;
}

export function classifyProductAiError(err: unknown, stage: ProductAiStage = 'synthesis'): ProductAiError {
  if (err instanceof ProductAiError) return err;
  const status = getGeminiErrorStatusCode(err);
  const rawMsg = err instanceof Error ? err.message : String(err || 'Unknown AI service error');
  const msg = sanitizeGeminiLogText(rawMsg);
  const lower = msg.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('missing gemini_api_key') ||
    status === 401
  ) {
    return new ProductAiError(
      'INVALID_API_KEY',
      401,
      stage,
      'Invalid or unauthorized Gemini API key. Verify GEMINI_API_KEY in server .env or replace the key in Admin Panel → Settings → Gemini AI Configuration.'
    );
  }
  if (status === 403 || lower.includes('permission_denied')) {
    return new ProductAiError(
      'PERMISSION_DENIED',
      403,
      stage,
      'Gemini API permission denied for this model or project. Check API enablement and billing permissions.'
    );
  }
  if (status === 404 || lower.includes('is no longer available') || lower.includes('not_found')) {
    return new ProductAiError(
      'MODEL_UNAVAILABLE',
      502,
      stage,
      `Selected Gemini model is unavailable for this API key (${stage} stage). Try switching the model in Settings → Gemini AI Configuration.`
    );
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    const daily = isDailyFreeTierQuotaError(err);
    return new ProductAiError(
      'RATE_LIMIT_EXCEEDED',
      429,
      stage,
      daily
        ? 'Gemini free-tier daily request quota reached (429 RESOURCE_EXHAUSTED). Replace with a billing-enabled Gemini API key in Settings → Gemini AI Configuration or wait for quota reset.'
        : 'Gemini API rate limit temporarily exceeded (429). Wait a few seconds and retry.'
    );
  }
  if (status === 503 || lower.includes('high demand') || lower.includes('unavailable')) {
    return new ProductAiError(
      'SERVICE_UNAVAILABLE',
      503,
      stage,
      'Gemini AI service is experiencing a temporary demand spike (503). Please retry in a few seconds.'
    );
  }
  if (
    status === 504 ||
    lower.includes('abort') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('etimedout') ||
    lower.includes('deadline_exceeded')
  ) {
    return new ProductAiError(
      'NETWORK_TIMEOUT',
      504,
      stage,
      `Network timeout while waiting for Gemini AI (${stage} stage). Please retry.`
    );
  }
  if (err instanceof SyntaxError || lower.includes('json')) {
    return new ProductAiError(
      'INVALID_RESPONSE_FORMAT',
      502,
      stage,
      `Gemini AI returned an unreadable response format during the ${stage} stage. Please retry.`
    );
  }
  if (stage === 'vision' && (status === 400 || lower.includes('image') || lower.includes('inline'))) {
    return new ProductAiError(
      'VISION_INPUT_ERROR',
      400,
      'vision',
      `Gemini Vision rejected the product image input: ${msg.slice(0, 220)}`
    );
  }
  return new ProductAiError(
    'SERVICE_UNAVAILABLE',
    502,
    stage,
    `AI ${stage.replace('_', ' ')} failed: ${msg.slice(0, 260)}`
  );
}

function parseGeminiJsonResponse(rawText: string | undefined, stage: ProductAiStage): Record<string, unknown> {
  const cleaned = safeCleanString(rawText);
  if (!cleaned) {
    throw new ProductAiError(
      'INVALID_RESPONSE_FORMAT',
      502,
      stage,
      `Gemini AI returned an empty response during the ${stage.replace('_', ' ')} stage.`
    );
  }
  // Strip optional ```json ... ``` markdown code fences if emitted
  const unfenced = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(unfenced) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new SyntaxError('Expected JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(unfenced.slice(firstBrace, lastBrace + 1)) as unknown;
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        // Fall through to structured error
      }
    }
    throw new ProductAiError(
      'INVALID_RESPONSE_FORMAT',
      502,
      stage,
      `Gemini AI returned invalid JSON during the ${stage.replace('_', ' ')} stage. Please retry.`
    );
  }
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiWithRetry<T>(params: {
  invoke: (model: string) => Promise<T>;
  stage: ProductAiStage;
  primaryModel?: string;
  fallbackModel?: string;
}): Promise<{ result: T; modelUsed: string }> {
  const configured = getEffectiveGeminiRuntime();
  const primary = params.primaryModel || configured.model || PRODUCT_VISION_MODEL;
  const fallback = params.fallbackModel || configured.fallbackModel || PRODUCT_FALLBACK_MODEL;
  const candidates = Array.from(new Set([primary, fallback].filter(Boolean)));
  const now = Date.now();
  const activeModels = candidates.filter((m) => (modelDailyQuotaCooldownUntil.get(m) || 0) <= now);
  // Skip known daily-quota-exhausted models unless all candidates are exhausted
  const ordered = activeModels.length > 0 ? activeModels : candidates;

  let lastError: unknown;
  let lastTriedModel = primary;
  let cooldownUntilMs: number | undefined;

  for (let mIdx = 0; mIdx < ordered.length; mIdx += 1) {
    const model = ordered[mIdx];
    lastTriedModel = model;
    const maxAttempts = mIdx === 0 ? 4 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        const result = await params.invoke(model);
        modelDailyQuotaCooldownUntil.delete(model);
        recordGeminiUsageEvent({
          ok: true,
          modelUsed: model,
          usageMetadata: extractTokenUsageFromResponse(result),
        });
        return { result, modelUsed: model };
      } catch (err) {
        lastError = err;
        const status = getGeminiErrorStatusCode(err);

        // Immediately fail on auth/permission/bad-request errors that won't resolve on retry
        if (status === 401 || status === 403 || status === 400) {
          const classified = classifyProductAiError(err, params.stage);
          recordGeminiUsageEvent({
            ok: false,
            modelUsed: model,
            errorCode: classified.code,
            errorMessage: classified.message,
          });
          throw classified;
        }

        // Daily free-tier quota exhausted for this model: record cooldown and skip immediately
        if (status === 429 && isDailyFreeTierQuotaError(err)) {
          cooldownUntilMs = Date.now() + 15 * 60_000;
          modelDailyQuotaCooldownUntil.set(model, cooldownUntilMs);
          break;
        }

        // Model unavailable (404): immediately move to next model
        if (status === 404) {
          break;
        }

        // Transient 503/504/429 burst rate-limit: brief backoff before retrying
        if (isTransientOrQuotaGeminiError(err) && attempt + 1 < maxAttempts) {
          await waitMs(700 * (attempt + 1));
          continue;
        }

        break;
      }
    }
  }

  const classified = classifyProductAiError(lastError, params.stage);
  recordGeminiUsageEvent({
    ok: false,
    modelUsed: lastTriedModel,
    errorCode: classified.code,
    errorMessage: classified.message,
    cooldownUntilMs,
  });
  throw classified;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 6500): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ORLIVA-Product-Research/1.0 (+https://orliva.com)',
      },
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPublicWebProductResearch(params: {
  nameEn: string;
  brand?: string;
  variant?: string;
  category?: string;
}): Promise<{
  dossier: string;
  sourceUrls: ProductResearchSource[];
  searchQueries: string[];
}> {
  const normalizeToken = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  const cleanName = safeCleanString(params.nameEn);
  const cleanBrand = safeCleanString(params.brand);
  const normBrand = normalizeToken(cleanBrand);
  const brandWords = normBrand.split(' ').filter((w) => w.length >= 3);
  const nameWords = normalizeToken(cleanName)
    .split(' ')
    .filter((w) => w.length >= 3);

  const obfQueryPrimary = [cleanBrand, cleanName].filter(Boolean).join(' ').trim();
  const obfQueryShort = [cleanBrand, cleanName.split(/\s+/).slice(0, 3).join(' ')].filter(Boolean).join(' ').trim();
  const wikiQueries = Array.from(
    new Set(
      [
        cleanBrand ? `${cleanBrand} cosmetics skincare` : '',
        cleanBrand,
        obfQueryPrimary,
      ]
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    )
  ).slice(0, 2);

  const searchQueries: string[] = [];
  if (obfQueryPrimary) searchQueries.push(`OpenBeautyFacts: ${obfQueryPrimary}`);
  for (const wq of wikiQueries) searchQueries.push(`Wikipedia: ${wq}`);

  const matchesBrandIfGiven = (prodBrand: string, prodName: string): boolean => {
    if (!normBrand) return true;
    const hay = `${normalizeToken(prodBrand)} ${normalizeToken(prodName)}`;
    if (hay.includes(normBrand)) return true;
    return brandWords.length > 0 && brandWords.some((w) => hay.includes(w));
  };

  const obfPromise = (async () => {
    for (const q of Array.from(new Set([obfQueryPrimary, obfQueryShort].filter(Boolean)))) {
      const url = `https://world.openbeautyfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(
        q
      )}&search_simple=1&action=process&json=1&page_size=8`;
      const data = (await fetchJsonWithTimeout(url)) as {
        products?: Array<Record<string, unknown>>;
      } | null;
      const products = Array.isArray(data?.products) ? data!.products : [];
      const brandMatched = products.filter((prod) =>
        matchesBrandIfGiven(
          safeCleanString(prod.brands),
          safeCleanString(prod.product_name || prod.product_name_en)
        )
      );
      if (brandMatched.length > 0) return brandMatched;
    }
    return [];
  })();

  const wikiPromise = Promise.all(
    wikiQueries.map(async (wq) => {
      const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        wq
      )}&format=json&srlimit=3`;
      const sData = (await fetchJsonWithTimeout(searchUrl)) as {
        query?: { search?: Array<{ title?: string; snippet?: string }> };
      } | null;
      const hits = Array.isArray(sData?.query?.search) ? sData!.query!.search! : [];
      const relevantHit = hits.find((h) => {
        const titleNorm = normalizeToken(h.title || '');
        const snippetNorm = normalizeToken((h.snippet || '').replace(/<[^>]+>/g, ''));
        const combined = `${titleNorm} ${snippetNorm}`;
        const matchesBrand = brandWords.length > 0 && brandWords.some((w) => combined.includes(w));
        const matchesName = nameWords.length > 0 && nameWords.some((w) => titleNorm.includes(w));
        return matchesBrand || matchesName;
      });
      if (!relevantHit?.title) return null;
      const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        relevantHit.title.replace(/\s+/g, '_')
      )}`;
      const summary = (await fetchJsonWithTimeout(summaryUrl)) as {
        title?: string;
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
      } | null;
      const extract = safeCleanString(summary?.extract || relevantHit.snippet?.replace(/<[^>]+>/g, ''));
      const extractNorm = normalizeToken(`${summary?.title || relevantHit.title} ${extract}`);
      const stillRelevant =
        (brandWords.length > 0 && brandWords.some((w) => extractNorm.includes(w))) ||
        (nameWords.length > 0 && nameWords.some((w) => extractNorm.includes(w)));
      if (!stillRelevant) return null;

      const pageUrl =
        summary?.content_urls?.desktop?.page ||
        `https://en.wikipedia.org/wiki/${encodeURIComponent(relevantHit.title.replace(/\s+/g, '_'))}`;
      return {
        title: summary?.title || relevantHit.title,
        extract,
        url: pageUrl,
      };
    })
  );

  const [obfProducts, wikiResults] = await Promise.all([obfPromise, wikiPromise]);

  const sourceUrls: ProductResearchSource[] = [];
  const seenUrls = new Set<string>();
  const addSource = (title: string, url: string) => {
    if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) return;
    seenUrls.add(url);
    sourceUrls.push({ title: title || url, url });
  };

  const dossierLines: string[] = [];

  if (obfProducts.length > 0) {
    dossierLines.push('Verified Open Beauty Facts Catalog Matches:');
    for (const prod of obfProducts.slice(0, 3)) {
      const pName = safeCleanString(prod.product_name || prod.product_name_en);
      const pBrand = safeCleanString(prod.brands);
      const pCode = safeCleanString(prod.code);
      const pUrl =
        safeCleanString(prod.url) ||
        (pCode ? `https://world.openbeautyfacts.org/product/${encodeURIComponent(pCode)}` : '');
      const mfg = safeCleanString(prod.manufacturing_places || prod.origins);
      const countriesSold = safeCleanString(prod.countries);
      const ing = safeCleanString(prod.ingredients_text_en || prod.ingredients_text);
      const qty = safeCleanString(prod.quantity);
      if (pName || pBrand) {
        dossierLines.push(
          `- Product: ${pName || 'Unnamed'} | Brand: ${pBrand || 'Unlisted'}${qty ? ` | Size: ${qty}` : ''}${
            mfg ? ` | Country of Manufacture / Manufacturing Places: ${mfg}` : ' | Country of Manufacture: Not Verified in record'
          }${countriesSold ? ` | Retail/Distribution Countries Listed: ${countriesSold} (retail country only, NOT manufacturing origin)` : ''}${
            ing ? ` | Verified Ingredients (INCI): ${ing.slice(0, 900)}` : ' | Ingredients: Not listed in record'
          }`
        );
        if (pUrl) {
          addSource(`Open Beauty Facts — ${[pBrand, pName].filter(Boolean).join(' ')}`, pUrl);
        }
      }
    }
  }

  const validWiki = wikiResults.filter((w): w is NonNullable<typeof w> => Boolean(w && w.extract));
  if (validWiki.length > 0) {
    dossierLines.push('', 'Verified Wikipedia Reference Summaries (Brand / Product Context):');
    for (const w of validWiki) {
      dossierLines.push(`- ${w.title}: ${w.extract.slice(0, 650)}`);
      addSource(`Wikipedia — ${w.title}`, w.url);
    }
  }

  return {
    dossier: dossierLines.join('\n'),
    sourceUrls: sourceUrls.slice(0, 8),
    searchQueries,
  };
}

function safeCleanString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function safeCleanArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
}

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }

  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const octets = lower.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n))) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  } else if (ipVersion === 6) {
    if (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:169.254.') ||
      lower.startsWith('::ffff:192.168.')
    ) {
      return true;
    }
  }
  return false;
}

function guessMimeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'image/gif';
  return null;
}

export async function resolveImageForVision(rawUrl: string): Promise<ResolvedImagePart> {
  let url = safeCleanString(rawUrl);
  if (!url) {
    throw new ProductAiError(
      'VISION_INPUT_ERROR',
      400,
      'image_input',
      'A product image is required for multimodal visual recognition.'
    );
  }

  if (url.startsWith('blob:')) {
    throw new ProductAiError(
      'VISION_INPUT_ERROR',
      400,
      'image_input',
      'Browser temporary blob: image URLs cannot be read by the server. Wait for the cloud upload to finish or re-upload the product image and retry.'
    );
  }

  // Normalize Firebase Storage gs://bucket/path references into HTTPS media URLs
  if (url.startsWith('gs://')) {
    const withoutScheme = url.slice('gs://'.length);
    const slashIdx = withoutScheme.indexOf('/');
    if (slashIdx <= 0 || slashIdx >= withoutScheme.length - 1) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Invalid Firebase Storage gs:// reference. Re-upload the product image and retry.'
      );
    }
    const bucket = withoutScheme.slice(0, slashIdx).trim();
    const objectPath = withoutScheme.slice(slashIdx + 1).replace(/^\/+/, '');
    if (!/^[a-z0-9._-]+$/i.test(bucket) || !objectPath) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Invalid Firebase Storage bucket or object path. Re-upload the product image and retry.'
      );
    }
    url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(objectPath)}?alt=media`;
  }

  // 1. Base64 data URI (Firestore cloud-persisted product image or direct browser upload)
  if (url.startsWith('data:')) {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif))(?:;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i.exec(url);
    if (!match) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Unsupported product image format. Upload a JPEG, PNG, or WebP image.'
      );
    }
    const declaredMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64Data = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.byteLength <= 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Product image exceeds the 6MB multimodal inspection limit or is empty.'
      );
    }
    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Uploaded image data does not contain valid JPEG, PNG, WebP, or GIF image bytes. Re-upload the product image.'
      );
    }
    return {
      mimeType: detectedMime || declaredMime,
      data: buffer.toString('base64'),
      sourceKind: 'data_uri',
    };
  }

  // 2. Local project asset or persistent server media path (/api/media/public/..., /api/uploads/media/..., /src/assets/..., /public/..., /assets/..., /uploads/...)
  if (url.startsWith('/')) {
    const cleanPath = url.split('?')[0].split('#')[0];

    // Safe resolution for persistent /api/media/public/<folder>/<filename> files under ORLIVA_DATA_DIR
    if (cleanPath.startsWith('/api/media/public/')) {
      const rest = cleanPath.slice('/api/media/public/'.length);
      const parts = rest.split('/');
      if (parts.length !== 2) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          `Invalid media path (${cleanPath}).`
        );
      }
      const [folder, filename] = parts;
      const allowedFolders = new Set(['products', 'categories', 'branding', 'favicon', 'hero', 'banners', 'campaigns', 'landing']);
      if (!allowedFolders.has(folder) || !/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|gif)$/i.test(filename)) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          `Invalid persistent media path (${cleanPath}).`
        );
      }
      const publicFolderDir = path.resolve(getOrlivaDataDir(), 'public', folder);
      const resolvedPublic = path.resolve(publicFolderDir, filename);
      if (!resolvedPublic.startsWith(`${publicFolderDir}${path.sep}`)) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Restricted media path detected.'
        );
      }
      const stat = await fs.stat(resolvedPublic).catch(() => null);
      if (!stat || !stat.isFile()) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          `Stored product image (${cleanPath}) could not be found in persistent media storage. Please re-upload the image.`
        );
      }
      if (stat.size <= 0 || stat.size > MAX_IMAGE_BYTES) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Stored product image exceeds the 6MB multimodal limit. Please upload a smaller image.'
        );
      }
      const buffer = await fs.readFile(resolvedPublic);
      const detectedMime = detectImageMimeFromMagicBytes(buffer);
      if (!detectedMime) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Stored product image is not a valid JPEG, PNG, or WebP image.'
        );
      }
      return {
        mimeType: detectedMime,
        data: buffer.toString('base64'),
        sourceKind: 'local_asset',
      };
    }

    // Backward-compatible safe resolution for legacy /api/uploads/media/<filename> references
    if (cleanPath.startsWith('/api/uploads/media/')) {
      const legacyName = cleanPath.slice('/api/uploads/media/'.length);
      if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|gif)$/i.test(legacyName)) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          `Invalid legacy media path (${cleanPath}). Please click "Re-upload Image" to store this product image in permanent storage.`
        );
      }
      const mediaDir = path.resolve(getOrlivaDataDir(), 'media');
      const resolvedLegacy = path.resolve(mediaDir, legacyName);
      if (!resolvedLegacy.startsWith(`${mediaDir}${path.sep}`)) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Restricted media path detected. Please re-upload the product image.'
        );
      }
      const stat = await fs.stat(resolvedLegacy).catch(() => null);
      if (!stat || !stat.isFile()) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          `Legacy local product image (${cleanPath}) is no longer on the server. Click "Re-upload Image" on this product to save it permanently to cloud storage, then retry AI Research.`
        );
      }
      if (stat.size <= 0 || stat.size > MAX_IMAGE_BYTES) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Legacy product image file is empty or exceeds the 6MB multimodal limit. Please re-upload the image.'
        );
      }
      const buffer = await fs.readFile(resolvedLegacy);
      const detectedMime = detectImageMimeFromMagicBytes(buffer);
      if (!detectedMime) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Legacy product image file is corrupted or unsupported. Click "Re-upload Image" and retry.'
        );
      }
      return {
        mimeType: detectedMime || guessMimeFromExt(resolvedLegacy),
        data: buffer.toString('base64'),
        sourceKind: 'local_asset',
      };
    }

    const relPath = cleanPath.replace(/^\/+/, '');
    const candidatePaths = [path.resolve(process.cwd(), relPath)];
    if (relPath.startsWith('assets/')) {
      candidatePaths.push(path.resolve(process.cwd(), 'public', relPath));
    }

    let resolvedFile = '';
    for (const candidate of candidatePaths) {
      const isInsideAllowedDir = ALLOWED_LOCAL_ASSET_DIRS.some(
        (dir) => candidate === dir || candidate.startsWith(`${dir}${path.sep}`)
      );
      if (!isInsideAllowedDir) continue;
      const stat = await fs.stat(candidate).catch(() => null);
      if (stat && stat.isFile()) {
        if (stat.size <= 0 || stat.size > MAX_IMAGE_BYTES) {
          throw new ProductAiError(
            'VISION_INPUT_ERROR',
            400,
            'image_input',
            'Local product image file is empty or exceeds the 6MB multimodal limit.'
          );
        }
        resolvedFile = candidate;
        break;
      }
    }

    if (!resolvedFile) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        `Product image could not be found at ${cleanPath}. Click "Re-upload Image" to store it permanently in cloud storage, then retry.`
      );
    }

    const buffer = await fs.readFile(resolvedFile);
    const detectedMime = detectImageMimeFromMagicBytes(buffer);
    if (!detectedMime) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Local product image file is not a valid JPEG, PNG, or WebP image. Please re-upload.'
      );
    }
    return {
      mimeType: detectedMime || guessMimeFromExt(resolvedFile),
      data: buffer.toString('base64'),
      sourceKind: 'local_asset',
    };
  }

  // 3. Remote HTTP/HTTPS URL (including Firebase Storage download URLs) with strict SSRF checks
  let currentUrl: URL;
  try {
    currentUrl = new URL(url);
  } catch {
    throw new ProductAiError('VISION_INPUT_ERROR', 400, 'image_input', 'Product image URL is malformed.');
  }

  const isFirebaseStorageHost =
    currentUrl.hostname === 'firebasestorage.googleapis.com' ||
    currentUrl.hostname === 'storage.googleapis.com' ||
    currentUrl.hostname.endsWith('.firebasestorage.app');

  for (let hop = 0; hop < 3; hop += 1) {
    if (currentUrl.protocol !== 'https:' && currentUrl.protocol !== 'http:') {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Only HTTP/HTTPS image URLs are allowed for visual analysis.'
      );
    }
    if (isPrivateOrBlockedHostname(currentUrl.hostname)) {
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        'Product image URL points to a restricted local/private address.'
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14_000);
    try {
      const resp = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
          'User-Agent': 'orliva-store-server/1.0',
        },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location) {
          throw new ProductAiError(
            'VISION_INPUT_ERROR',
            400,
            'image_input',
            'Product image URL returned an empty redirect.'
          );
        }
        currentUrl = new URL(location, currentUrl);
        continue;
      }

      if (!resp.ok) {
        const hint =
          resp.status === 401 || resp.status === 403
            ? ' Firebase Storage read permissions blocked access — verify Storage rules allow public product image reads or re-upload the image.'
            : resp.status === 404
              ? ' The stored image object no longer exists — click "Re-upload Image" and retry.'
              : '';
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          `Unable to retrieve product image from ${isFirebaseStorageHost ? 'Firebase Storage' : 'image URL'} (HTTP ${resp.status}).${hint}`
        );
      }

      const contentLength = Number(resp.headers.get('content-length') || 0);
      if (contentLength > MAX_IMAGE_BYTES) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Remote product image exceeds the 6MB multimodal size limit.'
        );
      }

      const arrayBuf = await resp.arrayBuffer();
      if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_IMAGE_BYTES) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          'Downloaded product image is empty or exceeds 6MB.'
        );
      }

      const buffer = Buffer.from(arrayBuf);
      const headerMime = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const detectedMime = detectImageMimeFromMagicBytes(buffer);
      const effectiveMime =
        detectedMime ||
        (headerMime.startsWith('image/')
          ? headerMime === 'image/jpg'
            ? 'image/jpeg'
            : headerMime
          : '');

      if (!effectiveMime || !/^image\/(jpeg|png|webp|gif)$/.test(effectiveMime)) {
        throw new ProductAiError(
          'VISION_INPUT_ERROR',
          400,
          'image_input',
          `Product image URL did not return a supported JPEG, PNG, or WebP image (received ${headerMime || 'unknown content-type'}).`
        );
      }

      return {
        mimeType: effectiveMime,
        data: buffer.toString('base64'),
        sourceKind: isFirebaseStorageHost ? 'firebase_storage' : 'remote_https',
      };
    } catch (err) {
      if (err instanceof ProductAiError) throw err;
      const errMsg = err instanceof Error ? err.message : 'Network error';
      if ((err as { name?: string })?.name === 'AbortError') {
        throw new ProductAiError(
          'NETWORK_TIMEOUT',
          504,
          'image_input',
          'Timed out downloading the product image (14s). Check network connectivity or re-upload the image.'
        );
      }
      throw new ProductAiError(
        'VISION_INPUT_ERROR',
        400,
        'image_input',
        `Could not download product image URL: ${errMsg}`
      );
    } finally {
      clearTimeout(timer);
    }
  }

  throw new ProductAiError(
    'VISION_INPUT_ERROR',
    400,
    'image_input',
    'Too many redirects while loading product image URL.'
  );
}

async function analyzeProductImageWithVision(
  ai: GoogleGenAI,
  imageParts: ResolvedImagePart[],
  input: ResearchProductInput
): Promise<{ vision: VisionExtractionResult; modelUsed: string }> {
  const adminHints = [
    `Admin Entered Product Name (EN): ${safeCleanString(input.nameEn)}`,
    input.brand ? `Admin Entered Brand: ${safeCleanString(input.brand)}` : '',
    input.category ? `Admin Selected Category: ${safeCleanString(input.category)}` : '',
    input.size ? `Admin Entered Size/Volume: ${safeCleanString(input.size)}` : '',
    input.countryOfOrigin ? `Admin Entered Country: ${safeCleanString(input.countryOfOrigin)}` : '',
    input.titleEn ? `Admin Entered Title: ${safeCleanString(input.titleEn)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const contentsPayload = [
    ...imageParts.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.data,
      },
    })),
    {
      text: [
        'Inspect the attached product image(s) carefully like a Senior Cosmetics & Product Verification Analyst.',
        'Extract strictly what is visibly printed or clearly shown on the packaging/bottle/container.',
        'Do NOT assume or hallucinate unprinted ingredients, brands, or countries.',
        '',
        'Admin Reference Inputs (compare with the image to detect mismatches):',
        adminHints,
        '',
        'Mismatch rule:',
        '- Set visualMismatchWithAdminInput = true ONLY if the image clearly shows a DIFFERENT recognizable brand or a completely different product/category than the Admin Reference Inputs (e.g., Admin wrote "Vitamin C Serum" but image clearly shows "Hair Shampoo" or a rival brand).',
        '- If packaging is minimalist/unbranded studio photography without conflicting text, set visualMismatchWithAdminInput = false and note imageClarity appropriately.',
        '- Set imageClarity = "unclear" ONLY if the photo is too blurry, blank, corrupt, or non-product to tell what kind of item it is.',
      ].join('\n'),
    },
  ];

  const { result: response, modelUsed } = await callGeminiWithRetry({
    stage: 'vision',
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: contentsPayload,
        config: {
          systemInstruction:
            'You are a multimodal e-commerce product vision analyst. Extract exact visible text, brand, variant, size, packaging claims, ingredients if legible, and country/manufacturer markings from the image. Return strictly valid JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              imageClarity: { type: Type.STRING, enum: ['clear', 'partially_clear', 'unclear'] },
              unclearImageReason: { type: Type.STRING },
              detectedBrand: { type: Type.STRING },
              detectedProductName: { type: Type.STRING },
              detectedVariant: { type: Type.STRING },
              detectedProductType: { type: Type.STRING },
              detectedSize: { type: Type.STRING },
              visiblePackagingText: { type: Type.STRING },
              visibleIngredients: { type: Type.STRING },
              visibleManufacturerOrOrigin: { type: Type.STRING },
              visualSummary: { type: Type.STRING },
              visualMismatchWithAdminInput: { type: Type.BOOLEAN },
              mismatchExplanation: { type: Type.STRING },
            },
            required: [
              'imageClarity',
              'detectedBrand',
              'detectedProductName',
              'visualSummary',
              'visualMismatchWithAdminInput',
            ],
          },
        },
      }),
  });

  const parsed = parseGeminiJsonResponse(response.text, 'vision');
  const clarity =
    parsed.imageClarity === 'clear' ||
    parsed.imageClarity === 'partially_clear' ||
    parsed.imageClarity === 'unclear'
      ? parsed.imageClarity
      : 'partially_clear';

  return {
    modelUsed,
    vision: {
      imageClarity: clarity,
      unclearImageReason: safeCleanString(parsed.unclearImageReason),
      detectedBrand: safeCleanString(parsed.detectedBrand),
      detectedProductName: safeCleanString(parsed.detectedProductName),
      detectedVariant: safeCleanString(parsed.detectedVariant),
      detectedProductType: safeCleanString(parsed.detectedProductType),
      detectedSize: safeCleanString(parsed.detectedSize),
      visiblePackagingText: safeCleanString(parsed.visiblePackagingText),
      visibleIngredients: safeCleanString(parsed.visibleIngredients),
      visibleManufacturerOrOrigin: safeCleanString(parsed.visibleManufacturerOrOrigin),
      visualSummary: safeCleanString(parsed.visualSummary),
      visualMismatchWithAdminInput: Boolean(parsed.visualMismatchWithAdminInput),
      mismatchExplanation: safeCleanString(parsed.mismatchExplanation),
    },
  };
}

function extractGroundingSources(response: unknown): {
  sourceUrls: ProductResearchSource[];
  searchQueries: string[];
} {
  const candidates = (response as { candidates?: Array<Record<string, unknown>> })?.candidates;
  const gm = candidates?.[0]?.groundingMetadata as
    | {
        webSearchQueries?: unknown;
        groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      }
    | undefined;

  const searchQueries = Array.isArray(gm?.webSearchQueries)
    ? gm!.webSearchQueries
        .map((q) => (typeof q === 'string' ? q.trim() : ''))
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const seen = new Set<string>();
  const sourceUrls: ProductResearchSource[] = [];

  if (Array.isArray(gm?.groundingChunks)) {
    for (const chunk of gm.groundingChunks) {
      const uri = typeof chunk?.web?.uri === 'string' ? chunk.web.uri.trim() : '';
      const title = typeof chunk?.web?.title === 'string' ? chunk.web.title.trim() : '';
      if (!uri || !/^https?:\/\//i.test(uri)) continue;
      if (seen.has(uri)) continue;
      seen.add(uri);
      sourceUrls.push({
        title: title || uri,
        url: uri,
      });
      if (sourceUrls.length >= 10) break;
    }
  }

  return { sourceUrls, searchQueries };
}

async function researchProductOnlineWithSearch(
  ai: GoogleGenAI,
  input: ResearchProductInput,
  vision: VisionExtractionResult
): Promise<{
  researchDossier: string;
  sourceUrls: ProductResearchSource[];
  searchQueries: string[];
  searchIntegrationUsed: string;
  searchStatus: 'google_search_grounded' | 'public_web_fallback' | 'vision_only_search_failed';
  searchWarning?: string;
  searchModelUsed?: string;
}> {
  const selected = input.selectedMatchCandidate;
  const identityLines = [
    `Primary English Product Name: ${safeCleanString(input.nameEn)}`,
    selected
      ? `Admin Confirmed Specific Match: ${selected.brand} — ${selected.productName}${selected.variant ? ` (${selected.variant})` : ''}${selected.size ? ` [${selected.size}]` : ''}`
      : '',
    input.brand ? `Admin Brand Input: ${safeCleanString(input.brand)}` : '',
    input.category ? `Admin Category: ${safeCleanString(input.category)}` : '',
    input.productType ? `Product Type: ${safeCleanString(input.productType)}` : '',
    input.size ? `Size/Volume: ${safeCleanString(input.size)}` : '',
    input.countryOfOrigin ? `Admin Country Note: ${safeCleanString(input.countryOfOrigin)}` : '',
    input.titleEn ? `Subtitle/Title: ${safeCleanString(input.titleEn)}` : '',
    input.tagsEn?.length ? `Tags: ${input.tagsEn.join(', ')}` : '',
    '',
    'Multimodal Packaging Vision Findings:',
    `- Vision Brand: ${vision.detectedBrand || 'Not visibly printed'}`,
    `- Vision Product Name: ${vision.detectedProductName || 'Not visibly printed'}`,
    vision.detectedVariant ? `- Vision Variant: ${vision.detectedVariant}` : '',
    vision.detectedSize ? `- Vision Size: ${vision.detectedSize}` : '',
    vision.visiblePackagingText ? `- Packaging Claims/Text: ${vision.visiblePackagingText}` : '',
    vision.visibleIngredients ? `- Ingredients Visible on Packaging: ${vision.visibleIngredients}` : '',
    vision.visibleManufacturerOrOrigin
      ? `- Manufacturer/Origin Printed on Packaging: ${vision.visibleManufacturerOrOrigin}`
      : '',
    `- Visual Summary: ${vision.visualSummary}`,
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = [
    'Use live Google Search to independently research this exact product from reliable internet sources (official brand site, official manufacturer/brand store, INCI/ingredient databases, and reputable retail catalogs).',
    '',
    identityLines,
    '',
    'Compile a factual Research Dossier covering ONLY verified information found:',
    '1. Official Brand, Official Full Product Name, Variant, and Parent Manufacturer / Company.',
    '2. Ambiguity Check: If the user query is broad/generic and multiple distinct major variants or products match across brands/lines (unless Admin already confirmed a specific match), list the top 2–4 distinct matching product candidates clearly.',
    '3. Geographic Accuracy (CRITICAL): Distinguish Brand Country of Origin (where the brand/company originates) vs. Country of Manufacture (actual "Made in" factory country). NEVER assume a local distributor or e-commerce store website country is the manufacturing country. If Country of Manufacture is NOT explicitly verified, state "Not Verified".',
    '4. Verified Active / Key Ingredients and Full Formula Notes (NEVER guess or invent ingredients; if unverified, explicitly state "Not Verified").',
    '5. What the product does, verified benefits, key features, suitable skin/hair types, how to use, and safety/important notes.',
    '6. List explicitly which facts are confirmed vs. unverified.',
  ].join('\n');

  let groundingFailureReason = '';
  const searchModel = getEffectiveGeminiRuntime().model || PRODUCT_VISION_MODEL;

  if (Date.now() < searchGroundingCooldownUntil) {
    groundingFailureReason = 'Google Search grounding free-tier quota was recently exceeded (429 RESOURCE_EXHAUSTED).';
  } else {
    try {
      // Single-shot Google Search grounding check so quota exhaustion doesn't burn RPM retries before public web fallback
      const response = await ai.models.generateContent({
        model: searchModel,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          systemInstruction: [
            'You are an expert Cosmetics & Consumer Product Research Analyst.',
            'Always verify claims using live Google Search results.',
            'Never invent ingredients, manufacturer details, dermatological trial percentages, certifications, or country of manufacture.',
            'Distinguish brand headquarters country from actual country of manufacture, and ignore retail store country when determining manufacturing origin.',
          ].join('\n'),
        },
      });

      recordGeminiUsageEvent({
        ok: true,
        modelUsed: searchModel,
        usageMetadata: extractTokenUsageFromResponse(response),
      });

      const researchDossier = safeCleanString(response.text);
      const { sourceUrls, searchQueries } = extractGroundingSources(response);

      if (sourceUrls.length > 0 || researchDossier) {
        return {
          researchDossier,
          sourceUrls,
          searchQueries,
          searchIntegrationUsed: PRODUCT_SEARCH_INTEGRATION,
          searchStatus: 'google_search_grounded',
          searchModelUsed: searchModel,
        };
      }
      groundingFailureReason = 'Google Search grounding returned no text or grounding chunks for this query.';
    } catch (err) {
      // Never abort Vision findings when Google Search grounding fails — classify and fall back honestly
      const classified = classifyProductAiError(err, 'web_research');
      if (classified.code === 'RATE_LIMIT_EXCEEDED') {
        searchGroundingCooldownUntil = Date.now() + 10 * 60_000;
      }
      recordGeminiUsageEvent({
        ok: false,
        modelUsed: searchModel,
        errorCode: classified.code,
        errorMessage: classified.message,
        cooldownUntilMs: classified.code === 'RATE_LIMIT_EXCEEDED' ? searchGroundingCooldownUntil : undefined,
      });
      groundingFailureReason = classified.message;
    }
  }

  const cleanVisionBrand = /^(unknown|unbranded|none|n\/a|not\s+(visible|printed|specified|applicable)|unreadable|generic)$/i.test(
    vision.detectedBrand.trim()
  )
    ? ''
    : vision.detectedBrand.trim();

  const cleanVisionProduct = /^(unknown|none|n\/a|not\s+(visible|printed|specified)|unreadable|generic)$/i.test(
    vision.detectedProductName.trim()
  )
    ? ''
    : vision.detectedProductName.trim();

  // Real live public web research lookup (Open Beauty Facts + Wikipedia) when Google Search grounding is unavailable
  const publicWeb = await fetchPublicWebProductResearch({
    nameEn: selected ? selected.productName : cleanVisionProduct || safeCleanString(input.nameEn),
    brand: selected?.brand || cleanVisionBrand || safeCleanString(input.brand),
    variant: selected?.variant || vision.detectedVariant,
    category: safeCleanString(input.category),
  });

  if (publicWeb.sourceUrls.length > 0) {
    return {
      researchDossier: publicWeb.dossier,
      sourceUrls: publicWeb.sourceUrls,
      searchQueries: publicWeb.searchQueries,
      searchIntegrationUsed: 'Open Beauty Facts & Wikipedia Live Public Web Search',
      searchStatus: 'public_web_fallback',
      searchWarning: `Google Search grounding was unavailable (${groundingFailureReason}). Live Open Beauty Facts & Wikipedia lookup returned ${publicWeb.sourceUrls.length} external reference(s).`,
    };
  }

  return {
    researchDossier: [
      `Live internet search could not verify an external catalog listing for this product (${groundingFailureReason}).`,
      'Checked Open Beauty Facts and Wikipedia with no matching product record.',
      'Rely STRICTLY on the verified Multimodal Vision packaging findings and Admin Reference Inputs.',
      'Mark unverified details such as Manufacturer, Country of Manufacture, and Full Ingredients honestly as "Not Verified".',
    ].join('\n'),
    sourceUrls: [],
    searchQueries: publicWeb.searchQueries,
    searchIntegrationUsed: 'Vision Analysis Only (Google Search grounding unavailable; no public catalog listing matched)',
    searchStatus: 'vision_only_search_failed',
    searchWarning: `Image vision succeeded, but live web research could not retrieve external product listings (${groundingFailureReason}). Generated descriptions use visible packaging and entered details only—please review unverified fields before saving.`,
  };
}

async function synthesizeProductResearchAndCopy(
  ai: GoogleGenAI,
  input: ResearchProductInput,
  vision: VisionExtractionResult,
  searchResult: {
    researchDossier: string;
    sourceUrls: ProductResearchSource[];
    searchQueries: string[];
  }
): Promise<{
  content: GeneratedProductContentPayload;
  modelUsed: string;
  analysis: {
    identifiedBrand: string;
    identifiedProduct: string;
    detectedVariant: string;
    manufacturer: string;
    detectedCategory: string;
    detectedSize: string;
    brandCountryOfOrigin: string;
    countryOfManufacture: string;
    countryVerificationStatus: 'verified' | 'unverified' | 'brand_origin_only';
    ingredientsVerificationStatus: 'verified' | 'partial' | 'unverified';
    researchConfidence: 'high' | 'medium' | 'low';
    verificationStatus: 'verified' | 'needs_review' | 'unverified';
    ambiguousMatchDetected: boolean;
    possibleMatches: ProductResearchMatchCandidate[];
    confirmedFacts: string[];
    unverifiedFields: string[];
  };
}> {
  const mode = input.mode || 'research_and_generate';
  const modeDirective =
    mode === 'refine'
      ? `Refine and polish the product copy according to Admin Refinement Request: "${safeCleanString(input.refineInstructions) || 'Improve clarity, formatting, and natural Bengali customer readability while keeping all factual details accurate.'}"`
      : mode === 'regenerate'
        ? 'Generate a fresh, newly worded English and Bengali product description set grounded strictly in the verified visual + internet research dossier.'
        : 'Generate complete, accurate, customer-ready English and natural Bengali product descriptions strictly grounded in the verified visual + live search research.';

  const refineContext =
    mode === 'refine' && input.existingDraftForRefine
      ? `\nCurrent Researched Draft to Refine (keep facts truthful to the research dossier):\n${JSON.stringify(input.existingDraftForRefine)}`
      : '';

  const synthesisPrompt = [
    modeDirective,
    '',
    'Admin Inputs:',
    `- Name (EN): ${safeCleanString(input.nameEn)}`,
    input.brand ? `- Brand: ${safeCleanString(input.brand)}` : '',
    input.category ? `- Category: ${safeCleanString(input.category)}` : '',
    input.size ? `- Size: ${safeCleanString(input.size)}` : '',
    input.countryOfOrigin ? `- Country Input: ${safeCleanString(input.countryOfOrigin)}` : '',
    input.titleEn ? `- Title Input: ${safeCleanString(input.titleEn)}` : '',
    input.tagsEn?.length ? `- Tags Input: ${input.tagsEn.join(', ')}` : '',
    input.selectedMatchCandidate
      ? `- Admin Confirmed Match: ${JSON.stringify(input.selectedMatchCandidate)}`
      : '',
    '',
    'Vision Recognition Summary:',
    JSON.stringify(vision),
    '',
    'Live Internet Search Research Dossier:',
    searchResult.researchDossier || 'No search summary returned.',
    '',
    `Verified Search Sources Count: ${searchResult.sourceUrls.length}`,
    refineContext,
  ]
    .filter(Boolean)
    .join('\n');

  const { result: response, modelUsed } = await callGeminiWithRetry({
    stage: 'synthesis',
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: synthesisPrompt,
        config: {
          systemInstruction: [
            'You are a Principal E-commerce Product Content Architect & English-Bengali Translator.',
            'Strict Evidence & Truthfulness Mandate:',
            '1. Use ONLY facts verified from the attached Vision Recognition and Live Internet Search Research Dossier.',
            '2. NEVER invent chemical ingredients, manufacturer names, countries of manufacture, dermatological test claims, or percentages not present in the research.',
            '3. Geographic Distinction: Set brandCountryOfOrigin (where the brand comes from) separately from countryOfManufacture (where the item is actually manufactured). If actual Country of Manufacture is NOT confirmed in verified sources or packaging, set countryOfManufacture to "Not Verified" and countryVerificationStatus to "brand_origin_only" or "unverified". Never cite a retailer website country as the manufacturing country.',
            '4. Ingredients Honesty: If full or active ingredients were verified from packaging or reliable sources, include them cleanly in ingredientsEn and translate naturally in ingredientsBn (plus summarize benefits in ingredientBenefitsEn/Bn). If ingredients could NOT be verified, set ingredientsEn to "Not Verified (check physical packaging)" and ingredientsBn to "যাচাইকৃত নয় (পণ্যের প্যাকেজিং দেখুন)" and list Ingredients under unverifiedFields.',
            '5. Candidate Ambiguity: Only set ambiguousMatchDetected = true (with 2-4 possibleMatches) when Admin did NOT already confirm a match AND the product name/image is genuinely ambiguous across multiple different variants or distinct products.',
            '6. Generate ALL 11 English sections AND natural, polite, customer-friendly Bengali (বাংলা) translations tailored for Bangladeshi shoppers (never awkward literal machine translation):',
            '   - shortDescriptionEn / shortDescriptionBn',
            '   - descriptionEn / descriptionBn (Full Product Description)',
            '   - aboutProductEn / aboutProductBn (About This Product)',
            '   - benefitsEn[] / benefitsBn[] (Key Product Benefits)',
            '   - ingredientsEn / ingredientsBn (Main Ingredients)',
            '   - ingredientBenefitsEn / ingredientBenefitsBn (Ingredient Benefits)',
            '   - skinTypeEn / skinTypeBn + hairTypeEn / hairTypeBn + purposeEn / purposeBn + textureEn / textureBn',
            '   - featuresEn[] / featuresBn[] (Product Features)',
            '   - howToUseEn / howToUseBn + whenToUseEn / whenToUseBn + recommendedFrequencyEn / recommendedFrequencyBn',
            '   - importantNotesEn / importantNotesBn',
            '   - whyChooseThisEn / whyChooseThisBn (Why Choose This Product?)',
            '7. Return strictly a single valid JSON object (no markdown fences) containing ALL of these exact keys:',
            '   String keys: identifiedBrand, identifiedProduct, detectedVariant, manufacturer, detectedCategory, detectedSize, brandCountryOfOrigin, countryOfManufacture, countryVerificationStatus ("verified"|"unverified"|"brand_origin_only"), ingredientsVerificationStatus ("verified"|"partial"|"unverified"), researchConfidence ("high"|"medium"|"low"), verificationStatus ("verified"|"needs_review"|"unverified"), nameBn, titleEn, titleBn, shortDescriptionEn, shortDescriptionBn, descriptionEn, descriptionBn, aboutProductEn, aboutProductBn, ingredientsEn, ingredientsBn, ingredientBenefitsEn, ingredientBenefitsBn, skinTypeEn, skinTypeBn, hairTypeEn, hairTypeBn, purposeEn, purposeBn, textureEn, textureBn, howToUseEn, howToUseBn, whenToUseEn, whenToUseBn, recommendedFrequencyEn, recommendedFrequencyBn, importantNotesEn, importantNotesBn, whyChooseThisEn, whyChooseThisBn, seoSummaryEn, seoSummaryBn.',
            '   Boolean key: ambiguousMatchDetected.',
            '   String-array keys: confirmedFacts, unverifiedFields, tagsEn, tagsBn, benefitsEn, benefitsBn, featuresEn, featuresBn.',
            '   Object-array key: possibleMatches (array of { id, brand, productName, variant, category, size, reason } — empty [] unless genuinely ambiguous).',
          ].join('\n'),
          responseMimeType: 'application/json',
          maxOutputTokens: 4096,
        },
      }),
  });

  const p = parseGeminiJsonResponse(response.text, 'synthesis');
  const tagsInput = safeCleanArray(input.tagsEn);

  const content: GeneratedProductContentPayload = {
    nameBn: safeCleanString(p.nameBn),
    titleEn: safeCleanString(p.titleEn) || safeCleanString(input.titleEn),
    titleBn: safeCleanString(p.titleBn),
    tagsEn: safeCleanArray(p.tagsEn).length > 0 ? safeCleanArray(p.tagsEn) : tagsInput,
    tagsBn: safeCleanArray(p.tagsBn),
    shortDescriptionEn: safeCleanString(p.shortDescriptionEn),
    shortDescriptionBn: safeCleanString(p.shortDescriptionBn),
    descriptionEn: safeCleanString(p.descriptionEn),
    descriptionBn: safeCleanString(p.descriptionBn),
    aboutProductEn: safeCleanString(p.aboutProductEn),
    aboutProductBn: safeCleanString(p.aboutProductBn),
    benefitsEn: safeCleanArray(p.benefitsEn),
    benefitsBn: safeCleanArray(p.benefitsBn),
    featuresEn: safeCleanArray(p.featuresEn),
    featuresBn: safeCleanArray(p.featuresBn),
    howToUseEn: safeCleanString(p.howToUseEn),
    whenToUseEn: safeCleanString(p.whenToUseEn),
    recommendedFrequencyEn: safeCleanString(p.recommendedFrequencyEn),
    importantNotesEn: safeCleanString(p.importantNotesEn),
    howToUseBn: safeCleanString(p.howToUseBn),
    whenToUseBn: safeCleanString(p.whenToUseBn),
    recommendedFrequencyBn: safeCleanString(p.recommendedFrequencyBn),
    importantNotesBn: safeCleanString(p.importantNotesBn),
    whyChooseThisEn: safeCleanString(p.whyChooseThisEn),
    whyChooseThisBn: safeCleanString(p.whyChooseThisBn),
    skinTypeEn: safeCleanString(p.skinTypeEn),
    skinTypeBn: safeCleanString(p.skinTypeBn),
    hairTypeEn: safeCleanString(p.hairTypeEn),
    hairTypeBn: safeCleanString(p.hairTypeBn),
    purposeEn: safeCleanString(p.purposeEn),
    purposeBn: safeCleanString(p.purposeBn),
    textureEn: safeCleanString(p.textureEn),
    textureBn: safeCleanString(p.textureBn),
    ingredientsEn: safeCleanString(p.ingredientsEn),
    ingredientsBn: safeCleanString(p.ingredientsBn),
    ingredientBenefitsEn: safeCleanString(p.ingredientBenefitsEn),
    ingredientBenefitsBn: safeCleanString(p.ingredientBenefitsBn),
    seoSummaryEn: safeCleanString(p.seoSummaryEn),
    seoSummaryBn: safeCleanString(p.seoSummaryBn),
  };

  const possibleMatchesRaw = Array.isArray(p.possibleMatches) ? p.possibleMatches : [];
  const possibleMatches: ProductResearchMatchCandidate[] = possibleMatchesRaw
    .map((m, idx) => {
      const obj = (m || {}) as Record<string, unknown>;
      return {
        id: safeCleanString(obj.id) || `match-${idx + 1}`,
        brand: safeCleanString(obj.brand),
        productName: safeCleanString(obj.productName),
        variant: safeCleanString(obj.variant) || undefined,
        category: safeCleanString(obj.category) || undefined,
        size: safeCleanString(obj.size) || undefined,
        reason: safeCleanString(obj.reason) || undefined,
      };
    })
    .filter((m) => m.brand && m.productName)
    .slice(0, 5);

  const countryStatus =
    p.countryVerificationStatus === 'verified' ||
    p.countryVerificationStatus === 'brand_origin_only' ||
    p.countryVerificationStatus === 'unverified'
      ? p.countryVerificationStatus
      : 'unverified';

  const ingredientsStatus =
    p.ingredientsVerificationStatus === 'verified' ||
    p.ingredientsVerificationStatus === 'partial' ||
    p.ingredientsVerificationStatus === 'unverified'
      ? p.ingredientsVerificationStatus
      : 'unverified';

  const confidence =
    p.researchConfidence === 'high' || p.researchConfidence === 'medium' || p.researchConfidence === 'low'
      ? p.researchConfidence
      : searchResult.sourceUrls.length > 0
        ? 'medium'
        : 'low';

  const verificationStatus =
    p.verificationStatus === 'verified' ||
    p.verificationStatus === 'needs_review' ||
    p.verificationStatus === 'unverified'
      ? p.verificationStatus
      : 'needs_review';

  return {
    content,
    modelUsed,
    analysis: {
      identifiedBrand: safeCleanString(p.identifiedBrand) || vision.detectedBrand || safeCleanString(input.brand) || 'Unverified',
      identifiedProduct: safeCleanString(p.identifiedProduct) || vision.detectedProductName || safeCleanString(input.nameEn),
      detectedVariant: safeCleanString(p.detectedVariant) || vision.detectedVariant,
      manufacturer: safeCleanString(p.manufacturer) || 'Not Verified',
      detectedCategory: safeCleanString(p.detectedCategory) || safeCleanString(input.category) || vision.detectedProductType,
      detectedSize: safeCleanString(p.detectedSize) || safeCleanString(input.size) || vision.detectedSize,
      brandCountryOfOrigin: safeCleanString(p.brandCountryOfOrigin) || 'Not Verified',
      countryOfManufacture: safeCleanString(p.countryOfManufacture) || 'Not Verified',
      countryVerificationStatus: countryStatus,
      ingredientsVerificationStatus: ingredientsStatus,
      researchConfidence: confidence,
      verificationStatus,
      ambiguousMatchDetected: Boolean(p.ambiguousMatchDetected) && possibleMatches.length > 1 && !input.selectedMatchCandidate,
      possibleMatches,
      confirmedFacts: safeCleanArray(p.confirmedFacts).slice(0, 12),
      unverifiedFields: safeCleanArray(p.unverifiedFields).slice(0, 12),
    },
  };
}

export async function researchProductWithAi(
  input: ResearchProductInput
): Promise<ResearchProductResponsePayload> {
  const nameEn = safeCleanString(input.nameEn);
  if (!nameEn) {
    throw new Error('Product Name (English) is required before running AI product research.');
  }

  const primaryImageUrl = safeCleanString(input.imageUrl) || safeCleanArray(input.galleryImages)[0] || '';
  if (!primaryImageUrl) {
    throw new Error('Product Image is required for visual recognition. Please upload or select a product image first.');
  }

  const { ai } = getGeminiRuntimeClient();
  const productId = safeCleanString(input.productId) || 'draft-product';
  const fingerprint =
    safeCleanString(input.fingerprint) ||
    buildProductResearchFingerprint({
      productId,
      nameEn,
      brand: input.brand,
      imageUrl: primaryImageUrl,
    });

  // 1. Resolve actual image bytes for multimodal inspection — primary image MUST be valid
  const resolvedImages: ResolvedImagePart[] = [];
  const primaryPart = await resolveImageForVision(primaryImageUrl);
  resolvedImages.push(primaryPart);

  const extraGalleryUrls = safeCleanArray(input.galleryImages)
    .filter((u) => u !== primaryImageUrl)
    .slice(0, 2);
  for (const extraUrl of extraGalleryUrls) {
    try {
      const part = await resolveImageForVision(extraUrl);
      resolvedImages.push(part);
    } catch {
      // Optional supplementary gallery shots do not block analysis when the primary image succeeded
    }
  }

  // 2. Stage 1 — Multimodal Vision Analysis
  const { vision, modelUsed: visionModelUsed } = await analyzeProductImageWithVision(
    ai,
    resolvedImages,
    input
  );

  // If image is completely unclear/unreadable, return clear diagnostic without inventing copy
  if (vision.imageClarity === 'unclear' && !input.selectedMatchCandidate) {
    return {
      productId,
      fingerprint,
      content: {
        nameBn: '',
        titleEn: safeCleanString(input.titleEn),
        titleBn: '',
        tagsEn: safeCleanArray(input.tagsEn),
        tagsBn: [],
        shortDescriptionEn: '',
        shortDescriptionBn: '',
        descriptionEn: '',
        descriptionBn: '',
        aboutProductEn: '',
        aboutProductBn: '',
        benefitsEn: [],
        benefitsBn: [],
        featuresEn: [],
        featuresBn: [],
        howToUseEn: '',
        whenToUseEn: '',
        recommendedFrequencyEn: '',
        importantNotesEn: '',
        howToUseBn: '',
        whenToUseBn: '',
        recommendedFrequencyBn: '',
        importantNotesBn: '',
        whyChooseThisEn: '',
        whyChooseThisBn: '',
        skinTypeEn: '',
        skinTypeBn: '',
        hairTypeEn: '',
        hairTypeBn: '',
        purposeEn: '',
        purposeBn: '',
        textureEn: '',
        textureBn: '',
        ingredientsEn: '',
        ingredientsBn: '',
        ingredientBenefitsEn: '',
        ingredientBenefitsBn: '',
        seoSummaryEn: '',
        seoSummaryBn: '',
      },
      researchMeta: {
        identifiedBrand: vision.detectedBrand || 'Unclear',
        identifiedProduct: vision.detectedProductName || nameEn,
        researchConfidence: 'low',
        verificationStatus: 'unverified',
        identityStatus: 'unclear_image',
        unclearImageReason:
          vision.unclearImageReason ||
          'The uploaded image is blurry or does not show readable product packaging. Upload a clearer front photo of the product.',
        unverifiedFields: ['Image identity', 'Ingredients', 'Manufacturer', 'Country of manufacture'],
        sourceUrls: [],
        visionSummary: vision.visualSummary,
        visionModel: visionModelUsed,
        searchIntegration: PRODUCT_SEARCH_INTEGRATION,
        researchedAt: new Date().toISOString(),
        fingerprint,
      },
    };
  }

  // 3. Stage 2 — Fresh Live Google Search Research (or real public catalog/Wikipedia lookup on grounding quota 429)
  const searchResult = await researchProductOnlineWithSearch(ai, input, vision);

  // 4. Stage 3 — Structured Research Verification + 11-Section EN/BN Copy Synthesis
  const { content, analysis, modelUsed: synthesisModelUsed } = await synthesizeProductResearchAndCopy(
    ai,
    input,
    vision,
    searchResult
  );

  // Determine identityStatus clearly
  let identityStatus: ProductResearchMeta['identityStatus'] = 'verified';
  if (vision.visualMismatchWithAdminInput && !input.selectedMatchCandidate) {
    identityStatus = 'mismatch';
  } else if (analysis.ambiguousMatchDetected && analysis.possibleMatches.length > 1) {
    identityStatus = 'ambiguous_matches';
  }

  const effectiveConfidence: ProductResearchMeta['researchConfidence'] =
    identityStatus === 'mismatch' ||
    searchResult.sourceUrls.length === 0 ||
    analysis.ingredientsVerificationStatus === 'unverified'
      ? analysis.researchConfidence === 'high'
        ? 'medium'
        : analysis.researchConfidence
      : analysis.researchConfidence;

  const effectiveVerificationStatus: ProductResearchMeta['verificationStatus'] =
    identityStatus === 'mismatch' || identityStatus === 'ambiguous_matches'
      ? 'needs_review'
      : searchResult.sourceUrls.length === 0 && !vision.detectedProductName
        ? 'unverified'
        : analysis.verificationStatus;

  const modelsUsedLabel = Array.from(
    new Set([visionModelUsed, searchResult.searchModelUsed, synthesisModelUsed].filter(Boolean))
  ).join(', ');

  const researchMeta: ProductResearchMeta = {
    identifiedBrand: analysis.identifiedBrand,
    identifiedProduct: analysis.identifiedProduct,
    detectedVariant: analysis.detectedVariant || undefined,
    manufacturer: analysis.manufacturer,
    detectedCategory: analysis.detectedCategory || undefined,
    detectedSize: analysis.detectedSize || undefined,
    brandCountryOfOrigin: analysis.brandCountryOfOrigin,
    countryOfManufacture: analysis.countryOfManufacture,
    countryVerificationStatus: analysis.countryVerificationStatus,
    ingredientsVerificationStatus: analysis.ingredientsVerificationStatus,
    researchConfidence: effectiveConfidence,
    verificationStatus: effectiveVerificationStatus,
    identityStatus,
    mismatchWarning:
      identityStatus === 'mismatch'
        ? vision.mismatchExplanation ||
          `Image appears to show "${vision.detectedBrand || 'another'} ${vision.detectedProductName || 'product'}", which differs from "${nameEn}". Please verify the product name or image.`
        : undefined,
    possibleMatches: analysis.possibleMatches.length > 0 ? analysis.possibleMatches : undefined,
    confirmedFacts: analysis.confirmedFacts,
    unverifiedFields: analysis.unverifiedFields,
    sourceUrls: searchResult.sourceUrls,
    searchQueries: searchResult.searchQueries,
    visionSummary: vision.visualSummary,
    visionModel: modelsUsedLabel || PRODUCT_VISION_MODEL,
    searchIntegration: searchResult.searchIntegrationUsed,
    searchStatus: searchResult.searchStatus,
    searchWarning: searchResult.searchWarning,
    imageSourceKind: resolvedImages[0]?.sourceKind,
    researchedAt: new Date().toISOString(),
    fingerprint,
    approvedByAdmin: false,
  };

  return {
    productId,
    fingerprint,
    content,
    researchMeta,
  };
}

export async function generateProductContentWithAi(
  input: GenerateProductContentInput
): Promise<GeneratedProductContentPayload> {
  const nameEn = safeCleanString(input.nameEn);
  if (!nameEn) {
    throw new Error('Product Name (English) is required before generating AI content.');
  }

  const { ai } = getGeminiRuntimeClient();
  const action = input.action || 'generate_full';
  const suitabilityInput = safeCleanString(input.suitableFor || input.targetAudience);
  const tagsInput = safeCleanArray(input.tagsEn);

  const contextLines = [
    `Product Name (English): ${nameEn}`,
    input.titleEn ? `Product Title / Subtitle (English): ${input.titleEn}` : '',
    tagsInput.length > 0 ? `Product Tags (English): ${tagsInput.join(', ')}` : '',
    input.brand ? `Brand: ${input.brand}` : '',
    input.category ? `Category: ${input.category}` : '',
    input.productType ? `Product Type: ${input.productType}` : '',
    input.size ? `Size / Net Volume: ${input.size}` : '',
    input.countryOfOrigin ? `Country of Origin: ${input.countryOfOrigin}` : '',
    input.keyIngredients
      ? `Key Ingredients Provided by Admin: ${input.keyIngredients}`
      : 'Key Ingredients Provided by Admin: Not specified (do NOT invent unverified chemicals)',
    suitabilityInput ? `Suitable Skin / Hair Type: ${suitabilityInput}` : '',
    input.existingNotes ? `Admin Notes / Focus: ${input.existingNotes}` : '',
    input.existingDescriptionEn ? `Existing English Description: ${input.existingDescriptionEn}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const taskDirective =
    action === 'rewrite_en'
      ? 'Refine and polish the English product title, tags, descriptions, about section, features, benefits, usage instructions, important notes, why choose section, and suitability clearly, and keep Bengali translations aligned and natural.'
      : action === 'generate_bn_from_en'
        ? 'Focus on generating accurate, natural, customer-friendly Bengali translations and product details faithful to the provided English product information.'
        : 'Generate complete, clear, luxury e-commerce English and natural customer-friendly Bengali copy for this product.';

  const { result: response } = await callGeminiWithRetry({
    stage: 'synthesis',
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: `${taskDirective}\n\nVerified Product Input:\n${contextLines}`,
        config: {
          systemInstruction: [
            'You are an e-commerce skincare, haircare, and cosmetics copywriter & bilingual English-Bengali translator for ORLIVA.',
            'Strict accuracy & truthfulness rules:',
            '1. Base all claims strictly on the provided product name, title, tags, category, product type, ingredients, suitability, and admin notes.',
            '2. NEVER invent unverified chemical ingredients, clinical trial percentages, SPF ratings, or medical cure claims.',
            '3. If Key Ingredients are provided by Admin, format them into ingredientsEn, summarize benefits in ingredientBenefitsEn/Bn, and translate accurately into ingredientsBn. If NOT provided, leave ingredientsEn, ingredientsBn, ingredientBenefitsEn, ingredientBenefitsBn empty "".',
            '4. Write Bengali (বাংলা) in natural, fluent, polite e-commerce language that Bangladeshi shoppers easily understand.',
            '5. Return strictly valid JSON matching the schema.',
          ].join('\n'),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              nameBn: { type: Type.STRING },
              titleEn: { type: Type.STRING },
              titleBn: { type: Type.STRING },
              tagsEn: { type: Type.ARRAY, items: { type: Type.STRING } },
              tagsBn: { type: Type.ARRAY, items: { type: Type.STRING } },
              shortDescriptionEn: { type: Type.STRING },
              shortDescriptionBn: { type: Type.STRING },
              descriptionEn: { type: Type.STRING },
              descriptionBn: { type: Type.STRING },
              aboutProductEn: { type: Type.STRING },
              aboutProductBn: { type: Type.STRING },
              benefitsEn: { type: Type.ARRAY, items: { type: Type.STRING } },
              benefitsBn: { type: Type.ARRAY, items: { type: Type.STRING } },
              featuresEn: { type: Type.ARRAY, items: { type: Type.STRING } },
              featuresBn: { type: Type.ARRAY, items: { type: Type.STRING } },
              howToUseEn: { type: Type.STRING },
              whenToUseEn: { type: Type.STRING },
              recommendedFrequencyEn: { type: Type.STRING },
              importantNotesEn: { type: Type.STRING },
              howToUseBn: { type: Type.STRING },
              whenToUseBn: { type: Type.STRING },
              recommendedFrequencyBn: { type: Type.STRING },
              importantNotesBn: { type: Type.STRING },
              whyChooseThisEn: { type: Type.STRING },
              whyChooseThisBn: { type: Type.STRING },
              skinTypeEn: { type: Type.STRING },
              skinTypeBn: { type: Type.STRING },
              hairTypeEn: { type: Type.STRING },
              hairTypeBn: { type: Type.STRING },
              purposeEn: { type: Type.STRING },
              purposeBn: { type: Type.STRING },
              textureEn: { type: Type.STRING },
              textureBn: { type: Type.STRING },
              ingredientsEn: { type: Type.STRING },
              ingredientsBn: { type: Type.STRING },
              ingredientBenefitsEn: { type: Type.STRING },
              ingredientBenefitsBn: { type: Type.STRING },
              seoSummaryEn: { type: Type.STRING },
              seoSummaryBn: { type: Type.STRING },
            },
            required: [
              'nameBn',
              'titleEn',
              'titleBn',
              'tagsEn',
              'tagsBn',
              'shortDescriptionEn',
              'shortDescriptionBn',
              'descriptionEn',
              'descriptionBn',
              'aboutProductEn',
              'aboutProductBn',
              'benefitsEn',
              'benefitsBn',
              'featuresEn',
              'featuresBn',
              'howToUseEn',
              'howToUseBn',
              'importantNotesEn',
              'importantNotesBn',
              'whyChooseThisEn',
              'whyChooseThisBn',
            ],
          },
        },
      }),
  });

  const parsed = parseGeminiJsonResponse(response.text, 'synthesis');
  const hasAdminIng = Boolean(safeCleanString(input.keyIngredients));
  return {
    nameBn: safeCleanString(parsed.nameBn),
    titleEn: safeCleanString(parsed.titleEn) || safeCleanString(input.titleEn),
    titleBn: safeCleanString(parsed.titleBn),
    tagsEn: safeCleanArray(parsed.tagsEn).length > 0 ? safeCleanArray(parsed.tagsEn) : tagsInput,
    tagsBn: safeCleanArray(parsed.tagsBn),
    shortDescriptionEn: safeCleanString(parsed.shortDescriptionEn),
    shortDescriptionBn: safeCleanString(parsed.shortDescriptionBn),
    descriptionEn: safeCleanString(parsed.descriptionEn),
    descriptionBn: safeCleanString(parsed.descriptionBn),
    aboutProductEn: safeCleanString(parsed.aboutProductEn),
    aboutProductBn: safeCleanString(parsed.aboutProductBn),
    benefitsEn: safeCleanArray(parsed.benefitsEn),
    benefitsBn: safeCleanArray(parsed.benefitsBn),
    featuresEn: safeCleanArray(parsed.featuresEn),
    featuresBn: safeCleanArray(parsed.featuresBn),
    howToUseEn: safeCleanString(parsed.howToUseEn),
    whenToUseEn: safeCleanString(parsed.whenToUseEn),
    recommendedFrequencyEn: safeCleanString(parsed.recommendedFrequencyEn),
    importantNotesEn: safeCleanString(parsed.importantNotesEn),
    howToUseBn: safeCleanString(parsed.howToUseBn),
    whenToUseBn: safeCleanString(parsed.whenToUseBn),
    recommendedFrequencyBn: safeCleanString(parsed.recommendedFrequencyBn),
    importantNotesBn: safeCleanString(parsed.importantNotesBn),
    whyChooseThisEn: safeCleanString(parsed.whyChooseThisEn),
    whyChooseThisBn: safeCleanString(parsed.whyChooseThisBn),
    skinTypeEn: safeCleanString(parsed.skinTypeEn),
    skinTypeBn: safeCleanString(parsed.skinTypeBn),
    hairTypeEn: safeCleanString(parsed.hairTypeEn),
    hairTypeBn: safeCleanString(parsed.hairTypeBn),
    purposeEn: safeCleanString(parsed.purposeEn),
    purposeBn: safeCleanString(parsed.purposeBn),
    textureEn: safeCleanString(parsed.textureEn),
    textureBn: safeCleanString(parsed.textureBn),
    ingredientsEn: hasAdminIng
      ? safeCleanString(parsed.ingredientsEn) || safeCleanString(input.keyIngredients)
      : '',
    ingredientsBn: hasAdminIng ? safeCleanString(parsed.ingredientsBn) : '',
    ingredientBenefitsEn: hasAdminIng ? safeCleanString(parsed.ingredientBenefitsEn) : '',
    ingredientBenefitsBn: hasAdminIng ? safeCleanString(parsed.ingredientBenefitsBn) : '',
    seoSummaryEn: safeCleanString(parsed.seoSummaryEn),
    seoSummaryBn: safeCleanString(parsed.seoSummaryBn),
  };
}

export async function translateProductFieldsWithAi(
  input: TranslateProductFieldsInput
): Promise<TranslatedProductFieldsPayload> {
  const { ai } = getGeminiRuntimeClient();
  const isEnToBn = input.direction !== 'bn_to_en';
  const sourceLangLabel = isEnToBn ? 'English' : 'Bengali';
  const targetLangLabel = isEnToBn ? 'Bengali (বাংলা)' : 'English';

  const sourcePayload = {
    name: safeCleanString(input.name),
    title: safeCleanString(input.title),
    tags: safeCleanArray(input.tags),
    shortDescription: safeCleanString(input.shortDescription),
    description: safeCleanString(input.description),
    aboutProduct: safeCleanString(input.aboutProduct),
    benefits: safeCleanArray(input.benefits),
    features: safeCleanArray(input.features),
    ingredients: safeCleanString(input.ingredients),
    ingredientBenefits: safeCleanString(input.ingredientBenefits),
    howToUse: safeCleanString(input.howToUse),
    whenToUse: safeCleanString(input.whenToUse),
    recommendedFrequency: safeCleanString(input.recommendedFrequency),
    importantNotes: safeCleanString(input.importantNotes),
    whyChooseThis: safeCleanString(input.whyChooseThis),
    skinType: safeCleanString(input.skinType),
    hairType: safeCleanString(input.hairType),
    purpose: safeCleanString(input.purpose),
    texture: safeCleanString(input.texture),
    seoSummary: safeCleanString(input.seoSummary),
  };

  const contextMeta = [
    input.brand ? `Brand: ${input.brand}` : '',
    input.category ? `Category: ${input.category}` : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const { result: response } = await callGeminiWithRetry({
    stage: 'translation',
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: `Translate the following e-commerce product fields from ${sourceLangLabel} into natural, customer-friendly ${targetLangLabel}.\n${contextMeta ? `Context: ${contextMeta}\n` : ''}Keep any empty strings empty and preserve array length for benefits, features, and tags.\n\nSource JSON:\n${JSON.stringify(sourcePayload, null, 2)}`,
        config: {
          systemInstruction: [
            'You are a bilingual English-Bengali e-commerce beauty translator for ORLIVA.',
            'Rules:',
            '1. Preserve brand names, trademarked product names where appropriate (transliterate cleanly into Bengali when translating to Bengali), and keep numbers/units intact.',
            '2. Never add new claims or extra ingredients not present in the source fields.',
            '3. Leave any empty input field as an empty string "" (or empty array [] for empty arrays) in the output.',
            '4. Produce natural, fluent customer-facing phrasing suitable for a luxury beauty storefront.',
          ].join('\n'),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              title: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              shortDescription: { type: Type.STRING },
              description: { type: Type.STRING },
              aboutProduct: { type: Type.STRING },
              benefits: { type: Type.ARRAY, items: { type: Type.STRING } },
              features: { type: Type.ARRAY, items: { type: Type.STRING } },
              ingredients: { type: Type.STRING },
              ingredientBenefits: { type: Type.STRING },
              howToUse: { type: Type.STRING },
              whenToUse: { type: Type.STRING },
              recommendedFrequency: { type: Type.STRING },
              importantNotes: { type: Type.STRING },
              whyChooseThis: { type: Type.STRING },
              skinType: { type: Type.STRING },
              hairType: { type: Type.STRING },
              purpose: { type: Type.STRING },
              texture: { type: Type.STRING },
              seoSummary: { type: Type.STRING },
            },
            required: ['name', 'title', 'tags', 'shortDescription', 'description', 'benefits'],
          },
        },
      }),
  });

  const parsed = parseGeminiJsonResponse(response.text, 'translation');
  return {
    name: sourcePayload.name ? safeCleanString(parsed.name) : '',
    title: sourcePayload.title ? safeCleanString(parsed.title) : '',
    tags: sourcePayload.tags.length > 0 ? safeCleanArray(parsed.tags) : [],
    shortDescription: sourcePayload.shortDescription ? safeCleanString(parsed.shortDescription) : '',
    description: sourcePayload.description ? safeCleanString(parsed.description) : '',
    aboutProduct: sourcePayload.aboutProduct ? safeCleanString(parsed.aboutProduct) : '',
    benefits: sourcePayload.benefits.length > 0 ? safeCleanArray(parsed.benefits) : [],
    features: sourcePayload.features.length > 0 ? safeCleanArray(parsed.features) : [],
    ingredients: sourcePayload.ingredients ? safeCleanString(parsed.ingredients) : '',
    ingredientBenefits: sourcePayload.ingredientBenefits ? safeCleanString(parsed.ingredientBenefits) : '',
    howToUse: sourcePayload.howToUse ? safeCleanString(parsed.howToUse) : '',
    whenToUse: sourcePayload.whenToUse ? safeCleanString(parsed.whenToUse) : '',
    recommendedFrequency: sourcePayload.recommendedFrequency ? safeCleanString(parsed.recommendedFrequency) : '',
    importantNotes: sourcePayload.importantNotes ? safeCleanString(parsed.importantNotes) : '',
    whyChooseThis: sourcePayload.whyChooseThis ? safeCleanString(parsed.whyChooseThis) : '',
    skinType: sourcePayload.skinType ? safeCleanString(parsed.skinType) : '',
    hairType: sourcePayload.hairType ? safeCleanString(parsed.hairType) : '',
    purpose: sourcePayload.purpose ? safeCleanString(parsed.purpose) : '',
    texture: sourcePayload.texture ? safeCleanString(parsed.texture) : '',
    seoSummary: sourcePayload.seoSummary ? safeCleanString(parsed.seoSummary) : '',
  };
}

export interface ProductAssistantOutput {
  title: string;
  brand: string;
  categorySuggestion: string;
  shortDescription: string;
  description: string;
  features: string;
  tags: string[];
  seoTitle: string;
  seoDescription: string;
  modelUsed: string;
}

export async function assistProductListingWithAi(input: {
  imageUrl?: string;
  productNameHint?: string;
  brandHint?: string;
  categoryHint?: string;
  availableCategories?: string[];
}): Promise<ProductAssistantOutput> {
  const { ai } = getGeminiRuntimeClient();
  const categoriesList =
    Array.isArray(input.availableCategories) && input.availableCategories.length > 0
      ? input.availableCategories
      : [
          'Skincare',
          'Haircare',
          'Makeup & Cosmetics',
          'Face Wash & Cleanser',
          'Moisturizer & Sunscreen',
          'Serum & Toner',
          'Hair Oil & Shampoo',
          'Body Care',
          'Beauty Accessories',
        ];

  const contentsParts: Array<Record<string, unknown>> = [];
  const cleanImageUrl = safeCleanString(input.imageUrl);
  if (cleanImageUrl) {
    const resolved = await resolveImageForVision(cleanImageUrl);
    contentsParts.push({
      inlineData: {
        mimeType: resolved.mimeType,
        data: resolved.data,
      },
    });
  }

  contentsParts.push({
    text: [
      'Analyze the uploaded product image and any hints below to create high-converting luxury e-commerce listing copy for ORLIVA.',
      input.productNameHint ? `Product Name Hint: ${safeCleanString(input.productNameHint)}` : '',
      input.brandHint ? `Brand Hint: ${safeCleanString(input.brandHint)}` : '',
      input.categoryHint ? `Category Hint: ${safeCleanString(input.categoryHint)}` : '',
      `Allowed Storefront Categories (pick the best exact match for categorySuggestion): ${categoriesList.join(', ')}`,
      '',
      'Rules:',
      '1. Never invent clinical trial percentages or unprinted drug claims.',
      '2. Return crisp, conversion-focused e-commerce Title, Short Description, Full Description, bulleted Features string, Tags array, and SEO Title/Description.',
    ]
      .filter(Boolean)
      .join('\n'),
  });

  const { result: response, modelUsed } = await callGeminiWithRetry({
    stage: cleanImageUrl ? 'vision' : 'synthesis',
    invoke: (model) =>
      ai.models.generateContent({
        model,
        contents: contentsParts,
        config: {
          systemInstruction:
            'You are an expert e-commerce merchandising & beauty copywriter for ORLIVA. Return strictly valid JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              brand: { type: Type.STRING },
              categorySuggestion: { type: Type.STRING },
              shortDescription: { type: Type.STRING },
              description: { type: Type.STRING },
              features: { type: Type.STRING },
              tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              seoTitle: { type: Type.STRING },
              seoDescription: { type: Type.STRING },
            },
            required: [
              'title',
              'brand',
              'categorySuggestion',
              'shortDescription',
              'description',
              'features',
              'seoTitle',
              'seoDescription',
            ],
          },
        },
      }),
  });

  const parsed = parseGeminiJsonResponse(response.text, 'synthesis');
  const suggestedRaw = safeCleanString(parsed.categorySuggestion);
  const matchedCat =
    categoriesList.find((c) => c.toLowerCase() === suggestedRaw.toLowerCase()) ||
    suggestedRaw ||
    categoriesList[0];

  return {
    title: safeCleanString(parsed.title) || safeCleanString(input.productNameHint),
    brand: safeCleanString(parsed.brand) || safeCleanString(input.brandHint) || 'ORLIVA',
    categorySuggestion: matchedCat,
    shortDescription: safeCleanString(parsed.shortDescription),
    description: safeCleanString(parsed.description),
    features: safeCleanString(parsed.features),
    tags: safeCleanArray(parsed.tags).slice(0, 8),
    seoTitle: safeCleanString(parsed.seoTitle),
    seoDescription: safeCleanString(parsed.seoDescription),
    modelUsed,
  };
}

