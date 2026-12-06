import { useState, useRef, useEffect, type ChangeEvent } from 'react';
import type { BackdropMode, VideoTrim } from '../types/editor';
import type { StillFormat } from '../features/export/export';
import { Button } from './Button';

const STILL_FORMATS: Array<{ value: StillFormat; label: string; hint: string }> = [
  { value: 'png', label: 'PNG', hint: 'Jernih · transparan' },
  { value: 'jpg', label: 'JPG', hint: 'Ukuran kecil · latar putih' },
  { value: 'webp', label: 'WebP', hint: 'Ringan · modern' },
  { value: 'pdf', label: 'PDF', hint: 'Siap cetak / dokumen' },
];

export interface ControlPanelProps {
  scale: number;
  minScale: number;
  maxScale: number;
  rotation: number;
  flipX: boolean;
  templateKind?: 'image' | 'video';
  mediaKind?: 'photo' | 'video';
  templateNeedsHole?: boolean;
  isExporting: boolean;
  isUncovered?: boolean;
  showVideoDownload?: boolean;
  mediaDuration?: number;
  trim?: VideoTrim;
  onZoom: (newScale: number) => void;
  onFit?: () => void;
  onFitContain?: () => void;
  onCenter?: () => void;
  onRotate: (deltaRadians: number) => void;
  onSetRotation?: (radians: number) => void;
  onFlip: () => void;
  onReset: () => void;
  backdrop?: BackdropMode;
  onChangeBackdrop?: (next: BackdropMode) => void;
  onOpenTemplateBackground?: () => void;
  onChangeTrim?: (next: VideoTrim) => void;
  onDownloadStill: (format?: StillFormat) => void;
  onDownloadMotion?: () => void;
  onChangeMedia?: () => void;
  onChangePhoto?: () => void;
  onInteractionStart?: () => void;
  onInteractionEnd?: () => void;
  className?: string;
}

