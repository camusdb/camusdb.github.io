---
sidebar_position: 6
translation_source: a883eb2b18be06ac2d0072ece5384a094e59e5da
---

# El modelo de conexión

Miles de instancias de una aplicación, como las funciones serverless, pueden
conectarse directamente a CamusDB. No necesitas un pooler de conexiones externo.
Una conexión inactiva solo cuesta un socket abierto. Esta página explica el
modelo del servidor para la planificación de capacidad y el despliegue. Compara
el modelo con PostgreSQL y MySQL, y lista sus contrapartidas.

Los clientes usan una de dos API: REST con JSON sobre HTTP, o gRPC sobre HTTP/2.
Ninguna de las dos API le asigna un proceso o un thread a una conexión. Una
conexión es un socket, y el servidor hace el trabajo de cada solicitud.

Las aplicaciones suelen conectarse con el driver de [.NET](/docs/dotnet-driver),
de [TypeScript](/docs/typescript-connector) o de [Python](/docs/python-driver).
Los drivers gestionan las solicitudes y los handles de transacción. No necesitas
los detalles del protocolo de red de esta página para escribir una aplicación.

![Diagrama del pool de conexiones de CamusDB](/img/connection-pool.png)

## Comparación de los modelos de conexión {#connection-models-compared}

| | PostgreSQL | MySQL | CamusDB |
|---|---|---|---|
| Unidad de trabajo del servidor | Un proceso del sistema operativo por conexión | Un thread por conexión, por defecto | Una solicitud asíncrona en un pool de threads compartido |
| Costo de una conexión inactiva | Un proceso completo, con memoria privada | Un thread completo, con su stack y sus buffers | Un socket abierto |
| Dónde se guarda el estado de la transacción | En el proceso de la conexión | En la sesión del thread | En memoria en el nodo, bajo un handle que envía el cliente |
| Respuesta habitual a muchos clientes | Un pooler externo, como PgBouncer | Un `max_connections` más grande, o un plugin de pool de threads | Ningún componente extra: muchas solicitudes comparten pocas conexiones |
| Sentencias concurrentes en una conexión | Una a la vez | Una a la vez | Muchas, con la multiplexación de HTTP/2 |

En PostgreSQL, cada conexión tiene un proceso backend con memoria privada, y el
valor por defecto de `max_connections` es 100. Las aplicaciones grandes ponen un
pooler como PgBouncer delante de la base de datos. Un pooler en modo transacción
comparte los backends entre clientes, y el estado de sesión, como un `SET` o una
tabla temporal, puede llegar al cliente equivocado.

En MySQL, cada conexión tiene un thread por defecto, con su stack y sus buffers
de sesión, y el valor por defecto de `max_connections` es 151. Los plugins de
pool de threads separan las conexiones de los threads, pero la sesión es dueña
de su estado, y una conexión está ligada a un cliente.

## Cómo procesa CamusDB una solicitud {#how-camusdb-handles-a-request}

CamusDB usa Kestrel, el servidor web de ASP.NET Core, que usa E/S asíncrona. Una
solicitud usa un thread solo mientras hace trabajo de CPU. Cuando espera, por
ejemplo al disco o a un lock, libera el thread para otra solicitud. Un pool de
threads pequeño y compartido atiende muchas solicitudes, y la cantidad de
threads no crece con el número de clientes.

### REST {#rest}

Una solicitud REST es autocontenida. Indica la base de datos, contiene el SQL y
los parámetros, y puede contener un ID de transacción. El servidor no necesita
nada de una solicitud anterior en el mismo socket.

Por eso, el cliente puede enviar cada solicitud por cualquier conexión de su
pool HTTP. Una conexión que espera entre solicitudes le cuesta al servidor un
socket abierto. Consulta la [API HTTP](/docs/http-api).

### gRPC {#grpc}

Un cliente gRPC abre una conexión HTTP/2, que gRPC llama canal (*channel*). Con
la multiplexación de HTTP/2, esa conexión transporta muchas llamadas
concurrentes, cada una como un stream separado.

`CamusSql.BatchExecute` va más allá: un stream bidireccional transporta muchas
sentencias y sus respuestas. Las respuestas pueden llegar en cualquier orden, y
el cliente las asocia por `request_id`. Un frame de batch también puede contener
una transacción corta completa. Consulta la [API gRPC](/docs/grpc-api).

En `SHOW CONNECTIONS`, un canal gRPC suele aparecer como una sola fila mientras
transporta muchas sentencias concurrentes. Consulta
[Actividad de consultas](/docs/query-activity).

## Dónde se guarda el estado {#where-the-state-lives}

CamusDB no tiene sesiones. Guarda cada tipo de estado en un lugar al que el
cliente puede hacer referencia.

