import { lazy, Suspense, useState, useRef, useEffect, useCallback, type ChangeEvent, type DragEvent } from 'react';
import type { EditorSession } from './useEditorSession';
import { exportStill, exportPdf, exportMotion, type StillFormat } from '../features/export/export';
import type { FrameInput } from '../features/render/compositor';
import { isUncovered, drawSizeInSlot } from '../features/editor/transform';
import { CanvasStage } from '../components/CanvasStage';
import { ControlPanel } from '../components/ControlPanel';
import { Button } from '../components/Button';

const PhotoCutoutEditor = lazy(() =>
  import('../components/PhotoCutoutEditor').then((m) => ({ default: m.PhotoCutoutEditor })),
);
const VideoKeyEditor = lazy(() =>
  import('../components/VideoKeyEditor').then((m) => ({ default: m.VideoKeyEditor })),
);
export interface EditorProps {
  session: EditorSession;
  onBack: () => void;
}

function isTextEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA') return true;
  if (target.tagName === 'INPUT') {
    const inputType = (target as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'button', 'submit', 'file'].includes(inputType);
  }
  return false;
}

function isSupportedMediaFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    file.type.startsWith('video/') ||
    /\.(jpe?g|png|webp|avif|gif|mp4|webm|mov|m4v)$/i.test(file.name)
  );
}

