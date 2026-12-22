import { describe, expect, it } from 'vitest';
import {
  CHAT_KEEP,
  CHAT_MAX,
  QUICK,
  RESUME_TTL,
  chatText,
  cleanChat,
  cleanPlayer,
  codeFor,
  joinable,
  makeChat,
  mergeChat,
  parseSaved,
  phraseText,
  playerLine,
  playersFrom,
  resumeRole,
  unread,
  type ChatMsg,
  type SavedOuting,
} from './social';
import { CLOCK_START, clockAt, goFromClock, masterOf, outingCodeOk, type Member } from './logic';
import { memoryHub } from './transport';
import { OutingRoom } from './room';
import { LobbyNet } from './players';

const tick = () => new Promise((r) => setTimeout(r, 5));
const M = (u: string, at: number, o: Partial<Member> = {}): Member => ({ u, n: u, at, r: 'own', sea: false, ...o });

describe('lista «Pescando ahora»', () => {
  it('limpia la presencia: uno por cuenta, sin mí, sin HTML ni códigos raros', () => {
    const st = {
      a: [{ u: 'a', n: '<b>ana</b>', w: 'barco', o: 'ABCDE', k: 2, t: 10 }],
      a2: [{ u: 'a', n: 'ana', w: 'barco', o: 'ABCDE', k: 3, t: 20 }],
      b: [{ u: 'b', n: 'bea', w: 'costa', z: 'Cala Roja', t: 5 }],
      c: [{ u: 'c', n: 'carlos', w: 'puerto', t: 1 }],
      me: [{ u: 'me', n: 'yo', w: 'barco', t: 1 }],
      bad: [{ u: 'x', n: 'x', w: 'avion' }, { n: 'sin id', w: 'barco' }, null],
      d: [{ u: 'd', n: 'dani', w: 'barco', o: 'abc<>', t: 3 }],
    } as Record<string, unknown[]>;
    const l = playersFrom(st, 'me');
    expect(l.map((p) => p.u)).toEqual(['a', 'd', 'b', 'c']);
    expect(l[0]).toMatchObject({ n: 'ana', k: 3, o: 'ABCDE' });
    expect(l.find((p) => p.u === 'd')?.o).toBeUndefined();
    expect(cleanPlayer({ u: 'z', n: 'z', w: 'costa', o: 'ABCDE' })?.o).toBeUndefined();
  });
  it('solo se puede uno unir a quien está en barco con su salida y con sitio', () => {
    expect(joinable({ u: 'a', n: 'a', w: 'barco', o: 'ABCDE', k: 2, t: 0 })).toBe(true);
    expect(joinable({ u: 'a', n: 'a', w: 'barco', o: 'ABCDE', k: 6, t: 0 })).toBe(false);
    expect(joinable({ u: 'a', n: 'a', w: 'barco', t: 0 })).toBe(false);
    expect(joinable({ u: 'a', n: 'a', w: 'costa', o: 'ABCDE', t: 0 })).toBe(false);
  });
  it('línea de estado: dónde, zona, cuántos y desde cuándo', () => {
    const now = 1_000_000;
    expect(playerLine({ u: 'a', n: 'a', w: 'barco', z: 'La bahía', k: 3, t: now - 5 * 60000 }, now)).toBe('En barco · La bahía · 3 en la salida · hace 5 min');
    expect(playerLine({ u: 'a', n: 'a', w: 'barco', sk: 'bea', t: now }, now)).toBe('En el barco de bea · ahora');
    expect(playerLine({ u: 'a', n: 'a', w: 'costa', z: 'Cala Roja', t: 0 }, now)).toBe('Desde costa · Cala Roja');
  });
  it('código de salida fijo por cuenta (vale para el enlace) y distinto entre cuentas', () => {
    const a = codeFor('5b1d6f1e-1234-4c3a-9f00-aaaaaaaaaaaa');
    expect(outingCodeOk(a)).toBe(true);
    expect(codeFor('5b1d6f1e-1234-4c3a-9f00-aaaaaaaaaaaa')).toBe(a);
    const set = new Set(Array.from({ length: 300 }, (_, i) => codeFor(`user-${i}`)));
    expect(set.size).toBeGreaterThan(295);
    for (const c of set) expect(outingCodeOk(c)).toBe(true);
  });
});

