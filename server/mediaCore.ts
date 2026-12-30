/** 图片上传/读取的纯校验逻辑（api/media.ts 的平台适配只负责接 Vercel Blob） */

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const IMAGE_TYPE_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const IMAGE_KEY_RE =
  /^images\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/;

export function normalizeImageType(type: string): string {
  const t = type.toLowerCase();
  return t === 'image/jpg' ? 'image/jpeg' : t;
}

export function extOfImageType(type: string): string {
  return IMAGE_TYPE_EXT[type.toLowerCase()] ?? '';
}

export function imageKeyOf(id: string, type: string): string {
  const ext = extOfImageType(type);
  if (!ext) throw new Error('只支持 JPG / PNG / WebP / GIF 图片');
  return `images/${id}.${ext}`;
}

export function parseImageKey(raw: string): string {
  return IMAGE_KEY_RE.test(raw) ? raw : '';
}

export function contentTypeOfImageKey(key: string): string {
  const ext = key.slice(key.lastIndexOf('.') + 1);
  if (ext === 'jpg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  return 'application/octet-stream';
}

export function publicImageUrl(key: string): string {
  return `/api/media?key=${encodeURIComponent(key)}`;
}
