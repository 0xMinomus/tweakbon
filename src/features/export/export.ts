import { drawFrame, type FrameInput } from '../render/compositor';

export type StillFormat = 'png' | 'jpg' | 'webp' | 'pdf';
export type StillMime = 'image/png' | 'image/jpeg' | 'image/webp';

function pickVideoMimeType(): string | undefined {
  const candidates = [
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4;codecs=avc1',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  for (const candidate of candidates) {
    if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function resolveVideoMimeType(grantedType?: string): string {
  if (!grantedType) return 'video/webm';
  const lower = grantedType.toLowerCase();
  if (lower.startsWith('video/mp4') && !lower.includes('avc1')) {
    return 'video/webm';
  }
  return grantedType;
}

export async function exportStill(
  input: FrameInput,
  mime: StillMime = 'image/png',
  quality?: number,
): Promise<Blob> {
  const width = input.manifest.naturalWidth || input.template.width;
  const height = input.manifest.naturalHeight || input.template.height;
  const effectiveInput: FrameInput =
    mime === 'image/jpeg' && (!input.backdrop || input.backdrop === 'transparent')
      ? { ...input, backdrop: 'white' }
      : input;

  if (typeof OffscreenCanvas !== 'undefined' && typeof OffscreenCanvas.prototype.convertToBlob === 'function') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to create 2D canvas context for export.');
    drawFrame(ctx as unknown as CanvasRenderingContext2D, effectiveInput, width, height);
    const blob = await canvas.convertToBlob({ type: mime, quality });
    if (!blob) throw new Error('Failed to generate image file.');
    return blob;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D canvas context for export.');
  drawFrame(ctx, effectiveInput, width, height);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to generate image file.'));
        } else {
          resolve(blob);
        }
      },
      mime,
      quality,
    );
  });
}

/**
 * Wraps a JPEG byte stream into a valid single-page PDF 1.4 document with exact xref offsets.
 */
