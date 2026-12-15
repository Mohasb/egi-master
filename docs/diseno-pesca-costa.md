# Egi Master: rediseño de la pesca desde costa (egging)

> Documento de diseño para implementar. Cubre el combate del calamar, la eliminación de «soltar hilo», los modos de juego, qué pasa después de la captura (lonja, soltar o cocina), los añadidos de *juice* y el plan por paquetes.
> Encaja con el código de diciembre de 2026: `src/sim/fishing.ts`, `src/input/touch.ts`, `src/game.ts`, `src/ui/menu.ts`, `src/ui/tutorial.ts`, `src/data/economy.ts`, `src/save.ts`, `index.html`, `src/style.css` y `src/styles/play.css`.
> Regla de interfaz: sin emojis. Las marcas van con alias.

---

## 0. Resumen ejecutivo (para quien solo lea esto)

1. **La barra de arriba con la rayita blanca desaparece.** La tensión se lee en un **anillo alrededor del carrete**, justo donde está el pulgar, y además en la curvatura de la caña, el color del hilo y el borde de la pantalla. Arriba queda una cabecera pequeña con la silueta del calamar, los metros, la energía y el agarre.
2. **Pelea con un solo gesto: mantener o soltar el carrete.** Mantener recoge. Soltar deja que el freno dé hilo solo. El calamar **avisa** antes de cada movimiento (silueta, color, sonido, vibración): «se encoge» antes de una arrancada y «se gira» antes de venir hacia ti. La habilidad consiste en leer el aviso y soltar o mantener a tiempo, no en apuntar una velocidad.
3. **El calamar tiene energía.** Se cansa mientras la tensión está en la zona dorada y con cada «suelta perfecta». Cuando está agotado llega el remate: «¡Ahora, recoge!».
4. **No se suelta hilo a mano en ningún sitio.** El freno lo hace solo en la pelea. La starlite queda colocada sola antes de lanzar. Un enganche se trabaja con tirones, soltando el carrete (el hilo se destensa solo) o rompiendo.
5. **Arcade (por defecto, «Grumete»)**: avisos largos, textos de ayuda, freno automático y perdón generoso. **Lobo de Mar (modo preciso)**: avisos cortos y solo sensoriales, velocidad de recogida con el pulgar, freno ajustable, clavada manual y rotura de línea. **Paga ×1,5 doblones y ×1,5 de reputación**.
6. **Calidad de la captura (1 a 3 estrellas) y combo de sueltas perfectas.** Multiplican la recompensa. «Captura limpia» es el equivalente al *perfect catch* de Stardew.
7. **Tres destinos para la captura:** Soltar (reputación), Lonja (doblones) o **Cocina del Capitán**. La cocina desbloquea recetas de un recetario coleccionable, da un **efecto temporal** («barriga llena») y atiende el **Plato del día** que pide Tintanegra, que paga el doble.

---

## 1. Lo aprendido de los juegos de referencia

