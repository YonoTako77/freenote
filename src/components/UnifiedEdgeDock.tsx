import React, {useRef} from 'react';
import {
  BookOpen,
  Brush,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDashed,
  Compass,
  Download,
  Droplets,
  Eraser,
  FileArchive,
  Hand,
  Keyboard,
  Lasso,
  Layers,
  ListTree,
  Lock,
  Maximize2,
  Minus,
  MoreHorizontal,
  PaintBucket,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  PenTool,
  Pencil,
  Pipette,
  Plus,
  Pointer,
  Redo2,
  RotateCcw,
  RotateCw,
  SprayCan,
  SquareDashed,
  Undo2,
  X,
} from 'lucide-react';
import {
  BindingDirection,
  BoardGridSettings,
  BookmarkColor,
  BrushSettings,
  CameraState,
  CreativeToolType,
  DockPopover,
  DockPosition,
  EyedropperSource,
  FillMode,
  GlobalPressureSettings,
  HISTORY_LIMIT_PRESETS,
  LayerId,
  MAX_HISTORY_LIMIT,
  MIN_HISTORY_LIMIT,
  PRESET_SWATCHES,
  PageRecord,
  PageSlot,
  PenVariant,
  SelectionLayerScope,
  SelectionShape,
  ToolType,
  getBookmarkColorMeta,
  isLayerEditable,
  resolveBoardGridSettings,
} from '../types/board';
import {radToDeg} from '../engine/cameraMath';
import {PRESSURE_CURVE_PRESETS} from '../engine/strokeDynamics';
import {
  PENCIL_HARDNESS_ORDER,
  PENCIL_HARDNESS_SPECS,
} from '../engine/pencilEngine';
import {LayerPanel} from './LayerPanel';
import {PWAInstallButton} from './PWAInstallButton';
import {PageControlPopover} from './PageControlPopover';

interface UnifiedEdgeDockProps {
  dockPosition: DockPosition;
  isCollapsed: boolean;
  isActivelyDrawing: boolean;
  isTouchDevice: boolean;
  stylusOnlyMode: boolean;
  activePopover: DockPopover;
  notebookTitle: string;
  bindingDirection: BindingDirection;
  totalPages: number;
  visibleSlots: PageSlot[];
  isLandscape: boolean;
  isSpreadMode: boolean;
  canGoPrev: boolean;
  willAppendOnNext: boolean;
  pageLabel: string;
  page: PageRecord;
  activeLayerId: LayerId;
  activeTool: ToolType;
  lastCreativeTool: CreativeToolType;
  brushSettings: BrushSettings;
  globalPressure: GlobalPressureSettings;
  selectionLayerScope: SelectionLayerScope;
  selectionCustomLayerIds: readonly LayerId[];
  resolvedSelectionTargetLayerIds: readonly LayerId[];
  camera: CameraState;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  historyLimit: number;
  shortcutHints: {
    tools: Partial<Record<ToolType, string>>;
    undo: string;
    redo: string;
    exportImage: string;
    toggleShortcuts: string;
    toggleLayers: string;
    toggleToc: string;
  };
  onChangeDockPosition: (pos: DockPosition) => void;
  onToggleCollapse: () => void;
  onToggleStylusOnly: () => void;
  onSetActivePopover: (popover: DockPopover) => void;
  onSelectTool: (tool: ToolType, keepPopoverOpen?: boolean) => void;
  onUpdateBrushSettings: (partial: Partial<BrushSettings>) => void;
  onChangeSelectionLayerScope: (scope: SelectionLayerScope) => void;
  onToggleSelectionCustomLayer: (id: LayerId) => void;
  onFillWholePage: () => void;
  onSelectLayer: (id: LayerId) => void;
  onAddLayer: () => void;
  onDeleteLayer: (id: LayerId) => void;
  onMoveLayer: (id: LayerId, direction: 'up' | 'down') => void;
  hasLayerPixels: (id: LayerId) => boolean;
  onToggleLayerVisibility: (id: LayerId) => void;
  onToggleLayerLock: (id: LayerId) => void;
  onChangeLayerOpacity: (id: LayerId, opacity: number) => void;
  onRenameLayer: (id: LayerId, name: string) => void;
  onClearLayer: (id: LayerId) => void;
  onRequestInsertImage: (id: LayerId) => void;
  onDropImagesOnLayer: (id: LayerId, files: FileList) => void;
  onChangeBackgroundColor: (color: string) => void;
  onUpdatePageGrid: (partial: Partial<BoardGridSettings>) => void;
  onUndo: () => void;
  onRedo: () => void;
  onStartHistoryRepeat: (direction: 'undo' | 'redo') => void;
  onStopHistoryRepeat: () => void;
  onChangeHistoryLimit: (limit: number) => void;
  onZoomStep: (factor: number) => void;
  onRotateStep: (deltaDeg: number) => void;
  onResetRotation: () => void;
  onResetView: () => void;
  onPrevPage: () => void;
  onNextPage: () => void;
  onToggleSpreadMode: () => void;
  onFocusPage: (pageId: string) => void;
  onUpdatePageMeta: (
    pageId: string,
    patch: {title?: string; bookmarkColor?: BookmarkColor | null}
  ) => void;
  onOpenNotebookDrawer: () => void;
  onOpenTocDrawer: () => void;
  onOpenDataTransfer: () => void;
  onOpenExportModal: () => void;
  onOpenShortcutModal: () => void;
  onOpenPressureCurveModal: () => void;
}

const CREATIVE_TOOLS: Array<{
  id: CreativeToolType;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'pen', label: 'ペン', icon: Pencil},
  {id: 'watercolor', label: '水彩', icon: Droplets},
  {id: 'oil', label: '油彩', icon: Brush},
  {id: 'spray', label: 'スプレー', icon: SprayCan},
  {id: 'fill', label: '塗り', icon: PaintBucket},
  {id: 'select', label: '選択', icon: SquareDashed},
];

const SELECTION_SHAPES: Array<{
  id: SelectionShape;
  label: string;
  desc: string;
  icon: React.FC<{className?: string}>;
}> = [
  {
    id: 'lasso',
    label: '自由',
    desc: 'なぞって自由に選択範囲を作成',
    icon: Lasso,
  },
  {
    id: 'rect',
    label: '矩形',
    desc: 'ドラッグで四角形を選択（Shiftで正方形）',
    icon: SquareDashed,
  },
  {
    id: 'ellipse',
    label: '円・楕円',
    desc: 'ドラッグで楕円を選択（Shiftで真円）',
    icon: CircleDashed,
  },
];

const SELECTION_LAYER_SCOPES: ReadonlyArray<{
  id: SelectionLayerScope;
  label: string;
}> = [
  {id: 'active', label: '現在'},
  {id: 'visible', label: '表示中'},
  {id: 'custom', label: '個別'},
];

const PEN_VARIANTS: Array<{
  id: PenVariant;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'pencil', label: '鉛筆', icon: Pencil},
  {id: 'ink', label: 'インクペン', icon: PenTool},
];

const FILL_MODES: Array<{
  id: FillMode;
  label: string;
  desc: string;
  icon: React.FC<{className?: string}>;
}> = [
  {
    id: 'bucket',
    label: '閉領域',
    desc: 'タップした囲み内を塗りつぶし',
    icon: PaintBucket,
  },
  {
    id: 'rect',
    label: '矩形範囲',
    desc: 'ドラッグした四角形を塗りつぶし',
    icon: SquareDashed,
  },
  {
    id: 'lasso',
    label: '自由範囲',
    desc: 'なぞって囲んだ範囲を塗りつぶし',
    icon: Lasso,
  },
  {
    id: 'all',
    label: '全体塗り',
    desc: 'フォーカス中ページ全体を一括塗りつぶし',
    icon: Maximize2,
  },
];

const EYEDROPPER_SOURCES: Array<{
  id: EyedropperSource;
  label: string;
  desc: string;
}> = [
  {
    id: 'all',
    label: '全レイヤー',
    desc: '表示されている全レイヤーの見た目通りの色を取得',
  },
  {
    id: 'active',
    label: '選択レイヤー',
    desc: '現在選択中のレイヤーに描かれた色のみを取得',
  },
];

const DOCK_POSITIONS: Array<{
  id: DockPosition;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'top', label: '上', icon: PanelTop},
  {id: 'bottom', label: '下', icon: PanelBottom},
  {id: 'left', label: '左', icon: PanelLeft},
  {id: 'right', label: '右', icon: PanelRight},
];

function isCreativeTool(tool: ToolType): tool is CreativeToolType {
  return (
    tool === 'pen' ||
    tool === 'watercolor' ||
    tool === 'oil' ||
    tool === 'spray' ||
    tool === 'fill' ||
    tool === 'select'
  );
}

