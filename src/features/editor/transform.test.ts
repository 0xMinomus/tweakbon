import { describe, expect, it } from 'vitest';
import {
  MAX_SCALE,
  MIN_SCALE,
  clampTransform,
  containScale,
  createTransform,
  drawSizeInSlot,
  isUncovered,
  reduceTransform,
  snapTransform,
  type TransformContext,
} from './transform';
import type { TransformState } from '../../types/editor';

describe('createTransform', () => {
  it('returns default identity transform', () => {
    const t = createTransform();
    expect(t).toEqual({
      offsetX: 0,
      offsetY: 0,
      scale: 1,
      rotation: 0,
      flipX: false,
    });
  });
});

describe('drawSizeInSlot', () => {
  it('computes dimensions for wide media (mediaAspect >= slotAspect)', () => {
    const draw = drawSizeInSlot(200, 100, 1, 1);
    expect(draw.width).toBeCloseTo(2);
    expect(draw.height).toBeCloseTo(1);
  });

  it('computes dimensions for tall media (mediaAspect < slotAspect)', () => {
    const draw = drawSizeInSlot(100, 200, 1, 1);
    expect(draw.width).toBeCloseTo(1);
    expect(draw.height).toBeCloseTo(2);
  });

  it('computes dimensions for exact aspect media', () => {
    const draw = drawSizeInSlot(150, 150, 1, 1);
    expect(draw.width).toBeCloseTo(1);
    expect(draw.height).toBeCloseTo(1);
  });

  it('scales dimensions proportionally with scale factor', () => {
    const draw = drawSizeInSlot(200, 100, 1, 2.5);
    expect(draw.width).toBeCloseTo(5);
    expect(draw.height).toBeCloseTo(2.5);
  });

  it('handles non-square slot aspect ratio correctly', () => {
    const draw = drawSizeInSlot(100, 100, 2, 1);
    expect(draw.width).toBeCloseTo(1);
    expect(draw.height).toBeCloseTo(2);
  });

  it('falls back safely on non-positive dimensions', () => {
    expect(drawSizeInSlot(0, 100, 1, 1)).toEqual({ width: 1, height: 1 });
    expect(drawSizeInSlot(100, -5, 1, 2)).toEqual({ width: 2, height: 2 });
    expect(drawSizeInSlot(100, 100, 0, 1)).toEqual({ width: 1, height: 1 });
  });
});

describe('containScale', () => {
  it('computes contain scale for wide media in tall slot', () => {
    // 16:9 media in 9:16 slot -> ratio = (9/16) / (16/9) = 81/256
    const scale = containScale(1600, 900, 9 / 16);
    expect(scale).toBeCloseTo(81 / 256);
  });

  it('computes contain scale for tall media in wide slot', () => {
    // 9:16 media in 16:9 slot -> ratio = 81/256
    const scale = containScale(900, 1600, 16 / 9);
    expect(scale).toBeCloseTo(81 / 256);
  });

  it('returns 1 when aspect ratios match or inputs are invalid', () => {
    expect(containScale(500, 500, 1)).toBeCloseTo(1);
    expect(containScale(0, 500, 1)).toBe(1);
    expect(containScale(500, 500, 0)).toBe(1);
  });
});

