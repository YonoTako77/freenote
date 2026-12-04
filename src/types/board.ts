export type LayerId = string;

export const MIN_LAYERS = 1;
export const MAX_LAYERS = 8;

export const PAGE_WIDTH = 1536;
export const PAGE_HEIGHT = 2048;
export const PAGE_TILE_COLS = 3;
export const PAGE_TILE_ROWS = 4;
export const DESK_MAT_BG = '#F4F4F5';

export type BindingDirection = 'ltr' | 'rtl';

export type BookmarkColor =
  | 'graphite'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'violet';

export interface BookmarkColorMeta {
  id: BookmarkColor;
  name: string;
  hex: string;
}

export const BOOKMARK_COLORS: readonly BookmarkColorMeta[] = [
  {id: 'graphite', name: 'グラファイト', hex: '#3F3F46'},
  {id: 'indigo', name: 'インディゴ', hex: '#4F46E5'},
  {id: 'emerald', name: 'エメラルド', hex: '#059669'},
  {id: 'amber', name: 'アンバー', hex: '#D97706'},
  {id: 'rose', name: 'ローズ', hex: '#E11D48'},
  {id: 'violet', name: 'バイオレット', hex: '#7C3AED'},
] as const;

export function getBookmarkColorMeta(
  color: BookmarkColor | null | undefined
): BookmarkColorMeta | null {
  if (!color) return null;
  return BOOKMARK_COLORS.find((c) => c.id === color) ?? null;
}

export function isBookmarkColor(value: unknown): value is BookmarkColor {
  return (
    value === 'graphite' ||
    value === 'indigo' ||
    value === 'emerald' ||
    value === 'amber' ||
    value === 'rose' ||
    value === 'violet'
  );
}

export interface NotebookCoverColorMeta {
  name: string;
  hex: string;
  textLight: boolean;
}

export const NOTEBOOK_COVER_COLORS: readonly NotebookCoverColorMeta[] = [
  {name: 'スミ黒', hex: '#18181B', textLight: true},
  {name: 'スレート', hex: '#475569', textLight: true},
  {name: 'ネイビー', hex: '#1E3A8A', textLight: true},
  {name: 'フォレスト', hex: '#065F46', textLight: true},
  {name: 'テラコッタ', hex: '#9A3412', textLight: true},
  {name: 'バーガンディ', hex: '#881337', textLight: true},
  {name: 'サンド', hex: '#78716C', textLight: true},
  {name: 'リネン', hex: '#E4E4E7', textLight: false},
] as const;

export interface LayerConfig {
  id: LayerId;
  index: number; // 1 to N (bottom to top)
  name: string;
  visible: boolean;
  locked?: boolean;
  opacity: number; // 0 to 1
}

export type ToolType =
  | 'pen'
  | 'watercolor'
  | 'oil'
  | 'spray'
  | 'fill'
  | 'select'
  | 'eyedropper'
  | 'eraser'
  | 'hand';

export type PenVariant = 'pencil' | 'ink';

export type PencilHardness = '2H' | 'HB' | '2B' | '6B';

export type StrokeResponsePriority = 'low-latency' | 'balanced';

export type FillMode = 'bucket' | 'rect' | 'lasso' | 'all';

export type SelectionShape = 'lasso' | 'rect' | 'ellipse';

export type SelectionLayerScope = 'active' | 'visible' | 'custom';

export type EyedropperSource = 'all' | 'active';

export type PressureCurvePreset =
  | 'soft'
  | 'standard'
  | 'firm'
  | 's-curve'
  | 'custom';

export interface PressureCurvePoint {
  x: number; // 0..1 (input pressure)
  y: number; // 0..1 (output pressure)
}

export interface GlobalPressureSettings {
  preset: PressureCurvePreset;
  cp1: PressureCurvePoint;
  cp2: PressureCurvePoint;
  lowLatencyPreview: boolean;
  responsePriority: StrokeResponsePriority;
  desynchronizedCanvas: boolean;
}

