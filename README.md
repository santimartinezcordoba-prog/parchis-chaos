# Parchís Chaos

Videojuego de estrategia y azar para navegador. La especificación de Parchís Chaos 1.0 define el alcance y las reglas. Las salas por código permiten compartir el tablero, las tiradas y los movimientos. La sesión 6 incorpora bots, reloj, reconexión, relevo del anfitrión y clasificación, además de las diez clases de casilla, ocho objetos y cuatro eventos. La partida local contra tres bots sigue disponible sin credenciales.

## Jugar en local

Usa Node 24 (también es compatible Node 22.13 o posterior de esa rama) y un navegador con WebGL 2. La partida local funciona sin credenciales.

```sh
npm ci
npm run dev
```

Abre la URL que imprime Vite y pulsa **Jugar contra IA**. Para actualizar un clon existente a la rama de la sesión 6, guarda primero cualquier cambio local y ejecuta estos comandos desde el repositorio.

```sh
git fetch origin --tags
git switch sesion-06-vestibulo
git pull --ff-only
npm ci
npm run dev
```

1. Juegas con rojo. Pulsa **Tirar dado**, toca el dado 3D o usa **Espacio**.
2. Elige una ficha iluminada en el tablero o en el panel. Con un 5 puedes sacar una ficha de casa.
3. Pulsa la casilla de destino resaltada o **Mover ficha**. Dispones de 30 segundos para decidir en cada fase. En caso de vencimiento, el juego tira o elige la primera ficha válida por id.
4. Si tienes un objeto, puedes usarlo antes de tirar. Pulsa **Usar**, elige los objetivos en el panel o el tablero y confirma. Si usas el dado trucado, elige entre sus dos resultados.

Cada quinta ronda y al caer en Caos se sortea un evento global. Consulta [las reglas completas y los objetos](docs/reglas.md).

Un seis concede como máximo una tirada extra por turno base. En seguros se puede compartir espacio. Termina con el número exacto y gana al llevar tus cuatro fichas a la meta.

Arrastra para girar y usa la rueda o una pinza para cambiar el zoom. **Cenital** alterna la vista superior, **Recentrar** o **R** recuperan la perspectiva inicial y **Diagnóstico** o **F3** abren los contadores de render.

## Probar las salas en red

1. Ejecuta `supabase start` con Docker y la CLI de Supabase. El proyecto incluye cuatro migraciones y habilita Auth anónima para el entorno local. Si ya tienes una instancia local, aplica las migraciones pendientes, incluida `20261218190000_chaos_actions.sql`, con `supabase migration up --local`.
2. Copia `.env.example` a `.env.local`. Completa `VITE_SUPABASE_URL` con la URL de API y `VITE_SUPABASE_PUBLISHABLE_KEY` con la clave publicable o `anon`, disponibles en `supabase status`. El cliente usa exclusivamente una clave pública.
3. Arranca Vite. Crea una sala de 2, 3 o 4 plazas en un perfil del navegador. En otro perfil o contexto privado, abre la misma aplicación y escribe el código. El anfitrión puede añadir o quitar bots. Con al menos dos plazas ocupadas y todas las personas conectadas y listas, el anfitrión puede pulsar **Iniciar partida**.
4. El color en turno tiene 30 segundos para tirar y otros 30 para mover. Usar un objeto mantiene el plazo de tirada. El dado trucado abre una fase de elección con 30 segundos propios. Al vencer el plazo, el anfitrión aplica la decisión automática del motor.
5. Recarga para recuperar la partida en la misma pestaña. En una pestaña nueva, usa el código con el mismo perfil. Si sale el anfitrión, el miembro conectado más antiguo toma el relevo. Cuando todos salen, la siguiente conexión reanuda la partida.
6. Al terminar, cada perfil guarda su resultado. Si estabas desconectado, vuelve a entrar con tu código. **Ver clasificación** muestra victorias, partidas y fichas en meta por alias.

Para ejecutar la prueba con dos contextos de navegador, carga las dos variables públicas de `.env.local` en el proceso de Playwright.

```sh
node --env-file=.env.local node_modules/@playwright/test/cli.js test tests/e2e/online.spec.ts
node --env-file=.env.local --import tsx --test tests/integration/network-match.test.ts
```

La segunda orden ejecuta una partida por Realtime con dos identidades y un bot. También prueba la transferencia de una acción pendiente y el cambio de anfitrión durante la elección del dado trucado. Usa una instancia de prueba aislada porque crea usuarios anónimos, salas y resultados reales. La partida tarda varios minutos.

`CHAOS_NET_CAPTURE_DIR` permite guardar una captura de cada contexto. En la prueba local de dado trucado, `CHAOS_DICE_CAPTURE` acepta la ruta de un archivo PNG. El entorno de prueba debe tener aplicadas las migraciones. La suite local sigue disponible sin la configuración de Supabase.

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
- `src/app/` controla menú, cuenta atrás, reloj, HUD y entrada.
- `src/net/` gestiona Auth anónima, RPC, Realtime y el anfitrión.
- `supabase/migrations/` contiene las tablas y su acceso por membresía y autoridad.
- `src/main.ts` inicia la aplicación y conecta el bucle, los controles de cámara y el diagnóstico.

En desarrollo, una URL como `/?seed=3` reproduce la secuencia del dado. `window.chaos.snapshot()` devuelve una copia del estado y las métricas. `window.chaos.adelantar(ms)` avanza el reloj virtual, los vencimientos y las animaciones. `window.chaos.dispatch(action)` aplica las mismas acciones validadas que el HUD.

## Documentación y créditos

- [Diseño en una página](docs/diseno.md)
- [Protocolo de red](docs/red.md)
- [Reglas, casillas, objetos y eventos](docs/reglas.md)
- [Elección del dado trucado](docs/evidencias/sesion-06-dado.png)
- [Simulación de la sesión 6](docs/evidencias/sesion-06-simulacion.json) · [Detalle de 1.000 partidas](docs/evidencias/sesion-06-simulacion.csv)
- [Informe de la sesión 6](docs/sesiones/06.md)
- [Informe de la sesión 5](docs/sesiones/05.md)
- [Captura del anfitrión](docs/evidencias/sesion-05-anfitrion.png)
- [Captura del invitado](docs/evidencias/sesion-05-invitado.png)
- [Informe de la sesión 4](docs/sesiones/04.md)
- [Captura de la partida](docs/evidencias/sesion-04.png)
- [Captura de resultados](docs/evidencias/sesion-04-final.png)
- [Resumen de 1.000 partidas](docs/evidencias/sesion-04-simulacion.json)
- [Informe de la sesión 3](docs/sesiones/03.md)

Las mallas, texturas e iconos se generan en código. Three.js utiliza la licencia MIT y Rapier la licencia Apache 2.0. Los avisos de licencia se distribuyen con cada paquete npm. [Three.js](https://github.com/mrdoob/three.js/blob/dev/LICENSE) · [Rapier](https://github.com/dimforge/rapier/blob/master/LICENSE)
