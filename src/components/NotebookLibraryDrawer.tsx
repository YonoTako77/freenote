import React, {useMemo, useState} from 'react';
import {
  ArrowUpDown,
  BookOpen,
  Check,
  Copy,
  DatabaseBackup,
  Download,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  BindingDirection,
  NOTEBOOK_COVER_COLORS,
  NotebookRecord,
  PAPER_PRESETS,
  PaperStyle,
} from '../types/board';

interface NotebookLibraryDrawerProps {
  isOpen: boolean;
  notebooks: NotebookRecord[];
  activeNotebookId: string;
  onClose: () => void;
  onSelectNotebook: (notebookId: string) => void;
  onCreateNotebook: (options: {
    title: string;
    coverColor: string;
    bindingDirection: BindingDirection;
    defaultPaper: PaperStyle;
  }) => void;
  onUpdateNotebook: (
    notebookId: string,
    patch: Partial<
      Pick<
        NotebookRecord,
        'title' | 'coverColor' | 'bindingDirection' | 'defaultPaper'
      >
    >
  ) => void;
  onDuplicateNotebook: (notebookId: string) => void;
  onDeleteNotebook: (notebookId: string) => void;
  onExportNotebookBackup: (notebookId: string) => void;
  onOpenDataTransfer: () => void;
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}

