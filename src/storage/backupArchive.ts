import {
  BoardGridSettings,
  BoardGridType,
  BoardRecord,
  CameraState,
  DEFAULT_CANVAS_BG,
  DockPosition,
  GlobalPressureSettings,
  LayerConfig,
  LayerId,
  TileRecord,
  ToolBrushProfileMap,
  createDefaultCamera,
  createDefaultGridSettings,
  isSafeLayerId,
  normalizeHistoryLimit,
  normalizeLayersList,
  resolveToolBrushProfileMap,
} from '../types/board';
import {resolveGlobalPressureSettings} from '../engine/strokeDynamics';
import {
  ShortcutMap,
  sanitizeShortcutMap,
} from '../shortcuts/shortcutRegistry';
import {makeTileDbKey} from './boardDb';

const ARCHIVE_MAGIC = 'SHIROBRD';
const ARCHIVE_HEADER_BYTES = 16; // 8 magic + 4 version + 4 manifestLength
const ARCHIVE_FORMAT_VERSION = 1;
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024; // 16 MiB safety cap
const MAX_BOARDS_PER_ARCHIVE = 500;
const MAX_TILES_PER_ARCHIVE = 100_000;
const MAX_SINGLE_TILE_BYTES = 20 * 1024 * 1024; // 20 MiB safety cap per tile

export type BackupScope = 'full' | 'board';
export type BackupImportMode = 'merge' | 'replace';

export interface BackupAppSettings {
  shortcuts: ShortcutMap;
  dockPosition: DockPosition;
  stylusOnlyMode: boolean;
  globalPressure?: GlobalPressureSettings;
  toolBrushProfiles?: ToolBrushProfileMap;
  historyLimit?: number;
}

interface ManifestTileEntry {
  boardIndex: number;
  layerId: LayerId;
  tx: number;
  ty: number;
  byteLength: number;
  mimeType: string;
  updatedAt: number;
}

interface BackupManifestV1 {
  formatVersion: 1;
  scope: BackupScope;
  exportedAt: number;
  boards: BoardRecord[];
  tileEntries: ManifestTileEntry[];
  settings?: BackupAppSettings;
}

export interface BackupPreview {
  scope: BackupScope;
  exportedAt: number;
  boards: BoardRecord[];
  totalTileCount: number;
  fileSizeBytes: number;
  hasSettings: boolean;
  settings?: BackupAppSettings;
  /** Internal validated tile index + byte offset for lazy File.slice extraction */
  _tileEntries: ManifestTileEntry[];
  _dataOffset: number;
}

const VALID_DOCK_POSITIONS: ReadonlySet<DockPosition> = new Set([
  'top',
  'bottom',
  'left',
  'right',
]);

function isSafeHexColor(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value.trim())
  );
}

function isSafeThumbnailDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 1_500_000 &&
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
  );
}

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeCamera(raw: unknown): CameraState {
  const def = createDefaultCamera();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  return {
    x: clampFinite(obj.x, -1_000_000, 1_000_000, def.x),
    y: clampFinite(obj.y, -1_000_000, 1_000_000, def.y),
    zoom: clampFinite(obj.zoom, 0.1, 12, def.zoom),
    rotation: clampFinite(obj.rotation, -Math.PI * 4, Math.PI * 4, def.rotation),
  };
}

function sanitizeLayers(raw: unknown): LayerConfig[] {
  return normalizeLayersList(raw);
}

function sanitizeGridSettings(raw: unknown): BoardGridSettings {
  const def = createDefaultGridSettings();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  const type: BoardGridType =
    obj.type === 'grid' || obj.type === 'ruled' || obj.type === 'dot'
      ? obj.type
      : def.type;
  return {
    visible: typeof obj.visible === 'boolean' ? obj.visible : def.visible,
    type,
    color: isSafeHexColor(obj.color) ? obj.color.trim() : def.color,
    opacity: clampFinite(obj.opacity, 0.05, 1, def.opacity),
    spacing: Math.round(clampFinite(obj.spacing, 16, 160, def.spacing)),
  };
}

