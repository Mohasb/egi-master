/**
 * Vista «Mi zona» (versión inicial, en desarrollo): el tiempo real de la costa del jugador para
 * salir a por calamar. Ubicación solo cuando el jugador pulsa el botón; si no, busca su localidad.
 * Datos de Open-Meteo (CC BY 4.0). Se monta dentro del cuerpo de la pantalla de Features.
 */
import './zone.css';
import { tx, isEn, LANG } from '../i18n';
import { ICON, moonIcon } from '../ui/icons';
import { moonPhase } from '../sim/conditions';
import { fetchZoneWeather, searchPlaces, ZoneError, type GeoResult, type ZonePlace, type ZoneWeather } from './api';
import { bestWindows, captainAdvice, moonIllum, pressureDelta, scoreHours, scoreLabel, type ScoredHour } from './squid';
import { CACHE_MS, STALE_MS, loadCache, loadPlace, saveCache, savePlace } from './store';

const H = 3600000;
const pad = (n: number) => String(n).padStart(2, '0');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ico = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const IC = {
  locate: ico('<circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>'),
  search: ico('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5l5 5"/>'),
  retry: ico('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4h-4"/>'),
  off: ico('<path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M9 16a4.5 4.5 0 0 1 6 0"/><circle cx="12" cy="19.5" r="1.2" fill="currentColor"/><path d="M3 3l18 18"/>'),
  temp: ico('<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v7.5"/>'),
  sun: ico('<circle cx="12" cy="13" r="4"/><path d="M12 4.5v2M5.5 7l1.4 1.4M18.5 7l-1.4 1.4M3 17.5h18M7 21h10"/>'),
  gauge: ico('<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/>'),
  windArrow: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l6 15-6-3.5L6 18z" fill="#7fd1ff" stroke="#05070d" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
};

