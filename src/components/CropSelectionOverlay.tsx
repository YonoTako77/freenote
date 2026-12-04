import React, {useRef, useState} from 'react';
import {Check, X} from 'lucide-react';
import {CropRectScreen} from '../types/board';
import {clamp} from '../engine/cameraMath';

interface CropSelectionOverlayProps {
  vw: number;
  vh: number;
  initialRect: CropRectScreen;
  onConfirm: (rect: CropRectScreen) => void;
  onCancel: () => void;
}

type DragMode =
  | 'move'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'new'
  | null;

const MIN_SIZE = 48;

export const CropSelectionOverlay: React.FC<CropSelectionOverlayProps> = ({
  vw,
  vh,
  initialRect,
  onConfirm,
  onCancel,
}) => {
  const [rect, setRect] = useState<CropRectScreen>(initialRect);
  const dragRef = useRef<{
    mode: DragMode;
    startX: number;
    startY: number;
    orig: CropRectScreen;
  }>({
    mode: null,
    startX: 0,
    startY: 0,
    orig: initialRect,
  });

  const handlePointerDown = (
    e: React.PointerEvent,
    mode: DragMode
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      orig: {...rect},
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag.mode) return;
    e.stopPropagation();

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const o = drag.orig;

    if (drag.mode === 'move') {
      setRect({
        x: clamp(o.x + dx, 0, Math.max(0, vw - o.width)),
        y: clamp(o.y + dy, 0, Math.max(0, vh - o.height)),
        width: o.width,
        height: o.height,
      });
      return;
    }

    if (drag.mode === 'new') {
      const x1 = clamp(drag.startX, 0, vw);
      const y1 = clamp(drag.startY, 0, vh);
      const x2 = clamp(e.clientX, 0, vw);
      const y2 = clamp(e.clientY, 0, vh);
      setRect({
        x: Math.min(x1, x2),
        y: Math.min(y1, y2),
        width: Math.max(MIN_SIZE, Math.abs(x2 - x1)),
        height: Math.max(MIN_SIZE, Math.abs(y2 - y1)),
      });
      return;
    }

    let left = o.x;
    let top = o.y;
    let right = o.x + o.width;
    let bottom = o.y + o.height;

    if (drag.mode === 'nw' || drag.mode === 'sw') {
      left = clamp(o.x + dx, 0, right - MIN_SIZE);
    }
    if (drag.mode === 'ne' || drag.mode === 'se') {
      right = clamp(o.x + o.width + dx, left + MIN_SIZE, vw);
    }
    if (drag.mode === 'nw' || drag.mode === 'ne') {
      top = clamp(o.y + dy, 0, bottom - MIN_SIZE);
    }
    if (drag.mode === 'sw' || drag.mode === 'se') {
      bottom = clamp(o.y + o.height + dy, top + MIN_SIZE, vh);
    }

    setRect({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current.mode) return;
    e.stopPropagation();
    dragRef.current.mode = null;
  };

  return (
    <div
      className="fixed inset-0 z-40 touch-canvas cursor-crosshair"
      onPointerDown={(e) => handlePointerDown(e, 'new')}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Dimmed surround via 4 mask panels */}
      <div
        className="absolute bg-zinc-950/45 pointer-events-none"
        style={{left: 0, top: 0, width: vw, height: Math.max(0, rect.y)}}
      />
      <div
        className="absolute bg-zinc-950/45 pointer-events-none"
        style={{
          left: 0,
          top: rect.y + rect.height,
          width: vw,
          height: Math.max(0, vh - (rect.y + rect.height)),
        }}
      />
      <div
        className="absolute bg-zinc-950/45 pointer-events-none"
        style={{
          left: 0,
          top: rect.y,
          width: Math.max(0, rect.x),
          height: rect.height,
        }}
      />
      <div
        className="absolute bg-zinc-950/45 pointer-events-none"
        style={{
          left: rect.x + rect.width,
          top: rect.y,
          width: Math.max(0, vw - (rect.x + rect.width)),
          height: rect.height,
        }}
      />

      {/* Active Crop Frame */}
      <div
        onPointerDown={(e) => handlePointerDown(e, 'move')}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute border-2 border-blue-600 cursor-move"
        style={{
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
        }}
      >
        {/* Subtle rule-of-thirds guides */}
        <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3">
          <div className="border-r border-b border-blue-500/25" />
          <div className="border-r border-b border-blue-500/25" />
          <div className="border-b border-blue-500/25" />
          <div className="border-r border-b border-blue-500/25" />
          <div className="border-r border-b border-blue-500/25" />
          <div className="border-b border-blue-500/25" />
          <div className="border-r border-blue-500/25" />
          <div className="border-r border-blue-500/25" />
          <div />
        </div>

        {/* Dimensions Label */}
        <div className="absolute -top-7 left-0 bg-zinc-900/90 text-white text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md pointer-events-none whitespace-nowrap">
          {Math.round(rect.width)} × {Math.round(rect.height)}
        </div>

        {/* 4 Corner Handles (large 44px touch targets with crisp visual squares) */}
        {(
          [
            {mode: 'nw', pos: '-top-5 -left-5 cursor-nwse-resize'},
            {mode: 'ne', pos: '-top-5 -right-5 cursor-nesw-resize'},
            {mode: 'sw', pos: '-bottom-5 -left-5 cursor-nesw-resize'},
            {mode: 'se', pos: '-bottom-5 -right-5 cursor-nwse-resize'},
          ] as const
        ).map((h) => (
          <div
            key={h.mode}
            onPointerDown={(e) => handlePointerDown(e, h.mode)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`absolute w-10 h-10 flex items-center justify-center ${h.pos}`}
          >
            <div className="w-3.5 h-3.5 rounded-sm bg-white border-2 border-blue-600 shadow-sm" />
          </div>
        ))}
      </div>

      {/* Floating Confirm / Cancel Bar */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-2xl bg-white/95 backdrop-blur-md border border-zinc-200 px-3 py-2 shadow-xl"
      >
        <span className="hidden sm:inline text-xs text-zinc-600 px-1.5 whitespace-nowrap">
          保存する範囲をドラッグで調整
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[40px] px-3.5 flex items-center gap-1.5 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap"
        >
          <X className="w-4 h-4" />
          <span>キャンセル</span>
        </button>
        <button
          type="button"
          onClick={() => onConfirm(rect)}
          className="min-h-[40px] px-4 flex items-center gap-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 whitespace-nowrap"
        >
          <Check className="w-4 h-4" />
          <span>この範囲でプレビュー</span>
        </button>
      </div>
    </div>
  );
};
