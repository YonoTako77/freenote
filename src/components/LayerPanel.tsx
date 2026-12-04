import React, {useState} from 'react';
import {createPortal} from 'react-dom';
import {
  AlertTriangle,
  AlignJustify,
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  EyeOff,
  Grid3x3,
  Grip,
  ImagePlus,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  BoardGridSettings,
  BoardGridType,
  CANVAS_BG_PRESETS,
  GRID_COLOR_PRESETS,
  LayerConfig,
  LayerId,
  MAX_LAYERS,
  MIN_LAYERS,
  isLayerEditable,
} from '../types/board';

const GRID_TYPE_OPTIONS: ReadonlyArray<{
  id: BoardGridType;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'grid', label: '方眼', icon: Grid3x3},
  {id: 'ruled', label: '横罫', icon: AlignJustify},
  {id: 'dot', label: 'ドット', icon: Grip},
];

interface LayerPanelProps {
  pageLabel?: string;
  layers: readonly LayerConfig[];
  activeLayerId: LayerId;
  backgroundColor: string;
  grid: BoardGridSettings;
  onSelectLayer: (id: LayerId) => void;
  onAddLayer: () => void;
  onDeleteLayer: (id: LayerId) => void;
  onMoveLayer: (id: LayerId, direction: 'up' | 'down') => void;
  hasLayerPixels: (id: LayerId) => boolean;
  onToggleVisibility: (id: LayerId) => void;
  onToggleLock: (id: LayerId) => void;
  onChangeOpacity: (id: LayerId, opacity: number) => void;
  onRenameLayer: (id: LayerId, newName: string) => void;
  onClearLayer: (id: LayerId) => void;
  onRequestInsertImage: (id: LayerId) => void;
  onDropImagesOnLayer: (id: LayerId, files: FileList) => void;
  onChangeBackgroundColor: (color: string) => void;
  onUpdateGrid: (partial: Partial<BoardGridSettings>) => void;
  onClose?: () => void;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({
  pageLabel,
  layers,
  activeLayerId,
  backgroundColor,
  grid,
  onSelectLayer,
  onAddLayer,
  onDeleteLayer,
  onMoveLayer,
  hasLayerPixels,
  onToggleVisibility,
  onToggleLock,
  onChangeOpacity,
  onRenameLayer,
  onClearLayer,
  onRequestInsertImage,
  onDropImagesOnLayer,
  onChangeBackgroundColor,
  onUpdateGrid,
  onClose,
}) => {
  const [editingId, setEditingId] = useState<LayerId | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmClearId, setConfirmClearId] = useState<LayerId | null>(null);
  const [deleteConfirmLayerId, setDeleteConfirmLayerId] =
    useState<LayerId | null>(null);
  const [dragOverLayerId, setDragOverLayerId] = useState<LayerId | null>(null);

  // Display top-to-bottom: Top layer (N) -> ... -> Bottom layer (1)
  const orderedLayers = [...layers].reverse();
  const activeLayer =
    layers.find((l) => l.id === activeLayerId) ?? layers[0];
  const activeLayerIdx = layers.findIndex((l) => l.id === activeLayer.id);
  const activeLayerEditable = isLayerEditable(activeLayer);
  const canAddLayer = layers.length < MAX_LAYERS;
  const canMoveUp = activeLayerIdx >= 0 && activeLayerIdx < layers.length - 1;
  const canMoveDown = activeLayerIdx > 0;
  const canDeleteActive =
    layers.length > MIN_LAYERS && !Boolean(activeLayer.locked);
  const deleteTargetLayer = deleteConfirmLayerId
    ? layers.find((l) => l.id === deleteConfirmLayerId) ?? null
    : null;
  const deleteTargetHasPixels = deleteTargetLayer
    ? hasLayerPixels(deleteTargetLayer.id)
    : false;

  const startEditing = (layer: LayerConfig) => {
    setEditingId(layer.id);
    setDraftName(layer.name);
  };

  const commitEdit = () => {
    if (!editingId) return;
    const trimmed = draftName.trim();
    if (trimmed.length > 0) {
      onRenameLayer(editingId, trimmed.slice(0, 24));
    }
    setEditingId(null);
  };

