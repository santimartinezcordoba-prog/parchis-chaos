# Parchís Chaos

Videojuego de estrategia y azar para navegador. El alcance y las reglas proceden de la especificación de Parchís Chaos 1.0. En la sesión 3 puedes controlar los cuatro colores en el mismo navegador, tirar el dado, seleccionar una ficha 3D y verla avanzar por el tablero.

## Ejecutar la sesión 3

Usa Node 24 (también es compatible Node 22.13 o posterior de esa rama) y un navegador con WebGL 2. La escena funciona en local sin credenciales.

```sh
npm ci
npm run dev
```

Abre la URL que imprime Vite. Si ya tienes un clon, `git pull --ff-only` actualiza la rama.

1. Pulsa **Tirar dado**, toca el dado 3D o usa **Espacio**.
2. Elige una ficha iluminada en el tablero o en el panel. Con un 5 puedes sacar una ficha de casa si su salida está libre.
3. Pulsa la casilla de destino resaltada o **Mover ficha**. El turno pasa al siguiente color después de resolver el movimiento o cuando la tirada se queda sin acciones válidas.

Arrastra para girar y usa la rueda o el gesto de pinza para cambiar el zoom. **Cenital** alterna la vista superior, **Recentrar** o **R** recuperan la perspectiva inicial y **Diagnóstico** o **F3** abren los contadores de render.

Esta entrega practica el movimiento básico y la llegada exacta a meta. Los destinos ocupados quedan bloqueados en el prototipo. Las capturas, los seguros, los efectos y la victoria se activan en la sesión 4.

## Verificar

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run preview
```

Instala Chromium de Playwright una vez para las pruebas de navegador y las capturas.

```sh
npx playwright install chromium
npm run test:e2e
npm run capture
npm run capture -- --cenital
```

Si ya tienes Chromium, proporciona su ruta mediante `CHAOS_CHROMIUM_PATH` en los comandos de pruebas de navegador y captura. `npm run capture -- ruta.png` permite cambiar el destino de la captura.

## Arquitectura

- `src/core/` contiene las coordenadas del tablero, el estado serializable, la semilla del dado y las transiciones puras.
- `src/render/` construye la plataforma, las fichas, el dado, la cámara y la animación de los eventos.
- `src/app/` conecta el motor con la selección, el HUD y el reloj.
- `src/main.ts` inicia la aplicación y conecta el bucle, los controles de cámara y el diagnóstico.

En desarrollo, una URL como `/?seed=3` reproduce la secuencia del dado. `window.chaos.snapshot()` devuelve una copia del estado y las métricas de render. `window.chaos.adelantar(ms)` activa el reloj virtual y avanza la animación. `window.chaos.dispatch(action)` aplica las mismas acciones validadas que el HUD. Recarga para recuperar el reloj real.

## Documentación y créditos

- [Diseño en una página](docs/diseno.md)
- [Protocolo de red previsto](docs/red.md)
- [Informe de la sesión 3](docs/sesiones/03.md)
- [Selección de ficha en perspectiva](docs/evidencias/sesion-03.png)
- [Selección de ficha en vista cenital](docs/evidencias/sesion-03-cenital.png)
- [Informe de la sesión 2](docs/sesiones/02.md)
- [Informe de la sesión 1](docs/sesiones/01.md)

Las mallas, texturas e iconos se generan en código. La escena utiliza Three.js bajo licencia MIT. Los avisos de licencia de cada dependencia se distribuyen con su paquete npm. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
