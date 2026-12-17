import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/tokens.css';
import '../newtab/widgets/notesWidgets.css';
import './popup.css';
import { PopupApp } from './PopupApp';

const rootEl = document.getElementById('popup-root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PopupApp />
    </StrictMode>,
  );
}