function sanitizeBoard(raw: unknown, index: number): BoardRecord {
  if (!raw || typeof raw !== 'object') {
    throw new Error('バックアップ内のボード情報が破損しています');
  }
  const obj = raw as Record<string, unknown>;
  const now = Date.now();
  const id =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id.trim().slice(0, 128)
      : `board-imported-${now}-${index}`;
  const title =
    typeof obj.title === 'string' && obj.title.trim().length > 0
      ? obj.title.trim().slice(0, 40)
      : `ボード ${index + 1}`;
  const createdAt = clampFinite(obj.createdAt, 0, now + 86_400_000 * 365, now);
  const updatedAt = clampFinite(obj.updatedAt, 0, now + 86_400_000 * 365, now);

  const board: BoardRecord = {
    id,
    title,
    createdAt,
    updatedAt,
    camera: sanitizeCamera(obj.camera),
    backgroundColor: isSafeHexColor(obj.backgroundColor)
      ? obj.backgroundColor.trim()
      : DEFAULT_CANVAS_BG,
    grid: sanitizeGridSettings(obj.grid),
    layers: sanitizeLayers(obj.layers),
  };

  if (isSafeThumbnailDataUrl(obj.thumbnailDataUrl)) {
    board.thumbnailDataUrl = obj.thumbnailDataUrl;
  }

  return board;
}

function sanitizeSettings(raw: unknown): BackupAppSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const dockPos =
    typeof obj.dockPosition === 'string' &&
    VALID_DOCK_POSITIONS.has(obj.dockPosition as DockPosition)
      ? (obj.dockPosition as DockPosition)
      : 'bottom';

  const settings: BackupAppSettings = {
    shortcuts: sanitizeShortcutMap(obj.shortcuts),
    dockPosition: dockPos,
    stylusOnlyMode: Boolean(obj.stylusOnlyMode),
  };
  if (obj.globalPressure && typeof obj.globalPressure === 'object') {
    settings.globalPressure = resolveGlobalPressureSettings(
      obj.globalPressure as Partial<GlobalPressureSettings>
    );
  }
  if (obj.toolBrushProfiles && typeof obj.toolBrushProfiles === 'object') {
    settings.toolBrushProfiles = resolveToolBrushProfileMap(
      obj.toolBrushProfiles as Partial<ToolBrushProfileMap>
    );
  }
  if (typeof obj.historyLimit === 'number' && Number.isFinite(obj.historyLimit)) {
    settings.historyLimit = normalizeHistoryLimit(obj.historyLimit);
  }
  return settings;
}

function generateFreshBoardId(index: number): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `board-${Date.now()}-${index}-${rand}`;
}

/**
 * Pack boards, raw PNG tile blobs, and optional app settings into a compact
 * zero-dependency `.shiroboard` v1 binary archive without base64 bloat.
 */
export function packBackupArchive(options: {
  scope: BackupScope;
  boards: BoardRecord[];
  tiles: TileRecord[];
  settings?: BackupAppSettings;
}): Blob {
  const {scope, boards, tiles, settings} = options;
  const boardIndexById = new Map<string, number>();
  boards.forEach((b, idx) => boardIndexById.set(b.id, idx));

  const tileEntries: ManifestTileEntry[] = [];
  const tileBlobs: Blob[] = [];

  for (const tile of tiles) {
    const boardIndex = boardIndexById.get(tile.boardId);
    if (boardIndex === undefined) continue;
    if (!tile.blob || tile.blob.size <= 0) continue;

    tileEntries.push({
      boardIndex,
      layerId: tile.layerId,
      tx: tile.tx,
      ty: tile.ty,
      byteLength: tile.blob.size,
      mimeType: tile.blob.type || 'image/png',
      updatedAt: tile.updatedAt || Date.now(),
    });
    tileBlobs.push(tile.blob);
  }

  const manifest: BackupManifestV1 = {
    formatVersion: ARCHIVE_FORMAT_VERSION,
    scope,
    exportedAt: Date.now(),
    boards,
    tileEntries,
    ...(scope === 'full' && settings ? {settings} : {}),
  };

  const encoder = new TextEncoder();
  const manifestBytes = encoder.encode(JSON.stringify(manifest));

  const header = new Uint8Array(ARCHIVE_HEADER_BYTES);
  for (let i = 0; i < ARCHIVE_MAGIC.length; i++) {
    header[i] = ARCHIVE_MAGIC.charCodeAt(i);
  }
  const view = new DataView(header.buffer);
  view.setUint32(8, ARCHIVE_FORMAT_VERSION, true);
  view.setUint32(12, manifestBytes.byteLength, true);

  return new Blob([header, manifestBytes, ...tileBlobs], {
    type: 'application/octet-stream',
  });
}

