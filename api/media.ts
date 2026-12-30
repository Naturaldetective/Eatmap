/**
 * 餐馆图片：POST multipart/form-data（字段 file）上传到现有私有 Vercel Blob store，
 * GET ?key=images/... 通过本站代理读取（私有 blob 不能直接给浏览器访问）。
 *
 * 前端会先压缩图片，服务端再按类型/体积兜底校验，避免 4.5MB Function 请求体上限被绕过。
 */
import { randomUUID } from 'node:crypto';
import { get, put } from '@vercel/blob';
import {
  MAX_IMAGE_BYTES,
  contentTypeOfImageKey,
  extOfImageType,
  imageKeyOf,
  normalizeImageType,
  parseImageKey,
  publicImageUrl,
} from '../server/mediaCore';

function json(status: number, payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export default {
  async fetch(request: Request): Promise<Response> {
    const method = request.method.toUpperCase();

    if (method === 'GET') {
      const key = parseImageKey(new URL(request.url).searchParams.get('key') ?? '');
      if (!key) return json(400, { ok: false, error: '图片地址非法' });
      try {
        const result = await get(key, { access: 'private' });
        if (!result || result.statusCode !== 200) return json(404, { ok: false, error: '图片不存在' });
        return new Response(result.stream, {
          status: 200,
          headers: {
            'Content-Type': result.blob.contentType || contentTypeOfImageKey(key),
            'Cache-Control': 'public, max-age=31536000, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      } catch (e) {
        return json(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }

    if (method === 'POST') {
      try {
        const form = await request.formData();
        const entry = form.get('file');
        if (!entry || typeof entry === 'string') return json(400, { ok: false, error: '缺少图片文件 file' });
        const file = entry as File;
        const type = normalizeImageType(file.type || '');
        if (!extOfImageType(type)) return json(415, { ok: false, error: '只支持 JPG / PNG / WebP / GIF 图片' });
        if (file.size <= 0) return json(400, { ok: false, error: '图片文件为空' });
        if (file.size > MAX_IMAGE_BYTES) {
          return json(413, { ok: false, error: `图片不能超过 ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)}MB` });
        }
        const key = imageKeyOf(randomUUID(), type);
        await put(key, file, {
          access: 'private',
          contentType: type,
          addRandomSuffix: false,
          allowOverwrite: false,
        });
        return json(200, { ok: true, url: publicImageUrl(key), key, size: file.size, contentType: type });
      } catch (e) {
        return json(500, { ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }

    return json(405, { ok: false, error: `不支持的方法 ${method}` });
  },
};
