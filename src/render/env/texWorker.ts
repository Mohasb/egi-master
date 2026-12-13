import { genSurface } from './texgen';

/** Worker: calcula una textura procedural y devuelve los píxeles (sin copiar los búferes). */
self.onmessage = (e: MessageEvent) => {
  const { id, kind, size, opts, bump } = e.data;
  const r = genSurface(kind, size, opts, bump);
  (self as unknown as Worker).postMessage({ id, ...r }, [r.alb.buffer, r.nrm.buffer, r.orm.buffer]);
};