/**
 * Inspect and strictly validate a `.shiroboard` archive before touching IndexedDB.
 * Reads only the header and JSON manifest into memory; tile payloads remain untouched
 * until `prepareImportRecords` lazily slices them.
 */
export async function inspectBackupArchive(file: File): Promise<BackupPreview> {
  if (!file || file.size < ARCHIVE_HEADER_BYTES) {
    throw new Error(
      'ShiroBoard のバックアップファイルではありません（ファイルサイズが不足しています）'
    );
  }

  const headerBuf = await file.slice(0, ARCHIVE_HEADER_BYTES).arrayBuffer();
  const headerBytes = new Uint8Array(headerBuf);
  let magic = '';
  for (let i = 0; i < ARCHIVE_MAGIC.length; i++) {
    magic += String.fromCharCode(headerBytes[i]);
  }
  if (magic !== ARCHIVE_MAGIC) {
    throw new Error(
      '非対応のファイル形式です。ShiroBoard で書き出した .shiroboard ファイルを選択してください'
    );
  }

  const headerView = new DataView(headerBuf);
  const version = headerView.getUint32(8, true);
  if (version !== ARCHIVE_FORMAT_VERSION) {
    throw new Error(
      `このバックアップの形式バージョン（v${version}）は現在のアプリでは読み込めません`
    );
  }

  const manifestLen = headerView.getUint32(12, true);
  if (
    manifestLen <= 0 ||
    manifestLen > MAX_MANIFEST_BYTES ||
    ARCHIVE_HEADER_BYTES + manifestLen > file.size
  ) {
    throw new Error(
      'バックアップファイルのヘッダ情報が破損しているか、途中で途切れています'
    );
  }

  const manifestBuf = await file
    .slice(ARCHIVE_HEADER_BYTES, ARCHIVE_HEADER_BYTES + manifestLen)
    .arrayBuffer();
  const manifestText = new TextDecoder('utf-8', {fatal: true}).decode(
    manifestBuf
  );

  let parsed: unknown;
  try {
    parsed = JSON.parse(manifestText);
  } catch {
    throw new Error('バックアップ内のメタデータを解析できませんでした');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('バックアップの構造が不正です');
  }

  const rawManifest = parsed as Record<string, unknown>;
  if (rawManifest.formatVersion !== ARCHIVE_FORMAT_VERSION) {
    throw new Error('バックアップの形式バージョンが一致しません');
  }

  const scope: BackupScope =
    rawManifest.scope === 'board' ? 'board' : 'full';

  if (
    !Array.isArray(rawManifest.boards) ||
    rawManifest.boards.length === 0 ||
    rawManifest.boards.length > MAX_BOARDS_PER_ARCHIVE
  ) {
    throw new Error('読み込めるボードデータが含まれていません');
  }

  const boards = rawManifest.boards.map((b, idx) => sanitizeBoard(b, idx));

  if (
    !Array.isArray(rawManifest.tileEntries) ||
    rawManifest.tileEntries.length > MAX_TILES_PER_ARCHIVE
  ) {
    throw new Error('バックアップ内のタイル索引が不正です');
  }

  const validatedEntries: ManifestTileEntry[] = [];
  let totalPayloadBytes = 0;

  for (const rawEntry of rawManifest.tileEntries) {
    if (!rawEntry || typeof rawEntry !== 'object') {
      throw new Error('タイル索引に破損した項目が含まれています');
    }
    const entry = rawEntry as Record<string, unknown>;
    const boardIndex = entry.boardIndex;
    const layerId = entry.layerId;
    const tx = entry.tx;
    const ty = entry.ty;
    const byteLength = entry.byteLength;

    if (
      typeof boardIndex !== 'number' ||
      !Number.isInteger(boardIndex) ||
      boardIndex < 0 ||
      boardIndex >= boards.length
    ) {
      throw new Error('タイル索引のボード参照が不正です');
    }
    if (
      !isSafeLayerId(layerId) ||
      !boards[boardIndex].layers.some((l) => l.id === layerId)
    ) {
      throw new Error('タイル索引のレイヤーIDが不正です');
    }
    if (
      typeof tx !== 'number' ||
      !Number.isInteger(tx) ||
      typeof ty !== 'number' ||
      !Number.isInteger(ty)
    ) {
      throw new Error('タイル座標が不正です');
    }
    if (
      typeof byteLength !== 'number' ||
      !Number.isInteger(byteLength) ||
      byteLength <= 0 ||
      byteLength > MAX_SINGLE_TILE_BYTES
    ) {
      throw new Error('タイルデータサイズが不正です');
    }

    const mimeType =
      typeof entry.mimeType === 'string' &&
      /^image\/(png|webp|jpeg)$/.test(entry.mimeType)
        ? entry.mimeType
        : 'image/png';

    totalPayloadBytes += byteLength;
    validatedEntries.push({
      boardIndex,
      layerId: layerId as LayerId,
      tx,
      ty,
      byteLength,
      mimeType,
      updatedAt: clampFinite(entry.updatedAt, 0, Date.now() + 86_400_000, Date.now()),
    });
  }

  const expectedFileSize = ARCHIVE_HEADER_BYTES + manifestLen + totalPayloadBytes;
  if (expectedFileSize !== file.size) {
    throw new Error(
      'バックアップファイルのサイズが一致しません（転送中に破損した可能性があります）'
    );
  }

  const exportedAt = clampFinite(
    rawManifest.exportedAt,
    0,
    Date.now() + 86_400_000 * 365,
    file.lastModified || Date.now()
  );

  const settings =
    scope === 'full' ? sanitizeSettings(rawManifest.settings) : undefined;

  return {
    scope,
    exportedAt,
    boards,
    totalTileCount: validatedEntries.length,
    fileSizeBytes: file.size,
    hasSettings: Boolean(settings),
    settings,
    _tileEntries: validatedEntries,
    _dataOffset: ARCHIVE_HEADER_BYTES + manifestLen,
  };
}