export interface ToolBrushProfile {
  size: number;
  opacity: number;
  smoothing: number; // 0..100 (velocity-adaptive stabilizer)
  pressureEnabled: boolean;
  pressureSizeEnabled: boolean;
  pressureMinSize: number; // 0.05..1
  pressureOpacityEnabled: boolean;
  pressureMinOpacity: number; // 0.02..1
  taperEnabled: boolean;
  taperStrength: number; // 0..1
  pencilHardness?: PencilHardness;
  pencilGrain?: number; // 0..1 (world-locked paper tooth strength)
  pencilTiltEnabled?: boolean;
}

export interface BrushSettings {
  color: string;
  size: number; // px in world units
  opacity: number; // 0.05 to 1
  penVariant: PenVariant;
  pencilHardness: PencilHardness;
  pencilGrain: number; // 0 to 1
  pencilTiltEnabled: boolean;
  oilMix: number; // 0 to 1 (per-bristle wet color pickup strength)
  oilLoad: number; // 0.1 to 1 (paint stretch / reservoir length)
  fillMode: FillMode;
  fillTolerance: number; // 0 to 100
  selectionShape: SelectionShape;
  eyedropperSource: EyedropperSource;
  smoothing: number; // 0 to 100
  pressureEnabled: boolean;
  pressureSizeEnabled: boolean;
  pressureMinSize: number; // 0.05 to 1
  pressureOpacityEnabled: boolean;
  pressureMinOpacity: number; // 0.02 to 1
  taperEnabled: boolean;
  taperStrength: number; // 0 to 1
}

export interface CameraState {
  x: number; // World coordinate at viewport center
  y: number;
  zoom: number; // 0.1 to 12
  rotation: number; // Radians
}

export type BoardGridType = 'grid' | 'ruled' | 'dot';

export interface BoardGridSettings {
  visible: boolean;
  type: BoardGridType;
  color: string;
  opacity: number; // 0.05 to 1
  spacing: number; // 16 to 160 world px
}

export interface PaperStyle {
  backgroundColor: string;
  grid: BoardGridSettings;
}

export interface PageRecord {
  id: string;
  notebookId: string;
  title: string;
  bookmarkColor: BookmarkColor | null;
  backgroundColor: string;
  grid: BoardGridSettings;
  layers: LayerConfig[];
  thumbnailDataUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface NotebookRecord {
  id: string;
  title: string;
  coverColor: string;
  bindingDirection: BindingDirection;
  defaultPaper: PaperStyle;
  pageIds: string[];
  lastOpenedPageId: string;
  preferSinglePageInLandscape: boolean;
  coverThumbnailDataUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PageTileRecord {
  key: string; // `${notebookId}:${pageId}:${layerId}:${tx}:${ty}`
  notebookId: string;
  pageId: string;
  layerId: LayerId;
  tx: number;
  ty: number;
  blob: Blob;
  updatedAt: number;
}

export interface PageSlot {
  page: PageRecord;
  pageIndex: number; // 0-based index in notebook.pageIds
  offsetX: number; // 0 for single or left page, PAGE_WIDTH for right page in spread
  side: 'single' | 'left' | 'right';
}

export interface BoardRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  camera: CameraState;
  backgroundColor: string;
  grid?: BoardGridSettings;
  layers: LayerConfig[];
  thumbnailDataUrl?: string;
}

export interface TileRecord {
  key: string; // `${boardId}:${layerId}:${tx}:${ty}`
  boardId: string;
  layerId: LayerId;
  tx: number;
  ty: number;
  blob: Blob;
  updatedAt: number;
}

export type NoteExportScope = 'page' | 'spread' | 'all';
export type NoteExportFormat = 'png' | 'jpeg' | 'pdf';
export type ExportFormat = 'png' | 'jpeg';

export type CreativeToolType =
  | 'pen'
  | 'watercolor'
  | 'oil'
  | 'spray'
  | 'fill'
  | 'select';
export type DockPosition = 'top' | 'bottom' | 'left' | 'right';
export type DockPopover = 'tool' | 'layers' | 'more' | 'page' | null;

export const FIXED_LAYER_IDS: readonly LayerId[] = [
  'layer-1',
  'layer-2',
  'layer-3',
  'layer-4',
] as const;

export const MIN_HISTORY_LIMIT = 30;
export const MAX_HISTORY_LIMIT = 300;
export const DEFAULT_HISTORY_LIMIT = 100;
export const HISTORY_LIMIT_PRESETS: readonly number[] = [
  30, 50, 100, 200, 300,
] as const;

export function normalizeHistoryLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_HISTORY_LIMIT;
  }
  return Math.max(
    MIN_HISTORY_LIMIT,
    Math.min(MAX_HISTORY_LIMIT, Math.round(value))
  );
}

