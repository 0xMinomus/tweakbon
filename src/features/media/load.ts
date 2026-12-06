import type { PhotoMedia, VideoMedia, TemplateImage, TemplateSource, TemplateVideo } from '../../types/media';
import type { TemplateManifest } from '../../types/template';
import { detectSlotFromAlpha, hasTransparentOpening } from '../template/slot-detect';
import { buildTemplateManifest } from '../template/build-manifest';

const MAX_ANALYSIS_DIM = 512;

function extractAnalysisAlphaMask(
  source: HTMLVideoElement | ImageBitmap,
  width: number,
  height: number,
  errorMessage: string,
): { width: number; height: number; data: Uint8ClampedArray } {
  const analysisScale = Math.min(1, MAX_ANALYSIS_DIM / Math.max(width, height));
  const analysisW = Math.max(1, Math.round(width * analysisScale));
  const analysisH = Math.max(1, Math.round(height * analysisScale));

  let imageData: ImageData;
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(analysisW, analysisH);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error(errorMessage);
    }
    ctx.drawImage(source, 0, 0, analysisW, analysisH);
    imageData = ctx.getImageData(0, 0, analysisW, analysisH);
    canvas.width = 0;
    canvas.height = 0;
  } else {
    const canvas = document.createElement('canvas');
    canvas.width = analysisW;
    canvas.height = analysisH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error(errorMessage);
    }
    ctx.drawImage(source, 0, 0, analysisW, analysisH);
    imageData = ctx.getImageData(0, 0, analysisW, analysisH);
    canvas.width = 0;
    canvas.height = 0;
  }

  return {
    width: analysisW,
    height: analysisH,
    data: imageData.data,
  };
}

function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|avif|gif)$/i.test(file.name);
}

function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  return /\.(mp4|webm|mov|m4v)$/i.test(file.name);
}

export async function loadPhotoFile(file: File): Promise<PhotoMedia> {
  if (isVideoFile(file) || !isImageFile(file)) {
    throw new Error('Gunakan file foto (JPG, PNG).');
  }

  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch((err: unknown) => {
    throw new Error('Gagal membaca file foto. Pastikan format file adalah JPG atau PNG.', { cause: err });
  });

  let released = false;
  return {
    kind: 'photo',
    source: bitmap,
    width: bitmap.width,
    height: bitmap.height,
    release: () => {
      if (released) return;
      released = true;
      bitmap.close();
    },
  };
}

export async function loadVideoFile(file: File): Promise<VideoMedia> {
  if (!isVideoFile(file)) {
    throw new Error('Gunakan file video (MP4, WebM, atau MOV).');
  }

  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';

  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  };

  const waitForStage = (event: string, timeoutMs: number): Promise<void> => {
    return new Promise<void>((resolve, reject) => {
      let timer = 0;
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener(event, onEvent);
        video.removeEventListener('error', onError);
      };
      const onEvent = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Gagal memuat video. Pastikan format file valid dan tidak rusak.'));
      };
      timer = window.setTimeout(() => {
        cleanup();
        reject(new Error('Gagal memuat video. Pastikan format file valid dan tidak rusak.'));
      }, timeoutMs);

      video.addEventListener(event, onEvent, { once: true });
      video.addEventListener('error', onError, { once: true });
    });
  };

  try {
    const metaPromise = waitForStage('loadedmetadata', 8000);
    video.src = objectUrl;
    await metaPromise;

    if (video.readyState < 2) {
      await waitForStage('loadeddata', 8000);
    }

    const duration = video.duration;
    const width = video.videoWidth;
    const height = video.videoHeight;

    if (!Number.isFinite(duration) || duration <= 0 || width <= 0 || height <= 0) {
      throw new Error('Video tidak memiliki durasi atau dimensi yang valid.');
    }

    return {
      kind: 'video',
      source: video,
      width,
      height,
      duration,
      release,
    };
  } catch (err) {
    release();
    if (err instanceof Error) {
      throw err;
    }
    throw new Error('Gagal memuat video. Pastikan format file valid dan tidak rusak.', { cause: err });
  }
}

export interface CustomTemplate {
  manifest: TemplateManifest;
  template: TemplateSource;
  /** True when the file carried no alpha hole; the user must key or erase one. */
  needsHole: boolean;
  release: () => void;
}

