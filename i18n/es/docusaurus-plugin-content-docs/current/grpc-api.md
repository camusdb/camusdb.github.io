---
sidebar_position: 4
translation_source: 34e8cc90244f1441398b831242af1ff57ad82ce7
---

# Referencia del protocolo gRPC

Para el código de una aplicación, usa un driver: [.NET](/docs/dotnet-driver),
[TypeScript](/docs/typescript-connector) o [Python](/docs/python-driver). Las
bibliotecas gestionan las conexiones y las transacciones por ti. No necesitas
generar bindings de Protobuf ni gestionar los mensajes de los streams.

Los drivers de .NET y de TypeScript pueden usar gRPC como transporte. El driver
de Python usa REST. Cuando eliges gRPC en un driver, la biblioteca gestiona el
protocolo de red. Para el trabajo reintentable, usa los
[helpers de reintentos](/docs/serializable-retries).

## Cuándo usar la API gRPC {#when-to-use-the-grpc-api}

Esta página describe el protocolo público, para quienes escriben drivers y
clientes personalizados. El endpoint de clientes usa HTTP/2 en el puerto 5096
por defecto. Llega al mismo motor SQL que la [API HTTP](/docs/http-api).

## Activa y configura el endpoint {#enable-and-configure-the-endpoint}

El endpoint está activado por defecto. Para configurarlo o desactivarlo, edita
`config.yml`.

```yaml
grpc_enabled: true
grpc_port: 5096
grpc_certificate:
```

Define `grpc_certificate` como un certificado PFX para el listener gRPC de
clientes. Si está vacío, el listener usa el `raft_certificate` del nodo, si
existe. Si no hay certificado, el listener usa HTTP/2 sin cifrar. El texto
plano es para el desarrollo local y las redes de prueba privadas.

Un driver recibe las credenciales en sus ajustes de conexión. Un cliente
personalizado usa el servicio `CamusAuth` para cambiar un nombre de usuario y
una contraseña por un bearer token. Después envía el token en los metadatos de
la solicitud.

```text
authorization: Bearer camus_<id>.<secret>
```

Los fallos de autenticación devuelven `UNAUTHENTICATED`, y los fallos de
privilegios devuelven `PERMISSION_DENIED`. Consulta
[Autenticación y autorización](/docs/sql-authentication).

El contrato de Protobuf está en el árbol de código fuente de CamusDB, en
`CamusDB.Grpc.Contracts/Protos/camus_sql.proto`. Genera los bindings de tu
cliente a partir de ese archivo con las herramientas estándar de gRPC para tu
lenguaje.

## Servicios {#services}

| Servicio | Úsalo para |
| --- | --- |
| `CamusSql` | Sentencias SQL y transacciones explícitas, en llamadas unarias o en un stream de batch. |
| `CamusRows` | Operaciones tipadas sobre filas a partir de valores de columnas. |
| `CamusAuth` | Inicio y cierre de sesión de los clientes autenticados. |

Un driver o una integración de ORM normalmente usa `CamusSql`. Usa `CamusRows`
cuando el cliente ya tiene valores de fila y filtros estructurados, y no
debería construir texto SQL.

## Servicio de autenticación {#auth-service}

| RPC | Propósito |
| --- | --- |
| `Login` | Recibe `LoginRequest { user, password }` y devuelve `LoginReply { token, expires_at_unix_ms, expires_in_seconds }`. |
| `Logout` | Revoca el token de los metadatos `authorization`. Un token que falta o que ya se revocó también da un resultado exitoso. |

