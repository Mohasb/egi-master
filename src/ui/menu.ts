import { JIGS, LINES, LEADERS, brandName, type Jig, type StarliteColor, type Tier } from '../data/tackle';
import { SPECIES } from '../data/species';
import type { SaveData } from '../save';
import type { Catch } from '../sim/fishing';
import { GAME } from '../config/game';

const CLOTH_CSS: Record<string, string> = {
  naranja: '#ff7a1f', rosa: '#ff6fa8', oliva: '#7d8b3a', marron: '#8a5a2b', rojo: '#d92b2b', azul: '#2f7de1', morado: '#8a3fc9', blanco: '#f1efe8', verde: '#3fae5a',
};
const BASE_CSS: Record<string, string> = {
  dorado: '#ffd24a', plata: '#dfe6ee', rojo: '#ff3b3b', arcoiris: '#9ef0ff', marmol: '#e8d9ff', keimura: '#b6a6ff', fosforescente: '#c8ff9e',
};
const TIER_LABEL: Record<Tier, string> = { inicio: 'INICIO', estandar: 'ESTÁNDAR', premium: 'PREMIUM' };
const TYPE_LABEL: Record<Jig['type'], string> = { normal: 'Normal', shallow: 'Shallow', deep: 'Deep', tiprun: 'Tip run' };

export interface MenuActions {
  save: SaveData;
  onChange: () => void;
  onRecalibrate: () => void;
  onRestartTutorial: () => void;
  onSkipHour: () => void;
  canChangeTackle: () => boolean;
}

type Tab = 'material' | 'opciones' | 'cuaderno';

export class Menu {
  private modal = document.getElementById('menu')!;
  private panel = document.getElementById('menuPanel')!;
  private tab: Tab = 'material';