export function isSafeLayerId(value: unknown): value is LayerId {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export function isLayerEditable(layer: LayerConfig): boolean {
  return layer.visible && !layer.locked;
}

export function reindexLayers(layers: readonly LayerConfig[]): LayerConfig[] {
  return layers.map((layer, idx) => ({
    ...layer,
    index: idx + 1,
  }));
}

export function createNextLayer(existing: readonly LayerConfig[]): LayerConfig {
  const existingIds = new Set(existing.map((l) => l.id));
  const existingNames = new Set(existing.map((l) => l.name.trim()));
  let num = existing.length + 1;
  while (existingNames.has(`レイヤー ${num}`)) {
    num += 1;
  }

  let id = `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  while (existingIds.has(id)) {
    id = `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  return {
    id,
    index: existing.length + 1,
    name: `レイヤー ${num}`,
    visible: true,
    locked: false,
    opacity: 1,
  };
}

export function normalizeLayersList(raw: unknown): LayerConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return createDefaultLayers();
  }
  const seen = new Set<string>();
  const out: LayerConfig[] = [];
  for (const item of raw) {
    if (out.length >= MAX_LAYERS) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<LayerConfig>;
    if (!isSafeLayerId(rec.id) || seen.has(rec.id)) continue;
    seen.add(rec.id);
    const idx = out.length + 1;
    const name =
      typeof rec.name === 'string' && rec.name.trim().length > 0
        ? rec.name.trim().slice(0, 40)
        : `レイヤー ${idx}`;
    const opacity =
      typeof rec.opacity === 'number' && Number.isFinite(rec.opacity)
        ? Math.min(1, Math.max(0, rec.opacity))
        : 1;
    out.push({
      id: rec.id,
      index: idx,
      name,
      visible: typeof rec.visible === 'boolean' ? rec.visible : true,
      locked: typeof rec.locked === 'boolean' ? rec.locked : false,
      opacity,
    });
  }
  return out.length >= MIN_LAYERS ? out : createDefaultLayers();
}

export function resolveSelectionTargetLayerIds(
  layers: readonly LayerConfig[],
  activeLayerId: LayerId,
  scope: SelectionLayerScope,
  customLayerIds: readonly LayerId[]
): LayerId[] {
  if (scope === 'active') {
    const active = layers.find((l) => l.id === activeLayerId);
    return active && isLayerEditable(active) ? [active.id] : [];
  }
  if (scope === 'visible') {
    return layers.filter(isLayerEditable).map((l) => l.id);
  }
  const selectedSet = new Set<LayerId>(customLayerIds);
  return layers
    .filter((l) => selectedSet.has(l.id) && isLayerEditable(l))
    .map((l) => l.id);
}

export function createDefaultLayers(): LayerConfig[] {
  return [
    {id: 'layer-1', index: 1, name: 'レイヤー 1', visible: true, locked: false, opacity: 1},
    {id: 'layer-2', index: 2, name: 'レイヤー 2', visible: true, locked: false, opacity: 1},
    {id: 'layer-3', index: 3, name: 'レイヤー 3', visible: true, locked: false, opacity: 1},
    {id: 'layer-4', index: 4, name: 'レイヤー 4', visible: true, locked: false, opacity: 1},
  ];
}

export function createDefaultCamera(): CameraState {
  return {x: 0, y: 0, zoom: 1, rotation: 0};
}

export const DEFAULT_CANVAS_BG = '#FFFFFF';

export const CANVAS_BG_PRESETS: ReadonlyArray<{
  name: string;
  color: string;
}> = [
  {name: '純白', color: '#FFFFFF'},
  {name: '生成り', color: '#FAF7F0'},
  {name: 'クラフト', color: '#EFE6D5'},
  {name: 'ライトグレー', color: '#ECEEF2'},
  {name: 'スレートグレー', color: '#4B5563'},
  {name: 'ダークスレート', color: '#18181B'},
  {name: '黒板グリーン', color: '#1E352F'},
];