| Juego | Qué hace bien | Qué copiamos |
|---|---|---|
| **Fishing Clash** (Ten Square) | Un solo botón de recoger y una barra de tensión que hay que mantener centrada. El pez pierde vida mientras la tensión está en el centro, y cada segundo ahí suma **combo**, que da más puntos. ([FAQ oficial](https://tensquaregames.helpshift.com/hc/en/3-fishing-clash/faq/42-casting-the-line-and-catching-fish), [guía LevelWinner](https://www.levelwinner.com/fishing-clash-guide-tips-tricks-strategies-to-complete-your-collection-and-dominate-each-fishery/)) | Energía del calamar que baja en la zona buena, el combo y un solo pulgar. |
| **Fishing Strike** (Netmarble) | La clave es **levantar el dedo** de vez en cuando para que baje la tensión, sin pasarse para que el pez no se suelte. ([Heavy](https://heavy.com/games/2018/04/fishing-strike-tips-tricks-cheats-guide/amp/{{url}})) | Mantener o soltar como entrada principal. |
| **Stardew Valley** | Mantener un pez dentro de una zona mientras se llena el progreso. La **captura perfecta** (no salir nunca) sube la calidad del pescado. La zona crece con el nivel y con el equipo. ([Wiki: Fishing](https://stardewvalleywiki.com/Fishing), [wiki: calidad](https://stardewvalleywiki.com/fish)) | Captura limpia, calidad por estrellas y anchura de zona según el modo y la jibionera. |
| **Fisch** (Roblox) | El progreso se llena dentro de la zona y se vacía fuera. Hay *perfect catch* con premio extra. ([VGC](https://videogameschronicle.com/guide/fisch-fishing-tips), [AllThings.How](https://allthings.how/fisch-roblox-how-to-fish-with-cast-shake-and-reel/)) | Premio explícito por hacerlo perfecto. |
| **Dredge** | Minijuegos de **timing** muy legibles (indicador que gira y zonas verde y amarilla), pero castigan mucho un solo error y eso frustra. ([Wiki](https://dredge.wiki.gg/wiki/Minigame), [Steam](https://steamcommunity.com/app/1562430/discussions/0/5440953210428359132)) | Timing con ventana visible y **sin perder todo por un fallo**. |
| **Call of the Wild: The Angler / Fishing Planet / Ultimate Fishing Simulator** | Simulación de tensión basada en el tirón del pez, la línea y el **freno**. Si sube a rojo, se deja correr al pez. ([Epic](https://store.epicgames.com/news/discover-open-world-fishing-in-call-of-the-wild-the-angler-out-now), [foro Dovetail](https://forums.dovetailgames.com/threads/advice-on-general-rod-technique-needed.781/), [Steam UFS](https://steamcommunity.com/app/468920/discussions/0/3052860798164302503)) | El freno como ajuste previo en el modo preciso. Soltar en la arrancada es «dejarle correr». |
| **Rapala Pro Bass / Pro Fishing Challenge** | El pez se va a un lado y se tira hacia el contrario. Arcade puro y muy físico. ([Push Square](https://www.pushsquare.com/reviews/2010/11/rapala_pro_bass_fishing_ps3), [GameSpot](https://www.gamespot.com/reviews/pro-fishing-challenge-review/1900-6106692/)) | Queda como idea futura (cabeceo lateral). Fuera de este paquete. |
| **Monster Hunter Wilds** (pesca de piezas grandes) | Aviso negativo: sin interfaz de tensión ni respuesta clara, los jugadores lo sienten injusto. ([Wiki](https://monsterhunterwiki.org/wiki/Fishing_%28MHWilds%29), [Steam](https://steamcommunity.com/app/2246340/discussions/0/596270305199033253)) | **Cada pérdida tiene que tener causa visible**, avisada antes. |
| **Animal Crossing** | Mordisqueos antes de la picada y sonido distinto para la picada de verdad. Los peces raros piden más reflejos. La basura también tiene gracia. ([Nookipedia](https://nookipedia.com/wiki/Fishing), [Nintendo](https://play.nintendo.com/news-tips/tips-tricks/fishing-new-horizons-tips-and-tricks/)) | Sonido distinto para el aviso y la picada. La basura ya existe y se mantiene. |
| **Taxonomía de minijuegos de pesca** (Game Developer) | Tres fases (atraer, picada, pelea) que buscan tres emociones distintas: calma, sorpresa y emoción. Una buena pelea no compensa un atraer frustrante. ([Game Developer](https://gamedeveloper.com/disciplines/taxonomy-of-fishing-mini-games)) | No tocamos el atraer (jerks y caída), que ya es bueno. Toda la mejora va a la picada y la pelea. |
| **Dave the Diver** | Lo que pescas se convierte en platos. El menú depende de la captura y el dinero sirve para mejor equipo. Las dos mitades se refuerzan. ([Inven Global](https://www.invenglobal.com/articles/22989/the-food-of-dave-the-diver), [RPGFan](https://www.rpgfan.com/review/dave-the-diver/)) | Cocina del Capitán: recetario y Plato del día. |
| **Cast n Chill** | Bucle mínimo de pescar, vender y mejorar, con mucha atmósfera. Se critica la falta de metas al acabar el cuaderno. ([Vice](https://www.vice.com/en/article/cast-n-chill-is-an-idle-and-active-fishing-game-that-has-become-my-new-go-to-when-i-want-to-relax-review/), [WellPlayed](https://www.well-played.com.au/cast-n-chill-review)) | El recetario y los récords sirven de metas a largo plazo. |
| **Ridiculous Fishing** | Control de un dedo o de inclinación, sesiones cortas y bucle encadenado en el que hacerlo bien en una fase mejora la siguiente. ([Wikipedia](https://en.wikipedia.org/wiki/Ridiculous_Fishing), [Game Developer](https://www.gamedeveloper.com/business/road-to-the-igf-vlambeer-s-em-ridiculous-fishing-em-)) | Clavada perfecta, que da una pelea más corta. Combo encadenado. |
| **Egging real** (Daiwa, Shimano) | Lanzar, caída libre, tirones (*shakuri*), caída curva y la picada al notar el hilo «correr». ([Shimano](https://fish.shimano.com/ja-JP/content/beginners/fishingstyle/lurefishing/egging/index.html), [Daiwa](https://www.daiwa.com/jp/beginner/place/eging)) | Ya está en el simulador. El aviso de arrancada (el manto se encoge y sale el chorro) es fiel al animal. |
| **Apps de egging** (EGINGCAST, EGINQUEST) | Muy básicas, de un dedo. Ninguna tiene una pelea propia del calamar. ([EGINGCAST](https://apps.apple.com/be/app/egingcast/id6476617665), [EGINQUEST](https://m-s-y.com/app/review/eginquest-squid-fishing/)) | **Hueco de mercado**: una pelea «de calamar» (carne que se raja, chorro y tinta) que se reconoce como tal. |

**Lecciones que guían el diseño:**
- **Menos manejo, más lectura.** Los éxitos de móvil reducen la pelea a un pulgar con mantener o soltar y un indicador claro. La profundidad está en **cuándo**, no en **cuánto**.
- **Avisar siempre antes de castigar.** El aviso es la habilidad del juego.
- **Que el perfecto se vea y pague:** combo, captura perfecta y calidad.
- **Perdonar el primer error.** Un fallo no debe tirar toda la pelea (el error de Dredge).
- **Peleas cortas en el móvil**, de 8 a 15 s, y las de jefe largas con fases.
- **Lo que pescas tiene que servir para algo más que dinero:** colección, cocina y récords.
- **iOS Safari no implementa `navigator.vibrate`**: la vibración es un extra. El aviso debe funcionar sin ella, con sonido y movimiento.

---

## 2. Nuevo combate del calamar

### 2.1 Idea en una frase
**«Recoge cuando se deja; suéltalo cuando va a salir disparado».** El calamar alterna fases y **siempre avisa** antes de cambiar. El jugador mantiene el pulgar en el carrete para recoger y lo levanta para que el freno trabaje solo. La tensión se ve en un anillo alrededor del pulgar.

### 2.2 Entradas (un pulgar)

| Gesto | Arcade (Grumete) | Lobo de Mar (preciso) |
|---|---|---|
| **Mantener el carrete** (`#reel`) | Recoge a velocidad fija de pelea. | Recoge a la velocidad elegida. |
| **Deslizar arriba o abajo mientras se mantiene** | Se ignora en la pelea. | Velocidad de recogida `s ∈ [0,3; 1]`. Nunca negativa. |
| **Soltar el carrete** | Deja de recoger. Si el calamar tira, **el freno da hilo solo** (chicharra). | Igual. |
| **Tocar cualquier sitio en la picada** | Opcional: si tocas a tiempo, es **clavada perfecta**. Si no, se clava solo. | Obligatorio para clavar (como ahora). La calidad depende del momento. |
| **Botón Tirón** | **Oculto en la pelea** (antes rajaba al calamar). | Oculto en la pelea. |
| **Freno** (`#brakeV`) | Oculto, automático. | Visible, **solo se ajusta fuera de la pelea**. En la pelea queda bloqueado y solo se ve. |

No hay más gestos. Toda la pelea se juega con «dedo puesto» o «dedo levantado».

### 2.3 Estados del calamar y sus avisos

Nuevo campo `f.state` en `Fight` (sustituye la lógica `uTarget/uT` de `updateFight`).

| Estado | Qué hace | Aviso previo (telegraph) | Respuesta correcta |
|---|---|---|---|
| `calma` («se deja traer») | Tira poco. Se gana hilo fácil. | Ninguno. Silueta relajada y anillo verde. | **Mantener.** |
| `avisoJet` | El manto **se encoge** y las aletas se pliegan. | Silueta que se aplasta y parpadea en rojo, borde del anillo rojo latiendo, sonido «chup» grave y `vibrate(25)`. Solo en Arcade, rótulo grande «¡SUELTA!». | Levantar el dedo **antes** de que acabe el aviso. |
| `arrancada` (chorro) | Sale disparado. Saca hilo. | Es lo avisado. | **No recoger.** El freno canta y da hilo solo. |
| `avisoViene` | Se gira hacia el muelle. | Silueta que rota 180° y anillo que se vuelve azul. Sonido de burbuja agudo. Solo en Arcade, rótulo «¡RECOGE!». | Poner el dedo. |
| `viene` | Nada hacia ti y el hilo se afloja. | Es lo avisado. | **Mantener** (en Lobo de Mar, a velocidad alta). |
| `agotado` | Ya no lucha. | Silueta que se pone pálida y lacia. Rótulo «¡Agotado! ¡Ahora!» en los dos modos. | Mantener hasta la superficie. |
| `tinta` (solo jefe) | Ver 2.8. | | |

Duración del aviso (`warn`): **Arcade 0,65 s** (la **primera arrancada 1,0 s**, a modo de lección). **Lobo de Mar 0,40 s**. Las recetas y jibioneras pueden alargarlo, ver 5.4.

### 2.4 Modelo numérico

Se trabaja con la **tensión normalizada** `τ = f.T / f.tearLimit` (hoy es `tensionN`). Así el ajuste no depende del peso, y `f.T` en kg sigue existiendo para la rotura de línea y para el `bend` de la caña.

```ts
// src/sim/fishing.ts: nuevos parámetros de pelea
export const FIGHT_TUNE = {
  arcade: {
    warn: 0.65, firstWarn: 1.0,
    good: [0.20, 0.95], sweet: [0.40, 0.80],   // zona verde y zona dorada (en τ)
    holdTime: 6.0,         // s de recoger "limpio" que bastan para traerlo (calamar de 0,3 kg)
    redGrace: 0.30, redDrain: 0.35,           // agarre perdido por segundo en rojo
    slackGrace: 0.80, slackDrain: 0.22,
    riseRate: 3,           // lo rápido que sube τ hacia el rojo (perdona reacciones lentas)
    jetOut: 1.4,           // m/s de hilo que saca una arrancada (energía 1)
    perfectWin: 0.30,      // s de ventana para la "suelta perfecta"
    tearAt: 0.6,           // s acumulados en τ>1 → brazo arrancado (no se pierde el calamar)
    lineBreak: false,
  },
  experto: {
    warn: 0.40, firstWarn: 0.55,
    good: [0.25, 0.90], sweet: [0.50, 0.75],
    holdTime: 10.0,
    redGrace: 0.15, redDrain: 0.60,
    slackGrace: 0.35, slackDrain: 0.40,
    riseRate: 8,
    jetOut: 1.8,
    perfectWin: 0.18,
    tearAt: 0.4,
    lineBreak: true,       // τ>1,25 durante 0,5 s con freno alto → se parte el bajo
  },
} as const;
```

**Tensión objetivo `τt` según el estado y el dedo** (`H` = el dedo está puesto):

| Estado | `H = true` | `H = false` |
|---|---|---|
| calma | 0,62 | 0,15 |
| avisoJet | 0,70 | 0,20 |
| arrancada | **1,15** (rojo) | 0,60 (dorado: el freno trabaja) |
| avisoViene | 0,55 | 0,10 |
| viene | 0,48 | **0,02** (flojo) |
| agotado | 0,55 | 0,15 |
| basura | 0,50 | 0,30 (no se raja, solo se desprende si va flojo mucho rato) |

En **Lobo de Mar** la velocidad `s` modula: `τt_hold = τt_hold * (0.55 + 0.65 * s)`. En `viene`, a `s=1` da 0,58 (bien) y a `s=0,3` da 0,36 (casi flojo). En `calma`, a `s=1` da 0,74 (dorado alto). Así se premia ajustar la velocidad sin obligar a ello.

**Freno en Lobo de Mar** (ajustado antes del lance, kg): `dragN = tackle.drag / f.tearLimit`.
- En `arrancada` con el dedo puesto: `τt = clamp(0.55 + 0.6 * dragN, 0.6, 1.3)`. Con el freno suave, recoger durante la arrancada no raja pero se pierde mucho hilo. Con el freno duro, raja e incluso rompe la línea.
- Hilo que sale en la arrancada: `out = jetOut * E * (1.3 - min(1, dragN))` (m/s).
- En Arcade el freno se ajusta solo: `dragN = 0.75` (como hoy en `startFight`).

**Pseudocódigo de `updateFight` (fase `fight`)**:

```ts
const P = this.arcade ? FIGHT_TUNE.arcade : FIGHT_TUNE.experto;
const H = this.reelHeld;                // nuevo: el carrete está pulsado (lo pone game.ts)
const s = this.arcade ? 1 : this.reelSet;   // 0.3..1 en Lobo de Mar
const W = f.W;
const dist0 = Math.max(4, f.startL - (this.spot.tipH + 0.9));

// 1) Máquina de estados
f.stateT -= dt;
if (f.stateT <= 0) this.nextFightState(f, P);     // ver abajo

// 2) Tensión
let tt = TAU[f.state][H ? 'hold' : 'free'];
if (H && !this.arcade) tt *= 0.55 + 0.65 * s;
if (f.state === 'arrancada' && H && !this.arcade) tt = clamp(0.55 + 0.6 * dragN, 0.6, 1.3);
const rate = tt > f.tau ? (tt > 1 ? P.riseRate : 8) : 10;
f.tau += (tt - f.tau) * (1 - Math.exp(-rate * dt));
f.T = f.tau * f.tearLimit;                        // mantiene bend de la caña y rotura en kg

// 3) Hilo: recoger y freno automático
const vIn = dist0 / (P.holdTime * (0.8 + 0.4 * Math.min(W, 1.5))) * (f.boss ? 0.5 : 1) * (f.state === 'agotado' ? 1.5 : 1);
let dL = 0;
if (H && f.state !== 'arrancada') dL -= vIn * s;
if (f.state === 'arrancada') {
  const out = P.jetOut * (0.4 + 0.6 * f.E) * (this.arcade ? 1 : 1.3 - Math.min(1, dragN));
  dL += H ? out * 0.35 : out;                     // con el dedo puesto sale menos hilo pero sube τ
  this.dragSlip = out;                            // chicharra (game.ts ya la usa)
} else this.dragSlip = 0;
this.L = Math.max(this.spot.tipH + 0.5, this.L + dL * dt);

// 4) Energía del calamar
const inSweet = f.tau >= P.sweet[0] && f.tau <= P.sweet[1];
if (inSweet) f.E -= (0.06 / (0.6 + W)) * (f.boss ? 0.5 : 1) * dt;
// (la suelta perfecta resta en nextFightState / onRelease)
if (f.E <= 0.18 && f.state !== 'agotado' && !f.boss) this.enterState(f, 'agotado', 99);

// 5) Agarre (hold), zonas y castigos
const red = f.tau > P.good[1], slack = !f.trash && f.tau < P.good[0];
f.redT = red ? f.redT + dt : 0;
f.slackT = slack ? f.slackT + dt : 0;
if (red && f.redT > P.redGrace) f.hold -= P.redDrain * (f.boss ? 1.15 : 1) * dt;
if (slack && f.slackT > P.slackGrace) f.hold -= P.slackDrain * dt;
if (!red && !slack) f.hold = Math.min(1, f.hold + (f.boss ? 0.08 : 0.14) * dt);
if (red || slack) f.clean = false;                // la "captura limpia" se pierde
if (f.tau > 1) { f.overAcc += dt; if (!f.torn && f.overAcc > P.tearAt) this.tearArm(f); }
if (P.lineBreak && f.tau > 1.25) { f.breakT += dt; if (f.breakT > 0.5) return this.lineBreak(); } else f.breakT = 0;
if (f.hold <= 0) return this.loseSquid(f.lastBad = red ? 'tear' : 'unhooked');

// 6) Superficie (igual que hoy)
if (this.L <= this.spot.tipH + 0.9) { this.phase = 'landing'; this.emit({ type: 'surface' }); }
```

**Siguiente estado (`nextFightState`)**:

```ts
// La primera tras clavar SIEMPRE es una arrancada (realista y didáctico).
if (f.first) { f.first = false; return this.enterWarn(f, 'jet', P.firstWarn); }
if (f.state === 'avisoJet')   return this.enterState(f, 'arrancada', rng.range(0.7, 1.2) * (0.6 + 0.4 * f.E) * (f.boss ? 1.4 : 1));
if (f.state === 'avisoViene') return this.enterState(f, 'viene', rng.range(0.8, 1.4));
// Tras una arrancada, en Arcade, siempre hay al menos 0,8 s de calma.
if (f.state === 'arrancada' && this.arcade) return this.enterState(f, 'calma', rng.range(0.8, 1.6));
const pJet = (0.25 + 0.35 * f.E) * (f.boss ? 1.3 : 1);
const r = rng.next();
if (r < pJet)        return this.enterWarn(f, 'jet',  P.warn * this.warnMul);
if (r < pJet + 0.22) return this.enterWarn(f, 'come', P.warn * 0.8 * this.warnMul);
return this.enterState(f, 'calma', rng.range(1.2, 2.4));
```

`enterWarn` emite `{ type: 'warn', kind }`. `warnMul` viene de la jibionera o la receta (1 por defecto).

**Suelta perfecta** (`onReelRelease`, llamada por game.ts cuando el dedo se levanta, o detectada por el flanco de `reelHeld`):
- Si el estado es `avisoJet` y quedan `≤ P.perfectWin` s de aviso, o es `arrancada` con `stateT_transcurrido ≤ 0,12 s`: **perfecta**. `f.combo++`, `f.E -= 0.12`, evento `{ type: 'perfect', combo }`.
- **Agarre perfecto** (simétrico): poner el dedo en la ventana final de `avisoViene` también suma combo (`E -= 0.06`).
- Soltar en `calma` no rompe el combo. Lo rompe entrar en rojo o en flojo.

**Brazo arrancado** (`tearArm`): `f.torn = true`, `f.tearLimit *= 0.85`, evento `tornArm`, toast «¡Le has arrancado un brazo! Suéltalo en las arrancadas». El calamar **no** se pierde: baja la calidad. El que se pierde por rojo sostenido sigue siendo `tear`.

### 2.5 Duración resultante (comprobar con el bot de pruebas, ver 7)
- **Arcade**, 0,3 kg a 30 m: unos 6 s recogiendo, más unas 3 arrancadas × (0,65 + 1,0) s, más remate ≈ **10 a 13 s**. 1 kg: **13 a 16 s**.
- **Lobo de Mar**: 10 s recogiendo, más unas 5 × (0,4 + 1,2) s, más hilo recuperado ≈ **18 a 28 s**.
- **Kraken**: `vIn × 0,5`, energía que baja a la mitad y fases: **30 a 45 s** en Arcade y **45 a 70 s** en Lobo de Mar.

### 2.6 Condiciones de victoria y derrota
- **Gana**: la línea llega a `tipH + 0,9` → `landing` (como hoy).
- **Pierde**:
  - `hold ≤ 0` por rojo: «Se ha rajado. Suelta en las arrancadas».
  - `hold ≤ 0` por flojo: «Hilo flojo: la jibionera no tiene muerte».
  - Rotura de bajo: **solo en Lobo de Mar** (`τ > 1,25` durante 0,5 s, solo posible con freno alto).
- **Red de seguridad Arcade**: la primera vez que `hold < 0,25` en una pelea, **cámara lenta ×0,5 durante 0,6 s**, el anillo parpadea y aparece el rótulo correcto («¡SUELTA!» o «¡RECOGE!»). Es una sola vez por pelea. Se implementa con `tutorial.timeScale` o con un `slowMo` propio en `game.ts`.
- `forgiving` (tutorial) se mantiene: limita `τ ≤ 0,98` y no pierde nunca.

### 2.7 Qué muestra la interfaz

**Se elimina**: la pista con `.fb-band`, `.fb-needle`, `.fb-zero` y `.fb-foot` («parar» y «rápido»), el arco de velocidad de soltar (`#reelArcOut`) y el texto «soltar».

**A. Anillo de tensión en el carrete** (el elemento principal). Dentro del SVG de `#reel` (viewBox 140) ya existe un arco de 240° (`.arc-bg` y `#reelArc`). Durante la pelea **ese arco pasa a ser el anillo de tensión**, sin crear un widget nuevo:
- Fondo del arco por segmentos (tres `path` con `pathLength=100`, dibujados una vez al empezar la pelea según `good` y `sweet`): azul apagado (flojo) `0 a good.lo`, verde `good`, **dorado `sweet`** (más grueso, +2 px) y rojo `good.hi a 1,2`.
- **Aguja** (`#reelNeedle`, ya existe) en el ángulo `-120 + clamp(τ/1.2,0,1) * 240`. Fuera de la pelea sigue marcando la velocidad.
- **Avisos**: clase en `#reel` → `.warn-jet` (borde exterior rojo con `@keyframes` de opacidad, 2 latidos) y `.warn-come` (azul). Solo `opacity` y `transform`: nada de `box-shadow` ni `filter` animados (rendimiento en iPhone 13).
- Centro del carrete (`#reelSpeed` y `#reelState`): durante la pelea muestra los **metros** grandes y debajo «recoge», «suelta» o «¡bien!».
- **Combo**: un número pequeño encima del carrete («x3») que hace un *pop* (`scale 1.3 → 1`, 150 ms) en cada perfecta.
- Si suena la chicharra, la bobina (`#reelSpool`) gira **al revés** (el hilo sale) con `.slipping`, que ya existe.

**B. Cabecera de pelea** (se reutiliza el contenedor `#fightBar` con contenido nuevo, para no romper el `focus` del tutorial):
```
┌──────────────────────────────────────────┐
│ [silueta calamar]  Calamar  ·  23 m       │
│ energía ▮▮▮▮▯   agarre ●●●○ (gancho)      │
└──────────────────────────────────────────┘
```
- Silueta SVG pequeña (40 px) del calamar con tres poses según el estado, por clase CSS: `relajado`, `encogido` (scaleY 0,7 y rojo) y `girado` (scaleX −1 y azul). Para el jefe, silueta grande y morada.
- **Energía**: 5 segmentos (`E` en quintos). Cuando baja de 0,18 aparece «¡AGOTADO!».
- **Agarre**: barra fina actual (`#fbHold`) que pasa a verde, ámbar o rojo.
- Distancia en metros (`#fbDist`, ya existe).
- Nombre: en Arcade «Calamar»; en Lobo de Mar «¿?» con peso estimado «~300 g» (suspense: el peso real se revela al sacarlo).

**C. Rótulo de acción** (`#fightCue`, nuevo): texto grande centrado a la altura del 58 % en vertical en retrato, solo en Arcade y en la red de seguridad: «¡SUELTA!» (rojo), «¡RECOGE!» (azul) y «¡AGOTADO! ¡AHORA!» (dorado). Aparece con `scale 0,8 → 1` en 120 ms y dura lo que el aviso.

**D. Señales en la escena 3D y en el visor** (ya existen, se afinan):
- Curvatura de la caña: `bend = clamp(0.15 + τ * 0.85, 0, 1)` (ya se calcula desde `tensionN`).
- **Color del hilo** según `τ`: blanco (flojo), blanco cálido (bien) y rojo rosado (rojo). Basta con un `diffuseColor` del material de la línea.
- Borde de pantalla `--fight-t`: ya existe. Ahora vale `max(0, (τ-0.8)/0.4)` para que solo se encienda en peligro.
- Visor (`visor.ts`): dibuja la silueta del calamar clavado con la misma pose que la cabecera (encogerse o girarse). En la arrancada suelta un chorro de 3 partículas y en el jefe, tinta (ya existe `visor.ink`).

**Disposición**:
- **Retrato**: cabecera arriba, centrada, bajo `#topbar` (unos 56 px de alto, ancho máximo 340 px). Rótulo al 58 % de altura. Carrete abajo a la derecha (o a la izquierda con `.zurdo`). El anillo mide lo que el carrete: 140 px más 6 px de borde.
- **Horizontal**: cabecera arriba a la izquierda (lejos del pulgar derecho), rótulo en el centro algo a la derecha (55 % x, 50 % y) para que el ojo esté cerca del pulgar, y el carrete en su sitio.
- `body.fighting` (ya existe) oculta lo que no hace falta: `#btnJerk`, `#btnSpot` y `#status` se reduce.

### 2.8 Kraken (jefe): fases
Las fases se activan por el progreso de la línea, como ya hace `f.inks` con `startL * 0.66` y `0.33`.

| Fase | Progreso | Comportamiento | Interfaz y *juice* |
|---|---|---|---|
| **1. Tirón de fondo** | 0 a 33 % | Arrancadas más largas (×1,4) y `pJet` ×1,3. La energía no baja de 0,6 en esta fase. | Banner «¡CALAMAR GIGANTE!» (ya existe), temblor y vibración larga. |
| **2. Tinta** | al 33 % | Evento `bossInk` (ya existe) y estado `tinta` 2,5 s: el visor y la cabecera se tapan (`#inkFx`), el **aviso visual desaparece** y solo queda el sonido y la vibración (en Arcade se mantiene el rótulo). Después, «remolino»: alterna avisoViene y avisoJet con calmas de 0,5 s. | Pantalla oscurecida un 40 % en 0,3 s y sonido de borboteo. |
| **3. Furia final** | al 66 % | **Doble arrancada** (dos avisoJet seguidos con 0,4 s de calma) y después se permite `agotado` (`E ≤ 0,18`). | Música que sube de tono (`playbackRate 1,1`) y anillo dorado al agotarse. |
| **Remate** | superficie | **Salabre obligatorio** (se oculta «A pulso»). | Cámara lenta ×0,4 durante 0,8 s al salir del agua. |

Agarre del jefe: `redDrain ×1,15` y regeneración 0,08/s (como hoy). La zona dorada es un 15 % más estrecha.

### 2.9 Respuesta sensorial

| Momento | Vibración (`this.vibrate`, si existe) | Sonido (`audio.ts`) | Cámara y pantalla |
|---|---|---|---|
| Picada | `[60,40,60]` (ya existe) | `bite()` | `#biteFlash` (ya existe) |
| Clavada | `120` | `hook()` | **Pausa de impacto 80 ms** (timeScale 0) y «punch» de cámara: FOV −3 % y vuelta en 200 ms. |
| Clavada perfecta | `[30,20,120]` | `hook()` más `perfect()` (nuevo: dos blips sinusoidales de 880 y 1320 Hz, 60 ms) | Rótulo «¡Clavada perfecta!» |
| Aviso de arrancada | `25` | `warnJet()` (nuevo: ruido filtrado grave de 120 ms, «chup») | Silueta encogida y anillo rojo latiendo |
| Aviso de que viene | `[10,30,10]` | `warnCome()` (nuevo: burbuja aguda) | Silueta girada y anillo azul |
| Arrancada | clics de chicharra (ya existen, `dragClick`) | `drag()` | Hilo que sale y bobina al revés |
| Suelta perfecta | `15` | `perfect()` con tono que sube 1 semitono por cada punto de combo (máx. 5) | Pop del combo «x3» |
| Rojo | pulso `40` cada 300 ms mientras dure | crujido suave | Borde rojo con `--fight-t` |
| Brazo arrancado | `[80,40,80]` | `lost()` atenuado | Partícula «brazo» en el visor |
| Agotado | `[20,20,20,20,60]` | acorde ascendente | Rótulo dorado |
| Sale del agua | `[30,30,80]` | `landed()` | **Cámara lenta 0,4 s** y encuadre al calamar (ya existe `resultStart`) |

> En iOS no hay `navigator.vibrate`. Todo aviso se entiende sin vibración: el sonido y la animación son obligatorios.

### 2.10 Picada y clavada (Arcade frente a Lobo de Mar)
- **Arcade**: el calamar sujeta la jibionera (`grab`) entre 1,0 y 1,8 s × `(1 + 0,7·assist)` como hoy y **se clava solo** al acabar. Si el jugador toca en los **primeros 0,45 s** desde la picada, es **clavada perfecta**: empieza con `E = 0,85` y `combo = 1`. Si toca más tarde, se clava normal.
- **Lobo de Mar**: hay que tocar (como hoy). Tocar en los primeros 0,30 s da clavada perfecta (`E 0,85`, combo 1, `hold = 1`). Tocar después da `hold = 0,8`. No tocar: suelta la jibionera (como hoy).
- Indicador: anillo que **se cierra** alrededor de `#strikeHint` (CSS `conic-gradient`, `transform: scale`), dorado durante la ventana perfecta y blanco después.

### 2.11 Sacarlo (landing)
- **Arcade**: aparece un solo botón grande con la opción recomendada (salabre si `W > 0,35` o si es jefe; si no, «A pulso») y la otra pequeña al lado. Las probabilidades son las de hoy.
- **Lobo de Mar**: «A pulso» tiene un **momento de izado**: un anillo late con el oleaje (periodo 1,2 s). Si tocas con el anillo en verde (ventana de 0,35 s), `p = 0,97` hasta 0,8 kg. Fuera de la ventana se aplica la fórmula actual. El salabre sigue siendo seguro y lento (1,6 s).
- Captura **limpia** (`f.clean && !f.torn`) más clavada perfecta da un **sello dorado** en la ficha.

---

## 3. Quitar «soltar hilo» del todo

Regla: **el carrete nunca gira al revés.** El hilo solo sale por el freno (automático) o por la caída de la jibionera.

| Dónde | Qué hay hoy | Qué lo sustituye |
|---|---|---|
| `src/input/touch.ts`, `ReelSpin` | `set ∈ [-1,1]`, `raw*3.5` por debajo de 0, `noLetOut`, `speedFor` negativo y `MAX_LET_OUT` importado | `set ∈ [0,1]` (en Lobo de Mar el mínimo útil es 0,3). Se quita `noLetOut`, la rama negativa de `speedFor` y `reelArcOut`. `reelState` muestra «pulsa», «recogiendo» o, en la pelea, «recoge»/«suelta». |
| `src/sim/fishing.ts` | `MAX_LET_OUT`, `setReel` admite negativos, `letOut()`, rama `reel < 0` en `updateFishing` y `trySlackFree` desde `updateSnag` con `reel < -0.1` | `setReel(v) { this.reel = Math.max(0, v) }`. Se borran `MAX_LET_OUT`, `letOut()` y la rama `reel<0`. Ver más abajo los nudos y enganches. |
| **Nudo en las anillas antes de lanzar** | Hay que recoger lo justo y, si te pasas, soltar hilo. Si lanzas con el nudo dentro hay un 35 % de `castBreak`. | **Automático**: en `toIdle()` y en `constructor`, `L = tackle.leaderLen + 0.35` (starlite a un palmo). En `idle`, el carrete **no** mueve `L`: se quita la rama `case 'idle'` de `update`. `castBreak` desaparece (no puede haber nudo dentro). El evento `knot` y el toast de nudo se eliminan. En el render la starlite se sigue viendo a un palmo de la puntera, porque `knotOutside` es siempre cierto. |
| **Enganches** (roca, posidonia, cabo) | Tirones, soltar hilo (`trySlackFree`) o romper | **Tirones** (igual que hoy) **más destensado automático**: si el jugador **no recoge** durante 1,2 s seguidos con la jibionera enganchada, se llama a `trySlackFree()` («bajas la caña y el hilo se destensa»). Cooldown de 2,5 s, como ya tiene. En **Arcade**, además, a partir del segundo tirón fallido cada tirón suma +15 % de probabilidad de soltarse. **Romper** (`btnBreak`) sigue igual. |
| **Pelea** | Ya no deja soltar (`noLetOut`), pero el texto dice «abre el freno, suelta hilo» | Freno automático (sección 2). Se quita todo texto de «soltar». |
| `src/game.ts` `updateStatus` | Línea 1281: «baja el carrete a «soltar»». Línea 1291: «tirones, soltar hilo (carrete abajo) o romper». | Fase `idle`: «Starlite a un palmo · ¡lanza!» (fijo) o nada. Enganche: «Enrocada · tirones, deja de recoger o rompe». |
| `src/game.ts` `frame` | `this.reel.noLetOut = ...` | Se borra. |
| `src/game.ts` `handle` | `case 'knot'` y `case 'castBreak'` | Se borran (y también de `SimEvent`). |
| `src/ui/tutorial.ts` | Paso `knot` (recoger o soltar hasta la starlite), `castBreak → 'knot'`, el texto `fight` y el consejo `tear` («suelta hilo si estira») | El paso `knot` se sustituye por `rig` (lectura): «Te he dejado la starlite a un palmo de la puntera, grumete. Así sale bien el lance». Se cambia `missed → 'jerk'` en vez de `'knot'`. El texto `fight` es nuevo (ver 7, WP2). El consejo `tear`: «Le has arrancado un brazo: cuando se encoja, suelta el carrete y deja que cante el freno». |
| `src/data/tips.json` | Líneas 46 y 55 (en inglés) y sus equivalentes en español | «Si estira, levanta el dedo: el freno le da hilo solo». «¿Enganchada? Unos tirones, o deja de recoger un momento para que se destense». |
| `index.html` | `#reelArcOut` y la etiqueta «mantén para recoger · ↕ velocidad» | Se borra el path. La etiqueta queda «mantén para recoger» en Arcade y «mantén para recoger · ↕ velocidad» en Lobo de Mar (`data-mode` en el body). |
| `src/style.css` | `.out` y la sección «zona de soltar hilo» (línea 822), `.arc-out` | Se borra. |
| Pruebas `src/sim/sim.test.ts` | Si hay tests de `letOut`, `castBreak` o el nudo | Se borran o se adaptan: un test nuevo comprueba que `knotOutside` es siempre cierto en `idle`. |

---

## 4. Modos: Grumete (Arcade) y Lobo de Mar (preciso)

Se mantiene la clave guardada `settings.mode: 'arcade' | 'realista'` por compatibilidad. Solo cambian los **nombres visibles**:
- `arcade` → **«Grumete»**, con el subtítulo «Relajado: un calamar en cada lance y ayuda en la pelea».
- `realista` → **«Lobo de Mar»**, con el subtítulo «Como en el muelle de verdad. Más difícil, **paga más**».

### 4.1 Qué cambia en cada fase

| Fase | Grumete (Arcade) | Lobo de Mar |
|---|---|---|
| Atraer | Un calamar en cada lance (`arcadeSpawned`), `assist = 1` | Población real, `assist = 0,35` (como hoy) |
| Picada | Se clava solo. Tocar en 0,45 s da clavada perfecta. | Hay que tocar. Ventana perfecta de 0,30 s. |
| Pelea: avisos | 0,65 s (1,0 s el primero), con rótulo | 0,40 s (0,55 s el primero), sin rótulo |
| Pelea: recogida | Velocidad fija | Velocidad con el pulgar (0,3 a 1) |
| Pelea: freno | Automático | Ajustable fuera de la pelea. Influye en la arrancada. |
| Pelea: zonas | Verde 0,20 a 0,95 y dorada 0,40 a 0,80 | Verde 0,25 a 0,90 y dorada 0,50 a 0,75 |
| Pelea: castigos | Suaves, con red de seguridad, sin rotura de línea | Más fuertes, con rotura de línea |
| Enganches | Ayuda en los tirones | Probabilidades actuales |
| Sacarlo | Botón recomendado | Izado con timing a pulso |
| Basura | 2 %/s al arrastrar (como hoy) | Igual |

### 4.2 Multiplicadores de recompensa

```ts
// src/data/economy.ts
export const MODE_MUL = { arcade: { coins: 1, rep: 1 }, realista: { coins: 1.5, rep: 1.5 } };
export const QUALITY_MUL = { 1: 0.7, 2: 1.0, 3: 1.25 };       // estrellas
export const comboMul = (combo: number) => 1 + Math.min(0.25, 0.05 * combo);

/** Estrellas: 3 = limpia (nunca rojo ni flojo, sin brazo roto); 2 = normal; 1 = brazo arrancado. */
export function catchQuality(c: { torn?: boolean; clean?: boolean }): 1 | 2 | 3 {
  return c.torn ? 1 : c.clean ? 3 : 2;
}

export function catchReward(weightG: number, keep: boolean, small: boolean, boss = false,
                            o: { mode?: GameMode; quality?: 1|2|3; combo?: number } = {}): number {
  if (!keep || small) return 0;
  const base = boss ? 300 : 8 + Math.min(70, weightG / 10);
  return Math.round(base * MODE_MUL[o.mode ?? 'arcade'].coins * QUALITY_MUL[o.quality ?? 2] * comboMul(o.combo ?? 0));
}
```
- La reputación por soltar (`judgeCatch`) se multiplica por `MODE_MUL.rep` **solo si el delta es positivo**. Las penalizaciones no se multiplican, para no castigar el doble al jugador experto.
- **No hay sistema de XP** en el juego y no se crea. El progreso a largo plazo son los doblones, la reputación, el **recetario** y los **récords**.

### 4.3 Cómo se presenta
- **Bienvenida** (pantalla de `onboarded`, donde ya se eligen la mano y el modo): dos tarjetas. «Grumete» lleva la etiqueta **Recomendado** y está preseleccionada. «Lobo de Mar» lleva la etiqueta dorada **×1,5 doblones**. Una línea debajo: «Lo puedes cambiar cuando quieras en Ajustes».
- **Ajustes**: el mismo selector de dos tarjetas. Solo se puede cambiar con la jibionera recogida (`phase === 'idle'`); si no, aparece el toast «Recoge antes».
- **Invitación del Capitán**: tras 10 capturas en Grumete con un 60 % o más de capturas limpias, Tintanegra dice una vez: «Pescas como un lobo de mar, grumete. En la lonja pagan más al que no necesita ayuda...», con los botones «Probar Lobo de Mar» y «Ahora no». Se guarda `save.flags.proInvite = true`.
- Chapa del modo en la ficha de captura y en el registro: «Lobo de Mar ×1,5».

---

## 5. Después de la captura: Soltar, Lonja o Cocina del Capitán

### 5.1 Pantalla (una sola, rápida)
Se reutiliza `#catchCard` y `showCatchCard`. El orden es de arriba abajo:
1. Sello si lo hay: «Captura limpia» (dorado), «Récord personal», «Captura legendaria».
2. Ilustración y nombre. **Peso con contador animado** de 0 a g en 600 ms. Estrellas de calidad (1 a 3) y «x combo».
3. Estadísticas (como hoy) y la nota legal.
4. **Tres botones grandes en fila** (en retrato, en columna si el ancho es menor de 360 px):
   - **Soltar**: «+3 reputación». Con fondo verde si es pequeño o ilegal.
   - **Lonja**: «+84 doblones» (ya multiplicado).
   - **Cocina**: «Receta nueva: Rabas» o «Plato del día ×2» o «Barriga llena: +aviso». Va resaltado en dorado si completa el Plato del día o una receta nueva.
5. Si es pequeño o ilegal, **Lonja y Cocina salen desactivados** con el texto «demasiado pequeño», y Soltar queda resaltado. Esto cambia lo de hoy, donde se podía «quedar» a costa de reputación: así se acaba el mal ejemplo.

El callback pasa de `onDecide(keep: boolean)` a `onDecide(fate: 'release' | 'sell' | 'cook', recipeId?)`.

### 5.2 Qué aporta cocinar (el bucle)
El problema de hoy es que el pez solo vale doblones o reputación, y eso son dos números. La cocina añade **colección**, **efecto en la siguiente sesión** y una **meta diaria**:

1. **Recetario del Capitán** (colección de 9 recetas). Cocinar un calamar que cumple las condiciones de una receta nueva la **desbloquea**: página ilustrada, pago único y logro. Es la meta de Cast n Chill, pero con criterio: obliga a buscar tamaños, horas y calidades distintas.
2. **Barriga llena** (efecto). Cada plato cocinado da un efecto **para las siguientes N capturas**. Solo hay uno activo; si cocinas otro, se sustituye. Se ve como un icono pequeño junto a los doblones con el contador.
3. **Plato del día**. Cada día (con la semilla de fecha de `features/daily.ts`), Tintanegra pide **una receta concreta**. Cocinarla paga **2× el valor de lonja** y da +2 de reputación. Aparece en la pantalla de retos diarios y en la propia ficha.
4. **No da doblones directamente** (salvo la primera vez y el Plato del día). Así la elección es real: dinero ahora o colección y efecto.

### 5.3 Recetas (datos: `src/data/recipes.ts`, nuevo)

| id | Nombre | Condición | 1.ª vez | Efecto (barriga llena) |
|---|---|---|---|---|
| `rabas` | Rabas del Tintanegra | Calamar común de 80 a 250 g | 60 | Avisos de pelea +0,15 s (`warnMul 1,25`) · 5 capturas |
| `plancha` | Calamar a la plancha | 250 a 600 g | 80 | Las 3 próximas ventas en lonja +20 % |
| `romana` | Calamares a la romana | 150 g o más, de día | 80 | El agarre se recupera +50 % · 5 capturas |
| `bocadillo` | Bocadillo de calamares | Cualquier calamar legal | 50 | +1 de reputación extra al soltar · 5 capturas |
| `chipirones` | Chipirones encebollados | Calamarín (*Alloteuthis*) | 70 | La zona dorada +0,05 por lado · 5 capturas |
| `tinta` | Calamares en su tinta | Captura limpia (3 estrellas) | 120 | La energía baja +30 % en la zona dorada · 5 capturas |
| `arrozNegro` | Arroz negro | 400 g o más, de noche | 120 | `sizeMul ×1,1` · 5 capturas |
| `relleno` | Calamar relleno | 800 g o más | 150 | `spotBonus ×1,15` · 5 capturas |
| `kraken` | Kraken a la gallega | Jefe | 500 | Título «Cocinero del Kraken» y trofeo en la ficha. Efecto: +1 estrella mínima · 10 capturas |

```ts
export interface Recipe { id: RecipeId; name: string; art: string; firstReward: number;
  match: (c: Catch) => boolean; buff: { kind: BuffKind; value: number; uses: number }; text: string }
export type BuffKind = 'warnMul' | 'sellMul' | 'holdRegen' | 'repRelease' | 'sweetWiden' | 'energyDrain' | 'sizeMul' | 'spotBonus' | 'minStars';
export function recipesFor(c: Catch): Recipe[];   // las que cumple; la UI elige la mejor por defecto
```
Prioridad de la receta por defecto: Plato del día, después la primera no desbloqueada y después la de mayor `firstReward`.

### 5.4 Momento de cocina (1,5 s, sin minijuego)
Tocar «Cocina» abre una mini tarjeta en el mismo panel: sartén (SVG), chisporroteo (`audio.sizzle()`, ruido rosa filtrado) y la página de la receta que se gira (CSS `rotateY` en 400 ms). Después: «¡Nueva receta! Rabas del Tintanegra +60 doblones · Barriga llena: avisos más largos (5)». Un toque cierra la tarjeta. **No hay minijuego de cocina**: alargaría el bucle por captura y el foco es la pesca.

### 5.5 Datos que se guardan (`src/save.ts`)

```ts
// Catch (src/sim/fishing.ts) añade:
quality?: 1 | 2 | 3; clean?: boolean; torn?: boolean; combo?: number; perfectStrike?: boolean;
mode?: GameMode; fate?: 'release' | 'sell' | 'cook'; recipe?: RecipeId;

// SaveData añade (opcionales: las partidas viejas siguen cargando):
cookbook?: Partial<Record<RecipeId, { n: number; firstAt: number; bestG: number }>>;
buff?: { kind: BuffKind; value: number; left: number; recipe: RecipeId } | null;
records?: Partial<Record<SpeciesId | 'boss', { weightG: number; at: number }>>;
streak?: { clean: number; best: number };          // capturas limpias seguidas
flags?: { proInvite?: boolean };
// El plato del día va en DailyState (features/state.ts): dish?: { day: string; recipe: RecipeId; done: boolean }
```
Los efectos se aplican en `game.ts` al empezar cada pelea, leyendo `save.buff` y pasando `warnMul`, `sweetWiden`, etc. a `FishingSession`. `left--` se descuenta en `landed`.

---

## 6. *Juice* y retención: los 10 añadidos de más impacto

Ordenados por impacto y esfuerzo (I = impacto, E = esfuerzo, de 1 a 3):

| # | Añadido | I | E | Notas |
|---|---|---|---|---|
| 1 | **Avisos con silueta, sonido y rótulo** (encogerse o girarse) | 3 | 1 | Es el corazón del nuevo combate (2.3). |
| 2 | **Suelta perfecta más combo** con tono ascendente | 3 | 1 | Da profundidad sin complicar los controles. |
| 3 | **Clavada perfecta** con anillo que se cierra | 3 | 1 | Convierte el «se clava solo» del Arcade en una oportunidad. |
| 4 | **Pausa de impacto y cámara lenta** al clavar, en la red de seguridad y al sacarlo | 3 | 1 | 80 ms de `timeScale 0` y ×0,4 al salir. Coste casi nulo. |
| 5 | **Récord personal** en la ficha («+86 g sobre tu récord») | 3 | 1 | `save.records`. |
| 6 | **Estrellas de calidad y «Captura limpia»** | 2 | 1 | Valor visible del buen hacer y multiplicador de lonja. |
| 7 | **Racha de capturas limpias** (3, 5 o 10 seguidas: +10 %, +20 % o +30 %) con chapa en la cabecera | 2 | 1 | `save.streak`. Se rompe con un brazo arrancado o un calamar perdido. |
| 8 | **Peso oculto hasta sacarlo** («~300 g» en Lobo de Mar, contador animado en la ficha) | 2 | 1 | Suspense estilo Animal Crossing. |
| 9 | **Recetario y Plato del día** | 3 | 2 | Sección 5. Bucle diario. |
| 10 | **Foto trofeo** para compartir: botón «Foto» en la ficha que hace `canvas.toBlob` de la escena (Babylon `CreateScreenshot` a 720 px) con un marco SVG del puerto y `navigator.share` | 2 | 2 | Viralidad entre amigos. Sin `share`, descarga la imagen. Solo bajo demanda. |

Ideas futuras (fuera de alcance): cabeceo lateral (deslizar en horizontal contra el lado al que tira, estilo Rapala) solo en Lobo de Mar, variantes raras (calamar «albino» con brillo) y un acuario o vitrina de trofeos en el menú.

---

## 7. Plan de implementación por paquetes

Contrato entre paquetes, fijado en el WP1 y consumido por el WP2 y el WP3:

```ts
// src/sim/fishing.ts
export type FightState = 'calma' | 'avisoJet' | 'arrancada' | 'avisoViene' | 'viene' | 'agotado' | 'tinta';
export interface FightView {
  state: FightState; warnLeft: number; tau: number;
  good: [number, number]; sweet: [number, number];
  hold: number; energy: number; progress: number; distM: number;
  combo: number; clean: boolean; torn: boolean;
  boss: boolean; bossPhase: 0 | 1 | 2 | 3; trash: boolean; estG: number;
}
get fightView(): FightView | null;
reelHeld: boolean;   // lo escribe game.ts cada frame
reelSet: number;     // 0.3..1 (Lobo de Mar)
warnMul: number;  sweetWiden: number;  holdRegenMul: number;  energyDrainMul: number;  // efectos
// Nuevos SimEvent:
| { type: 'warn'; kind: 'jet' | 'come' } | { type: 'perfect'; combo: number; strike?: boolean }
| { type: 'tornArm' } | { type: 'exhausted' } | { type: 'bossPhase'; n: 2 | 3 }
// Se eliminan: 'knot', 'castBreak', 'fightJerk'
// 'landed'.catch incluye quality, clean, torn, combo, perfectStrike y mode
```

### WP1. Simulación: nuevo combate y fuera «soltar hilo» (unas 3 h)
**Archivos**: `src/sim/fishing.ts`, `src/sim/sim.test.ts` y (solo para quitar `MAX_LET_OUT`) `src/input/touch.ts`.
- `FIGHT_TUNE`, la tabla `TAU`, `Fight` ampliado (`state`, `stateT`, `warnDur`, `E`, `tau`, `combo`, `clean`, `torn`, `overAcc`, `breakT`, `first`, `redT`) y `updateFight` y `nextFightState` según 2.4. Se eliminan `fightZone`, `fightBand` y `rawBand` (o quedan obsoletos y devuelven null).
- La clavada perfecta en `jerk()` y en el auto-clavado.
- Fases del jefe según 2.8. Se mantiene el evento `bossInk`.
- Lo que hay que quitar según la sección 3: `letOut`, `MAX_LET_OUT`, la rama `reel<0`, `castBreak`, `knot`, `L` automático en `toIdle` y el destensado automático en los enganches (`noReelT` > 1,2 s llama a `trySlackFree`).
- `land()` copia `quality`, `clean`, `torn`, `combo` y `mode` en `Catch`.

**Pruebas y criterios de aceptación** (vitest, con un bot que simula 60 Hz y 300 semillas):
- **Bot ideal** (suelta en `avisoJet` y pone el dedo en `avisoViene` y `calma`): Arcade gana al menos el 98 %. Duración media de 8 a 15 s para W de 0,15 a 1,2 kg y distancia de 15 a 40 m. Lobo de Mar gana al menos el 90 %, con una media de 15 a 30 s. Kraken en Arcade gana al menos el 85 % en 30 a 45 s.
- **Bot «siempre pulsado»**: en Arcade gana entre el 40 y el 85 % y en esas victorias `torn === true` al menos el 70 % (accesible pero peor calidad). En Lobo de Mar gana menos del 15 %.
- **Bot «nunca pulsa»**: pierde el 100 % (`unhooked`).
- **Bot que reacciona con 0,35 s de retraso**: en Arcade gana al menos el 90 %. En Lobo de Mar, entre el 50 y el 80 %.
- `knotOutside` es cierto en `idle` siempre y `doCast` nunca emite `castBreak`.
- `setReel(-1)` deja `reel === 0`.
- Un enganche sin recoger 1,2 s llama a `trySlackFree` (L aumenta 1,5 m).
- `forgiving` nunca pierde.

### WP2. Interfaz y entrada de la pelea, tutorial y textos (unas 3 a 4 h)
**Archivos**: `src/input/touch.ts` (ReelSpin sin valores negativos y nueva clase `FightHud` que sustituye a `FightBar`), `index.html` (contenido de `#fightBar`, `#fightCue`, `#fightCombo` y fuera `#reelArcOut`), `src/styles/play.css` y `src/style.css` (anillo, avisos, rótulo, silueta y borrar `.out` y `.arc-out`), `src/game.ts` (solo `frame`, `bindInputs`, `handle` en los casos de pelea y picada, y `updateStatus`), `src/ui/tutorial.ts`, `src/data/tips.json` y `src/audio/audio.ts` (`warnJet`, `warnCome`, `perfect` y `sizzle` con WebAudio, sin archivos nuevos).
- `game.ts` escribe cada frame `s.reelHeld = this.reel.active` y `s.reelSet = this.reel.setNorm`, y llama a `fightHud.update(dt, s.fightView, mode)`.
- Detección de flanco en `ReelSpin` (`onPress` y `onRelease`) para que el sim vea la suelta exacta. Basta con el flanco de `reelHeld` en el sim.
- Cámara lenta y pausa de impacto: un `this.slowMo = { scale, until }` multiplicado sobre `tutorial.timeScale` en el bucle de subpasos.
- Rendimiento: `FightHud.update` solo escribe al DOM cuando el valor cambia más de 0,5 % (cachear el último `dashoffset`, la clase y el texto). Sin `box-shadow` ni `filter` animados. Animaciones solo de `transform` y `opacity`. Se mide en un iPhone 13 o un Android de gama media: el frame de pelea no debe pasar de 16 ms en calidad baja.
- **Tutorial**: el paso `knot` pasa a `rig` (lectura). Paso `fight`: «¡Clavado, arrr! Mira el anillo del carrete: **mantén el dedo para recoger**. Cuando el calamar **se encoja** y el anillo se ponga rojo, **¡suéltalo!**: el freno le dará hilo solo. Si **se gira** hacia ti, ¡recoge rápido!». Con `forgiving`, el primer aviso de arrancada **para el tiempo** (`timeScale 0`) hasta que el jugador levanta el dedo, igual que ya se hace con la picada. Los consejos `tear` y `fightJerk` se reescriben o se borran.
- Callout «¡SUELTA!» y «¡RECOGE!» solo con `mode === 'arcade'` o con la red de seguridad.

**Criterios de aceptación**:
- Ya no existe ninguna barra horizontal con línea blanca. Con la pelea activa se ven el anillo, la cabecera y, en Arcade, el rótulo.
- En retrato (390×844) y en horizontal (844×390) nada se solapa con el carrete ni con `#topbar`, con las dos manos (`.zurdo`).
- Ninguna cadena de texto contiene «soltar hilo», «let out» ni «carrete abajo» (`grep -ri "soltar hilo\|let out" src index.html` vacío, salvo comentarios históricos).
- Con la vibración desactivada, los avisos siguen siendo claros (sonido más animación).
- El tutorial completo se puede jugar de principio a fin sin trabas.

### WP3. Después de la captura: calidad, lonja, cocina, récords y modos (unas 3 h)
**Archivos**: `src/data/economy.ts` (`MODE_MUL`, `QUALITY_MUL`, `comboMul`, `catchQuality` y la firma nueva de `catchReward`), `src/data/recipes.ts` (nuevo), `src/sim/reputation.ts` (multiplicador de modo en los deltas positivos), `src/ui/menu.ts` (`showCatchCard` con tres destinos, contador de peso, estrellas, sellos, tarjeta de cocina, página de recetario en el menú y selector de modo «Grumete / Lobo de Mar»), `src/save.ts` (campos nuevos, opcionales), `src/features/daily.ts` y `state.ts` (`dish` del día), `src/features/achievements.ts` (3 logros: «Primera receta», «Recetario completo» y «Cocinero del Kraken»), y `src/game.ts` (**solo** el `case 'landed'`, la aplicación de efectos al clavar y la invitación del Capitán).
- `showCatchCard(c, onDecide: (fate, recipe?) => void, ctx: { mode, buff, dish, record })`.
- Efectos: `applyBuff(session, save.buff)` al iniciar la pelea (desde el evento `hooked`) y `left--` en `landed`.
- Foto trofeo (añadido #10) solo si sobra tiempo. Es opcional en este paquete.

**Pruebas y criterios de aceptación**:
- `catchReward` en Lobo de Mar, con 3 estrellas y combo 5, es igual a la base × 1,5 × 1,25 × 1,25 (redondeado). Pequeño o ilegal da 0. Las tres opciones solo se ofrecen si es legal.
- `recipesFor` devuelve las recetas correctas para casos límite (249 y 250 g, día o noche, jefe y calamarín).
- Cocinar una receta nueva paga `firstReward` una sola vez. El Plato del día paga 2× el valor de lonja y marca `done`.
- Una partida antigua (sin `cookbook`, `buff` ni `records`) carga sin errores, con un test de `readSave` sobre un JSON viejo.
- Cambiar de modo con la jibionera fuera da un toast y no cambia nada.
- Cada `fate` queda en `save.catches` y los retos diarios `release` y `releaseSmall` siguen contando bien.

### Solapes y orden
- El **WP1 va primero**, porque fija el contrato `FightView` y los eventos. El WP2 y el WP3 pueden ir en paralelo después.
- `game.ts` lo tocan el WP2 y el WP3 en **funciones distintas** (WP2: `frame`, `bindInputs`, `updateStatus` y los casos `bite`, `hooked`, `warn`, `perfect`, `tornArm`, `exhausted` y `surface`; WP3: solo `landed`, el aplicador de efectos y la invitación). Hay que avisar del posible conflicto de *merge* en `handle()`.
- `touch.ts` lo toca el WP1 (solo el import de `MAX_LET_OUT`) y el WP2. Si van en paralelo, el WP2 asume que `MAX_LET_OUT` ya no existe.

---

## Apéndice A. Mapa de lo que hay hoy en el código y su sustituto

| Hoy | Mañana |
|---|---|
| `Fight.u/uTarget/uT` (velocidad del calamar) | `Fight.state/stateT` y la tabla `TAU` |
| `fightZone()` y `fightBand()` (franja de velocidad) | `fightView.good/sweet` (franjas de tensión, fijas por modo) |
| `FightBar` (barra superior y aguja blanca) | `FightHud` (anillo del carrete, cabecera, rótulo y combo) |
| `ReelSpin.setBand/zone` | Se eliminan. La zona sale de `fightView.tau`. |
| `fightParams(W)`, `looseT(W)` y `leak` | Se eliminan de la pelea. `tearLimit` se mantiene. |
| `jerk()` en la pelea (pico de tensión y `fightJerk`) | No hace nada en la pelea (el botón está oculto). |
| `tackle.drag` auto en Arcade (`startFight`) | Se mantiene en Arcade (`dragN = 0,75`). En Lobo de Mar se usa para la fórmula de la arrancada. |
| `knot`, `castBreak` y `letOut` | Se eliminan. La starlite se coloca sola. |
| `catchReward(w, keep, small, boss)` | `catchReward(w, keep, small, boss, { mode, quality, combo })` |
| Ficha: Soltar o A la lonja | Soltar, Lonja o Cocina |

## Apéndice B. Fuentes
- Fishing Clash: [FAQ de lanzar y pescar](https://tensquaregames.helpshift.com/hc/en/3-fishing-clash/faq/42-casting-the-line-and-catching-fish), [guía de LevelWinner](https://www.levelwinner.com/fishing-clash-guide-tips-tricks-strategies-to-complete-your-collection-and-dominate-each-fishery/)
- Fishing Strike: [Heavy, trucos](https://heavy.com/games/2018/04/fishing-strike-tips-tricks-cheats-guide/amp/{{url}})
- Stardew Valley: [Fishing](https://stardewvalleywiki.com/Fishing), [calidad y captura perfecta](https://stardewvalleywiki.com/fish), [cofres del tesoro](https://stardewvalleywiki.com/Fishing_Treasure_Chests)
- Fisch: [VGC](https://videogameschronicle.com/guide/fisch-fishing-tips), [AllThings.How](https://allthings.how/fisch-roblox-how-to-fish-with-cast-shake-and-reel/)
- Dredge: [wiki del minijuego](https://dredge.wiki.gg/wiki/Minigame), [Steam](https://steamcommunity.com/app/1562430/discussions/0/5440953210428359132), [Game Developer](https://www.gamedeveloper.com/design/trawling-in-the-deep-how-black-salt-games-made-spooky-fishing-rpg-i-dredge-i-)
- Call of the Wild: The Angler: [Epic](https://store.epicgames.com/news/discover-open-world-fishing-in-call-of-the-wild-the-angler-out-now)
- Fishing Planet y Ultimate Fishing Simulator: [foro Dovetail](https://forums.dovetailgames.com/threads/advice-on-general-rod-technique-needed.781/), [Steam UFS](https://steamcommunity.com/app/468920/discussions/0/3052860798164302503)
- Rapala Pro Bass y Pro Fishing Challenge: [Push Square](https://www.pushsquare.com/reviews/2010/11/rapala_pro_bass_fishing_ps3), [GameSpot](https://www.gamespot.com/reviews/pro-fishing-challenge-review/1900-6106692/)
- Monster Hunter Wilds: [wiki](https://monsterhunterwiki.org/wiki/Fishing_%28MHWilds%29), [Steam](https://steamcommunity.com/app/2246340/discussions/0/596270305199033253)
- Animal Crossing: [Nookipedia](https://nookipedia.com/wiki/Fishing), [Nintendo](https://play.nintendo.com/news-tips/tips-tricks/fishing-new-horizons-tips-and-tricks/)
- Taxonomía: [Game Developer, «Taxonomy of fishing mini-games»](https://gamedeveloper.com/disciplines/taxonomy-of-fishing-mini-games)
- Dave the Diver: [Inven Global](https://www.invenglobal.com/articles/22989/the-food-of-dave-the-diver), [RPGFan](https://www.rpgfan.com/review/dave-the-diver/)
- Cast n Chill: [Vice](https://www.vice.com/en/article/cast-n-chill-is-an-idle-and-active-fishing-game-that-has-become-my-new-go-to-when-i-want-to-relax-review/), [WellPlayed](https://www.well-played.com.au/cast-n-chill-review)
- Ridiculous Fishing: [Wikipedia](https://en.wikipedia.org/wiki/Ridiculous_Fishing), [Game Developer](https://www.gamedeveloper.com/business/road-to-the-igf-vlambeer-s-em-ridiculous-fishing-em-)
- Hooked Inc: [App Store](https://apps.apple.com/app/id1436213906)
- Egging real: [Shimano](https://fish.shimano.com/ja-JP/content/beginners/fishingstyle/lurefishing/egging/index.html), [Daiwa](https://www.daiwa.com/jp/beginner/place/eging)
- Apps de egging: [EGINGCAST](https://apps.apple.com/be/app/egingcast/id6476617665), [EGINQUEST](https://m-s-y.com/app/review/eginquest-squid-fishing/)
