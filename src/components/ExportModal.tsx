import React, {useEffect, useState} from 'react';
import {Crop, Download, Monitor, X} from 'lucide-react';
import {
  BoardGridSettings,
  CameraState,
  CropRectScreen,
  ExportFormat,
  ExportScope,
  LayerConfig,
} from '../types/board';
import {InfiniteCanvasEngine} from '../engine/InfiniteCanvasEngine';

interface ExportModalProps {
  isOpen: boolean;
  boardTitle: string;
  backgroundColor: string;
  grid: BoardGridSettings;
  scope: ExportScope;
  cropRect: CropRectScreen | null;
  vw: number;
  vh: number;
  camera: CameraState;
  layers: LayerConfig[];
  engine: InfiniteCanvasEngine;
  onChangeScope: (scope: ExportScope) => void;
  onStartCropSelection: () => void;
  onClose: () => void;
  onExportComplete: (message: string) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  boardTitle,
  backgroundColor,
  grid,
  scope,
  cropRect,
  vw,
  vh,
  camera,
  layers,
  engine,
  onChangeScope,
  onStartCropSelection,
  onClose,
  onExportComplete,
}) => {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [includeBackground, setIncludeBackground] = useState(true);
  const [includeGrid, setIncludeGrid] = useState(false);
  const [preview, setPreview] = useState<{
    url: string;
    width: number;
    height: number;
    blob: Blob;
  } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  // Always default includeGrid to OFF each time the modal opens
  useEffect(() => {
    if (isOpen) {
      setIncludeGrid(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsGenerating(true);

    void engine
      .exportImage({
        cropRect: scope === 'selection' ? cropRect : null,
        vw,
        vh,
        camera,
        layers,
        format,
        includeBackground: format === 'jpeg' ? true : includeBackground,
        backgroundColor,
        grid,
        includeGrid: grid.visible && includeGrid,
      })
      .then((res) => {
        if (!cancelled) {
          setPreview({
            url: res.previewUrl,
            width: res.width,
            height: res.height,
            blob: res.blob,
          });
          setIsGenerating(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsGenerating(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    scope,
    cropRect,
    vw,
    vh,
    camera,
    layers,
    format,
    includeBackground,
    includeGrid,
    backgroundColor,
    grid,
    engine,
  ]);

  if (!isOpen) return null;

  const handleDownload = () => {
    if (!preview) return;
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    const safeName =
      boardTitle.replace(/[\\/:*?"<>|]/g, '_').trim() || 'shiroboard';
    const suffix = scope === 'selection' ? '_selection' : '_view';
    const url = URL.createObjectURL(preview.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}${suffix}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onExportComplete(
      `${scope === 'selection' ? '選択範囲' : '表示範囲'}を${ext.toUpperCase()}で保存しました`
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              画像を保存
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              表示範囲または指定範囲を切り出して書き出します
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="保存モーダルを閉じる"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Scope Selector */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChangeScope('viewport')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                scope === 'viewport'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
              }`}
            >
              <Monitor className="w-4 h-4 shrink-0" />
              <span>端末の表示範囲</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onChangeScope('selection');
                onStartCropSelection();
              }}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                scope === 'selection'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
              }`}
            >
              <Crop className="w-4 h-4 shrink-0" />
              <span>選択範囲を指定</span>
            </button>
          </div>

          {scope === 'selection' && (
            <div className="flex items-center justify-between text-xs bg-zinc-50 rounded-xl px-3 py-2 border border-zinc-200/80">
              <span className="text-zinc-600">
                現在の切り出し範囲でプレビュー中
              </span>
              <button
                type="button"
                onClick={onStartCropSelection}
                className="font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                範囲を再調整
              </button>
            </div>
          )}

          {/* Live Rendered Preview */}
          <div className="rounded-xl border border-zinc-200 overflow-hidden checkerboard-bg h-48 flex items-center justify-center relative">
            {isGenerating || !preview ? (
              <span className="text-xs text-zinc-500">プレビュー生成中...</span>
            ) : (
              <img
                src={preview.url}
                alt="書き出しプレビュー"
                className="max-w-full max-h-full object-contain"
              />
            )}
          </div>

          {/* Output Info + Format Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100">
              {(['png', 'jpeg'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium uppercase transition-colors ${
                    format === fmt
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {format === 'png' && (
                <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={includeBackground}
                    onChange={(e) => setIncludeBackground(e.target.checked)}
                    className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                  />
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-3 h-3 rounded-full border border-zinc-300 inline-block"
                      style={{backgroundColor}}
                    />
                    <span>背景カラーを含める</span>
                  </span>
                </label>
              )}

              {grid.visible && (
                <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={includeGrid}
                    onChange={(e) => setIncludeGrid(e.target.checked)}
                    className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                  />
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-3 h-3 rounded-full border border-zinc-300 inline-block"
                      style={{backgroundColor: grid.color, opacity: grid.opacity}}
                    />
                    <span>罫線を含める</span>
                  </span>
                </label>
              )}
            </div>

            {preview && (
              <span className="text-[11px] font-mono tabular-nums text-zinc-500 ml-auto">
                {preview.width} × {preview.height} px
              </span>
            )}
          </div>

          {/* Primary Save Action */}
          <button
            type="button"
            disabled={!preview || isGenerating}
            onClick={handleDownload}
            className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 active:scale-[0.99] transition disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>画像を端末に保存</span>
          </button>
        </div>
      </div>
    </div>
  );
};
