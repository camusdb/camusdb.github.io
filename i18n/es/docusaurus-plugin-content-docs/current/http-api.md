---
sidebar_position: 3
translation_source: 5d3cc507e016490b911b552e54fbb353c1ac73e0
---

# Referencia del protocolo HTTP/JSON

Para el código de una aplicación, empieza con un driver: [.NET](/docs/dotnet-driver),
[TypeScript](/docs/typescript-connector) o [Python](/docs/python-driver).
Vinculas los parámetros y lees los resultados a través de la biblioteca, y la
biblioteca gestiona el formato del protocolo de red y los handles de
transacción. Para las unidades de trabajo que se pueden repetir, usa sus
[helpers de reintentos](/docs/serializable-retries).

Esta referencia es para quienes escriben drivers e integraciones, para clientes
HTTP en lenguajes que no tienen un driver y para diagnósticos a nivel de
endpoint. No la necesitas para usar CamusDB. Para SQL interactivo y scripts, usa
[camus-cli](/docs/camus-cli) o la [Web Console](/docs/web-console).

## Cuándo usar la API HTTP {#when-to-use-the-http-api}

Las solicitudes directas son útiles para los probes de salud, para probar un
endpoint con curl o para escribir un cliente. Un script en un lenguaje que tiene
un driver debería usar el driver, como lo hace un servicio.

La API HTTP transporta JSON en el puerto 5095 por defecto. Llega al mismo motor
que gRPC, con el mismo SQL y el mismo comportamiento de las transacciones. Los
drivers de .NET y de TypeScript admiten los dos transportes. El driver de Python
usa REST. Todas las propiedades JSON de las solicitudes y de las respuestas usan
camelCase.

## Transporte {#transport}

