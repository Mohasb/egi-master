/**
 * Momentos épicos (y alguna risa) por encima de todo: rótulos grandes, chispas, monedas que vuelan,
 * temblor, destello, tintazo en la pantalla y el Capitán soltando una de las suyas.
 *
 * Va en una capa propia colgada del body (#fxLayer), fuera de #hud, para que se vea también en el
 * barco (allí #hud oculta casi todo). Sin eventos de puntero: nunca tapa un control.
 *
 * Rendimiento (iPhone): solo transform y opacity (Web Animations), nada de filtros ni blur,
 * pocos elementos y se borran al terminar.
 */
import { CAPTAIN, COIN } from '../icons';
import { tx } from '../../i18n';
import { GAME } from '../../config/game';
import '../../styles/fx.css';

let layer: HTMLElement | null = null;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function L(): HTMLElement {
  if (layer?.isConnected) return layer;
  layer = document.createElement('div');
  layer.id = 'fxLayer';
  layer.setAttribute('aria-live', 'polite');
  document.body.appendChild(layer);
  return layer;
}

export type BannerKind = 'gold' | 'red' | 'blue' | 'green' | 'ink' | 'orange';

let bannerEl: HTMLElement | null = null;
let bannerAnim: Animation | null = null;

/**
 * Rótulo grande en el centro que cae como un sello y se va. Solo uno a la vez: uno nuevo sustituye
 * al anterior (así la clavada perfecta pisa al «¡Clavado!» que llega en el mismo instante).
 */
export function banner(o: { title: string; kicker?: string; sub?: string; kind?: BannerKind; ms?: number; rays?: boolean; size?: 's' | 'm' | 'l'; y?: number }) {
  const root = L();
  bannerAnim?.cancel();
  bannerEl?.remove();
  const el = document.createElement('div');
  el.className = `fx-banner ${o.kind ?? 'gold'} sz-${o.size ?? 'm'}`;
  if (o.y !== undefined) el.style.top = `${o.y}%`;
  el.innerHTML = `${o.rays ? '<i class="fx-rays"></i>' : ''}<div class="fx-bn-in">${o.kicker ? `<small>${o.kicker}</small>` : ''}<b>${o.title}</b>${o.sub ? `<em>${o.sub}</em>` : ''}</div>`;
  root.appendChild(el);
  bannerEl = el;
  const ms = o.ms ?? 1500;
  const inner = el.querySelector('.fx-bn-in') as HTMLElement;
  const a = inner.animate(
    reduced()
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
      : [
          { transform: 'scale(2.3) rotate(-4deg)', opacity: 0, easing: 'cubic-bezier(.2,.8,.3,1)' },
          { transform: 'scale(0.92) rotate(1deg)', opacity: 1, offset: 0.09 },
          { transform: 'scale(1.04) rotate(0deg)', opacity: 1, offset: 0.15 },
          { transform: 'scale(1)', opacity: 1, offset: 0.8 },
          { transform: 'scale(1.1) translateY(-10px)', opacity: 0 },
        ],
    // Ojo: la curva va en cada tramo; en las opciones sería para toda la animación y se iría antes de tiempo.
    { duration: ms, easing: 'linear', fill: 'forwards' },
  );
  const rays = el.querySelector('.fx-rays') as HTMLElement | null;
  rays?.animate([{ opacity: 0, transform: 'scale(.4) rotate(0deg)' }, { opacity: 1, transform: 'scale(1) rotate(40deg)', offset: 0.2 }, { opacity: 0.9, transform: 'scale(1.05) rotate(120deg)', offset: 0.8 }, { opacity: 0, transform: 'scale(1.1) rotate(150deg)' }], { duration: ms, easing: 'linear', fill: 'forwards' });
  bannerAnim = a;
  a.onfinish = () => {
    el.remove();
    if (bannerEl === el) bannerEl = null;
  };
}

/** Rótulo corto y rápido (picada, clavado). */
export function pop(title: string, kind: BannerKind = 'orange', y = 30) {
  banner({ title, kind, ms: 850, size: 's', y });
}

type Part = 'star' | 'coin' | 'drop' | 'ink' | 'confetti' | 'bubble';
const CONF = ['#ffc94d', '#ff6b8b', '#5ce1b9', '#7ab8ff', '#fff2c8'];

