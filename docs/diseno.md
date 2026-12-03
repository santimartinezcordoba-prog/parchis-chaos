# Parchís Chaos · Diseño en una página

Fuente de alcance: página 01 de la especificación 1.0. Las páginas 02–11 definen las reglas exactas y el calendario de implementación.

## Premisa

De dos a cuatro jugadores compiten por llevar sus cuatro fichas desde casa hasta la meta central. El dado y las capturas conservan la identidad del parchís. Bombas, portales, objetos y eventos obligan a elegir qué ficha mover y cuándo arriesgarse. Gana quien termina las cuatro fichas.

## Hito jugable al cierre de la sesión 4

Un tablero 3D con cuatro colores y cuatro fichas por jugador. Una persona completa una partida local contra tres bots. El juego incluye dado, salida, capturas, meta y seguros, además de bombas, portales, cajas, trampas, escudo y bomba portátil. La partida tiene inicio y final.

## Versión 1.0 al cierre de la sesión 8

Entre dos y cuatro plazas de humanos o bots. Salas por código, sincronización y migración de anfitrión. Diez tipos de casilla contando la normal y el seguro, ocho objetos y cuatro eventos. Sonido, ajustes, ayuda, ranking, pruebas y despliegue.

## Límites

Un solo tablero. Quedan fuera las partidas de cinco a ocho jugadores, personajes con estadísticas, habilidades por color, campaña, chat, cuentas sociales, tienda, matchmaking público, IA avanzada, juego móvil nativo, servidor dedicado de juego, físicas que determinen las reglas y editor de mapas.

## Tecnología y experiencia

Vite, TypeScript estricto, Three.js, Rapier para la animación del dado, Supabase Realtime/Postgres, Vitest y Playwright. Dirección artística de parque de atracciones en miniatura, con juguetes low-poly, texturas pixeladas, contornos definidos y símbolos propios para los cuatro colores. Textos en español. Controles por ratón, teclado y tacto.

El objetivo de 20–45 minutos por partida es una hipótesis. Se contrastará con simulaciones y partidas reales. Los cambios de balance requieren pruebas, documentación y aprobación del alumno.
