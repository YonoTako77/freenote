import {
  BoardGridSettings,
  BrushSettings,
  CameraState,
  DEFAULT_HISTORY_LIMIT,
  DESK_MAT_BG,
  EyedropperSource,
  GlobalPressureSettings,
  LayerConfig,
  LayerId,
  NoteExportFormat,
  NoteExportScope,
  PAGE_HEIGHT,
  PAGE_TILE_COLS,
  PAGE_TILE_ROWS,
  PAGE_WIDTH,
  PageRecord,
  PageSlot,
  PageTileRecord,
  ToolType,
  getBookmarkColorMeta,
  normalizeHistoryLimit,
} from '../types/board';
import {
  loadPageTiles,
  makePageTileDbKey,
  saveTilesBatch,
} from '../storage/noteDb';
import {
  Point2D,
  TILE_SIZE,
  WorldBounds,
  clamp,
  getBoundsOfPoints,
  getTileRangeForBounds,
  hexToRgb,
  rgbToHex,
} from './cameraMath';
import {
  SelectionRegion,
  SelectionTransform,
  boundsIntersect,
  createIdentityTransform,
  getBoundsCenter,
  transformSelectionRegion,
} from './selectionMath';
import {
  OneEuroPointFilter,
  StylusTiltInput,
  ZERO_STYLUS_TILT,
  computeStrokeDynamicsFactors,
  createDefaultGlobalPressureSettings,
  evaluatePressureCurve,
  expSmoothingAlpha,
  fillVariableWidthCapsule,
} from './strokeDynamics';
import {
  PencilDabSample,
  PencilGraphiteRenderer,
  computePencilDabSample,
} from './pencilEngine';
import {PdfJpegPage, buildPdfFromJpegPages, canvasToJpegBytes} from './pdfExport';

interface TileSnapshot {
  pageId: string;
  layerId: LayerId;
  tx: number;
  ty: number;
  before: ImageData | null;
  after?: ImageData | null;
}

interface HistoryEntry {
  pageId: string;
  tiles: Map<string, TileSnapshot>; // key: `${pageId}|${layerId}|${tx}|${ty}`
}

interface OilBristle {
  offsetNorm: number;
  widthFactor: number;
  initialLoad: number;
  load: number;
  r: number;
  g: number;
  b: number;
  prevX: number;
  prevY: number;
  shadeOffset: number;
  ridgeWeight: number;
  phase: number;
}

interface OilStrokeState {
  bristles: OilBristle[];
  angle: number;
  angleInitialized: boolean;
  prevCenterX: number;
  prevCenterY: number;
  prevRadius: number;
  distSinceSample: number;
  totalDist: number;
}

interface ActiveStrokeState {
  pageId: string;
  slotOffsetX: number;
  layerId: LayerId;
  tool: ToolType;
  settings: BrushSettings;
  globalPressure: GlobalPressureSettings;
  hasRealPressure: boolean;
  zoom: number;
  stabilizer: OneEuroPointFilter;
  lastRawLocal: Point2D;
  predictedPointsLocal: Point2D[];
  lastLocal: Point2D;
  lastMidLocal: Point2D;
  lastDrawnPoint: Point2D;
  lastDrawnRadius: number;
  lastDrawnOpacityFactor: number;
  lastDrawnPencilPreviewAlpha: number;
  lastDirection: Point2D;
  lastSpeedScreenPxPerSec: number;
  rawSmoothedPressure: number;
  lastPressure: number;
  lastTiltAmount: number;
  lastTiltAzimuth: number;
  hasTilt: boolean;
  lastTimestamp: number;
  totalDist: number;
  residualDist: number;
  hasMoved: boolean;
  oilState: OilStrokeState | null;
  watercolorTiles: Map<string, HTMLCanvasElement> | null;
  inkBufferTiles: Map<string, HTMLCanvasElement> | null;
  activeHistory: HistoryEntry;
}

interface StrokeCompositeCache {
  key: string;
  belowCanvas: HTMLCanvasElement;
  aboveCanvas: HTMLCanvasElement;
  hasAboveLayers: boolean;
}

export interface ClipboardSelectionData {
  sourceCanvas: HTMLCanvasElement;
  sourceBounds: WorldBounds; // page-local bounds
  originCenter: Point2D; // page-local origin center
  baseRegion: SelectionRegion; // page-local polygon
  sourceNotebookId: string;
  sourcePageId: string;
  sourceLayerCount: number;
  wasCut: boolean;
  previewDataUrl: string;
  copiedAt: number;
}

interface FloatingTransformLayerEntry {
  layerId: LayerId;
  sourceCanvas: HTMLCanvasElement;
  hasPixels: boolean;
}

interface FloatingTransformBuffer {
  pageId: string;
  slotOffsetX: number;
  layerIds: LayerId[];
  entries: Map<LayerId, FloatingTransformLayerEntry>;
  mode: 'move' | 'duplicate' | 'paste' | 'image';
  sourceBoundsLocal: WorldBounds;
  originCenterLocal: Point2D;
  baseRegionLocal: SelectionRegion;
  previousSelectionMask: {
    pageId: string;
    slotOffsetX: number;
    localRegion: SelectionRegion;
    worldRegion: SelectionRegion;
  } | null;
  transformLocal: SelectionTransform;
  historyEntry: HistoryEntry;
}

interface ActiveSelectionMask {
  pageId: string;
  slotOffsetX: number;
  localRegion: SelectionRegion;
  worldRegion: SelectionRegion;
}

const FULL_PAGE_TILE_RANGE = {
  minTx: 0,
  maxTx: PAGE_TILE_COLS - 1,
  minTy: 0,
  maxTy: PAGE_TILE_ROWS - 1,
} as const;

const FULL_PAGE_BOUNDS: WorldBounds = {
  minX: 0,
  minY: 0,
  maxX: PAGE_WIDTH,
  maxY: PAGE_HEIGHT,
};

const MAX_CACHED_PAGES = 28;

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function bristleHash(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function tileLocalKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

function historyTileKey(
  pageId: string,
  layerId: LayerId,
  tx: number,
  ty: number
): string {
  return `${pageId}|${layerId}|${tx}|${ty}`;
}

function parseTileLocalKey(key: string): {tx: number; ty: number} {
  const [txStr, tyStr] = key.split(',');
  return {tx: Number(txStr), ty: Number(tyStr)};
}

function shiftPoint(pt: Point2D, dx: number): Point2D {
  return {x: pt.x + dx, y: pt.y};
}

function shiftBounds(bounds: WorldBounds, dx: number): WorldBounds {
  return {
    minX: bounds.minX + dx,
    minY: bounds.minY,
    maxX: bounds.maxX + dx,
    maxY: bounds.maxY,
  };
}

function shiftRegion(region: SelectionRegion, dx: number): SelectionRegion {
  return {
    shape: region.shape,
    worldPoints: region.worldPoints.map((pt) => ({x: pt.x + dx, y: pt.y})),
    bounds: shiftBounds(region.bounds, dx),
  };
}

function shiftTransform(
  transform: SelectionTransform,
  dx: number
): SelectionTransform {
  return {
    ...transform,
    centerX: transform.centerX + dx,
  };
}

function createTileCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TILE_SIZE;
  c.height = TILE_SIZE;
  return c;
}

function isCanvasEmpty(canvas: HTMLCanvasElement): boolean {
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return true;
  const data = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  for (let i = 3; i < data.length; i += 16) {
    if (data[i] !== 0) return false;
  }
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) return false;
  }
  return true;
}

function canvasHasVisiblePixels(canvas: HTMLCanvasElement): boolean {
  if (canvas.width <= 0 || canvas.height <= 0) return false;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return false;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 16) {
    if (data[i] !== 0) return true;
  }
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) return true;
  }
  return false;
}

function createClipboardPreviewDataUrl(
  sourceCanvas: HTMLCanvasElement
): string {
  const thumbSize = 56;
  const pad = 4;
  const inner = thumbSize - pad * 2;
  const c = document.createElement('canvas');
  c.width = thumbSize;
  c.height = thumbSize;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const sw = Math.max(1, sourceCanvas.width);
  const sh = Math.max(1, sourceCanvas.height);
  const scale = Math.min(inner / sw, inner / sh);
  const dw = Math.max(1, sw * scale);
  const dh = Math.max(1, sh * scale);
  const dx = (thumbSize - dw) * 0.5;
  const dy = (thumbSize - dh) * 0.5;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, sw, sh, dx, dy, dw, dh);
  return c.toDataURL('image/png');
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

export class NotebookPageEngine {
  private notebookId = '';
  // pageId -> layerId -> "tx,ty" -> HTMLCanvasElement
  private pageTiles = new Map<
    string,
    Map<LayerId, Map<string, HTMLCanvasElement>>
  >();
  private loadedPageIds = new Set<string>();
  private pageTouchOrder: string[] = [];
  private dirtyTileKeys = new Set<string>(); // `${pageId}|${layerId}|${tx}|${ty}`
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private historyLimit = DEFAULT_HISTORY_LIMIT;
  private activeStroke: ActiveStrokeState | null = null;
  private selectionMask: ActiveSelectionMask | null = null;
  private floatingTransform: FloatingTransformBuffer | null = null;
  private pencilRenderer: PencilGraphiteRenderer;
  private stitchCanvas: HTMLCanvasElement | null = null;
  private strokeCompositeCache: StrokeCompositeCache | null = null;
  private viewportCtxCache = new WeakMap<
    HTMLCanvasElement,
    CanvasRenderingContext2D
  >();
  private persistTimer: number | null = null;
  private onHistoryChange?: () => void;
  private onDirtyChange?: (affectedPageIds: string[]) => void;

  constructor(callbacks?: {
    onHistoryChange?: () => void;
    onDirtyChange?: (affectedPageIds: string[]) => void;
    historyLimit?: number;
  }) {
    this.onHistoryChange = callbacks?.onHistoryChange;
    this.onDirtyChange = callbacks?.onDirtyChange;
    if (callbacks?.historyLimit !== undefined) {
      this.historyLimit = normalizeHistoryLimit(callbacks.historyLimit);
    }
    this.pencilRenderer = new PencilGraphiteRenderer();
  }

  public invalidateCompositeCache(): void {
    this.strokeCompositeCache = null;
  }

  private ensurePageMap(
    pageId: string
  ): Map<LayerId, Map<string, HTMLCanvasElement>> {
    let pMap = this.pageTiles.get(pageId);
    if (!pMap) {
      pMap = new Map();
      this.pageTiles.set(pageId, pMap);
    }
    this.touchPageLru(pageId);
    return pMap;
  }

  private ensureLayerMap(
    pageId: string,
    layerId: LayerId
  ): Map<string, HTMLCanvasElement> {
    const pMap = this.ensurePageMap(pageId);
    let lMap = pMap.get(layerId);
    if (!lMap) {
      lMap = new Map();
      pMap.set(layerId, lMap);
    }
    return lMap;
  }

  private touchPageLru(pageId: string): void {
    const idx = this.pageTouchOrder.indexOf(pageId);
    if (idx >= 0) {
      this.pageTouchOrder.splice(idx, 1);
    }
    this.pageTouchOrder.push(pageId);
  }

  private evictExcessPages(keepPageIds: ReadonlySet<string>): void {
    if (this.loadedPageIds.size <= MAX_CACHED_PAGES) return;

    const dirtyPages = new Set<string>();
    for (const key of this.dirtyTileKeys) {
      const sep = key.indexOf('|');
      if (sep > 0) dirtyPages.add(key.slice(0, sep));
    }

    for (let i = 0; i < this.pageTouchOrder.length; ) {
      if (this.loadedPageIds.size <= MAX_CACHED_PAGES) break;
      const pid = this.pageTouchOrder[i];
      if (keepPageIds.has(pid) || dirtyPages.has(pid)) {
        i++;
        continue;
      }
      this.pageTouchOrder.splice(i, 1);
      this.loadedPageIds.delete(pid);
      this.pageTiles.delete(pid);
    }
  }

  public getNotebookId(): string {
    return this.notebookId;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getRedoCount(): number {
    return this.redoStack.length;
  }

  public getHistoryLimit(): number {
    return this.historyLimit;
  }

  public setHistoryLimit(limit: number): void {
    const next = normalizeHistoryLimit(limit);
    this.historyLimit = next;
    let trimmed = false;
    if (this.undoStack.length > next) {
      this.undoStack.splice(0, this.undoStack.length - next);
      trimmed = true;
    }
    if (this.redoStack.length > next) {
      this.redoStack.splice(0, this.redoStack.length - next);
      trimmed = true;
    }
    if (trimmed) {
      this.onHistoryChange?.();
    }
  }

  public schedulePersistNow(): void {
    if (this.dirtyTileKeys.size > 0) {
      this.schedulePersist();
    }
  }

  public async setNotebook(notebookId: string): Promise<void> {
    if (this.notebookId === notebookId) return;
    if (this.notebookId && this.dirtyTileKeys.size > 0) {
      await this.flushDirtyTiles();
    }
    this.notebookId = notebookId;
    this.pageTiles.clear();
    this.loadedPageIds.clear();
    this.pageTouchOrder = [];
    this.dirtyTileKeys.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.activeStroke = null;
    this.selectionMask = null;
    this.floatingTransform = null;
    this.strokeCompositeCache = null;
    this.onHistoryChange?.();
  }

  public async ensurePagesLoaded(
    notebookId: string,
    pageIds: string[]
  ): Promise<void> {
    if (this.notebookId !== notebookId) {
      await this.setNotebook(notebookId);
    }

    const toLoad = pageIds.filter(
      (pid) => pid && !this.loadedPageIds.has(pid)
    );
    if (toLoad.length > 0) {
      await Promise.all(
        toLoad.map(async (pageId) => {
          const records = await loadPageTiles(notebookId, pageId);
          // Guard against notebook switch mid-load
          if (this.notebookId !== notebookId) return;
          this.ensurePageMap(pageId);
          await Promise.all(
            records.map(async (rec) => {
              if (
                rec.tx < 0 ||
                rec.tx >= PAGE_TILE_COLS ||
                rec.ty < 0 ||
                rec.ty >= PAGE_TILE_ROWS
              ) {
                return;
              }
              try {
                const bitmap = await createImageBitmap(rec.blob);
                if (this.notebookId !== notebookId) {
                  bitmap.close();
                  return;
                }
                const canvas = createTileCanvas();
                const ctx = canvas.getContext('2d', {willReadFrequently: true});
                if (ctx) {
                  ctx.drawImage(bitmap, 0, 0);
                }
                bitmap.close();
                const layerMap = this.ensureLayerMap(pageId, rec.layerId);
                layerMap.set(tileLocalKey(rec.tx, rec.ty), canvas);
              } catch {
                // Ignore corrupted tile blob gracefully
              }
            })
          );
          this.loadedPageIds.add(pageId);
          this.touchPageLru(pageId);
        })
      );
    }

    for (const pid of pageIds) {
      if (pid) this.touchPageLru(pid);
    }
    this.evictExcessPages(new Set(pageIds));
    this.invalidateCompositeCache();
  }

  public removePageFromMemory(pageId: string): void {
    if (this.activeStroke?.pageId === pageId) {
      this.activeStroke = null;
    }
    if (this.floatingTransform?.pageId === pageId) {
      this.floatingTransform = null;
    }
    if (this.selectionMask?.pageId === pageId) {
      this.selectionMask = null;
    }
    this.pageTiles.delete(pageId);
    this.loadedPageIds.delete(pageId);
    const idx = this.pageTouchOrder.indexOf(pageId);
    if (idx >= 0) this.pageTouchOrder.splice(idx, 1);

    const prefix = `${pageId}|`;
    for (const key of Array.from(this.dirtyTileKeys)) {
      if (key.startsWith(prefix)) this.dirtyTileKeys.delete(key);
    }
    this.undoStack = this.undoStack.filter((e) => e.pageId !== pageId);
    this.redoStack = this.redoStack.filter((e) => e.pageId !== pageId);
    this.invalidateCompositeCache();
    this.onHistoryChange?.();
  }

  private getOrCreateTile(
    pageId: string,
    layerId: LayerId,
    tx: number,
    ty: number
  ): HTMLCanvasElement {
    const layerMap = this.ensureLayerMap(pageId, layerId);
    const key = tileLocalKey(tx, ty);
    let tile = layerMap.get(key);
    if (!tile) {
      tile = createTileCanvas();
      layerMap.set(key, tile);
    }
    return tile;
  }

  private snapshotTileForHistory(
    entry: HistoryEntry,
    pageId: string,
    layerId: LayerId,
    tx: number,
    ty: number
  ): void {
    const hKey = historyTileKey(pageId, layerId, tx, ty);
    if (entry.tiles.has(hKey)) return;

    const existing = this.pageTiles
      .get(pageId)
      ?.get(layerId)
      ?.get(tileLocalKey(tx, ty));
    let before: ImageData | null = null;
    if (existing) {
      const ctx = existing.getContext('2d', {willReadFrequently: true});
      if (ctx) {
        before = ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
      }
    }
    entry.tiles.set(hKey, {pageId, layerId, tx, ty, before});
  }

  private finalizeHistoryEntry(entry: HistoryEntry): void {
    if (entry.tiles.size === 0) return;

    for (const snap of entry.tiles.values()) {
      const tile = this.pageTiles
        .get(snap.pageId)
        ?.get(snap.layerId)
        ?.get(tileLocalKey(snap.tx, snap.ty));
      if (tile) {
        const ctx = tile.getContext('2d', {willReadFrequently: true});
        snap.after = ctx
          ? ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE)
          : null;
      } else {
        snap.after = null;
      }
      this.dirtyTileKeys.add(
        historyTileKey(snap.pageId, snap.layerId, snap.tx, snap.ty)
      );
    }

    this.undoStack.push(entry);
    if (this.undoStack.length > this.historyLimit) {
      this.undoStack.splice(0, this.undoStack.length - this.historyLimit);
    }
    this.redoStack = [];
    this.invalidateCompositeCache();
    this.onHistoryChange?.();
    this.schedulePersist();
  }

