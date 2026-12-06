import { useState, useRef, useEffect, useCallback } from 'react';
import type { UserMedia, TemplateSource } from '../types/media';
import type { TemplateManifest } from '../types/template';
import type {
  BackdropMode,
  TransformState,
  ChromaKeySettings,
  VideoTrim,
  CutoutMask,
} from '../types/editor';
import {
  createTransform,
  reduceTransform,
  MIN_SCALE,
  MAX_SCALE,
  type TransformAction,
  type TransformContext,
} from '../features/editor/transform';
import { loadPhotoFile, loadVideoFile, loadCustomTemplateFile } from '../features/media/load';
import { averageCornerColor } from '../features/render/keying';
import { DEFAULT_CHROMA_KEY } from '../features/editor/chroma';

const MAX_HISTORY = 40;

interface TransformHistory {
  past: TransformState[];
  present: TransformState;
  future: TransformState[];
}

function transformsEqual(a: TransformState, b: TransformState): boolean {
  return (
    a.offsetX === b.offsetX &&
    a.offsetY === b.offsetY &&
    a.scale === b.scale &&
    a.rotation === b.rotation &&
    a.flipX === b.flipX
  );
}

export interface EditorSession {
  media: UserMedia | null;
  template: TemplateSource | null;
  manifest: TemplateManifest | null;
  transform: TransformState;
  canUndo: boolean;
  canRedo: boolean;
  templateChroma: ChromaKeySettings;
  templateMask: CutoutMask | null;
  templateNeedsHole: boolean;
  backdrop: BackdropMode;
  trim: VideoTrim;
  isLoading: boolean;
  error: string | null;
  minScale: number;
  maxScale: number;
  setMedia: (file: File) => Promise<void>;
  setCustomTemplate: (file: File) => Promise<void>;
  clearTemplate: () => void;
  clearMedia: () => void;
  setTemplateChroma: (next: ChromaKeySettings) => void;
  setTemplateMask: (next: CutoutMask | null) => void;
  setBackdrop: (next: BackdropMode) => void;
  setTrim: (next: VideoTrim) => void;
  dispatchTransform: (action: TransformAction) => void;
  undo: () => void;
  redo: () => void;
  beginInteraction: () => void;
  endInteraction: () => void;
  clearError: () => void;
}