  return (
    <div className="w-[288px] sm:w-[304px] max-h-[calc(100dvh-148px)] overflow-y-auto rounded-2xl bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/8 p-4 text-zinc-900">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-zinc-900 truncate">
              {pageLabel ? `レイヤー · ${pageLabel}` : 'レイヤー'}
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 shrink-0">
              {layers.length} / {MAX_LAYERS}
            </span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5 truncate">
            このページのレイヤー・用紙・罫線を個別設定
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!canAddLayer}
            onClick={onAddLayer}
            title={
              canAddLayer
                ? '新しいレイヤーを上に追加'
                : `レイヤーは最大 ${MAX_LAYERS} 枚までです`
            }
            aria-label="新しいレイヤーを追加"
            className={`min-h-[36px] px-2.5 flex items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              canAddLayer
                ? 'bg-zinc-900 text-white hover:bg-zinc-800 active:scale-[0.98]'
                : 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
            }`}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>追加</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="レイヤーパネルを閉じる"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Dynamic layers stack (top to bottom, scrollable for 5+ layers) */}
      <div className="mt-2.5 flex flex-col gap-1.5 max-h-[264px] overflow-y-auto pr-0.5">
        {orderedLayers.map((layer) => {
          const isActive = layer.id === activeLayerId;
          const isEditing = editingId === layer.id;
          const editable = isLayerEditable(layer);
          const isDragOver = dragOverLayerId === layer.id;

          return (
            <div
              key={layer.id}
              onClick={() => {
                if (!isEditing) onSelectLayer(layer.id);
              }}
              onDragOver={(e) => {
                if (!e.dataTransfer?.types?.includes('Files')) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = editable ? 'copy' : 'none';
                if (dragOverLayerId !== layer.id) {
                  setDragOverLayerId(layer.id);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setDragOverLayerId((cur) => (cur === layer.id ? null : cur));
                }
              }}
              onDrop={(e) => {
                if (!e.dataTransfer?.files?.length) return;
                e.preventDefault();
                e.stopPropagation();
                setDragOverLayerId(null);
                onDropImagesOnLayer(layer.id, e.dataTransfer.files);
              }}
              className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 min-h-[46px] border transition-colors cursor-pointer ${
                isDragOver
                  ? editable
                    ? 'bg-blue-50 text-blue-950 border-blue-500 ring-2 ring-blue-500/25'
                    : 'bg-amber-50 text-amber-950 border-amber-400 ring-2 ring-amber-400/25'
                  : isActive
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-zinc-50/70 text-zinc-800 border-transparent hover:bg-zinc-100'
              }`}
            >
              {/* Fixed Layer Number */}
              <span
                className={`w-6 h-6 shrink-0 rounded-md flex items-center justify-center text-xs font-mono font-semibold tabular-nums ${
                  isDragOver
                    ? editable
                      ? 'bg-blue-600 text-white'
                      : 'bg-amber-500 text-white'
                    : isActive
                      ? 'bg-white/15 text-white'
                      : 'bg-zinc-200/80 text-zinc-700'
                }`}
              >
                {layer.index}
              </span>

              {/* Layer Name or Inline Rename Input */}
              <div className="flex-1 min-w-0">
                {isEditing ? (
                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitEdit();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      onBlur={commitEdit}
                      autoFocus
                      maxLength={24}
                      className="w-full rounded-md bg-white px-2 py-1 text-xs text-zinc-900 border border-zinc-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={commitEdit}
                      aria-label="名称を確定"
                      className="p-1 rounded-md bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div
                    className="flex items-center gap-1.5 min-w-0"
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      startEditing(layer);
                    }}
                  >
                    <span
                      className={`text-xs font-medium truncate ${
                        !layer.visible ? 'opacity-45 line-through' : ''
                      }`}
                    >
                      {layer.name}
                    </span>
                    <span
                      className={`text-[10px] font-mono tabular-nums shrink-0 ${
                        isActive ? 'text-zinc-300' : 'text-zinc-400'
                      }`}
                    >
                      {Math.round(layer.opacity * 100)}%
                    </span>
                  </div>
                )}
              </div>

              {/* Quick Per-Layer Image Insert Trigger */}
              {!isEditing && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRequestInsertImage(layer.id);
                  }}
                  aria-label={`${layer.name}に画像を挿入`}
                  title={
                    editable
                      ? `${layer.name}に画像を挿入（ドロップも可）`
                      : !layer.visible
                        ? '非表示のため画像挿入不可'
                        : 'ロック中のため画像挿入不可'
                  }
                  className={`min-w-[32px] min-h-[34px] flex items-center justify-center rounded-lg transition-colors ${
                    !editable
                      ? isActive
                        ? 'text-zinc-500 opacity-50'
                        : 'text-zinc-300 opacity-60'
                      : isDragOver
                        ? 'text-blue-700 bg-blue-100'
                        : isActive
                          ? 'text-zinc-300 hover:text-white hover:bg-white/10'
                          : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70'
                  }`}
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Rename Trigger */}
              {!isEditing && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    startEditing(layer);
                  }}
                  aria-label={`${layer.name}の名称を変更`}
                  title="名称を変更"
                  className={`min-w-[30px] min-h-[34px] flex items-center justify-center rounded-lg transition-colors ${
                    isActive && !isDragOver
                      ? 'text-zinc-300 hover:text-white hover:bg-white/10'
                      : 'text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/70'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Lock Toggle */}
              {!isEditing && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleLock(layer.id);
                  }}
                  aria-label={
                    layer.locked
                      ? `${layer.name}のロックを解除`
                      : `${layer.name}をロック`
                  }
                  aria-pressed={Boolean(layer.locked)}
                  title={
                    layer.locked
                      ? 'ロック中（編集・複数選択の対象外）'
                      : 'タップでロック'
                  }
                  className={`min-w-[34px] min-h-[36px] flex items-center justify-center rounded-lg transition-colors ${
                    layer.locked
                      ? isActive
                        ? 'text-amber-300 bg-white/10 hover:bg-white/15'
                        : 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                      : isActive
                        ? 'text-zinc-400 hover:text-white hover:bg-white/10'
                        : 'text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/70'
                  }`}
                >
                  {layer.locked ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <LockOpen className="w-3.5 h-3.5" />
                  )}
                </button>
              )}

              {/* Visibility Toggle */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVisibility(layer.id);
                }}
                aria-label={
                  layer.visible
                    ? `${layer.name}を非表示`
                    : `${layer.name}を表示`
                }
                title={layer.visible ? '表示中（タップで非表示）' : '非表示'}
                className={`min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg transition-colors ${
                  isActive
                    ? layer.visible
                      ? 'text-white hover:bg-white/10'
                      : 'text-zinc-400 hover:bg-white/10'
                    : layer.visible
                      ? 'text-zinc-700 hover:bg-zinc-200/70'
                      : 'text-zinc-400 hover:bg-zinc-200/70'
                }`}
              >
                {layer.visible ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4" />
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* Selected Layer Order & Delete Controls */}
      <div className="mt-2.5 pt-2.5 border-t border-zinc-100">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            disabled={!canMoveUp}
            onClick={() => onMoveLayer(activeLayer.id, 'up')}
            title={
              canMoveUp
                ? `${activeLayer.name}を1つ上に移動`
                : '最上位のレイヤーです'
            }
            aria-label="選択レイヤーを1つ上に移動"
            className={`min-h-[38px] px-2 flex items-center justify-center gap-1 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
              canMoveUp
                ? 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 active:scale-[0.98]'
                : 'border-zinc-100 bg-zinc-50 text-zinc-300 cursor-not-allowed'
            }`}
          >
            <ArrowUp className="w-3.5 h-3.5 shrink-0" />
            <span>上へ</span>
          </button>

          <button
            type="button"
            disabled={!canMoveDown}
            onClick={() => onMoveLayer(activeLayer.id, 'down')}
            title={
              canMoveDown
                ? `${activeLayer.name}を1つ下に移動`
                : '最下位のレイヤーです'
            }
            aria-label="選択レイヤーを1つ下に移動"
            className={`min-h-[38px] px-2 flex items-center justify-center gap-1 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
              canMoveDown
                ? 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 active:scale-[0.98]'
                : 'border-zinc-100 bg-zinc-50 text-zinc-300 cursor-not-allowed'
            }`}
          >
            <ArrowDown className="w-3.5 h-3.5 shrink-0" />
            <span>下へ</span>
          </button>

          <button
            type="button"
            disabled={!canDeleteActive}
            onClick={() => setDeleteConfirmLayerId(activeLayer.id)}
            title={
              layers.length <= MIN_LAYERS
                ? '最低1枚のレイヤーが必要です'
                : activeLayer.locked
                  ? 'ロック中のため削除できません'
                  : `${activeLayer.name}を削除`
            }
            aria-label="選択レイヤーを削除"
            className={`min-h-[38px] px-2 flex items-center justify-center gap-1 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
              canDeleteActive
                ? 'border-zinc-200 bg-white text-zinc-700 hover:text-red-600 hover:border-red-200 hover:bg-red-50/50 active:scale-[0.98]'
                : 'border-zinc-100 bg-zinc-50 text-zinc-300 cursor-not-allowed'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>削除</span>
          </button>
        </div>
      </div>

      {/* Selected Layer Opacity & Clear Controls */}
      <div className="mt-3 pt-3 border-t border-zinc-100 space-y-3">
        <div>
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="text-zinc-600 font-medium truncate pr-2">
              {activeLayer.name} の不透明度
            </span>
            <span className="font-mono tabular-nums text-zinc-900 font-medium">
              {Math.round(activeLayer.opacity * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(activeLayer.opacity * 100)}
            onChange={(e) =>
              onChangeOpacity(activeLayer.id, Number(e.target.value) / 100)
            }
            className="studio-slider w-full"
            aria-label="選択レイヤーの不透明度"
          />
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onRequestInsertImage(activeLayer.id)}
            className={`w-full min-h-[40px] px-3 flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
              activeLayerEditable
                ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800 active:scale-[0.99]'
                : 'border-zinc-200 bg-zinc-50 text-zinc-400 hover:bg-zinc-100'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            <span>
              {activeLayerEditable
                ? 'このレイヤーに画像を挿入'
                : !activeLayer.visible
                  ? '非表示のため画像挿入不可'
                  : 'ロック中のため画像挿入不可'}
            </span>
          </button>

          {confirmClearId === activeLayer.id && !activeLayer.locked ? (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2">
              <span className="text-[11px] font-medium text-red-700">
                描画をすべて消去しますか？
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClearId(null)}
                  className="px-2 py-1 text-[11px] font-medium text-zinc-700 rounded-md hover:bg-white transition-colors"
                >
                  戻る
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearLayer(activeLayer.id);
                    setConfirmClearId(null);
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors"
                >
                  消去
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={Boolean(activeLayer.locked)}
              onClick={() => setConfirmClearId(activeLayer.id)}
              className={`w-full min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-colors ${
                activeLayer.locked
                  ? 'border-zinc-200 text-zinc-400 bg-zinc-50 cursor-not-allowed'
                  : 'border-zinc-200 text-zinc-600 hover:text-red-600 hover:border-red-200 hover:bg-red-50/50'
              }`}
            >
              {activeLayer.locked ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>ロック中のためクリア不可</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>このレイヤーの描画をクリア</span>
                </>
              )}
            </button>
          )}

          <p className="text-[11px] text-zinc-400 leading-relaxed">
            画像はキャンバス全面や各レイヤー行へのドラッグ＆ドロップでも挿入できます。
          </p>
        </div>
      </div>

      {/* Board Background Color (Paper Base — Non-Drawable) */}
      <div className="mt-3.5 pt-3 border-t border-zinc-100">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-zinc-700">
            用紙の背景カラー
          </span>
          <label
            className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 hover:text-zinc-900 cursor-pointer"
            title="自由な背景色を選択"
          >
            <span>{backgroundColor.toUpperCase()}</span>
            <input
              type="color"
              value={backgroundColor}
              onChange={(e) => onChangeBackgroundColor(e.target.value)}
              aria-label="自由な背景カラーを選択"
              className="w-6 h-6 rounded-md border border-zinc-200 cursor-pointer bg-transparent p-0"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-1.5">
          {CANVAS_BG_PRESETS.map((preset) => {
            const selected =
              backgroundColor.toLowerCase() === preset.color.toLowerCase();
            return (
              <button
                key={preset.color}
                type="button"
                onClick={() => onChangeBackgroundColor(preset.color)}
                title={preset.name}
                aria-label={`背景色を${preset.name}に変更`}
                aria-pressed={selected}
                className={`w-7 h-7 rounded-full border transition-transform active:scale-95 ${
                  selected
                    ? 'ring-2 ring-offset-2 ring-zinc-900 border-zinc-400 scale-105'
                    : 'border-zinc-300/90 hover:scale-105'
                }`}
                style={{backgroundColor: preset.color}}
              />
            );
          })}
        </div>
      </div>

      {/* Board Ruling Lines / Grid Guide (Per-Board, Non-Destructive) */}
      <div className="mt-3.5 pt-3 border-t border-zinc-100 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-xs font-semibold text-zinc-700">罫線</span>
            <span className="ml-2 text-[11px] text-zinc-400">
              {grid.visible ? '表示中' : '非表示'}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={grid.visible}
            aria-label="ボードの罫線表示を切り替え"
            onClick={() => onUpdateGrid({visible: !grid.visible})}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              grid.visible ? 'bg-zinc-900' : 'bg-zinc-200'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                grid.visible ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {grid.visible && (
          <div className="space-y-3">
            {/* Pattern Type Selector */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100">
              {GRID_TYPE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = grid.type === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateGrid({type: opt.id})}
                    className={`min-h-[38px] px-1.5 flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Ruling Line Color */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-medium text-zinc-500">
                  罫線カラー
                </span>
                <label
                  className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 hover:text-zinc-900 cursor-pointer"
                  title="自由な罫線カラーを選択"
                >
                  <span>{grid.color.toUpperCase()}</span>
                  <input
                    type="color"
                    value={grid.color}
                    onChange={(e) => onUpdateGrid({color: e.target.value})}
                    aria-label="自由な罫線カラーを選択"
                    className="w-6 h-6 rounded-md border border-zinc-200 cursor-pointer bg-transparent p-0"
                  />
                </label>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                {GRID_COLOR_PRESETS.map((preset) => {
                  const selected =
                    grid.color.toLowerCase() === preset.color.toLowerCase();
                  return (
                    <button
                      key={preset.color}
                      type="button"
                      onClick={() => onUpdateGrid({color: preset.color})}
                      title={preset.name}
                      aria-label={`罫線カラーを${preset.name}に変更`}
                      aria-pressed={selected}
                      className={`w-7 h-7 rounded-full border transition-transform active:scale-95 ${
                        selected
                          ? 'ring-2 ring-offset-2 ring-zinc-900 border-zinc-400 scale-105'
                          : 'border-zinc-300/90 hover:scale-105'
                      }`}
                      style={{backgroundColor: preset.color}}
                    />
                  );
                })}
              </div>
            </div>

            {/* Ruling Line Opacity */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-zinc-600 font-medium">透明度</span>
                <span className="font-mono tabular-nums text-zinc-900 font-medium">
                  {Math.round(grid.opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                value={Math.round(grid.opacity * 100)}
                onChange={(e) =>
                  onUpdateGrid({opacity: Number(e.target.value) / 100})
                }
                className="studio-slider w-full"
                aria-label="罫線の透明度"
              />
            </div>

            {/* Ruling Line Spacing */}
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-zinc-600 font-medium">間隔</span>
                <span className="font-mono tabular-nums text-zinc-900 font-medium">
                  {grid.spacing}px
                </span>
              </div>
              <input
                type="range"
                min={16}
                max={160}
                step={4}
                value={grid.spacing}
                onChange={(e) => onUpdateGrid({spacing: Number(e.target.value)})}
                className="studio-slider w-full"
                aria-label="罫線の間隔"
              />
            </div>
          </div>
        )}
      </div>

      {/* Delete Layer Confirmation Dialog (Portal to body to avoid popover clipping) */}
      {deleteTargetLayer &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-layer-dialog-title"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setDeleteConfirmLayerId(null)}
            className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[344px] rounded-2xl bg-white border border-zinc-200 shadow-2xl shadow-zinc-950/20 p-5 text-zinc-900 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <h3
                    id="delete-layer-dialog-title"
                    className="text-sm font-semibold text-zinc-900"
                  >
                    レイヤーを削除しますか？
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-600">
                    <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-800 font-mono tabular-nums text-[11px] font-semibold shrink-0">
                      L{deleteTargetLayer.index}
                    </span>
                    <span className="font-medium truncate">
                      {deleteTargetLayer.name}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmLayerId(null)}
                  aria-label="閉じる"
                  className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {deleteTargetHasPixels ? (
                <div className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200/80 p-3 text-red-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <p className="text-xs leading-relaxed">
                    このレイヤーには描画データがあります。削除すると描画内容も完全に消去され、元に戻せません。
                  </p>
                </div>
              ) : (
                <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-3 text-zinc-600">
                  <p className="text-xs leading-relaxed">
                    このレイヤーは空です。削除しても他のレイヤーの描画には影響しません。
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmLayerId(null)}
                  className="min-h-[42px] px-3 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetId = deleteTargetLayer.id;
                    setDeleteConfirmLayerId(null);
                    setConfirmClearId(null);
                    onDeleteLayer(targetId);
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-red-600 text-xs font-semibold text-white hover:bg-red-700 active:scale-[0.99] transition-colors"
                >
                  レイヤーを削除
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
