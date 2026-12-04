import React, {useEffect, useRef, useState} from 'react';
import {
  Check,
  ChevronDown,
  ClipboardCopy,
  ClipboardPaste,
  CopyPlus,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  Layers,
  Lock,
  Move,
  PaintBucket,
  RotateCcw,
  RotateCw,
  Scissors,
  Trash2,
  X,
} from 'lucide-react';
import {
  CameraState,
  DockPosition,
  LayerConfig,
  LayerId,
  SelectionLayerScope,
  SelectionShape,
  isLayerEditable,
} from '../types/board';
import {Point2D, WorldBounds, clamp, radToDeg} from '../engine/cameraMath';
import {
  SelectionRegion,
  SelectionTransform,
  TransformHandleId,
  getPolygonScreenPoints,
  getScreenBounds,
  getTransformBoxScreenGeometry,
  transformSelectionRegion,
} from '../engine/selectionMath';

export interface ActiveTransformSession {
  targetLayerIds: LayerId[];
  sourceBounds: WorldBounds;
  originCenter: Point2D;
  initialCenter?: Point2D;
  initialRotation?: number;
  transform: SelectionTransform;
  mode: 'move' | 'duplicate' | 'paste' | 'image';
  queueIndex?: number;
  queueTotal?: number;
}

interface SelectionOverlayProps {
  vw: number;
  vh: number;
  camera: CameraState;
  dockPosition: DockPosition;
  isDockCollapsed: boolean;
  hasClipboard?: boolean;
  copyShortcutHint?: string;
  cutShortcutHint?: string;
  layers: readonly LayerConfig[];
  activeLayerId: LayerId;
  selectionLayerScope: SelectionLayerScope;
  selectionCustomLayerIds: readonly LayerId[];
  resolvedTargetLayerIds: readonly LayerId[];
  draftScreenPoints: Point2D[] | null;
  draftShape: SelectionShape;
  activeSelection: SelectionRegion | null;
  transformSession: ActiveTransformSession | null;
  activeTransformHandle: TransformHandleId | null;
  isInteracting: boolean;
  onChangeSelectionLayerScope: (scope: SelectionLayerScope) => void;
  onToggleSelectionCustomLayer: (id: LayerId) => void;
  onStartTransformHandle: (
    handle: TransformHandleId,
    e: React.PointerEvent
  ) => void;
  onEnterTransform: () => void;
  onCopySelection: () => void;
  onCutSelection: () => void;
  onFillSelection: () => void;
  onDuplicateSelection: () => void;
  onFlipHorizontalInstant: () => void;
  onClearSelectionPixels: () => void;
  onDeselect: () => void;
  onFlipHorizontal: () => void;
  onFlipVertical: () => void;
  onResetTransform: () => void;
  onCancelTransform: () => void;
  onAbortImageQueue?: () => void;
  onCommitTransform: () => void;
}

const SCOPE_OPTIONS: ReadonlyArray<{
  id: SelectionLayerScope;
  label: string;
}> = [
  {id: 'active', label: '現在'},
  {id: 'visible', label: '表示中'},
  {id: 'custom', label: '個別'},
];