describe('clampTransform', () => {
  it('clamps scale within MIN_SCALE (0.1) and MAX_SCALE (6)', () => {
    expect(MIN_SCALE).toBe(0.1);
    expect(MAX_SCALE).toBe(6);

    const below = clampTransform({ ...createTransform(), scale: 0.01 }, { width: 1, height: 1 });
    expect(below.scale).toBe(0.1);

    const atMin = clampTransform({ ...createTransform(), scale: 0.1 }, { width: 0.1, height: 0.1 });
    expect(atMin.scale).toBe(0.1);

    const atSix = clampTransform({ ...createTransform(), scale: 6 }, { width: 1, height: 1 });
    expect(atSix.scale).toBe(6);

    const above = clampTransform({ ...createTransform(), scale: 9 }, { width: 1, height: 1 });
    expect(above.scale).toBe(MAX_SCALE);
    expect(above.scale).toBe(6);
  });

  it('allows dragging even when uncovered at scale 0.5 while keeping at least 10% inside slot', () => {
    const draw = { width: 0.5, height: 0.5 };
    // maxOffset = (0.5 + 1) / 2 - min(0.1, 0.25) = 0.75 - 0.1 = 0.65
    const clamped = clampTransform(
      { ...createTransform(), scale: 0.5, offsetX: 0.4, offsetY: -0.3 },
      draw,
    );
    expect(clamped.scale).toBe(0.5);
    expect(clamped.offsetX).toBeCloseTo(0.4);
    expect(clamped.offsetY).toBeCloseTo(-0.3);

    const extreme = clampTransform(
      { ...createTransform(), scale: 0.5, offsetX: 5, offsetY: -5 },
      draw,
    );
    expect(extreme.offsetX).toBeCloseTo(0.65);
    expect(extreme.offsetY).toBeCloseTo(-0.65);
  });

  it('clamps offset at positive and negative edges while allowing full pan', () => {
    const draw = { width: 2, height: 1 };
    // maxOffsetX = (2 + 1) / 2 - 0.1 = 1.4, maxOffsetY = (1 + 1) / 2 - 0.1 = 0.9
    const positiveClamp = clampTransform(
      { ...createTransform(), offsetX: 5, offsetY: 5 },
      draw,
    );
    expect(positiveClamp.offsetX).toBeCloseTo(1.4);
    expect(positiveClamp.offsetY).toBeCloseTo(0.9);

    const negativeClamp = clampTransform(
      { ...createTransform(), offsetX: -5, offsetY: -5 },
      draw,
    );
    expect(negativeClamp.offsetX).toBeCloseTo(-1.4);
    expect(negativeClamp.offsetY).toBeCloseTo(-0.9);
  });

  it('allows dragging within bounds when bounding box is below 1', () => {
    // maxOffset = (0.8 + 1)/2 - 0.1 = 0.8
    const clamped = clampTransform(
      { ...createTransform(), offsetX: 0.3, offsetY: -0.4 },
      { width: 0.8, height: 0.8 },
    );
    expect(clamped.offsetX).toBeCloseTo(0.3);
    expect(clamped.offsetY).toBeCloseTo(-0.4);
  });

  it('rotation expands bounding box and widens allowed offset range using slotAspect', () => {
    const draw = { width: 1, height: 1 };
    const unrotated = clampTransform(
      { ...createTransform(), offsetX: 1, rotation: 0 },
      draw,
      1,
    );
    expect(unrotated.offsetX).toBeCloseTo(0.9);

    // At 45deg in square slot, bboxW = sqrt(2) ~ 1.414, maxOffsetX = (1.414+1)/2 - 0.1 ~ 1.107
    const rotated = clampTransform(
      { ...createTransform(), offsetX: 1, rotation: Math.PI / 4 },
      draw,
      1,
    );
    expect(rotated.offsetX).toBeCloseTo(1);

    // Non-square slotAspect (2:1): bboxW = 1*cos + (1/2)*sin
    const wideSlotRotated = clampTransform(
      { ...createTransform(), offsetX: 2, rotation: Math.PI / 2 },
      draw,
      2,
    );
    // At 90deg, bboxW = h / slotAspect = 0.5 -> maxOffsetX = (0.5+1)/2 - 0.1 = 0.65
    expect(wideSlotRotated.offsetX).toBeCloseTo(0.65);
  });
});

