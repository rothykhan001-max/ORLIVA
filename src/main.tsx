import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent third-party browser extensions (e.g., chrome-extension:// scripts attempting to overwrite window.fetch)
// from surfacing false-positive uncaught errors in the app runtime.
window.addEventListener(
  'error',
  (event) => {
    const src = event.filename || '';
    const stack = (event.error instanceof Error && event.error.stack) || '';
    if (
      src.startsWith('chrome-extension://') ||
      src.startsWith('moz-extension://') ||
      stack.includes('chrome-extension://') ||
      stack.includes('moz-extension://')
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true
);

createRoot(document.getElementById('root')!).render(<App />);
