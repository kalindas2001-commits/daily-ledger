import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import "./i18n";
import { registerServiceWorker } from "./lib/push";

registerServiceWorker();

document.documentElement.classList.toggle('dark', localStorage.getItem('jluc-theme') !== 'light');
const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);

