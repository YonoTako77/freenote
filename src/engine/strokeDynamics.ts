import {Point2D, clamp} from './cameraMath';
import {
  GlobalPressureSettings,
  PressureCurvePoint,
  PressureCurvePreset,
  StrokeResponsePriority,
} from '../types/board';

export const PRESSURE_CURVE_PRESETS: Record<
  Exclude<PressureCurvePreset, 'custom'>,
  {
    label: string;
    desc: string;
    cp1: PressureCurvePoint;
    cp2: PressureCurvePoint;
  }
> = {
  soft: {
    label: '柔らかめ',
    desc: '軽い筆圧でも太く・濃く出やすい',
    cp1: {x: 0.16, y: 0.52},
    cp2: {x: 0.56, y: 0.94},
  },
  standard: {
    label: '標準',
    desc: '入力筆圧に素直に反応（リニア）',
    cp1: {x: 0.33, y: 0.33},
    cp2: {x: 0.67, y: 0.67},
  },
  firm: {
    label: '硬め',
    desc: '細線を保ちやすく強弱を付けやすい',
    cp1: {x: 0.44, y: 0.08},
    cp2: {x: 0.84, y: 0.48},
  },
  's-curve': {
    label: 'S字',
    desc: '繊細な入り抜きと力強いメリハリを両立',
    cp1: {x: 0.48, y: 0.06},
    cp2: {x: 0.52, y: 0.94},
  },
};

export function createDefaultGlobalPressureSettings(): GlobalPressureSettings {
  return {
    preset: 'standard',
    cp1: {...PRESSURE_CURVE_PRESETS.standard.cp1},
    cp2: {...PRESSURE_CURVE_PRESETS.standard.cp2},
    lowLatencyPreview: true,
    responsePriority: 'low-latency',
    desynchronizedCanvas: true,
  };
}

export function sanitizePressureCurvePoint(
  pt: Partial<PressureCurvePoint> | undefined,
  fallback: PressureCurvePoint
): PressureCurvePoint {
  const x =
    typeof pt?.x === 'number' && Number.isFinite(pt.x)
      ? clamp(pt.x, 0.02, 0.98)
      : fallback.x;
  const y =
    typeof pt?.y === 'number' && Number.isFinite(pt.y)
      ? clamp(pt.y, 0, 1)
      : fallback.y;
  return {x, y};
}

export function resolveGlobalPressureSettings(
  raw?: Partial<GlobalPressureSettings> | null
): GlobalPressureSettings {
  const def = createDefaultGlobalPressureSettings();
  if (!raw) return def;
  const preset: PressureCurvePreset =
    raw.preset === 'soft' ||
    raw.preset === 'standard' ||
    raw.preset === 'firm' ||
    raw.preset === 's-curve' ||
    raw.preset === 'custom'
      ? raw.preset
      : def.preset;
  const cp1 = sanitizePressureCurvePoint(raw.cp1, def.cp1);
  const cp2 = sanitizePressureCurvePoint(raw.cp2, def.cp2);
  // Keep x ordered so cubic curve remains single-valued over [0, 1]
  const orderedCp1 = cp1.x <= cp2.x ? cp1 : {x: cp2.x, y: cp1.y};
  const orderedCp2 = cp1.x <= cp2.x ? cp2 : {x: cp1.x, y: cp2.y};
  const responsePriority: StrokeResponsePriority =
    raw.responsePriority === 'low-latency' ||
    raw.responsePriority === 'balanced'
      ? raw.responsePriority
      : def.responsePriority;
  return {
    preset,
    cp1: orderedCp1,
    cp2: orderedCp2,
    lowLatencyPreview:
      typeof raw.lowLatencyPreview === 'boolean'
        ? raw.lowLatencyPreview
        : def.lowLatencyPreview,
    responsePriority,
    desynchronizedCanvas:
      typeof raw.desynchronizedCanvas === 'boolean'
        ? raw.desynchronizedCanvas
        : def.desynchronizedCanvas,
  };
}

/**
 * Evaluates a 1D cubic Bezier curve from (0,0) -> cp1 -> cp2 -> (1,1)
 * solving x(t) = input via Newton-Raphson with binary search fallback.
 */
