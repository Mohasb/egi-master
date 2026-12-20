import { describe, expect, it } from 'vitest';
import { freshBoat, MAX_SPEED_BY_LEVEL, COOLER_CAP, SONAR_THRESH } from './progress';
import { getLoadout, ensureShop, readShop, buy, equip, priceOf, DEFAULT_DECOR } from './loadout';
import { HULLS, LIGHTS, DECOR, SONAR_THRESH_BY_LEVEL } from './catalog';

describe('loadout del barco (contrato)', () => {
  it('sin barco ni compras: lo de siempre', () => {
    const l = getLoadout({});
    expect(l.hull).toBe('llaut');
    expect(l.stats).toEqual({ speed: 12, turn: 1, stability: 1, hold: 6, sonar: 0 });
    expect(l.light.id).toBe('blanca');
    expect(l.light.range).toBe(1);
    expect(l.light.pull).toBe(1);
    expect(l.decor).toEqual(DEFAULT_DECOR);
    expect(getLoadout(null).hull).toBe('llaut');
  });

  it('partida vieja con mejoras del astillero: mismas cifras que antes con el llaüt', () => {
    for (const lv of [0, 1, 2]) {
      const b = freshBoat();
      b.up = { motor: lv, sonda: lv, luz: lv, nevera: lv };
      const l = getLoadout({ boat: b });
      expect(l.stats.speed).toBe(MAX_SPEED_BY_LEVEL[lv]);
      expect(l.stats.hold).toBe(COOLER_CAP[lv]);
      expect(SONAR_THRESH_BY_LEVEL[l.stats.sonar]).toBe(SONAR_THRESH[lv]);
    }
  });

  it('cada casco es mejor que el anterior y más caro', () => {
    for (let i = 1; i < HULLS.length; i++) {
      const a = HULLS[i - 1];
      const b = HULLS[i];
      expect(b.price).toBeGreaterThan(a.price);
      for (const k of ['speed', 'turn', 'stability', 'hold', 'sonar'] as const) expect(b.stats[k]).toBeGreaterThanOrEqual(a.stats[k]);
    }
  });

  it('cada luz es mejor que la anterior y la verde es la mejor', () => {
    for (let i = 1; i < LIGHTS.length; i++) {
      expect(LIGHTS[i].price).toBeGreaterThan(LIGHTS[i - 1].price);
      expect(LIGHTS[i].range).toBeGreaterThan(LIGHTS[i - 1].range);
      expect(LIGHTS[i].pull).toBeGreaterThan(LIGHTS[i - 1].pull);
    }
    expect(LIGHTS[LIGHTS.length - 1].id).toBe('verde');
  });

  it('comprar descuenta, guarda y equipa; sin doblones no hace nada', () => {
    const b = freshBoat();
    const shop = ensureShop(b);
    const w = { doblones: 1000 };
    expect(buy(w, shop, 'hull', 'mallorqui')).toBe('poor');
    expect(w.doblones).toBe(1000);
    expect(buy(w, shop, 'light', 'amarilla')).toBe('ok');
    expect(w.doblones).toBe(1000 - priceOf('light', 'amarilla')!);
    expect(buy(w, shop, 'light', 'amarilla')).toBe('owned');
    expect(getLoadout({ boat: b }).light.id).toBe('amarilla');
    expect(buy(w, shop, 'light', 'nada')).toBe('unknown');
    w.doblones = 99999;
    expect(buy(w, shop, 'hull', 'leyenda')).toBe('ok');
    const l = getLoadout({ boat: b });
    expect(l.hull).toBe('leyenda');
    expect(l.stats.speed).toBe(16);
    expect(l.stats.sonar).toBe(2);
  });

  it('las mejoras del astillero se suman a cualquier casco', () => {
    const b = freshBoat();
    b.up = { motor: 2, sonda: 2, luz: 2, nevera: 2 };
    const shop = ensureShop(b);
    buy({ doblones: 1e6 }, shop, 'hull', 'leyenda');
    const l = getLoadout({ boat: b });
    expect(l.stats.speed).toBe(22);
    expect(l.stats.hold).toBe(26);
    expect(l.stats.sonar).toBe(3);
  });

  it('decoraciones: una por hueco, los extras se encienden y apagan', () => {
    const b = freshBoat();
    const shop = ensureShop(b);
    const w = { doblones: 1e6 };
    buy(w, shop, 'decor', 'paint-negro');
    buy(w, shop, 'decor', 'flag-pirata');
    buy(w, shop, 'decor', 'pet-gato');
    buy(w, shop, 'decor', 'pet-loro');
    buy(w, shop, 'decor', 'extra-luces');
    buy(w, shop, 'decor', 'extra-flotadores');
    let d = getLoadout({ boat: b }).decor;
    expect(d).toContain('paint-negro');
    expect(d).not.toContain('paint-clasico');
    expect(d).toContain('flag-pirata');
    expect(d).toContain('pet-loro');
    expect(d).not.toContain('pet-gato');
    expect(d).toContain('extra-luces');
    expect(d).toContain('extra-flotadores');
    equip(shop, 'decor', 'extra-luces');
    expect(getLoadout({ boat: b }).decor).not.toContain('extra-luces');
    // La pintura no se puede quitar, la mascota sí.
    expect(equip(shop, 'decor', 'paint-negro')).toBe(false);
    expect(equip(shop, 'decor', 'pet-loro')).toBe(true);
    d = getLoadout({ boat: b }).decor;
    expect(d.some((x) => x.startsWith('pet-'))).toBe(false);
    // No se puede poner lo que no se ha comprado.
    expect(equip(shop, 'decor', 'paint-chicle')).toBe(false);
  });

  it('guardados raros o manipulados no rompen nada', () => {
    const r = readShop({ shop: { hull: 'yate', hulls: ['yate', 3 as unknown as string], light: 'verde', lights: [], decor: ['paint-negro', 'xx'], decorOwned: [] } });
    expect(r.hull).toBe('llaut');
    expect(r.light).toBe('blanca');
    expect(r.decor).toEqual(DEFAULT_DECOR);
    // Sobrevive a JSON (nube).
    const b = freshBoat();
    buy({ doblones: 1e6 }, ensureShop(b), 'hull', 'lancha');
    const back = JSON.parse(JSON.stringify(b));
    expect(getLoadout({ boat: back }).hull).toBe('lancha');
  });

  it('todos los objetos tienen nombre, descripción y precio', () => {
    for (const d of [...HULLS, ...LIGHTS, ...DECOR]) {
      expect(d.name().length).toBeGreaterThan(2);
      expect(d.desc().length).toBeGreaterThan(5);
      expect(d.price).toBeGreaterThanOrEqual(0);
    }
  });
});
