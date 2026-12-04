import React, {useState} from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {BoardRecord} from '../types/board';

interface BoardLibraryDrawerProps {
  isOpen: boolean;
  boards: BoardRecord[];
  activeBoardId: string;
  isExportingBackup: boolean;
  exportingBoardId: string | null;
  onClose: () => void;
  onSelectBoard: (boardId: string) => void;
  onCreateBoard: () => void;
  onRenameBoard: (boardId: string, title: string) => void;
  onDuplicateBoard: (boardId: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onExportAllBackup: () => void;
  onExportBoardBackup: (boardId: string) => void;
  onOpenDataTransfer: () => void;
}

function formatUpdatedAt(ts: number): string {
  const d = new Date(ts);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}

export const BoardLibraryDrawer: React.FC<BoardLibraryDrawerProps> = ({
  isOpen,
  boards,
  activeBoardId,
  isExportingBackup,
  exportingBoardId,
  onClose,
  onSelectBoard,
  onCreateBoard,
  onRenameBoard,
  onDuplicateBoard,
  onDeleteBoard,
  onExportAllBackup,
  onExportBoardBackup,
  onOpenDataTransfer,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!isOpen) return null;

  const commitRename = () => {
    if (!editingId) return;
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onRenameBoard(editingId, trimmed.slice(0, 40));
    }
    setEditingId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-zinc-950/30 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />

      {/* Drawer Panel */}
      <aside className="relative z-10 w-[min(360px,90vw)] h-full bg-white border-r border-zinc-200 shadow-2xl flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              ボード一覧
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              {boards.length} 件 · 端末内にオフライン自動保存
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ボード一覧を閉じる"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-zinc-100 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              onCreateBoard();
              onClose();
            }}
            className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-zinc-900 text-white text-sm font-medium hover:bg-zinc-800 active:scale-[0.99] transition"
          >
            <Plus className="w-4 h-4" />
            <span>新しい無限ボードを作成</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isExportingBackup || exportingBoardId !== null}
              onClick={onExportAllBackup}
              className="min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-800 hover:bg-zinc-50 active:scale-[0.99] transition disabled:opacity-50 whitespace-nowrap"
            >
              {isExportingBackup ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Download className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
              )}
              <span>{isExportingBackup ? '書き出し中...' : '全データ書き出し'}</span>
            </button>

            <button
              type="button"
              disabled={isExportingBackup || exportingBoardId !== null}
              onClick={() => {
                onClose();
                onOpenDataTransfer();
              }}
              className="min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-800 hover:bg-zinc-50 active:scale-[0.99] transition disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
              <span>データ読み込み</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {boards.map((board) => {
            const isActive = board.id === activeBoardId;
            const isEditing = editingId === board.id;
            const isConfirmingDelete = confirmDeleteId === board.id;

            return (
              <div
                key={board.id}
                onClick={() => {
                  if (!isEditing && !isConfirmingDelete) {
                    onSelectBoard(board.id);
                    onClose();
                  }
                }}
                className={`group rounded-2xl border overflow-hidden transition-colors cursor-pointer ${
                  isActive
                    ? 'border-zinc-900 bg-zinc-50/60 ring-1 ring-zinc-900'
                    : 'border-zinc-200 hover:border-zinc-300 bg-white'
                }`}
              >
                {/* Preview Thumbnail */}
                <div
                  className="h-28 w-full border-b border-zinc-100 relative overflow-hidden flex items-center justify-center"
                  style={{backgroundColor: board.backgroundColor || '#FFFFFF'}}
                >
                  {board.thumbnailDataUrl ? (
                    <img
                      src={board.thumbnailDataUrl}
                      alt={board.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs text-zinc-400 font-medium">
                      白紙のボード
                    </span>
                  )}
                </div>

                {/* Metadata & Actions */}
                <div className="p-3">
                  {isEditing ? (
                    <div
                      className="flex items-center gap-1.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRename();
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        onBlur={commitRename}
                        autoFocus
                        maxLength={40}
                        className="flex-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs text-zinc-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={commitRename}
                        className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg bg-blue-600 text-white hover:bg-blue-700"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-900 truncate">
                          {board.title}
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5 flex items-center gap-1.5">
                          <span className="font-mono tabular-nums">
                            {formatUpdatedAt(board.updatedAt)}
                          </span>
                          {isActive && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-zinc-900 font-medium">
                                表示中
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={
                            isExportingBackup || exportingBoardId !== null
                          }
                          onClick={() => onExportBoardBackup(board.id)}
                          title="このボードを書き出し（.shiroboard）"
                          aria-label="このボードをデータ書き出し"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40"
                        >
                          {exportingBoardId === board.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(board.id);
                            setDraftTitle(board.title);
                          }}
                          title="名称変更"
                          aria-label="ボード名を変更"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateBoard(board.id)}
                          title="複製"
                          aria-label="ボードを複製"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(board.id)}
                          title="削除"
                          aria-label="ボードを削除"
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {isConfirmingDelete && (
                    <div
                      className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[11px] font-medium text-red-700">
                        このボードを削除しますか？
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1 text-[11px] font-medium text-zinc-700 rounded-md hover:bg-white"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteBoard(board.id);
                            setConfirmDeleteId(null);
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 rounded-md hover:bg-red-700"
                        >
                          削除
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
