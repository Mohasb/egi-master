import { describe, expect, it } from 'vitest';
import {
  OUTING_MAX,
  Track,
  addCatch,
  boatsAtSea,
  cleanMsg,
  clockAt,
  crewOf,
  emptyTally,
  fits,
  hostOf,
  makeCode,
  membersFrom,
  normOutingCode,
  outingCodeOk,
  outingSeed,
  outingStart,
  pickLivery,
  pushApart,
  rankOf,
  ranking,
  shouldSend,
  skipperOf,
  type Member,
} from './logic';
import { memoryHub } from './transport';
import { OutingRoom } from './room';

const M = (u: string, at: number, o: Partial<Member> = {}): Member => ({ u, n: u, at, r: 'own', sea: false, ...o });

describe('códigos y semilla', () => {
  it('genera códigos válidos y normaliza lo que se escribe', () => {
    for (let i = 0; i < 200; i++) expect(outingCodeOk(makeCode())).toBe(true);
    expect(normOutingCode(' ab-cd e ')).toBe('ABCDE');
    expect(outingCodeOk('ABCDE')).toBe(true);
    expect(outingCodeOk('ABCD0')).toBe(false); // sin ceros (se confunden con la O)
    expect(outingCodeOk('abcde')).toBe(false);
  });
  it('misma salida, misma semilla; distinta salida, otra', () => {
    expect(outingSeed('ABCDE')).toBe(outingSeed('ABCDE'));
    expect(outingSeed('ABCDE')).not.toBe(outingSeed('ABCDF'));
    expect(outingSeed('ZZZZZ')).toBeGreaterThan(0);
  });
  it('hora común: 19:00 al zarpar, 1 min cada 4 s, tope 23:30', () => {
    expect(clockAt(1000, 1000)).toBe(19 * 60);
    expect(clockAt(0, 40_000)).toBe(19 * 60 + 10);
    expect(clockAt(0, 1e9)).toBe(23.5 * 60);
    expect(clockAt(5000, 0)).toBe(19 * 60);
  });
});

