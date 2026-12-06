'use client';

import {useEffect, useState} from 'react';
import {useRouter} from 'next/navigation';
import {loadAtlasSession, type AtlasSession} from '@/lib/atlas-client';
import {readUiTheme} from '@/lib/ui-theme';
import LibraryManager from './LibraryManager';
import HelpMenu from './HelpMenu';
import WorkspaceLoading from './WorkspaceLoading';
import AppHeader from './AppHeader';
import AppBrand from './AppBrand';
import LibraryTools from './LibraryTools';
import AppearanceDialog from './AppearanceDialog';

export default function ProjectsPage() {
  const router = useRouter();
  const [session, setSession] = useState<AtlasSession | null>(null);
  const [error, setError] = useState('');
  const [appearanceOpen, setAppearanceOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadAtlasSession(true)
      .then(s => {
        if (!cancelled) setSession(s);
      })
      .catch(e => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    void readUiTheme({useSettings: !!session.libraryRoot});
  }, [session]);

  const enter = () => {
    if (!session?.libraryRoot) return;
    sessionStorage.setItem('atlas-recovery-accepted', session.runtimeId);
    router.push('/workspace');
  };

  if (!session && !error) return <WorkspaceLoading />;

  return (
    <div className="projects-page">
      <AppHeader
        lead={<AppBrand />}
        trail={
          <>
            <HelpMenu dirty={false} />
            <LibraryTools onAppearance={() => setAppearanceOpen(true)} />
          </>
        }
      />
      <main className="projects-layout projects-enter">
        {error ? (
          <p role="alert">{error}</p>
        ) : session ? (
          <LibraryManager embedded session={session} onEnterCurrent={enter} />
        ) : null}
      </main>
      {appearanceOpen && (
        <AppearanceDialog
          persistSettings={!!session?.libraryRoot}
          onClose={() => setAppearanceOpen(false)}
        />
      )}
    </div>
  );
}
