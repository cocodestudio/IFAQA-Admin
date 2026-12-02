import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_SESSION_COOKIE, verifyAdminSessionValue } from '@/lib/admin-session';

interface ExtractImageInput {
  mimeType: string;
  data: string; // raw base64 (no data: prefix)
}

interface ExtractCategoryInput {
  id: string;
  name: string;
}

interface ExtractRequestBody {
  images?: ExtractImageInput[];
  categories?: ExtractCategoryInput[];
  availableForms?: string[];
  hintName?: string;
}

export interface ExtractedRemedyDraft {
  name: string;
  urduName: string;
  romanUrduName: string;
  suggestedSku: string;
  categoryId: string;
  suggestedCategoryName: string;
  form: string;
  packagingSize: string;
  containerType: string;
  shortDescription: string;
  longDescription: string;
  therapeuticIndications: string[];
  herbalIngredients: Array<{
    botanicalName: string;
    commonName: string;
    partUsed: string;
    proportion: string;
  }>;
  dosageAmount: string;
  dosageTiming: string;
  dosageAnupana: string;
  contraindications: string[];
  detectedMrpINR: number | null;
  confidenceNote: string;
  modelUsed?: string;
}

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGES = 4;
const MAX_BASE64_CHARS_PER_IMAGE = 2_400_000; // ~1.7MB binary per image
const MAX_TOTAL_BASE64_CHARS = 6_000_000;

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING' },
    urduName: { type: 'STRING' },
    romanUrduName: { type: 'STRING' },
    suggestedSku: { type: 'STRING' },
    categoryId: { type: 'STRING' },
    suggestedCategoryName: { type: 'STRING' },
    form: { type: 'STRING' },
    packagingSize: { type: 'STRING' },
    containerType: { type: 'STRING' },
    shortDescription: { type: 'STRING' },
    longDescription: { type: 'STRING' },
    therapeuticIndications: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
    herbalIngredients: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          botanicalName: { type: 'STRING' },
          commonName: { type: 'STRING' },
          partUsed: { type: 'STRING' },
          proportion: { type: 'STRING' },
        },
        required: ['botanicalName', 'commonName', 'partUsed', 'proportion'],
      },
    },
    dosageAmount: { type: 'STRING' },
    dosageTiming: { type: 'STRING' },
    dosageAnupana: { type: 'STRING' },
    contraindications: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
    detectedMrpINR: { type: 'NUMBER', nullable: true },
    confidenceNote: { type: 'STRING' },
  },
  required: [
    'name',
    'urduName',
    'romanUrduName',
    'suggestedSku',
    'categoryId',
    'suggestedCategoryName',
    'form',
    'packagingSize',
    'containerType',
    'shortDescription',
    'longDescription',
    'therapeuticIndications',
    'herbalIngredients',
    'dosageAmount',
    'dosageTiming',
    'dosageAnupana',
    'contraindications',
    'confidenceNote',
  ],
};

async function callGeminiModel(
  model: string,
  apiKey: string,
  parts: Array<Record<string, unknown>>
): Promise<{ ok: true; draft: ExtractedRemedyDraft } | { ok: false; status: number; message: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    }),
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let parsedMsg = `Gemini API HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed?.error?.message) parsedMsg = parsed.error.message;
    } catch {
      // keep fallback message
    }
    return { ok: false, status: res.status, message: parsedMsg };
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText = json?.candidates?.[0]?.content?.parts
    ?.map((p) => p.text || '')
    .join('')
    .trim();

  if (!rawText) {
    return { ok: false, status: 502, message: 'Gemini returned an empty response.' };
  }

  try {
    const draft = JSON.parse(rawText) as ExtractedRemedyDraft;
    return { ok: true, draft: { ...draft, modelUsed: model } };
  } catch {
    return { ok: false, status: 502, message: 'Failed to parse Gemini JSON output.' };
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionCookie = request.cookies.get(ADMIN_SESSION_COOKIE);
    const validAdmin = await verifyAdminSessionValue(sessionCookie?.value);
    if (!validAdmin) {
      return NextResponse.json(
        { error: 'Unauthorized: Please sign in to the Admin Portal again.' },
        { status: 401 }
      );
    }

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured in admin environment variables.' },
        { status: 503 }
      );
    }

    const body = (await request.json().catch(() => null)) as ExtractRequestBody | null;
    const rawImages = Array.isArray(body?.images) ? body.images.slice(0, MAX_IMAGES) : [];
    const hintName = (body?.hintName || '').trim().slice(0, 120);

    if (rawImages.length === 0 && !hintName) {
      return NextResponse.json(
        { error: 'Upload at least 1 product image (or enter a product name hint) to analyze.' },
        { status: 400 }
      );
    }

    let totalBase64Chars = 0;
    const validImages: ExtractImageInput[] = [];
    for (const img of rawImages) {
      const mimeType = String(img?.mimeType || '').trim().toLowerCase();
      const data = String(img?.data || '').replace(/\s+/g, '');
      if (!ALLOWED_IMAGE_MIME.has(mimeType) || !data) {
        return NextResponse.json(
          { error: 'Only JPEG, PNG, or WebP images are supported for AI extraction.' },
          { status: 400 }
        );
      }
      if (data.length > MAX_BASE64_CHARS_PER_IMAGE) {
        return NextResponse.json(
          { error: 'One of the uploaded images is too large. Please use compressed photos.' },
          { status: 400 }
        );
      }
      totalBase64Chars += data.length;
      if (totalBase64Chars > MAX_TOTAL_BASE64_CHARS) {
        return NextResponse.json(
          { error: 'Combined image payload too large. Try up to 3 product photos at once.' },
          { status: 400 }
        );
      }
      validImages.push({ mimeType, data });
    }

    const categories = Array.isArray(body?.categories) ? body.categories.slice(0, 50) : [];
    const availableForms = Array.isArray(body?.availableForms)
      ? body.availableForms.slice(0, 30)
      : ['Majun', 'Safoof', 'Sharbat', 'Arq', 'Hab', 'Khamira', 'Kushta', 'Raughan', 'Marham'];

    const categoryContext =
      categories.length > 0
        ? categories.map((c) => `- id: "${c.id}" | name: "${c.name}"`).join('\n')
        : '(No categories created yet — return empty string "" for categoryId and suggest a good new name in suggestedCategoryName)';

    const promptText = `You are an expert Unani and Ayurvedic pharmaceutical cataloger for "IFAQA Herbal Remedies" (Saharanpur, India).
