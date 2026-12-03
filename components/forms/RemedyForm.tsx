'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { HerbalRemedy, RemedyForm as FormType, AilmentCategory, AilmentCategoryId } from '@/lib/types';
import { createRemedy, updateRemedy, getAilmentsAsync, createAilment } from '@/lib/data-service';
import { uploadMedia } from '@/lib/storage-service';
import {
  compressImageForAi,
  ExtractedRemedyDraft,
  getSavedCustomOptions,
  persistCustomOption,
} from '@/lib/ai-remedy-client';
import { triggerNavigationProgress } from '@/lib/nav-progress';
import { FormInput, FormTextarea, FormSelect } from '../ui/FormInput';
import { BotanicalIngredientsEditor } from './BotanicalIngredientsEditor';
import { RuledBadge } from '../ui/ArchitecturalBadge';
import {
  Upload,
  AlertCircle,
  Save,
  Plus,
  X,
  Leaf,
  IndianRupee,
  ImageIcon,
  Star,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  CheckCircle2,
  Loader2,
} from 'lucide-react';

interface RemedyFormProps {
  initialData?: HerbalRemedy;
  isEdit?: boolean;
}

const MAX_REMEDY_PHOTOS = 10;

const FORMS: FormType[] = [
  'Majun',
  'Safoof',
  'Sharbat',
  'Arq',
  'Hab',
  'Khamira',
  'Kushta',
  'Raughan',
  'Marham',
];

function dedupePhotos(primary?: string, list?: string[]): { primaryImage: string; images: string[] } {
  const seen = new Set<string>();
  const ordered: string[] = [];
  if (primary && primary.trim()) {
    const clean = primary.trim();
    seen.add(clean);
    ordered.push(clean);
  }
  for (const item of list || []) {
    const clean = (item || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      ordered.push(clean);
    }
  }
  const capped = ordered.slice(0, MAX_REMEDY_PHOTOS);
  return {
    primaryImage: capped[0] || '',
    images: capped,
  };
}