/**
 * Lazily slice tile PNG payloads from the File into IndexedDB-ready BoardRecord[]
 * and TileRecord[] arrays. Remaps IDs on 'merge' so existing boards are never overwritten.
 */
export function prepareImportRecords(
  file: File,
  preview: BackupPreview,
  mode: BackupImportMode
): {boards: BoardRecord[]; tiles: TileRecord[]} {
  const seenIds = new Set<string>();
  const finalBoards: BoardRecord[] = preview.boards.map((board, index) => {
    let targetId =
      mode === 'merge' ? generateFreshBoardId(index) : board.id;
    if (seenIds.has(targetId)) {
      targetId = generateFreshBoardId(index);
    }
    seenIds.add(targetId);

    return {
      ...board,
      id: targetId,
      camera: {...board.camera},
      layers: board.layers.map((l) => ({...l})) as BoardRecord['layers'],
    };
  });

  const finalTiles: TileRecord[] = [];
  let cursor = preview._dataOffset;

  for (const entry of preview._tileEntries) {
    const board = finalBoards[entry.boardIndex];
    const sliceEnd = cursor + entry.byteLength;
    const blob = file.slice(cursor, sliceEnd, entry.mimeType);
    cursor = sliceEnd;

    finalTiles.push({
      key: makeTileDbKey(board.id, entry.layerId, entry.tx, entry.ty),
      boardId: board.id,
      layerId: entry.layerId,
      tx: entry.tx,
      ty: entry.ty,
      blob,
      updatedAt: entry.updatedAt,
    });
  }

  return {boards: finalBoards, tiles: finalTiles};
}

export function buildBackupFilename(
  scope: BackupScope,
  boardTitle?: string
): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');

  if (scope === 'board') {
    const safeTitle =
      (boardTitle ?? 'board')
        .replace(/[\\/:*?"<>|]/g, '_')
        .trim()
        .slice(0, 32) || 'board';
    return `${safeTitle}-${yyyy}${mm}${dd}.shiroboard`;
  }
  return `shiroboard-backup-${yyyy}${mm}${dd}-${hh}${min}.shiroboard`;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