Inspect the attached product photograph(s) carefully — read ALL visible text on front/back labels (English, Urdu, Hindi, Latin botanical ingredients, pack size, MRP, dosage instructions, warnings).
${hintName ? `Product name hint from operator: "${hintName}"\n` : ''}
Existing store categories:
${categoryContext}

Preferred dosage forms: ${availableForms.join(', ')}

Rules:
1. Extract "name" (proper title case), "urduName" (accurate Urdu Nastaliq script, e.g. "جوارش کمونی کبیر"), and "romanUrduName".
2. Generate a clean uppercase "suggestedSku" starting with "IFA-" (e.g. "IFA-MAJ-01").
3. For "categoryId": pick the exact best-matching "id" from the Existing store categories above if a good match exists; otherwise set "categoryId": "" and fill "suggestedCategoryName" (e.g. "Digestive Care").
4. For "form": pick from Preferred dosage forms when applicable, or specify the accurate Unani form (e.g. "Qurs", "Itrifal", "Lauq", "Tila", "Capsule").
5. Fill "packagingSize" (e.g. "200g", "250ml", "60 Tablets") and "containerType" (e.g. "Amber Glass Jar", "Sealed HDPE Bottle") from visible packaging.
6. Write "shortDescription" (1 crisp retail sentence, <=140 chars) and "longDescription" (2-3 dignified clinical paragraphs covering composition & traditional Unani use, no exaggerated miracle claims).
7. Populate "therapeuticIndications" (3-6 concise strings), "herbalIngredients" (latin "botanicalName", "commonName", "partUsed", "proportion" — read from label if printed, otherwise classical Unani composition), and "dosageAmount", "dosageTiming", "dosageAnupana", "contraindications".
8. For "detectedMrpINR": ONLY set a number if an Indian MRP/price is clearly printed on the label; otherwise return null.
9. In "confidenceNote": concisely summarize in 1 sentence what was read directly from packaging vs inferred from classical formulation notes so staff know what to double-check.`;

    const parts: Array<Record<string, unknown>> = [
      { text: promptText },
      ...validImages.map((img) => ({
        inlineData: {
          mimeType: img.mimeType,
          data: img.data,
        },
      })),
    ];

    const primaryModel = (process.env.GEMINI_MODEL || 'gemini-3.5-flash').trim();
    const fallbackModel = 'gemini-3.5-flash-lite';

    let result = await callGeminiModel(primaryModel, apiKey, parts);
    if (
      !result.ok &&
      primaryModel !== fallbackModel &&
      [404, 429, 500, 503].includes(result.status)
    ) {
      result = await callGeminiModel(fallbackModel, apiKey, parts);
    }

    if (!result.ok) {
      return NextResponse.json({ error: result.message }, { status: result.status >= 400 ? result.status : 502 });
    }

    return NextResponse.json({ success: true, draft: result.draft });
  } catch (err) {
    console.warn('[AI Extract Remedy Error]', err);
    return NextResponse.json(
      { error: 'Unable to extract product details right now. Please try again.' },
      { status: 500 }
    );
  }
}
