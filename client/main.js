import '@fontsource/rajdhani/latin-500.css';
import '@fontsource/rajdhani/latin-600.css';
import '@fontsource/rajdhani/latin-700.css';
import './style.css';
import { App } from './app.js';
const boot = () => new App();
if (document.fonts?.load) Promise.race([document.fonts.load('700 20px Rajdhani'), new Promise(r => setTimeout(r, 1500))]).finally(boot); else boot();
