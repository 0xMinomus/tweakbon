import { useRef, useEffect, useCallback } from 'react';
import type { TemplateManifest } from '../types/template';
import type { UserMedia } from '../types/media';
import { DropPane } from '../components/DropPane';
import { Button } from '../components/Button';
import { Wordmark } from '../components/Wordmark';

export interface HeroProps {
  manifest: TemplateManifest | null;
  media: UserMedia | null;
  isLoading?: boolean;
  errorMessage?: string | null;
  onClearError?: () => void;
  onSelectCustomTemplate: (file: File) => void;
  onClearTemplate: () => void;
  onSelectMediaFile: (file: File) => void;
  onClearMedia: () => void;
  onProceedToEditor: () => void;
}

function MediaThumbnail({ media }: { media: UserMedia }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !media) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const maxDim = 140;
    const aspect = media.height > 0 ? media.width / media.height : 1;
    let w = maxDim;
    let h = maxDim;
    if (aspect >= 1) {
      h = Math.max(20, Math.round(maxDim / aspect));
    } else {
      w = Math.max(20, Math.round(maxDim * aspect));
    }

    canvas.width = w;
    canvas.height = h;

    if (media.kind === 'photo') {
      ctx.drawImage(media.source, 0, 0, w, h);
    } else {
      const video = media.source;
      const drawVideo = () => {
        ctx.drawImage(video, 0, 0, w, h);
      };
      if (video.readyState >= 2) {
        drawVideo();
      } else {
        video.addEventListener('loadeddata', drawVideo, { once: true });
        video.addEventListener('seeked', drawVideo, { once: true });
      }
    }
  }, [media]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Uploaded media preview"
      style={{
        maxHeight: '140px',
        maxWidth: '100%',
        border: '2px solid var(--ink)',
        borderRadius: 'var(--radius)',
        boxShadow: '2px 2px 0 var(--ink)',
        backgroundColor: '#FFFFFF',
      }}
    />
  );
}