export function useEditorSession(initialManifest?: TemplateManifest | null): EditorSession {
  const [media, setMediaState] = useState<UserMedia | null>(null);
  const [template, setTemplateState] = useState<TemplateSource | null>(null);
  const [manifest, setManifestState] = useState<TemplateManifest | null>(initialManifest ?? null);
  const [history, setHistory] = useState<TransformHistory>(() => ({
    past: [],
    present: createTransform(),
    future: [],
  }));
  const transform = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const [templateChroma, setTemplateChroma] = useState<ChromaKeySettings>(DEFAULT_CHROMA_KEY);
  const [templateMask, setTemplateMask] = useState<CutoutMask | null>(null);
  const [templateNeedsHole, setTemplateNeedsHole] = useState<boolean>(false);
  const [backdrop, setBackdrop] = useState<BackdropMode>('transparent');
  const [trim, setTrim] = useState<VideoTrim>({ start: 0, end: 1 });
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Keep references to resources for idempotent cleanup
  const mediaRef = useRef<UserMedia | null>(null);
  const templateRef = useRef<TemplateSource | null>(null);
  const customReleaseRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const presentRef = useRef<TransformState>(history.present);
  const bracketedRef = useRef<boolean>(false);
  const bracketedPushedRef = useRef<boolean>(false);
  const gestureActiveRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<number | null>(null);

  // Sync refs when states change
  useEffect(() => {
    mediaRef.current = media;
  }, [media]);

  useEffect(() => {
    templateRef.current = template;
  }, [template]);

  useEffect(() => {
    presentRef.current = history.present;
  }, [history.present]);

  // Clean up all resources on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (mediaRef.current) {
        mediaRef.current.release();
        mediaRef.current = null;
      }
      if (templateRef.current) {
        templateRef.current.release();
        templateRef.current = null;
      }
      if (customReleaseRef.current) {
        customReleaseRef.current();
        customReleaseRef.current = null;
      }
    };
  }, []);

  const clearDebounceTimer = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const resetHistory = useCallback(() => {
    clearDebounceTimer();
    bracketedRef.current = false;
    bracketedPushedRef.current = false;
    gestureActiveRef.current = false;
    const fresh = createTransform();
    presentRef.current = fresh;
    setHistory({ past: [], present: fresh, future: [] });
  }, [clearDebounceTimer]);

  const beginInteraction = useCallback(() => {
    clearDebounceTimer();
    gestureActiveRef.current = false;
    bracketedRef.current = true;
    bracketedPushedRef.current = false;
  }, [clearDebounceTimer]);

  const endInteraction = useCallback(() => {
    bracketedRef.current = false;
    bracketedPushedRef.current = false;
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  // Dispatch transform action with slot and media context
  const dispatchTransform = useCallback(
    (action: TransformAction) => {
      const currentMedia = mediaRef.current;
      if (!currentMedia || !manifest) return;

      const slotW = manifest.slot.width * manifest.naturalWidth;
      const slotH = manifest.slot.height * manifest.naturalHeight;
      const slotAspect = slotH === 0 ? 1 : slotW / slotH;

      const context: TransformContext = {
        mediaWidth: currentMedia.width,
        mediaHeight: currentMedia.height,
        slotAspect,
      };

      const previewNext = reduceTransform(presentRef.current, action, context);
      if (transformsEqual(presentRef.current, previewNext)) return;

      const isContinuous =
        action.type === 'drag' ||
        action.type === 'scale' ||
        action.type === 'zoomAt' ||
        action.type === 'setRotation';

      let pushToPast = false;
      if (isContinuous) {
        if (bracketedRef.current) {
          if (!bracketedPushedRef.current) {
            pushToPast = true;
            bracketedPushedRef.current = true;
          }
        } else {
          if (!gestureActiveRef.current) {
            pushToPast = true;
            gestureActiveRef.current = true;
          }
          clearDebounceTimer();
          debounceTimerRef.current = window.setTimeout(() => {
            gestureActiveRef.current = false;
            debounceTimerRef.current = null;
          }, 400);
        }
      } else {
        clearDebounceTimer();
        gestureActiveRef.current = false;
        pushToPast = true;
      }

      presentRef.current = previewNext;
      setHistory((prev) => {
        const next = reduceTransform(prev.present, action, context);
        if (transformsEqual(prev.present, next)) return prev;
        return pushToPast
          ? { past: [...prev.past.slice(-(MAX_HISTORY - 1)), prev.present], present: next, future: [] }
          : { past: prev.past, present: next, future: [] };
      });
    },
    [clearDebounceTimer, manifest],
  );

  const undo = useCallback(() => {
    clearDebounceTimer();
    gestureActiveRef.current = false;
    bracketedRef.current = false;
    bracketedPushedRef.current = false;
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
  }, [clearDebounceTimer]);

  const redo = useCallback(() => {
    clearDebounceTimer();
    gestureActiveRef.current = false;
    bracketedRef.current = false;
    bracketedPushedRef.current = false;
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const [next, ...rest] = prev.future;
      return {
        past: [...prev.past.slice(-(MAX_HISTORY - 1)), prev.present],
        present: next,
        future: rest,
      };
    });
  }, [clearDebounceTimer]);

  // Set media (photo or video) file
  const setMedia = useCallback(
    async (file: File) => {
      setIsLoading(true);
      setError(null);

      try {
        const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);

        if (isVideo) {
          const loadedVideo = await loadVideoFile(file);
          if (!isMountedRef.current) {
            loadedVideo.release();
            return;
          }

          if (mediaRef.current) {
            mediaRef.current.release();
          }

          mediaRef.current = loadedVideo;
          setMediaState(loadedVideo);
          resetHistory();
          setTrim({ start: 0, end: loadedVideo.duration });
        } else {
          const loadedPhoto = await loadPhotoFile(file);
          if (!isMountedRef.current) {
            loadedPhoto.release();
            return;
          }

          if (mediaRef.current) {
            mediaRef.current.release();
          }

          mediaRef.current = loadedPhoto;
          setMediaState(loadedPhoto);
          resetHistory();
          setTrim({ start: 0, end: 1 });
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Failed to load media';
        setError(msg);
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    [resetHistory],
  );

  // Set custom template using loadCustomTemplateFile
  const setCustomTemplate = useCallback(
    async (file: File) => {
      setIsLoading(true);
      setError(null);

      try {
        const custom = await loadCustomTemplateFile(file);
        if (!isMountedRef.current) {
          custom.release();
          return;
        }

        if (templateRef.current) {
          templateRef.current.release();
        }
        if (customReleaseRef.current) {
          customReleaseRef.current();
        }

        const templateSource = custom.template;
        customReleaseRef.current = custom.release;
        templateRef.current = templateSource;
        setTemplateState(templateSource);
        setManifestState(custom.manifest);
        resetHistory();
        setTemplateMask(null);
        setTemplateNeedsHole(custom.needsHole);
        if (templateSource.kind === 'video') {
          setTemplateChroma({
            ...DEFAULT_CHROMA_KEY,
            enabled: custom.needsHole,
            color: averageCornerColor(templateSource.source),
          });
        } else {
          setTemplateChroma(DEFAULT_CHROMA_KEY);
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        const msg = err instanceof Error ? err.message : 'Failed to process custom frame';
        setError(msg);
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    [resetHistory],
  );

  const clearTemplate = useCallback(() => {
    if (templateRef.current) {
      templateRef.current.release();
      templateRef.current = null;
    }
    if (customReleaseRef.current) {
      customReleaseRef.current();
      customReleaseRef.current = null;
    }
    setTemplateState(null);
    setManifestState(null);
    resetHistory();
    setTemplateChroma(DEFAULT_CHROMA_KEY);
    setTemplateMask(null);
    setTemplateNeedsHole(false);
  }, [resetHistory]);

  const clearMedia = useCallback(() => {
    if (mediaRef.current) {
      mediaRef.current.release();
      mediaRef.current = null;
    }
    setMediaState(null);
    setTrim({ start: 0, end: 1 });
    resetHistory();
  }, [resetHistory]);

  return {
    media,
    template,
    manifest,
    transform,
    canUndo,
    canRedo,
    templateChroma,
    templateMask,
    templateNeedsHole,
    backdrop,
    trim,
    isLoading,
    error,
    minScale: MIN_SCALE,
    maxScale: MAX_SCALE,
    setMedia,
    setCustomTemplate,
    clearTemplate,
    clearMedia,
    setTemplateChroma,
    setTemplateMask,
    setBackdrop,
    setTrim,
    dispatchTransform,
    undo,
    redo,
    beginInteraction,
    endInteraction,
    clearError,
  };
}