  constructor(private a: MenuActions) {
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.close();
    });
  }

  open(tab?: Tab) {
    if (tab) this.tab = tab;
    this.render();
    this.modal.classList.remove('hidden');
  }

  close() {
    this.modal.classList.add('hidden');
  }

  get isOpen() {
    return !this.modal.classList.contains('hidden');
  }

  private render() {
    const t = this.tab;
    this.panel.innerHTML = `
      <h2>${GAME.name}</h2>
      <div class="tabs">
        ${(['material', 'opciones', 'cuaderno'] as Tab[]).map((x) => `<button data-tab="${x}" class="${x === t ? 'on' : ''}">${x[0].toUpperCase() + x.slice(1)}</button>`).join('')}
      </div>
      <div id="tabBody"></div>
      <div class="close-row"><button id="menuClose">Volver a pescar</button></div>`;
    this.panel.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        this.tab = b.dataset.tab as Tab;
        this.render();
      }),
    );
    this.panel.querySelector('#menuClose')!.addEventListener('click', () => this.close());
    const body = this.panel.querySelector('#tabBody') as HTMLElement;
    if (t === 'material') this.renderTackle(body);
    else if (t === 'opciones') this.renderOptions(body);
    else this.renderLog(body);
  }

  private renderTackle(body: HTMLElement) {
    const s = this.a.save;
    const locked = !this.a.canChangeTackle();
    const jigs = JIGS.filter((j) => j.type !== 'tiprun');
    const sel = s.tackle;
    body.innerHTML = `
      ${locked ? '<p class="legal warn">Recoge primero la jibionera para cambiar de material.</p>' : ''}
      <p class="legal">Prototipo: todo el material está desbloqueado para probar. Las <span class="badge">PREMIUM</span> pescan más y llegan más lejos; en la versión final serán de pago o desbloqueables jugando.</p>
      <h3>Jibioneras</h3>
      <div class="jig-list">
        ${jigs
          .map((j) => {
            const c = j.colors[j.id === sel.jigId ? Math.min(sel.colorIdx, j.colors.length - 1) : 0];
            return `<div class="jig ${j.id === sel.jigId ? 'sel' : ''}" data-jig="${j.id}">
              <div class="sw" style="background:linear-gradient(90deg, ${CLOTH_CSS[c.cloth]} 60%, ${BASE_CSS[c.base]} 60%)"></div>
              <div class="info"><b>${brandName(j.brand)} ${j.model}</b> ${j.size.toFixed(1)}
                <small>${TYPE_LABEL[j.type]} · ${j.weightG} g · ${j.secPerMeter.toFixed(1)} s/m${j.rattle ? ' · sonajero' : ''}</small>
                ${j.id === sel.jigId ? `<div class="colors">${j.colors.map((cc, i) => `<button data-color="${i}" class="${i === sel.colorIdx ? 'on' : ''}">${cc.name}</button>`).join('')}</div>` : ''}
              </div>
              <span class="badge ${j.tier}">${TIER_LABEL[j.tier]}</span>
            </div>`;
          })
          .join('')}
      </div>
      <h3>Línea y bajo</h3>
      <div class="opt">Línea madre <select id="selLine">${LINES.map((l) => `<option value="${l.id}" ${l.id === sel.lineId ? 'selected' : ''}>${l.name}</option>`).join('')}</select></div>
      <div class="opt">Bajo de línea <select id="selLeader">${LEADERS.map((l) => `<option value="${l.id}" ${l.id === sel.leaderId ? 'selected' : ''}>${l.name}</option>`).join('')}</select></div>
      <div class="opt">Largo del bajo: <b id="lenVal">${sel.leaderLen.toFixed(1)} m</b><input id="rngLen" type="range" min="1" max="3.5" step="0.1" value="${sel.leaderLen}"></div>
      <div class="opt">Starlite en el nudo <select id="selStar">${(['verde', 'amarillo', 'rojo', 'azul'] as StarliteColor[]).map((c) => `<option ${c === sel.starlite ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <p class="legal">El <b>freno</b> del carrete está junto al deslizador de recoger, para tocarlo en plena pelea. Para calamar, suave (0.5–1 kg): si lo aprietas mucho, se raja.</p>`;

    if (!locked) {
      body.querySelectorAll<HTMLElement>('[data-jig]').forEach((el) =>
        el.addEventListener('click', (e) => {
          if ((e.target as HTMLElement).dataset.color !== undefined) return;
          if (sel.jigId !== el.dataset.jig) {
            sel.jigId = el.dataset.jig!;
            sel.colorIdx = 0;
            this.changed();
          }
        }),
      );
      body.querySelectorAll<HTMLButtonElement>('[data-color]').forEach((b) =>
        b.addEventListener('click', () => {
          sel.colorIdx = Number(b.dataset.color);
          this.changed();
        }),
      );
    }
    const bind = (id: string, fn: (v: string) => void, live = false) => {
      const el = body.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!;
      el.disabled = locked;
      el.addEventListener(live ? 'input' : 'change', () => fn(el.value));
    };
    bind('selLine', (v) => ((sel.lineId = v), this.changed()));
    bind('selLeader', (v) => ((sel.leaderId = v), this.changed()));
    bind('selStar', (v) => ((sel.starlite = v as StarliteColor), this.changed(false)));
    bind('rngLen', (v) => {
      sel.leaderLen = Number(v);
      body.querySelector('#lenVal')!.textContent = `${sel.leaderLen.toFixed(1)} m`;
      this.a.onChange();
    }, true);
  }

  private changed(rerender = true) {
    this.a.onChange();
    if (rerender) this.render();
  }

  private renderOptions(body: HTMLElement) {
    const st = this.a.save.settings;
    const toggle = (id: string, label: string, on: boolean) =>
      `<div class="opt">${label}<button data-toggle="${id}" class="${on ? '' : 'ghost'} small">${on ? 'Sí' : 'No'}</button></div>`;
    body.innerHTML = `
      <div class="opt">Dificultad <select id="selLevel"><option value="iniciado" ${st.level === 'iniciado' ? 'selected' : ''}>Iniciado (más picadas, más margen)</option><option value="realista" ${st.level === 'realista' ? 'selected' : ''}>Realista</option></select></div>
      ${toggle('music', 'Música chill', st.music)}
      ${toggle('ambient', 'Sonido ambiente (olas, gaviotas...)', st.ambient)}
      ${toggle('vibration', 'Vibración en las picadas', st.vibration)}
      <div class="opt">Cámara <select id="selCam"><option value="tercera" ${st.camera === 'tercera' ? 'selected' : ''}>Tercera persona</option><option value="primera" ${st.camera === 'primera' ? 'selected' : ''}>Primera persona</option></select></div>
      <div class="opt">Controles <select id="selCtl"><option value="movimiento" ${st.controls === 'movimiento' ? 'selected' : ''}>Movimiento del móvil</option><option value="tactil" ${st.controls === 'tactil' ? 'selected' : ''}>Táctiles</option></select></div>
      <div class="opt">Calidad gráfica <select id="selQ"><option value="alta" ${st.quality === 'alta' ? 'selected' : ''}>Alta</option><option value="baja" ${st.quality === 'baja' ? 'selected' : ''}>Baja (móviles modestos)</option></select></div>
      <div class="opt">Calibrar la caña <button id="btnCalib" class="small">Calibrar</button></div>
      <div class="opt">Tutorial <button id="btnTut" class="small ghost">Repetir</button></div>
      <div class="opt">Pasar el tiempo <button id="btnHour" class="small ghost">+1 hora</button></div>
      <p class="legal">${GAME.name} v${GAME.version}. La calidad gráfica se aplica al recargar la página.</p>`;
    body.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.dataset.toggle as 'music' | 'ambient' | 'vibration';
        st[k] = !st[k];
        this.changed();
      }),
    );
    const sel = (id: string, fn: (v: string) => void) => body.querySelector<HTMLSelectElement>(`#${id}`)!.addEventListener('change', (e) => fn((e.target as HTMLSelectElement).value));
    sel('selCam', (v) => ((st.camera = v as 'tercera' | 'primera'), this.changed()));
    sel('selCtl', (v) => ((st.controls = v as 'movimiento' | 'tactil'), this.changed()));
    sel('selLevel', (v) => ((st.level = v as 'iniciado' | 'realista'), this.changed()));
    sel('selQ', (v) => ((st.quality = v as 'alta' | 'baja'), this.changed()));
    body.querySelector('#btnCalib')!.addEventListener('click', () => (this.close(), this.a.onRecalibrate()));
    body.querySelector('#btnTut')!.addEventListener('click', () => (this.close(), this.a.onRestartTutorial()));
    body.querySelector('#btnHour')!.addEventListener('click', () => this.a.onSkipHour());
  }

  private renderLog(body: HTMLElement) {
    const c = this.a.save.catches;
    if (!c.length) {
      body.innerHTML = '<p class="legal">Todavía no has sacado nada. ¡Al agua!</p>';
      return;
    }
    const best = c.reduce((a, b) => (b.weightG > a.weightG ? b : a));
    body.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${c.length}</b><small>capturas</small></div>
        <div class="stat"><b>${best.weightG} g</b><small>mayor pieza</small></div>
      </div>
      <div class="log">${[...c]
        .reverse()
        .slice(0, 60)
        .map((x) => `<div><b>${SPECIES[x.species].common}</b> <i>${SPECIES[x.species].latin}</i> · ${x.weightG} g · ${x.x.toFixed(0)} m / ${x.depth.toFixed(1)} m · ${new Date(x.time).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</div>`)
        .join('')}</div>`;
  }
}

/** Ficha de la captura: especie en latín, peso, normativa y la decisión del pescador. */
export function showCatchCard(c: Catch, onDecide: (keep: boolean) => void) {
  const modal = document.getElementById('catchCard')!;
  const panel = document.getElementById('catchPanel')!;
  const sp = SPECIES[c.species];
  const small = c.weightG < sp.goodPracticeMinG;
  const illegal = sp.legal.kind === 'weight' && sp.legal.value !== undefined && c.weightG < sp.legal.value;
  panel.innerHTML = `
    <h2>${sp.common}</h2>
    <p class="latin">${sp.latin}</p>
    <div class="stats">
      <div class="stat"><b>${c.weightG} g</b><small>peso</small></div>
      <div class="stat"><b>${c.mantleCm.toFixed(1)} cm</b><small>manto</small></div>
      <div class="stat"><b>${c.x.toFixed(0)} m</b><small>distancia</small></div>
      <div class="stat"><b>${c.depth.toFixed(1)} m</b><small>profundidad</small></div>
    </div>
    <p class="legal ${small || illegal ? 'warn' : ''}">
      ${illegal ? '<b>Por debajo de la talla legal.</b> ' : small ? '<b>Es muy pequeño.</b> Lo suyo es devolverlo al agua. ' : ''}
      ${sp.legal.note}
    </p>
    <p class="legal">${sp.info}</p>
    <div class="row" style="margin-top:12px">
      <button id="btnRelease" class="ghost">Soltarlo</button>
      <button id="btnKeep">Me lo quedo</button>
    </div>`;
  modal.classList.remove('hidden');
  const done = (k: boolean) => {
    modal.classList.add('hidden');
    onDecide(k);
  };
  panel.querySelector('#btnKeep')!.addEventListener('click', () => done(true));
  panel.querySelector('#btnRelease')!.addEventListener('click', () => done(false));
}
