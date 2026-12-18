/**
 * Efectos de interfaz del barco para los momentos épicos (y los ridículos): rótulos gigantes con rayos
 * (¡DOBLETE!, ¡TRIPLETE!, ¡EL KRAKEN!, ¡PUM!), confeti, sacudida de pantalla, puntos que suben, el
 * ancla que cae al fondear y la radio de los otros barcos. Todo es DOM y CSS (boat.css): no toca la
 * escena 3D y nada de esto intercepta toques.
 */
import { tx } from '../../i18n';

export type BannerTone = 'gold' | 'red' | 'blue' | 'green' | 'kraken';

const PALETTE: Record<BannerTone, string[]> = {
  gold: ['#ffd56a', '#ff9d2e', '#fff3c4', '#ff5fa2', '#7ad35a'],
  red: ['#ff5a4a', '#ffd56a', '#ffffff', '#ff9d2e'],
  blue: ['#8fd0ff', '#ffffff', '#5fb8ff', '#c9e6ff'],
  green: ['#3ddc97', '#ffd56a', '#ffffff', '#8fe3b8'],
  kraken: ['#b06cff', '#ff5fa2', '#ffd56a', '#2b1140', '#ffffff'],
};

/** Ancla (contorno oscuro y dorado, como los iconos del juego). */
export const ANCHOR_SVG = `<svg viewBox="0 0 64 72" aria-hidden="true"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#05070d" stroke-width="9"><circle cx="32" cy="11" r="6.5"/><path d="M32 18v44M19 28h26M9 44c2 12 11 18 23 18s21-6 23-18M5 50l4-7 7 4M59 50l-4-7-7 4"/></g><g stroke="#ffd56a" stroke-width="4.2"><circle cx="32" cy="11" r="6.5"/><path d="M32 18v44M19 28h26M9 44c2 12 11 18 23 18s21-6 23-18M5 50l4-7 7 4M59 50l-4-7-7 4"/></g></g></svg>`;

/** Walkie de la radio del puerto. */
const RADIO_SVG = `<svg viewBox="0 0 32 40" aria-hidden="true"><path d="M21 2v9" stroke="#05070d" stroke-width="5" stroke-linecap="round"/><path d="M21 2v9" stroke="#c9d3da" stroke-width="2.4" stroke-linecap="round"/><rect x="5" y="10" width="22" height="28" rx="5" fill="#2b4a63" stroke="#05070d" stroke-width="2.6"/><rect x="9" y="14" width="14" height="8" rx="2" fill="#8fe3b8" stroke="#05070d" stroke-width="1.6"/><g fill="#05070d"><circle cx="11" cy="27" r="1.4"/><circle cx="16" cy="27" r="1.4"/><circle cx="21" cy="27" r="1.4"/><circle cx="11" cy="32" r="1.4"/><circle cx="16" cy="32" r="1.4"/><circle cx="21" cy="32" r="1.4"/></g></svg>`;

