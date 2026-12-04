import React, {useEffect, useState} from 'react';
import {RotateCcw, X} from 'lucide-react';
import {
  KeyBinding,
  SHORTCUT_CATEGORIES,
  SHORTCUT_DEFINITIONS,
  ShortcutActionId,
  ShortcutMap,
  captureKeyBinding,
  findConflictingAction,
  formatKeyBinding,
} from '../shortcuts/shortcutRegistry';

interface ShortcutSettingsModalProps {
  isOpen: boolean;
  shortcuts: ShortcutMap;
  isMac: boolean;
  onUpdateShortcut: (actionId: ShortcutActionId, binding: KeyBinding) => void;
  onResetDefaults: () => void;
  onClose: () => void;
}

export const ShortcutSettingsModal: React.FC<ShortcutSettingsModalProps> = ({
  isOpen,
  shortcuts,
  isMac,
  onUpdateShortcut,
  onResetDefaults,
  onClose,
}) => {
  const [recordingId, setRecordingId] = useState<ShortcutActionId | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setRecordingId(null);
      setNotice(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (recordingId) {
        e.preventDefault();
        e.stopPropagation();

        if (e.code === 'Escape') {
          setRecordingId(null);
          return;
        }

        const result = captureKeyBinding(e);
        if (result.status === 'ignore') return;
        if (result.status === 'ime_symbol_pending') {
          setNotice(
            '記号キーを正確に登録するため、日本語入力（IME）をオフにしてもう一度押してください'
          );
          return;
        }

        const captured = result.binding;
        const conflictId = findConflictingAction(
          shortcuts,
          captured,
          recordingId
        );
        onUpdateShortcut(recordingId, captured);

        if (conflictId) {
          const conflictMeta = SHORTCUT_DEFINITIONS.find(
            (d) => d.id === conflictId
          );
          setNotice(
            `「${conflictMeta?.label ?? ''}」と割り当てキー（${formatKeyBinding(captured, isMac)}）を入れ替えました`
          );
        } else {
          const meta = SHORTCUT_DEFINITIONS.find((d) => d.id === recordingId);
          setNotice(
            `「${meta?.label ?? ''}」を ${formatKeyBinding(captured, isMac)} に変更しました`
          );
        }

        setRecordingId(null);
        return;
      }

      if (e.isComposing || e.keyCode === 229) return;

      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isMac, onClose, onUpdateShortcut, recordingId, shortcuts]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        if (!recordingId) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86dvh] rounded-2xl bg-white border border-zinc-200 shadow-2xl flex flex-col overflow-hidden text-zinc-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 shrink-0">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              キーボードショートカット
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              キーをクリックして好きなキーに変更できます · 端末内に自動保存
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ショートカット一覧を閉じる"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status / Conflict Notice */}
        {notice && (
          <div className="px-5 py-2.5 bg-zinc-50 border-b border-zinc-100 text-xs text-zinc-700 font-medium">
            {notice}
          </div>
        )}

        {/* Scrollable Category List */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {SHORTCUT_CATEGORIES.map((category) => {
            const items = SHORTCUT_DEFINITIONS.filter(
              (d) => d.category === category
            );
            return (
              <section key={category}>
                <h3 className="text-xs font-semibold text-zinc-500 pb-2 border-b border-zinc-100">
                  {category}
                </h3>
                <div className="divide-y divide-zinc-100">
                  {items.map((item) => {
                    const isRecording = recordingId === item.id;
                    const binding = shortcuts[item.id];
                    const formatted = formatKeyBinding(binding, isMac);

                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-4 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-medium text-zinc-900">
                            {item.label}
                          </div>
                          {item.description && (
                            <div className="text-[11px] text-zinc-500 mt-0.5">
                              {item.description}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setRecordingId(isRecording ? null : item.id)
                          }
                          className={`min-h-[34px] min-w-[88px] px-3 rounded-lg border text-xs font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isRecording
                              ? 'bg-blue-600 text-white border-blue-600 ring-2 ring-blue-200'
                              : 'bg-zinc-50 text-zinc-800 border-zinc-200 hover:border-zinc-400 hover:bg-white'
                          }`}
                        >
                          {isRecording ? 'キーを入力...' : formatted}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {/* Fixed Gesture / Mouse Reference */}
          <section className="pt-2 border-t border-zinc-100 text-[11px] text-zinc-500 leading-relaxed space-y-1">
            <div>
              固定操作: <span className="font-mono text-zinc-700">Space</span>{' '}
              長押し＋ドラッグで一時移動 ·{' '}
              <span className="font-mono text-zinc-700">ホイール</span>{' '}
              で拡大縮小 ·{' '}
              <span className="font-mono text-zinc-700">Shift + ホイール</span>{' '}
              で回転
            </div>
            <div>
              日本語入力（IME）がオンの状態でもショートカットが反応します。キー変更中に{' '}
              <span className="font-mono text-zinc-700">Esc</span>{' '}
              でキャンセルできます。
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-zinc-100 bg-zinc-50/70 shrink-0">
          <button
            type="button"
            onClick={() => {
              onResetDefaults();
              setRecordingId(null);
              setNotice('すべてのショートカットを初期設定に戻しました');
            }}
            className="min-h-[38px] px-3 flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>初期設定に戻す</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            完了
          </button>
        </div>
      </div>
    </div>
  );
};
