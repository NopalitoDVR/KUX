import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        void registration.update().catch(() => {
          // Ignore transient update check failures when offline
        });
      })
      .catch(() => {
        // Ignore if Service Worker API is restricted in iframe/private contexts
      });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