export const NotebookLibraryDrawer: React.FC<NotebookLibraryDrawerProps> = ({
  isOpen,
  notebooks,
  activeNotebookId,
  onClose,
  onSelectNotebook,
  onCreateNotebook,
  onUpdateNotebook,
  onDuplicateNotebook,
  onDeleteNotebook,
  onExportNotebookBackup,
  onOpenDataTransfer,
}) => {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'title'>('updated');
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCover, setNewCover] = useState(NOTEBOOK_COVER_COLORS[0].hex);
  const [newBinding, setNewBinding] = useState<BindingDirection>('ltr');
  const [newPaperId, setNewPaperId] = useState(PAPER_PRESETS[1].id);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCover, setEditCover] = useState(NOTEBOOK_COVER_COLORS[0].hex);
  const [editBinding, setEditBinding] = useState<BindingDirection>('ltr');
  const [editPaper, setEditPaper] = useState<PaperStyle>(
    PAPER_PRESETS[1].paper
  );

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredNotebooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? notebooks.filter((nb) => nb.title.toLowerCase().includes(q))
      : [...notebooks];
    if (sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    } else {
      list.sort((a, b) => b.updatedAt - a.updatedAt);
    }
    return list;
  }, [notebooks, query, sortBy]);

  if (!isOpen) return null;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const preset =
      PAPER_PRESETS.find((p) => p.id === newPaperId) ?? PAPER_PRESETS[1];
    onCreateNotebook({
      title: newTitle.trim() || `ノート ${notebooks.length + 1}`,
      coverColor: newCover,
      bindingDirection: newBinding,
      defaultPaper: {
        backgroundColor: preset.paper.backgroundColor,
        grid: {...preset.paper.grid},
      },
    });
    setNewTitle('');
    setCreating(false);
    onClose();
  };

  const startEditing = (nb: NotebookRecord) => {
    setEditingId(nb.id);
    setEditTitle(nb.title);
    setEditCover(nb.coverColor);
    setEditBinding(nb.bindingDirection);
    setEditPaper({
      backgroundColor: nb.defaultPaper.backgroundColor,
      grid: {...nb.defaultPaper.grid},
    });
  };

  const commitEditing = (nbId: string) => {
    onUpdateNotebook(nbId, {
      title: editTitle.trim() || '無題ノート',
      coverColor: editCover,
      bindingDirection: editBinding,
      defaultPaper: editPaper,
    });
    setEditingId(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-start">
      <div
        className="absolute inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <aside className="relative z-10 w-[min(92vw,440px)] h-full bg-white border-r border-zinc-200 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 pt-4 pb-3 border-b border-zinc-200/80">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                本棚・ノート一覧
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5 font-mono tabular-nums">
                ShiroNote · {notebooks.length} 冊
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCreating((v) => !v)}
                className="h-10 px-3 rounded-xl bg-zinc-900 text-white text-xs font-medium flex items-center gap-1.5 hover:bg-zinc-800 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新規ノート</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="w-10 h-10 flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Search + Sort */}
          <div className="flex items-center gap-2 mt-3">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ノート名で検索…"
                className="w-full h-10 pl-8 pr-3 text-xs bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900 focus:bg-white"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                setSortBy((s) => (s === 'updated' ? 'title' : 'updated'))
              }
              className="h-10 px-3 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50 flex items-center gap-1.5 shrink-0"
            >
              <ArrowUpDown className="w-3.5 h-3.5 text-zinc-500" />
              <span>{sortBy === 'updated' ? '更新順' : '名前順'}</span>
            </button>
          </div>
        </div>

        {/* Expandable New Notebook Creator */}
        {creating && (
          <form
            onSubmit={handleCreateSubmit}
            className="px-5 py-4 border-b border-zinc-200 bg-zinc-50/90 space-y-3"
          >
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                ノート名
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={`ノート ${notebooks.length + 1}`}
                maxLength={80}
                autoFocus
                className="w-full h-10 px-3 text-sm bg-white border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                  綴じ方向
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-200/70 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setNewBinding('ltr')}
                    className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                      newBinding === 'ltr'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600'
                    }`}
                  >
                    左綴じ
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewBinding('rtl')}
                    className={`h-8 rounded-lg text-xs font-medium transition-colors ${
                      newBinding === 'rtl'
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600'
                    }`}
                  >
                    右綴じ
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                  表紙カラー
                </span>
                <div className="flex items-center gap-1 flex-wrap">
                  {NOTEBOOK_COVER_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setNewCover(c.hex)}
                      title={c.name}
                      className={`w-6 h-6 rounded-md border border-zinc-300/70 transition-transform ${
                        newCover === c.hex
                          ? 'ring-2 ring-zinc-900 ring-offset-1 scale-110'
                          : ''
                      }`}
                      style={{backgroundColor: c.hex}}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                デフォルト用紙（新規ページ追加時に継承）
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {PAPER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setNewPaperId(preset.id)}
                    className={`h-9 px-2 rounded-lg text-xs font-medium border transition-colors ${
                      newPaperId === preset.id
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                className="flex-1 h-10 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800"
              >
                ノートを作成
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="h-10 px-4 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-600 hover:bg-zinc-50"
              >
                キャンセル
              </button>
            </div>
          </form>
        )}

        {/* Notebook list */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {filteredNotebooks.map((nb) => {
            const isActive = nb.id === activeNotebookId;
            const isEditing = editingId === nb.id;
            const isConfirmDelete = confirmDeleteId === nb.id;

            return (
              <div
                key={nb.id}
                className={`rounded-2xl border transition-colors ${
                  isActive
                    ? 'border-zinc-900 bg-zinc-50/70'
                    : 'border-zinc-200 bg-white hover:border-zinc-300'
                }`}
              >
                {isEditing ? (
                  <div className="p-3.5 space-y-3">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      maxLength={80}
                      className="w-full h-10 px-3 text-sm bg-white border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {NOTEBOOK_COVER_COLORS.map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => setEditCover(c.hex)}
                            title={c.name}
                            className={`w-6 h-6 rounded-md border border-zinc-300/70 ${
                              editCover === c.hex
                                ? 'ring-2 ring-zinc-900 ring-offset-1'
                                : ''
                            }`}
                            style={{backgroundColor: c.hex}}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-1 bg-zinc-100 p-0.5 rounded-lg">
                        <button
                          type="button"
                          onClick={() => setEditBinding('ltr')}
                          className={`h-7 px-2 rounded-md text-[11px] font-medium ${
                            editBinding === 'ltr'
                              ? 'bg-white text-zinc-900 shadow-xs'
                              : 'text-zinc-500'
                          }`}
                        >
                          左綴じ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditBinding('rtl')}
                          className={`h-7 px-2 rounded-md text-[11px] font-medium ${
                            editBinding === 'rtl'
                              ? 'bg-white text-zinc-900 shadow-xs'
                              : 'text-zinc-500'
                          }`}
                        >
                          右綴じ
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {PAPER_PRESETS.map((preset) => {
                        const matched =
                          editPaper.backgroundColor ===
                            preset.paper.backgroundColor &&
                          editPaper.grid.visible ===
                            preset.paper.grid.visible &&
                          (!preset.paper.grid.visible ||
                            editPaper.grid.type === preset.paper.grid.type);
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setEditPaper({
                                backgroundColor: preset.paper.backgroundColor,
                                grid: {...preset.paper.grid},
                              })
                            }
                            className={`h-8 rounded-lg text-[11px] font-medium border ${
                              matched
                                ? 'border-zinc-900 bg-zinc-900 text-white'
                                : 'border-zinc-200 bg-white text-zinc-600'
                            }`}
                          >
                            {preset.name}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => commitEditing(nb.id)}
                        className="flex-1 h-9 rounded-xl bg-zinc-900 text-white text-xs font-semibold flex items-center justify-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>保存</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="h-9 px-3 rounded-xl border border-zinc-200 text-xs text-zinc-600"
                      >
                        キャンセル
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="p-3 flex items-center gap-3">
                    {/* Studio book cover thumbnail */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectNotebook(nb.id);
                        onClose();
                      }}
                      className="relative w-14 aspect-[3/4] rounded-lg overflow-hidden border border-zinc-200 shrink-0 shadow-xs flex"
                      style={{backgroundColor: nb.defaultPaper.backgroundColor}}
                    >
                      <span
                        className="w-2.5 h-full shrink-0"
                        style={{backgroundColor: nb.coverColor}}
                      />
                      <div className="flex-1 h-full relative overflow-hidden">
                        {nb.coverThumbnailDataUrl ? (
                          <img
                            src={nb.coverThumbnailDataUrl}
                            alt={nb.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <BookOpen className="w-4 h-4 text-zinc-300" />
                          </div>
                        )}
                      </div>
                    </button>

                    {/* Title & metadata */}
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectNotebook(nb.id);
                          onClose();
                        }}
                        className="w-full text-left"
                      >
                        <div className="text-sm font-semibold text-zinc-900 truncate">
                          {nb.title}
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5 font-mono tabular-nums">
                          {nb.pageIds.length}ページ ·{' '}
                          {nb.bindingDirection === 'rtl' ? '右綴じ' : '左綴じ'}{' '}
                          · {formatDateTime(nb.updatedAt)}
                        </div>
                      </button>

                      {/* Action bar */}
                      {isConfirmDelete ? (
                        <div className="flex items-center gap-1.5 mt-2">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteNotebook(nb.id);
                              setConfirmDeleteId(null);
                            }}
                            className="h-8 px-3 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700"
                          >
                            削除する
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-3 rounded-lg bg-zinc-100 text-zinc-700 text-xs font-medium"
                          >
                            キャンセル
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 mt-1.5">
                          <button
                            type="button"
                            onClick={() => startEditing(nb)}
                            title="名前・表紙・デフォルト用紙を編集"
                            className="h-8 px-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 flex items-center gap-1 text-[11px]"
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                            <span>設定</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateNotebook(nb.id)}
                            title="ノートを複製"
                            className="h-8 w-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onExportNotebookBackup(nb.id)}
                            title="このノートを .shironote で書き出し"
                            className="h-8 w-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {notebooks.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(nb.id)}
                              title="ノートを削除"
                              className="h-8 w-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 ml-auto"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {filteredNotebooks.length === 0 && (
            <div className="py-12 text-center text-xs text-zinc-400">
              一致するノートが見つかりませんでした
            </div>
          )}
        </div>

        {/* Footer: Full Backup / Data Transfer */}
        <div className="p-4 border-t border-zinc-200/80 bg-zinc-50/70">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenDataTransfer();
            }}
            className="w-full h-11 rounded-xl border border-zinc-200 bg-white text-zinc-800 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-zinc-50 transition-colors"
          >
            <DatabaseBackup className="w-4 h-4 text-zinc-600" />
            <span>全データのバックアップ・復元（.shironote）</span>
          </button>
        </div>
      </aside>
    </div>
  );
};
