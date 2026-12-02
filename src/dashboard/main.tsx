import { createRoot } from 'react-dom/client';
import { DashboardApp } from './DashboardApp';
import '../shared/styles.css';

createRoot(document.getElementById('root')!).render(<DashboardApp />);
