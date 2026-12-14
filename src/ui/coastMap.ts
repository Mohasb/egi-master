import type { Conditions } from '../sim/conditions';
import { windName } from '../sim/conditions';
import { COAST_SPOTS, type CoastSpot, type CoastKind } from '../sim/coast';
import { PLACES, placeInfo } from '../sim/quay';
import { tx } from '../i18n';
import { ICON } from './icons';

const KIND_LABEL: Record<CoastKind, () => string> = {
  puerto: () => tx('Puerto', 'Harbour'),
  cala: () => tx('Cala', 'Cove'),
  punta: () => tx('Punta rocosa', 'Rocky point'),
  playa: () => tx('Playa', 'Beach'),
  barco: () => tx('En barco', 'By boat'),
};

/** Iconos sencillos dibujados en SVG (sin emojis). Centrados en 0,0, tamaño ~6. */
const KIND_ICON: Record<CoastKind, string> = {
  puerto: '<path d="M0 -2.6 V2.4 M-2.2 0.6 Q0 3.4 2.2 0.6 M-1.2 -1.4 H1.2" /><circle cx="0" cy="-2.9" r="0.7" />',
  cala: '<path d="M-2.6 0.4 Q-1.3 -1 0 0.4 T2.6 0.4 M-2.6 2 Q-1.3 0.6 0 2 T2.6 2" />',
  punta: '<path d="M-2.8 2.2 L-1 -1.6 L0.2 0.2 L1.2 -2.2 L2.8 2.2 Z" />',
  playa: '<path d="M-2.8 1.8 H2.8 M-1.6 1.8 Q0 -2.6 1.6 1.8" />',
  barco: '<path d="M-2.8 0.6 H2.8 L1.6 2.4 H-1.6 Z M0 0.6 V-2.6 L2 -0.2 H0" />',
};

/**
 * Mapa de la costa: el puerto, una cala, una punta rocosa y (próximamente) la playa y las zonas de barco.
 */
export class CoastMap {
  private root = document.getElementById('coastMap')!;
  private svg = document.getElementById('cmSvg')!;
  private sel: CoastSpot = COAST_SPOTS[0];
  private cond!: Conditions;
  private onPick: ((s: CoastSpot) => void) | null = null;
  private onClose: (() => void) | null = null;

