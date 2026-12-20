import { describe, expect, it } from 'vitest';
import { LampPull, lampDark, LAMP_COOL_S, LAMP_ON_S, LAMP_PARK_M, LAMP_SPOOK_M } from './lampPull';
import { dragJig, nudgeSpeed, NUDGE_V } from './nudge';

const mk = () => [
  { x: 40, z: 0, r: 25, strength: 1 },
  { x: -60, z: 30, r: 25, strength: 0.8 },
  { x: 0, z: 90, r: 25, strength: 1.2 },
  { x: 400, z: 0, r: 25, strength: 1.5 },
];
const dist = (s: { x: number; z: number }) => Math.hypot(s.x, s.z);

describe('foco: los bancos se arriman a la luz', () => {
  it('de noche, el banco más cercano llega debajo del barco en unos segundos', () => {
    const sc = mk();
    const L = new LampPull(sc);
    expect(L.light(sc, 0, 0, { level: 0, power: 0.5, dark: 1 })).toBe(1);
    const ev: string[] = [];
    for (let t = 0; t < 25; t += 0.1) ev.push(...L.step(0.1, sc, 0, 0).map((e) => e.type));
    expect(dist(sc[0])).toBeLessThan(10);
    expect(dist(sc[0])).toBeGreaterThanOrEqual(LAMP_PARK_M - 0.01);
    expect(ev).toContain('arrived');
    // Los demás no se han movido (la linterna solo atrae a uno) y el lejano nunca.
    expect(sc[1].x).toBe(-60);
    expect(sc[3].x).toBe(400);
  });

  it('a los pocos segundos ya se nota (no es instantáneo)', () => {
    const sc = mk();
    const L = new LampPull(sc);
    L.light(sc, 0, 0, { level: 2, power: 1, dark: 1 });
    L.step(0.1, sc, 0, 0);
    expect(dist(sc[0])).toBeGreaterThan(35);
    for (let t = 0; t < 5; t += 0.1) L.step(0.1, sc, 0, 0);
    expect(dist(sc[0])).toBeLessThan(25);
  });

  it('el foco grande atrae a más bancos que la linterna', () => {
    const a = mk();
    const b = mk();
    expect(new LampPull(a).light(a, 0, 0, { level: 0, power: 0.5, dark: 1 })).toBe(1);
    expect(new LampPull(b).light(b, 0, 0, { level: 2, power: 0.5, dark: 1 })).toBe(3);
  });

  it('de día la luz casi no se ve: menos alcance y mucho más lento', () => {
    const day = mk();
    const night = mk();
    const Ld = new LampPull(day);
    const Ln = new LampPull(night);
    expect(Ld.light(day, 0, 0, { level: 2, power: 1, dark: lampDark(0) })).toBe(1);
    Ln.light(night, 0, 0, { level: 2, power: 1, dark: lampDark(1) });
    for (let t = 0; t < 10; t += 0.1) {
      Ld.step(0.1, day, 0, 0);
      Ln.step(0.1, night, 0, 0);
    }
    expect(dist(day[0])).toBeGreaterThan(dist(night[0]) + 10);
  });

  it('si mueves mucho el barco, se espantan y vuelven a su sitio', () => {
    const sc = mk();
    const L = new LampPull(sc);
    L.light(sc, 0, 0, { level: 0, power: 1, dark: 1 });
    for (let t = 0; t < 10; t += 0.1) L.step(0.1, sc, 0, 0);
    const near = dist(sc[0]);
    let spooked = false;
    for (let t = 0; t < 30 && !spooked; t += 0.1) spooked = L.step(0.1, sc, 0, 0, LAMP_SPOOK_M / 20).some((e) => e.type === 'spooked');
    expect(spooked).toBe(true);
    expect(L.ready).toBe(false);
    for (let t = 0; t < 60; t += 0.1) L.step(0.1, sc, 0, 0);
    expect(dist(sc[0])).toBeGreaterThan(near + 10);
  });

  it('se apaga sola y hay que esperar a que se enfríe', () => {
    const sc = mk();
    const L = new LampPull(sc);
    L.light(sc, 0, 0, { level: 1, power: 0.5, dark: 1 });
    expect(L.light(sc, 0, 0, { level: 1, power: 0.5, dark: 1 })).toBe(-1);
    const ev: string[] = [];
    for (let t = 0; t < LAMP_ON_S + LAMP_COOL_S + 1; t += 0.1) ev.push(...L.step(0.1, sc, 0, 0).map((e) => e.type));
    expect(ev).toContain('off');
    expect(ev).toContain('ready');
    expect(L.ready).toBe(true);
  });
});

describe('moverse pescando (ralentí)', () => {
  it('acelera hasta el ralentí, marcha atrás más lenta y para', () => {
    let v = 0;
    for (let i = 0; i < 40; i++) v = nudgeSpeed(v, 1, 0.1);
    expect(v).toBeCloseTo(NUDGE_V);
    for (let i = 0; i < 40; i++) v = nudgeSpeed(v, -1, 0.1);
    expect(v).toBeLessThan(0);
    expect(Math.abs(v)).toBeLessThan(NUDGE_V);
    for (let i = 0; i < 40; i++) v = nudgeSpeed(v, 0, 0.1);
    expect(v).toBe(0);
  });

  it('el montaje en el fondo se despega un poco; la caña lanzada se acerca al costado', () => {
    const rig = dragJig({ x: 0.9, y: 12 }, { tipX: 0.6, depth: 12, rod: false }, 2);
    expect(rig.y).toBeLessThan(12);
    expect(rig.y).toBeGreaterThanOrEqual(10.8);
    expect(rig.x).toBe(0.9);
    const rod = dragJig({ x: 20, y: 8 }, { tipX: 0.6, depth: 12, rod: true }, 3);
    expect(rod.x).toBeLessThan(20);
    expect(rod.y).toBe(8);
    expect(dragJig({ x: 2.2, y: 3 }, { tipX: 0.6, depth: 12, rod: true }, 50).x).toBeGreaterThanOrEqual(2.1);
  });
});

describe('color del foco (tienda)', () => {
  it('más alcance arrima bancos más lejanos y más «pull» los arrima antes', () => {
    const far = () => [{ x: 0, z: 100, r: 12, strength: 1 }];
    const base = new LampPull(far());
    expect(base.light(far(), 0, 0, { level: 0, power: 0.5, dark: 1 })).toBe(0);
    const green = new LampPull(far());
    expect(green.light(far(), 0, 0, { level: 0, power: 0.5, dark: 1, range: 1.6 })).toBe(1);
    const near = () => [{ x: 0, z: 50, r: 12, strength: 1 }];
    const a = new LampPull(near());
    const b = new LampPull(near());
    const sa = near();
    const sb = near();
    a.light(sa, 0, 0, { level: 1, power: 0.5, dark: 1 });
    b.light(sb, 0, 0, { level: 1, power: 0.5, dark: 1, pull: 1.5 });
    for (let t = 0; t < 5; t += 0.1) {
      a.step(0.1, sa, 0, 0);
      b.step(0.1, sb, 0, 0);
    }
    expect(Math.hypot(sb[0].x, sb[0].z)).toBeLessThan(Math.hypot(sa[0].x, sa[0].z));
  });

  it('la deriva mueve el sitio al que vuelve el banco', () => {
    const sc = [{ x: 0, z: 0, r: 12, strength: 1 }];
    const L = new LampPull(sc);
    L.setHome(0, 20, 0);
    for (let t = 0; t < 120; t += 0.5) L.step(0.5, sc, 500, 500);
    expect(sc[0].x).toBeGreaterThan(18);
  });
});
