import { createRoot } from 'react-dom/client';
import { SidePanelApp } from './SidePanelApp';
import '../shared/styles.css';
import '../shared/refined.css';

createRoot(document.getElementById('root')!).render(<SidePanelApp />);
