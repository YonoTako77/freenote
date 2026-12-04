import React, {useMemo, useState} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Copy,
  FilePlus2,
  Grid2x2,
  List,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  BOOKMARK_COLORS,
  BindingDirection,
  BookmarkColor,
  PageRecord,
  getBookmarkColorMeta,
} from '../types/board';

interface TocDrawerProps {
  isOpen: boolean;
  notebookTitle: string;
  bindingDirection: BindingDirection;
  pages: PageRecord[];
  focusedPageId: string;
  visiblePageIds: ReadonlySet<string>;
  onClose: () => void;
  onJumpToPage: (pageId: string) => void;
  onInsertPageAt: (index: number) => void;
  onAppendPage: () => void;
  onDuplicatePage: (pageId: string) => void;
  onReorderPage: (fromIndex: number, toIndex: number) => void;
  onDeletePage: (pageId: string) => void;
}

export const TocDrawer: React.FC<TocDrawerProps> = ({
  isOpen,
  notebookTitle,
  bindingDirection,
  pages,
  focusedPageId,
  visiblePageIds,
  onClose,
  onJumpToPage,
  onInsertPageAt,
  onAppendPage,
  onDuplicatePage,
  onReorderPage,
  onDeletePage,
}) => {
  const [activeTab, setActiveTab] = useState<'toc' | 'all'>('toc');
  const [filterColor, setFilterColor] = useState<BookmarkColor | 'all'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const tocEntries = useMemo(() => {
    return pages
      .map((page, index) => ({page, index}))
      .filter(({page}) => {
        const hasMeta =
          page.title.trim().length > 0 || page.bookmarkColor !== null;
        if (!hasMeta) return false;
        if (filterColor !== 'all' && page.bookmarkColor !== filterColor) {
          return false;
        }
        return true;
      });
  }, [pages, filterColor]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="absolute inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <aside className="relative z-10 w-[min(92vw,420px)] h-full bg-white border-l border-zinc-200 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 pt-4 pb-3 border-b border-zinc-200/80">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-zinc-900 truncate">
                {notebookTitle}
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5 font-mono tabular-nums">
                {pages.length} ページ ·{' '}
                {bindingDirection === 'rtl' ? '右綴じ' : '左綴じ'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="w-11 h-11 -mr-2 -mt-1 flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 2-tab segmented switcher */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-xl mt-3">
            <button
              type="button"
              onClick={() => setActiveTab('toc')}
              className={`h-10 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'toc'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>目次</span>
              <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                {
                  pages.filter(
                    (p) => p.title.trim().length > 0 || p.bookmarkColor !== null
                  ).length
                }
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`h-10 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'all'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              <span>全ページ</span>
              <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                {pages.length}
              </span>
            </button>
          </div>
        </div>

        {/* Tab 1: Table of Contents */}
        {activeTab === 'toc' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Bookmark color filter bar */}
            <div className="px-5 py-2.5 border-b border-zinc-100 flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => setFilterColor('all')}
                className={`h-8 px-2.5 rounded-lg text-xs font-medium shrink-0 transition-colors ${
                  filterColor === 'all'
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                すべて
              </button>
              {BOOKMARK_COLORS.map((bm) => {
                const active = filterColor === bm.id;
                return (
                  <button
                    key={bm.id}
                    type="button"
                    onClick={() =>
                      setFilterColor((cur) => (cur === bm.id ? 'all' : bm.id))
                    }
                    title={bm.name}
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-all ${
                      active
                        ? 'bg-zinc-100 ring-2 ring-zinc-900'
                        : 'hover:bg-zinc-100'
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-sm"
                      style={{backgroundColor: bm.hex}}
                    />
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-1.5">
              {tocEntries.length === 0 ? (
                <div className="py-12 px-4 text-center">
                  <Bookmark className="w-7 h-7 text-zinc-300 mx-auto mb-3" />
                  <p className="text-sm font-medium text-zinc-700">
                    {filterColor === 'all'
                      ? '目次に登録されたページはありません'
                      : 'この付箋カラーのページはありません'}
                  </p>
                  <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                    上部のページ番号（P.1 / {pages.length}
                    ）をタップすると、ページタイトルや付箋カラーを登録できます。
                  </p>
                </div>
              ) : (
                tocEntries.map(({page, index}) => {
                  const bm = getBookmarkColorMeta(page.bookmarkColor);
                  const isCurrent = page.id === focusedPageId;
                  const isVisible = visiblePageIds.has(page.id);
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => {
                        onJumpToPage(page.id);
                        onClose();
                      }}
                      className={`w-full text-left flex items-center gap-3 px-3 py-2.5 rounded-xl border transition-colors ${
                        isCurrent
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : isVisible
                            ? 'bg-zinc-50 text-zinc-900 border-zinc-200 hover:bg-zinc-100'
                            : 'bg-white text-zinc-900 border-zinc-200/70 hover:bg-zinc-50'
                      }`}
                    >
                      <span
                        className="w-1.5 self-stretch rounded-full shrink-0"
                        style={{
                          backgroundColor: bm
                            ? bm.hex
                            : isCurrent
                              ? '#52525B'
                              : '#E4E4E7',
                        }}
                      />
                      <span
                        className={`font-mono tabular-nums text-xs font-semibold w-10 shrink-0 ${
                          isCurrent ? 'text-zinc-300' : 'text-zinc-500'
                        }`}
                      >
                        P.{index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium truncate">
                          {page.title.trim() || (
                            <span
                              className={
                                isCurrent ? 'text-zinc-400' : 'text-zinc-400'
                              }
                            >
                              {bm ? `${bm.name}付箋` : '無題ページ'}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Tab 2: All Pages Grid */}
        {activeTab === 'all' && (
          <div className="flex-1 overflow-y-auto p-4">
            <div className="grid grid-cols-2 gap-3">
              {pages.map((page, index) => {
                const bm = getBookmarkColorMeta(page.bookmarkColor);
                const isFocused = page.id === focusedPageId;
                const isVisible = visiblePageIds.has(page.id);
                const confirmingDelete = confirmDeleteId === page.id;

                return (
                  <div
                    key={page.id}
                    className={`group rounded-2xl border p-2 flex flex-col transition-colors ${
                      isFocused
                        ? 'border-zinc-900 bg-zinc-50'
                        : isVisible
                          ? 'border-zinc-400 bg-white'
                          : 'border-zinc-200 bg-white hover:border-zinc-300'
                    }`}
                  >
                    {/* Thumbnail button */}
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToPage(page.id);
                        onClose();
                      }}
                      className="relative aspect-[3/4] w-full rounded-xl overflow-hidden border border-zinc-200/80 mb-2 focus:outline-none"
                      style={{backgroundColor: page.backgroundColor}}
                    >
                      {page.thumbnailDataUrl ? (
                        <img
                          src={page.thumbnailDataUrl}
                          alt={`P.${index + 1}`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[11px] font-mono text-zinc-300">
                          P.{index + 1}
                        </div>
                      )}
                      {bm && (
                        <span
                          className="absolute right-0 top-3 w-2 h-8 rounded-l-sm"
                          style={{backgroundColor: bm.hex}}
                        />
                      )}
                    </button>

                    {/* Meta row */}
                    <div className="flex items-baseline justify-between gap-1 px-0.5 mb-1.5">
                      <span className="font-mono tabular-nums text-xs font-semibold text-zinc-900 shrink-0">
                        P.{index + 1}
                      </span>
                      <span className="text-[11px] text-zinc-500 truncate">
                        {page.title || '—'}
                      </span>
                    </div>

                    {/* Actions row */}
                    {confirmingDelete ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onDeletePage(page.id);
                            setConfirmDeleteId(null);
                          }}
                          className="flex-1 h-8 rounded-lg bg-rose-600 text-white text-[11px] font-semibold hover:bg-rose-700"
                        >
                          削除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="flex-1 h-8 rounded-lg bg-zinc-100 text-zinc-700 text-[11px] font-medium hover:bg-zinc-200"
                        >
                          戻る
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-0.5">
                        <button
                          type="button"
                          onClick={() => onInsertPageAt(index + 1)}
                          title="この後ろに新規ページ挿入"
                          className="h-8 flex-1 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                        >
                          <FilePlus2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicatePage(page.id)}
                          title="ページを複製"
                          className="h-8 flex-1 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => onReorderPage(index, index - 1)}
                          title="1つ前へ移動"
                          className="h-8 flex-1 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 disabled:opacity-25"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={index === pages.length - 1}
                          onClick={() => onReorderPage(index, index + 1)}
                          title="1つ後ろへ移動"
                          className="h-8 flex-1 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 disabled:opacity-25"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={pages.length <= 1}
                          onClick={() => setConfirmDeleteId(page.id)}
                          title="ページを削除"
                          className="h-8 flex-1 flex items-center justify-center rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-25"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer action */}
        <div className="p-4 border-t border-zinc-200/80 bg-zinc-50/70">
          <button
            type="button"
            onClick={onAppendPage}
            className="w-full h-11 rounded-xl bg-zinc-900 text-white text-sm font-medium flex items-center justify-center gap-2 hover:bg-zinc-800 active:scale-[0.99] transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>末尾に新規ページを追加</span>
          </button>
        </div>
      </aside>
    </div>
  );
};
