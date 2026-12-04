import {
  BoardRecord,
  DEFAULT_CANVAS_BG,
  LayerId,
  TileRecord,
  createDefaultCamera,
  createNewBoard,
  normalizeLayersList,
} from '../types/board';

const DB_NAME = 'shiroboard-offline-db';
const DB_VERSION = 1;
const STORE_BOARDS = 'boards';
const STORE_TILES = 'tiles';

// Fallback memory store if IndexedDB is blocked in a restricted environment
const memoryBoards = new Map<string, BoardRecord>();
const memoryTiles = new Map<string, TileRecord>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_BOARDS)) {
          const boardStore = db.createObjectStore(STORE_BOARDS, {keyPath: 'id'});
          boardStore.createIndex('updatedAt', 'updatedAt', {unique: false});
        }
        if (!db.objectStoreNames.contains(STORE_TILES)) {
          const tileStore = db.createObjectStore(STORE_TILES, {keyPath: 'key'});
          tileStore.createIndex('boardId', 'boardId', {unique: false});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export function makeTileDbKey(
  boardId: string,
  layerId: LayerId,
  tx: number,
  ty: number
): string {
  return `${boardId}:${layerId}:${tx}:${ty}`;
}

export async function listBoards(): Promise<BoardRecord[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryBoards.values()).sort(
      (a, b) => b.updatedAt - a.updatedAt
    );
  }

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_BOARDS, 'readonly');
    const store = tx.objectStore(STORE_BOARDS);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as BoardRecord[]).map(normalizeBoardRecord);
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(items);
    };
    req.onerror = () => resolve([]);
  });
}

function normalizeBoardRecord(board: BoardRecord): BoardRecord {
  return {
    ...board,
    camera: board.camera ?? createDefaultCamera(),
    backgroundColor:
      typeof board.backgroundColor === 'string' &&
      board.backgroundColor.trim().length > 0
        ? board.backgroundColor
        : DEFAULT_CANVAS_BG,
    layers: normalizeLayersList(board.layers),
  };
}

export async function saveBoard(board: BoardRecord): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryBoards.set(board.id, board);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_BOARDS, 'readwrite');
    tx.objectStore(STORE_BOARDS).put(board);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteBoard(boardId: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryBoards.delete(boardId);
    for (const [key, tile] of memoryTiles.entries()) {
      if (tile.boardId === boardId) memoryTiles.delete(key);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_BOARDS, STORE_TILES], 'readwrite');
    tx.objectStore(STORE_BOARDS).delete(boardId);

    const tileStore = tx.objectStore(STORE_TILES);
    const idx = tileStore.index('boardId');
    const cursorReq = idx.openCursor(IDBKeyRange.only(boardId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteBoardLayerTiles(
  boardId: string,
  layerId: LayerId
): Promise<void> {
  const db = await openDb();
  if (!db) {
    for (const [key, tile] of memoryTiles.entries()) {
      if (tile.boardId === boardId && tile.layerId === layerId) {
        memoryTiles.delete(key);
      }
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readwrite');
    const tileStore = tx.objectStore(STORE_TILES);
    const idx = tileStore.index('boardId');
    const cursorReq = idx.openCursor(IDBKeyRange.only(boardId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        const rec = cursor.value as TileRecord;
        if (rec.layerId === layerId) {
          cursor.delete();
        }
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadBoardTiles(boardId: string): Promise<TileRecord[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryTiles.values()).filter(
      (t) => t.boardId === boardId
    );
  }

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_TILES, 'readonly');
    const idx = tx.objectStore(STORE_TILES).index('boardId');
    const req = idx.getAll(IDBKeyRange.only(boardId));
    req.onsuccess = () => resolve(req.result as TileRecord[]);
    req.onerror = () => resolve([]);
  });
}

export async function saveTilesBatch(
  tilesToSave: TileRecord[],
  keysToDelete: string[]
): Promise<void> {
  if (tilesToSave.length === 0 && keysToDelete.length === 0) return;

  const db = await openDb();
  if (!db) {
    for (const tile of tilesToSave) {
      memoryTiles.set(tile.key, tile);
    }
    for (const key of keysToDelete) {
      memoryTiles.delete(key);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readwrite');
    const store = tx.objectStore(STORE_TILES);
    for (const tile of tilesToSave) {
      store.put(tile);
    }
    for (const key of keysToDelete) {
      store.delete(key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function duplicateBoard(
  sourceBoard: BoardRecord,
  newTitle: string
): Promise<BoardRecord> {
  const cloned = createNewBoard(newTitle);
  cloned.camera = {...sourceBoard.camera};
  cloned.backgroundColor = sourceBoard.backgroundColor ?? DEFAULT_CANVAS_BG;
  cloned.layers = sourceBoard.layers.map((l) => ({...l})) as BoardRecord['layers'];
  cloned.thumbnailDataUrl = sourceBoard.thumbnailDataUrl;

  const sourceTiles = await loadBoardTiles(sourceBoard.id);
  const newTiles: TileRecord[] = sourceTiles.map((tile) => ({
    ...tile,
    boardId: cloned.id,
    key: makeTileDbKey(cloned.id, tile.layerId, tile.tx, tile.ty),
    updatedAt: Date.now(),
  }));

  await saveBoard(cloned);
  await saveTilesBatch(newTiles, []);
  return cloned;
}

export async function loadAllTiles(): Promise<TileRecord[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryTiles.values());
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readonly');
    const req = tx.objectStore(STORE_TILES).getAll();
    req.onsuccess = () => resolve(req.result as TileRecord[]);
    req.onerror = () => reject(req.error);
  });
}

export async function importBoardsAndTiles(
  boards: BoardRecord[],
  tiles: TileRecord[],
  mode: 'merge' | 'replace'
): Promise<void> {
  const db = await openDb();
  if (!db) {
    if (mode === 'replace') {
      memoryBoards.clear();
      memoryTiles.clear();
    }
    for (const board of boards) {
      memoryBoards.set(board.id, normalizeBoardRecord(board));
    }
    for (const tile of tiles) {
      memoryTiles.set(tile.key, tile);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_BOARDS, STORE_TILES], 'readwrite');
    const boardStore = tx.objectStore(STORE_BOARDS);
    const tileStore = tx.objectStore(STORE_TILES);

    if (mode === 'replace') {
      boardStore.clear();
      tileStore.clear();
    }

    for (const board of boards) {
      boardStore.put(normalizeBoardRecord(board));
    }
    for (const tile of tiles) {
      tileStore.put(tile);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

