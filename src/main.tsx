import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-700-italic.css';
import { createRoot } from 'react-dom/client';
import { devices } from './ble/devices';
import { App } from './ui/App';
import './ui/styles.css';

(window as unknown as Record<string, unknown>).ridelabDevices = devices;
createRoot(document.getElementById('root')!).render(<App />);