describe('isUncovered', () => {
  it('returns true at scale 0.5 (smaller than slot)', () => {
    const transform = { ...createTransform(), scale: 0.5 };
    const draw = drawSizeInSlot(100, 100, 1, 0.5);
    expect(isUncovered(transform, draw)).toBe(true);
  });

  it('returns false at scale 1 (covers slot exactly) when centered', () => {
    const transform = { ...createTransform(), scale: 1 };
    const draw = drawSizeInSlot(100, 100, 1, 1);
    expect(isUncovered(transform, draw)).toBe(false);
  });

  it('returns true at scale 1 when dragged off center', () => {
    const transform = { ...createTransform(), scale: 1, offsetX: 0.1 };
    const draw = drawSizeInSlot(100, 100, 1, 1);
    expect(isUncovered(transform, draw)).toBe(true);
  });

  it('returns false at scale 2 (covers slot with margin)', () => {
    const transform = { ...createTransform(), scale: 2 };
    const draw = drawSizeInSlot(100, 100, 1, 2);
    expect(isUncovered(transform, draw)).toBe(false);
  });

  it('returns true when only one axis is smaller than 1', () => {
    const transform = { ...createTransform(), scale: 0.6 };
    const wideDraw = { width: 1.2, height: 0.6 };
    expect(isUncovered(transform, wideDraw)).toBe(true);

    const tallDraw = { width: 0.6, height: 1.2 };
    expect(isUncovered(transform, tallDraw)).toBe(true);
  });

  it('accounts for rotation expanding bounding box', () => {
    const unrotated = { ...createTransform(), scale: 0.8, rotation: 0 };
    const rotated = { ...createTransform(), scale: 0.8, rotation: Math.PI / 4 };
    const draw = { width: 0.8, height: 0.8 };

    expect(isUncovered(unrotated, draw)).toBe(true);
    expect(isUncovered(rotated, draw)).toBe(false);
  });
});


