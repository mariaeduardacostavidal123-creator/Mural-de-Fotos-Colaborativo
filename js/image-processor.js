/**
 * Processamento e Otimização de Imagens no Navegador (Canvas)
 * Redimensiona fotos de celular (4K / 8MB+) para ~1600px (~200-350KB)
 * garantindo upload rápido no 4G e excelente nitidez no Modo Telão.
 */

export async function processImageFile(file, options = {}) {
  const maxDimension = options.maxDimension || 1600;
  const quality = options.quality || 0.84;

  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }

  let bitmap = null;
  let width = 0;
  let height = 0;

  // createImageBitmap respeita orientação EXIF automaticamente em navegadores modernos
  if (typeof createImageBitmap === 'function') {
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      width = bitmap.width;
      height = bitmap.height;
    } catch {
      bitmap = null;
    }
  }

  let imgEl = null;
  if (!bitmap) {
    imgEl = await loadImageElement(file);
    width = imgEl.naturalWidth || imgEl.width;
    height = imgEl.naturalHeight || imgEl.height;
  }

  // Calcula novas dimensões mantendo proporção
  let targetW = width;
  let targetH = height;
  if (Math.max(width, height) > maxDimension) {
    const scale = maxDimension / Math.max(width, height);
    targetW = Math.round(width * scale);
    targetH = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');

  // Fundo branco caso a imagem original seja PNG transparente
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (bitmap) {
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();
  } else {
    ctx.drawImage(imgEl, 0, 0, targetW, targetH);
  }

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const base64 = dataUrl.split(',')[1];
  const sizeBytes = Math.round((base64.length * 3) / 4);

  return {
    dataUrl,
    base64,
    width: targetW,
    height: targetH,
    sizeBytes,
    originalSizeBytes: file.size
  };
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível ler esta imagem. Tente outra foto.'));
    };
    img.src = url;
  });
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
