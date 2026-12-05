/**
 * Browser-side HTML5 Canvas image resizer & JPEG compressor.
 * Prevents QuotaExceededError when storing profile avatars or wallpapers in localStorage/IndexedDB.
 */

export interface CompressOptions {
  maxDimension: number;
  quality: number;
  squareCrop?: boolean;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen seleccionado.'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function compressImageToDataURL(
  file: File,
  options: CompressOptions
): Promise<string> {
  const { maxDimension, quality, squareCrop = false } = options;
  const img = await loadImageFromFile(file);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no soporta procesamiento de imágenes en Canvas.');
  }

  let sx = 0;
  let sy = 0;
  let sw = img.naturalWidth || img.width;
  let sh = img.naturalHeight || img.height;
  let targetW = sw;
  let targetH = sh;

  if (squareCrop) {
    const side = Math.min(sw, sh);
    sx = Math.floor((sw - side) / 2);
    sy = Math.floor((sh - side) / 2);
    sw = side;
    sh = side;
    const outSide = Math.min(maxDimension, side);
    targetW = outSide;
    targetH = outSide;
  } else {
    const scale = Math.min(1, maxDimension / Math.max(sw, sh));
    targetW = Math.max(1, Math.round(sw * scale));
    targetH = Math.max(1, Math.round(sh * scale));
  }

  canvas.width = targetW;
  canvas.height = targetH;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

  // Use JPEG for compact storage; fallback to webp/png if needed
  const dataUrl = canvas.toDataURL('image/jpeg', Math.min(0.92, Math.max(0.4, quality)));
  return dataUrl;
}

export async function compressAvatarFile(file: File): Promise<string> {
  return compressImageToDataURL(file, {
    maxDimension: 256,
    quality: 0.78,
    squareCrop: true,
  });
}

export async function compressWallpaperFile(file: File): Promise<string> {
  return compressImageToDataURL(file, {
    maxDimension: 1280,
    quality: 0.7,
    squareCrop: false,
  });
}
