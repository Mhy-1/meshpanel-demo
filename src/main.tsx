import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './page/App';
import { Lab } from './page/lab';
import './page/page.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App lab={new Lab()} />
  </StrictMode>,
);
