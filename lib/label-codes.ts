import QRCode from 'qrcode';

/**
 * ISO/IEC 15417 Code-128 character patterns (indices 0..106).
 * Each entry encodes alternating bar/space module widths.
 */
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_CODE_B = 104;
const STOP_CODE = 106;

export interface Code128Bar {
  x: number;
  width: number;
}

export interface Code128Data {
  bars: Code128Bar[];
  totalModules: number;
  encodedText: string;
}

/**
 * Normalizes arbitrary order/tracking strings into Code-128B safe printable ASCII (32..126).
 */
function sanitizeCode128B(value: string): string {
  const cleaned = value
    .trim()
    .replace(/[^\x20-\x7E]/g, '')
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : 'IFAQA-ORDER';
}

/**
 * Generates deterministic Code-128B vector bar rectangles suitable for crisp thermal & A4 printing.
 */
export function encodeCode128B(rawValue: string): Code128Data {
  const encodedText = sanitizeCode128B(rawValue);
  const codes: number[] = [START_CODE_B];
  let checksum = START_CODE_B;

  for (let i = 0; i < encodedText.length; i++) {
    const val = encodedText.charCodeAt(i) - 32;
    codes.push(val);
    checksum += val * (i + 1);
  }

  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  const bars: Code128Bar[] = [];
  let cursor = 0;

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    for (let j = 0; j < pattern.length; j++) {
      const moduleWidth = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, width: moduleWidth });
      }
      cursor += moduleWidth;
    }
  }

  return {
    bars,
    totalModules: cursor,
    encodedText,
  };
}

/**
 * Generates a crisp monochrome SVG markup string for QR codes using the bundled `qrcode` library.
 */
export async function generateQrCodeSvg(payload: string): Promise<string> {
  const safePayload = payload.trim() || 'IFAQA-ORDER';
  return QRCode.toString(safePayload, {
    type: 'svg',
    margin: 0,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
}

// --- Thermal & Desktop Printer Size Presets ---

export type PaperPresetId = 'a4' | '4x6' | '4x4' | '80mm' | '58mm' | 'custom';

export type SlipContentMode = 'combo' | 'label' | 'invoice';

export interface PaperPreset {
  id: PaperPresetId;
  label: string;
  shortLabel: string;
  dimensionsText: string;
  description: string;
  widthMm: number;
  /** null means continuous thermal roll height (auto) */
  heightMm: number | null;
  defaultContentMode: SlipContentMode;
  density: 'full' | 'compact' | 'mini';
}

export const PAPER_PRESETS: readonly PaperPreset[] = [
  {
    id: 'a4',
    label: 'A4 Sheet (Flipkart Style)',
    shortLabel: 'A4 Sheet',
    dimensionsText: '210 × 297 mm',
    description: 'Standard laser/inkjet page — Shipping Label top + Invoice bottom',
    widthMm: 210,
    heightMm: 297,
    defaultContentMode: 'combo',
    density: 'full',
  },
  {
    id: '4x6',
    label: '4 × 6 in Thermal Label',
    shortLabel: '4 × 6"',
    dimensionsText: '101.6 × 152.4 mm',
    description: 'Standard shipping sticker printer (Zebra, TSC, Xprinter, Shiprocket)',
    widthMm: 101.6,
    heightMm: 152.4,
    defaultContentMode: 'label',
    density: 'compact',
  },
  {
    id: '4x4',
    label: '4 × 4 in Square Label',
    shortLabel: '4 × 4"',
    dimensionsText: '100 × 100 mm',
    description: 'Compact square courier shipping sticker',
    widthMm: 100,
    heightMm: 100,
    defaultContentMode: 'label',
    density: 'compact',
  },
  {
    id: '80mm',
    label: '80mm POS Thermal Roll',
    shortLabel: '80mm Roll',
    dimensionsText: '80 mm × Auto',
    description: '3-inch desktop POS thermal printer (Epson, TVS, Star, Rongta)',
    widthMm: 80,
    heightMm: null,
    defaultContentMode: 'combo',
    density: 'mini',
  },
  {
    id: '58mm',
    label: '58mm Mini Thermal Roll',
    shortLabel: '58mm Roll',
    dimensionsText: '58 mm × Auto',
    description: '2-inch portable Bluetooth / handheld thermal printer',
    widthMm: 58,
    heightMm: null,
    defaultContentMode: 'label',
    density: 'mini',
  },
  {
    id: 'custom',
    label: 'Custom Size (mm)',
    shortLabel: 'Custom',
    dimensionsText: 'Any mm',
    description: 'Enter exact width & height for any thermal or sticker printer',
    widthMm: 100,
    heightMm: 150,
    defaultContentMode: 'label',
    density: 'compact',
  },
];

export interface PrintSlipPreferences {
  presetId: PaperPresetId;
  contentMode: SlipContentMode;
  customWidthMm: number;
  customHeightMm: number; // 0 means auto continuous roll
  showCustomerPhone: boolean;
  showSkuColumn: boolean;
  marginMm: number;
}

export const DEFAULT_PRINT_PREFS: PrintSlipPreferences = {
  presetId: '4x6',
  contentMode: 'label',
  customWidthMm: 100,
  customHeightMm: 150,
  showCustomerPhone: true,
  showSkuColumn: true,
  marginMm: 2,
};

const PREFS_STORAGE_KEY = 'ifaqa_thermal_slip_prefs_v1';

export function loadPrintPreferences(): PrintSlipPreferences {
  if (typeof window === 'undefined') return DEFAULT_PRINT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PRINT_PREFS;
    const parsed = JSON.parse(raw) as Partial<PrintSlipPreferences>;
    return {
      presetId:
        parsed.presetId && PAPER_PRESETS.some((p) => p.id === parsed.presetId)
          ? parsed.presetId
          : DEFAULT_PRINT_PREFS.presetId,
      contentMode:
        parsed.contentMode === 'combo' ||
        parsed.contentMode === 'label' ||
        parsed.contentMode === 'invoice'
          ? parsed.contentMode
          : DEFAULT_PRINT_PREFS.contentMode,
      customWidthMm: clampNumber(parsed.customWidthMm, 45, 220, 100),
      customHeightMm: clampNumber(parsed.customHeightMm, 0, 320, 150),
      showCustomerPhone:
        typeof parsed.showCustomerPhone === 'boolean'
          ? parsed.showCustomerPhone
          : true,
      showSkuColumn:
        typeof parsed.showSkuColumn === 'boolean' ? parsed.showSkuColumn : true,
      marginMm: clampNumber(parsed.marginMm, 0, 10, 2),
    };
  } catch {
    return DEFAULT_PRINT_PREFS;
  }
}

export function savePrintPreferences(prefs: PrintSlipPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function resolveActivePaperDimensions(prefs: PrintSlipPreferences): {
  widthMm: number;
  heightMm: number | null;
  density: 'full' | 'compact' | 'mini';
} {
  if (prefs.presetId === 'custom') {
    const widthMm = clampNumber(prefs.customWidthMm, 45, 220, 100);
    const heightMm =
      prefs.customHeightMm <= 0
        ? null
        : clampNumber(prefs.customHeightMm, 40, 320, 150);
    const density =
      widthMm >= 165 ? 'full' : widthMm <= 82 ? 'mini' : 'compact';
    return { widthMm, heightMm, density };
  }

  const preset =
    PAPER_PRESETS.find((p) => p.id === prefs.presetId) ?? PAPER_PRESETS[1];
  return {
    widthMm: preset.widthMm,
    heightMm: preset.heightMm,
    density: preset.density,
  };
}
