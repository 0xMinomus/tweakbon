import type { DrawSize, TransformState } from '../../types/editor';

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 6;

export type TransformAction =
  | { type: 'drag'; deltaX: number; deltaY: number }
  | { type: 'scale'; scale: number }
  | { type: 'zoomAt'; scale: number; anchorX: number; anchorY: number }
  | { type: 'rotate'; deltaRadians: number }
  | { type: 'setRotation'; radians: number }
  | { type: 'fit'; mode: 'cover' | 'contain' }
  | { type: 'center' }
  | { type: 'flip' }
  | { type: 'reset' };

export interface SnapOptions {
  snapCenter?: boolean;
  snapAngle?: boolean;
}

export interface SnapResult {
  state: TransformState;
  snappedX: boolean;
  snappedY: boolean;
  snappedAngle: boolean;
}

export interface TransformContext {
  mediaWidth: number;
  mediaHeight: number;
  /** slot width / slot height, in template pixels */
  slotAspect: number;
}

export function createTransform(): TransformState {
  return {
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    rotation: 0,
    flipX: false,
  };
}

function normalizeRotation(radians: number): number {
  if (!Number.isFinite(radians)) return 0;
  const twoPi = 2 * Math.PI;
  let next = radians % twoPi;
  if (next < 0) {
    next += twoPi;
  }
  if (next >= twoPi || Object.is(next, -0)) {
    next = 0;
  }
  return next;
}

export function containScale(mediaWidth: number, mediaHeight: number, slotAspect: number): number {
  if (
    !Number.isFinite(mediaWidth) ||
    !Number.isFinite(mediaHeight) ||
    !Number.isFinite(slotAspect) ||
    mediaWidth <= 0 ||
    mediaHeight <= 0 ||
    slotAspect <= 0
  ) {
    return 1;
  }
  const mediaAspect = mediaWidth / mediaHeight;
  const ratio = mediaAspect >= slotAspect ? slotAspect / mediaAspect : mediaAspect / slotAspect;
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, ratio));
}

export function drawSizeInSlot(
  mediaWidth: number,
  mediaHeight: number,
  slotAspect: number,
  scale: number,
): DrawSize {
  if (mediaWidth <= 0 || mediaHeight <= 0 || slotAspect <= 0) {
    const fallbackScale = Number.isFinite(scale) ? scale : MIN_SCALE;
    return { width: fallbackScale, height: fallbackScale };
  }

  const effectiveScale = Number.isFinite(scale) ? scale : MIN_SCALE;
  const mediaAspect = mediaWidth / mediaHeight;

  if (mediaAspect >= slotAspect) {
    return {
      width: (effectiveScale * mediaAspect) / slotAspect,
      height: effectiveScale,
    };
  }

  return {
    width: effectiveScale,
    height: (effectiveScale * slotAspect) / mediaAspect,
  };
}

function rotatedBoundsInSlot(
  draw: DrawSize,
  rotation: number,
  slotAspect = 1,
): { bboxW: number; bboxH: number } {
  const angle = Number.isFinite(rotation) ? rotation : 0;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));

  const w = Number.isFinite(draw.width) ? Math.max(0, draw.width) : 0;
  const h = Number.isFinite(draw.height) ? Math.max(0, draw.height) : 0;
  const aspect = Number.isFinite(slotAspect) && slotAspect > 0 ? slotAspect : 1;

  return {
    bboxW: w * cos + (h / aspect) * sin,
    bboxH: w * aspect * sin + h * cos,
  };
}

export function clampTransform(
  transform: TransformState,
  draw: DrawSize,
  slotAspect = 1,
): TransformState {
  const scale = Number.isFinite(transform.scale)
    ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, transform.scale))
    : MIN_SCALE;

  const rotation = Number.isFinite(transform.rotation) ? transform.rotation : 0;
  const { bboxW, bboxH } = rotatedBoundsInSlot(draw, rotation, slotAspect);

  const keepX = Math.min(0.1, bboxW / 2);
  const keepY = Math.min(0.1, bboxH / 2);
  const maxOffsetX = Math.max(0, (bboxW + 1) / 2 - keepX);
  const maxOffsetY = Math.max(0, (bboxH + 1) / 2 - keepY);

  const rawX = Number.isFinite(transform.offsetX) ? transform.offsetX : 0;
  const rawY = Number.isFinite(transform.offsetY) ? transform.offsetY : 0;

  const offsetX = Math.min(maxOffsetX, Math.max(-maxOffsetX, rawX));
  const offsetY = Math.min(maxOffsetY, Math.max(-maxOffsetY, rawY));

  return {
    offsetX,
    offsetY,
    scale,
    rotation,
    flipX: Boolean(transform.flipX),
  };
}

/** True when the media no longer covers the slot, so the slot shows background. */
export function isUncovered(
  transform: TransformState,
  draw: DrawSize,
  slotAspect = 1,
): boolean {
  const rotation = Number.isFinite(transform.rotation) ? transform.rotation : 0;
  const { bboxW, bboxH } = rotatedBoundsInSlot(draw, rotation, slotAspect);

  const offsetX = Number.isFinite(transform.offsetX) ? transform.offsetX : 0;
  const offsetY = Number.isFinite(transform.offsetY) ? transform.offsetY : 0;

  return (
    bboxW < 1 - 1e-6 ||
    bboxH < 1 - 1e-6 ||
    Math.abs(offsetX) > (bboxW - 1) / 2 + 1e-6 ||
    Math.abs(offsetY) > (bboxH - 1) / 2 + 1e-6
  );
}