export function RemedyForm({ initialData, isEdit = false }: RemedyFormProps) {
  const router = useRouter();
  const [ailments, setAilments] = useState<AilmentCategory[]>([]);
  const [customForms, setCustomForms] = useState<string[]>([]);

  const initialMedia = dedupePhotos(
    initialData?.primaryImage || '',
    initialData?.images || []
  );

  const [formData, setFormData] = useState<Partial<HerbalRemedy>>({
    name: initialData?.name || '',
    urduName: initialData?.urduName || '',
    romanUrduName: initialData?.romanUrduName || '',
    sku: initialData?.sku || '',
    categoryId: initialData?.categoryId,
    categoryName: initialData?.categoryName || '',
    shortDescription: initialData?.shortDescription || '',
    longDescription: initialData?.longDescription || '',
    therapeuticIndications: initialData?.therapeuticIndications || [],
    herbalIngredients: initialData?.herbalIngredients || [],
    dosageInstructions: initialData?.dosageInstructions || {
      amount: '',
      timing: '',
      anupana: '',
      contraindications: [],
    },
    form: initialData?.form || 'Majun',
    packaging: initialData?.packaging || {
      size: '',
      containerType: '',
    },
    pricePKR: initialData?.pricePKR ?? 0,
    comparePricePKR: initialData?.comparePricePKR,
    priceUSD: initialData?.priceUSD ?? 15.0,
    freeDelivery:
      initialData?.freeDelivery !== undefined
        ? initialData.freeDelivery
        : !(typeof initialData?.deliveryChargePKR === 'number' && initialData.deliveryChargePKR > 0),
    deliveryChargePKR:
      initialData?.freeDelivery === true
        ? 0
        : Math.max(0, Math.round(Number(initialData?.deliveryChargePKR) || 0)),
    returnAllowed: Boolean(initialData?.returnAllowed),
    replacementAllowed: Boolean(initialData?.replacementAllowed),
    returnWindowDays:
      typeof initialData?.returnWindowDays === 'number' && initialData.returnWindowDays > 0
        ? initialData.returnWindowDays
        : 7,
    stockQuantity: initialData?.stockQuantity ?? 50,
    isAvailable: initialData?.isAvailable !== false,
    isFeatured: !!initialData?.isFeatured,
    isBestSeller: !!initialData?.isBestSeller,
    images: initialMedia.images,
    primaryImage: initialMedia.primaryImage,
  });

  const [indicationInput, setIndicationInput] = useState('');
  const [contraindicationInput, setContraindicationInput] = useState('');
  const [galleryUrlInput, setGalleryUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);

  // Gemini AI extraction state
  const localFileMapRef = useRef<Map<string, File>>(new Map());
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [autoAnalyzeOnUpload, setAutoAnalyzeOnUpload] = useState(!isEdit);
  const [onlyFillEmpty, setOnlyFillEmpty] = useState(isEdit);
  const [aiSummary, setAiSummary] = useState<{
    note: string;
    modelUsed?: string;
    suggestedCategoryName?: string;
    detectedMrpINR?: number | null;
  } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // Inline custom Category & Form creation state
  const [showNewCategoryBox, setShowNewCategoryBox] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatUrdu, setNewCatUrdu] = useState('');
  const [creatingCat, setCreatingCat] = useState(false);

  const [showCustomFormBox, setShowCustomFormBox] = useState(false);
  const [customFormInput, setCustomFormInput] = useState('');

  useEffect(() => {
    const saved = getSavedCustomOptions('forms');
    const initialForm = initialData?.form ? [initialData.form] : [];
    setCustomForms(Array.from(new Set([...saved, ...initialForm])));

    getAilmentsAsync()
      .then((list) => {
        setAilments(list);
        if (list.length > 0 && !formData.categoryId) {
          setFormData((prev) => ({
            ...prev,
            categoryId: list[0].id as AilmentCategoryId,
            categoryName: list[0].name,
          }));
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allFormOptions = Array.from(
    new Set([...FORMS, ...customForms, ...(formData.form ? [formData.form] : [])])
  );

  const allPhotos = formData.images || [];
  const mainPhoto = formData.primaryImage || allPhotos[0] || '';
  const extraPhotos = allPhotos.filter((img) => img !== mainPhoto);
  const remainingPhotoSlots = Math.max(0, MAX_REMEDY_PHOTOS - allPhotos.length);

  const handleCategoryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === '__add_new__') {
      setShowNewCategoryBox(true);
      return;
    }
    setShowNewCategoryBox(false);
    const selectedCat = ailments.find((a) => a.id === val);
    setFormData((prev) => ({
      ...prev,
      categoryId: val as AilmentCategoryId,
      categoryName: selectedCat ? selectedCat.name : prev.categoryName,
    }));
  };

  const handleCreateInlineCategory = async (nameOverride?: string, urduOverride?: string) => {
    const cleanName = (nameOverride ?? newCatName).trim();
    if (!cleanName) return;
    setCreatingCat(true);
    setErrorMessage(null);
    try {
      const slug = cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      const created = await createAilment({
        name: cleanName,
        urduName: (urduOverride ?? newCatUrdu).trim() || cleanName,
        romanName: cleanName,
        slug: slug || `cat-${Date.now()}`,
        tagline: `${cleanName} formulations`,
        description: `Traditional herbal remedies for ${cleanName.toLowerCase()}.`,
        iconIdentifier: 'leaf',
        bannerImage: '/images/hero-botanical.jpg',
        displayOrder: ailments.length + 1,
        remedyCount: 0,
        isActive: true,
      });
      setAilments((prev) => [...prev.filter((c) => c.id !== created.id), created]);
      setFormData((prev) => ({
        ...prev,
        categoryId: created.id as AilmentCategoryId,
        categoryName: created.name,
      }));
      setNewCatName('');
      setNewCatUrdu('');
      setShowNewCategoryBox(false);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to create category');
    } finally {
      setCreatingCat(false);
    }
  };

  const handleFormSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === '__add_custom__') {
      setShowCustomFormBox(true);
      return;
    }
    setShowCustomFormBox(false);
    setFormData((prev) => ({ ...prev, form: val as FormType }));
  };

  const handleAddCustomForm = () => {
    const clean = customFormInput.trim();
    if (!clean) return;
    const updated = persistCustomOption('forms', clean);
    setCustomForms((prev) => Array.from(new Set([...prev, ...updated, clean])));
    setFormData((prev) => ({ ...prev, form: clean as FormType }));
    setCustomFormInput('');
    setShowCustomFormBox(false);
  };

  const applyAiDraftToForm = (draft: ExtractedRemedyDraft) => {
    const matchedCategory = ailments.find(
      (a) =>
        a.id === draft.categoryId ||
        a.name.toLowerCase() === (draft.suggestedCategoryName || '').toLowerCase()
    );

    if (draft.form && !allFormOptions.includes(draft.form)) {
      const updated = persistCustomOption('forms', draft.form);
      setCustomForms((prev) => Array.from(new Set([...prev, ...updated, draft.form])));
    }

    setFormData((prev) => {
      const keepExisting = onlyFillEmpty;
      const pickStr = (curr: string | undefined, next: string) =>
        keepExisting && curr && curr.trim() ? curr : next || curr || '';

      const nextIndications =
        keepExisting && prev.therapeuticIndications && prev.therapeuticIndications.length > 0
          ? prev.therapeuticIndications
          : Array.isArray(draft.therapeuticIndications) && draft.therapeuticIndications.length > 0
            ? draft.therapeuticIndications
            : prev.therapeuticIndications || [];

      const nextIngredients =
        keepExisting && prev.herbalIngredients && prev.herbalIngredients.length > 0
          ? prev.herbalIngredients
          : Array.isArray(draft.herbalIngredients) && draft.herbalIngredients.length > 0
            ? draft.herbalIngredients
            : prev.herbalIngredients || [];

      const nextContra =
        keepExisting &&
        prev.dosageInstructions?.contraindications &&
        prev.dosageInstructions.contraindications.length > 0
          ? prev.dosageInstructions.contraindications
          : Array.isArray(draft.contraindications)
            ? draft.contraindications
            : [];

      const nextCategoryId =
        keepExisting && prev.categoryId
          ? prev.categoryId
          : matchedCategory
            ? (matchedCategory.id as AilmentCategoryId)
            : prev.categoryId;

      const nextCategoryName =
        keepExisting && prev.categoryName
          ? prev.categoryName
          : matchedCategory
            ? matchedCategory.name
            : prev.categoryName;

      return {
        ...prev,
        name: pickStr(prev.name, draft.name),
        urduName: pickStr(prev.urduName, draft.urduName),
        romanUrduName: pickStr(prev.romanUrduName, draft.romanUrduName),
        sku: isEdit ? prev.sku : pickStr(prev.sku, draft.suggestedSku),
        categoryId: nextCategoryId,
        categoryName: nextCategoryName,
        form: (keepExisting && prev.form ? prev.form : draft.form || prev.form) as FormType,
        packaging: {
          size: pickStr(prev.packaging?.size, draft.packagingSize),
          containerType: pickStr(prev.packaging?.containerType, draft.containerType),
        },
        shortDescription: pickStr(prev.shortDescription, draft.shortDescription),
        longDescription: pickStr(prev.longDescription, draft.longDescription),
        therapeuticIndications: nextIndications,
        herbalIngredients: nextIngredients,
        dosageInstructions: {
          amount: pickStr(prev.dosageInstructions?.amount, draft.dosageAmount),
          timing: pickStr(prev.dosageInstructions?.timing, draft.dosageTiming),
          anupana: pickStr(prev.dosageInstructions?.anupana, draft.dosageAnupana),
          contraindications: nextContra,
        },
      };
    });

    setAiSummary({
      note: draft.confidenceNote || 'Product details extracted from uploaded photo(s).',
      modelUsed: draft.modelUsed,
      suggestedCategoryName: !matchedCategory ? draft.suggestedCategoryName : undefined,
      detectedMrpINR: draft.detectedMrpINR ?? null,
    });
  };

  const runGeminiExtraction = async (filesOverride?: File[]) => {
    setAiAnalyzing(true);
    setAiError(null);

    try {
      const sources: Array<File | string> =
        filesOverride && filesOverride.length > 0
          ? filesOverride.slice(0, 4)
          : allPhotos
              .slice(0, 4)
              .map((url) => localFileMapRef.current.get(url) || url);

      const compressed = (await Promise.all(sources.map((src) => compressImageForAi(src)))).filter(
        (item): item is { mimeType: string; data: string } => item !== null
      );

      if (compressed.length === 0 && !formData.name?.trim()) {
        throw new Error('Upload at least 1 product image (or enter product name) to analyze with AI.');
      }

      const res = await fetch('/api/ai/extract-remedy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: compressed,
          categories: ailments.map((a) => ({ id: a.id, name: a.name })),
          availableForms: allFormOptions,
          hintName: formData.name?.trim() || '',
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        draft?: ExtractedRemedyDraft;
        error?: string;
      } | null;

      if (!res.ok || !data?.draft) {
        throw new Error(data?.error || 'AI could not analyze the uploaded photo(s).');
      }

      applyAiDraftToForm(data.draft);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'AI extraction failed');
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleAiDropzoneUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const accepted = files.slice(0, Math.max(1, remainingPhotoSlots || MAX_REMEDY_PHOTOS));
    setUploading(true);
    setErrorMessage(null);
    setPhotoNotice(null);

    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < accepted.length; i++) {
        const file = accepted[i];
        const url = await uploadMedia(
          file,
          `remedies/${formData.sku || 'temp'}/photo_${Date.now()}_${i}_${file.name}`
        );
        localFileMapRef.current.set(url, file);
        uploadedUrls.push(url);
      }

      setFormData((prev) => {
        const current = prev.images || [];
        const merged = Array.from(new Set([...current, ...uploadedUrls])).slice(
          0,
          MAX_REMEDY_PHOTOS
        );
        return {
          ...prev,
          primaryImage: prev.primaryImage || merged[0] || '',
          images: merged,
        };
      });

      if (autoAnalyzeOnUpload) {
        await runGeminiExtraction(accepted);
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Photo upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleMainImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErrorMessage(null);
    setPhotoNotice(null);
    try {
      const url = await uploadMedia(
        file,
        `remedies/${formData.sku || 'temp'}/main_${Date.now()}_${file.name}`
      );
      localFileMapRef.current.set(url, file);
      setFormData((prev) => {
        const nextList = [url, ...(prev.images || []).filter((x) => x !== url && x !== prev.primaryImage)].slice(
          0,
          MAX_REMEDY_PHOTOS
        );
        return {
          ...prev,
          primaryImage: url,
          images: nextList,
        };
      });
      if (autoAnalyzeOnUpload && !formData.name?.trim()) {
        await runGeminiExtraction([file]);
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Main photo upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleGalleryFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    if (remainingPhotoSlots <= 0) {
      setPhotoNotice(`Maximum limit of ${MAX_REMEDY_PHOTOS} photos reached. Remove one before adding more.`);
      e.target.value = '';
      return;
    }

    const accepted = files.slice(0, remainingPhotoSlots);
    if (files.length > remainingPhotoSlots) {
      setPhotoNotice(
        `Only ${remainingPhotoSlots} more photo slot${remainingPhotoSlots === 1 ? '' : 's'} left (max ${MAX_REMEDY_PHOTOS}).`
      );
    } else {
      setPhotoNotice(null);
    }

    setUploading(true);
    setErrorMessage(null);
    try {
      const uploadedUrls: string[] = [];
      for (const file of accepted) {
        const url = await uploadMedia(
          file,
          `remedies/${formData.sku || 'temp'}/gallery_${Date.now()}_${file.name}`
        );
        localFileMapRef.current.set(url, file);
        uploadedUrls.push(url);
      }

      setFormData((prev) => {
        const current = prev.images || [];
        const merged = Array.from(new Set([...current, ...uploadedUrls])).slice(
          0,
          MAX_REMEDY_PHOTOS
        );
        return {
          ...prev,
          primaryImage: prev.primaryImage || merged[0] || '',
          images: merged,
        };
      });
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Gallery upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleAddGalleryUrl = () => {
    const clean = galleryUrlInput.trim();
    if (!clean) return;
    if (remainingPhotoSlots <= 0) {
      setPhotoNotice(`Maximum limit of ${MAX_REMEDY_PHOTOS} photos reached.`);
      return;
    }
    if (allPhotos.includes(clean)) {
      setPhotoNotice('This photo URL is already added.');
      return;
    }
    setPhotoNotice(null);
    setFormData((prev) => {
      const next = [...(prev.images || []), clean].slice(0, MAX_REMEDY_PHOTOS);
      return {
        ...prev,
        primaryImage: prev.primaryImage || clean,
        images: next,
      };
    });
    setGalleryUrlInput('');
  };

  const handleSetAsMain = (url: string) => {
    setFormData((prev) => {
      const rest = (prev.images || []).filter((img) => img !== url);
      return {
        ...prev,
        primaryImage: url,
        images: [url, ...rest],
      };
    });
  };

  const handleMoveExtraPhoto = (url: string, direction: 'left' | 'right') => {
    const idx = extraPhotos.indexOf(url);
    if (idx === -1) return;
    const targetIdx = direction === 'left' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= extraPhotos.length) return;

    const reorderedExtras = [...extraPhotos];
    [reorderedExtras[idx], reorderedExtras[targetIdx]] = [
      reorderedExtras[targetIdx],
      reorderedExtras[idx],
    ];

    setFormData((prev) => ({
      ...prev,
      images: mainPhoto ? [mainPhoto, ...reorderedExtras] : reorderedExtras,
    }));
  };

  const handleRemovePhoto = (url: string) => {
    setPhotoNotice(null);
    setFormData((prev) => {
      const remaining = (prev.images || []).filter((img) => img !== url);
      const nextPrimary =
        prev.primaryImage === url ? remaining[0] || '' : prev.primaryImage || remaining[0] || '';
      return {
        ...prev,
        primaryImage: nextPrimary,
        images: remaining,
      };
    });
  };

  const addIndication = () => {
    if (!indicationInput.trim()) return;
    setFormData((prev) => ({
      ...prev,
      therapeuticIndications: [...(prev.therapeuticIndications || []), indicationInput.trim()],
    }));
    setIndicationInput('');
  };

  const removeIndication = (idx: number) => {
    setFormData((prev) => ({
      ...prev,
      therapeuticIndications: (prev.therapeuticIndications || []).filter((_, i) => i !== idx),
    }));
  };

  const addContraindication = () => {
    if (!contraindicationInput.trim()) return;
    setFormData((prev) => ({
      ...prev,
      dosageInstructions: {
        ...prev.dosageInstructions!,
        contraindications: [
          ...(prev.dosageInstructions?.contraindications || []),
          contraindicationInput.trim(),
        ],
      },
    }));
    setContraindicationInput('');
  };

  const removeContraindication = (idx: number) => {
    setFormData((prev) => ({
      ...prev,
      dosageInstructions: {
        ...prev.dosageInstructions!,
        contraindications: (prev.dosageInstructions?.contraindications || []).filter(
          (_, i) => i !== idx
        ),
      },
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);

    try {
      const cleaned = dedupePhotos(formData.primaryImage, formData.images);
      const payload: Partial<HerbalRemedy> = {
        ...formData,
        primaryImage: cleaned.primaryImage || '/images/remedies/placeholder.jpg',
        images:
          cleaned.images.length > 0 ? cleaned.images : ['/images/remedies/placeholder.jpg'],
      };

      if (isEdit && initialData?.id) {
        await updateRemedy(initialData.id, payload);
      } else {
        await createRemedy(payload);
      }
      triggerNavigationProgress('/remedies');
      router.push('/remedies');
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save remedy');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-6">
      {errorMessage && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-red-900 text-sm flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-red-700 shrink-0" strokeWidth={1.6} />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start w-full">
        {/* Left 8 Columns */}
        <div className="xl:col-span-8 space-y-6 min-w-0">
          {/* 0. Gemini AI Photo-to-Product Auto-Fill */}
          <section className="p-5 sm:p-6 bg-gradient-to-br from-[#F4F8F5] to-white rounded-xl border border-[#165A45]/20 shadow-luxury-card space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#165A45]/10 pb-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#165A45] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <Sparkles className="w-4 h-4" strokeWidth={1.75} />
                </div>
                <div>
                  <h2 className="font-serif font-normal text-lg text-ifaqa-plum">
                    AI smart catalog fill (Gemini)
                  </h2>
                  <p className="text-xs text-[#5A6962]">
                    Upload 1–4 photos (front label + back ingredients/dosage) — all product details auto-fill except price &amp; stock.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label
                  className={`h-9 px-4 rounded-lg bg-[#165A45] text-white text-xs font-medium inline-flex items-center gap-2 transition-colors ${
                    aiAnalyzing || uploading
                      ? 'opacity-60 cursor-wait'
                      : 'hover:bg-ifaqa-plum cursor-pointer'
                  }`}
                >
                  {aiAnalyzing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                  ) : (
                    <Upload className="w-3.5 h-3.5" strokeWidth={1.75} />
                  )}
                  <span>
                    {aiAnalyzing
                      ? 'Reading labels...'
                      : uploading
                        ? 'Uploading...'
                        : 'Upload photos & auto-fill'}
                  </span>
                  <input
                    type="file"
                    multiple
                    disabled={aiAnalyzing || uploading}
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAiDropzoneUpload}
                    className="hidden"
                  />
                </label>

                {(allPhotos.length > 0 || (formData.name || '').trim().length > 0) && (
                  <button
                    type="button"
                    disabled={aiAnalyzing || uploading}
                    onClick={() => runGeminiExtraction()}
                    className="h-9 px-3.5 rounded-lg border border-[#165A45]/25 bg-white text-[#165A45] text-xs font-medium hover:bg-[#ECFDF5] transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>{allPhotos.length > 0 ? 'Re-scan attached photos' : 'Draft from name'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs text-[#3E524A]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoAnalyzeOnUpload}
                  onChange={(e) => setAutoAnalyzeOnUpload(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[#165A45]"
                />
                <span>Auto-analyze when photos are uploaded</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyFillEmpty}
                  onChange={(e) => setOnlyFillEmpty(e.target.checked)}
                  className="w-3.5 h-3.5 rounded accent-[#165A45]"
                />
                <span>Only fill empty fields (keep my edits)</span>
              </label>
            </div>

            {aiError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-red-900 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0" strokeWidth={1.6} />
                <span>{aiError}</span>
              </div>
            )}

            {aiSummary && (
              <div className="p-3.5 rounded-lg border border-[#165A45]/20 bg-[#ECFDF5] text-[#064E3B] text-xs space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#165A45] shrink-0 mt-0.5" strokeWidth={1.75} />
                    <div>
                      <span className="font-semibold">AI auto-filled formulation details:</span>{' '}
                      <span>{aiSummary.note}</span>
                      {aiSummary.modelUsed && (
                        <span className="ml-1.5 font-mono text-[11px] opacity-75">
                          ({aiSummary.modelUsed})
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                {aiSummary.suggestedCategoryName && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[#065F46]">
                      Suggested category not in list: <strong>{aiSummary.suggestedCategoryName}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={creatingCat}
                      onClick={() => handleCreateInlineCategory(aiSummary.suggestedCategoryName)}
                      className="h-7 px-2.5 rounded-md bg-[#165A45] text-white text-[11px] font-medium hover:bg-ifaqa-plum transition-colors inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" strokeWidth={1.75} />
                      <span>
                        {creatingCat
                          ? 'Creating...'
                          : `Create & select "${aiSummary.suggestedCategoryName}"`}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 1. Core Identity */}
          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4">
            <div className="border-b border-ifaqa-plum/10 pb-3 flex items-center gap-2.5">
              <Leaf className="w-4 h-4 text-[#165A45] shrink-0" strokeWidth={1.6} />
              <div>
                <h2 className="font-serif font-normal text-lg text-ifaqa-plum">
                  Formulation identity
                </h2>
                <p className="text-xs text-[#5A6962]">
                  English, Urdu script, SKU code, and pharmaceutical preparation style
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormInput
                label="Remedy name *"
                required
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Jawarish Kamuni Kabir"
              />
              <FormInput
                label="Urdu script name *"
                required
                dir="rtl"
                className="font-urdu text-base"
                value={formData.urduName}
                onChange={(e) => setFormData({ ...formData, urduName: e.target.value })}
                placeholder="جوارش کمونی کبیر"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormInput
                label="Roman Urdu name"
                value={formData.romanUrduName}
                onChange={(e) => setFormData({ ...formData, romanUrduName: e.target.value })}
                placeholder="Jawarish Kamuni Kabir"
              />
              <FormInput
                label="SKU identifier *"
                required
                disabled={isEdit}
                className="font-mono"
                value={formData.sku}
                onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                placeholder="IFA-HAZ-001"
                helperText={isEdit ? 'Locked once created' : 'Unique inventory SKU'}
              />
              <div>
                <FormSelect
                  label="Health category *"
                  value={formData.categoryId || ''}
                  onChange={handleCategoryChange}
                >
                  {ailments.length === 0 ? (
                    <option value="">Select or create category...</option>
                  ) : (
                    <>
                      {!formData.categoryId && <option value="">Select a category...</option>}
                      {ailments.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </>
                  )}
                  <option value="__add_new__">+ Add new category...</option>
                </FormSelect>
              </div>
            </div>

            {showNewCategoryBox && (
              <div className="p-3.5 rounded-lg border border-ifaqa-plum/15 bg-ifaqa-linen space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-ifaqa-plum">
                    Create new health category
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowNewCategoryBox(false)}
                    className="text-xs text-[#5A6962] hover:text-ifaqa-plum"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Category name (e.g. Heart Care)"
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                    className="px-3 py-2 rounded-lg text-xs bg-white border border-ifaqa-plum/15 text-ifaqa-plum focus:outline-none focus:border-ifaqa-plum"
                  />
                  <input
                    type="text"
                    dir="rtl"
                    placeholder="Urdu name (optional)"
                    value={newCatUrdu}
                    onChange={(e) => setNewCatUrdu(e.target.value)}
                    className="px-3 py-2 rounded-lg text-xs font-urdu bg-white border border-ifaqa-plum/15 text-ifaqa-plum focus:outline-none focus:border-ifaqa-plum"
                  />
                  <button
                    type="button"
                    disabled={creatingCat || !newCatName.trim()}
                    onClick={() => handleCreateInlineCategory()}
                    className="h-9 px-3.5 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium hover:bg-[#165A45] transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>{creatingCat ? 'Saving...' : 'Add category'}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <FormSelect
                label="Form *"
                value={formData.form}
                onChange={handleFormSelectChange}
              >
                {allFormOptions.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
                <option value="__add_custom__">+ Add custom form...</option>
              </FormSelect>
              <FormInput
                label="Pack size"
                value={formData.packaging?.size}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    packaging: { ...formData.packaging!, size: e.target.value },
                  })
                }
                placeholder="200g Jar"
              />
              <FormInput
                label="Container"
                value={formData.packaging?.containerType}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    packaging: { ...formData.packaging!, containerType: e.target.value },
                  })
                }
                placeholder="Amber glass jar"
              />
            </div>

            {showCustomFormBox && (
              <div className="p-3 rounded-lg border border-ifaqa-plum/15 bg-ifaqa-linen flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="text"
                  placeholder="Custom dosage form (e.g. Qurs, Itrifal, Tila, Capsule)"
                  value={customFormInput}
                  onChange={(e) => setCustomFormInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomForm();
                    }
                  }}
                  className="flex-1 px-3 py-2 rounded-lg text-xs bg-white border border-ifaqa-plum/15 text-ifaqa-plum focus:outline-none focus:border-ifaqa-plum"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!customFormInput.trim()}
                    onClick={handleAddCustomForm}
                    className="h-8 px-3 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium hover:bg-[#165A45] disabled:opacity-50"
                  >
                    Add form
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCustomFormBox(false)}
                    className="h-8 px-2.5 text-xs text-[#5A6962] hover:text-ifaqa-plum"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 2. Expanded Product Photography Studio (1 Main + Up to 9 Gallery = 10 Max) */}
          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-5">
            <div className="border-b border-ifaqa-plum/10 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <ImageIcon className="w-4 h-4 text-[#165A45] shrink-0" strokeWidth={1.6} />
                <div>
                  <h2 className="font-serif font-normal text-lg text-ifaqa-plum">
                    Product photographs & gallery
                  </h2>
                  <p className="text-xs text-[#5A6962]">
                    Set 1 primary hero photograph and up to {MAX_REMEDY_PHOTOS - 1} extra gallery angles
                  </p>
                </div>
              </div>
              <RuledBadge accentColor={remainingPhotoSlots === 0 ? 'amber' : 'emerald'}>
                {allPhotos.length} / {MAX_REMEDY_PHOTOS} photos
              </RuledBadge>
            </div>

            {photoNotice && (
              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" strokeWidth={1.6} />
                <span>{photoNotice}</span>
              </div>
            )}

            {/* Main Photo Studio */}
            <div className="p-4 rounded-xl bg-ifaqa-linen border border-ifaqa-plum/10 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              <div className="md:col-span-5">
                <div className="relative aspect-[4/3] rounded-xl border border-ifaqa-plum/15 bg-ifaqa-cashmere overflow-hidden flex items-center justify-center">
                  {mainPhoto ? (
                    <img
                      src={mainPhoto}
                      alt="Primary remedy photograph"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs text-[#5A6962]">No main photo selected</span>
                  )}
                  <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-ifaqa-plum text-ifaqa-linen inline-flex items-center gap-1">
                    <Star className="w-3 h-3 text-ifaqa-mauve" strokeWidth={1.6} fill="currentColor" />
                    <span>Main photo</span>
                  </span>
                </div>
              </div>

              <div className="md:col-span-7 space-y-3">
                <FormInput
                  label="Main photo URL or path"
                  value={mainPhoto}
                  onChange={(e) => {
                    const url = e.target.value;
                    setFormData((prev) => {
                      const others = (prev.images || []).filter(
                        (img) => img !== prev.primaryImage && img !== url
                      );
                      const nextList = url
                        ? [url, ...others].slice(0, MAX_REMEDY_PHOTOS)
                        : others;
                      return {
                        ...prev,
                        primaryImage: url,
                        images: nextList,
                      };
                    });
                  }}
                  placeholder="/images/remedies/jawarish-kamuni-kabir.jpg"
                />

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="h-9 px-4 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium cursor-pointer hover:bg-[#165A45] transition-colors inline-flex items-center gap-2">
                    <Upload className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>{uploading ? 'Uploading...' : 'Replace main photo'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleMainImageUpload}
                      className="hidden"
                    />
                  </label>
                  {mainPhoto && (
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(mainPhoto)}
                      className="h-9 px-3 rounded-lg border border-red-200 bg-white text-red-700 text-xs font-medium hover:bg-red-50 transition-colors inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Additional Gallery Photos Controls & Grid */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-medium text-ifaqa-plum">
                    Additional gallery photos ({extraPhotos.length})
                  </h3>
                  <p className="text-xs text-[#5A6962]">
                    Customers can swipe these extra product angles on the detail page
                  </p>
                </div>
                <label
                  className={`h-9 px-4 rounded-lg border text-xs font-medium inline-flex items-center gap-2 shrink-0 transition-colors ${
                    remainingPhotoSlots === 0
                      ? 'border-ifaqa-plum/10 bg-ifaqa-linen text-[#5A6962] cursor-not-allowed'
                      : 'border-ifaqa-plum/15 bg-white text-ifaqa-plum hover:bg-ifaqa-cashmere cursor-pointer'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 text-[#5A6962]" strokeWidth={1.6} />
                  <span>
                    {uploading
                      ? 'Uploading...'
                      : remainingPhotoSlots === 0
                      ? 'Max 10 photos reached'
                      : `Upload gallery photos (${remainingPhotoSlots} left)`}
                  </span>
                  <input
                    type="file"
                    multiple
                    disabled={remainingPhotoSlots === 0 || uploading}
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleGalleryFilesUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Add Gallery Photo URL */}
              <div className="flex gap-2">
                <input
                  type="text"
                  disabled={remainingPhotoSlots === 0}
                  placeholder={
                    remainingPhotoSlots === 0
                      ? 'Photo limit (10) reached'
                      : 'Paste an extra photo URL and click Add'
                  }
                  value={galleryUrlInput}
                  onChange={(e) => setGalleryUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddGalleryUrl();
                    }
                  }}
                  className="flex-1 px-3.5 py-2 rounded-lg text-sm bg-white border border-ifaqa-plum/15 text-ifaqa-plum placeholder:text-[#5A6962]/60 focus:outline-none focus:border-ifaqa-plum disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={remainingPhotoSlots === 0 || !galleryUrlInput.trim()}
                  onClick={handleAddGalleryUrl}
                  className="h-9 px-4 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium hover:bg-[#165A45] transition-colors disabled:opacity-40 inline-flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>Add URL</span>
                </button>
              </div>

              {/* Gallery Grid */}
              {extraPhotos.length === 0 ? (
                <div className="p-6 rounded-xl border border-dashed border-ifaqa-plum/15 bg-ifaqa-linen/60 text-center text-xs text-[#5A6962]">
                  No additional gallery photos yet. Upload multiple images or add URLs (up to {MAX_REMEDY_PHOTOS} total).
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-1">
                  {extraPhotos.map((imgUrl, idx) => (
                    <div
                      key={`${imgUrl}-${idx}`}
                      className="group rounded-xl border border-ifaqa-plum/10 bg-ifaqa-linen overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-square bg-ifaqa-cashmere overflow-hidden">
                        <img
                          src={imgUrl}
                          alt={`Gallery view ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/90 text-ifaqa-plum tabular-nums">
                          #{idx + 2}
                        </span>
                      </div>

                      <div className="p-2 flex items-center justify-between gap-1 bg-white border-t border-ifaqa-plum/10">
                        <button
                          type="button"
                          onClick={() => handleSetAsMain(imgUrl)}
                          className="text-[11px] font-medium text-ifaqa-plum hover:text-[#165A45] transition-colors px-1.5 py-1 rounded hover:bg-ifaqa-cashmere"
                          title="Make this the primary photo"
                        >
                          Set main
                        </button>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveExtraPhoto(imgUrl, 'left')}
                            className="p-1 rounded text-[#5A6962] hover:text-ifaqa-plum disabled:opacity-25"
                            title="Move earlier"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.6} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === extraPhotos.length - 1}
                            onClick={() => handleMoveExtraPhoto(imgUrl, 'right')}
                            className="p-1 rounded text-[#5A6962] hover:text-ifaqa-plum disabled:opacity-25"
                            title="Move later"
                          >
                            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.6} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(imgUrl)}
                            className="p-1 rounded text-[#5A6962] hover:text-red-700 hover:bg-red-50 transition-colors"
                            title="Remove photo"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 3. Botanical Ingredients */}
          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4">
            <div className="border-b border-ifaqa-plum/10 pb-3">
              <h2 className="font-serif font-normal text-lg text-ifaqa-plum">
                Botanical ingredients
              </h2>
              <p className="text-xs text-[#5A6962]">
                Whole herbs, roots, and compounding shares displayed on the product page
              </p>
            </div>
            <BotanicalIngredientsEditor
              ingredients={formData.herbalIngredients || []}
              onChange={(ingredients) => setFormData({ ...formData, herbalIngredients: ingredients })}
            />
          </section>

          {/* 4. Descriptions & Therapeutic Indications */}
          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4">
            <div className="border-b border-ifaqa-plum/10 pb-3">
              <h2 className="font-serif font-normal text-lg text-ifaqa-plum">
                Descriptions & therapeutic benefits
              </h2>
            </div>

            <FormInput
              label="Short summary"
              value={formData.shortDescription}
              onChange={(e) => setFormData({ ...formData, shortDescription: e.target.value })}
              placeholder="Concise one-sentence summary shown on catalog cards"
            />

            <FormTextarea
              label="Full botanical & traditional description"
              value={formData.longDescription}
              onChange={(e) => setFormData({ ...formData, longDescription: e.target.value })}
              rows={5}
              placeholder="Preparation details, traditional notes, and clinical usage"
            />

            <div className="space-y-2">
              <label className="block text-xs font-medium text-ifaqa-plum">
                Therapeutic indications
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Add benefit (e.g. Bloating relief)"
                  value={indicationInput}
                  onChange={(e) => setIndicationInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addIndication();
                    }
                  }}
                  className="flex-1 px-3.5 py-2 rounded-lg text-sm bg-white border border-ifaqa-plum/15 text-ifaqa-plum focus:outline-none focus:border-ifaqa-plum"
                />
                <button
                  type="button"
                  onClick={addIndication}
                  className="h-9 px-3.5 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium hover:bg-[#165A45] transition-colors inline-flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>Add</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {(formData.therapeuticIndications || []).map((ti, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border border-ifaqa-plum/10 bg-ifaqa-cashmere text-ifaqa-plum"
                  >
                    <span>{ti}</span>
                    <button
                      type="button"
                      onClick={() => removeIndication(idx)}
                      className="hover:text-red-700"
                    >
                      <X className="w-3 h-3" strokeWidth={1.6} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* 5. Dosage & Precautions */}
          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4">
            <div className="border-b border-ifaqa-plum/10 pb-3">
              <h2 className="font-serif font-normal text-lg text-ifaqa-plum">
                Dosage & precautions
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormInput
                label="Recommended dose"
                value={formData.dosageInstructions?.amount}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    dosageInstructions: { ...formData.dosageInstructions!, amount: e.target.value },
                  })
                }
                placeholder="5g (about 1 teaspoon)"
              />
              <FormInput
                label="Timing"
                value={formData.dosageInstructions?.timing}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    dosageInstructions: { ...formData.dosageInstructions!, timing: e.target.value },
                  })
                }
                placeholder="Twice daily after meals"
              />
              <FormInput
                label="With (Anupana)"
                value={formData.dosageInstructions?.anupana}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    dosageInstructions: { ...formData.dosageInstructions!, anupana: e.target.value },
                  })
                }
                placeholder="Lukewarm water"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-ifaqa-plum">
                Contraindications
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Add precaution (e.g. Pregnancy)"
                  value={contraindicationInput}
                  onChange={(e) => setContraindicationInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addContraindication();
                    }
                  }}
                  className="flex-1 px-3.5 py-2 rounded-lg text-sm bg-white border border-ifaqa-plum/15 text-ifaqa-plum focus:outline-none focus:border-ifaqa-plum"
                />
                <button
                  type="button"
                  onClick={addContraindication}
                  className="h-9 px-3.5 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-xs font-medium hover:bg-[#165A45] transition-colors inline-flex items-center gap-1 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>Add</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {(formData.dosageInstructions?.contraindications || []).map((ci, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border border-red-200 bg-red-50 text-red-900"
                  >
                    <span>{ci}</span>
                    <button
                      type="button"
                      onClick={() => removeContraindication(idx)}
                      className="hover:text-red-700"
                    >
                      <X className="w-3 h-3" strokeWidth={1.6} />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Right 4 Columns: Sticky Pricing, Stock, Flags & Save Bar */}
        <div className="xl:col-span-4 xl:sticky xl:top-24 space-y-6">
          <section className="p-5 sm:p-6 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-4">
            <div className="border-b border-ifaqa-plum/10 pb-3 flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-[#5A6962]" strokeWidth={1.6} />
              <h2 className="font-serif font-normal text-lg text-ifaqa-plum">
                Pricing & inventory
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <FormInput
                  label="Price (INR ₹) *"
                  type="number"
                  min="1"
                  required
                  placeholder="450"
                  className="font-mono tabular-nums"
                  value={formData.pricePKR || ''}
                  onChange={(e) =>
                    setFormData({ ...formData, pricePKR: parseFloat(e.target.value) || 0 })
                  }
                />
                {aiSummary?.detectedMrpINR && aiSummary.detectedMrpINR > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({ ...prev, pricePKR: aiSummary.detectedMrpINR || prev.pricePKR }))
                    }
                    className="text-[11px] font-medium text-[#165A45] bg-[#ECFDF5] border border-[#165A45]/20 px-2 py-0.5 rounded hover:bg-[#D1FAE5] transition-colors"
                  >
                    Label MRP: ₹{aiSummary.detectedMrpINR} — Apply
                  </button>
                )}
              </div>
              <FormInput
                label="Compare at (INR ₹)"
                type="number"
                className="font-mono tabular-nums"
                value={formData.comparePricePKR || ''}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    comparePricePKR: parseFloat(e.target.value) || undefined,
                  })
                }
              />
              <FormInput
                label="Export (USD $) *"
                type="number"
                step="0.01"
                min="0.1"
                required
                className="font-mono tabular-nums"
                value={formData.priceUSD}
                onChange={(e) =>
                  setFormData({ ...formData, priceUSD: parseFloat(e.target.value) || 0 })
                }
              />
              <FormInput
                label="Stock units *"
                type="number"
                min="0"
                required
                className="font-mono tabular-nums"
                value={formData.stockQuantity}
                onChange={(e) =>
                  setFormData({ ...formData, stockQuantity: parseInt(e.target.value, 10) || 0 })
                }
              />
            </div>

            <div className="space-y-3 pt-3 border-t border-ifaqa-plum/10">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-ifaqa-plum">
                  Delivery charge (Pan-India) *
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-ifaqa-linen border border-ifaqa-plum/10 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        freeDelivery: true,
                        deliveryChargePKR: 0,
                      }))
                    }
                    className={`h-8 rounded-md transition-colors ${
                      formData.freeDelivery !== false
                        ? 'bg-[#165A45] text-white shadow-sm'
                        : 'text-[#5A6962] hover:text-ifaqa-plum'
                    }`}
                  >
                    Free delivery
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFormData((prev) => ({
                        ...prev,
                        freeDelivery: false,
                        deliveryChargePKR:
                          prev.deliveryChargePKR && prev.deliveryChargePKR > 0
                            ? prev.deliveryChargePKR
                            : 40,
                      }))
                    }
                    className={`h-8 rounded-md transition-colors ${
                      formData.freeDelivery === false
                        ? 'bg-ifaqa-plum text-white shadow-sm'
                        : 'text-[#5A6962] hover:text-ifaqa-plum'
                    }`}
                  >
                    Custom charge (₹)
                  </button>
                </div>

                {formData.freeDelivery === false ? (
                  <FormInput
                    label="Delivery fee (INR ₹) *"
                    type="number"
                    min="1"
                    required
                    placeholder="40"
                    className="font-mono tabular-nums"
                    value={formData.deliveryChargePKR || ''}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        freeDelivery: false,
                        deliveryChargePKR: Math.max(0, Math.round(parseFloat(e.target.value) || 0)),
                      }))
                    }
                    helperText="This fee will be displayed on product cards and applied at checkout."
                  />
                ) : (
                  <p className="text-[11px] text-[#165A45] bg-[#ECFDF5] border border-[#165A45]/15 rounded-md px-2.5 py-1.5">
                    Displays a <strong>FREE delivery</strong> badge on the storefront with ₹0 shipping at checkout.
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-ifaqa-plum/10">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-ifaqa-plum">
                  Return &amp; replacement policy
                </label>
                <div className="space-y-2 rounded-lg bg-ifaqa-linen/60 border border-ifaqa-plum/10 p-3">
                  <label className="flex items-center justify-between gap-2 cursor-pointer text-sm text-ifaqa-plum">
                    <span>Allow Return (Refund)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.returnAllowed)}
                      onChange={(e) =>
                        setFormData({ ...formData, returnAllowed: e.target.checked })
                      }
                      className="w-4 h-4 rounded accent-[#0B2D22]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 cursor-pointer text-sm text-ifaqa-plum">
                    <span>Allow Replacement</span>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.replacementAllowed)}
                      onChange={(e) =>
                        setFormData({ ...formData, replacementAllowed: e.target.checked })
                      }
                      className="w-4 h-4 rounded accent-[#0B2D22]"
                    />
                  </label>

                  {(formData.returnAllowed || formData.replacementAllowed) ? (
                    <div className="pt-2 border-t border-ifaqa-plum/10">
                      <FormInput
                        label="Return / replacement window (days after delivery)"
                        type="number"
                        min="1"
                        max="30"
                        className="font-mono tabular-nums"
                        value={formData.returnWindowDays ?? 7}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            returnWindowDays: Math.max(
                              1,
                              Math.min(30, parseInt(e.target.value, 10) || 7)
                            ),
                          })
                        }
                        helperText="The Return / Replacement button stays visible to customers for this many days after delivery."
                      />
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#5A6962]">
                      When both options are turned off, customers will not see Return or Replacement options for this product.
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-ifaqa-plum/10">
              <label className="flex items-center gap-2.5 cursor-pointer text-sm text-ifaqa-plum">
                <input
                  type="checkbox"
                  checked={formData.isAvailable}
                  onChange={(e) => setFormData({ ...formData, isAvailable: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#0B2D22]"
                />
                <span>Available on storefront</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer text-sm text-ifaqa-plum">
                <input
                  type="checkbox"
                  checked={formData.isFeatured}
                  onChange={(e) => setFormData({ ...formData, isFeatured: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#0B2D22]"
                />
                <span>Featured on homepage</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer text-sm text-ifaqa-plum">
                <input
                  type="checkbox"
                  checked={formData.isBestSeller}
                  onChange={(e) => setFormData({ ...formData, isBestSeller: e.target.checked })}
                  className="w-4 h-4 rounded accent-[#0B2D22]"
                />
                <span>Mark as bestseller</span>
              </label>
            </div>
          </section>

          {/* Compact Media Summary */}
          <section className="p-5 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#5A6962]">Media readiness</span>
              <span className="font-mono text-xs tabular-nums text-ifaqa-plum">
                {allPhotos.length} / {MAX_REMEDY_PHOTOS}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-lg border border-ifaqa-plum/10 bg-ifaqa-cashmere overflow-hidden shrink-0">
                {mainPhoto && (
                  <img src={mainPhoto} alt="Main thumbnail" className="w-full h-full object-cover" />
                )}
              </div>
              <div className="text-xs text-[#3E524A]">
                <div className="font-medium text-ifaqa-plum">
                  {mainPhoto ? 'Main photo ready' : 'Missing main photo'}
                </div>
                <div className="text-[#5A6962]">
                  {extraPhotos.length} extra angle{extraPhotos.length === 1 ? '' : 's'} attached
                </div>
              </div>
            </div>
          </section>

          {/* Sticky Actions */}
          <section className="p-5 bg-white rounded-xl border border-ifaqa-plum/10 shadow-luxury-card flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                triggerNavigationProgress('/remedies');
                router.push('/remedies');
              }}
              className="flex-1 h-10 px-4 rounded-lg border border-ifaqa-plum/15 bg-white text-sm font-medium text-ifaqa-plum hover:bg-ifaqa-cashmere transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading || uploading}
              className="flex-1 h-10 px-4 rounded-lg bg-ifaqa-plum text-ifaqa-linen text-sm font-medium hover:bg-[#165A45] transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4" strokeWidth={1.6} />
              <span>{loading ? 'Saving...' : isEdit ? 'Save changes' : 'Create remedy'}</span>
            </button>
          </section>
        </div>
      </div>
    </form>
  );
}