export function ControlPanel({
  scale,
  minScale,
  maxScale,
  rotation,
  flipX,
  templateKind,
  mediaKind = 'photo',
  templateNeedsHole = false,
  isExporting,
  isUncovered = false,
  showVideoDownload,
  mediaDuration,
  trim,
  onZoom,
  onFit,
  onFitContain,
  onCenter,
  onRotate,
  onSetRotation,
  onFlip,
  onReset,
  backdrop = 'transparent',
  onChangeBackdrop,
  onOpenTemplateBackground,
  onChangeTrim,
  onDownloadStill,
  onDownloadMotion,
  onChangeMedia,
  onChangePhoto,
  onInteractionStart,
  onInteractionEnd,
  className = '',
}: ControlPanelProps) {
  const [selectedFormat, setSelectedFormat] = useState<StillFormat>('png');
  const [menuOpen, setMenuOpen] = useState(false);
  const splitMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (splitMenuRef.current && !splitMenuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const hasMediaRecorder = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined';
  const canDownloadVideo = Boolean(
    (showVideoDownload ?? (templateKind === 'video' || mediaKind === 'video')) &&
    hasMediaRecorder &&
    onDownloadMotion,
  );
  const handleChangePhoto = onChangePhoto ?? onChangeMedia;
  const handleSliderChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (!Number.isNaN(val)) {
      onZoom(val);
    }
  };

  const handleZoomOut = () => {
    onZoom(Math.max(minScale, scale - 0.15));
  };

  const handleZoomIn = () => {
    onZoom(Math.min(maxScale, scale + 0.15));
  };

  const handleRotateMinus90 = () => {
    onRotate(-Math.PI / 2);
  };

  const handleRotate90 = () => {
    // 90 degrees clockwise
    onRotate(Math.PI / 2);
  };

  const handleFitCover = onFit ? onFit : () => onZoom(1);

  // Convert [0, 2pi) radians to signed (-180, 180] degrees
  const rawDeg = (rotation * 180) / Math.PI;
  const normalizedDeg = ((rawDeg % 360) + 360) % 360;
  const signedRotationDeg = normalizedDeg > 180 ? normalizedDeg - 360 : normalizedDeg;
  const roundedRotationDeg = Object.is(Math.round(signedRotationDeg), -0)
    ? 0
    : Math.round(signedRotationDeg);

  return (
    <div
      className={`control-panel ${className}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
      }}
    >
      {/* Actionable warning when template has no transparent slot */}
      {templateNeedsHole && onOpenTemplateBackground && (
        <div
          role="status"
          style={{
            border: '3px solid var(--ink)',
            borderRadius: 'var(--radius)',
            boxShadow: '4px 4px 0 var(--ink)',
            backgroundColor: 'var(--sand)',
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <p style={{ fontSize: '13px', fontWeight: 800, color: 'var(--ink)', lineHeight: 1.4 }}>
            Template belum punya lubang. Hapus latar dulu supaya foto kamu kelihatan.
          </p>
          <Button
            type="button"
            variant="accent"
            size="md"
            onClick={onOpenTemplateBackground}
            disabled={isExporting}
            style={{ width: '100%' }}
            aria-label="Hapus latar template"
          >
            Hapus latar template
          </Button>
        </div>
      )}

      {/* Quick framing presets */}
      <div
        style={{
          border: '3px solid var(--ink)',
          borderRadius: 'var(--radius)',
          boxShadow: '4px 4px 0 var(--ink)',
          backgroundColor: '#FFFFFF',
          padding: '14px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <span
          style={{
            fontSize: '14px',
            fontWeight: 900,
            textTransform: 'uppercase',
            letterSpacing: '0.02em',
          }}
        >
          Posisi Cepat
        </span>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(90px, 1fr))',
            gap: '8px',
          }}
        >
          <Button
            type="button"
            size="sm"
            variant="mint"
            onClick={handleFitCover}
            aria-label="Penuhi bingkai dan tengahkan media"
          >
            Isi Penuh
          </Button>

          {onFitContain && (
            <Button
              type="button"
              size="sm"
              variant="sky"
              onClick={onFitContain}
              aria-label="Muatkan seluruh media di dalam bingkai tanpa ada bagian yang terpotong"
            >
              Pas Utuh
            </Button>
          )}

          {onCenter && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onCenter}
              aria-label="Tengahkan media di dalam bingkai"
            >
              Tengah
            </Button>
          )}

          <Button
            type="button"
            variant="sand"
            size="sm"
            onClick={onReset}
            aria-label="Atur ulang posisi dan ukuran"
          >
            Reset
          </Button>
        </div>

        {isUncovered && (
          <div
            style={{
              padding: '10px',
              backgroundColor: 'var(--sand)',
              border: '2px solid var(--ink)',
              borderRadius: 'var(--radius)',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              fontSize: '12px',
              fontWeight: 800,
              color: 'var(--ink)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <span>Foto lebih kecil dari bingkai</span>
              <Button
                type="button"
                size="sm"
                variant="mint"
                onClick={handleFitCover}
                aria-label="Isi penuh bingkai untuk menutup celah"
              >
                Isi Penuh
              </Button>
            </div>
            {onChangeBackdrop && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span>Latar:</span>
                {(
                  [
                    { value: 'transparent', label: 'Transparan' },
                    { value: 'white', label: 'Putih' },
                    { value: 'black', label: 'Hitam' },
                  ] as const
                ).map((opt) => (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={backdrop === opt.value ? 'primary' : 'secondary'}
                    aria-pressed={backdrop === opt.value}
                    onClick={() => onChangeBackdrop(opt.value)}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Compact transform card: Zoom & Rotation */}
      <div
        style={{
          border: '3px solid var(--ink)',
          borderRadius: 'var(--radius)',
          boxShadow: '4px 4px 0 var(--ink)',
          backgroundColor: '#FFFFFF',
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        {/* Zoom row */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <label
              htmlFor="zoom-range"
              style={{
                fontSize: '14px',
                fontWeight: 900,
                textTransform: 'uppercase',
                letterSpacing: '0.02em',
              }}
            >
              Ukuran Media
            </label>
            <span
              style={{
                fontSize: '13px',
                fontWeight: 800,
                backgroundColor: 'var(--sand)',
                padding: '2px 8px',
                border: '2px solid var(--ink)',
                borderRadius: '2px',
              }}
            >
              {Math.round(scale * 100)}%
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Button
              type="button"
              size="sm"
              onClick={handleZoomOut}
              disabled={scale <= minScale}
              aria-label="Perkecil media"
            >
              -
            </Button>

            <input
              id="zoom-range"
              type="range"
              min={minScale}
              max={maxScale}
              step={0.01}
              value={scale}
              onChange={handleSliderChange}
              onPointerDown={onInteractionStart}
              onPointerUp={onInteractionEnd}
              onPointerCancel={onInteractionEnd}
              onBlur={onInteractionEnd}
              className="range-slider"
              aria-label="Atur perbesaran media"
            />

            <Button
              type="button"
              size="sm"
              onClick={handleZoomIn}
              disabled={scale >= maxScale}
              aria-label="Perbesar media"
            >
              +
            </Button>
          </div>
        </div>

        <div style={{ height: '2px', backgroundColor: 'var(--ink)', opacity: 0.15 }} />

        {/* Rotation & Flip row */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <label
              htmlFor="rotation-range"
              style={{
                fontSize: '14px',
                fontWeight: 900,
                textTransform: 'uppercase',
                letterSpacing: '0.02em',
              }}
            >
              Rotasi
            </label>
            <span
              style={{
                fontSize: '13px',
                fontWeight: 800,
                backgroundColor: 'var(--sand)',
                padding: '2px 8px',
                border: '2px solid var(--ink)',
                borderRadius: '2px',
              }}
            >
              {roundedRotationDeg}°
            </span>
          </div>

          {onSetRotation && (
            <input
              id="rotation-range"
              type="range"
              min={-180}
              max={180}
              step={1}
              value={roundedRotationDeg}
              onChange={(e) => {
                const deg = parseFloat(e.target.value);
                if (!Number.isNaN(deg)) {
                  onSetRotation((deg * Math.PI) / 180);
                }
              }}
              onPointerDown={onInteractionStart}
              onPointerUp={onInteractionEnd}
              onPointerCancel={onInteractionEnd}
              onBlur={onInteractionEnd}
              className="range-slider"
              aria-label="Atur sudut rotasi media"
            />
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(64px, 1fr))',
              gap: '8px',
            }}
          >
            <Button
              type="button"
              variant="sky"
              size="sm"
              onClick={handleRotateMinus90}
              aria-label={`Putar 90 derajat berlawanan arah jarum jam (sudut saat ini ${roundedRotationDeg} derajat)`}
            >
              -90°
            </Button>

            <Button
              type="button"
              variant="sky"
              size="sm"
              onClick={handleRotate90}
              aria-label={`Putar 90 derajat searah jarum jam (sudut saat ini ${roundedRotationDeg} derajat)`}
            >
              +90°
            </Button>

            {onSetRotation && (
              <Button
                type="button"
                variant="sand"
                size="sm"
                disabled={roundedRotationDeg === 0}
                onClick={() => onSetRotation(0)}
                aria-label="Setel rotasi ke 0 derajat"
              >
                0°
              </Button>
            )}

            <Button
              type="button"
              variant={flipX ? 'accent' : 'secondary'}
              size="sm"
              onClick={onFlip}
              aria-pressed={flipX}
              aria-label="Balik horizontal"
            >
              Balik
            </Button>
          </div>
        </div>
      </div>

      {/* Template background tool (secondary when slot already exists) */}
      {!templateNeedsHole && onOpenTemplateBackground && (
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={onOpenTemplateBackground}
          disabled={isExporting}
          style={{ width: '100%' }}
          aria-label="Hapus latar template"
        >
          Hapus latar template
        </Button>
      )}

      {/* Clip trim (shown only for user video when trim, onChangeTrim, and mediaDuration exist) */}
      {mediaKind === 'video' && trim && onChangeTrim && typeof mediaDuration === 'number' && (
        <div
          style={{
            border: '3px solid var(--ink)',
            borderRadius: 'var(--radius)',
            boxShadow: '4px 4px 0 var(--ink)',
            backgroundColor: '#FFFFFF',
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px',
          }}
        >
          <span
            style={{
              fontSize: '14px',
              fontWeight: 900,
              textTransform: 'uppercase',
              letterSpacing: '0.02em',
            }}
          >
            POTONG KLIP
          </span>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="trim-start" style={{ fontSize: '13px', fontWeight: 800 }}>
                Mulai
              </label>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  backgroundColor: 'var(--sand)',
                  padding: '1px 6px',
                  border: '1px solid var(--ink)',
                  borderRadius: '2px',
                }}
              >
                {trim.start.toFixed(1)}s
              </span>
            </div>
            <input
              id="trim-start"
              type="range"
              min="0"
              max={Math.max(0, mediaDuration - 0.2)}
              step="0.1"
              value={trim.start}
              onChange={(e) => {
                const val = Number(e.target.value);
                const safeVal = Math.max(0, Math.min(val, trim.end - 0.2));
                const rounded = Math.round(safeVal * 10) / 10;
                onChangeTrim({ start: rounded, end: trim.end });
              }}
              className="range-slider"
              aria-label="Titik mulai klip"
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label htmlFor="trim-end" style={{ fontSize: '13px', fontWeight: 800 }}>
                Akhir
              </label>
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 800,
                  backgroundColor: 'var(--sand)',
                  padding: '1px 6px',
                  border: '1px solid var(--ink)',
                  borderRadius: '2px',
                }}
              >
                {trim.end.toFixed(1)}s
              </span>
            </div>
            <input
              id="trim-end"
              type="range"
              min="0.2"
              max={mediaDuration}
              step="0.1"
              value={trim.end}
              onChange={(e) => {
                const val = Number(e.target.value);
                const safeVal = Math.min(mediaDuration, Math.max(val, trim.start + 0.2));
                const rounded = Math.round(safeVal * 10) / 10;
                onChangeTrim({ start: trim.start, end: rounded });
              }}
              className="range-slider"
              aria-label="Titik akhir klip"
            />
          </div>
        </div>
      )}

      {/* Main Download actions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div ref={splitMenuRef} className="split-download-wrap">
          {menuOpen && (
            <div className="split-download-menu" role="menu" aria-label="Pilih format file unduhan">
              {STILL_FORMATS.map((opt) => {
                const active = selectedFormat === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={`split-download-option ${active ? 'split-download-option-active' : ''}`}
                    onClick={() => {
                      setSelectedFormat(opt.value);
                      setMenuOpen(false);
                      onDownloadStill(opt.value);
                    }}
                  >
                    <span style={{ fontSize: '14px', fontWeight: 900 }}>{opt.label}</span>
                    <span style={{ fontSize: '12px', fontWeight: 700, opacity: 0.8 }}>{opt.hint}</span>
                  </button>
                );
              })}
            </div>
          )}

          <div
            className={`split-download-btn ${isExporting ? 'split-download-btn-disabled' : ''}`}
          >
            <button
              type="button"
              className="split-download-main"
              onClick={() => {
                setMenuOpen(false);
                onDownloadStill(selectedFormat);
              }}
              disabled={isExporting}
              aria-label={`Unduh gambar format ${selectedFormat.toUpperCase()}`}
            >
              {isExporting ? 'Memproses...' : `Unduh ${selectedFormat.toUpperCase()}`}
            </button>
            <button
              type="button"
              className="split-download-toggle"
              onClick={() => setMenuOpen((prev) => !prev)}
              disabled={isExporting}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Pilih format unduhan"
            >
              {menuOpen ? '▴' : '▾'}
            </button>
          </div>
        </div>

        {canDownloadVideo && (
          <Button
            type="button"
            variant="mint"
            size="lg"
            onClick={onDownloadMotion}
            disabled={isExporting}
            style={{ width: '100%' }}
          >
            {isExporting ? 'Merekam video...' : 'Unduh video'}
          </Button>
        )}

        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={handleChangePhoto}
          disabled={isExporting}
          style={{ width: '100%' }}
        >
          {mediaKind === 'video' ? 'Ganti video' : 'Ganti foto'}
        </Button>
      </div>

      {/* Collapsible keyboard hints */}
      <details className="shortcuts-details">
        <summary>Pintas keyboard</summary>
        <div className="shortcuts-details-body">
          Kanvas: Panah untuk geser (tahan Shift untuk geser lebih jauh), +/- untuk skala, R untuk putar, 0 untuk atur ulang. Editor: Ctrl+Z untuk urungkan, Ctrl+Shift+Z untuk ulangi.
        </div>
      </details>
    </div>
  );
}
