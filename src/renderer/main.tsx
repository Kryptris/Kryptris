import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BuildVariantBanner } from './components/ui';
import './styles.css';

const root = document.getElementById('root');

if (!root) {
  throw new Error('Renderer-Wurzelelement fehlt.');
}

createRoot(root, {
  onUncaughtError: (error) => console.error(error),
  onCaughtError: (error) => console.error(error),
}).render(
  <StrictMode>
    <BuildVariantBanner />
    <ErrorBoundary variant="window">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
