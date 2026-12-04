import React, {useEffect, useState} from 'react';
import {Download, FileText, Image as ImageIcon, Loader2, X} from 'lucide-react';
import {
  NoteExportFormat,
  NoteExportScope,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  PageRecord,
  PageSlot,
} from '../types/board';

interface NoteExportModalProps {
  isOpen: boolean;
  notebookTitle: string;
  focusedPage: PageRecord;
  focusedPageNumber: number;
  visibleSlots: PageSlot[];
  totalPages: number;
  isSpreadMode: boolean;
  onClose: () => void;
  onRenderPreview: (
    scope: NoteExportScope,
    includeBackground: boolean,
    includeGrid: boolean
  ) => string;
  onExport: (options: {
    scope: NoteExportScope;
    format: NoteExportFormat;
    includeBackground: boolean;
    includeGrid: boolean;
  }) => Promise<void>;
}

export const NoteExportModal: React.FC<NoteExportModalProps> = ({
  isOpen,
  notebookTitle,
  focusedPage,
  focusedPageNumber,
  visibleSlots,
  totalPages,
  isSpreadMode,
  onClose,
  onRenderPreview,
  onExport,
}) => {
  const [scope, setScope] = useState<NoteExportScope>('page');
  const [format, setFormat] = useState<NoteExportFormat>('png');
  const [includeBackground, setIncludeBackground] = useState(true);
  const [includeGrid, setIncludeGrid] = useState(true);
  const [previewUrl, setPreviewUrl] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (!isSpreadMode && scope === 'spread') {
      setScope('page');
    }
  }, [isOpen, isSpreadMode, scope]);

  useEffect(() => {
    if (!isOpen) return;
    try {
      const url = onRenderPreview(
        scope,
        includeBackground || format !== 'png',
        includeGrid
      );
      setPreviewUrl(url);
    } catch {
      setPreviewUrl('');
    }
  }, [
    isOpen,
    scope,
    format,
    includeBackground,
    includeGrid,
    focusedPage.id,
    onRenderPreview,
  ]);

  if (!isOpen) return null;

  const canSpread = isSpreadMode && visibleSlots.length === 2;
  const outWidth = scope === 'spread' && canSpread ? PAGE_WIDTH * 2 : PAGE_WIDTH;
  const outHeight = PAGE_HEIGHT;

  const handleDownload = async () => {
    setIsExporting(true);
    setErrorMsg(null);
    try {
      await onExport({
        scope,
        format,
        includeBackground: includeBackground || format !== 'png',
        includeGrid,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '書き出し中にエラーが発生しました。'
      );
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-zinc-950/35 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-lg bg-white border border-zinc-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200/80 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">
              ページを書き出し
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5 truncate">
              {notebookTitle} · P.{focusedPageNumber} / {totalPages}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Scope Selector */}
          <div>
            <span className="block text-xs font-medium text-zinc-500 mb-1.5">
              書き出し範囲
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => setScope('page')}
                className={`h-11 rounded-xl text-xs font-semibold border transition-colors ${
                  scope === 'page'
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                現在ページ
              </button>
              <button
                type="button"
                disabled={!canSpread}
                onClick={() => setScope('spread')}
                className={`h-11 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                  scope === 'spread'
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                現在見開き
              </button>
              <button
                type="button"
                onClick={() => {
                  setScope('all');
                  if (format === 'png' && totalPages > 1) {
                    setFormat('pdf');
                  }
                }}
                className={`h-11 rounded-xl text-xs font-semibold border transition-colors ${
                  scope === 'all'
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                全ページ ({totalPages})
              </button>
            </div>
          </div>

          {/* Preview */}
          <div className="rounded-xl bg-zinc-100 border border-zinc-200/80 p-3 flex flex-col items-center justify-center min-h-[180px]">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="書き出しプレビュー"
                className="max-h-48 w-auto rounded shadow-sm border border-zinc-200"
              />
            ) : (
              <div className="text-xs text-zinc-400">プレビュー生成中…</div>
            )}
            <div className="mt-2.5 text-[11px] font-mono tabular-nums text-zinc-500">
              {scope === 'all'
                ? `${totalPages} ページ · 各 ${PAGE_WIDTH} × ${PAGE_HEIGHT} px`
                : `${outWidth} × ${outHeight} px`}
            </div>
          </div>

          {/* Format Selector */}
          <div>
            <span className="block text-xs font-medium text-zinc-500 mb-1.5">
              ファイル形式
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  {id: 'png', label: 'PNG（高画質）', icon: ImageIcon},
                  {id: 'jpeg', label: 'JPEG（軽量）', icon: ImageIcon},
                  {id: 'pdf', label: 'PDF（書類）', icon: FileText},
                ] as const
              ).map(({id, label, icon: Icon}) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFormat(id)}
                  className={`h-11 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors ${
                    format === id
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            {scope === 'all' && format !== 'pdf' && totalPages > 1 && (
              <p className="text-[11px] text-zinc-500 mt-1.5">
                ※ 全ページの画像保存はページ番号付きのファイルとして順番に保存されます。1つのファイルにまとめる場合は
                PDF をお選びください。
              </p>
            )}
          </div>

          {/* Paper Options */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeBackground || format !== 'png'}
                disabled={format !== 'png'}
                onChange={(e) => setIncludeBackground(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-900"
              />
              <span>用紙の背景色を含める</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeGrid}
                onChange={(e) => setIncludeGrid(e.target.checked)}
                className="w-4 h-4 rounded accent-zinc-900"
              />
              <span>罫線・方眼を含める</span>
            </label>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-200/80 bg-zinc-50/70 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-4 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            キャンセル
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleDownload}
            className="h-11 px-5 rounded-xl bg-zinc-900 text-white text-xs font-semibold flex items-center gap-2 hover:bg-zinc-800 disabled:opacity-50"
          >
            {isExporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {isExporting
                ? '書き出し中…'
                : format === 'pdf'
                  ? 'PDFとして保存'
                  : `${format.toUpperCase()}として保存`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