export function Editor({ session, onBack }: EditorProps) {
  const {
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
    minScale,
    maxScale,
    setMedia,
    setCustomTemplate,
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
  } = session;
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportToast, setExportToast] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [openPanel, setOpenPanel] = useState<'none' | 'template'>('none');

  const templateInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef<number>(0);
  const toastTimerRef = useRef<number | null>(null);

  const showExportToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setExportToast(message);
    toastTimerRef.current = window.setTimeout(() => {
      setExportToast(null);
      toastTimerRef.current = null;
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isTextEditableTarget(e.target)) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [redo, undo]);

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (isTextEditableTarget(e.target)) return;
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
      clearError();
      setExportError(null);
      void setMedia(imageFile);
    };

    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
    };
  }, [clearError, setMedia]);

  const handleWorkspaceDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleWorkspaceDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
  };

  const handleWorkspaceDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleWorkspaceDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    if (!isSupportedMediaFile(file)) {
      setExportError('Gunakan file foto atau video untuk mengganti media.');
      return;
    }

    clearError();
    setExportError(null);
    void setMedia(file);
  };
  const uncovered = (() => {
    if (!media || !manifest) return false;
    const slotW = manifest.slot.width * manifest.naturalWidth;
    const slotH = manifest.slot.height * manifest.naturalHeight;
    const slotAspect = slotH > 0 ? slotW / slotH : 1;
    const draw = drawSizeInSlot(media.width, media.height, slotAspect, transform.scale);
    return isUncovered(transform, draw, slotAspect);
  })();

  const handleHeaderChangeTemplateClick = () => {
    templateInputRef.current?.click();
  };

  const handleTemplateInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void setCustomTemplate(file);
    }
    e.target.value = '';
  };

  const handleChangePhotoClick = () => {
    photoInputRef.current?.click();
  };

  const handlePhotoInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void setMedia(file);
    }
    e.target.value = '';
  };

  const buildFrameInput = (): FrameInput | null => {
    if (!template || !media || !manifest) return null;
    const base: FrameInput = {
      template,
      media,
      manifest,
      transform,
      backdrop,
    };
    if (template.kind === 'image') {
      base.templateMask = templateMask;
    } else if (template.kind === 'video') {
      base.templateChroma = templateChroma;
    }
    if (media.kind === 'video') {
      base.trim = trim;
    }
    return base;
  };

  const handleDownloadStill = async (format: StillFormat = 'png') => {
    const input = buildFrameInput();
    if (!input || !manifest) return;
    setIsExporting(true);
    setExportError(null);

    try {
      const blob =
        format === 'pdf'
          ? await exportPdf(input)
          : format === 'jpg'
            ? await exportStill(input, 'image/jpeg', 0.92)
            : format === 'webp'
              ? await exportStill(input, 'image/webp', 0.92)
              : await exportStill(input, 'image/png');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `tweakbon-${manifest.id}.${format}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showExportToast(`Berhasil diunduh (${format.toUpperCase()})!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengekspor gambar';
      setExportError(msg);
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadMotion = async () => {
    const input = buildFrameInput();
    if (!input || !manifest || !media) return;
    setIsExporting(true);
    setExportError(null);

    try {
      const durationSeconds = media.kind === 'video'
        ? Math.min(30, Math.max(1, trim.end - trim.start))
        : 15;
      const blob = await exportMotion(input, durationSeconds);

      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `tweakbon-${manifest.id}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showExportToast('Berhasil diunduh!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengekspor video';
      setExportError(msg);
    } finally {
      setIsExporting(false);
    }
  };
  return (
    <div
      className="container"
      style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}
      onDragEnter={handleWorkspaceDragEnter}
      onDragOver={handleWorkspaceDragOver}
      onDragLeave={handleWorkspaceDragLeave}
      onDrop={handleWorkspaceDrop}
    >
      {isDragOver && (
        <div className="editor-drop-overlay" aria-hidden="true">
          <div className="editor-drop-overlay-card">Lepas untuk ganti foto/video</div>
        </div>
      )}

      {/* Top navigation bar */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
          paddingBottom: '16px',
          borderBottom: '3px solid var(--ink)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Button type="button" variant="sand" size="sm" onClick={onBack}>
            Kembali
          </Button>
          <h1 style={{ fontSize: '20px', fontWeight: 900 }}>TWEAKBON</h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={undo}
            disabled={!canUndo}
            title="Urungkan (Ctrl+Z)"
            aria-label="Urungkan perubahan"
          >
            Urungkan
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={redo}
            disabled={!canRedo}
            title="Ulangi (Ctrl+Shift+Z)"
            aria-label="Ulangi perubahan"
          >
            Ulangi
          </Button>
          <Button type="button" variant="sky" size="sm" onClick={handleHeaderChangeTemplateClick}>
            Ganti template
          </Button>
        </div>
      </header>

      {/* Hidden file inputs for changing template and photo */}
      <input
        ref={templateInputRef}
        type="file"
        accept="image/png,image/*,video/*"
        className="sr-only"
        onChange={handleTemplateInputChange}
        tabIndex={-1}
        hidden
        aria-hidden="true"
      />
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*,video/*"
        className="sr-only"
        onChange={handlePhotoInputChange}
        tabIndex={-1}
        hidden
        aria-hidden="true"
      />

      {/* Export success toast */}
      {exportToast && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '10px 16px',
            backgroundColor: 'var(--mint)',
            border: '3px solid var(--ink)',
            borderRadius: 'var(--radius)',
            boxShadow: '3px 3px 0 var(--ink)',
            fontWeight: 800,
            fontSize: '14px',
            color: 'var(--ink)',
          }}
        >
          {exportToast}
        </div>
      )}

      {/* Inline errors */}
      {(error || exportError) && (
        <div
          role="alert"
          style={{
            padding: '12px 16px',
            backgroundColor: 'var(--sand)',
            border: '3px solid var(--ink)',
            borderRadius: 'var(--radius)',
            boxShadow: '3px 3px 0 var(--ink)',
            fontWeight: 800,
            fontSize: '14px',
            color: 'var(--ink)',
          }}
        >
          {error || exportError}
        </div>
      )}

      {/* Main editor work area */}
      <div className="editor-workspace">
        {/* Canvas preview stage */}
        <section aria-label="Pratinjau twibbon" className="editor-stage-col">
          {template && media && manifest ? (
            <>
              <CanvasStage
                template={template}
                media={media}
                manifest={manifest}
                transform={transform}
                templateMask={templateMask}
                templateChroma={templateChroma}
                trim={trim}
                onAction={dispatchTransform}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={undo}
                onRedo={redo}
                onInteractionStart={beginInteraction}
                onInteractionEnd={endInteraction}
                backdrop={backdrop}
              />
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  padding: '8px 12px',
                  border: '2px solid var(--ink)',
                  borderRadius: 'var(--radius)',
                  backgroundColor: 'var(--paper)',
                  fontSize: '12px',
                  fontWeight: 800,
                }}
              >
                <span>
                  {manifest.name} · {manifest.naturalWidth} × {manifest.naturalHeight} px
                </span>
                <span style={{ opacity: 0.85 }}>Tarik foto/video baru ke sini atau tempel dengan Ctrl+V</span>
              </div>
            </>
          ) : (
            <div
              style={{
                width: '100%',
                aspectRatio: '1 / 1',
                border: '3px solid var(--ink)',
                borderRadius: 'var(--radius)',
                boxShadow: '4px 4px 0 var(--ink)',
                backgroundColor: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '24px',
                textAlign: 'center',
              }}
            >
              <p style={{ fontWeight: 800 }}>{isLoading ? 'Memuat media...' : 'Media belum siap'}</p>
            </div>
          )}
        </section>

        {/* Control panel */}
        <section aria-label="Pengaturan posisi dan ukuran">
          <ControlPanel
            scale={transform.scale}
            minScale={minScale}
            maxScale={maxScale}
            rotation={transform.rotation}
            flipX={transform.flipX}
            templateKind={manifest?.kind}
            mediaKind={media?.kind}
            templateNeedsHole={
              templateNeedsHole &&
              (template?.kind === 'image' ? templateMask === null : !templateChroma.enabled)
            }
            showVideoDownload={Boolean(manifest?.kind === 'video' || media?.kind === 'video')}
            isExporting={isExporting}
            isUncovered={uncovered}
            mediaDuration={media?.kind === 'video' ? media.duration : undefined}
            trim={trim}
            onZoom={(newScale) => dispatchTransform({ type: 'scale', scale: newScale })}
            onFit={() => dispatchTransform({ type: 'fit', mode: 'cover' })}
            onFitContain={() => dispatchTransform({ type: 'fit', mode: 'contain' })}
            onCenter={() => dispatchTransform({ type: 'center' })}
            onRotate={(deltaRadians) => dispatchTransform({ type: 'rotate', deltaRadians })}
            onSetRotation={(radians) => dispatchTransform({ type: 'setRotation', radians })}
            onFlip={() => dispatchTransform({ type: 'flip' })}
            onReset={() => dispatchTransform({ type: 'reset' })}
            backdrop={backdrop}
            onChangeBackdrop={setBackdrop}
            onInteractionStart={beginInteraction}
            onInteractionEnd={endInteraction}
            onOpenTemplateBackground={() => setOpenPanel((prev) => (prev === 'template' ? 'none' : 'template'))}
            onChangeTrim={setTrim}
            onDownloadStill={handleDownloadStill}
            onDownloadMotion={handleDownloadMotion}
            onChangePhoto={handleChangePhotoClick}
          />

          {openPanel === 'template' && template?.kind === 'image' && (
            <div style={{ marginTop: '20px' }}>
              <Suspense
                fallback={
                  <div className="frame frame-paper" role="status" style={{ fontWeight: 800, textAlign: 'center' }}>
                    Memuat alat hapus latar...
                  </div>
                }
              >
                <PhotoCutoutEditor
                  template={template}
                  mask={templateMask}
                  onChange={setTemplateMask}
                  onClose={() => setOpenPanel('none')}
                />
              </Suspense>
            </div>
          )}

          {openPanel === 'template' && template?.kind === 'video' && (
            <div style={{ marginTop: '20px' }}>
              <Suspense
                fallback={
                  <div className="frame frame-paper" role="status" style={{ fontWeight: 800, textAlign: 'center' }}>
                    Memuat alat hapus latar...
                  </div>
                }
              >
                <VideoKeyEditor
                  template={template}
                  chroma={templateChroma}
                  onChangeChroma={setTemplateChroma}
                  onClose={() => setOpenPanel('none')}
                />
              </Suspense>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
