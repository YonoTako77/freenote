import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {RotateCcw, Trash2, X} from 'lucide-react';
import {
  BrushSettings,
  GlobalPressureSettings,
  PressureCurvePreset,
  StrokeResponsePriority,
} from '../types/board';
import {clamp} from '../engine/cameraMath';
import {
  OneEuroPointFilter,
  PRESSURE_CURVE_PRESETS,
  StylusTiltInput,
  computeStrokeDynamicsFactors,
  createDefaultGlobalPressureSettings,
  evaluatePressureCurve,
  expSmoothingAlpha,
  extractStylusTilt,
  fillVariableWidthCapsule,
} from '../engine/strokeDynamics';
import {
  PENCIL_HARDNESS_SPECS,
  PencilGraphiteRenderer,
  computePencilDabSample,
} from '../engine/pencilEngine';

interface PressureCurveModalProps {
  isOpen: boolean;
  globalPressure: GlobalPressureSettings;
  activeBrush: BrushSettings;
  onChangeGlobalPressure: (next: GlobalPressureSettings) => void;
  onClose: () => void;
}

const PRESET_ORDER: ReadonlyArray<Exclude<PressureCurvePreset, 'custom'>> = [
  'soft',
  'standard',
  'firm',
  's-curve',
];

const RESPONSE_PRIORITY_OPTIONS: ReadonlyArray<{
  id: StrokeResponsePriority;
  label: string;
  desc: string;
}> = [
  {
    id: 'low-latency',
    label: '低遅延優先',
    desc: '高レート入力と即応フィルタで液タブのペン先追従を最優先',
  },
  {
    id: 'balanced',
    label: '標準バランス',
    desc: '滑らかな曲線補正と追従レスポンスのバランスを重視',
  },
];

const GRAPH_W = 280;
const GRAPH_H = 180;
const PAD_L = 28;
const PAD_R = 14;
const PAD_T = 14;
const PAD_B = 24;
const PLOT_W = GRAPH_W - PAD_L - PAD_R;
const PLOT_H = GRAPH_H - PAD_T - PAD_B;

function normToSvg(x: number, y: number): {sx: number; sy: number} {
  return {
    sx: PAD_L + clamp(x, 0, 1) * PLOT_W,
    sy: PAD_T + (1 - clamp(y, 0, 1)) * PLOT_H,
  };
}

