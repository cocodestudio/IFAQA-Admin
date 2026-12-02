export interface CompressedAiImage {
  mimeType: string;
  data: string;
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

const CUSTOM_FORMS_KEY = 'ifaqa_custom_remedy_forms';
const CUSTOM_COURIERS_KEY = 'ifaqa_custom_couriers';

export function getSavedCustomOptions(kind: 'forms' | 'couriers'): string[] {
  if (typeof window === 'undefined') return [];
  const key = kind === 'forms' ? CUSTOM_FORMS_KEY : CUSTOM_COURIERS_KEY;
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function persistCustomOption(kind: 'forms' | 'couriers', value: string): string[] {
  const clean = value.trim();
  if (!clean || typeof window === 'undefined') return getSavedCustomOptions(kind);
  const key = kind === 'forms' ? CUSTOM_FORMS_KEY : CUSTOM_COURIERS_KEY;
  const existing = getSavedCustomOptions(kind);
  const deduped = Array.from(new Set([...existing, clean]));
  try {
    localStorage.setItem(key, JSON.stringify(deduped));
  } catch {
    // Ignore quota issues
  }
  return deduped;
}

/**
 * Resizes and compresses a File, DataURL, or accessible image URL on an offscreen canvas
 * so multimodal Gemini extraction uploads quickly (~100-180KB per photo).
 */
export async function compressImageForAi(source: File | string): Promise<CompressedAiImage | null> {
  if (typeof window === 'undefined') return null;

  let objectUrl: string | null = null;
  try {
    let imgSrc: string;
    if (typeof source === 'string') {
      const trimmed = source.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith('data:image/')) {
        imgSrc = trimmed;
      } else {
        const res = await fetch(trimmed, { mode: 'cors' });
        if (!res.ok) return null;
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        imgSrc = objectUrl;
      }
    } else {
      objectUrl = URL.createObjectURL(source);
      imgSrc = objectUrl;
    }

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = imgSrc;
    });

    const maxEdge = 1024;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const targetW = Math.max(1, Math.round((img.naturalWidth || 512) * scale));
    const targetH = Math.max(1, Math.round((img.naturalHeight || 512) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    return {
      mimeType: 'image/jpeg',
      data: dataUrl.slice(commaIdx + 1),
    };
  } catch {
    return null;
  } finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