const el = (tag: string, cls: string, parent: HTMLElement, html?: string) => {
  const e = document.createElement(tag);
  e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  parent.appendChild(e);
  return e;
};

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export class BoatFx {
  private banner: HTMLElement | null = null;
  private bannerT = 0;
  private radioEl: HTMLElement | null = null;
  private radioT = 0;

  /**
   * @param layer capa por encima de todo (modales del barco); aquí van rótulos y confeti.
   * @param hudRoot HUD del barco (la radio va con el resto de paneles).
   * @param shakeEls lo que tiembla con los golpes (el lienzo 3D y el HUD).
   */
  constructor(
    private layer: HTMLElement,
    private hudRoot: HTMLElement,
    private shakeEls: () => (HTMLElement | null | undefined)[],
  ) {}

  /** Rótulo grande con rayos: título y, debajo, una frase. Sustituye al que hubiera. */
  bannerIt(title: string, o: { sub?: string; tone?: BannerTone; secs?: number; small?: boolean } = {}) {
    this.banner?.remove();
    const tone = o.tone ?? 'gold';
    const b = el('div', `bm-banner bm-b-${tone}${o.small ? ' bm-b-small' : ''}`, this.layer);
    el('i', 'bm-b-rays', b);
    const t = el('div', 'bm-b-title', b);
    t.textContent = title;
    // Títulos largos: la letra se ajusta para que quepa en una línea.
    const room = Math.min(window.innerWidth * 0.92, 560);
    t.style.setProperty('--fit', `${Math.floor(room / (title.length * 0.66))}px`);
    if (o.sub) el('div', 'bm-b-sub', b).textContent = o.sub;
    this.banner = b;
    this.bannerT = o.secs ?? 2.4;
  }

  /** Confeti (papelitos y alguna «tinta») que sale del centro y cae. */
  confetti(tone: BannerTone = 'gold', n = 36) {
    if (reduced()) return;
    const box = el('div', 'bm-confetti', this.layer);
    const cols = PALETTE[tone];
    for (let i = 0; i < n; i++) {
      const p = el('i', i % 5 === 0 ? 'bm-cf-dot' : '', box);
      const a = Math.random() * Math.PI * 2;
      const r = 90 + Math.random() * 170;
      p.style.setProperty('--dx', `${(Math.cos(a) * r).toFixed(0)}px`);
      p.style.setProperty('--dy', `${(Math.sin(a) * r * 0.7 - 60).toFixed(0)}px`);
      p.style.setProperty('--r', `${(Math.random() * 720 - 360).toFixed(0)}deg`);
      p.style.setProperty('--c', cols[i % cols.length]);
      p.style.animationDelay = `${(Math.random() * 0.12).toFixed(2)}s`;
      p.style.animationDuration = `${(1.5 + Math.random() * 0.8).toFixed(2)}s`;
    }
    setTimeout(() => box.remove(), 2600);
  }

  /** Sacudida de pantalla (k 0..1). */
  shake(k = 0.6) {
    if (reduced()) return;
    const a = 4 + 12 * k;
    const frames: Keyframe[] = [];
    for (let i = 0; i < 7; i++) {
      const f = 1 - i / 7;
      frames.push({ transform: `translate(${((Math.random() * 2 - 1) * a * f).toFixed(1)}px, ${((Math.random() * 2 - 1) * a * f).toFixed(1)}px)` });
    }
    frames.push({ transform: 'translate(0, 0)' });
    for (const e of this.shakeEls()) e?.animate?.(frames, { duration: 380 + 200 * k, easing: 'ease-out' });
  }

  /** Texto que sube y se desvanece (puntos, «+1 nevera»...). */
  float(text: string, tone: 'gold' | 'red' | 'blue' = 'gold') {
    const f = el('div', `bm-float bm-f-${tone}`, this.layer);
    f.textContent = text;
    setTimeout(() => f.remove(), 1500);
  }

  /** El ancla cae, toca el agua y hace un aro de espuma. */
  anchorDrop() {
    const a = el('div', 'bm-anchor-fx', this.layer, `<span class="bm-ax-chain"></span><span class="bm-ax-ic">${ANCHOR_SVG}</span><span class="bm-ax-ring"></span><span class="bm-ax-ring bm-ax-r2"></span><b>${tx('¡Fondeado!', 'Anchored!')}</b>`);
    setTimeout(() => a.remove(), 1700);
  }

  /** Mensaje por radio de otro barco (canal 16). */
  radio(who: string, text: string, secs = 5) {
    this.radioEl?.remove();
    const r = el('div', 'bm-radio', this.hudRoot, `<span class="bm-radio-ic">${RADIO_SVG}</span><div><b>${who} <small>· ${tx('canal 16', 'channel 16')}</small></b><p></p></div>`);
    r.querySelector('p')!.textContent = text;
    r.addEventListener('click', () => r.remove());
    this.radioEl = r;
    this.radioT = secs;
  }

  get radioOn() {
    return !!this.radioEl;
  }

  tick(dt: number) {
    if (this.banner) {
      this.bannerT -= dt;
      if (this.bannerT <= 0.35 && !this.banner.classList.contains('bm-out')) this.banner.classList.add('bm-out');
      if (this.bannerT <= 0) {
        this.banner.remove();
        this.banner = null;
      }
    }
    if (this.radioEl) {
      this.radioT -= dt;
      if (this.radioT <= 0) {
        this.radioEl.remove();
        this.radioEl = null;
      }
    }
  }

  /** Quita todo (al salir del barco o volver a la portada). */
  clear() {
    this.banner?.remove();
    this.banner = null;
    this.radioEl?.remove();
    this.radioEl = null;
  }
}