/** Chispas desde un punto (px de la ventana). */
export function burst(x: number, y: number, kind: Part = 'star', n = 14, spread = 140) {
  if (reduced()) return;
  const root = L();
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.className = `fx-p ${kind}`;
    if (kind === 'coin') p.innerHTML = COIN;
    if (kind === 'confetti') p.style.background = CONF[i % CONF.length];
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    root.appendChild(p);
    const ang = (i / n) * Math.PI * 2 + Math.random() * 0.6;
    const r = spread * (0.55 + Math.random() * 0.6);
    const dx = Math.cos(ang) * r;
    const fall = kind === 'confetti' || kind === 'coin' || kind === 'drop' ? 90 + Math.random() * 80 : 0;
    const dy = Math.sin(ang) * r * (kind === 'bubble' ? 0.4 : 1) - (kind === 'bubble' ? 120 : 0);
    const rot = (Math.random() - 0.5) * 720;
    const s = 0.6 + Math.random() * 0.7;
    const dur = 650 + Math.random() * 450 + (fall ? 300 : 0);
    p.animate(
      [
        { transform: `translate(-50%,-50%) translate(0,0) scale(${s * 0.3}) rotate(0deg)`, opacity: 1 },
        { transform: `translate(-50%,-50%) translate(${dx * 0.8}px,${dy * 0.8}px) scale(${s}) rotate(${rot * 0.6}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(-50%,-50%) translate(${dx}px,${dy + fall}px) scale(${s * 0.8}) rotate(${rot}deg)`, opacity: 0 },
      ],
      { duration: dur, easing: 'cubic-bezier(.15,.7,.35,1)', fill: 'forwards' },
    ).onfinish = () => p.remove();
  }
}

/** Centro de un elemento (o del centro de la pantalla). */
export function centerOf(el: Element | null | undefined, fy = 0.5): [number, number] {
  const r = el && el.getClientRects().length ? el.getBoundingClientRect() : null;
  return r ? [r.left + r.width / 2, r.top + r.height * fy] : [innerWidth / 2, innerHeight * 0.42];
}

/** Monedas que vuelan hasta los doblones de arriba (si se ven). */
export function coinFly(n: number, from?: [number, number]) {
  if (reduced() || n <= 0) return;
  const target = document.getElementById('coins');
  if (!target || !target.getClientRects().length || target.closest('.hidden')) return;
  const [tx0, ty0] = centerOf(target);
  const [fx, fy] = from ?? [innerWidth / 2, innerHeight * 0.45];
  const root = L();
  const k = Math.min(9, 3 + Math.floor(Math.log2(1 + n)));
  for (let i = 0; i < k; i++) {
    const p = document.createElement('i');
    p.className = 'fx-p coin';
    p.innerHTML = COIN;
    p.style.left = `${fx}px`;
    p.style.top = `${fy}px`;
    root.appendChild(p);
    const jx = (Math.random() - 0.5) * 120;
    const jy = (Math.random() - 0.5) * 80 - 30;
    p.animate(
      [
        { transform: 'translate(-50%,-50%) translate(0,0) scale(.4)', opacity: 0 },
        { transform: `translate(-50%,-50%) translate(${jx}px,${jy}px) scale(1.1)`, opacity: 1, offset: 0.3 },
        { transform: `translate(-50%,-50%) translate(${tx0 - fx}px,${ty0 - fy}px) scale(.6)`, opacity: 0.9 },
      ],
      { duration: 700 + i * 60, delay: i * 40, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'backwards' },
    ).onfinish = () => p.remove();
  }
  setTimeout(() => {
    target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
  }, 760);
}

let shakeT = 0;
/** Temblor de pantalla: 1 suave, 2 fuerte, 3 Kraken. */
export function shake(level: 1 | 2 | 3 = 1) {
  if (reduced()) return;
  const b = document.body;
  b.style.setProperty('--shk', String(level === 1 ? 0.45 : level === 2 ? 1 : 1.6));
  b.classList.remove('shake');
  void b.offsetWidth;
  b.classList.add('shake');
  clearTimeout(shakeT);
  shakeT = window.setTimeout(() => b.classList.remove('shake'), 700);
}

/** Destello de pantalla completa (blanco o dorado). */
export function flash(kind: 'white' | 'gold' | 'red' = 'white', strength = 0.55) {
  if (reduced()) strength *= 0.4;
  const el = document.createElement('i');
  el.className = `fx-flash ${kind}`;
  L().appendChild(el);
  el.animate([{ opacity: strength }, { opacity: 0 }], { duration: 420, easing: 'ease-out', fill: 'forwards' }).onfinish = () => el.remove();
}

const SPLAT = (seed: number) => {
  // Borrón de tinta con gotas (forma distinta cada vez).
  // Contorno suave: curvas por los puntos medios de un polígono irregular (borde de mancha, con salpicones).
  const n = 16;
  const p: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 26 + ((Math.sin(seed * 7.3 + i * 2.1) + 1) / 2) * 12 + ((i * 7 + seed) % 5 === 0 ? 13 : 0);
    p.push([50 + Math.cos(a) * r, 50 + Math.sin(a) * r]);
  }
  const mid = (i: number) => {
    const a = p[i % n], b = p[(i + 1) % n];
    return `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`;
  };
  let d = `M${mid(0)}`;
  for (let i = 1; i <= n; i++) d += ` Q${p[i % n][0].toFixed(1)} ${p[i % n][1].toFixed(1)} ${mid(i)}`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${d}Z" fill="#0b0712"/><circle cx="${12 + (seed % 5) * 3}" cy="18" r="6" fill="#0b0712"/><circle cx="88" cy="${80 - (seed % 4) * 4}" r="5" fill="#0b0712"/><circle cx="20" cy="86" r="3.5" fill="#0b0712"/><ellipse cx="38" cy="36" rx="9" ry="5" fill="#3a2a55" opacity=".55" transform="rotate(-30 38 36)"/></svg>`;
};

