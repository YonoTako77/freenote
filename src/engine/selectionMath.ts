import {CameraState, SelectionShape} from '../types/board';
import {
  Point2D,
  WorldBounds,
  getBoundsOfPoints,
  screenToWorld,
  worldToScreen,
} from './cameraMath';

export interface SelectionRegion {
  shape: SelectionShape;
  worldPoints: Point2D[];
  bounds: WorldBounds;
}

export interface SelectionTransform {
  centerX: number;
  centerY: number;
  scaleX: number;
  scaleY: number;
  flipX: boolean;
  flipY: boolean;
  rotation: number; // radians
}

export type TransformHandleId =
  | 'move'
  | 'nw'
  | 'n'
  | 'ne'
  | 'e'
  | 'se'
  | 's'
  | 'sw'
  | 'w'
  | 'rotate';

export interface ScreenBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export interface TransformBoxScreenGeometry {
  corners: {
    nw: Point2D;
    ne: Point2D;
    se: Point2D;
    sw: Point2D;
  };
  edges: {
    n: Point2D;
    e: Point2D;
    s: Point2D;
    w: Point2D;
  };
  center: Point2D;
  rotateHandle: Point2D;
  screenBounds: ScreenBounds;
}

export function boundsIntersect(a: WorldBounds, b: WorldBounds): boolean {
  return (
    a.maxX >= b.minX &&
    a.minX <= b.maxX &&
    a.maxY >= b.minY &&
    a.minY <= b.maxY
  );
}

export function createSelectionRegion(
  shape: SelectionShape,
  worldPoints: Point2D[]
): SelectionRegion | null {
  if (worldPoints.length < 3) return null;
  const bounds = getBoundsOfPoints(worldPoints);
  if (
    !Number.isFinite(bounds.minX) ||
    !Number.isFinite(bounds.minY) ||
    !Number.isFinite(bounds.maxX) ||
    !Number.isFinite(bounds.maxY)
  ) {
    return null;
  }
  if (bounds.maxX - bounds.minX < 1 || bounds.maxY - bounds.minY < 1) {
    return null;
  }
  return {
    shape,
    worldPoints,
    bounds,
  };
}

export function getConstrainedScreenRect(
  start: Point2D,
  end: Point2D,
  constrainEqual: boolean
): {x: number; y: number; w: number; h: number} {
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (constrainEqual) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx >= 0 ? side : -side;
    dy = dy >= 0 ? side : -side;
  }
  const x = Math.min(start.x, start.x + dx);
  const y = Math.min(start.y, start.y + dy);
  const w = Math.abs(dx);
  const h = Math.abs(dy);
  return {x, y, w, h};
}

export function buildRectWorldPolygon(
  startScreen: Point2D,
  endScreen: Point2D,
  vw: number,
  vh: number,
  camera: CameraState,
  constrainSquare = false
): Point2D[] {
  const {x, y, w, h} = getConstrainedScreenRect(
    startScreen,
    endScreen,
    constrainSquare
  );
  return [
    screenToWorld(x, y, vw, vh, camera),
    screenToWorld(x + w, y, vw, vh, camera),
    screenToWorld(x + w, y + h, vw, vh, camera),
    screenToWorld(x, y + h, vw, vh, camera),
  ];
}

export function buildEllipseWorldPolygon(
  startScreen: Point2D,
  endScreen: Point2D,
  vw: number,
  vh: number,
  camera: CameraState,
  constrainCircle = false,
  segments = 96
): Point2D[] {
  const {x, y, w, h} = getConstrainedScreenRect(
    startScreen,
    endScreen,
    constrainCircle
  );
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const rx = w * 0.5;
  const ry = h * 0.5;
  const pts: Point2D[] = new Array(segments);
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const sx = cx + Math.cos(theta) * rx;
    const sy = cy + Math.sin(theta) * ry;
    pts[i] = screenToWorld(sx, sy, vw, vh, camera);
  }
  return pts;
}