export async function loadCustomTemplateFile(file: File): Promise<CustomTemplate> {
  if (isVideoFile(file)) {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
    };

    try {
      await new Promise<void>((resolve, reject) => {
        const pending = { timer: 0 };
        const cleanup = () => {
          window.clearTimeout(pending.timer);
          video.removeEventListener('loadedmetadata', onLoaded);
          video.removeEventListener('error', onError);
        };
        const onLoaded = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error('Gagal memuat video template. Format file tidak valid atau rusak.'));
        };
        pending.timer = window.setTimeout(() => {
          cleanup();
          reject(new Error('Gagal membaca frame pertama video template.'));
        }, 3000);
        video.addEventListener('loadedmetadata', onLoaded, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.src = objectUrl;
      });

      if (video.readyState < 2) {
        await new Promise<void>((resolve, reject) => {
          const pending = { timer: 0 };
          const cleanup = () => {
            window.clearTimeout(pending.timer);
            video.removeEventListener('loadeddata', onLoaded);
            video.removeEventListener('error', onError);
          };
          const onLoaded = () => {
            cleanup();
            resolve();
          };
          const onError = () => {
            cleanup();
            reject(new Error('Gagal memuat video template. Format file tidak valid atau rusak.'));
          };
          pending.timer = window.setTimeout(() => {
            cleanup();
            reject(new Error('Gagal membaca frame pertama video template.'));
          }, 3000);
          video.addEventListener('loadeddata', onLoaded, { once: true });
          video.addEventListener('error', onError, { once: true });
        });
      }

      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error('Gagal membaca frame pertama video template.');
      }

      const targetTime = Math.min(0.1, duration / 2);
      await new Promise<void>((resolve, reject) => {
        const pending = { timer: 0 };
        const cleanup = () => {
          window.clearTimeout(pending.timer);
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
        };
        const onSeeked = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error('Gagal membaca frame pertama video template.'));
        };
        pending.timer = window.setTimeout(() => {
          cleanup();
          reject(new Error('Gagal membaca frame pertama video template.'));
        }, 3000);
        video.addEventListener('seeked', onSeeked, { once: true });
        video.addEventListener('error', onError, { once: true });
        video.currentTime = targetTime;
      });

      const width = video.videoWidth || video.width;
      const height = video.videoHeight || video.height;

      if (width <= 0 || height <= 0) {
        throw new Error('Gagal membaca dimensi video template.');
      }

      const alphaMask = extractAnalysisAlphaMask(video, width, height, 'Gagal memproses video template.');
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const slot = detectSlotFromAlpha(alphaMask, 128);
      const needsHole = !hasTransparentOpening(alphaMask, 128);

      const manifest: TemplateManifest = {
        ...buildTemplateManifest(
          slot
            ? {
                kind: 'video',
                width,
                height,
                slot,
              }
            : {
                kind: 'video',
                width,
                height,
              },
        ),
        src: objectUrl,
      };

      video.currentTime = 0;
      try {
        await video.play();
      } catch {
        // Autoplay policy fallback
      }

      const template: TemplateVideo = {
        kind: 'video',
        source: video,
        width,
        height,
        release,
      };

      return {
        manifest,
        template,
        needsHole,
        release,
      };
    } catch (err) {
      release();
      throw err;
    }
  }

  if (isImageFile(file)) {
    const objectUrl = URL.createObjectURL(file);
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch((err: unknown) => {
      URL.revokeObjectURL(objectUrl);
      throw new Error('Gagal membaca file gambar.', { cause: err });
    });

    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      bitmap.close();
      URL.revokeObjectURL(objectUrl);
    };

    try {
      const width = bitmap.width;
      const height = bitmap.height;
      const alphaMask = extractAnalysisAlphaMask(bitmap, width, height, 'Gagal memproses gambar template.');
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const slot = detectSlotFromAlpha(alphaMask, 128);
      const needsHole = !hasTransparentOpening(alphaMask, 128);

      const manifest: TemplateManifest = {
        ...buildTemplateManifest(
          slot
            ? {
                kind: 'image',
                width,
                height,
                slot,
              }
            : {
                kind: 'image',
                width,
                height,
              },
        ),
        src: objectUrl,
      };

      const template: TemplateImage = {
        kind: 'image',
        source: bitmap,
        width,
        height,
        release,
      };

      return {
        manifest,
        template,
        needsHole,
        release,
      };
    } catch (err) {
      release();
      throw err;
    }
  }

  throw new Error('Format file tidak didukung. Harap pilih file gambar (PNG) atau video (MP4).');
}
