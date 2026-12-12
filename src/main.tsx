import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import {inject} from '@vercel/analytics';
import App from './App.tsx';
import './index.css';

registerSW({immediate: true});
inject();

createRoot(document.getElementById('root')!).render(<App />);
