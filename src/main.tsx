import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './styles/main.css';

// No <StrictMode>: its double-mount would create and destroy the WebGL context twice in development.
createRoot(document.getElementById('root') as HTMLElement).render(<App />);