/** Hora local de la zona (no del dispositivo). */
const clock = (ms: number, off: number) => {
  const d = new Date(ms + off * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
};
const localHour = (ms: number, off: number) => new Date(ms + off * 1000).getUTCHours();
const dayKey = (ms: number, off: number) => Math.floor((ms + off * 1000) / 86400000);
const weekday = (ms: number, off: number) => {
  const d = new Date(ms + off * 1000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12)).toLocaleDateString(isEn ? 'en-GB' : 'es-ES', { weekday: 'short', timeZone: 'UTC' });
};
const fmt = (n: number, d = 0) => n.toLocaleString(isEn ? 'en-GB' : 'es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });

const DIRS_ES = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const DIRS_EN = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const cardinal = (deg: number) => (isEn ? DIRS_EN : DIRS_ES)[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
const moonName = (p: number) =>
  [tx('Luna nueva', 'New moon'), tx('Creciente', 'Waxing crescent'), tx('Cuarto creciente', 'First quarter'), tx('Gibosa creciente', 'Waxing gibbous'), tx('Luna llena', 'Full moon'), tx('Gibosa menguante', 'Waning gibbous'), tx('Cuarto menguante', 'Last quarter'), tx('Menguante', 'Waning crescent')][Math.round(p * 8) % 8];
const seaName = (m: number) => (m < 0.1 ? tx('Calma', 'Calm') : m < 0.5 ? tx('Mar rizada', 'Slight sea') : m < 1.25 ? tx('Marejadilla', 'Moderate sea') : m < 2.5 ? tx('Marejada', 'Rough sea') : tx('Mar gruesa', 'Very rough'));
const scoreClass = (s: number) => (s >= 70 ? 'hi' : s >= 45 ? 'mid' : 'lo');

type State =
  | { k: 'pick'; msg?: string; results?: GeoResult[]; busy?: boolean }
  | { k: 'loading' }
  | { k: 'error'; err: ZoneError['kind'] }
  | { k: 'data'; w: ZoneWeather; stale: boolean };

export class ZoneView {
  private place: ZonePlace | null = loadPlace();
  private state: State;
  private ctl: AbortController | null = null;
  private sel = -1;

  constructor(
    private root: HTMLElement,
    /** Bocadillo del capitán de la pantalla (se reescribe con su consejo). */
    private say: HTMLElement | null,
  ) {
    this.state = this.place ? { k: 'loading' } : { k: 'pick' };
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('submit', (e) => this.onSearch(e));
    this.render();
    if (this.place) this.load();
  }

  private get alive() {
    return this.root.isConnected;
  }

  /* ------------------------------------------------------------------ datos */
  private async load(force = false) {
    const p = this.place;
    if (!p) return;
    const fresh = force ? null : loadCache(p, CACHE_MS);
    if (fresh) {
      this.set({ k: 'data', w: fresh, stale: false });
      return;
    }
    this.ctl?.abort();
    const ctl = (this.ctl = new AbortController());
    this.set({ k: 'loading' });
    try {
      const w = await fetchZoneWeather(p, ctl.signal);
      if (ctl.signal.aborted) return;
      saveCache(p, w);
      this.set({ k: 'data', w, stale: false });
    } catch (e) {
      if (ctl.signal.aborted || (e as Error).name === 'AbortError') return;
      const old = loadCache(p, STALE_MS);
      const kind = e instanceof ZoneError ? e.kind : navigator.onLine === false ? 'offline' : 'http';
      this.set(old ? { k: 'data', w: old, stale: true } : { k: 'error', err: kind });
    }
  }

  private set(s: State) {
    this.state = s;
    this.sel = -1;
    if (this.alive) this.render();
  }

  private usePlace(p: ZonePlace) {
    this.place = savePlace(p);
    this.load(true);
  }

  private locate() {
    if (!('geolocation' in navigator)) {
      this.set({ k: 'pick', msg: tx('Tu navegador no permite saber la ubicación. Busca tu localidad abajo.', 'Your browser cannot share your location. Search for your town below.') });
      return;
    }
    this.set({ k: 'pick', busy: true, msg: tx('Pidiendo tu ubicación...', 'Asking for your location...') });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!this.alive) return;
        this.usePlace({ lat: pos.coords.latitude, lon: pos.coords.longitude, name: '' });
      },
      (err) => {
        if (!this.alive) return;
        const msg =
          err.code === err.PERMISSION_DENIED
            ? tx(
                'Sin permiso de ubicación. No pasa nada: puedes activarlo en los ajustes del navegador o <b>buscar tu localidad</b> aquí abajo.',
                'No location permission. No problem: you can allow it in your browser settings or <b>search for your town</b> below.',
              )
            : tx('No he podido saber dónde estás. Busca tu localidad aquí abajo.', 'I could not find where you are. Search for your town below.');
        this.set({ k: 'pick', msg });
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60000 },
    );
  }

  private async onSearch(e: Event) {
    e.preventDefault();
    const input = this.root.querySelector<HTMLInputElement>('.zn-search input');
    const q = input?.value.trim() ?? '';
    if (q.length < 2) return;
    this.ctl?.abort();
    const ctl = (this.ctl = new AbortController());
    this.set({ k: 'pick', busy: true, msg: tx('Buscando...', 'Searching...') });
    this.restoreInput(q);
    try {
      const results = await searchPlaces(q, LANG, ctl.signal);
      if (ctl.signal.aborted || !this.alive) return;
      this.set({ k: 'pick', results, msg: results.length ? '' : tx('No encuentro ese sitio. Prueba con otro nombre.', 'I cannot find that place. Try another name.') });
    } catch (err) {
      if (ctl.signal.aborted || (err as Error).name === 'AbortError') return;
      this.set({ k: 'pick', msg: tx('Sin conexión. Comprueba tu red y vuelve a buscar.', 'No connection. Check your network and search again.') });
    }
    this.restoreInput(q);
  }

  private restoreInput(q: string) {
    const input = this.root.querySelector<HTMLInputElement>('.zn-search input');
    if (input) input.value = q;
  }

  private onClick(e: Event) {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'geo') this.locate();
    else if (act === 'change') this.set({ k: 'pick' });
    else if (act === 'cancel') this.load();
    else if (act === 'retry') this.load(true);
    else if (act === 'res') {
      const r = (this.state.k === 'pick' && this.state.results?.[Number(b.dataset.i)]) || null;
      if (r) this.usePlace({ lat: r.lat, lon: r.lon, name: r.detail ? `${r.name}, ${r.detail.split(', ')[0]}` : r.name });
    } else if (act === 'bar') {
      this.sel = Number(b.dataset.i);
      this.root.querySelectorAll('.zn-bar').forEach((x) => x.classList.toggle('sel', x === b));
      const det = this.root.querySelector('.zn-det');
      if (det && this.state.k === 'data') det.innerHTML = this.detail(this.view(this.state.w).hs[this.sel], this.state.w.utcOffset);
    }
  }

  /* ------------------------------------------------------------------ pintar */
  private placeName() {
    const p = this.place!;
    return p.name ? esc(p.name) : tx('Tu ubicación', 'Your location');
  }

  private render() {
    const s = this.state;
    const dev = `<div class="zn-dev"><span class="zn-pill">${tx('En desarrollo', 'In development')}</span><small>${tx('Versión inicial con el tiempo real de tu costa.', 'First version with the real weather on your coast.')}</small></div>`;
    const placeRow =
      this.place && s.k !== 'pick'
        ? `<div class="zn-place">${ICON.pin}<span class="ft-rt"><b>${this.placeName()}</b><small>${fmt(this.place.lat, 2)}, ${fmt(this.place.lon, 2)}</small></span><button class="ft-btn sm" data-act="change">${tx('Cambiar', 'Change')}</button></div>`
        : '';
    let main = '';
    if (s.k === 'pick') main = this.pickHtml(s);
    else if (s.k === 'loading') main = this.skeleton();
    else if (s.k === 'error') main = this.errorHtml(s.err);
    else main = this.dataHtml(s.w, s.stale);
    const foot = `<p class="zn-soon">${ICON.clock}<span>${tx('Próximamente: pescar en el juego con el tiempo de tu zona.', 'Coming soon: fish in the game with your local weather.')}</span></p>
      <p class="zn-credit">${tx('Datos meteorológicos', 'Weather data')}: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> (CC BY 4.0). ${tx('El índice de calamar es una guía orientativa.', 'The squid index is only a rough guide.')}</p>`;
    this.root.innerHTML = dev + placeRow + main + foot;
    this.root.setAttribute('aria-busy', String(s.k === 'loading'));
    this.updateSay();
    if (s.k === 'data') {
      const now = this.root.querySelector<HTMLElement>('.zn-bar.now');
      const bars = this.root.querySelector<HTMLElement>('.zn-bars');
      if (now && bars) bars.scrollLeft = Math.max(0, now.offsetLeft - 8);
    }
  }

  private updateSay() {
    if (!this.say) return;
    const s = this.state;
    if (s.k === 'data') {
      const { best, hs } = this.view(s.w);
      const top = [...best].sort((a, b) => b.score - a.score)[0];
      const h = (top && hs.find((x) => x.t === top.start)) || hs[0];
      if (h) {
        const a = captainAdvice(h, pressureDelta(s.w.hours, h.t));
        this.say.innerHTML = a.head;
        return;
      }
    }
    if (s.k === 'error') this.say.innerHTML = tx('Hoy no me llegan los partes del tiempo. Prueba otra vez en un rato.', 'The weather reports are not getting through today. Try again in a while.');
    else if (s.k === 'loading') this.say.innerHTML = tx('Un momento, que miro el parte...', 'One moment, let me check the forecast...');
    else
      this.say.innerHTML = tx(
        'Dime dónde pescas y te digo <b>cuándo salir a por calamar</b>: viento, mar, luna y las mejores horas de hoy, con el tiempo real de tu costa.',
        'Tell me where you fish and I will tell you <b>when to go for squid</b>: wind, sea, moon and today\'s best hours, with the real weather on your coast.',
      );
  }

  private pickHtml(s: Extract<State, { k: 'pick' }>) {
    const res = s.results?.length
      ? `<div class="zn-results">${s.results.map((r, i) => `<button class="zn-res" data-act="res" data-i="${i}">${ICON.pin}<span class="ft-rt"><b>${esc(r.name)}</b><small>${esc(r.detail)}</small></span></button>`).join('')}</div>`
      : '';
    return `<div class="ft-card zn-pick">
      <b>${tx('¿Dónde pescas?', 'Where do you fish?')}</b>
      <small class="zn-priv">${tx('Solo se guarda en este móvil la posición aproximada (unos 1 km) y el nombre del sitio.', 'Only the approximate position (about 1 km) and the place name are saved on this device.')}</small>
      <button class="ft-btn amber wide" data-act="geo" ${s.busy ? 'disabled' : ''}>${IC.locate}<span>${tx('Usar mi ubicación', 'Use my location')}</span></button>
      ${s.msg ? `<p class="zn-msg" role="status">${s.msg}</p>` : ''}
      <div class="zn-or"><span>${tx('o busca tu localidad', 'or search for your town')}</span></div>
      <form class="zn-search" role="search">
        <input type="search" name="q" maxlength="60" autocomplete="off" enterkeyhint="search" placeholder="${tx('Ej.: Dénia, Cádiz, Vigo...', 'E.g. Valencia, Brighton...')}" aria-label="${tx('Localidad o puerto', 'Town or harbour')}">
        <button class="ft-btn" type="submit" aria-label="${tx('Buscar', 'Search')}" ${s.busy ? 'disabled' : ''}>${IC.search}</button>
      </form>
      ${res}
      ${this.place ? `<button class="ft-btn sm zn-cancel" data-act="cancel">${tx('Seguir con', 'Keep')} ${this.placeName()}</button>` : ''}
    </div>`;
  }

  private skeleton() {
    return `<div class="zn-skel" aria-label="${tx('Cargando el parte...', 'Loading the forecast...')}">
      <div class="zn-sk zn-sk-top"></div>
      <div class="zn-sk-row">${'<div class="zn-sk zn-sk-cell"></div>'.repeat(4)}</div>
      <div class="zn-sk zn-sk-chart"></div>
    </div>`;
  }

  private errorHtml(err: ZoneError['kind']) {
    const msg =
      err === 'offline'
        ? tx('Sin conexión. Mi zona necesita internet para traer el parte.', 'No connection. My area needs the internet to fetch the forecast.')
        : tx('El servicio del tiempo no responde ahora mismo.', 'The weather service is not responding right now.');
    return `<div class="ft-card zn-err">${IC.off}<span class="ft-rt"><b>${msg}</b><small>${tx('Vuelve a intentarlo en un momento.', 'Try again in a moment.')}</small></span><button class="ft-btn amber" data-act="retry">${IC.retry}<span>${tx('Reintentar', 'Retry')}</span></button></div>`;
  }

  /** Horas desde la actual hasta +48 h, ya puntuadas, y las mejores franjas de las próximas 24 h. */
  private cacheView: { w: ZoneWeather; hs: ScoredHour[]; best: ReturnType<typeof bestWindows> } | null = null;
  private view(w: ZoneWeather) {
    if (this.cacheView?.w === w) return this.cacheView;
    const now = Date.now();
    const all = scoreHours(w);
    let i = all.findIndex((h) => h.t <= now && now < h.t + H);
    if (i < 0) i = Math.max(0, all.findIndex((h) => h.t > now));
    const hs = all.slice(i, i + 48);
    const best = bestWindows(all, now, 24);
    return (this.cacheView = { w, hs, best });
  }

  private detail(h: ScoredHour | undefined, off: number) {
    if (!h) return '';
    return `<b>${clock(h.t, off)}</b> · ${tx('índice', 'index')} <b>${h.score}</b> · ${fmt(h.windKn)} kn ${cardinal(h.windDir)}${h.waveM !== null ? ` · ${fmt(h.waveM, 1)} m` : ''} · ${fmt(h.cloud)} % ${tx('nubes', 'cloud')}`;
  }

  private dataHtml(w: ZoneWeather, stale: boolean) {
    const { hs, best } = this.view(w);
    const off = w.utcOffset;
    const n = hs[0];
    if (!n) return this.errorHtml('parse');
    const now = Date.now();
    const ph = moonPhase(new Date(now));
    const illum = moonIllum(now);
    const dp = pressureDelta(w.hours, n.t);
    const trend = dp === null ? '' : dp <= -1 ? tx('bajando', 'falling') : dp >= 1 ? tx('subiendo', 'rising') : tx('estable', 'steady');
    const nextRise = w.sunrises.find((x) => x > now);
    const nextSet = w.sunsets.find((x) => x > now);
    const top = [...best].sort((a, b) => b.score - a.score)[0];
    const topH = (top && hs.find((x) => x.t === top.start)) || n;
    const adv = captainAdvice(topH, pressureDelta(w.hours, topH.t));
    const ago = Math.round((now - w.fetchedAt) / 60000);

    const staleBar = stale
      ? `<div class="zn-stale">${IC.off}<span>${tx(`Sin conexión: datos de hace ${ago} min.`, `Offline: data from ${ago} min ago.`)}</span><button class="ft-btn sm" data-act="retry">${tx('Reintentar', 'Retry')}</button></div>`
      : '';

    const gauge = `<div class="ft-card zn-gauge ${scoreClass(n.score)}">
        <span class="zn-ring" style="--p:${n.score / 100}"><b>${n.score}</b></span>
        <span class="ft-rt"><small>${tx('Índice de calamar ahora', 'Squid index now')} · ${clock(n.t, off)}</small><b>${scoreLabel(n.score)}</b><small>${this.why(n)}</small></span>
      </div>`;

    const bestHtml = `<div class="ft-card zn-best"><b>${tx('Mejores horas hoy', "Today's best hours")}</b><small>${tx('Próximas 24 h', 'Next 24 h')}</small>
        <div class="zn-wins">${best.map((b) => `<div class="zn-win ${scoreClass(b.score)} ${b === top ? 'top' : ''}"><b>${clock(b.start, off)}–${clock(b.end, off)}</b><span>${b.score}</span><small>${dayKey(b.start, off) !== dayKey(now, off) ? tx('mañana', 'tomorrow') : tx('hoy', 'today')}</small></div>`).join('')}</div>
      </div>`;

    const sea = n.waveM !== null ? `<b>${fmt(n.waveM, 1)} m</b><small>${seaName(n.waveM)}${n.wavePeriod !== null ? ` · ${fmt(n.wavePeriod)} s` : ''}</small>` : `<b>—</b><small>${tx('Sin datos de mar', 'No sea data')}</small>`;
    const wx = `<div class="ft-wx zn-wx">
        <div class="ft-wxc"><span class="ft-wxic zn-warrow" style="--r:${(n.windDir + 180) % 360}deg">${IC.windArrow}</span><b>${fmt(n.windKn)} kn</b><small>${tx('Viento', 'Wind')} ${cardinal(n.windDir)} · ${tx('rachas', 'gusts')} ${fmt(n.gustKn)}</small></div>
        <div class="ft-wxc"><span class="ft-wxic">${ICON.wave}</span>${sea}</div>
        <div class="ft-wxc"><span class="ft-wxic zn-tic">${IC.temp}</span><b>${n.seaTempC !== null ? `${fmt(n.seaTempC)} °C` : `${fmt(n.tempC)} °C`}</b><small>${n.seaTempC !== null ? `${tx('Agua', 'Water')} · ${tx('aire', 'air')} ${fmt(n.tempC)}°` : tx('Aire', 'Air')}</small></div>
        <div class="ft-wxc"><span class="ft-wxic">${moonIcon(ph)}</span><b>${fmt(illum * 100)} %</b><small>${moonName(ph)}</small></div>
      </div>
      <div class="zn-mini">
        <span>${ICON.cloud}<b>${fmt(n.cloud)} %</b> ${tx('nubes', 'cloud')}</span>
        <span>${IC.gauge}<b>${fmt(n.pressure)} hPa</b> ${trend}</span>
        ${nextSet ? `<span>${IC.sun}${tx('Ocaso', 'Sunset')} <b>${clock(nextSet, off)}</b></span>` : ''}
        ${nextRise ? `<span>${IC.sun}${tx('Orto', 'Sunrise')} <b>${clock(nextRise, off)}</b></span>` : ''}
      </div>`;

    const bestSet = new Set<number>();
    for (const b of best) for (let t = b.start; t < b.end; t += H) bestSet.add(t);
    const bars = hs
      .map((h, i) => {
        const lh = localHour(h.t, off);
        const lab = lh === 0 ? `<em>${weekday(h.t, off)}</em>` : lh % 3 === 0 ? pad(lh) : '';
        return `<button class="zn-bar ${h.phase} ${i === 0 ? 'now' : ''} ${bestSet.has(h.t) ? 'best' : ''}" data-act="bar" data-i="${i}" aria-label="${clock(h.t, off)}: ${h.score}"><i class="${scoreClass(h.score)}" style="height:${Math.max(4, h.score)}%"></i><small>${lab}</small></button>`;
      })
      .join('');
    const chart = `<div class="ft-card zn-chart"><b>${tx('Índice por horas', 'Index by hour')}</b><small>${tx('Toca una barra para ver el detalle. Las franjas oscuras son de noche.', 'Tap a bar for details. Dark bands are night.')}</small>
        <div class="zn-bars">${bars}</div>
        <p class="zn-det">${this.detail(n, off)}</p>
      </div>`;

    const tips = `<div class="ft-card zn-adv"><b>${tx('Consejos del Capitán', "Captain's tips")}</b><small>${tx('Para tu mejor franja', 'For your best window')}: ${clock(topH.t, off)}</small>
        <ul>${adv.tips.map((x) => `<li>${x}</li>`).join('')}</ul>
      </div>`;

    const info = `<details class="zn-how"><summary>${tx('¿Cómo se calcula el índice?', 'How is the index worked out?')}</summary>
        <p>${tx(
          'Multiplica cinco factores: <b>luz</b> (mejor al anochecer y al amanecer, bien de noche, flojo de día), <b>viento</b> (ideal por debajo de 8-12 nudos), <b>mar</b> (en calma mejor), <b>luna</b> (de noche con luz artificial, luna nueva o creciente algo mejor) y <b>presión</b> estable.',
          'It multiplies five factors: <b>light</b> (best at dusk and dawn, good at night, poor by day), <b>wind</b> (ideal under 8-12 knots), <b>sea</b> (calmer is better), <b>moon</b> (at night under artificial light, a new or crescent moon is slightly better) and steady <b>pressure</b>.',
        )}</p></details>`;

    return staleBar + `<div class="zn-grid">${gauge}${bestHtml}</div>` + wx + chart + tips + info + (w.marine ? '' : `<p class="ft-note">${tx('No hay datos de oleaje para este punto (¿está tierra adentro?).', 'No wave data for this point (is it inland?).')}</p>`);
  }

  /** Por qué el índice está como está (el factor que más resta). */
  private why(h: ScoredHour) {
    const p = h.parts;
    const worst = (Object.entries(p) as [keyof typeof p, number][]).sort((a, b) => a[1] - b[1])[0];
    if (worst[1] >= 0.95) return tx('Todo a favor', 'Everything in your favour');
    const txt: Record<keyof typeof p, string> = {
      light: h.phase === 'day' ? tx('Es de día: mejor al anochecer', 'It is daytime: dusk is better') : tx('Noche cerrada', 'Deep night'),
      wind: tx('El viento resta', 'The wind is a drag'),
      sea: tx('El mar está movido', 'The sea is rough'),
      moon: tx('Mucha luna', 'Bright moon'),
      pressure: tx('La presión cambia', 'Pressure is changing'),
    };
    return txt[worst[0]];
  }
}

/** Monta la vista en `root`; `say` es el párrafo del bocadillo del capitán. */
export function mountZone(root: HTMLElement, say: HTMLElement | null) {
  return new ZoneView(root, say);
}

// El acceso lateral «Mi zona» ya no es «Pronto»: pasa a «Beta».
if (typeof document !== 'undefined') {
  const b = document.querySelector<HTMLElement>('[data-feat="zone"]');
  if (b) {
    b.classList.remove('soon');
    const em = b.querySelector('em');
    if (em) {
      em.textContent = 'Beta';
      em.dataset.en = 'Beta';
    }
  }
}
