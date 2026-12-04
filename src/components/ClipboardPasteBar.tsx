import React, {useEffect, useRef, useState} from 'react';
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  EyeOff,
  Layers,
  Lock,
  X,
} from 'lucide-react';
import {
  DockPosition,
  LayerConfig,
  LayerId,
  isLayerEditable,
} from '../types/board';
import {ClipboardSelectionData} from '../engine/NotebookPageEngine';

interface ClipboardPasteBarProps {
  clipboard: ClipboardSelectionData;
  layers: readonly LayerConfig[];
  activeLayerId: LayerId;
  targetLayerId: LayerId;
  dockPosition: DockPosition;
  isInteracting: boolean;
  pasteShortcutHint?: string;
  onChangeTargetLayer: (id: LayerId) => void;
  onPaste: (layerId: LayerId) => void;
  onClearClipboard: () => void;
}

export const ClipboardPasteBar: React.FC<ClipboardPasteBarProps> = ({
  clipboard,
  layers,
  activeLayerId,
  targetLayerId,
  dockPosition,
  isInteracting,
  pasteShortcutHint,
  onChangeTargetLayer,
  onPaste,
  onClearClipboard,
}) => {
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isPickerOpen) return;
    const onOutsideDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsPickerOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutsideDown);
    return () => window.removeEventListener('pointerdown', onOutsideDown);
  }, [isPickerOpen]);

  useEffect(() => {
    if (isInteracting) {
      setIsPickerOpen(false);
    }
  }, [isInteracting]);

  const anchorTop = dockPosition === 'bottom';
  const orderedLayers = [...layers].reverse();
  const selectedLayer =
    layers.find((l) => l.id === targetLayerId) ?? layers[0];
  const selectedEditable = selectedLayer ? isLayerEditable(selectedLayer) : false;

  const previewTooltip =
    clipboard.sourceLayerCount > 1
      ? `クリップボード保持中（${clipboard.sourceLayerCount}層統合）`
      : clipboard.wasCut
        ? '切り取りデータを保持中'
        : 'コピーデータを保持中';

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => e.stopPropagation()}
      className={`fixed left-1/2 -translate-x-1/2 z-[24] max-w-[calc(100vw-24px)] transition-opacity duration-150 ${
        anchorTop
          ? 'top-[calc(4.5rem+env(safe-area-inset-top))]'
          : 'bottom-[calc(4.5rem+env(safe-area-inset-bottom))]'
      } ${
        isInteracting
          ? 'opacity-15 pointer-events-none'
          : 'opacity-100 pointer-events-auto'
      }`}
    >
      {/* Destination Layer Picker Popover */}
      {isPickerOpen && (
        <div
          role="dialog"
          aria-label="貼り付け先レイヤーを選択"
          className={`absolute left-1/2 -translate-x-1/2 ${
            anchorTop ? 'top-[calc(100%+8px)]' : 'bottom-[calc(100%+8px)]'
          } w-[min(276px,calc(100vw-24px))] rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/12 p-3 text-zinc-900 space-y-2`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-900">
              貼り付け先レイヤー
            </span>
            {clipboard.sourceLayerCount > 1 ? (
              <span className="text-[11px] text-zinc-500 whitespace-nowrap">
                {clipboard.sourceLayerCount}層を統合して貼付
              </span>
            ) : (
              <span className="text-[11px] font-mono tabular-nums text-zinc-400 whitespace-nowrap">
                {layers.length} 層
              </span>
            )}
          </div>

          <div className="space-y-1 max-h-[260px] overflow-y-auto pr-0.5">
            {orderedLayers.map((layer) => {
              const editable = isLayerEditable(layer);
              const isSelected = layer.id === selectedLayer?.id;
              const isCurrent = layer.id === activeLayerId;
              const statusText = !layer.visible
                ? '非表示'
                : layer.locked
                  ? 'ロック中'
                  : isCurrent
                    ? '現在'
                    : null;

              return (
                <button
                  key={layer.id}
                  type="button"
                  disabled={!editable}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onChangeTargetLayer(layer.id);
                    setIsPickerOpen(false);
                  }}
                  className={`w-full min-h-[44px] px-2.5 flex items-center gap-2 rounded-xl text-left transition-colors ${
                    !editable
                      ? 'opacity-45 cursor-not-allowed bg-zinc-50 text-zinc-500'
                      : isSelected
                        ? 'bg-zinc-900 text-white'
                        : 'bg-zinc-50 text-zinc-800 hover:bg-zinc-100'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      !editable
                        ? 'border-zinc-300 bg-zinc-100'
                        : isSelected
                          ? 'border-white bg-white text-zinc-900'
                          : 'border-zinc-300 bg-white'
                    }`}
                  >
                    {isSelected && editable && (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {!editable && layer.locked && (
                      <Lock className="w-3 h-3 text-zinc-500" />
                    )}
                    {!editable && !layer.visible && !layer.locked && (
                      <EyeOff className="w-3 h-3 text-zinc-500" />
                    )}
                  </span>

                  <span className="text-[11px] font-mono tabular-nums opacity-70 shrink-0">
                    {layer.index}
                  </span>

                  <span className="flex-1 text-xs font-medium truncate">
                    {layer.name}
                  </span>

                  {statusText && (
                    <span
                      className={`text-[11px] shrink-0 whitespace-nowrap ${
                        isSelected && editable
                          ? 'text-zinc-300'
                          : 'text-zinc-500'
                      }`}
                    >
                      {statusText}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-zinc-500 leading-relaxed pt-1 border-t border-zinc-100">
            ペースト後は移動・変形モードで配置を調整して確定できます。
          </p>
        </div>
      )}

      {/* Main Floating Paste Bar */}
      <div
        role="toolbar"
        aria-label="クリップボード貼り付けバー"
        className="rounded-2xl bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/12 p-1 flex items-center gap-1"
      >
        {/* Visual Preview Thumbnail */}
        <div
          title={previewTooltip}
          className="w-10 h-10 rounded-xl border border-zinc-200/80 overflow-hidden shrink-0 flex items-center justify-center bg-[linear-gradient(45deg,#f4f4f5_25%,transparent_25%,transparent_75%,#f4f4f5_75%,#f4f4f5),linear-gradient(45deg,#f4f4f5_25%,#ffffff_25%,#ffffff_75%,#f4f4f5_75%,#f4f4f5)] bg-[length:10px_10px] bg-[position:0_0,5px_5px]"
        >
          {clipboard.previewDataUrl ? (
            <img
              src={clipboard.previewDataUrl}
              alt="コピー中の選択範囲"
              className="w-full h-full object-contain pointer-events-none"
              draggable={false}
            />
          ) : (
            <ClipboardPaste className="w-4 h-4 text-zinc-400" />
          )}
        </div>

        {/* Destination Layer Picker Trigger */}
        <button
          type="button"
          onClick={() => setIsPickerOpen((v) => !v)}
          aria-expanded={isPickerOpen}
          aria-label="貼り付け先レイヤーを変更"
          title="貼り付け先レイヤーを選択"
          className={`min-h-[44px] px-2.5 flex items-center gap-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            isPickerOpen
              ? 'bg-zinc-900 text-white'
              : !selectedEditable
                ? 'bg-amber-50 text-amber-800 hover:bg-amber-100/80'
                : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
          }`}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span className="font-mono tabular-nums text-[11px] opacity-80 shrink-0">
            L{selectedLayer?.index ?? 1}
          </span>
          <span className="max-w-[72px] sm:max-w-[112px] truncate">
            {selectedLayer?.name ?? 'レイヤー 1'}
          </span>
          {!selectedEditable && (
            <span className="text-[10px] opacity-80 shrink-0">
              {selectedLayer && !selectedLayer.visible ? '非表示' : '保護'}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
              isPickerOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        <div className="w-px h-6 bg-zinc-200/80 shrink-0" />

        {/* Primary Paste Action */}
        <button
          type="button"
          onClick={() => {
            setIsPickerOpen(false);
            if (!selectedEditable) {
              setIsPickerOpen(true);
              return;
            }
            onPaste(selectedLayer.id);
          }}
          title={`指定レイヤーへペースト${pasteShortcutHint ? ` (${pasteShortcutHint})` : ''}`}
          aria-label="指定レイヤーへペースト"
          className="min-h-[44px] px-3.5 flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 active:scale-[0.98] transition whitespace-nowrap shrink-0"
        >
          <ClipboardPaste className="w-4 h-4 shrink-0" />
          <span>ペースト</span>
        </button>

        {/* Clear Clipboard */}
        <button
          type="button"
          onClick={() => {
            setIsPickerOpen(false);
            onClearClipboard();
          }}
          title="クリップボードをクリア"
          aria-label="クリップボードをクリア"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors shrink-0"
        >
          <X className="w-4 h-4 shrink-0" />
        </button>
      </div>
    </div>
  );
};