La API HTTP sirve JSON sobre HTTP/1.1 y HTTP/2. El puerto HTTPS también puede
servir HTTP/3 sobre QUIC cuando se define `http3_enabled: true` y el nodo tiene
un certificado HTTPS. HTTP/3 usa los mismos endpoints y los mismos formatos de
solicitud y de respuesta. Solo cambia el transporte entre el cliente y el nodo.
Para ver los requisitos, consulta
[Configuración](/docs/configuration#http3-on-the-https-port).

## Estado y errores {#status-and-errors}

Una respuesta exitosa tiene `"status": "ok"`. Una respuesta fallida tiene
`"status": "failed"` y, cuando hay uno disponible, un código de error de
CamusDB:

```json
{
  "status": "failed",
  "code": "CADB0400",
  "message": "error message"
}
```

El estado HTTP depende del código de error. Por ejemplo:

| Error | Estado HTTP |
| --- | --- |
| `CADB0400` una entrada no válida, como un cuerpo JSON mal formado | 400 |
| `CADB0406` un error de sintaxis, o `CADB0301` un `NULL` en una columna `NOT NULL` | 400 |
| `CADB0010` la base de datos no existe, o `CADB0011` la tabla no existe | 404 |
| `CADB0300` una clave duplicada, o `CADB0304` una violación de clave foránea | 409 |
| `CADB0502`, `CADB0504` o `CADB0505`: un conflicto de transacción. Ejecuta la transacción otra vez desde `BEGIN`. | 409 |
| `CADB0557` una sentencia que supera `max_statement_bytes` | 413 |
| `CADB0509` el resultado de un commit todavía no se conoce. Envía el mismo `COMMIT` otra vez. | 500 |
| `CADB0837` un daño en el almacenamiento, u otro error interno | 500 |

Un error del cliente devuelve un estado 4xx. Un conflicto de transacción
reintentable devuelve 409, para que un balanceador de carga no marque un nodo
como fallido durante la contención. Un error interno devuelve un estado 5xx.

Varios códigos comparten un mismo estado. Esto significa que un cliente debería
clasificar un error por su `code`, y no por el estado HTTP. Para ver la lista de
códigos, consulta [Códigos de error](/docs/error-codes).

Cada endpoint que lee un cuerpo JSON devuelve `CADB0400` y HTTP 400 para un
cuerpo mal formado, también para una mitad aislada y escapada de un par
sustituto. El mensaje indica la ruta JSON y la posición del byte, por ejemplo
`The request body is not valid JSON at $.parameters.@a.strValue (line 1, byte 97).`
Los [endpoints del clúster](/docs/cluster) bajo `/v1/cluster/` ponen este
mensaje en `reason`, porque su respuesta no tiene `code`. El texto SQL y los
parámetros en un JSON válido siguen las
[reglas de validación del motor](/docs/data-types#characters-and-valid-unicode).

## Límites de las solicitudes {#request-limits}

El SQL inline puede tener como máximo 8 MiB de UTF-8 por defecto
(`max_statement_bytes`). Una sentencia más larga devuelve `CADB0557` y HTTP 413
antes de que se analice. Los valores de los parámetros vinculados no cuentan
para ese límite.

Una respuesta en búfer de `/execute-sql-query` o de `/query` puede tener como
máximo 1,000,000 filas o 256 MiB de memoria estimada por defecto. Un resultado
más grande devuelve `CADB0556` antes del commit, y se hace rollback de la
sentencia. Para lecturas grandes, usa `/execute-sql-query-stream` o paginación.
Ten en cuenta que una escritura con `RETURNING` puede guardar sus filas en búfer
antes del commit. Esto significa que el endpoint de streaming no siempre evita
el límite.

Estos límites acotan los recursos de un nodo. No son rate limits para cada
cliente. Para ver los ajustes, consulta
[Límites de recursos de las solicitudes](/docs/settings-reference#request-resource-limits).

## Cancelación {#cancellation}

Si un cliente HTTP cancela una solicitud o se desconecta durante una consulta,
CamusDB cancela la consulta. Los scans y los demás operadores se detienen en su
siguiente lectura del almacenamiento o en el siguiente límite entre operadores.
Si un cliente deja de leer un stream antes de tiempo, el servidor limpia la
consulta. Para lecturas largas, deberías usar el endpoint de streaming cuando tu
cliente puede procesar las filas una por una.

Un cliente desconectado no iniciará una transacción de escritura nueva ni
provocará otro reintento Serializable. Una escritura que ya empezó todavía puede
hacer commit. El servidor registra las solicitudes HTTP canceladas con el estado
499. Una desconexión por sí sola deja al cliente sin conocer el resultado de la
escritura.

## Autenticación {#authentication}

Un driver recibe las credenciales en su configuración. Un cliente HTTP directo
las cambia por un bearer token a través de `/login`:

```http
POST /login
Content-Type: application/json

{ "user": "admin", "password": "secret" }
```

Respuesta exitosa:

```json
{
  "status": "ok",
  "token": "camus_<id>.<secret>",
  "expiresAtUnixMs": 1785270000000,
  "expiresInSeconds": 900
}
```

Envía el token en las solicitudes posteriores:

```http
Authorization: Bearer camus_<id>.<secret>
```

Para revocar el token actual, llama a `/logout` con el mismo encabezado.

`expiresAtUnixMs` es el vencimiento del token, en UTC. `expiresInSeconds` es el
mismo vencimiento como una duración que midió el servidor. Un cliente que
renueva el token con un temporizador puede usarlo, y no necesita confiar en su
reloj local.

Para ver la configuración, los privilegios y las reglas de TLS, consulta
[Autenticación y autorización](/docs/sql-authentication).

## Valores de columna {#column-values}

Los cuerpos de las solicitudes envían los valores como objetos `ColumnValue`,
por ejemplo en los parámetros SQL y en los filtros de las operaciones directas
sobre filas. Las filas del resultado usan una forma más compacta. Para esa
forma, consulta [`POST /execute-sql-query`](#post-execute-sql-query).

Un `ColumnType` es el número de su valor de enum:

| Valor | Tipo |
| --- | --- |
| `0` | null |
| `1` | id / object id |
| `2` | int64 |
| `3` | string |
| `4` | bool |
| `5` | float64 |
| `6` | float32 |
| `7` | bytes |
| `8` | date |
| `9` | datetime |
| `10` | array |
| `11` | uuid |
| `12` | numeric |
| `13` | jsonb |

```json
{ "type": 3, "strValue": "R2-D2", "longValue": 0, "floatValue": 0, "boolValue": false }
{ "type": 2, "strValue": null, "longValue": 1977, "floatValue": 0, "boolValue": false }
{ "type": 5, "strValue": null, "longValue": 0, "floatValue": 12.5, "boolValue": false }
{ "type": 6, "strValue": null, "longValue": 0, "floatValue": 12.5, "boolValue": false }
{ "type": 4, "strValue": null, "longValue": 0, "floatValue": 0, "boolValue": true }
{ "type": 1, "strValue": "507f1f77bcf86cd799439011", "longValue": 0, "floatValue": 0, "boolValue": false }
{ "type": 7, "bytesValue": "3q2+7w==", "longValue": 0, "floatValue": 0, "boolValue": false }
{ "type": 8, "longValue": 639039456000000000, "isoValue": "2026-03-15" }
{ "type": 9, "longValue": 639039888000000000, "isoValue": "2026-03-15T12:00:00.0000000Z" }
{ "type": 10, "arrayElementType": 2, "arrayValues": [{ "type": 2, "longValue": 42 }] }
{ "type": 11, "strValue": "550e8400-e29b-41d4-a716-446655440000", "longValue": 0, "uuidHigh": 0 }
{ "type": 12, "strValue": "12345678901234567890.123456789" }
{ "type": 13, "strValue": "{\"kind\": \"login\", \"user\": {\"id\": 7}}" }
```

| Tipo | Reglas |
| --- | --- |
| Bytes | Los literales SQL usan hexadecimal (`X'...'`). JSON usa base64 en `bytesValue`. |
| Vector | Un valor `BYTES` con los elementos float32 empaquetados, como base64 en `bytesValue`. Por ejemplo, `[0.0, 1.0]` es `{"type": 7, "bytesValue": "AAAAAAAAgD8="}`. Para el formato de los bytes, consulta [Búsqueda vectorial](/docs/vector-search#how-a-vector-is-stored). |
| Date, datetime | `longValue` tiene el valor guardado como ticks UTC. Las respuestas también tienen un `isoValue`. |
| UUID | En una solicitud, pasa el texto canónico o 32 dígitos hexadecimales en `strValue`. Las respuestas también tienen un `uuidValue`. |
| Numeric | En una solicitud, pasa texto decimal en `strValue`. El valor se redondea a nueve dígitos fraccionarios si es necesario. Un valor fuera de rango devuelve `CADB0417`. Las respuestas tienen el texto canónico en `numericValue`. |
| Float no finito | Una cadena JSON, como `"NaN"` o `"-Infinity"`. Se usa en `floatValue` de una solicitud y en las celdas del resultado. Consulta [Valores de punto flotante](/docs/data-types#floating-point-values). |

### Valores JSONB {#jsonb-values}

Para un parámetro `JSONB`, pasa el texto JSON en `strValue` con `type` 13:
`{"type": 13, "strValue": "<json text>"}`. Un valor de tipo cadena que se
escribe en una columna `JSONB` también funciona.

En las filas del resultado, una columna `JSONB` tiene el tipo `13`. Por defecto,
cada celda es el documento como JSON nativo en la fila, y los números tienen
todos sus dígitos.

En esta forma por defecto, un documento JSON `null` y una celda SQL `NULL` son
los dos el token `null`. Un cliente no puede distinguirlos. Si el cliente vuelve
a escribir el valor, puede guardar un SQL `NULL` en lugar del documento.

Para distinguir los dos valores, define `"jsonbAsText": true` en el cuerpo de la
solicitud. La opción se aplica a los endpoints de consulta y a las filas
`RETURNING` de `/execute-sql-non-query`. Entonces, cada celda `JSONB` es una
cadena JSON con el texto del documento. SQL `NULL` es el token `null`.

| Valor | Forma por defecto | Forma de texto |
| --- | --- | --- |
| SQL `NULL` | `null` | `null` |
| JSON `null` | `null` | `"null"` |
| `"abc"` | `"abc"` | `"\"abc\""` |
| `{"a": 1}` | `{"a": 1}` | `"{\"a\": 1}"` |

La respuesta marca cada columna `JSONB` que usa la forma de texto:

```json
{"name": "payload", "type": 13, "jsonbAsText": true}
```

Decodifica una celda como texto si su columna tiene esta marca. Un servidor que
no conoce la opción la ignora y envía la forma por defecto. Un documento de tipo
cadena como `"abc"` es válido en las dos formas. Esto significa que la marca es
la única prueba segura.

Para el tipo `JSONB` y sus operadores, consulta [Documentos JSON](/docs/json).

## Salud {#health}

### `GET /ping` {#get-ping}

Devuelve el estado del servidor y la hora UTC. `GET /health` es un alias que
devuelve la misma respuesta. Ninguno de los dos necesita una credencial.

```json
{
  "status": "ok",
  "dateTime": "2026-05-28T18:30:00.0000000Z"
}
```

## Bases de datos {#databases}

Crea una base de datos antes de que otras sentencias usen su nombre.

### `POST /create-db` {#post-create-db}

```json
{
  "databaseName": "app",
  "ifNotExists": true
}
```

### `POST /drop-db` {#post-drop-db}

```json
{
  "databaseName": "app"
}
```

Este endpoint elimina una base de datos existente. Para una eliminación que
puedes repetir, usa SQL:

```json
{
  "sql": "DROP DATABASE IF EXISTS app"
}
```

SQL también puede cambiar el nombre de una base de datos, con `RENAME DATABASE`
o con la misma sentencia escrita como `ALTER DATABASE ... RENAME TO`:

```json
{
  "sql": "RENAME DATABASE app TO app_prod"
}
```

### `POST /close-db` {#post-close-db}

```json
{
  "databaseName": "app"
}
```

## Tablas {#tables}

### `POST /create-table` {#post-create-table}

```json
{
  "databaseName": "app",
  "tableName": "robots",
  "ifNotExists": true,
  "columns": [
    { "name": "id", "type": "id", "primary": true, "notNull": true, "defaultValue": null },
    { "name": "parent_id", "type": "id", "notNull": false, "defaultValue": null },
    { "name": "name", "type": "string", "maxLength": 64, "notNull": true, "defaultValue": null },
    { "name": "payload", "type": "bytes", "notNull": false, "defaultValue": null },
    { "name": "tags", "type": "array", "arrayElementType": "string", "notNull": false, "defaultValue": null },
    {
      "name": "year",
      "type": "int64",
      "notNull": false,
      "defaultValue": {
        "type": 2,
        "strValue": null,
        "longValue": 2024,
        "floatValue": 0,
        "boolValue": false
      }
    }
  ],
  "foreignKeys": [
    {
      "name": "robots_parent_fk",
      "columns": ["parent_id"],
      "referencedTable": "robots",
      "referencedColumns": ["id"],
      "onDelete": "restrict",
      "onUpdate": "no action"
    }
  ]
}
```

| Nombre del tipo | Alias |
| --- | --- |
| `id` | |
| `int64` | `int`, `integer` |
| `float64`, `float32` | `real` |
| `bool` | |
| `string` | `char`, `varchar`, `text` |
| `date`, `datetime` | `timestamp` |
| `bytes` | `blob` |
| `uuid` | `guid` |
| `numeric` | `decimal` |
| `jsonb` | |
| `array` | Define el tipo de los elementos en `arrayElementType`. |

Los nombres de los tipos no distinguen entre mayúsculas y minúsculas. Usa
`maxLength` para limitar los valores `string` y `bytes`. Para ver los nombres de
los tipos SQL y los formatos de los literales, consulta
[Tipos de datos](/docs/data-types).

Usa `foreignKeys` para declarar claves foráneas a nivel de tabla. Una entrada
necesita un `name` y las `columns` de la tabla hija. También necesita un
`referencedTable`. Un `referencedColumns` vacío hace referencia a la clave
primaria de la tabla padre. `onDelete` y `onUpdate` aceptan `"no action"` y
`"restrict"`. Otras acciones, como `cascade`, devuelven `CADB0533`. Consulta
[Claves foráneas](/docs/foreign-keys).

## Ejecución de SQL {#sql-execution}

Deberías usar los endpoints de SQL cuando puedas. Admiten todo el SQL de
CamusDB, y las operaciones directas sobre filas admiten una parte pequeña.

Las solicitudes SQL en autocommit usan el aislamiento Serializable por defecto.
Una solicitud que inicia una transacción puede tener los siguientes campos
opcionales:

| Campo | Valores |
| --- | --- |
| `isolationLevel` | `"Serializable"` o `"ReadCommitted"` |
| `transactionMode` | `"ReadWrite"` o `"ReadOnly"` |
| `locking` | `"Pessimistic"` o `"Optimistic"`, para una solicitud que escribe |
| `priority` | De `"Background"` a `"Critical"`. Consulta [Prioridad de las transacciones](/docs/transaction-priority). |

Estos campos se ignoran cuando la solicitud continúa una transacción existente
con `txnIdPT` y `txnIdCounter`. Una solicitud de solo lectura a
`/execute-sql-query` también ignora `locking`. No abre una transacción de
escritura, y no comprueba conflictos de escritura.

Una sentencia que cambia datos o el esquema, enviada con
`"transactionMode": "ReadOnly"`, devuelve HTTP 400 con `CADB0849`
(`ReadOnlyTransaction`). Por ejemplo, un DDL en `/execute-sql-ddl` o `nextval()`
en `/execute-sql-query` devuelve este error. Se devuelve el mismo error en una
transacción que se inició como de solo lectura. Para ver la lista completa,
consulta [Transacciones de solo lectura](/docs/sql-transactions#read-only-transactions).

### `POST /execute-sql-ddl` {#post-execute-sql-ddl}

Para el SQL que cambia el esquema:

```json
{
  "databaseName": "app",
  "sql": "CREATE TABLE IF NOT EXISTS robots (id OID PRIMARY KEY NOT NULL, name STRING NOT NULL, year INT64)",
  "parameters": null
}
```

Las sentencias a nivel de servidor, como `CREATE DATABASE`, pueden omitir
`databaseName`:

```json
{
  "sql": "CREATE DATABASE IF NOT EXISTS app",
  "parameters": null
}
```

Las consultas operativas a nivel de servidor, como `SHOW ENGINE STATS`, también
pueden omitir `databaseName`.

Respuesta:

```json
{ "status": "ok", "rows": 2, "warning": null }
```

`rows` es el número de filas que escribió la sentencia, por ejemplo las filas
que copió `CREATE TABLE ... AS SELECT`. Es `0` para un DDL que no escribe filas.
`warning` es `null`, salvo que haya algo que informar. Por ejemplo, una copia
con lectura histórica (*time travel*) que no lee filas devuelve una advertencia.
Consulta
[Copiar resultados de consultas](/docs/insert-select-and-ctas#row-counts-and-empty-copy-warnings).

### `POST /execute-sql-query` {#post-execute-sql-query}

Para las sentencias `SELECT` y `SHOW`:

```json
{
  "databaseName": "app",
  "sql": "SELECT id, name FROM robots WHERE year >= @year ORDER BY name ASC",
  "isolationLevel": "Serializable",
  "transactionMode": "ReadOnly",
  "parameters": {
    "@year": {
      "type": 2,
      "strValue": null,
      "longValue": 1970,
      "floatValue": 0,
      "boolValue": false
    }
  }
}
```

Respuesta:

```json
{
  "status": "ok",
  "total": 1,
  "columns": [
    { "name": "id", "type": 1 },
    { "name": "name", "type": 3 }
  ],
  "rows": [
    ["507f1f77bcf86cd799439011", "R2-D2"]
  ],
  "code": null,
  "message": null,
  "causalToken": { "n": 1, "l": 1792500000000, "c": 0 },
  "serverTimeMs": 2.4,
  "cacheStatus": null,
  "cacheBypassReason": null,
  "cachedAtHlc": null,
  "ageMs": null,
  "cacheName": null
}
```

`columns` lista las columnas de salida en orden, con el `ColumnType` numérico de
cada una. Está presente también cuando `rows` está vacío. Cada entrada de `rows`
es un array posicional: `rows[r][c]` es el valor de `columns[c]`. Los valores
son valores JSON, y no objetos `ColumnValue`:

| Tipo de columna | Valor JSON |
| --- | --- |
| id, string | cadena |
| int64, float64, float32 | número |
| bool | `true` o `false` |
| bytes | cadena base64 |
| date, datetime | número de ticks UTC |
| uuid | array de dos números int64, `[high, low]` |
| numeric | texto decimal, como `"19.99"` |
| jsonb | el documento, o texto con `jsonbAsText` |
| array | Array JSON con los valores de los elementos. La columna también tiene un `elementType`. |

Un SQL `NULL` es un `null` de JSON. Los campos de caché son `null`, salvo que la
consulta tenga un hint de caché. Consulta
[Caché de resultados de consultas](/docs/query-result-cache).

`causalToken` es un timestamp del clúster, con las partes de un valor del
[reloj lógico híbrido (HLC)](/docs/concepts#hlc). Devuélvelo como `causalToken`
en la siguiente consulta en autocommit o en la siguiente solicitud a
`/start-transaction`. Así, la lectura ve tus escrituras anteriores, también en
otro nodo. El límite inferior de una transacción explícita se fija cuando se
inicia. Los tokens de sus sentencias posteriores no lo mueven.

También puedes enviar a este endpoint una escritura con una lista `RETURNING`.
La respuesta tiene la misma forma: `columns` y después `rows`.

Para recibir metadatos orientativos de enrutamiento, define
`routingAcceptVersion: 1` en la solicitud. Entonces, una respuesta que cumple
los requisitos tiene un objeto `routing`. Consulta
[Recomendaciones de enrutamiento de SQL](/docs/sql-routing-advice).

Este endpoint admite lecturas históricas con `AS OF SYSTEM TIME`. La sentencia
debe ser un `SELECT` de solo lectura en modo autocommit:

```json
{
  "databaseName": "app",
  "sql": "SELECT id, name FROM robots AS OF SYSTEM TIME '-10s' WHERE year >= @year",
  "transactionMode": "ReadOnly",
  "parameters": {
    "@year": {
      "type": 2,
      "longValue": 1970
    }
  }
}
```

Las reglas de SQL también se aplican sobre HTTP. La cláusula no se puede usar en
una transacción explícita, y un valor no válido devuelve `CADB0409`
`InvalidAsOfSystemTime`. Consulta [Lecturas históricas](/docs/time-travel-reads).

### `POST /execute-sql-query-stream` {#post-execute-sql-query-stream}

Para resultados grandes de `SELECT` o `SHOW`, usa el endpoint de streaming:

```json
{
  "databaseName": "app",
  "sql": "SELECT id, name FROM robots ORDER BY name",
  "isolationLevel": "Serializable",
  "transactionMode": "ReadOnly",
  "parameters": null
}
```

El cuerpo de la solicitud tiene la misma forma que en `/execute-sql-query`. La
respuesta es un valor JSON por línea, con el tipo de contenido
`application/x-ndjson`:

```json
{"status":"ok","columns":[{"name":"id","type":1},{"name":"name","type":3}]}
["507f1f77bcf86cd799439011","R2-D2"]
["507f1f77bcf86cd799439012","C-3PO"]
{"status":"ok","total":2,"serverTimeMs":3.1}
```

La primera línea es el encabezado del esquema. Cada fila es un array posicional,
en el orden de las columnas del encabezado. La última línea es un trailer con el
estado final, el número de filas, un token causal si existe y el tiempo del
servidor.

Si ocurre un error antes de la primera línea, la respuesta es un error JSON
normal con el estado HTTP que le corresponde. Si ocurre un error después de que
empieza el stream, el estado HTTP ya es `200`. Entonces, el error está en el
trailer:

```json
{"status":"failed","total":128,"code":"CADB0502","message":"transaction conflict","serverTimeMs":12.4}
```

Un stream en autocommit hace un solo intento. Es posible que las filas ya se
hayan enviado antes del commit. Esto significa que el servidor no puede volver a
ejecutar la sentencia después de un conflicto Serializable tardío. El endpoint
con búfer sí puede. Usa `/execute-sql-query` cuando los reintentos automáticos
importan más que la entrega incremental, o usa una transacción explícita y
reintenta desde el cliente.

### `POST /execute-sql-non-query` {#post-execute-sql-non-query}

Para las sentencias DML y `CANCEL QUERY`:

```json
{
  "databaseName": "app",
  "sql": "UPDATE robots SET name = @name WHERE id = @id",
  "parameters": {
    "@name": { "type": 3, "strValue": "Artoo", "longValue": 0, "floatValue": 0, "boolValue": false },
    "@id": { "type": 1, "strValue": "507f1f77bcf86cd799439011", "longValue": 0, "floatValue": 0, "boolValue": false }
  }
}
```

Respuesta:

```json
{
  "status": "ok",
  "rows": 1
}
```

La respuesta también puede tener un `warning`, con el mismo significado que en
`/execute-sql-ddl`. Por ejemplo, una copia histórica con `INSERT ... SELECT`
que no lee filas tiene una advertencia.

Una escritura con una lista `RETURNING` también puede usar este endpoint. `rows`
es el número de filas afectadas, y la respuesta agrega `columns` y
`returningRows`:

```json
{
  "status": "ok",
  "rows": 1,
  "columns": [{ "name": "id", "type": 1 }],
  "returningRows": [["507f1f77bcf86cd799439011"]]
}
```

Si solo necesitas el número de filas, define `discardReturningRows: true` en el
cuerpo de la solicitud. La lista `RETURNING` y los privilegios se siguen
comprobando igual que sin la opción.

Para recibir metadatos orientativos de enrutamiento, define
`routingAcceptVersion: 1`. Consulta
[Recomendaciones de enrutamiento de SQL](/docs/sql-routing-advice).

### Lecturas que toman locks {#locking-reads}

`SELECT ... FOR UPDATE` usa los endpoints de consulta, pero necesita una
transacción de escritura. Una lectura en autocommit que toma locks hace commit y
libera sus locks antes de enviar las filas. Si un `UPDATE` posterior depende del
lock, usa una transacción explícita. Para `SKIP LOCKED` en autocommit, pasa
`"isolationLevel": "ReadCommitted"`. Para ver las reglas y los códigos de error,
consulta [Lecturas que toman locks](/docs/sql-queries#for-update).

## Sentencias preparadas {#prepared-statements}

Una sentencia preparada permite que un cliente registre SQL una vez y después lo
ejecute muchas veces por su handle, con valores diferentes. Es útil para las
sentencias parametrizadas frecuentes. Puedes preparar consultas y sentencias
DML. `/execute-sql-ddl` devuelve un error para un handle.

### `POST /prepare-sql-statement` {#post-prepare-sql-statement}

```json
{
  "databaseName": "app",
  "sql": "UPDATE robots SET name = @name, year = @year WHERE id = @id"
}
```

Respuesta:

```json
{
  "status": "ok",
  "statementId": "opaque-node-local-handle",
  "parameterNames": ["@name", "@year", "@id"]
}
```

`parameterNames` lista los nombres distintos de los placeholders en el orden de
vinculación, es decir, en el orden de su primera aparición. Cada nombre tiene su
`@` inicial. Un nombre que aparece más de una vez ocupa una sola posición. La
lista incluye los placeholders de las subconsultas.

Una preparación analiza y registra la sentencia, pero no comprueba privilegios.
La autorización ocurre en el momento de la ejecución, para el principal de esa
solicitud, como en una sentencia inline. Esto significa que una preparación
revela un solo dato: si el SQL se puede analizar. Una sentencia que no se puede
analizar falla en la preparación.

### Ejecuta una sentencia preparada {#execute-a-prepared-statement}

Envía `statementId` y `positionalParameters` a un endpoint de ejecución, como
`/execute-sql-non-query`:

```json
{
  "statementId": "opaque-node-local-handle",
  "positionalParameters": [
    { "type": 3, "strValue": "Artoo" },
    { "type": 2, "longValue": 1977 },
    { "type": 1, "strValue": "507f1f77bcf86cd799439011" }
  ]
}
```

`positionalParameters[i]` se vincula con `parameterNames[i]` de la respuesta de
la preparación. El número de valores debe ser igual al número de nombres, o la
solicitud devuelve `CADB0400`. Cada valor usa la codificación del mapa
`parameters` inline. Los nombres no se envían. Esto significa que un cliente que
vincula por nombre asigna sus argumentos a las posiciones por su cuenta.

Cuando envías `statementId`, omite `sql`, `databaseName` y los parámetros con
nombre. Los demás campos de la solicitud funcionan igual que en una sentencia
inline, por ejemplo los IDs de transacción y `causalToken`.

### `POST /close-sql-statement` {#post-close-sql-statement}

```json
{ "statementId": "opaque-node-local-handle" }
```

Un cierre repetido no causa problemas. Puedes omitir el cierre: el servidor
libera los handles que quedan inactivos. Sin embargo, un cliente que prepara un
número ilimitado de sentencias distintas llega a su límite.

### Tiempo de vida de un handle {#handle-lifetime}

Un handle de REST es una cadena opaca. Pertenece al nodo y al principal que lo
preparó. Se libera con un cierre, con el timeout por inactividad o con un
reinicio. Un handle no se replica a otro nodo.

HTTP no tiene una sesión en la que el servidor pueda confiar. Las conexiones se
agrupan en pools, y los balanceadores de carga las mueven. Por este motivo, un
handle no se puede adivinar, el servidor guarda su propietario cuando lo
registra, y un timeout por inactividad libera un handle que un cliente no cierra.

### Recupérate de `CADB0520` {#recover-from-cadb0520}

Una ejecución devuelve `CADB0520` (`UnknownPreparedStatement`, HTTP 404) cuando
el nodo no conoce su handle. Es un caso normal: prepara la sentencia otra vez y
después vuelve a ejecutar la solicitud una vez. El error ocurre cuando:

- El handle no se usó durante más tiempo que
  `prepared_statement_idle_timeout_ms`.
- El nodo se reinició.
- Un balanceador de carga envió la solicitud a otro nodo.
- El handle pertenece a otro principal. Este caso devuelve el mismo error a
  propósito. Un error distinto le diría a quien llama que existe un handle que
  no le pertenece.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N as Nodo de CamusDB
    C->>N: POST /prepare-sql-statement (database, sql)
    N-->>C: statementId, parameterNames
    C->>N: POST /execute-sql-non-query (statementId, positionalParameters)
    N-->>C: Resultado
    Note over N: El handle expira por inactividad, el nodo se reinicia o la solicitud llega a otro nodo
    C->>N: Ejecuta con el statementId anterior
    N-->>C: 404 CADB0520
    C->>N: Prepara la sentencia otra vez
    N-->>C: statementId nuevo
    C->>N: Repite la ejecución una vez
    C->>N: POST /close-sql-statement
```

Detrás de un balanceador de carga, usa sesiones persistentes (*sticky
sessions*). También puedes aceptar una preparación nueva por nodo para cada
sentencia. Después del calentamiento, hay un registro por nodo.

En el endpoint de streaming, el handle se resuelve antes de enviar cualquier
byte. Esto significa que un 404 llega como un error JSON normal, y no en medio
de un stream.

Para ver las sentencias que puedes preparar y los límites, consulta
[Parámetros y sentencias preparadas](/docs/prepared-statements).

## Operaciones directas sobre filas {#direct-row-operations}

Los endpoints directos reciben filtros en lugar de una cadena SQL. Un filtro
compara una columna con un `ColumnValue`, con un operador como `>=`.
`OrderType` también es un número: `0` es ascendente y `1` es descendente.

```json
{
  "columnName": "year",
  "op": ">=",
  "value": {
    "type": 2,
    "strValue": null,
    "longValue": 1970,
    "floatValue": 0,
    "boolValue": false
  }
}
```

El objeto `values` de `/insert` y `/update` debe nombrar cada columna una sola
vez. Una clave repetida, también con otras mayúsculas y minúsculas, devuelve
HTTP 400 y `CADB0403` antes de que se escriba nada.

### `POST /insert` {#post-insert}

```json
{
  "databaseName": "app",
  "tableName": "robots",
  "values": {
    "id": { "type": 1, "strValue": "507f1f77bcf86cd799439011", "longValue": 0, "floatValue": 0, "boolValue": false },
    "name": { "type": 3, "strValue": "R2-D2", "longValue": 0, "floatValue": 0, "boolValue": false },
    "year": { "type": 2, "strValue": null, "longValue": 1977, "floatValue": 0, "boolValue": false }
  }
}
```

### `POST /query` {#post-query}

```json
{
  "databaseName": "app",
  "tableName": "robots",
  "filters": [
    {
      "columnName": "year",
      "op": ">=",
      "value": { "type": 2, "strValue": null, "longValue": 1970, "floatValue": 0, "boolValue": false }
    }
  ],
  "orderBy": [
    { "columnName": "year", "type": 1 }
  ]
}
```

Ten en cuenta que, en la versión actual, una solicitud a `/query` con `orderBy`
devuelve HTTP 500 con un error interno. Para ordenar filas, usa SQL con
`ORDER BY`.

### `POST /query-by-id` {#post-query-by-id}

```json
{
  "databaseName": "app",
  "tableName": "robots",
  "id": "507f1f77bcf86cd799439011"
}
```

`/update` y `/delete` necesitan al menos un filtro. Si faltan los filtros o
están vacíos, la solicitud devuelve HTTP 400 y `CADB0400`, y también se aborta
una transacción explícita. Para cambiar todas las filas, usa SQL con
`WHERE TRUE`.

### `POST /update` {#post-update}

```json
{
  "databaseName": "app",
  "tableName": "robots",
  "values": {
    "name": { "type": 3, "strValue": "Artoo", "longValue": 0, "floatValue": 0, "boolValue": false }
  },
  "filters": [
    {
      "columnName": "id",
      "op": "=",
      "value": { "type": 1, "strValue": "507f1f77bcf86cd799439011", "longValue": 0, "floatValue": 0, "boolValue": false }
    }
  ]
}
```

### `POST /delete` {#post-delete}

```json
{
  "databaseName": "app",
  "tableName": "robots",
  "filters": [
    {
      "columnName": "year",
      "op": "<",
      "value": { "type": 2, "strValue": null, "longValue": 1970, "floatValue": 0, "boolValue": false }
    }
  ]
}
```

## Transacciones explícitas {#explicit-transactions}

Inicia una transacción:

### `POST /start-transaction` {#post-start-transaction}

```json
{
  "databaseName": "app",
  "isolationLevel": "Serializable",
  "transactionMode": "ReadWrite",
  "locking": "Pessimistic",
  "priority": "Normal"
}
```

Las cuatro opciones son opcionales. Por defecto, una transacción es Serializable
y de lectura y escritura, con locking pesimista y prioridad normal.

| Opción | Cuándo usarla |
| --- | --- |
| `"ReadCommitted"` | Cuando quieres bajar del aislamiento Serializable por defecto. |
| `"ReadOnly"` con `"Serializable"` | Para una transacción con un snapshot estable. Las escrituras y el DDL en ella devuelven `CADB0849`. |
| `"Optimistic"` | Para detectar conflictos en el commit, en lugar de tomar locks explícitos durante la transacción. |
| `priority` | Para ordenar la admisión bajo una compuerta de concurrencia configurada. Consulta [Prioridad de las transacciones](/docs/transaction-priority). |

Un valor desconocido de locking o de prioridad devuelve `CADB0400`
(`InvalidInput`).

El `causalToken` opcional lleva el timestamp del último commit a `BEGIN`:

```json
{
  "databaseName": "app",
  "isolationLevel": "ReadCommitted",
  "causalToken": { "n": 1, "l": 1792500000000, "c": 0 }
}
```

Usa el token que devolvió tu último commit, con sus tres campos. Así, los
snapshots de las sentencias de una transacción Read Committed son al menos tan
recientes como ese timestamp. Esto significa que una lectura en un nodo con un
reloj más lento no deja de ver el commit anterior.

Respuesta:

```json
{
  "status": "ok",
  "txnIdPT": 123,
  "txnIdCounter": 1
}
```

Para usar la transacción, pasa `txnIdPT` y `txnIdCounter` en las solicitudes
posteriores de SQL o de operaciones directas sobre filas:

```json
{
  "databaseName": "app",
  "txnIdPT": 123,
  "txnIdCounter": 1,
  "sql": "INSERT INTO robots (id, name) VALUES (GEN_ID(), 'K-2SO')"
}
```

Haz commit o rollback:

### `POST /commit-transaction` {#post-commit-transaction}

```json
{
  "databaseName": "app",
  "txnIdPT": 123,
  "txnIdCounter": 1
}
```

Un commit exitoso devuelve su token causal y su timestamp de commit:

```json
{
  "status": "ok",
  "causalToken": { "n": 1, "l": 1792500000008, "c": 8 },
  "commitTimestamp": { "n": 1, "l": 1792500000000, "c": 0 }
}
```

- `commitTimestamp` es el timestamp HLC de todas las escrituras de la
  transacción. Dos transacciones que escriben la misma fila quedan en el orden
  de sus timestamps de commit. Si una transacción lee un valor que escribió otra
  transacción, el orden es seguro solo con locking optimista o con validación de
  lecturas. Con el locking pesimista por defecto, el commit posterior puede
  tener un timestamp menor. Es `null` para una transacción que no escribió, o
  que hizo rollback. Las respuestas en autocommit no lo tienen. Un reintento del
  commit después de `CADB0509` devuelve el mismo valor.
- `causalToken` es mayor que el timestamp de commit. Para ver el commit en otros
  nodos, envía el token en la siguiente solicitud a `/start-transaction` o a
  `/execute-sql-query` en autocommit.

### `POST /rollback-transaction` {#post-rollback-transaction}

```json
{
  "databaseName": "app",
  "txnIdPT": 123,
  "txnIdCounter": 1
}
```

Si un commit o un rollback devuelve `CADB0509` `TransactionFinalizeUnresolved`,
envía la misma solicitud otra vez con los mismos IDs de transacción. No inicies
una transacción nueva, y no vuelvas a ejecutar las sentencias. Es posible que el
commit original ya se haya hecho en el servidor.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N as Nodo de CamusDB
    C->>N: POST /start-transaction
    N-->>C: txnIdPT y txnIdCounter
    C->>N: POST /execute-sql-non-query con los IDs
    N-->>C: status ok y rows
    C->>N: POST /commit-transaction con los IDs
    N-->>C: CADB0509
    Note over C: Conserva los mismos IDs. No vuelvas a ejecutar las sentencias.
    C->>N: POST /commit-transaction con los mismos IDs
    N-->>C: Resultado final del commit
```

Un rollback es idempotente para cada ID de transacción. Si ya se hizo rollback
de la transacción y el servidor ya no hace seguimiento de ella, el rollback
tiene éxito sin ningún efecto. Si hay un commit o un rollback en curso para el
mismo ID, la solicitud devuelve `CADB0501` `TransactionAlreadyCompleted`, y el
servidor no adivina el resultado.
