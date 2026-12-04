import React, {useEffect, useState} from 'react';
import {
  BookOpen,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  FileText,
  Library,
  List,
  Maximize2,
  Plus,
  X,
} from 'lucide-react';
import {
  BOOKMARK_COLORS,
  BindingDirection,
  BookmarkColor,
  PageRecord,
  PageSlot,
  getBookmarkColorMeta,
} from '../types/board';

export interface PageControlPopoverProps {
  notebookTitle: string;
  bindingDirection: BindingDirection;
  totalPages: number;
  visibleSlots: PageSlot[];
  focusedPage: PageRecord;
  isLandscape: boolean;
  isSpreadMode: boolean;
  canGoPrev: boolean;
  willAppendOnNext: boolean;
  tocShortcutHint?: string;
  onPrevPage: () => void;
  onNextPage: () => void;
  onFitView: () => void;
  onToggleSpreadMode: () => void;
  onOpenToc: () => void;
  onOpenBookshelf: () => void;
  onFocusPage: (pageId: string) => void;
  onUpdatePageMeta: (
    pageId: string,
    patch: {title?: string; bookmarkColor?: BookmarkColor | null}
  ) => void;
  onClose: () => void;
}

export const PageControlPopover: React.FC<PageControlPopoverProps> = ({
  notebookTitle,
  bindingDirection,
  totalPages,
  visibleSlots,
  focusedPage,
  isLandscape,
  isSpreadMode,
  canGoPrev,
  willAppendOnNext,
  tocShortcutHint,
  onPrevPage,
  onNextPage,
  onFitView,
  onToggleSpreadMode,
  onOpenToc,
  onOpenBookshelf,
  onFocusPage,
  onUpdatePageMeta,
  onClose,
}) => {
  const [editingPageId, setEditingPageId] = useState<string>(focusedPage.id);
  const [titleDraft, setTitleDraft] = useState<string>(focusedPage.title);

  const editingSlot =
    visibleSlots.find((s) => s.page.id === editingPageId) ??
    visibleSlots.find((s) => s.page.id === focusedPage.id) ??
    visibleSlots[0];
  const editingPage = editingSlot?.page ?? focusedPage;

  useEffect(() => {
    setEditingPageId(focusedPage.id);
  }, [focusedPage.id]);

  useEffect(() => {
    setTitleDraft(editingPage.title);
  }, [editingPage.id, editingPage.title]);

  const commitTitle = () => {
    const trimmed = titleDraft.trim().slice(0, 80);
    if (trimmed !== editingPage.title) {
      onUpdatePageMeta(editingPage.id, {title: trimmed});
    }
  };

  // Visual left/right arrow semantics depend on bindingDirection (LTR vs RTL)
  const leftIsNext = bindingDirection === 'rtl';
  const handleLeftClick = leftIsNext ? onNextPage : onPrevPage;
  const handleRightClick = leftIsNext ? onPrevPage : onNextPage;
  const leftDisabled = leftIsNext ? false : !canGoPrev;
  const rightDisabled = leftIsNext ? !canGoPrev : false;
  const leftAppends = leftIsNext && willAppendOnNext;
  const rightAppends = !leftIsNext && willAppendOnNext;

  const sortedSlotNumbers = visibleSlots
    .map((s) => s.pageIndex + 1)
    .sort((a, b) => a - b);
  const pageRangeText =
    sortedSlotNumbers.length === 2
      ? `P.${sortedSlotNumbers[0]}–${sortedSlotNumbers[1]}`
      : `P.${sortedSlotNumbers[0] ?? 1}`;

  return (
    <div
      role="dialog"
      aria-label="ページ操作・見出し・付箋"
      className="w-[min(324px,calc(100vw-24px))] max-h-[calc(100dvh-112px)] overflow-y-auto rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 p-4 text-zinc-900 space-y-3.5"
    >
      {/* Header: Notebook Title & Close */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-zinc-100">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-zinc-900 truncate">
            {notebookTitle}
          </div>
          <div className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5 flex items-center gap-1.5">
            <span>
              {pageRangeText} / {totalPages}
            </span>
            <span>·</span>
            <span className="font-sans">
              {bindingDirection === 'rtl' ? '右綴じ' : '左綴じ'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            commitTitle();
            onClose();
          }}
          aria-label="ページパネルを閉じる"
          className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Page Flip Row (Always accessible on Mobile & Vertical Dock too) */}
      <div className="flex items-center gap-1.5 bg-zinc-100/90 p-1 rounded-xl">
        <button
          type="button"
          onClick={() => {
            commitTitle();
            handleLeftClick();
          }}
          disabled={leftDisabled}
          title={
            leftIsNext
              ? leftAppends
                ? '新しいページを追加して次へ'
                : '次のページへ'
              : '前のページへ'
          }
          aria-label={leftIsNext ? '次のページへ' : '前のページへ'}
          className="min-h-[44px] flex-1 px-2.5 flex items-center justify-center gap-1 rounded-lg bg-white text-zinc-800 text-xs font-medium shadow-xs hover:bg-zinc-50 active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none transition whitespace-nowrap"
        >
          <ChevronLeft className="w-4 h-4 shrink-0" />
          <span>
            {leftIsNext ? (leftAppends ? '新規ページ' : '次へ') : '前へ'}
          </span>
          {leftAppends && <Plus className="w-3 h-3 text-zinc-500 shrink-0" />}
        </button>

        <div className="px-2 text-center shrink-0">
          <div className="font-mono tabular-nums text-xs font-semibold text-zinc-900 whitespace-nowrap">
            {pageRangeText}
          </div>
          <div className="font-mono tabular-nums text-[10px] text-zinc-400 leading-tight whitespace-nowrap">
            / {totalPages}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            commitTitle();
            handleRightClick();
          }}
          disabled={rightDisabled}
          title={
            leftIsNext
              ? '前のページへ'
              : rightAppends
                ? '新しいページを追加して次へ'
                : '次のページへ'
          }
          aria-label={leftIsNext ? '前のページへ' : '次のページへ'}
          className="min-h-[44px] flex-1 px-2.5 flex items-center justify-center gap-1 rounded-lg bg-white text-zinc-800 text-xs font-medium shadow-xs hover:bg-zinc-50 active:scale-[0.98] disabled:opacity-35 disabled:pointer-events-none transition whitespace-nowrap"
        >
          {rightAppends && <Plus className="w-3 h-3 text-zinc-500 shrink-0" />}
          <span>
            {leftIsNext ? '前へ' : rightAppends ? '新規ページ' : '次へ'}
          </span>
          <ChevronRight className="w-4 h-4 shrink-0" />
        </button>
      </div>

      {/* Spread Left/Right Page Selector when 2 pages are visible */}
      {visibleSlots.length === 2 && (
        <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-xl">
          {visibleSlots.map((slot) => {
            const active = slot.page.id === editingPage.id;
            const slotBm = getBookmarkColorMeta(slot.page.bookmarkColor);
            return (
              <button
                key={slot.page.id}
                type="button"
                onClick={() => {
                  commitTitle();
                  setEditingPageId(slot.page.id);
                  onFocusPage(slot.page.id);
                }}
                aria-pressed={active}
                className={`min-h-[38px] rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                {slotBm && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{backgroundColor: slotBm.hex}}
                  />
                )}
                <span className="font-mono tabular-nums">
                  {slot.side === 'left' ? '左' : '右'} P.{slot.pageIndex + 1}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Page Title & 6-Color Bookmark Editor */}
      <div className="space-y-3">
        <div>
          <label
            htmlFor="page-meta-title-input"
            className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 mb-1.5"
          >
            <Bookmark className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span>ページ見出し（目次に表示）</span>
          </label>
          <input
            id="page-meta-title-input"
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitTitle();
                onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder={`P.${(editingSlot?.pageIndex ?? 0) + 1} のタイトルを入力…`}
            maxLength={80}
            className="w-full h-10 px-3 text-sm bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900 focus:bg-white transition-colors"
          />
        </div>

        <div>
          <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
            付箋カラー
          </span>
          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() =>
                onUpdatePageMeta(editingPage.id, {bookmarkColor: null})
              }
              title="付箋なし"
              aria-pressed={editingPage.bookmarkColor === null}
              className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                editingPage.bookmarkColor === null
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
              }`}
            >
              なし
            </button>
            {BOOKMARK_COLORS.map((bm) => {
              const selected = editingPage.bookmarkColor === bm.id;
              return (
                <button
                  key={bm.id}
                  type="button"
                  onClick={() =>
                    onUpdatePageMeta(editingPage.id, {bookmarkColor: bm.id})
                  }
                  title={bm.name}
                  aria-label={`付箋カラー：${bm.name}`}
                  aria-pressed={selected}
                  className={`w-9 h-9 rounded-lg flex items-center justify-center transition-transform shrink-0 ${
                    selected
                      ? 'ring-2 ring-zinc-900 ring-offset-2 scale-105'
                      : 'hover:scale-105'
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-md shadow-xs"
                    style={{backgroundColor: bm.hex}}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Quick Actions Grid (TOC, Bookshelf, Fit View, Spread Toggle) */}
      <div className="grid grid-cols-2 gap-1.5 pt-2.5 border-t border-zinc-100">
        <button
          type="button"
          onClick={() => {
            commitTitle();
            onClose();
            onOpenToc();
          }}
          title={
            tocShortcutHint
              ? `目次・全ページ (${tocShortcutHint})`
              : '目次・全ページ'
          }
          className="min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-zinc-100/90 text-zinc-800 hover:bg-zinc-200/80 text-xs font-medium transition-colors whitespace-nowrap"
        >
          <List className="w-4 h-4 text-zinc-600 shrink-0" />
          <span>目次・全ページ</span>
        </button>

        <button
          type="button"
          onClick={() => {
            commitTitle();
            onClose();
            onOpenBookshelf();
          }}
          title="本棚・ノート一覧を開く"
          className="min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl bg-zinc-100/90 text-zinc-800 hover:bg-zinc-200/80 text-xs font-medium transition-colors whitespace-nowrap"
        >
          <Library className="w-4 h-4 text-zinc-600 shrink-0" />
          <span>本棚・ノート</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onFitView();
          }}
          title="ページ全体にフィット (0)"
          className={`${
            isLandscape ? '' : 'col-span-2'
          } min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 text-xs font-medium transition-colors whitespace-nowrap`}
        >
          <Maximize2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          <span>全体フィット</span>
          <span className="font-mono text-[10px] text-zinc-400">0</span>
        </button>

        {isLandscape && (
          <button
            type="button"
            onClick={() => {
              onToggleSpreadMode();
            }}
            title={
              isSpreadMode
                ? '単ページ表示に一時固定'
                : '見開き2ページ表示に戻す'
            }
            className="min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-900 text-xs font-medium transition-colors whitespace-nowrap"
          >
            {isSpreadMode ? (
              <>
                <FileText className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>単ページ表示</span>
              </>
            ) : (
              <>
                <BookOpen className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>見開き表示</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
