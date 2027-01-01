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
import { watchPhone } from './phone';
import { App } from './ui/app';

watchPhone(); // first, as the browser offers to install only once

const start = () => render(<App />, document.getElementById('app')!);

// see public/sw.js: on the first visit, take control and reload once
if (!PAGE && !crossOriginIsolated && 'serviceWorker' in navigator && import.meta.env.PROD && !sessionStorage.getItem('isolating')) {
  sessionStorage.setItem('isolating', '1');
  // some browsers never finish this: then go on without it, a little slower
  const late = new Promise<never>((_, no) => setTimeout(no, 5000));
  Promise.race([navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then(() => navigator.serviceWorker.ready), late])
    .then(() => location.reload())
    .catch(start);
} else start();
