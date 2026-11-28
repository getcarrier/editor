import '@fontsource-variable/inter/wght.css';
import './styles.css';
import { loadFont } from './render/glyphs';
import { App } from './ui/app';

declare global {
  interface Window {
    carrier?: App;
  }
}

await loadFont();
window.carrier = new App(document.getElementById('app')!);
