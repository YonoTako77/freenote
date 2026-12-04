import {CameraState} from '../types/board';

export const TILE_SIZE = 512;
export const MIN_ZOOM = 0.12;
export const MAX_ZOOM = 12;

export interface Point2D {
  x: number;
  y: number;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function screenToWorld(
  sx: number,
  sy: number,
  vw: number,
  vh: number,
  camera: CameraState
): Point2D {
  const dx = (sx - vw / 2) / camera.zoom;
  const dy = (sy - vh / 2) / camera.zoom;
  const cos = Math.cos(-camera.rotation);
  const sin = Math.sin(-camera.rotation);
  return {
    x: camera.x + dx * cos - dy * sin,
    y: camera.y + dx * sin + dy * cos,
  };
}

export function worldToScreen(
  wx: number,
  wy: number,
  vw: number,
  vh: number,
  camera: CameraState
): Point2D {
  const dx = wx - camera.x;
  const dy = wy - camera.y;
  const cos = Math.cos(camera.rotation);
  const sin = Math.sin(camera.rotation);
  return {
    x: vw / 2 + (dx * cos - dy * sin) * camera.zoom,
    y: vh / 2 + (dx * sin + dy * cos) * camera.zoom,
  };
}

export function getScreenRectWorldCorners(
  x: number,
  y: number,
  w: number,
  h: number,
  vw: number,
  vh: number,
  camera: CameraState
): [Point2D, Point2D, Point2D, Point2D] {
  return [
    screenToWorld(x, y, vw, vh, camera),
    screenToWorld(x + w, y, vw, vh, camera),
    screenToWorld(x + w, y + h, vw, vh, camera),
    screenToWorld(x, y + h, vw, vh, camera),
  ];
}

export function getBoundsOfPoints(points: Point2D[]): WorldBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return {minX, minY, maxX, maxY};
}

export function getVisibleWorldBounds(
  vw: number,
  vh: number,
  camera: CameraState,
  marginScreenPx = 0
): WorldBounds {
  const corners = getScreenRectWorldCorners(
    -marginScreenPx,
    -marginScreenPx,
    vw + marginScreenPx * 2,
    vh + marginScreenPx * 2,
    vw,
    vh,
    camera
  );
  return getBoundsOfPoints(corners);
}

export function getTileRangeForBounds(
  bounds: WorldBounds,
  extraTiles = 0
): {minTx: number; maxTx: number; minTy: number; maxTy: number} {
  return {
    minTx: Math.floor(bounds.minX / TILE_SIZE) - extraTiles,
    maxTx: Math.floor(bounds.maxX / TILE_SIZE) + extraTiles,
    minTy: Math.floor(bounds.minY / TILE_SIZE) - extraTiles,
    maxTy: Math.floor(bounds.maxY / TILE_SIZE) + extraTiles,
  };
}

export function hexToRgb(hex: string): {r: number; g: number; b: number} {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function normalizeAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export interface ViewportInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function computeFitPageCamera(
  vw: number,
  vh: number,
  contentWidth: number,
  contentHeight: number,
  insets: Partial<ViewportInsets> = {}
): CameraState {
  const top = insets.top ?? 24;
  const right = insets.right ?? 24;
  const bottom = insets.bottom ?? 24;
  const left = insets.left ?? 24;

  const availW = Math.max(120, vw - left - right);
  const availH = Math.max(120, vh - top - bottom);
  const zoom = clamp(
    Math.min(availW / contentWidth, availH / contentHeight),
    MIN_ZOOM,
    MAX_ZOOM
  );

  // Offset center slightly if asymmetric insets (e.g. dock on left/bottom, nav bar on top/bottom)
  const shiftScreenX = (left - right) / 2;
  const shiftScreenY = (top - bottom) / 2;

  return {
    x: contentWidth / 2 - shiftScreenX / zoom,
    y: contentHeight / 2 - shiftScreenY / zoom,
    zoom,
    rotation: 0,
  };
}

