import {
  useState,
  useRef,
  useEffect,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { TemplateVideo } from '../types/media';
import type { ChromaKeySettings, Rgb } from '../types/editor';
import { drawKeyedVideoFrame } from '../features/render/keying';
import { Button } from './Button';

export interface VideoKeyEditorProps {
  template: TemplateVideo;
  chroma: ChromaKeySettings;
  onChangeChroma: (next: ChromaKeySettings) => void;
  onClose: () => void;
  className?: string;
}

function rgbToHex(color: Rgb): string {
  const toHex = (c: number) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
  return `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`.toUpperCase();
}


export function VideoKeyEditor({
  template,
  chroma,
  onChangeChroma,
  onClose,
  className = '',
}: VideoKeyEditorProps) {
  const [isEyedropper, setIsEyedropper] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chromaRef = useRef<ChromaKeySettings>(chroma);
  useEffect(() => {
    chromaRef.current = chroma;
  }, [chroma]);

  // Ensure template video is playing, muted, and looping
  useEffect(() => {
    const video = template.source;
    video.muted = true;
    video.loop = true;
    void video.play().catch(() => {});
  }, [template]);
  // rAF loop to draw keyed frames
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = template.width;
    canvas.height = template.height;

    let animId: number | null = null;
    let isMounted = true;

    const render = () => {
      if (!isMounted) return;

      const video = template.source;
      const currentChroma = chromaRef.current;

      drawKeyedVideoFrame(ctx, video, currentChroma, 0, 0, canvas.width, canvas.height);

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);

    return () => {
      isMounted = false;
      if (animId !== null) {
        cancelAnimationFrame(animId);
      }
    };
  }, [template]);


  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isEyedropper) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;

    // Helper canvas bounded to <= 640px for reading pixel color
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(template.width, template.height));
    const hw = Math.max(1, Math.round(template.width * scale));
    const hh = Math.max(1, Math.round(template.height * scale));

    const helper = document.createElement('canvas');
    helper.width = hw;
    helper.height = hh;
    const hctx = helper.getContext('2d', { willReadFrequently: true });
    if (!hctx) return;

    hctx.drawImage(template.source, 0, 0, hw, hh);

    const sampleX = Math.max(0, Math.min(hw - 1, Math.round((cssX / rect.width) * hw)));
    const sampleY = Math.max(0, Math.min(hh - 1, Math.round((cssY / rect.height) * hh)));

    const pixel = hctx.getImageData(sampleX, sampleY, 1, 1).data;
    const pickedColor: Rgb = {
      r: pixel[0],
      g: pixel[1],
      b: pixel[2],
    };

    onChangeChroma({
      ...chroma,
      enabled: true,
      color: pickedColor,
    });
    setIsEyedropper(false);
  };


  const colorHex = rgbToHex(chroma.color);

  return (
    <div
      className={`video-key-editor ${className}`}
      style={{
        border: '3px solid var(--ink)',
        borderRadius: 'var(--radius)',
        boxShadow: '4px 4px 0 var(--ink)',
        backgroundColor: '#FFFFFF',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '18px',
      }}
    >
      {/* Title */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: '15px', fontWeight: 900 }}>Remove Frame Background</h3>
      </div>

      {/* Video Preview Canvas with Checkerboard Background */}
      <div
        className="checkerboard-bg"
        style={{
          width: '100%',
          maxWidth: '480px',
          margin: '0 auto',
          border: '3px solid var(--ink)',
          borderRadius: 'var(--radius)',
          boxShadow: '4px 4px 0 var(--ink)',
          overflow: 'hidden',
          touchAction: 'none',
          position: 'relative',
        }}
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Video frame chroma key preview"
          onPointerDown={handleCanvasPointerDown}
          style={{
            width: '100%',
            height: 'auto',
            display: 'block',
            aspectRatio: `${template.width} / ${template.height}`,
          }}
        />
        {isEyedropper && (
          <div
            style={{
              position: 'absolute',
              top: '8px',
              left: '8px',
              right: '8px',
              backgroundColor: 'var(--sun)',
              border: '2px solid var(--ink)',
              borderRadius: 'var(--radius)',
              boxShadow: '2px 2px 0 var(--ink)',
              padding: '6px 10px',
              fontSize: '12px',
              fontWeight: 800,
              textAlign: 'center',
              pointerEvents: 'none',
            }}
          >
            Click the frame to pick a background color
          </div>
        )}
      </div>

      {/* Chroma Switch, Eyedropper & Color Swatch */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          backgroundColor: 'var(--paper)',
          border: '2px solid var(--ink)',
          borderRadius: 'var(--radius)',
          padding: '12px',
        }}
      >
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <Button
            type="button"
            size="sm"
            variant={chroma.enabled ? 'mint' : 'sand'}
            aria-pressed={chroma.enabled}
            onClick={() => onChangeChroma({ ...chroma, enabled: !chroma.enabled })}
            aria-label="Toggle background keying"
          >
            {chroma.enabled ? 'Keying: On' : 'Keying: Off'}
          </Button>

          <Button
            type="button"
            size="sm"
            variant={isEyedropper ? 'sun' : 'secondary'}
            aria-pressed={isEyedropper}
            onClick={() => setIsEyedropper(!isEyedropper)}
            aria-label="Pick background color from frame"
          >
            {isEyedropper ? 'Cancel' : 'Pick color'}
          </Button>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              marginLeft: 'auto',
              backgroundColor: '#FFFFFF',
              border: '2px solid var(--ink)',
              borderRadius: 'var(--radius)',
              padding: '4px 8px',
            }}
          >
            <div
              style={{
                width: '20px',
                height: '20px',
                backgroundColor: colorHex,
                border: '2px solid var(--ink)',
                borderRadius: '2px',
              }}
              aria-hidden="true"
            />
            <span style={{ fontSize: '13px', fontWeight: 800 }}>{colorHex}</span>
          </div>
        </div>

        {/* Chroma Sliders */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="chroma-similarity" style={{ fontSize: '13px', fontWeight: 800 }}>
                Strength
              </label>
              <span style={{ fontSize: '12px', fontWeight: 800 }}>{Math.round(chroma.similarity * 100)}%</span>
            </div>
            <input
              id="chroma-similarity"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={chroma.similarity}
              onChange={(e) => onChangeChroma({ ...chroma, similarity: Number(e.target.value) })}
              className="range-slider"
              aria-label="Color key strength"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="chroma-smoothness" style={{ fontSize: '13px', fontWeight: 800 }}>
                Edge softness
              </label>
              <span style={{ fontSize: '12px', fontWeight: 800 }}>{Math.round(chroma.smoothness * 100)}%</span>
            </div>
            <input
              id="chroma-smoothness"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={chroma.smoothness}
              onChange={(e) => onChangeChroma({ ...chroma, smoothness: Number(e.target.value) })}
              className="range-slider"
              aria-label="Edge softness"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="chroma-spill" style={{ fontSize: '13px', fontWeight: 800 }}>
                Spill reduction
              </label>
              <span style={{ fontSize: '12px', fontWeight: 800 }}>{Math.round(chroma.spill * 100)}%</span>
            </div>
            <input
              id="chroma-spill"
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={chroma.spill}
              onChange={(e) => onChangeChroma({ ...chroma, spill: Number(e.target.value) })}
              className="range-slider"
              aria-label="Spill reduction"
            />
          </div>
        </div>
      </div>


      {/* Done Button */}
      <Button
        type="button"
        variant="primary"
        size="lg"
        onClick={onClose}
        style={{ width: '100%' }}
        aria-label="Done editing frame background"
      >
        Done
      </Button>
    </div>
  );
}
