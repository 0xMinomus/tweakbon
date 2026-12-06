import {
  useRef,
  useEffect,
  useState,
  useCallback,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { drawFrame } from '../features/render/compositor';
import type { UserMedia, TemplateSource } from '../types/media';
import type { TemplateManifest } from '../types/template';
import type {
  BackdropMode,
  TransformState,
  CutoutMask,
  ChromaKeySettings,
  VideoTrim,
} from '../types/editor';
import {
  containScale,
  drawSizeInSlot,
  MIN_SCALE,
  MAX_SCALE,
  type TransformAction,
} from '../features/editor/transform';
import { Button } from './Button';

export type CanvasBackdrop = BackdropMode;

export interface CanvasStageProps {
  template: TemplateSource;
  media: UserMedia;
  manifest: TemplateManifest;
  transform: TransformState;
  templateMask?: CutoutMask | null;
  templateChroma?: ChromaKeySettings;
  trim?: VideoTrim;
  onAction: (action: TransformAction) => void;
  className?: string;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  snapEnabled?: boolean;
  onToggleSnap?: () => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
  isPeeking?: boolean;
  onTogglePeek?: () => void;
  backdrop?: CanvasBackdrop;
}

type ActiveGesture = 'drag' | 'pinch' | 'resize' | 'rotate' | null;
type CornerKey = 'nw' | 'ne' | 'sw' | 'se';

const SNAP_OFFSET_THRESHOLD = 0.018;
const SNAP_ANGLE_DEG_THRESHOLD = 2.5;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_MAX_DIST = 28;
const WHEEL_END_DEBOUNCE_MS = 250;

function computeSlotAspect(manifest: TemplateManifest): number {
  const slotW = manifest.slot.width * manifest.naturalWidth;
  const slotH = manifest.slot.height * manifest.naturalHeight;
  return slotH > 0 ? slotW / slotH : 1;
}

function getBackdropColor(backdrop: CanvasBackdrop): string | undefined {
  switch (backdrop) {
    case 'white':
      return '#FFFFFF';
    case 'black':
      return '#000000';
    case 'cream':
      return 'var(--paper)';
    case 'transparent':
    default:
      return undefined;
  }
}

export function CanvasStage({
  template,
  media,
  manifest,
  transform,
  templateMask,
  templateChroma,
  trim,
  onAction,
  className = '',
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  snapEnabled,
  onToggleSnap,
  onInteractionStart,
  onInteractionEnd,
  isPeeking,
  onTogglePeek,
  backdrop = 'transparent',
}: CanvasStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [localSnap, setLocalSnap] = useState(true);
  const [localPeek, setLocalPeek] = useState(false);
  const [spacePeek, setSpacePeek] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [activeGesture, setActiveGesture] = useState<ActiveGesture>(null);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  const isSnapEnabled = snapEnabled ?? localSnap;
  const isPeekActive = (isPeeking ?? localPeek) || spacePeek;

  // Latest-value refs for event listeners and rAF rendering
  const trimRef = useRef<VideoTrim | undefined>(trim);
  const transformRef = useRef<TransformState>(transform);
  const manifestRef = useRef<TemplateManifest>(manifest);
  const onActionRef = useRef(onAction);
  const onInteractionStartRef = useRef(onInteractionStart);
  const onInteractionEndRef = useRef(onInteractionEnd);
  const isSnapEnabledRef = useRef(isSnapEnabled);

  const canvasSizeRef = useRef<{
    cssW: number;
    cssH: number;
    targetW: number;
    targetH: number;
    dpr: number;
  }>({ cssW: 0, cssH: 0, targetW: 0, targetH: 0, dpr: 1 });

  const renderStateRef = useRef({
    template,
    media,
    manifest,
    transform,
    templateMask,
    templateChroma,
    trim,
    backdrop,
    isPeekActive,
  });

  const pendingRafRef = useRef<number | null>(null);

  useEffect(() => {
    trimRef.current = trim;
  }, [trim]);

  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  useEffect(() => {
    manifestRef.current = manifest;
  }, [manifest]);

  useEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);

  useEffect(() => {
    onInteractionStartRef.current = onInteractionStart;
  }, [onInteractionStart]);

  useEffect(() => {
    onInteractionEndRef.current = onInteractionEnd;
  }, [onInteractionEnd]);

  useEffect(() => {
    isSnapEnabledRef.current = isSnapEnabled;
  }, [isSnapEnabled]);

  // Interaction burst lifecycle (for undo snapshots)
  const interactionActiveRef = useRef(false);
  const wheelEndTimerRef = useRef<number | null>(null);

  const beginInteraction = useCallback(() => {
    if (!interactionActiveRef.current) {
      interactionActiveRef.current = true;
      onInteractionStartRef.current?.();
    }
  }, []);

  const endInteraction = useCallback(() => {
    if (interactionActiveRef.current) {
      interactionActiveRef.current = false;
      onInteractionEndRef.current?.();
    }
  }, []);

  useEffect(() => {
    return () => {
      if (pendingRafRef.current !== null) {
        cancelAnimationFrame(pendingRafRef.current);
        pendingRafRef.current = null;
      }
      if (wheelEndTimerRef.current !== null) {
        window.clearTimeout(wheelEndTimerRef.current);
        wheelEndTimerRef.current = null;
      }
      if (interactionActiveRef.current) {
        interactionActiveRef.current = false;
        onInteractionEndRef.current?.();
      }
    };
  }, []);

  // Pointer/gesture refs
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(transform.scale);
  const pinchLastMidRef = useRef<{ x: number; y: number } | null>(null);

  const unsnappedOffsetRef = useRef<{ x: number; y: number }>({
    x: transform.offsetX,
    y: transform.offsetY,
  });
  const virtualOffsetRef = useRef<{ x: number; y: number }>({
    x: transform.offsetX,
    y: transform.offsetY,
  });

  const resizeGestureRef = useRef<{
    pointerId: number;
    centerXClient: number;
    centerYClient: number;
    startDist: number;
    startScale: number;
  } | null>(null);

  const rotateGestureRef = useRef<{
    pointerId: number;
    centerXClient: number;
    centerYClient: number;
    startPointerAngle: number;
    startRotation: number;
  } | null>(null);

  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const tapStartRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  // Handle video media playback
  useEffect(() => {
    if (media.kind !== 'video') return;
    const video = media.source;
    video.muted = true;
    const currentTrim = trimRef.current;
    const start = currentTrim ? currentTrim.start : 0;
    if (video.currentTime < start) {
      video.currentTime = start;
    }
    void video
      .play()
      .then(() => {
        setIsPlaying(true);
      })
      .catch(() => {
        setIsPlaying(false);
      });
  }, [media]);

  const togglePlay = () => {
    if (media.kind !== 'video') return;
    const video = media.source;
    if (video.paused) {
      void video.play().catch(() => {});
      setIsPlaying(true);
    } else {
      video.pause();
      setIsPlaying(false);
    }
  };

  const handleToggleSnap = () => {
    if (onToggleSnap) {
      onToggleSnap();
    } else {
      setLocalSnap((prev) => !prev);
    }
  };

  const handleTogglePeek = () => {
    if (onTogglePeek) {
      onTogglePeek();
    } else {
      setLocalPeek((prev) => !prev);
    }
  };

  const renderOnce = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { targetW, targetH, dpr } = canvasSizeRef.current;
    const state = renderStateRef.current;

    if (targetW > 0 && targetH > 0) {
      drawFrame(
        ctx,
        {
          template: state.template,
          media: state.media,
          manifest: state.manifest,
          transform: state.transform,
          templateMask: state.templateMask,
          templateChroma: state.templateChroma,
          trim: state.trim,
          backdrop: state.backdrop,
          templateOpacity: state.isPeekActive ? 0.35 : 1,
        },
        targetW,
        targetH,
      );

      if (state.isPeekActive && state.media.width > 0 && state.media.height > 0) {
        const slot = state.manifest.slot;
        const slotX = slot.x * targetW;
        const slotY = slot.y * targetH;
        const slotW = slot.width * targetW;
        const slotH = slot.height * targetH;

        ctx.save();
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 2 * dpr;
        ctx.setLineDash([8 * dpr, 5 * dpr]);
        const polygon = state.manifest.slotPolygon;
        if (polygon && polygon.length >= 3) {
          ctx.beginPath();
          ctx.moveTo(polygon[0].x * targetW, polygon[0].y * targetH);
          for (let i = 1; i < polygon.length; i++) {
            ctx.lineTo(polygon[i].x * targetW, polygon[i].y * targetH);
          }
          ctx.closePath();
          ctx.stroke();
        } else {
          ctx.strokeRect(slotX, slotY, slotW, slotH);
        }
        ctx.restore();
      }
    }

    if (state.media.kind === 'video') {
      const video = state.media.source;
      const currentTrim = state.trim;
      const start = currentTrim ? currentTrim.start : 0;
      const end = currentTrim ? currentTrim.end : state.media.duration || 1;
      if (video.currentTime >= end || video.currentTime < start) {
        video.currentTime = start;
      }
    }
  }, []);

  const scheduleRender = useCallback(() => {
    if (pendingRafRef.current !== null) return;
    pendingRafRef.current = requestAnimationFrame(() => {
      pendingRafRef.current = null;
      renderOnce();
    });
  }, [renderOnce]);

  // Measure canvas size via ResizeObserver only on mount / manifest aspect change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const measureAndResize = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.round(rect.width);
      const cssH = Math.round(rect.height);
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);

      const prev = canvasSizeRef.current;
      if (
        prev.cssW !== cssW ||
        prev.cssH !== cssH ||
        prev.targetW !== targetW ||
        prev.targetH !== targetH ||
        prev.dpr !== dpr
      ) {
        canvasSizeRef.current = { cssW, cssH, targetW, targetH, dpr };
      }

      if (prev.cssW !== cssW || prev.cssH !== cssH) {
        setStageSize((s) => (s.width === cssW && s.height === cssH ? s : { width: cssW, height: cssH }));
      }

      if (targetW > 0 && targetH > 0) {
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        renderOnce();
      }
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            measureAndResize();
          })
        : null;
    resizeObserver?.observe(canvas);

    measureAndResize();

    return () => {
      resizeObserver?.disconnect();
    };
  }, [manifest.naturalWidth, manifest.naturalHeight, renderOnce]);

  // Keep renderStateRef synced and coalesce static photo+photo renders through rAF
  useEffect(() => {
    renderStateRef.current = {
      template,
      media,
      manifest,
      transform,
      templateMask,
      templateChroma,
      trim,
      backdrop,
      isPeekActive,
    };

    if (template.kind === 'image' && media.kind === 'photo') {
      scheduleRender();
    }
  }, [template, media, manifest, transform, templateMask, templateChroma, trim, backdrop, isPeekActive, scheduleRender]);

  // Continuous rAF loop for video template or user video (never restarted by transform changes)
  useEffect(() => {
    if (template.kind !== 'video' && media.kind !== 'video') return;

    let animId = 0;
    let isMounted = true;

    const tick = () => {
      if (!isMounted) return;
      renderOnce();
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);

    return () => {
      isMounted = false;
      cancelAnimationFrame(animId);
    };
  }, [template, media, renderOnce]);

  // Cursor-anchored wheel zoom
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();

      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      let rawDelta = e.deltaY;
      if (e.deltaMode === 1) rawDelta *= 16;
      else if (e.deltaMode === 2) rawDelta *= rect.height;

      const clampedDelta = Math.max(-240, Math.min(240, rawDelta));
      if (clampedDelta === 0) return;

      beginInteraction();
      if (wheelEndTimerRef.current !== null) {
        window.clearTimeout(wheelEndTimerRef.current);
      }
      wheelEndTimerRef.current = window.setTimeout(() => {
        wheelEndTimerRef.current = null;
        endInteraction();
      }, WHEEL_END_DEBOUNCE_MS);

      const sensitivity = e.ctrlKey ? 0.01 : 0.0018;
      const factor = Math.exp(-clampedDelta * sensitivity);

      const cur = transformRef.current;
      const oldScale = cur.scale;
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, oldScale * factor));
      if (nextScale === oldScale || oldScale <= 0) return;

      const slot = manifestRef.current.slot;
      const slotCssW = slot.width * rect.width;
      const slotCssH = slot.height * rect.height;

      if (slotCssW > 0 && slotCssH > 0) {
        const slotCenterX = rect.left + (slot.x + slot.width / 2) * rect.width;
        const slotCenterY = rect.top + (slot.y + slot.height / 2) * rect.height;
        const anchorX = (e.clientX - slotCenterX) / slotCssW;
        const anchorY = (e.clientY - slotCenterY) / slotCssH;
        onActionRef.current({ type: 'zoomAt', scale: nextScale, anchorX, anchorY });
      } else {
        onActionRef.current({ type: 'scale', scale: nextScale });
      }
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [beginInteraction, endInteraction]);

  const toggleDoubleFit = useCallback(() => {
    const cur = transformRef.current;
    const slotAspect = computeSlotAspect(manifestRef.current);
    const fitContainScale = containScale(media.width, media.height, slotAspect);
    const isAtCover =
      Math.abs(cur.scale - 1) < 0.01 &&
      Math.abs(cur.offsetX) < 0.01 &&
      Math.abs(cur.offsetY) < 0.01;
    const mode = isAtCover && Math.abs(fitContainScale - 1) > 0.01 ? 'contain' : 'cover';

    beginInteraction();
    onActionRef.current({ type: 'fit', mode });
    endInteraction();
  }, [beginInteraction, endInteraction, media.height, media.width]);

  // Canvas pointer handlers (drag, two-finger pinch+pan, double-tap)
  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pointers = activePointersRef.current;
    if (pointers.size === 1) {
      beginInteraction();
      setActiveGesture('drag');
      unsnappedOffsetRef.current = {
        x: transformRef.current.offsetX,
        y: transformRef.current.offsetY,
      };
      virtualOffsetRef.current = {
        x: transformRef.current.offsetX,
        y: transformRef.current.offsetY,
      };
      tapStartRef.current =
        e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, moved: false } : null;
    } else if (pointers.size === 2) {
      tapStartRef.current = null;
      setSnapGuides({ x: false, y: false });
      setActiveGesture('pinch');
      const points = Array.from(pointers.values());
      pinchStartDistRef.current = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      pinchStartScaleRef.current = transformRef.current.scale;
      pinchLastMidRef.current = {
        x: (points[0].x + points[1].x) / 2,
        y: (points[0].y + points[1].y) / 2,
      };
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pointers = activePointersRef.current;
    const prevPos = pointers.get(e.pointerId);
    if (!prevPos) return;

    const currentPos = { x: e.clientX, y: e.clientY };
    pointers.set(e.pointerId, currentPos);

    if (tapStartRef.current) {
      const dist = Math.hypot(currentPos.x - tapStartRef.current.x, currentPos.y - tapStartRef.current.y);
      if (dist > 8) {
        tapStartRef.current.moved = true;
      }
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    let { cssW, cssH } = canvasSizeRef.current;
    if (cssW <= 0 || cssH <= 0) {
      const rect = canvas.getBoundingClientRect();
      cssW = rect.width;
      cssH = rect.height;
    }
    const slotCssW = manifest.slot.width * cssW;
    const slotCssH = manifest.slot.height * cssH;
    if (slotCssW <= 0 || slotCssH <= 0) return;

    if (pointers.size === 1) {
      const rawDeltaX = (currentPos.x - prevPos.x) / slotCssW;
      const rawDeltaY = (currentPos.y - prevPos.y) / slotCssH;

      const unsnapped = unsnappedOffsetRef.current;
      const virtual = virtualOffsetRef.current;
      unsnapped.x += rawDeltaX;
      unsnapped.y += rawDeltaY;

      let targetX = unsnapped.x;
      let targetY = unsnapped.y;
      let guideX = false;
      let guideY = false;

      if (isSnapEnabledRef.current && !e.shiftKey) {
        if (Math.abs(unsnapped.x) <= SNAP_OFFSET_THRESHOLD) {
          targetX = 0;
          guideX = true;
        }
        if (Math.abs(unsnapped.y) <= SNAP_OFFSET_THRESHOLD) {
          targetY = 0;
          guideY = true;
        }
      }

      const deltaX = targetX - virtual.x;
      const deltaY = targetY - virtual.y;
      virtual.x = targetX;
      virtual.y = targetY;

      setSnapGuides((prev) => (prev.x === guideX && prev.y === guideY ? prev : { x: guideX, y: guideY }));
      if (deltaX !== 0 || deltaY !== 0) {
        onAction({ type: 'drag', deltaX, deltaY });
      }
    } else if (pointers.size === 2 && pinchStartDistRef.current !== null && pinchLastMidRef.current !== null) {
      const pts = Array.from(pointers.values());
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const currentMid = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2,
      };

      const midDeltaX = (currentMid.x - pinchLastMidRef.current.x) / slotCssW;
      const midDeltaY = (currentMid.y - pinchLastMidRef.current.y) / slotCssH;
      pinchLastMidRef.current = currentMid;

      if (pinchStartDistRef.current > 0) {
        const ratio = currentDist / pinchStartDistRef.current;
        const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, pinchStartScaleRef.current * ratio));
        onAction({ type: 'scale', scale: newScale });
      }
      if (midDeltaX !== 0 || midDeltaY !== 0) {
        onAction({ type: 'drag', deltaX: midDeltaX, deltaY: midDeltaY });
      }
    }
  };

  const finishCanvasPointer = (e: ReactPointerEvent<HTMLCanvasElement>, isCancel: boolean) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pointers = activePointersRef.current;
    pointers.delete(e.pointerId);

    if (pointers.size === 1) {
      pinchStartDistRef.current = null;
      pinchLastMidRef.current = null;
      unsnappedOffsetRef.current = {
        x: transformRef.current.offsetX,
        y: transformRef.current.offsetY,
      };
      virtualOffsetRef.current = {
        x: transformRef.current.offsetX,
        y: transformRef.current.offsetY,
      };
      setActiveGesture('drag');
      return;
    }

    if (pointers.size === 0) {
      pinchStartDistRef.current = null;
      pinchLastMidRef.current = null;
      setSnapGuides({ x: false, y: false });
      setActiveGesture(null);
      endInteraction();

      const tap = tapStartRef.current;
      tapStartRef.current = null;
      if (!isCancel && tap && !tap.moved && e.pointerType === 'touch') {
        const now = Date.now();
        const prev = lastTapRef.current;
        const dist = Math.hypot(e.clientX - prev.x, e.clientY - prev.y);
        if (now - prev.time <= DOUBLE_TAP_MS && dist <= DOUBLE_TAP_MAX_DIST) {
          lastTapRef.current = { time: 0, x: 0, y: 0 };
          toggleDoubleFit();
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        }
      }
    }
  };

  // Overlay geometry calculation
  const slotAspect = computeSlotAspect(manifest);
  const sizeInSlot = drawSizeInSlot(media.width, media.height, slotAspect, transform.scale);
  const slotX = manifest.slot.x * stageSize.width;
  const slotY = manifest.slot.y * stageSize.height;
  const slotW = manifest.slot.width * stageSize.width;
  const slotH = manifest.slot.height * stageSize.height;
  const boxW = sizeInSlot.width * slotW;
  const boxH = sizeInSlot.height * slotH;
  const centerX = slotX + slotW / 2 + transform.offsetX * slotW;
  const centerY = slotY + slotH / 2 + transform.offsetY * slotH;
  const rotationDeg = (transform.rotation * 180) / Math.PI;
  const displayDeg = Math.round(((rotationDeg % 360) + 360) % 360);

  // Place rotation knob outward when it fits comfortably inside the stage; otherwise place inside
  const outwardDist = boxH / 2 + 26;
  const outwardX = centerX + outwardDist * Math.sin(transform.rotation);
  const outwardY = centerY - outwardDist * Math.cos(transform.rotation);
  const fitsOutward =
    outwardX >= 12 &&
    outwardX <= stageSize.width - 12 &&
    outwardY >= 12 &&
    outwardY <= stageSize.height - 12;

  // Corner resize handle handlers
  const handleResizePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const centerXClient = rect.left + centerX;
    const centerYClient = rect.top + centerY;
    const startDist = Math.max(8, Math.hypot(e.clientX - centerXClient, e.clientY - centerYClient));

    e.currentTarget.setPointerCapture(e.pointerId);
    beginInteraction();
    setActiveGesture('resize');
    resizeGestureRef.current = {
      pointerId: e.pointerId,
      centerXClient,
      centerYClient,
      startDist,
      startScale: transformRef.current.scale,
    };
  };

  const handleResizePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = resizeGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dist = Math.hypot(e.clientX - gesture.centerXClient, e.clientY - gesture.centerYClient);
    const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, gesture.startScale * (dist / gesture.startDist)));
    onAction({ type: 'scale', scale: nextScale });
  };

  const handleResizePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = resizeGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    resizeGestureRef.current = null;
    setActiveGesture(null);
    endInteraction();
  };

  // Top rotation handle handlers
  const handleRotatePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const centerXClient = rect.left + centerX;
    const centerYClient = rect.top + centerY;
    const startPointerAngle = Math.atan2(e.clientY - centerYClient, e.clientX - centerXClient);

    e.currentTarget.setPointerCapture(e.pointerId);
    beginInteraction();
    setActiveGesture('rotate');
    rotateGestureRef.current = {
      pointerId: e.pointerId,
      centerXClient,
      centerYClient,
      startPointerAngle,
      startRotation: transformRef.current.rotation,
    };
  };

  const handleRotatePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = rotateGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const curAngle = Math.atan2(e.clientY - gesture.centerYClient, e.clientX - gesture.centerXClient);
    let deltaAngle = curAngle - gesture.startPointerAngle;
    if (deltaAngle > Math.PI) deltaAngle -= 2 * Math.PI;
    if (deltaAngle < -Math.PI) deltaAngle += 2 * Math.PI;

    let nextRad = gesture.startRotation + deltaAngle;
    if (isSnapEnabledRef.current && !e.shiftKey) {
      const deg = ((nextRad * 180) / Math.PI) % 360;
      const normDeg = deg < 0 ? deg + 360 : deg;
      const snapTargets = [0, 90, 180, 270, 360];
      for (const target of snapTargets) {
        if (Math.abs(normDeg - target) <= SNAP_ANGLE_DEG_THRESHOLD) {
          nextRad = ((target % 360) * Math.PI) / 180;
          break;
        }
      }
    }

    onAction({ type: 'setRotation', radians: nextRad });
  };

  const handleRotatePointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = rotateGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    rotateGestureRef.current = null;
    setActiveGesture(null);
    endInteraction();
  };

  // Keyboard navigation
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      if (e.shiftKey && onRedo) {
        e.preventDefault();
        if (canRedo) onRedo();
      } else if (!e.shiftKey && onUndo) {
        e.preventDefault();
        if (canUndo) onUndo();
      }
      return;
    }

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && onRedo) {
      e.preventDefault();
      if (canRedo) onRedo();
      return;
    }

    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      setSpacePeek(true);
      return;
    }

    const shiftMultiplier = e.shiftKey ? 10 : 1;
    const baseStep = 0.02 * shiftMultiplier;

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        onAction({ type: 'drag', deltaX: -baseStep, deltaY: 0 });
        break;
      case 'ArrowRight':
        e.preventDefault();
        onAction({ type: 'drag', deltaX: baseStep, deltaY: 0 });
        break;
      case 'ArrowUp':
        e.preventDefault();
        onAction({ type: 'drag', deltaX: 0, deltaY: -baseStep });
        break;
      case 'ArrowDown':
        e.preventDefault();
        onAction({ type: 'drag', deltaX: 0, deltaY: baseStep });
        break;
      case '+':
      case '=':
        e.preventDefault();
        onAction({ type: 'scale', scale: transform.scale + (e.shiftKey ? 0.2 : 0.05) });
        break;
      case '-':
      case '_':
        e.preventDefault();
        onAction({ type: 'scale', scale: transform.scale - (e.shiftKey ? 0.2 : 0.05) });
        break;
      case 'r':
      case 'R':
        e.preventDefault();
        onAction({ type: 'rotate', deltaRadians: Math.PI / 12 });
        break;
      case '0':
        e.preventDefault();
        onAction({ type: 'reset' });
        break;
      default:
        break;
    }
  };

  const handleKeyUp = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      setSpacePeek(false);
    }
  };

  // Accessible description of the current placement
  const accessibleLabel = `Kanvas pratinjau twibbon untuk ${manifest.name}. Skala: ${Math.round(
    transform.scale * 100,
  )} persen. Geser horizontal: ${Math.round(transform.offsetX * 100)} persen. Geser vertikal: ${Math.round(
    transform.offsetY * 100,
  )} persen. Gunakan tombol panah untuk menggeser media.`;

  const templateAspect = manifest.naturalHeight > 0 ? manifest.naturalWidth / manifest.naturalHeight : 1;
  const frameWidthExpr = `min(100%, calc(74vh * ${templateAspect}))`;
  const showOverlay =
    (isHovered || isFocused || activeGesture !== null || isPeekActive) &&
    stageSize.width > 0 &&
    stageSize.height > 0 &&
    media.width > 0 &&
    media.height > 0;

  const corners: Array<{ key: CornerKey; top: string; left: string; cursor: string }> = [
    { key: 'nw', top: '0%', left: '0%', cursor: 'nwse-resize' },
    { key: 'ne', top: '0%', left: '100%', cursor: 'nesw-resize' },
    { key: 'sw', top: '100%', left: '0%', cursor: 'nesw-resize' },
    { key: 'se', top: '100%', left: '100%', cursor: 'nwse-resize' },
  ];

  const hasUndoRedo = Boolean(onUndo || onRedo);

  return (
    <div
      ref={containerRef}
      className={`canvas-stage-wrapper ${className}`}
      style={{
        width: '100%',
        maxWidth: '680px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      {/* Compact Neo-Brutalist Mini-Toolbar */}
      <div
        role="toolbar"
        aria-label="Alat kanvas"
        style={{
          width: frameWidthExpr,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '8px',
          marginBottom: '10px',
          padding: '6px 8px',
          backgroundColor: 'var(--paper)',
          border: '3px solid var(--ink)',
          borderRadius: 'var(--radius)',
          boxShadow: '4px 4px 0 var(--ink)',
        }}
      >
        {hasUndoRedo && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {onUndo && (
              <Button
                type="button"
                size="sm"
                variant="sand"
                onClick={onUndo}
                disabled={!canUndo}
                aria-label="Urungkan perubahan terakhir"
              >
                Urungkan
              </Button>
            )}
            {onRedo && (
              <Button
                type="button"
                size="sm"
                variant="sand"
                onClick={onRedo}
                disabled={!canRedo}
                aria-label="Ulangi perubahan"
              >
                Ulangi
              </Button>
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto', flexWrap: 'wrap' }}>
          <Button
            type="button"
            size="sm"
            variant={isSnapEnabled ? 'mint' : 'secondary'}
            onClick={handleToggleSnap}
            aria-pressed={isSnapEnabled}
            aria-label={isSnapEnabled ? 'Nonaktifkan magnet perataan' : 'Aktifkan magnet perataan'}
            title="Magnet perataan tengah & sudut (tahan Shift untuk abaikan)"
          >
            Magnet
          </Button>
          <Button
            type="button"
            size="sm"
            variant={isPeekActive ? 'sky' : 'secondary'}
            onClick={handleTogglePeek}
            aria-pressed={isPeekActive}
            aria-label="Intip seluruh foto di balik template"
            title="Intip foto (atau tahan Spasi saat kanvas fokus)"
          >
            Intip foto
          </Button>
          {media.kind === 'video' && (
            <Button
              type="button"
              size="sm"
              variant={isPlaying ? 'mint' : 'sand'}
              onClick={togglePlay}
              aria-pressed={isPlaying}
              aria-label={isPlaying ? 'Jeda pemutaran video' : 'Putar video'}
            >
              {isPlaying ? 'Jeda' : 'Putar'}
            </Button>
          )}
        </div>
      </div>

      {/* Stage Container */}
      <div
        className={backdrop === 'transparent' ? 'checkerboard-bg' : undefined}
        onPointerEnter={() => setIsHovered(true)}
        onPointerLeave={() => setIsHovered(false)}
        style={{
          width: frameWidthExpr,
          aspectRatio: `${manifest.naturalWidth} / ${manifest.naturalHeight}`,
          border: '3px solid var(--ink)',
          borderRadius: 'var(--radius)',
          boxShadow: '6px 6px 0 var(--ink)',
          backgroundColor: getBackdropColor(backdrop),
          overflow: 'hidden',
          touchAction: 'none',
          position: 'relative',
        }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={accessibleLabel}
          tabIndex={0}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            setIsFocused(false);
            setSpacePeek(false);
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishCanvasPointer(e, false)}
          onPointerCancel={(e) => finishCanvasPointer(e, true)}
          onDoubleClick={toggleDoubleFit}
          onKeyDown={handleKeyDown}
          onKeyUp={handleKeyUp}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            cursor: activeGesture === 'drag' ? 'grabbing' : 'grab',
          }}
        />

        {/* Direct On-Canvas Manipulation Overlay (HTML/SVG, never exported) */}
        {showOverlay && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              overflow: 'hidden',
            }}
          >
            {/* Center Alignment Snap Guides */}
            {activeGesture === 'drag' && (snapGuides.x || snapGuides.y) && (
              <svg
                width={stageSize.width}
                height={stageSize.height}
                viewBox={`0 0 ${stageSize.width} ${stageSize.height}`}
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  pointerEvents: 'none',
                }}
              >
                {snapGuides.x && (
                  <>
                    <line
                      x1={slotX + slotW / 2}
                      y1={0}
                      x2={slotX + slotW / 2}
                      y2={stageSize.height}
                      stroke="var(--ink)"
                      strokeWidth={3}
                      strokeDasharray="6 4"
                    />
                    <line
                      x1={slotX + slotW / 2}
                      y1={0}
                      x2={slotX + slotW / 2}
                      y2={stageSize.height}
                      stroke="var(--pink)"
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                    />
                  </>
                )}
                {snapGuides.y && (
                  <>
                    <line
                      x1={0}
                      y1={slotY + slotH / 2}
                      x2={stageSize.width}
                      y2={slotY + slotH / 2}
                      stroke="var(--ink)"
                      strokeWidth={3}
                      strokeDasharray="6 4"
                    />
                    <line
                      x1={0}
                      y1={slotY + slotH / 2}
                      x2={stageSize.width}
                      y2={slotY + slotH / 2}
                      stroke="var(--pink)"
                      strokeWidth={1.5}
                      strokeDasharray="6 4"
                    />
                  </>
                )}
              </svg>
            )}

            {/* Photo Bounding Box + Corner Resize & Top Rotation Handles */}
            <div
              style={{
                position: 'absolute',
                left: `${centerX}px`,
                top: `${centerY}px`,
                width: `${boxW}px`,
                height: `${boxH}px`,
                transform: `translate(-50%, -50%) rotate(${rotationDeg}deg)`,
                border: '2px dashed var(--ink)',
                boxShadow: '0 0 0 1px #FFFFFF, inset 0 0 0 1px #FFFFFF',
                pointerEvents: 'none',
              }}
            >
              {/* Top Rotation Stem & Handle */}
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: fitsOutward ? '-26px' : '0px',
                  height: fitsOutward ? '26px' : '22px',
                  width: '2px',
                  backgroundColor: 'var(--ink)',
                  transform: 'translateX(-50%)',
                  pointerEvents: 'none',
                }}
              />
              <div
                onPointerDown={handleRotatePointerDown}
                onPointerMove={handleRotatePointerMove}
                onPointerUp={handleRotatePointerEnd}
                onPointerCancel={handleRotatePointerEnd}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: fitsOutward ? '-26px' : '22px',
                  width: '16px',
                  height: '16px',
                  borderRadius: '9999px',
                  backgroundColor: 'var(--pink)',
                  border: '2px solid var(--ink)',
                  boxShadow: '2px 2px 0 var(--ink)',
                  transform: 'translate(-50%, -50%)',
                  pointerEvents: 'auto',
                  touchAction: 'none',
                  cursor: activeGesture === 'rotate' ? 'grabbing' : 'grab',
                }}
              />

              {/* 4 Corner Resize Handles */}
              {corners.map((corner) => (
                <div
                  key={corner.key}
                  onPointerDown={handleResizePointerDown}
                  onPointerMove={handleResizePointerMove}
                  onPointerUp={handleResizePointerEnd}
                  onPointerCancel={handleResizePointerEnd}
                  style={{
                    position: 'absolute',
                    top: corner.top,
                    left: corner.left,
                    width: '14px',
                    height: '14px',
                    backgroundColor: 'var(--sun)',
                    border: '2px solid var(--ink)',
                    boxShadow: '2px 2px 0 var(--ink)',
                    transform: 'translate(-50%, -50%)',
                    pointerEvents: 'auto',
                    touchAction: 'none',
                    cursor: corner.cursor,
                  }}
                />
              ))}
            </div>

            {/* Live Rotation Degree Badge */}
            {activeGesture === 'rotate' && (
              <div
                style={{
                  position: 'absolute',
                  top: '12px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  padding: '3px 10px',
                  backgroundColor: 'var(--ink)',
                  color: 'var(--paper)',
                  border: '2px solid var(--paper)',
                  borderRadius: 'var(--radius)',
                  boxShadow: '3px 3px 0 var(--pink)',
                  fontWeight: 900,
                  fontSize: '13px',
                  letterSpacing: '0.03em',
                  pointerEvents: 'none',
                }}
              >
                {displayDeg}°
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