describe('miembros y roles', () => {
  it('anfitrión = el que llegó primero; si se va, el siguiente', () => {
    const ms = [M('b', 20), M('a', 10), M('c', 30)];
    expect(hostOf(ms)).toBe('a');
    expect(hostOf(ms.filter((m) => m.u !== 'a'))).toBe('b');
    expect(hostOf([])).toBeNull();
  });
  it('cupo de 6: el séptimo no cabe', () => {
    const ms = Array.from({ length: 7 }, (_, i) => M(`p${i}`, i));
    expect(fits(ms, 'p5')).toBe(true);
    expect(fits(ms, 'p6')).toBe(false);
    expect(OUTING_MAX).toBe(6);
  });
  it('patrón efectivo: a bordo de alguien que lleva su barco; sin cadenas ni bucles', () => {
    const ms = [M('pat', 1), M('t1', 2, { r: 'aboard', s: 'pat' }), M('t2', 3, { r: 'aboard', s: 't1' }), M('x', 4, { r: 'aboard', s: 'nadie' })];
    expect(skipperOf(ms, 'pat')).toBeNull();
    expect(skipperOf(ms, 't1')).toBe('pat');
    expect(skipperOf(ms, 't2')).toBe('pat'); // se sube al barco del patrón de su patrón
    expect(skipperOf(ms, 'x')).toBeNull(); // su patrón se ha ido: lleva el suyo
    expect(crewOf(ms, 'pat').map((m) => m.u).sort()).toEqual(['t1', 't2']);
    const loop = [M('a', 1, { r: 'aboard', s: 'b' }), M('b', 2, { r: 'aboard', s: 'a' })];
    expect(skipperOf(loop, 'a')).toBeNull();
  });
  it('en el mar solo se ven los barcos propios que han zarpado (no el mío ni los tripulantes)', () => {
    const ms = [M('me', 1, { sea: true }), M('a', 2, { sea: true }), M('b', 3), M('t', 4, { sea: true, r: 'aboard', s: 'a' })];
    expect(boatsAtSea(ms, 'me').map((m) => m.u)).toEqual(['a']);
  });
  it('hora de salida común: la del primero que zarpó', () => {
    expect(outingStart([M('a', 1), M('b', 2)])).toBeNull();
    expect(outingStart([M('a', 1, { go: 500 }), M('b', 2, { go: 300 })])).toBe(300);
  });
  it('limpia la presencia: uno por cuenta, nombres sin HTML, sin campos raros', () => {
    const ms = membersFrom({ k1: [{ u: 'a', n: '<b>pepe</b>', at: 5, r: 'hack', sea: 1, email: 'x@y.z' }, { u: 'a', n: 'pepe2', at: 9 }], k2: [{ n: 'sin id' }] });
    expect(ms).toHaveLength(1);
    expect(ms[0].n).toBe('pepe2');
    expect(ms[0].r).toBe('own');
    expect(JSON.stringify(ms)).not.toContain('@');
    const one = membersFrom({ k: [{ u: 'z', n: '<img onerror=x>', at: 1, r: 'own' }] });
    expect(one[0].n).not.toMatch(/[<>]/);
  });
  it('barco de la tienda: solo ids válidos (casco, decoraciones, luz)', () => {
    const [m] = membersFrom({ k: [{ u: 'a', n: 'a', at: 1, hull: 'leyenda', dc: ['paint-sol', '<script>', 7, 'pet-loro'], li: 'verde' }] });
    expect(m.hull).toBe('leyenda');
    expect(m.dc).toEqual(['paint-sol', 'pet-loro']);
    expect(m.li).toBe('verde');
    const [bad] = membersFrom({ k: [{ u: 'b', n: 'b', at: 1, hull: 'X"><img', li: 5 }] });
    expect(bad.hull).toBeUndefined();
    expect(bad.li).toBeUndefined();
  });
  it('librea libre para cada uno', () => {
    expect(pickLivery([M('a', 1, { lv: 0 }), M('b', 2, { lv: 1 })], 'c', 6)).toBe(2);
    expect(pickLivery([M('a', 1, { lv: 0 })], 'a', 6)).toBe(0);
  });
});

describe('marcador', () => {
  it('ordena por piezas, luego kilos, luego la más gorda', () => {
    const a = addCatch(addCatch(emptyTally('a', 'ana'), 300), 400);
    const b = addCatch(emptyTally('b', 'bea'), 1200, 2);
    const c = addCatch(emptyTally('c', 'cris'), 900);
    const r = ranking([c, a, b]);
    expect(r.map((t) => t.u)).toEqual(['b', 'a', 'c']);
    expect(rankOf([a, b, c], 'c')).toBe(3);
    expect(b.count).toBe(2);
    expect(b.best).toBe(1200);
  });
  it('no admite trampas (pesos absurdos, triples de 50)', () => {
    const t = addCatch(emptyTally('a', 'a'), 1e9, 50);
    expect(t.count).toBe(3);
    expect(t.best).toBe(25000);
    addCatch(t, NaN);
    expect(t.best).toBe(25000);
  });
});

