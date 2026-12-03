import { createRoot } from 'react-dom/client';
import { PopupApp } from './PopupApp';
import '../shared/styles.css';
import '../shared/refined.css';

createRoot(document.getElementById('root')!).render(<PopupApp />);