export const UnifiedEdgeDock: React.FC<UnifiedEdgeDockProps> = ({
  dockPosition,
  isCollapsed,
  isActivelyDrawing,
  isTouchDevice,
  stylusOnlyMode,
  activePopover,
  notebookTitle,
  bindingDirection,
  totalPages,
  visibleSlots,
  isLandscape,
  isSpreadMode,
  canGoPrev,
  willAppendOnNext,
  pageLabel,
  page,
  activeLayerId,
  activeTool,
  lastCreativeTool,
  brushSettings,
  globalPressure,
  selectionLayerScope,
  selectionCustomLayerIds,
  resolvedSelectionTargetLayerIds,
  camera,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  historyLimit,
  shortcutHints,
  onChangeDockPosition,
  onToggleCollapse,
  onToggleStylusOnly,
  onSetActivePopover,
  onSelectTool,
  onUpdateBrushSettings,
  onChangeSelectionLayerScope,
  onToggleSelectionCustomLayer,
  onFillWholePage,
  onSelectLayer,
  onAddLayer,
  onDeleteLayer,
  onMoveLayer,
  hasLayerPixels,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onChangeLayerOpacity,
  onRenameLayer,
  onClearLayer,
  onRequestInsertImage,
  onDropImagesOnLayer,
  onChangeBackgroundColor,
  onUpdatePageGrid,
  onUndo,
  onRedo,
  onStartHistoryRepeat,
  onStopHistoryRepeat,
  onChangeHistoryLimit,
  onZoomStep,
  onRotateStep,
  onResetRotation,
  onResetView,
  onPrevPage,
  onNextPage,
  onToggleSpreadMode,
  onFocusPage,
  onUpdatePageMeta,
  onOpenNotebookDrawer,
  onOpenTocDrawer,
  onOpenDataTransfer,
  onOpenExportModal,
  onOpenShortcutModal,
  onOpenPressureCurveModal,
}) => {
  const pointerTriggeredHistoryRef = useRef<'undo' | 'redo' | null>(null);
  const isVertical = dockPosition === 'left' || dockPosition === 'right';
  const zoomPercent = Math.round(camera.zoom * 100);
  const rawDeg = Math.round(radToDeg(camera.rotation));
  const displayDeg = rawDeg === -0 ? 0 : rawDeg;

  // Page navigation & display helpers
  const leftIsNext = bindingDirection === 'rtl';
  const handleLeftPageFlip = leftIsNext ? onNextPage : onPrevPage;
  const handleRightPageFlip = leftIsNext ? onPrevPage : onNextPage;
  const leftFlipDisabled = leftIsNext ? false : !canGoPrev;
  const rightFlipDisabled = leftIsNext ? !canGoPrev : false;
  const leftFlipAppends = leftIsNext && willAppendOnNext;
  const rightFlipAppends = !leftIsNext && willAppendOnNext;

  const sortedSlotNumbers = visibleSlots
    .map((s) => s.pageIndex + 1)
    .sort((a, b) => a - b);
  const pageRangeText =
    sortedSlotNumbers.length === 2
      ? `P.${sortedSlotNumbers[0]}–${sortedSlotNumbers[1]}`
      : `P.${sortedSlotNumbers[0] ?? 1}`;
  const compactPageText =
    sortedSlotNumbers.length === 2
      ? `${sortedSlotNumbers[0]}–${sortedSlotNumbers[1]}`
      : `P${sortedSlotNumbers[0] ?? 1}`;
  const focusedBookmark = getBookmarkColorMeta(page.bookmarkColor);

  const currentCreativeId: CreativeToolType = isCreativeTool(activeTool)
    ? activeTool
    : lastCreativeTool;
  const activeCreativeMeta =
    CREATIVE_TOOLS.find((t) => t.id === currentCreativeId) ?? CREATIVE_TOOLS[0];
  const ActiveCreativeIcon = activeCreativeMeta.icon;
  const creativeIsActive = isCreativeTool(activeTool);

  const isEyedropper = activeTool === 'eyedropper';
  const isEraser = activeTool === 'eraser';
  const isSelectTool = activeTool === 'select';
  const showBrushSize =
    activeTool !== 'fill' &&
    activeTool !== 'hand' &&
    !isEyedropper &&
    !isSelectTool;
  const showOpacity =
    activeTool !== 'hand' && !isEyedropper && !isSelectTool;
  const showColor =
    activeTool !== 'eraser' &&
    activeTool !== 'hand' &&
    !isEyedropper &&
    !isSelectTool;

  const fadeClass = isActivelyDrawing
    ? 'opacity-20 pointer-events-none'
    : 'opacity-100';

  const togglePopover = (target: Exclude<DockPopover, null>) => {
    onSetActivePopover(activePopover === target ? null : target);
  };

  const isCompactLayerMode = page.layers.length > 4;
  const activeLayerPos = Math.max(
    0,
    page.layers.findIndex((l) => l.id === activeLayerId)
  );
  const activeLayerObj = page.layers[activeLayerPos] ?? page.layers[0];
  const canStepLayerUp = activeLayerPos < page.layers.length - 1;
  const canStepLayerDown = activeLayerPos > 0;
  const stepActiveLayer = (delta: 1 | -1) => {
    const next = page.layers[activeLayerPos + delta];
    if (next) {
      if (activePopover && activePopover !== 'layers') {
        onSetActivePopover(null);
      }
      onSelectLayer(next.id);
    }
  };

  // Collapsed single expand chip on chosen edge
  if (isCollapsed) {
    const collapsedPosClass: Record<DockPosition, string> = {
      top: 'top-2.5 left-1/2 -translate-x-1/2 pt-safe',
      bottom: 'bottom-2.5 left-1/2 -translate-x-1/2 pb-safe',
      left: 'left-2.5 top-1/2 -translate-y-1/2',
      right: 'right-2.5 top-1/2 -translate-y-1/2',
    };

    const ExpandIcon =
      dockPosition === 'top'
        ? ChevronDown
        : dockPosition === 'bottom'
          ? ChevronUp
          : dockPosition === 'left'
            ? ChevronRight
            : ChevronLeft;

    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className={`fixed z-[32] transition-opacity duration-150 ${collapsedPosClass[dockPosition]} ${fadeClass}`}
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          title={`ツールバーを展開（${pageRangeText} / ${totalPages} · Tab）`}
          aria-label="ツールバーを展開"
          className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-2xl bg-white/92 backdrop-blur-md border border-zinc-200/90 shadow-lg shadow-zinc-900/8 text-zinc-700 hover:text-zinc-900 hover:bg-white transition-colors"
        >
          <span
            className="w-3.5 h-3.5 rounded-full border border-zinc-300 shrink-0"
            style={{backgroundColor: brushSettings.color}}
          />
          {isTouchDevice && stylusOnlyMode && (
            <PenTool
              className="w-3.5 h-3.5 text-blue-600 shrink-0"
              aria-hidden="true"
            />
          )}
          <span className="w-px h-3.5 bg-zinc-200 shrink-0" />
          {focusedBookmark && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{backgroundColor: focusedBookmark.hex}}
            />
          )}
          <span className="font-mono tabular-nums text-[11px] font-semibold text-zinc-700 whitespace-nowrap">
            {pageRangeText}
          </span>
          <ExpandIcon className="w-4 h-4 shrink-0" />
        </button>
      </div>
    );
  }

  // Dock container positioning per edge (zero-scroll 9-slot geometry)
  const dockAnchorClass: Record<DockPosition, string> = {
    top: 'top-2 left-1/2 -translate-x-1/2 pt-safe',
    bottom: 'bottom-2 left-1/2 -translate-x-1/2 pb-safe',
    left: 'left-[calc(env(safe-area-inset-left,0px)+10px)] top-1/2 -translate-y-1/2',
    right: 'right-[calc(env(safe-area-inset-right,0px)+10px)] top-1/2 -translate-y-1/2',
  };

  // Contextual popover positioning anchored cleanly adjacent to active edge (safe-area aware, never overlaps dock)
  const popoverAnchorClass: Record<DockPosition, string> = {
    top: 'top-[calc(env(safe-area-inset-top,0px)+72px)] left-1/2 -translate-x-1/2',
    bottom: 'bottom-[calc(env(safe-area-inset-bottom,0px)+72px)] left-1/2 -translate-x-1/2',
    left: 'left-[calc(env(safe-area-inset-left,0px)+72px)] top-1/2 -translate-y-1/2',
    right: 'right-[calc(env(safe-area-inset-right,0px)+72px)] top-1/2 -translate-y-1/2',
  };

  const CollapseIcon =
    dockPosition === 'top'
      ? ChevronUp
      : dockPosition === 'bottom'
        ? ChevronDown
        : dockPosition === 'left'
          ? ChevronLeft
          : ChevronRight;

  const dividerClass = isVertical
    ? 'w-7 h-px bg-zinc-200/90 my-0.5 shrink-0'
    : isTouchDevice
      ? 'w-px h-5 sm:h-6 bg-zinc-200/90 mx-0 sm:mx-0.5 shrink-0'
      : 'w-px h-6 bg-zinc-200/90 mx-0.5 shrink-0';

  const eyedropperTooltip = shortcutHints.tools.eyedropper
    ? `スポイト (${shortcutHints.tools.eyedropper} でカーソル下を即取得)`
    : 'スポイト';

  return (
    <>
      {/* Single Contextual Popover (At Most 1 Open Adjacent to Active Edge) */}
      {activePopover && !isActivelyDrawing && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className={`fixed z-30 ${popoverAnchorClass[dockPosition]}`}
        >
          {/* 0) Page Flip / Title / Bookmark / TOC / Bookshelf / Fit / Spread */}
          {activePopover === 'page' && (
            <PageControlPopover
              notebookTitle={notebookTitle}
              bindingDirection={bindingDirection}
              totalPages={totalPages}
              visibleSlots={visibleSlots}
              focusedPage={page}
              isLandscape={isLandscape}
              isSpreadMode={isSpreadMode}
              canGoPrev={canGoPrev}
              willAppendOnNext={willAppendOnNext}
              tocShortcutHint={shortcutHints.toggleToc}
              onPrevPage={onPrevPage}
              onNextPage={onNextPage}
              onFitView={onResetView}
              onToggleSpreadMode={onToggleSpreadMode}
              onOpenToc={onOpenTocDrawer}
              onOpenBookshelf={onOpenNotebookDrawer}
              onFocusPage={onFocusPage}
              onUpdatePageMeta={onUpdatePageMeta}
              onClose={() => onSetActivePopover(null)}
            />
          )}

          {/* 1) Unified Brush / Color / Fill / Eraser / Eyedropper Settings */}
          {activePopover === 'tool' && activeTool !== 'hand' && (
            <div className="w-[min(316px,calc(100vw-24px))] max-h-[calc(100dvh-112px)] overflow-y-auto rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 p-4 text-zinc-900">
              <div className="flex items-center justify-between pb-2.5 border-b border-zinc-100">
                <span className="text-xs font-semibold text-zinc-900">
                  {isEraser
                    ? '消しゴムの設定'
                    : isEyedropper
                      ? 'スポイトの設定'
                      : `画材・カラー（${activeCreativeMeta.label}）`}
                </span>
                <button
                  type="button"
                  onClick={() => onSetActivePopover(null)}
                  aria-label="設定を閉じる"
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-3 space-y-3.5">
                {/* 6 Creative & Selection Tools inside unified Tool popover (3x2 grid) */}
                {creativeIsActive && (
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100">
                    {CREATIVE_TOOLS.map((tool) => {
                      const Icon = tool.icon;
                      const active = activeTool === tool.id;
                      const hint = shortcutHints.tools[tool.id];
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => onSelectTool(tool.id, true)}
                          title={hint ? `${tool.label} (${hint})` : tool.label}
                          aria-pressed={active}
                          className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg transition-colors ${
                            active
                              ? 'bg-zinc-900 text-white shadow-xs'
                              : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span className="text-[10px] leading-none mt-1 font-medium whitespace-nowrap">
                            {tool.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeTool === 'pen' && (
                  <div>
                    <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                      ペン種別
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100">
                      {PEN_VARIANTS.map((v) => {
                        const Icon = v.icon;
                        const active = brushSettings.penVariant === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              onUpdateBrushSettings({penVariant: v.id})
                            }
                            className={`min-h-[36px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors ${
                              active
                                ? 'bg-white text-zinc-900 shadow-xs'
                                : 'text-zinc-600 hover:text-zinc-900'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{v.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {brushSettings.penVariant === 'pencil' && (
                      <div className="mt-3 pt-3 border-t border-zinc-100 space-y-3">
                        {/* Pencil Hardness Presets (2H - 6B) */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-zinc-600 font-medium">
                              芯の硬さ（濃淡）
                            </span>
                            <span className="font-mono tabular-nums text-[11px] font-medium text-zinc-900">
                              {
                                PENCIL_HARDNESS_SPECS[
                                  brushSettings.pencilHardness
                                ].label
                              }
                            </span>
                          </div>
                          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-zinc-100">
                            {PENCIL_HARDNESS_ORDER.map((h) => {
                              const active = brushSettings.pencilHardness === h;
                              return (
                                <button
                                  key={h}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    onUpdateBrushSettings({pencilHardness: h})
                                  }
                                  className={`min-h-[38px] flex items-center justify-center rounded-lg font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
                                    active
                                      ? 'bg-zinc-900 text-white shadow-xs'
                                      : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/75'
                                  }`}
                                >
                                  {h}
                                </button>
                              );
                            })}
                          </div>
                          <p className="text-[11px] text-zinc-500 leading-relaxed">
                            {
                              PENCIL_HARDNESS_SPECS[
                                brushSettings.pencilHardness
                              ].desc
                            }
                          </p>
                        </div>

                        {/* Paper Grain Strength */}
                        <div>
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="text-zinc-600 font-medium">
                              紙目の強さ
                            </span>
                            <span className="font-mono tabular-nums text-zinc-900 font-medium">
                              {Math.round(brushSettings.pencilGrain * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={Math.round(brushSettings.pencilGrain * 100)}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                pencilGrain: Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="紙目の強さ"
                          />
                        </div>

                        {/* Stylus Tilt Side-Shading Toggle */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-zinc-700 font-medium">
                              傾きシェーディング
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-label="傾きシェーディング"
                              aria-checked={brushSettings.pencilTiltEnabled}
                              onClick={() =>
                                onUpdateBrushSettings({
                                  pencilTiltEnabled:
                                    !brushSettings.pencilTiltEnabled,
                                })
                              }
                              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                                brushSettings.pencilTiltEnabled
                                  ? 'bg-zinc-900'
                                  : 'bg-zinc-200'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                                  brushSettings.pencilTiltEnabled
                                    ? 'translate-x-6'
                                    : 'translate-x-1'
                                }`}
                              />
                            </button>
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            ペンを寝かせると芯の腹で広い面塗りができます
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTool === 'fill' && (
                  <div className="space-y-2.5">
                    <span className="block text-[11px] font-medium text-zinc-500">
                      塗りつぶしモード
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {FILL_MODES.map((m) => {
                        const Icon = m.icon;
                        const active = brushSettings.fillMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onUpdateBrushSettings({fillMode: m.id})
                            }
                            className={`min-h-[40px] flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                              active
                                ? 'bg-zinc-900 text-white border-zinc-900'
                                : 'bg-zinc-50 text-zinc-700 border-zinc-200/80 hover:bg-zinc-100'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="text-xs font-medium whitespace-nowrap">
                              {m.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      {
                        FILL_MODES.find((m) => m.id === brushSettings.fillMode)
                          ?.desc
                      }
                    </p>

                    {brushSettings.fillMode === 'bucket' && (
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-zinc-600">色の許容値</span>
                          <span className="font-mono tabular-nums text-zinc-900">
                            {brushSettings.fillTolerance}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={90}
                          value={brushSettings.fillTolerance}
                          onChange={(e) =>
                            onUpdateBrushSettings({
                              fillTolerance: Number(e.target.value),
                            })
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    )}

                    {brushSettings.fillMode === 'all' && (
                      <button
                        type="button"
                        onClick={() => {
                          onFillWholePage();
                          onSetActivePopover(null);
                        }}
                        className="w-full min-h-[40px] rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors"
                      >
                        このページ全体を今すぐ塗りつぶす
                      </button>
                    )}
                  </div>
                )}

                {isSelectTool && (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <span className="block text-[11px] font-medium text-zinc-500">
                        選択範囲の形状
                      </span>
                      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-zinc-100">
                        {SELECTION_SHAPES.map((shape) => {
                          const Icon = shape.icon;
                          const active =
                            brushSettings.selectionShape === shape.id;
                          return (
                            <button
                              key={shape.id}
                              type="button"
                              onClick={() =>
                                onUpdateBrushSettings({
                                  selectionShape: shape.id,
                                })
                              }
                              className={`min-h-[42px] flex flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-900 shadow-xs'
                                  : 'text-zinc-600 hover:text-zinc-900'
                              }`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span>{shape.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-relaxed">
                        {
                          SELECTION_SHAPES.find(
                            (s) => s.id === brushSettings.selectionShape
                          )?.desc
                        }
                      </p>
                    </div>

                    {/* Multi-Layer Reflection Scope */}
                    <div className="space-y-2 pt-2.5 border-t border-zinc-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-zinc-500">
                          反映先レイヤー
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                          {resolvedSelectionTargetLayerIds.length > 0
                            ? `有効 ${resolvedSelectionTargetLayerIds.length} / ${page.layers.length} 層`
                            : '編集対象なし'}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100">
                        {SELECTION_LAYER_SCOPES.map((opt) => {
                          const active = selectionLayerScope === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onChangeSelectionLayerScope(opt.id)}
                              className={`min-h-[38px] px-2 flex items-center justify-center rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-900 shadow-xs'
                                  : 'text-zinc-600 hover:text-zinc-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {selectionLayerScope === 'custom' && (
                        <div className="space-y-1 max-h-[220px] overflow-y-auto pr-0.5">
                          {[...page.layers].reverse().map((layer) => {
                            const editable = isLayerEditable(layer);
                            const checked =
                              editable &&
                              selectionCustomLayerIds.includes(layer.id);
                            const statusText = !layer.visible
                              ? '非表示'
                              : layer.locked
                                ? 'ロック中'
                                : null;
                            return (
                              <button
                                key={layer.id}
                                type="button"
                                disabled={!editable}
                                aria-pressed={checked}
                                onClick={() =>
                                  onToggleSelectionCustomLayer(layer.id)
                                }
                                className={`w-full min-h-[42px] px-2.5 flex items-center gap-2 rounded-xl text-left transition-colors ${
                                  !editable
                                    ? 'opacity-45 cursor-not-allowed bg-zinc-50 text-zinc-500'
                                    : checked
                                      ? 'bg-zinc-900 text-white'
                                      : 'bg-zinc-50 text-zinc-800 hover:bg-zinc-100'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                    !editable
                                      ? 'border-zinc-300 bg-zinc-100'
                                      : checked
                                        ? 'border-white bg-white text-zinc-900'
                                        : 'border-zinc-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" />}
                                  {!editable && layer.locked && (
                                    <Lock className="w-2.5 h-2.5 text-zinc-500" />
                                  )}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums opacity-70 shrink-0">
                                  {layer.index}
                                </span>
                                <span className="flex-1 text-xs font-medium truncate">
                                  {layer.name}
                                </span>
                                {statusText && (
                                  <span className="text-[10px] text-zinc-500 shrink-0 whitespace-nowrap">
                                    {statusText}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        移動・変形・反転・複製・消去を対象レイヤーへ一括反映します（塗り・ブラシは現在レイヤーのみ、非表示/ロックは自動保護）。
                      </p>
                    </div>
                  </div>
                )}

                {isEyedropper && (
                  <div className="space-y-2.5">
                    <span className="block text-[11px] font-medium text-zinc-500">
                      色の吸い取り対象
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100">
                      {EYEDROPPER_SOURCES.map((src) => {
                        const active =
                          brushSettings.eyedropperSource === src.id;
                        return (
                          <button
                            key={src.id}
                            type="button"
                            onClick={() =>
                              onUpdateBrushSettings({eyedropperSource: src.id})
                            }
                            className={`min-h-[38px] px-2 flex items-center justify-center rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-white text-zinc-900 shadow-xs'
                                : 'text-zinc-600 hover:text-zinc-900'
                            }`}
                          >
                            {src.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-zinc-500 leading-relaxed">
                      {
                        EYEDROPPER_SOURCES.find(
                          (s) => s.id === brushSettings.eyedropperSource
                        )?.desc
                      }
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      タップで色を取得すると直前の画材へ自動で戻ります。
                      {shortcutHints.tools.eyedropper && (
                        <>
                          {' '}
                          PCでは{' '}
                          <span className="font-mono text-zinc-600">
                            {shortcutHints.tools.eyedropper}
                          </span>{' '}
                          押下だけでカーソル下の色を即取得できます。
                        </>
                      )}
                    </p>
                  </div>
                )}

                {showBrushSize && (
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-600 font-medium">サイズ</span>
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block rounded-full border border-zinc-300"
                          style={{
                            width: `${Math.min(20, Math.max(4, brushSettings.size * 0.45))}px`,
                            height: `${Math.min(20, Math.max(4, brushSettings.size * 0.45))}px`,
                            backgroundColor: isEraser
                              ? '#f4f4f5'
                              : brushSettings.color,
                          }}
                        />
                        <span className="font-mono tabular-nums text-zinc-900 font-medium">
                          {brushSettings.size}px
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={120}
                      value={brushSettings.size}
                      onChange={(e) =>
                        onUpdateBrushSettings({size: Number(e.target.value)})
                      }
                      className="studio-slider w-full"
                      aria-label="ブラシサイズ"
                    />
                  </div>
                )}

                {showOpacity && (
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-600 font-medium">
                        不透明度
                      </span>
                      <span className="font-mono tabular-nums text-zinc-900 font-medium">
                        {Math.round(brushSettings.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={Math.round(brushSettings.opacity * 100)}
                      onChange={(e) =>
                        onUpdateBrushSettings({
                          opacity: Number(e.target.value) / 100,
                        })
                      }
                      className="studio-slider w-full"
                      aria-label="ツール不透明度"
                    />
                  </div>
                )}

                {activeTool === 'oil' && (
                  <div className="space-y-3 pt-1 border-t border-zinc-100">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-zinc-600 font-medium">混色</span>
                        <span className="font-mono tabular-nums text-zinc-900 font-medium">
                          {Math.round(brushSettings.oilMix * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(brushSettings.oilMix * 100)}
                        onChange={(e) =>
                          onUpdateBrushSettings({
                            oilMix: Number(e.target.value) / 100,
                          })
                        }
                        className="studio-slider w-full"
                        aria-label="油彩の混色量"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-zinc-600 font-medium">
                          絵具の伸び
                        </span>
                        <span className="font-mono tabular-nums text-zinc-900 font-medium">
                          {Math.round(brushSettings.oilLoad * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={Math.round(brushSettings.oilLoad * 100)}
                        onChange={(e) =>
                          onUpdateBrushSettings({
                            oilLoad: Number(e.target.value) / 100,
                          })
                        }
                        className="studio-slider w-full"
                        aria-label="油彩の絵具の伸び"
                      />
                    </div>
                  </div>
                )}

                {showBrushSize && (
                  <div className="space-y-3 pt-2 border-t border-zinc-100">
                    {/* Velocity-Adaptive Stabilizer */}
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-zinc-600 font-medium">
                          手ぶれ補正
                        </span>
                        <span className="font-mono tabular-nums text-zinc-900 font-medium">
                          {brushSettings.smoothing === 0
                            ? 'OFF'
                            : `${brushSettings.smoothing}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={brushSettings.smoothing}
                        onChange={(e) =>
                          onUpdateBrushSettings({
                            smoothing: Number(e.target.value),
                          })
                        }
                        className="studio-slider w-full"
                        aria-label="手ぶれ補正"
                      />
                    </div>

                    {/* Start & End Taper (入り抜き) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-700 font-medium">
                          入り抜き（テーパー）
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={brushSettings.taperEnabled}
                          onClick={() =>
                            onUpdateBrushSettings({
                              taperEnabled: !brushSettings.taperEnabled,
                            })
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                            brushSettings.taperEnabled
                              ? 'bg-zinc-900'
                              : 'bg-zinc-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                              brushSettings.taperEnabled
                                ? 'translate-x-6'
                                : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                      {brushSettings.taperEnabled && (
                        <div>
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <span className="text-zinc-500">入り抜きの強さ</span>
                            <span className="font-mono tabular-nums text-zinc-800">
                              {Math.round(brushSettings.taperStrength * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={100}
                            step={5}
                            value={Math.round(brushSettings.taperStrength * 100)}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                taperStrength: Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="入り抜きの強さ"
                          />
                        </div>
                      )}
                    </div>

                    {/* Pressure Dynamics & Shared Curve Launcher */}
                    <div className="space-y-2.5 pt-2 border-t border-zinc-100">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-700 font-medium">
                          スタイラス筆圧感知
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={brushSettings.pressureEnabled}
                          onClick={() =>
                            onUpdateBrushSettings({
                              pressureEnabled: !brushSettings.pressureEnabled,
                            })
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                            brushSettings.pressureEnabled
                              ? 'bg-zinc-900'
                              : 'bg-zinc-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                              brushSettings.pressureEnabled
                                ? 'translate-x-6'
                                : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {brushSettings.pressureEnabled && (
                        <div className="space-y-2.5">
                          {/* Pressure -> Size */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-medium text-zinc-600">
                                太さに反映
                              </span>
                              <div className="flex items-center gap-2">
                                {brushSettings.pressureSizeEnabled && (
                                  <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                                    最小{' '}
                                    {Math.round(
                                      brushSettings.pressureMinSize * 100
                                    )}
                                    %
                                  </span>
                                )}
                                <button
                                  type="button"
                                  role="switch"
                                  aria-label="筆圧を太さに反映"
                                  aria-checked={
                                    brushSettings.pressureSizeEnabled
                                  }
                                  onClick={() =>
                                    onUpdateBrushSettings({
                                      pressureSizeEnabled:
                                        !brushSettings.pressureSizeEnabled,
                                    })
                                  }
                                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                    brushSettings.pressureSizeEnabled
                                      ? 'bg-zinc-900'
                                      : 'bg-zinc-200'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                      brushSettings.pressureSizeEnabled
                                        ? 'translate-x-4.5'
                                        : 'translate-x-0.5'
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>
                            {brushSettings.pressureSizeEnabled && (
                              <input
                                type="range"
                                min={5}
                                max={95}
                                step={5}
                                value={Math.round(
                                  brushSettings.pressureMinSize * 100
                                )}
                                onChange={(e) =>
                                  onUpdateBrushSettings({
                                    pressureMinSize:
                                      Number(e.target.value) / 100,
                                  })
                                }
                                className="studio-slider w-full"
                                aria-label="筆圧時の最小サイズ"
                              />
                            )}
                          </div>

                          {/* Pressure -> Opacity (applicable to pen, watercolor, spray, eraser) */}
                          {activeTool !== 'oil' && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-medium text-zinc-600">
                                  濃さ（不透明度）に反映
                                </span>
                                <div className="flex items-center gap-2">
                                  {brushSettings.pressureOpacityEnabled && (
                                    <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                                      最小{' '}
                                      {Math.round(
                                        brushSettings.pressureMinOpacity * 100
                                      )}
                                      %
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-label="筆圧を濃さに反映"
                                    aria-checked={
                                      brushSettings.pressureOpacityEnabled
                                    }
                                    onClick={() =>
                                      onUpdateBrushSettings({
                                        pressureOpacityEnabled:
                                          !brushSettings.pressureOpacityEnabled,
                                      })
                                    }
                                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                      brushSettings.pressureOpacityEnabled
                                        ? 'bg-zinc-900'
                                        : 'bg-zinc-200'
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                        brushSettings.pressureOpacityEnabled
                                          ? 'translate-x-4.5'
                                          : 'translate-x-0.5'
                                      }`}
                                    />
                                  </button>
                                </div>
                              </div>
                              {brushSettings.pressureOpacityEnabled && (
                                <input
                                  type="range"
                                  min={2}
                                  max={95}
                                  step={1}
                                  value={Math.round(
                                    brushSettings.pressureMinOpacity * 100
                                  )}
                                  onChange={(e) =>
                                    onUpdateBrushSettings({
                                      pressureMinOpacity:
                                        Number(e.target.value) / 100,
                                    })
                                  }
                                  className="studio-slider w-full"
                                  aria-label="筆圧時の最小濃さ"
                                />
                              )}
                            </div>
                          )}

                          {/* Global Shared Pressure Curve Editor Launcher with Mini Live Curve */}
                          <button
                            type="button"
                            onClick={() => {
                              onSetActivePopover(null);
                              onOpenPressureCurveModal();
                            }}
                            className="w-full min-h-[42px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-left transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <svg
                                viewBox="0 0 32 24"
                                className="w-8 h-6 shrink-0 rounded bg-white border border-zinc-200"
                                aria-hidden="true"
                              >
                                <line
                                  x1="3"
                                  y1="21"
                                  x2="29"
                                  y2="3"
                                  stroke="#E4E4E7"
                                  strokeWidth="1"
                                  strokeDasharray="2 2"
                                />
                                <path
                                  d={`M 3 21 C ${(3 + globalPressure.cp1.x * 26).toFixed(1)} ${(21 - globalPressure.cp1.y * 18).toFixed(1)}, ${(3 + globalPressure.cp2.x * 26).toFixed(1)} ${(21 - globalPressure.cp2.y * 18).toFixed(1)}, 29 3`}
                                  fill="none"
                                  stroke="#18181B"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                />
                              </svg>
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-zinc-900 whitespace-nowrap">
                                  筆圧カーブを調整
                                </div>
                                <div className="text-[10px] text-zinc-500 truncate">
                                  全ツール共通 ·{' '}
                                  {globalPressure.preset === 'custom'
                                    ? 'カスタム'
                                    : PRESSURE_CURVE_PRESETS[
                                        globalPressure.preset
                                      ].label}
                                </div>
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {showColor && (
                  <div className="pt-2 border-t border-zinc-100">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-medium text-zinc-500">
                        カラー
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 cursor-pointer hover:text-zinc-900">
                        <span>{brushSettings.color.toUpperCase()}</span>
                        <input
                          type="color"
                          value={brushSettings.color}
                          onChange={(e) =>
                            onUpdateBrushSettings({color: e.target.value})
                          }
                          className="w-6 h-6 rounded-md border border-zinc-200 cursor-pointer bg-transparent p-0"
                          aria-label="カスタムカラーを選択"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-6 gap-2">
                      {PRESET_SWATCHES.map((swatch) => {
                        const selected =
                          brushSettings.color.toLowerCase() ===
                          swatch.toLowerCase();
                        return (
                          <button
                            key={swatch}
                            type="button"
                            onClick={() =>
                              onUpdateBrushSettings({color: swatch})
                            }
                            aria-label={`色 ${swatch}`}
                            className={`w-9 h-9 rounded-full border transition-transform active:scale-95 ${
                              selected
                                ? 'ring-2 ring-offset-2 ring-zinc-900 border-zinc-400 scale-105'
                                : 'border-zinc-200 hover:scale-105'
                            }`}
                            style={{backgroundColor: swatch}}
                          />
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2) Dynamic Layers + Page Paper Color & Ruling Lines Panel */}
          {activePopover === 'layers' && (
            <LayerPanel
              pageLabel={pageLabel}
              layers={page.layers}
              activeLayerId={activeLayerId}
              backgroundColor={page.backgroundColor}
              grid={resolveBoardGridSettings(page.grid)}
              onSelectLayer={onSelectLayer}
              onAddLayer={onAddLayer}
              onDeleteLayer={onDeleteLayer}
              onMoveLayer={onMoveLayer}
              hasLayerPixels={hasLayerPixels}
              onToggleVisibility={onToggleLayerVisibility}
              onToggleLock={onToggleLayerLock}
              onChangeOpacity={onChangeLayerOpacity}
              onRenameLayer={onRenameLayer}
              onClearLayer={onClearLayer}
              onRequestInsertImage={onRequestInsertImage}
              onDropImagesOnLayer={onDropImagesOnLayer}
              onChangeBackgroundColor={onChangeBackgroundColor}
              onUpdateGrid={onUpdatePageGrid}
              onClose={() => onSetActivePopover(null)}
            />
          )}

          {/* 3) Integrated Menu: Camera Zoom/Rotate + Notebooks/TOC + Export + Dock Edge + Shortcuts + PWA */}
          {activePopover === 'more' && (
            <div className="w-[min(300px,calc(100vw-24px))] max-h-[calc(100dvh-112px)] overflow-y-auto rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 p-4 text-zinc-900 space-y-3.5">
              <div className="flex items-center justify-between pb-2 border-b border-zinc-100">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-900 truncate">
                    {notebookTitle}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-zinc-500">
                    {pageLabel} · {zoomPercent}% · {displayDeg}°
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSetActivePopover(null)}
                  aria-label="メニューを閉じる"
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Camera Zoom & Rotation Controls */}
              <div className="space-y-2">
                <span className="block text-[11px] font-medium text-zinc-500">
                  表示・回転
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onZoomStep(1 / 1.25)}
                    className="min-h-[36px] flex items-center justify-center rounded-xl border border-zinc-200 hover:bg-zinc-100"
                    aria-label="縮小"
                    title="縮小"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    className="min-h-[36px] flex items-center justify-center rounded-xl border border-zinc-200 text-xs font-mono tabular-nums hover:bg-zinc-100"
                    title="ページ全体へフィット"
                  >
                    {zoomPercent}%
                  </button>
                  <button
                    type="button"
                    onClick={() => onZoomStep(1.25)}
                    className="min-h-[36px] flex items-center justify-center rounded-xl border border-zinc-200 hover:bg-zinc-100"
                    aria-label="拡大"
                    title="拡大"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onRotateStep(-15)}
                    className="min-h-[36px] flex items-center justify-center gap-1 rounded-xl border border-zinc-200 text-xs hover:bg-zinc-100"
                    aria-label="左に15度回転"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="font-mono">-15°</span>
                  </button>
                  <button
                    type="button"
                    onClick={onResetRotation}
                    className={`min-h-[36px] flex items-center justify-center rounded-xl border text-xs font-mono tabular-nums transition-colors ${
                      Math.abs(displayDeg) > 0
                        ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                        : 'border-zinc-200 hover:bg-zinc-100'
                    }`}
                    title="角度を0°に戻す"
                  >
                    {displayDeg}°
                  </button>
                  <button
                    type="button"
                    onClick={() => onRotateStep(15)}
                    className="min-h-[36px] flex items-center justify-center gap-1 rounded-xl border border-zinc-200 text-xs hover:bg-zinc-100"
                    aria-label="右に15度回転"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span className="font-mono">+15°</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onResetView}
                  className="w-full min-h-[34px] flex items-center justify-center gap-1.5 rounded-xl bg-zinc-100 text-[11px] font-medium text-zinc-700 hover:bg-zinc-200/80 transition-colors"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>ページ全体へフィット</span>
                </button>
              </div>

              {/* Notebooks, TOC & Export */}
              <div className="space-y-1.5 pt-2.5 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenExportModal();
                  }}
                  className="w-full min-h-[40px] px-3 flex items-center justify-between rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-semibold transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Download className="w-4 h-4 shrink-0" />
                    <span>ページを書き出し（画像／PDF）</span>
                  </span>
                  <span className="font-mono text-[10px] text-zinc-300">
                    {shortcutHints.exportImage}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenTocDrawer();
                  }}
                  className="w-full min-h-[38px] px-3 flex items-center justify-between rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <ListTree className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>目次・全ページ管理</span>
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {shortcutHints.toggleToc}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenNotebookDrawer();
                  }}
                  className="w-full min-h-[38px] px-3 flex items-center gap-2.5 rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  <BookOpen className="w-4 h-4 text-zinc-600 shrink-0" />
                  <span>本棚・ノート一覧</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenDataTransfer();
                  }}
                  className="w-full min-h-[38px] px-3 flex items-center gap-2.5 rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  <FileArchive className="w-4 h-4 text-zinc-600 shrink-0" />
                  <span>データ移行・バックアップ</span>
                </button>
              </div>

              {/* Touch Device Stylus-Only Mode Switch (synced with dock button) */}
              {isTouchDevice && (
                <div className="pt-2.5 border-t border-zinc-100">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-800">
                        ペン専用描画モード
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-snug mt-0.5">
                        1本指の接触を無視し、2本指の移動・拡大・回転のみ有効
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={stylusOnlyMode}
                      aria-label="ペン専用描画モードを切り替え"
                      onClick={onToggleStylusOnly}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        stylusOnlyMode ? 'bg-blue-600' : 'bg-zinc-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          stylusOnlyMode ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* 4-Edge Dock Position Switcher */}
              <div className="pt-2.5 border-t border-zinc-100">
                <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                  ツールバーの配置辺
                </span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-zinc-100">
                  {DOCK_POSITIONS.map((pos) => {
                    const Icon = pos.icon;
                    const active = dockPosition === pos.id;
                    return (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => onChangeDockPosition(pos.id)}
                        aria-pressed={active}
                        className={`min-h-[38px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-zinc-900 text-white shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{pos.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Undo / Redo History Limit Settings */}
              <div className="pt-2.5 border-t border-zinc-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-500 whitespace-nowrap">
                    履歴上限（Undo / Redo）
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-700 whitespace-nowrap">
                    戻す {undoCount}/{historyLimit} · 進む {redoCount}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-zinc-100">
                  {HISTORY_LIMIT_PRESETS.map((preset) => {
                    const active = historyLimit === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeHistoryLimit(preset)}
                        className={`min-h-[34px] flex items-center justify-center rounded-lg text-[11px] font-mono tabular-nums font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <input
                    type="range"
                    min={MIN_HISTORY_LIMIT}
                    max={MAX_HISTORY_LIMIT}
                    step={10}
                    value={historyLimit}
                    onChange={(e) =>
                      onChangeHistoryLimit(Number(e.target.value))
                    }
                    className="studio-slider w-full"
                    aria-label="Undo/Redo履歴の保持上限"
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400 mt-1">
                    <span>{MIN_HISTORY_LIMIT}回</span>
                    <span className="text-zinc-600 font-medium">
                      上限 {historyLimit}回
                    </span>
                    <span>{MAX_HISTORY_LIMIT}回</span>
                  </div>
                </div>

                {historyLimit >= 200 && (
                  <p className="text-[11px] text-zinc-500 leading-snug">
                    上限を大きくするとメモリ使用量が増える場合があります。
                  </p>
                )}
              </div>

              {/* Shortcuts & PWA */}
              <div className="space-y-1.5 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenShortcutModal();
                  }}
                  className="w-full min-h-[38px] px-3 flex items-center justify-between rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Keyboard className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>ショートカット一覧・設定</span>
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {shortcutHints.toggleShortcuts}
                  </span>
                </button>

                <PWAInstallButton variant="menu" />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Zero-Scroll Unified Edge Dock (Top / Bottom / Left / Right) */}
      <nav
        aria-label="統合ツールバー"
        onPointerDown={(e) => e.stopPropagation()}
        className={`fixed z-[32] transition-opacity duration-150 ${dockAnchorClass[dockPosition]} ${fadeClass}`}
      >
        <div
          className={`flex ${
            isVertical
              ? 'flex-col py-1.5 px-1.5 gap-1'
              : 'flex-row px-1 sm:px-1.5 py-1 sm:py-1.5 gap-[1px] sm:gap-1'
          } items-center rounded-2xl bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-lg shadow-zinc-900/8`}
        >
          {/* 1. One-tap Collapse (Zen Mode) */}
          <button
            type="button"
            onClick={onToggleCollapse}
            title="ツールバーを折りたたむ (Tab)"
            aria-label="ツールバーを折りたたむ"
            className={`${
              isVertical
                ? 'w-[38px] h-[34px]'
                : isTouchDevice
                  ? 'w-[24px] h-[40px] sm:w-[36px] sm:h-[40px]'
                  : 'w-[30px] h-[38px] sm:w-[36px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0`}
          >
            <CollapseIcon className="w-4 h-4" />
          </button>

          <div className={dividerClass} />

          {/* 1b. Integrated Page Navigation & Quick Page Popover Trigger */}
          {isVertical ? (
            <button
              type="button"
              onClick={() => togglePopover('page')}
              title={`ページ操作・見出し・付箋（${pageRangeText} / ${totalPages}${page.title ? ` · ${page.title}` : ''}）`}
              aria-label={`ページ操作を開く（現在 ${pageRangeText}）`}
              aria-expanded={activePopover === 'page'}
              className={`w-[42px] py-1 min-h-[38px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors shrink-0 ${
                activePopover === 'page'
                  ? 'bg-zinc-900 text-white shadow-xs'
                  : 'bg-zinc-100/90 text-zinc-800 hover:bg-zinc-200/70'
              }`}
            >
              {focusedBookmark ? (
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{backgroundColor: focusedBookmark.hex}}
                />
              ) : (
                <BookOpen className="w-3.5 h-3.5 shrink-0 opacity-80" />
              )}
              <span className="font-mono tabular-nums text-[10px] font-semibold leading-none whitespace-nowrap">
                {compactPageText}
              </span>
            </button>
          ) : (
            <>
              {/* Compact single-button Page trigger on narrow screens (< md) */}
              <button
                type="button"
                onClick={() => togglePopover('page')}
                title={`ページ操作・見出し・付箋（${pageRangeText} / ${totalPages}${page.title ? ` · ${page.title}` : ''}）`}
                aria-label={`ページ操作を開く（現在 ${pageRangeText}）`}
                aria-expanded={activePopover === 'page'}
                className={`md:hidden h-[40px] min-w-[34px] px-1 sm:px-2 sm:min-w-[44px] flex items-center justify-center gap-1 rounded-xl transition-colors whitespace-nowrap shrink-0 ${
                  activePopover === 'page'
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'bg-zinc-100/90 text-zinc-900 hover:bg-zinc-200/70'
                }`}
              >
                {focusedBookmark && (
                  <span
                    className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full shrink-0"
                    style={{backgroundColor: focusedBookmark.hex}}
                  />
                )}
                <span className="sm:hidden font-mono tabular-nums text-[11px] font-semibold leading-none">
                  {compactPageText}
                </span>
                <span className="hidden sm:inline font-mono tabular-nums text-xs font-semibold leading-none">
                  {pageRangeText}
                </span>
              </button>

              {/* Inline 3-part Page Cluster on tablet/desktop horizontal (md:+) */}
              <div
                className="hidden md:flex items-center gap-0.5 bg-zinc-100/90 p-0.5 rounded-xl shrink-0"
                aria-label="ページめくり・ページ設定"
              >
                <button
                  type="button"
                  onClick={handleLeftPageFlip}
                  disabled={leftFlipDisabled}
                  title={
                    leftIsNext
                      ? leftFlipAppends
                        ? '新しいページを追加して次へ'
                        : '次のページへ'
                      : '前のページへ'
                  }
                  aria-label={leftIsNext ? '次のページへ' : '前のページへ'}
                  className="relative w-[26px] h-[34px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  {leftFlipAppends && (
                    <Plus className="w-2.5 h-2.5 absolute top-1 left-1 text-zinc-500" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => togglePopover('page')}
                  title={`ページ操作・見出し・付箋（${notebookTitle} · ${pageRangeText} / ${totalPages}${page.title ? ` · ${page.title}` : ''}）`}
                  aria-label={`ページ設定を開く（現在 ${pageRangeText} / ${totalPages}）`}
                  aria-expanded={activePopover === 'page'}
                  className={`h-[34px] px-2 flex items-center justify-center gap-1.5 rounded-lg transition-colors whitespace-nowrap ${
                    activePopover === 'page'
                      ? 'bg-zinc-900 text-white shadow-xs'
                      : 'bg-white text-zinc-900 shadow-xs hover:bg-zinc-50'
                  }`}
                >
                  {focusedBookmark && (
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{backgroundColor: focusedBookmark.hex}}
                    />
                  )}
                  <span className="font-mono tabular-nums text-xs font-semibold tracking-tight">
                    {pageRangeText}
                    <span className="text-zinc-400 font-normal">
                      /{totalPages}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleRightPageFlip}
                  disabled={rightFlipDisabled}
                  title={
                    leftIsNext
                      ? '前のページへ'
                      : rightFlipAppends
                        ? '新しいページを追加して次へ'
                        : '次のページへ'
                  }
                  aria-label={leftIsNext ? '前のページへ' : '次のページへ'}
                  className="relative w-[26px] h-[34px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                  {rightFlipAppends && (
                    <Plus className="w-2.5 h-2.5 absolute top-1 right-1 text-zinc-500" />
                  )}
                </button>
              </div>
            </>
          )}

          <div className={dividerClass} />

          {/* 2. Consolidated Creative Brush + Active Color Indicator */}
          <button
            type="button"
            onClick={() => {
              if (creativeIsActive) {
                togglePopover('tool');
              } else {
                onSelectTool(lastCreativeTool);
              }
            }}
            title={`画材・色設定（現在: ${activeCreativeMeta.label} / タップで切替）`}
            aria-label={`画材とカラー設定（現在: ${activeCreativeMeta.label}）`}
            aria-pressed={creativeIsActive}
            className={`relative ${
              isVertical
                ? 'w-[42px] h-[44px]'
                : isTouchDevice
                  ? 'w-[34px] h-[40px] sm:w-[44px] sm:h-[42px]'
                  : 'w-[38px] h-[40px] sm:w-[44px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              creativeIsActive
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <ActiveCreativeIcon className="w-[18px] h-[18px]" />
            <span className="text-[9px] leading-none mt-0.5 font-medium tracking-tight whitespace-nowrap">
              {activeCreativeMeta.label}
            </span>
            {/* Live Color Swatch Badge */}
            <span
              className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full border border-white shadow-xs"
              style={{backgroundColor: brushSettings.color}}
            />
          </button>

          {/* 3. Eyedropper */}
          <button
            type="button"
            onClick={() => {
              if (isEyedropper) {
                togglePopover('tool');
              } else {
                onSelectTool('eyedropper');
              }
            }}
            title={eyedropperTooltip}
            aria-label="スポイト"
            aria-pressed={isEyedropper}
            className={`${
              isVertical
                ? 'w-[42px] h-[40px]'
                : isTouchDevice
                  ? 'w-[27px] h-[40px] sm:w-[42px] sm:h-[42px]'
                  : 'w-[32px] h-[40px] sm:w-[42px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              isEyedropper
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <Pipette className="w-[17px] h-[17px]" />
            <span className="hidden sm:block text-[9px] leading-none mt-1 font-medium whitespace-nowrap">
              スポイト
            </span>
          </button>

          {/* 4. Eraser */}
          <button
            type="button"
            onClick={() => {
              if (isEraser) {
                togglePopover('tool');
              } else {
                onSelectTool('eraser');
              }
            }}
            title={
              shortcutHints.tools.eraser
                ? `消しゴム (${shortcutHints.tools.eraser})`
                : '消しゴム'
            }
            aria-label="消しゴム"
            aria-pressed={isEraser}
            className={`${
              isVertical
                ? 'w-[42px] h-[40px]'
                : isTouchDevice
                  ? 'w-[27px] h-[40px] sm:w-[42px] sm:h-[42px]'
                  : 'w-[32px] h-[40px] sm:w-[42px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              isEraser
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <Eraser className="w-[17px] h-[17px]" />
            <span className="hidden sm:block text-[9px] leading-none mt-1 font-medium whitespace-nowrap">
              消しゴム
            </span>
          </button>

          {/* 5. Hand Pan */}
          <button
            type="button"
            onClick={() => onSelectTool('hand')}
            title={
              shortcutHints.tools.hand
                ? `移動 (${shortcutHints.tools.hand} / Space長押し)`
                : '移動'
            }
            aria-label="移動"
            aria-pressed={activeTool === 'hand'}
            className={`${
              isVertical
                ? 'w-[42px] h-[40px]'
                : isTouchDevice
                  ? 'w-[27px] h-[40px] sm:w-[42px] sm:h-[42px]'
                  : 'w-[32px] h-[40px] sm:w-[42px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              activeTool === 'hand'
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <Hand className="w-[17px] h-[17px]" />
            <span className="hidden sm:block text-[9px] leading-none mt-1 font-medium whitespace-nowrap">
              移動
            </span>
          </button>

          {/* 5b. Touch-Device-Only Stylus-Only Mode One-Tap Toggle */}
          {isTouchDevice && (
            <button
              type="button"
              onClick={() => {
                if (activePopover !== null) onSetActivePopover(null);
                onToggleStylusOnly();
              }}
              title={
                stylusOnlyMode
                  ? 'ペン専用 ON（1本指を無視・2本指操作は有効 / タップで解除）'
                  : 'ペン専用 OFF（指・ペン両方で描画可能 / タップでペン専用へ）'
              }
              aria-label={
                stylusOnlyMode
                  ? 'ペン専用描画モード ON（タップで指描きを許可）'
                  : 'ペン専用描画モード OFF（タップでペン専用に切替）'
              }
              aria-pressed={stylusOnlyMode}
              className={`${
                isVertical
                  ? 'w-[42px] h-[40px]'
                  : 'w-[28px] h-[40px] sm:w-[44px] sm:h-[42px]'
              } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
                stylusOnlyMode
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              {stylusOnlyMode ? (
                <PenTool className="w-[16px] h-[16px]" />
              ) : (
                <Pointer className="w-[16px] h-[16px]" />
              )}
              <span
                className={`${
                  isVertical ? 'block' : 'hidden sm:block'
                } text-[9px] leading-none mt-1 font-medium whitespace-nowrap`}
              >
                {stylusOnlyMode ? 'ペン専' : '指＋ペン'}
              </span>
            </button>
          )}

          <div className={dividerClass} />

          {/* 6. Layer Quick Switcher (1-4 direct buttons; 5+ compact switcher) */}
          {isVertical ? (
            <div
              className="flex flex-col items-center gap-1 shrink-0"
              aria-label="レイヤー切替"
            >
              {isCompactLayerMode ? (
                <div className="flex flex-col items-center gap-0.5 p-0.5 rounded-xl bg-zinc-100/90 w-[44px]">
                  <button
                    type="button"
                    disabled={!canStepLayerUp}
                    onClick={() => stepActiveLayer(1)}
                    title="1つ上のレイヤーへ"
                    aria-label="1つ上のレイヤーへ切替"
                    className="w-full h-[20px] flex items-center justify-center rounded-md text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`${activeLayerObj?.name ?? 'レイヤー'} (${activeLayerObj?.index ?? 1}/${page.layers.length}) · タップでレイヤー一覧`}
                    aria-label="レイヤー一覧を開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`w-full py-1 flex flex-col items-center justify-center rounded-lg transition-colors ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 text-white'
                        : 'bg-white text-zinc-900 shadow-xs hover:bg-zinc-50'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[10px] font-mono tabular-nums font-semibold leading-none mt-0.5">
                      {activeLayerObj?.index ?? 1}/{page.layers.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!canStepLayerDown}
                    onClick={() => stepActiveLayer(-1)}
                    title="1つ下のレイヤーへ"
                    aria-label="1つ下のレイヤーへ切替"
                    className="w-full h-[20px] flex items-center justify-center rounded-md text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className={`grid ${
                      page.layers.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    } gap-0.5 p-0.5 rounded-xl bg-zinc-100/90`}
                  >
                    {page.layers.map((layer) => {
                      const selected = layer.id === activeLayerId;
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          onClick={() => {
                            if (activePopover && activePopover !== 'layers') {
                              onSetActivePopover(null);
                            }
                            onSelectLayer(layer.id);
                          }}
                          title={`${layer.name}${layer.visible ? '' : '（非表示）'}`}
                          aria-label={`${layer.name}を選択`}
                          aria-pressed={selected}
                          className={`${
                            page.layers.length === 1
                              ? 'w-[36px] h-[22px]'
                              : 'w-[20px] h-[20px]'
                          } flex items-center justify-center rounded-md text-[10px] font-mono tabular-nums font-semibold transition-colors ${
                            selected
                              ? 'bg-zinc-900 text-white shadow-xs'
                              : layer.visible
                                ? 'text-zinc-700 hover:bg-white'
                                : 'text-zinc-400 line-through hover:bg-white/70'
                          }`}
                        >
                          {layer.index}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`レイヤー詳細・用紙設定 (${shortcutHints.toggleLayers})`}
                    aria-label="レイヤー詳細・用紙設定を開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`w-[42px] h-[34px] flex items-center justify-center rounded-xl transition-colors ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 text-white'
                        : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                    }`}
                  >
                    <Layers className="w-[17px] h-[17px]" />
                  </button>
                </>
              )}
            </div>
          ) : (
            <div
              className="flex items-center gap-0.5 shrink-0"
              aria-label="レイヤー切替"
            >
              {isCompactLayerMode ? (
                <>
                  {/* Compact mobile trigger (< sm) for 5+ layers */}
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`${activeLayerObj?.name ?? 'レイヤー'} (${activeLayerObj?.index ?? 1}/${page.layers.length}) · レイヤー一覧 (${shortcutHints.toggleLayers})`}
                    aria-label="レイヤー一覧を開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`sm:hidden h-[38px] px-1.5 flex items-center justify-center gap-0.5 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-zinc-100/90 text-zinc-900 border-transparent hover:bg-zinc-200/70'
                    }`}
                  >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span className="text-[10px] font-mono tabular-nums font-semibold">
                      L{activeLayerObj?.index ?? 1}/{page.layers.length}
                    </span>
                  </button>

                  {/* Compact desktop/tablet switcher (sm:+) for 5+ layers */}
                  <div className="hidden sm:flex items-center gap-0.5 bg-zinc-100/90 p-0.5 rounded-xl">
                    <button
                      type="button"
                      disabled={!canStepLayerDown}
                      onClick={() => stepActiveLayer(-1)}
                      title="1つ下のレイヤーへ"
                      aria-label="1つ下のレイヤーへ切替"
                      className="w-[26px] h-[34px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePopover('layers')}
                      title={`${activeLayerObj?.name ?? 'レイヤー'} (${activeLayerObj?.index ?? 1}/${page.layers.length}) · レイヤー一覧 (${shortcutHints.toggleLayers})`}
                      aria-label="レイヤー一覧を開く"
                      aria-expanded={activePopover === 'layers'}
                      className={`h-[34px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg transition-colors whitespace-nowrap ${
                        activePopover === 'layers'
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'bg-white text-zinc-900 shadow-xs hover:bg-zinc-50'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          activeLayerObj && !activeLayerObj.visible
                            ? 'line-through opacity-60'
                            : ''
                        }`}
                      >
                        L{activeLayerObj?.index ?? 1}/{page.layers.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!canStepLayerUp}
                      onClick={() => stepActiveLayer(1)}
                      title="1つ上のレイヤーへ"
                      aria-label="1つ上のレイヤーへ切替"
                      className="w-[26px] h-[34px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Compact 2x2 visual indicator on narrow mobile (< sm) for 1-4 layers */}
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`レイヤー・用紙設定 (${shortcutHints.toggleLayers})`}
                    aria-label="レイヤー詳細を開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`sm:hidden grid ${
                      page.layers.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    } gap-0.5 p-0.5 rounded-xl border transition-colors ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 border-zinc-900'
                        : 'bg-zinc-100/90 border-transparent hover:bg-zinc-200/70'
                    }`}
                  >
                    {page.layers.map((layer) => {
                      const selected = layer.id === activeLayerId;
                      return (
                        <span
                          key={layer.id}
                          className={`${
                            page.layers.length === 1
                              ? 'w-[26px] h-[26px] text-[11px]'
                              : 'w-[14px] h-[14px] text-[9px]'
                          } flex items-center justify-center rounded-[4px] font-mono tabular-nums font-semibold ${
                            selected
                              ? activePopover === 'layers'
                                ? 'bg-white text-zinc-900'
                                : 'bg-zinc-900 text-white'
                              : activePopover === 'layers'
                                ? 'text-zinc-400'
                                : layer.visible
                                  ? 'text-zinc-700'
                                  : 'text-zinc-400 line-through'
                          }`}
                        >
                          {layer.index}
                        </span>
                      );
                    })}
                  </button>

                  {/* Direct 1-N buttons + detail button on tablet/desktop horizontal (sm:+) */}
                  <div className="hidden sm:flex items-center gap-0.5 bg-zinc-100/90 p-0.5 rounded-xl">
                    {page.layers.map((layer) => {
                      const selected = layer.id === activeLayerId;
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          onClick={() => {
                            if (activePopover && activePopover !== 'layers') {
                              onSetActivePopover(null);
                            }
                            onSelectLayer(layer.id);
                          }}
                          title={`${layer.name}${layer.visible ? '' : '（非表示）'}`}
                          aria-label={`${layer.name}を選択`}
                          aria-pressed={selected}
                          className={`w-[28px] h-[34px] flex items-center justify-center rounded-lg text-xs font-mono tabular-nums font-semibold transition-colors ${
                            selected
                              ? 'bg-zinc-900 text-white shadow-xs'
                              : layer.visible
                                ? 'text-zinc-700 hover:bg-white'
                                : 'text-zinc-400 line-through hover:bg-white/70'
                          }`}
                        >
                          {layer.index}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => togglePopover('layers')}
                      title={`レイヤー詳細・用紙設定 (${shortcutHints.toggleLayers})`}
                      aria-label="レイヤー詳細・用紙設定を開く"
                      aria-expanded={activePopover === 'layers'}
                      className={`w-[34px] h-[34px] flex items-center justify-center rounded-lg transition-colors ${
                        activePopover === 'layers'
                          ? 'bg-white text-zinc-900 shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 hover:bg-white'
                      }`}
                    >
                      <Layers className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className={dividerClass} />

          {/* 7 & 8. Undo / Redo (Tap for 1 step, Press & Hold for progressive auto-repeat) */}
          <button
            type="button"
            onPointerDown={(e) => {
              if (!canUndo) return;
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported
              }
              pointerTriggeredHistoryRef.current = 'undo';
              onStartHistoryRepeat('undo');
            }}
            onPointerUp={() => onStopHistoryRepeat()}
            onPointerCancel={() => onStopHistoryRepeat()}
            onLostPointerCapture={() => onStopHistoryRepeat()}
            onPointerLeave={() => onStopHistoryRepeat()}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (pointerTriggeredHistoryRef.current === 'undo') {
                pointerTriggeredHistoryRef.current = null;
                return;
              }
              onUndo();
            }}
            disabled={!canUndo}
            title={`元に戻す (${shortcutHints.undo} · 長押しで連続)`}
            aria-label="元に戻す"
            className={`${
              isVertical
                ? 'w-[38px] h-[36px]'
                : isTouchDevice
                  ? 'w-[27px] h-[40px] sm:w-[38px] sm:h-[40px]'
                  : 'w-[31px] h-[38px] sm:w-[38px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/80 disabled:opacity-30 transition-colors shrink-0 select-none touch-none`}
          >
            <Undo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              if (!canRedo) return;
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported
              }
              pointerTriggeredHistoryRef.current = 'redo';
              onStartHistoryRepeat('redo');
            }}
            onPointerUp={() => onStopHistoryRepeat()}
            onPointerCancel={() => onStopHistoryRepeat()}
            onLostPointerCapture={() => onStopHistoryRepeat()}
            onPointerLeave={() => onStopHistoryRepeat()}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (pointerTriggeredHistoryRef.current === 'redo') {
                pointerTriggeredHistoryRef.current = null;
                return;
              }
              onRedo();
            }}
            disabled={!canRedo}
            title={`やり直す (${shortcutHints.redo} · 長押しで連続)`}
            aria-label="やり直す"
            className={`${
              isVertical
                ? 'w-[38px] h-[36px]'
                : isTouchDevice
                  ? 'w-[27px] h-[40px] sm:w-[38px] sm:h-[40px]'
                  : 'w-[31px] h-[38px] sm:w-[38px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/80 disabled:opacity-30 transition-colors shrink-0 select-none touch-none`}
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <div className={dividerClass} />

          {/* 9. Integrated Menu (Zoom/Rotate, Notebooks/TOC, Export, Dock Edge, Shortcuts, PWA) */}
          <button
            type="button"
            onClick={() => togglePopover('more')}
            title="メニュー（表示・回転・本棚・目次・保存・配置切替・設定）"
            aria-label="メニューを開く"
            aria-expanded={activePopover === 'more'}
            className={`${
              isVertical
                ? 'w-[42px] h-[38px]'
                : isTouchDevice
                  ? 'w-[27px] h-[40px] sm:w-[40px] sm:h-[40px]'
                  : 'w-[32px] h-[40px] sm:w-[40px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl transition-colors shrink-0 ${
              activePopover === 'more'
                ? 'bg-zinc-900 text-white'
                : 'text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <MoreHorizontal className="w-[18px] h-[18px]" />
          </button>
        </div>
      </nav>
    </>
  );
};
