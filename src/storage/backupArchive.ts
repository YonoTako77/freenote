import {
  DockPosition,
  GlobalPressureSettings,
  LayerId,
  NotebookRecord,
  PAGE_TILE_COLS,
  PAGE_TILE_ROWS,
  PageRecord,
  PageTileRecord,
  ToolBrushProfileMap,
  isSafeLayerId,
  normalizeHistoryLimit,
  normalizeNotebookRecord,
  normalizePageRecord,
  resolveToolBrushProfileMap,
} from '../types/board';
import {
  ShortcutMap,
  sanitizeShortcutMap,
} from '../shortcuts/shortcutRegistry';
import {resolveGlobalPressureSettings} from '../engine/strokeDynamics';
import {
  listNotebookPages,
  listNotebooks,
  loadAllPages,
  loadAllTiles,
  loadNotebookTiles,
  makePageTileDbKey,
} from './noteDb';

// 8-byte ASCII magic header identifying a ShiroNote binary archive
const ARCHIVE_MAGIC = 'SHIRONOT';
const ARCHIVE_VERSION = 1;

// Security limits against malformed or zip-bomb-style crafted backup files
const MAX_MANIFEST_BYTES = 64 * 1024 * 1024; // 64 MB
const MAX_NOTEBOOKS_IN_ARCHIVE = 500;
const MAX_PAGES_IN_ARCHIVE = 25_000;
const MAX_TILES_IN_ARCHIVE = 300_000;
const MAX_SINGLE_TILE_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_TILE_MIME_TYPES = new Set([
  'image/png',
  'image/webp',
  'image/jpeg',
]);

export type BackupScope = 'full' | 'notebook';
export type RestoreMode = 'merge' | 'replace';

export interface BackupSettingsPayload {
  dockPosition?: DockPosition;
  shortcuts?: ShortcutMap;
  globalPressure?: GlobalPressureSettings;
  toolBrushProfiles?: ToolBrushProfileMap;
  historyLimit?: number;
  stylusOnly?: boolean;
}

interface ArchiveTileEntry {
  notebookIndex: number;
  pageIndex: number;
  layerId: LayerId;
  tx: number;
  ty: number;
  byteLength: number;
  mimeType: string;
  updatedAt: number;
}

interface ArchiveManifest {
  format: 'shironote-archive';
  version: number;
  scope: BackupScope;
  exportedAt: number;
  appName: string;
  notebooks: NotebookRecord[];
  pages: PageRecord[];
  tileEntries: ArchiveTileEntry[];
  settings?: BackupSettingsPayload;
}

export interface BackupArchiveInspection {
  scope: BackupScope;
  exportedAt: number;
  notebookCount: number;
  pageCount: number;
  tileCount: number;
  totalBytes: number;
  notebookTitles: string[];
  hasSettings: boolean;
}

export interface ExportArchiveResult {
  blob: Blob;
  filename: string;
  notebookCount: number;
  pageCount: number;
  tileCount: number;
  totalBytes: number;
}

export interface ExtractedArchiveData {
  notebooks: NotebookRecord[];
  pages: PageRecord[];
  tiles: PageTileRecord[];
  settings?: BackupSettingsPayload;
  scope: BackupScope;
  exportedAt: number;
}

function sanitizeDockPosition(raw: unknown): DockPosition | undefined {
  if (raw === 'top' || raw === 'bottom' || raw === 'left' || raw === 'right') {
    return raw;
  }
  return undefined;
}