describe('frases rápidas y chat', () => {
  it('incluye «les manetes tete» tal cual en los dos idiomas', () => {
    const q = QUICK.find((x) => x[1] === 'les manetes tete');
    expect(q).toBeTruthy();
    expect(q![2]).toBe('les manetes tete');
    expect(phraseText(q![0])).toBe('les manetes tete');
  });
  it('frases con id único, español e inglés, y las típicas de pesca', () => {
    expect(new Set(QUICK.map((q) => q[0])).size).toBe(QUICK.length);
    for (const [, es, en] of QUICK) {
      expect(es.length).toBeGreaterThan(3);
      expect(en.length).toBeGreaterThan(3);
      expect(es.length).toBeLessThanOrEqual(CHAT_MAX);
    }
    const es = QUICK.map((q) => q[1]);
    for (const f of ['¡Sígueme, conozco un buen sitio!', 'Aquí pican, ven', '¡Llevo uno!', '¡Doblete!', 'Vamos a puerto', '¿Dónde estás?', 'A río revuelto, ganancia de pescadores']) expect(es).toContain(f);
  });
  it('mensaje: limpio, con tope de longitud y la frase rápida se lee en mi idioma', () => {
    const m = makeChat({ u: 'a', n: 'ana' }, `  hola   <b>${'x'.repeat(300)}`, undefined, 1000, () => 0.5)!;
    expect(m.x.length).toBe(CHAT_MAX);
    expect(m.x.startsWith('hola b')).toBe(true);
    expect(makeChat({ u: 'a', n: 'ana' }, '   ')).toBeNull();
    const q = makeChat({ u: 'a', n: 'ana' }, 'les manetes tete', 'manetes', 1000)!;
    expect(chatText(q)).toBe('les manetes tete');
    // por la red: lo que no vale se descarta
    expect(cleanChat({ ...q })).toMatchObject({ k: 'manetes', x: 'les manetes tete' });
    expect(cleanChat({ ...q, id: '<script>' })).toBeNull();
    expect(cleanChat({ ...q, t: 'p' })).toBeNull();
    expect(cleanChat({ ...q, x: '', k: 'nope' })).toBeNull();
    expect(cleanChat({ ...q, k: 'nope' })?.k).toBeUndefined();
  });
  it('junta sin repetir, en orden y con tope; cuenta los no leídos de los demás', () => {
    const mk = (id: string, at: number, u = 'b'): ChatMsg => ({ t: 'txt', id: `id-${id}`, u, n: u, x: id, at });
    const a = [mk('1', 1), mk('3', 3)];
    const b = [mk('2', 2), mk('3', 3)];
    expect(mergeChat(a, b).map((m) => m.x)).toEqual(['1', '2', '3']);
    const many = Array.from({ length: CHAT_KEEP + 10 }, (_, i) => mk(String(i), i));
    expect(mergeChat([], many)).toHaveLength(CHAT_KEEP);
    expect(unread([mk('1', 1), mk('2', 2), mk('3', 3, 'me')], 1, 'me')).toBe(1);
  });
});

describe('volver a la salida tras recargar', () => {
  const sv = (o: Partial<SavedOuting> = {}): SavedOuting => ({ c: 'ABCDE', s: 'pat', hn: 'pat', x: 10, z: 20, h: 1, t: 1000, cnt: 2, g: 900, b: 600, ...o });
  it('lee lo guardado solo si es reciente y válido', () => {
    expect(parseSaved(JSON.stringify(sv()), 2000)).toMatchObject({ c: 'ABCDE', s: 'pat', cnt: 2 });
    expect(parseSaved(JSON.stringify(sv()), 1000 + RESUME_TTL + 1)).toBeNull();
    expect(parseSaved(JSON.stringify(sv({ c: 'abc' })), 2000)).toBeNull();
    expect(parseSaved('{no es json', 2000)).toBeNull();
    expect(parseSaved(null)).toBeNull();
    expect(parseSaved(JSON.stringify({ ...sv(), x: 'mucho', hn: '<i>pat</i>' }), 2000)).toMatchObject({ x: 0, hn: 'ipat/i' });
  });
  it('si el patrón sigue, a bordo; si se fue pero queda gente, en mi barco; si no queda nadie, se acabó', () => {
    expect(resumeRole(sv(), [{ u: 'pat', r: 'own' }])).toEqual({ skipper: 'pat' });
    expect(resumeRole(sv(), [{ u: 'otro', r: 'own' }])).toEqual({ skipper: null });
    expect(resumeRole(sv({ s: null }), [{ u: 'otro', r: 'own' }])).toEqual({ skipper: null });
    expect(resumeRole(sv(), [])).toBeNull();
  });
});

describe('reloj y mar comunes', () => {
  it('la hora de salida se saca del reloj y al revés', () => {
    const now = 5_000_000;
    const go = goFromClock(CLOCK_START + 30, now);
    expect(clockAt(go, now)).toBeCloseTo(CLOCK_START + 30, 3);
  });
  it('manda el que lleva más rato en el mar; si se va, el siguiente', () => {
    const ms = [M('a', 1), M('b', 2, { sea: true, go: 50 }), M('c', 3, { sea: true, go: 10 })];
    expect(masterOf(ms)?.u).toBe('b');
    expect(masterOf(ms.filter((m) => m.u !== 'b'))?.u).toBe('c');
    expect(masterOf([M('a', 1), M('b', 2)])?.u).toBe('a');
  });
});

