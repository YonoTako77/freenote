import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {EyeOff, ImagePlus, Lock} from 'lucide-react';
import {
  BindingDirection,
  BoardGridSettings,
  BookmarkColor,
  BrushSettings,
  CameraState,
  CreativeToolType,
  DEFAULT_HISTORY_LIMIT,
  DESK_MAT_BG,
  DockPopover,
  DockPosition,
  GlobalPressureSettings,
  LayerConfig,
  LayerId,
  MAX_LAYERS,
  MIN_LAYERS,
  NoteExportFormat,
  NoteExportScope,
  NotebookRecord,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PageRecord,
  PageSlot,
  PaperStyle,
  SelectionLayerScope,
  ToolBrushProfileMap,
  ToolType,
  createDefaultCamera,
  createDefaultToolBrushProfiles,
  createNewNotebook,
  createNewPage,
  createNextLayer,
  getBrushProfileKey,
  isLayerEditable,
  normalizeHistoryLimit,
  reindexLayers,
  resolveBoardGridSettings,
  resolveSelectionTargetLayerIds,
  resolveToolBrushProfileMap,
} from './types/board';
import {
  deleteNotebook,
  deletePage,
  deletePageLayerTiles,
  duplicateNotebookInDb,
  duplicatePageInDb,
  importNotebooksAndPages,
  listNotebookPages,
  listNotebooks,
  saveNotebook,
  savePage,
  savePagesBatch,
} from './storage/noteDb';
import {
  BackupArchiveInspection,
  BackupSettingsPayload,
  RestoreMode,
  exportBackupArchive,
  extractBackupArchiveData,
} from './storage/backupArchive';
import {
  ClipboardSelectionData,
  NotebookPageEngine,
} from './engine/NotebookPageEngine';
import {
  computeAutoFitWorldSize,
  decodeImageFileToCanvas,
  extractImageFilesFromList,
} from './engine/imageImport';
import {
  createDefaultGlobalPressureSettings,
  extractStylusTilt,
  resolveGlobalPressureSettings,
} from './engine/strokeDynamics';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  Point2D,
  ViewportInsets,
  clamp,
  computeFitPageCamera,
  degToRad,
  getScreenRectWorldCorners,
  normalizeAngleRad,
  screenToWorld,
  worldToScreen,
} from './engine/cameraMath';
import {
  SelectionRegion,
  SelectionTransform,
  TransformHandleId,
  buildEllipseWorldPolygon,
  buildRectWorldPolygon,
  createIdentityTransform,
  createSelectionRegion,
  getConstrainedScreenRect,
  pointInPolygon,
  worldDeltaToLocalAxes,
} from './engine/selectionMath';
import {ClipboardPasteBar} from './components/ClipboardPasteBar';
import {DataTransferModal} from './components/DataTransferModal';
import {NoteExportModal} from './components/NoteExportModal';
import {NotebookLibraryDrawer} from './components/NotebookLibraryDrawer';
import {OfflineIndicator} from './components/PWAInstallButton';
import {PageNavBar} from './components/PageNavBar';
import {PressureCurveModal} from './components/PressureCurveModal';
import {
  ActiveTransformSession,
  SelectionOverlay,
} from './components/SelectionOverlay';
import {ShortcutSettingsModal} from './components/ShortcutSettingsModal';
import {TocDrawer} from './components/TocDrawer';
import {UnifiedEdgeDock} from './components/UnifiedEdgeDock';
import {
  KeyBinding,
  ShortcutActionId,
  ShortcutMap,
  createDefaultShortcuts,
  detectIsMac,
  findConflictingAction,
  formatKeyBinding,
  loadShortcuts,
  matchesKeyBinding,
  saveShortcuts,
} from './shortcuts/shortcutRegistry';

const DOCK_POS_STORAGE_KEY = 'shironote-dock-pos-v1';
const STYLUS_ONLY_STORAGE_KEY = 'shironote-stylus-only-v1';
const GLOBAL_PRESSURE_STORAGE_KEY = 'shironote-global-pressure-v1';
const TOOL_PROFILES_STORAGE_KEY = 'shironote-tool-profiles-v1';
const HISTORY_LIMIT_STORAGE_KEY = 'shironote-history-limit-v1';

function loadInitialHistoryLimit(): number {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(HISTORY_LIMIT_STORAGE_KEY);
      if (raw !== null) {
        return normalizeHistoryLimit(Number(raw));
      }
    } catch {
      // ignore storage errors
    }
  }
  return DEFAULT_HISTORY_LIMIT;
}

function saveHistoryLimitToStorage(limit: number): void {
  try {
    window.localStorage.setItem(HISTORY_LIMIT_STORAGE_KEY, String(limit));
  } catch {
    // ignore storage errors
  }
}

function isModifierKeyCode(code: string): boolean {
  return (
    code === 'MetaLeft' ||
    code === 'MetaRight' ||
    code === 'ControlLeft' ||
    code === 'ControlRight' ||
    code === 'ShiftLeft' ||
    code === 'ShiftRight' ||
    code === 'AltLeft' ||
    code === 'AltRight'
  );
}

function loadInitialGlobalPressure(): GlobalPressureSettings {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(GLOBAL_PRESSURE_STORAGE_KEY);
      if (raw) {
        return resolveGlobalPressureSettings(JSON.parse(raw));
      }
    } catch {
      // ignore storage errors
    }
  }
  return createDefaultGlobalPressureSettings();
}

function saveGlobalPressureToStorage(settings: GlobalPressureSettings): void {
  try {
    window.localStorage.setItem(
      GLOBAL_PRESSURE_STORAGE_KEY,
      JSON.stringify(settings)
    );
  } catch {
    // ignore storage errors
  }
}

function loadInitialToolProfiles(): ToolBrushProfileMap {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(TOOL_PROFILES_STORAGE_KEY);
      if (raw) {
        return resolveToolBrushProfileMap(JSON.parse(raw));
      }
    } catch {
      // ignore storage errors
    }
  }
  return createDefaultToolBrushProfiles();
}

function saveToolProfilesToStorage(profiles: ToolBrushProfileMap): void {
  try {
    window.localStorage.setItem(
      TOOL_PROFILES_STORAGE_KEY,
      JSON.stringify(profiles)
    );
  } catch {
    // ignore storage errors
  }
}

function isSizedBrushTool(tool: ToolType): boolean {
  return (
    tool === 'pen' ||
    tool === 'watercolor' ||
    tool === 'oil' ||
    tool === 'spray' ||
    tool === 'eraser'
  );
}

function getBrushCursorDiameterScale(tool: ToolType): number {
  if (tool === 'spray') return 1.45;
  if (tool === 'watercolor') return 1.18;
  return 1.0;
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(any-pointer: coarse)').matches ||
      window.matchMedia('(pointer: coarse)').matches);
  const hasTouchPoints =
    typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  return coarsePointer || hasTouchPoints;
}

function hasSavedStylusPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(STYLUS_ONLY_STORAGE_KEY);
    return saved === 'true' || saved === 'false';
  } catch {
    return false;
  }
}

function loadInitialStylusOnlyMode(touchCapable: boolean): boolean {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STYLUS_ONLY_STORAGE_KEY);
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {
      // ignore storage errors
    }
  }
  return touchCapable;
}

function loadInitialDockPosition(): DockPosition {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(DOCK_POS_STORAGE_KEY);
      if (
        saved === 'top' ||
        saved === 'bottom' ||
        saved === 'left' ||
        saved === 'right'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return window.innerWidth >= 768 ? 'left' : 'top';
  }
  return 'left';
}

function orderPagesForNotebook(
  notebook: NotebookRecord,
  rawPages: PageRecord[]
): PageRecord[] {
  const byId = new Map<string, PageRecord>();
  for (const p of rawPages) {
    byId.set(p.id, p);
  }
  const ordered: PageRecord[] = [];
  const used = new Set<string>();
  for (const pid of notebook.pageIds) {
    const p = byId.get(pid);
    if (p && !used.has(pid)) {
      ordered.push(p);
      used.add(pid);
    }
  }
  for (const p of rawPages) {
    if (!used.has(p.id)) {
      ordered.push(p);
      used.add(p.id);
    }
  }
  return ordered;
}

function computeVisibleSlots(
  pages: PageRecord[],
  focusedPageId: string,
  isSpreadMode: boolean,
  bindingDirection: BindingDirection
): PageSlot[] {
  if (pages.length === 0) return [];
  const rawIdx = pages.findIndex((p) => p.id === focusedPageId);
  const focusedIdx = rawIdx >= 0 ? rawIdx : 0;

  if (!isSpreadMode || pages.length === 1) {
    return [
      {
        page: pages[focusedIdx],
        pageIndex: focusedIdx,
        offsetX: 0,
        side: 'single',
      },
    ];
  }

  const pairStart = Math.floor(focusedIdx / 2) * 2;
  const pageA = pages[pairStart];
  const pageB = pages[pairStart + 1];
  if (!pageA) return [];

  if (!pageB) {
    return [
      {
        page: pageA,
        pageIndex: pairStart,
        offsetX: 0,
        side: 'single',
      },
    ];
  }

  if (bindingDirection === 'rtl') {
    return [
      {
        page: pageB,
        pageIndex: pairStart + 1,
        offsetX: 0,
        side: 'left',
      },
      {
        page: pageA,
        pageIndex: pairStart,
        offsetX: PAGE_WIDTH,
        side: 'right',
      },
    ];
  }

  return [
    {
      page: pageA,
      pageIndex: pairStart,
      offsetX: 0,
      side: 'left',
    },
    {
      page: pageB,
      pageIndex: pairStart + 1,
      offsetX: PAGE_WIDTH,
      side: 'right',
    },
  ];
}

function computeViewportInsets(
  dockPosition: DockPosition,
  isDockCollapsed: boolean
): ViewportInsets {
  const dockSize = isDockCollapsed ? 44 : 76;
  const navSize = 68;
  return {
    top:
      dockPosition === 'top'
        ? dockSize
        : dockPosition === 'bottom'
          ? navSize
          : 20,
    bottom: dockPosition === 'bottom' ? dockSize : navSize,
    left: dockPosition === 'left' ? dockSize : 20,
    right: dockPosition === 'right' ? dockSize : 20,
  };
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildSafeExportBaseName(title: string): string {
  return (
    title
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 40) || 'shironote'
  );
}

interface TrackedPointer {
  id: number;
  x: number;
  y: number;
  pressure: number;
  pointerType: string;
}

interface FillOverlayState {
  mode: 'rect' | 'lasso';
  points: Point2D[];
}

interface QueuedImageItem {
  file: File;
  targetLayerId: LayerId;
  targetPageId: string;
  slotOffsetX: number;
  dropWorld?: Point2D;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<NotebookPageEngine | null>(null);

