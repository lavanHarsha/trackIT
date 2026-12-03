import { createRoot } from 'react-dom/client';
import { DashboardApp } from './DashboardApp';
import '../shared/styles.css';
import '../shared/refined.css';

createRoot(document.getElementById('root')!).render(<DashboardApp />);
