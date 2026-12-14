import { useEffect, useRef, useState } from 'react';
import type { Candidate } from '@dsa/contracts';
import { previewTypeOf, THUMBNAIL_MAX_BYTES } from '@dsa/contracts/media';
import { api } from '../api';
import { MEDIA_SVG } from './mediaLabels';
import { Icon } from './Icon';

/**
 * Lazy, local thumbnails (#105). Made in this browser from the loopback preview stream,
 * only when a card scrolls into view: images are decoded and scaled down once, a video
 * frame is grabbed from its first second. The result is a small JPEG data URL kept in a
 * bounded in-memory cache (oldest dropped first); nothing is written to disk and no
 * service outside this computer is involved. Formats the browser cannot decode (HEIC
 * outside Safari, RAW, documents) show an icon instead.
 */
const MAX_CACHE = 300;
const WIDTH = 320;
const cache = new Map<string, string | null>();
let running = 0;
const queue: Array<() => void> = [];
const MAX_PARALLEL = 3;

function remember(key: string, value: string | null) {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
}

async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

function toDataUrl(src: CanvasImageSource, w: number, h: number): string | null {
  if (!w || !h) return null;
  const scale = Math.min(1, WIDTH / w);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.78);
}

function imageThumb(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      resolve(toDataUrl(img, img.naturalWidth, img.naturalHeight));
      img.src = '';
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function videoThumb(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    let done = false;
    const finish = (r: string | null) => {
      if (done) return;
      done = true;
      v.removeAttribute('src');
      v.load();
      resolve(r);
    };
    const timer = setTimeout(() => finish(null), 8000);
    v.muted = true;
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(1, (v.duration || 0) * 0.1);
    };
    v.onseeked = () => {
      clearTimeout(timer);
      finish(toDataUrl(v, v.videoWidth, v.videoHeight));
    };
    v.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    v.src = url;
  });
}

export function thumbnailable(c: Candidate): boolean {
  const type = c.media ? previewTypeOf(c.media.extension) : null;
  if (type === 'image') return (c.sizes.logicalBytes ?? Infinity) <= THUMBNAIL_MAX_BYTES;
  return type === 'video';
}

export function MediaThumb({ c, className }: { c: Candidate; className?: string }) {
  const key = `${c.id}:${c.modifiedAt}`;
  const [src, setSrc] = useState<string | null | undefined>(() => cache.get(key));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (src !== undefined || !thumbnailable(c)) return;
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        const url = api.mediaUrl(c.id);
        const make = previewTypeOf(c.media!.extension) === 'video' ? videoThumb : imageThumb;
        limited(() => (cancelled ? Promise.resolve(undefined) : make(url))).then((r) => {
          if (r === undefined) return;
          remember(key, r);
          if (!cancelled) setSrc(r);
        });
      },
      { rootMargin: '200px' },
    );
    io.observe(el);
    return () => {
      cancelled = true;
      io.disconnect();
    };
  }, [key]);
  return (
    <div ref={ref} className={`media-thumb ${className ?? ''}`} aria-hidden="true">
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" draggable={false} />
      ) : (
        <Icon name={c.media ? MEDIA_SVG[c.media.kind] : 'file'} size={28} strokeWidth={1.5} />
      )}
    </div>
  );
}
