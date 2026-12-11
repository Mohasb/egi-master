/**
 * Idioma (español / inglés). Cada texto se escribe en los dos idiomas en el mismo sitio:
 * tx('¡Clavado!', 'Hooked!'). Al cambiar de idioma se recarga la página.
 */
import { SAVE_KEY } from './config/game';

export type Lang = 'es' | 'en';

function detect(): Lang {
  // Fuera del navegador (tests), siempre en español para que el resultado no dependa de la máquina.
  if (typeof document === 'undefined') return 'es';
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const l = raw ? (JSON.parse(raw) as { settings?: { lang?: Lang } }).settings?.lang : undefined;
    if (l === 'es' || l === 'en') return l;
  } catch {
    /* sin guardado */
  }
  return (navigator.language || 'es').toLowerCase().startsWith('es') ? 'es' : 'en';
}

export const LANG: Lang = detect();
export const isEn = LANG === 'en';

/** Texto en el idioma actual. */
export const tx = (es: string, en: string): string => (isEn ? en : es);

/** Locale para fechas y números. */
export const LOCALE = isEn ? 'en-GB' : 'es-ES';

/** Traduce el HTML estático: elementos con data-en (contenido) o data-en-title/aria. */
export function translateDom(root: ParentNode = document) {
  document.documentElement.lang = LANG;
  if (!isEn) return;
  root.querySelectorAll<HTMLElement>('[data-en]').forEach((el) => (el.innerHTML = el.dataset.en!));
  root.querySelectorAll<HTMLElement>('[data-en-title]').forEach((el) => {
    el.title = el.dataset.enTitle!;
    el.setAttribute('aria-label', el.dataset.enTitle!);
  });
}