  constructor() {
    document.getElementById('cmGo')!.addEventListener('click', () => {
      if (this.sel.soon) return;
      const cb = this.onPick;
      this.close();
      cb?.(this.sel);
    });
    document.getElementById('cmBack')!.addEventListener('click', () => {
      const cb = this.onClose;
      this.close();
      cb?.();
    });
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(o: { cond: Conditions; current?: string; onPick: (s: CoastSpot) => void; onClose?: () => void; backLabel?: string }) {
    this.cond = o.cond;
    this.onPick = o.onPick;
    this.onClose = o.onClose ?? null;
    const back = document.getElementById('cmBack')!;
    back.innerHTML = ICON.arrow;
    back.setAttribute('aria-label', o.backLabel ?? tx('Volver', 'Back'));
    back.title = o.backLabel ?? tx('Volver', 'Back');
    this.sel = COAST_SPOTS.find((s) => s.id === o.current) ?? COAST_SPOTS[0];
    this.draw(o.current);
    this.select(this.sel);
    const c = o.cond;
    document.getElementById('cmWind')!.innerHTML = `${tx('Viento', 'Wind')} <b>${windName(c.windFrom)}</b> ${c.windKn.toFixed(0)} kn · ${tx('Corriente', 'Current')} <b>${c.currentKn.toFixed(1)} kn</b>`;
    this.root.classList.remove('hidden');
  }

  close() {
    this.root.classList.add('hidden');
  }

  private draw(current?: string) {
    const coast = 'M0 104 C4 108 9 106 12 100 C13 95 13 91 15 89 C18 92 22 93 25 89 C27 92 27 97 31 99 C36 101 42 100 46 97 L47 96 L57 96 C62 98 67 96 71 92 C75 88 79 82 82 77 C83 74 85 71 87 71 C89 74 90 79 93 84 C95 87 98 89 100 90 L100 140 L0 140 Z';
    const spots = COAST_SPOTS.map((s) => {
      const here = s.id === current;
      return `<g class="cm-spot ${s.kind} ${s.soon ? 'soon' : ''} ${here ? 'here' : ''}" data-id="${s.id}" transform="translate(${s.mx} ${s.my})">
        <circle class="cm-hit" r="8" />
        <circle class="cm-dot" r="4.6" />
        <g class="cm-ic">${KIND_ICON[s.kind]}</g>
        ${s.soon ? `<g class="cm-soon" transform="translate(0 -7.4)"><rect x="-6.6" y="-2" width="13.2" height="3.6" rx="1.8" /><text y="0.8">${tx('PRONTO', 'SOON')}</text></g>` : ''}
        <text class="cm-name" y="8.8"${s.mx < 18 ? ' x="-4.6" style="text-anchor:start"' : s.mx > 80 ? ' x="4.6" style="text-anchor:end"' : ''}>${s.name}</text>
      </g>`;
    }).join('');
    this.svg.innerHTML = `
      <defs>
        <linearGradient id="cmSea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a3552"/><stop offset="1" stop-color="#1f7d8f"/></linearGradient>
        <linearGradient id="cmLand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9b48a"/><stop offset="0.12" stop-color="#7f8a5a"/><stop offset="1" stop-color="#4c5a38"/></linearGradient>
      </defs>
      <rect width="100" height="140" fill="url(#cmSea)" />
      ${[20, 38, 56, 74].map((y, i) => `<path class="cm-wave" d="M${6 + i * 9} ${y} q3 -1.6 6 0 t6 0" />`).join('')}
      <path class="cm-route" d="M14 70 C26 52 40 40 62 34 C70 30 76 24 80 18" />
      <path d="${coast}" fill="url(#cmLand)" stroke="#e6d6ad" stroke-width="0.6" />
      <path class="cm-pier" d="M47 96 L46 86 L51 84" /><path class="cm-pier" d="M57 96 L58 84 L54 83" />
      <circle cx="51" cy="84" r="0.9" fill="#3ac86e" /><circle cx="54" cy="83" r="0.9" fill="#eb463c" />
      <g class="cm-compass" transform="translate(90 10)"><circle r="5" /><path d="M0 -4 L1.4 0 L0 -1 L-1.4 0 Z" /><text y="-5.8">N</text></g>
      ${spots}`;
    this.svg.querySelectorAll<SVGGElement>('.cm-spot').forEach((g) =>
      g.addEventListener('click', () => this.select(COAST_SPOTS.find((s) => s.id === g.dataset.id)!)),
    );
  }

  private select(s: CoastSpot) {
    this.sel = s;
    this.svg.querySelectorAll<SVGGElement>('.cm-spot').forEach((g) => g.classList.toggle('on', g.dataset.id === s.id));
    document.getElementById('cmName')!.textContent = s.name;
    const tag = document.getElementById('cmTag')!;
    tag.textContent = s.boat ? `${KIND_LABEL[s.kind]()} · ${s.boat}` : KIND_LABEL[s.kind]();
    tag.className = `cm-tag ${s.kind}`;
    document.getElementById('cmDesc')!.textContent = s.desc;
    let hints: string[] = [];
    if (s.place) hints = placeInfo(s.place, this.cond).hints;
    else if (s.kind === 'puerto') {
      let best = PLACES[0];
      let bv = -1;
      for (const p of PLACES) {
        const v = placeInfo(p, this.cond).overall;
        if (v > bv) ((bv = v), (best = p));
      }
      hints = [tx(`Mejor puesto ahora: ${best.name}`, `Best spot right now: ${best.name}`)];
    }
    if (s.soon) hints = [s.kind === 'barco' ? tx('Próximamente: pesca en barco', 'Coming soon: boat fishing') : tx('Próximamente', 'Coming soon')];
    document.getElementById('cmHints')!.innerHTML = hints.map((h) => `<li>${h}</li>`).join('');
    const go = document.getElementById('cmGo') as HTMLButtonElement;
    go.disabled = !!s.soon;
    go.textContent = s.soon ? tx('Próximamente', 'Coming soon') : s.kind === 'puerto' ? tx('Elegir puesto', 'Choose a spot') : tx('Pescar aquí', 'Fish here');
  }
}