describe('sala: chat, semilla, solo y reconexión (transporte en memoria)', () => {
  it('solo no se manda la posición; con alguien más, sí', async () => {
    const hub = memoryHub();
    const a = new OutingRoom('ABCDE', { u: 'a', n: 'ana' }, hub.transport('a'), () => 1000);
    a.open();
    await tick();
    expect(a.together).toBe(false);
    a.sendPose({ x: 1, z: 1, heading: 0, speed: 3 }, 's');
    const b = new OutingRoom('ABCDE', { u: 'b', n: 'bea' }, hub.transport('b'), () => 1100);
    b.open();
    await tick();
    expect(a.together).toBe(true);
    a.sendPose({ x: 2, z: 2, heading: 0, speed: 3 }, 's');
    expect(b.tracks.get('a')?.samples.map((s) => s.x)).toEqual([2]);
    await a.close();
    await b.close();
  });
  it('el que llega se pone en la hora y la semilla del que manda', async () => {
    const hub = memoryHub();
    const a = new OutingRoom('ABCDE', { u: 'a', n: 'ana' }, hub.transport('a'), () => 1000);
    a.open();
    a.setSea(true, 777);
    a.setSeed(4242);
    await tick();
    const b = new OutingRoom('ABCDE', { u: 'b', n: 'bea' }, hub.transport('b'), () => 2000);
    b.open();
    await tick();
    expect(b.master?.u).toBe('a');
    expect(b.startAt).toBe(777);
    expect(b.master?.sd).toBe(4242);
    await a.close();
    await b.close();
  });
  it('chat de la salida: llega a los demás y el que entra después recibe los recientes', async () => {
    const hub = memoryHub();
    const a = new OutingRoom('ABCDE', { u: 'a', n: 'ana' }, hub.transport('a'), () => 1000);
    const b = new OutingRoom('ABCDE', { u: 'b', n: 'bea' }, hub.transport('b'), () => 1100);
    a.open();
    b.open();
    await tick();
    const got: string[] = [];
    b.on((e) => e.k === 'chat' && got.push(e.m.x));
    a.sendChat(makeChat(a.me, 'les manetes tete', 'manetes', 1500)!);
    a.sendChat(makeChat(a.me, '¡Llevo uno!', 'on', 1600)!);
    expect(got).toEqual(['les manetes tete', '¡Llevo uno!']);
    const c = new OutingRoom('ABCDE', { u: 'c', n: 'cris' }, hub.transport('c'), () => 3000);
    c.open();
    for (let i = 0; i < 10 && c.chat.length < 2; i++) await tick();
    expect(c.chat.map((m) => m.k)).toEqual(['manetes', 'on']);
    for (const r of [a, b, c]) await r.close();
  });
  it('si al patrón se le cae la conexión y vuelve, el tripulante sigue a bordo de él', async () => {
    const hub = memoryHub();
    const a = new OutingRoom('ABCDE', { u: 'a', n: 'ana' }, hub.transport('a'), () => 1000);
    const b = new OutingRoom('ABCDE', { u: 'b', n: 'bea' }, hub.transport('b'), () => 1100);
    a.open();
    b.open();
    await tick();
    b.setRole('aboard', 'a');
    await tick();
    expect(b.skipper).toBe('a');
    hub.drop('a');
    await tick();
    expect(b.skipper).toBeNull();
    // b no ha soltado amarras: sigue apuntado al barco de a (el enlace le espera SKIPPER_GRACE s)
    expect(b.me.s).toBe('a');
    hub.back('a');
    await tick();
    expect(b.skipper).toBe('a');
    await a.close();
    await b.close();
  });
});

describe('canal global (transporte en memoria)', () => {
  it('dos jugadores se ven en la lista y hablan por el chat de todos; el que entra recibe lo reciente', async () => {
    const hub = memoryHub();
    const a = new LobbyNet({ u: 'a', n: 'ana' }, hub.transport('a'));
    const b = new LobbyNet({ u: 'b', n: 'bea' }, hub.transport('b'));
    a.open();
    b.open();
    a.track({ w: 'barco', o: 'ABCDE', k: 1, t: 10 });
    b.track({ w: 'puerto', t: 20 });
    await new Promise((r) => setTimeout(r, 300));
    expect(b.players.map((p) => [p.n, p.w, p.o])).toEqual([['ana', 'barco', 'ABCDE']]);
    expect(a.players.map((p) => p.n)).toEqual(['bea']);
    const seen: string[] = [];
    a.on((e) => e.k === 'chat' && seen.push(e.m.x));
    b.sendChat(makeChat(b.who, '¿Dónde estás?', 'where', 5000)!);
    expect(seen).toEqual(['¿Dónde estás?']);
    const c = new LobbyNet({ u: 'c', n: 'cris' }, hub.transport('c'));
    c.open();
    c.track({ w: 'puerto', t: 30 });
    for (let i = 0; i < 80 && !c.chat.length; i++) await tick();
    expect(c.chat.map((m) => m.k)).toEqual(['where']);
    for (const l of [a, b, c]) await l.close();
  });
});