function toSvgPoints(pts: Point2D[]): string {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

export const SelectionOverlay: React.FC<SelectionOverlayProps> = ({
  vw,
  vh,
  camera,
  dockPosition,
  isDockCollapsed,
  hasClipboard = false,
  copyShortcutHint,
  cutShortcutHint,
  layers,
  activeLayerId,
  selectionLayerScope,
  selectionCustomLayerIds,
  resolvedTargetLayerIds,
  draftScreenPoints,
  activeSelection,
  transformSession,
  activeTransformHandle,
  isInteracting,
  onChangeSelectionLayerScope,
  onToggleSelectionCustomLayer,
  onStartTransformHandle,
  onEnterTransform,
  onCopySelection,
  onCutSelection,
  onFillSelection,
  onDuplicateSelection,
  onFlipHorizontalInstant,
  onClearSelectionPixels,
  onDeselect,
  onFlipHorizontal,
  onFlipVertical,
  onResetTransform,
  onCancelTransform,
  onAbortImageQueue,
  onCommitTransform,
}) => {
  const [isTargetMenuOpen, setIsTargetMenuOpen] = useState(false);
  const toolbarContainerRef = useRef<HTMLDivElement | null>(null);

  const hasDraft = Boolean(draftScreenPoints && draftScreenPoints.length >= 2);

  // Auto-close target picker whenever drafting, transforming, or deselected
  useEffect(() => {
    if (hasDraft || transformSession || !activeSelection) {
      setIsTargetMenuOpen(false);
    }
  }, [hasDraft, transformSession, activeSelection]);

  // Close target picker when clicking outside the toolbar container
  useEffect(() => {
    if (!isTargetMenuOpen) return;
    const onOutsideDown = (e: PointerEvent) => {
      if (
        toolbarContainerRef.current &&
        !toolbarContainerRef.current.contains(e.target as Node)
      ) {
        setIsTargetMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutsideDown);
    return () => window.removeEventListener('pointerdown', onOutsideDown);
  }, [isTargetMenuOpen]);

  if (!hasDraft && !activeSelection && !transformSession) {
    return null;
  }

  // Project active selection or transformed outline to screen space
  const displayRegion =
    activeSelection && transformSession
      ? transformSelectionRegion(
          activeSelection,
          transformSession.originCenter,
          transformSession.transform
        )
      : activeSelection;

  const selectionScreenPts = displayRegion
    ? getPolygonScreenPoints(displayRegion.worldPoints, vw, vh, camera)
    : [];

  const transformBox = transformSession
    ? getTransformBoxScreenGeometry(
        transformSession.sourceBounds,
        transformSession.transform,
        vw,
        vh,
        camera
      )
    : null;

  // Compute safe floating edit bar position near the selection / transform box
  const anchorBounds = transformBox
    ? transformBox.screenBounds
    : selectionScreenPts.length >= 3
      ? getScreenBounds(selectionScreenPts)
      : null;

  const showActionBar = Boolean(anchorBounds && !hasDraft);

  const pasteBarAtTop = hasClipboard && !transformSession && dockPosition === 'bottom';
  const pasteBarAtBottom = hasClipboard && !transformSession && dockPosition !== 'bottom';

  const safeTop = Math.max(
    dockPosition === 'top' && !isDockCollapsed ? 82 : 14,
    pasteBarAtTop ? 80 : 14
  );
  const safeBottom = Math.max(
    dockPosition === 'bottom' && !isDockCollapsed ? 88 : 16,
    pasteBarAtBottom ? 80 : 16
  );
  const safeLeft = dockPosition === 'left' && !isDockCollapsed ? 84 : 12;
  const safeRight = dockPosition === 'right' && !isDockCollapsed ? 84 : 12;

  const estimatedBarHeight = 54;
  const estimatedBarWidth = Math.min(
    vw - safeLeft - safeRight,
    transformSession ? 440 : 660
  );

  let barLeft = vw * 0.5;
  let barTop = vh - safeBottom - estimatedBarHeight;

  if (anchorBounds) {
    const preferredCenterX = (anchorBounds.minX + anchorBounds.maxX) * 0.5;
    const minCenterX = safeLeft + estimatedBarWidth * 0.5;
    const maxCenterX = vw - safeRight - estimatedBarWidth * 0.5;
    barLeft =
      minCenterX <= maxCenterX
        ? clamp(preferredCenterX, minCenterX, maxCenterX)
        : vw * 0.5;

    const belowY = anchorBounds.maxY + 14;
    const aboveMargin = transformSession ? 48 : 14;
    const aboveY = anchorBounds.minY - estimatedBarHeight - aboveMargin;

    if (belowY + estimatedBarHeight <= vh - safeBottom) {
      barTop = belowY;
    } else if (aboveY >= safeTop) {
      barTop = aboveY;
    } else {
      barTop = clamp(
        belowY,
        safeTop,
        Math.max(safeTop, vh - safeBottom - estimatedBarHeight)
      );
    }
  }

  // Decide whether target layer popover opens upward or downward based on available room
  const spaceBelowBar = vh - safeBottom - (barTop + estimatedBarHeight);
  const spaceAboveBar = barTop - safeTop;
  const openTargetMenuUpward = spaceBelowBar < 260 && spaceAboveBar > spaceBelowBar;

  const orderedLayers = [...layers].reverse();
  const targetCount = resolvedTargetLayerIds.length;
  const isMultiLayerMode = selectionLayerScope !== 'active';
  const activeLayerObj = layers.find((l) => l.id === activeLayerId);
  const singleTargetLayerObj =
    transformSession &&
    (transformSession.mode === 'paste' || transformSession.mode === 'image')
      ? layers.find((l) => l.id === transformSession.targetLayerIds[0])
      : undefined;
  const hasQueuedRemaining =
    transformSession?.mode === 'image' &&
    (transformSession.queueTotal ?? 0) > 1 &&
    (transformSession.queueIndex ?? 0) < (transformSession.queueTotal ?? 0);

  const targetTriggerLabel =
    selectionLayerScope === 'active'
      ? '現在'
      : selectionLayerScope === 'visible'
        ? `表示中·${targetCount}`
        : `個別·${targetCount}`;

  const resizeHandles: Array<{
    id: TransformHandleId;
    pos: Point2D;
    label: string;
    isCorner: boolean;
  }> = transformBox
    ? [
        {id: 'nw', pos: transformBox.corners.nw, label: '左上から拡大縮小', isCorner: true},
        {id: 'ne', pos: transformBox.corners.ne, label: '右上から拡大縮小', isCorner: true},
        {id: 'se', pos: transformBox.corners.se, label: '右下から拡大縮小', isCorner: true},
        {id: 'sw', pos: transformBox.corners.sw, label: '左下から拡大縮小', isCorner: true},
        {id: 'n', pos: transformBox.edges.n, label: '上辺から縦方向に伸縮', isCorner: false},
        {id: 'e', pos: transformBox.edges.e, label: '右辺から横方向に伸縮', isCorner: false},
        {id: 's', pos: transformBox.edges.s, label: '下辺から縦方向に伸縮', isCorner: false},
        {id: 'w', pos: transformBox.edges.w, label: '左辺から横方向に伸縮', isCorner: false},
      ]
    : [];

  const liveTransformTelemetry =
    transformSession && activeTransformHandle
      ? activeTransformHandle === 'rotate'
        ? `${Math.round(radToDeg(transformSession.transform.rotation))}°`
        : activeTransformHandle !== 'move'
          ? `${Math.round(transformSession.transform.scaleX * 100)}% × ${Math.round(transformSession.transform.scaleY * 100)}%`
          : null
      : null;

  return (
    <>
      {/* Selection Outline & Transform Frame SVG */}
      <svg
        className="fixed inset-0 z-[14] w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        {/* 1) Draft selection preview while creating */}
        {hasDraft && draftScreenPoints && (
          <>
            <polygon
              points={toSvgPoints(draftScreenPoints)}
              fill="rgba(37, 99, 235, 0.06)"
              stroke="rgba(255, 255, 255, 0.92)"
              strokeWidth={2.2}
              strokeLinejoin="round"
            />
            <polygon
              points={toSvgPoints(draftScreenPoints)}
              fill="none"
              stroke="#18181B"
              strokeWidth={1.25}
              strokeDasharray="6 5"
              strokeLinejoin="round"
            />
          </>
        )}

        {/* 2) Active selection marching-ants outline */}
        {!hasDraft && selectionScreenPts.length >= 3 && (
          <>
            <polygon
              points={toSvgPoints(selectionScreenPts)}
              fill="none"
              stroke="rgba(255, 255, 255, 0.92)"
              strokeWidth={transformSession ? 1.5 : 2}
              strokeLinejoin="round"
              opacity={transformSession ? 0.65 : 1}
            />
            <polygon
              points={toSvgPoints(selectionScreenPts)}
              fill="none"
              stroke="#18181B"
              strokeWidth={1.25}
              strokeDasharray="6 6"
              strokeLinejoin="round"
              className={transformSession ? undefined : 'marching-ants'}
              opacity={transformSession ? 0.55 : 1}
            />
          </>
        )}

        {/* 3) Transform bounding frame & rotation stem */}
        {transformBox && (
          <>
            <polygon
              points={toSvgPoints([
                transformBox.corners.nw,
                transformBox.corners.ne,
                transformBox.corners.se,
                transformBox.corners.sw,
              ])}
              fill="none"
              stroke="rgba(255, 255, 255, 0.92)"
              strokeWidth={3}
              strokeLinejoin="round"
            />
            <polygon
              points={toSvgPoints([
                transformBox.corners.nw,
                transformBox.corners.ne,
                transformBox.corners.se,
                transformBox.corners.sw,
              ])}
              fill="none"
              stroke="#2563EB"
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
            <line
              x1={transformBox.edges.n.x}
              y1={transformBox.edges.n.y}
              x2={transformBox.rotateHandle.x}
              y2={transformBox.rotateHandle.y}
              stroke="rgba(255, 255, 255, 0.92)"
              strokeWidth={3}
            />
            <line
              x1={transformBox.edges.n.x}
              y1={transformBox.edges.n.y}
              x2={transformBox.rotateHandle.x}
              y2={transformBox.rotateHandle.y}
              stroke="#2563EB"
              strokeWidth={1.5}
            />
          </>
        )}
      </svg>

      {/* Interactive Transform Hit Surfaces & Handles */}
      {transformBox && (
        <div className="fixed inset-0 z-[18] pointer-events-none">
          {/* Interior Drag-to-Move Polygon */}
          <svg className="fixed inset-0 w-full h-full pointer-events-none">
            <polygon
              points={toSvgPoints([
                transformBox.corners.nw,
                transformBox.corners.ne,
                transformBox.corners.se,
                transformBox.corners.sw,
              ])}
              fill="transparent"
              className="pointer-events-auto cursor-move touch-canvas"
              onPointerDown={(e) => onStartTransformHandle('move', e)}
            />
          </svg>

          {/* 8 Resize Handles (4 corners + 4 edge midpoints) */}
          {resizeHandles.map((h) => (
            <button
              key={h.id}
              type="button"
              aria-label={h.label}
              title={h.label}
              onPointerDown={(e) => onStartTransformHandle(h.id, e)}
              className="fixed -translate-x-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center pointer-events-auto touch-canvas cursor-pointer group"
              style={{
                left: `${h.pos.x}px`,
                top: `${h.pos.y}px`,
              }}
            >
              <span
                className={`block bg-white border-[1.5px] border-zinc-900 shadow-sm transition-transform group-hover:scale-115 ${
                  h.isCorner
                    ? 'w-3 h-3 rounded-[3px]'
                    : 'w-2.5 h-2.5 rounded-full border-blue-600'
                }`}
              />
            </button>
          ))}

          {/* Top Rotation Handle */}
          <button
            type="button"
            aria-label="回転（Shiftで15度スナップ）"
            title="ドラッグで回転（Shiftで15°刻み）"
            onPointerDown={(e) => onStartTransformHandle('rotate', e)}
            className="fixed -translate-x-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center pointer-events-auto touch-canvas cursor-grab active:cursor-grabbing group"
            style={{
              left: `${transformBox.rotateHandle.x}px`,
              top: `${transformBox.rotateHandle.y}px`,
            }}
          >
            <span className="w-5 h-5 rounded-full bg-white border-[1.5px] border-blue-600 shadow-sm flex items-center justify-center text-blue-600 transition-transform group-hover:scale-110">
              <RotateCw className="w-3 h-3" />
            </span>
          </button>

          {/* Live Scale / Angle Readout while Dragging a Handle */}
          {liveTransformTelemetry && (
            <div
              className="fixed -translate-x-1/2 -translate-y-1/2 rounded-lg bg-zinc-900/90 text-white px-2.5 py-1 text-[11px] font-mono tabular-nums shadow-md pointer-events-none"
              style={{
                left: `${clamp(transformBox.center.x, 56, vw - 56)}px`,
                top: `${clamp(transformBox.center.y, 40, vh - 40)}px`,
              }}
            >
              {liveTransformTelemetry}
            </div>
          )}
        </div>
      )}

      {/* Floating Selection Edit Action Bar (positioned near the selection) */}
      {showActionBar && (
        <div
          ref={toolbarContainerRef}
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            left: `${barLeft}px`,
            top: `${barTop}px`,
          }}
          className={`fixed z-[25] -translate-x-1/2 max-w-[calc(100vw-24px)] transition-opacity duration-150 ${
            isInteracting
              ? 'opacity-15 pointer-events-none'
              : 'opacity-100 pointer-events-auto'
          }`}
        >
          {/* Floating Target Layer Scope Popover (Selection Mode Only) */}
          {!transformSession && isTargetMenuOpen && (
            <div
              className={`absolute left-0 ${
                openTargetMenuUpward ? 'bottom-[calc(100%+8px)]' : 'top-[calc(100%+8px)]'
              } w-[min(276px,calc(100vw-24px))] rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/12 p-3 text-zinc-900 space-y-2.5`}
              role="dialog"
              aria-label="選択範囲の反映先レイヤー設定"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-900">
                  反映先レイヤー
                </span>
                <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                  {targetCount > 0 ? `有効 ${targetCount} / ${layers.length} 層` : '編集対象なし'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100">
                {SCOPE_OPTIONS.map((opt) => {
                  const active = selectionLayerScope === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeSelectionLayerScope(opt.id)}
                      className={`min-h-[40px] px-2 flex items-center justify-center rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                <div className="space-y-1 pt-0.5">
                  {orderedLayers.map((layer) => {
                    const editable = isLayerEditable(layer);
                    const checked =
                      editable && selectionCustomLayerIds.includes(layer.id);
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
                        onClick={() => onToggleSelectionCustomLayer(layer.id)}
                        className={`w-full min-h-[44px] px-2.5 flex items-center gap-2 rounded-xl text-left transition-colors ${
                          !editable
                            ? 'opacity-45 cursor-not-allowed bg-zinc-50 text-zinc-500'
                            : checked
                              ? 'bg-zinc-900 text-white'
                              : 'bg-zinc-50 text-zinc-800 hover:bg-zinc-100'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            !editable
                              ? 'border-zinc-300 bg-zinc-100'
                              : checked
                                ? 'border-white bg-white text-zinc-900'
                                : 'border-zinc-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                          {!editable && layer.locked && (
                            <Lock className="w-3 h-3 text-zinc-500" />
                          )}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums opacity-70 shrink-0">
                          {layer.index}
                        </span>
                        <span className="flex-1 text-xs font-medium truncate">
                          {layer.name}
                        </span>
                        {statusText && (
                          <span className="text-[11px] text-zinc-500 shrink-0 whitespace-nowrap">
                            {statusText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-zinc-500 leading-relaxed pt-1 border-t border-zinc-100">
                {selectionLayerScope === 'active'
                  ? `${activeLayerObj?.name ?? '現在のレイヤー'}のみ編集します。`
                  : '移動・変形・コピー・切り取り・反転・複製・消去を対象レイヤーへ一括反映します（塗りは現在のみ・非表示/ロックは自動保護）。'}
              </p>
            </div>
          )}

          {/* Main Floating Action Bar */}
          <div
            className="rounded-2xl bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/12 p-1 flex items-center gap-0.5 overflow-x-auto max-w-[calc(100vw-24px)]"
            role="toolbar"
            aria-label={
              transformSession ? '選択範囲の変形メニュー' : '選択範囲の編集メニュー'
            }
          >
            {transformSession ? (
              <>
                {transformSession.mode === 'paste' && singleTargetLayerObj && (
                  <>
                    <div
                      className="px-2.5 flex items-center gap-1.5 text-xs font-medium text-zinc-600 whitespace-nowrap shrink-0"
                      title={`${singleTargetLayerObj.name} へペースト配置中`}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="font-mono tabular-nums text-zinc-900">
                        L{singleTargetLayerObj.index}
                      </span>
                      <span className="hidden sm:inline text-zinc-600">
                        へ貼付
                      </span>
                    </div>
                    <div className="w-px h-6 bg-zinc-200/80 mx-0.5 shrink-0" />
                  </>
                )}

                {transformSession.mode === 'image' && singleTargetLayerObj && (
                  <>
                    <div
                      className="px-2.5 flex items-center gap-1.5 text-xs font-medium text-zinc-600 whitespace-nowrap shrink-0"
                      title={`${singleTargetLayerObj.name} へ画像挿入中`}
                    >
                      <ImagePlus className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="font-mono tabular-nums text-zinc-900">
                        L{singleTargetLayerObj.index}
                      </span>
                      <span className="hidden sm:inline text-zinc-600">
                        へ画像
                      </span>
                      {(transformSession.queueTotal ?? 0) > 1 && (
                        <span className="font-mono tabular-nums text-[11px] font-semibold text-blue-600">
                          {transformSession.queueIndex}/{transformSession.queueTotal}
                        </span>
                      )}
                    </div>
                    <div className="w-px h-6 bg-zinc-200/80 mx-0.5 shrink-0" />
                  </>
                )}

                {transformSession.mode !== 'paste' &&
                  transformSession.mode !== 'image' &&
                  transformSession.targetLayerIds.length > 1 && (
                    <>
                      <div
                        className="px-2.5 flex items-center gap-1 text-xs font-medium text-zinc-600 whitespace-nowrap shrink-0"
                        title={`${transformSession.targetLayerIds.length}枚のレイヤーを同時変形中`}
                      >
                        <Layers className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span className="font-mono tabular-nums text-zinc-900">
                          {transformSession.targetLayerIds.length}層
                        </span>
                      </div>
                      <div className="w-px h-6 bg-zinc-200/80 mx-0.5 shrink-0" />
                    </>
                  )}

                <button
                  type="button"
                  onClick={onFlipHorizontal}
                  title="左右反転"
                  aria-label="左右反転"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <FlipHorizontal2 className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">左右反転</span>
                </button>

                <button
                  type="button"
                  onClick={onFlipVertical}
                  title="上下反転"
                  aria-label="上下反転"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <FlipVertical2 className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">上下反転</span>
                </button>

                <button
                  type="button"
                  onClick={onResetTransform}
                  title="変形をリセット"
                  aria-label="変形をリセット"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">戻す</span>
                </button>

                <div className="w-px h-6 bg-zinc-200/80 mx-0.5 shrink-0" />

                {hasQueuedRemaining && onAbortImageQueue && (
                  <button
                    type="button"
                    onClick={onAbortImageQueue}
                    title="残りの画像挿入をすべて中止"
                    aria-label="残りの画像挿入をすべて中止"
                    className="min-h-[44px] px-2.5 flex items-center justify-center rounded-xl text-xs font-medium text-red-600 hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>残り中止</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onCancelTransform}
                  title={
                    hasQueuedRemaining
                      ? 'この画像をスキップして次へ (Esc)'
                      : 'キャンセル (Esc)'
                  }
                  aria-label={
                    hasQueuedRemaining
                      ? 'この画像をスキップ'
                      : '変形をキャンセル'
                  }
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1 rounded-xl text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <X className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">
                    {hasQueuedRemaining ? 'スキップ' : '取消'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onCommitTransform}
                  title={
                    hasQueuedRemaining
                      ? 'この画像を確定して次へ (Enter)'
                      : '変形を確定 (Enter)'
                  }
                  aria-label="変形を確定"
                  className="min-h-[44px] px-3.5 flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 active:scale-[0.98] transition whitespace-nowrap shrink-0"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{hasQueuedRemaining ? '確定して次へ' : '確定'}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setIsTargetMenuOpen((v) => !v)}
                  aria-expanded={isTargetMenuOpen}
                  aria-label="反映先レイヤーを切り替え"
                  title="反映先レイヤー（現在 / 表示中 / 個別）"
                  className={`min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isTargetMenuOpen
                      ? 'bg-zinc-900 text-white'
                      : isMultiLayerMode
                        ? 'bg-blue-50 text-blue-700 hover:bg-blue-100/80'
                        : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
                  }`}
                >
                  <Layers className="w-4 h-4 shrink-0" />
                  <span className="font-mono tabular-nums text-[11px]">
                    {targetTriggerLabel}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                      isTargetMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <div className="w-px h-6 bg-zinc-200/80 mx-0.5 shrink-0" />

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onEnterTransform();
                  }}
                  title={
                    targetCount > 1
                      ? `対象 ${targetCount} 層をまとめて移動・拡大縮小・回転`
                      : '移動・拡大縮小・回転'
                  }
                  aria-label="移動・変形モードに入る"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 active:scale-[0.98] transition whitespace-nowrap shrink-0"
                >
                  <Move className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">移動・変形</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onCopySelection();
                  }}
                  title={
                    targetCount > 1
                      ? `対象 ${targetCount} 層を統合してコピー${copyShortcutHint ? ` (${copyShortcutHint})` : ''}`
                      : `選択範囲をコピー${copyShortcutHint ? ` (${copyShortcutHint})` : ''}`
                  }
                  aria-label="選択範囲をコピー"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <ClipboardCopy className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">コピー</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onCutSelection();
                  }}
                  title={
                    targetCount > 1
                      ? `対象 ${targetCount} 層を統合して切り取り${cutShortcutHint ? ` (${cutShortcutHint})` : ''}`
                      : `選択範囲を切り取り${cutShortcutHint ? ` (${cutShortcutHint})` : ''}`
                  }
                  aria-label="選択範囲を切り取り"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <Scissors className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">切り取り</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onDuplicateSelection();
                  }}
                  title={
                    targetCount > 1
                      ? `対象 ${targetCount} 層をまとめて複製して移動`
                      : '選択範囲を複製して移動'
                  }
                  aria-label="選択範囲を複製"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <CopyPlus className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">複製</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onFillSelection();
                  }}
                  title={
                    isMultiLayerMode
                      ? '選択範囲を塗りつぶし（現在のレイヤーのみ適用）'
                      : '選択範囲を現在の色で塗りつぶし'
                  }
                  aria-label="選択範囲を塗りつぶし"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <PaintBucket className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">塗り</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onFlipHorizontalInstant();
                  }}
                  title={
                    targetCount > 1
                      ? `対象 ${targetCount} 層をまとめて左右反転`
                      : '選択範囲を左右反転'
                  }
                  aria-label="左右反転"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap shrink-0"
                >
                  <FlipHorizontal2 className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">反転</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onClearSelectionPixels();
                  }}
                  title={
                    targetCount > 1
                      ? `対象 ${targetCount} 層の選択範囲内を消去 (Delete)`
                      : '選択範囲内を消去 (Delete)'
                  }
                  aria-label="選択範囲内を消去"
                  className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-xs font-medium text-zinc-700 hover:bg-red-50 hover:text-red-600 transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">消去</span>
                </button>

                <div className="w-px h-6 bg-zinc-200/80 mx-0.5 shrink-0" />

                <button
                  type="button"
                  onClick={() => {
                    setIsTargetMenuOpen(false);
                    onDeselect();
                  }}
                  title="選択範囲を解除 (Esc)"
                  aria-label="選択範囲を解除"
                  className="min-w-[44px] min-h-[44px] px-2 flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors shrink-0"
                >
                  <X className="w-4 h-4 shrink-0" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
};
