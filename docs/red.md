# Protocolo de red y migración de anfitrión

Diseño para las sesiones 5 y 6 a partir de las páginas 07–08 de la especificación 1.0. La implementación comienza tras validar una partida local completa.

## Implementación de la sesión 5

La primera entrega de red crea salas de 2 a 4 plazas con Auth anónima. La plaza 0 pertenece al anfitrión inicial. La vista compartida se activa automáticamente al llenarse la sala. El anfitrión procesa las intenciones `ROLL` y `MOVE` con el motor de reglas local. El flujo de turnos por red todavía carece de reloj propio y de uso de objetos desde el cliente. La sesión 6 añadirá el ciclo completo del vestíbulo, los plazos, la reconexión, la migración y los resultados persistentes.

La migración `20261204170000_rooms.sql` restringe lectura por membresía y canaliza las escrituras mediante RPC. Una solicitud pendiente por revisión y un id único evitan el doble envío. La confirmación del anfitrión comprueba la revisión vigente y guarda estado, eventos y confirmación juntos en Postgres. La época permanece fija en esta sesión. El cliente recibe notificaciones filtradas de Supabase Realtime y lee el estado persistido. Si ve un salto en revisiones, coloca las fichas directamente en el snapshot más reciente.

## Autoridad e identidad

Supabase Auth proporciona un UID anónimo persistente. El anfitrión ejecuta el mismo motor puro que el modo local. Supabase Realtime distribuye cambios y Postgres conserva los datos y comprueba la identidad, pertenencia, rol y versión de quien escribe. El anfitrión es de confianza para las reglas. Un anfitrión modificado puede manipular la partida.

Cada sala tiene un código aleatorio seguro de cuatro letras A–Z, con unicidad en la base de datos y reintento por colisión. Hay entre dos y cuatro plazas. Solo el anfitrión añade o quita bots e inicia cuando hay al menos dos plazas activas y todas las personas están listas. Una partida empezada admite reconexiones al UID de una plaza previa.

| Tabla | Datos previstos |
| --- | --- |
| `rooms` | `id`, `code`, `status`, `host_uid`, `epoch`, `revision`, `snapshot`, `updated_at`, `deadline_at` |
| `room_members` | `room_id`, `uid`, `seat`, `joined_at`, `ready`, `connected`, `last_seen` |
| `actions` | `room_id`, `action_id`, `actor_uid`, `base_revision`, `epoch`, `payload`, `status` |
| `results` | `match_id`, `room_id`, `uid`, `seat`, `won`, `finished`, `created_at` |

Los bots carecen de UID y de resultados personales.

## Mensajes y escritura

| Mensaje | Campos y semántica |
| --- | --- |
| `ACTION` | `{ actionId, roomId, epoch, baseRevision, payload }`. El cliente solicita una acción y la RPC deriva la identidad de `auth.uid()`. |
| `STATE` | `{ roomId, epoch, revision, snapshot, events, ackActionId }`. Notifica el estado persistido, los eventos y la acción confirmada. |
| `PRESENCE` | Presencia y heartbeat de cada persona. Frecuencia de 3 s. |
| `HOST_CHANGED` | Avisa un cambio de autoridad. El cliente recupera el anfitrión y la época vigentes de la sala. |

1. La RPC valida la pertenencia y registra la solicitud. El cliente envía únicamente su intención, como tirar o mover una ficha. El motor calcula el dado, las posiciones y el ganador.
2. El anfitrión procesa una solicitud cada vez. Valida actor, fase y turno y aplica la transición pura. Las acciones repetidas, inválidas o con revisión obsoleta se rechazan sin avanzar el RNG.
3. Una transacción comprueba la época y la revisión esperadas antes de guardar snapshot, eventos y confirmación de la acción. Realtime notifica el cambio. Ante un salto de revisión, se recupera el snapshot de Postgres.
4. Cada fase interactiva tiene un plazo de 30 s persistido por el servidor. El anfitrión aplica `TIMEOUT` al vencer. Las animaciones se derivan de los eventos y se reconcilian con el snapshot si llegan tarde. El heartbeat conserva la revisión.

## Migración y reconexión

Se considera desconectado a quien lleve 12 s sin heartbeat. Frente a la salida o desconexión del anfitrión, una RPC transaccional elige al humano conectado con menor `joined_at` y desempata por plaza. Incrementa `epoch` y conserva snapshot, RNG, revisión y plazo. El anfitrión anterior pierde permiso de escritura. Si ya no queda nadie conectado, la sala queda suspendida hasta una reconexión.

El anfitrión nuevo recupera el estado persistido y procesa una acción pendiente que siga siendo válida o el vencimiento del plazo. El plazo permite que sigan avanzando los turnos de jugadores ausentes. Si vuelven con el mismo UID, recuperan su plaza.

## Permisos y resultados

RLS limita la lectura a los miembros. Las escrituras de plazas y snapshots pasan por RPC, con comprobación de UID, membresía, rol, estado, época y revisión según la operación. Cada humano registra exclusivamente el resultado de su UID, derivado del snapshot final y con unicidad por `match_id, uid`. El ranking expone agregados sin UID. En el frontend se usa la clave pública de Supabase. La clave `service_role` queda fuera del cliente y del repositorio.