export function evaluatePressureCurve(
  inputPressure: number,
  cp1: PressureCurvePoint,
  cp2: PressureCurvePoint
): number {
  const xTarget = clamp(inputPressure, 0, 1);
  if (xTarget <= 0) return 0;
  if (xTarget >= 1) return 1;

  const x1 = clamp(cp1.x, 0.01, 0.99);
  const y1 = clamp(cp1.y, 0, 1);
  const x2 = clamp(cp2.x, 0.01, 0.99);
  const y2 = clamp(cp2.y, 0, 1);

  const sampleX = (t: number) => {
    const omt = 1 - t;
    return 3 * omt * omt * t * x1 + 3 * omt * t * t * x2 + t * t * t;
  };
  const sampleDX = (t: number) => {
    const omt = 1 - t;
    return (
      3 * omt * omt * x1 +
      6 * omt * t * (x2 - x1) +
      3 * t * t * (1 - x2)
    );
  };
  const sampleY = (t: number) => {
    const omt = 1 - t;
    return 3 * omt * omt * t * y1 + 3 * omt * t * t * y2 + t * t * t;
  };

  let t = xTarget;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - xTarget;
    if (Math.abs(err) < 1e-4) break;
    const dx = sampleDX(t);
    if (Math.abs(dx) < 1e-5) break;
    t = clamp(t - err / dx, 0, 1);
  }

  // Fallback bisection if Newton did not converge closely
  if (Math.abs(sampleX(t) - xTarget) > 2e-3) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      if (sampleX(mid) < xTarget) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    t = (lo + hi) * 0.5;
  }

  return clamp(sampleY(t), 0, 1);
}

/**
 * Frame-rate-independent exponential smoothing factor for pressure & tilt
 * across 60Hz, 120Hz, 200Hz, and 300Hz digitizers.
 */
export function expSmoothingAlpha(dtSec: number, tauSec: number): number {
  const safeDt = clamp(dtSec, 0.00025, 0.1);
  const safeTau = Math.max(0.001, tauSec);
  return 1 - Math.exp(-safeDt / safeTau);
}

export interface StylusTiltInput {
  /** Normalized tilt shading intensity: 0 (upright <= 22°) .. 1 (flat >= 72°) */
  tiltAmount: number;
  /** Raw lean angle from vertical in degrees (0 = upright, 90 = flat) */
  tiltDeg: number;
  /** World-space azimuth angle in radians pointing along the tilted barrel */
  azimuthRad: number;
  /** True when the pointer actually supplied tilt coordinates */
  hasTilt: boolean;
}

export const ZERO_STYLUS_TILT: StylusTiltInput = {
  tiltAmount: 0,
  tiltDeg: 0,
  azimuthRad: 0,
  hasTilt: false,
};

/**
 * Extracts normalized stylus tilt magnitude and world-space azimuth from a PointerEvent.
 * Supports both Pointer Events Level 3 (altitudeAngle / azimuthAngle) and Level 2 (tiltX / tiltY).
 * Applies an ergonomic 22° deadzone so normal upright writing stays crisp, while laying the nib
 * down smoothly transitions into wide side-shading.
 */
export function extractStylusTilt(
  ev: {
    pointerType?: string;
    tiltX?: number;
    tiltY?: number;
    altitudeAngle?: number;
    azimuthAngle?: number;
  },
  canvasRotationRad = 0
): StylusTiltInput {
  if (ev.pointerType !== 'pen') {
    return ZERO_STYLUS_TILT;
  }

  let tiltAngleRad = 0;
  let screenAzimuth = 0;
  let hasTilt = false;

  const alt = ev.altitudeAngle;
  const az = ev.azimuthAngle;
  if (
    typeof alt === 'number' &&
    Number.isFinite(alt) &&
    typeof az === 'number' &&
    Number.isFinite(az) &&
    alt < Math.PI * 0.5 - 0.015
  ) {
    tiltAngleRad = clamp(Math.PI * 0.5 - alt, 0, Math.PI * 0.5);
    screenAzimuth = az;
    hasTilt = true;
  } else {
    const tx = typeof ev.tiltX === 'number' && Number.isFinite(ev.tiltX) ? ev.tiltX : 0;
    const ty = typeof ev.tiltY === 'number' && Number.isFinite(ev.tiltY) ? ev.tiltY : 0;
    if (Math.abs(tx) > 0.5 || Math.abs(ty) > 0.5) {
      const rx = clamp(tx, -89, 89) * (Math.PI / 180);
      const ry = clamp(ty, -89, 89) * (Math.PI / 180);
      const tanX = Math.tan(rx);
      const tanY = Math.tan(ry);
      tiltAngleRad = Math.atan(Math.hypot(tanX, tanY));
      screenAzimuth = Math.atan2(tanY, tanX);
      hasTilt = true;
    }
  }

  if (!hasTilt) {
    return ZERO_STYLUS_TILT;
  }

  const tiltDeg = clamp((tiltAngleRad * 180) / Math.PI, 0, 90);
  // Ergonomic deadzone: 0..22° stays crisp tip, 22..72° smoothly opens into wide side shading
  const deadzoneDeg = 22;
  const fullTiltDeg = 72;
  const rawNorm = clamp((tiltDeg - deadzoneDeg) / (fullTiltDeg - deadzoneDeg), 0, 1);
  const tiltAmount = rawNorm * rawNorm * (3 - 2 * rawNorm);

  return {
    tiltAmount,
    tiltDeg,
    azimuthRad: screenAzimuth - canvasRotationRad,
    hasTilt: true,
  };
}

