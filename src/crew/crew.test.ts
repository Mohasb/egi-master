import { describe, expect, it } from 'vitest';
import {
  activityFrom,
  badgeText,
  cleanCrewName,
  cleanMessage,
  codeOk,
  errKind,
  fishingNow,
  flagOf,
  mergeMessages,
  normCode,
  normUsername,
  unreadCount,
  weekPoints,
  weekStart,
  esc,
  initial,
  type ChatMsg,
} from './logic';

const msg = (id: number, user: string | null = 'a'): ChatMsg => ({ id, crew_id: 'c', user_id: user, username: 'x', body: `m${id}`, created_at: new Date(id * 1000).toISOString() });

describe('tripulación: nombres y códigos', () => {
  it('limpia el nombre y rechaza los que no valen', () => {
    expect(cleanCrewName('  Los   Tintaneros ')).toBe('Los Tintaneros');
    expect(cleanCrewName('ab')).toBeNull();
    expect(cleanCrewName('x'.repeat(25))).toBeNull();
    expect(cleanCrewName('<script>')).toBeNull();
    expect(cleanCrewName('Ñandú Café')).toBe('Ñandú Café');
  });
  it('normaliza el código de invitación', () => {
    expect(normCode(' abc-12 3 ')).toBe('ABC123');
    expect(codeOk('ABC234')).toBe(true);
    expect(codeOk('ABC1O0')).toBe(false); // sin 0, O, 1 ni I
    expect(codeOk('ABC23')).toBe(false);
  });
  it('normaliza el nombre de usuario', () => {
    expect(normUsername(' @Pepe_Garcia ')).toBe('pepe_garcia');
  });
  it('bandera con índices fuera de rango vuelve a los de por defecto', () => {
    expect(flagOf({ color_a: 3, color_b: 4, emblem: 5 })).toEqual({ a: 3, b: 4, e: 5 });
    expect(flagOf({ color_a: 99, color_b: -1, emblem: 'x' })).toEqual({ a: 0, b: 2, e: 0 });
  });
});

describe('tripulación: puntos y semana', () => {
  it('10 por calamar y 1 por cada 100 g', () => {
    expect(weekPoints(0, 0)).toBe(0);
    expect(weekPoints(3, 1250)).toBe(42);
  });
  it('la semana empieza el lunes a medianoche de España', () => {
    // Miércoles 16/12/2026 12:00 UTC → lunes 14/12/2026 00:00 Madrid = 13/12 23:00 UTC.
    expect(new Date(weekStart(Date.UTC(2026, 11, 16, 12))).toISOString()).toBe('2026-12-13T23:00:00.000Z');
    // Domingo noche (hora de Madrid) sigue en la semana anterior.
    expect(new Date(weekStart(Date.UTC(2026, 11, 20, 22, 30))).toISOString()).toBe('2026-12-13T23:00:00.000Z');
    // Lunes 00:30 de Madrid (domingo 23:30 UTC) ya es semana nueva.
    expect(new Date(weekStart(Date.UTC(2026, 11, 20, 23, 30))).toISOString()).toBe('2026-12-20T23:00:00.000Z');
    // Verano (UTC+2).
    expect(new Date(weekStart(Date.UTC(2026, 6, 15, 12))).toISOString()).toBe('2026-07-12T22:00:00.000Z');
  });
});

describe('tripulación: errores del servidor', () => {
  it('reconoce los errores propios de las funciones', () => {
    expect(errKind({ message: 'name_taken', code: 'P0001' })).toBe('name_taken');
    expect(errKind({ message: 'crew_full' })).toBe('crew_full');
  });
  it('tabla o función que no existe = falta el SQL', () => {
    expect(errKind({ code: 'PGRST202', message: 'Could not find the function public.egi_crew_me without parameters in the schema cache' })).toBe('missing');
    expect(errKind({ code: '42P01', message: 'relation "public.egi_crew_messages" does not exist' })).toBe('missing');
    expect(errKind({ code: 'PGRST205', message: "Could not find the table 'public.egi_crew_messages' in the schema cache" })).toBe('missing');
  });
  it('sin red', () => {
    expect(errKind(new TypeError('Failed to fetch'))).toBe('offline');
    expect(errKind({ message: 'TypeError: Load failed' })).toBe('offline');
  });
  it('lo demás, desconocido', () => {
    expect(errKind({ message: 'boom' })).toBe('unknown');
    expect(errKind(null)).toBe('unknown');
  });
});

describe('tripulación: chat', () => {
  it('junta sin repetir, ordenado y con tope', () => {
    const a = [msg(1), msg(3)];
    const out = mergeMessages(a, [msg(2), msg(3), msg(4)]);
    expect(out.map((m) => m.id)).toEqual([1, 2, 3, 4]);
    const many = Array.from({ length: 130 }, (_, i) => msg(i + 1));
    const cut = mergeMessages([], many);
    expect(cut.length).toBe(100);
    expect(cut[0].id).toBe(31);
  });
  it('cuenta los no leídos de los demás', () => {
    const l = [msg(1, 'a'), msg(2, 'me'), msg(3, 'b'), msg(4, 'a')];
    expect(unreadCount(l, 1, 'me')).toBe(2);
    expect(unreadCount(l, 4, 'me')).toBe(0);
    expect(badgeText(0)).toBe('');
    expect(badgeText(7)).toBe('7');
    expect(badgeText(150)).toBe('99+');
  });
  it('limpia el mensaje', () => {
    expect(cleanMessage('   ')).toBeNull();
    expect(cleanMessage(' hola\n\n\n\nqué tal ')).toBe('hola\n\nqué tal');
    expect(cleanMessage('x'.repeat(600))!.length).toBe(500);
  });
  it('escapa el HTML (sin filtros, pero sin inyectar)', () => {
    expect(esc('<b>"hola"</b>')).toBe('&#60;b&#62;&#34;hola&#34;&#60;/b&#62;');
    expect(initial('_ñu')).toBe('Ñ');
  });
});

describe('tripulación: pescando ahora', () => {
  it('actividad según las pantallas visibles', () => {
    const none = { boat: false, home: false, start: false, loading: false, setup: false };
    expect(activityFrom(none)).toBe('costa');
    expect(activityFrom({ ...none, boat: true })).toBe('barco');
    expect(activityFrom({ ...none, home: true })).toBeNull();
    expect(activityFrom({ ...none, loading: true })).toBeNull();
  });
  it('solo conocidos, sin mí, sin repetir y con el más reciente', () => {
    const state = {
      k1: [{ u: 'f1', n: 'ana', w: 'costa', p: 'Muelle', t: 10 }],
      k2: [
        { u: 'f2', n: 'bea', w: 'barco', t: 5 },
        { u: 'f2', n: 'bea', w: 'costa', t: 20 },
      ],
      k3: [{ u: 'me', n: 'yo', w: 'costa', t: 1 }],
      k4: [{ u: 'x', n: 'desconocido', w: 'costa', t: 1 }],
      k5: [{ u: 'f3', n: 'raro', w: 'puerto', t: 1 }],
    };
    const out = fishingNow(state, new Set(['f1', 'f2', 'f3', 'me']), 'me');
    expect(out.map((f) => [f.u, f.w])).toEqual([
      ['f1', 'costa'],
      ['f2', 'costa'],
    ]);
  });
});