describe('reduceTransform', () => {
  const context: TransformContext = {
    mediaWidth: 200,
    mediaHeight: 100,
    slotAspect: 1,
  };

  it('accumulates drag and clamps against context', () => {
    let state = reduceTransform(
      createTransform(),
      { type: 'scale', scale: 2 },
      context,
    );

    state = reduceTransform(state, { type: 'drag', deltaX: 0.2, deltaY: 0.1 }, context);
    expect(state.offsetX).toBeCloseTo(0.2);
    expect(state.offsetY).toBeCloseTo(0.1);

    state = reduceTransform(state, { type: 'drag', deltaX: 0.2, deltaY: 0.1 }, context);
    expect(state.offsetX).toBeCloseTo(0.4);
    expect(state.offsetY).toBeCloseTo(0.2);
  });

  it('clamps drag when exceeding boundaries', () => {
    const state = reduceTransform(
      createTransform(),
      { type: 'drag', deltaX: 10, deltaY: 10 },
      context,
    );
    expect(state.offsetX).toBeCloseTo(1.4);
    expect(state.offsetY).toBeCloseTo(0.9);
  });

  it('sets absolute scale and resets NaN to MIN_SCALE', () => {
    const scaled = reduceTransform(
      createTransform(),
      { type: 'scale', scale: 3 },
      context,
    );
    expect(scaled.scale).toBe(3);

    const nanScaled = reduceTransform(
      scaled,
      { type: 'scale', scale: Number.NaN },
      context,
    );
    expect(nanScaled.scale).toBe(MIN_SCALE);
  });
  it('clamps zoom out to MIN_SCALE (0.1) and allows dragging while uncovered', () => {
    const squareContext: TransformContext = {
      mediaWidth: 100,
      mediaHeight: 100,
      slotAspect: 1,
    };

    const zoomedOut = reduceTransform(
      createTransform(),
      { type: 'scale', scale: 0.5 },
      squareContext,
    );
    expect(zoomedOut.scale).toBe(0.5);
    expect(zoomedOut.offsetX).toBe(0);
    expect(zoomedOut.offsetY).toBe(0);

    const belowMin = reduceTransform(
      createTransform(),
      { type: 'scale', scale: 0.01 },
      squareContext,
    );
    expect(belowMin.scale).toBe(0.1);

    // Drag while uncovered should move freely within bounds
    const dragged = reduceTransform(
      zoomedOut,
      { type: 'drag', deltaX: 0.3, deltaY: -0.3 },
      squareContext,
    );
    expect(dragged.offsetX).toBeCloseTo(0.3);
    expect(dragged.offsetY).toBeCloseTo(-0.3);
  });

  it('supports setRotation and fit cover/contain modes', () => {
    const rotated = reduceTransform(
      createTransform(),
      { type: 'setRotation', radians: -Math.PI / 4 },
      context,
    );
    expect(rotated.rotation).toBeCloseTo((7 * Math.PI) / 4);

    const draggedRotated = { ...rotated, offsetX: 0.3, offsetY: -0.2, scale: 2.5, flipX: true };
    const containFit = reduceTransform(draggedRotated, { type: 'fit', mode: 'contain' }, context);
    expect(containFit.offsetX).toBe(0);
    expect(containFit.offsetY).toBe(0);
    expect(containFit.scale).toBeCloseTo(0.5);
    expect(containFit.flipX).toBe(true);
    expect(containFit.rotation).toBeCloseTo((7 * Math.PI) / 4);

    const coverFit = reduceTransform(containFit, { type: 'fit', mode: 'cover' }, context);
    expect(coverFit.offsetX).toBe(0);
    expect(coverFit.offsetY).toBe(0);
    expect(coverFit.scale).toBe(1);
    expect(coverFit.flipX).toBe(true);
  });


  it('normalizes rotation into [0, 2pi)', () => {
    const r1 = reduceTransform(
      createTransform(),
      { type: 'rotate', deltaRadians: Math.PI / 2 },
      context,
    );
    expect(r1.rotation).toBeCloseTo(Math.PI / 2);

    const r2 = reduceTransform(
      r1,
      { type: 'rotate', deltaRadians: 2 * Math.PI },
      context,
    );
    expect(r2.rotation).toBeCloseTo(Math.PI / 2);

    const r3 = reduceTransform(
      createTransform(),
      { type: 'rotate', deltaRadians: -Math.PI / 2 },
      context,
    );
    expect(r3.rotation).toBeCloseTo((3 * Math.PI) / 2);
    expect(r3.rotation).toBeGreaterThanOrEqual(0);
    expect(r3.rotation).toBeLessThan(2 * Math.PI);
  });

  it('toggles flipX and preserves clamping', () => {
    const initial = createTransform();
    const flipped = reduceTransform(initial, { type: 'flip' }, context);
    expect(flipped.flipX).toBe(true);

    const flippedBack = reduceTransform(flipped, { type: 'flip' }, context);
    expect(flippedBack.flipX).toBe(false);
  });

  it('resets state to createTransform defaults', () => {
    let state: TransformState = {
      offsetX: 0.3,
      offsetY: 0.1,
      scale: 3,
      rotation: 1.2,
      flipX: true,
    };

    state = reduceTransform(state, { type: 'reset' }, context);
    expect(state).toEqual(createTransform());
  });

  it('zooms around anchorX/anchorY proportionally and uses actual clamped scale', () => {
    const start: TransformState = {
      offsetX: 0.1,
      offsetY: -0.05,
      scale: 2,
      rotation: 0,
      flipX: false,
    };

    // Zoom from scale 2 -> 4 around anchor (0.25, 0.15)
    // ratio = 4 / 2 = 2
    // nextX = 0.25 - (0.25 - 0.1) * 2 = -0.05
    // nextY = 0.15 - (0.15 - (-0.05)) * 2 = -0.25
    const zoomedIn = reduceTransform(
      start,
      { type: 'zoomAt', scale: 4, anchorX: 0.25, anchorY: 0.15 },
      context,
    );
    expect(zoomedIn.scale).toBe(4);
    expect(zoomedIn.offsetX).toBeCloseTo(-0.05);
    expect(zoomedIn.offsetY).toBeCloseTo(-0.25);

    // Zooming past MAX_SCALE (6) uses actual clamped scale (6), ratio = 6 / 2 = 3
    const clampedZoom = reduceTransform(
      start,
      { type: 'zoomAt', scale: 10, anchorX: 0.2, anchorY: 0 },
      context,
    );
    expect(clampedZoom.scale).toBe(6);
    expect(clampedZoom.offsetX).toBeCloseTo(0.2 - (0.2 - 0.1) * 3);
    expect(clampedZoom.offsetY).toBeCloseTo(0 - (0 - -0.05) * 3);
  });

  it('centers offsets while preserving scale, rotation, and flipX', () => {
    const start: TransformState = {
      offsetX: 0.4,
      offsetY: -0.3,
      scale: 2.5,
      rotation: Math.PI / 6,
      flipX: true,
    };

    const centered = reduceTransform(start, { type: 'center' }, context);
    expect(centered).toEqual({
      offsetX: 0,
      offsetY: 0,
      scale: 2.5,
      rotation: Math.PI / 6,
      flipX: true,
    });
  });
});