`expires_at_unix_ms` y `expires_in_seconds` describen el mismo vencimiento.
Renueva el token antes del vencimiento, y no supongas una duración fija del
token. Un stream de `BatchExecute` que se autenticó mientras su token era
válido puede continuar después de que el token expira. Consulta
[Streams de batch de gRPC y expiración del
token](/docs/sql-authentication#grpc-batch-streams-and-token-expiry).

## Servicio SQL {#sql-service}

| RPC | Forma | Propósito |
| --- | --- | --- |
| `ExecuteQuery` | stream del servidor | Ejecuta `SELECT` y `SHOW`. Envía el esquema antes de las filas. |
| `ExecuteNonQuery` | unaria | Ejecuta DML y sentencias de cuentas. Devuelve las filas afectadas, y `returning_schema` y `returning_rows` para una escritura con `RETURNING`. |
| `ExecuteDdl` | unaria | Ejecuta sentencias DDL. |
| `StartTransaction` | unaria | Inicia una transacción explícita y devuelve un `TxnHandle`. |
| `CommitTransaction` | unaria | Hace commit de una transacción explícita por su handle. |
| `RollbackTransaction` | unaria | Hace rollback de una transacción explícita por su handle. |
| `BatchExecute` | stream bidireccional | Envía muchas operaciones en pipeline por un solo stream. Consulta [Batching dúplex](#duplex-batching). |
| `Ping` | unaria | Comprueba que el servidor está activo y la conectividad de ida y vuelta. |
| `GetNodeStats` | unaria | Devuelve el uso de recursos y la identidad del nodo que recibe la llamada. Con la autenticación activada, necesita un superusuario o `MONITOR`. |

Los clientes envían los parámetros SQL como un `map<string, Value>`. Deberías
usar parámetros, y no valores en el texto SQL. Esto significa que los valores
tipados, como `DATETIME` y `UUID`, conservan su valor exacto en el protocolo de
red.

Las sentencias de cuentas, como `CREATE USER` y `GRANT`, nombran su destino en
el SQL, y no necesitan una base de datos abierta. Puedes enviarlas con llamadas
unarias o con `BatchExecute`. Vincula las contraseñas como parámetros. Así, el
texto SQL no contiene secretos.

Para recibir metadatos orientativos de enrutamiento, define
`routing_accept_version` como `1` en la solicitud. El valor por defecto, `0`, da
respuestas sin metadatos de enrutamiento. Consulta
[Recomendaciones de enrutamiento de SQL](/docs/sql-routing-advice).

Una escritura con una lista `RETURNING` funciona con `ExecuteQuery` y con
`ExecuteNonQuery`.

- Con `ExecuteQuery`, las filas llegan como un stream de consulta normal. El
  esquema se envía después de que la escritura en autocommit hace commit.
- Con `ExecuteNonQuery`, la respuesta tiene el número de filas en
  `affected_rows`. Las filas y su esquema están en `returning_rows` y
  `returning_schema`. Si solo necesitas el número de filas, define
  `discard_returning_rows`.

Para más información, consulta [RETURNING](/docs/sql-writes#returning).

`DdlReply` y `NonQueryReply` tienen `affected_rows` y `warning`. Una copia con
lectura histórica (*time travel*) que no lee filas, con
`CREATE TABLE ... AS SELECT` o `INSERT ... SELECT`, define `warning`. Como exige
proto3, una advertencia ausente es una cadena vacía. Consulta [Copiar
resultados de consultas](/docs/insert-select-and-ctas#row-counts-and-empty-copy-warnings).

## Cancelación y contrapresión {#cancellation-and-backpressure}

Si un cliente cancela una llamada o se cumple su plazo (*deadline*), CamusDB
cancela la consulta. Un stream cerrado tiene el mismo efecto. Los operadores se
detienen en su siguiente lectura del almacenamiento o en el siguiente límite
entre operadores. `BatchExecute` también aplica contrapresión (*backpressure*)
en el servidor. Consulta [Batching dúplex](#duplex-batching).

## Servicio de filas {#row-service}

| RPC | Propósito |
| --- | --- |
| `InsertRow` | Inserta una fila a partir de un mapa de columnas y valores. |
| `Query` | Consulta las filas de una tabla. Los filtros y el orden son opcionales. Puedes indicar el índice que se usa. |
| `QueryById` | Obtiene una fila por el valor de su clave primaria. |
| `UpdateRows` | Actualiza las filas que coinciden. Necesita al menos un filtro. |
| `UpdateById` | Actualiza una fila por el valor de su clave primaria. |
| `DeleteRows` | Elimina las filas que coinciden. Necesita al menos un filtro. |
| `DeleteById` | Elimina una fila por el valor de su clave primaria. |

Un filtro es un `QueryFilter { column_name, op, value }`. `op` es una cadena,
como `">="` o `"LIKE"`. Un orden es un
`OrderBy { column_name, direction }`, con dirección ascendente o descendente.

Una solicitud `UpdateRows` o `DeleteRows` debe tener un filtro. Si no lo tiene,
devuelve `INVALID_ARGUMENT` y `CADB0400`. Esto evita cambiar una tabla completa
por error. Para cambiar todas las filas, usa SQL con `WHERE TRUE`. Una solicitud
rechazada también aborta su transacción explícita. Consulta
[Sentencias que fallan](/docs/sql-transactions#failed-statements).

Las RPC `ById` reciben el valor de la clave como una cadena. El servidor
encuentra la columna de la clave primaria en el esquema de la tabla. Esto
significa que la clave primaria no necesita llamarse `id`.

Un mapa de valores de fila con nombres de columna que solo difieren en
mayúsculas y minúsculas devuelve `CADB0403`. El decodificador de mapas de
Protobuf combina las claves idénticas antes de que el motor las vea. Esto
significa que un cliente debe enviar cada clave del mapa una sola vez.

## Codificación de valores {#value-encoding}

Todos los valores en el protocolo de red usan el mensaje `Value` de Protobuf,
por ejemplo los parámetros y las celdas del resultado. Es un `oneof` tipado que
sigue los tipos de columna de CamusDB.

| Tipo de columna | Campo del protocolo | Codificación |
| --- | --- | --- |
| `NULL` | `null_value` | Un NULL tipado explícito. |
| `ID` / `OID` | `id_value` | 24 caracteres hexadecimales en minúsculas. |
| `INT64` | `int64_value` | Un entero de 64 bits con signo. |
| `STRING` | `string_value` | Una cadena UTF-8. Un cliente de Protobuf puede reemplazar con U+FFFD las mitades inválidas de pares sustitutos antes de enviar un valor. Valida el texto antes de codificarlo. Consulta [Validación de Unicode](/docs/data-types#characters-and-valid-unicode). |
| `BOOL` | `bool_value` | Un booleano. |
| `FLOAT64` | `float64_value` | Un double IEEE 754, incluidos infinito y NaN. |
| `FLOAT32` | `float32_value` | Un float IEEE 754, incluidos infinito y NaN. |
| `BYTES` | `bytes_value` | Bytes sin procesar. |
| `DATE` | `date_value` | Ticks de .NET en UTC, a medianoche. |
| `DATETIME` | `datetime_value` | Ticks de .NET en UTC. |
| `ARRAY` | `array_value` | El tipo de los elementos, y los elementos como mensajes `Value`. |
| `UUID` / `GUID` | `uuid_value` | Exactamente 16 bytes, en orden big-endian. |
| `NUMERIC` | `numeric_value` | Texto decimal canónico con 9 dígitos fraccionarios como máximo, como `"-12.5"`. |
| `JSONB` | `json_value` | El texto del documento en la forma de PostgreSQL, como `{"a": [1, 2.50]}`. Los números son exactos. Un cliente construido antes de que existiera este campo lee una celda `JSONB` como NULL. Consulta [Documentos JSON](/docs/json#client-apis). |

Si escribes un cliente.

- Envía un ObjectId en `id_value`, y no en `string_value`.
- Envía un UUID como 16 bytes, y no como una cadena.
- Envía un vector como sus bytes float32 empaquetados en `bytes_value`. Para el
  formato, consulta [Búsqueda vectorial](/docs/vector-search#how-a-vector-is-stored).
- Envía los valores `DATE` y `DATETIME` como ticks.
- Mantén `FLOAT32` y `FLOAT64` en sus campos separados del protocolo.
- Incluye el tipo de los elementos de un array, también cuando el array está
  vacío.
- Al decodificar, trata un `Value` sin definir y un `null_value` explícito como
  NULL.

Para convertir milisegundos Unix a ticks.

```text
ticks = 621355968000000000 + unix_millis * 10000
```

## Streams de consultas {#query-streams}

Las RPC de consulta de los dos servicios son streams del servidor. Envían el
esquema primero.

```text
QueryStreamMessage(schema)
QueryStreamMessage(row)
QueryStreamMessage(row)
...
[QueryStreamMessage(cache_metadata)]
[QueryStreamMessage(routing_advice)]
```

El mensaje del esquema va primero, y aparece exactamente una vez, también en un
resultado vacío. Las filas son posicionales: `row.values[i]` corresponde a
`schema.columns[i]`. Un cliente debe tomar el tipo de cada columna del esquema,
y no del primer valor que no es `NULL`.

Una consulta con un hint `{cache=...}` puede agregar un mensaje
`cache_metadata` después de la última fila. Una consulta que pidió metadatos de
enrutamiento puede agregar un mensaje `routing_advice` después de las filas, y
después de los metadatos de caché si están los dos.

## Transacciones {#transactions}

Cada operación SQL y de filas se ejecuta en modo autocommit o en una
transacción explícita. Una solicitud en autocommit omite `txn_handle`. El
servidor ejecuta la operación en una transacción corta, y hace commit.

Las transacciones explícitas usan `CamusSql.StartTransaction`.

```text
StartTransaction -> TxnHandle
ExecuteQuery / ExecuteNonQuery / ExecuteDdl with txn_handle
CommitTransaction(txn_handle)
```

`StartTxnRequest` y un `SqlRequest` en autocommit pueden sobrescribir los
valores por defecto de la transacción.

| Campo | Valores |
| --- | --- |
| `isolation_level` | `READ_COMMITTED` o `SERIALIZABLE` |
| `transaction_mode` | `READ_WRITE` o `READ_ONLY` |
| `locking` | `PESSIMISTIC` o `OPTIMISTIC` |
| `priority` | De `BACKGROUND` a `CRITICAL`. `TRANSACTION_PRIORITY_UNSPECIFIED` significa el valor por defecto del servidor, y no la prioridad background. |

Cuando una solicitud continúa un `txn_handle` existente, el servidor ignora
estos campos. Las propiedades de una transacción se fijan cuando se inicia. Las
solicitudes de filas también aceptan `priority` cuando inician una transacción
en autocommit. Consulta
[Prioridad de las transacciones](/docs/transaction-priority).

`SELECT ... FOR UPDATE` es una consulta que toma locks de escritura. En modo
autocommit, usa una transacción de escritura y libera los locks antes de
devolver las filas. En una transacción explícita, los locks se liberan cuando
termina la transacción. Para `SKIP LOCKED`, define `READ_COMMITTED`. Las
transacciones de solo lectura y las optimistas devuelven un error. Consulta
[SELECT que toma locks sobre filas](/docs/sql-queries#for-update).

## Tokens causales {#causal-tokens}

Las respuestas que hacen avanzar el estado de las transacciones tienen un token
causal. Es un timestamp del [reloj lógico híbrido (HLC)](/docs/concepts#hlc) en
los campos `causal_token_*`. Envía los tres campos en la siguiente solicitud de
la misma sesión del cliente. La parte `N` forma parte del orden del HLC. No la
descartes. Con el token, un cliente ve sus escrituras anteriores en cualquier
nodo de un clúster.

Envía el token del último commit en `StartTxnRequest`, o en el `SqlRequest` de
un `START` de batch. Así, los snapshots de las sentencias de una transacción
Read Committed son al menos tan recientes como ese token. Esto significa que un
nodo con un reloj más lento no deja de ver el commit anterior.

Una transacción toma su límite inferior causal una sola vez, cuando se inicia.
`TxnHandle` tiene campos de token causal, pero el servidor no los lee, y
`StartTransaction` no los llena. Las sentencias que continúan una transacción
explícita también ignoran los tokens de nivel superior.

Una consulta en autocommit lee un snapshot que es al menos tan reciente como el
token de su `SqlRequest`. Las escrituras y el DDL en autocommit ignoran ese
token. Las escrituras toman locks sobre las filas y leen los valores más
recientes. Las respuestas de las lecturas y de las escrituras tienen tokens
para la siguiente operación.

### Timestamp de commit {#commit-timestamp}

`CommitReply` también tiene el timestamp de commit de la transacción, en los
campos `commit_timestamp_*`. Es el timestamp HLC de todas las escrituras de la
transacción. Compara dos valores por `l`, después por `c` y después por `n`.
Todos los campos valen cero cuando la transacción no escribió. Una respuesta de
`COMMIT` o `COMMIT_IF_OK` en un batch tiene los mismos campos. Las respuestas en
autocommit no los tienen. Un reintento del commit después de `CADB0509`
devuelve el mismo valor.

Dos transacciones que escriben la misma fila quedan en el orden de sus
timestamps de commit. Si una transacción lee un valor que escribió otra
transacción, el orden es seguro solo con locking optimista o con validación de
lecturas. Con el locking pesimista por defecto, el commit posterior puede tener
un timestamp menor. El token causal es una lectura posterior del reloj del
servidor, y no indica la posición del commit.

## Batching dúplex {#duplex-batching}

`CamusSql.BatchExecute` permite que un cliente envíe muchas operaciones en un
solo stream bidireccional. Ayuda a los drivers y ORM que, de otro modo,
esperarían un viaje de ida y vuelta por cada sentencia. Agrupa las solicitudes
y asocia las respuestas por ID de solicitud.

| Campo | Significado |
| --- | --- |
| `request_id` | Un ID que asigna el cliente. Cada respuesta de esa operación lo tiene. |
| `kind` | `QUERY`, `NON_QUERY`, `START`, `COMMIT`, `ROLLBACK`, `PREPARE` o `CLOSE`. Los clientes que negociaron frames también pueden usar `FRAME` y, con la versión 2 de frames, `COMMIT_IF_OK`. |
| `request` | El `SqlRequest` de las llamadas unarias. No está presente en un frame. |
| `items` | En un frame, la lista de elementos `BatchExecuteRequest` completos. |
| `txn_start_ref` | En un elemento de un frame de versión 2, el `request_id` de un elemento `START` anterior del mismo frame. |

Las respuestas de distintos valores de `request_id` pueden intercalarse, y
pueden llegar fuera de orden. Un cliente debe separarlas por `request_id`.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant S as Servidor
    Note over C,S: Un stream de BatchExecute
    C->>S: request_id 1, QUERY
    C->>S: request_id 2, NON_QUERY
    S-->>C: request_id 2, respuesta final
    S-->>C: request_id 1, esquema
    S-->>C: request_id 1, fila
    S-->>C: request_id 1, query_complete
    Note over C: Asocia cada respuesta con su operación por request_id
```

Una consulta en un batch envía su esquema primero y termina con
`query_complete`.

```text
schema
row...
query_complete
```

`query_complete` es el mensaje final de la solicitud. Tiene el número de filas y
el token causal. También tiene el resultado de la caché en una consulta con un
hint de caché, y los metadatos de enrutamiento cuando la solicitud los pidió.

Cada una de las otras operaciones envía una respuesta final de éxito. Una
respuesta que no es de consulta también puede tener los metadatos de
enrutamiento, o el esquema y las filas devueltas de una escritura con
`RETURNING`. Una operación que falla envía un `BatchError { code, message }`
final.

En un stream de batch, las operaciones que comparten un handle de transacción
conservan su orden. Un cliente puede usar varios streams de batch, pero todas
las operaciones de una transacción deben ir en el mismo stream. Las operaciones
en autocommit pueden usar cualquier stream.

`grpc_batch_max_in_flight` define cuántas operaciones ejecuta a la vez un
stream de batch. Al llegar a ese límite, el servidor deja de leer solicitudes
del stream hasta que el trabajo termina.

## Frames del stream de batch {#batch-stream-frames}

Un frame permite que un mensaje de `BatchExecute` transporte varias operaciones
completas, o varias respuestas completas. Un frame es solo una optimización del
transporte. No hace que las operaciones sean atómicas, y no agrega un orden más
allá del orden del stream.

Un frame de solicitud usa `kind = FRAME`, con las operaciones en `items`. El
`request_id` del frame no se usa. Cada elemento tiene un `request_id`, y el
servidor lo procesa como un mensaje separado. Un elemento que falla no afecta a
los otros elementos.

Los frames se negocian para cada stream.

- El servidor envía el encabezado de respuesta `camusdb-batch-frames: 2` cuando
  el stream puede leer frames de solicitud. La versión 1 significa frames
  ordinarios. La versión 2 agrega `txn_start_ref` y `COMMIT_IF_OK`.
- Un cliente no debe enviar un frame de solicitud hasta que recibe ese
  encabezado en el mismo stream. Un servidor más antiguo puede tratar un tipo
  desconocido como una operación que no es una consulta. No envíes un frame para
  probar el servidor.
- El servidor envía frames de respuesta después de que el cliente muestra que
  puede leerlos. El cliente puede enviar el encabezado de solicitud
  `camusdb-batch-frames-accept: 1` cuando abre el stream, o puede enviar un
  frame de solicitud en ese stream.

Un frame puede tener como máximo 256 elementos y 1 MiB de payload serializado de
elementos. Quien envía debe respetar esos límites. Los elementos después del
número 256 no se ejecutan. Cada uno recibe `CADB0504` por su `request_id`, y
puedes enviarlo otra vez. Un mensaje más grande que el límite de bytes se envía
como un mensaje individual ordinario.

Los clientes que no negocian frames trabajan con una operación en cada mensaje.
Un stream que se rota o se reconstruye negocia otra vez.

### Transacciones en pipeline {#pipelined-transactions}

Con la versión 2 de frames, un cliente personalizado puede enviar una
transacción corta en pipeline, y no espera la respuesta de `START`. Un elemento
de un frame puede definir `txn_start_ref` como el `request_id` de un elemento
`START` anterior del mismo frame, en lugar de un handle de transacción que
todavía no existe. El servidor encadena esos elementos después del `START`, en
el orden del frame. La respuesta de `START` devuelve el handle real para los
frames posteriores.

`txn_start_ref` debe apuntar a un `START` anterior del mismo frame, y no se
puede usar con `request.txn_handle`. Tampoco se permite en elementos `START` ni
en elementos de sentencias preparadas. Una infracción devuelve `CADB0400`, y el
elemento no se ejecuta. Si el `START` referenciado falla, cada elemento que lo
nombra recibe el mismo error y no se ejecuta.

`COMMIT_IF_OK` hace commit de una transacción solo si no falló ninguna operación
anterior de esa transacción en el mismo stream. Si alguna falló, hace rollback
de la transacción y devuelve el código y el mensaje del primer fallo. Por
ejemplo, un cliente puede enviar una transferencia bancaria en dos frames:
`[START, SELECT a, SELECT b]` con `txn_start_ref`, y después
`[UPDATE a, UPDATE b, COMMIT_IF_OK]` con el handle. Cuando la transacción
completa cabe en un frame, `COMMIT_IF_OK` también puede usar `txn_start_ref`.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant S as Servidor
    S-->>C: Encabezado de respuesta camusdb-batch-frames 2
    C->>S: Frame 1 con START, SELECT a, SELECT b
    Note over S: Los elementos SELECT nombran el START con txn_start_ref
    S-->>C: Respuestas de START (con el handle real), SELECT a, SELECT b
    C->>S: Frame 2 con UPDATE a, UPDATE b, COMMIT_IF_OK con el handle
    Note over S: COMMIT_IF_OK hace commit solo si no falló ninguna operación anterior
    S-->>C: Respuesta del commit, o el primer fallo después de un rollback
```

Envía `txn_start_ref` o `COMMIT_IF_OK` solo en un stream cuyo encabezado anunció
la versión `2` o una superior. Con un servidor de versión 1, un cliente debe
esperar la respuesta de `START`, enviar las sentencias con el handle y después
enviar `COMMIT`.

El servidor cuenta cada elemento de un frame como una solicitud. Para ver el
efecto en el transporte, usa las métricas de frames:
`camus_batch_request_frames_total` cuenta los frames de solicitud, y
`camus_batch_request_frame_items` registra las operaciones de cada frame.

## Sentencias preparadas {#prepared-statements}

Las sentencias preparadas solo están disponibles en el stream de
`CamusSql.BatchExecute`. Una llamada unaria devuelve un error para un handle
preparado. No tiene un stream que guarde el handle.

```text
PREPARE (database, sql)  -> PrepareReply { statement_id, parameter_names[] }
QUERY | NON_QUERY (statement_id, positional_parameters[])
CLOSE (statement_id)     -> CloseReply
```

`PrepareReply` devuelve.

- `statement_id`: un handle `int32` para ese stream de batch.
- `parameter_names`: los nombres distintos de los placeholders en el orden de
  vinculación, es decir, en el orden de su primera aparición, cada uno con su
  `@` inicial.

El valor en el índice i de `positional_parameters` se vincula con el nombre en
el índice i. Un nombre que aparece más de una vez ocupa una sola posición. La
lista incluye los placeholders de las subconsultas. El número de valores debe
ser igual al número de nombres. Los nombres no se envían. Esto significa que un
cliente que vincula por nombre asigna sus argumentos a las posiciones por su
cuenta.

Cuando envías un `statement_id`, la solicitud no debe tener texto SQL ni
parámetros con nombre. Tampoco debe tener un nombre de base de datos. Si los
tiene, devuelve un error.

Espera el `PrepareReply` antes de enviar algo que use su ID. `START` funciona de
la misma manera. Las operaciones de un stream se ejecutan de forma concurrente.
Esto significa que una ejecución que se envía antes de que se confirme su
registro puede llegar primero al servidor.

Para liberar un ID, envía `CLOSE`. Un `CLOSE` repetido no causa problemas, y el
cierre de un ID desconocido tiene éxito. Puedes omitir el cierre: el stream
libera sus handles cuando termina, también por una cancelación o por un fallo.
Sin embargo, un stream largo que prepara muchas sentencias distintas debe cerrar
los handles que no necesita, para no superar
`grpc_max_prepared_statements_per_stream`.

Un handle pertenece a un stream de un nodo, y no se replica. Se pierde cuando el
stream se cierra o cuando el cliente lo reconstruye. Si una ejecución devuelve
`CADB0520` `UnknownPreparedStatement`, prepara la sentencia otra vez en el
stream actual, y vuelve a ejecutar la operación una vez.

Un stream tiene 2^31 IDs de registro. Cuando los usa todos, el servidor le
indica al cliente que abra un stream nuevo. No reutiliza un ID.

Para ver las sentencias que puedes preparar y los límites, consulta
[Sentencias preparadas](/docs/prepared-statements).

## Errores y reintentos {#errors-and-retries}

Las RPC unarias y las de stream del servidor devuelven los errores de dominio
como errores de estado de gRPC, con los detalles en los metadatos de trailer.

| Trailer | Significado |
| --- | --- |
| `camus-error-code` | El código de error `CADBxxxx` de CamusDB. |
| `camus-error-message` | El mensaje de error. |

Las operaciones de batch usan un mensaje `BatchError` en el stream. Un trailer
pertenece a una llamada completa, y un stream transporta muchas operaciones.

Los drivers exponen estos errores y tienen helpers de reintentos. Un cliente
personalizado basa sus reintentos en `camus-error-code`.

| Código | Regla de reintento |
| --- | --- |
| `CADB0502` `TransactionConflict` | Ejecuta la transacción completa otra vez desde un `BEGIN` nuevo. |
| `CADB0504` `TransactionMustRetry` | Ejecuta la transacción completa otra vez desde un `BEGIN` nuevo. |
| `CADB0505` `TransactionLifetimeExceeded` | Ejecuta la transacción completa otra vez desde un `BEGIN` nuevo. |
| `CADB0509` `TransactionFinalizeUnresolved` | Envía el mismo `COMMIT` o `ROLLBACK` otra vez, con el mismo handle de transacción. |
| `CADB0520` `UnknownPreparedStatement` | Prepara la sentencia otra vez en el nodo o el stream actual, y después vuelve a ejecutar la operación una vez. |

El estado de gRPC depende del código de error.

| Error | Estado de gRPC |
| --- | --- |
| Una entrada incorrecta del cliente, como un error de sintaxis o `CADB0413` `StatementTooDeeplyNested` | `INVALID_ARGUMENT` |
| Una definición de clave foránea inválida | `INVALID_ARGUMENT` |
| Una sentencia que supera el [límite de relaciones](/docs/settings-reference#schema-limits), `CADB0564` | `INVALID_ARGUMENT` |
| Una sentencia que supera el [timeout de ejecución](/docs/settings-reference#statement-timeout), `CADB0562` | `RESOURCE_EXHAUSTED` |
| Una función de tabla que supera su límite de filas, `CADB0561`, o una vista que supera un límite de complejidad, `CADB0563` | `RESOURCE_EXHAUSTED` |
| Un objeto que falta, como una tabla o un índice | `NOT_FOUND` |
| Una clave duplicada | `ALREADY_EXISTS` |
| Una violación de clave foránea | `FAILED_PRECONDITION` |
| Una escritura o un DDL en una transacción de solo lectura, `CADB0849` `ReadOnlyTransaction` | `FAILED_PRECONDITION` |
| Un snapshot anterior al fork de la rama, `CADB0850` `SnapshotPrecedesBranchFork` | `FAILED_PRECONDITION` |
| Un error que no se asigna a un estado específico | `INTERNAL` |

En una consulta con streaming, reintenta automáticamente solo mientras quien
llama no ha visto filas. Después de que la primera fila llega a quien llama,
devuelve el error a quien llama.

## Páginas relacionadas {#related-pages}

- [API HTTP](/docs/http-api)
- [Configuración](/docs/configuration)
- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Reintentos y conflictos](/docs/serializable-retries)
- [Códigos de error](/docs/error-codes)
