# Egi Master

Juego de pesca de cefalópodos del Mediterráneo (egging) para móvil. Web primero, con la puerta abierta a Android/iOS (Capacitor).

> El nombre es provisional: se cambia **solo** en `game.config.json` (título, pantalla de inicio, manifiesto PWA y nombre del mentor).

**Jugar:** https://mohasb.github.io/egi-master/ (mejor en el móvil; en iPhone, Compartir → «Añadir a pantalla de inicio» para pantalla completa). Cada push a `main` se publica solo con GitHub Actions.

## Arrancar

```bash
npm install
npm run dev          # http://localhost:5173 (en el ordenador: controles táctiles/ratón)
npm run dev:movil    # HTTPS en la red local, para probar en el móvil con el acelerómetro
npm test             # tests de la simulación (física, calamares, pelea, reputación)
npm run build        # versión de producción en dist/
```

**Probar en el móvil:** `npm run dev:movil`, abre en el móvil la URL `https://<ip-del-pc>:5173` (misma wifi) y acepta el aviso del certificado. El sensor de movimiento **solo funciona con HTTPS**; en iPhone además pide permiso al pulsar «Empezar a pescar».

Añadiendo `?debug` a la URL tienes el juego en la consola como `window.game`.

## Qué incluye la v1.0

- **Pesca desde costa**: el Puerto de las Farolas (31 puestos), la Cala de la Posidonia y la Punta de las Rocas, con egging completo, pelea, Kraken, basura del fondo, fondo por experiencia y condiciones reales (viento, corriente, luna, temporada).
- **Pesca en barco** con el llaüt: a fondo, a lance y al curri; moverse hacia delante o hacia atrás mientras se pesca y foco que atrae a los calamares a la vista bajo el casco; dobletes y tripletes con el montaje de varias jibioneras; sepia y pulpo; rivales, choques, imprevistos y tormentas; astillero y encargos del puerto.
- **Cocina del Capitán**: recetas desde la ficha de captura, efecto «barriga llena» y plato del día.
- **Tripulación**: clanes, amigos y chat (grupo cerrado de jugadores).
- **Torneos** semanales online y contra bots.
- **Retos del día** con cofre y racha, **Logros**, **Personalizar** el pescador y **Perfil** con clasificación.
- **Arcade**: cuatro minijuegos (esquivar la tinta, carrera de calamares, clavada de reflejos y limpiar el puerto) con récords y doblones.
- **Mi zona**: el tiempo real de tu costa (Open-Meteo) con el índice de calamar y las mejores horas.
- **Buzón** con las cartas del Capitán Tintanegra y regalo de bienvenida.
- **Cuenta en la nube** (común con Pocopescas), español e inglés, vertical y apaisado, instalable como app.

## Detalle de la pesca desde costa

