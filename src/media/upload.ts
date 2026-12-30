/** 手动录入的餐馆图片：浏览器内压缩成小尺寸 JPEG，再交给 /api/media 上传到 Vercel Blob。 */

const MAX_DIM = 1280;
const TARGET_BYTES = 600 * 1024;
const INITIAL_QUALITY = 0.82;
const MIN_QUALITY = 0.5;

export interface CompressedImage {
  blob: Blob;
  width: number;
  height: number;
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('图片压缩失败'))),
      'image/jpeg',
      quality,
    );
  });
}

export async function compressImage(file: File): Promise<CompressedImage> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('图片无法解码，请换一张 JPG / PNG / WebP 图片');
  }
  try {
    const scale = Math.min(1, MAX_DIM / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('当前浏览器不支持图片压缩');
    // 透明 PNG 转 JPEG 时默认会变黑底，先铺白
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    let quality = INITIAL_QUALITY;
    let blob = await canvasToBlob(canvas, quality);
    while (blob.size > TARGET_BYTES && quality > MIN_QUALITY) {
      quality = Math.max(MIN_QUALITY, quality - 0.08);
      blob = await canvasToBlob(canvas, quality);
    }
    return { blob, width, height };
  } finally {
    bitmap.close();
  }
}

export async function uploadRestaurantImage(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append('file', blob, `restaurant-${Date.now()}.jpg`);
  let res: Response;
  try {
    res = await fetch('/api/media', { method: 'POST', body: form });
  } catch {
    throw new Error('图片上传失败，请检查网络后重试');
  }
  const text = await res.text();
  let json: { ok?: boolean; url?: string; error?: string };
  try {
    json = JSON.parse(text) as { ok?: boolean; url?: string; error?: string };
  } catch {
    if (/^\s*</.test(text)) {
      throw new Error('图片上传接口不可用（本机需用 vercel dev，或部署到 Vercel 后再试）');
    }
    throw new Error(`图片上传失败：HTTP ${res.status}`);
  }
  if (!res.ok || !json.ok || !json.url) throw new Error(json.error || `图片上传失败：HTTP ${res.status}`);
  return json.url;
}