export const GRID_COLOR_PRESETS: ReadonlyArray<{
  name: string;
  color: string;
}> = [
  {name: 'スレート', color: '#94A3B8'},
  {name: 'グラファイト', color: '#52525B'},
  {name: '製図ブルー', color: '#3B82F6'},
  {name: 'ティール', color: '#0D9488'},
  {name: 'レッド', color: '#E11D48'},
  {name: 'チョーク白', color: '#FFFFFF'},
];

export function createDefaultGridSettings(): BoardGridSettings {
  return {
    visible: false,
    type: 'grid',
    color: '#94A3B8',
    opacity: 0.35,
    spacing: 40,
  };
}

export function resolveBoardGridSettings(
  grid?: Partial<BoardGridSettings> | null
): BoardGridSettings {
  const def = createDefaultGridSettings();
  if (!grid) return def;
  const type: BoardGridType =
    grid.type === 'grid' || grid.type === 'ruled' || grid.type === 'dot'
      ? grid.type
      : def.type;
  const opacity =
    typeof grid.opacity === 'number' && Number.isFinite(grid.opacity)
      ? Math.min(1, Math.max(0.05, grid.opacity))
      : def.opacity;
  const spacing =
    typeof grid.spacing === 'number' && Number.isFinite(grid.spacing)
      ? Math.min(160, Math.max(16, Math.round(grid.spacing)))
      : def.spacing;
  return {
    visible: typeof grid.visible === 'boolean' ? grid.visible : def.visible,
    type,
    color:
      typeof grid.color === 'string' && grid.color.trim().length > 0
        ? grid.color.trim()
        : def.color,
    opacity,
    spacing,
  };
}

