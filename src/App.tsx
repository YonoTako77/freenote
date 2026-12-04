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
  BoardGridSettings,
  BoardRecord,
  BrushSettings,
  CameraState,
  CreativeToolType,
  CropRectScreen,
  DEFAULT_HISTORY_LIMIT,
  DockPopover,
  DockPosition,
  ExportScope,
  FIXED_LAYER_IDS,
  GlobalPressureSettings,
  LayerConfig,
  LayerId,
  MAX_LAYERS,
  MIN_LAYERS,
  SelectionLayerScope,
  ToolBrushProfileMap,
  ToolType,
  createDefaultCamera,
  createDefaultToolBrushProfiles,
  createNewBoard,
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
  deleteBoard,
  deleteBoardLayerTiles,
  duplicateBoard,
  importBoardsAndTiles,
  listBoards,
  loadAllTiles,
  loadBoardTiles,
  saveBoard,
} from './storage/boardDb';
import {
  BackupAppSettings,
  BackupImportMode,
  BackupPreview,
  buildBackupFilename,
  formatByteSize,
  packBackupArchive,
  prepareImportRecords,
} from './storage/backupArchive';
import {
  ClipboardSelectionData,
  InfiniteCanvasEngine,
} from './engine/InfiniteCanvasEngine';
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
  clamp,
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
import {BoardLibraryDrawer} from './components/BoardLibraryDrawer';
import {ClipboardPasteBar} from './components/ClipboardPasteBar';
import {CropSelectionOverlay} from './components/CropSelectionOverlay';
import {DataTransferModal} from './components/DataTransferModal';
import {ExportModal} from './components/ExportModal';
import {OfflineIndicator} from './components/PWAInstallButton';
import {PressureCurveModal} from './components/PressureCurveModal';
import {
  ActiveTransformSession,
  SelectionOverlay,
} from './components/SelectionOverlay';
import {ShortcutSettingsModal} from './components/ShortcutSettingsModal';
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

const DOCK_POS_STORAGE_KEY = 'shiroboard-dock-pos-v1';
const STYLUS_ONLY_STORAGE_KEY = 'shiroboard-stylus-only-v1';
const GLOBAL_PRESSURE_STORAGE_KEY = 'shiroboard-global-pressure-v1';
const TOOL_PROFILES_STORAGE_KEY = 'shiroboard-tool-profiles-v1';
const HISTORY_LIMIT_STORAGE_KEY = 'shiroboard-history-limit-v1';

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

interface TrackedPointer {
  id: number;
  x: number;
  y: number;
  pressure: number;
  pointerType: string;
}

interface FillOverlayState {
  mode: 'rect' | 'lasso';
  points: Point2D[]; // Screen coordinates while dragging
}

interface QueuedImageItem {
  file: File;
  targetLayerId: LayerId;
  dropWorld?: Point2D;
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<InfiniteCanvasEngine | null>(null);

  // Viewport size
  const [viewport, setViewport] = useState(() => ({
    vw: typeof window !== 'undefined' ? window.innerWidth : 1280,
    vh: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  // Multi-board state
  const [boards, setBoards] = useState<BoardRecord[]>([]);
  const [activeBoard, setActiveBoard] = useState<BoardRecord | null>(null);
  const [activeLayerId, setActiveLayerId] = useState<LayerId>('layer-1');
  const [camera, setCamera] = useState<CameraState>(createDefaultCamera);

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
  const [showBoardDrawer, setShowBoardDrawer] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showShortcutModal, setShowShortcutModal] = useState(false);
  const [showPressureCurveModal, setShowPressureCurveModal] = useState(false);
  const [showDataTransferModal, setShowDataTransferModal] = useState(false);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [exportingBoardId, setExportingBoardId] = useState<string | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(() =>
    loadShortcuts()
  );
  const isMac = useMemo(() => detectIsMac(), []);
  const [exportScope, setExportScope] = useState<ExportScope>('viewport');
  const [isSelectingCrop, setIsSelectingCrop] = useState(false);
  const [cropRect, setCropRect] = useState<CropRectScreen | null>(null);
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
  >(() => [...FIXED_LAYER_IDS]);

  // Session-wide in-memory Clipboard (survives board switches for cross-board paste)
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
    if (!activeBoard) return [];
    return resolveSelectionTargetLayerIds(
      activeBoard.layers,
      activeLayerId,
      selectionLayerScope,
      selectionCustomLayerIds
    );
  }, [
    activeBoard,
    activeLayerId,
    selectionLayerScope,
    selectionCustomLayerIds,
  ]);

  const isOverlayBlocking =
    isSelectingCrop ||
    showExportModal ||
    showBoardDrawer ||
    showShortcutModal ||
    showPressureCurveModal ||
    showDataTransferModal;

  // Live refs for 60fps pointer/RAF loops without stale closures
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const activeBoardRef = useRef(activeBoard);
  activeBoardRef.current = activeBoard;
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

  // Synchronize pointer ring immediately even when pointer is stationary
  // (e.g. keyboard brush size shortcuts, zoom, tool switch, Space hold, modals)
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
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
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

  // Persist board metadata & thumbnail (debounced)
  const boardSaveTimerRef = useRef<number | null>(null);
  const persistBoardMetadata = useCallback(
    (board: BoardRecord, updateThumb = false) => {
      const engine = engineRef.current;
      let nextBoard = {...board, updatedAt: Date.now()};
      if (updateThumb && engine) {
        nextBoard = {
          ...nextBoard,
          thumbnailDataUrl: engine.generateThumbnail(
            viewportRef.current.vw,
            viewportRef.current.vh,
            nextBoard.camera,
            nextBoard.layers,
            nextBoard.backgroundColor,
            resolveBoardGridSettings(nextBoard.grid)
          ),
        };
      }
      setBoards((prev) => {
        const exists = prev.some((b) => b.id === nextBoard.id);
        const list = exists
          ? prev.map((b) => (b.id === nextBoard.id ? nextBoard : b))
          : [nextBoard, ...prev];
        return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      void saveBoard(nextBoard);
    },
    []
  );

  const scheduleBoardSave = useCallback(
    (board: BoardRecord, updateThumb = false) => {
      if (boardSaveTimerRef.current !== null) {
        window.clearTimeout(boardSaveTimerRef.current);
      }
      boardSaveTimerRef.current = window.setTimeout(() => {
        boardSaveTimerRef.current = null;
        const latest = activeBoardRef.current;
        if (latest && latest.id === board.id) {
          persistBoardMetadata(
            {...latest, camera: cameraRef.current},
            updateThumb
          );
        }
      }, 650);
    },
    [persistBoardMetadata]
  );

  // Initialize Engine once
  if (!engineRef.current) {
    engineRef.current = new InfiniteCanvasEngine({
      historyLimit: historyLimitRef.current,
      onHistoryChange: () => {
        const eng = engineRef.current;
        if (!eng) return;
        setCanUndo(eng.canUndo());
        setCanRedo(eng.canRedo());
        setUndoCount(eng.getUndoCount());
        setRedoCount(eng.getRedoCount());
      },
      onDirtyChange: () => {
        const current = activeBoardRef.current;
        if (current) {
          persistBoardMetadata(
            {...current, camera: cameraRef.current},
            true
          );
        }
      },
    });
  }

  // Initial load from IndexedDB
  useEffect(() => {
    let mounted = true;
    void (async () => {
      let savedBoards = await listBoards();
      if (savedBoards.length === 0) {
        const first = createNewBoard('ボード 1');
        await saveBoard(first);
        savedBoards = [first];
      }
      if (!mounted) return;
      const target = savedBoards[0];
      const initialLayerId = target.layers[0]?.id ?? 'layer-1';
      setBoards(savedBoards);
      setActiveBoard(target);
      setCamera(target.camera);
      setActiveLayerId(initialLayerId);
      setSelectionCustomLayerIds(target.layers.map((l) => l.id));
      await engineRef.current?.loadBoard(target.id);
      if (mounted) {
        requestRender();
      }
    })();

    return () => {
      mounted = false;
    };
  }, [requestRender]);

  // Viewport resize listener (keeps canvas backing store 1:1 with CSS box across mobile/tablet/desktop)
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
      setViewport((prev) =>
        prev.vw === nextVw && prev.vh === nextVh
          ? prev
          : {vw: nextVw, vh: nextVh}
      );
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
  }, [requestRender, globalPressure.desynchronizedCanvas]);

