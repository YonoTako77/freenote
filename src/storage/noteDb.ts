import {
  LayerId,
  NotebookRecord,
  PageRecord,
  PageTileRecord,
  normalizeNotebookRecord,
  normalizePageRecord,
} from '../types/board';

const DB_NAME = 'shironote-offline-db';
const DB_VERSION = 1;
const STORE_NOTEBOOKS = 'notebooks';
const STORE_PAGES = 'pages';
const STORE_TILES = 'tiles';

let dbPromise: Promise<IDBDatabase | null> | null = null;

// Fallback in-memory storage when IndexedDB is unavailable in restricted contexts
const memoryNotebooks = new Map<string, NotebookRecord>();
const memoryPages = new Map<string, PageRecord>();
const memoryTiles = new Map<string, PageTileRecord>();

export function makePageTileDbKey(
  notebookId: string,
  pageId: string,
  layerId: LayerId,
  tx: number,
  ty: number
): string {
  return `${notebookId}:${pageId}:${layerId}:${tx}:${ty}`;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }

    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NOTEBOOKS)) {
          const nbStore = db.createObjectStore(STORE_NOTEBOOKS, {
            keyPath: 'id',
          });
          nbStore.createIndex('updatedAt', 'updatedAt', {unique: false});
        }
        if (!db.objectStoreNames.contains(STORE_PAGES)) {
          const pageStore = db.createObjectStore(STORE_PAGES, {
            keyPath: 'id',
          });
          pageStore.createIndex('notebookId', 'notebookId', {unique: false});
        }
        if (!db.objectStoreNames.contains(STORE_TILES)) {
          const tileStore = db.createObjectStore(STORE_TILES, {
            keyPath: 'key',
          });
          tileStore.createIndex('notebookId', 'notebookId', {unique: false});
          tileStore.createIndex('pageId', 'pageId', {unique: false});
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function listNotebooks(): Promise<NotebookRecord[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryNotebooks.values())
      .map((nb) => normalizeNotebookRecord(nb))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NOTEBOOKS, 'readonly');
    const store = tx.objectStore(STORE_NOTEBOOKS);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = ((req.result as NotebookRecord[]) || []).map((nb) =>
        normalizeNotebookRecord(nb)
      );
      items.sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveNotebook(notebook: NotebookRecord): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryNotebooks.set(notebook.id, notebook);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NOTEBOOKS, 'readwrite');
    tx.objectStore(STORE_NOTEBOOKS).put(notebook);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteNotebook(notebookId: string): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryNotebooks.delete(notebookId);
    for (const [id, page] of memoryPages.entries()) {
      if (page.notebookId === notebookId) memoryPages.delete(id);
    }
    for (const [key, tile] of memoryTiles.entries()) {
      if (tile.notebookId === notebookId) memoryTiles.delete(key);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [STORE_NOTEBOOKS, STORE_PAGES, STORE_TILES],
      'readwrite'
    );
    tx.objectStore(STORE_NOTEBOOKS).delete(notebookId);

    const pageStore = tx.objectStore(STORE_PAGES);
    const pageIndex = pageStore.index('notebookId');
    const pageCursorReq = pageIndex.openKeyCursor(IDBKeyRange.only(notebookId));
    pageCursorReq.onsuccess = () => {
      const cursor = pageCursorReq.result;
      if (cursor) {
        pageStore.delete(cursor.primaryKey);
        cursor.continue();
      }
    };

    const tileStore = tx.objectStore(STORE_TILES);
    const tileIndex = tileStore.index('notebookId');
    const tileCursorReq = tileIndex.openKeyCursor(IDBKeyRange.only(notebookId));
    tileCursorReq.onsuccess = () => {
      const cursor = tileCursorReq.result;
      if (cursor) {
        tileStore.delete(cursor.primaryKey);
        cursor.continue();
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listNotebookPages(
  notebookId: string
): Promise<PageRecord[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryPages.values())
      .filter((p) => p.notebookId === notebookId)
      .map((p) => normalizePageRecord(p, notebookId));
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PAGES, 'readonly');
    const index = tx.objectStore(STORE_PAGES).index('notebookId');
    const req = index.getAll(IDBKeyRange.only(notebookId));
    req.onsuccess = () => {
      const raw = (req.result as PageRecord[]) || [];
      resolve(raw.map((p) => normalizePageRecord(p, notebookId)));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function loadAllPages(): Promise<PageRecord[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryPages.values()).map((p) =>
      normalizePageRecord(p, p.notebookId)
    );
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PAGES, 'readonly');
    const req = tx.objectStore(STORE_PAGES).getAll();
    req.onsuccess = () => {
      const raw = (req.result as PageRecord[]) || [];
      resolve(raw.map((p) => normalizePageRecord(p, p.notebookId)));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function savePage(page: PageRecord): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryPages.set(page.id, page);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PAGES, 'readwrite');
    tx.objectStore(STORE_PAGES).put(page);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function savePagesBatch(pages: PageRecord[]): Promise<void> {
  if (pages.length === 0) return;
  const db = await openDatabase();
  if (!db) {
    for (const p of pages) memoryPages.set(p.id, p);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PAGES, 'readwrite');
    const store = tx.objectStore(STORE_PAGES);
    for (const p of pages) {
      store.put(p);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePage(
  _notebookId: string,
  pageId: string
): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    memoryPages.delete(pageId);
    for (const [key, tile] of memoryTiles.entries()) {
      if (tile.pageId === pageId) memoryTiles.delete(key);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PAGES, STORE_TILES], 'readwrite');
    tx.objectStore(STORE_PAGES).delete(pageId);
    const tileStore = tx.objectStore(STORE_TILES);
    const index = tileStore.index('pageId');
    const cursorReq = index.openKeyCursor(IDBKeyRange.only(pageId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        tileStore.delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deletePageLayerTiles(
  notebookId: string,
  pageId: string,
  layerId: LayerId
): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    for (const [key, tile] of memoryTiles.entries()) {
      if (
        tile.notebookId === notebookId &&
        tile.pageId === pageId &&
        tile.layerId === layerId
      ) {
        memoryTiles.delete(key);
      }
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readwrite');
    const tileStore = tx.objectStore(STORE_TILES);
    const index = tileStore.index('pageId');
    const cursorReq = index.openCursor(IDBKeyRange.only(pageId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) {
        const rec = cursor.value as PageTileRecord;
        if (rec.notebookId === notebookId && rec.layerId === layerId) {
          cursor.delete();
        }
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadPageTiles(
  notebookId: string,
  pageId: string
): Promise<PageTileRecord[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryTiles.values()).filter(
      (t) => t.notebookId === notebookId && t.pageId === pageId
    );
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readonly');
    const index = tx.objectStore(STORE_TILES).index('pageId');
    const req = index.getAll(IDBKeyRange.only(pageId));
    req.onsuccess = () => {
      const raw = (req.result as PageTileRecord[]) || [];
      resolve(raw.filter((t) => t.notebookId === notebookId));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function loadNotebookTiles(
  notebookId: string
): Promise<PageTileRecord[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryTiles.values()).filter(
      (t) => t.notebookId === notebookId
    );
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readonly');
    const index = tx.objectStore(STORE_TILES).index('notebookId');
    const req = index.getAll(IDBKeyRange.only(notebookId));
    req.onsuccess = () => resolve((req.result as PageTileRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAllTiles(): Promise<PageTileRecord[]> {
  const db = await openDatabase();
  if (!db) {
    return Array.from(memoryTiles.values());
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readonly');
    const req = tx.objectStore(STORE_TILES).getAll();
    req.onsuccess = () => resolve((req.result as PageTileRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function saveTilesBatch(
  upserts: PageTileRecord[],
  deleteKeys: string[]
): Promise<void> {
  if (upserts.length === 0 && deleteKeys.length === 0) return;

  const db = await openDatabase();
  if (!db) {
    for (const key of deleteKeys) memoryTiles.delete(key);
    for (const rec of upserts) memoryTiles.set(rec.key, rec);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TILES, 'readwrite');
    const store = tx.objectStore(STORE_TILES);
    for (const key of deleteKeys) {
      store.delete(key);
    }
    for (const rec of upserts) {
      store.put(rec);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function duplicatePageInDb(
  sourcePage: PageRecord
): Promise<PageRecord> {
  const now = Date.now();
  const newPageId = `page-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const clonedPage: PageRecord = {
    ...sourcePage,
    id: newPageId,
    title: sourcePage.title ? `${sourcePage.title} のコピー` : '',
    grid: {...sourcePage.grid},
    layers: sourcePage.layers.map((l) => ({...l})),
    createdAt: now,
    updatedAt: now,
  };

  const sourceTiles = await loadPageTiles(sourcePage.notebookId, sourcePage.id);
  const clonedTiles: PageTileRecord[] = sourceTiles.map((tile) => ({
    ...tile,
    pageId: newPageId,
    key: makePageTileDbKey(
      tile.notebookId,
      newPageId,
      tile.layerId,
      tile.tx,
      tile.ty
    ),
    updatedAt: now,
  }));

  await savePage(clonedPage);
  if (clonedTiles.length > 0) {
    await saveTilesBatch(clonedTiles, []);
  }

  return clonedPage;
}

export async function duplicateNotebookInDb(
  sourceNotebook: NotebookRecord,
  newTitle?: string
): Promise<{notebook: NotebookRecord; pages: PageRecord[]}> {
  const now = Date.now();
  const newNotebookId = `nb-${now}-${Math.random().toString(36).slice(2, 8)}`;
  const sourcePages = await listNotebookPages(sourceNotebook.id);
  const sourcePageMap = new Map(sourcePages.map((p) => [p.id, p]));
  const sourceTiles = await loadNotebookTiles(sourceNotebook.id);

  const pageIdMap = new Map<string, string>();
  const clonedPages: PageRecord[] = [];
  const orderedIds =
    sourceNotebook.pageIds.length > 0
      ? sourceNotebook.pageIds
      : sourcePages.map((p) => p.id);

  orderedIds.forEach((oldPageId, idx) => {
    const src = sourcePageMap.get(oldPageId);
    if (!src) return;
    const nextPageId = `page-${now}-${idx.toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    pageIdMap.set(oldPageId, nextPageId);
    clonedPages.push({
      ...src,
      id: nextPageId,
      notebookId: newNotebookId,
      grid: {...src.grid},
      layers: src.layers.map((l) => ({...l})),
      createdAt: now,
      updatedAt: now,
    });
  });

  const clonedPageIds = clonedPages.map((p) => p.id);
  const mappedLastOpened =
    pageIdMap.get(sourceNotebook.lastOpenedPageId) ?? clonedPageIds[0] ?? '';

  const clonedNotebook: NotebookRecord = {
    ...sourceNotebook,
    id: newNotebookId,
    title: newTitle ?? `${sourceNotebook.title} のコピー`,
    defaultPaper: {
      backgroundColor: sourceNotebook.defaultPaper.backgroundColor,
      grid: {...sourceNotebook.defaultPaper.grid},
    },
    pageIds: clonedPageIds,
    lastOpenedPageId: mappedLastOpened,
    createdAt: now,
    updatedAt: now,
  };

  const clonedTiles: PageTileRecord[] = [];
  for (const tile of sourceTiles) {
    const mappedPageId = pageIdMap.get(tile.pageId);
    if (!mappedPageId) continue;
    clonedTiles.push({
      ...tile,
      notebookId: newNotebookId,
      pageId: mappedPageId,
      key: makePageTileDbKey(
        newNotebookId,
        mappedPageId,
        tile.layerId,
        tile.tx,
        tile.ty
      ),
      updatedAt: now,
    });
  }

  await saveNotebook(clonedNotebook);
  await savePagesBatch(clonedPages);
  if (clonedTiles.length > 0) {
    await saveTilesBatch(clonedTiles, []);
  }

  return {notebook: clonedNotebook, pages: clonedPages};
}

export async function importNotebooksAndPages(
  notebooks: NotebookRecord[],
  pages: PageRecord[],
  tiles: PageTileRecord[],
  mode: 'merge' | 'replace'
): Promise<void> {
  const db = await openDatabase();
  if (!db) {
    if (mode === 'replace') {
      memoryNotebooks.clear();
      memoryPages.clear();
      memoryTiles.clear();
    }
    for (const nb of notebooks) memoryNotebooks.set(nb.id, nb);
    for (const page of pages) memoryPages.set(page.id, page);
    for (const tile of tiles) memoryTiles.set(tile.key, tile);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [STORE_NOTEBOOKS, STORE_PAGES, STORE_TILES],
      'readwrite'
    );
    const nbStore = tx.objectStore(STORE_NOTEBOOKS);
    const pageStore = tx.objectStore(STORE_PAGES);
    const tileStore = tx.objectStore(STORE_TILES);

    if (mode === 'replace') {
      nbStore.clear();
      pageStore.clear();
      tileStore.clear();
    }

    for (const nb of notebooks) {
      nbStore.put(nb);
    }
    for (const page of pages) {
      pageStore.put(page);
    }
    for (const tile of tiles) {
      tileStore.put(tile);
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getNotebookStorageStats(): Promise<{
  notebookCount: number;
  pageCount: number;
  tileCount: number;
}> {
  const db = await openDatabase();
  if (!db) {
    return {
      notebookCount: memoryNotebooks.size,
      pageCount: memoryPages.size,
      tileCount: memoryTiles.size,
    };
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [STORE_NOTEBOOKS, STORE_PAGES, STORE_TILES],
      'readonly'
    );
    const nbReq = tx.objectStore(STORE_NOTEBOOKS).count();
    const pageReq = tx.objectStore(STORE_PAGES).count();
    const tileReq = tx.objectStore(STORE_TILES).count();

    let notebookCount = 0;
    let pageCount = 0;
    let tileCount = 0;

    nbReq.onsuccess = () => {
      notebookCount = nbReq.result;
    };
    pageReq.onsuccess = () => {
      pageCount = pageReq.result;
    };
    tileReq.onsuccess = () => {
      tileCount = tileReq.result;
    };

    tx.oncomplete = () => resolve({notebookCount, pageCount, tileCount});
    tx.onerror = () => reject(tx.error);
  });
}
