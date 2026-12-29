import { render } from 'preact';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import './styles.css';
import { App } from './ui/app';

const start = () => render(<App />, document.getElementById('app')!);

// see public/sw.js: on the first visit, take control and reload once
if (!crossOriginIsolated && 'serviceWorker' in navigator && import.meta.env.PROD && !sessionStorage.getItem('isolating')) {
  sessionStorage.setItem('isolating', '1');
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
    .then(() => navigator.serviceWorker.ready)
    .then(() => location.reload())
    .catch(start);
} else start();