- Puerto (dársena con farolas), ciclo día/noche real según la fecha: sol, luna con su fase, estrellas, nubes de bolas suaves que van con el viento, faros con destello y halo, un barco de pesca que entra a puerto, amarra y vuelve a salir, barcas meciéndose, lisas que saltan y vecinos que pescan de verdad (lanzan, dejan caer, recogen a tirones, clavan, sacan el calamar y a ratos se sientan).
- **Portada y menú principal**: la portada es también la pantalla de carga. Título arriba, la pesca desde costa en directo en la mitad de arriba y la barca navegando en la de abajo (en apaisado, izquierda y derecha), separadas por una línea; cada mitad aparece cuando su escena está lista y «¡A Pescar!» se activa al terminar. La primera vez pregunta cómo jugar (con movimiento o táctil, mano y modo) y luego lleva al **menú principal**: pescar desde costa, pescar en barco, caja, tienda, cuaderno y ajustes. Desde el menú de la partida se vuelve al menú principal.
- **Pesca en barco**: se abre un trozo de costa (pueblo, puerto, faro, calas y rocas) y se lleva el llaüt con un joystick (WASD en PC). La **sonda** dibuja el fondo y las manchas de calamar; hay mapa con la posición.
- **Gráficos renovados**: cielo reflejado en los materiales, sombras, postproceso (antialias, tono ACES y, en calidad alta, bloom, nitidez, viñeta y color), texturas PBR generadas por código, mar con reflejos, brillo y espuma en la orilla, farolas de cuello de cisne, faros detallados y cascos de barco modelados. El pescador tiene cuerpo, cara y ropa de formas suaves; la caña lleva anillas, porta-carrete y un carrete detallado, y hay caja-asiento «TINTANEGRA», cubo, bandeja y móvil nuevos, además de calamar y jibioneras rehechos.
- **Rendimiento** (sin bajar gráficos): rocas, piedras, matorral y posidonia como *thin instances* (una llamada de dibujo por grupo); piezas fijas del puerto, nubes y barcas unidas por material; sombras recortadas por cascada y sin piezas diminutas; los vecinos que no se ven no recalculan su cuerpo; piezas pequeñas de los pescadores lejanos no se dibujan; el reflejo del cielo solo se recaptura cuando cambia; texturas procedurales calculadas en *web workers*; resolución dinámica si un móvil no llega a ~45 fps. Medido en una GPU integrada a resolución de iPhone: de ~15 a ~32 fps pescando y de ~18 a ~13 s de carga (≈8 s con la caché de shaders).
- **Mapa de la costa**: el Puerto de las Farolas (con sus 31 puestos), la **Cala de la Posidonia** (resguardada, praderas de posidonia) y la **Punta de las Rocas** (expuesta, mucho fondo y calamares más grandes), cada una con su escenario.
- **Agua transparente**: de día se ven el fondo, las piedras grandes a lo lejos, las praderas de posidonia y bancos de peces que pasan por delante. Cuando la jibionera ya está cerca se ve el starlite brillando bajo el agua.
- **Cabos de fondeo**: las boyas del puerto tienen su cabo hasta el fondo; si la jibionera pasa por ahí, se lía (también se ven en el visor).
- **Corrientes** que cambian de fuerza y sentido a lo largo del día: arrastran la jibionera, se ven vetas y una línea de espuma en el agua y las gaviotas la siguen y se lanzan a por el pasto. El visor indica hacia dónde tira.
- **Indicadores de viento**: bandera negra en una barca fondeada (con la proa al viento), banderín en una boya y manga de viento en la escollera.
- Condiciones que **no se eligen**: viento típico del Mediterráneo (levante, poniente, tramontana...), nubes, claridad del agua (se enturbia tras un temporal), luna y temporada.
- Egging completo: lance, cuenta de hundimiento según el modelo de jibionera, tirones (movimiento del móvil o deslizar), hilo suelto, caída libre o en tensión, recogida lineal (si es demasiado rápida el calamar no puede atacar).
- Picada con vibración (Android) o aviso visual y sonoro, clavada y pelea: en el carrete sale una **franja verde de velocidad** que se mueve según lo que haga el calamar. Por debajo, el hilo se afloja y se suelta (la jibionera no tiene muerte); por encima, se raja. Cuando estira (arrancada) la franja baja: hay que parar o abrir el freno.
- Con sensores de movimiento no hay botón de Tirón (se da con el móvil).
- Pantalla de carga con pasos ("Preparando jibioneras...") y consejos de pesca del mentor.
- Starlite en el nudo trenzado-fluoro: si lanzas con el nudo dentro de las anillas puedes perder la jibionera.
- Juego a pantalla completa con todo superpuesto: datos arriba, **un solo visor** (vista submarina + perfil de fondo tipo sonda) abajo a la izquierda (tócalo para ampliarlo) y controles abajo a la derecha.
- **Se juega con una mano**: un **carrete simulado** que gira mientras lo mantienes pulsado (al soltar se para). Sin soltar, deslizar arriba o abajo sube o baja la velocidad, que se recuerda para la próxima vez; por debajo de cero gira al revés y suelta hilo. El **freno** solo existe en Realista (deslizador vertical junto al carrete); en Arcade se ajusta solo. Botón para **cambiar los controles de lado** en la propia pantalla.
- **Elegir sitio**: al empezar (y con el botón «Cambiar sitio») se abre una **vista aérea de todo el puerto**: el muelle y los dos espigones (faro verde y faro rojo), con puestos por dentro (dársena), por fuera (mar abierto) y en las puntas. Se ven la corriente animada, el viento, las piedras, los vecinos y el pasto. La misma corriente y el mismo viento afectan distinto a cada puesto: si la corriente empuja el agua hacia tu orilla trae el pasto, el viento de cara acorta los lances, de noche las farolas del muelle juntan el pasto, en las puntas pasa calamar con corriente y fuera hay más fondo y piezas más grandes. Cada puesto guarda su propio fondo descubierto. El lance se apunta inclinando el gesto; caer en piedras o cruzar la línea de un vecino resta reputación.
- **Pelea**: barra arriba con una **franja** que se mueve según lo que haga el calamar (viene hacia ti: recoge rápido; se deja traer: ritmo medio; arrancada: casi parar) y el **agarre**, que baja si te sales de la franja y se recupera dentro. En la pelea el carrete nunca suelta hilo: si el calamar tira, cede el freno. La pantalla se limpia (bandas de cine, cámara más cerca, bordes rojos con la tensión).
- **Calamar gigante (jefe)**: de vez en cuando, «El Kraken del puerto» (2,6-3,9 kg): aviso a pantalla completa, pelea larga con nubes de tinta y arrancadas, ficha legendaria y muchos doblones. Mejor con salabre.
- Se puede jugar en **vertical o apaisado**.
- **Español e inglés**: según el idioma del móvil o eligiéndolo en Ajustes.
- **Tutorial guiado**: el mentor señala con una mano el control que toca usar y apaga el resto; corrige al momento (nudo en las anillas, hilo flojo...), al picar **para el tiempo** hasta que claves y el primer calamar está garantizado.
- **Dificultad** (Opciones): Iniciado por defecto (más picadas, más tiempo para clavar, se clava solo más a menudo con el hilo tenso, menos enganches, peleas más cortas) o Realista.
- Pantalla de carga en línea en el HTML: nunca se ve la página sin estilos.
- **Fondo por experiencia**: al llegar a un sitio no sabes nada. El visor solo dibuja la profundidad donde ya ha tocado tu jibionera, las piedras y algueros donde te has enganchado y las marcas de tus capturas. Se guarda por sitio.
- **Enganches**: en fondos mixtos (piedra, posidonia) arrastrar por el fondo puede enrocar la jibionera o llenarla de algas. Aviso de peligro, tirones o soltar hilo para desengancharla y botón para romper si no sale (pierdes la jibionera y algo de reputación).
- Pescador con articulaciones (brazos con IK a la empuñadura y a la manivela), chaleco con bolsillos, bolsa, gorra con frontal que se enciende de noche. Si no haces nada, **se sienta en su caja** y va haciendo cosas: mira el móvil, rebusca en la bandeja de jibioneras o en la bolsa, mira alrededor, se estira o saluda al vecino (que le devuelve el saludo). Cuerpo y chaleco modelados con formas suaves.
- Jibioneras con forma de egi de verdad (tela, lomo, banda reflectante, ojo, plomo, aletas y corona de pinchos) en 3D, en el visor y en el menú.
- Ficha de captura con nombre en latín, peso, manto y normativa; tú decides si te la quedas → **reputación**.
- **Doblones** de pirata: se ganan con cada captura (más si es grande; soltar las pequeñas también paga) y sacando basura. **Caja de jibioneras** con unidades: si la pierdes (enrocada, bajo roto, nudo en las anillas) se gasta una. **Tienda** del puerto: inicio 40, estándar 180 y premium 1.500 doblones. Si te quedas sin nada, el capitán te presta una.
- **Basura del fondo**: arrastrando por el fondo puede salir una bota, una lata, una botella, una bolsa o una defensa de barca. Pesa pero no tira; al contenedor, con doblones y reputación.
- **La captura se ve al sacarla**: chapotea junto al muelle, sube colgando de la caña a pulso o dentro del salabre.
- **Cuaderno con láminas** dibujadas de cada especie que has sacado (y de la basura en su ficha).
- Marcas reales de jibioneras (Yamashita, Shimano, Daiwa, DTD, Yo-Zuri, Duel, DUO, Tsuriken...), líneas, bajos, largo de bajo y color de starlite.
- Tutorial con el mentor y consejos según lo que haces. Música chill y sonido ambiente generados por código.
- Cámara en tercera o primera persona. Guardado local.

