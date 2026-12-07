import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import HarnessApp from './HarnessApp.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <HarnessApp />
  </StrictMode>,
);