function TemplateThumbnail({ manifest }: { manifest: TemplateManifest }) {
  const isVideo = manifest.kind === 'video';

  return (
    <div
      style={{
        height: '140px',
        maxWidth: '100%',
        aspectRatio: `${manifest.naturalWidth} / ${manifest.naturalHeight}`,
        border: '2px solid var(--ink)',
        borderRadius: 'var(--radius)',
        boxShadow: '2px 2px 0 var(--ink)',
        backgroundColor: '#FFFFFF',
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {isVideo ? (
        <video
          src={manifest.src}
          muted
          loop
          autoPlay
          playsInline
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />
      ) : (
        <img
          src={manifest.src}
          alt={manifest.name}
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />
      )}
    </div>
  );
}

const BANNER_LABELS = [
  '100% in your browser',
  'Photos stay on your device',
  'No database',
  'No account',
  'Free',
] as const;

/**
 * Marquee strip above the title. The track is decorative repetition, so it is
 * hidden from assistive tech; the wrapper carries the whole sentence once.
 */
function HeroBanner() {
  const marquee = [...BANNER_LABELS, ...BANNER_LABELS];

  return (
    <div
      className="hero-banner"
      role="note"
      aria-label="100% in your browser. Photos never leave your device. No database, no account, free."
    >
      <div className="hero-banner-track" aria-hidden="true">
        {marquee.map((label, index) => (
          <span key={`${index}-${label}`} className="hero-banner-item">
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function Hero({
  manifest,
  media,
  isLoading = false,
  errorMessage,
  onClearError,
  onSelectCustomTemplate,
  onClearTemplate,
  onSelectMediaFile,
  onClearMedia,
  onProceedToEditor,
}: HeroProps) {
  const isReady = Boolean(manifest && media);

  const handleSelectTemplate = useCallback(
    (file: File) => {
      onClearError?.();
      onSelectCustomTemplate(file);
    },
    [onClearError, onSelectCustomTemplate],
  );

  const handleClearTemplate = () => {
    onClearError?.();
    onClearTemplate();
  };

  const handleSelectMedia = useCallback(
    (file: File) => {
      onClearError?.();
      onSelectMediaFile(file);
    },
    [onClearError, onSelectMediaFile],
  );

  const handleClearMedia = () => {
    onClearError?.();
    onClearMedia();
  };

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const clipboard = e.clipboardData;
      if (!clipboard) return;

      let imageFile: File | null = null;
      for (const item of Array.from(clipboard.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          imageFile = item.getAsFile();
          if (imageFile) break;
        }
      }
      if (!imageFile) {
        for (const file of Array.from(clipboard.files)) {
          if (file.type.startsWith('image/')) {
            imageFile = file;
            break;
          }
        }
      }

      if (!imageFile) return;

      e.preventDefault();
      if (!media) {
        handleSelectMedia(imageFile);
      } else if (!manifest) {
        handleSelectTemplate(imageFile);
      } else {
        handleSelectMedia(imageFile);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [handleSelectMedia, handleSelectTemplate, manifest, media]);

  useEffect(() => {
    if (!isReady || isLoading) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'BUTTON' ||
          tag === 'A' ||
          target.isContentEditable ||
          target.closest('[role="button"]')
        ) {
          return;
        }
      }
      e.preventDefault();
      onProceedToEditor();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isLoading, isReady, onProceedToEditor]);

  let helperText = '';
  if (isLoading) {
    helperText = 'Processing files in your browser...';
  } else if (isReady) {
    helperText = 'Ready — click to line up your photo inside the frame.';
  } else if (!manifest && !media) {
    helperText = 'Add a frame and a photo or video first';
  } else if (!manifest) {
    helperText = 'Pick a twibbon frame first';
  } else if (!media) {
    helperText = 'Pick a photo or video first';
  }

  const validateTemplate = (file: File) => {
    const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif)$/i.test(file.name);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
    if (!isImage && !isVideo) {
      return 'Pick an image or video file for the frame.';
    }
    return null;
  };

  const validateMedia = (file: File) => {
    const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif)$/i.test(file.name);
    const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
    if (!isImage && !isVideo) {
      return 'Pick a photo or video file.';
    }
    return null;
  };

  return (
    <div id="top" className="container" style={{ display: 'flex', flexDirection: 'column', gap: '36px' }}>
      {/* Title & Subtitle */}
      <HeroBanner />

      <header className="anim-hero-title" style={{ textAlign: 'center' }}>
        <div
          style={{
            display: 'inline-block',
            backgroundColor: 'var(--sun)',
            border: '3px solid var(--ink)',
            borderRadius: 'var(--radius)',
            boxShadow: '4px 4px 0 var(--ink)',
            padding: '6px 20px',
            marginBottom: '16px',
          }}
        >
          <span
            style={{
              fontSize: '14px',
              fontWeight: 900,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
            }}
          >
            INSTANT TWIBBON EDITOR
          </span>
        </div>

        <h1 className="hero-wordmark">
          <span className="sr-only">Tweakbon</span>
          <Wordmark className="wordmark" decorative />
        </h1>

        <p
          style={{
            fontSize: '18px',
            fontWeight: 600,
            maxWidth: '640px',
            margin: '0 auto',
            color: 'var(--ink)',
            opacity: 0.9,
          }}
        >
          Drop your photo into any twibbon frame, right in your browser.
        </p>
      </header>

      {/* Two Panes Row */}
      <section aria-label="Upload frame and media" aria-busy={isLoading} className="anim-hero-panes">
        {errorMessage && (
          <div
            role="alert"
            style={{
              marginBottom: '20px',
              padding: '12px 16px',
              backgroundColor: 'var(--sand)',
              border: '3px solid var(--ink)',
              borderRadius: 'var(--radius)',
              boxShadow: '4px 4px 0 var(--ink)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: '14px', fontWeight: 800, color: 'var(--ink)' }}>{errorMessage}</span>
            {onClearError && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onClearError}
                aria-label="Close error message"
              >
                Close
              </Button>
            )}
          </div>
        )}

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '24px',
            width: '100%',
          }}
        >
          {/* Left Pane: Template */}
          <DropPane
            title="1. Twibbon Frame"
            subtitle="Drop an image or video frame here. No transparent cutout yet? You can erase the background in the editor."
            accept="image/png,image/*,video/*"
            filled={Boolean(manifest)}
            previewNode={manifest ? <TemplateThumbnail manifest={manifest} /> : undefined}
            infoText={manifest?.name}
            onSelectFile={handleSelectTemplate}
            onClear={handleClearTemplate}
            validate={validateTemplate}
          />

          {/* Right Pane: Media */}
          <DropPane
            title="2. Your Photo or Video"
            subtitle="Drop a photo or video here, or click to pick a file."
            accept="image/*,video/*"
            filled={Boolean(media)}
            previewNode={media ? <MediaThumbnail media={media} /> : undefined}
            infoText={
              media
                ? media.kind === 'video'
                  ? `Video · ${Math.round(media.duration)}s`
                  : 'Photo ready'
                : undefined
            }
            onSelectFile={handleSelectMedia}
            onClear={handleClearMedia}
            validate={validateMedia}
          />
        </div>

        <p
          style={{
            marginTop: '14px',
            textAlign: 'center',
            fontSize: '13px',
            fontWeight: 700,
            color: 'var(--ink)',
            opacity: 0.85,
          }}
        >
          Tip: paste an image anytime with Ctrl+V
        </p>

        {/* Primary Action Button */}
        <div
          style={{
            marginTop: '24px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <Button
            type="button"
            variant={isReady && !isLoading ? 'mint' : 'primary'}
            size="lg"
            disabled={!isReady || isLoading}
            onClick={onProceedToEditor}
            style={{ minWidth: '240px' }}
          >
            {isLoading ? 'Loading files...' : 'Open editor'}
          </Button>

          {helperText && (
            <p style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ink)', opacity: isReady ? 0.95 : 0.85 }}>
              {helperText}
            </p>
          )}
        </div>
      </section>

      {/* Three-item landing flow explanation */}
      <section id="alur" aria-label="How it works" className="anim-hero-steps" style={{ marginTop: '16px' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
            gap: '20px',
          }}
        >
          <div
            style={{
              border: '3px solid var(--ink)',
              borderRadius: 'var(--radius)',
              boxShadow: '4px 4px 0 var(--ink)',
              backgroundColor: 'var(--paper)',
              padding: '24px',
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 900,
                backgroundColor: 'var(--sun)',
                padding: '2px 8px',
                border: '2px solid var(--ink)',
                borderRadius: '2px',
              }}
            >
              STEP 1
            </span>
            <h2 style={{ fontSize: '18px', margin: '12px 0 6px' }}>PICK A FRAME</h2>
            <p style={{ fontSize: '14px', fontWeight: 600, opacity: 0.85, lineHeight: 1.5 }}>
              Upload a PNG or video frame. Already transparent or solid background — both work.
            </p>
          </div>

          <div
            style={{
              border: '3px solid var(--ink)',
              borderRadius: 'var(--radius)',
              boxShadow: '4px 4px 0 var(--ink)',
              backgroundColor: 'var(--paper)',
              padding: '24px',
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 900,
                backgroundColor: 'var(--mint)',
                padding: '2px 8px',
                border: '2px solid var(--ink)',
                borderRadius: '2px',
              }}
            >
              STEP 2
            </span>
            <h2 style={{ fontSize: '18px', margin: '12px 0 6px' }}>FIT YOUR PHOTO</h2>
            <p style={{ fontSize: '14px', fontWeight: 600, opacity: 0.85, lineHeight: 1.5 }}>
              Drop your photo in, then drag, zoom, or rotate until it sits just right.
            </p>
          </div>

          <div
            style={{
              border: '3px solid var(--ink)',
              borderRadius: 'var(--radius)',
              boxShadow: '4px 4px 0 var(--ink)',
              backgroundColor: 'var(--paper)',
              padding: '24px',
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 900,
                backgroundColor: 'var(--sky)',
                padding: '2px 8px',
                border: '2px solid var(--ink)',
                borderRadius: '2px',
              }}
            >
              STEP 3
            </span>
            <h2 style={{ fontSize: '18px', margin: '12px 0 6px' }}>DOWNLOAD</h2>
            <p style={{ fontSize: '14px', fontWeight: 600, opacity: 0.85, lineHeight: 1.5 }}>
              Export a crisp PNG, JPG, WebP, PDF, or video straight to your device. No watermark.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