  // Flush active strokes and dirty tiles when tab hides or page closes
  useEffect(() => {
    const flushAll = () => {
      finalizeCanvasInteractionsRef.current?.(true);
      void engineRef.current?.flushDirtyTiles();
      const b = activeBoardRef.current;
      if (b) {
        persistBoardMetadata({...b, camera: cameraRef.current}, true);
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
  }, [persistBoardMetadata]);

  // Synchronous viewport paint helper (shared by rAF loop and low-latency pen input)
  const lastDrawEventTimeStampRef = useRef<number>(-1);
  const lastDrawEventSourceRef = useRef<'down' | 'raw' | 'move'>('down');

  const renderViewportNow = useCallback(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    const board = activeBoardRef.current;
    if (!canvas || !engine || !board) return;
    engine.renderToViewport(
      canvas,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current,
      board.layers,
      board.backgroundColor,
      resolveBoardGridSettings(board.grid),
      {desynchronized: globalPressureRef.current.desynchronizedCanvas}
    );
    needsRenderRef.current = false;
  }, []);

  // Main 60fps RAF render loop (only paints when dirty)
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

  // Trigger render whenever camera, layers, board background color, grid, or desync mode changes
  useEffect(() => {
    requestRender();
  }, [
    camera,
    activeBoard?.layers,
    activeBoard?.backgroundColor,
    activeBoard?.grid,
    viewport,
    globalPressure.desynchronizedCanvas,
    requestRender,
  ]);

  // Selection & Non-Destructive Transform Helpers
  const applySelectionState = useCallback((region: SelectionRegion | null) => {
    activeSelectionRef.current = region;
    setActiveSelection(region);
    engineRef.current?.setSelectionMask(region);
  }, []);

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
      applySelectionState(committed);
      requestRender();
      if (!silent) {
        if (currentSession.mode === 'image') {
          if (!shouldAdvanceQueue) {
            const destLayer = activeBoardRef.current?.layers.find(
              (l) => l.id === currentSession.targetLayerIds[0]
            );
            showToast(
              `${destLayer?.name ?? '指定レイヤー'}へ画像を確定しました`
            );
          }
        } else if (currentSession.mode === 'paste') {
          const destLayer = activeBoardRef.current?.layers.find(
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
    applySelectionState(restored);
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

  // Keep paste destination layer valid across board switches (auto-fallback if hidden/locked)
  useEffect(() => {
    if (!activeBoard) return;
    pasteTargetManuallySetRef.current = false;
    const currentTarget = activeBoard.layers.find(
      (l) => l.id === pasteTargetLayerIdRef.current
    );
    if (currentTarget && isLayerEditable(currentTarget)) return;
    const activeLayerObj = activeBoard.layers.find(
      (l) => l.id === activeLayerIdRef.current
    );
    const fallback =
      (activeLayerObj && isLayerEditable(activeLayerObj)
        ? activeLayerObj
        : activeBoard.layers.find((l) => isLayerEditable(l))) ??
      activeBoard.layers[0];
    if (fallback) {
      pasteTargetLayerIdRef.current = fallback.id;
      setPasteTargetLayerId(fallback.id);
    }
  }, [activeBoard?.id]);

  const handleSelectLayer = useCallback(
    (id: LayerId) => {
      if (id !== activeLayerIdRef.current && transformSessionRef.current) {
        commitActiveTransform(true);
      }
      setActiveLayerId(id);
      if (!pasteTargetManuallySetRef.current) {
        const layerObj = activeBoardRef.current?.layers.find(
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
        const board = activeBoardRef.current;
        if (board) {
          const editable = resolveSelectionTargetLayerIds(
            board.layers,
            activeLayerIdRef.current,
            'custom',
            selectionCustomLayerIdsRef.current
          );
          if (editable.length === 0) {
            const visibleUnlocked = resolveSelectionTargetLayerIds(
              board.layers,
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

  // Board Switching & Management
  const handleSelectBoard = useCallback(
    async (boardId: string) => {
      if (activeBoardRef.current?.id === boardId) return;
      clearActiveSelection();
      setSelectionLayerScope('active');
      const engine = engineRef.current;
      if (engine && activeBoardRef.current) {
        await engine.flushDirtyTiles();
        persistBoardMetadata(
          {...activeBoardRef.current, camera: cameraRef.current},
          true
        );
      }

      const target = boards.find((b) => b.id === boardId);
      if (!target) return;
      const firstLayerId = target.layers[0]?.id ?? 'layer-1';
      setActiveBoard(target);
      setCamera(target.camera);
      setActiveLayerId(firstLayerId);
      setSelectionCustomLayerIds(target.layers.map((l) => l.id));
      await engine?.loadBoard(target.id);
      requestRender();
    },
    [boards, clearActiveSelection, persistBoardMetadata, requestRender]
  );

  const handleCreateBoard = useCallback(async () => {
    clearActiveSelection();
    setSelectionLayerScope('active');
    const engine = engineRef.current;
    if (engine && activeBoardRef.current) {
      await engine.flushDirtyTiles();
      persistBoardMetadata(
        {...activeBoardRef.current, camera: cameraRef.current},
        true
      );
    }

    const nextNum = boards.length + 1;
    const fresh = createNewBoard(`ボード ${nextNum}`);
    const firstLayerId = fresh.layers[0]?.id ?? 'layer-1';
    await saveBoard(fresh);
    setBoards((prev) => [fresh, ...prev]);
    setActiveBoard(fresh);
    setCamera(fresh.camera);
    setActiveLayerId(firstLayerId);
    setSelectionCustomLayerIds(fresh.layers.map((l) => l.id));
    await engine?.loadBoard(fresh.id);
    requestRender();
    showToast(`${fresh.title} を作成しました`);
  }, [
    boards.length,
    clearActiveSelection,
    persistBoardMetadata,
    requestRender,
    showToast,
  ]);

  const handleRenameBoard = useCallback(
    (boardId: string, title: string) => {
      const target = boards.find((b) => b.id === boardId);
      if (!target) return;
      const updated = {...target, title, updatedAt: Date.now()};
      if (activeBoardRef.current?.id === boardId) {
        setActiveBoard(updated);
      }
      persistBoardMetadata(updated, false);
    },
    [boards, persistBoardMetadata]
  );

  const handleDuplicateBoard = useCallback(
    async (boardId: string) => {
      const source = boards.find((b) => b.id === boardId);
      if (!source) return;
      if (activeBoardRef.current?.id === boardId) {
        await engineRef.current?.flushDirtyTiles();
      }
      const cloned = await duplicateBoard(source, `${source.title} のコピー`);
      setBoards((prev) => [cloned, ...prev]);
      showToast('ボードを複製しました');
    },
    [boards, showToast]
  );

  const handleDeleteBoard = useCallback(
    async (boardId: string) => {
      if (activeBoardRef.current?.id === boardId) {
        clearActiveSelection();
        setSelectionLayerScope('active');
      }
      await deleteBoard(boardId);
      const remaining = boards.filter((b) => b.id !== boardId);
      if (remaining.length === 0) {
        const fresh = createNewBoard('ボード 1');
        const firstLayerId = fresh.layers[0]?.id ?? 'layer-1';
        await saveBoard(fresh);
        setBoards([fresh]);
        setActiveBoard(fresh);
        setCamera(fresh.camera);
        setActiveLayerId(firstLayerId);
        setSelectionCustomLayerIds(fresh.layers.map((l) => l.id));
        await engineRef.current?.loadBoard(fresh.id);
        requestRender();
      } else {
        setBoards(remaining);
        if (activeBoardRef.current?.id === boardId) {
          const next = remaining[0];
          const firstLayerId = next.layers[0]?.id ?? 'layer-1';
          setActiveBoard(next);
          setCamera(next.camera);
          setActiveLayerId(firstLayerId);
          setSelectionCustomLayerIds(next.layers.map((l) => l.id));
          await engineRef.current?.loadBoard(next.id);
          requestRender();
        }
      }
      showToast('ボードを削除しました');
    },
    [boards, clearActiveSelection, requestRender, showToast]
  );

  // Offline Device-to-Device Backup Export & Import (.shiroboard)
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

  const flushActiveBoardSnapshot = useCallback(async () => {
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    const engine = engineRef.current;
    const current = activeBoardRef.current;
    if (!engine || !current) return;

    await engine.flushDirtyTiles();
    const freshThumb = engine.generateThumbnail(
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current,
      current.layers,
      current.backgroundColor,
      resolveBoardGridSettings(current.grid)
    );
    const updated: BoardRecord = {
      ...current,
      camera: {...cameraRef.current},
      thumbnailDataUrl: freshThumb,
      updatedAt: Date.now(),
    };
    await saveBoard(updated);
    setActiveBoard(updated);
    setBoards((prev) =>
      prev
        .map((b) => (b.id === updated.id ? updated : b))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    );
  }, [commitActiveTransform]);

  const handleExportAllBackup = useCallback(async () => {
    setIsExportingBackup(true);
    try {
      await flushActiveBoardSnapshot();
      const [allBoards, allTiles] = await Promise.all([
        listBoards(),
        loadAllTiles(),
      ]);
      const settings: BackupAppSettings = {
        shortcuts: shortcutsRef.current,
        dockPosition: dockPositionRef.current,
        stylusOnlyMode: stylusOnlyModeRef.current,
        globalPressure: globalPressureRef.current,
        toolBrushProfiles: toolProfilesRef.current,
        historyLimit: historyLimitRef.current,
      };
      const blob = packBackupArchive({
        scope: 'full',
        boards: allBoards,
        tiles: allTiles,
        settings,
      });
      triggerBlobDownload(blob, buildBackupFilename('full'));
      showToast(
        `全 ${allBoards.length} 件のボードと設定を書き出しました（${formatByteSize(blob.size)}）`
      );
    } catch {
      showToast('バックアップの書き出しに失敗しました');
    } finally {
      setIsExportingBackup(false);
    }
  }, [flushActiveBoardSnapshot, showToast, triggerBlobDownload]);

  const handleExportBoardBackup = useCallback(
    async (boardId: string) => {
      setExportingBoardId(boardId);
      try {
        if (activeBoardRef.current?.id === boardId) {
          await flushActiveBoardSnapshot();
        }
        const allBoards = await listBoards();
        const target = allBoards.find((b) => b.id === boardId);
        if (!target) {
          showToast('対象のボードが見つかりませんでした');
          return;
        }
        const tiles = await loadBoardTiles(boardId);
        const blob = packBackupArchive({
          scope: 'board',
          boards: [target],
          tiles,
        });
        triggerBlobDownload(blob, buildBackupFilename('board', target.title));
        showToast(
          `「${target.title}」を書き出しました（${formatByteSize(blob.size)}）`
        );
      } catch {
        showToast('ボードの書き出しに失敗しました');
      } finally {
        setExportingBoardId(null);
      }
    },
    [flushActiveBoardSnapshot, showToast, triggerBlobDownload]
  );

  const handleConfirmImportBackup = useCallback(
    async (
      file: File,
      preview: BackupPreview,
      mode: BackupImportMode,
      applySettings: boolean
    ) => {
      if (boardSaveTimerRef.current !== null) {
        window.clearTimeout(boardSaveTimerRef.current);
        boardSaveTimerRef.current = null;
      }
      if (mode === 'merge') {
        await flushActiveBoardSnapshot();
      }

      const {boards: importedBoards, tiles: importedTiles} =
        prepareImportRecords(file, preview, mode);

      await importBoardsAndTiles(importedBoards, importedTiles, mode);

      if (applySettings && preview.settings) {
        setShortcuts(preview.settings.shortcuts);
        saveShortcuts(preview.settings.shortcuts);

        setDockPosition(preview.settings.dockPosition);
        try {
          window.localStorage.setItem(
            DOCK_POS_STORAGE_KEY,
            preview.settings.dockPosition
          );
        } catch {
          // ignore storage errors
        }

        setStylusOnlyMode(preview.settings.stylusOnlyMode);
        try {
          window.localStorage.setItem(
            STYLUS_ONLY_STORAGE_KEY,
            String(preview.settings.stylusOnlyMode)
          );
        } catch {
          // ignore storage errors
        }

        if (preview.settings.globalPressure) {
          setGlobalPressure(preview.settings.globalPressure);
          globalPressureRef.current = preview.settings.globalPressure;
          saveGlobalPressureToStorage(preview.settings.globalPressure);
        }

        if (preview.settings.historyLimit !== undefined) {
          const importedLimit = normalizeHistoryLimit(
            preview.settings.historyLimit
          );
          historyLimitRef.current = importedLimit;
          setHistoryLimit(importedLimit);
          saveHistoryLimitToStorage(importedLimit);
          engineRef.current?.setHistoryLimit(importedLimit);
        }

        if (preview.settings.toolBrushProfiles) {
          toolProfilesRef.current = preview.settings.toolBrushProfiles;
          saveToolProfilesToStorage(preview.settings.toolBrushProfiles);
          const curKey = getBrushProfileKey(
            activeToolRef.current,
            brushSettingsRef.current.penVariant
          );
          if (curKey) {
            const prof = preview.settings.toolBrushProfiles[curKey];
            setBrushSettings((prev) => ({
              ...prev,
              ...prof,
            }));
          }
        }
      }

      const refreshedBoards = await listBoards();
      const firstImportedId = importedBoards[0]?.id;
      const targetBoard =
        refreshedBoards.find((b) => b.id === firstImportedId) ??
        refreshedBoards[0];

      setBoards(refreshedBoards);
      if (targetBoard) {
        const firstLayerId = targetBoard.layers[0]?.id ?? 'layer-1';
        clearActiveSelection();
        setSelectionLayerScope('active');
        setActiveBoard(targetBoard);
        setCamera(targetBoard.camera);
        setActiveLayerId(firstLayerId);
        setSelectionCustomLayerIds(targetBoard.layers.map((l) => l.id));
        await engineRef.current?.loadBoard(targetBoard.id);
        requestRender();
      }

      const settingsSuffix =
        applySettings && preview.settings ? '（設定も反映）' : '';
      showToast(
        mode === 'replace'
          ? `${importedBoards.length} 件のボードでデータを復元しました${settingsSuffix}`
          : `${importedBoards.length} 件のボードを追加取り込みしました${settingsSuffix}`
      );
    },
    [clearActiveSelection, flushActiveBoardSnapshot, requestRender, showToast]
  );

  // Dynamic layer mutations (1 to MAX_LAYERS)
  const updateActiveBoardLayers = useCallback(
    (updater: (layer: LayerConfig) => LayerConfig) => {
      setActiveBoard((prev) => {
        if (!prev) return prev;
        const nextLayers = prev.layers.map(updater);
        const updated = {...prev, layers: nextLayers, updatedAt: Date.now()};
        scheduleBoardSave(updated, true);
        return updated;
      });
      requestRender();
    },
    [requestRender, scheduleBoardSave]
  );

  const handleAddLayer = useCallback(() => {
    const board = activeBoardRef.current;
    if (!board) return;
    if (board.layers.length >= MAX_LAYERS) {
      showToast(`レイヤーは最大 ${MAX_LAYERS} 枚まで追加できます`);
      return;
    }
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    const newLayer = createNextLayer(board.layers);
    const activeIdx = board.layers.findIndex(
      (l) => l.id === activeLayerIdRef.current
    );
    const insertAt = activeIdx >= 0 ? activeIdx + 1 : board.layers.length;
    const nextLayers = reindexLayers([
      ...board.layers.slice(0, insertAt),
      newLayer,
      ...board.layers.slice(insertAt),
    ]);
    const updated: BoardRecord = {
      ...board,
      layers: nextLayers,
      updatedAt: Date.now(),
    };
    activeBoardRef.current = updated;
    setActiveBoard(updated);
    scheduleBoardSave(updated, true);

    activeLayerIdRef.current = newLayer.id;
    setActiveLayerId(newLayer.id);
    if (!pasteTargetManuallySetRef.current) {
      pasteTargetLayerIdRef.current = newLayer.id;
      setPasteTargetLayerId(newLayer.id);
    }
    setSelectionCustomLayerIds((prev) =>
      prev.includes(newLayer.id) ? prev : [...prev, newLayer.id]
    );
    requestRender();
    showToast(`${newLayer.name} を追加しました`);
  }, [commitActiveTransform, requestRender, scheduleBoardSave, showToast]);

  const handleDeleteLayer = useCallback(
    (id: LayerId) => {
      const board = activeBoardRef.current;
      if (!board) return;
      if (board.layers.length <= MIN_LAYERS) {
        showToast('最低1枚のレイヤーが必要です');
        return;
      }
      const targetIdx = board.layers.findIndex((l) => l.id === id);
      if (targetIdx < 0) return;
      const target = board.layers[targetIdx];
      if (target.locked) {
        showToast(`${target.name} はロック中です（解除後に削除できます）`);
        return;
      }

      clearImageQueue();
      if (transformSessionRef.current) {
        cancelActiveTransform();
      }
      clearActiveSelection();

      const remaining = board.layers.filter((l) => l.id !== id);
      const nextLayers = reindexLayers(remaining);
      const fallbackLayer =
        nextLayers[Math.min(targetIdx, nextLayers.length - 1)] ?? nextLayers[0];

      engineRef.current?.deleteLayerTiles(id);
      void deleteBoardLayerTiles(board.id, id);

      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      scheduleBoardSave(updated, true);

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

      requestRender();
      showToast(`${target.name} を削除しました`);
    },
    [
      cancelActiveTransform,
      clearActiveSelection,
      clearImageQueue,
      requestRender,
      scheduleBoardSave,
      showToast,
    ]
  );

  const handleMoveLayer = useCallback(
    (id: LayerId, direction: 'up' | 'down') => {
      const board = activeBoardRef.current;
      if (!board) return;
      const idx = board.layers.findIndex((l) => l.id === id);
      const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
      if (idx < 0 || targetIdx < 0 || targetIdx >= board.layers.length) return;

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const swapped = [...board.layers];
      const [moved] = swapped.splice(idx, 1);
      swapped.splice(targetIdx, 0, moved);
      const nextLayers = reindexLayers(swapped);
      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      scheduleBoardSave(updated, true);
      requestRender();
    },
    [commitActiveTransform, requestRender, scheduleBoardSave]
  );

  const handleHasLayerPixels = useCallback((id: LayerId): boolean => {
    return engineRef.current?.hasLayerPixels(id) ?? false;
  }, []);

  const handleToggleLayerVisibility = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      updateActiveBoardLayers((l) =>
        l.id === id ? {...l, visible: !l.visible} : l
      );
    },
    [commitActiveTransform, updateActiveBoardLayers]
  );

  const handleToggleLayerLock = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      updateActiveBoardLayers((l) =>
        l.id === id ? {...l, locked: !l.locked} : l
      );
    },
    [commitActiveTransform, updateActiveBoardLayers]
  );

  const handleChangeLayerOpacity = useCallback(
    (id: LayerId, opacity: number) => {
      updateActiveBoardLayers((l) => (l.id === id ? {...l, opacity} : l));
    },
    [updateActiveBoardLayers]
  );

  const handleRenameLayer = useCallback(
    (id: LayerId, newName: string) => {
      updateActiveBoardLayers((l) => (l.id === id ? {...l, name: newName} : l));
    },
    [updateActiveBoardLayers]
  );

  const handleClearLayer = useCallback(
    (id: LayerId) => {
      const targetLayer = activeBoardRef.current?.layers.find(
        (l) => l.id === id
      );
      if (targetLayer?.locked) {
        showToast(`${targetLayer.name} はロック中です（解除後にクリアできます）`);
        return;
      }
      if (transformSessionRef.current) {
        clearImageQueue();
        cancelActiveTransform();
      }
      engineRef.current?.clearLayer(id);
      requestRender();
      showToast('レイヤーの描画をクリアしました');
    },
    [cancelActiveTransform, clearImageQueue, requestRender, showToast]
  );

  // Selection Action Bar Operations
  const ensureActiveLayerEditable = useCallback((): boolean => {
    const board = activeBoardRef.current;
    if (!board) return false;
    const layer = board.layers.find((l) => l.id === activeLayerIdRef.current);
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
  }, [showToast]);

  const resolveEditableSelectionTargets = useCallback((): LayerId[] => {
    const board = activeBoardRef.current;
    if (!board) return [];
    const scope = selectionLayerScopeRef.current;
    if (scope === 'active') {
      return ensureActiveLayerEditable() ? [activeLayerIdRef.current] : [];
    }
    const targets = resolveSelectionTargetLayerIds(
      board.layers,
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
      if (!engine || !region) return null;

      const initialOffset =
        mode === 'duplicate'
          ? {
              x: 16 / Math.max(0.25, cameraRef.current.zoom),
              y: 16 / Math.max(0.25, cameraRef.current.zoom),
            }
          : undefined;

      const started = engine.beginSelectionTransform(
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
    [requestRender, resolveEditableSelectionTargets, showToast]
  );

  const handleCopyOrCutSelection = useCallback(
    (mode: 'copy' | 'cut') => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const engine = engineRef.current;
      const board = activeBoardRef.current;
      const region = activeSelectionRef.current;
      if (!engine || !board) return;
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
        targets,
        board.layers,
        region,
        board.id,
        mode
      );
      if (!extracted) {
        showToast('選択範囲に描画がありません');
        return;
      }

      clipboardRef.current = extracted;
      setClipboard(extracted);
      pasteTargetManuallySetRef.current = false;

      const activeLayerObj = board.layers.find(
        (l) => l.id === activeLayerIdRef.current
      );
      const defaultPasteLayer =
        (activeLayerObj && isLayerEditable(activeLayerObj)
          ? activeLayerObj
          : board.layers.find((l) => isLayerEditable(l))) ?? board.layers[0];
      if (defaultPasteLayer) {
        pasteTargetLayerIdRef.current = defaultPasteLayer.id;
        setPasteTargetLayerId(defaultPasteLayer.id);
      }

      if (mode === 'cut') {
        requestRender();
      }

      if (mode === 'cut') {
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
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;
      if (!clip) {
        showToast('クリップボードが空です');
        return;
      }

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }

      const targetId = explicitLayerId ?? pasteTargetLayerIdRef.current;
      const targetLayer = board.layers.find((l) => l.id === targetId);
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
      let pasteCenterWorld: Point2D = {x: cam.x, y: cam.y};

      if (clip.sourceBoardId === board.id) {
        const originScreen = worldToScreen(
          clip.originCenter.x,
          clip.originCenter.y,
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
            pasteCenterWorld = {...clip.originCenter};
          } else {
            const offsetWorld = 16 / Math.max(0.25, cam.zoom);
            pasteCenterWorld = {
              x: clip.originCenter.x + offsetWorld,
              y: clip.originCenter.y + offsetWorld,
            };
          }
        }
      }

      const started = engine.beginPasteTransform(
        targetLayer.id,
        clip,
        pasteCenterWorld
      );
      if (!started) return;

      activeLayerIdRef.current = targetLayer.id;
      setActiveLayerId(targetLayer.id);
      pasteTargetLayerIdRef.current = targetLayer.id;
      setPasteTargetLayerId(targetLayer.id);

      // Update React selection outline to match pasted shape while engine keeps previousSelectionMask for Cancel
      activeSelectionRef.current = clip.baseRegion;
      setActiveSelection(clip.baseRegion);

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
    [commitActiveTransform, requestRender, showToast]
  );

  // Per-Layer Image Insertion (File Picker + Canvas / Layer Row Drag & Drop + Sequential Queue)
  const startNextQueuedImage = useCallback(
    async (expectedGen: number) => {
      while (imageQueueRef.current.generation === expectedGen) {
        const nextItem = imageQueueRef.current.items.shift();
        if (!nextItem) {
          imageQueueRef.current.total = 0;
          imageQueueRef.current.processed = 0;
          return;
        }

        const board = activeBoardRef.current;
        const engine = engineRef.current;
        if (!board || !engine) {
          clearImageQueue();
          return;
        }

        const targetLayer = board.layers.find(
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

        if (imageQueueRef.current.generation !== expectedGen) {
          return;
        }

        const currentBoard = activeBoardRef.current;
        const currentEngine = engineRef.current;
        if (!currentBoard || !currentEngine) {
          clearImageQueue();
          return;
        }

        const freshLayer = currentBoard.layers.find(
          (l) => l.id === nextItem.targetLayerId
        );
        if (!freshLayer || !isLayerEditable(freshLayer)) {
          imageQueueRef.current.processed += 1;
          continue;
        }

        const cam = cameraRef.current;
        const {vw, vh} = viewportRef.current;
        const {worldWidth, worldHeight} = computeAutoFitWorldSize(
          decoded.naturalWidth,
          decoded.naturalHeight,
          vw,
          vh,
          cam.zoom,
          0.72
        );

        const centerWorld: Point2D = nextItem.dropWorld
          ? {...nextItem.dropWorld}
          : {x: cam.x, y: cam.y};
        const initialRotation = normalizeAngleRad(-cam.rotation);

        const started = currentEngine.beginImageInsertTransform(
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
    [clearImageQueue, requestRender, showToast]
  );
  startNextQueuedImageRef.current = startNextQueuedImage;

  const enqueueImageFiles = useCallback(
    (
      files: FileList | readonly File[],
      targetLayerId: LayerId,
      dropWorld?: Point2D
    ) => {
      const board = activeBoardRef.current;
      if (!board) return;

      const {valid, skippedCount} = extractImageFilesFromList(files);
      if (valid.length === 0) {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          if (f && f.name.toLowerCase().endsWith('.shiroboard')) {
            setPendingImportFile(f);
            setShowDataTransferModal(true);
            return;
          }
        }
        showToast(
          '対応していないファイル形式です（PNG / JPEG / WebP 等の画像に対応）'
        );
        return;
      }

      const targetLayer = board.layers.find((l) => l.id === targetLayerId);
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
          targetLayerId,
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
    [commitActiveTransform, showToast, startNextQueuedImage]
  );

  const handleRequestInsertImage = useCallback(
    (layerId: LayerId) => {
      const board = activeBoardRef.current;
      if (!board) return;
      const targetLayer = board.layers.find((l) => l.id === layerId);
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
    if (!engine || !region) return;
    engine.fillSelection(
      activeLayerIdRef.current,
      region,
      brushSettingsRef.current.color,
      brushSettingsRef.current.opacity
    );
    requestRender();
    const activeLayer = activeBoardRef.current?.layers.find(
      (l) => l.id === activeLayerIdRef.current
    );
    showToast(
      selectionLayerScopeRef.current !== 'active'
        ? `${activeLayer?.name ?? '現在のレイヤー'}を塗りつぶしました（塗りは現在のみ）`
        : '選択範囲を塗りつぶしました'
    );
  }, [ensureActiveLayerEditable, requestRender, showToast]);

  const handleClearSelectionPixels = useCallback(() => {
    const targets = resolveEditableSelectionTargets();
    if (targets.length === 0) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    if (!engine || !region) return;
    if (transformSessionRef.current) {
      cancelActiveTransform();
    }
    engine.clearSelection(targets, region);
    requestRender();
    showToast(
      targets.length > 1
        ? `${targets.length}枚のレイヤーの選択範囲内を消去しました`
        : '選択範囲内を消去しました'
    );
  }, [
    cancelActiveTransform,
    requestRender,
    resolveEditableSelectionTargets,
    showToast,
  ]);

  const handleFlipHorizontalInstant = useCallback(() => {
    const targets = resolveEditableSelectionTargets();
    if (targets.length === 0) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    if (!engine || !region) return;
    const nextRegion = engine.flipSelectionInstant(targets, region, 'horizontal');
    if (nextRegion) {
      applySelectionState(nextRegion);
      requestRender();
      showToast(
        targets.length > 1
          ? `${targets.length}枚のレイヤーを左右反転しました`
          : '選択範囲を左右反転しました'
      );
    }
  }, [
    applySelectionState,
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

  // Interactive Transform Gizmo Drag (window-level tracking for smooth corner/edge/rotate/move)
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
          // Opposite-corner / opposite-edge anchored scaling in rotated local space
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

          // Corner handles preserve aspect ratio by default; hold Shift for free stretch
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

  const handleChangeBackgroundColor = useCallback(
    (color: string) => {
      setActiveBoard((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          backgroundColor: color,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        scheduleBoardSave(updated, true);
        return updated;
      });
      requestRender();
    },
    [requestRender, scheduleBoardSave]
  );

  const handleUpdateBoardGrid = useCallback(
    (partial: Partial<BoardGridSettings>) => {
      setActiveBoard((prev) => {
        if (!prev) return prev;
        const currentGrid = resolveBoardGridSettings(prev.grid);
        const nextGrid = resolveBoardGridSettings({...currentGrid, ...partial});
        const updated: BoardRecord = {
          ...prev,
          grid: nextGrid,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        scheduleBoardSave(updated, true);
        return updated;
      });
      requestRender();
    },
    [requestRender, scheduleBoardSave]
  );

  const handleChangeDockPosition = useCallback((pos: DockPosition) => {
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
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;

      const worldPos = screenToWorld(
        clientX,
        clientY,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      const picked = engine.pickColorAt(
        worldPos,
        brushSettingsRef.current.eyedropperSource,
        activeLayerIdRef.current,
        board.layers,
        board.backgroundColor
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
    [showToast]
  );

  const performInstantEyedropperAtCursor = useCallback(() => {
    const cursor = lastCursorRef.current;
    if (cursor.insideCanvas) {
      performEyedropperPick(cursor.x, cursor.y, true);
    } else {
      handleSelectTool('eyedropper');
      showToast('キャンバス上で押すとクリック不要で色を即取得できます');
    }
  }, [handleSelectTool, performEyedropperPick, showToast]);

  const handleUpdateShortcut = useCallback(
    (actionId: ShortcutActionId, binding: KeyBinding) => {
      setShortcuts((prev) => {
        const next: ShortcutMap = {...prev};
        const conflictId = findConflictingAction(prev, binding, actionId);
        if (conflictId) {
          // Swap bindings cleanly so no action becomes unreachable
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

        // Switching between pencil and ink recalls each pen variant's tailored profile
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

  // Fill entire current visible viewport on active layer
  const handleFillWholeViewport = useCallback(() => {
    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!board || !engine) return;
    const activeLayer = board.layers.find((l) => l.id === activeLayerIdRef.current);
    if (activeLayer && !activeLayer.visible) {
      showToast('選択中のレイヤーは非表示です');
      return;
    }
    if (activeLayer?.locked) {
      showToast(`${activeLayer.name} はロック中です`);
      return;
    }

    const corners = getScreenRectWorldCorners(
      0,
      0,
      viewportRef.current.vw,
      viewportRef.current.vh,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current
    );
    engine.fillPolygon(
      activeLayerIdRef.current,
      corners,
      brushSettingsRef.current.color,
      brushSettingsRef.current.opacity
    );
    requestRender();
    showToast('表示範囲を塗りつぶしました');
  }, [requestRender, showToast]);

  // Camera HUD helpers
  const updateCamera = useCallback(
    (next: CameraState) => {
      cameraRef.current = next;
      setCamera(next);
      requestRender();
      if (activeBoardRef.current) {
        scheduleBoardSave({...activeBoardRef.current, camera: next}, false);
      }
    },
    [requestRender, scheduleBoardSave]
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

  const handleResetView = useCallback(() => {
    updateCamera(createDefaultCamera());
  }, [updateCamera]);

  // Undo / Redo actions + Progressive Auto-Repeat (Keyboard & Dock Buttons)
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
          // Return false so cancelling a transform never cascades into continuous undo
          return false;
        }
        const ok = engineRef.current?.undo({deferPersist}) ?? false;
        if (ok) {
          requestRender();
        }
        return ok;
      }
      if (transformSessionRef.current) return false;
      const ok = engineRef.current?.redo({deferPersist}) ?? false;
      if (ok) {
        requestRender();
      }
      return ok;
    },
    [cancelActiveTransform, requestRender]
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

      // Initial hold delay separates crisp single-tap from intentional continuous hold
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

  // Customizable Keyboard Shortcuts & Clickless Instant Eyedropper
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Never intercept while editing shortcuts, transferring backups, or typing inside form inputs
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

      // 1) Clickless instant eyedropper at current cursor position (default: Alt / Option)
      if (matchesKeyBinding(e, map.eyedropperInstant)) {
        e.preventDefault();
        if (!e.repeat) {
          performInstantEyedropperAtCursor();
        }
        return;
      }

      // 2) History (app-managed progressive auto-repeat works consistently across macOS/iPadOS/Windows)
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

      // 3) Brush sizing (allow smooth repeat while holding key)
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

      // 4) Canvas zoom & rotation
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

      // 5) Modals & panels
      if (matchesKeyBinding(e, map.toggleShortcuts)) {
        e.preventDefault();
        setShowShortcutModal((v) => !v);
        return;
      }
      if (matchesKeyBinding(e, map.exportImage)) {
        e.preventDefault();
        setActivePopover(null);
        setExportScope('viewport');
        setShowExportModal(true);
        return;
      }
      if (matchesKeyBinding(e, map.toggleLayers)) {
        e.preventDefault();
        setIsDockCollapsed(false);
        setActivePopover((prev) => (prev === 'layers' ? null : 'layers'));
        return;
      }

      // Selection & Transform quick keys (Enter / Escape / Delete / Backspace)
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

      // 6) View resets
      if (matchesKeyBinding(e, map.resetRotation)) {
        e.preventDefault();
        handleResetRotation();
        return;
      }
      if (matchesKeyBinding(e, map.resetView)) {
        e.preventDefault();
        handleResetView();
        return;
      }

      // 7) Direct layer selection (1st-4th layer in stack order)
      if (matchesKeyBinding(e, map.layer1)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[0];
        if (target) handleSelectLayer(target.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer2)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[1];
        if (target) handleSelectLayer(target.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer3)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[2];
        if (target) handleSelectLayer(target.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer4)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[3];
        if (target) handleSelectLayer(target.id);
        return;
      }

      // 8) Drawing & Selection tools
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
    handlePasteFromClipboard,
    handleResetRotation,
    handleResetView,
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
    if (isOverlayBlocking) {
      return;
    }
    if (e.button === 2) return; // ignore right click

    // Promote to touch-capable dynamically if touch or stylus input is observed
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

    // True Palm Rejection: never let a resting palm/finger interrupt an active stylus stroke
    const isPenActionActive =
      state.primaryPointerId !== null &&
      state.primaryPointerType === 'pen' &&
      state.mode !== 'idle' &&
      state.mode !== 'gesture' &&
      state.mode !== 'touch-ignored';
    if (e.pointerType === 'touch' && isPenActionActive) {
      return;
    }

    // If a previous single-pointer interaction was left lingering (missed up/cancel),
    // cleanly finalize it before beginning a new independent action.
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
      // Ignore if browser/OS rejects capture (e.g. near system edge gesture zone)
    }

    // Auto-close any open popover as soon as user interacts with canvas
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

    // 2nd finger touched down -> seamlessly switch to 2-finger Pan + Pinch + Rotate!
    const activeTouches = getActiveTouchPointers();
    if (e.pointerType === 'touch' && activeTouches.length >= 2) {
      if (state.mode === 'draw') {
        // Cancel any accidental first-finger dot if within gesture entry window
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

    // Stylus-Only Mode: ignore 1-finger touch on canvas (keep tracking so a 2nd finger enters 2-finger gesture)
    if (e.pointerType === 'touch' && stylusOnlyModeRef.current) {
      if (state.mode === 'gesture') return;
      state.mode = 'touch-ignored';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = 'touch';
      state.ignoredTouchStartScreen = {x: e.clientX, y: e.clientY};
      state.ignoredTouchMaxDist = 0;
      return;
    }

    // If a stylus/mouse starts while a single palm was resting in touch-ignored, override cleanly
    if (state.mode === 'touch-ignored' && e.pointerType !== 'touch') {
      state.ignoredTouchStartScreen = null;
      state.ignoredTouchMaxDist = 0;
    }

    // Single pointer interaction
    const tool = activeToolRef.current;
    const isMiddleClick = e.button === 1;
    if (tool === 'hand' || spacePressedRef.current || isMiddleClick) {
      state.mode = 'pan';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = e.pointerType;
      state.lastPanScreen = {x: e.clientX, y: e.clientY};
      return;
    }

    // Clicking outside the floating transform box commits the transform cleanly
    if (transformSessionRef.current) {
      const wasImageMode = transformSessionRef.current.mode === 'image';
      commitActiveTransform();
      if (tool !== 'select' || wasImageMode) {
        return;
      }
    }

    if (tool === 'eyedropper') {
      if (e.pointerType === 'touch') {
        // Defer pick until single-finger release so 2-finger pinch/rotate never accidentally picks
        state.mode = 'eyedropper-tap';
        state.primaryPointerId = e.pointerId;
        state.primaryPointerType = e.pointerType;
        state.eyedropperStartScreen = {x: e.clientX, y: e.clientY};
      } else {
        performEyedropperPick(e.clientX, e.clientY);
      }
      return;
    }

    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!board || !engine) return;

    const worldPos = screenToWorld(
      e.clientX,
      e.clientY,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current
    );

    if (tool === 'select') {
      // Dragging inside an existing selection seamlessly lifts & moves its pixels
      if (
        activeSelectionRef.current &&
        pointInPolygon(worldPos, activeSelectionRef.current.worldPoints)
      ) {
        activePointersRef.current.delete(e.pointerId);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore if not captured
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

    const currentLayer = board.layers.find(
      (l) => l.id === activeLayerIdRef.current
    );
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
        handleFillWholeViewport();
        return;
      }
      if (mode === 'bucket') {
        const filled = engine.floodFill(
          activeLayerIdRef.current,
          worldPos,
          viewportRef.current.vw,
          viewportRef.current.vh,
          cameraRef.current,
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
      activeLayerIdRef.current,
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
          // Deduplicate sub-events already delivered by pointerrawupdate before VSync pointermove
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
  }, [globalPressure.desynchronizedCanvas, processDrawPointerEvent, syncBrushCursorElement]);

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

    // If mouse/stylus returned to the canvas after being released outside the viewport,
    // immediately finalize the active interaction instead of continuing phantom drawing.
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

    if (state.mode === 'touch-ignored' && state.primaryPointerId === e.pointerId) {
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

      // World anchor point under the previous midpoint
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

      // Keep anchorWorld pinned directly under the new midpoint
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
        const last =
          state.fillScreenPoints[state.fillScreenPoints.length - 1];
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
          // Ignore if capture was already revoked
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

    // Strictly idempotent: skip duplicate completion signals (e.g. pointerup -> lostpointercapture -> window pointerup)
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
        // Ignore if capture was already released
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
      // Quietly hint once per 12s only when a deliberate 1-finger drag finishes without becoming a 2-finger gesture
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

    if (state.mode === 'draw') {
      // Commit drawn stroke cleanly up to the last valid coordinate on release or capture loss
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
      if (isExplicitRelease && state.fillScreenPoints.length >= 2) {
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
      if (isExplicitRelease && state.fillScreenPoints.length >= 3) {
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
      if (isExplicitRelease && state.selectStartScreen) {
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
          applySelectionState(region);
        } else {
          // Tiny click outside clears existing selection cleanly
          applySelectionState(null);
        }
      }
    }

    resetInteractionToIdle();
  };

  finalizeCanvasInteractionsRef.current = finalizeAllCanvasInteractions;
  finalizeSinglePointerRef.current = finalizeSinglePointer;

  // Window-level pointerup / pointercancel safety net for releases outside viewport/iframe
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
    if (isOverlayBlocking) {
      return;
    }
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

    // Zoom smoothly toward mouse cursor position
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

  // Start crop selection flow
  const handleStartCropSelection = () => {
    setShowExportModal(false);
    setActivePopover(null);
    if (!cropRect) {
      const marginX = Math.round(viewport.vw * 0.16);
      const marginY = Math.round(viewport.vh * 0.18);
      setCropRect({
        x: marginX,
        y: marginY,
        width: Math.max(120, viewport.vw - marginX * 2),
        height: Math.max(120, viewport.vh - marginY * 2),
      });
    }
    setExportScope('selection');
    setIsSelectingCrop(true);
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
    () => activeBoard?.layers.find((l) => l.id === activeLayerId) ?? null,
    [activeBoard, activeLayerId]
  );
  const isActiveLayerEditableForDrop = activeLayerObj
    ? isLayerEditable(activeLayerObj)
    : false;

  return (
    <div
      className="relative w-screen h-[100dvh] overflow-hidden select-none"
      style={{backgroundColor: activeBoard?.backgroundColor ?? '#FFFFFF'}}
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
      {/* Infinite Canvas Viewport */}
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

      {/* Real-scale Brush Size Cursor Ring (outer ring only, zero center dot) */}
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
      {!isSelectingCrop && activeBoard && (
        <SelectionOverlay
          vw={viewport.vw}
          vh={viewport.vh}
          camera={camera}
          dockPosition={dockPosition}
          isDockCollapsed={isDockCollapsed}
          hasClipboard={Boolean(clipboard)}
          copyShortcutHint={formatKeyBinding(shortcuts.copySelection, isMac)}
          cutShortcutHint={formatKeyBinding(shortcuts.cutSelection, isMac)}
          layers={activeBoard.layers}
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

      {/* Full-Canvas Drag & Drop Visual Feedback Overlay (stays below LayerPanel z-30 so layer rows remain directly droppable) */}
      {isCanvasDragOver && !isOverlayBlocking && activeBoard && activeLayerObj && (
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
                  {activeLayerObj.name} へ画像をドロップして挿入
                </p>
                <p className="mt-1.5 text-xs text-zinc-500 leading-relaxed">
                  ドロップした位置に配置し、サイズ・回転を調整して確定できます
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-amber-800">
                  {activeLayerObj.name} は
                  {!activeLayerObj.visible ? '非表示' : 'ロック中'}です
                </p>
                <p className="mt-1.5 text-xs text-zinc-600 leading-relaxed">
                  {activePopover === 'layers'
                    ? 'レイヤーパネルの他のレイヤー行へ直接ドロップして挿入できます'
                    : '別のレイヤーを選択するか、表示・ロックを解除してからドロップしてください'}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Floating Clipboard Paste Bar (persists across deselect & board switches) */}
      {clipboard && !transformSession && !isOverlayBlocking && activeBoard && (
        <ClipboardPasteBar
          clipboard={clipboard}
          layers={activeBoard.layers}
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

      {/* Unified Single-Edge Studio Dock (Other 3 Edges Completely Open) */}
      {!isSelectingCrop && activeBoard && (
        <UnifiedEdgeDock
          dockPosition={dockPosition}
          isCollapsed={isDockCollapsed}
          isActivelyDrawing={isActivelyDrawing}
          isTouchDevice={isTouchDevice}
          stylusOnlyMode={stylusOnlyMode}
          activePopover={activePopover}
          board={activeBoard}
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
          onFillWholeViewport={handleFillWholeViewport}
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
          onUpdateBoardGrid={handleUpdateBoardGrid}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onStartHistoryRepeat={(dir) => startHistoryRepeat(dir, 'button')}
          onStopHistoryRepeat={stopHistoryRepeat}
          onChangeHistoryLimit={handleChangeHistoryLimit}
          onZoomStep={handleZoomStep}
          onRotateStep={handleRotateStep}
          onResetRotation={handleResetRotation}
          onResetView={handleResetView}
          onOpenBoardDrawer={() => setShowBoardDrawer(true)}
          onOpenDataTransfer={() => {
            setPendingImportFile(null);
            setShowDataTransferModal(true);
          }}
          onOpenExportModal={() => {
            setExportScope('viewport');
            setShowExportModal(true);
          }}
          onOpenShortcutModal={() => setShowShortcutModal(true)}
          onOpenPressureCurveModal={() => setShowPressureCurveModal(true)}
        />
      )}

      {/* Multi-Board Offline Library Drawer */}
      <BoardLibraryDrawer
        isOpen={showBoardDrawer}
        boards={boards}
        activeBoardId={activeBoard?.id ?? ''}
        isExportingBackup={isExportingBackup}
        exportingBoardId={exportingBoardId}
        onClose={() => setShowBoardDrawer(false)}
        onSelectBoard={(id) => void handleSelectBoard(id)}
        onCreateBoard={() => void handleCreateBoard()}
        onRenameBoard={handleRenameBoard}
        onDuplicateBoard={(id) => void handleDuplicateBoard(id)}
        onDeleteBoard={(id) => void handleDeleteBoard(id)}
        onExportAllBackup={() => void handleExportAllBackup()}
        onExportBoardBackup={(id) => void handleExportBoardBackup(id)}
        onOpenDataTransfer={() => {
          setPendingImportFile(null);
          setShowDataTransferModal(true);
        }}
      />

      {/* Device-to-Device Backup Export / Import Modal */}
      <DataTransferModal
        isOpen={showDataTransferModal}
        initialFile={pendingImportFile}
        existingBoardCount={boards.length}
        isExporting={isExportingBackup}
        onClose={() => {
          setShowDataTransferModal(false);
          setPendingImportFile(null);
        }}
        onExportAll={handleExportAllBackup}
        onConfirmImport={handleConfirmImportBackup}
      />

      {/* Interactive Crop Selection Overlay */}
      {isSelectingCrop && cropRect && (
        <CropSelectionOverlay
          vw={viewport.vw}
          vh={viewport.vh}
          initialRect={cropRect}
          onConfirm={(confirmed) => {
            setCropRect(confirmed);
            setIsSelectingCrop(false);
            setExportScope('selection');
            setShowExportModal(true);
          }}
          onCancel={() => {
            setIsSelectingCrop(false);
            setShowExportModal(true);
          }}
        />
      )}

      {/* Viewport / Selection Export Modal */}
      {activeBoard && engineRef.current && (
        <ExportModal
          isOpen={showExportModal}
          boardTitle={activeBoard.title}
          backgroundColor={activeBoard.backgroundColor}
          grid={resolveBoardGridSettings(activeBoard.grid)}
          scope={exportScope}
          cropRect={cropRect}
          vw={viewport.vw}
          vh={viewport.vh}
          camera={camera}
          layers={activeBoard.layers}
          engine={engineRef.current}
          onChangeScope={setExportScope}
          onStartCropSelection={handleStartCropSelection}
          onClose={() => setShowExportModal(false)}
          onExportComplete={showToast}
        />
      )}

      {/* Transient Brush Size HUD (Keyboard Shortcut Feedback) */}
      {brushSizeHud && !toastState && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed ${
            (dockPosition === 'top' && !isDockCollapsed) ||
            (dockPosition === 'bottom' &&
              Boolean(clipboard) &&
              !transformSession &&
              !isOverlayBlocking)
              ? 'top-[74px]'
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
            (dockPosition === 'bottom' &&
              Boolean(clipboard) &&
              !transformSession &&
              !isOverlayBlocking)
              ? 'top-[74px]'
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
