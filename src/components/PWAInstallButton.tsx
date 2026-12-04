import React, {useState} from 'react';
import {Download, Share, WifiOff, X} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'menu';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'compact',
}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Suppress button when already running as an installed standalone PWA
  if (isInstalled) return null;

  if (isInstallable) {
    if (variant === 'menu') {
      return (
        <button
          type="button"
          onClick={() => void install()}
          className="w-full min-h-[40px] px-3 flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
        >
          <Download className="w-4 h-4 text-zinc-600 shrink-0" />
          <span>PWAアプリとしてインストール</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => void install()}
        className="min-h-[38px] px-3 flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-800 hover:bg-zinc-50 hover:border-zinc-300 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">アプリ導入</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === 'menu' ? (
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className="w-full min-h-[40px] px-3 flex items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
          >
            <Download className="w-4 h-4 text-zinc-600 shrink-0" />
            <span>ホーム画面に追加（iOS）</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowGuide(true)}
            className="min-h-[38px] px-3 flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-800 hover:bg-zinc-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ホームに追加</span>
          </button>
        )}

        {showGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/40 backdrop-blur-[2px] p-4"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-sm rounded-2xl bg-white border border-zinc-200 p-5 shadow-2xl">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
                <h3 className="text-sm font-semibold text-zinc-900">
                  iPhone / iPad にアプリとして追加
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="閉じる"
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-3.5 space-y-2.5 text-xs text-zinc-600 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-zinc-900">
                    1.
                  </span>
                  <span>
                    Safariの下部（または上部）にある{' '}
                    <strong className="inline-flex items-center gap-0.5 text-zinc-900 font-semibold">
                      <Share className="w-3.5 h-3.5 inline" />
                      共有ボタン
                    </strong>{' '}
                    をタップします。
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-zinc-900">
                    2.
                  </span>
                  <span>
                    メニューから{' '}
                    <strong className="text-zinc-900 font-semibold">
                      「ホーム画面に追加」
                    </strong>{' '}
                    を選んで右上の「追加」をタップしてください。
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 w-full min-h-[42px] rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 transition-colors"
              >
                閉じる
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-3 right-3 z-30 flex items-center gap-2 rounded-xl bg-zinc-900/95 text-white px-3 py-2 text-xs font-medium shadow-lg pointer-events-none"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span>オフライン動作中</span>
    </div>
  );
};
