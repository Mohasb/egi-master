import { describe, expect, it } from 'vitest';
import { catchShareText, fmtWeight, inviteText, inviteUrl, methodName, parseInvite, shareFileName, stripInvite, waLink, withArticle, GAME_URL, fmtWhen, placePhrase } from './text';
import { catchShareSpec, catchStats, catchTheme } from './catch';
import type { SharedCatch } from './catch';
import { achievementShareSpec, tripShareSpec, tripText } from './more';

const T = new Date(2026, 11, 20, 21, 40);
const sq = (weightG: number, extra: Partial<SharedCatch> = {}): SharedCatch => ({ species: 'loligo', weightG, mantleCm: 18.5, x: 22, depth: 4.2, time: T, ...extra });

describe('textos de compartir', () => {
  it('formatea el peso en g o kg', () => {
    expect(fmtWeight(850, 'es-ES')).toBe('850 g');
    expect(fmtWeight(1240, 'es-ES')).toBe('1,24 kg');
    expect(fmtWeight(1240, 'en-GB')).toBe('1.24 kg');
    expect(fmtWeight(12500, 'es-ES')).toBe('12,5 kg');
  });
  it('pone artículo con el género de la especie', () => {
    expect(withArticle('loligo', 'Calamar')).toBe('un calamar');
    expect(withArticle('sepia', 'Sepia')).toBe('una sepia');
    expect(withArticle('sepiola', 'Sepiola (canana)')).toBe('una sepiola');
  });
  it('arma el mensaje con sitio y URL, sin emojis', () => {
    const t = catchShareText({ species: 'loligo', common: 'Calamar', weightG: 1240, place: 'Punta de las Rocas' });
    expect(t).toBe(`¡He sacado un calamar de 1,24 kg en la Punta de las Rocas! ¿Me superas? ${GAME_URL}`);
    expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('doblete, kraken y récord tienen su mensaje', () => {
    expect(catchShareText({ species: 'loligo', common: 'Calamar', weightG: 500, extra: [400], method: 'fondo' })).toMatch(/^¡Doblete en barco! 2 de golpe, 900 g en total/);
    expect(catchShareText({ species: 'loligo', common: 'Calamar', weightG: 30000, boss: true })).toMatch(/Kraken/);
    expect(catchShareText({ species: 'loligo', common: 'Calamar', weightG: 700, record: true })).toMatch(/^¡Récord personal!/);
  });
  it('dice el sitio con su artículo', () => {
    expect(placePhrase('Muelle · puesto 4')).toBe(' en el puerto');
    expect(placePhrase('Punta del faro verde')).toBe(' en el puerto');
    expect(placePhrase('Cala de la Posidonia')).toBe(' en la Cala de la Posidonia');
  });
  it('nombra los métodos', () => {
    expect(methodName(undefined)).toBe('Desde costa');
    expect(methodName('fondo')).toMatch(/fondo/);
    expect(methodName('curry')).toMatch(/curri/);
  });
  it('invitaciones: enlace, lectura y limpieza de la query', () => {
    expect(inviteUrl('torneo', 'abc-12')).toBe(`${GAME_URL}?torneo=abc-12`);
    expect(parseInvite('?tripulacion=XK9P2')).toEqual({ kind: 'tripulacion', code: 'XK9P2' });
    expect(parseInvite('?torneo=a%20b')).toBeNull();
    expect(parseInvite('?debug')).toBeNull();
    expect(stripInvite('?debug&torneo=x1')).toBe('?debug=');
    expect(stripInvite('?torneo=x1')).toBe('');
    expect(inviteText('tripulacion', 'XK9P2')).toContain(`${GAME_URL}?tripulacion=XK9P2`);
  });
  it('enlace de WhatsApp y nombre de archivo', () => {
    expect(waLink('hola y adiós')).toBe('https://wa.me/?text=hola%20y%20adi%C3%B3s');
    expect(shareFileName(['egi-master', 'Pulpo almizclado', '850g'])).toBe('egi-master-pulpo-almizclado-850g.jpg');
  });
  it('fecha corta con hora', () => {
    expect(fmtWhen(T, 'es-ES')).toMatch(/20 dic.* · 21:40/);
    expect(fmtWhen('no', 'es-ES')).toBe('');
  });
});

describe('tarjeta de captura', () => {
  it('elige el tema', () => {
    expect(catchTheme({ boss: true }, 'legend', false)).toBe('kraken');
    expect(catchTheme({ extra: [300] }, 'meal', false)).toBe('gold');
    expect(catchTheme({}, 'snack', true)).toBe('gold');
    expect(catchTheme({}, 'snack', false)).toBe('sea');
  });
  it('datos: talla, sitio, método, jibionera y fecha (máx. 6)', () => {
    const s = catchStats(sq(900, { spot: 'Cala de la Posidonia', jig: 'Yamashita EGI-OH K 3.0', method: 'costa' }), {});
    expect(s.map((x) => x.label)).toEqual(['Talla (manto)', 'Sitio', 'Método', 'Jibionera', 'Fecha', 'Profundidad']);
    expect(s[0].value).toBe('18,5 cm');
  });
  it('doblete pone total y los otros primero', () => {
    const s = catchStats(sq(600, { extra: [400, 300], method: 'fondo' }), {});
    expect(s[0]).toEqual({ label: 'Total', value: '1,30 kg (3)' });
    expect(s[1].value).toBe('400 g + 300 g');
    expect(s.length).toBeLessThanOrEqual(6);
  });
  it('solo el nombre de usuario, con @', () => {
    const spec = catchShareSpec(sq(1240, { spot: 'Punta de las Rocas' }), { username: 'pepe_egi' });
    expect(spec.kicker).toBe('Captura de @pepe_egi');
    expect(spec.big).toBe('1,24 kg');
    expect(spec.text).toContain('Punta de las Rocas');
    expect(spec.filename).toBe('egi-master-calamar-1240g.jpg');
    expect(spec.art).toMatch(/^<svg/);
  });
  it('el Kraken tiene tarjeta especial', () => {
    const spec = catchShareSpec(sq(25000, { boss: true }), {});
    expect(spec.theme).toBe('kraken');
    expect(spec.ribbon).toBe('Kraken');
    expect(spec.stamp).toBe('Leyenda');
    expect(catchShareText({ species: 'loligo', common: 'Calamar', weightG: 25000, boss: true, place: 'Muelle · puesto 2' })).toMatch(/^¡He sacado el Kraken del puerto! /);
    expect(spec.title).toMatch(/Kraken/);
  });
  it('triplete con banda', () => {
    expect(catchShareSpec(sq(500, { extra: [400, 300] })).ribbon).toBe('Triplete');
  });
});

describe('logros y salidas', () => {
  it('logro con medalla y texto', () => {
    const s = achievementShareSpec({ title: 'Calamar de kilo', desc: 'Un calamar de 1 kg o más', tier: 'silver', art: '<svg viewBox="0 0 48 58"></svg>', got: 3, total: 15 });
    expect(s.text).toContain('«Calamar de kilo»');
    expect(s.text).toContain(GAME_URL);
    expect(s.stats?.[0]).toEqual({ label: 'Logros', value: '3/15' });
  });
  it('salida en barco', () => {
    expect(tripText({ count: 3, bestG: 1200, rank: 1 })).toMatch(/^Vuelta a puerto en barco: 3 piezas, la mayor de 1,20 kg y primero de la flota/);
    expect(tripText({ count: 0 })).toMatch(/Mañana me desquito/);
    const s = tripShareSpec({ count: 2, bestG: 600, rank: 2, of: 4, coins: 120 });
    expect(s.theme).toBe('sea');
    expect(s.stats?.map((x) => x.label)).toEqual(['Piezas', 'Mayor pieza', 'Puesto', 'Doblones']);
  });
});

describe('invitaciones (tarjeta)', () => {
  it('torneo y tripulación con enlace directo', async () => {
    const { inviteSpec, readInvite } = await import('./index');
    const t = inviteSpec({ kind: 'torneo', code: 'w51', title: 'Torneo semanal' });
    expect(t.url).toBe(`${GAME_URL}?torneo=w51`);
    expect(t.text).toContain(`${GAME_URL}?torneo=w51`);
    const c = inviteSpec({ kind: 'tripulacion', code: 'TNT4K7', title: 'Los Tintaneros' });
    expect(c.big).toBe('TNT4K7');
    expect(c.text).toContain('?tripulacion=TNT4K7');
    expect(readInvite()).toBeNull();
  });
});
