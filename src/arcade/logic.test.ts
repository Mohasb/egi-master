import { describe, expect, it } from 'vitest';
import * as L from './logic';

describe('arcade: azar con semilla', () => {
  it('misma semilla, misma secuencia', () => {
    const a = L.rng(42);
    const b = L.rng(42);
    for (let i = 0; i < 20; i++) expect(a()).toBe(b());
    const c = L.rng(43);
    expect(L.rng(42)()).not.toBe(c());
  });
  it('valores en [0, 1)', () => {
    const r = L.rng(7);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('arcade: colisiones', () => {
  it('círculos', () => {
    expect(L.circleHit(0, 0, 5, 9, 0, 5)).toBe(true);
    expect(L.circleHit(0, 0, 5, 10, 0, 5)).toBe(false);
    expect(L.circleHit(0, 0, 1, 3, 4, 3.9)).toBe(false);
    expect(L.circleHit(0, 0, 1, 3, 4, 4.1)).toBe(true);
  });
  it('círculo contra rectángulo', () => {
    expect(L.circleRectHit(5, 5, 1, 0, 0, 10, 10)).toBe(true); // dentro
    expect(L.circleRectHit(-2, 5, 3, 0, 0, 10, 10)).toBe(true); // roza el lado
    expect(L.circleRectHit(-4, 5, 3, 0, 0, 10, 10)).toBe(false);
    expect(L.circleRectHit(12, 12, 2, 0, 0, 10, 10)).toBe(false); // esquina, lejos
    expect(L.circleRectHit(11, 11, 2, 0, 0, 10, 10)).toBe(true); // esquina, cerca
  });
});

describe('arcade: recompensa y récords', () => {
  it('doblones = puntos/10, máximo 60', () => {
    expect(L.coinsFor(0)).toBe(0);
    expect(L.coinsFor(-50)).toBe(0);
    expect(L.coinsFor(99)).toBe(9);
    expect(L.coinsFor(345)).toBe(34);
    expect(L.coinsFor(5000)).toBe(L.MAX_COINS);
  });
  it('récords: guarda el mejor y cuenta partidas sin mutar', () => {
    const r0 = L.parseRecords(null);
    const a = L.addResult(r0, 'ink', 120);
    expect(a.newBest).toBe(true);
    expect(r0.best.ink).toBeUndefined();
    const b = L.addResult(a.rec, 'ink', 80);
    expect(b.newBest).toBe(false);
    expect(b.rec.best.ink).toBe(120);
    expect(b.rec.plays.ink).toBe(2);
    expect(L.parseRecords(JSON.stringify(b.rec))).toEqual(b.rec);
    expect(L.parseRecords('{roto')).toEqual({ best: {}, plays: {} });
  });
});

describe('arcade: tintazo', () => {
  it('puntuación y dificultad creciente', () => {
    expect(L.inkScore(10, 4)).toBe(58);
    expect(L.inkInterval(40)).toBeLessThan(L.inkInterval(0));
    expect(L.inkInterval(1000)).toBeGreaterThanOrEqual(0.32);
    expect(L.inkSpeed(40)).toBeGreaterThan(L.inkSpeed(0));
  });
  it('las gotas caen dentro de la pantalla', () => {
    const r = L.rng(3);
    for (let i = 0; i < 300; i++) {
      const d = L.makeInk(r, i * 0.15);
      expect(d.u).toBeGreaterThan(0);
      expect(d.u).toBeLessThan(1);
      expect(d.r).toBeGreaterThan(0.04);
      expect(d.r).toBeLessThan(0.12);
    }
  });
});

describe('arcade: carrera de calamares', () => {
  it('el recorrido es reproducible con la semilla', () => {
    expect(L.makeRunCourse(11, 30)).toEqual(L.makeRunCourse(11, 30));
    expect(L.makeRunCourse(11, 30)).not.toEqual(L.makeRunCourse(12, 30));
  });
  it('cada fila deja siempre un hueco por el que pasar', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = L.rng(seed);
      for (let i = 0; i < 40; i++) {
        const row = L.makeRunRow(r, i, Math.min(1, i / 30));
        expect(L.largestGap(row)).toBeGreaterThanOrEqual(L.RUN_GAP - 1e-9);
        for (const o of row) {
          expect(o.u - o.half).toBeGreaterThanOrEqual(-1e-9);
          expect(o.u + o.half).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });
  it('hay rocas, algueros y gambas', () => {
    const c = L.makeRunCourse(5, 40);
    const kinds = new Set(c.map((o) => o.kind));
    expect(kinds).toEqual(new Set(['rock', 'weed', 'shrimp']));
  });
  it('hueco mayor de una fila', () => {
    const row: L.RunItem[] = [
      { kind: 'rock', u: 0.1, half: 0.1, d: 0, s: 0 },
      { kind: 'weed', u: 0.8, half: 0.2, d: 0, s: 0 },
      { kind: 'shrimp', u: 0.4, half: 0.03, d: 0, s: 0 },
    ];
    expect(L.largestGap(row)).toBeCloseTo(0.4);
  });
  it('puntuación', () => {
    expect(L.runScore(12.34, 3)).toBe(123 + 45);
    expect(L.runSpeed(30)).toBeGreaterThan(L.runSpeed(0));
  });
});

describe('arcade: clavada de reflejos', () => {
  it('rondas reproducibles, ventana que se estrecha y falsos avisos antes de la picada', () => {
    const a = L.makeReflexRounds(9);
    expect(a).toEqual(L.makeReflexRounds(9));
    expect(a).toHaveLength(L.REFLEX_ROUNDS);
    for (let i = 1; i < a.length; i++) expect(a[i].window).toBeLessThanOrEqual(a[i - 1].window);
    expect(a[0].fakes).toHaveLength(0);
    let fakes = 0;
    for (let s = 1; s < 30; s++)
      for (const r of L.makeReflexRounds(s)) {
        for (const f of r.fakes) {
          expect(f).toBeGreaterThan(0);
          expect(f).toBeLessThan(r.wait - 0.5);
        }
        fakes += r.fakes.length;
      }
    expect(fakes).toBeGreaterThan(20);
  });
  it('puntos según el tiempo de reacción', () => {
    expect(L.reflexPoints(0, 0.8)).toBe(100);
    expect(L.reflexPoints(0.8, 0.8)).toBe(15);
    expect(L.reflexPoints(0.81, 0.8)).toBe(0);
    expect(L.reflexPoints(-0.1, 0.8)).toBe(0);
    expect(L.reflexPoints(0.2, 0.8)).toBeGreaterThan(L.reflexPoints(0.4, 0.8));
    expect(L.reflexGrade(0.1, 1)).toBe('perfect');
    expect(L.reflexGrade(0.5, 1)).toBe('good');
    expect(L.reflexGrade(0.9, 1)).toBe('late');
    expect(L.reflexGrade(1.2, 1)).toBe('miss');
  });
});

describe('arcade: limpia el puerto', () => {
  it('basura dentro del agua y calamares que restan', () => {
    const r = L.rng(21);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const tr = L.makeTrash(r, i * 0.1);
      seen.add(tr.kind);
      expect(tr.u).toBeGreaterThanOrEqual(0.1);
      expect(tr.u).toBeLessThanOrEqual(0.9);
      expect(tr.life).toBeGreaterThanOrEqual(1.5);
    }
    expect(seen.size).toBe(5);
    expect(L.TRASH_POINTS.squid).toBeLessThan(0);
  });
  it('racha', () => {
    expect(L.comboMult(1)).toBe(1);
    expect(L.comboMult(3)).toBeCloseTo(1.2);
    expect(L.comboMult(50)).toBe(2);
  });
});
