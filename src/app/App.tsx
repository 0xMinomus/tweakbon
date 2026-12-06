import { lazy, Suspense, useEffect, useState } from 'react';
import { useEditorSession } from './useEditorSession';
import { Hero } from './Hero';
import { PlaneCursor } from '../components/PlaneCursor';
import { SiteFooter } from '../components/SiteFooter';

const loadEditor = () => import('./Editor');
const Editor = lazy(() => loadEditor().then((m) => ({ default: m.Editor })));

export function App() {
  const [view, setView] = useState<'hero' | 'editor'>('hero');
  const session = useEditorSession(null);
  const { clearTemplate, clearMedia, setMedia, setCustomTemplate, error, clearError } = session;

  useEffect(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => {
        void loadEditor();
      });
      return () => {
        win.cancelIdleCallback?.(id);
      };
    }
    const timer = window.setTimeout(() => {
      void loadEditor();
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  const handleSelectCustomTemplate = (file: File) => {
    clearError();
    void loadEditor();
    void setCustomTemplate(file);
  };

  const handleClearTemplate = () => {
    clearError();
    clearTemplate();
  };

  const handleSelectMediaFile = (file: File) => {
    clearError();
    void loadEditor();
    void setMedia(file);
  };

  const handleClearMedia = () => {
    clearError();
    clearMedia();
  };
  const handleProceedToEditor = () => {
    if (session.manifest && session.media) {
      setView('editor');
    }
  };

  const handleBack = () => {
    clearError();
    setView('hero');
  };

  return (
    <>
      <PlaneCursor />
      <main style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        {view === 'hero' ? (
          <Hero
            manifest={session.manifest}
            media={session.media}
            isLoading={session.isLoading}
            errorMessage={error}
            onClearError={clearError}
            onSelectCustomTemplate={handleSelectCustomTemplate}
            onClearTemplate={handleClearTemplate}
            onSelectMediaFile={handleSelectMediaFile}
            onClearMedia={handleClearMedia}
            onProceedToEditor={handleProceedToEditor}
          />
        ) : (
          <Suspense
            fallback={
              <div className="container">
                <div className="frame" role="status" style={{ textAlign: 'center', fontWeight: 800 }}>
                  Memuat editor...
                </div>
              </div>
            }
          >
            <Editor session={session} onBack={handleBack} />
          </Suspense>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
