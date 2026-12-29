import { render } from 'preact';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/fredoka/latin-500.css';
import '@fontsource/fredoka/latin-600.css';
import './styles.css';
import { PAGE } from './site';
import { App } from './ui/app';

const start = () => render(<App />, document.getElementById('app')!);

// see public/sw.js: on the first visit, take control and reload once
if (!PAGE && !crossOriginIsolated && 'serviceWorker' in navigator && import.meta.env.PROD && !sessionStorage.getItem('isolating')) {
  sessionStorage.setItem('isolating', '1');
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
    .then(() => navigator.serviceWorker.ready)
    .then(() => location.reload())
    .catch(start);
} else start();
