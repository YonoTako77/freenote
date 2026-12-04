const SUPPORTED_IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'avif',
  'svg',
]);

export interface DecodedImageAsset {
  canvas: HTMLCanvasElement;
  naturalWidth: number;
  naturalHeight: number;
  fileName: string;
}

export function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.toLowerCase().startsWith('image/')) {
    return true;
  }
  const dotIdx = file.name.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const ext = file.name.slice(dotIdx + 1).toLowerCase();
  return SUPPORTED_IMAGE_EXTENSIONS.has(ext);
}

export function extractImageFilesFromList(files: FileList | readonly File[]): {
  valid: File[];
  skippedCount: number;
} {
  const valid: File[] = [];
  let skippedCount = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!f) continue;
    if (isSupportedImageFile(f)) {
      valid.push(f);
    } else {
      skippedCount++;
    }
  }
  return {valid, skippedCount};
}

function loadViaHtmlImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('画像の読み込みに失敗しました'));
    };
    img.src = url;
  });
}

/**
 * Decodes a local image File into an offscreen HTMLCanvasElement capped at
 * `maxDim` (default 2400px) while honoring mobile EXIF orientation when supported.
 */
export async function decodeImageFileToCanvas(
  file: File,
  maxDim = 2400
): Promise<DecodedImageAsset> {
  const isSvg =
    file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');

  // Prefer createImageBitmap with EXIF orientation support for raster formats
  if (!isSvg && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      try {
        const naturalWidth = Math.max(1, bitmap.width);
        const naturalHeight = Math.max(1, bitmap.height);
        const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
        const outW = Math.max(1, Math.round(naturalWidth * scale));
        const outH = Math.max(1, Math.round(naturalHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('キャンバスコンテキストの作成に失敗しました');
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, outW, outH);

        return {
          canvas,
          naturalWidth,
          naturalHeight,
          fileName: file.name,
        };
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall through to HTMLImageElement loader for formats unsupported by createImageBitmap
    }
  }

  const img = await loadViaHtmlImage(file);
  const naturalWidth = Math.max(1, img.naturalWidth || img.width || 512);
  const naturalHeight = Math.max(1, img.naturalHeight || img.height || 512);
  const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
  const outW = Math.max(1, Math.round(naturalWidth * scale));
  const outH = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('キャンバスコンテキストの作成に失敗しました');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, outW, outH);

  return {
    canvas,
    naturalWidth,
    naturalHeight,
    fileName: file.name,
  };
}

/**
 * Fits an image's initial world dimensions cleanly within ~72% of the current
 * visible viewport without upscaling small images beyond 100%.
 */
export function computeAutoFitWorldSize(
  naturalWidth: number,
  naturalHeight: number,
  vw: number,
  vh: number,
  zoom: number,
  viewportRatio = 0.72
): {worldWidth: number; worldHeight: number} {
  const safeZoom = Math.max(0.05, zoom);
  const visWorldW = Math.max(32, (vw / safeZoom) * viewportRatio);
  const visWorldH = Math.max(32, (vh / safeZoom) * viewportRatio);

  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  const fitScale = Math.min(1, visWorldW / safeW, visWorldH / safeH);

  return {
    worldWidth: Math.max(8, safeW * fitScale),
    worldHeight: Math.max(8, safeH * fitScale),
  };
}