## Estructura

```
game.config.json        nombre del juego y del mentor
src/data/               especies (latín, normativa) y material (marcas, hundimiento...)
src/sim/                simulación pura, sin gráficos (testeada)
src/input/              acelerómetro con calibración, deslizador del carrete y deslizar
src/render/             Babylon.js (mundo 3D, pescador, env/ texturas y formas) y canvas 2D (visor)
src/boat/               modo barco (motor propio: costa, barca, sonda, HUD); prueba aislada en /src/boat/dev.html
src/audio/              sonido procedural (Web Audio)
src/ui/                 HUD, mentor/tutorial, menús
```

## Marcas reales

El juego es de uso interno en el grupo. Para publicarlo sin marcas reales: `USE_BRAND_ALIASES = true` en `src/data/tackle.ts` (ya hay alias preparados).

## Valores a revisar con el grupo

Velocidades de hundimiento, pesos y «atracción» de cada jibionera, tallas y normativa (`src/data/`), y la frecuencia de picadas (`src/sim/squid.ts`). Son aproximaciones.

## Más adelante

- Más sitios de costa (Playa Larga) y que el mentor avise si hay sitios mejores.
- App con Capacitor (vibración nativa en iPhone).
- Pescar juntos en la misma escena (desde costa o en barco) con marcador en tiempo real.
