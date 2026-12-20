import { describe, expect, it } from 'vitest';
import { MAIL, WELCOME_GIFT, claimMailGift, giftClaimed } from './mail';
import type { SaveData } from '../save';

describe('buzón', () => {
  it('el regalo de bienvenida se cobra una sola vez', () => {
    const s = { doblones: 100 } as SaveData;
    expect(giftClaimed(s)).toBe(false);
    expect(claimMailGift(s)).toBe(WELCOME_GIFT);
    expect(s.doblones).toBe(100 + WELCOME_GIFT);
    expect(giftClaimed(s)).toBe(true);
    expect(claimMailGift(s)).toBe(0);
    expect(s.doblones).toBe(100 + WELCOME_GIFT);
  });
  it('cartas con id único, textos en los dos idiomas y un solo regalo', () => {
    expect(new Set(MAIL.map((m) => m.id)).size).toBe(MAIL.length);
    for (const m of MAIL) for (const p of [m.t, m.p]) expect(p[0] && p[1]).toBeTruthy();
    expect(MAIL.filter((m) => m.gift).length).toBe(1);
  });
});