function sanitizeSettingsPayload(
  raw: unknown
): BackupSettingsPayload | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const out: BackupSettingsPayload = {};

  const dock = sanitizeDockPosition(obj.dockPosition);
  if (dock) out.dockPosition = dock;

  if (obj.shortcuts && typeof obj.shortcuts === 'object') {
    out.shortcuts = sanitizeShortcutMap(obj.shortcuts);
  }
  if (obj.globalPressure && typeof obj.globalPressure === 'object') {
    out.globalPressure = resolveGlobalPressureSettings(obj.globalPressure);
  }
  if (obj.toolBrushProfiles && typeof obj.toolBrushProfiles === 'object') {
    out.toolBrushProfiles = resolveToolBrushProfileMap(
      obj.toolBrushProfiles as Partial<ToolBrushProfileMap>
    );
  }
  if (typeof obj.historyLimit === 'number') {
    out.historyLimit = normalizeHistoryLimit(obj.historyLimit);
  }
  if (typeof obj.stylusOnly === 'boolean') {
    out.stylusOnly = obj.stylusOnly;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function buildSafeFilename(scope: BackupScope, notebookTitle?: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate()
  )}-${pad(now.getHours())}${pad(now.getMinutes())}`;

  if (scope === 'notebook' && notebookTitle) {
    const clean = notebookTitle
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 32);
    return `shironote-${clean || 'notebook'}-${stamp}.shironote`;
  }
  return `shironote-backup-${stamp}.shironote`;
}

/**
 * Exports all notebooks (or a single notebook) + all pages + all tiles + app settings
 * into a single self-contained `.shironote` binary archive.
 */
export async function exportBackupArchive(options: {
  scope: BackupScope;
  targetNotebookId?: string;
  includeSettings: boolean;
  settings?: BackupSettingsPayload;
}): Promise<ExportArchiveResult> {
  let notebooks: NotebookRecord[] = [];
  let pages: PageRecord[] = [];
  let tiles: PageTileRecord[] = [];

  if (options.scope === 'notebook' && options.targetNotebookId) {
    const allNotebooks = await listNotebooks();
    const target = allNotebooks.find((n) => n.id === options.targetNotebookId);
    if (!target) {
      throw new Error('書き出し対象のノートが見つかりませんでした。');
    }
    notebooks = [target];
    pages = await listNotebookPages(target.id);
    tiles = await loadNotebookTiles(target.id);
  } else {
    notebooks = await listNotebooks();
    pages = await loadAllPages();
    tiles = await loadAllTiles();
  }

  const notebookIndexById = new Map<string, number>();
  notebooks.forEach((nb, idx) => notebookIndexById.set(nb.id, idx));

  // Keep only pages belonging to exported notebooks
  const exportedPages = pages.filter((p) => notebookIndexById.has(p.notebookId));
  const pageIndexById = new Map<string, number>();
  exportedPages.forEach((p, idx) => pageIndexById.set(p.id, idx));

  const tileEntries: ArchiveTileEntry[] = [];
  const tileBlobs: Blob[] = [];

  for (const tile of tiles) {
    const notebookIndex = notebookIndexById.get(tile.notebookId);
    const pageIndex = pageIndexById.get(tile.pageId);
    if (notebookIndex === undefined || pageIndex === undefined) continue;
    if (!tile.blob || tile.blob.size <= 0) continue;

    tileEntries.push({
      notebookIndex,
      pageIndex,
      layerId: tile.layerId,
      tx: tile.tx,
      ty: tile.ty,
      byteLength: tile.blob.size,
      mimeType: tile.blob.type || 'image/png',
      updatedAt: tile.updatedAt || Date.now(),
    });
    tileBlobs.push(tile.blob);
  }

  const manifest: ArchiveManifest = {
    format: 'shironote-archive',
    version: ARCHIVE_VERSION,
    scope: options.scope,
    exportedAt: Date.now(),
    appName: 'ShiroNote',
    notebooks,
    pages: exportedPages,
    tileEntries,
    settings: options.includeSettings ? options.settings : undefined,
  };

  const encoder = new TextEncoder();
  const magicBytes = encoder.encode(ARCHIVE_MAGIC);
  const manifestBytes = encoder.encode(JSON.stringify(manifest));

  const lengthBuf = new ArrayBuffer(4);
  new DataView(lengthBuf).setUint32(0, manifestBytes.byteLength, false);

  const blob = new Blob(
    [magicBytes, new Uint8Array(lengthBuf), manifestBytes, ...tileBlobs],
    {type: 'application/octet-stream'}
  );

  return {
    blob,
    filename: buildSafeFilename(options.scope, notebooks[0]?.title),
    notebookCount: notebooks.length,
    pageCount: exportedPages.length,
    tileCount: tileEntries.length,
    totalBytes: blob.size,
  };
}

async function readAndValidateManifest(file: File): Promise<{
  manifest: ArchiveManifest;
  dataOffset: number;
}> {
  if (file.size < 12) {
    throw new Error(
      'ファイルサイズが小さすぎます。有効な .shironote バックアップファイルを選択してください。'
    );
  }

  const headerBuf = await file.slice(0, 12).arrayBuffer();
  const magicText = new TextDecoder().decode(new Uint8Array(headerBuf, 0, 8));
  if (magicText !== ARCHIVE_MAGIC) {
    throw new Error(
      'ShiroNote のバックアップ形式ではありません（拡張子 .shironote のファイルを選択してください）。'
    );
  }

  const manifestLen = new DataView(headerBuf).getUint32(8, false);
  if (
    manifestLen <= 0 ||
    manifestLen > MAX_MANIFEST_BYTES ||
    12 + manifestLen > file.size
  ) {
    throw new Error('バックアップファイルのヘッダが破損しています。');
  }

  const manifestBuf = await file.slice(12, 12 + manifestLen).arrayBuffer();
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(manifestBuf));
  } catch {
    throw new Error('バックアップファイル内のJSONデータが破損しています。');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('バックアップファイルの構造が不正です。');
  }

  const m = parsed as Partial<ArchiveManifest>;
  if (m.format !== 'shironote-archive') {
    throw new Error('未対応のバックアップフォーマットです。');
  }
  if (typeof m.version !== 'number' || m.version > ARCHIVE_VERSION) {
    throw new Error(
      'より新しいバージョンの ShiroNote で作成されたバックアップです。アプリを更新してから読み込んでください。'
    );
  }
  if (!Array.isArray(m.notebooks) || m.notebooks.length === 0) {
    throw new Error('バックアップ内にノートデータが含まれていません。');
  }
  if (m.notebooks.length > MAX_NOTEBOOKS_IN_ARCHIVE) {
    throw new Error('ノート数が上限を超えているため読み込めません。');
  }
  if (!Array.isArray(m.pages) || m.pages.length > MAX_PAGES_IN_ARCHIVE) {
    throw new Error('ページデータが不正、または上限を超えています。');
  }
  if (
    !Array.isArray(m.tileEntries) ||
    m.tileEntries.length > MAX_TILES_IN_ARCHIVE
  ) {
    throw new Error('タイルデータが不正、または上限を超えています。');
  }

  // Validate tile offsets sum cleanly within file size
  let expectedCursor = 12 + manifestLen;
  for (let i = 0; i < m.tileEntries.length; i++) {
    const entry = m.tileEntries[i];
    if (
      !entry ||
      typeof entry !== 'object' ||
      !Number.isInteger(entry.notebookIndex) ||
      entry.notebookIndex < 0 ||
      entry.notebookIndex >= m.notebooks.length ||
      !Number.isInteger(entry.pageIndex) ||
      entry.pageIndex < 0 ||
      entry.pageIndex >= m.pages.length ||
      !isSafeLayerId(entry.layerId) ||
      !Number.isInteger(entry.tx) ||
      !Number.isInteger(entry.ty) ||
      entry.tx < 0 ||
      entry.tx >= PAGE_TILE_COLS ||
      entry.ty < 0 ||
      entry.ty >= PAGE_TILE_ROWS ||
      !Number.isInteger(entry.byteLength) ||
      entry.byteLength <= 0 ||
      entry.byteLength > MAX_SINGLE_TILE_BYTES
    ) {
      throw new Error(
        `バックアップ内の描画データ（#${i + 1}）が破損または不正です。`
      );
    }
    expectedCursor += entry.byteLength;
    if (expectedCursor > file.size) {
      throw new Error(
        'バックアップファイルが途中で切れています。再度書き出してお試しください。'
      );
    }
  }

  return {
    manifest: m as ArchiveManifest,
    dataOffset: 12 + manifestLen,
  };
}