| Estado | Dónde se guarda | Cómo lo indica el cliente |
|---|---|---|
| Una transacción explícita | En memoria en el nodo que la inició | `txnIdPT` y `txnIdCounter` en REST, o un `TxnHandle` en gRPC |
| Una sentencia preparada en gRPC | El stream de `BatchExecute` | Un `statement_id` que pertenece a ese stream |
| Una sentencia preparada en REST | El nodo, bajo el principal que la preparó | Un handle opaco de tipo cadena |
| Leer tus propias escrituras en un clúster | El cliente | Un token causal, que el cliente envía con la siguiente solicitud |
| La identidad del usuario | Un bearer token | El encabezado o los metadatos `authorization` |

Por eso, una transacción no está ligada a una conexión. Un cliente puede iniciar
una transacción por REST, o con la llamada unaria de gRPC `StartTransaction`,
y hacer commit en otro socket. Un socket que falla no termina la transacción. El
cliente abre un socket nuevo y continúa con el mismo handle.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N1 as Nodo 1
    participant N2 as Nodo 2
    C->>N1: Inicia una transacción por REST, en el socket A
    N1-->>C: Handle de la transacción
    Note over C,N1: El socket A falla. La transacción sigue abierta en el Nodo 1.
    C->>N1: Sentencia con el handle en el socket B
    N1-->>C: Resultado
    C->>N2: Sentencia con el mismo handle
    N2-->>C: Rechazada, el Nodo 2 no conoce el handle
    C->>N1: COMMIT con el handle
    N1-->>C: Commit confirmado