describe('mensajes', () => {
  it('valida posiciones, capturas y eventos', () => {
    expect(cleanMsg({ t: 'p', u: 'a', q: 1, ts: 1, x: 1, z: 2, h: 0.3, v: 4, m: 'a' })).toMatchObject({ m: 'a', x: 1 });
    // secuencia y hora reales (ms desde 1970)
    expect(cleanMsg({ t: 'p', u: 'a', q: Date.now() + 5, ts: Date.now(), x: 1, z: 2, h: 0, v: 0, m: 's' })).not.toBeNull();
    expect(cleanMsg({ t: 'p', u: 'a', q: 1, ts: 1, x: 'x', z: 2, h: 0, v: 0 })).toBeNull();
    expect(cleanMsg({ t: 'p', u: 'a', q: 1, ts: 1, x: Infinity, z: 2, h: 0, v: 0 })).toBeNull();
    expect(cleanMsg({ t: 'c', u: 'a', n: '<x>', sp: 'loligo', w: 800, k: 9 })).toMatchObject({ k: 3, n: 'x' });
    expect(cleanMsg({ t: 'c', u: 'a', w: -5 })).toBeNull();
    expect(cleanMsg({ t: 'e', u: 'a', e: 'rm -rf' })).toBeNull();
    expect(cleanMsg({ t: 'e', u: 'a', e: 'bump', to: 'b' })).toMatchObject({ e: 'bump', to: 'b' });
    expect(cleanMsg(null)).toBeNull();
    expect(cleanMsg({ t: 'p' })).toBeNull();
  });
  it('frecuencia: ~4,5 Hz navegando, 1 Hz parado, y en seguida si cambia el modo', () => {
    const last = { x: 0, z: 0, h: 0, v: 5, m: 's' as const, at: 0 };
    expect(shouldSend(null, last, 0)).toBe(true);
    expect(shouldSend(last, { ...last }, 100)).toBe(false);
    expect(shouldSend(last, { ...last }, 230)).toBe(true);
    const still = { ...last, v: 0 };
    expect(shouldSend(still, still, 500)).toBe(false);
    expect(shouldSend(still, still, 1000)).toBe(true);
    expect(shouldSend(still, { ...still, m: 'a' }, 50)).toBe(true);
    expect(shouldSend(last, { ...last, h: 1 }, 150)).toBe(true); // giro brusco
  });
});

describe('interpolación', () => {
  const S = (q: number, ts: number, x: number, h = 0, v = 0) => ({ q, ts, x, z: 0, h, v, m: 's' as const });
  it('interpola entre dos muestras reales con un retardo fijo', () => {
    const tr = new Track(200);
    tr.push(S(1, 1000, 0), 1050);
    tr.push(S(2, 1200, 10), 1250);
    // ahora = 1350 → pinta t = 1350 - 50 - 200 = 1100 (mitad)
    expect(tr.sample(1350)!.x).toBeCloseTo(5, 5);
  });
  it('aguanta el jitter: el desfase se toma del paquete más rápido', () => {
    const tr = new Track(200);
    tr.push(S(1, 1000, 0), 1050);
    tr.push(S(2, 1200, 10), 1400); // llega con 150 ms de retraso extra
    tr.push(S(3, 1400, 20), 1450);
    const v = tr.sample(1550)!; // t = 1550 - 50 - 200 = 1300 → x = 15
    expect(v.x).toBeCloseTo(15, 5);
  });
  it('extrapola con rumbo y velocidad un rato y luego se para', () => {
    const tr = new Track(0, 1);
    tr.push(S(1, 0, 0, Math.PI / 2, 4), 0);
    tr.push(S(2, 100, 0.4, Math.PI / 2, 4), 100);
    const a = tr.sample(600)!; // 0,5 s pasado
    expect(a.x).toBeCloseTo(2.4, 3);
    const b = tr.sample(5000)!;
    expect(b.x).toBeCloseTo(4.4, 3);
    expect(b.v).toBe(0);
    expect(b.age).toBeCloseTo(4.9, 3);
  });
  it('descarta repetidos y desordenados; un salto grande no se interpola', () => {
    const tr = new Track(0);
    expect(tr.push(S(5, 0, 0), 0)).toBe(true);
    expect(tr.push(S(4, 10, 3), 10)).toBe(false);
    expect(tr.push(S(5, 10, 3), 10)).toBe(false);
    tr.push(S(6, 100, 500), 100);
    expect(tr.samples).toHaveLength(1);
  });
  it('a toda máquina (22 m/s, barco leyenda): interpola sin saltos y para chocar usa la pose actual', () => {
    const tr = new Track(280);
    for (let i = 0; i < 10; i++) tr.push({ q: i + 1, ts: i * 220, x: i * 220 * 0.022, z: 0, h: Math.PI / 2, v: 22, m: 's' }, i * 220 + 40);
    let prev = tr.sample(1500)!.x;
    let max = 0;
    for (let t = 1516; t < 2000; t += 16) {
      const x = tr.sample(t)!.x;
      max = Math.max(max, Math.abs(x - prev));
      prev = x;
    }
    expect(max).toBeLessThan(22 * 0.016 * 1.5);
    // sin retardo, la pose de choque va ~6 m por delante de la que se pinta
    expect(tr.sample(1980, 0)!.x - tr.sample(1980)!.x).toBeGreaterThan(5);
  });
  it('gira por el camino corto', () => {
    const tr = new Track(0);
    tr.push(S(1, 0, 0, 3.0), 0);
    tr.push(S(2, 100, 0, -3.0), 100);
    const h = tr.sample(50)!.h;
    expect(Math.abs(Math.atan2(Math.sin(h), Math.cos(h)))).toBeGreaterThan(3.0);
  });
});