  // Viewport size
  const [viewport, setViewport] = useState(() => ({
    vw: typeof window !== 'undefined' ? window.innerWidth : 1280,
    vh: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  // Multi-notebook & multi-page state
  const [notebooks, setNotebooks] = useState<NotebookRecord[]>([]);
  const [activeNotebookId, setActiveNotebookId] = useState<string>('');
  const [pages, setPages] = useState<PageRecord[]>([]);
  const [focusedPageId, setFocusedPageId] = useState<string>('');
  const [activeLayerId, setActiveLayerId] = useState<LayerId>('layer-1');
  const [camera, setCamera] = useState<CameraState>(createDefaultCamera);
  const userHasCustomCameraRef = useRef(false);

  const activeNotebook = useMemo(
    () =>
      notebooks.find((n) => n.id === activeNotebookId) ?? notebooks[0] ?? null,
    [notebooks, activeNotebookId]
  );

  const focusedPage = useMemo(
    () => pages.find((p) => p.id === focusedPageId) ?? pages[0] ?? null,
    [pages, focusedPageId]
  );

  const focusedPageIndex = useMemo(() => {
    if (!focusedPage) return 0;
    const idx = pages.findIndex((p) => p.id === focusedPage.id);
    return idx >= 0 ? idx : 0;
  }, [pages, focusedPage]);

  const isLandscape = viewport.vw >= viewport.vh;
  const isSpreadMode =
    isLandscape && !(activeNotebook?.preferSinglePageInLandscape ?? false);

  const visibleSlots = useMemo(
    () =>
      computeVisibleSlots(
        pages,
        focusedPage?.id ?? '',
        isSpreadMode,
        activeNotebook?.bindingDirection ?? 'ltr'
      ),
    [pages, focusedPage?.id, isSpreadMode, activeNotebook?.bindingDirection]
  );

  const visiblePageIds = useMemo(
    () => new Set(visibleSlots.map((s) => s.page.id)),
    [visibleSlots]
  );

  const pageNavFlags = useMemo(() => {
    if (pages.length === 0) {
      return {canGoPrev: false, willAppendOnNext: true};
    }
    if (isSpreadMode) {
      const pairStart = Math.floor(focusedPageIndex / 2) * 2;
      return {
        canGoPrev: pairStart > 0,
        willAppendOnNext: pairStart + 2 >= pages.length,
      };
    }
    return {
      canGoPrev: focusedPageIndex > 0,
      willAppendOnNext: focusedPageIndex + 1 >= pages.length,
    };
  }, [pages.length, isSpreadMode, focusedPageIndex]);

  const totalPageCountAllNotebooks = useMemo(
    () => notebooks.reduce((sum, nb) => sum + Math.max(1, nb.pageIds.length), 0),
    [notebooks]
  );

  // Tool & Brush state (remember per-tool smoothing, pressure, taper, size & opacity)
  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [lastCreativeTool, setLastCreativeTool] =
    useState<CreativeToolType>('pen');
  const lastColorToolRef = useRef<CreativeToolType>('pen');
  const toolProfilesRef = useRef<ToolBrushProfileMap>(loadInitialToolProfiles());
  const [globalPressure, setGlobalPressure] = useState<GlobalPressureSettings>(
    loadInitialGlobalPressure
  );

  const [brushSettings, setBrushSettings] = useState<BrushSettings>(() => {
    const initialPen = toolProfilesRef.current['pen-pencil'];
    return {
      color: '#111827',
      size: initialPen.size,
      opacity: initialPen.opacity,
      penVariant: 'pencil',
      oilMix: 0.58,
      oilLoad: 0.72,
      fillMode: 'bucket',
      fillTolerance: 28,
      selectionShape: 'lasso',
      eyedropperSource: 'all',
      smoothing: initialPen.smoothing,
      pressureEnabled: initialPen.pressureEnabled,
      pressureSizeEnabled: initialPen.pressureSizeEnabled,
      pressureMinSize: initialPen.pressureMinSize,
      pressureOpacityEnabled: initialPen.pressureOpacityEnabled,
      pressureMinOpacity: initialPen.pressureMinOpacity,
      taperEnabled: initialPen.taperEnabled,
      taperStrength: initialPen.taperStrength,
      pencilHardness: initialPen.pencilHardness ?? 'HB',
      pencilGrain: initialPen.pencilGrain ?? 0.55,
      pencilTiltEnabled: initialPen.pencilTiltEnabled ?? true,
    };
  });

  // History flags & configurable limit
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [historyLimit, setHistoryLimit] = useState<number>(
    loadInitialHistoryLimit
  );
  const historyLimitRef = useRef(historyLimit);
  historyLimitRef.current = historyLimit;

  // Unified single-edge dock & modal states
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(detectTouchDevice);
  const [stylusOnlyMode, setStylusOnlyMode] = useState<boolean>(() =>
    loadInitialStylusOnlyMode(detectTouchDevice())
  );
  const [dockPosition, setDockPosition] = useState<DockPosition>(
    loadInitialDockPosition
  );
  const [isDockCollapsed, setIsDockCollapsed] = useState(false);
  const [activePopover, setActivePopover] = useState<DockPopover>(null);
  const [isActivelyDrawing, setIsActivelyDrawing] = useState(false);

  const finalizeCanvasInteractionsRef = useRef<
    ((commitDraw?: boolean) => void) | null
  >(null);
  const finalizeSinglePointerRef = useRef<
    | ((
        pointerId: number,
        pointerType: string,
        eventKind:
          | 'pointerup'
          | 'pointercancel'
          | 'lostpointercapture'
          | 'buttons-released',
        clientX: number,
        clientY: number,
        shiftKey: boolean
      ) => void)
    | null
  >(null);

  const [showNotebookDrawer, setShowNotebookDrawer] = useState(false);
  const [showTocDrawer, setShowTocDrawer] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showShortcutModal, setShowShortcutModal] = useState(false);
  const [showPressureCurveModal, setShowPressureCurveModal] = useState(false);
  const [showDataTransferModal, setShowDataTransferModal] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [isExportingBackup, setIsExportingBackup] = useState(false);

  const [shortcuts, setShortcuts] = useState<ShortcutMap>(() =>
    loadShortcuts()
  );
  const isMac = useMemo(() => detectIsMac(), []);
  const [fillOverlay, setFillOverlay] = useState<FillOverlayState | null>(null);
  const [toastState, setToastState] = useState<{
    message: string;
    swatch?: string;
  } | null>(null);
  const [brushSizeHud, setBrushSizeHud] = useState<{
    size: number;
    color: string;
    isEraser: boolean;
  } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isCanvasHoverPointer, setIsCanvasHoverPointer] = useState(false);

  // Selection & Non-Destructive Floating Transform state
  const [activeSelection, setActiveSelection] =
    useState<SelectionRegion | null>(null);
  const selectionSlotRef = useRef<{pageId: string; offsetX: number} | null>(
    null
  );
  const [selectionDraftScreenPoints, setSelectionDraftScreenPoints] = useState<
    Point2D[] | null
  >(null);
  const [transformSession, setTransformSession] =
    useState<ActiveTransformSession | null>(null);
  const [activeTransformHandle, setActiveTransformHandle] =
    useState<TransformHandleId | null>(null);
  const [selectionLayerScope, setSelectionLayerScope] =
    useState<SelectionLayerScope>('active');
  const [selectionCustomLayerIds, setSelectionCustomLayerIds] = useState<
    LayerId[]
  >(['layer-1', 'layer-2']);

  // Session-wide in-memory Clipboard (survives page & notebook switches)
  const [clipboard, setClipboard] = useState<ClipboardSelectionData | null>(
    null
  );
  const [pasteTargetLayerId, setPasteTargetLayerId] =
    useState<LayerId>('layer-1');
  const pasteTargetManuallySetRef = useRef(false);

  // Per-Layer Image Insertion Queue & Full-Canvas Drag-and-Drop state
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImageTargetLayerRef = useRef<LayerId>('layer-1');
  const imageQueueRef = useRef<{
    items: QueuedImageItem[];
    total: number;
    processed: number;
    generation: number;
  }>({items: [], total: 0, processed: 0, generation: 0});
  const startNextQueuedImageRef = useRef<
    (expectedGen: number) => Promise<void>
  >(async () => {});
  const canvasDragDepthRef = useRef(0);
  const [isCanvasDragOver, setIsCanvasDragOver] = useState(false);

  const resolvedSelectionTargetLayerIds = useMemo(() => {
    if (!focusedPage) return [];
    return resolveSelectionTargetLayerIds(
      focusedPage.layers,
      activeLayerId,
      selectionLayerScope,
      selectionCustomLayerIds
    );
  }, [
    focusedPage,
    activeLayerId,
    selectionLayerScope,
    selectionCustomLayerIds,
  ]);

  const isOverlayBlocking =
    showExportModal ||
    showNotebookDrawer ||
    showTocDrawer ||
    showShortcutModal ||
    showPressureCurveModal ||
    showDataTransferModal;

  // Live refs for 60fps pointer/RAF loops without stale closures
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const notebooksRef = useRef(notebooks);
  notebooksRef.current = notebooks;
  const activeNotebookRef = useRef(activeNotebook);
  activeNotebookRef.current = activeNotebook;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const focusedPageRef = useRef(focusedPage);
  focusedPageRef.current = focusedPage;
  const visibleSlotsRef = useRef(visibleSlots);
  visibleSlotsRef.current = visibleSlots;
  const isSpreadModeRef = useRef(isSpreadMode);
  isSpreadModeRef.current = isSpreadMode;
  const activeLayerIdRef = useRef(activeLayerId);
  activeLayerIdRef.current = activeLayerId;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const brushSettingsRef = useRef(brushSettings);
  brushSettingsRef.current = brushSettings;
  const globalPressureRef = useRef(globalPressure);
  globalPressureRef.current = globalPressure;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const spacePressedRef = useRef(spacePressed);
  spacePressedRef.current = spacePressed;
  const isOverlayBlockingRef = useRef(isOverlayBlocking);
  isOverlayBlockingRef.current = isOverlayBlocking;
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;
  const dockPositionRef = useRef(dockPosition);
  dockPositionRef.current = dockPosition;
  const isDockCollapsedRef = useRef(isDockCollapsed);
  isDockCollapsedRef.current = isDockCollapsed;
  const showShortcutModalRef = useRef(showShortcutModal);
  showShortcutModalRef.current = showShortcutModal;
  const showDataTransferModalRef = useRef(showDataTransferModal);
  showDataTransferModalRef.current = showDataTransferModal;
  const activeSelectionRef = useRef(activeSelection);
  activeSelectionRef.current = activeSelection;
  const transformSessionRef = useRef(transformSession);
  transformSessionRef.current = transformSession;
  const selectionLayerScopeRef = useRef(selectionLayerScope);
  selectionLayerScopeRef.current = selectionLayerScope;
  const selectionCustomLayerIdsRef = useRef(selectionCustomLayerIds);
  selectionCustomLayerIdsRef.current = selectionCustomLayerIds;
  const clipboardRef = useRef(clipboard);
  clipboardRef.current = clipboard;
  const pasteTargetLayerIdRef = useRef(pasteTargetLayerId);
  pasteTargetLayerIdRef.current = pasteTargetLayerId;
  const isTouchDeviceRef = useRef(isTouchDevice);
  isTouchDeviceRef.current = isTouchDevice;
  const stylusOnlyModeRef = useRef(stylusOnlyMode);
  stylusOnlyModeRef.current = stylusOnlyMode;
  const lastStylusHintAtRef = useRef<number>(0);
  const brushCursorRef = useRef<HTMLDivElement | null>(null);
  const isCanvasHoverPointerRef = useRef(false);
  const lastCursorRef = useRef<{
    x: number;
    y: number;
    insideCanvas: boolean;
    pointerType: string;
  }>({x: 0, y: 0, insideCanvas: false, pointerType: ''});

  const setCanvasHoverPointer = useCallback((active: boolean) => {
    if (isCanvasHoverPointerRef.current !== active) {
      isCanvasHoverPointerRef.current = active;
      setIsCanvasHoverPointer(active);
    }
  }, []);

  const syncBrushCursorElement = useCallback(() => {
    const el = brushCursorRef.current;
    if (!el) return;

    const cursor = lastCursorRef.current;
    const tool = activeToolRef.current;
    const shouldShow =
      cursor.insideCanvas &&
      cursor.pointerType !== '' &&
      cursor.pointerType !== 'touch' &&
      isSizedBrushTool(tool) &&
      !spacePressedRef.current &&
      !isOverlayBlockingRef.current &&
      !transformSessionRef.current;

    if (!shouldShow) {
      el.style.opacity = '0';
      return;
    }

    const maxDiameter = Math.max(
      120,
      Math.max(viewportRef.current.vw, viewportRef.current.vh) * 1.25
    );
    const rawDiameter =
      brushSettingsRef.current.size *
      cameraRef.current.zoom *
      getBrushCursorDiameterScale(tool);
    const diameter = clamp(rawDiameter, 6, maxDiameter);
    const half = diameter * 0.5;

    el.style.width = `${diameter}px`;
    el.style.height = `${diameter}px`;
    el.style.transform = `translate3d(${cursor.x - half}px, ${cursor.y - half}px, 0)`;
    el.style.opacity = '1';
  }, []);

  useLayoutEffect(() => {
    syncBrushCursorElement();
  }, [
    syncBrushCursorElement,
    brushSettings.size,
    camera.zoom,
    activeTool,
    spacePressed,
    isOverlayBlocking,
    transformSession,
    viewport.vw,
    viewport.vh,
  ]);

  // Render scheduling via RAF
  const needsRenderRef = useRef(true);
  const requestRender = useCallback(() => {
    needsRenderRef.current = true;
  }, []);

  // Toast helper
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((message: string, swatch?: string) => {
    setToastState({message, swatch});
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastState(null);
    }, 2400);
  }, []);

  // Brief non-blocking brush size HUD indicator for keyboard shortcuts
  const brushSizeHudTimerRef = useRef<number | null>(null);
  const showBrushSizeHud = useCallback(
    (size: number, color: string, isEraser: boolean) => {
      setBrushSizeHud({size, color, isEraser});
      if (brushSizeHudTimerRef.current !== null) {
        window.clearTimeout(brushSizeHudTimerRef.current);
      }
      brushSizeHudTimerRef.current = window.setTimeout(() => {
        setBrushSizeHud(null);
      }, 950);
    },
    []
  );

  // React to dynamic touch/coarse-pointer environment changes
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mq = window.matchMedia('(any-pointer: coarse)');
    const onChange = () => {
      if (mq.matches || navigator.maxTouchPoints > 0) {
        setIsTouchDevice(true);
        if (!hasSavedStylusPreference()) {
          setStylusOnlyMode(true);
        }
      }
    };
    mq.addEventListener?.('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
    };
  }, []);

  const handleToggleStylusOnly = useCallback(() => {
    setStylusOnlyMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STYLUS_ONLY_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      showToast(
        next
          ? 'ペン専用 ON（1本指を無視・2本指操作は有効）'
          : 'ペン専用 OFF（指・ペン両方で描画可能）'
      );
      return next;
    });
  }, [showToast]);

  // Fit Camera to Current Page / Spread
  const fitCameraToSlotCount = useCallback(
    (slotCount: number, vwOverride?: number, vhOverride?: number) => {
      const vw = vwOverride ?? viewportRef.current.vw;
      const vh = vhOverride ?? viewportRef.current.vh;
      const contentW = slotCount >= 2 ? PAGE_WIDTH * 2 : PAGE_WIDTH;
      const insets = computeViewportInsets(
        dockPositionRef.current,
        isDockCollapsedRef.current
      );
      const fitted = computeFitPageCamera(vw, vh, contentW, PAGE_HEIGHT, insets);
      userHasCustomCameraRef.current = false;
      cameraRef.current = fitted;
      setCamera(fitted);
      requestRender();
    },
    [requestRender]
  );

  const handleFitView = useCallback(() => {
    fitCameraToSlotCount(visibleSlotsRef.current.length);
  }, [fitCameraToSlotCount]);

  // Persist Page Metadata & Thumbnails (debounced per page)
  const pageSaveTimersRef = useRef<Map<string, number>>(new Map());

  const persistPageRecord = useCallback(
    (page: PageRecord, updateThumb = false) => {
      const engine = engineRef.current;
      let nextPage: PageRecord = {...page, updatedAt: Date.now()};
      if (updateThumb && engine) {
        nextPage = {
          ...nextPage,
          thumbnailDataUrl: engine.generatePageThumbnail(nextPage),
        };
      }

      setPages((prev) => {
        const next = prev.map((p) => (p.id === nextPage.id ? nextPage : p));
        pagesRef.current = next;
        return next;
      });
      if (focusedPageRef.current?.id === nextPage.id) {
        focusedPageRef.current = nextPage;
      }
      void savePage(nextPage);

      // Update notebook updatedAt & cover thumbnail if this is page 0
      const nb = activeNotebookRef.current;
      if (nb && nb.id === nextPage.notebookId) {
        const isFirstPage = nb.pageIds[0] === nextPage.id;
        const nextNb: NotebookRecord = {
          ...nb,
          updatedAt: Date.now(),
          ...(isFirstPage && nextPage.thumbnailDataUrl
            ? {coverThumbnailDataUrl: nextPage.thumbnailDataUrl}
            : {}),
        };
        activeNotebookRef.current = nextNb;
        setNotebooks((prev) =>
          prev
            .map((item) => (item.id === nextNb.id ? nextNb : item))
            .sort((a, b) => b.updatedAt - a.updatedAt)
        );
        void saveNotebook(nextNb);
      }
    },
    []
  );

  const schedulePageSave = useCallback(
    (page: PageRecord, updateThumb = false) => {
      const existing = pageSaveTimersRef.current.get(page.id);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      const timerId = window.setTimeout(() => {
        pageSaveTimersRef.current.delete(page.id);
        const latest =
          pagesRef.current.find((p) => p.id === page.id) ?? page;
        persistPageRecord(latest, updateThumb);
      }, 650);
      pageSaveTimersRef.current.set(page.id, timerId);
    },
    [persistPageRecord]
  );

  // Initialize Engine once
  if (!engineRef.current) {
    engineRef.current = new NotebookPageEngine({
      historyLimit: historyLimitRef.current,
      onHistoryChange: () => {
        const eng = engineRef.current;
        if (!eng) return;
        setCanUndo(eng.canUndo());
        setCanRedo(eng.canRedo());
        setUndoCount(eng.getUndoCount());
        setRedoCount(eng.getRedoCount());
      },
      onDirtyChange: (affectedPageIds) => {
        for (const pid of affectedPageIds) {
          const target = pagesRef.current.find((p) => p.id === pid);
          if (target) {
            persistPageRecord(target, true);
          }
        }
      },
    });
  }

  // Helper to sync activeLayerId & selectionCustomLayerIds when focused page changes
  const syncLayerSelectionForPage = useCallback((page: PageRecord) => {
    const curLayerId = activeLayerIdRef.current;
    const hasMatch = page.layers.some((l) => l.id === curLayerId);
    const nextLayerId = hasMatch ? curLayerId : (page.layers[0]?.id ?? 'layer-1');
    activeLayerIdRef.current = nextLayerId;
    setActiveLayerId(nextLayerId);
    setSelectionCustomLayerIds(page.layers.map((l) => l.id));

    if (!pasteTargetManuallySetRef.current) {
      const targetLayer =
        page.layers.find((l) => l.id === nextLayerId && isLayerEditable(l)) ??
        page.layers.find((l) => isLayerEditable(l)) ??
        page.layers[0];
      if (targetLayer) {
        pasteTargetLayerIdRef.current = targetLayer.id;
        setPasteTargetLayerId(targetLayer.id);
      }
    }
  }, []);

  // Open a notebook by record, loading its pages & fitting view
  const openNotebookState = useCallback(
    async (nb: NotebookRecord, explicitPageId?: string) => {
      let rawPages = await listNotebookPages(nb.id);
      let ordered = orderPagesForNotebook(nb, rawPages);
      let workingNb = nb;

      if (ordered.length === 0) {
        const firstPage = createNewPage(nb.id, nb.defaultPaper);
        await savePage(firstPage);
        ordered = [firstPage];
        workingNb = {
          ...nb,
          pageIds: [firstPage.id],
          lastOpenedPageId: firstPage.id,
          updatedAt: Date.now(),
        };
        await saveNotebook(workingNb);
      } else if (
        workingNb.pageIds.length !== ordered.length ||
        ordered.some((p, i) => workingNb.pageIds[i] !== p.id)
      ) {
        workingNb = {
          ...workingNb,
          pageIds: ordered.map((p) => p.id),
        };
        await saveNotebook(workingNb);
      }

      const targetPageId =
        (explicitPageId && ordered.some((p) => p.id === explicitPageId)
          ? explicitPageId
          : ordered.some((p) => p.id === workingNb.lastOpenedPageId)
            ? workingNb.lastOpenedPageId
            : ordered[0].id) ?? ordered[0].id;

      const targetPage =
        ordered.find((p) => p.id === targetPageId) ?? ordered[0];

      activeNotebookRef.current = workingNb;
      pagesRef.current = ordered;
      focusedPageRef.current = targetPage;

      setNotebooks((prev) => {
        const exists = prev.some((n) => n.id === workingNb.id);
        const list = exists
          ? prev.map((n) => (n.id === workingNb.id ? workingNb : n))
          : [workingNb, ...prev];
        return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      setActiveNotebookId(workingNb.id);
      setPages(ordered);
      setFocusedPageId(targetPage.id);
      syncLayerSelectionForPage(targetPage);

      const spreadActive =
        viewportRef.current.vw >= viewportRef.current.vh &&
        !workingNb.preferSinglePageInLandscape;
      const slots = computeVisibleSlots(
        ordered,
        targetPage.id,
        spreadActive,
        workingNb.bindingDirection
      );
      visibleSlotsRef.current = slots;

      await engineRef.current?.ensurePagesLoaded(
        workingNb.id,
        slots.map((s) => s.page.id)
      );
      fitCameraToSlotCount(slots.length);
      requestRender();
    },
    [fitCameraToSlotCount, requestRender, syncLayerSelectionForPage]
  );

  // Initial load from IndexedDB (shironote-offline-db)
  useEffect(() => {
    let mounted = true;
    void (async () => {
      let savedNotebooks = await listNotebooks();
      if (savedNotebooks.length === 0) {
        const created = createNewNotebook({
          title: 'マイノート',
          initialPageCount: 2,
        });
        await saveNotebook(created.notebook);
        await savePagesBatch(created.pages);
        savedNotebooks = [created.notebook];
      }
      if (!mounted) return;
      setNotebooks(savedNotebooks);
      await openNotebookState(savedNotebooks[0]);
    })();

    return () => {
      mounted = false;
    };
  }, [openNotebookState]);

  // Ensure visible slots' tiles are loaded into engine whenever visible pages change
  const visibleSlotsSignature = useMemo(
    () =>
      `${activeNotebook?.id ?? ''}:${visibleSlots.map((s) => s.page.id).join(',')}`,
    [activeNotebook?.id, visibleSlots]
  );

  useEffect(() => {
    if (!activeNotebook || visibleSlots.length === 0) return;
    let cancelled = false;
    void (async () => {
      await engineRef.current?.ensurePagesLoaded(
        activeNotebook.id,
        visibleSlots.map((s) => s.page.id)
      );
      if (!cancelled) {
        requestRender();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visibleSlotsSignature, activeNotebook, visibleSlots, requestRender]);

  // Refit camera automatically when spread layout count changes (e.g. orientation flip or spread toggle)
  const prevSlotCountRef = useRef<number>(0);
  useEffect(() => {
    const count = visibleSlots.length;
    if (count === 0) return;
    if (prevSlotCountRef.current !== count) {
      prevSlotCountRef.current = count;
      fitCameraToSlotCount(count);
    }
  }, [visibleSlots.length, fitCameraToSlotCount]);

  // Viewport resize listener
  useEffect(() => {
    const syncViewportSize = () => {
      const canvasEl = canvasRef.current;
      const nextVw = Math.max(
        1,
        Math.round(canvasEl?.clientWidth || window.innerWidth)
      );
      const nextVh = Math.max(
        1,
        Math.round(canvasEl?.clientHeight || window.innerHeight)
      );
      setViewport((prev) => {
        if (prev.vw === nextVw && prev.vh === nextVh) return prev;
        if (!userHasCustomCameraRef.current && visibleSlotsRef.current.length > 0) {
          fitCameraToSlotCount(visibleSlotsRef.current.length, nextVw, nextVh);
        }
        return {vw: nextVw, vh: nextVh};
      });
      requestRender();
    };

    syncViewportSize();
    window.addEventListener('resize', syncViewportSize);
    window.visualViewport?.addEventListener('resize', syncViewportSize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && canvasRef.current) {
      observer = new ResizeObserver(syncViewportSize);
      observer.observe(canvasRef.current);
    }

    return () => {
      window.removeEventListener('resize', syncViewportSize);
      window.visualViewport?.removeEventListener('resize', syncViewportSize);
      observer?.disconnect();
    };
  }, [fitCameraToSlotCount, requestRender, globalPressure.desynchronizedCanvas]);

  // Flush active strokes and dirty tiles when tab hides or page closes
  useEffect(() => {
    const flushAll = () => {
      finalizeCanvasInteractionsRef.current?.(true);
      void engineRef.current?.flushDirtyTiles();
      const fp = focusedPageRef.current;
      if (fp) {
        persistPageRecord(fp, true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushAll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushAll);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushAll);
    };
  }, [persistPageRecord]);

  // Synchronous viewport paint helper
  const lastDrawEventTimeStampRef = useRef<number>(-1);
  const lastDrawEventSourceRef = useRef<'down' | 'raw' | 'move'>('down');

  const renderViewportNow = useCallback(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    const slots = visibleSlotsRef.current;
    const focused = focusedPageRef.current;
    if (!canvas || !engine || slots.length === 0 || !focused) return;
    engine.renderToViewport(
      canvas,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current,
      slots,
      focused.id,
      {desynchronized: globalPressureRef.current.desynchronizedCanvas}
    );
    needsRenderRef.current = false;
  }, []);

  // Main 60fps RAF render loop
  useEffect(() => {
    let rafId = 0;
    const loop = () => {
      if (needsRenderRef.current) {
        renderViewportNow();
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [renderViewportNow]);

  // Trigger render whenever camera, visible slots, focused page, or viewport change
  useEffect(() => {
    requestRender();
  }, [
    camera,
    visibleSlots,
    focusedPage,
    viewport,
    globalPressure.desynchronizedCanvas,
    requestRender,
  ]);

  // Resolve slot containing (or nearest to) a world point
  const resolveSlotAtWorld = useCallback((worldPos: Point2D): PageSlot | null => {
    const slots = visibleSlotsRef.current;
    if (slots.length === 0) return null;
    if (slots.length === 1) return slots[0];

    for (const s of slots) {
      if (worldPos.x >= s.offsetX && worldPos.x <= s.offsetX + PAGE_WIDTH) {
        return s;
      }
    }
    let nearest = slots[0];
    let minDist = Math.abs(worldPos.x - (slots[0].offsetX + PAGE_WIDTH * 0.5));
    for (let i = 1; i < slots.length; i++) {
      const dist = Math.abs(worldPos.x - (slots[i].offsetX + PAGE_WIDTH * 0.5));
      if (dist < minDist) {
        minDist = dist;
        nearest = slots[i];
      }
    }
    return nearest;
  }, []);

  const getFocusedSlot = useCallback((): PageSlot | null => {
    const slots = visibleSlotsRef.current;
    const fp = focusedPageRef.current;
    if (slots.length === 0) return null;
    if (!fp) return slots[0];
    return slots.find((s) => s.page.id === fp.id) ?? slots[0];
  }, []);

  // Selection & Non-Destructive Transform Helpers
  const applySelectionState = useCallback(
    (
      region: SelectionRegion | null,
      slotInfo?: {pageId: string; offsetX: number} | null
    ) => {
      activeSelectionRef.current = region;
      setActiveSelection(region);
      if (!region) {
        selectionSlotRef.current = null;
        engineRef.current?.setSelectionMask(null, 0, null);
        return;
      }
      const targetSlot =
        slotInfo ??
        selectionSlotRef.current ??
        (() => {
          const s = getFocusedSlot();
          return s ? {pageId: s.page.id, offsetX: s.offsetX} : null;
        })();
      selectionSlotRef.current = targetSlot;
      if (targetSlot) {
        engineRef.current?.setSelectionMask(
          targetSlot.pageId,
          targetSlot.offsetX,
          region
        );
      }
    },
    [getFocusedSlot]
  );

  const clearImageQueue = useCallback(() => {
    imageQueueRef.current = {
      items: [],
      total: 0,
      processed: 0,
      generation: imageQueueRef.current.generation + 1,
    };
  }, []);

  const commitActiveTransform = useCallback(
    (silent = false): SelectionRegion | null => {
      const currentSession = transformSessionRef.current;
      if (!currentSession) return activeSelectionRef.current;
      const targetCount = currentSession.targetLayerIds.length;
      const shouldAdvanceQueue =
        !silent &&
        currentSession.mode === 'image' &&
        imageQueueRef.current.items.length > 0;
      if (silent && currentSession.mode === 'image') {
        clearImageQueue();
      }
      const committed = engineRef.current?.commitSelectionTransform() ?? null;
      transformSessionRef.current = null;
      setTransformSession(null);
      setActiveTransformHandle(null);
      applySelectionState(committed, selectionSlotRef.current);
      requestRender();
      if (!silent) {
        const destPage =
          pagesRef.current.find(
            (p) => p.id === selectionSlotRef.current?.pageId
          ) ?? focusedPageRef.current;
        if (currentSession.mode === 'image') {
          if (!shouldAdvanceQueue) {
            const destLayer = destPage?.layers.find(
              (l) => l.id === currentSession.targetLayerIds[0]
            );
            showToast(
              `${destLayer?.name ?? '指定レイヤー'}へ画像を確定しました`
            );
          }
        } else if (currentSession.mode === 'paste') {
          const destLayer = destPage?.layers.find(
            (l) => l.id === currentSession.targetLayerIds[0]
          );
          showToast(
            `${destLayer?.name ?? '指定レイヤー'}へ貼り付けを確定しました`
          );
        } else if (targetCount > 1) {
          showToast(`${targetCount}枚のレイヤーに変形を反映しました`);
        }
      }
      if (shouldAdvanceQueue) {
        void startNextQueuedImageRef.current(imageQueueRef.current.generation);
      }
      return committed;
    },
    [applySelectionState, clearImageQueue, requestRender, showToast]
  );

  const cancelActiveTransform = useCallback(() => {
    const currentSession = transformSessionRef.current;
    if (!currentSession) return;
    const hasQueuedImages =
      currentSession.mode === 'image' && imageQueueRef.current.items.length > 0;
    const restored = engineRef.current?.cancelSelectionTransform() ?? null;
    transformSessionRef.current = null;
    setTransformSession(null);
    setActiveTransformHandle(null);
    applySelectionState(restored, selectionSlotRef.current);
    requestRender();
    if (hasQueuedImages) {
      void startNextQueuedImageRef.current(imageQueueRef.current.generation);
    }
  }, [applySelectionState, requestRender]);

  const clearActiveSelection = useCallback(() => {
    clearImageQueue();
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    setSelectionDraftScreenPoints(null);
    applySelectionState(null);
  }, [applySelectionState, clearImageQueue, commitActiveTransform]);

  // Switch focus to a visible page (e.g. tapping left/right page in spread mode)
  const focusVisiblePage = useCallback(
    (pageId: string) => {
      if (focusedPageRef.current?.id === pageId) return;
      const target = pagesRef.current.find((p) => p.id === pageId);
      if (!target) return;

      if (
        selectionSlotRef.current &&
        selectionSlotRef.current.pageId !== pageId
      ) {
        clearActiveSelection();
      }
      focusedPageRef.current = target;
      setFocusedPageId(target.id);
      syncLayerSelectionForPage(target);

      const nb = activeNotebookRef.current;
      if (nb && nb.lastOpenedPageId !== target.id) {
        const updatedNb = {...nb, lastOpenedPageId: target.id};
        activeNotebookRef.current = updatedNb;
        setNotebooks((prev) =>
          prev.map((item) => (item.id === updatedNb.id ? updatedNb : item))
        );
        void saveNotebook(updatedNb);
      }
      requestRender();
    },
    [clearActiveSelection, requestRender, syncLayerSelectionForPage]
  );

  // =========================================================================
  // Page Navigation, Infinite Append, TOC & Page Operations
  // =========================================================================
  const jumpToPage = useCallback(
    async (pageId: string, refitCamera = true) => {
      clearActiveSelection();
      const target = pagesRef.current.find((p) => p.id === pageId);
      const nb = activeNotebookRef.current;
      if (!target || !nb) return;

      focusedPageRef.current = target;
      setFocusedPageId(target.id);
      syncLayerSelectionForPage(target);

      const updatedNb = {...nb, lastOpenedPageId: target.id};
      activeNotebookRef.current = updatedNb;
      setNotebooks((prev) =>
        prev.map((item) => (item.id === updatedNb.id ? updatedNb : item))
      );
      void saveNotebook(updatedNb);

      const nextSlots = computeVisibleSlots(
        pagesRef.current,
        target.id,
        isSpreadModeRef.current,
        updatedNb.bindingDirection
      );
      visibleSlotsRef.current = nextSlots;
      await engineRef.current?.ensurePagesLoaded(
        updatedNb.id,
        nextSlots.map((s) => s.page.id)
      );
      if (refitCamera) {
        fitCameraToSlotCount(nextSlots.length);
      }
      requestRender();
    },
    [
      clearActiveSelection,
      fitCameraToSlotCount,
      requestRender,
      syncLayerSelectionForPage,
    ]
  );

  const appendPagesToActiveNotebook = useCallback(
    async (count: number): Promise<PageRecord[]> => {
      const nb = activeNotebookRef.current;
      if (!nb) return [];
      const created: PageRecord[] = [];
      for (let i = 0; i < count; i++) {
        created.push(createNewPage(nb.id, nb.defaultPaper));
      }
      await savePagesBatch(created);

      const nextPages = [...pagesRef.current, ...created];
      const nextNb: NotebookRecord = {
        ...nb,
        pageIds: nextPages.map((p) => p.id),
        lastOpenedPageId: created[0].id,
        updatedAt: Date.now(),
      };
      await saveNotebook(nextNb);

      pagesRef.current = nextPages;
      activeNotebookRef.current = nextNb;
      setPages(nextPages);
      setNotebooks((prev) =>
        prev
          .map((item) => (item.id === nextNb.id ? nextNb : item))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      );
      return created;
    },
    []
  );

  const handlePrevPage = useCallback(() => {
    const list = pagesRef.current;
    const fp = focusedPageRef.current;
    if (!fp || list.length === 0) return;
    const curIdx = Math.max(
      0,
      list.findIndex((p) => p.id === fp.id)
    );
    if (isSpreadModeRef.current) {
      const pairStart = Math.floor(curIdx / 2) * 2;
      if (pairStart <= 0) return;
      const target = list[Math.max(0, pairStart - 2)];
      if (target) void jumpToPage(target.id, true);
    } else {
      if (curIdx <= 0) return;
      const target = list[curIdx - 1];
      if (target) void jumpToPage(target.id, true);
    }
  }, [jumpToPage]);

  const handleNextPage = useCallback(() => {
    void (async () => {
      const list = pagesRef.current;
      const fp = focusedPageRef.current;
      if (!fp || list.length === 0) return;
      const curIdx = Math.max(
        0,
        list.findIndex((p) => p.id === fp.id)
      );

      if (isSpreadModeRef.current) {
        const pairStart = Math.floor(curIdx / 2) * 2;
        const nextPairStart = pairStart + 2;
        if (nextPairStart < list.length) {
          await jumpToPage(list[nextPairStart].id, true);
          return;
        }
        // Infinite flip in spread mode: if current spread had only 1 odd page, add 1 to pair it; otherwise add 2 for a fresh spread
        const hasRightCompanion = pairStart + 1 < list.length;
        const added = await appendPagesToActiveNotebook(
          hasRightCompanion ? 2 : 1
        );
        if (added[0]) {
          await jumpToPage(added[0].id, true);
          showToast(
            added.length === 2
              ? `新しい見開き（P.${pagesRef.current.length - 1}–${pagesRef.current.length}）を追加しました`
              : `新しいページ（P.${pagesRef.current.length}）を追加しました`
          );
        }
      } else {
        if (curIdx + 1 < list.length) {
          await jumpToPage(list[curIdx + 1].id, true);
          return;
        }
        const added = await appendPagesToActiveNotebook(1);
        if (added[0]) {
          await jumpToPage(added[0].id, true);
          showToast(`新しいページ（P.${pagesRef.current.length}）を追加しました`);
        }
      }
    })();
  }, [appendPagesToActiveNotebook, jumpToPage, showToast]);

  const handleToggleSpreadMode = useCallback(() => {
    const nb = activeNotebookRef.current;
    if (!nb) return;
    const nextPreferSingle = !nb.preferSinglePageInLandscape;
    const updatedNb: NotebookRecord = {
      ...nb,
      preferSinglePageInLandscape: nextPreferSingle,
    };
    activeNotebookRef.current = updatedNb;
    setNotebooks((prev) =>
      prev.map((item) => (item.id === updatedNb.id ? updatedNb : item))
    );
    void saveNotebook(updatedNb);
    showToast(
      nextPreferSingle
        ? '単ページ表示に固定しました'
        : '横向き見開き表示に切り替えました'
    );
  }, [showToast]);

  const handleUpdatePageMeta = useCallback(
    (
      pageId: string,
      patch: {title?: string; bookmarkColor?: BookmarkColor | null}
    ) => {
      const target = pagesRef.current.find((p) => p.id === pageId);
      if (!target) return;
      const updated: PageRecord = {
        ...target,
        ...(patch.title !== undefined ? {title: patch.title} : {}),
        ...(patch.bookmarkColor !== undefined
          ? {bookmarkColor: patch.bookmarkColor}
          : {}),
        updatedAt: Date.now(),
      };
      persistPageRecord(updated, false);
      requestRender();
    },
    [persistPageRecord, requestRender]
  );

  const handleInsertPageAt = useCallback(
    async (index: number) => {
      const nb = activeNotebookRef.current;
      if (!nb) return;
      clearActiveSelection();
      const clampedIdx = clamp(index, 0, pagesRef.current.length);
      const created = createNewPage(nb.id, nb.defaultPaper);
      await savePage(created);

      const nextPages = [
        ...pagesRef.current.slice(0, clampedIdx),
        created,
        ...pagesRef.current.slice(clampedIdx),
      ];
      const nextNb: NotebookRecord = {
        ...nb,
        pageIds: nextPages.map((p) => p.id),
        lastOpenedPageId: created.id,
        updatedAt: Date.now(),
      };
      await saveNotebook(nextNb);
      pagesRef.current = nextPages;
      activeNotebookRef.current = nextNb;
      setPages(nextPages);
      setNotebooks((prev) =>
        prev
          .map((item) => (item.id === nextNb.id ? nextNb : item))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      );
      await jumpToPage(created.id, true);
      showToast(`P.${clampedIdx + 1} に新しいページを挿入しました`);
    },
    [clearActiveSelection, jumpToPage, showToast]
  );

  const handleAppendPageFromToc = useCallback(async () => {
    clearActiveSelection();
    const added = await appendPagesToActiveNotebook(1);
    if (added[0]) {
      await jumpToPage(added[0].id, true);
      showToast(`P.${pagesRef.current.length} を末尾に追加しました`);
    }
  }, [appendPagesToActiveNotebook, clearActiveSelection, jumpToPage, showToast]);

  const handleDuplicatePage = useCallback(
    async (pageId: string) => {
      const nb = activeNotebookRef.current;
      const source = pagesRef.current.find((p) => p.id === pageId);
      if (!nb || !source) return;
      await engineRef.current?.flushDirtyTiles();
      const cloned = await duplicatePageInDb(source);
      const sourceIdx = pagesRef.current.findIndex((p) => p.id === pageId);
      const insertIdx = sourceIdx >= 0 ? sourceIdx + 1 : pagesRef.current.length;
      const nextPages = [
        ...pagesRef.current.slice(0, insertIdx),
        cloned,
        ...pagesRef.current.slice(insertIdx),
      ];
      const nextNb: NotebookRecord = {
        ...nb,
        pageIds: nextPages.map((p) => p.id),
        updatedAt: Date.now(),
      };
      await saveNotebook(nextNb);
      pagesRef.current = nextPages;
      activeNotebookRef.current = nextNb;
      setPages(nextPages);
      setNotebooks((prev) =>
        prev
          .map((item) => (item.id === nextNb.id ? nextNb : item))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      );
      await jumpToPage(cloned.id, true);
      showToast(`P.${sourceIdx + 1} を複製しました`);
    },
    [jumpToPage, showToast]
  );

  const handleReorderPage = useCallback(
    async (fromIndex: number, toIndex: number) => {
      const nb = activeNotebookRef.current;
      const cur = pagesRef.current;
      if (
        !nb ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= cur.length ||
        toIndex >= cur.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const nextPages = [...cur];
      const [moved] = nextPages.splice(fromIndex, 1);
      nextPages.splice(toIndex, 0, moved);
      const nextNb: NotebookRecord = {
        ...nb,
        pageIds: nextPages.map((p) => p.id),
        coverThumbnailDataUrl: nextPages[0]?.thumbnailDataUrl,
        updatedAt: Date.now(),
      };
      pagesRef.current = nextPages;
      activeNotebookRef.current = nextNb;
      setPages(nextPages);
      setNotebooks((prev) =>
        prev.map((item) => (item.id === nextNb.id ? nextNb : item))
      );
      await saveNotebook(nextNb);
      requestRender();
    },
    [requestRender]
  );

  const handleDeletePage = useCallback(
    async (pageId: string) => {
      const nb = activeNotebookRef.current;
      const cur = pagesRef.current;
      if (!nb || cur.length <= 1) {
        showToast('最低1ページが必要です');
        return;
      }
      const targetIdx = cur.findIndex((p) => p.id === pageId);
      if (targetIdx < 0) return;

      clearActiveSelection();
      engineRef.current?.removePageFromMemory(pageId);
      await deletePage(nb.id, pageId);

      const remaining = cur.filter((p) => p.id !== pageId);
      const fallback =
        remaining[Math.min(targetIdx, remaining.length - 1)] ?? remaining[0];
      const nextFocusedId =
        focusedPageRef.current?.id === pageId
          ? fallback.id
          : (focusedPageRef.current?.id ?? fallback.id);

      const nextNb: NotebookRecord = {
        ...nb,
        pageIds: remaining.map((p) => p.id),
        lastOpenedPageId: nextFocusedId,
        coverThumbnailDataUrl: remaining[0]?.thumbnailDataUrl,
        updatedAt: Date.now(),
      };
      await saveNotebook(nextNb);

      pagesRef.current = remaining;
      activeNotebookRef.current = nextNb;
      setPages(remaining);
      setNotebooks((prev) =>
        prev.map((item) => (item.id === nextNb.id ? nextNb : item))
      );

      await jumpToPage(nextFocusedId, true);
      showToast(`P.${targetIdx + 1} を削除しました`);
    },
    [clearActiveSelection, jumpToPage, showToast]
  );

  // =========================================================================
  // Notebook Bookshelf Operations
  // =========================================================================
  const handleSelectNotebook = useCallback(
    async (notebookId: string) => {
      if (activeNotebookRef.current?.id === notebookId) return;
      clearActiveSelection();
      setSelectionLayerScope('active');
      await engineRef.current?.flushDirtyTiles();
      if (focusedPageRef.current) {
        persistPageRecord(focusedPageRef.current, true);
      }
      const target = notebooksRef.current.find((n) => n.id === notebookId);
      if (!target) return;
      await openNotebookState(target);
    },
    [clearActiveSelection, openNotebookState, persistPageRecord]
  );

  const handleCreateNotebook = useCallback(
    async (options: {
      title: string;
      coverColor: string;
      bindingDirection: BindingDirection;
      defaultPaper: PaperStyle;
    }) => {
      clearActiveSelection();
      setSelectionLayerScope('active');
      await engineRef.current?.flushDirtyTiles();
      if (focusedPageRef.current) {
        persistPageRecord(focusedPageRef.current, true);
      }

      const created = createNewNotebook({
        title: options.title,
        coverColor: options.coverColor,
        bindingDirection: options.bindingDirection,
        defaultPaper: options.defaultPaper,
        initialPageCount: 2,
      });
      await saveNotebook(created.notebook);
      await savePagesBatch(created.pages);
      setNotebooks((prev) => [created.notebook, ...prev]);
      await openNotebookState(created.notebook, created.pages[0].id);
      showToast(`ノート「${created.notebook.title}」を作成しました`);
    },
    [clearActiveSelection, openNotebookState, persistPageRecord, showToast]
  );

  const handleUpdateNotebook = useCallback(
    (
      notebookId: string,
      patch: Partial<
        Pick<
          NotebookRecord,
          'title' | 'coverColor' | 'bindingDirection' | 'defaultPaper'
        >
      >
    ) => {
      const target = notebooksRef.current.find((n) => n.id === notebookId);
      if (!target) return;
      const updated: NotebookRecord = {
        ...target,
        ...patch,
        updatedAt: Date.now(),
      };
      if (activeNotebookRef.current?.id === notebookId) {
        activeNotebookRef.current = updated;
      }
      setNotebooks((prev) =>
        prev
          .map((item) => (item.id === updated.id ? updated : item))
          .sort((a, b) => b.updatedAt - a.updatedAt)
      );
      void saveNotebook(updated);
      requestRender();
      showToast('ノート設定を更新しました');
    },
    [requestRender, showToast]
  );

  const handleDuplicateNotebook = useCallback(
    async (notebookId: string) => {
      const source = notebooksRef.current.find((n) => n.id === notebookId);
      if (!source) return;
      if (activeNotebookRef.current?.id === notebookId) {
        await engineRef.current?.flushDirtyTiles();
        if (focusedPageRef.current) {
          persistPageRecord(focusedPageRef.current, true);
        }
      }
      const cloned = await duplicateNotebookInDb(
        source,
        `${source.title} のコピー`
      );
      setNotebooks((prev) => [cloned.notebook, ...prev]);
      showToast(`「${source.title}」を複製しました`);
    },
    [persistPageRecord, showToast]
  );

  const handleDeleteNotebook = useCallback(
    async (notebookId: string) => {
      if (activeNotebookRef.current?.id === notebookId) {
        clearActiveSelection();
        setSelectionLayerScope('active');
      }
      await deleteNotebook(notebookId);
      const remaining = notebooksRef.current.filter((n) => n.id !== notebookId);
      if (remaining.length === 0) {
        const created = createNewNotebook({
          title: 'マイノート',
          initialPageCount: 2,
        });
        await saveNotebook(created.notebook);
        await savePagesBatch(created.pages);
        setNotebooks([created.notebook]);
        await openNotebookState(created.notebook, created.pages[0].id);
      } else {
        setNotebooks(remaining);
        if (activeNotebookRef.current?.id === notebookId) {
          await openNotebookState(remaining[0]);
        }
      }
      showToast('ノートを削除しました');
    },
    [clearActiveSelection, openNotebookState, showToast]
  );

  // =========================================================================
  // Offline Device-to-Device Backup Export & Import (.shironote)
  // =========================================================================
  const triggerBlobDownload = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }, []);

  const flushActiveSnapshot = useCallback(async () => {
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    await engineRef.current?.flushDirtyTiles();
    if (focusedPageRef.current) {
      persistPageRecord(focusedPageRef.current, true);
    }
  }, [commitActiveTransform, persistPageRecord]);

  const buildCurrentSettingsPayload = useCallback((): BackupSettingsPayload => {
    return {
      shortcuts: shortcutsRef.current,
      dockPosition: dockPositionRef.current,
      stylusOnly: stylusOnlyModeRef.current,
      globalPressure: globalPressureRef.current,
      toolBrushProfiles: toolProfilesRef.current,
      historyLimit: historyLimitRef.current,
    };
  }, []);

  const handleExportAllBackup = useCallback(async () => {
    setIsExportingBackup(true);
    try {
      await flushActiveSnapshot();
      const result = await exportBackupArchive({
        scope: 'full',
        includeSettings: true,
        settings: buildCurrentSettingsPayload(),
      });
      triggerBlobDownload(result.blob, result.filename);
      showToast(
        `全 ${result.notebookCount} 冊（${result.pageCount} ページ）を書き出しました（${formatByteSize(result.totalBytes)}）`
      );
    } catch {
      showToast('バックアップの書き出しに失敗しました');
    } finally {
      setIsExportingBackup(false);
    }
  }, [
    buildCurrentSettingsPayload,
    flushActiveSnapshot,
    showToast,
    triggerBlobDownload,
  ]);

  const handleExportNotebookBackup = useCallback(
    async (notebookId: string) => {
      setIsExportingBackup(true);
      try {
        if (activeNotebookRef.current?.id === notebookId) {
          await flushActiveSnapshot();
        }
        const result = await exportBackupArchive({
          scope: 'notebook',
          targetNotebookId: notebookId,
          includeSettings: false,
        });
        triggerBlobDownload(result.blob, result.filename);
        showToast(
          `ノート（${result.pageCount} ページ）を書き出しました（${formatByteSize(result.totalBytes)}）`
        );
      } catch {
        showToast('ノートの書き出しに失敗しました');
      } finally {
        setIsExportingBackup(false);
      }
    },
    [flushActiveSnapshot, showToast, triggerBlobDownload]
  );

  const handleConfirmImportBackup = useCallback(
    async (
      file: File,
      _preview: BackupArchiveInspection,
      mode: RestoreMode,
      applySettings: boolean
    ) => {
      for (const timer of pageSaveTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      pageSaveTimersRef.current.clear();

      if (mode === 'merge') {
        await flushActiveSnapshot();
      }

      const existingNbIds = new Set(notebooksRef.current.map((n) => n.id));
      const existingPageIds = new Set(
        notebooksRef.current.flatMap((n) => n.pageIds)
      );
      const extracted = await extractBackupArchiveData(
        file,
        mode,
        existingNbIds,
        existingPageIds
      );
      await importNotebooksAndPages(
        extracted.notebooks,
        extracted.pages,
        extracted.tiles,
        mode
      );

      if (applySettings && extracted.settings) {
        const s = extracted.settings;
        if (s.shortcuts) {
          setShortcuts(s.shortcuts);
          saveShortcuts(s.shortcuts);
        }
        if (s.dockPosition) {
          setDockPosition(s.dockPosition);
          try {
            window.localStorage.setItem(DOCK_POS_STORAGE_KEY, s.dockPosition);
          } catch {
            // ignore
          }
        }
        if (typeof s.stylusOnly === 'boolean') {
          setStylusOnlyMode(s.stylusOnly);
          try {
            window.localStorage.setItem(
              STYLUS_ONLY_STORAGE_KEY,
              String(s.stylusOnly)
            );
          } catch {
            // ignore
          }
        }
        if (s.globalPressure) {
          setGlobalPressure(s.globalPressure);
          globalPressureRef.current = s.globalPressure;
          saveGlobalPressureToStorage(s.globalPressure);
        }
        if (s.historyLimit !== undefined) {
          const importedLimit = normalizeHistoryLimit(s.historyLimit);
          historyLimitRef.current = importedLimit;
          setHistoryLimit(importedLimit);
          saveHistoryLimitToStorage(importedLimit);
          engineRef.current?.setHistoryLimit(importedLimit);
        }
        if (s.toolBrushProfiles) {
          toolProfilesRef.current = s.toolBrushProfiles;
          saveToolProfilesToStorage(s.toolBrushProfiles);
          const curKey = getBrushProfileKey(
            activeToolRef.current,
            brushSettingsRef.current.penVariant
          );
          if (curKey) {
            const prof = s.toolBrushProfiles[curKey];
            setBrushSettings((prev) => ({
              ...prev,
              ...prof,
            }));
          }
        }
      }

      const refreshed = await listNotebooks();
      setNotebooks(refreshed);
      const firstImportedId = extracted.notebooks[0]?.id;
      const targetNb =
        refreshed.find((n) => n.id === firstImportedId) ?? refreshed[0];
      if (targetNb) {
        clearActiveSelection();
        setSelectionLayerScope('active');
        // Force fresh reload in engine
        await engineRef.current?.setNotebook('');
        await openNotebookState(targetNb);
      }

      const settingsSuffix =
        applySettings && extracted.settings ? '（設定も反映）' : '';
      showToast(
        mode === 'replace'
          ? `${extracted.notebooks.length} 冊のノートでデータを復元しました${settingsSuffix}`
          : `${extracted.notebooks.length} 冊のノートを追加取り込みしました${settingsSuffix}`
      );
    },
    [clearActiveSelection, flushActiveSnapshot, openNotebookState, showToast]
  );

  // =========================================================================
  // Page Export (Current Page / Current Spread / All Pages -> PNG / JPEG / PDF)
  // =========================================================================
  const handleRenderExportPreview = useCallback(
    (
      scope: NoteExportScope,
      includeBackground: boolean,
      includeGrid: boolean
    ): string => {
      const engine = engineRef.current;
      const fp = focusedPageRef.current;
      if (!engine || !fp) return '';
      if (scope === 'spread' && visibleSlotsRef.current.length >= 2) {
        const canvas = engine.renderSpreadToCanvas(visibleSlotsRef.current, {
          scale: 640 / (PAGE_WIDTH * 2),
          includeBackground,
          includeGrid,
        });
        return canvas.toDataURL('image/png');
      }
      const targetPage = scope === 'all' ? (pagesRef.current[0] ?? fp) : fp;
      const canvas = engine.renderPageToCanvas(targetPage, {
        scale: 480 / PAGE_WIDTH,
        includeBackground,
        includeGrid,
      });
      return canvas.toDataURL('image/png');
    },
    []
  );

  const handleExportNotePages = useCallback(
    async (options: {
      scope: NoteExportScope;
      format: NoteExportFormat;
      includeBackground: boolean;
      includeGrid: boolean;
    }) => {
      const engine = engineRef.current;
      const nb = activeNotebookRef.current;
      const fp = focusedPageRef.current;
      if (!engine || !nb || !fp) return;

      await engine.flushDirtyTiles();
      const result = await engine.exportNotebookPages({
        notebookId: nb.id,
        scope: options.scope,
        format: options.format,
        focusedPage: fp,
        visibleSlots: visibleSlotsRef.current,
        allPages: pagesRef.current,
        includeBackground: options.includeBackground,
        includeGrid: options.includeGrid,
      });

      const base = buildSafeExportBaseName(nb.title);
      const pageNum = Math.max(
        1,
        pagesRef.current.findIndex((p) => p.id === fp.id) + 1
      );

      for (let i = 0; i < result.files.length; i++) {
        const file = result.files[i];
        const scopeTag =
          options.scope === 'page'
            ? `-p${String(pageNum).padStart(3, '0')}`
            : options.scope === 'spread'
              ? `-spread`
              : `-all`;
        const filename = `${base}${scopeTag}${file.suffix}.${file.ext}`;
        triggerBlobDownload(file.blob, filename);
        if (result.files.length > 1 && i < result.files.length - 1) {
          await new Promise((r) => window.setTimeout(r, 180));
        }
      }

      // Restore visible pages into LRU cache after all-page export
      await engine.ensurePagesLoaded(
        nb.id,
        visibleSlotsRef.current.map((s) => s.page.id)
      );
      requestRender();

      const formatLabel = options.format.toUpperCase();
      showToast(
        options.scope === 'all'
          ? `全 ${result.pageCount} ページを ${formatLabel} で書き出しました`
          : options.scope === 'spread'
            ? `見開きページを ${formatLabel} で書き出しました`
            : `P.${pageNum} を ${formatLabel} で書き出しました`
      );
    },
    [requestRender, showToast, triggerBlobDownload]
  );

  // =========================================================================
  // Dynamic Per-Page Layer Mutations (1 to MAX_LAYERS = 8)
  // =========================================================================
  const updateFocusedPage = useCallback(
    (updater: (page: PageRecord) => PageRecord, updateThumb = true) => {
      const fp = focusedPageRef.current;
      if (!fp) return;
      const updated = updater(fp);
      focusedPageRef.current = updated;
      setPages((prev) => {
        const next = prev.map((p) => (p.id === updated.id ? updated : p));
        pagesRef.current = next;
        return next;
      });
      schedulePageSave(updated, updateThumb);
      requestRender();
    },
    [requestRender, schedulePageSave]
  );

  const updateFocusedPageLayers = useCallback(
    (updater: (layer: LayerConfig) => LayerConfig) => {
      updateFocusedPage(
        (page) => ({
          ...page,
          layers: page.layers.map(updater),
          updatedAt: Date.now(),
        }),
        true
      );
    },
    [updateFocusedPage]
  );

  const handleAddLayer = useCallback(() => {
    const page = focusedPageRef.current;
    if (!page) return;
    if (page.layers.length >= MAX_LAYERS) {
      showToast(`レイヤーは最大 ${MAX_LAYERS} 枚まで追加できます`);
      return;
    }
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    const newLayer = createNextLayer(page.layers);
    const activeIdx = page.layers.findIndex(
      (l) => l.id === activeLayerIdRef.current
    );
    const insertAt = activeIdx >= 0 ? activeIdx + 1 : page.layers.length;
    const nextLayers = reindexLayers([
      ...page.layers.slice(0, insertAt),
      newLayer,
      ...page.layers.slice(insertAt),
    ]);
    updateFocusedPage(
      (p) => ({...p, layers: nextLayers, updatedAt: Date.now()}),
      true
    );

    activeLayerIdRef.current = newLayer.id;
    setActiveLayerId(newLayer.id);
    if (!pasteTargetManuallySetRef.current) {
      pasteTargetLayerIdRef.current = newLayer.id;
      setPasteTargetLayerId(newLayer.id);
    }
    setSelectionCustomLayerIds((prev) =>
      prev.includes(newLayer.id) ? prev : [...prev, newLayer.id]
    );
    showToast(`${newLayer.name} を追加しました`);
  }, [commitActiveTransform, showToast, updateFocusedPage]);

  const handleDeleteLayer = useCallback(
    (id: LayerId) => {
      const page = focusedPageRef.current;
      const nb = activeNotebookRef.current;
      if (!page || !nb) return;
      if (page.layers.length <= MIN_LAYERS) {
        showToast('最低1枚のレイヤーが必要です');
        return;
      }
      const targetIdx = page.layers.findIndex((l) => l.id === id);
      if (targetIdx < 0) return;
      const target = page.layers[targetIdx];
      if (target.locked) {
        showToast(`${target.name} はロック中です（解除後に削除できます）`);
        return;
      }

      clearImageQueue();
      if (transformSessionRef.current) {
        cancelActiveTransform();
      }
      clearActiveSelection();

      const remaining = page.layers.filter((l) => l.id !== id);
      const nextLayers = reindexLayers(remaining);
      const fallbackLayer =
        nextLayers[Math.min(targetIdx, nextLayers.length - 1)] ?? nextLayers[0];

      engineRef.current?.deleteLayerTiles(page.id, id);
      void deletePageLayerTiles(nb.id, page.id, id);

      updateFocusedPage(
        (p) => ({...p, layers: nextLayers, updatedAt: Date.now()}),
        true
      );

      if (activeLayerIdRef.current === id && fallbackLayer) {
        activeLayerIdRef.current = fallbackLayer.id;
        setActiveLayerId(fallbackLayer.id);
      }

      if (pasteTargetLayerIdRef.current === id && fallbackLayer) {
        pasteTargetManuallySetRef.current = false;
        const nextPaste =
          (isLayerEditable(fallbackLayer)
            ? fallbackLayer
            : nextLayers.find((l) => isLayerEditable(l))) ?? fallbackLayer;
        pasteTargetLayerIdRef.current = nextPaste.id;
        setPasteTargetLayerId(nextPaste.id);
      }

      setSelectionCustomLayerIds((prev) => {
        const filtered = prev.filter((layerId) => layerId !== id);
        return filtered.length > 0
          ? filtered
          : fallbackLayer
            ? [fallbackLayer.id]
            : [];
      });

      showToast(`${target.name} を削除しました`);
    },
    [
      cancelActiveTransform,
      clearActiveSelection,
      clearImageQueue,
      showToast,
      updateFocusedPage,
    ]
  );

  const handleMoveLayer = useCallback(
    (id: LayerId, direction: 'up' | 'down') => {
      const page = focusedPageRef.current;
      if (!page) return;
      const idx = page.layers.findIndex((l) => l.id === id);
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (idx < 0 || targetIdx < 0 || targetIdx >= page.layers.length) return;

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const swapped = [...page.layers];
      const [moved] = swapped.splice(idx, 1);
      swapped.splice(targetIdx, 0, moved);
      const nextLayers = reindexLayers(swapped);
      updateFocusedPage(
        (p) => ({...p, layers: nextLayers, updatedAt: Date.now()}),
        true
      );
    },
    [commitActiveTransform, updateFocusedPage]
  );

  const handleHasLayerPixels = useCallback((id: LayerId): boolean => {
    const fp = focusedPageRef.current;
    if (!fp) return false;
    return engineRef.current?.hasLayerPixels(fp.id, id) ?? false;
  }, []);

  const handleToggleLayerVisibility = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      updateFocusedPageLayers((l) =>
        l.id === id ? {...l, visible: !l.visible} : l
      );
    },
    [commitActiveTransform, updateFocusedPageLayers]
  );

  const handleToggleLayerLock = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      updateFocusedPageLayers((l) =>
        l.id === id ? {...l, locked: !l.locked} : l
      );
    },
    [commitActiveTransform, updateFocusedPageLayers]
  );

  const handleChangeLayerOpacity = useCallback(
    (id: LayerId, opacity: number) => {
      updateFocusedPageLayers((l) => (l.id === id ? {...l, opacity} : l));
    },
    [updateFocusedPageLayers]
  );

  const handleRenameLayer = useCallback(
    (id: LayerId, newName: string) => {
      updateFocusedPageLayers((l) => (l.id === id ? {...l, name: newName} : l));
    },
    [updateFocusedPageLayers]
  );

  const handleClearLayer = useCallback(
    (id: LayerId) => {
      const fp = focusedPageRef.current;
      if (!fp) return;
      const targetLayer = fp.layers.find((l) => l.id === id);
      if (targetLayer?.locked) {
        showToast(`${targetLayer.name} はロック中です（解除後にクリアできます）`);
        return;
      }
      if (transformSessionRef.current) {
        clearImageQueue();
        cancelActiveTransform();
      }
      engineRef.current?.clearLayer(fp.id, id);
      requestRender();
      showToast('レイヤーの描画をクリアしました');
    },
    [cancelActiveTransform, clearImageQueue, requestRender, showToast]
  );

  const handleSelectLayer = useCallback(
    (id: LayerId) => {
      if (id !== activeLayerIdRef.current && transformSessionRef.current) {
        commitActiveTransform(true);
      }
      setActiveLayerId(id);
      if (!pasteTargetManuallySetRef.current) {
        const layerObj = focusedPageRef.current?.layers.find(
          (l) => l.id === id
        );
        if (layerObj && isLayerEditable(layerObj)) {
          pasteTargetLayerIdRef.current = id;
          setPasteTargetLayerId(id);
        }
      }
    },
    [commitActiveTransform]
  );

  const handleChangePasteTargetLayer = useCallback((id: LayerId) => {
    pasteTargetManuallySetRef.current = true;
    pasteTargetLayerIdRef.current = id;
    setPasteTargetLayerId(id);
  }, []);

  const handleClearClipboard = useCallback(() => {
    clipboardRef.current = null;
    setClipboard(null);
    pasteTargetManuallySetRef.current = false;
  }, []);

  const handleChangeSelectionLayerScope = useCallback(
    (scope: SelectionLayerScope) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      setSelectionLayerScope(scope);
      if (scope === 'custom') {
        const page = focusedPageRef.current;
        if (page) {
          const editable = resolveSelectionTargetLayerIds(
            page.layers,
            activeLayerIdRef.current,
            'custom',
            selectionCustomLayerIdsRef.current
          );
          if (editable.length === 0) {
            const visibleUnlocked = resolveSelectionTargetLayerIds(
              page.layers,
              activeLayerIdRef.current,
              'visible',
              selectionCustomLayerIdsRef.current
            );
            if (visibleUnlocked.length > 0) {
              setSelectionCustomLayerIds(visibleUnlocked);
            }
          }
        }
      }
    },
    [commitActiveTransform]
  );

  const handleToggleSelectionCustomLayer = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      setSelectionCustomLayerIds((prev) =>
        prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      );
    },
    [commitActiveTransform]
  );

  // =========================================================================
  // Selection Action Bar & Clipboard Operations
  // =========================================================================
  const ensureActiveLayerEditable = useCallback(
    (pageOverride?: PageRecord): boolean => {
      const page = pageOverride ?? focusedPageRef.current;
      if (!page) return false;
      const layer = page.layers.find((l) => l.id === activeLayerIdRef.current);
      if (!layer) return false;
      if (!layer.visible) {
        showToast(`${layer.name} は非表示です（表示ONで編集できます）`);
        return false;
      }
      if (layer.locked) {
        showToast(`${layer.name} はロック中です（ロック解除で編集できます）`);
        return false;
      }
      return true;
    },
    [showToast]
  );

  const resolveEditableSelectionTargets = useCallback((): LayerId[] => {
    const page = focusedPageRef.current;
    if (!page) return [];
    const scope = selectionLayerScopeRef.current;
    if (scope === 'active') {
      return ensureActiveLayerEditable(page) ? [activeLayerIdRef.current] : [];
    }
    const targets = resolveSelectionTargetLayerIds(
      page.layers,
      activeLayerIdRef.current,
      scope,
      selectionCustomLayerIdsRef.current
    );
    if (targets.length === 0) {
      showToast(
        scope === 'visible'
          ? '編集可能な表示レイヤーがありません（非表示・ロック中は保護）'
          : '反映先に編集可能なレイヤーがありません（非表示・ロック中は保護）'
      );
    }
    return targets;
  }, [ensureActiveLayerEditable, showToast]);

  const handleEnterTransform = useCallback(
    (mode: 'move' | 'duplicate' = 'move'): ActiveTransformSession | null => {
      const targets = resolveEditableSelectionTargets();
      if (targets.length === 0) return null;
      const engine = engineRef.current;
      const region = activeSelectionRef.current;
      const slot =
        selectionSlotRef.current ??
        (() => {
          const s = getFocusedSlot();
          return s ? {pageId: s.page.id, offsetX: s.offsetX} : null;
        })();
      if (!engine || !region || !slot) return null;

      const initialOffset =
        mode === 'duplicate'
          ? {
              x: 16 / Math.max(0.25, cameraRef.current.zoom),
              y: 16 / Math.max(0.25, cameraRef.current.zoom),
            }
          : undefined;

      const started = engine.beginSelectionTransform(
        slot.pageId,
        slot.offsetX,
        targets,
        region,
        mode,
        initialOffset
      );
      if (!started) return null;

      const session: ActiveTransformSession = {
        targetLayerIds: started.layerIds,
        sourceBounds: started.sourceBounds,
        originCenter: started.originCenter,
        initialCenter: {
          x: started.transform.centerX,
          y: started.transform.centerY,
        },
        transform: started.transform,
        mode,
      };
      transformSessionRef.current = session;
      setTransformSession(session);
      requestRender();

      if (mode === 'duplicate') {
        showToast(
          started.layerIds.length > 1
            ? `${started.layerIds.length}枚のレイヤーを複製しました（ドラッグで配置・確定）`
            : '選択範囲を複製しました（ドラッグで配置・確定）'
        );
      }
      return session;
    },
    [getFocusedSlot, requestRender, resolveEditableSelectionTargets, showToast]
  );

  const handleCopyOrCutSelection = useCallback(
    (mode: 'copy' | 'cut') => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const engine = engineRef.current;
      const nb = activeNotebookRef.current;
      const page = focusedPageRef.current;
      const region = activeSelectionRef.current;
      const slot =
        selectionSlotRef.current ??
        (() => {
          const s = getFocusedSlot();
          return s ? {pageId: s.page.id, offsetX: s.offsetX} : null;
        })();
      if (!engine || !nb || !page || !slot) return;
      if (!region) {
        showToast(
          mode === 'cut'
            ? '選択範囲を作成してから切り取ってください'
            : '選択範囲を作成してからコピーしてください'
        );
        return;
      }

      const targets = resolveEditableSelectionTargets();
      if (targets.length === 0) return;

      const extracted = engine.extractSelectionClipboard(
        slot.pageId,
        slot.offsetX,
        targets,
        page.layers,
        region,
        nb.id,
        mode
      );
      if (!extracted) {
        showToast('選択範囲に描画がありません');
        return;
      }

      clipboardRef.current = extracted;
      setClipboard(extracted);
      pasteTargetManuallySetRef.current = false;

      const activeLayerObj = page.layers.find(
        (l) => l.id === activeLayerIdRef.current
      );
      const defaultPasteLayer =
        (activeLayerObj && isLayerEditable(activeLayerObj)
          ? activeLayerObj
          : page.layers.find((l) => isLayerEditable(l))) ?? page.layers[0];
      if (defaultPasteLayer) {
        pasteTargetLayerIdRef.current = defaultPasteLayer.id;
        setPasteTargetLayerId(defaultPasteLayer.id);
      }

      if (mode === 'cut') {
        requestRender();
        showToast(
          extracted.sourceLayerCount > 1
            ? `${extracted.sourceLayerCount}層を統合して切り取りました`
            : '選択範囲を切り取りました'
        );
      } else {
        showToast(
          extracted.sourceLayerCount > 1
            ? `${extracted.sourceLayerCount}層を統合してコピーしました`
            : '選択範囲をコピーしました'
        );
      }
    },
    [
      commitActiveTransform,
      getFocusedSlot,
      requestRender,
      resolveEditableSelectionTargets,
      showToast,
    ]
  );

  const handleCopySelection = useCallback(() => {
    handleCopyOrCutSelection('copy');
  }, [handleCopyOrCutSelection]);

  const handleCutSelection = useCallback(() => {
    handleCopyOrCutSelection('cut');
  }, [handleCopyOrCutSelection]);

  const handlePasteFromClipboard = useCallback(
    (explicitLayerId?: LayerId) => {
      const clip = clipboardRef.current;
      const slot = getFocusedSlot();
      const engine = engineRef.current;
      if (!slot || !engine) return;
      if (!clip) {
        showToast('クリップボードが空です');
        return;
      }

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }

      const page = slot.page;
      const targetId = explicitLayerId ?? pasteTargetLayerIdRef.current;
      const targetLayer =
        page.layers.find((l) => l.id === targetId) ??
        page.layers.find((l) => isLayerEditable(l)) ??
        page.layers[0];
      if (!targetLayer) return;
      if (!targetLayer.visible) {
        showToast(
          `${targetLayer.name} は非表示です（貼り付け先を変更してください）`
        );
        return;
      }
      if (targetLayer.locked) {
        showToast(
          `${targetLayer.name} はロック中です（貼り付け先を変更してください）`
        );
        return;
      }

      const cam = cameraRef.current;
      const {vw, vh} = viewportRef.current;
      let pasteCenterWorld: Point2D = {
        x: slot.offsetX + PAGE_WIDTH * 0.5,
        y: PAGE_HEIGHT * 0.5,
      };

      if (clip.sourcePageId === page.id) {
        const originWorldX = clip.originCenter.x + slot.offsetX;
        const originWorldY = clip.originCenter.y;
        const originScreen = worldToScreen(
          originWorldX,
          originWorldY,
          vw,
          vh,
          cam
        );
        const margin = 40;
        const isOriginVisible =
          originScreen.x >= margin &&
          originScreen.x <= vw - margin &&
          originScreen.y >= margin &&
          originScreen.y <= vh - margin;

        if (isOriginVisible) {
          if (clip.wasCut) {
            pasteCenterWorld = {x: originWorldX, y: originWorldY};
          } else {
            const offsetWorld = 16 / Math.max(0.25, cam.zoom);
            pasteCenterWorld = {
              x: originWorldX + offsetWorld,
              y: originWorldY + offsetWorld,
            };
          }
        }
      }

      const started = engine.beginPasteTransform(
        page.id,
        slot.offsetX,
        targetLayer.id,
        clip,
        pasteCenterWorld
      );
      if (!started) return;

      activeLayerIdRef.current = targetLayer.id;
      setActiveLayerId(targetLayer.id);
      pasteTargetLayerIdRef.current = targetLayer.id;
      setPasteTargetLayerId(targetLayer.id);

      selectionSlotRef.current = {pageId: page.id, offsetX: slot.offsetX};
      activeSelectionRef.current = started.baseRegion;
      setActiveSelection(started.baseRegion);

      const session: ActiveTransformSession = {
        targetLayerIds: started.layerIds,
        sourceBounds: started.sourceBounds,
        originCenter: started.originCenter,
        initialCenter: {...pasteCenterWorld},
        transform: started.transform,
        mode: 'paste',
      };
      transformSessionRef.current = session;
      setTransformSession(session);
      requestRender();
      showToast(`${targetLayer.name}へペーストしました（位置調整後に確定）`);
    },
    [commitActiveTransform, getFocusedSlot, requestRender, showToast]
  );

  // =========================================================================
  // Per-Layer Image Insertion Queue & Drag-and-Drop
  // =========================================================================
  const startNextQueuedImage = useCallback(
    async (expectedGen: number) => {
      while (imageQueueRef.current.generation === expectedGen) {
        const nextItem = imageQueueRef.current.items.shift();
        if (!nextItem) {
          imageQueueRef.current.total = 0;
          imageQueueRef.current.processed = 0;
          return;
        }

        const page =
          pagesRef.current.find((p) => p.id === nextItem.targetPageId) ??
          focusedPageRef.current;
        const engine = engineRef.current;
        if (!page || !engine) {
          clearImageQueue();
          return;
        }

        const targetLayer = page.layers.find(
          (l) => l.id === nextItem.targetLayerId
        );
        if (!targetLayer || !isLayerEditable(targetLayer)) {
          imageQueueRef.current.processed += 1;
          showToast(
            targetLayer && !targetLayer.visible
              ? `${targetLayer.name} は非表示のためスキップしました`
              : `${targetLayer?.name ?? '指定レイヤー'} はロック中のためスキップしました`
          );
          continue;
        }

        let decoded;
        try {
          decoded = await decodeImageFileToCanvas(nextItem.file, 2400);
        } catch {
          if (imageQueueRef.current.generation !== expectedGen) return;
          imageQueueRef.current.processed += 1;
          showToast(`画像を読み込めませんでした（${nextItem.file.name}）`);
          continue;
        }

        if (imageQueueRef.current.generation !== expectedGen) return;

        const currentEngine = engineRef.current;
        const freshSlot =
          visibleSlotsRef.current.find((s) => s.page.id === nextItem.targetPageId) ??
          getFocusedSlot();
        if (!freshSlot || !currentEngine) {
          clearImageQueue();
          return;
        }

        const freshLayer = freshSlot.page.layers.find(
          (l) => l.id === nextItem.targetLayerId
        );
        if (!freshLayer || !isLayerEditable(freshLayer)) {
          imageQueueRef.current.processed += 1;
          continue;
        }

        const cam = cameraRef.current;
        const {vw, vh} = viewportRef.current;
        const fitRaw = computeAutoFitWorldSize(
          decoded.naturalWidth,
          decoded.naturalHeight,
          vw,
          vh,
          cam.zoom,
          0.7
        );
        // Also clamp nicely within single page dimensions
        const pageFitScale = Math.min(
          1,
          (PAGE_WIDTH * 0.85) / Math.max(1, fitRaw.worldWidth),
          (PAGE_HEIGHT * 0.85) / Math.max(1, fitRaw.worldHeight)
        );
        const worldWidth = fitRaw.worldWidth * pageFitScale;
        const worldHeight = fitRaw.worldHeight * pageFitScale;

        const centerWorld: Point2D = nextItem.dropWorld
          ? {...nextItem.dropWorld}
          : {
              x: freshSlot.offsetX + PAGE_WIDTH * 0.5,
              y: PAGE_HEIGHT * 0.5,
            };
        const initialRotation = normalizeAngleRad(-cam.rotation);

        const started = currentEngine.beginImageInsertTransform(
          freshSlot.page.id,
          freshSlot.offsetX,
          freshLayer.id,
          decoded.canvas,
          worldWidth,
          worldHeight,
          centerWorld,
          initialRotation
        );
        if (!started) {
          imageQueueRef.current.processed += 1;
          continue;
        }

        imageQueueRef.current.processed += 1;
        const queueIndex = imageQueueRef.current.processed;
        const queueTotal = Math.max(queueIndex, imageQueueRef.current.total);

        activeLayerIdRef.current = freshLayer.id;
        setActiveLayerId(freshLayer.id);
        setActivePopover(null);

        selectionSlotRef.current = {
          pageId: freshSlot.page.id,
          offsetX: freshSlot.offsetX,
        };
        activeSelectionRef.current = started.baseRegion;
        setActiveSelection(started.baseRegion);

        const session: ActiveTransformSession = {
          targetLayerIds: started.layerIds,
          sourceBounds: started.sourceBounds,
          originCenter: started.originCenter,
          initialCenter: {...centerWorld},
          initialRotation,
          transform: started.transform,
          mode: 'image',
          queueIndex: queueTotal > 1 ? queueIndex : undefined,
          queueTotal: queueTotal > 1 ? queueTotal : undefined,
        };
        transformSessionRef.current = session;
        setTransformSession(session);
        requestRender();

        if (queueTotal > 1) {
          showToast(
            `${freshLayer.name}へ画像を配置（${queueIndex}/${queueTotal}・調整後に確定）`
          );
        } else {
          showToast(
            `${freshLayer.name}へ画像を挿入しました（位置・サイズ調整後に確定）`
          );
        }
        return;
      }
    },
    [clearImageQueue, getFocusedSlot, requestRender, showToast]
  );
  startNextQueuedImageRef.current = startNextQueuedImage;

  const enqueueImageFiles = useCallback(
    (
      files: FileList | readonly File[],
      targetLayerId: LayerId,
      dropWorld?: Point2D
    ) => {
      const slot = dropWorld
        ? (resolveSlotAtWorld(dropWorld) ?? getFocusedSlot())
        : getFocusedSlot();
      if (!slot) return;
      if (slot.page.id !== focusedPageRef.current?.id) {
        focusVisiblePage(slot.page.id);
      }

      const {valid, skippedCount} = extractImageFilesFromList(files);
      if (valid.length === 0) {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          if (f && f.name.toLowerCase().endsWith('.shironote')) {
            setPendingImportFile(f);
            setShowDataTransferModal(true);
            return;
          }
        }
        showToast(
          '対応していないファイル形式です（PNG / JPEG / WebP 等の画像や .shironote に対応）'
        );
        return;
      }

      const targetLayer =
        slot.page.layers.find((l) => l.id === targetLayerId) ??
        slot.page.layers[0];
      if (!targetLayer) return;
      if (!targetLayer.visible) {
        showToast(
          `${targetLayer.name} は非表示です（表示ONで画像を挿入できます）`
        );
        return;
      }
      if (targetLayer.locked) {
        showToast(
          `${targetLayer.name} はロック中です（ロック解除で画像を挿入できます）`
        );
        return;
      }

      if (skippedCount > 0) {
        showToast(`画像以外のファイル ${skippedCount} 件を除外しました`);
      }

      const newItems: QueuedImageItem[] = valid.map((file, idx) => {
        let itemDropWorld = dropWorld;
        if (dropWorld && idx > 0) {
          const stepWorld = (18 * idx) / Math.max(0.25, cameraRef.current.zoom);
          itemDropWorld = {
            x: dropWorld.x + stepWorld,
            y: dropWorld.y + stepWorld,
          };
        }
        return {
          file,
          targetLayerId: targetLayer.id,
          targetPageId: slot.page.id,
          slotOffsetX: slot.offsetX,
          dropWorld: itemDropWorld,
        };
      });

      if (transformSessionRef.current?.mode === 'image') {
        imageQueueRef.current.items.push(...newItems);
        imageQueueRef.current.total =
          Math.max(1, imageQueueRef.current.total) + newItems.length;
        const cur = transformSessionRef.current;
        if (cur) {
          const updatedSession: ActiveTransformSession = {
            ...cur,
            queueIndex: cur.queueIndex ?? imageQueueRef.current.processed,
            queueTotal: imageQueueRef.current.total,
          };
          transformSessionRef.current = updatedSession;
          setTransformSession(updatedSession);
        }
        showToast(`挿入待ちキューに ${newItems.length} 枚追加しました`);
        return;
      }

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }

      const nextGen = imageQueueRef.current.generation + 1;
      imageQueueRef.current = {
        items: newItems,
        total: newItems.length,
        processed: 0,
        generation: nextGen,
      };
      void startNextQueuedImage(nextGen);
    },
    [
      commitActiveTransform,
      focusVisiblePage,
      getFocusedSlot,
      resolveSlotAtWorld,
      showToast,
      startNextQueuedImage,
    ]
  );

  const handleRequestInsertImage = useCallback(
    (layerId: LayerId) => {
      const page = focusedPageRef.current;
      if (!page) return;
      const targetLayer = page.layers.find((l) => l.id === layerId);
      if (!targetLayer) return;
      if (!targetLayer.visible) {
        showToast(
          `${targetLayer.name} は非表示です（表示ONで画像を挿入できます）`
        );
        return;
      }
      if (targetLayer.locked) {
        showToast(
          `${targetLayer.name} はロック中です（ロック解除で画像を挿入できます）`
        );
        return;
      }
      pendingImageTargetLayerRef.current = layerId;
      const input = imageFileInputRef.current;
      if (input) {
        input.value = '';
        input.click();
      }
    },
    [showToast]
  );

  const handleImageFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      const fileArray = Array.from(files);
      e.target.value = '';
      enqueueImageFiles(fileArray, pendingImageTargetLayerRef.current);
    },
    [enqueueImageFiles]
  );

  const handleDropImagesOnLayer = useCallback(
    (layerId: LayerId, files: FileList | File[]) => {
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
      enqueueImageFiles(files, layerId);
    },
    [enqueueImageFiles]
  );

  const handleAbortImageQueue = useCallback(() => {
    const remaining = imageQueueRef.current.items.length;
    clearImageQueue();
    if (transformSessionRef.current?.mode === 'image') {
      cancelActiveTransform();
    }
    showToast(
      remaining > 0
        ? `残りの画像挿入（計 ${remaining + 1} 枚）を中止しました`
        : '画像挿入を中止しました'
    );
  }, [cancelActiveTransform, clearImageQueue, showToast]);

  const isFileDragEvent = useCallback((e: React.DragEvent): boolean => {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
  }, []);

  const handleCanvasDragEnter = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      canvasDragDepthRef.current += 1;
      if (canvasDragDepthRef.current === 1) {
        setIsCanvasDragOver(true);
      }
    },
    [isFileDragEvent]
  );

  const handleCanvasDragOver = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    [isFileDragEvent]
  );

  const handleCanvasDragLeave = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      canvasDragDepthRef.current = Math.max(0, canvasDragDepthRef.current - 1);
      if (canvasDragDepthRef.current === 0) {
        setIsCanvasDragOver(false);
      }
    },
    [isFileDragEvent]
  );

  const handleCanvasDrop = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      const dropWorld = screenToWorld(
        e.clientX,
        e.clientY,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      enqueueImageFiles(files, activeLayerIdRef.current, dropWorld);
    },
    [enqueueImageFiles, isFileDragEvent]
  );

  useEffect(() => {
    if (isOverlayBlocking) {
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
    }
  }, [isOverlayBlocking]);

  useEffect(() => {
    const resetDragOverlay = () => {
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
    };
    window.addEventListener('blur', resetDragOverlay);
    return () => {
      window.removeEventListener('blur', resetDragOverlay);
    };
  }, []);

  const handleFillSelection = useCallback(() => {
    if (!ensureActiveLayerEditable()) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    const slot =
      selectionSlotRef.current ??
      (() => {
        const s = getFocusedSlot();
        return s ? {pageId: s.page.id, offsetX: s.offsetX} : null;
      })();
    if (!engine || !region || !slot) return;
    engine.fillSelection(
      slot.pageId,
      slot.offsetX,
      activeLayerIdRef.current,
      region,
      brushSettingsRef.current.color,
      brushSettingsRef.current.opacity
    );
    requestRender();
    const activeLayer = focusedPageRef.current?.layers.find(
      (l) => l.id === activeLayerIdRef.current
    );
    showToast(
      selectionLayerScopeRef.current !== 'active'
        ? `${activeLayer?.name ?? '現在のレイヤー'}を塗りつぶしました（塗りは現在のみ）`
        : '選択範囲を塗りつぶしました'
    );
  }, [ensureActiveLayerEditable, getFocusedSlot, requestRender, showToast]);

  const handleClearSelectionPixels = useCallback(() => {
    const targets = resolveEditableSelectionTargets();
    if (targets.length === 0) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    const slot =
      selectionSlotRef.current ??
      (() => {
        const s = getFocusedSlot();
        return s ? {pageId: s.page.id, offsetX: s.offsetX} : null;
      })();
    if (!engine || !region || !slot) return;
    if (transformSessionRef.current) {
      cancelActiveTransform();
    }
    engine.clearSelection(slot.pageId, slot.offsetX, targets, region);
    requestRender();
    showToast(
      targets.length > 1
        ? `${targets.length}枚のレイヤーの選択範囲内を消去しました`
        : '選択範囲内を消去しました'
    );
  }, [
    cancelActiveTransform,
    getFocusedSlot,
    requestRender,
    resolveEditableSelectionTargets,
    showToast,
  ]);

  const handleFlipHorizontalInstant = useCallback(() => {
    const targets = resolveEditableSelectionTargets();
    if (targets.length === 0) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    const slot =
      selectionSlotRef.current ??
      (() => {
        const s = getFocusedSlot();
        return s ? {pageId: s.page.id, offsetX: s.offsetX} : null;
      })();
    if (!engine || !region || !slot) return;
    const nextRegion = engine.flipSelectionInstant(
      slot.pageId,
      slot.offsetX,
      targets,
      region,
      'horizontal'
    );
    if (nextRegion) {
      applySelectionState(nextRegion, slot);
      requestRender();
      showToast(
        targets.length > 1
          ? `${targets.length}枚のレイヤーを左右反転しました`
          : '選択範囲を左右反転しました'
      );
    }
  }, [
    applySelectionState,
    getFocusedSlot,
    requestRender,
    resolveEditableSelectionTargets,
    showToast,
  ]);

  const handleFlipTransformAxis = useCallback(
    (axis: 'x' | 'y') => {
      const session = transformSessionRef.current;
      const engine = engineRef.current;
      if (!session || !engine) return;
      const nextTransform: SelectionTransform = {
        ...session.transform,
        flipX: axis === 'x' ? !session.transform.flipX : session.transform.flipX,
        flipY: axis === 'y' ? !session.transform.flipY : session.transform.flipY,
      };
      const nextSession: ActiveTransformSession = {
        ...session,
        transform: nextTransform,
      };
      transformSessionRef.current = nextSession;
      setTransformSession(nextSession);
      engine.updateSelectionTransform(nextTransform);
      requestRender();
    },
    [requestRender]
  );

  const handleResetTransform = useCallback(() => {
    const session = transformSessionRef.current;
    const engine = engineRef.current;
    if (!session || !engine) return;
    const identity = createIdentityTransform(session.sourceBounds);
    if (session.initialCenter) {
      identity.centerX = session.initialCenter.x;
      identity.centerY = session.initialCenter.y;
    }
    if (typeof session.initialRotation === 'number') {
      identity.rotation = session.initialRotation;
    }
    const nextSession: ActiveTransformSession = {
      ...session,
      transform: identity,
    };
    transformSessionRef.current = nextSession;
    setTransformSession(nextSession);
    engine.updateSelectionTransform(identity);
    requestRender();
  }, [requestRender]);

  // Interactive Transform Gizmo Drag
  const handleStartTransformHandle = useCallback(
    (
      handle: TransformHandleId,
      e: React.PointerEvent,
      explicitSession?: ActiveTransformSession
    ) => {
      e.stopPropagation();
      e.preventDefault();
      const session = explicitSession ?? transformSessionRef.current;
      if (!session) return;

      const pointerId = e.pointerId;
      const startWorld = screenToWorld(
        e.clientX,
        e.clientY,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      const initialTransform: SelectionTransform = {...session.transform};
      const originHalfW = Math.max(
        1,
        (session.sourceBounds.maxX - session.sourceBounds.minX) * 0.5
      );
      const originHalfH = Math.max(
        1,
        (session.sourceBounds.maxY - session.sourceBounds.minY) * 0.5
      );
      const startAngle = Math.atan2(
        startWorld.y - initialTransform.centerY,
        startWorld.x - initialTransform.centerX
      );

      setActiveTransformHandle(handle);
      setIsActivelyDrawing(true);

      const onWindowMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const curSession = transformSessionRef.current;
        const engine = engineRef.current;
        if (!curSession || !engine) return;

        const curWorld = screenToWorld(
          ev.clientX,
          ev.clientY,
          viewportRef.current.vw,
          viewportRef.current.vh,
          cameraRef.current
        );

        let nextTransform: SelectionTransform = {...initialTransform};

        if (handle === 'move') {
          nextTransform.centerX =
            initialTransform.centerX + (curWorld.x - startWorld.x);
          nextTransform.centerY =
            initialTransform.centerY + (curWorld.y - startWorld.y);
        } else if (handle === 'rotate') {
          const curAngle = Math.atan2(
            curWorld.y - initialTransform.centerY,
            curWorld.x - initialTransform.centerX
          );
          let nextRot = normalizeAngleRad(
            initialTransform.rotation + (curAngle - startAngle)
          );
          if (ev.shiftKey) {
            const snap = degToRad(15);
            nextRot = normalizeAngleRad(Math.round(nextRot / snap) * snap);
          }
          nextTransform.rotation = nextRot;
        } else {
          const signX =
            handle === 'w' || handle === 'nw' || handle === 'sw'
              ? -1
              : handle === 'e' || handle === 'ne' || handle === 'se'
                ? 1
                : 0;
          const signY =
            handle === 'n' || handle === 'nw' || handle === 'ne'
              ? -1
              : handle === 's' || handle === 'sw' || handle === 'se'
                ? 1
                : 0;

          const halfW0 = originHalfW * initialTransform.scaleX;
          const halfH0 = originHalfH * initialTransform.scaleY;
          const anchorLocalX = -signX * halfW0;
          const anchorLocalY = -signY * halfH0;

          const pLocal = worldDeltaToLocalAxes(
            {
              x: curWorld.x - initialTransform.centerX,
              y: curWorld.y - initialTransform.centerY,
            },
            initialTransform.rotation
          );

          let nextScaleX = initialTransform.scaleX;
          let nextScaleY = initialTransform.scaleY;

          if (signX !== 0) {
            const newW = Math.max(4, (pLocal.x - anchorLocalX) * signX);
            nextScaleX = clamp(newW / (originHalfW * 2), 0.05, 16);
          }
          if (signY !== 0) {
            const newH = Math.max(4, (pLocal.y - anchorLocalY) * signY);
            nextScaleY = clamp(newH / (originHalfH * 2), 0.05, 16);
          }

          if (signX !== 0 && signY !== 0 && !ev.shiftKey) {
            const ratioX = nextScaleX / Math.max(0.01, initialTransform.scaleX);
            const ratioY = nextScaleY / Math.max(0.01, initialTransform.scaleY);
            const uniformRatio =
              Math.abs(ratioX - 1) >= Math.abs(ratioY - 1) ? ratioX : ratioY;
            nextScaleX = clamp(
              initialTransform.scaleX * uniformRatio,
              0.05,
              16
            );
            nextScaleY = clamp(
              initialTransform.scaleY * uniformRatio,
              0.05,
              16
            );
          }

          const newHalfW = originHalfW * nextScaleX;
          const newHalfH = originHalfH * nextScaleY;
          const shiftLocalX = signX !== 0 ? anchorLocalX + signX * newHalfW : 0;
          const shiftLocalY = signY !== 0 ? anchorLocalY + signY * newHalfH : 0;

          const cos = Math.cos(initialTransform.rotation);
          const sin = Math.sin(initialTransform.rotation);
          nextTransform.scaleX = nextScaleX;
          nextTransform.scaleY = nextScaleY;
          nextTransform.centerX =
            initialTransform.centerX + (shiftLocalX * cos - shiftLocalY * sin);
          nextTransform.centerY =
            initialTransform.centerY + (shiftLocalX * sin + shiftLocalY * cos);
        }

        const updatedSession: ActiveTransformSession = {
          ...curSession,
          transform: nextTransform,
        };
        transformSessionRef.current = updatedSession;
        setTransformSession(updatedSession);
        engine.updateSelectionTransform(nextTransform);
        requestRender();
      };

      const onWindowUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        window.removeEventListener('pointermove', onWindowMove);
        window.removeEventListener('pointerup', onWindowUp);
        window.removeEventListener('pointercancel', onWindowUp);
        setActiveTransformHandle(null);
        setIsActivelyDrawing(false);
      };

      window.addEventListener('pointermove', onWindowMove);
      window.addEventListener('pointerup', onWindowUp);
      window.addEventListener('pointercancel', onWindowUp);
    },
    [requestRender]
  );

  // Per-Page Background Color & Ruling Lines
  const handleChangeBackgroundColor = useCallback(
    (color: string) => {
      updateFocusedPage(
        (page) => ({...page, backgroundColor: color, updatedAt: Date.now()}),
        true
      );
    },
    [updateFocusedPage]
  );

  const handleUpdatePageGrid = useCallback(
    (partial: Partial<BoardGridSettings>) => {
      updateFocusedPage((page) => {
        const currentGrid = resolveBoardGridSettings(page.grid);
        const nextGrid = resolveBoardGridSettings({...currentGrid, ...partial});
        return {...page, grid: nextGrid, updatedAt: Date.now()};
      }, true);
    },
    [updateFocusedPage]
  );

  const handleChangeDockPosition = useCallback((pos: DockPosition) => {
    dockPositionRef.current = pos;
    setDockPosition(pos);
    try {
      window.localStorage.setItem(DOCK_POS_STORAGE_KEY, pos);
    } catch {
      // ignore storage errors
    }
  }, []);

  // Tool switching with per-tool size & opacity recall
  const handleSelectTool = useCallback(
    (tool: ToolType, keepPopoverOpen = false) => {
      if (tool !== 'select' && transformSessionRef.current) {
        clearImageQueue();
        commitActiveTransform();
      }
      setActiveTool(tool);
      if (
        tool === 'pen' ||
        tool === 'watercolor' ||
        tool === 'oil' ||
        tool === 'spray' ||
        tool === 'fill' ||
        tool === 'select'
      ) {
        if (tool !== 'select') {
          lastColorToolRef.current = tool;
        }
        setLastCreativeTool(tool);
      }
      const profileKey = getBrushProfileKey(
        tool,
        brushSettingsRef.current.penVariant
      );
      if (profileKey) {
        const prof = toolProfilesRef.current[profileKey];
        setBrushSettings((prev) => ({
          ...prev,
          size: prof.size,
          opacity: prof.opacity,
          smoothing: prof.smoothing,
          pressureEnabled: prof.pressureEnabled,
          pressureSizeEnabled: prof.pressureSizeEnabled,
          pressureMinSize: prof.pressureMinSize,
          pressureOpacityEnabled: prof.pressureOpacityEnabled,
          pressureMinOpacity: prof.pressureMinOpacity,
          taperEnabled: prof.taperEnabled,
          taperStrength: prof.taperStrength,
          ...(prof.pencilHardness !== undefined
            ? {pencilHardness: prof.pencilHardness}
            : {}),
          ...(prof.pencilGrain !== undefined
            ? {pencilGrain: prof.pencilGrain}
            : {}),
          ...(prof.pencilTiltEnabled !== undefined
            ? {pencilTiltEnabled: prof.pencilTiltEnabled}
            : {}),
        }));
      }
      if (tool === 'hand') {
        setActivePopover(null);
      } else if (keepPopoverOpen) {
        setActivePopover('tool');
      } else {
        setActivePopover((prev) => {
          if (prev !== null) {
            return 'tool';
          }
          if (tool === 'fill' || tool === 'select') {
            return 'tool';
          }
          return null;
        });
      }
    },
    [clearImageQueue, commitActiveTransform]
  );

  const performEyedropperPick = useCallback(
    (clientX: number, clientY: number, preserveActiveTool = false) => {
      const engine = engineRef.current;
      if (!engine) return;

      const worldPos = screenToWorld(
        clientX,
        clientY,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      const slot = resolveSlotAtWorld(worldPos);
      if (!slot) return;
      if (slot.page.id !== focusedPageRef.current?.id) {
        focusVisiblePage(slot.page.id);
      }

      const picked = engine.pickColorAt(
        slot.page.id,
        slot.offsetX,
        worldPos,
        brushSettingsRef.current.eyedropperSource,
        activeLayerIdRef.current,
        slot.page.layers,
        slot.page.backgroundColor
      );

      if (!picked) {
        showToast('選択レイヤーに色がありません');
        return;
      }

      if (preserveActiveTool) {
        setBrushSettings((prev) => ({
          ...prev,
          color: picked,
        }));
      } else {
        const returnTool = lastColorToolRef.current;
        const returnKey = getBrushProfileKey(
          returnTool,
          brushSettingsRef.current.penVariant
        );
        const prof = returnKey ? toolProfilesRef.current[returnKey] : null;
        setBrushSettings((prev) =>
          prof
            ? {
                ...prev,
                color: picked,
                ...prof,
              }
            : {
                ...prev,
                color: picked,
              }
        );
        setActiveTool(returnTool);
      }
      showToast(`${picked.toUpperCase()} を取得しました`, picked);
    },
    [focusVisiblePage, resolveSlotAtWorld, showToast]
  );

  const performInstantEyedropperAtCursor = useCallback(() => {
    const cursor = lastCursorRef.current;
    if (cursor.insideCanvas) {
      performEyedropperPick(cursor.x, cursor.y, true);
    } else {
      handleSelectTool('eyedropper');
      showToast('用紙上で押すとクリック不要で色を即取得できます');
    }
  }, [handleSelectTool, performEyedropperPick, showToast]);

  const handleUpdateShortcut = useCallback(
    (actionId: ShortcutActionId, binding: KeyBinding) => {
      setShortcuts((prev) => {
        const next: ShortcutMap = {...prev};
        const conflictId = findConflictingAction(prev, binding, actionId);
        if (conflictId) {
          next[conflictId] = {...prev[actionId]};
        }
        next[actionId] = binding;
        saveShortcuts(next);
        return next;
      });
    },
    []
  );

  const handleResetShortcuts = useCallback(() => {
    const defaults = createDefaultShortcuts();
    setShortcuts(defaults);
    saveShortcuts(defaults);
  }, []);

  const handleChangeGlobalPressure = useCallback(
    (next: GlobalPressureSettings) => {
      globalPressureRef.current = next;
      setGlobalPressure(next);
      saveGlobalPressureToStorage(next);
    },
    []
  );

  const handleUpdateBrushSettings = useCallback(
    (partial: Partial<BrushSettings>) => {
      setBrushSettings((prev) => {
        const currentTool = activeToolRef.current;

        if (
          currentTool === 'pen' &&
          partial.penVariant !== undefined &&
          partial.penVariant !== prev.penVariant
        ) {
          const nextKey = getBrushProfileKey('pen', partial.penVariant);
          const nextProf = nextKey ? toolProfilesRef.current[nextKey] : null;
          const next: BrushSettings = nextProf
            ? {
                ...prev,
                ...partial,
                size: nextProf.size,
                opacity: nextProf.opacity,
                smoothing: nextProf.smoothing,
                pressureEnabled: nextProf.pressureEnabled,
                pressureSizeEnabled: nextProf.pressureSizeEnabled,
                pressureMinSize: nextProf.pressureMinSize,
                pressureOpacityEnabled: nextProf.pressureOpacityEnabled,
                pressureMinOpacity: nextProf.pressureMinOpacity,
                taperEnabled: nextProf.taperEnabled,
                taperStrength: nextProf.taperStrength,
                ...(nextProf.pencilHardness !== undefined
                  ? {pencilHardness: nextProf.pencilHardness}
                  : {}),
                ...(nextProf.pencilGrain !== undefined
                  ? {pencilGrain: nextProf.pencilGrain}
                  : {}),
                ...(nextProf.pencilTiltEnabled !== undefined
                  ? {pencilTiltEnabled: nextProf.pencilTiltEnabled}
                  : {}),
              }
            : {...prev, ...partial};
          brushSettingsRef.current = next;
          return next;
        }

        const next = {...prev, ...partial};
        brushSettingsRef.current = next;

        const profileKey = getBrushProfileKey(currentTool, next.penVariant);
        if (
          profileKey &&
          (partial.size !== undefined ||
            partial.opacity !== undefined ||
            partial.smoothing !== undefined ||
            partial.pressureEnabled !== undefined ||
            partial.pressureSizeEnabled !== undefined ||
            partial.pressureMinSize !== undefined ||
            partial.pressureOpacityEnabled !== undefined ||
            partial.pressureMinOpacity !== undefined ||
            partial.taperEnabled !== undefined ||
            partial.taperStrength !== undefined ||
            partial.pencilHardness !== undefined ||
            partial.pencilGrain !== undefined ||
            partial.pencilTiltEnabled !== undefined)
        ) {
          toolProfilesRef.current = {
            ...toolProfilesRef.current,
            [profileKey]: {
              ...toolProfilesRef.current[profileKey],
              size: next.size,
              opacity: next.opacity,
              smoothing: next.smoothing,
              pressureEnabled: next.pressureEnabled,
              pressureSizeEnabled: next.pressureSizeEnabled,
              pressureMinSize: next.pressureMinSize,
              pressureOpacityEnabled: next.pressureOpacityEnabled,
              pressureMinOpacity: next.pressureMinOpacity,
              taperEnabled: next.taperEnabled,
              taperStrength: next.taperStrength,
              ...(profileKey === 'pen-pencil'
                ? {
                    pencilHardness: next.pencilHardness,
                    pencilGrain: next.pencilGrain,
                    pencilTiltEnabled: next.pencilTiltEnabled,
                  }
                : {}),
            },
          };
          saveToolProfilesToStorage(toolProfilesRef.current);
        }
        return next;
      });
    },
    []
  );

  const handleStepBrushSize = useCallback(
    (direction: -1 | 1) => {
      const currentTool = activeToolRef.current;
      const targetTool: ToolType =
        currentTool === 'hand' ||
        currentTool === 'fill' ||
        currentTool === 'select' ||
        currentTool === 'eyedropper'
          ? lastColorToolRef.current
          : currentTool;

      setBrushSettings((prev) => {
        const step =
          direction > 0
            ? prev.size < 10
              ? 1
              : prev.size < 24
                ? 2
                : prev.size < 60
                  ? 4
                  : 6
            : prev.size <= 10
              ? 1
              : prev.size <= 24
                ? 2
                : prev.size <= 60
                  ? 4
                  : 6;
        const nextSize = clamp(prev.size + direction * step, 1, 120);
        const next = {...prev, size: nextSize};
        brushSettingsRef.current = next;
        const profileKey = getBrushProfileKey(targetTool, next.penVariant);
        if (profileKey) {
          toolProfilesRef.current = {
            ...toolProfilesRef.current,
            [profileKey]: {
              ...toolProfilesRef.current[profileKey],
              size: nextSize,
            },
          };
          saveToolProfilesToStorage(toolProfilesRef.current);
        }
        showBrushSizeHud(nextSize, next.color, targetTool === 'eraser');
        return next;
      });
    },
    [showBrushSizeHud]
  );

  // Fill entire focused page on active layer
  const handleFillWholePage = useCallback(() => {
    const page = focusedPageRef.current;
    const engine = engineRef.current;
    if (!page || !engine) return;
    const activeLayer = page.layers.find((l) => l.id === activeLayerIdRef.current);
    if (activeLayer && !activeLayer.visible) {
      showToast('選択中のレイヤーは非表示です');
      return;
    }
    if (activeLayer?.locked) {
      showToast(`${activeLayer.name} はロック中です`);
      return;
    }
    engine.fillEntirePage(
      page.id,
      activeLayerIdRef.current,
      brushSettingsRef.current.color,
      brushSettingsRef.current.opacity
    );
    requestRender();
    showToast('このページ全体を塗りつぶしました');
  }, [requestRender, showToast]);

  // Camera HUD helpers
  const updateCamera = useCallback(
    (next: CameraState) => {
      userHasCustomCameraRef.current = true;
      cameraRef.current = next;
      setCamera(next);
      requestRender();
    },
    [requestRender]
  );

  const handleZoomStep = useCallback(
    (factor: number) => {
      const cur = cameraRef.current;
      updateCamera({
        ...cur,
        zoom: clamp(cur.zoom * factor, MIN_ZOOM, MAX_ZOOM),
      });
    },
    [updateCamera]
  );

  const handleRotateStep = useCallback(
    (deltaDeg: number) => {
      const cur = cameraRef.current;
      updateCamera({
        ...cur,
        rotation: normalizeAngleRad(cur.rotation + degToRad(deltaDeg)),
      });
    },
    [updateCamera]
  );

  const handleResetRotation = useCallback(() => {
    updateCamera({...cameraRef.current, rotation: 0});
  }, [updateCamera]);

  // Undo / Redo actions + Progressive Auto-Repeat
  const historyRepeatRef = useRef<{
    timerId: number | null;
    direction: 'undo' | 'redo' | null;
    source: 'keyboard' | 'button' | null;
    keyCode: string | null;
    stepsExecuted: number;
    didStepDuringRepeat: boolean;
  }>({
    timerId: null,
    direction: null,
    source: null,
    keyCode: null,
    stepsExecuted: 0,
    didStepDuringRepeat: false,
  });

  const stopHistoryRepeat = useCallback(() => {
    const state = historyRepeatRef.current;
    if (state.timerId !== null) {
      window.clearTimeout(state.timerId);
      state.timerId = null;
    }
    const shouldPersist = state.didStepDuringRepeat;
    state.direction = null;
    state.source = null;
    state.keyCode = null;
    state.stepsExecuted = 0;
    state.didStepDuringRepeat = false;
    if (shouldPersist) {
      engineRef.current?.schedulePersistNow();
    }
  }, []);

  const runHistoryStep = useCallback(
    (direction: 'undo' | 'redo', deferPersist: boolean): boolean => {
      finalizeCanvasInteractionsRef.current?.(true);
      if (direction === 'undo') {
        if (transformSessionRef.current) {
          cancelActiveTransform();
          return false;
        }
        const affectedPageId = engineRef.current?.undo({deferPersist}) ?? null;
        if (affectedPageId) {
          if (
            !visibleSlotsRef.current.some((s) => s.page.id === affectedPageId)
          ) {
            void jumpToPage(affectedPageId, false);
          }
          requestRender();
          return true;
        }
        return false;
      }
      if (transformSessionRef.current) return false;
      const affectedPageId = engineRef.current?.redo({deferPersist}) ?? null;
      if (affectedPageId) {
        if (
          !visibleSlotsRef.current.some((s) => s.page.id === affectedPageId)
        ) {
          void jumpToPage(affectedPageId, false);
        }
        requestRender();
        return true;
      }
      return false;
    },
    [cancelActiveTransform, jumpToPage, requestRender]
  );

  const startHistoryRepeat = useCallback(
    (
      direction: 'undo' | 'redo',
      source: 'keyboard' | 'button',
      keyCode: string | null = null
    ) => {
      stopHistoryRepeat();
      const steppedFirst = runHistoryStep(direction, false);
      if (!steppedFirst) return;

      const hasMoreInitial =
        direction === 'undo'
          ? (engineRef.current?.canUndo() ?? false)
          : (engineRef.current?.canRedo() ?? false);
      if (!hasMoreInitial) return;

      const state = historyRepeatRef.current;
      state.direction = direction;
      state.source = source;
      state.keyCode = keyCode;
      state.stepsExecuted = 0;
      state.didStepDuringRepeat = false;

      const getNextIntervalMs = (steps: number): number => {
        if (steps <= 4) return 115;
        if (steps <= 12) return 75;
        return 45;
      };

      const scheduleTick = (delayMs: number) => {
        historyRepeatRef.current.timerId = window.setTimeout(() => {
          const cur = historyRepeatRef.current;
          if (!cur.direction) return;
          const stepped = runHistoryStep(cur.direction, true);
          if (!stepped) {
            stopHistoryRepeat();
            return;
          }
          cur.stepsExecuted += 1;
          cur.didStepDuringRepeat = true;
          const hasMore =
            cur.direction === 'undo'
              ? (engineRef.current?.canUndo() ?? false)
              : (engineRef.current?.canRedo() ?? false);
          if (!hasMore) {
            stopHistoryRepeat();
            return;
          }
          scheduleTick(getNextIntervalMs(cur.stepsExecuted));
        }, delayMs);
      };

      scheduleTick(360);
    },
    [runHistoryStep, stopHistoryRepeat]
  );

  useEffect(() => {
    const onVisibilityStop = () => {
      if (document.visibilityState === 'hidden') {
        stopHistoryRepeat();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityStop);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityStop);
      stopHistoryRepeat();
    };
  }, [stopHistoryRepeat]);

  const handleUndo = useCallback(() => {
    stopHistoryRepeat();
    runHistoryStep('undo', false);
  }, [runHistoryStep, stopHistoryRepeat]);

  const handleRedo = useCallback(() => {
    stopHistoryRepeat();
    runHistoryStep('redo', false);
  }, [runHistoryStep, stopHistoryRepeat]);

  const handleChangeHistoryLimit = useCallback((limit: number) => {
    const normalized = normalizeHistoryLimit(limit);
    historyLimitRef.current = normalized;
    setHistoryLimit(normalized);
    saveHistoryLimitToStorage(normalized);
    engineRef.current?.setHistoryLimit(normalized);
  }, []);

  // Customizable Keyboard Shortcuts & Page Navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showShortcutModalRef.current || showDataTransferModalRef.current) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if (e.code === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) {
          setActivePopover(null);
          setIsDockCollapsed((v) => !v);
        }
        return;
      }

      const map = shortcutsRef.current;

      if (matchesKeyBinding(e, map.eyedropperInstant)) {
        e.preventDefault();
        if (!e.repeat) {
          performInstantEyedropperAtCursor();
        }
        return;
      }

      const isRedoShortcut =
        matchesKeyBinding(e, map.redo) ||
        ((e.metaKey || e.ctrlKey) && e.code === 'KeyY' && !e.shiftKey);
      if (isRedoShortcut) {
        e.preventDefault();
        const rep = historyRepeatRef.current;
        if (
          rep.source === 'keyboard' &&
          rep.direction === 'redo' &&
          (e.repeat || rep.keyCode === e.code)
        ) {
          return;
        }
        startHistoryRepeat('redo', 'keyboard', e.code);
        return;
      }
      if (matchesKeyBinding(e, map.undo)) {
        e.preventDefault();
        const rep = historyRepeatRef.current;
        if (
          rep.source === 'keyboard' &&
          rep.direction === 'undo' &&
          (e.repeat || rep.keyCode === e.code)
        ) {
          return;
        }
        startHistoryRepeat('undo', 'keyboard', e.code);
        return;
      }

      if (
        historyRepeatRef.current.source === 'keyboard' &&
        !isModifierKeyCode(e.code)
      ) {
        stopHistoryRepeat();
      }

      if (matchesKeyBinding(e, map.brushSmaller)) {
        e.preventDefault();
        handleStepBrushSize(-1);
        return;
      }
      if (matchesKeyBinding(e, map.brushLarger)) {
        e.preventDefault();
        handleStepBrushSize(1);
        return;
      }

      if (matchesKeyBinding(e, map.zoomIn)) {
        e.preventDefault();
        handleZoomStep(1.25);
        return;
      }
      if (matchesKeyBinding(e, map.zoomOut)) {
        e.preventDefault();
        handleZoomStep(1 / 1.25);
        return;
      }
      if (matchesKeyBinding(e, map.rotateLeft)) {
        e.preventDefault();
        handleRotateStep(-15);
        return;
      }
      if (matchesKeyBinding(e, map.rotateRight)) {
        e.preventDefault();
        handleRotateStep(15);
        return;
      }

      if (e.repeat) return;

      // Page navigation & TOC shortcuts
      if (!isOverlayBlockingRef.current) {
        const isRtl = activeNotebookRef.current?.bindingDirection === 'rtl';
        if (matchesKeyBinding(e, map.prevPage)) {
          e.preventDefault();
          if (isRtl) {
            handleNextPage();
          } else {
            handlePrevPage();
          }
          return;
        }
        if (matchesKeyBinding(e, map.nextPage)) {
          e.preventDefault();
          if (isRtl) {
            handlePrevPage();
          } else {
            handleNextPage();
          }
          return;
        }
      }

      if (matchesKeyBinding(e, map.toggleToc)) {
        e.preventDefault();
        setActivePopover(null);
        setShowTocDrawer((v) => !v);
        return;
      }

      if (matchesKeyBinding(e, map.toggleShortcuts)) {
        e.preventDefault();
        setShowShortcutModal((v) => !v);
        return;
      }
      if (matchesKeyBinding(e, map.exportImage)) {
        e.preventDefault();
        setActivePopover(null);
        setShowExportModal(true);
        return;
      }
      if (matchesKeyBinding(e, map.toggleLayers)) {
        e.preventDefault();
        setIsDockCollapsed(false);
        setActivePopover((prev) => (prev === 'layers' ? null : 'layers'));
        return;
      }

      if (e.key === 'Enter' && transformSessionRef.current) {
        e.preventDefault();
        commitActiveTransform();
        return;
      }
      if (e.key === 'Escape') {
        if (transformSessionRef.current) {
          e.preventDefault();
          cancelActiveTransform();
          return;
        }
        if (activeSelectionRef.current) {
          e.preventDefault();
          clearActiveSelection();
          return;
        }
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        activeSelectionRef.current
      ) {
        e.preventDefault();
        handleClearSelectionPixels();
        return;
      }

      if (!isOverlayBlockingRef.current) {
        if (matchesKeyBinding(e, map.copySelection)) {
          e.preventDefault();
          handleCopySelection();
          return;
        }
        if (matchesKeyBinding(e, map.cutSelection)) {
          e.preventDefault();
          handleCutSelection();
          return;
        }
        if (matchesKeyBinding(e, map.pasteSelection)) {
          e.preventDefault();
          handlePasteFromClipboard();
          return;
        }
      }

      if (matchesKeyBinding(e, map.deselect)) {
        e.preventDefault();
        clearActiveSelection();
        return;
      }

      if (matchesKeyBinding(e, map.resetRotation)) {
        e.preventDefault();
        handleResetRotation();
        return;
      }
      if (matchesKeyBinding(e, map.resetView)) {
        e.preventDefault();
        handleFitView();
        return;
      }

      if (matchesKeyBinding(e, map.layer1)) {
        e.preventDefault();
        const targetL = focusedPageRef.current?.layers[0];
        if (targetL) handleSelectLayer(targetL.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer2)) {
        e.preventDefault();
        const targetL = focusedPageRef.current?.layers[1];
        if (targetL) handleSelectLayer(targetL.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer3)) {
        e.preventDefault();
        const targetL = focusedPageRef.current?.layers[2];
        if (targetL) handleSelectLayer(targetL.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer4)) {
        e.preventDefault();
        const targetL = focusedPageRef.current?.layers[3];
        if (targetL) handleSelectLayer(targetL.id);
        return;
      }

      if (matchesKeyBinding(e, map.toolPen)) {
        e.preventDefault();
        handleSelectTool('pen');
      } else if (matchesKeyBinding(e, map.toolWatercolor)) {
        e.preventDefault();
        handleSelectTool('watercolor');
      } else if (matchesKeyBinding(e, map.toolOil)) {
        e.preventDefault();
        handleSelectTool('oil');
      } else if (matchesKeyBinding(e, map.toolSpray)) {
        e.preventDefault();
        handleSelectTool('spray');
      } else if (matchesKeyBinding(e, map.toolFill)) {
        e.preventDefault();
        handleSelectTool('fill');
      } else if (matchesKeyBinding(e, map.toolSelect)) {
        e.preventDefault();
        handleSelectTool('select');
      } else if (matchesKeyBinding(e, map.toolEraser)) {
        e.preventDefault();
        handleSelectTool('eraser');
      } else if (matchesKeyBinding(e, map.toolHand)) {
        e.preventDefault();
        handleSelectTool('hand');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
      const rep = historyRepeatRef.current;
      if (
        rep.source === 'keyboard' &&
        (e.code === rep.keyCode || isModifierKeyCode(e.code))
      ) {
        stopHistoryRepeat();
      }
    };

    const onBlur = () => {
      setSpacePressed(false);
      stopHistoryRepeat();
      finalizeCanvasInteractionsRef.current?.(true);
      lastCursorRef.current.insideCanvas = false;
      setCanvasHoverPointer(false);
      syncBrushCursorElement();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    cancelActiveTransform,
    clearActiveSelection,
    commitActiveTransform,
    handleClearSelectionPixels,
    handleCopySelection,
    handleCutSelection,
    handleFitView,
    handleNextPage,
    handlePasteFromClipboard,
    handlePrevPage,
    handleResetRotation,
    handleRotateStep,
    handleSelectLayer,
    handleSelectTool,
    handleStepBrushSize,
    handleZoomStep,
    performInstantEyedropperAtCursor,
    setCanvasHoverPointer,
    startHistoryRepeat,
    stopHistoryRepeat,
    syncBrushCursorElement,
  ]);

  // =========================================================================
  // Pointer State Machine (Stylus Palm Rejection + 2-Finger Pan/Zoom/Rotate)
  // =========================================================================
  const activePointersRef = useRef<Map<number, TrackedPointer>>(new Map());
  const interactionRef = useRef<{
    mode:
      | 'idle'
      | 'draw'
      | 'pan'
      | 'gesture'
      | 'fill-rect'
      | 'fill-lasso'
      | 'select-draft'
      | 'eyedropper-tap'
      | 'touch-ignored';
    primaryPointerId: number | null;
    primaryPointerType: string | null;
    activeSlotPageId: string | null;
    activeSlotOffsetX: number;
    strokeStartedAt: number;
    lastPanScreen: Point2D | null;
    eyedropperStartScreen: Point2D | null;
    ignoredTouchStartScreen: Point2D | null;
    ignoredTouchMaxDist: number;
    gesturePrevMid: Point2D | null;
    gesturePrevDist: number;
    gesturePrevAngle: number;
    fillScreenPoints: Point2D[];
    selectStartScreen: Point2D | null;
    selectScreenPoints: Point2D[];
    selectShape: 'lasso' | 'rect' | 'ellipse';
  }>({
    mode: 'idle',
    primaryPointerId: null,
    primaryPointerType: null,
    activeSlotPageId: null,
    activeSlotOffsetX: 0,
    strokeStartedAt: 0,
    lastPanScreen: null,
    eyedropperStartScreen: null,
    ignoredTouchStartScreen: null,
    ignoredTouchMaxDist: 0,
    gesturePrevMid: null,
    gesturePrevDist: 0,
    gesturePrevAngle: 0,
    fillScreenPoints: [],
    selectStartScreen: null,
    selectScreenPoints: [],
    selectShape: 'lasso',
  });

  const getActiveTouchPointers = () =>
    Array.from(activePointersRef.current.values()).filter(
      (p) => p.pointerType === 'touch'
    );

  const getTwoTouchMetrics = () => {
    const pts = getActiveTouchPointers();
    if (pts.length < 2) return null;
    const [a, b] = pts;
    const mid = {x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5};
    const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    return {mid, dist, angle};
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const statePre = interactionRef.current;
    const isPalmDuringPen =
      e.pointerType === 'touch' &&
      statePre.primaryPointerId !== null &&
      statePre.primaryPointerType === 'pen';
    if (!isPalmDuringPen) {
      const isHoverablePointer = e.pointerType !== 'touch';
      lastCursorRef.current = {
        x: e.clientX,
        y: e.clientY,
        insideCanvas: isHoverablePointer,
        pointerType: e.pointerType,
      };
      setCanvasHoverPointer(isHoverablePointer);
      syncBrushCursorElement();
    }
    if (isOverlayBlocking) return;
    if (e.button === 2) return;

    if (
      (e.pointerType === 'touch' || e.pointerType === 'pen') &&
      !isTouchDeviceRef.current
    ) {
      isTouchDeviceRef.current = true;
      setIsTouchDevice(true);
      if (e.pointerType === 'pen' && !hasSavedStylusPreference()) {
        stylusOnlyModeRef.current = true;
        setStylusOnlyMode(true);
      }
    }

    const state = interactionRef.current;

    const isPenActionActive =
      state.primaryPointerId !== null &&
      state.primaryPointerType === 'pen' &&
      state.mode !== 'idle' &&
      state.mode !== 'gesture' &&
      state.mode !== 'touch-ignored';
    if (e.pointerType === 'touch' && isPenActionActive) {
      return;
    }

    if (
      state.mode !== 'idle' &&
      state.mode !== 'gesture' &&
      state.primaryPointerId !== null &&
      state.primaryPointerId !== e.pointerId &&
      !(e.pointerType === 'touch' && state.primaryPointerType === 'touch')
    ) {
      finalizeAllCanvasInteractions(true);
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (activePopover !== null) {
      setActivePopover(null);
    }

    activePointersRef.current.set(e.pointerId, {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      pressure: e.pressure || 0.5,
      pointerType: e.pointerType,
    });

    // 2nd finger -> 2-finger Pan + Pinch + Rotate
    const activeTouches = getActiveTouchPointers();
    if (e.pointerType === 'touch' && activeTouches.length >= 2) {
      if (state.mode === 'draw') {
        if (performance.now() - state.strokeStartedAt < 260) {
          engineRef.current?.abortStroke();
        } else {
          engineRef.current?.endStroke();
        }
        setIsActivelyDrawing(false);
        requestRender();
      }
      if (state.mode === 'fill-rect' || state.mode === 'fill-lasso') {
        state.fillScreenPoints = [];
        setFillOverlay(null);
        setIsActivelyDrawing(false);
      }
      if (state.mode === 'select-draft') {
        state.selectScreenPoints = [];
        state.selectStartScreen = null;
        setSelectionDraftScreenPoints(null);
        setIsActivelyDrawing(false);
      }

      const metrics = getTwoTouchMetrics();
      if (metrics) {
        state.mode = 'gesture';
        state.primaryPointerId = null;
        state.primaryPointerType = null;
        state.ignoredTouchStartScreen = null;
        state.ignoredTouchMaxDist = 0;
        state.gesturePrevMid = metrics.mid;
        state.gesturePrevDist = metrics.dist;
        state.gesturePrevAngle = metrics.angle;
      }
      return;
    }

    // Stylus-Only Mode: ignore 1-finger touch on canvas (keep tracking for 2-finger gesture)
    if (e.pointerType === 'touch' && stylusOnlyModeRef.current) {
      if (state.mode === 'gesture') return;
      state.mode = 'touch-ignored';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = 'touch';
      state.ignoredTouchStartScreen = {x: e.clientX, y: e.clientY};
      state.ignoredTouchMaxDist = 0;
      return;
    }

    if (state.mode === 'touch-ignored' && e.pointerType !== 'touch') {
      state.ignoredTouchStartScreen = null;
      state.ignoredTouchMaxDist = 0;
    }

    const tool = activeToolRef.current;
    const isMiddleClick = e.button === 1;
    if (tool === 'hand' || spacePressedRef.current || isMiddleClick) {
      state.mode = 'pan';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = e.pointerType;
      state.lastPanScreen = {x: e.clientX, y: e.clientY};
      return;
    }

    if (transformSessionRef.current) {
      const wasImageMode = transformSessionRef.current.mode === 'image';
      commitActiveTransform();
      if (tool !== 'select' || wasImageMode) {
        return;
      }
    }

    if (tool === 'eyedropper') {
      if (e.pointerType === 'touch') {
        state.mode = 'eyedropper-tap';
        state.primaryPointerId = e.pointerId;
        state.primaryPointerType = e.pointerType;
        state.eyedropperStartScreen = {x: e.clientX, y: e.clientY};
      } else {
        performEyedropperPick(e.clientX, e.clientY);
      }
      return;
    }

    const engine = engineRef.current;
    if (!engine) return;

    const worldPos = screenToWorld(
      e.clientX,
      e.clientY,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current
    );

    // Resolve which page (left/right in spread mode or single page) was touched & auto-focus it
    const targetSlot = resolveSlotAtWorld(worldPos);
    if (!targetSlot) return;

    // Auto-focus page in spread mode
    if (targetSlot.page.id !== focusedPageRef.current?.id) {
      focusVisiblePage(targetSlot.page.id);
    }
    const targetPage =
      pagesRef.current.find((p) => p.id === targetSlot.page.id) ??
      targetSlot.page;
    const targetLayerId =
      targetPage.layers.some((l) => l.id === activeLayerIdRef.current)
        ? activeLayerIdRef.current
        : (targetPage.layers[0]?.id ?? 'layer-1');
    if (targetLayerId !== activeLayerIdRef.current) {
      activeLayerIdRef.current = targetLayerId;
      setActiveLayerId(targetLayerId);
    }

    state.activeSlotPageId = targetPage.id;
    state.activeSlotOffsetX = targetSlot.offsetX;

    if (tool === 'select') {
      if (
        activeSelectionRef.current &&
        selectionSlotRef.current?.pageId === targetPage.id &&
        pointInPolygon(worldPos, activeSelectionRef.current.worldPoints)
      ) {
        activePointersRef.current.delete(e.pointerId);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        const session = handleEnterTransform('move');
        if (session) {
          handleStartTransformHandle('move', e, session);
        }
        return;
      }

      const shape = brushSettingsRef.current.selectionShape;
      state.mode = 'select-draft';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = e.pointerType;
      state.selectShape = shape;
      state.selectStartScreen = {x: e.clientX, y: e.clientY};
      state.selectScreenPoints = [{x: e.clientX, y: e.clientY}];
      setIsActivelyDrawing(true);
      setSelectionDraftScreenPoints([{x: e.clientX, y: e.clientY}]);
      return;
    }

    const currentLayer = targetPage.layers.find((l) => l.id === targetLayerId);
    if (currentLayer && !currentLayer.visible) {
      showToast(`${currentLayer.name} は非表示です（表示ONで描画できます）`);
      return;
    }
    if (currentLayer?.locked) {
      showToast(`${currentLayer.name} はロック中です（ロック解除で描画できます）`);
      return;
    }

    if (tool === 'fill') {
      const mode = brushSettingsRef.current.fillMode;
      if (mode === 'all') {
        handleFillWholePage();
        return;
      }
      if (mode === 'bucket') {
        const filled = engine.floodFill(
          targetPage.id,
          targetSlot.offsetX,
          targetLayerId,
          worldPos,
          brushSettingsRef.current.color,
          brushSettingsRef.current.opacity,
          brushSettingsRef.current.fillTolerance
        );
        if (filled) {
          requestRender();
        }
        return;
      }
      if (mode === 'rect' || mode === 'lasso') {
        state.mode = mode === 'rect' ? 'fill-rect' : 'fill-lasso';
        state.primaryPointerId = e.pointerId;
        state.primaryPointerType = e.pointerType;
        state.fillScreenPoints = [{x: e.clientX, y: e.clientY}];
        setIsActivelyDrawing(true);
        setFillOverlay({mode, points: [{x: e.clientX, y: e.clientY}]});
        return;
      }
    }

    // Standard drawing stroke (pen / watercolor / oil / spray / eraser)
    state.mode = 'draw';
    state.primaryPointerId = e.pointerId;
    state.primaryPointerType = e.pointerType;
    state.strokeStartedAt = performance.now();
    setIsActivelyDrawing(true);

    const hasRealPressure =
      e.pointerType === 'pen' ||
      (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5);
    const pressure = hasRealPressure ? e.pressure : 0.72;
    const nativeDown = e.nativeEvent as PointerEvent;
    const downTimestamp =
      typeof nativeDown.timeStamp === 'number' &&
      Number.isFinite(nativeDown.timeStamp) &&
      nativeDown.timeStamp > 0
        ? nativeDown.timeStamp
        : performance.now();
    lastDrawEventTimeStampRef.current = downTimestamp;
    lastDrawEventSourceRef.current = 'down';
    const downTilt = extractStylusTilt(nativeDown, cameraRef.current.rotation);

    engine.beginStroke(
      targetPage.id,
      targetSlot.offsetX,
      targetLayerId,
      tool,
      brushSettingsRef.current,
      worldPos,
      pressure,
      {
        globalPressure: globalPressureRef.current,
        hasRealPressure,
        zoom: cameraRef.current.zoom,
        timestamp: downTimestamp,
        tilt: downTilt,
      }
    );
    if (globalPressureRef.current.responsePriority === 'low-latency') {
      renderViewportNow();
    } else {
      requestRender();
    }
  };

  const processDrawPointerEvent = useCallback(
    (nativeEvent: PointerEvent, source: 'raw' | 'move') => {
      const engine = engineRef.current;
      if (!engine) return;
      const events =
        typeof nativeEvent.getCoalescedEvents === 'function'
          ? nativeEvent.getCoalescedEvents()
          : [nativeEvent];
      const list = events.length > 0 ? events : [nativeEvent];

      let predictedWorldPoints: Point2D[] | undefined;
      if (
        globalPressureRef.current.lowLatencyPreview &&
        typeof nativeEvent.getPredictedEvents === 'function'
      ) {
        const predicted = nativeEvent.getPredictedEvents();
        if (predicted.length > 0) {
          predictedWorldPoints = predicted.slice(0, 2).map((pev) =>
            screenToWorld(
              pev.clientX,
              pev.clientY,
              viewportRef.current.vw,
              viewportRef.current.vh,
              cameraRef.current
            )
          );
        }
      }

      let didAppend = false;
      const cam = cameraRef.current;
      const vw = viewportRef.current.vw;
      const vh = viewportRef.current.vh;

      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        const rawTs =
          typeof ev.timeStamp === 'number' &&
          Number.isFinite(ev.timeStamp) &&
          ev.timeStamp > 0
            ? ev.timeStamp
            : performance.now();

        const prevTs = lastDrawEventTimeStampRef.current;
        if (prevTs >= 0) {
          if (
            rawTs < prevTs ||
            (rawTs === prevTs &&
              source === 'move' &&
              lastDrawEventSourceRef.current === 'raw')
          ) {
            continue;
          }
        }
        const effectiveTs =
          prevTs >= 0 && rawTs <= prevTs ? prevTs + 0.25 : rawTs;
        lastDrawEventTimeStampRef.current = effectiveTs;
        lastDrawEventSourceRef.current = source;

        const worldPos = screenToWorld(ev.clientX, ev.clientY, vw, vh, cam);
        const hasRealPressure =
          ev.pointerType === 'pen' ||
          (ev.pointerType === 'touch' && ev.pressure > 0 && ev.pressure !== 0.5);
        const pressure = hasRealPressure ? ev.pressure : 0.72;
        const tilt = extractStylusTilt(ev, cam.rotation);
        const isLast = i === list.length - 1;
        engine.continueStroke(worldPos, pressure, {
          zoom: cam.zoom,
          timestamp: effectiveTs,
          tilt,
          predictedWorldPoints: isLast ? predictedWorldPoints : undefined,
        });
        didAppend = true;
      }

      if (didAppend) {
        if (globalPressureRef.current.responsePriority === 'low-latency') {
          renderViewportNow();
        } else {
          requestRender();
        }
      }
    },
    [renderViewportNow, requestRender]
  );

  // Native pointerrawupdate listener for immediate sub-VSync pen tablet input
  useEffect(() => {
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;

    const handleRawUpdate = (event: Event) => {
      if (globalPressureRef.current.responsePriority !== 'low-latency') return;
      const pe = event as PointerEvent;
      const state = interactionRef.current;
      if (state.mode !== 'draw' || state.primaryPointerId !== pe.pointerId) {
        return;
      }

      if (pe.pointerType !== 'touch' && pe.buttons === 0) {
        finalizeSinglePointerRef.current?.(
          pe.pointerId,
          pe.pointerType,
          'buttons-released',
          pe.clientX,
          pe.clientY,
          pe.shiftKey
        );
        return;
      }

      const tracked = activePointersRef.current.get(pe.pointerId);
      if (tracked) {
        tracked.x = pe.clientX;
        tracked.y = pe.clientY;
        tracked.pressure = pe.pressure || 0.5;
      }

      if (pe.pointerType !== 'touch') {
        lastCursorRef.current = {
          x: pe.clientX,
          y: pe.clientY,
          insideCanvas: true,
          pointerType: pe.pointerType,
        };
        syncBrushCursorElement();
      }

      processDrawPointerEvent(pe, 'raw');
    };

    canvasEl.addEventListener('pointerrawupdate', handleRawUpdate, {
      passive: true,
    });
    return () => {
      canvasEl.removeEventListener('pointerrawupdate', handleRawUpdate);
    };
  }, [
    globalPressure.desynchronizedCanvas,
    processDrawPointerEvent,
    syncBrushCursorElement,
  ]);

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const statePre = interactionRef.current;
    const isPalmDuringPen =
      e.pointerType === 'touch' &&
      statePre.primaryPointerId !== null &&
      statePre.primaryPointerType === 'pen';
    if (!isPalmDuringPen) {
      const isHoverablePointer = e.pointerType !== 'touch';
      lastCursorRef.current = {
        x: e.clientX,
        y: e.clientY,
        insideCanvas: isHoverablePointer,
        pointerType: e.pointerType,
      };
      setCanvasHoverPointer(isHoverablePointer);
      syncBrushCursorElement();
    }
    const state = interactionRef.current;

    if (
      e.pointerType !== 'touch' &&
      e.buttons === 0 &&
      state.mode !== 'idle' &&
      state.primaryPointerId === e.pointerId
    ) {
      finalizeSinglePointer(
        e.pointerId,
        e.pointerType,
        'buttons-released',
        e.clientX,
        e.clientY,
        e.shiftKey
      );
      return;
    }

    const tracked = activePointersRef.current.get(e.pointerId);
    if (!tracked) return;

    tracked.x = e.clientX;
    tracked.y = e.clientY;
    tracked.pressure = e.pressure || 0.5;

    if (
      state.mode === 'touch-ignored' &&
      state.primaryPointerId === e.pointerId
    ) {
      if (state.ignoredTouchStartScreen) {
        const dist = Math.hypot(
          e.clientX - state.ignoredTouchStartScreen.x,
          e.clientY - state.ignoredTouchStartScreen.y
        );
        if (dist > state.ignoredTouchMaxDist) {
          state.ignoredTouchMaxDist = dist;
        }
      }
      return;
    }

    if (state.mode === 'gesture') {
      const metrics = getTwoTouchMetrics();
      if (!metrics || !state.gesturePrevMid) return;

      const cur = cameraRef.current;
      const vw = viewportRef.current.vw;
      const vh = viewportRef.current.vh;

      const anchorWorld = screenToWorld(
        state.gesturePrevMid.x,
        state.gesturePrevMid.y,
        vw,
        vh,
        cur
      );

      const scaleDelta = metrics.dist / Math.max(1, state.gesturePrevDist);
      const newZoom = clamp(cur.zoom * scaleDelta, MIN_ZOOM, MAX_ZOOM);

      let angleDelta = metrics.angle - state.gesturePrevAngle;
      if (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
      if (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
      const newRotation = normalizeAngleRad(cur.rotation + angleDelta);

      const dx = (metrics.mid.x - vw / 2) / newZoom;
      const dy = (metrics.mid.y - vh / 2) / newZoom;
      const cos = Math.cos(-newRotation);
      const sin = Math.sin(-newRotation);
      const newX = anchorWorld.x - (dx * cos - dy * sin);
      const newY = anchorWorld.y - (dx * sin + dy * cos);

      state.gesturePrevMid = metrics.mid;
      state.gesturePrevDist = metrics.dist;
      state.gesturePrevAngle = metrics.angle;

      updateCamera({x: newX, y: newY, zoom: newZoom, rotation: newRotation});
      return;
    }

    if (state.mode === 'pan' && state.primaryPointerId === e.pointerId) {
      if (!state.lastPanScreen) return;
      const cur = cameraRef.current;
      const dxScreen = e.clientX - state.lastPanScreen.x;
      const dyScreen = e.clientY - state.lastPanScreen.y;
      const cos = Math.cos(-cur.rotation);
      const sin = Math.sin(-cur.rotation);
      const dxWorld = (dxScreen * cos - dyScreen * sin) / cur.zoom;
      const dyWorld = (dxScreen * sin + dyScreen * cos) / cur.zoom;

      state.lastPanScreen = {x: e.clientX, y: e.clientY};
      updateCamera({
        ...cur,
        x: cur.x - dxWorld,
        y: cur.y - dyWorld,
      });
      return;
    }

    if (
      (state.mode === 'fill-rect' || state.mode === 'fill-lasso') &&
      state.primaryPointerId === e.pointerId
    ) {
      if (state.mode === 'fill-rect') {
        const start = state.fillScreenPoints[0];
        const nextPts = [start, {x: e.clientX, y: e.clientY}];
        state.fillScreenPoints = nextPts;
        setFillOverlay({mode: 'rect', points: nextPts});
      } else {
        const last = state.fillScreenPoints[state.fillScreenPoints.length - 1];
        if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) >= 4) {
          state.fillScreenPoints.push({x: e.clientX, y: e.clientY});
          setFillOverlay({
            mode: 'lasso',
            points: [...state.fillScreenPoints],
          });
        }
      }
      return;
    }

    if (
      state.mode === 'select-draft' &&
      state.primaryPointerId === e.pointerId &&
      state.selectStartScreen
    ) {
      const start = state.selectStartScreen;
      const cur = {x: e.clientX, y: e.clientY};
      if (state.selectShape === 'lasso') {
        const last =
          state.selectScreenPoints[state.selectScreenPoints.length - 1];
        if (!last || Math.hypot(cur.x - last.x, cur.y - last.y) >= 3) {
          state.selectScreenPoints.push(cur);
          setSelectionDraftScreenPoints([...state.selectScreenPoints]);
        }
      } else if (state.selectShape === 'rect') {
        const r = getConstrainedScreenRect(start, cur, e.shiftKey);
        const corners = [
          {x: r.x, y: r.y},
          {x: r.x + r.w, y: r.y},
          {x: r.x + r.w, y: r.y + r.h},
          {x: r.x, y: r.y + r.h},
        ];
        state.selectScreenPoints = [start, cur];
        setSelectionDraftScreenPoints(corners);
      } else {
        const r = getConstrainedScreenRect(start, cur, e.shiftKey);
        const cx = r.x + r.w * 0.5;
        const cy = r.y + r.h * 0.5;
        const rx = r.w * 0.5;
        const ry = r.h * 0.5;
        const segs = 64;
        const ellipsePts: Point2D[] = new Array(segs);
        for (let i = 0; i < segs; i++) {
          const theta = (i / segs) * Math.PI * 2;
          ellipsePts[i] = {
            x: cx + Math.cos(theta) * rx,
            y: cy + Math.sin(theta) * ry,
          };
        }
        state.selectScreenPoints = [start, cur];
        setSelectionDraftScreenPoints(ellipsePts);
      }
      return;
    }

    if (state.mode === 'draw' && state.primaryPointerId === e.pointerId) {
      processDrawPointerEvent(e.nativeEvent as PointerEvent, 'move');
    }
  };

  const resetInteractionToIdle = () => {
    const state = interactionRef.current;
    state.mode = 'idle';
    state.primaryPointerId = null;
    state.primaryPointerType = null;
    state.activeSlotPageId = null;
    state.activeSlotOffsetX = 0;
    state.lastPanScreen = null;
    state.eyedropperStartScreen = null;
    state.ignoredTouchStartScreen = null;
    state.ignoredTouchMaxDist = 0;
    state.gesturePrevMid = null;
    state.gesturePrevDist = 0;
    state.gesturePrevAngle = 0;
    state.fillScreenPoints = [];
    state.selectStartScreen = null;
    state.selectScreenPoints = [];
    lastDrawEventTimeStampRef.current = -1;
    lastDrawEventSourceRef.current = 'down';
    setIsActivelyDrawing(false);
  };

  const finalizeAllCanvasInteractions = (commitDraw = true) => {
    const state = interactionRef.current;
    const hasEngineStroke = engineRef.current?.hasActiveStroke() ?? false;
    const hasTrackedPointers = activePointersRef.current.size > 0;
    if (state.mode === 'idle' && !hasEngineStroke && !hasTrackedPointers) {
      setIsActivelyDrawing(false);
      return;
    }

    const canvasEl = canvasRef.current;
    if (canvasEl) {
      for (const pid of Array.from(activePointersRef.current.keys())) {
        try {
          if (canvasEl.hasPointerCapture(pid)) {
            canvasEl.releasePointerCapture(pid);
          }
        } catch {
          // Ignore
        }
      }
    }
    activePointersRef.current.clear();

    if (state.mode === 'draw' || hasEngineStroke) {
      if (commitDraw) {
        engineRef.current?.endStroke();
      } else {
        engineRef.current?.abortStroke();
      }
      requestRender();
    }
    if (state.mode === 'fill-rect' || state.mode === 'fill-lasso') {
      setFillOverlay(null);
    }
    if (state.mode === 'select-draft') {
      setSelectionDraftScreenPoints(null);
    }
    resetInteractionToIdle();
  };

  const finalizeSinglePointer = (
    pointerId: number,
    pointerType: string,
    eventKind:
      | 'pointerup'
      | 'pointercancel'
      | 'lostpointercapture'
      | 'buttons-released',
    clientX: number,
    clientY: number,
    shiftKey: boolean
  ) => {
    const state = interactionRef.current;
    const wasTracked = activePointersRef.current.delete(pointerId);

    if (!wasTracked && state.primaryPointerId !== pointerId) {
      if (
        state.mode === 'idle' &&
        activePointersRef.current.size === 0 &&
        engineRef.current?.hasActiveStroke()
      ) {
        engineRef.current.endStroke();
        requestRender();
      }
      return;
    }

    const canvasEl = canvasRef.current;
    if (canvasEl) {
      try {
        if (canvasEl.hasPointerCapture(pointerId)) {
          canvasEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore
      }
    }

    const isPalmDuringPen =
      pointerType === 'touch' &&
      state.primaryPointerId !== null &&
      state.primaryPointerType === 'pen';
    if (!isPalmDuringPen) {
      if (pointerType === 'touch') {
        lastCursorRef.current.insideCanvas = false;
        lastCursorRef.current.pointerType = 'touch';
        setCanvasHoverPointer(false);
        syncBrushCursorElement();
      } else {
        const insideViewport =
          clientX >= 0 &&
          clientY >= 0 &&
          clientX <= viewportRef.current.vw &&
          clientY <= viewportRef.current.vh;
        lastCursorRef.current = {
          x: clientX,
          y: clientY,
          insideCanvas: insideViewport,
          pointerType,
        };
        setCanvasHoverPointer(insideViewport);
        syncBrushCursorElement();
      }
    }

    if (state.mode === 'gesture') {
      if (getActiveTouchPointers().length < 2) {
        resetInteractionToIdle();
      } else {
        const metrics = getTwoTouchMetrics();
        if (metrics) {
          state.gesturePrevMid = metrics.mid;
          state.gesturePrevDist = metrics.dist;
          state.gesturePrevAngle = metrics.angle;
        }
      }
      return;
    }

    if (state.primaryPointerId !== pointerId) return;

    const isExplicitRelease =
      eventKind === 'pointerup' || eventKind === 'buttons-released';

    if (state.mode === 'touch-ignored') {
      if (
        eventKind === 'pointerup' &&
        state.ignoredTouchMaxDist >= 14 &&
        performance.now() - lastStylusHintAtRef.current > 12000
      ) {
        lastStylusHintAtRef.current = performance.now();
        showToast('ペン専用中（指描きはドックのペンボタンをOFF）');
      }
      resetInteractionToIdle();
      return;
    }

    const slotPageId =
      state.activeSlotPageId ?? focusedPageRef.current?.id ?? '';
    const slotOffsetX = state.activeSlotOffsetX;

    if (state.mode === 'draw') {
      engineRef.current?.endStroke();
      requestRender();
    } else if (state.mode === 'eyedropper-tap') {
      if (eventKind === 'pointerup') {
        const start = state.eyedropperStartScreen;
        const moved = start
          ? Math.hypot(clientX - start.x, clientY - start.y)
          : 0;
        if (moved < 18) {
          performEyedropperPick(clientX, clientY);
        }
      }
    } else if (state.mode === 'fill-rect') {
      if (isExplicitRelease && state.fillScreenPoints.length >= 2 && slotPageId) {
        const [a, b] = state.fillScreenPoints;
        const rx = Math.min(a.x, b.x);
        const ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x);
        const rh = Math.abs(b.y - a.y);
        if (rw > 3 && rh > 3) {
          const corners = getScreenRectWorldCorners(
            rx,
            ry,
            rw,
            rh,
            viewportRef.current.vw,
            viewportRef.current.vh,
            cameraRef.current
          );
          engineRef.current?.fillPolygon(
            slotPageId,
            slotOffsetX,
            activeLayerIdRef.current,
            corners,
            brushSettingsRef.current.color,
            brushSettingsRef.current.opacity
          );
          requestRender();
        }
      }
      setFillOverlay(null);
    } else if (state.mode === 'fill-lasso') {
      if (isExplicitRelease && state.fillScreenPoints.length >= 3 && slotPageId) {
        const worldPts = state.fillScreenPoints.map((pt) =>
          screenToWorld(
            pt.x,
            pt.y,
            viewportRef.current.vw,
            viewportRef.current.vh,
            cameraRef.current
          )
        );
        engineRef.current?.fillPolygon(
          slotPageId,
          slotOffsetX,
          activeLayerIdRef.current,
          worldPts,
          brushSettingsRef.current.color,
          brushSettingsRef.current.opacity
        );
        requestRender();
      }
      setFillOverlay(null);
    } else if (state.mode === 'select-draft') {
      setSelectionDraftScreenPoints(null);
      if (isExplicitRelease && state.selectStartScreen && slotPageId) {
        const start = state.selectStartScreen;
        const end = {x: clientX, y: clientY};
        const vwCur = viewportRef.current.vw;
        const vhCur = viewportRef.current.vh;
        const camCur = cameraRef.current;

        let worldPts: Point2D[] = [];
        let isLargeEnough = false;

        if (state.selectShape === 'lasso') {
          if (state.selectScreenPoints.length >= 3) {
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            for (const p of state.selectScreenPoints) {
              if (p.x < minX) minX = p.x;
              if (p.y < minY) minY = p.y;
              if (p.x > maxX) maxX = p.x;
              if (p.y > maxY) maxY = p.y;
            }
            if (maxX - minX >= 6 && maxY - minY >= 6) {
              isLargeEnough = true;
              worldPts = state.selectScreenPoints.map((pt) =>
                screenToWorld(pt.x, pt.y, vwCur, vhCur, camCur)
              );
            }
          }
        } else if (state.selectShape === 'rect') {
          const r = getConstrainedScreenRect(start, end, shiftKey);
          if (r.w >= 6 && r.h >= 6) {
            isLargeEnough = true;
            worldPts = buildRectWorldPolygon(
              start,
              end,
              vwCur,
              vhCur,
              camCur,
              shiftKey
            );
          }
        } else {
          const r = getConstrainedScreenRect(start, end, shiftKey);
          if (r.w >= 6 && r.h >= 6) {
            isLargeEnough = true;
            worldPts = buildEllipseWorldPolygon(
              start,
              end,
              vwCur,
              vhCur,
              camCur,
              shiftKey,
              96
            );
          }
        }

        if (isLargeEnough) {
          const region = createSelectionRegion(state.selectShape, worldPts);
          applySelectionState(region, {pageId: slotPageId, offsetX: slotOffsetX});
        } else {
          applySelectionState(null);
        }
      }
    }

    resetInteractionToIdle();
  };

  finalizeCanvasInteractionsRef.current = finalizeAllCanvasInteractions;
  finalizeSinglePointerRef.current = finalizeSinglePointer;

  useEffect(() => {
    const onWindowPointerEnd = (ev: PointerEvent) => {
      if (
        !activePointersRef.current.has(ev.pointerId) &&
        interactionRef.current.primaryPointerId !== ev.pointerId
      ) {
        return;
      }
      finalizeSinglePointerRef.current?.(
        ev.pointerId,
        ev.pointerType,
        ev.type === 'pointercancel' ? 'pointercancel' : 'pointerup',
        ev.clientX,
        ev.clientY,
        ev.shiftKey
      );
    };
    window.addEventListener('pointerup', onWindowPointerEnd);
    window.addEventListener('pointercancel', onWindowPointerEnd);
    return () => {
      window.removeEventListener('pointerup', onWindowPointerEnd);
      window.removeEventListener('pointercancel', onWindowPointerEnd);
    };
  }, []);

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    finalizeSinglePointer(
      e.pointerId,
      e.pointerType,
      e.type === 'pointercancel' ? 'pointercancel' : 'pointerup',
      e.clientX,
      e.clientY,
      e.shiftKey
    );
  };

  const handleCanvasLostPointerCapture = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    finalizeSinglePointer(
      e.pointerId,
      e.pointerType,
      'lostpointercapture',
      e.clientX,
      e.clientY,
      e.shiftKey
    );
  };

  // PC Mouse Wheel Zoom (cursor-anchored) & Shift+Wheel Rotation
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (isOverlayBlocking) return;
    e.preventDefault();
    const cur = cameraRef.current;

    if (e.shiftKey) {
      const deltaRad = (e.deltaY > 0 ? 1 : -1) * degToRad(6);
      updateCamera({
        ...cur,
        rotation: normalizeAngleRad(cur.rotation + deltaRad),
      });
      return;
    }

    const vw = viewportRef.current.vw;
    const vh = viewportRef.current.vh;
    const factor = Math.exp(-e.deltaY * 0.0014);
    const newZoom = clamp(cur.zoom * factor, MIN_ZOOM, MAX_ZOOM);

    const anchor = screenToWorld(e.clientX, e.clientY, vw, vh, cur);
    const dx = (e.clientX - vw / 2) / newZoom;
    const dy = (e.clientY - vh / 2) / newZoom;
    const cos = Math.cos(-cur.rotation);
    const sin = Math.sin(-cur.rotation);

    updateCamera({
      x: anchor.x - (dx * cos - dy * sin),
      y: anchor.y - (dx * sin + dy * cos),
      zoom: newZoom,
      rotation: cur.rotation,
    });
    lastCursorRef.current = {
      x: e.clientX,
      y: e.clientY,
      insideCanvas: true,
      pointerType: lastCursorRef.current.pointerType || 'mouse',
    };
    setCanvasHoverPointer(true);
    syncBrushCursorElement();
  };

  const dockShortcutHints = useMemo(
    () => ({
      tools: {
        pen: formatKeyBinding(shortcuts.toolPen, isMac),
        watercolor: formatKeyBinding(shortcuts.toolWatercolor, isMac),
        oil: formatKeyBinding(shortcuts.toolOil, isMac),
        spray: formatKeyBinding(shortcuts.toolSpray, isMac),
        fill: formatKeyBinding(shortcuts.toolFill, isMac),
        select: formatKeyBinding(shortcuts.toolSelect, isMac),
        eyedropper: formatKeyBinding(shortcuts.eyedropperInstant, isMac),
        eraser: formatKeyBinding(shortcuts.toolEraser, isMac),
        hand: formatKeyBinding(shortcuts.toolHand, isMac),
      },
      undo: formatKeyBinding(shortcuts.undo, isMac),
      redo: formatKeyBinding(shortcuts.redo, isMac),
      exportImage: formatKeyBinding(shortcuts.exportImage, isMac),
      toggleShortcuts: formatKeyBinding(shortcuts.toggleShortcuts, isMac),
      toggleLayers: formatKeyBinding(shortcuts.toggleLayers, isMac),
      toggleToc: formatKeyBinding(shortcuts.toggleToc, isMac),
    }),
    [shortcuts, isMac]
  );

  const showBrushCursorRing =
    isCanvasHoverPointer &&
    isSizedBrushTool(activeTool) &&
    !spacePressed &&
    !isOverlayBlocking &&
    !transformSession;

  const canvasCursorClass =
    activeTool === 'hand' || spacePressed
      ? 'cursor-grab active:cursor-grabbing'
      : showBrushCursorRing
        ? 'cursor-none'
        : 'cursor-crosshair';

  const activeLayerObj = useMemo(
    () => focusedPage?.layers.find((l) => l.id === activeLayerId) ?? null,
    [focusedPage, activeLayerId]
  );
  const isActiveLayerEditableForDrop = activeLayerObj
    ? isLayerEditable(activeLayerObj)
    : false;

  const focusedPageLabel = `P.${focusedPageIndex + 1}`;

  return (
    <div
      className="relative w-screen h-[100dvh] overflow-hidden select-none"
      style={{backgroundColor: DESK_MAT_BG}}
      onDragEnter={handleCanvasDragEnter}
      onDragOver={handleCanvasDragOver}
      onDragLeave={handleCanvasDragLeave}
      onDrop={handleCanvasDrop}
    >
      {/* Hidden Multi-Image Picker Input for Per-Layer Image Insertion */}
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleImageFileInputChange}
      />

      {/* Bounded Notebook Page / 2-Page Spread Canvas Viewport */}
      <canvas
        key={globalPressure.desynchronizedCanvas ? 'canvas-desync' : 'canvas-sync'}
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerEnter={(e) => {
          const state = interactionRef.current;
          if (
            e.pointerType !== 'touch' &&
            e.buttons === 0 &&
            state.mode !== 'idle' &&
            state.primaryPointerId === e.pointerId
          ) {
            finalizeSinglePointer(
              e.pointerId,
              e.pointerType,
              'buttons-released',
              e.clientX,
              e.clientY,
              e.shiftKey
            );
          }
          const isHoverablePointer = e.pointerType !== 'touch';
          lastCursorRef.current = {
            x: e.clientX,
            y: e.clientY,
            insideCanvas: isHoverablePointer,
            pointerType: e.pointerType,
          };
          setCanvasHoverPointer(isHoverablePointer);
          syncBrushCursorElement();
        }}
        onPointerLeave={() => {
          lastCursorRef.current.insideCanvas = false;
          setCanvasHoverPointer(false);
          syncBrushCursorElement();
        }}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onLostPointerCapture={handleCanvasLostPointerCapture}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={`block w-full h-full touch-canvas ${canvasCursorClass}`}
      />

      {/* Real-scale Brush Size Cursor Ring */}
      <div
        ref={brushCursorRef}
        aria-hidden="true"
        className="fixed top-0 left-0 z-[15] rounded-full pointer-events-none border border-zinc-900/85 shadow-[0_0_0_1px_rgba(255,255,255,0.92),inset_0_0_0_0.5px_rgba(255,255,255,0.55)] will-change-[transform,width,height]"
        style={{
          opacity: 0,
          width: 0,
          height: 0,
          transform: 'translate3d(-9999px, -9999px, 0)',
        }}
      />

      {/* Live Overlay for Rect / Lasso Fill Selection */}
      {fillOverlay && (
        <svg className="fixed inset-0 z-10 pointer-events-none w-full h-full">
          {fillOverlay.mode === 'rect' && fillOverlay.points.length >= 2 && (
            <rect
              x={Math.min(fillOverlay.points[0].x, fillOverlay.points[1].x)}
              y={Math.min(fillOverlay.points[0].y, fillOverlay.points[1].y)}
              width={Math.abs(
                fillOverlay.points[1].x - fillOverlay.points[0].x
              )}
              height={Math.abs(
                fillOverlay.points[1].y - fillOverlay.points[0].y
              )}
              fill={brushSettings.color}
              fillOpacity={Math.min(0.22, brushSettings.opacity * 0.35)}
              stroke="#2563EB"
              strokeWidth={1.75}
              strokeDasharray="6 4"
            />
          )}
          {fillOverlay.mode === 'lasso' && fillOverlay.points.length >= 2 && (
            <polygon
              points={fillOverlay.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={brushSettings.color}
              fillOpacity={Math.min(0.22, brushSettings.opacity * 0.35)}
              stroke="#2563EB"
              strokeWidth={1.75}
              strokeDasharray="6 4"
            />
          )}
        </svg>
      )}

      {/* Selection Outline, Transform Handles & Floating Edit Menu Bar */}
      {focusedPage && (
        <SelectionOverlay
          vw={viewport.vw}
          vh={viewport.vh}
          camera={camera}
          dockPosition={dockPosition}
          isDockCollapsed={isDockCollapsed}
          hasClipboard={Boolean(clipboard)}
          copyShortcutHint={formatKeyBinding(shortcuts.copySelection, isMac)}
          cutShortcutHint={formatKeyBinding(shortcuts.cutSelection, isMac)}
          layers={focusedPage.layers}
          activeLayerId={activeLayerId}
          selectionLayerScope={selectionLayerScope}
          selectionCustomLayerIds={selectionCustomLayerIds}
          resolvedTargetLayerIds={resolvedSelectionTargetLayerIds}
          draftScreenPoints={selectionDraftScreenPoints}
          draftShape={brushSettings.selectionShape}
          activeSelection={activeSelection}
          transformSession={transformSession}
          activeTransformHandle={activeTransformHandle}
          isInteracting={isActivelyDrawing}
          onChangeSelectionLayerScope={handleChangeSelectionLayerScope}
          onToggleSelectionCustomLayer={handleToggleSelectionCustomLayer}
          onStartTransformHandle={(handle, ev) =>
            handleStartTransformHandle(handle, ev)
          }
          onEnterTransform={() => {
            handleEnterTransform('move');
          }}
          onCopySelection={handleCopySelection}
          onCutSelection={handleCutSelection}
          onFillSelection={handleFillSelection}
          onDuplicateSelection={() => {
            handleEnterTransform('duplicate');
          }}
          onFlipHorizontalInstant={handleFlipHorizontalInstant}
          onClearSelectionPixels={handleClearSelectionPixels}
          onDeselect={clearActiveSelection}
          onFlipHorizontal={() => handleFlipTransformAxis('x')}
          onFlipVertical={() => handleFlipTransformAxis('y')}
          onResetTransform={handleResetTransform}
          onCancelTransform={cancelActiveTransform}
          onCommitTransform={() => {
            commitActiveTransform();
          }}
          onAbortImageQueue={handleAbortImageQueue}
        />
      )}

      {/* Full-Canvas Drag & Drop Visual Feedback Overlay */}
      {isCanvasDragOver &&
        !isOverlayBlocking &&
        focusedPage &&
        activeLayerObj && (
          <div
            aria-hidden="true"
            className="fixed inset-0 z-[28] pointer-events-none flex items-center justify-center p-6 bg-zinc-950/12 backdrop-blur-[1.5px]"
          >
            <div
              className={`w-full max-w-md rounded-2xl border-2 border-dashed px-6 py-7 text-center shadow-2xl transition-colors ${
                isActiveLayerEditableForDrop
                  ? 'border-blue-500 bg-white/95 text-zinc-900'
                  : 'border-amber-500 bg-white/95 text-zinc-900'
              }`}
            >
              <div
                className={`mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl ${
                  isActiveLayerEditableForDrop
                    ? 'bg-blue-50 text-blue-600'
                    : 'bg-amber-50 text-amber-600'
                }`}
              >
                {isActiveLayerEditableForDrop ? (
                  <ImagePlus className="w-6 h-6" />
                ) : !activeLayerObj.visible ? (
                  <EyeOff className="w-6 h-6" />
                ) : (
                  <Lock className="w-6 h-6" />
                )}
              </div>
              {isActiveLayerEditableForDrop ? (
                <>
                  <p className="text-sm font-semibold text-zinc-900">
                    {focusedPageLabel} · {activeLayerObj.name} へ画像をドロップして挿入
                  </p>
                  <p className="mt-1.5 text-xs text-zinc-500 leading-relaxed">
                    ドロップしたページ上に配置し、サイズ・回転を調整して確定できます（.shironote 復元にも対応）
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-amber-800">
                    {activeLayerObj.name} は
                    {!activeLayerObj.visible ? '非表示' : 'ロック中'}です
                  </p>
                  <p className="mt-1.5 text-xs text-zinc-600 leading-relaxed">
                    別のレイヤーを選択するか、表示・ロックを解除してからドロップしてください
                  </p>
                </>
              )}
            </div>
          </div>
        )}

      {/* Floating Clipboard Paste Bar */}
      {clipboard && !transformSession && !isOverlayBlocking && focusedPage && (
        <ClipboardPasteBar
          clipboard={clipboard}
          layers={focusedPage.layers}
          activeLayerId={activeLayerId}
          targetLayerId={pasteTargetLayerId}
          dockPosition={dockPosition}
          isInteracting={isActivelyDrawing}
          pasteShortcutHint={formatKeyBinding(shortcuts.pasteSelection, isMac)}
          onChangeTargetLayer={handleChangePasteTargetLayer}
          onPaste={(layerId) => handlePasteFromClipboard(layerId)}
          onClearClipboard={handleClearClipboard}
        />
      )}

      {/* Floating Page Navigation Bar (Flip, Quick Title/Bookmark, Fit View, Spread Toggle, TOC, Bookshelf) */}
      {activeNotebook && focusedPage && !isOverlayBlocking && (
        <PageNavBar
          dockPosition={dockPosition}
          notebookTitle={activeNotebook.title}
          bindingDirection={activeNotebook.bindingDirection}
          totalPages={pages.length}
          visibleSlots={visibleSlots}
          focusedPage={focusedPage}
          isLandscape={isLandscape}
          isSpreadMode={isSpreadMode}
          canGoPrev={pageNavFlags.canGoPrev}
          willAppendOnNext={pageNavFlags.willAppendOnNext}
          isDrawing={isActivelyDrawing}
          onPrevPage={handlePrevPage}
          onNextPage={handleNextPage}
          onFitView={handleFitView}
          onToggleSpreadMode={handleToggleSpreadMode}
          onOpenToc={() => {
            setActivePopover(null);
            setShowTocDrawer(true);
          }}
          onOpenBookshelf={() => {
            setActivePopover(null);
            setShowNotebookDrawer(true);
          }}
          onFocusPage={focusVisiblePage}
          onUpdatePageMeta={handleUpdatePageMeta}
        />
      )}

      {/* Unified Single-Edge Studio Dock */}
      {activeNotebook && focusedPage && (
        <UnifiedEdgeDock
          dockPosition={dockPosition}
          isCollapsed={isDockCollapsed}
          isActivelyDrawing={isActivelyDrawing}
          isTouchDevice={isTouchDevice}
          stylusOnlyMode={stylusOnlyMode}
          activePopover={activePopover}
          notebookTitle={activeNotebook.title}
          pageLabel={focusedPageLabel}
          page={focusedPage}
          activeLayerId={activeLayerId}
          activeTool={activeTool}
          lastCreativeTool={lastCreativeTool}
          brushSettings={brushSettings}
          globalPressure={globalPressure}
          selectionLayerScope={selectionLayerScope}
          selectionCustomLayerIds={selectionCustomLayerIds}
          resolvedSelectionTargetLayerIds={resolvedSelectionTargetLayerIds}
          camera={camera}
          canUndo={canUndo}
          canRedo={canRedo}
          undoCount={undoCount}
          redoCount={redoCount}
          historyLimit={historyLimit}
          shortcutHints={dockShortcutHints}
          onChangeDockPosition={handleChangeDockPosition}
          onToggleCollapse={() => {
            setActivePopover(null);
            setIsDockCollapsed((v) => !v);
          }}
          onToggleStylusOnly={handleToggleStylusOnly}
          onSetActivePopover={setActivePopover}
          onSelectTool={handleSelectTool}
          onUpdateBrushSettings={handleUpdateBrushSettings}
          onChangeSelectionLayerScope={handleChangeSelectionLayerScope}
          onToggleSelectionCustomLayer={handleToggleSelectionCustomLayer}
          onFillWholePage={handleFillWholePage}
          onSelectLayer={handleSelectLayer}
          onAddLayer={handleAddLayer}
          onDeleteLayer={handleDeleteLayer}
          onMoveLayer={handleMoveLayer}
          hasLayerPixels={handleHasLayerPixels}
          onToggleLayerVisibility={handleToggleLayerVisibility}
          onToggleLayerLock={handleToggleLayerLock}
          onChangeLayerOpacity={handleChangeLayerOpacity}
          onRenameLayer={handleRenameLayer}
          onClearLayer={handleClearLayer}
          onRequestInsertImage={handleRequestInsertImage}
          onDropImagesOnLayer={handleDropImagesOnLayer}
          onChangeBackgroundColor={handleChangeBackgroundColor}
          onUpdatePageGrid={handleUpdatePageGrid}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onStartHistoryRepeat={(dir) => startHistoryRepeat(dir, 'button')}
          onStopHistoryRepeat={stopHistoryRepeat}
          onChangeHistoryLimit={handleChangeHistoryLimit}
          onZoomStep={handleZoomStep}
          onRotateStep={handleRotateStep}
          onResetRotation={handleResetRotation}
          onResetView={handleFitView}
          onOpenNotebookDrawer={() => setShowNotebookDrawer(true)}
          onOpenTocDrawer={() => setShowTocDrawer(true)}
          onOpenDataTransfer={() => {
            setPendingImportFile(null);
            setShowDataTransferModal(true);
          }}
          onOpenExportModal={() => setShowExportModal(true)}
          onOpenShortcutModal={() => setShowShortcutModal(true)}
          onOpenPressureCurveModal={() => setShowPressureCurveModal(true)}
        />
      )}

      {/* Per-Notebook Table of Contents & All-Pages Manager Drawer */}
      {activeNotebook && (
        <TocDrawer
          isOpen={showTocDrawer}
          notebookTitle={activeNotebook.title}
          bindingDirection={activeNotebook.bindingDirection}
          pages={pages}
          focusedPageId={focusedPage?.id ?? ''}
          visiblePageIds={visiblePageIds}
          onClose={() => setShowTocDrawer(false)}
          onJumpToPage={(pid) => {
            void jumpToPage(pid, true);
            setShowTocDrawer(false);
          }}
          onInsertPageAt={(idx) => void handleInsertPageAt(idx)}
          onAppendPage={() => void handleAppendPageFromToc()}
          onDuplicatePage={(pid) => void handleDuplicatePage(pid)}
          onReorderPage={(from, to) => void handleReorderPage(from, to)}
          onDeletePage={(pid) => void handleDeletePage(pid)}
        />
      )}

      {/* Bookshelf / Multi-Notebook Library Drawer */}
      <NotebookLibraryDrawer
        isOpen={showNotebookDrawer}
        notebooks={notebooks}
        activeNotebookId={activeNotebook?.id ?? ''}
        onClose={() => setShowNotebookDrawer(false)}
        onSelectNotebook={(id) => {
          void handleSelectNotebook(id);
          setShowNotebookDrawer(false);
        }}
        onCreateNotebook={(opts) => {
          void handleCreateNotebook(opts);
          setShowNotebookDrawer(false);
        }}
        onUpdateNotebook={handleUpdateNotebook}
        onDuplicateNotebook={(id) => void handleDuplicateNotebook(id)}
        onDeleteNotebook={(id) => void handleDeleteNotebook(id)}
        onExportNotebookBackup={(id) => void handleExportNotebookBackup(id)}
        onOpenDataTransfer={() => {
          setPendingImportFile(null);
          setShowDataTransferModal(true);
        }}
      />

      {/* Device-to-Device Backup Export / Import Modal (.shironote) */}
      <DataTransferModal
        isOpen={showDataTransferModal}
        initialFile={pendingImportFile}
        existingNotebookCount={notebooks.length}
        existingPageCount={totalPageCountAllNotebooks}
        isExporting={isExportingBackup}
        onClose={() => {
          setShowDataTransferModal(false);
          setPendingImportFile(null);
        }}
        onExportAll={handleExportAllBackup}
        onConfirmImport={handleConfirmImportBackup}
      />

      {/* Page / Spread / All-Pages Export Modal (PNG / JPEG / PDF) */}
      {activeNotebook && focusedPage && (
        <NoteExportModal
          isOpen={showExportModal}
          notebookTitle={activeNotebook.title}
          focusedPage={focusedPage}
          focusedPageNumber={focusedPageIndex + 1}
          visibleSlots={visibleSlots}
          totalPages={pages.length}
          isSpreadMode={isSpreadMode && visibleSlots.length >= 2}
          onClose={() => setShowExportModal(false)}
          onRenderPreview={handleRenderExportPreview}
          onExport={handleExportNotePages}
        />
      )}

      {/* Transient Brush Size HUD */}
      {brushSizeHud && !toastState && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed ${
            (dockPosition === 'top' && !isDockCollapsed) ||
            dockPosition === 'bottom'
              ? 'top-[76px]'
              : 'top-4'
          } left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-xl bg-zinc-900/92 text-white px-3.5 py-2 text-xs font-medium shadow-lg pointer-events-none`}
        >
          <span
            className="inline-block rounded-full border border-white/70 shrink-0"
            style={{
              width: `${Math.min(24, Math.max(4, brushSizeHud.size * 0.42))}px`,
              height: `${Math.min(24, Math.max(4, brushSizeHud.size * 0.42))}px`,
              backgroundColor: brushSizeHud.isEraser
                ? '#f4f4f5'
                : brushSizeHud.color,
            }}
          />
          <span className="font-mono tabular-nums tracking-tight">
            {brushSizeHud.size}px
          </span>
        </div>
      )}

      {/* Transient Feedback Toast */}
      {toastState && (
        <div
          role="status"
          className={`fixed ${
            (dockPosition === 'top' && !isDockCollapsed) ||
            dockPosition === 'bottom'
              ? 'top-[76px]'
              : 'top-4'
          } left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)] flex items-center gap-2 rounded-xl bg-zinc-900/95 text-white px-3.5 py-2 text-xs font-medium shadow-lg pointer-events-none`}
        >
          {toastState.swatch && (
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/60 shrink-0"
              style={{backgroundColor: toastState.swatch}}
            />
          )}
          <span className={toastState.swatch ? 'font-mono' : 'leading-snug'}>
            {toastState.message}
          </span>
        </div>
      )}

      {/* Keyboard Shortcut Guide & Customizer Modal */}
      <ShortcutSettingsModal
        isOpen={showShortcutModal}
        shortcuts={shortcuts}
        isMac={isMac}
        onUpdateShortcut={handleUpdateShortcut}
        onResetDefaults={handleResetShortcuts}
        onClose={() => setShowShortcutModal(false)}
      />

      {/* Global Pressure Curve & Low-Latency Preview Editor Modal */}
      <PressureCurveModal
        isOpen={showPressureCurveModal}
        globalPressure={globalPressure}
        activeBrush={brushSettings}
        onChangeGlobalPressure={handleChangeGlobalPressure}
        onClose={() => setShowPressureCurveModal(false)}
      />

      {/* Offline Status Indicator */}
      <OfflineIndicator />
    </div>
  );
}