  private rollbackHistoryEntry(entry: HistoryEntry): void {
    for (const snap of entry.tiles.values()) {
      const layerMap = this.ensureLayerMap(snap.pageId, snap.layerId);
      const lKey = tileLocalKey(snap.tx, snap.ty);
      if (snap.before) {
        const tile = this.getOrCreateTile(
          snap.pageId,
          snap.layerId,
          snap.tx,
          snap.ty
        );
        const ctx = tile.getContext('2d', {willReadFrequently: true});
        ctx?.putImageData(snap.before, 0, 0);
      } else {
        layerMap.delete(lKey);
      }
    }
    this.invalidateCompositeCache();
  }

  public hasActiveStroke(): boolean {
    return this.activeStroke !== null;
  }

  public undo(options?: {deferPersist?: boolean}): string | null {
    if (this.activeStroke) {
      this.endStroke();
    }
    const entry = this.undoStack.pop();
    if (!entry) return null;

    for (const snap of entry.tiles.values()) {
      const layerMap = this.ensureLayerMap(snap.pageId, snap.layerId);
      const lKey = tileLocalKey(snap.tx, snap.ty);
      if (snap.before) {
        const tile = this.getOrCreateTile(
          snap.pageId,
          snap.layerId,
          snap.tx,
          snap.ty
        );
        const ctx = tile.getContext('2d', {willReadFrequently: true});
        ctx?.putImageData(snap.before, 0, 0);
      } else {
        layerMap.delete(lKey);
      }
      this.dirtyTileKeys.add(
        historyTileKey(snap.pageId, snap.layerId, snap.tx, snap.ty)
      );
    }

    this.redoStack.push(entry);
    if (this.redoStack.length > this.historyLimit) {
      this.redoStack.splice(0, this.redoStack.length - this.historyLimit);
    }
    this.invalidateCompositeCache();
    this.onHistoryChange?.();
    if (!options?.deferPersist) {
      this.schedulePersist();
    }
    return entry.pageId;
  }

  public redo(options?: {deferPersist?: boolean}): string | null {
    if (this.activeStroke) {
      this.endStroke();
    }
    const entry = this.redoStack.pop();
    if (!entry) return null;

    for (const snap of entry.tiles.values()) {
      const layerMap = this.ensureLayerMap(snap.pageId, snap.layerId);
      const lKey = tileLocalKey(snap.tx, snap.ty);
      if (snap.after) {
        const tile = this.getOrCreateTile(
          snap.pageId,
          snap.layerId,
          snap.tx,
          snap.ty
        );
        const ctx = tile.getContext('2d', {willReadFrequently: true});
        ctx?.putImageData(snap.after, 0, 0);
      } else {
        layerMap.delete(lKey);
      }
      this.dirtyTileKeys.add(
        historyTileKey(snap.pageId, snap.layerId, snap.tx, snap.ty)
      );
    }

    this.undoStack.push(entry);
    if (this.undoStack.length > this.historyLimit) {
      this.undoStack.splice(0, this.undoStack.length - this.historyLimit);
    }
    this.invalidateCompositeCache();
    this.onHistoryChange?.();
    if (!options?.deferPersist) {
      this.schedulePersist();
    }
    return entry.pageId;
  }

  public clearLayer(pageId: string, layerId: LayerId): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    const layerMap = this.pageTiles.get(pageId)?.get(layerId);
    if (!layerMap || layerMap.size === 0) return;

