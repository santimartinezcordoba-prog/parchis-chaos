# Parchís Chaos

Videojuego de estrategia y azar para navegador. El alcance y las reglas proceden de la especificación de Parchís Chaos 1.0. La sesión 2 entrega el tablero 3D con las 68 casillas comunes numeradas, cuatro casas, cuatro corredores de siete casillas y una meta central.

## Ejecutar la sesión 2

Usa Node 24 (también es compatible Node 22.13 o posterior de esa rama) y un navegador con WebGL 2. La escena funciona en local sin credenciales.

```sh
npm ci
npm run dev
```

Abre la URL que imprime Vite. Arrastra para girar y usa la rueda o el gesto de pinza para cambiar el zoom. **Cenital** alterna la vista superior, **Recentrar** o **R** recuperan la perspectiva inicial y **Diagnóstico** o **F3** abren los contadores de render.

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

Si ya tienes Chromium, puedes proporcionar su ruta mediante `CHAOS_CHROMIUM_PATH` en los comandos de pruebas de navegador y captura. `npm run capture -- ruta.png` permite cambiar el destino de la captura.

## Arquitectura

- `src/core/board.ts` contiene las coordenadas del tablero y el mapeo puro entre progreso e índice global.
- `src/render/` construye la plataforma, las mallas, las texturas pixeladas, las luces y la cámara.
- `src/app/` controla el reloj y construye la leyenda tomando los índices del mapa.
- `src/main.ts` conecta el bucle, los controles de cámara y el diagnóstico.

En desarrollo, `window.chaos.snapshot()` devuelve la cámara, la cantidad de nodos, el reloj y las métricas de render. `window.chaos.adelantar(ms)` activa el reloj virtual y suma el intervalo al tiempo actual. Recarga para recuperar el reloj real.

## Documentación y créditos

- [Diseño en una página](docs/diseno.md)
- [Protocolo de red previsto](docs/red.md)
- [Informe de la sesión 2](docs/sesiones/02.md)
- [Captura en perspectiva con F3](docs/evidencias/sesion-02.png)
- [Captura cenital](docs/evidencias/sesion-02-cenital.png)
- [Informe de la sesión 1](docs/sesiones/01.md)

Las mallas, texturas e iconos se generan en código. La escena utiliza Three.js bajo licencia MIT. Los avisos de licencia de cada dependencia se distribuyen con su paquete npm. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
