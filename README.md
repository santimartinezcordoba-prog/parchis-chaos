# Parchís Chaos

Videojuego de estrategia y azar para navegador. La especificación de Parchís Chaos 1.0 define el alcance y las reglas. La sesión 4 completa el primer hito jugable, una partida local de un jugador contra tres bots en un tablero 3D.

## Jugar

Usa Node 24 (también es compatible Node 22.13 o posterior de esa rama) y un navegador con WebGL 2. La partida local funciona sin credenciales.

```sh
npm ci
npm run dev
```

Abre la URL que imprime Vite y pulsa **Jugar contra IA**. Si ya tienes un clon, actualiza con `git pull --ff-only` e instala las dependencias con `npm ci`.

1. Juegas con rojo. Pulsa **Tirar dado**, toca el dado 3D o usa **Espacio**.
2. Elige una ficha iluminada en el tablero o en el panel. Con un 5 puedes sacar una ficha de casa.
3. Pulsa la casilla de destino resaltada o **Mover ficha**. Dispones de 30 segundos para decidir en cada fase. En caso de vencimiento, el juego tira o elige la primera ficha válida por id.
4. Si tienes un objeto, puedes usarlo antes de tirar. Selecciona la ficha para el escudo o la casilla para la bomba portátil y confirma.

Un seis concede como máximo una tirada extra por turno base. En seguros se puede compartir espacio. Termina con el número exacto y gana al llevar tus cuatro fichas a la meta.

Arrastra para girar y usa la rueda o una pinza para cambiar el zoom. **Cenital** alterna la vista superior, **Recentrar** o **R** recuperan la perspectiva inicial y **Diagnóstico** o **F3** abren los contadores de render.

## Verificar

```sh
npm run lint
npm test
npm run build
npm run preview
npm run simulate -- --games=1000 --seed=42
```

La simulación ejecuta cuatro bots sin renderizado ni pausas. Escribe el detalle en CSV y un resumen JSON bajo `test-results/simulation/`. El argumento `--out=ruta/base` cambia la ruta de ambos archivos.

Instala Chromium de Playwright una vez para las pruebas de navegador y las capturas.

```sh
npx playwright install chromium
npm run test:e2e
npm run capture
npm run capture -- --final
```

Si ya tienes Chromium, proporciona su ruta mediante `CHAOS_CHROMIUM_PATH`. La captura admite una ruta de salida y la opción `--cenital`.

## Arquitectura

- `src/core/` resuelve estado, reglas, RNG y decisiones de los bots. El simulador comparte ese motor.
- `src/render/` muestra eventos y estado. Rapier simula el dado y su bandeja, y la escena orienta la cara según el valor del motor.
- `src/app/` controla menú, cuenta atrás, reloj de turnos, HUD y entrada local.
- `src/main.ts` inicia la aplicación y conecta el bucle, los controles de cámara y el diagnóstico.

En desarrollo, una URL como `/?seed=3` reproduce la secuencia del dado. `window.chaos.snapshot()` devuelve una copia del estado y las métricas. `window.chaos.adelantar(ms)` avanza el reloj virtual, los vencimientos y las animaciones. `window.chaos.dispatch(action)` aplica las mismas acciones validadas que el HUD.

## Documentación y créditos

- [Diseño en una página](docs/diseno.md)
- [Protocolo de red previsto](docs/red.md)
- [Informe de la sesión 4](docs/sesiones/04.md)
- [Captura de la partida](docs/evidencias/sesion-04.png)
- [Captura de resultados](docs/evidencias/sesion-04-final.png)
- [Resumen de 1.000 partidas](docs/evidencias/sesion-04-simulacion.json)
- [Informe de la sesión 3](docs/sesiones/03.md)

Las mallas, texturas e iconos se generan en código. Three.js utiliza la licencia MIT y Rapier la licencia Apache 2.0. Los avisos de licencia se distribuyen con cada paquete npm. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE) · [Rapier](https://github.com/dimforge/rapier/blob/master/LICENSE)