    const entry: HistoryEntry = {pageId, tiles: new Map()};
    for (const key of Array.from(layerMap.keys())) {
      const {tx, ty} = parseTileLocalKey(key);
      this.snapshotTileForHistory(entry, pageId, layerId, tx, ty);
      layerMap.delete(key);
    }
    this.finalizeHistoryEntry(entry);
  }

  public hasLayerPixels(pageId: string, layerId: LayerId): boolean {
    const layerMap = this.pageTiles.get(pageId)?.get(layerId);
    if (!layerMap || layerMap.size === 0) return false;
    for (const tile of layerMap.values()) {
      if (!isCanvasEmpty(tile)) return true;
    }
    return false;
  }

  public deleteLayerTiles(pageId: string, layerId: LayerId): void {
    if (
      this.activeStroke?.pageId === pageId &&
      this.activeStroke?.layerId === layerId
    ) {
      this.activeStroke = null;
    }
    this.pageTiles.get(pageId)?.delete(layerId);

    const prefix = `${pageId}|${layerId}|`;
    for (const key of Array.from(this.dirtyTileKeys)) {
      if (key.startsWith(prefix)) {
        this.dirtyTileKeys.delete(key);
      }
    }

    const purgeStack = (stack: HistoryEntry[]): HistoryEntry[] => {
      const next: HistoryEntry[] = [];
      for (const entry of stack) {
        if (entry.pageId === pageId) {
          for (const [hKey, snap] of Array.from(entry.tiles.entries())) {
            if (snap.layerId === layerId) {
              entry.tiles.delete(hKey);
            }
          }
        }
        if (entry.tiles.size > 0) {
          next.push(entry);
        }
      }
      return next;
    };

    this.undoStack = purgeStack(this.undoStack);
    this.redoStack = purgeStack(this.redoStack);
    this.invalidateCompositeCache();
    this.onHistoryChange?.();
  }

  private sampleLayerPixel(
    pageId: string,
    layerId: LayerId,
    lxWorld: number,
    lyWorld: number
  ): {r: number; g: number; b: number; a: number} | null {
    if (
      lxWorld < 0 ||
      lxWorld >= PAGE_WIDTH ||
      lyWorld < 0 ||
      lyWorld >= PAGE_HEIGHT
    ) {
      return null;
    }
    const tx = Math.floor(lxWorld / TILE_SIZE);
    const ty = Math.floor(lyWorld / TILE_SIZE);
    const tile = this.pageTiles
      .get(pageId)
      ?.get(layerId)
      ?.get(tileLocalKey(tx, ty));
    if (!tile) return null;

    const lx = clamp(Math.floor(lxWorld - tx * TILE_SIZE), 0, TILE_SIZE - 1);
    const ly = clamp(Math.floor(lyWorld - ty * TILE_SIZE), 0, TILE_SIZE - 1);
    const ctx = tile.getContext('2d', {willReadFrequently: true});
    if (!ctx) return null;
    const data = ctx.getImageData(lx, ly, 1, 1).data;
    return {r: data[0], g: data[1], b: data[2], a: data[3]};
  }

  private sampleLayerPixelsBatch(
    pageId: string,
    layerId: LayerId,
    points: Point2D[]
  ): Array<{r: number; g: number; b: number; a: number} | null> {
    const results: Array<{r: number; g: number; b: number; a: number} | null> =
      new Array(points.length).fill(null);
    const layerMap = this.pageTiles.get(pageId)?.get(layerId);
    if (!layerMap || layerMap.size === 0 || points.length === 0) {
      return results;
    }

    const tileGroups = new Map<
      string,
      Array<{index: number; lx: number; ly: number}>
    >();

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x < 0 || p.x >= PAGE_WIDTH || p.y < 0 || p.y >= PAGE_HEIGHT) {
        continue;
      }
      const tx = Math.floor(p.x / TILE_SIZE);
      const ty = Math.floor(p.y / TILE_SIZE);
      const key = tileLocalKey(tx, ty);
      if (!layerMap.has(key)) continue;

      const lx = clamp(Math.floor(p.x - tx * TILE_SIZE), 0, TILE_SIZE - 1);
      const ly = clamp(Math.floor(p.y - ty * TILE_SIZE), 0, TILE_SIZE - 1);
      let group = tileGroups.get(key);
      if (!group) {
        group = [];
        tileGroups.set(key, group);
      }
      group.push({index: i, lx, ly});
    }

    for (const [key, group] of tileGroups.entries()) {
      const tile = layerMap.get(key);
      if (!tile) continue;
      const ctx = tile.getContext('2d', {willReadFrequently: true});
      if (!ctx) continue;

      let minX = TILE_SIZE;
      let minY = TILE_SIZE;
      let maxX = 0;
      let maxY = 0;
      for (const item of group) {
        if (item.lx < minX) minX = item.lx;
        if (item.ly < minY) minY = item.ly;
        if (item.lx > maxX) maxX = item.lx;
        if (item.ly > maxY) maxY = item.ly;
      }

      const w = maxX - minX + 1;
      const h = maxY - minY + 1;
      const data = ctx.getImageData(minX, minY, w, h).data;

      for (const item of group) {
        const off = ((item.ly - minY) * w + (item.lx - minX)) * 4;
        results[item.index] = {
          r: data[off],
          g: data[off + 1],
          b: data[off + 2],
          a: data[off + 3],
        };
      }
    }

    return results;
  }

  private createOilStrokeState(
    pageId: string,
    layerId: LayerId,
    settings: BrushSettings,
    localPos: Point2D,
    initialRadius: number
  ): OilStrokeState {
    const count = clamp(Math.round(initialRadius * 0.95), 7, 22);
    const baseRgb = hexToRgb(settings.color);
    const mix = clamp(settings.oilMix ?? 0.58, 0, 1);
    const bristles: OilBristle[] = [];

    const samplePts: Point2D[] = [];
    const meta: Array<{
      offsetNorm: number;
      widthFactor: number;
      initialLoad: number;
      shadeOffset: number;
      ridgeWeight: number;
      phase: number;
    }> = [];

    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0.5;
      const h1 = bristleHash(i * 3.17 + 1.1);
      const h2 = bristleHash(i * 7.43 + 2.7);
      const h3 = bristleHash(i * 11.29 + 5.3);

      const baseNorm = (t - 0.5) * 1.84;
      const offsetNorm = clamp(baseNorm + (h1 - 0.5) * 0.14, -0.96, 0.96);
      const centerWeight = 1 - Math.abs(offsetNorm) * 0.35;
      const widthFactor = (0.76 + h2 * 0.48) * (0.88 + centerWeight * 0.22);
      const initialLoad = clamp(
        0.8 + centerWeight * 0.22 + (h3 - 0.5) * 0.12,
        0.68,
        1.06
      );
      const shadeOffset = ((i % 3) - 1) * 4.5 + (h2 - 0.5) * 5;
      const ridgeWeight = h3 > 0.42 ? 0.5 + h3 * 0.5 : 0;
      const phase = h1 * Math.PI * 2;

      meta.push({
        offsetNorm,
        widthFactor,
        initialLoad,
        shadeOffset,
        ridgeWeight,
        phase,
      });

      const sampleAngle = t * Math.PI * 2;
      const sampleR = Math.abs(offsetNorm) * initialRadius * 0.65;
      samplePts.push({
        x: localPos.x + Math.cos(sampleAngle) * sampleR,
        y: localPos.y + Math.sin(sampleAngle) * sampleR,
      });
    }

    const sampled = this.sampleLayerPixelsBatch(pageId, layerId, samplePts);

    for (let i = 0; i < count; i++) {
      const m = meta[i];
      const s = sampled[i];
      let r = baseRgb.r;
      let g = baseRgb.g;
      let b = baseRgb.b;

      if (s && s.a > 12 && mix > 0) {
        const pickup = clamp(mix * 0.48 * (s.a / 255), 0, 0.58);
        r = r * (1 - pickup) + s.r * pickup;
        g = g * (1 - pickup) + s.g * pickup;
        b = b * (1 - pickup) + s.b * pickup;
      }

      bristles.push({
        offsetNorm: m.offsetNorm,
        widthFactor: m.widthFactor,
        initialLoad: m.initialLoad,
        load: m.initialLoad,
        r,
        g,
        b,
        prevX: localPos.x,
        prevY: localPos.y,
        shadeOffset: m.shadeOffset,
        ridgeWeight: m.ridgeWeight,
        phase: m.phase,
      });
    }

    return {
      bristles,
      angle: 0,
      angleInitialized: false,
      prevCenterX: localPos.x,
      prevCenterY: localPos.y,
      prevRadius: initialRadius,
      distSinceSample: 0,
      totalDist: 0,
    };
  }

  private renderOilInitialTouch(
    stroke: ActiveStrokeState,
    x: number,
    y: number,
    radius: number
  ): void {
    const oil = stroke.oilState;
    if (!oil) return;

    let avgR = 0;
    let avgG = 0;
    let avgB = 0;
    for (const b of oil.bristles) {
      avgR += b.r;
      avgG += b.g;
      avgB += b.b;
    }
    const n = Math.max(1, oil.bristles.length);
    const rCol = Math.round(avgR / n);
    const gCol = Math.round(avgG / n);
    const bCol = Math.round(avgB / n);
    const touchR = Math.max(1.2, radius * 0.96);
    const pad = touchR + 2;

    this.drawAcrossTiles(
      stroke.pageId,
      stroke.layerId,
      {minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad},
      stroke.activeHistory,
      null,
      (ctx) => {
        const grad = ctx.createRadialGradient(x, y, touchR * 0.1, x, y, touchR);
        const coreAlpha = clamp(stroke.settings.opacity * 0.72, 0.16, 0.88);
        const midAlpha = clamp(stroke.settings.opacity * 0.56, 0.12, 0.74);
        grad.addColorStop(0, `rgba(${rCol},${gCol},${bCol},${coreAlpha})`);
        grad.addColorStop(0.72, `rgba(${rCol},${gCol},${bCol},${midAlpha})`);
        grad.addColorStop(1, `rgba(${rCol},${gCol},${bCol},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, touchR, 0, Math.PI * 2);
        ctx.fill();
      }
    );
  }

  private advanceOilStroke(
    stroke: ActiveStrokeState,
    x: number,
    y: number,
    curvedPressure: number,
    taperFactor = 1
  ): void {
    const oil = stroke.oilState;
    if (!oil) return;

    const dx = x - oil.prevCenterX;
    const dy = y - oil.prevCenterY;
    const stepLen = Math.hypot(dx, dy);
    if (stepLen < 0.15) return;

    const {settings, pageId, layerId, activeHistory} = stroke;
    const {sizeFactor} = computeStrokeDynamicsFactors({
      curvedPressure,
      hasRealPressure: stroke.hasRealPressure,
      pressureEnabled: settings.pressureEnabled,
      pressureSizeEnabled: settings.pressureSizeEnabled,
      pressureMinSize: settings.pressureMinSize,
      pressureOpacityEnabled: false,
      pressureMinOpacity: settings.pressureMinOpacity,
      taperFactor,
      taperEnabled: settings.taperEnabled,
    });
    const radius = Math.max(0.85, settings.size * 0.5 * sizeFactor);

    oil.totalDist += stepLen;
    oil.distSinceSample += stepLen;

    const targetAngle = Math.atan2(dy, dx);
    if (!oil.angleInitialized) {
      oil.angle = targetAngle;
      oil.angleInitialized = true;
      const initPerpX = -Math.sin(oil.angle);
      const initPerpY = Math.cos(oil.angle);
      const initSpread = oil.prevRadius * 0.92;
      for (const b of oil.bristles) {
        b.prevX = oil.prevCenterX + initPerpX * (b.offsetNorm * initSpread);
        b.prevY = oil.prevCenterY + initPerpY * (b.offsetNorm * initSpread);
      }
    } else {
      const damping = clamp(stepLen / Math.max(4.5, radius * 0.72), 0.14, 0.42);
      oil.angle += shortestAngleDelta(oil.angle, targetAngle) * damping;
    }

    const fwdX = Math.cos(oil.angle);
    const fwdY = Math.sin(oil.angle);
    const perpX = -fwdY;
    const perpY = fwdX;
    const spread = radius * 0.92;

    const bristles = oil.bristles;
    const count = bristles.length;
    const nextPositions: Point2D[] = new Array(count);

    for (let i = 0; i < count; i++) {
      const b = bristles[i];
      const sway = Math.sin(oil.totalDist * 0.018 + b.phase) * radius * 0.032;
      const off = b.offsetNorm * spread + sway;
      nextPositions[i] = {
        x: x + perpX * off,
        y: y + perpY * off,
      };
    }

    const mixStrength = clamp(settings.oilMix ?? 0.58, 0, 1);
    const oilLoad = clamp(settings.oilLoad ?? 0.72, 0.1, 1);
    const sampleInterval = Math.max(1.5, radius * 0.18);

    if (oil.distSinceSample >= sampleInterval) {
      oil.distSinceSample = 0;
      const lookahead = clamp(radius * 0.22, 1.5, 4.5);
      const samplePts: Point2D[] = new Array(count);
      for (let i = 0; i < count; i++) {
        samplePts[i] = {
          x: nextPositions[i].x + fwdX * lookahead,
          y: nextPositions[i].y + fwdY * lookahead,
        };
      }

      const sampled = this.sampleLayerPixelsBatch(pageId, layerId, samplePts);
      const baseRgb = hexToRgb(settings.color);

      for (let i = 0; i < count; i++) {
        const b = bristles[i];
        const s = sampled[i];
        if (s && s.a > 10 && mixStrength > 0) {
          const alphaFrac = s.a / 255;
          const pickup = clamp(mixStrength * 0.44 * alphaFrac, 0, 0.56);
          b.r = b.r * (1 - pickup) + s.r * pickup;
          b.g = b.g * (1 - pickup) + s.g * pickup;
          b.b = b.b * (1 - pickup) + s.b * pickup;
          b.load = Math.min(
            b.initialLoad,
            b.load + 0.024 * mixStrength * alphaFrac
          );
        } else {
          const recharge =
            (1 - mixStrength * 0.85) * 0.055 * clamp(b.load, 0.12, 1);
          b.r = b.r * (1 - recharge) + baseRgb.r * recharge;
          b.g = b.g * (1 - recharge) + baseRgb.g * recharge;
          b.b = b.b * (1 - recharge) + baseRgb.b * recharge;
        }
      }

      if (count >= 3) {
        const tmpR = new Float32Array(count);
        const tmpG = new Float32Array(count);
        const tmpB = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          tmpR[i] = bristles[i].r;
          tmpG[i] = bristles[i].g;
          tmpB[i] = bristles[i].b;
        }
        const lat = 0.065;
        const self = 1 - lat * 2;
        for (let i = 1; i < count - 1; i++) {
          bristles[i].r =
            tmpR[i] * self + tmpR[i - 1] * lat + tmpR[i + 1] * lat;
          bristles[i].g =
            tmpG[i] * self + tmpG[i - 1] * lat + tmpG[i + 1] * lat;
          bristles[i].b =
            tmpB[i] * self + tmpB[i - 1] * lat + tmpB[i + 1] * lat;
        }
      }
    }

    const stretchLen =
      (140 + Math.pow(oilLoad, 1.85) * 2600) * clamp(radius / 12, 0.65, 2.4);
    const minLoadFloor = 0.06 + mixStrength * 0.22;
    let avgR = 0;
    let avgG = 0;
    let avgB = 0;
    let avgLoad = 0;

    for (let i = 0; i < count; i++) {
      const b = bristles[i];
      const edgeDryFactor = 1 + Math.abs(b.offsetNorm) * 1.15;
      b.load = Math.max(
        minLoadFloor,
        b.load - (stepLen / stretchLen) * edgeDryFactor
      );
      avgR += b.r;
      avgG += b.g;
      avgB += b.b;
      avgLoad += b.load;
    }
    avgR = Math.round(avgR / count);
    avgG = Math.round(avgG / count);
    avgB = Math.round(avgB / count);
    avgLoad = clamp(avgLoad / count, 0, 1);

    const pad = Math.max(radius, oil.prevRadius) * 1.38 + 3;
    const minX = Math.min(oil.prevCenterX, x) - pad;
    const maxX = Math.max(oil.prevCenterX, x) + pad;
    const minY = Math.min(oil.prevCenterY, y) - pad;
    const maxY = Math.max(oil.prevCenterY, y) + pad;

    const prevCX = oil.prevCenterX;
    const prevCY = oil.prevCenterY;
    const strandBaseWidth = (radius * 2.18) / count;
    const drawSheen = radius >= 3.5;
    const ridgeShift = clamp(radius * 0.045, 0.5, 1.35);
    const hiDx = -0.707 * ridgeShift;
    const hiDy = -0.707 * ridgeShift;

    this.drawAcrossTiles(
      pageId,
      layerId,
      {minX, minY, maxX, maxY},
      activeHistory,
      null,
      (ctx) => {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        ctx.globalAlpha = clamp(settings.opacity * 0.24 * avgLoad, 0.03, 0.36);
        ctx.strokeStyle = `rgb(${avgR},${avgG},${avgB})`;
        ctx.lineWidth = Math.max(1.4, radius * 1.72 * (0.65 + 0.35 * avgLoad));
        ctx.beginPath();
        ctx.moveTo(prevCX, prevCY);
        ctx.lineTo(x, y);
        ctx.stroke();

        for (let i = 0; i < count; i++) {
          const b = bristles[i];
          const np = nextPositions[i];
          const loadVis = clamp(b.load, 0, 1);
          const edgeSoft = 1 - Math.abs(b.offsetNorm) * 0.22;
          const strandW = Math.max(
            1.0,
            strandBaseWidth * b.widthFactor * (0.42 + 0.58 * loadVis)
          );
          const rCol = clamp(Math.round(b.r + b.shadeOffset * 0.45), 0, 255);
          const gCol = clamp(Math.round(b.g + b.shadeOffset * 0.45), 0, 255);
          const bCol = clamp(Math.round(b.b + b.shadeOffset * 0.45), 0, 255);

          ctx.globalAlpha = clamp(
            settings.opacity * (0.26 + 0.56 * loadVis) * edgeSoft,
            0.04,
            0.88
          );
          ctx.strokeStyle = `rgb(${rCol},${gCol},${bCol})`;
          ctx.lineWidth = strandW;
          ctx.beginPath();
          ctx.moveTo(b.prevX, b.prevY);
          ctx.lineTo(np.x, np.y);
          ctx.stroke();
        }

        if (drawSheen) {
          for (let i = 0; i < count; i++) {
            const b = bristles[i];
            if (b.ridgeWeight <= 0 || b.load < 0.32) continue;
            const np = nextPositions[i];
            const ridgeW = Math.max(
              0.7,
              strandBaseWidth * b.widthFactor * 0.34
            );

            ctx.globalAlpha = clamp(
              settings.opacity * 0.042 * b.load * b.ridgeWeight,
              0.008,
              0.048
            );
            ctx.strokeStyle = 'rgb(14,14,20)';
            ctx.lineWidth = ridgeW;
            ctx.beginPath();
            ctx.moveTo(b.prevX - hiDx, b.prevY - hiDy);
            ctx.lineTo(np.x - hiDx, np.y - hiDy);
            ctx.stroke();

            ctx.globalAlpha = clamp(
              settings.opacity * 0.065 * b.load * b.ridgeWeight,
              0.01,
              0.072
            );
            ctx.strokeStyle = 'rgb(255,255,255)';
            ctx.lineWidth = ridgeW;
            ctx.beginPath();
            ctx.moveTo(b.prevX + hiDx, b.prevY + hiDy);
            ctx.lineTo(np.x + hiDx, np.y + hiDy);
            ctx.stroke();
          }
        }
      }
    );

    for (let i = 0; i < count; i++) {
      bristles[i].prevX = nextPositions[i].x;
      bristles[i].prevY = nextPositions[i].y;
    }
    oil.prevCenterX = x;
    oil.prevCenterY = y;
    oil.prevRadius = radius;
  }

  public pickColorAt(
    pageId: string,
    slotOffsetX: number,
    worldPos: Point2D,
    source: EyedropperSource,
    activeLayerId: LayerId,
    layers: LayerConfig[],
    backgroundColor = '#FFFFFF'
  ): string | null {
    const localPos = shiftPoint(worldPos, -slotOffsetX);
    if (
      localPos.x < 0 ||
      localPos.x >= PAGE_WIDTH ||
      localPos.y < 0 ||
      localPos.y >= PAGE_HEIGHT
    ) {
      return null;
    }

    if (source === 'active') {
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      if (!activeLayer || !activeLayer.visible || activeLayer.opacity <= 0) {
        return null;
      }
      const sampled = this.sampleLayerPixel(
        pageId,
        activeLayerId,
        localPos.x,
        localPos.y
      );
      if (!sampled || sampled.a === 0) return null;
      return rgbToHex(sampled.r, sampled.g, sampled.b);
    }

    const bg = hexToRgb(backgroundColor);
    let outR = bg.r;
    let outG = bg.g;
    let outB = bg.b;

    for (const layer of layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      const sampled = this.sampleLayerPixel(
        pageId,
        layer.id,
        localPos.x,
        localPos.y
      );
      if (!sampled || sampled.a === 0) continue;
      const effA = clamp((sampled.a / 255) * layer.opacity, 0, 1);
      outR = sampled.r * effA + outR * (1 - effA);
      outG = sampled.g * effA + outG * (1 - effA);
      outB = sampled.b * effA + outB * (1 - effA);
    }

    return rgbToHex(outR, outG, outB);
  }

  private applyPolygonClip(
    ctx: CanvasRenderingContext2D,
    points: Point2D[]
  ): void {
    if (points.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.closePath();
    ctx.clip();
  }

  public setSelectionMask(
    pageId: string | null,
    slotOffsetX: number,
    worldRegion: SelectionRegion | null
  ): void {
    if (!pageId || !worldRegion) {
      this.selectionMask = null;
      return;
    }
    this.selectionMask = {
      pageId,
      slotOffsetX,
      worldRegion,
      localRegion: shiftRegion(worldRegion, -slotOffsetX),
    };
  }

  public hasFloatingTransform(): boolean {
    return this.floatingTransform !== null;
  }

  private acquireStitchCanvas(
    reqW: number,
    reqH: number
  ): HTMLCanvasElement | null {
    const safeW = Math.max(1, Math.ceil(reqW));
    const safeH = Math.max(1, Math.ceil(reqH));
    if (!this.stitchCanvas) {
      this.stitchCanvas = document.createElement('canvas');
      this.stitchCanvas.width = safeW;
      this.stitchCanvas.height = safeH;
      return this.stitchCanvas;
    }

    const curW = this.stitchCanvas.width;
    const curH = this.stitchCanvas.height;
    const needsGrow = curW < safeW || curH < safeH;
    const drasticallyOversized =
      (curW > 1536 && curW > safeW * 2.5) ||
      (curH > 1536 && curH > safeH * 2.5);

    if (needsGrow || drasticallyOversized) {
      this.stitchCanvas.width = safeW;
      this.stitchCanvas.height = safeH;
    }
    return this.stitchCanvas;
  }

  private drawTileMapSeamless(
    ctx: CanvasRenderingContext2D,
    tileMap: Map<string, HTMLCanvasElement> | null | undefined,
    range: {minTx: number; maxTx: number; minTy: number; maxTy: number},
    options?: {
      maxStitchDim?: number;
      desiredScreenScale?: number;
    }
  ): void {
    if (!tileMap || tileMap.size === 0) return;

    const minTx = Math.max(0, range.minTx);
    const maxTx = Math.min(PAGE_TILE_COLS - 1, range.maxTx);
    const minTy = Math.max(0, range.minTy);
    const maxTy = Math.min(PAGE_TILE_ROWS - 1, range.maxTy);
    if (minTx > maxTx || minTy > maxTy) return;

    const visibleTiles: Array<{tx: number; ty: number; tile: HTMLCanvasElement}> =
      [];
    let usedMinTx = Infinity;
    let usedMaxTx = -Infinity;
    let usedMinTy = Infinity;
    let usedMaxTy = -Infinity;

    for (const [key, tile] of tileMap.entries()) {
      const {tx, ty} = parseTileLocalKey(key);
      if (tx < minTx || tx > maxTx || ty < minTy || ty > maxTy) continue;
      visibleTiles.push({tx, ty, tile});
      if (tx < usedMinTx) usedMinTx = tx;
      if (tx > usedMaxTx) usedMaxTx = tx;
      if (ty < usedMinTy) usedMinTy = ty;
      if (ty > usedMaxTy) usedMaxTy = ty;
    }

    if (visibleTiles.length === 0) return;

    if (visibleTiles.length === 1) {
      const only = visibleTiles[0];
      ctx.drawImage(only.tile, only.tx * TILE_SIZE, only.ty * TILE_SIZE);
      return;
    }

    const cols = usedMaxTx - usedMinTx + 1;
    const rows = usedMaxTy - usedMinTy + 1;
    const maxStitchDim = options?.maxStitchDim ?? 2560;
    const desiredScreenScale = options?.desiredScreenScale;

    let div = 1;
    while (
      div < 32 &&
      (cols * (TILE_SIZE / div) > maxStitchDim ||
        rows * (TILE_SIZE / div) > maxStitchDim)
    ) {
      div *= 2;
    }

    if (desiredScreenScale && desiredScreenScale > 0) {
      while (
        div < 16 &&
        1 / (div * 2) >= desiredScreenScale * 1.15 &&
        TILE_SIZE / (div * 2) >= 32
      ) {
        div *= 2;
      }
    }

    const tileStep = TILE_SIZE / div;
    const stitchW = cols * tileStep;
    const stitchH = rows * tileStep;
    const stitchCanvas = this.acquireStitchCanvas(stitchW, stitchH);
    const stitchCtx = stitchCanvas?.getContext('2d');

    if (!stitchCanvas || !stitchCtx) {
      for (const item of visibleTiles) {
        ctx.drawImage(item.tile, item.tx * TILE_SIZE, item.ty * TILE_SIZE);
      }
      return;
    }

    stitchCtx.setTransform(1, 0, 0, 1, 0, 0);
    stitchCtx.globalAlpha = 1;
    stitchCtx.globalCompositeOperation = 'source-over';
    stitchCtx.clearRect(0, 0, stitchCanvas.width, stitchCanvas.height);

    if (div === 1) {
      stitchCtx.imageSmoothingEnabled = false;
      for (const item of visibleTiles) {
        const dx = (item.tx - usedMinTx) * TILE_SIZE;
        const dy = (item.ty - usedMinTy) * TILE_SIZE;
        stitchCtx.drawImage(item.tile, dx, dy);
      }
    } else {
      stitchCtx.imageSmoothingEnabled = true;
      stitchCtx.imageSmoothingQuality = 'medium';
      for (const item of visibleTiles) {
        const dx = (item.tx - usedMinTx) * tileStep;
        const dy = (item.ty - usedMinTy) * tileStep;
        stitchCtx.drawImage(
          item.tile,
          0,
          0,
          TILE_SIZE,
          TILE_SIZE,
          dx,
          dy,
          tileStep,
          tileStep
        );
      }
    }

    ctx.drawImage(
      stitchCanvas,
      0,
      0,
      stitchW,
      stitchH,
      usedMinTx * TILE_SIZE,
      usedMinTy * TILE_SIZE,
      cols * TILE_SIZE,
      rows * TILE_SIZE
    );
  }

  /**
   * Draws across tiles strictly bounded to the page's [0..PAGE_TILE_COLS-1, 0..PAGE_TILE_ROWS-1] grid
   * so strokes, fills, and transforms automatically clip cleanly to [0, 0, 1536, 2048].
   */
  private drawAcrossTiles(
    pageId: string,
    layerId: LayerId,
    localBounds: WorldBounds,
    historyEntry: HistoryEntry | null,
    targetMap: Map<string, HTMLCanvasElement> | null,
    drawFn: (ctx: CanvasRenderingContext2D) => void,
    ignoreSelectionMask = false
  ): void {
    const activeMask =
      !ignoreSelectionMask &&
      this.selectionMask &&
      this.selectionMask.pageId === pageId
        ? this.selectionMask.localRegion
        : null;

    if (activeMask && !boundsIntersect(localBounds, activeMask.bounds)) {
      return;
    }

    const minTx = Math.max(0, Math.floor(localBounds.minX / TILE_SIZE));
    const maxTx = Math.min(
      PAGE_TILE_COLS - 1,
      Math.floor(localBounds.maxX / TILE_SIZE)
    );
    const minTy = Math.max(0, Math.floor(localBounds.minY / TILE_SIZE));
    const maxTy = Math.min(
      PAGE_TILE_ROWS - 1,
      Math.floor(localBounds.maxY / TILE_SIZE)
    );

    if (minTx > maxTx || minTy > maxTy) return;

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (activeMask) {
          const tileBounds: WorldBounds = {
            minX: tx * TILE_SIZE,
            minY: ty * TILE_SIZE,
            maxX: (tx + 1) * TILE_SIZE,
            maxY: (ty + 1) * TILE_SIZE,
          };
          if (!boundsIntersect(tileBounds, activeMask.bounds)) {
            continue;
          }
        }

        let tile: HTMLCanvasElement;
        if (targetMap) {
          const k = tileLocalKey(tx, ty);
          let existing = targetMap.get(k);
          if (!existing) {
            existing = createTileCanvas();
            targetMap.set(k, existing);
          }
          tile = existing;
        } else {
          if (historyEntry) {
            this.snapshotTileForHistory(historyEntry, pageId, layerId, tx, ty);
          }
          tile = this.getOrCreateTile(pageId, layerId, tx, ty);
        }

        const ctx = tile.getContext('2d', {willReadFrequently: true});
        if (!ctx) continue;

        ctx.save();
        ctx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
        if (activeMask) {
          this.applyPolygonClip(ctx, activeMask.worldPoints);
        }
        drawFn(ctx);
        ctx.restore();
      }
    }
  }

  private computeStartTaperFactor(
    settings: BrushSettings,
    totalDist: number
  ): number {
    if (!settings.taperEnabled || settings.taperStrength <= 0.01) return 1;
    const taperLen = Math.max(
      7,
      settings.size * (1.5 + settings.taperStrength * 3.4)
    );
    if (totalDist >= taperLen) return 1;
    const p = clamp(totalDist / taperLen, 0, 1);
    const smooth = p * p * (3 - 2 * p);
    const minTip = Math.max(0.16, 1 - 0.82 * settings.taperStrength);
    return minTip + (1 - minTip) * smooth;
  }

  public beginStroke(
    pageId: string,
    slotOffsetX: number,
    layerId: LayerId,
    tool: ToolType,
    settings: BrushSettings,
    worldPos: Point2D,
    pressure: number,
    options?: {
      globalPressure?: GlobalPressureSettings;
      hasRealPressure?: boolean;
      zoom?: number;
      timestamp?: number;
      tilt?: StylusTiltInput;
    }
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    this.invalidateCompositeCache();

    const localPos = shiftPoint(worldPos, -slotOffsetX);
    const globalPressure =
      options?.globalPressure ?? createDefaultGlobalPressureSettings();
    const hasRealPressure = options?.hasRealPressure ?? false;
    const zoom = Math.max(0.1, options?.zoom ?? 1);
    const now = options?.timestamp ?? performance.now();
    const initTilt = options?.tilt ?? ZERO_STYLUS_TILT;

    const rawInputPressure = hasRealPressure
      ? clamp(pressure > 0 ? pressure : 0.22, 0.015, 1)
      : 0.72;
    const curvedPressure = hasRealPressure
      ? evaluatePressureCurve(
          rawInputPressure,
          globalPressure.cp1,
          globalPressure.cp2
        )
      : 0.72;

    const initialTaper =
      settings.taperEnabled && settings.taperStrength > 0.01
        ? Math.max(0.28, 1 - 0.62 * settings.taperStrength)
        : 1;

    const initialDynamics = computeStrokeDynamicsFactors({
      curvedPressure,
      hasRealPressure,
      pressureEnabled: settings.pressureEnabled,
      pressureSizeEnabled: settings.pressureSizeEnabled,
      pressureMinSize: settings.pressureMinSize,
      pressureOpacityEnabled: settings.pressureOpacityEnabled,
      pressureMinOpacity: settings.pressureMinOpacity,
      taperFactor: initialTaper,
      taperEnabled: settings.taperEnabled,
    });

    const initialRadius = Math.max(
      0.35,
      settings.size * 0.5 * initialDynamics.sizeFactor
    );

    const oilInitialRadius = Math.max(1.1, initialRadius);
    const oilState =
      tool === 'oil'
        ? this.createOilStrokeState(
            pageId,
            layerId,
            settings,
            localPos,
            oilInitialRadius
          )
        : null;

    const useInkBuffer =
      tool === 'pen' &&
      settings.penVariant === 'ink' &&
      settings.opacity < 0.995;

    this.activeStroke = {
      pageId,
      slotOffsetX,
      layerId,
      tool,
      settings: {...settings},
      globalPressure,
      hasRealPressure,
      zoom,
      stabilizer: new OneEuroPointFilter(
        localPos,
        now,
        settings.smoothing,
        globalPressure.responsePriority
      ),
      lastRawLocal: {...localPos},
      predictedPointsLocal: [],
      lastLocal: {...localPos},
      lastMidLocal: {...localPos},
      lastDrawnPoint: {...localPos},
      lastDrawnRadius: initialRadius,
      lastDrawnOpacityFactor: initialDynamics.opacityFactor,
      lastDrawnPencilPreviewAlpha: clamp(
        settings.opacity * initialDynamics.opacityFactor * 0.45,
        0.04,
        0.55
      ),
      lastDirection: {x: 1, y: 0},
      lastSpeedScreenPxPerSec: 0,
      rawSmoothedPressure: rawInputPressure,
      lastPressure: curvedPressure,
      lastTiltAmount: initTilt.hasTilt ? initTilt.tiltAmount : 0,
      lastTiltAzimuth: initTilt.hasTilt ? initTilt.azimuthRad : 0,
      hasTilt: initTilt.hasTilt,
      lastTimestamp: now,
      totalDist: 0,
      residualDist: 0,
      hasMoved: false,
      oilState,
      watercolorTiles: tool === 'watercolor' ? new Map() : null,
      inkBufferTiles: useInkBuffer ? new Map() : null,
      activeHistory: {pageId, tiles: new Map()},
    };

    if (tool === 'oil') {
      this.renderOilInitialTouch(
        this.activeStroke,
        localPos.x,
        localPos.y,
        oilInitialRadius
      );
    } else if (tool === 'pen' && settings.penVariant === 'pencil') {
      const dab = computePencilDabSample({
        x: localPos.x,
        y: localPos.y,
        baseRadius: initialRadius,
        stepDist: Math.max(0.6, initialRadius * 0.72),
        curvedPressure,
        hasRealPressure,
        pressureEnabled: settings.pressureEnabled,
        pressureOpacityEnabled: settings.pressureOpacityEnabled,
        pressureMinOpacity: settings.pressureMinOpacity,
        toolOpacity: settings.opacity,
        taperFactor: initialTaper,
        taperEnabled: settings.taperEnabled,
        hardness: settings.pencilHardness,
        grainStrength: settings.pencilGrain,
        tiltEnabled: settings.pencilTiltEnabled,
        tiltAmount: this.activeStroke.lastTiltAmount,
        azimuthRad: this.activeStroke.lastTiltAzimuth,
        strokeAngle: 0,
      });
      this.activeStroke.lastDrawnPencilPreviewAlpha = clamp(
        dab.dabAlpha * 1.6,
        0.04,
        0.52
      );
      const pad = Math.max(dab.majorR, dab.minorR) + 2;
      this.drawAcrossTiles(
        pageId,
        layerId,
        {
          minX: localPos.x - pad,
          minY: localPos.y - pad,
          maxX: localPos.x + pad,
          maxY: localPos.y + pad,
        },
        this.activeStroke.activeHistory,
        null,
        (ctx) => {
          this.pencilRenderer.renderDabBatch(
            ctx,
            settings.color,
            settings.pencilGrain,
            [dab]
          );
        }
      );
    } else {
      this.stampDab(
        this.activeStroke,
        localPos.x,
        localPos.y,
        curvedPressure,
        0,
        initialTaper,
        true
      );
    }
  }

  private renderQuadraticStrokeSegment(
    stroke: ActiveStrokeState,
    p0: Point2D,
    p1: Point2D,
    p2: Point2D,
    startPressure: number,
    endPressure: number,
    startTiltAmount: number,
    endTiltAmount: number,
    startTiltAzimuth: number,
    endTiltAzimuth: number,
    endTaperMultiplierStart = 1,
    endTaperMultiplierEnd = 1
  ): void {
    let curveLen = 0;
    let prevX = p0.x;
    let prevY = p0.y;
    const probeSamples = 4;
    for (let k = 1; k <= probeSamples; k++) {
      const t = k / probeSamples;
      const omt = 1 - t;
      const qx = omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x;
      const qy = omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y;
      curveLen += Math.hypot(qx - prevX, qy - prevY);
      prevX = qx;
      prevY = qy;
    }

    const minSeg = Math.min(0.22, 0.3 / Math.max(1, stroke.zoom));
    if (curveLen < minSeg) return;

    const baseRadius = Math.max(0.5, stroke.settings.size * 0.5);
    const zoomInv = 1 / Math.max(1, stroke.zoom);
    let stepDist = clamp(baseRadius * 0.24, 0.34 * zoomInv, 2.6);
    if (stroke.tool === 'pen' && stroke.settings.penVariant === 'pencil') {
      const tiltBoost =
        stroke.settings.pencilTiltEnabled &&
        Math.max(startTiltAmount, endTiltAmount) > 0.05
          ? 1 + Math.max(startTiltAmount, endTiltAmount) * 0.35
          : 1;
      stepDist = clamp(baseRadius * 0.34 * tiltBoost, 0.48 * zoomInv, 3.8);
    } else if (stroke.tool === 'pen' && stroke.settings.penVariant === 'ink') {
      stepDist = clamp(baseRadius * 0.28, 0.35 * zoomInv, 2.8);
    } else if (stroke.tool === 'eraser') {
      stepDist = clamp(baseRadius * 0.28, 0.45 * zoomInv, 3.2);
    } else if (stroke.tool === 'watercolor') {
      stepDist = Math.max(1.0, baseRadius * 0.26);
    } else if (stroke.tool === 'oil') {
      stepDist = clamp(baseRadius * 0.25, 1.2, 4.2);
    } else if (stroke.tool === 'spray') {
      stepDist = Math.max(1.8, baseRadius * 0.34);
    }

    let distCursor = stepDist - stroke.residualDist;
    if (distCursor < 0) distCursor = 0;

    const isPencil =
      stroke.tool === 'pen' && stroke.settings.penVariant === 'pencil';
    const isInk = stroke.tool === 'pen' && stroke.settings.penVariant === 'ink';
    const isEraser = stroke.tool === 'eraser';

    const pencilBatch: PencilDabSample[] | null = isPencil ? [] : null;
    const capsuleBatch: Array<{
      x0: number;
      y0: number;
      r0: number;
      x1: number;
      y1: number;
      r1: number;
      alpha: number;
    }> | null = isInk || isEraser ? [] : null;

    let batchMinX = Infinity;
    let batchMinY = Infinity;
    let batchMaxX = -Infinity;
    let batchMaxY = -Infinity;

    const azDelta = shortestAngleDelta(startTiltAzimuth, endTiltAzimuth);

    let sampled = false;
    while (distCursor <= curveLen) {
      const t = clamp(distCursor / curveLen, 0, 1);
      const omt = 1 - t;
      const x = omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x;
      const y = omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y;

      const interpPressure =
        startPressure + (endPressure - startPressure) * t;
      const interpTilt =
        startTiltAmount + (endTiltAmount - startTiltAmount) * t;
      const interpAzimuth = startTiltAzimuth + azDelta * t;

      const ddx = x - stroke.lastDrawnPoint.x;
      const ddy = y - stroke.lastDrawnPoint.y;
      const hop = Math.hypot(ddx, ddy);
      if (hop > 0.01) {
        stroke.totalDist += hop;
        stroke.lastDirection = {x: ddx / hop, y: ddy / hop};
      }

      const startTaper = this.computeStartTaperFactor(
        stroke.settings,
        stroke.totalDist
      );
      const endTaper =
        endTaperMultiplierStart +
        (endTaperMultiplierEnd - endTaperMultiplierStart) * t;
      const combinedTaper = startTaper * endTaper;
      const angle = Math.atan2(stroke.lastDirection.y, stroke.lastDirection.x);

      if (pencilBatch) {
        const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureSizeEnabled: stroke.settings.pressureSizeEnabled,
          pressureMinSize: stroke.settings.pressureMinSize,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
        });
        const radius = Math.max(0.35, stroke.settings.size * 0.5 * sizeFactor);
        const dab = computePencilDabSample({
          x,
          y,
          baseRadius: radius,
          stepDist,
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          toolOpacity: stroke.settings.opacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
          hardness: stroke.settings.pencilHardness,
          grainStrength: stroke.settings.pencilGrain,
          tiltEnabled: stroke.settings.pencilTiltEnabled,
          tiltAmount: interpTilt,
          azimuthRad: interpAzimuth,
          strokeAngle: angle,
        });
        pencilBatch.push(dab);
        const pad = Math.max(dab.majorR, dab.minorR) + 2;
        if (x - pad < batchMinX) batchMinX = x - pad;
        if (y - pad < batchMinY) batchMinY = y - pad;
        if (x + pad > batchMaxX) batchMaxX = x + pad;
        if (y + pad > batchMaxY) batchMaxY = y + pad;

        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = dab.minorR;
        stroke.lastDrawnOpacityFactor = opacityFactor;
        stroke.lastDrawnPencilPreviewAlpha = clamp(
          dab.dabAlpha * 1.8,
          0.04,
          0.52
        );
      } else if (capsuleBatch) {
        const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureSizeEnabled: stroke.settings.pressureSizeEnabled,
          pressureMinSize: stroke.settings.pressureMinSize,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
        });
        const radius = Math.max(0.35, stroke.settings.size * 0.5 * sizeFactor);
        const prevX = stroke.lastDrawnPoint.x;
        const prevY = stroke.lastDrawnPoint.y;
        const prevR = stroke.lastDrawnRadius;
        const alpha = stroke.inkBufferTiles
          ? clamp(opacityFactor, 0.08, 1)
          : clamp(stroke.settings.opacity * opacityFactor, 0.05, 1);

        capsuleBatch.push({
          x0: prevX,
          y0: prevY,
          r0: prevR,
          x1: x,
          y1: y,
          r1: radius,
          alpha,
        });
        const segMinX = Math.min(prevX - prevR, x - radius) - 1.5;
        const segMinY = Math.min(prevY - prevR, y - radius) - 1.5;
        const segMaxX = Math.max(prevX + prevR, x + radius) + 1.5;
        const segMaxY = Math.max(prevY + prevR, y + radius) + 1.5;
        if (segMinX < batchMinX) batchMinX = segMinX;
        if (segMinY < batchMinY) batchMinY = segMinY;
        if (segMaxX > batchMaxX) batchMaxX = segMaxX;
        if (segMaxY > batchMaxY) batchMaxY = segMaxY;

        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = radius;
        stroke.lastDrawnOpacityFactor = opacityFactor;
      } else if (stroke.tool === 'oil') {
        this.advanceOilStroke(stroke, x, y, interpPressure, combinedTaper);
        stroke.lastDrawnPoint = {x, y};
      } else {
        this.stampDab(
          stroke,
          x,
          y,
          interpPressure,
          angle,
          combinedTaper,
          false
        );
      }
      sampled = true;
      distCursor += stepDist;
    }

    if (pencilBatch && pencilBatch.length > 0 && batchMinX < batchMaxX) {
      this.drawAcrossTiles(
        stroke.pageId,
        stroke.layerId,
        {minX: batchMinX, minY: batchMinY, maxX: batchMaxX, maxY: batchMaxY},
        stroke.activeHistory,
        null,
        (ctx) => {
          this.pencilRenderer.renderDabBatch(
            ctx,
            stroke.settings.color,
            stroke.settings.pencilGrain,
            pencilBatch
          );
        }
      );
    }

    if (capsuleBatch && capsuleBatch.length > 0 && batchMinX < batchMaxX) {
      const targetMap = stroke.inkBufferTiles ?? null;
      const historyTarget = targetMap ? null : stroke.activeHistory;
      this.drawAcrossTiles(
        stroke.pageId,
        stroke.layerId,
        {minX: batchMinX, minY: batchMinY, maxX: batchMaxX, maxY: batchMaxY},
        historyTarget,
        targetMap,
        (ctx) => {
          if (isEraser) {
            ctx.globalCompositeOperation = 'destination-out';
            for (let i = 0; i < capsuleBatch.length; i++) {
              const seg = capsuleBatch[i];
              ctx.fillStyle = `rgba(0,0,0,${seg.alpha})`;
              fillVariableWidthCapsule(
                ctx,
                seg.x0,
                seg.y0,
                seg.r0,
                seg.x1,
                seg.y1,
                seg.r1
              );
            }
          } else {
            ctx.fillStyle = stroke.settings.color;
            for (let i = 0; i < capsuleBatch.length; i++) {
              const seg = capsuleBatch[i];
              ctx.globalAlpha = seg.alpha;
              fillVariableWidthCapsule(
                ctx,
                seg.x0,
                seg.y0,
                seg.r0,
                seg.x1,
                seg.y1,
                seg.r1
              );
            }
          }
        }
      );
    }

    if (sampled) {
      stroke.residualDist = clamp(
        curveLen - (distCursor - stepDist),
        0,
        stepDist
      );
    } else {
      stroke.residualDist = clamp(stroke.residualDist + curveLen, 0, stepDist);
    }
  }

  public continueStroke(
    worldPos: Point2D,
    pressure: number,
    options?: {
      zoom?: number;
      timestamp?: number;
      predictedWorldPoints?: Point2D[];
      tilt?: StylusTiltInput;
    }
  ): void {
    const stroke = this.activeStroke;
    if (!stroke) return;

    const localPos = shiftPoint(worldPos, -stroke.slotOffsetX);
    const now = options?.timestamp ?? performance.now();
    if (options?.zoom) {
      stroke.zoom = Math.max(0.1, options.zoom);
    }
    stroke.lastRawLocal = {...localPos};
    stroke.predictedPointsLocal = options?.predictedWorldPoints
      ? options.predictedWorldPoints.map((pt) =>
          shiftPoint(pt, -stroke.slotOffsetX)
        )
      : [];

    const {
      point: filteredLocal,
      speedScreenPxPerSec,
      dtSec,
    } = stroke.stabilizer.filter(localPos, now, stroke.zoom);
    stroke.lastSpeedScreenPxPerSec = speedScreenPxPerSec;

    const isLowLatency = stroke.globalPressure.responsePriority === 'low-latency';
    let curvedPressure = stroke.lastPressure;
    if (stroke.hasRealPressure) {
      const clampedRaw = clamp(pressure > 0 ? pressure : 0.015, 0.015, 1);
      const tau =
        clampedRaw >= stroke.rawSmoothedPressure
          ? isLowLatency
            ? 0.005
            : 0.009
          : isLowLatency
            ? 0.011
            : 0.017;
      const pAlpha = expSmoothingAlpha(dtSec, tau);
      stroke.rawSmoothedPressure =
        stroke.rawSmoothedPressure +
        (clampedRaw - stroke.rawSmoothedPressure) * pAlpha;
      curvedPressure = evaluatePressureCurve(
        stroke.rawSmoothedPressure,
        stroke.globalPressure.cp1,
        stroke.globalPressure.cp2
      );
    } else {
      curvedPressure = 0.72;
    }

    const prevTiltAmount = stroke.lastTiltAmount;
    const prevTiltAzimuth = stroke.lastTiltAzimuth;
    let nextTiltAmount = prevTiltAmount;
    let nextTiltAzimuth = prevTiltAzimuth;
    const incomingTilt = options?.tilt;
    if (incomingTilt && incomingTilt.hasTilt) {
      if (!stroke.hasTilt) {
        stroke.hasTilt = true;
        nextTiltAmount = incomingTilt.tiltAmount;
        nextTiltAzimuth = incomingTilt.azimuthRad;
      } else {
        const magAlpha = expSmoothingAlpha(dtSec, 0.014);
        const azAlpha = expSmoothingAlpha(dtSec, 0.018);
        nextTiltAmount =
          prevTiltAmount + (incomingTilt.tiltAmount - prevTiltAmount) * magAlpha;
        nextTiltAzimuth =
          prevTiltAzimuth +
          shortestAngleDelta(prevTiltAzimuth, incomingTilt.azimuthRad) * azAlpha;
      }
    }

    const p0 = stroke.lastMidLocal;
    const p1 = stroke.lastLocal;
    const p2 = {
      x: (p1.x + filteredLocal.x) * 0.5,
      y: (p1.y + filteredLocal.y) * 0.5,
    };

    const moveFromLast = Math.hypot(
      filteredLocal.x - p1.x,
      filteredLocal.y - p1.y
    );
    const minMove = Math.min(0.2, 0.28 / Math.max(1, stroke.zoom));
    if (moveFromLast < minMove) {
      stroke.lastTiltAmount = nextTiltAmount;
      stroke.lastTiltAzimuth = nextTiltAzimuth;
      stroke.lastTimestamp = now;
      return;
    }

    stroke.hasMoved = true;
    this.renderQuadraticStrokeSegment(
      stroke,
      p0,
      p1,
      p2,
      stroke.lastPressure,
      curvedPressure,
      prevTiltAmount,
      nextTiltAmount,
      prevTiltAzimuth,
      nextTiltAzimuth,
      1,
      1
    );

    stroke.lastMidLocal = p2;
    stroke.lastLocal = {...filteredLocal};
    stroke.lastPressure = curvedPressure;
    stroke.lastTiltAmount = nextTiltAmount;
    stroke.lastTiltAzimuth = nextTiltAzimuth;
    stroke.lastTimestamp = now;
  }

  private stampDab(
    stroke: ActiveStrokeState,
    x: number,
    y: number,
    curvedPressure: number,
    _angle: number,
    taperFactor = 1,
    isInitialTouch = false
  ): void {
    const {tool, settings, pageId, layerId, activeHistory} = stroke;
    const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
      curvedPressure,
      hasRealPressure: stroke.hasRealPressure,
      pressureEnabled: settings.pressureEnabled,
      pressureSizeEnabled: settings.pressureSizeEnabled,
      pressureMinSize: settings.pressureMinSize,
      pressureOpacityEnabled: settings.pressureOpacityEnabled,
      pressureMinOpacity: settings.pressureMinOpacity,
      taperFactor,
      taperEnabled: settings.taperEnabled,
    });

    const radius = Math.max(0.35, settings.size * 0.5 * sizeFactor);
    const prevX = stroke.lastDrawnPoint.x;
    const prevY = stroke.lastDrawnPoint.y;
    const prevR = stroke.lastDrawnRadius;

    if (tool === 'eraser') {
      const minX = Math.min(prevX - prevR, x - radius) - 1.5;
      const minY = Math.min(prevY - prevR, y - radius) - 1.5;
      const maxX = Math.max(prevX + prevR, x + radius) + 1.5;
      const maxY = Math.max(prevY + prevR, y + radius) + 1.5;
      const effAlpha = clamp(settings.opacity * opacityFactor, 0.05, 1);

      this.drawAcrossTiles(
        pageId,
        layerId,
        {minX, minY, maxX, maxY},
        activeHistory,
        null,
        (ctx) => {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = `rgba(0,0,0,${effAlpha})`;
          if (isInitialTouch) {
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
          } else {
            fillVariableWidthCapsule(ctx, prevX, prevY, prevR, x, y, radius);
          }
        }
      );
      stroke.lastDrawnPoint = {x, y};
      stroke.lastDrawnRadius = radius;
      stroke.lastDrawnOpacityFactor = opacityFactor;
      return;
    }

    if (tool === 'pen') {
      if (settings.penVariant === 'ink') {
        const minX = Math.min(prevX - prevR, x - radius) - 1.5;
        const minY = Math.min(prevY - prevR, y - radius) - 1.5;
        const maxX = Math.max(prevX + prevR, x + radius) + 1.5;
        const maxY = Math.max(prevY + prevR, y + radius) + 1.5;

        if (stroke.inkBufferTiles) {
          const bufAlpha = clamp(opacityFactor, 0.08, 1);
          this.drawAcrossTiles(
            pageId,
            layerId,
            {minX, minY, maxX, maxY},
            null,
            stroke.inkBufferTiles,
            (ctx) => {
              ctx.globalAlpha = bufAlpha;
              ctx.fillStyle = settings.color;
              if (isInitialTouch) {
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();
              } else {
                fillVariableWidthCapsule(
                  ctx,
                  prevX,
                  prevY,
                  prevR,
                  x,
                  y,
                  radius
                );
              }
            }
          );
        } else {
          const effAlpha = clamp(settings.opacity * opacityFactor, 0.05, 1);
          this.drawAcrossTiles(
            pageId,
            layerId,
            {minX, minY, maxX, maxY},
            activeHistory,
            null,
            (ctx) => {
              ctx.globalAlpha = effAlpha;
              ctx.fillStyle = settings.color;
              if (isInitialTouch) {
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();
              } else {
                fillVariableWidthCapsule(
                  ctx,
                  prevX,
                  prevY,
                  prevR,
                  x,
                  y,
                  radius
                );
              }
            }
          );
        }
        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = radius;
        stroke.lastDrawnOpacityFactor = opacityFactor;
      }
      return;
    }

    if (tool === 'watercolor' && stroke.watercolorTiles) {
      const softR = radius * 1.18;
      const rgb = hexToRgb(settings.color);
      const wcScale = clamp(opacityFactor, 0.15, 1);
      this.drawAcrossTiles(
        pageId,
        layerId,
        {
          minX: x - softR - 2,
          minY: y - softR - 2,
          maxX: x + softR + 2,
          maxY: y + softR + 2,
        },
        null,
        stroke.watercolorTiles,
        (ctx) => {
          const grad = ctx.createRadialGradient(
            x,
            y,
            softR * 0.15,
            x,
            y,
            softR
          );
          grad.addColorStop(
            0,
            `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.18 * wcScale).toFixed(3)})`
          );
          grad.addColorStop(
            0.72,
            `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.26 * wcScale).toFixed(3)})`
          );
          grad.addColorStop(
            0.92,
            `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.32 * wcScale).toFixed(3)})`
          );
          grad.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x, y, softR, 0, Math.PI * 2);
          ctx.fill();
        }
      );
      stroke.lastDrawnPoint = {x, y};
      stroke.lastDrawnRadius = radius;
      stroke.lastDrawnOpacityFactor = opacityFactor;
      return;
    }

    if (tool === 'spray') {
      const sprayRadius = Math.max(4, radius * 1.45);
      const particleCount = Math.round(
        clamp(sprayRadius * 1.15 * (0.4 + curvedPressure * 0.9), 8, 70)
      );
      const pad = sprayRadius + 3;

      const particles: Array<{px: number; py: number; pr: number; pa: number}> =
        [];
      for (let i = 0; i < particleCount; i++) {
        const u1 = Math.max(0.0001, Math.random());
        const u2 = Math.random();
        const gaussR =
          Math.min(1, Math.sqrt(-2 * Math.log(u1)) * 0.38) * sprayRadius;
        const theta = u2 * Math.PI * 2;
        const px = x + Math.cos(theta) * gaussR;
        const py = y + Math.sin(theta) * gaussR;
        const pr = 0.45 + Math.random() * clamp(radius * 0.09, 0.6, 2.2);
        const pa =
          settings.opacity *
          opacityFactor *
          (0.25 + (1 - gaussR / sprayRadius) * 0.65);
        particles.push({px, py, pr, pa});
      }

      this.drawAcrossTiles(
        pageId,
        layerId,
        {minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad},
        activeHistory,
        null,
        (ctx) => {
          ctx.fillStyle = settings.color;
          for (const p of particles) {
            ctx.globalAlpha = p.pa;
            ctx.beginPath();
            ctx.arc(p.px, p.py, p.pr, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      );
      stroke.lastDrawnPoint = {x, y};
      stroke.lastDrawnRadius = radius;
      stroke.lastDrawnOpacityFactor = opacityFactor;
    }
  }

  public endStroke(): void {
    const stroke = this.activeStroke;
    if (!stroke) return;
    this.activeStroke = null;
    stroke.predictedPointsLocal = [];

    if (stroke.hasMoved) {
      const p0 = stroke.lastMidLocal;
      const p1 = stroke.lastLocal;
      let targetEnd = stroke.lastRawLocal;

      const tailDist = Math.hypot(targetEnd.x - p0.x, targetEnd.y - p0.y);
      const taperOn =
        stroke.settings.taperEnabled && stroke.settings.taperStrength > 0.01;

      if (
        taperOn &&
        stroke.lastSpeedScreenPxPerSec > 260 &&
        stroke.totalDist > stroke.settings.size * 0.75
      ) {
        const flickBoost = clamp(
          ((stroke.lastSpeedScreenPxPerSec - 260) / 1400) *
            stroke.settings.size *
            1.25 *
            stroke.settings.taperStrength,
          0,
          Math.max(4, stroke.settings.size * 1.4)
        );
        targetEnd = {
          x: targetEnd.x + stroke.lastDirection.x * flickBoost,
          y: targetEnd.y + stroke.lastDirection.y * flickBoost,
        };
      }

      const finalTailLen = Math.hypot(targetEnd.x - p0.x, targetEnd.y - p0.y);
      if (finalTailLen > Math.min(0.2, 0.28 / Math.max(1, stroke.zoom))) {
        const endTaperTarget = taperOn
          ? Math.max(0.08, 1 - 0.9 * stroke.settings.taperStrength)
          : 1;
        const endPressure = stroke.hasRealPressure
          ? stroke.lastPressure * (taperOn ? 0.45 : 0.85)
          : stroke.lastPressure;
        this.renderQuadraticStrokeSegment(
          stroke,
          p0,
          tailDist > 0.5
            ? p1
            : {x: (p0.x + targetEnd.x) * 0.5, y: (p0.y + targetEnd.y) * 0.5},
          targetEnd,
          stroke.lastPressure,
          endPressure,
          stroke.lastTiltAmount,
          stroke.lastTiltAmount,
          stroke.lastTiltAzimuth,
          stroke.lastTiltAzimuth,
          1,
          endTaperTarget
        );
      }
    }

    if (stroke.inkBufferTiles) {
      for (const [lKey, iTile] of stroke.inkBufferTiles.entries()) {
        const {tx, ty} = parseTileLocalKey(lKey);
        this.snapshotTileForHistory(
          stroke.activeHistory,
          stroke.pageId,
          stroke.layerId,
          tx,
          ty
        );
        const destTile = this.getOrCreateTile(
          stroke.pageId,
          stroke.layerId,
          tx,
          ty
        );
        const ctx = destTile.getContext('2d', {willReadFrequently: true});
        if (ctx) {
          ctx.save();
          ctx.globalAlpha = clamp(stroke.settings.opacity, 0.05, 1);
          ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(iTile, 0, 0);
          ctx.restore();
        }
      }
    }

    if (stroke.tool === 'watercolor' && stroke.watercolorTiles) {
      for (const [lKey, wTile] of stroke.watercolorTiles.entries()) {
        const {tx, ty} = parseTileLocalKey(lKey);
        this.snapshotTileForHistory(
          stroke.activeHistory,
          stroke.pageId,
          stroke.layerId,
          tx,
          ty
        );
        const destTile = this.getOrCreateTile(
          stroke.pageId,
          stroke.layerId,
          tx,
          ty
        );
        const ctx = destTile.getContext('2d', {willReadFrequently: true});
        if (ctx) {
          ctx.save();
          ctx.globalAlpha = clamp(stroke.settings.opacity, 0.08, 0.92);
          ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(wTile, 0, 0);
          ctx.restore();
        }
      }
    }

    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(stroke.activeHistory);
  }

  public abortStroke(): void {
    const stroke = this.activeStroke;
    if (!stroke) return;
    this.rollbackHistoryEntry(stroke.activeHistory);
    this.activeStroke = null;
    this.invalidateCompositeCache();
  }

  public fillPolygon(
    pageId: string,
    slotOffsetX: number,
    layerId: LayerId,
    worldPoints: Point2D[],
    color: string,
    opacity: number
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    if (worldPoints.length < 3) return;
    const localPoints = worldPoints.map((p) => shiftPoint(p, -slotOffsetX));
    const bounds = getBoundsOfPoints(localPoints);
    const pad = 2;
    const entry: HistoryEntry = {pageId, tiles: new Map()};

    this.drawAcrossTiles(
      pageId,
      layerId,
      {
        minX: bounds.minX - pad,
        minY: bounds.minY - pad,
        maxX: bounds.maxX + pad,
        maxY: bounds.maxY + pad,
      },
      entry,
      null,
      (ctx) => {
        ctx.globalAlpha = clamp(opacity, 0.05, 1);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(localPoints[0].x, localPoints[0].y);
        for (let i = 1; i < localPoints.length; i++) {
          ctx.lineTo(localPoints[i].x, localPoints[i].y);
        }
        ctx.closePath();
        ctx.fill();
      }
    );

    this.finalizeHistoryEntry(entry);
  }

  public fillEntirePage(
    pageId: string,
    layerId: LayerId,
    color: string,
    opacity: number
  ): void {
    this.fillPolygon(
      pageId,
      0,
      layerId,
      [
        {x: 0, y: 0},
        {x: PAGE_WIDTH, y: 0},
        {x: PAGE_WIDTH, y: PAGE_HEIGHT},
        {x: 0, y: PAGE_HEIGHT},
      ],
      color,
      opacity
    );
  }

  public fillSelection(
    pageId: string,
    slotOffsetX: number,
    layerId: LayerId,
    worldRegion: SelectionRegion,
    color: string,
    opacity: number
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    const localRegion = shiftRegion(worldRegion, -slotOffsetX);
    if (localRegion.worldPoints.length < 3) return;
    const pad = 2;
    const entry: HistoryEntry = {pageId, tiles: new Map()};

    this.drawAcrossTiles(
      pageId,
      layerId,
      {
        minX: localRegion.bounds.minX - pad,
        minY: localRegion.bounds.minY - pad,
        maxX: localRegion.bounds.maxX + pad,
        maxY: localRegion.bounds.maxY + pad,
      },
      entry,
      null,
      (ctx) => {
        ctx.globalAlpha = clamp(opacity, 0.05, 1);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(localRegion.worldPoints[0].x, localRegion.worldPoints[0].y);
        for (let i = 1; i < localRegion.worldPoints.length; i++) {
          ctx.lineTo(
            localRegion.worldPoints[i].x,
            localRegion.worldPoints[i].y
          );
        }
        ctx.closePath();
        ctx.fill();
      },
      true
    );

    this.finalizeHistoryEntry(entry);
  }

  public clearSelection(
    pageId: string,
    slotOffsetX: number,
    targetLayers: LayerId | readonly LayerId[],
    worldRegion: SelectionRegion
  ): number {
    if (this.activeStroke) {
      this.endStroke();
    }
    const localRegion = shiftRegion(worldRegion, -slotOffsetX);
    if (localRegion.worldPoints.length < 3) return 0;
    const layerIds = Array.from(
      new Set(Array.isArray(targetLayers) ? targetLayers : [targetLayers])
    );
    if (layerIds.length === 0) return 0;

    const pad = 2;
    const clearBounds: WorldBounds = {
      minX: localRegion.bounds.minX - pad,
      minY: localRegion.bounds.minY - pad,
      maxX: localRegion.bounds.maxX + pad,
      maxY: localRegion.bounds.maxY + pad,
    };
    const tileRange = getTileRangeForBounds(clearBounds);
    const entry: HistoryEntry = {pageId, tiles: new Map()};
    let touchedLayers = 0;

    for (const layerId of layerIds) {
      const layerMap = this.pageTiles.get(pageId)?.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;

      let hasIntersectingTile = false;
      for (
        let ty = Math.max(0, tileRange.minTy);
        ty <= Math.min(PAGE_TILE_ROWS - 1, tileRange.maxTy) &&
        !hasIntersectingTile;
        ty++
      ) {
        for (
          let tx = Math.max(0, tileRange.minTx);
          tx <= Math.min(PAGE_TILE_COLS - 1, tileRange.maxTx);
          tx++
        ) {
          if (layerMap.has(tileLocalKey(tx, ty))) {
            hasIntersectingTile = true;
            break;
          }
        }
      }
      if (!hasIntersectingTile) continue;

      touchedLayers++;
      this.drawAcrossTiles(
        pageId,
        layerId,
        clearBounds,
        entry,
        null,
        (ctx) => {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = '#000000';
          ctx.beginPath();
          ctx.moveTo(
            localRegion.worldPoints[0].x,
            localRegion.worldPoints[0].y
          );
          for (let i = 1; i < localRegion.worldPoints.length; i++) {
            ctx.lineTo(
              localRegion.worldPoints[i].x,
              localRegion.worldPoints[i].y
            );
          }
          ctx.closePath();
          ctx.fill();
        },
        true
      );
    }

    this.finalizeHistoryEntry(entry);
    return touchedLayers;
  }

  public beginSelectionTransform(
    pageId: string,
    slotOffsetX: number,
    targetLayers: LayerId | readonly LayerId[],
    worldRegion: SelectionRegion,
    mode: 'move' | 'duplicate',
    initialOffset?: Point2D
  ): {
    layerIds: LayerId[];
    sourceBounds: WorldBounds;
    originCenter: Point2D;
    transform: SelectionTransform;
    hasAnyPixels: boolean;
  } | null {
    if (this.activeStroke) {
      this.endStroke();
    }
    const localRegion = shiftRegion(worldRegion, -slotOffsetX);
    if (localRegion.worldPoints.length < 3) return null;
    const layerIds = Array.from(
      new Set(Array.isArray(targetLayers) ? targetLayers : [targetLayers])
    );
    if (layerIds.length === 0) return null;

    if (this.floatingTransform) {
      this.commitSelectionTransform();
    }

    const sourceBoundsLocal: WorldBounds = {
      minX: Math.floor(localRegion.bounds.minX),
      minY: Math.floor(localRegion.bounds.minY),
      maxX: Math.ceil(localRegion.bounds.maxX),
      maxY: Math.ceil(localRegion.bounds.maxY),
    };
    const worldW = Math.max(1, sourceBoundsLocal.maxX - sourceBoundsLocal.minX);
    const worldH = Math.max(1, sourceBoundsLocal.maxY - sourceBoundsLocal.minY);

    const maxDim = 2400;
    const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
    const bufW = Math.max(1, Math.round(worldW * scale));
    const bufH = Math.max(1, Math.round(worldH * scale));

    const tileRange = getTileRangeForBounds(sourceBoundsLocal);
    const entries = new Map<LayerId, FloatingTransformLayerEntry>();
    const historyEntry: HistoryEntry = {pageId, tiles: new Map()};
    const pad = 2;
    let hasAnyPixels = false;

    for (const layerId of layerIds) {
      const layerMap = this.pageTiles.get(pageId)?.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;

      let hasIntersectingTile = false;
      for (
        let ty = Math.max(0, tileRange.minTy);
        ty <= Math.min(PAGE_TILE_ROWS - 1, tileRange.maxTy) &&
        !hasIntersectingTile;
        ty++
      ) {
        for (
          let tx = Math.max(0, tileRange.minTx);
          tx <= Math.min(PAGE_TILE_COLS - 1, tileRange.maxTx);
          tx++
        ) {
          if (layerMap.has(tileLocalKey(tx, ty))) {
            hasIntersectingTile = true;
            break;
          }
        }
      }
      if (!hasIntersectingTile) continue;

      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = bufW;
      sourceCanvas.height = bufH;
      const sCtx = sourceCanvas.getContext('2d', {willReadFrequently: true});
      if (!sCtx) continue;

      sCtx.save();
      sCtx.scale(scale, scale);
      sCtx.translate(-sourceBoundsLocal.minX, -sourceBoundsLocal.minY);
      this.applyPolygonClip(sCtx, localRegion.worldPoints);
      this.drawTileMapSeamless(sCtx, layerMap, tileRange, {
        maxStitchDim: 3072,
        desiredScreenScale: scale,
      });
      sCtx.restore();

      const hasPixels = canvasHasVisiblePixels(sourceCanvas);
      if (!hasPixels) continue;

      hasAnyPixels = true;
      entries.set(layerId, {layerId, sourceCanvas, hasPixels: true});

      if (mode === 'move') {
        this.drawAcrossTiles(
          pageId,
          layerId,
          {
            minX: sourceBoundsLocal.minX - pad,
            minY: sourceBoundsLocal.minY - pad,
            maxX: sourceBoundsLocal.maxX + pad,
            maxY: sourceBoundsLocal.maxY + pad,
          },
          historyEntry,
          null,
          (ctx) => {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = '#000000';
            ctx.beginPath();
            ctx.moveTo(
              localRegion.worldPoints[0].x,
              localRegion.worldPoints[0].y
            );
            for (let i = 1; i < localRegion.worldPoints.length; i++) {
              ctx.lineTo(
                localRegion.worldPoints[i].x,
                localRegion.worldPoints[i].y
              );
            }
            ctx.closePath();
            ctx.fill();
          },
          true
        );
      }
    }

    const originCenterLocal = getBoundsCenter(sourceBoundsLocal);
    const transformLocal = createIdentityTransform(sourceBoundsLocal);
    if (initialOffset) {
      transformLocal.centerX += initialOffset.x;
      transformLocal.centerY += initialOffset.y;
    }

    this.floatingTransform = {
      pageId,
      slotOffsetX,
      layerIds,
      entries,
      mode,
      sourceBoundsLocal,
      originCenterLocal,
      baseRegionLocal: localRegion,
      previousSelectionMask: this.selectionMask,
      transformLocal,
      historyEntry,
    };
    this.invalidateCompositeCache();

    return {
      layerIds,
      sourceBounds: shiftBounds(sourceBoundsLocal, slotOffsetX),
      originCenter: shiftPoint(originCenterLocal, slotOffsetX),
      transform: shiftTransform(transformLocal, slotOffsetX),
      hasAnyPixels,
    };
  }

  public extractSelectionClipboard(
    pageId: string,
    slotOffsetX: number,
    targetLayers: readonly LayerId[],
    layers: readonly LayerConfig[],
    worldRegion: SelectionRegion,
    notebookId: string,
    mode: 'copy' | 'cut'
  ): ClipboardSelectionData | null {
    const localRegion = shiftRegion(worldRegion, -slotOffsetX);
    if (localRegion.worldPoints.length < 3 || targetLayers.length === 0) {
      return null;
    }

    const targetSet = new Set(targetLayers);
    const orderedLayers = layers.filter((layer) => targetSet.has(layer.id));
    if (orderedLayers.length === 0) return null;

    const sourceBounds: WorldBounds = {
      minX: Math.floor(localRegion.bounds.minX),
      minY: Math.floor(localRegion.bounds.minY),
      maxX: Math.ceil(localRegion.bounds.maxX),
      maxY: Math.ceil(localRegion.bounds.maxY),
    };
    const worldW = Math.max(1, sourceBounds.maxX - sourceBounds.minX);
    const worldH = Math.max(1, sourceBounds.maxY - sourceBounds.minY);

    const maxDim = 2400;
    const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
    const bufW = Math.max(1, Math.round(worldW * scale));
    const bufH = Math.max(1, Math.round(worldH * scale));

    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = bufW;
    sourceCanvas.height = bufH;
    const sCtx = sourceCanvas.getContext('2d', {willReadFrequently: true});
    if (!sCtx) return null;

    const tileRange = getTileRangeForBounds(sourceBounds);
    const layersWithTiles: LayerId[] = [];

    sCtx.save();
    sCtx.scale(scale, scale);
    sCtx.translate(-sourceBounds.minX, -sourceBounds.minY);
    this.applyPolygonClip(sCtx, localRegion.worldPoints);

    for (const layer of orderedLayers) {
      if (layer.opacity <= 0) continue;
      const layerMap = this.pageTiles.get(pageId)?.get(layer.id);
      if (!layerMap || layerMap.size === 0) continue;

      let hasIntersectingTile = false;
      for (
        let ty = Math.max(0, tileRange.minTy);
        ty <= Math.min(PAGE_TILE_ROWS - 1, tileRange.maxTy) &&
        !hasIntersectingTile;
        ty++
      ) {
        for (
          let tx = Math.max(0, tileRange.minTx);
          tx <= Math.min(PAGE_TILE_COLS - 1, tileRange.maxTx);
          tx++
        ) {
          if (layerMap.has(tileLocalKey(tx, ty))) {
            hasIntersectingTile = true;
            break;
          }
        }
      }
      if (!hasIntersectingTile) continue;

      layersWithTiles.push(layer.id);
      sCtx.save();
      sCtx.globalAlpha = clamp(layer.opacity, 0, 1);
      this.drawTileMapSeamless(sCtx, layerMap, tileRange, {
        maxStitchDim: 3072,
        desiredScreenScale: scale,
      });
      sCtx.restore();
    }
    sCtx.restore();

    if (layersWithTiles.length === 0 || !canvasHasVisiblePixels(sourceCanvas)) {
      return null;
    }

    if (mode === 'cut') {
      const pad = 2;
      const clearBounds: WorldBounds = {
        minX: sourceBounds.minX - pad,
        minY: sourceBounds.minY - pad,
        maxX: sourceBounds.maxX + pad,
        maxY: sourceBounds.maxY + pad,
      };
      const entry: HistoryEntry = {pageId, tiles: new Map()};
      for (const layerId of layersWithTiles) {
        this.drawAcrossTiles(
          pageId,
          layerId,
          clearBounds,
          entry,
          null,
          (ctx) => {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = '#000000';
            ctx.beginPath();
            ctx.moveTo(
              localRegion.worldPoints[0].x,
              localRegion.worldPoints[0].y
            );
            for (let i = 1; i < localRegion.worldPoints.length; i++) {
              ctx.lineTo(
                localRegion.worldPoints[i].x,
                localRegion.worldPoints[i].y
              );
            }
            ctx.closePath();
            ctx.fill();
          },
          true
        );
      }
      this.finalizeHistoryEntry(entry);
    }

    const originCenter = getBoundsCenter(sourceBounds);
    return {
      sourceCanvas,
      sourceBounds,
      originCenter,
      baseRegion: {
        shape: localRegion.shape,
        worldPoints: localRegion.worldPoints.map((pt) => ({x: pt.x, y: pt.y})),
        bounds: {...localRegion.bounds},
      },
      sourceNotebookId: notebookId,
      sourcePageId: pageId,
      sourceLayerCount: orderedLayers.length,
      wasCut: mode === 'cut',
      previewDataUrl: createClipboardPreviewDataUrl(sourceCanvas),
      copiedAt: Date.now(),
    };
  }

  public beginPasteTransform(
    pageId: string,
    slotOffsetX: number,
    targetLayerId: LayerId,
    clipboard: ClipboardSelectionData,
    pasteCenterWorld: Point2D
  ): {
    layerIds: LayerId[];
    sourceBounds: WorldBounds;
    originCenter: Point2D;
    baseRegion: SelectionRegion;
    transform: SelectionTransform;
    hasAnyPixels: boolean;
  } | null {
    if (this.floatingTransform) {
      this.commitSelectionTransform();
    }

    const pasteCenterLocal = shiftPoint(pasteCenterWorld, -slotOffsetX);
    const previousSelectionMask = this.selectionMask;
    const sourceBoundsLocal: WorldBounds = {...clipboard.sourceBounds};
    const originCenterLocal: Point2D = {...clipboard.originCenter};
    const transformLocal = createIdentityTransform(sourceBoundsLocal);
    transformLocal.centerX = clamp(pasteCenterLocal.x, 80, PAGE_WIDTH - 80);
    transformLocal.centerY = clamp(pasteCenterLocal.y, 80, PAGE_HEIGHT - 80);

    const entries = new Map<LayerId, FloatingTransformLayerEntry>();
    entries.set(targetLayerId, {
      layerId: targetLayerId,
      sourceCanvas: clipboard.sourceCanvas,
      hasPixels: true,
    });

    this.floatingTransform = {
      pageId,
      slotOffsetX,
      layerIds: [targetLayerId],
      entries,
      mode: 'paste',
      sourceBoundsLocal,
      originCenterLocal,
      baseRegionLocal: clipboard.baseRegion,
      previousSelectionMask,
      transformLocal,
      historyEntry: {pageId, tiles: new Map()},
    };
    this.invalidateCompositeCache();

    return {
      layerIds: [targetLayerId],
      sourceBounds: shiftBounds(sourceBoundsLocal, slotOffsetX),
      originCenter: shiftPoint(originCenterLocal, slotOffsetX),
      baseRegion: shiftRegion(clipboard.baseRegion, slotOffsetX),
      transform: shiftTransform(transformLocal, slotOffsetX),
      hasAnyPixels: true,
    };
  }

  public beginImageInsertTransform(
    pageId: string,
    slotOffsetX: number,
    targetLayerId: LayerId,
    sourceCanvas: HTMLCanvasElement,
    worldWidth: number,
    worldHeight: number,
    centerWorld: Point2D,
    initialRotation = 0
  ): {
    layerIds: LayerId[];
    sourceBounds: WorldBounds;
    originCenter: Point2D;
    baseRegion: SelectionRegion;
    transform: SelectionTransform;
  } | null {
    if (this.floatingTransform) {
      this.commitSelectionTransform();
    }

    const centerLocal = shiftPoint(centerWorld, -slotOffsetX);
    const previousSelectionMask = this.selectionMask;
    const halfW = Math.max(4, worldWidth * 0.5);
    const halfH = Math.max(4, worldHeight * 0.5);

    const sourceBoundsLocal: WorldBounds = {
      minX: centerLocal.x - halfW,
      minY: centerLocal.y - halfH,
      maxX: centerLocal.x + halfW,
      maxY: centerLocal.y + halfH,
    };
    const originCenterLocal: Point2D = {
      x: centerLocal.x,
      y: centerLocal.y,
    };
    const baseRegionLocal: SelectionRegion = {
      shape: 'rect',
      worldPoints: [
        {x: sourceBoundsLocal.minX, y: sourceBoundsLocal.minY},
        {x: sourceBoundsLocal.maxX, y: sourceBoundsLocal.minY},
        {x: sourceBoundsLocal.maxX, y: sourceBoundsLocal.maxY},
        {x: sourceBoundsLocal.minX, y: sourceBoundsLocal.maxY},
      ],
      bounds: {...sourceBoundsLocal},
    };

    const transformLocal = createIdentityTransform(sourceBoundsLocal);
    transformLocal.centerX = centerLocal.x;
    transformLocal.centerY = centerLocal.y;
    transformLocal.rotation = initialRotation;

    const entries = new Map<LayerId, FloatingTransformLayerEntry>();
    entries.set(targetLayerId, {
      layerId: targetLayerId,
      sourceCanvas,
      hasPixels: true,
    });

    this.floatingTransform = {
      pageId,
      slotOffsetX,
      layerIds: [targetLayerId],
      entries,
      mode: 'image',
      sourceBoundsLocal,
      originCenterLocal,
      baseRegionLocal,
      previousSelectionMask,
      transformLocal,
      historyEntry: {pageId, tiles: new Map()},
    };
    this.invalidateCompositeCache();

    return {
      layerIds: [targetLayerId],
      sourceBounds: shiftBounds(sourceBoundsLocal, slotOffsetX),
      originCenter: shiftPoint(originCenterLocal, slotOffsetX),
      baseRegion: shiftRegion(baseRegionLocal, slotOffsetX),
      transform: shiftTransform(transformLocal, slotOffsetX),
    };
  }

  public updateSelectionTransform(nextWorldTransform: SelectionTransform): void {
    if (!this.floatingTransform) return;
    this.floatingTransform.transformLocal = shiftTransform(
      nextWorldTransform,
      -this.floatingTransform.slotOffsetX
    );
  }

  public commitSelectionTransform(): SelectionRegion | null {
    const ft = this.floatingTransform;
    if (!ft) return null;
    this.floatingTransform = null;

    const nextLocalRegion = transformSelectionRegion(
      ft.baseRegionLocal,
      ft.originCenterLocal,
      ft.transformLocal
    );
    const pad = 4;
    const commitBounds: WorldBounds = {
      minX: nextLocalRegion.bounds.minX - pad,
      minY: nextLocalRegion.bounds.minY - pad,
      maxX: nextLocalRegion.bounds.maxX + pad,
      maxY: nextLocalRegion.bounds.maxY + pad,
    };
    const w = ft.sourceBoundsLocal.maxX - ft.sourceBoundsLocal.minX;
    const h = ft.sourceBoundsLocal.maxY - ft.sourceBoundsLocal.minY;

    for (const entry of ft.entries.values()) {
      if (!entry.hasPixels) continue;
      this.drawAcrossTiles(
        ft.pageId,
        entry.layerId,
        commitBounds,
        ft.historyEntry,
        null,
        (ctx) => {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.translate(ft.transformLocal.centerX, ft.transformLocal.centerY);
          ctx.rotate(ft.transformLocal.rotation);
          ctx.scale(
            ft.transformLocal.scaleX * (ft.transformLocal.flipX ? -1 : 1),
            ft.transformLocal.scaleY * (ft.transformLocal.flipY ? -1 : 1)
          );
          ctx.drawImage(entry.sourceCanvas, -w * 0.5, -h * 0.5, w, h);
        },
        true
      );
    }

    this.finalizeHistoryEntry(ft.historyEntry);

    if (ft.mode === 'image') {
      this.selectionMask = null;
      return null;
    }
    const nextWorldRegion = shiftRegion(nextLocalRegion, ft.slotOffsetX);
    this.selectionMask = {
      pageId: ft.pageId,
      slotOffsetX: ft.slotOffsetX,
      localRegion: nextLocalRegion,
      worldRegion: nextWorldRegion,
    };
    return nextWorldRegion;
  }

  public cancelSelectionTransform(): SelectionRegion | null {
    const ft = this.floatingTransform;
    if (!ft) return null;
    this.floatingTransform = null;
    this.rollbackHistoryEntry(ft.historyEntry);
    this.selectionMask = ft.previousSelectionMask;
    return ft.previousSelectionMask?.worldRegion ?? null;
  }

  public flipSelectionInstant(
    pageId: string,
    slotOffsetX: number,
    targetLayers: LayerId | readonly LayerId[],
    worldRegion: SelectionRegion,
    axis: 'horizontal' | 'vertical'
  ): SelectionRegion | null {
    const started = this.beginSelectionTransform(
      pageId,
      slotOffsetX,
      targetLayers,
      worldRegion,
      'move'
    );
    if (!started) return null;
    this.updateSelectionTransform({
      ...started.transform,
      flipX: axis === 'horizontal',
      flipY: axis === 'vertical',
    });
    return this.commitSelectionTransform();
  }

  /**
   * Page-bounded scanline flood fill strictly within [0, 0, PAGE_WIDTH, PAGE_HEIGHT].
   */
  public floodFill(
    pageId: string,
    slotOffsetX: number,
    layerId: LayerId,
    startWorld: Point2D,
    color: string,
    opacity: number,
    tolerance: number
  ): boolean {
    if (this.activeStroke) {
      this.endStroke();
    }
    const startLocal = shiftPoint(startWorld, -slotOffsetX);
    if (
      startLocal.x < 0 ||
      startLocal.x >= PAGE_WIDTH ||
      startLocal.y < 0 ||
      startLocal.y >= PAGE_HEIGHT
    ) {
      return false;
    }

    const scale = 0.5; // 768 x 1024 grid for crisp, instant page-bounded fill
    const gridW = Math.round(PAGE_WIDTH * scale);
    const gridH = Math.round(PAGE_HEIGHT * scale);

    const workCanvas = document.createElement('canvas');
    workCanvas.width = gridW;
    workCanvas.height = gridH;
    const wCtx = workCanvas.getContext('2d', {willReadFrequently: true});
    if (!wCtx) return false;

    const layerMap = this.pageTiles.get(pageId)?.get(layerId);
    wCtx.save();
    wCtx.scale(scale, scale);
    this.drawTileMapSeamless(wCtx, layerMap, FULL_PAGE_TILE_RANGE, {
      maxStitchDim: 2048,
      desiredScreenScale: scale,
    });
    wCtx.restore();

    const sx = clamp(Math.floor(startLocal.x * scale), 0, gridW - 1);
    const sy = clamp(Math.floor(startLocal.y * scale), 0, gridH - 1);

    const srcData = wCtx.getImageData(0, 0, gridW, gridH).data;
    const startIdx = (sy * gridW + sx) * 4;
    const sr = srcData[startIdx];
    const sg = srcData[startIdx + 1];
    const sb = srcData[startIdx + 2];
    const sa = srcData[startIdx + 3];

    const fillRgb = hexToRgb(color);
    const fillA = Math.round(clamp(opacity, 0.05, 1) * 255);

    if (
      Math.abs(sr - fillRgb.r) <= 2 &&
      Math.abs(sg - fillRgb.g) <= 2 &&
      Math.abs(sb - fillRgb.b) <= 2 &&
      Math.abs(sa - fillA) <= 2
    ) {
      return false;
    }

    const tol = clamp(tolerance, 0, 120) * 2.55;
    const visited = new Uint8Array(gridW * gridH);
    const filled = new Uint8Array(gridW * gridH);

    const matchesTarget = (pixelOffset: number): boolean => {
      const idx = pixelOffset * 4;
      const a = srcData[idx + 3];
      if (sa < 12) {
        return a <= Math.max(24, tol * 0.7);
      }
      if (a < 12) return false;
      const dr = Math.abs(srcData[idx] - sr);
      const dg = Math.abs(srcData[idx + 1] - sg);
      const db = Math.abs(srcData[idx + 2] - sb);
      const da = Math.abs(a - sa);
      return dr <= tol && dg <= tol && db <= tol && da <= tol + 24;
    };

    const stack: number[] = [sx, sy];
    let filledCount = 0;

    while (stack.length > 0) {
      const cy = stack.pop()!;
      let cx = stack.pop()!;
      const rowOffset = cy * gridW;

      while (
        cx >= 0 &&
        !visited[rowOffset + cx] &&
        matchesTarget(rowOffset + cx)
      ) {
        cx--;
      }
      cx++;

      let spanAbove = false;
      let spanBelow = false;

      while (
        cx < gridW &&
        !visited[rowOffset + cx] &&
        matchesTarget(rowOffset + cx)
      ) {
        const idx = rowOffset + cx;
        visited[idx] = 1;
        filled[idx] = 1;
        filledCount++;

        if (cy > 0) {
          const upIdx = idx - gridW;
          const upMatch = !visited[upIdx] && matchesTarget(upIdx);
          if (!spanAbove && upMatch) {
            stack.push(cx, cy - 1);
            spanAbove = true;
          } else if (spanAbove && !upMatch) {
            spanAbove = false;
          }
        }
        if (cy < gridH - 1) {
          const downIdx = idx + gridW;
          const downMatch = !visited[downIdx] && matchesTarget(downIdx);
          if (!spanBelow && downMatch) {
            stack.push(cx, cy + 1);
            spanBelow = true;
          } else if (spanBelow && !downMatch) {
            spanBelow = false;
          }
        }
        cx++;
      }
    }

    if (filledCount === 0) return false;

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = gridW;
    maskCanvas.height = gridH;
    const mCtx = maskCanvas.getContext('2d')!;
    const outImg = mCtx.createImageData(gridW, gridH);
    const out = outImg.data;

    for (let y = 0; y < gridH; y++) {
      const row = y * gridW;
      for (let x = 0; x < gridW; x++) {
        const i = row + x;
        let on = filled[i] === 1;
        if (!on) {
          if (
            (x > 0 && filled[i - 1]) ||
            (x < gridW - 1 && filled[i + 1]) ||
            (y > 0 && filled[i - gridW]) ||
            (y < gridH - 1 && filled[i + gridW])
          ) {
            on = true;
          }
        }
        if (on) {
          const p = i * 4;
          out[p] = fillRgb.r;
          out[p + 1] = fillRgb.g;
          out[p + 2] = fillRgb.b;
          out[p + 3] = fillA;
        }
      }
    }
    mCtx.putImageData(outImg, 0, 0);

    const entry: HistoryEntry = {pageId, tiles: new Map()};
    this.drawAcrossTiles(
      pageId,
      layerId,
      FULL_PAGE_BOUNDS,
      entry,
      null,
      (ctx) => {
        ctx.drawImage(maskCanvas, 0, 0, PAGE_WIDTH, PAGE_HEIGHT);
      }
    );
    this.finalizeHistoryEntry(entry);
    return true;
  }

  private drawPageGrid(
    ctx: CanvasRenderingContext2D,
    screenScale: number,
    grid?: BoardGridSettings
  ): void {
    if (!grid || !grid.visible || grid.opacity <= 0) return;

    const safeScale = Math.max(0.05, screenScale);
    const baseSpacing = clamp(Math.round(grid.spacing || 48), 16, 160);
    const minScreenGap = grid.type === 'dot' ? 9 : 7;

    let step = baseSpacing;
    while (step * safeScale < minScreenGap && step < baseSpacing * 16) {
      step *= 2;
    }

    ctx.save();
    ctx.globalAlpha = clamp(grid.opacity, 0.05, 1);

    if (grid.type === 'ruled') {
      const marginX = 72;
      const topMargin = Math.max(step * 2, 112);
      ctx.strokeStyle = grid.color;
      ctx.lineWidth = Math.max(1, 1.15 / safeScale);
      ctx.beginPath();
      for (let y = topMargin; y <= PAGE_HEIGHT - step; y += step) {
        ctx.moveTo(marginX, y);
        ctx.lineTo(PAGE_WIDTH - marginX, y);
      }
      ctx.stroke();
    } else if (grid.type === 'grid') {
      ctx.strokeStyle = grid.color;
      ctx.lineWidth = Math.max(0.85, 1 / safeScale);
      ctx.beginPath();
      for (let x = step; x < PAGE_WIDTH; x += step) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, PAGE_HEIGHT);
      }
      for (let y = step; y < PAGE_HEIGHT; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(PAGE_WIDTH, y);
      }
      ctx.stroke();
    } else if (grid.type === 'dot') {
      ctx.fillStyle = grid.color;
      const dotRadius =
        clamp(1.35 * Math.sqrt(Math.max(0.25, safeScale)), 1.0, 2.3) /
        safeScale;
      ctx.beginPath();
      for (let y = step; y < PAGE_HEIGHT; y += step) {
        for (let x = step; x < PAGE_WIDTH; x += step) {
          ctx.moveTo(x + dotRadius, y);
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }

    ctx.restore();
  }

  private getViewportContext(
    canvas: HTMLCanvasElement,
    desynchronized: boolean
  ): CanvasRenderingContext2D | null {
    const cached = this.viewportCtxCache.get(canvas);
    if (cached) return cached;

    let ctx: CanvasRenderingContext2D | null = null;
    if (desynchronized) {
      try {
        ctx = canvas.getContext('2d', {
          alpha: false,
          desynchronized: true,
        });
      } catch {
        ctx = null;
      }
    }
    if (!ctx) {
      try {
        ctx = canvas.getContext('2d', {alpha: false});
      } catch {
        ctx = canvas.getContext('2d');
      }
    }
    if (ctx) {
      this.viewportCtxCache.set(canvas, ctx);
    }
    return ctx;
  }

  private renderSingleLayerLive(
    ctx: CanvasRenderingContext2D,
    pageId: string,
    layer: LayerConfig,
    camera: CameraState,
    screenScale: number
  ): void {
    const tileMap = this.pageTiles.get(pageId)?.get(layer.id);

    ctx.save();
    ctx.globalAlpha = layer.opacity;
    this.drawTileMapSeamless(ctx, tileMap, FULL_PAGE_TILE_RANGE, {
      maxStitchDim: 2048,
      desiredScreenScale: screenScale,
    });

    if (
      this.activeStroke &&
      this.activeStroke.pageId === pageId &&
      this.activeStroke.layerId === layer.id &&
      this.activeStroke.inkBufferTiles
    ) {
      ctx.globalAlpha =
        layer.opacity * clamp(this.activeStroke.settings.opacity, 0.05, 1);
      this.drawTileMapSeamless(
        ctx,
        this.activeStroke.inkBufferTiles,
        FULL_PAGE_TILE_RANGE,
        {
          maxStitchDim: 2048,
          desiredScreenScale: screenScale,
        }
      );
    }

    if (
      this.activeStroke &&
      this.activeStroke.pageId === pageId &&
      this.activeStroke.layerId === layer.id &&
      this.activeStroke.watercolorTiles
    ) {
      ctx.globalAlpha =
        layer.opacity * clamp(this.activeStroke.settings.opacity, 0.08, 0.92);
      this.drawTileMapSeamless(
        ctx,
        this.activeStroke.watercolorTiles,
        FULL_PAGE_TILE_RANGE,
        {
          maxStitchDim: 2048,
          desiredScreenScale: screenScale,
        }
      );
    }

    if (
      this.activeStroke &&
      this.activeStroke.pageId === pageId &&
      this.activeStroke.layerId === layer.id &&
      this.activeStroke.hasMoved &&
      this.activeStroke.tool === 'pen' &&
      this.activeStroke.globalPressure.lowLatencyPreview
    ) {
      const s = this.activeStroke;
      const previewChain: Point2D[] = [s.lastDrawnPoint];
      const pushIfDistinct = (pt: Point2D) => {
        const prev = previewChain[previewChain.length - 1];
        if (
          Math.hypot(pt.x - prev.x, pt.y - prev.y) >
          0.35 / Math.max(1, camera.zoom)
        ) {
          previewChain.push(pt);
        }
      };
      pushIfDistinct(s.lastLocal);
      pushIfDistinct(s.lastRawLocal);
      for (let pi = 0; pi < Math.min(2, s.predictedPointsLocal.length); pi++) {
        pushIfDistinct(s.predictedPointsLocal[pi]);
      }

      if (previewChain.length >= 2) {
        ctx.save();
        const previewOpacity =
          s.settings.penVariant === 'pencil'
            ? clamp(
                layer.opacity * s.lastDrawnPencilPreviewAlpha * 0.65,
                0.03,
                0.38
              )
            : clamp(
                layer.opacity * s.settings.opacity * s.lastDrawnOpacityFactor,
                0.06,
                1
              );
        ctx.globalAlpha = previewOpacity;
        ctx.fillStyle = s.settings.color;
        const rBase = Math.max(0.35, s.lastDrawnRadius);
        for (let ci = 0; ci < previewChain.length - 1; ci++) {
          const a = previewChain[ci];
          const b = previewChain[ci + 1];
          const rA = ci === 0 ? rBase : rBase * 0.92;
          const rB =
            ci === previewChain.length - 2 ? rBase * 0.82 : rBase * 0.92;
          fillVariableWidthCapsule(ctx, a.x, a.y, rA, b.x, b.y, rB);
        }
        ctx.restore();
      }
    }

    const floatingEntry =
      this.floatingTransform?.pageId === pageId
        ? this.floatingTransform.entries.get(layer.id)
        : undefined;
    if (this.floatingTransform && floatingEntry && floatingEntry.hasPixels) {
      const ft = this.floatingTransform;
      const w = ft.sourceBoundsLocal.maxX - ft.sourceBoundsLocal.minX;
      const h = ft.sourceBoundsLocal.maxY - ft.sourceBoundsLocal.minY;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.translate(ft.transformLocal.centerX, ft.transformLocal.centerY);
      ctx.rotate(ft.transformLocal.rotation);
      ctx.scale(
        ft.transformLocal.scaleX * (ft.transformLocal.flipX ? -1 : 1),
        ft.transformLocal.scaleY * (ft.transformLocal.flipY ? -1 : 1)
      );
      ctx.drawImage(floatingEntry.sourceCanvas, -w * 0.5, -h * 0.5, w, h);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawDeskAndSpreadBackdrop(
    ctx: CanvasRenderingContext2D,
    vw: number,
    vh: number,
    dpr: number,
    camera: CameraState,
    slots: PageSlot[]
  ): void {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = DESK_MAT_BG;
    ctx.fillRect(0, 0, vw, vh);

    ctx.translate(vw / 2, vh / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.rotate(camera.rotation);
    ctx.translate(-camera.x, -camera.y);

    if (slots.length === 0) return;

    // Subtle soft ambient shadow behind the paper sheet(s)
    const minX = Math.min(...slots.map((s) => s.offsetX));
    const maxX = Math.max(...slots.map((s) => s.offsetX + PAGE_WIDTH));
    const sheetW = maxX - minX;

    ctx.save();
    ctx.shadowColor = 'rgba(24, 24, 27, 0.11)';
    ctx.shadowBlur = Math.max(10, 26 * camera.zoom);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(3, 8 * camera.zoom);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(minX, 0, sheetW, PAGE_HEIGHT);
    ctx.restore();
  }

  private drawSpreadOverlays(
    ctx: CanvasRenderingContext2D,
    camera: CameraState,
    slots: PageSlot[],
    focusedPageId: string
  ): void {
    const invZoom = 1 / Math.max(0.1, camera.zoom);

    // Subtle center gutter shadow in 2-page spread mode
    if (slots.length === 2) {
      const gutterX = PAGE_WIDTH;
      const halfGutter = 52;
      const leftGrad = ctx.createLinearGradient(
        gutterX - halfGutter,
        0,
        gutterX,
        0
      );
      leftGrad.addColorStop(0, 'rgba(24, 24, 27, 0)');
      leftGrad.addColorStop(0.7, 'rgba(24, 24, 27, 0.035)');
      leftGrad.addColorStop(1, 'rgba(24, 24, 27, 0.11)');
      ctx.fillStyle = leftGrad;
      ctx.fillRect(gutterX - halfGutter, 0, halfGutter, PAGE_HEIGHT);

      const rightGrad = ctx.createLinearGradient(
        gutterX,
        0,
        gutterX + halfGutter,
        0
      );
      rightGrad.addColorStop(0, 'rgba(24, 24, 27, 0.09)');
      rightGrad.addColorStop(0.3, 'rgba(24, 24, 27, 0.025)');
      rightGrad.addColorStop(1, 'rgba(24, 24, 27, 0)');
      ctx.fillStyle = rightGrad;
      ctx.fillRect(gutterX, 0, halfGutter, PAGE_HEIGHT);

      ctx.strokeStyle = 'rgba(24, 24, 27, 0.12)';
      ctx.lineWidth = Math.max(1, invZoom);
      ctx.beginPath();
      ctx.moveTo(gutterX, 0);
      ctx.lineTo(gutterX, PAGE_HEIGHT);
      ctx.stroke();
    }

    // Crisp hairline borders, active spread-page accent, and outer-edge bookmark sticky tabs
    for (const slot of slots) {
      ctx.strokeStyle = 'rgba(24, 24, 27, 0.09)';
      ctx.lineWidth = Math.max(1, invZoom);
      ctx.strokeRect(slot.offsetX, 0, PAGE_WIDTH, PAGE_HEIGHT);

      if (slots.length === 2 && slot.page.id === focusedPageId) {
        ctx.fillStyle = 'rgba(24, 24, 27, 0.28)';
        const barH = Math.max(3, 3.5 * invZoom);
        ctx.fillRect(slot.offsetX, 0, PAGE_WIDTH, barH);
      }

      const bm = getBookmarkColorMeta(slot.page.bookmarkColor);
      if (bm) {
        const tabW = Math.max(12, Math.min(24, 10 * invZoom));
        const tabH = 144;
        const tabY = 104;
        const isLeftOuter = slot.side === 'left';
        const tabX = isLeftOuter
          ? slot.offsetX - tabW + 2
          : slot.offsetX + PAGE_WIDTH - 2;
        const r = Math.min(6, tabW * 0.45);

        ctx.save();
        ctx.fillStyle = bm.hex;
        ctx.beginPath();
        if (isLeftOuter) {
          ctx.moveTo(tabX + tabW, tabY);
          ctx.lineTo(tabX + r, tabY);
          ctx.quadraticCurveTo(tabX, tabY, tabX, tabY + r);
          ctx.lineTo(tabX, tabY + tabH - r);
          ctx.quadraticCurveTo(tabX, tabY + tabH, tabX + r, tabY + tabH);
          ctx.lineTo(tabX + tabW, tabY + tabH);
        } else {
          ctx.moveTo(tabX, tabY);
          ctx.lineTo(tabX + tabW - r, tabY);
          ctx.quadraticCurveTo(tabX + tabW, tabY, tabX + tabW, tabY + r);
          ctx.lineTo(tabX + tabW, tabY + tabH - r);
          ctx.quadraticCurveTo(
            tabX + tabW,
            tabY + tabH,
            tabX + tabW - r,
            tabY + tabH
          );
          ctx.lineTo(tabX, tabY + tabH);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private renderSlotStatic(
    ctx: CanvasRenderingContext2D,
    slot: PageSlot,
    camera: CameraState,
    screenScale: number
  ): void {
    ctx.save();
    ctx.translate(slot.offsetX, 0);
    ctx.beginPath();
    ctx.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    ctx.clip();

    ctx.fillStyle = slot.page.backgroundColor || '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    this.drawPageGrid(ctx, camera.zoom, slot.page.grid);

    for (const layer of slot.page.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      this.renderSingleLayerLive(ctx, slot.page.id, layer, camera, screenScale);
    }

    ctx.restore();
  }

  private ensureStrokeCompositeCache(
    targetW: number,
    targetH: number,
    vw: number,
    vh: number,
    dpr: number,
    camera: CameraState,
    slots: PageSlot[],
    focusedPageId: string,
    activePageId: string,
    activeLayerId: LayerId,
    screenScale: number
  ): StrokeCompositeCache | null {
    const activeSlot = slots.find((s) => s.page.id === activePageId);
    if (!activeSlot) return null;
    const activeIdx = activeSlot.page.layers.findIndex(
      (l) => l.id === activeLayerId
    );
    if (activeIdx < 0) return null;

    const slotsSig = slots
      .map((s) => {
        const lSig = s.page.layers
          .map((l) => `${l.id}:${l.visible ? 1 : 0}:${l.opacity.toFixed(2)}`)
          .join(',');
        const g = s.page.grid;
        const gSig = `${g.visible ? 1 : 0}:${g.type}:${g.color}:${g.opacity.toFixed(
          2
        )}:${g.spacing}`;
        return `${s.page.id}@${s.offsetX}:${s.page.backgroundColor}:${
          s.page.bookmarkColor ?? ''
        }:${gSig}:${lSig}`;
      })
      .join(';');

    const key = [
      this.notebookId,
      activePageId,
      activeLayerId,
      focusedPageId,
      targetW,
      targetH,
      dpr,
      camera.x.toFixed(2),
      camera.y.toFixed(2),
      camera.zoom.toFixed(4),
      camera.rotation.toFixed(4),
      slotsSig,
    ].join('|');

    if (this.strokeCompositeCache && this.strokeCompositeCache.key === key) {
      return this.strokeCompositeCache;
    }

    const belowCanvas =
      this.strokeCompositeCache?.belowCanvas ?? document.createElement('canvas');
    if (belowCanvas.width !== targetW || belowCanvas.height !== targetH) {
      belowCanvas.width = targetW;
      belowCanvas.height = targetH;
    }
    const belowCtx = belowCanvas.getContext('2d');
    if (!belowCtx) return null;

    belowCtx.save();
    this.drawDeskAndSpreadBackdrop(belowCtx, vw, vh, dpr, camera, slots);

    // Render all non-active slots completely into belowCanvas
    for (const slot of slots) {
      if (slot.page.id === activePageId) continue;
      this.renderSlotStatic(belowCtx, slot, camera, screenScale);
    }

    // Render active slot background, grid, and layers strictly below activeLayerId
    belowCtx.save();
    belowCtx.translate(activeSlot.offsetX, 0);
    belowCtx.beginPath();
    belowCtx.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    belowCtx.clip();
    belowCtx.fillStyle = activeSlot.page.backgroundColor || '#FFFFFF';
    belowCtx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    this.drawPageGrid(belowCtx, camera.zoom, activeSlot.page.grid);

    for (let i = 0; i < activeIdx; i++) {
      const layer = activeSlot.page.layers[i];
      if (!layer.visible || layer.opacity <= 0) continue;
      const tileMap = this.pageTiles.get(activePageId)?.get(layer.id);
      if (!tileMap || tileMap.size === 0) continue;
      belowCtx.save();
      belowCtx.globalAlpha = layer.opacity;
      this.drawTileMapSeamless(belowCtx, tileMap, FULL_PAGE_TILE_RANGE, {
        maxStitchDim: 2048,
        desiredScreenScale: screenScale,
      });
      belowCtx.restore();
    }
    belowCtx.restore();
    belowCtx.restore();

    // Render layers strictly above activeLayerId + spread gutter/borders/bookmarks into aboveCanvas
    const aboveCanvas =
      this.strokeCompositeCache?.aboveCanvas ?? document.createElement('canvas');
    if (aboveCanvas.width !== targetW || aboveCanvas.height !== targetH) {
      aboveCanvas.width = targetW;
      aboveCanvas.height = targetH;
    }
    const aboveCtx = aboveCanvas.getContext('2d');
    if (aboveCtx) {
      aboveCtx.save();
      aboveCtx.setTransform(1, 0, 0, 1, 0, 0);
      aboveCtx.clearRect(0, 0, targetW, targetH);
      aboveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      aboveCtx.translate(vw / 2, vh / 2);
      aboveCtx.scale(camera.zoom, camera.zoom);
      aboveCtx.rotate(camera.rotation);
      aboveCtx.translate(-camera.x, -camera.y);

      aboveCtx.save();
      aboveCtx.translate(activeSlot.offsetX, 0);
      aboveCtx.beginPath();
      aboveCtx.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
      aboveCtx.clip();
      for (let i = activeIdx + 1; i < activeSlot.page.layers.length; i++) {
        const layer = activeSlot.page.layers[i];
        if (!layer.visible || layer.opacity <= 0) continue;
        const tileMap = this.pageTiles.get(activePageId)?.get(layer.id);
        if (!tileMap || tileMap.size === 0) continue;
        aboveCtx.save();
        aboveCtx.globalAlpha = layer.opacity;
        this.drawTileMapSeamless(aboveCtx, tileMap, FULL_PAGE_TILE_RANGE, {
          maxStitchDim: 2048,
          desiredScreenScale: screenScale,
        });
        aboveCtx.restore();
      }
      aboveCtx.restore();

      this.drawSpreadOverlays(aboveCtx, camera, slots, focusedPageId);
      aboveCtx.restore();
    }

    this.strokeCompositeCache = {
      key,
      belowCanvas,
      aboveCanvas,
      hasAboveLayers: true,
    };
    return this.strokeCompositeCache;
  }

  public renderToViewport(
    canvas: HTMLCanvasElement,
    vw: number,
    vh: number,
    camera: CameraState,
    slots: PageSlot[],
    focusedPageId: string,
    options?: {desynchronized?: boolean}
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(vw * dpr));
    const targetH = Math.max(1, Math.round(vh * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      this.strokeCompositeCache = null;
    }

    const ctx = this.getViewportContext(
      canvas,
      options?.desynchronized ?? true
    );
    if (!ctx) return;

    const screenScale = camera.zoom * dpr;

    if (this.activeStroke && !this.floatingTransform) {
      const activeSlot = slots.find(
        (s) => s.page.id === this.activeStroke!.pageId
      );
      const activeLayer = activeSlot?.page.layers.find(
        (l) => l.id === this.activeStroke!.layerId
      );
      if (
        activeSlot &&
        activeLayer &&
        activeLayer.visible &&
        activeLayer.opacity > 0
      ) {
        const cache = this.ensureStrokeCompositeCache(
          targetW,
          targetH,
          vw,
          vh,
          dpr,
          camera,
          slots,
          focusedPageId,
          activeSlot.page.id,
          activeLayer.id,
          screenScale
        );
        if (cache) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(cache.belowCanvas, 0, 0);

          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.translate(vw / 2, vh / 2);
          ctx.scale(camera.zoom, camera.zoom);
          ctx.rotate(camera.rotation);
          ctx.translate(-camera.x, -camera.y);

          ctx.save();
          ctx.translate(activeSlot.offsetX, 0);
          ctx.beginPath();
          ctx.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
          ctx.clip();
          this.renderSingleLayerLive(
            ctx,
            activeSlot.page.id,
            activeLayer,
            camera,
            screenScale
          );
          ctx.restore();

          if (cache.hasAboveLayers) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalAlpha = 1;
            ctx.drawImage(cache.aboveCanvas, 0, 0);
          }
          ctx.restore();
          return;
        }
      }
    }

    ctx.save();
    this.drawDeskAndSpreadBackdrop(ctx, vw, vh, dpr, camera, slots);

    for (const slot of slots) {
      this.renderSlotStatic(ctx, slot, camera, screenScale);
    }

    this.drawSpreadOverlays(ctx, camera, slots, focusedPageId);
    ctx.restore();
  }

  public renderPageToCanvas(
    page: PageRecord,
    options: {
      scale?: number;
      includeBackground: boolean;
      includeGrid: boolean;
    }
  ): HTMLCanvasElement {
    const scale = options.scale ?? 1;
    const outW = Math.max(1, Math.round(PAGE_WIDTH * scale));
    const outH = Math.max(1, Math.round(PAGE_HEIGHT * scale));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d')!;

    if (options.includeBackground) {
      ctx.fillStyle = page.backgroundColor || '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
    }

    ctx.save();
    ctx.scale(scale, scale);

    if (options.includeGrid && page.grid?.visible) {
      this.drawPageGrid(ctx, Math.max(0.5, scale), page.grid);
    }

    for (const layer of page.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      const tileMap = this.pageTiles.get(page.id)?.get(layer.id);
      if (!tileMap || tileMap.size === 0) continue;
      ctx.save();
      ctx.globalAlpha = layer.opacity;
      this.drawTileMapSeamless(ctx, tileMap, FULL_PAGE_TILE_RANGE, {
        maxStitchDim: 2048,
        desiredScreenScale: scale,
      });
      ctx.restore();
    }

    ctx.restore();
    return c;
  }

  public renderSpreadToCanvas(
    slots: PageSlot[],
    options: {
      scale?: number;
      includeBackground: boolean;
      includeGrid: boolean;
      includeGutter?: boolean;
    }
  ): HTMLCanvasElement {
    const scale = options.scale ?? 1;
    const count = Math.max(1, slots.length);
    const outW = Math.max(1, Math.round(PAGE_WIDTH * count * scale));
    const outH = Math.max(1, Math.round(PAGE_HEIGHT * scale));
    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d')!;

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      const pageCanvas = this.renderPageToCanvas(slot.page, {
        scale,
        includeBackground: options.includeBackground,
        includeGrid: options.includeGrid,
      });
      const dx = Math.round(slot.offsetX * scale);
      ctx.drawImage(pageCanvas, dx, 0);
    }

    if (slots.length === 2 && options.includeGutter !== false) {
      const gx = Math.round(PAGE_WIDTH * scale);
      const half = Math.round(44 * scale);
      const lg = ctx.createLinearGradient(gx - half, 0, gx, 0);
      lg.addColorStop(0, 'rgba(24,24,27,0)');
      lg.addColorStop(1, 'rgba(24,24,27,0.09)');
      ctx.fillStyle = lg;
      ctx.fillRect(gx - half, 0, half, outH);

      const rg = ctx.createLinearGradient(gx, 0, gx + half, 0);
      rg.addColorStop(0, 'rgba(24,24,27,0.07)');
      rg.addColorStop(1, 'rgba(24,24,27,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(gx, 0, half, outH);
    }

    return c;
  }

  public generatePageThumbnail(page: PageRecord): string {
    const c = this.renderPageToCanvas(page, {
      scale: 240 / PAGE_WIDTH, // 240 x 320 crisp 3:4 thumbnail
      includeBackground: true,
      includeGrid: true,
    });
    return c.toDataURL('image/jpeg', 0.76);
  }

  public async exportNotebookPages(params: {
    notebookId: string;
    scope: NoteExportScope;
    format: NoteExportFormat;
    focusedPage: PageRecord;
    visibleSlots: PageSlot[];
    allPages: PageRecord[];
    includeBackground: boolean;
    includeGrid: boolean;
  }): Promise<{
    files: Array<{blob: Blob; ext: string; suffix: string}>;
    width: number;
    height: number;
    previewUrl: string;
    pageCount: number;
  }> {
    const {
      notebookId,
      scope,
      format,
      focusedPage,
      visibleSlots,
      allPages,
      includeBackground,
      includeGrid,
    } = params;

    const forceBg = includeBackground || format === 'jpeg' || format === 'pdf';

    if (scope === 'page') {
      await this.ensurePagesLoaded(notebookId, [focusedPage.id]);
      const canvas = this.renderPageToCanvas(focusedPage, {
        scale: 1,
        includeBackground: forceBg,
        includeGrid,
      });
      const previewUrl = canvas.toDataURL('image/jpeg', 0.8);

      if (format === 'pdf') {
        const jpegBytes = await canvasToJpegBytes(canvas, 0.92);
        const pdfBlob = buildPdfFromJpegPages([
          {jpegBytes, widthPx: canvas.width, heightPx: canvas.height},
        ]);
        return {
          files: [{blob: pdfBlob, ext: 'pdf', suffix: ''}],
          width: canvas.width,
          height: canvas.height,
          previewUrl,
          pageCount: 1,
        };
      }

      const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
      const blob = await canvasToBlob(
        canvas,
        mime,
        format === 'jpeg' ? 0.92 : undefined
      );
      if (!blob) throw new Error('画像の書き出しに失敗しました');
      return {
        files: [{blob, ext: format === 'jpeg' ? 'jpg' : 'png', suffix: ''}],
        width: canvas.width,
        height: canvas.height,
        previewUrl,
        pageCount: 1,
      };
    }

    if (scope === 'spread') {
      const slots =
        visibleSlots.length > 0
          ? visibleSlots
          : [{page: focusedPage, pageIndex: 0, offsetX: 0, side: 'single' as const}];
      await this.ensurePagesLoaded(
        notebookId,
        slots.map((s) => s.page.id)
      );
      const canvas = this.renderSpreadToCanvas(slots, {
        scale: 1,
        includeBackground: forceBg,
        includeGrid,
        includeGutter: true,
      });
      const previewUrl = canvas.toDataURL('image/jpeg', 0.8);

      if (format === 'pdf') {
        const jpegBytes = await canvasToJpegBytes(canvas, 0.92);
        const pdfBlob = buildPdfFromJpegPages([
          {jpegBytes, widthPx: canvas.width, heightPx: canvas.height},
        ]);
        return {
          files: [{blob: pdfBlob, ext: 'pdf', suffix: '-spread'}],
          width: canvas.width,
          height: canvas.height,
          previewUrl,
          pageCount: slots.length,
        };
      }

      const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
      const blob = await canvasToBlob(
        canvas,
        mime,
        format === 'jpeg' ? 0.92 : undefined
      );
      if (!blob) throw new Error('見開き画像の書き出しに失敗しました');
      return {
        files: [
          {
            blob,
            ext: format === 'jpeg' ? 'jpg' : 'png',
            suffix: '-spread',
          },
        ],
        width: canvas.width,
        height: canvas.height,
        previewUrl,
        pageCount: slots.length,
      };
    }

    // scope === 'all'
    const pages = allPages.length > 0 ? allPages : [focusedPage];
    const pdfPages: PdfJpegPage[] = [];
    const files: Array<{blob: Blob; ext: string; suffix: string}> = [];
    let previewUrl = '';
    const exportScale = format === 'pdf' ? 0.75 : 1; // crisp 1152x1536 for multi-page PDF

    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      await this.ensurePagesLoaded(notebookId, [page.id]);
      const canvas = this.renderPageToCanvas(page, {
        scale: exportScale,
        includeBackground: forceBg,
        includeGrid,
      });
      if (i === 0) {
        previewUrl = canvas.toDataURL('image/jpeg', 0.78);
      }
      if (format === 'pdf') {
        const jpegBytes = await canvasToJpegBytes(canvas, 0.88);
        pdfPages.push({
          jpegBytes,
          widthPx: canvas.width,
          heightPx: canvas.height,
        });
      } else {
        const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
        const blob = await canvasToBlob(
          canvas,
          mime,
          format === 'jpeg' ? 0.92 : undefined
        );
        if (blob) {
          files.push({
            blob,
            ext: format === 'jpeg' ? 'jpg' : 'png',
            suffix: `-p${String(i + 1).padStart(2, '0')}`,
          });
        }
      }
    }

    if (format === 'pdf') {
      const pdfBlob = buildPdfFromJpegPages(pdfPages);
      return {
        files: [{blob: pdfBlob, ext: 'pdf', suffix: '-all'}],
        width: Math.round(PAGE_WIDTH * exportScale),
        height: Math.round(PAGE_HEIGHT * exportScale),
        previewUrl,
        pageCount: pages.length,
      };
    }

    return {
      files,
      width: PAGE_WIDTH,
      height: PAGE_HEIGHT,
      previewUrl,
      pageCount: pages.length,
    };
  }

  private schedulePersist(): void {
    if (this.persistTimer !== null) {
      window.clearTimeout(this.persistTimer);
    }
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      void this.flushDirtyTiles();
    }, 450);
  }

  public async flushDirtyTiles(): Promise<void> {
    const targetNotebookId = this.notebookId;
    if (!targetNotebookId || this.dirtyTileKeys.size === 0) return;

    const pendingKeys = Array.from(this.dirtyTileKeys);
    this.dirtyTileKeys.clear();

    const toSave: PageTileRecord[] = [];
    const toDelete: string[] = [];
    const affectedPageIds = new Set<string>();
    const now = Date.now();

    const snapshotJobs: Array<{
      pageId: string;
      layerId: LayerId;
      tx: number;
      ty: number;
      dbKey: string;
      tile: HTMLCanvasElement;
    }> = [];

    for (const composite of pendingKeys) {
      const [pageId, layerIdStr, txStr, tyStr] = composite.split('|');
      if (!pageId || !layerIdStr) continue;
      const layerId = layerIdStr as LayerId;
      const tx = Number(txStr);
      const ty = Number(tyStr);
      affectedPageIds.add(pageId);

      const dbKey = makePageTileDbKey(targetNotebookId, pageId, layerId, tx, ty);
      const layerMap = this.pageTiles.get(pageId)?.get(layerId);
      const tile = layerMap?.get(tileLocalKey(tx, ty));

      if (!tile || isCanvasEmpty(tile)) {
        layerMap?.delete(tileLocalKey(tx, ty));
        toDelete.push(dbKey);
        continue;
      }

      snapshotJobs.push({pageId, layerId, tx, ty, dbKey, tile});
    }

    for (const job of snapshotJobs) {
      const blob = await canvasToBlob(job.tile, 'image/png');
      if (blob) {
        toSave.push({
          key: job.dbKey,
          notebookId: targetNotebookId,
          pageId: job.pageId,
          layerId: job.layerId,
          tx: job.tx,
          ty: job.ty,
          blob,
          updatedAt: now,
        });
      }
    }

    await saveTilesBatch(toSave, toDelete);
    if (this.notebookId === targetNotebookId && affectedPageIds.size > 0) {
      this.onDirtyChange?.(Array.from(affectedPageIds));
    }
  }
}
