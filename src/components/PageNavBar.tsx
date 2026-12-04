import React, {useEffect, useRef, useState} from 'react';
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
  DockPosition,
  PageRecord,
  PageSlot,
  getBookmarkColorMeta,
} from '../types/board';

interface PageNavBarProps {
  dockPosition: DockPosition;
  notebookTitle: string;
  bindingDirection: BindingDirection;
  totalPages: number;
  visibleSlots: PageSlot[];
  focusedPage: PageRecord;
  isLandscape: boolean;
  isSpreadMode: boolean;
  canGoPrev: boolean;
  willAppendOnNext: boolean;
  isDrawing: boolean;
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
}

export const PageNavBar: React.FC<PageNavBarProps> = ({
  dockPosition,
  notebookTitle,
  bindingDirection,
  totalPages,
  visibleSlots,
  focusedPage,
  isLandscape,
  isSpreadMode,
  canGoPrev,
  willAppendOnNext,
  isDrawing,
  onPrevPage,
  onNextPage,
  onFitView,
  onToggleSpreadMode,
  onOpenToc,
  onOpenBookshelf,
  onFocusPage,
  onUpdatePageMeta,
}) => {
  const [metaOpen, setMetaOpen] = useState(false);
  const [editingPageId, setEditingPageId] = useState<string>(focusedPage.id);
  const [titleDraft, setTitleDraft] = useState(focusedPage.title);
  const containerRef = useRef<HTMLDivElement>(null);

  const editingSlot =
    visibleSlots.find((s) => s.page.id === editingPageId) ??
    visibleSlots.find((s) => s.page.id === focusedPage.id) ??
    visibleSlots[0];
  const editingPage = editingSlot?.page ?? focusedPage;

  useEffect(() => {
    if (!metaOpen) {
      setEditingPageId(focusedPage.id);
      setTitleDraft(focusedPage.title);
    }
  }, [focusedPage.id, focusedPage.title, metaOpen]);

  useEffect(() => {
    if (metaOpen) {
      setTitleDraft(editingPage.title);
    }
  }, [editingPage.id, editingPage.title, metaOpen]);

  useEffect(() => {
    if (!metaOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setMetaOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [metaOpen]);

  // Keep nav bar safely opposite the dock when dock is at top
  const placeAtBottom = dockPosition === 'top';
  const positionClass = placeAtBottom
    ? 'bottom-3 left-1/2 -translate-x-1/2'
    : 'top-3 left-1/2 -translate-x-1/2';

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

  const focusedBookmark = getBookmarkColorMeta(focusedPage.bookmarkColor);

  const commitTitle = () => {
    const trimmed = titleDraft.trim().slice(0, 80);
    if (trimmed !== editingPage.title) {
      onUpdatePageMeta(editingPage.id, {title: trimmed});
    }
  };

  return (
    <div
      ref={containerRef}
      className={`fixed z-30 ${positionClass} transition-opacity duration-200 ${
        isDrawing ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex items-center gap-0.5 bg-white/95 backdrop-blur-md border border-zinc-200/80 shadow-sm rounded-2xl px-1.5 py-1 text-zinc-900">
        {/* Bookshelf trigger */}
        <button
          type="button"
          onClick={onOpenBookshelf}
          title={`本棚・ノート一覧（${notebookTitle}）`}
          className="h-11 min-w-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/70 transition-colors"
        >
          <Library className="w-4 h-4 shrink-0" />
          <span className="hidden sm:inline text-xs font-medium max-w-[112px] truncate">
            {notebookTitle}
          </span>
        </button>

        {/* TOC trigger */}
        <button
          type="button"
          onClick={onOpenToc}
          title="目次・全ページ (T)"
          className="h-11 w-11 flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/70 transition-colors"
        >
          <List className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-zinc-200 mx-0.5" />

        {/* Left flip button */}
        <button
          type="button"
          onClick={handleLeftClick}
          disabled={leftDisabled}
          title={
            leftIsNext
              ? leftAppends
                ? '新しいページを追加して次へ'
                : '次のページへ'
              : '前のページへ'
          }
          className="h-11 w-11 flex items-center justify-center rounded-xl text-zinc-800 hover:bg-zinc-100 active:bg-zinc-200/70 disabled:opacity-30 disabled:pointer-events-none transition-colors relative"
        >
          <ChevronLeft className="w-4 h-4" />
          {leftAppends && (
            <Plus className="w-2.5 h-2.5 absolute top-2 left-2 text-zinc-500" />
          )}
        </button>

        {/* Tappable page indicator -> opens Quick Page Meta Popover */}
        <button
          type="button"
          onClick={() => {
            setEditingPageId(focusedPage.id);
            setTitleDraft(focusedPage.title);
            setMetaOpen((prev) => !prev);
          }}
          title="ページタイトル・付箋を編集"
          className={`h-11 px-2.5 flex items-center gap-2 rounded-xl transition-colors ${
            metaOpen
              ? 'bg-zinc-900 text-white'
              : 'hover:bg-zinc-100 active:bg-zinc-200/70 text-zinc-900'
          }`}
        >
          {focusedBookmark && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{backgroundColor: focusedBookmark.hex}}
            />
          )}
          <span className="font-mono tabular-nums text-xs font-semibold tracking-tight whitespace-nowrap">
            {pageRangeText}
            <span
              className={
                metaOpen ? 'text-zinc-400 font-normal' : 'text-zinc-400 font-normal'
              }
            >
              {' '}
              / {totalPages}
            </span>
          </span>
          {focusedPage.title && (
            <span
              className={`hidden md:inline text-xs max-w-[120px] truncate ${
                metaOpen ? 'text-zinc-300' : 'text-zinc-500'
              }`}
            >
              · {focusedPage.title}
            </span>
          )}
        </button>

        {/* Right flip button */}
        <button
          type="button"
          onClick={handleRightClick}
          disabled={rightDisabled}
          title={
            leftIsNext
              ? '前のページへ'
              : rightAppends
                ? '新しいページを追加して次へ'
                : '次のページへ'
          }
          className="h-11 w-11 flex items-center justify-center rounded-xl text-zinc-800 hover:bg-zinc-100 active:bg-zinc-200/70 disabled:opacity-30 disabled:pointer-events-none transition-colors relative"
        >
          <ChevronRight className="w-4 h-4" />
          {rightAppends && (
            <Plus className="w-2.5 h-2.5 absolute top-2 right-2 text-zinc-500" />
          )}
        </button>

        <div className="w-px h-5 bg-zinc-200 mx-0.5" />

        {/* Landscape Spread / Single Page Toggle */}
        {isLandscape && (
          <button
            type="button"
            onClick={onToggleSpreadMode}
            title={
              isSpreadMode
                ? '単ページ表示に一時固定'
                : '見開き2ページ表示に戻す'
            }
            className="h-11 w-11 flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/70 transition-colors"
          >
            {isSpreadMode ? (
              <BookOpen className="w-4 h-4" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
          </button>
        )}

        {/* 1-tap Fit Page / Spread button (Shortcut 0) */}
        <button
          type="button"
          onClick={onFitView}
          title="ページ全体にフィット (0)"
          className="h-11 w-11 flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/70 transition-colors"
        >
          <Maximize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Page Title & Bookmark Editor Popover */}
      {metaOpen && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 w-[min(92vw,320px)] bg-white/98 backdrop-blur-md border border-zinc-200 shadow-xl rounded-2xl p-4 ${
            placeAtBottom ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
              <Bookmark className="w-3.5 h-3.5 text-zinc-500" />
              <span>ページ見出し・付箋</span>
            </div>
            <button
              type="button"
              onClick={() => setMetaOpen(false)}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {visibleSlots.length === 2 && (
            <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-xl mb-3">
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
                    className={`h-9 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                  >
                    {slotBm && (
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{backgroundColor: slotBm.hex}}
                      />
                    )}
                    <span className="font-mono tabular-nums">
                      {slot.side === 'left' ? '左' : '右'} P.
                      {slot.pageIndex + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                ページタイトル（目次に表示）
              </label>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitTitle();
                    setMetaOpen(false);
                  } else if (e.key === 'Escape') {
                    setMetaOpen(false);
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
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePageMeta(editingPage.id, {bookmarkColor: null})
                  }
                  title="付箋なし"
                  className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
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
                      className={`w-9 h-9 rounded-lg flex items-center justify-center transition-transform ${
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
        </div>
      )}
    </div>
  );
};