export const PressureCurveModal: React.FC<PressureCurveModalProps> = ({
  isOpen,
  globalPressure,
  activeBrush,
  onChangeGlobalPressure,
  onClose,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const testCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pencilRendererRef = useRef<PencilGraphiteRenderer | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'cp1' | 'cp2' | null>(
    null
  );
  const [liveSample, setLiveSample] = useState<{
    input: number;
    output: number;
    isStylus: boolean;
    tiltDeg: number | null;
  } | null>(null);
  const [hasTestStrokes, setHasTestStrokes] = useState(false);

  const testStrokeRef = useRef<{
    active: boolean;
    pointerId: number | null;
    hasRealPressure: boolean;
    stabilizer: OneEuroPointFilter | null;
    lastPoint: {x: number; y: number};
    lastRadius: number;
    rawSmoothedPressure: number;
    lastTiltAmount: number;
    lastTiltAzimuth: number;
    hasTilt: boolean;
    totalDist: number;
    residualDist: number;
  }>({
    active: false,
    pointerId: null,
    hasRealPressure: false,
    stabilizer: null,
    lastPoint: {x: 0, y: 0},
    lastRadius: 3,
    rawSmoothedPressure: 0.5,
    lastTiltAmount: 0,
    lastTiltAzimuth: 0,
    hasTilt: false,
    totalDist: 0,
    residualDist: 0,
  });

  const getPencilRenderer = useCallback(() => {
    if (!pencilRendererRef.current) {
      pencilRendererRef.current = new PencilGraphiteRenderer();
    }
    return pencilRendererRef.current;
  }, []);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const initTestCanvas = useCallback(() => {
    const canvas = testCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
    }
    setHasTestStrokes(false);
    setLiveSample(null);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const raf = window.requestAnimationFrame(initTestCanvas);
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, initTestCanvas]);

  const updateHandleFromClient = useCallback(
    (handle: 'cp1' | 'cp2', clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const svgX = ((clientX - rect.left) / rect.width) * GRAPH_W;
      const svgY = ((clientY - rect.top) / rect.height) * GRAPH_H;
      const nx = clamp((svgX - PAD_L) / PLOT_W, 0.03, 0.97);
      const ny = clamp(1 - (svgY - PAD_T) / PLOT_H, 0, 1);

      if (handle === 'cp1') {
        const clampedX = clamp(
          nx,
          0.03,
          Math.max(0.05, globalPressure.cp2.x - 0.04)
        );
        onChangeGlobalPressure({
          ...globalPressure,
          preset: 'custom',
          cp1: {x: Number(clampedX.toFixed(3)), y: Number(ny.toFixed(3))},
        });
      } else {
        const clampedX = clamp(
          nx,
          Math.min(0.95, globalPressure.cp1.x + 0.04),
          0.97
        );
        onChangeGlobalPressure({
          ...globalPressure,
          preset: 'custom',
          cp2: {x: Number(clampedX.toFixed(3)), y: Number(ny.toFixed(3))},
        });
      }
    },
    [globalPressure, onChangeGlobalPressure]
  );

  const handleSelectPreset = (preset: Exclude<PressureCurvePreset, 'custom'>) => {
    const def = PRESSURE_CURVE_PRESETS[preset];
    onChangeGlobalPressure({
      ...globalPressure,
      preset,
      cp1: {...def.cp1},
      cp2: {...def.cp2},
    });
  };

  const handleResetAll = () => {
    onChangeGlobalPressure(createDefaultGlobalPressureSettings());
  };

  // Build smooth SVG path for the cubic Bezier pressure curve
  const {curvePath, areaPath, p0, c1, c2, p3} = useMemo(() => {
    const start = normToSvg(0, 0);
    const ctrl1 = normToSvg(globalPressure.cp1.x, globalPressure.cp1.y);
    const ctrl2 = normToSvg(globalPressure.cp2.x, globalPressure.cp2.y);
    const end = normToSvg(1, 1);
    const path = `M ${start.sx.toFixed(1)} ${start.sy.toFixed(1)} C ${ctrl1.sx.toFixed(1)} ${ctrl1.sy.toFixed(1)}, ${ctrl2.sx.toFixed(1)} ${ctrl2.sy.toFixed(1)}, ${end.sx.toFixed(1)} ${end.sy.toFixed(1)}`;
    const bottomRight = normToSvg(1, 0);
    const area = `${path} L ${bottomRight.sx.toFixed(1)} ${bottomRight.sy.toFixed(1)} L ${start.sx.toFixed(1)} ${start.sy.toFixed(1)} Z`;
    return {
      curvePath: path,
      areaPath: area,
      p0: start,
      c1: ctrl1,
      c2: ctrl2,
      p3: end,
    };
  }, [globalPressure.cp1, globalPressure.cp2]);

  const isPencilMode = activeBrush.penVariant === 'pencil';

  // Interactive test pad handlers
  const handleTestPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = testCanvasRef.current;
    if (!canvas) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const nativeEvent = e.nativeEvent as PointerEvent;
    const hasRealPressure =
      e.pointerType === 'pen' ||
      (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5);
    const rawP = hasRealPressure ? clamp(e.pressure || 0.22, 0.015, 1) : 0.72;
    const outP = hasRealPressure
      ? evaluatePressureCurve(rawP, globalPressure.cp1, globalPressure.cp2)
      : 0.72;
    const tilt: StylusTiltInput = extractStylusTilt(nativeEvent, 0);

    const testSize = clamp(activeBrush.size, 4, 24);
    const startTaper =
      activeBrush.taperEnabled && activeBrush.taperStrength > 0.01
        ? Math.max(0.28, 1 - 0.62 * activeBrush.taperStrength)
        : 1;
    const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
      curvedPressure: outP,
      hasRealPressure,
      pressureEnabled: true,
      pressureSizeEnabled: activeBrush.pressureSizeEnabled,
      pressureMinSize: activeBrush.pressureMinSize,
      pressureOpacityEnabled: activeBrush.pressureOpacityEnabled,
      pressureMinOpacity: activeBrush.pressureMinOpacity,
      taperFactor: startTaper,
      taperEnabled: activeBrush.taperEnabled,
    });
    const radius = Math.max(0.6, testSize * 0.5 * sizeFactor);
    const ts =
      typeof nativeEvent.timeStamp === 'number' && nativeEvent.timeStamp > 0
        ? nativeEvent.timeStamp
        : performance.now();

    testStrokeRef.current = {
      active: true,
      pointerId: e.pointerId,
      hasRealPressure,
      stabilizer: new OneEuroPointFilter(
        {x, y},
        ts,
        activeBrush.smoothing,
        globalPressure.responsePriority
      ),
      lastPoint: {x, y},
      lastRadius: radius,
      rawSmoothedPressure: rawP,
      lastTiltAmount: tilt.hasTilt ? tilt.tiltAmount : 0,
      lastTiltAzimuth: tilt.hasTilt ? tilt.azimuthRad : 0,
      hasTilt: tilt.hasTilt,
      totalDist: 0,
      residualDist: 0,
    };

    const drawColor =
      activeBrush.color === '#FFFFFF' ? '#18181B' : activeBrush.color;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.save();
      if (isPencilMode) {
        const dab = computePencilDabSample({
          x,
          y,
          baseRadius: radius,
          stepDist: Math.max(0.6, radius * 0.72),
          curvedPressure: outP,
          hasRealPressure,
          pressureEnabled: true,
          pressureOpacityEnabled: activeBrush.pressureOpacityEnabled,
          pressureMinOpacity: activeBrush.pressureMinOpacity,
          toolOpacity: activeBrush.opacity,
          taperFactor: startTaper,
          taperEnabled: activeBrush.taperEnabled,
          hardness: activeBrush.pencilHardness,
          grainStrength: activeBrush.pencilGrain,
          tiltEnabled: activeBrush.pencilTiltEnabled,
          tiltAmount: tilt.hasTilt ? tilt.tiltAmount : 0,
          azimuthRad: tilt.hasTilt ? tilt.azimuthRad : 0,
          strokeAngle: 0,
        });
        getPencilRenderer().renderDabBatch(
          ctx,
          drawColor,
          activeBrush.pencilGrain,
          [dab]
        );
      } else {
        ctx.globalAlpha = clamp(activeBrush.opacity * opacityFactor, 0.08, 1);
        ctx.fillStyle = drawColor;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    setHasTestStrokes(true);
    setLiveSample({
      input: rawP,
      output: outP,
      isStylus: hasRealPressure,
      tiltDeg: tilt.hasTilt ? Math.round(tilt.tiltDeg) : null,
    });
  };

  const handleTestPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const state = testStrokeRef.current;
    const canvas = testCanvasRef.current;
    if (!state.active || state.pointerId !== e.pointerId || !canvas) return;
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!ctx || !state.stabilizer) return;

    const nativeEvent = e.nativeEvent as PointerEvent;
    const events =
      typeof nativeEvent.getCoalescedEvents === 'function'
        ? nativeEvent.getCoalescedEvents()
        : [nativeEvent];
    const list = events.length > 0 ? events : [nativeEvent];
    const testSize = clamp(activeBrush.size, 4, 24);
    const drawColor =
      activeBrush.color === '#FFFFFF' ? '#18181B' : activeBrush.color;
    const isLowLatency = globalPressure.responsePriority === 'low-latency';

    let latestIn = state.rawSmoothedPressure;
    let latestOut = 0.72;
    let latestTiltDeg: number | null = state.hasTilt ? 0 : null;

    for (const ev of list) {
      const rx = ev.clientX - rect.left;
      const ry = ev.clientY - rect.top;
      const ts =
        typeof ev.timeStamp === 'number' && ev.timeStamp > 0
          ? ev.timeStamp
          : performance.now();
      const {point: filtered, dtSec} = state.stabilizer.filter(
        {x: rx, y: ry},
        ts,
        1
      );

      const tilt = extractStylusTilt(ev, 0);
      if (tilt.hasTilt) {
        if (!state.hasTilt) {
          state.hasTilt = true;
          state.lastTiltAmount = tilt.tiltAmount;
          state.lastTiltAzimuth = tilt.azimuthRad;
        } else {
          const magA = expSmoothingAlpha(dtSec, 0.014);
          state.lastTiltAmount += (tilt.tiltAmount - state.lastTiltAmount) * magA;
          let azDiff = (tilt.azimuthRad - state.lastTiltAzimuth) % (Math.PI * 2);
          if (azDiff > Math.PI) azDiff -= Math.PI * 2;
          if (azDiff < -Math.PI) azDiff += Math.PI * 2;
          state.lastTiltAzimuth += azDiff * expSmoothingAlpha(dtSec, 0.018);
        }
        latestTiltDeg = Math.round(tilt.tiltDeg);
      }

      const dx = filtered.x - state.lastPoint.x;
      const dy = filtered.y - state.lastPoint.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.35) continue;

      let outP = 0.72;
      if (state.hasRealPressure) {
        const rawP = clamp(ev.pressure > 0 ? ev.pressure : 0.015, 0.015, 1);
        const tau =
          rawP >= state.rawSmoothedPressure
            ? isLowLatency
              ? 0.005
              : 0.009
            : isLowLatency
              ? 0.011
              : 0.017;
        const alpha = expSmoothingAlpha(dtSec, tau);
        state.rawSmoothedPressure =
          state.rawSmoothedPressure +
          (rawP - state.rawSmoothedPressure) * alpha;
        latestIn = state.rawSmoothedPressure;
        outP = evaluatePressureCurve(
          state.rawSmoothedPressure,
          globalPressure.cp1,
          globalPressure.cp2
        );
      } else {
        latestIn = 0.72;
      }
      latestOut = outP;

      if (isPencilMode) {
        const baseR = Math.max(0.5, testSize * 0.5);
        const tiltBoost =
          activeBrush.pencilTiltEnabled && state.lastTiltAmount > 0.05
            ? 1 + state.lastTiltAmount * 0.35
            : 1;
        const stepDist = clamp(baseR * 0.34 * tiltBoost, 0.5, 3.6);
        const strokeAngle = Math.atan2(dy, dx);
        const dabs = [];
        let cursor = stepDist - state.residualDist;
        if (cursor < 0) cursor = 0;

        let sampled = false;
        while (cursor <= dist) {
          const t = clamp(cursor / dist, 0, 1);
          const sx = state.lastPoint.x + dx * t;
          const sy = state.lastPoint.y + dy * t;
          state.totalDist += stepDist;

          let startTaper = 1;
          if (activeBrush.taperEnabled && activeBrush.taperStrength > 0.01) {
            const taperLen = Math.max(
              10,
              testSize * (1.5 + activeBrush.taperStrength * 3.4)
            );
            const p = clamp(state.totalDist / taperLen, 0, 1);
            const smooth = p * p * (3 - 2 * p);
            const minTip = Math.max(0.16, 1 - 0.82 * activeBrush.taperStrength);
            startTaper = minTip + (1 - minTip) * smooth;
          }

          const {sizeFactor} = computeStrokeDynamicsFactors({
            curvedPressure: outP,
            hasRealPressure: state.hasRealPressure,
            pressureEnabled: true,
            pressureSizeEnabled: activeBrush.pressureSizeEnabled,
            pressureMinSize: activeBrush.pressureMinSize,
            pressureOpacityEnabled: activeBrush.pressureOpacityEnabled,
            pressureMinOpacity: activeBrush.pressureMinOpacity,
            taperFactor: startTaper,
            taperEnabled: activeBrush.taperEnabled,
          });
          const nextR = Math.max(0.55, testSize * 0.5 * sizeFactor);
          dabs.push(
            computePencilDabSample({
              x: sx,
              y: sy,
              baseRadius: nextR,
              stepDist,
              curvedPressure: outP,
              hasRealPressure: state.hasRealPressure,
              pressureEnabled: true,
              pressureOpacityEnabled: activeBrush.pressureOpacityEnabled,
              pressureMinOpacity: activeBrush.pressureMinOpacity,
              toolOpacity: activeBrush.opacity,
              taperFactor: startTaper,
              taperEnabled: activeBrush.taperEnabled,
              hardness: activeBrush.pencilHardness,
              grainStrength: activeBrush.pencilGrain,
              tiltEnabled: activeBrush.pencilTiltEnabled,
              tiltAmount: state.lastTiltAmount,
              azimuthRad: state.lastTiltAzimuth,
              strokeAngle,
            })
          );
          state.lastRadius = nextR;
          sampled = true;
          cursor += stepDist;
        }
        if (sampled) {
          state.residualDist = clamp(dist - (cursor - stepDist), 0, stepDist);
        } else {
          state.residualDist = clamp(state.residualDist + dist, 0, stepDist);
        }
        if (dabs.length > 0) {
          ctx.save();
          getPencilRenderer().renderDabBatch(
            ctx,
            drawColor,
            activeBrush.pencilGrain,
            dabs
          );
          ctx.restore();
        }
        state.lastPoint = filtered;
      } else {
        state.totalDist += dist;
        let startTaper = 1;
        if (activeBrush.taperEnabled && activeBrush.taperStrength > 0.01) {
          const taperLen = Math.max(
            10,
            testSize * (1.5 + activeBrush.taperStrength * 3.4)
          );
          const p = clamp(state.totalDist / taperLen, 0, 1);
          const smooth = p * p * (3 - 2 * p);
          const minTip = Math.max(0.16, 1 - 0.82 * activeBrush.taperStrength);
          startTaper = minTip + (1 - minTip) * smooth;
        }

        const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
          curvedPressure: outP,
          hasRealPressure: state.hasRealPressure,
          pressureEnabled: true,
          pressureSizeEnabled: activeBrush.pressureSizeEnabled,
          pressureMinSize: activeBrush.pressureMinSize,
          pressureOpacityEnabled: activeBrush.pressureOpacityEnabled,
          pressureMinOpacity: activeBrush.pressureMinOpacity,
          taperFactor: startTaper,
          taperEnabled: activeBrush.taperEnabled,
        });
        const nextRadius = Math.max(0.55, testSize * 0.5 * sizeFactor);

        ctx.save();
        ctx.globalAlpha = clamp(activeBrush.opacity * opacityFactor, 0.08, 1);
        ctx.fillStyle = drawColor;
        fillVariableWidthCapsule(
          ctx,
          state.lastPoint.x,
          state.lastPoint.y,
          state.lastRadius,
          filtered.x,
          filtered.y,
          nextRadius
        );
        ctx.restore();

        state.lastPoint = filtered;
        state.lastRadius = nextRadius;
      }
    }

    setLiveSample({
      input: latestIn,
      output: latestOut,
      isStylus: state.hasRealPressure,
      tiltDeg: latestTiltDeg,
    });
  };

  const handleTestPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (testStrokeRef.current.pointerId === e.pointerId) {
      testStrokeRef.current.active = false;
      testStrokeRef.current.pointerId = null;
    }
  };

  if (!isOpen) return null;

  const activePresetMeta =
    globalPressure.preset !== 'custom'
      ? PRESSURE_CURVE_PRESETS[globalPressure.preset]
      : null;

  const activeResponseMeta = RESPONSE_PRIORITY_OPTIONS.find(
    (opt) => opt.id === globalPressure.responsePriority
  );

  const liveSvgDot = liveSample
    ? normToSvg(liveSample.input, liveSample.output)
    : null;

  const activeHandleInfo =
    draggingHandle === 'cp1'
      ? globalPressure.cp1
      : draggingHandle === 'cp2'
        ? globalPressure.cp2
        : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/35 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pressure-curve-modal-title"
        className="w-full max-w-[448px] max-h-[90dvh] overflow-y-auto rounded-2xl bg-white border border-zinc-200 shadow-2xl text-zinc-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
          <div>
            <h2
              id="pressure-curve-modal-title"
              className="text-sm font-semibold text-zinc-900"
            >
              筆圧カーブ・描画追従設定
            </h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              全ツール共通の筆圧感度カーブとペンタブ低遅延設定を調整できます
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* 4 One-Tap Presets */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[11px] font-medium text-zinc-500">
                プリセット
              </span>
              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 transition-colors py-1 px-1.5 rounded-lg hover:bg-zinc-100"
              >
                <RotateCcw className="w-3 h-3" />
                <span>初期値に戻す</span>
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-zinc-100">
              {PRESET_ORDER.map((presetId) => {
                const preset = PRESSURE_CURVE_PRESETS[presetId];
                const active = globalPressure.preset === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => handleSelectPreset(presetId)}
                    className={`min-h-[38px] px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-zinc-900 text-white shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/60'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              {activePresetMeta
                ? activePresetMeta.desc
                : 'カスタムカーブ（制御点をドラッグして調整中）'}
            </p>
          </div>

          {/* Interactive SVG Pressure Curve Graph */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3">
            <div className="flex items-center justify-between text-[11px] text-zinc-500 mb-1.5 gap-2">
              <span className="whitespace-nowrap">
                筆圧カーブ（入力 / 出力）
              </span>
              <span className="font-mono tabular-nums text-zinc-700 truncate">
                {activeHandleInfo
                  ? `制御点 ${Math.round(activeHandleInfo.x * 100)}% → ${Math.round(activeHandleInfo.y * 100)}%`
                  : liveSample
                    ? `入力 ${Math.round(liveSample.input * 100)}% → 出力 ${Math.round(liveSample.output * 100)}%${
                        liveSample.tiltDeg !== null
                          ? ` · 傾き ${liveSample.tiltDeg}°`
                          : ''
                      }`
                    : '2点をドラッグで調整'}
              </span>
            </div>

            <svg
              ref={svgRef}
              viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
              className="w-full h-auto select-none touch-none block"
              onPointerMove={(e) => {
                if (!draggingHandle) return;
                e.preventDefault();
                updateHandleFromClient(draggingHandle, e.clientX, e.clientY);
              }}
              onPointerUp={() => setDraggingHandle(null)}
              onPointerCancel={() => setDraggingHandle(null)}
            >
              {/* Plot background */}
              <rect
                x={PAD_L}
                y={PAD_T}
                width={PLOT_W}
                height={PLOT_H}
                rx={6}
                fill="#FFFFFF"
                stroke="#E4E4E7"
                strokeWidth={1}
              />

              {/* 25 / 50 / 75% grid lines */}
              {[0.25, 0.5, 0.75].map((step) => {
                const gx = PAD_L + step * PLOT_W;
                const gy = PAD_T + (1 - step) * PLOT_H;
                return (
                  <g key={step}>
                    <line
                      x1={gx}
                      y1={PAD_T}
                      x2={gx}
                      y2={PAD_T + PLOT_H}
                      stroke="#F4F4F5"
                      strokeWidth={1}
                    />
                    <line
                      x1={PAD_L}
                      y1={gy}
                      x2={PAD_L + PLOT_W}
                      y2={gy}
                      stroke="#F4F4F5"
                      strokeWidth={1}
                    />
                  </g>
                );
              })}

              {/* Linear diagonal reference y = x */}
              <line
                x1={p0.sx}
                y1={p0.sy}
                x2={p3.sx}
                y2={p3.sy}
                stroke="#D4D4D8"
                strokeWidth={1}
                strokeDasharray="4 4"
              />

              {/* Area subtle tint under curve */}
              <path d={areaPath} fill="rgba(37, 99, 235, 0.06)" />

              {/* Control tangent lines */}
              <line
                x1={p0.sx}
                y1={p0.sy}
                x2={c1.sx}
                y2={c1.sy}
                stroke="#A1A1AA"
                strokeWidth={1}
                strokeDasharray="2 2"
              />
              <line
                x1={p3.sx}
                y1={p3.sy}
                x2={c2.sx}
                y2={c2.sy}
                stroke="#A1A1AA"
                strokeWidth={1}
                strokeDasharray="2 2"
              />

              {/* Main cubic pressure curve */}
              <path
                d={curvePath}
                fill="none"
                stroke="#18181B"
                strokeWidth={2.5}
                strokeLinecap="round"
              />

              {/* Anchors at (0,0) and (1,1) */}
              <circle cx={p0.sx} cy={p0.sy} r={3} fill="#71717A" />
              <circle cx={p3.sx} cy={p3.sy} r={3} fill="#71717A" />

              {/* Live input -> output indicator dot from test pad */}
              {liveSvgDot && (
                <g>
                  <circle
                    cx={liveSvgDot.sx}
                    cy={liveSvgDot.sy}
                    r={8}
                    fill="rgba(37, 99, 235, 0.2)"
                  />
                  <circle
                    cx={liveSvgDot.sx}
                    cy={liveSvgDot.sy}
                    r={4}
                    fill="#2563EB"
                    stroke="#FFFFFF"
                    strokeWidth={1.5}
                  />
                </g>
              )}

              {/* Draggable Control Point 1 (44px equivalent hit area) */}
              <g
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  (e.currentTarget as SVGGElement).setPointerCapture(
                    e.pointerId
                  );
                  setDraggingHandle('cp1');
                }}
              >
                <circle cx={c1.sx} cy={c1.sy} r={20} fill="transparent" />
                <circle
                  cx={c1.sx}
                  cy={c1.sy}
                  r={draggingHandle === 'cp1' ? 8 : 6.5}
                  fill={draggingHandle === 'cp1' ? '#2563EB' : '#FFFFFF'}
                  stroke="#18181B"
                  strokeWidth={2}
                />
              </g>

              {/* Draggable Control Point 2 (44px equivalent hit area) */}
              <g
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  (e.currentTarget as SVGGElement).setPointerCapture(
                    e.pointerId
                  );
                  setDraggingHandle('cp2');
                }}
              >
                <circle cx={c2.sx} cy={c2.sy} r={20} fill="transparent" />
                <circle
                  cx={c2.sx}
                  cy={c2.sy}
                  r={draggingHandle === 'cp2' ? 8 : 6.5}
                  fill={draggingHandle === 'cp2' ? '#2563EB' : '#FFFFFF'}
                  stroke="#18181B"
                  strokeWidth={2}
                />
              </g>

              {/* Axis numeric labels */}
              <text
                x={PAD_L - 6}
                y={PAD_T + 5}
                textAnchor="end"
                fontSize={9}
                fill="#71717A"
                className="font-mono"
              >
                100
              </text>
              <text
                x={PAD_L - 6}
                y={PAD_T + PLOT_H}
                textAnchor="end"
                fontSize={9}
                fill="#71717A"
                className="font-mono"
              >
                0
              </text>
              <text
                x={PAD_L + PLOT_W * 0.5}
                y={GRAPH_H - 6}
                textAnchor="middle"
                fontSize={9}
                fill="#71717A"
              >
                入力筆圧 →
              </text>
            </svg>
          </div>

          {/* Live Test-Stroke Canvas Pad */}
          <div>
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <span className="text-[11px] font-medium text-zinc-500 truncate">
                試し書きパッド
                {isPencilMode
                  ? ` · 鉛筆 ${PENCIL_HARDNESS_SPECS[activeBrush.pencilHardness].label}`
                  : ''}
                {liveSample && !liveSample.isStylus
                  ? ' · マウス／タッチ'
                  : ''}
              </span>
              <button
                type="button"
                onClick={initTestCanvas}
                disabled={!hasTestStrokes}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 disabled:opacity-40 transition-colors py-1 px-1.5 rounded-lg hover:bg-zinc-100 shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                <span>クリア</span>
              </button>
            </div>
            <div className="relative h-[108px] rounded-xl border border-zinc-200 bg-white overflow-hidden">
              {!hasTestStrokes && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-4 text-center">
                  <span className="text-xs text-zinc-400">
                    {isPencilMode
                      ? '軽く塗って重ねると鉛筆の濃淡と紙目・傾きを確認できます'
                      : 'ここに線を引いて筆圧と滑らかさを確認できます'}
                  </span>
                </div>
              )}
              <canvas
                ref={testCanvasRef}
                onPointerDown={handleTestPointerDown}
                onPointerMove={handleTestPointerMove}
                onPointerUp={handleTestPointerUp}
                onPointerCancel={handleTestPointerUp}
                className="block w-full h-full touch-none cursor-crosshair"
              />
            </div>
          </div>

          {/* Pen Display Low-Latency Tuning Section */}
          <div className="pt-3 border-t border-zinc-100 space-y-3.5">
            <div>
              <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                ペンタブレット追従レスポンス
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100">
                {RESPONSE_PRIORITY_OPTIONS.map((opt) => {
                  const active = globalPressure.responsePriority === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onChangeGlobalPressure({
                          ...globalPressure,
                          responsePriority: opt.id,
                        })
                      }
                      className={`min-h-[38px] px-2.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/60'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {activeResponseMeta && (
                <p className="mt-1.5 text-[11px] text-zinc-500 leading-snug">
                  {activeResponseMeta.desc}
                </p>
              )}
            </div>

            {/* Low-Latency Chase Preview Toggle */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-zinc-800">
                  高速追従プレビュー
                </div>
                <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                  手ぶれ補正中でもペン先の予測位置まで先行表示し、遅延感を抑えます
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={globalPressure.lowLatencyPreview}
                onClick={() =>
                  onChangeGlobalPressure({
                    ...globalPressure,
                    lowLatencyPreview: !globalPressure.lowLatencyPreview,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  globalPressure.lowLatencyPreview ? 'bg-zinc-900' : 'bg-zinc-200'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    globalPressure.lowLatencyPreview
                      ? 'translate-x-6'
                      : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Desynchronized Low-Latency Canvas Toggle */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-zinc-800">
                  低遅延キャンバス直接描画
                </div>
                <p className="text-[11px] text-zinc-500 mt-0.5 leading-snug">
                  OS のフレーム待機を抑えて液タブ遅延を最小化します（表示が乱れる環境では OFF）
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={globalPressure.desynchronizedCanvas}
                onClick={() =>
                  onChangeGlobalPressure({
                    ...globalPressure,
                    desynchronizedCanvas: !globalPressure.desynchronizedCanvas,
                  })
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  globalPressure.desynchronizedCanvas
                    ? 'bg-zinc-900'
                    : 'bg-zinc-200'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    globalPressure.desynchronizedCanvas
                      ? 'translate-x-6'
                      : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-zinc-100 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 transition-colors whitespace-nowrap"
          >
            完了
          </button>
        </div>
      </div>
    </div>
  );
};