describe('snapTransform', () => {
  it('snaps offsetX and offsetY within 0.018 of center', () => {
    const inside = snapTransform({
      ...createTransform(),
      offsetX: 0.015,
      offsetY: -0.018,
    });
    expect(inside.snappedX).toBe(true);
    expect(inside.snappedY).toBe(true);
    expect(inside.state.offsetX).toBe(0);
    expect(inside.state.offsetY).toBe(0);

    const outside = snapTransform({
      ...createTransform(),
      offsetX: 0.02,
      offsetY: -0.019,
    });
    expect(outside.snappedX).toBe(false);
    expect(outside.snappedY).toBe(false);
    expect(outside.state.offsetX).toBe(0.02);
    expect(outside.state.offsetY).toBe(-0.019);
  });

  it('snaps rotation within 2.5 degrees of 90-degree multiples including 360->0 wrap', () => {
    const deg = Math.PI / 180;

    const near90 = snapTransform({ ...createTransform(), rotation: 92 * deg });
    expect(near90.snappedAngle).toBe(true);
    expect(near90.state.rotation).toBeCloseTo(Math.PI / 2);

    const near180 = snapTransform({ ...createTransform(), rotation: 178 * deg });
    expect(near180.snappedAngle).toBe(true);
    expect(near180.state.rotation).toBeCloseTo(Math.PI);

    const near270 = snapTransform({ ...createTransform(), rotation: 272.4 * deg });
    expect(near270.snappedAngle).toBe(true);
    expect(near270.state.rotation).toBeCloseTo((3 * Math.PI) / 2);

    const near360 = snapTransform({ ...createTransform(), rotation: 358 * deg });
    expect(near360.snappedAngle).toBe(true);
    expect(near360.state.rotation).toBe(0);

    const outside = snapTransform({ ...createTransform(), rotation: 93 * deg });
    expect(outside.snappedAngle).toBe(false);
    expect(outside.state.rotation).toBeCloseTo(93 * deg);
  });

  it('respects snapCenter and snapAngle flags', () => {
    const deg = Math.PI / 180;
    const state: TransformState = {
      offsetX: 0.01,
      offsetY: -0.01,
      scale: 1,
      rotation: 91 * deg,
      flipX: false,
    };

    const onlyAngle = snapTransform(state, { snapCenter: false });
    expect(onlyAngle.snappedX).toBe(false);
    expect(onlyAngle.snappedY).toBe(false);
    expect(onlyAngle.snappedAngle).toBe(true);
    expect(onlyAngle.state.offsetX).toBe(0.01);
    expect(onlyAngle.state.rotation).toBeCloseTo(Math.PI / 2);

    const onlyCenter = snapTransform(state, { snapAngle: false });
    expect(onlyCenter.snappedX).toBe(true);
    expect(onlyCenter.snappedY).toBe(true);
    expect(onlyCenter.snappedAngle).toBe(false);
    expect(onlyCenter.state.offsetX).toBe(0);
    expect(onlyCenter.state.rotation).toBeCloseTo(91 * deg);
  });
});