describe('choques entre amigos', () => {
  it('separa los cascos y mide si es una embestida', () => {
    const me = { x: 0, z: 0, heading: 0, speed: 5 };
    const r = pushApart(me, { x: 0, z: 4, h: 0, v: 0 });
    expect(r.push).toBeGreaterThan(0);
    expect(me.z).toBeLessThan(0);
    expect(r.closing).toBeGreaterThan(1.6);
    expect(r.mine).toBeGreaterThan(1.2);
    const far = { x: 0, z: 0, heading: 0, speed: 5 };
    expect(pushApart(far, { x: 0, z: 30, h: 0, v: 0 }).push).toBe(0);
  });
});

describe('sala (transporte en memoria)', () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));
  it('dos jugadores: se ven, capturas al marcador, patrón y tripulante, y el patrón que se va', async () => {
    const hub = memoryHub();
    let now = 1000;
    const clock = () => now;
    const a = new OutingRoom('ABCDE', { u: 'a', n: 'ana' }, hub.transport('a'), clock);
    now = 1100;
    const b = new OutingRoom('ABCDE', { u: 'b', n: 'bea' }, hub.transport('b'), clock);
    a.open();
    b.open();
    await tick();
    expect(a.members.map((m) => m.u)).toEqual(['a', 'b']);
    expect(b.isHost).toBe(false);
    expect(a.isHost).toBe(true);
    // Las libreas se negocian en varias vueltas de presencia: se espera a que acaben.
    for (let i = 0; i < 40 && a.me.lv === b.me.lv; i++) await tick();
    expect(a.me.lv).not.toBe(b.me.lv);
    // b se sube al barco de a
    b.setRole('aboard', 'a');
    await tick();
    expect(b.skipper).toBe('a');
    expect(a.member('b')?.r).toBe('aboard');
    // a zarpa y manda posición
    a.setSea(true);
    await tick();
    expect(b.startAt).toBe(now);
    a.sendPose({ x: 10, z: 20, heading: 0, speed: 3 }, 's');
    expect(b.tracks.get('a')?.samples[0].x).toBe(10);
    // captura de b: a la ve en el marcador
    const seen: string[] = [];
    a.on((e) => e.k === 'catch' && seen.push(e.m.n));
    b.sendCatch('loligo', 850, 1);
    expect(seen).toEqual(['bea']);
    expect(a.board()[0].u).toBe('b');
    // el patrón se va: b vuelve a llevar su barco
    const left: string[] = [];
    b.on((e) => e.k === 'left' && left.push(e.m.u));
    await a.close();
    await tick();
    expect(left).toEqual(['a']);
    expect(b.skipper).toBeNull();
    expect(b.board().find((t) => t.u === 'a')?.gone).toBe(true);
    await b.close();
  });
  it('séptimo jugador: sala llena', async () => {
    const hub = memoryHub();
    let t = 0;
    const rooms = Array.from({ length: 7 }, (_, i) => new OutingRoom('ZZZZZ', { u: `p${i}`, n: `p${i}` }, hub.transport(`p${i}`), () => ++t));
    let full = '';
    rooms[6].on((e) => {
      if (e.k === 'full') full = rooms[6].me.u;
    });
    rooms.forEach((r) => r.open());
    await tick();
    expect(full).toBe('p6');
  });
});