export async function inspectBackupArchive(
  file: File
): Promise<BackupArchiveInspection> {
  const {manifest} = await readAndValidateManifest(file);
  const sanitizedSettings = sanitizeSettingsPayload(manifest.settings);

  return {
    scope: manifest.scope === 'notebook' ? 'notebook' : 'full',
    exportedAt:
      typeof manifest.exportedAt === 'number' &&
      Number.isFinite(manifest.exportedAt)
        ? manifest.exportedAt
        : file.lastModified,
    notebookCount: manifest.notebooks.length,
    pageCount: manifest.pages.length,
    tileCount: manifest.tileEntries.length,
    totalBytes: file.size,
    notebookTitles: manifest.notebooks.map((nb, i) =>
      typeof nb?.title === 'string' && nb.title.trim().length > 0
        ? nb.title.trim()
        : `無題ノート ${i + 1}`
    ),
    hasSettings: Boolean(sanitizedSettings),
  };
}

export async function extractBackupArchiveData(
  file: File,
  mode: RestoreMode,
  existingNotebookIds: ReadonlySet<string>,
  existingPageIds: ReadonlySet<string>
): Promise<ExtractedArchiveData> {
  const {manifest, dataOffset} = await readAndValidateManifest(file);
  const now = Date.now();

  const usedNotebookIds = new Set<string>(
    mode === 'merge' ? existingNotebookIds : []
  );
  const usedPageIds = new Set<string>(mode === 'merge' ? existingPageIds : []);

  // 1) Remap notebook IDs
  const oldNbIdByIndex: string[] = [];
  const newNbIdByIndex: string[] = [];
  const oldToNewNbId = new Map<string, string>();
  const rawNormalizedNotebooks: NotebookRecord[] = [];

  for (let i = 0; i < manifest.notebooks.length; i++) {
    const nb = normalizeNotebookRecord(manifest.notebooks[i]);
    const origId = nb.id;
    let nextId = origId;
    if (usedNotebookIds.has(nextId)) {
      nextId = `nb-${now}-${i.toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;
    }
    usedNotebookIds.add(nextId);
    oldNbIdByIndex.push(origId);
    newNbIdByIndex.push(nextId);
    oldToNewNbId.set(origId, nextId);
    rawNormalizedNotebooks.push({...nb, id: nextId});
  }

  // 2) Remap page IDs
  const newPageIdByIndex: string[] = [];
  const oldToNewPageId = new Map<string, string>();
  const extractedPages: PageRecord[] = [];

  for (let i = 0; i < manifest.pages.length; i++) {
    const rawPage = manifest.pages[i];
    const mappedNotebookId =
      oldToNewNbId.get(rawPage?.notebookId ?? '') ?? newNbIdByIndex[0];
    const page = normalizePageRecord(rawPage, mappedNotebookId);
    const origPageId = page.id;
    let nextPageId = origPageId;
    if (usedPageIds.has(nextPageId)) {
      nextPageId = `page-${now}-${i.toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 6)}`;
    }
    usedPageIds.add(nextPageId);
    newPageIdByIndex.push(nextPageId);
    oldToNewPageId.set(origPageId, nextPageId);
    extractedPages.push({
      ...page,
      id: nextPageId,
      notebookId: mappedNotebookId,
    });
  }

  // 3) Finalize notebooks with remapped pageIds and lastOpenedPageId
  const extractedNotebooks: NotebookRecord[] = rawNormalizedNotebooks.map(
    (nb) => {
      const pagesForNb = extractedPages.filter((p) => p.notebookId === nb.id);
      const validIds = new Set(pagesForNb.map((p) => p.id));
      const remappedOrder = nb.pageIds
        .map((oldId) => oldToNewPageId.get(oldId))
        .filter((id): id is string => Boolean(id && validIds.has(id)));

      // Include any pages belonging to this notebook not explicitly listed in pageIds
      for (const p of pagesForNb) {
        if (!remappedOrder.includes(p.id)) {
          remappedOrder.push(p.id);
        }
      }

      const mappedLast = oldToNewPageId.get(nb.lastOpenedPageId);
      const lastOpenedPageId =
        mappedLast && remappedOrder.includes(mappedLast)
          ? mappedLast
          : remappedOrder[0] ?? '';

      return {
        ...nb,
        pageIds: remappedOrder,
        lastOpenedPageId,
      };
    }
  );

  // 4) Extract tile blobs lazily via File.slice
  const extractedTiles: PageTileRecord[] = [];
  let cursor = dataOffset;

  for (const entry of manifest.tileEntries) {
    const notebookId = newNbIdByIndex[entry.notebookIndex];
    const pageId = newPageIdByIndex[entry.pageIndex];
    const safeMime = ALLOWED_TILE_MIME_TYPES.has(entry.mimeType)
      ? entry.mimeType
      : 'image/png';
    const tileBlob = file.slice(cursor, cursor + entry.byteLength, safeMime);
    cursor += entry.byteLength;

    extractedTiles.push({
      key: makePageTileDbKey(
        notebookId,
        pageId,
        entry.layerId,
        entry.tx,
        entry.ty
      ),
      notebookId,
      pageId,
      layerId: entry.layerId,
      tx: entry.tx,
      ty: entry.ty,
      blob: tileBlob,
      updatedAt:
        typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
          ? entry.updatedAt
          : now,
    });
  }

  return {
    notebooks: extractedNotebooks,
    pages: extractedPages,
    tiles: extractedTiles,
    settings: sanitizeSettingsPayload(manifest.settings),
    scope: manifest.scope === 'notebook' ? 'notebook' : 'full',
    exportedAt:
      typeof manifest.exportedAt === 'number' &&
      Number.isFinite(manifest.exportedAt)
        ? manifest.exportedAt
        : file.lastModified,
  };
}