```

Hay una excepción. Una transacción que se inicia con `START` en un stream de
`BatchExecute` pertenece a ese stream. Si el stream termina antes de un `COMMIT`
o un `ROLLBACK`, CamusDB hace rollback de la transacción. Una caída del cliente
no puede dejar la transacción abierta.

## Beneficios para las aplicaciones {#benefits-for-applications}

- **Sin pooler externo.** La cantidad de conexiones abiertas no determina el
  costo del servidor. Una aplicación con mil workers puede compartir unas pocas
  conexiones HTTP/2, y no necesitas ejecutar un pooler.
- **Clientes de vida corta.** Un cliente de vida corta, como una función
  serverless, puede enviar una sola solicitud HTTPS. No necesita un pool de
  conexiones ya abiertas. Una conexión nueva cuesta un handshake de TCP y TLS, y
  el servidor no inicia un proceso ni un thread. Consulta
  [Funciones serverless](#serverless-functions) para ver los límites que puede
  alcanzar una ráfaga de funciones.
- **Menos viajes de ida y vuelta.** `BatchExecute` envía muchas sentencias y no
  espera cada respuesta. La versión 2 del contrato de frames puede enviar una
  transacción corta completa, desde `START` hasta `COMMIT_IF_OK`, en un solo
  mensaje. Así, una transacción corta necesita un solo intercambio.
- **Infraestructura estándar.** REST y gRPC son HTTP normal. Las herramientas
  estándar, como los balanceadores de carga y las herramientas de trazas, los
  admiten. Un cliente no necesita un protocolo de red específico de la base de
  datos.
- **Sin estado de sesión que se mezcle.** Un pooler de PostgreSQL en modo
  transacción puede mezclar el estado de sesión de dos clientes. En CamusDB, cada
  tipo de estado tiene un handle explícito en la solicitud. Consulta
  [Dónde se guarda el estado](#where-the-state-lives).
- **Bajo costo para los clientes inactivos.** Un socket inactivo no usa un
  proceso ni un thread. Una transacción abierta que un cliente olvidó tiene
  locks, y CamusDB hace rollback de ella después de
  `transaction_idle_timeout_ms` (5 minutos por defecto).

## Costos de este modelo {#costs-of-this-model}

El modelo tiene contrapartidas que deberías conocer antes de diseñar un cliente.

- **Una transacción pertenece a su nodo.** El nodo que inicia una transacción
  explícita la guarda en memoria. Envía cada sentencia de la transacción, y su
  `COMMIT` o su `ROLLBACK`, al mismo nodo. Otro nodo no conoce el handle y
  devuelve un error. Las sentencias en autocommit pueden ir a cualquier nodo.
- **Cada solicitud repite parte del contexto.** Cada solicitud REST contiene su
  contexto, como el nombre de la base de datos y el token. El parseo cuesta CPU
  cada vez. gRPC con Protobuf y sentencias preparadas reduce ese costo. Consulta
  [Sentencias preparadas](/docs/prepared-statements).
- **Una pausa puede terminar una transacción.** CamusDB trata una pausa de más
  de `transaction_idle_timeout_ms` dentro de una transacción como un abandono, y
  hace rollback de la transacción.
- **No hay estado de sesión.** CamusDB no tiene funcionalidades de sesión, como
  un `SET` a nivel de sesión o las tablas temporales de sesión. `LISTEN` y
  `NOTIFY` tampoco están disponibles. `SET TRANSACTION` se aplica a una
  transacción. Pon el resto del contexto en la solicitud.
- **Una sentencia preparada de gRPC pertenece a su stream.** Un cliente que abre
  un stream nuevo debe preparar la sentencia otra vez.
- **Las conexiones baratas necesitan un límite de trabajo.** La cantidad de
  conexiones no limita la carga. Usa el control de admisión para limitar el
  trabajo concurrente. Consulta
  [Prioridad de las transacciones](/docs/transaction-priority).

## Funciones serverless {#serverless-functions}

Una plataforma serverless como AWS Lambda puede iniciar cientos de instancias de
funciones en unos pocos segundos. Con PostgreSQL, cada instancia abre una
conexión, y la ráfaga puede superar `max_connections`. La solución habitual es
un proxy como RDS Proxy o PgBouncer.

CamusDB no necesita un proxy para esto. Cada instancia puede mantener una
conexión o enviar una sola solicitud HTTPS, y una instancia inactiva cuesta un
socket. Una ráfaga puede alcanzar otros tres límites.

### Haz login una vez por instancia {#log-in-once-per-instance}

Un login es costoso a propósito. El nodo comprueba la contraseña con PBKDF2 y
600,000 iteraciones, y hace como máximo 8 comprobaciones a la vez. También
permite 20 logins por minuto por cada cuenta y dirección de origen, y 200 por
minuto por cada dirección de origen. Las funciones de una red privada suelen
compartir una dirección NAT, y una ráfaga de arranques en frío con una misma
cuenta puede fallar con `CADB0518 TooManyAuthAttempts`.

- Crea el cliente fuera del handler de la función. Así, una instancia en
  caliente reutiliza su token. Los drivers de TypeScript y de Python comparten
  los tokens administrados entre los clientes del proceso que usan los mismos
  nodos y las mismas credenciales, y renuevan los tokens antes de que expiren.
  Cada thread de Python necesita una conexión separada.
- Para ráfagas grandes, deja que un servicio pequeño haga login y guarde el
  token en tu almacén de secretos. Las funciones lo pasan como `accessToken` en
  TypeScript, `AccessToken` en .NET o `access_token` en Python. Un token dura 15
  minutos por defecto, y no hay refresh token. El servicio debe reemplazar el
  token antes de `expiresAtUnixMs`.

Consulta [Autenticación y autorización](/docs/sql-authentication#runtime-defaults)
para ver estos límites.

### Termina las transacciones en una sola invocación {#finish-transactions-in-one-invocation}

Una plataforma puede congelar o detener una función mientras trabaja. Si la
función tiene una transacción REST abierta, o una de la llamada unaria de gRPC
`StartTransaction`, la transacción conserva sus locks hasta que pasa
`transaction_idle_timeout_ms`, 5 minutos por defecto. Otras transacciones que
necesitan esas filas esperan o fallan.

- Usa sentencias en autocommit para las escrituras individuales.
- Usa los [helpers de transacciones y de reintentos](/docs/serializable-retries)
  del driver para terminar el trabajo en la misma invocación. No hagas llamadas
  externas lentas durante la transacción. Los clientes de .NET y de TypeScript
  también tienen API de pipeline que reducen los viajes de ida y vuelta.
- Deja que el driver envíe una transacción explícita al nodo que la inició. Los
  clientes de protocolo personalizados deben hacerlo por su cuenta.
- Para funciones con timeouts cortos, baja `transaction_idle_timeout_ms` con
  [`SET CLUSTER SETTING`](/docs/runtime-cluster-settings). El valor nuevo se
  aplica a todos los nodos sin un reinicio.

### Limita el trabajo concurrente {#limit-concurrent-work}

En PostgreSQL, `max_connections` también limita la carga. CamusDB no limita la
carga por defecto: si 1,000 funciones se ejecutan a la vez, el clúster inicia
todas sus transacciones. Define `kahuna.max_concurrent_sessions` para limitar
las transacciones concurrentes en cada nodo. Así, las transacciones de más
esperan en una cola. Lee
[Activa la compuerta](/docs/transaction-priority#turn-the-gate-on) antes de
definirlo.

## Ajustes {#settings}

| Ajuste | Valor por defecto | Propósito |
|---|---|---|
| `grpc_batch_max_in_flight` | `64` | Cuántas operaciones ejecuta a la vez un stream de `BatchExecute`. Por encima de ese número, el servidor aplica contrapresión (*back-pressure*). |
| `transaction_idle_timeout_ms` | `300000` | El tiempo de inactividad después del cual CamusDB hace rollback de una transacción explícita. |
| `transaction_reaper_interval_ms` | `30000` | Cada cuánto busca CamusDB transacciones inactivas. |
| `prepared_statement_idle_timeout_ms` | `600000` | El tiempo de inactividad después del cual CamusDB descarta una sentencia preparada de REST. |
| `kahuna.max_concurrent_sessions` | `0`, sin compuerta | La cantidad máxima de transacciones concurrentes en un nodo. Limita el trabajo. No limita las conexiones. |

Consulta [Configuración](/docs/configuration) para ver todos los ajustes.

## Páginas relacionadas {#related-pages}

- [API HTTP](/docs/http-api)
- [API gRPC](/docs/grpc-api)
- [Sentencias preparadas](/docs/prepared-statements)
- [Autenticación y autorización](/docs/sql-authentication)
- [Actividad de consultas](/docs/query-activity)
- [Prioridad de las transacciones](/docs/transaction-priority)
- [Arquitectura](/docs/architecture)