/**
 * Computes effective stroke radius and opacity factor from raw curved pressure,
 * per-tool pressure reflection settings, and start/end taper multiplier.
 */
export function computeStrokeDynamicsFactors(params: {
  curvedPressure: number;
  hasRealPressure: boolean;
  pressureEnabled: boolean;
  pressureSizeEnabled: boolean;
  pressureMinSize: number;
  pressureOpacityEnabled: boolean;
  pressureMinOpacity: number;
  taperFactor: number; // 0..1 (1 = full body, <1 = tapered start/end)
  taperEnabled: boolean;
}): {sizeFactor: number; opacityFactor: number} {
  const {
    curvedPressure,
    hasRealPressure,
    pressureEnabled,
    pressureSizeEnabled,
    pressureMinSize,
    pressureOpacityEnabled,
    pressureMinOpacity,
    taperFactor,
    taperEnabled,
  } = params;

  const p = clamp(curvedPressure, 0, 1);
  const useStylusPressure = pressureEnabled && hasRealPressure;

  let sizeFactor = 1;
  if (useStylusPressure && pressureSizeEnabled) {
    const minS = clamp(pressureMinSize, 0.04, 1);
    sizeFactor = minS + (1 - minS) * p;
  }

  let opacityFactor = 1;
  if (useStylusPressure && pressureOpacityEnabled) {
    const minO = clamp(pressureMinOpacity, 0.02, 1);
    opacityFactor = minO + (1 - minO) * p;
  }

  if (taperEnabled && taperFactor < 0.999) {
    const tf = clamp(taperFactor, 0.08, 1);
    sizeFactor *= tf;
    // Softly blend opacity on extreme tips so tapered ends stay razor-clean without harsh blobs
    opacityFactor *= 0.45 + 0.55 * tf;
  }

  return {
    sizeFactor: clamp(sizeFactor, 0.04, 1.25),
    opacityFactor: clamp(opacityFactor, 0.02, 1),
  };
}

/**
 * Velocity-Adaptive One-Euro Filter for 2D pointer stabilization.
 * - Uses true monotonic event timestamps (`ev.timeStamp`) down to sub-millisecond intervals
 *   so 200Hz–300Hz liquid pen displays never suffer velocity spikes on coalesced bursts.
 * - Supports 'low-latency' priority (snappy nib tracking) and 'balanced' priority.
 */
export class OneEuroPointFilter {
  private prevFiltered: Point2D;
  private prevRaw: Point2D;
  private prevVelX = 0;
  private prevVelY = 0;
  private prevTimeMs: number;
  private readonly smoothingNorm: number; // 0..1
  private readonly responsePriority: StrokeResponsePriority;

  constructor(
    initial: Point2D,
    timestampMs: number,
    smoothingPercent: number,
    responsePriority: StrokeResponsePriority = 'low-latency'
  ) {
    this.prevFiltered = {...initial};
    this.prevRaw = {...initial};
    this.prevTimeMs = timestampMs;
    this.smoothingNorm = clamp(smoothingPercent / 100, 0, 1);
    this.responsePriority = responsePriority;
  }

  private alpha(cutoffHz: number, dtSec: number): number {
    const tau = 1 / (2 * Math.PI * Math.max(0.05, cutoffHz));
    return 1 / (1 + tau / Math.max(0.00025, dtSec));
  }