export function reduceTransform(
  state: TransformState,
  action: TransformAction,
  context: TransformContext,
): TransformState {
  switch (action.type) {
    case 'reset': {
      const resetState = createTransform();
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        resetState.scale,
      );
      return clampTransform(resetState, draw, context.slotAspect);
    }

    case 'drag': {
      const nextX =
        (Number.isFinite(state.offsetX) ? state.offsetX : 0) +
        (Number.isFinite(action.deltaX) ? action.deltaX : 0);
      const nextY =
        (Number.isFinite(state.offsetY) ? state.offsetY : 0) +
        (Number.isFinite(action.deltaY) ? action.deltaY : 0);
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        state.scale,
      );
      return clampTransform({ ...state, offsetX: nextX, offsetY: nextY }, draw, context.slotAspect);
    }

    case 'scale': {
      const targetScale = Number.isFinite(action.scale) ? action.scale : MIN_SCALE;
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, targetScale));
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        nextScale,
      );
      return clampTransform({ ...state, scale: nextScale }, draw, context.slotAspect);
    }

    case 'zoomAt': {
      const prevScale = Number.isFinite(state.scale)
        ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, state.scale))
        : MIN_SCALE;
      const targetScale = Number.isFinite(action.scale) ? action.scale : MIN_SCALE;
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, targetScale));
      const anchorX = Number.isFinite(action.anchorX) ? action.anchorX : 0;
      const anchorY = Number.isFinite(action.anchorY) ? action.anchorY : 0;
      const prevX = Number.isFinite(state.offsetX) ? state.offsetX : 0;
      const prevY = Number.isFinite(state.offsetY) ? state.offsetY : 0;
      const ratio = nextScale / prevScale;
      const offsetX = anchorX - (anchorX - prevX) * ratio;
      const offsetY = anchorY - (anchorY - prevY) * ratio;
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        nextScale,
      );
      return clampTransform(
        { ...state, scale: nextScale, offsetX, offsetY },
        draw,
        context.slotAspect,
      );
    }

    case 'rotate': {
      const delta = Number.isFinite(action.deltaRadians) ? action.deltaRadians : 0;
      const current = Number.isFinite(state.rotation) ? state.rotation : 0;
      const nextRotation = normalizeRotation(current + delta);
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        state.scale,
      );
      return clampTransform({ ...state, rotation: nextRotation }, draw, context.slotAspect);
    }

    case 'setRotation': {
      const nextRotation = normalizeRotation(action.radians);
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        state.scale,
      );
      return clampTransform({ ...state, rotation: nextRotation }, draw, context.slotAspect);
    }

    case 'fit': {
      const targetScale =
        action.mode === 'contain'
          ? containScale(context.mediaWidth, context.mediaHeight, context.slotAspect)
          : 1;
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        targetScale,
      );
      return clampTransform(
        {
          ...state,
          offsetX: 0,
          offsetY: 0,
          scale: targetScale,
        },
        draw,
        context.slotAspect,
      );
    }

    case 'center': {
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        state.scale,
      );
      return clampTransform({ ...state, offsetX: 0, offsetY: 0 }, draw, context.slotAspect);
    }

    case 'flip': {
      const draw = drawSizeInSlot(
        context.mediaWidth,
        context.mediaHeight,
        context.slotAspect,
        state.scale,
      );
      return clampTransform({ ...state, flipX: !state.flipX }, draw, context.slotAspect);
    }
  }
}

const CENTER_SNAP_THRESHOLD = 0.018;
const ANGLE_SNAP_THRESHOLD = (2.5 * Math.PI) / 180;
const CARDINAL_ANGLES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, 2 * Math.PI];

export function snapTransform(state: TransformState, options?: SnapOptions): SnapResult {
  const snapCenter = options?.snapCenter ?? true;
  const snapAngle = options?.snapAngle ?? true;

  let offsetX = Number.isFinite(state.offsetX) ? state.offsetX : 0;
  let offsetY = Number.isFinite(state.offsetY) ? state.offsetY : 0;
  let rotation = normalizeRotation(state.rotation);

  let snappedX = false;
  let snappedY = false;
  let snappedAngle = false;

  if (snapCenter) {
    if (Math.abs(offsetX) <= CENTER_SNAP_THRESHOLD) {
      offsetX = 0;
      snappedX = true;
    }
    if (Math.abs(offsetY) <= CENTER_SNAP_THRESHOLD) {
      offsetY = 0;
      snappedY = true;
    }
  }

  if (snapAngle) {
    for (const target of CARDINAL_ANGLES) {
      if (Math.abs(rotation - target) <= ANGLE_SNAP_THRESHOLD) {
        rotation = target >= 2 * Math.PI ? 0 : target;
        snappedAngle = true;
        break;
      }
    }
  }

  return {
    state: {
      ...state,
      offsetX,
      offsetY,
      rotation,
    },
    snappedX,
    snappedY,
    snappedAngle,
  };
}
