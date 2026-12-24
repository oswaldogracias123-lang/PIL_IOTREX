import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { i18nReady } from '@/i18n';
import '@/index.css';
import App from '@/App';
import { preloadOnIntent, preloadPage } from '@/lib/pages';
import { readLoginLink } from '@/lib/supabaseClient';

// Load the code of this page while the app starts, not after it.
preloadPage(window.location.pathname);
preloadOnIntent();

void Promise.allSettled([i18nReady, readLoginLink()]).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
});