  public filter(
    raw: Point2D,
    timestampMs: number,
    zoom = 1
  ): {point: Point2D; speedScreenPxPerSec: number; dtSec: number} {
    const rawDeltaMs = timestampMs - this.prevTimeMs;
    const safeDeltaMs =
      rawDeltaMs > 0.25 ? Math.min(rawDeltaMs, 80) : 2.0;
    const dtSec = safeDeltaMs / 1000;
    this.prevTimeMs =
      timestampMs > this.prevTimeMs ? timestampMs : this.prevTimeMs + safeDeltaMs;

    const dxWorld = raw.x - this.prevRaw.x;
    const dyWorld = raw.y - this.prevRaw.y;
    this.prevRaw = {...raw};

    const safeZoom = Math.max(0.1, zoom);
    const velX = (dxWorld * safeZoom) / dtSec;
    const velY = (dyWorld * safeZoom) / dtSec;

    // Smooth derivative slightly to prevent speed spikes on quantized digitizer grids
    const dCutoff = this.responsePriority === 'low-latency' ? 18 : 14;
    const dAlpha = this.alpha(dCutoff, dtSec);
    this.prevVelX = this.prevVelX + (velX - this.prevVelX) * dAlpha;
    this.prevVelY = this.prevVelY + (velY - this.prevVelY) * dAlpha;
    const speedScreenPxPerSec = Math.hypot(this.prevVelX, this.prevVelY);

    if (this.smoothingNorm <= 0.005) {
      this.prevFiltered = {...raw};
      return {point: {...raw}, speedScreenPxPerSec, dtSec};
    }

    const s = this.smoothingNorm;
    let minCutoff: number;
    let beta: number;
    if (this.responsePriority === 'low-latency') {
      // Pen-display optimized: damps slow jitter while snapping immediately on fast movement
      minCutoff = 21 * Math.pow(0.11, s); // ~21Hz at 0% -> ~2.3Hz at 100%
      beta = 0.034 * (1 - 0.42 * s);
    } else {
      minCutoff = 16 * Math.pow(0.085, s); // ~16Hz at 0% -> ~1.36Hz at 100%
      beta = 0.018 * (1 - 0.55 * s);
    }
    const cutoff = minCutoff + beta * speedScreenPxPerSec;

    const a = this.alpha(cutoff, dtSec);
    const fx = this.prevFiltered.x + (raw.x - this.prevFiltered.x) * a;
    const fy = this.prevFiltered.y + (raw.y - this.prevFiltered.y) * a;
    this.prevFiltered = {x: fx, y: fy};

    return {point: {x: fx, y: fy}, speedScreenPxPerSec, dtSec};
  }

  public get current(): Point2D {
    return this.prevFiltered;
  }
}

/**
 * Draws a smooth variable-width capsule (exact tangent polygon + end-cap circles)
 * connecting (x0, y0, r0) to (x1, y1, r1) so ink lines stay razor-crisp with zero scalloping.
 */
export function fillVariableWidthCapsule(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number
): void {
  const rad0 = Math.max(0.25, r0);
  const rad1 = Math.max(0.25, r1);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const d = Math.hypot(dx, dy);

  // If one circle fully contains the other, just draw the larger circle
  if (d <= Math.abs(rad1 - rad0) + 0.02) {
    const cx = rad1 >= rad0 ? x1 : x0;
    const cy = rad1 >= rad0 ? y1 : y0;
    const cr = Math.max(rad0, rad1);
    ctx.beginPath();
    ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  // Exact external tangent angle between two circles of radii rad0 and rad1
  const baseAngle = Math.atan2(dy, dx);
  const sinAlpha = clamp((rad0 - rad1) / d, -0.999, 0.999);
  const offset = Math.acos(sinAlpha);

  const a1 = baseAngle + offset;
  const a2 = baseAngle - offset;

  const p0x = x0 + Math.cos(a1) * rad0;
  const p0y = y0 + Math.sin(a1) * rad0;
  const p1x = x1 + Math.cos(a1) * rad1;
  const p1y = y1 + Math.sin(a1) * rad1;
  const p2x = x1 + Math.cos(a2) * rad1;
  const p2y = y1 + Math.sin(a2) * rad1;
  const p3x = x0 + Math.cos(a2) * rad0;
  const p3y = y0 + Math.sin(a2) * rad0;

  ctx.beginPath();
  ctx.moveTo(p0x, p0y);
  ctx.lineTo(p1x, p1y);
  ctx.arc(x1, y1, rad1, a1, a2, true);
  ctx.lineTo(p3x, p3y);
  ctx.arc(x0, y0, rad0, a2, a1, true);
  ctx.closePath();
  ctx.fill();
}