/** Tintazo del calamar en toda la cara: borrones que gotean y se van. */
export function inkSplat() {
  const root = L();
  const wrap = document.createElement('div');
  wrap.className = 'fx-ink';
  const spots = [
    [0.5, 0.42, 1.15],
    [0.2, 0.28, 0.55],
    [0.78, 0.6, 0.7],
    [0.32, 0.7, 0.4],
  ];
  wrap.innerHTML = spots
    .map(([x, y, s], i) => `<span style="left:${x * 100}%;top:${y * 100}%;--s:${s}">${SPLAT(Math.floor(Math.random() * 99) + i)}<i class="drip"></i></span>`)
    .join('');
  root.appendChild(wrap);
  wrap.querySelectorAll('span').forEach((sp, i) => {
    const s = spots[i][2];
    sp.animate([{ transform: 'translate(-50%,-50%) scale(0)' }, { transform: `translate(-50%,-50%) scale(${s * 1.15})`, offset: 0.6 }, { transform: `translate(-50%,-50%) scale(${s})` }], { duration: 220, delay: i * 50, easing: 'ease-out', fill: 'both' });
  });
  wrap.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0, transform: 'translateY(26px)' }], { duration: 1900, easing: 'ease-in', fill: 'forwards' }).onfinish = () => wrap.remove();
}

// ------------------------------------------------------------------ el Capitán dice

let quipEl: HTMLElement | null = null;
let quipT = 0;
let lastQuip = -1e9;

/**
 * Comentario del Capitán: bocadillo pequeño que entra por un lado y se va solo. No bloquea nada.
 * force: aunque haga poco del anterior (si no, como mucho uno cada `gap` ms).
 */
export function quip(text: string, o: { mood?: 'laugh' | 'proud' | 'grumpy'; ms?: number; force?: boolean; gap?: number } = {}) {
  const now = performance.now();
  if (!o.force && now - lastQuip < (o.gap ?? 9000)) return false;
  // Con el bocadillo grande del tutorial no se pisan.
  const mentor = document.getElementById('mentor');
  if (mentor && !mentor.classList.contains('hidden') && mentor.getClientRects().length) return false;
  lastQuip = now;
  const root = L();
  if (!quipEl) {
    quipEl = document.createElement('div');
    quipEl.className = 'fx-quip';
    quipEl.innerHTML = `<span class="fq-av">${CAPTAIN}</span><p><small>${tx(GAME.mentorName, GAME.mentorName.replace('Capitán', 'Captain'))}</small><span class="fq-t"></span></p>`;
  }
  if (!quipEl.isConnected) root.appendChild(quipEl);
  quipEl.className = `fx-quip ${o.mood ?? 'laugh'}`;
  (quipEl.querySelector('.fq-t') as HTMLElement).innerHTML = text;
  quipEl.getAnimations().forEach((a) => a.cancel());
  const ms = o.ms ?? Math.min(6500, 2600 + text.length * 35);
  quipEl.animate(
    [
      { transform: 'translateX(-110%) rotate(-3deg)', opacity: 0, easing: 'ease-out' },
      { transform: 'translateX(4%) rotate(1deg)', opacity: 1, offset: 0.06 },
      { transform: 'translateX(0) rotate(0)', opacity: 1, offset: 0.1 },
      { transform: 'translateX(0)', opacity: 1, offset: 0.92, easing: 'ease-in' },
      { transform: 'translateX(-110%)', opacity: 0 },
    ],
    { duration: ms, easing: 'linear', fill: 'forwards' },
  );
  const av = quipEl.querySelector('.fq-av') as HTMLElement;
  if (!reduced()) av.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-10deg)' }, { transform: 'rotate(8deg)' }, { transform: 'rotate(-4deg)' }, { transform: 'rotate(0)' }], { duration: 600, delay: 200 });
  clearTimeout(quipT);
  quipT = window.setTimeout(() => quipEl?.remove(), ms + 50);
  return true;
}

/** Quita solo el comentario del Capitán (p. ej. cuando sale el bocadillo grande del tutorial). */
export function hideQuip() {
  if (!quipEl?.isConnected) return;
  clearTimeout(quipT);
  quipEl.getAnimations().forEach((a) => a.cancel());
  quipEl.remove();
}

/** Quita el comentario que haya (al volver al menú, por ejemplo). */
export function clearFx() {
  clearTimeout(quipT);
  quipEl?.remove();
  bannerAnim?.cancel();
  bannerEl?.remove();
  bannerEl = null;
}

/** Contador animado de un número (texto de un elemento). */
export function countUp(el: HTMLElement, from: number, to: number, ms = 600, fmt: (n: number) => string = (n) => String(n)) {
  const t0 = performance.now();
  const tick = (t: number) => {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = fmt(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
    if (k < 1 && el.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
