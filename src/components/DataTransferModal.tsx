import React, {useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FileArchive,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  BackupImportMode,
  BackupPreview,
  formatByteSize,
  inspectBackupArchive,
} from '../storage/backupArchive';

interface DataTransferModalProps {
  isOpen: boolean;
  initialFile: File | null;
  existingBoardCount: number;
  isExporting: boolean;
  onClose: () => void;
  onExportAll: () => Promise<void>;
  onConfirmImport: (
    file: File,
    preview: BackupPreview,
    mode: BackupImportMode,
    applySettings: boolean
  ) => Promise<void>;
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${hh}:${mm}`;
}

export const DataTransferModal: React.FC<DataTransferModalProps> = ({
  isOpen,
  initialFile,
  existingBoardCount,
  isExporting,
  onClose,
  onExportAll,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<BackupImportMode>('merge');
  const [applySettings, setApplySettings] = useState(true);
  const [isDragOver, setIsDragOver] = useState(false);

  const isBusy = isInspecting || isImporting || isExporting;

  const inspectFile = async (file: File) => {
    setErrorMessage(null);
    setIsInspecting(true);
    setPreview(null);
    setSelectedFile(file);
    try {
      const inspected = await inspectBackupArchive(file);
      setPreview(inspected);
      setImportMode('merge');
      setApplySettings(inspected.hasSettings);
    } catch (err) {
      setSelectedFile(null);
      setPreview(null);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'バックアップファイルの読み込みに失敗しました'
      );
    } finally {
      setIsInspecting(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setSelectedFile(null);
      setPreview(null);
      setErrorMessage(null);
      setImportMode('merge');
      setApplySettings(true);
      setIsDragOver(false);
      setIsInspecting(false);
      setIsImporting(false);
      return;
    }
    if (initialFile) {
      void inspectFile(initialFile);
    }
  }, [isOpen, initialFile]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void inspectFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void inspectFile(file);
    }
  };

  const handleExecuteImport = async () => {
    if (!selectedFile || !preview || isBusy) return;
    setErrorMessage(null);
    setIsImporting(true);
    try {
      const effectiveMode: BackupImportMode =
        preview.scope === 'full' ? importMode : 'merge';
      const effectiveApplySettings = preview.hasSettings && applySettings;
      await onConfirmImport(
        selectedFile,
        preview,
        effectiveMode,
        effectiveApplySettings
      );
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'データの復元中にエラーが発生しました。既存データは保護されています。'
      );
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="fixed inset-0"
        onClick={() => {
          if (!isBusy) onClose();
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-transfer-modal-title"
        className="relative z-10 w-full max-w-lg max-h-[min(88dvh,700px)] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-900"
      >
        {/* Hidden file input (unrestricted accept ensures iOS/iPadOS Files never grays out .shiroboard) */}
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileInputChange}
          className="hidden"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 shrink-0">
          <div>
            <h2
              id="data-transfer-modal-title"
              className="text-base font-semibold tracking-tight text-zinc-900"
            >
              データ移行・バックアップ
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              オフラインファイル（.shiroboard）で別端末へ安全に移行します
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="データ移行モーダルを閉じる"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200 px-3.5 py-3 text-xs text-red-700"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <div className="leading-relaxed">{errorMessage}</div>
            </div>
          )}

          {isInspecting ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-zinc-600">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-900" />
              <p className="text-sm font-medium text-zinc-800">
                バックアップファイルを検証中...
              </p>
              <p className="text-xs text-zinc-500">
                署名とデータ整合性を確認しています
              </p>
            </div>
          ) : !preview ? (
            <>
              {/* File Selection & Dropzone */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-800">
                    ファイルから読み込む
                  </h3>
                  <span className="text-[11px] text-zinc-500">
                    全バックアップ・個別ボード両対応
                  </span>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isBusy) setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={handleDrop}
                  className={`rounded-2xl border border-dashed px-5 py-7 text-center transition-colors ${
                    isDragOver
                      ? 'border-zinc-900 bg-zinc-100/80'
                      : 'border-zinc-300 bg-zinc-50/70'
                  }`}
                >
                  <FileArchive className="w-7 h-7 mx-auto text-zinc-500 mb-2.5" />
                  <p className="text-sm font-medium text-zinc-800">
                    .shiroboard ファイルをここにドロップ
                  </p>
                  <p className="text-xs text-zinc-500 mt-1">
                    読み込み前にファイル内容を確認してから反映できます
                  </p>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 min-h-[44px] px-5 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 active:scale-[0.99] transition disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    <span>ファイルを選択</span>
                  </button>
                </div>
              </div>

              {/* Full Backup Export Section */}
              <div className="pt-4 border-t border-zinc-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-zinc-800">
                    この端末のデータを書き出す
                  </h3>
                  <span className="text-[11px] text-zinc-500 font-mono tabular-nums">
                    全 {existingBoardCount} ボード · アプリ設定込み
                  </span>
                </div>
                <p className="text-xs text-zinc-500 leading-relaxed">
                  すべての無限ボード（4レイヤー描画データ・背景・表示位置）とショートカット・ドック配置を 1 つのファイルにまとめます。個別ボードのみの書き出しはボード一覧から行えます。
                </p>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    void onExportAll();
                  }}
                  className="w-full min-h-[46px] px-4 flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-50 active:scale-[0.99] transition disabled:opacity-50"
                >
                  {isExporting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>全データを書き出し中...</span>
                    </>
                  ) : (
                    <>
                      <Download className="w-4 h-4" />
                      <span>全ボード＋設定を一括書き出し</span>
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Verified Archive Summary */}
              <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 truncate">
                      {selectedFile?.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-500">
                      <span className="font-medium text-zinc-700">
                        {preview.scope === 'full'
                          ? '全データバックアップ'
                          : '個別ボード'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {preview.boards.length} 件
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {preview.totalTileCount} タイル
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatByteSize(preview.fileSizeBytes)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400 font-mono tabular-nums">
                      書き出し日時: {formatDateTime(preview.exportedAt)}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[36px] px-2.5 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    別ファイルを選択
                  </button>
                </div>

                {/* Contained Boards Preview */}
                <div className="pt-2 border-t border-zinc-200/70">
                  <div className="text-[11px] font-medium text-zinc-500 mb-1.5">
                    含まれるボード
                  </div>
                  <ul className="max-h-32 overflow-y-auto divide-y divide-zinc-200/60">
                    {preview.boards.map((board, idx) => (
                      <li
                        key={`${board.id}-${idx}`}
                        className="py-1.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-sm border border-zinc-300 shrink-0"
                            style={{backgroundColor: board.backgroundColor}}
                            aria-hidden="true"
                          />
                          <span className="text-zinc-800 font-medium truncate">
                            {board.title}
                          </span>
                        </span>
                        <span className="text-[11px] text-zinc-400 font-mono tabular-nums shrink-0">
                          {formatDateTime(board.updatedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Import Mode Selection */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-800">
                  取り込み方法
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setImportMode('merge')}
                    className={`w-full min-h-[56px] text-left rounded-xl border px-3.5 py-3 transition-colors flex items-start gap-3 ${
                      importMode === 'merge'
                        ? 'border-zinc-900 bg-zinc-50/90 ring-1 ring-zinc-900'
                        : 'border-zinc-200 hover:border-zinc-300 bg-white'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        importMode === 'merge'
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-zinc-300 bg-white'
                      }`}
                    >
                      {importMode === 'merge' && <Check className="w-3 h-3" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-900">
                        既存を残して追加取り込み（推奨）
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                        現在の端末にある {existingBoardCount} 件のボードを消さず、バックアップ内のボードを新規追加します。
                      </p>
                    </div>
                  </button>

                  {preview.scope === 'full' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setImportMode('replace')}
                      className={`w-full min-h-[56px] text-left rounded-xl border px-3.5 py-3 transition-colors flex items-start gap-3 ${
                        importMode === 'replace'
                          ? 'border-red-600 bg-red-50/40 ring-1 ring-red-600'
                          : 'border-zinc-200 hover:border-zinc-300 bg-white'
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          importMode === 'replace'
                            ? 'border-red-600 bg-red-600 text-white'
                            : 'border-zinc-300 bg-white'
                        }`}
                      >
                        {importMode === 'replace' && (
                          <Check className="w-3 h-3" />
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900">
                          既存データをすべて置き換え
                        </div>
                        <p className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                          現在の端末の全ボードを削除し、このバックアップの内容で完全に復元します。
                        </p>
                      </div>
                    </button>
                  )}
                </div>

                {preview.scope === 'full' && importMode === 'replace' && (
                  <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-[11px] text-red-700 leading-relaxed">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <span>
                      現在の端末に保存されている {existingBoardCount} 件のボードと描画データはすべて削除され、元に戻せません。
                    </span>
                  </div>
                )}
              </div>

              {/* Optional App Settings Restore Toggle */}
              {preview.hasSettings && (
                <label className="min-h-[44px] flex items-start gap-2.5 rounded-xl border border-zinc-200 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 transition-colors">
                  <input
                    type="checkbox"
                    disabled={isBusy}
                    checked={applySettings}
                    onChange={(e) => setApplySettings(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-900">
                      ショートカット・ドック配置・ペン専用設定も反映する
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-0.5">
                      オフにするとボードの描画データのみを取り込み、この端末の設定を保持します
                    </p>
                  </div>
                </label>
              )}
            </>
          )}
        </div>

        {/* Footer CTA (only shown when archive is ready to import) */}
        {preview && !isInspecting && (
          <div className="px-5 py-3.5 border-t border-zinc-100 bg-white flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-100 transition-colors disabled:opacity-40"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                void handleExecuteImport();
              }}
              className={`min-h-[44px] px-5 flex items-center justify-center gap-2 rounded-xl text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-50 ${
                preview.scope === 'full' && importMode === 'replace'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-zinc-900 hover:bg-zinc-800'
              }`}
            >
              {isImporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>データを復元中...</span>
                </>
              ) : preview.scope === 'full' && importMode === 'replace' ? (
                <span>既存データを置き換えて復元</span>
              ) : (
                <span>{preview.boards.length} 件のボードを追加取り込み</span>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