export function buildSingleImagePdf(
  jpegBytes: Uint8Array,
  widthPx: number,
  heightPx: number,
): Uint8Array<ArrayBuffer> {
  const safeW = Math.max(1, Math.round(widthPx));
  const safeH = Math.max(1, Math.round(heightPx));
  const maxPt = 595.28;
  const scale = maxPt / Math.max(safeW, safeH);
  const pageW = Number((safeW * scale).toFixed(2));
  const pageH = Number((safeH * scale).toFixed(2));

  const encoder = new TextEncoder();
  const contentStream = `q\n${pageW} 0 0 ${pageH} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(contentStream);

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // object 0 is free
  let cursor = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.byteLength;
  };
  const pushStr = (text: string) => {
    pushBytes(encoder.encode(text));
  };

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  offsets.push(cursor); // obj 1: Catalog
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(cursor); // obj 2: Pages
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(cursor); // obj 3: Page
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
  );

  offsets.push(cursor); // obj 4: Image XObject
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${safeW} /Height ${safeH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.byteLength} >>\nstream\n`,
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  offsets.push(cursor); // obj 5: Page Content
  pushStr(`5 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr('endstream\nendobj\n');

  const xrefStart = cursor;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
  );

  const out = new Uint8Array(new ArrayBuffer(cursor));
  let pos = 0;
  for (const chunk of chunks) {
    out.set(chunk, pos);
    pos += chunk.byteLength;
  }
  return out;
}

export async function exportPdf(input: FrameInput): Promise<Blob> {
  const width = input.manifest.naturalWidth || input.template.width;
  const height = input.manifest.naturalHeight || input.template.height;
  const jpegBlob = await exportStill(input, 'image/jpeg', 0.95);
  const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
  const pdfBytes = buildSingleImagePdf(jpegBytes, width, height);
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

export async function exportMotion(input: FrameInput, durationSeconds: number): Promise<Blob> {
  const width = input.manifest.naturalWidth || input.template.width;
  const height = input.manifest.naturalHeight || input.template.height;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser.');
  }
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Canvas stream capture is not supported in this browser.');
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D canvas context for export.');

  let duration = Number.isFinite(durationSeconds) && durationSeconds > 0
    ? durationSeconds
    : 15;

  let trimStart = 0;
  let trimEnd = duration;

  if (input.media.kind === 'video') {
    const userVideo = input.media.source;
    const mediaDuration = Number.isFinite(userVideo.duration) && userVideo.duration > 0
      ? userVideo.duration
      : duration;

    trimStart = input.trim && Number.isFinite(input.trim.start)
      ? Math.max(0, Math.min(mediaDuration, input.trim.start))
      : 0;

    const rawEnd = input.trim && Number.isFinite(input.trim.end)
      ? input.trim.end
      : mediaDuration;

    trimEnd = rawEnd > trimStart
      ? Math.min(mediaDuration, rawEnd)
      : mediaDuration;

    const trimDuration = trimEnd - trimStart;
    if (Number.isFinite(trimDuration) && trimDuration > 0) {
      duration = Math.min(duration, trimDuration);
    }
  }

  if (input.template.kind === 'video') {
    const videoDuration = input.template.source.duration;
    if (Number.isFinite(videoDuration) && videoDuration > 0) {
      duration = Math.min(duration, videoDuration);
    }
  }

  duration = Math.min(30, Math.max(1, duration));

  if (input.media.kind === 'video') {
    const userVideo = input.media.source;
    try {
      if (userVideo.readyState < 2) {
        await new Promise<void>((resolve, reject) => {
          let timer = 0;
          const cleanup = () => {
            window.clearTimeout(timer);
            userVideo.removeEventListener('loadeddata', onReady);
            userVideo.removeEventListener('canplay', onReady);
            userVideo.removeEventListener('error', onError);
          };
          const onReady = () => {
            cleanup();
            resolve();
          };
          const onError = () => {
            cleanup();
            reject(new Error('Failed to load video for export.'));
          };
          timer = window.setTimeout(() => {
            cleanup();
            if (userVideo.readyState >= 2) {
              resolve();
            } else {
              reject(new Error('Timed out while loading video for export.'));
            }
          }, 5000);
          userVideo.addEventListener('loadeddata', onReady, { once: true });
          userVideo.addEventListener('canplay', onReady, { once: true });
          userVideo.addEventListener('error', onError, { once: true });
        });
      }

      await new Promise<void>((resolve, reject) => {
        let timer = 0;
        const cleanup = () => {
          window.clearTimeout(timer);
          userVideo.removeEventListener('seeked', onSeeked);
          userVideo.removeEventListener('error', onError);
        };
        const onSeeked = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error('Failed to seek video to start position.'));
        };
        timer = window.setTimeout(() => {
          cleanup();
          if (Math.abs(userVideo.currentTime - trimStart) < 0.2) {
            resolve();
          } else {
            reject(new Error('Timed out while seeking video.'));
          }
        }, 5000);

        userVideo.addEventListener('seeked', onSeeked, { once: true });
        userVideo.addEventListener('error', onError, { once: true });
        userVideo.currentTime = trimStart;
      });

      try {
        await userVideo.play();
      } catch {
        // Autoplay or background tab playback fallback
      }
    } catch (err) {
      userVideo.pause();
      try {
        userVideo.currentTime = trimStart;
      } catch {
        // ignore
      }
      throw err;
    }
  }
  const stream = canvas.captureStream(30);

  return new Promise<Blob>((resolve, reject) => {
    let animId = 0;
    let stopped = false;

    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      if (animId) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
      for (const track of stream.getTracks()) {
        track.stop();
      }
      if (input.media.kind === 'video') {
        const userVideo = input.media.source;
        userVideo.pause();
        try {
          userVideo.currentTime = trimStart;
        } catch {
          // ignore
        }
      }
    };

    const mimeType = pickVideoMimeType();
    const options: MediaRecorderOptions = mimeType ? { mimeType } : {};
    let recorder: MediaRecorder;

    try {
      recorder = new MediaRecorder(stream, options);
    } catch (err) {
      cleanup();
      reject(err);
      return;
    }

    const chunks: Blob[] = [];

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error('Video recording encountered an error.'));
    };

    recorder.onstop = () => {
      cleanup();
      const finalType = resolveVideoMimeType(recorder.mimeType);
      const blob = new Blob(chunks, { type: finalType });
      if (blob.size === 0) {
        reject(new Error('Failed to produce video recording.'));
      } else {
        resolve(blob);
      }
    };

    if (input.template.kind === 'video' && input.template.source.paused) {
      void input.template.source.play().catch(() => {});
    }

    drawFrame(ctx, input, width, height);

    try {
      recorder.start();
    } catch (err) {
      cleanup();
      reject(err);
      return;
    }

    const durationMs = duration * 1000;
    const startTime = performance.now();
    const userVideoSource = input.media.kind === 'video' ? input.media.source : null;

    const onFrame = (now: number) => {
      drawFrame(ctx, input, width, height);
      const elapsed = now - startTime;
      const videoReachedEnd = userVideoSource !== null && userVideoSource.currentTime >= trimEnd;

      if (elapsed >= durationMs || videoReachedEnd) {
        if (userVideoSource !== null) {
          userVideoSource.pause();
        }
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
        return;
      }
      animId = requestAnimationFrame(onFrame);
    };

    animId = requestAnimationFrame(onFrame);
  });
}