export function pointInPolygon(pt: Point2D, polygon: Point2D[]): boolean {
  const n = polygon.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersects =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function getBoundsCenter(bounds: WorldBounds): Point2D {
  return {
    x: (bounds.minX + bounds.maxX) * 0.5,
    y: (bounds.minY + bounds.maxY) * 0.5,
  };
}

export function createIdentityTransform(bounds: WorldBounds): SelectionTransform {
  const c = getBoundsCenter(bounds);
  return {
    centerX: c.x,
    centerY: c.y,
    scaleX: 1,
    scaleY: 1,
    flipX: false,
    flipY: false,
    rotation: 0,
  };
}

export function transformWorldPoint(
  pt: Point2D,
  originCenter: Point2D,
  transform: SelectionTransform
): Point2D {
  const sx = transform.scaleX * (transform.flipX ? -1 : 1);
  const sy = transform.scaleY * (transform.flipY ? -1 : 1);
  const lx = (pt.x - originCenter.x) * sx;
  const ly = (pt.y - originCenter.y) * sy;
  const cos = Math.cos(transform.rotation);
  const sin = Math.sin(transform.rotation);
  return {
    x: transform.centerX + lx * cos - ly * sin,
    y: transform.centerY + lx * sin + ly * cos,
  };
}

export function transformSelectionRegion(
  baseRegion: SelectionRegion,
  originCenter: Point2D,
  transform: SelectionTransform
): SelectionRegion {
  const nextPoints = baseRegion.worldPoints.map((pt) =>
    transformWorldPoint(pt, originCenter, transform)
  );
  return {
    shape: baseRegion.shape,
    worldPoints: nextPoints,
    bounds: getBoundsOfPoints(nextPoints),
  };
}

export function getPolygonScreenPoints(
  worldPoints: Point2D[],
  vw: number,
  vh: number,
  camera: CameraState
): Point2D[] {
  return worldPoints.map((pt) => worldToScreen(pt.x, pt.y, vw, vh, camera));
}

export function getScreenBounds(screenPoints: Point2D[]): ScreenBounds {
  if (screenPoints.length === 0) {
    return {minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0};
  }
  const b = getBoundsOfPoints(screenPoints);
  return {
    minX: b.minX,
    minY: b.minY,
    maxX: b.maxX,
    maxY: b.maxY,
    width: Math.max(0, b.maxX - b.minX),
    height: Math.max(0, b.maxY - b.minY),
  };
}

export function getTransformBoxScreenGeometry(
  sourceBounds: WorldBounds,
  transform: SelectionTransform,
  vw: number,
  vh: number,
  camera: CameraState
): TransformBoxScreenGeometry {
  const halfW = Math.max(1, (sourceBounds.maxX - sourceBounds.minX) * 0.5);
  const halfH = Math.max(1, (sourceBounds.maxY - sourceBounds.minY) * 0.5);

  const localToScreen = (lx: number, ly: number): Point2D => {
    const sx = lx * transform.scaleX;
    const sy = ly * transform.scaleY;
    const cos = Math.cos(transform.rotation);
    const sin = Math.sin(transform.rotation);
    const wx = transform.centerX + sx * cos - sy * sin;
    const wy = transform.centerY + sx * sin + sy * cos;
    return worldToScreen(wx, wy, vw, vh, camera);
  };

  const nw = localToScreen(-halfW, -halfH);
  const ne = localToScreen(halfW, -halfH);
  const se = localToScreen(halfW, halfH);
  const sw = localToScreen(-halfW, halfH);

  const n = {x: (nw.x + ne.x) * 0.5, y: (nw.y + ne.y) * 0.5};
  const e = {x: (ne.x + se.x) * 0.5, y: (ne.y + se.y) * 0.5};
  const s = {x: (se.x + sw.x) * 0.5, y: (se.y + sw.y) * 0.5};
  const w = {x: (sw.x + nw.x) * 0.5, y: (sw.y + nw.y) * 0.5};
  const center = worldToScreen(
    transform.centerX,
    transform.centerY,
    vw,
    vh,
    camera
  );

  // Place rotation knob 30px outward from the top-edge midpoint in screen space
  const upX = n.x - center.x;
  const upY = n.y - center.y;
  const upLen = Math.hypot(upX, upY) || 1;
  const rotateHandle = {
    x: n.x + (upX / upLen) * 30,
    y: n.y + (upY / upLen) * 30,
  };

  const screenBounds = getScreenBounds([nw, ne, se, sw]);

  return {
    corners: {nw, ne, se, sw},
    edges: {n, e, s, w},
    center,
    rotateHandle,
    screenBounds,
  };
}

export function worldDeltaToLocalAxes(
  deltaWorld: Point2D,
  rotationRad: number
): Point2D {
  const cos = Math.cos(-rotationRad);
  const sin = Math.sin(-rotationRad);
  return {
    x: deltaWorld.x * cos - deltaWorld.y * sin,
    y: deltaWorld.x * sin + deltaWorld.y * cos,
  };
}
