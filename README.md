# Parchís Chaos

Videojuego de estrategia y azar para navegador. El alcance y las reglas proceden de la especificación de Parchís Chaos 1.0. La sesión 1 entrega un prototipo Three.js con un cubo sobre una rejilla, cámara en perspectiva, luces, sombra, animación y diagnóstico en español.

## Ejecutar la sesión 1

Usa Node 24 (también es compatible Node 22.13 o posterior de esa rama) y un navegador con WebGL 2. La escena funciona en local sin credenciales.

```sh
npm ci
npm run dev
```

Abre la URL que imprime Vite. Pulsa **F3** o **Diagnóstico** para alternar el panel de render. El visor se ajusta al tamaño de la ventana.

## Verificar

```sh
npm run typecheck
npm run lint
npm test
npm run build
npm run preview
```

Para las pruebas de navegador y la captura instala Chromium de Playwright una vez.

```sh
npx playwright install chromium
npm run test:e2e
npm run capture
```

Si ya tienes Chromium, puedes proporcionar su ruta mediante `CHAOS_CHROMIUM_PATH` en los dos últimos comandos. `npm run capture -- ruta.png` permite cambiar el destino de la captura.

## Arquitectura

- `src/app/` controla el tiempo de presentación y admite el reloj virtual.
- `src/render/` construye la escena y dibuja el fotograma que le pide la aplicación.
- `src/main.ts` conecta el bucle, los controles y el diagnóstico.
- Las reglas puras y el transporte se incorporan en las sesiones que corresponden a su alcance. El diseño mantiene la lógica, los gráficos y la red independientes.

En desarrollo, `window.chaos.snapshot()` devuelve la rotación, el reloj y las métricas de render. La primera llamada a `window.chaos.adelantar(ms)` activa el reloj virtual y suma el intervalo indicado al tiempo actual. Los fotogramas siguen dibujándose con ese tiempo hasta el siguiente avance. Recarga para recuperar el reloj real.

## Documentación y créditos

- [Diseño en una página](docs/diseno.md)
- [Protocolo de red previsto](docs/red.md)
- [Informe de la sesión 1](docs/sesiones/01.md)
- [Captura headless de la escena](docs/evidencias/sesion-01.png)

El cubo, su textura y la rejilla se generan en código. La escena utiliza Three.js bajo licencia MIT. Los avisos de licencia de cada dependencia se distribuyen con su paquete npm. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE)
