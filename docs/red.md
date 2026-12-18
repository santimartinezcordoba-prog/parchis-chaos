# Protocolo de red y migración de anfitrión

Contrato de red de las sesiones 5 y 6 a partir de las páginas 07–08 de la especificación 1.0.

## Implementación de la sesión 6

Las migraciones se aplican en orden. `20261218170000_lobby.sql` establece el vestíbulo y `20261218180000_network_match.sql` añade el ciclo de partida, la presencia y los resultados. El vestíbulo admite plazas libres. Los humanos ocupan los primeros índices, seguidos de los bots reservados en `rooms.bot_count`. Al iniciar, Postgres comprueba el rol y que cada persona esté conectada y lista, valida la composición y fija la capacidad a las plazas ocupadas.

El anfitrión procesa las intenciones `ROLL`, `MOVE`, `CHOOSE_DIE` y `USE_ITEM` con el motor compartido. También ejecuta las decisiones de los bots. Cuando vence el plazo de una persona, aplica `TIMEOUT`. La RPC reserva la confirmación automática al anfitrión y da prioridad a una intención recibida a tiempo. Una acción inválida se rechaza sin alterar el plazo. Usar un objeto conserva el plazo de la tirada mientras la fase siga en `PRE_ROLL`.

La migración `20261218190000_chaos_actions.sql` amplía las solicitudes de objeto. La RPC comprueba el formato de ficha, rival, dirección o casilla y rechaza campos adicionales. El anfitrión contrasta el objetivo con las acciones legales. Los eventos globales y los saltos de turno se resuelven dentro de la transición de la acción que los provoca.

El dado trucado consume dos sorteos en `USE_ITEM`. El estado confirmado contiene ambas opciones, el estado del generador ya avanzado y el plazo de 30 segundos de `ROLL_CHOICE`. El cliente envía `{"type":"CHOOSE_DIE","index":1}` para seleccionar el segundo dado. Solo se acepta el índice 0 o 1. Al vencer se aplica el índice 0. La elección mantiene el generador y actualiza `last_roll` con el resultado elegido.

Al actualizar la instalación, la migración añade campos iniciales de eventos, dirección, dados y saltos a los estados anteriores. Conserva la revisión, el plazo y el generador. Conviene actualizar todos los navegadores a la misma versión antes de reanudar una sala.

Cada pestaña conserva el id de sala y el UID en `sessionStorage`. Al recargar, el cliente contrasta el UID con Supabase Auth y lee el estado autorizado. La salida voluntaria durante la partida conserva la plaza y comunica la desconexión. Un perfil que vuelve puede entrar por código. Si nadie envía pulsos, la partida queda sin autoridad efectiva al expirar el último pulso. La RPC evalúa la caducidad en la siguiente llamada y marca la sala suspendida cuando detecta la última salida.

Cada sala corresponde a una única partida. La RPC de resultados calcula la victoria y las fichas terminadas desde el estado final. Un jugador ausente registra su resultado cuando vuelve. La clasificación incluye hasta cien alias aleatorios ordenados por victorias, fichas en meta y menor número de partidas. Cada persona puede reconocer su fila. Los datos individuales solo están disponibles para su titular.

## Implementación de la sesión 5

La primera entrega de red creó salas de 2 a 4 plazas con Auth anónima. La plaza 0 correspondía al anfitrión inicial. En esa versión el tablero se activaba al llenarse la sala y el anfitrión procesaba las intenciones `ROLL` y `MOVE` con el motor local.

La migración `20261204170000_rooms.sql` restringe lectura por membresía y canaliza las escrituras mediante RPC. Una solicitud pendiente por revisión y un id único evitan el doble envío. La confirmación del anfitrión comprueba la revisión vigente y guarda estado, eventos y confirmación juntos en Postgres. En la sesión 5 la época era fija. El cliente recibe notificaciones filtradas de Supabase Realtime y lee el estado persistido. Si ve un salto en revisiones, coloca las fichas directamente en el snapshot más reciente.

## Autoridad e identidad

Supabase Auth proporciona un UID anónimo persistente. El anfitrión ejecuta el mismo motor puro que el modo local. Supabase Realtime distribuye cambios y Postgres conserva los datos y comprueba la identidad, pertenencia, rol y versión de quien escribe. El anfitrión es de confianza para las reglas. Un anfitrión modificado puede manipular la partida.

Cada sala tiene un código aleatorio seguro de cuatro letras A–Z, con unicidad en la base de datos y reintento por colisión. Hay entre dos y cuatro plazas. Solo el anfitrión añade o quita bots e inicia cuando hay al menos dos plazas activas y todas las personas están listas. Una partida empezada admite reconexiones al UID de una plaza previa.

| Tabla | Datos persistidos |
| --- | --- |
| `rooms` | `id`, `code`, `status`, `host_uid`, `epoch`, `revision`, `snapshot`, `capacity`, `bot_count`, `last_roll`, `events`, `ack_action_id`, `started_at`, `updated_at`, `deadline_at` |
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
| `HOST_CHANGED` | Avisa un cambio de autoridad. El cliente recupera el anfitrión y la época vigentes con la notificación de cambio de la fila de sala. |

1. La RPC valida la pertenencia y registra la solicitud. El cliente envía únicamente su intención, como tirar o mover una ficha. El motor calcula el dado, las posiciones y el ganador.
2. El anfitrión procesa una solicitud cada vez. Valida actor, fase y turno y aplica la transición pura. Las acciones repetidas, inválidas o con revisión obsoleta se rechazan sin avanzar el RNG.
3. Una transacción comprueba la época y la revisión esperadas antes de guardar snapshot, eventos y confirmación de la acción. Realtime notifica el cambio. Ante un salto de revisión, se recupera el snapshot de Postgres.
4. Cada fase interactiva tiene un plazo de 30 s persistido por el servidor. El anfitrión aplica `TIMEOUT` al vencer. Las animaciones se derivan de los eventos y se reconcilian con el snapshot si llegan tarde. El heartbeat conserva la revisión.

## Migración y reconexión

Se considera desconectado a quien lleve 12 s sin heartbeat. Frente a la salida o desconexión del anfitrión, una RPC transaccional elige al humano conectado con menor `joined_at` y desempata por plaza. Incrementa `epoch` y conserva snapshot, RNG, revisión y plazo. El anfitrión anterior pierde permiso de escritura. Si ya no queda nadie conectado, la sala queda suspendida hasta una reconexión.

La última tirada se conserva en `last_roll` después del movimiento para restaurar el dado y el color al recargar. La actualización de autoridad reasigna la solicitud pendiente de la revisión actual a la nueva época, con el mismo identificador. El anfitrión nuevo recupera el estado persistido y procesa una acción pendiente que siga siendo válida o el vencimiento del plazo. El plazo permite que sigan avanzando los turnos de jugadores ausentes. Si vuelven con el mismo UID, recuperan su plaza.

## Permisos y resultados

RLS limita la lectura a los miembros. Las escrituras de plazas y snapshots pasan por RPC, con comprobación de UID, membresía, rol, estado, época y revisión según la operación. Cada humano registra exclusivamente el resultado de su UID, derivado del snapshot final y con unicidad por `match_id, uid`. El ranking expone agregados sin UID. En el frontend se usa la clave pública de Supabase. La clave `service_role` queda fuera del cliente y del repositorio.
