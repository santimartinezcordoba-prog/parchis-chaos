# Reglas de Parchís Chaos

Referencia de juego para la sesión 6. La especificación 1.0, páginas 2 a 5, define las reglas. Las partidas locales y las salas usan el mismo motor.

## Objetivo y turnos

Gana quien coloca primero sus cuatro fichas en la meta. Con dos plazas juegan rojo y verde. Con tres juegan rojo, amarillo y verde. Azul ocupa la cuarta plaza. Empieza rojo y se sigue ese orden.

Cada pieza sale de casa con un 5. También se puede elegir mover una ficha activa cinco pasos. El recorrido tiene 68 posiciones comunes y siete privadas. La meta exige llegar exactamente al paso 75. Si ninguna ficha puede avanzar, se consume la tirada. El 6 concede una sola tirada extra por turno, incluso si ninguna ficha se movió. Doble turno comparte ese límite. La victoria es inmediata.

Se puede pasar sobre otras fichas. En un seguro se puede compartir posición. Fuera de seguros, una ficha propia o un rival protegido impiden aterrizar. Si el destino contiene un rival desprotegido, vuelve a casa y pierde sus estados. Cada corredor es privado. Las salidas de rojo, amarillo, verde y azul son las casillas 0, 17, 34 y 51. El progreso personal se cuenta desde la salida del color.

## Casillas

Cada sector ocupa 17 casillas. Suma el desplazamiento de la tabla al índice de la salida de ese sector.

| Desplazamiento | Tipo | Resultado |
| --- | --- | --- |
| 0 y 8 | Seguro | Admite varias fichas y evita capturas, minas y efectos hostiles dirigidos. |
| 3 | Bomba | Retrocede seis pasos hasta un mínimo de cero. |
| 6 | Portal | Avanza cuatro pasos en los sectores rojo y verde, retrocede cuatro en amarillo y azul. Las flechas muestran el sentido vigente. |
| 10 | Caja | Recibe un objeto si hay espacio. |
| 12 en rojo y verde | Intercambio | Permuta posiciones con una ficha rival elegible al azar. |
| 12 en amarillo y azul | Robo | Si tienes espacio, recibe el objeto de un rival elegido al azar entre quienes tienen uno. |
| 13 | Trampa | Bloquea la ficha durante el próximo turno base de su dueño. |
| 15 en rojo y verde | Caos | Activa un evento global inmediato. |
| 15 en amarillo y azul | Escudo | Protege la ficha hasta terminar su siguiente turno base. |
| Resto | Normal | Sin efecto fijo. |

Al aterrizar con el dado se resuelve primero la captura. Si hay una mina neutral o de un rival, explota y sustituye al efecto fijo. La mina propia queda en su sitio y permite el efecto fijo. Los desplazamientos de bomba, mina y portal fijo se limitan al tramo común y se cancelan si el destino es ilegal. Admiten capturas. Los desplazamientos provocados por objetos, casillas o eventos nunca activan otra casilla o mina.

El escudo se consume al bloquear una bomba, una mina o una trampa. Permanece al impedir una captura o un intercambio. Los avances globales y los portales lo respetan. Una ficha atrapada puede desplazarse por un efecto externo. Los turnos extra mantienen la duración de los estados.

## Inventario

Cada jugador puede guardar un objeto y usarlo antes de la tirada normal. Pulsa **Usar**, elige los objetivos y confirma. Puedes cancelar o guardar el objeto para otro turno. Un objetivo inválido conserva el objeto. En la tirada extra solo puedes tirar.

| Objeto | Cómo se usa |
| --- | --- |
| Escudo | Protege una ficha propia del recorrido común que todavía carezca de escudo. |
| Bomba portátil | Coloca una mina de uno a seis pasos por delante de una ficha propia común, sin entrar al corredor. Debe estar vacía, sin mina y fuera de seguro. Sustituye a tu mina anterior. |
| Doble turno | Reserva una tirada extra tras la normal. |
| Intercambio | Elige una ficha propia que pueda moverse y una rival. Ambas deben ocupar casillas comunes fuera de seguros y carecer de escudo. Conservan sus estados al cambiar de posición. |
| Portal portátil | Mueve una ficha propia común desbloqueada cuatro pasos en la dirección elegida. Debe seguir en el anillo. Permite capturar. |
| Dado trucado | Elige entre dos resultados uniformes. Solo cuenta el elegido para mover y repetir por un 6. |
| Imán | Selecciona una ficha rival común sin escudo y fuera de seguro, de uno a seis pasos por delante de una propia. Retrocede dos pasos en su recorrido si sigue en el anillo y el destino está libre o es seguro. |
| Sabotaje | Elige un rival con objeto y vacía su inventario. |

El plazo es de 30 segundos por fase. Si vence antes de tirar, se tira automáticamente. Si vence al elegir dado, cuenta el primero. Si vence al elegir ficha, se mueve la primera legal por identificador.

## Eventos y clasificación durante la partida

Al final de cada quinta ronda, una vez terminadas las tiradas extra y los turnos saltados, se sortea uno de estos cuatro eventos con la misma probabilidad. La casilla Caos usa el mismo sorteo. Ambos pueden ocurrir en el mismo turno.

- **Lluvia de bombas** sustituye las minas neutrales por hasta tres nuevas en casillas comunes libres, sin mina y fuera de seguros. Afectan a cualquier color.
- **Caos de portales** invierte el sentido de los portales fijos hasta la siguiente inversión.
- **Turno robado** marca al líder para que pierda el próximo turno base. Los saltos no se acumulan. El turno saltado cuenta en la ronda y en la caducidad de estados. Si todos empatan en progreso y fichas terminadas, nadie pierde turno.
- **Movimiento global** intenta avanzar dos pasos con cada ficha común, incluso desde un seguro o una trampa. Se procesa por color y número de ficha. Solo se mueve si sigue en el anillo y el destino está libre o es seguro.

Cada ficha en casa vale cero puntos. Una ficha activa vale su progreso más uno y una terminada vale 76. Lidera la mayor suma, con desempate por fichas terminadas y después por orden de color. Cierra la clasificación la menor suma y los empates se resuelven en orden inverso de color.

Normalmente cada objeto tiene una probabilidad de 1/8 en una caja. Si el último abre una caja con el inventario libre y está a 20 puntos o más del líder, el sorteo se reparte entre Escudo, Doble turno, Portal portátil y Dado trucado. Las probabilidades del dado permanecen iguales.
