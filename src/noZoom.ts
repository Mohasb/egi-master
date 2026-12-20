/**
 * Sin zoom en la web: el pellizco y el doble toque dejaban la página ampliada y descolocada (y luego
 * no había forma de volver). La etiqueta viewport ya lo pide (user-scalable=no, maximum-scale=1),
 * pero Safari en iPhone la ignora, así que además:
 *  - se cancelan los gestos de zoom de Safari (gesturestart/gesturechange/gestureend);
 *  - se cancela el arrastre con dos o más dedos (el pellizco); los controles del juego siguen
 *    recibiendo sus toques y punteros igual, solo se evita que el navegador amplíe;
 *  - en CSS, touch-action quita el zoom con doble toque y pellizco también dentro de las listas con
 *    desplazamiento (src/style.css);
 *  - los campos de texto miden al menos 16 px para que iOS no amplíe al escribir.
 * Ningún control del juego usa pellizcos (se ha comprobado), por eso se puede cortar en toda la página.
 */
export function blockZoom() {
  const stop = (e: Event) => {
    if (e.cancelable) e.preventDefault();
  };
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, stop, { passive: false });
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1) stop(e);
    },
    { passive: false },
  );
  // Si el navegador llegó a ampliar (ajuste de accesibilidad, teclado…), al recargar vuelve a 1: la
  // etiqueta viewport lo fija; aquí se reescribe por si algún navegador conserva la escala anterior.
  const vp = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (vp && window.visualViewport && window.visualViewport.scale > 1.01) {
    const c = vp.content;
    vp.content = `${c}, initial-scale=1.0001`;
    requestAnimationFrame(() => (vp.content = c));
  }
}
