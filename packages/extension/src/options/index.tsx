import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.js';
import '../styles/design-tokens.css';
import '../styles/glassmorphism.css';
import '../styles/animations.css';
import '../styles/options.css';
import '@xyflow/react/dist/style.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);