export function createNewBoard(title: string): BoardRecord {
  const now = Date.now();
  return {
    id: `board-${now}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    createdAt: now,
    updatedAt: now,
    camera: createDefaultCamera(),
    backgroundColor: DEFAULT_CANVAS_BG,
    grid: createDefaultGridSettings(),
    layers: createDefaultLayers(),
  };
}

export const DEFAULT_TOOL_SIZES: Record<ToolType, number> = {
  pen: 4,
  watercolor: 28,
  oil: 22,
  spray: 36,
  fill: 10,
  select: 10,
  eyedropper: 10,
  eraser: 24,
  hand: 10,
};

export const DEFAULT_TOOL_OPACITIES: Record<ToolType, number> = {
  pen: 1,
  watercolor: 0.45,
  oil: 0.92,
  spray: 0.65,
  fill: 1,
  select: 1,
  eyedropper: 1,
  eraser: 1,
  hand: 1,
};

export type BrushProfileKey =
  | 'pen-pencil'
  | 'pen-ink'
  | 'watercolor'
  | 'oil'
  | 'spray'
  | 'eraser';

export type ToolBrushProfileMap = Record<BrushProfileKey, ToolBrushProfile>;

export function getBrushProfileKey(
  tool: ToolType,
  penVariant: PenVariant
): BrushProfileKey | null {
  if (tool === 'pen') {
    return penVariant === 'ink' ? 'pen-ink' : 'pen-pencil';
  }
  if (
    tool === 'watercolor' ||
    tool === 'oil' ||
    tool === 'spray' ||
    tool === 'eraser'
  ) {
    return tool;
  }
  return null;
}

export function createDefaultToolBrushProfiles(): ToolBrushProfileMap {
  return {
    'pen-pencil': {
      size: DEFAULT_TOOL_SIZES.pen,
      opacity: DEFAULT_TOOL_OPACITIES.pen,
      smoothing: 14,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.25,
      pressureOpacityEnabled: true,
      pressureMinOpacity: 0.06,
      taperEnabled: true,
      taperStrength: 0.35,
      pencilHardness: 'HB',
      pencilGrain: 0.55,
      pencilTiltEnabled: true,
    },
    'pen-ink': {
      size: DEFAULT_TOOL_SIZES.pen,
      opacity: DEFAULT_TOOL_OPACITIES.pen,
      smoothing: 34,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.12,
      pressureOpacityEnabled: false,
      pressureMinOpacity: 0.5,
      taperEnabled: true,
      taperStrength: 0.55,
    },
    watercolor: {
      size: DEFAULT_TOOL_SIZES.watercolor,
      opacity: DEFAULT_TOOL_OPACITIES.watercolor,
      smoothing: 20,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.35,
      pressureOpacityEnabled: true,
      pressureMinOpacity: 0.25,
      taperEnabled: true,
      taperStrength: 0.25,
    },
    oil: {
      size: DEFAULT_TOOL_SIZES.oil,
      opacity: DEFAULT_TOOL_OPACITIES.oil,
      smoothing: 24,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.3,
      pressureOpacityEnabled: false,
      pressureMinOpacity: 0.4,
      taperEnabled: true,
      taperStrength: 0.2,
    },
    spray: {
      size: DEFAULT_TOOL_SIZES.spray,
      opacity: DEFAULT_TOOL_OPACITIES.spray,
      smoothing: 14,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.4,
      pressureOpacityEnabled: true,
      pressureMinOpacity: 0.25,
      taperEnabled: false,
      taperStrength: 0.2,
    },
    eraser: {
      size: DEFAULT_TOOL_SIZES.eraser,
      opacity: DEFAULT_TOOL_OPACITIES.eraser,
      smoothing: 16,
      pressureEnabled: false,
      pressureSizeEnabled: true,
      pressureMinSize: 0.35,
      pressureOpacityEnabled: false,
      pressureMinOpacity: 0.4,
      taperEnabled: false,
      taperStrength: 0.15,
    },
  };
}

export function resolveToolBrushProfileMap(
  raw?: Partial<Record<BrushProfileKey, Partial<ToolBrushProfile>>> | null
): ToolBrushProfileMap {
  const defaults = createDefaultToolBrushProfiles();
  if (!raw || typeof raw !== 'object') return defaults;
  const clampNum = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(max, Math.max(min, v))
      : fb;

  const keys: BrushProfileKey[] = [
    'pen-pencil',
    'pen-ink',
    'watercolor',
    'oil',
    'spray',
    'eraser',
  ];
  const out = {...defaults};
  for (const key of keys) {
    const src = raw[key];
    if (!src || typeof src !== 'object') continue;
    const def = defaults[key];
    const rawHardness = src.pencilHardness;
    const validHardness: PencilHardness | undefined =
      rawHardness === '2H' ||
      rawHardness === 'HB' ||
      rawHardness === '2B' ||
      rawHardness === '6B'
        ? rawHardness
        : def.pencilHardness;

    out[key] = {
      size: Math.round(clampNum(src.size, 1, 120, def.size)),
      opacity: clampNum(src.opacity, 0.05, 1, def.opacity),
      smoothing: Math.round(clampNum(src.smoothing, 0, 100, def.smoothing)),
      pressureEnabled:
        typeof src.pressureEnabled === 'boolean'
          ? src.pressureEnabled
          : def.pressureEnabled,
      pressureSizeEnabled:
        typeof src.pressureSizeEnabled === 'boolean'
          ? src.pressureSizeEnabled
          : def.pressureSizeEnabled,
      pressureMinSize: clampNum(src.pressureMinSize, 0.05, 1, def.pressureMinSize),
      pressureOpacityEnabled:
        typeof src.pressureOpacityEnabled === 'boolean'
          ? src.pressureOpacityEnabled
          : def.pressureOpacityEnabled,
      pressureMinOpacity: clampNum(
        src.pressureMinOpacity,
        0.02,
        1,
        def.pressureMinOpacity
      ),
      taperEnabled:
        typeof src.taperEnabled === 'boolean'
          ? src.taperEnabled
          : def.taperEnabled,
      taperStrength: clampNum(src.taperStrength, 0, 1, def.taperStrength),
      ...(validHardness !== undefined ? {pencilHardness: validHardness} : {}),
      ...(def.pencilGrain !== undefined || src.pencilGrain !== undefined
        ? {
            pencilGrain: clampNum(
              src.pencilGrain,
              0,
              1,
              def.pencilGrain ?? 0.55
            ),
          }
        : {}),
      ...(def.pencilTiltEnabled !== undefined ||
      src.pencilTiltEnabled !== undefined
        ? {
            pencilTiltEnabled:
              typeof src.pencilTiltEnabled === 'boolean'
                ? src.pencilTiltEnabled
                : (def.pencilTiltEnabled ?? true),
          }
        : {}),
    };
  }
  return out;
}

export const PRESET_SWATCHES: readonly string[] = [
  '#111827', // Sumi Ink
  '#52525B', // Graphite
  '#DC2626', // Vermilion
  '#EA580C', // Burnt Orange
  '#D97706', // Ochre
  '#16A34A', // Forest
  '#0D9488', // Teal
  '#2563EB', // Cobalt
  '#4F46E5', // Ultramarine
  '#9333EA', // Violet
  '#DB2777', // Rose
  '#FFFFFF', // White
];

export interface PaperPreset {
  id: string;
  name: string;
  paper: PaperStyle;
}

export const PAPER_PRESETS: readonly PaperPreset[] = [
  {
    id: 'blank-white',
    name: '白紙',
    paper: {
      backgroundColor: '#FFFFFF',
      grid: {
        visible: false,
        type: 'ruled',
        color: '#94A3B8',
        opacity: 0.35,
        spacing: 48,
      },
    },
  },
  {
    id: 'ruled-white',
    name: '横罫',
    paper: {
      backgroundColor: '#FFFFFF',
      grid: {
        visible: true,
        type: 'ruled',
        color: '#94A3B8',
        opacity: 0.38,
        spacing: 56,
      },
    },
  },
  {
    id: 'grid-white',
    name: '方眼',
    paper: {
      backgroundColor: '#FFFFFF',
      grid: {
        visible: true,
        type: 'grid',
        color: '#94A3B8',
        opacity: 0.32,
        spacing: 48,
      },
    },
  },
  {
    id: 'dot-white',
    name: 'ドット',
    paper: {
      backgroundColor: '#FFFFFF',
      grid: {
        visible: true,
        type: 'dot',
        color: '#94A3B8',
        opacity: 0.55,
        spacing: 48,
      },
    },
  },
  {
    id: 'cream-ruled',
    name: '生成り横罫',
    paper: {
      backgroundColor: '#FAF7F0',
      grid: {
        visible: true,
        type: 'ruled',
        color: '#A1A1AA',
        opacity: 0.4,
        spacing: 56,
      },
    },
  },
  {
    id: 'dark-grid',
    name: 'ダーク方眼',
    paper: {
      backgroundColor: '#18181B',
      grid: {
        visible: true,
        type: 'grid',
        color: '#FFFFFF',
        opacity: 0.16,
        spacing: 48,
      },
    },
  },
] as const;

export function createDefaultPaperStyle(): PaperStyle {
  return {
    backgroundColor: DEFAULT_CANVAS_BG,
    grid: {
      visible: true,
      type: 'ruled',
      color: '#94A3B8',
      opacity: 0.35,
      spacing: 56,
    },
  };
}

export function resolvePaperStyle(raw?: Partial<PaperStyle> | null): PaperStyle {
  const def = createDefaultPaperStyle();
  if (!raw || typeof raw !== 'object') return def;
  const bg =
    typeof raw.backgroundColor === 'string' &&
    /^#[0-9A-Fa-f]{3,8}$/.test(raw.backgroundColor.trim())
      ? raw.backgroundColor.trim()
      : def.backgroundColor;
  return {
    backgroundColor: bg,
    grid: resolveBoardGridSettings(raw.grid),
  };
}

export function createNewPage(
  notebookId: string,
  paperStyle?: Partial<PaperStyle> | null,
  options?: {
    title?: string;
    bookmarkColor?: BookmarkColor | null;
    id?: string;
  }
): PageRecord {
  const now = Date.now();
  const paper = resolvePaperStyle(paperStyle);
  return {
    id:
      options?.id ??
      `page-${now}-${Math.random().toString(36).slice(2, 8)}`,
    notebookId,
    title: options?.title ?? '',
    bookmarkColor: options?.bookmarkColor ?? null,
    backgroundColor: paper.backgroundColor,
    grid: {...paper.grid},
    layers: createDefaultLayers().slice(0, 2), // Clean 2 default layers per page (expandable 1-8)
    createdAt: now,
    updatedAt: now,
  };
}

export function createNewNotebook(options?: {
  title?: string;
  coverColor?: string;
  bindingDirection?: BindingDirection;
  defaultPaper?: Partial<PaperStyle>;
  initialPageCount?: number;
}): {notebook: NotebookRecord; pages: PageRecord[]} {
  const now = Date.now();
  const notebookId = `nb-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const paper = resolvePaperStyle(options?.defaultPaper);
  const pageCount = Math.max(1, options?.initialPageCount ?? 2);
  const pages: PageRecord[] = [];
  for (let i = 0; i < pageCount; i++) {
    pages.push(
      createNewPage(notebookId, paper, {
        id: `page-${now}-${i.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      })
    );
  }
  const notebook: NotebookRecord = {
    id: notebookId,
    title: options?.title?.trim() || '新しいノート',
    coverColor: options?.coverColor || NOTEBOOK_COVER_COLORS[0].hex,
    bindingDirection: options?.bindingDirection === 'rtl' ? 'rtl' : 'ltr',
    defaultPaper: paper,
    pageIds: pages.map((p) => p.id),
    lastOpenedPageId: pages[0].id,
    preferSinglePageInLandscape: false,
    createdAt: now,
    updatedAt: now,
  };
  return {notebook, pages};
}

export function normalizePageRecord(
  raw: unknown,
  fallbackNotebookId: string
): PageRecord {
  const now = Date.now();
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<PageRecord>;
  const id =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id.trim().slice(0, 80)
      : `page-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const notebookId =
    typeof obj.notebookId === 'string' && obj.notebookId.trim().length > 0
      ? obj.notebookId.trim().slice(0, 80)
      : fallbackNotebookId;
  const bg =
    typeof obj.backgroundColor === 'string' &&
    /^#[0-9A-Fa-f]{3,8}$/.test(obj.backgroundColor.trim())
      ? obj.backgroundColor.trim()
      : DEFAULT_CANVAS_BG;
  const thumb =
    typeof obj.thumbnailDataUrl === 'string' &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(
      obj.thumbnailDataUrl
    ) &&
    obj.thumbnailDataUrl.length < 1_500_000
      ? obj.thumbnailDataUrl
      : undefined;

  return {
    id,
    notebookId,
    title:
      typeof obj.title === 'string' ? obj.title.trim().slice(0, 80) : '',
    bookmarkColor: isBookmarkColor(obj.bookmarkColor)
      ? obj.bookmarkColor
      : null,
    backgroundColor: bg,
    grid: resolveBoardGridSettings(obj.grid),
    layers: normalizeLayersList(obj.layers),
    thumbnailDataUrl: thumb,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : now,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : now,
  };
}

export function normalizeNotebookRecord(raw: unknown): NotebookRecord {
  const now = Date.now();
  const obj = (
    raw && typeof raw === 'object' ? raw : {}
  ) as Partial<NotebookRecord>;
  const id =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id.trim().slice(0, 80)
      : `nb-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const coverColor =
    typeof obj.coverColor === 'string' &&
    /^#[0-9A-Fa-f]{3,8}$/.test(obj.coverColor.trim())
      ? obj.coverColor.trim()
      : NOTEBOOK_COVER_COLORS[0].hex;
  const pageIds = Array.isArray(obj.pageIds)
    ? Array.from(
        new Set(
          obj.pageIds.filter(
            (pid): pid is string =>
              typeof pid === 'string' && pid.trim().length > 0
          )
        )
      )
    : [];
  const lastOpenedPageId =
    typeof obj.lastOpenedPageId === 'string' &&
    pageIds.includes(obj.lastOpenedPageId)
      ? obj.lastOpenedPageId
      : pageIds[0] ?? '';
  const coverThumb =
    typeof obj.coverThumbnailDataUrl === 'string' &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(
      obj.coverThumbnailDataUrl
    ) &&
    obj.coverThumbnailDataUrl.length < 1_500_000
      ? obj.coverThumbnailDataUrl
      : undefined;

  return {
    id,
    title:
      typeof obj.title === 'string' && obj.title.trim().length > 0
        ? obj.title.trim().slice(0, 80)
        : '無題ノート',
    coverColor,
    bindingDirection: obj.bindingDirection === 'rtl' ? 'rtl' : 'ltr',
    defaultPaper: resolvePaperStyle(obj.defaultPaper),
    pageIds,
    lastOpenedPageId,
    preferSinglePageInLandscape: Boolean(obj.preferSinglePageInLandscape),
    coverThumbnailDataUrl: coverThumb,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : now,
    updatedAt:
      typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt)
        ? obj.updatedAt
        : now,
  };
}

