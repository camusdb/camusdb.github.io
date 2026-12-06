---
sidebar_position: 7.3
description: "El paquete npm camusdb conecta aplicaciones de Node.js con CamusDB desde TypeScript o JavaScript, con parámetros con tipo y reintentos automáticos de los conflictos serializables."
translation_source: 1441d753fb40b7adb3f3f00eec544416ccdbc038
---

# TypeScript

El paquete `camusdb` conecta una aplicación de Node.js, como un servidor web o
un worker en segundo plano, con CamusDB. No escribes llamadas HTTP ni gRPC a
mano. Pasas parámetros con tipo, y `transaction()` reintenta los conflictos
serializables por ti. En un clúster, el enrutamiento aprendido puede enviar una
sentencia directamente al nodo líder de sus datos. El paquete funciona desde
TypeScript y JavaScript. Esta página describe la versión 0.16.0.

Para una sesión de SQL interactiva, usa [camus-cli](/docs/camus-cli). Para un
script o un trabajo de automatización, usa este driver. Para clientes
personalizados y diagnósticos, consulta la [API HTTP](/docs/http-api).

El conector necesita Node.js 20.19 o posterior en la línea 20, o 22.12 o
posterior. Se distribuye como módulos ECMAScript con declaraciones de
TypeScript. Para una API basada en modelos, el
[adaptador de Prisma](/docs/prisma) se basa en este conector y agrega consultas
con tipo de Prisma Client y una CLI de migraciones.

## Instala el paquete {#install}

```bash
npm install camusdb
```

El transporte gRPC usa dependencias peer opcionales. Instálalas si defines
`protocol: 'grpc'`:

```bash
npm install @grpc/grpc-js @grpc/proto-loader
```

Para recolectar las trazas o las métricas del driver, instala la API opcional de
OpenTelemetry:

```bash
npm install @opentelemetry/api
```

## Crea un cliente {#create-a-client}

Crea un cliente a partir de un objeto de opciones:

```ts
import { CamusClient } from 'camusdb';

const client = new CamusClient({
  endpoint: 'http://localhost:5095',
  database: 'test',
});
```

También puedes usar las claves de la cadena de conexión del driver de .NET:

```ts
const client = CamusClient.fromConnectionString(
  'Endpoint=http://localhost:5095;Database=test;Timeout=30',
);
```

`endpoint` puede ser una URL o varias URL. En una cadena de conexión, separa las
URL con comas. Con varios endpoints, el conector rota entre ellos. Un endpoint
que no responde queda apartado durante 30 segundos.

## Opciones de conexión {#connection-options}

| Opción | Clave de la cadena de conexión | Descripción |
| --- | --- | --- |
| `endpoint` | `Endpoint` | La URL base, o varias URL entre las que rotar. |
| `database` | `Database` | La base de datos que se envía con cada solicitud. |
| `timeoutSeconds` | `Timeout` | El timeout de una solicitud REST en segundos, incluido el cuerpo completo en búfer. `10` por defecto. Las filas en streaming no cuentan. |
| `protocol` | `Protocol` | `rest` (por defecto) o `grpc`. |
| `user` | `User` | El usuario con el que se inicia sesión. También funcionan alias como `Uid`. |
| `password` | `Password` | La contraseña de `user`. `Pwd` es un alias. |
| `accessToken` | `AccessToken` | Un bearer token de otra fuente. |
| `tokenLifetimeSeconds` | `TokenLifetime` | La duración del token que se usa cuando el servidor no indica un vencimiento. `600` por defecto. |
| `maxAutoPrepare` | `MaxAutoPrepare` | La cantidad máxima de sentencias preparadas automáticamente. `128` por defecto. `0` desactiva la preparación automática. |
| `autoPrepareMinUsages` | `AutoPrepareMinUsages` | Las ejecuciones antes de la preparación automática. `2` por defecto. |
| `channelPoolSize` | `ChannelPoolSize` | Los streams de gRPC por cada endpoint. `8` por defecto. |
| `coalescingThreshold` | `CoalescingThreshold` | El umbral de agrupación (*coalescing*) de batches de gRPC. `10` por defecto. `1` desactiva la agrupación. |
| `coalescingDelayMs` | `CoalescingDelay` | El retraso de agrupación de gRPC en milisegundos. `0` por defecto. |
| `requestFrames` | `RequestFrames` | Solo gRPC. Empaqueta las operaciones en espera en un solo mensaje del stream cuando el servidor lo admite. `true` por defecto. |
| `streamDrainTimeoutMs` | `StreamDrainTimeout` | Solo gRPC. Cuánto tiempo puede seguir abierto un stream retirado de la rotación para las transacciones que empezaron en él. `300000` por defecto. |
| `httpVersion` | `HttpVersion` | Solo REST. El `fetch` de Node admite `1.1`, el valor por defecto. `2` y `3` devuelven un error. gRPC usa HTTP/2. |
| `backupEndpoint` | `BackupEndpoint` | El endpoint HTTP de la API de backups. Obligatorio cuando `protocol` es `grpc`. |
| `backupTimeoutSeconds` | `BackupTimeout` | El timeout de la API de backups en segundos. `300` por defecto. |
| `allowInsecureCredentials` | `AllowInsecureCredentials` | Envía credenciales a un endpoint `http://` remoto. Úsalo solo detrás de un terminador TLS de confianza o de un enlace privado. |
| `routingMode` | `RoutingMode` | `auto` (por defecto), `learned` u `off`. |
| `routingNodes` | `RoutingNodes` | El mapa de las identidades de nodo del servidor a los miembros del pool de endpoints. |
| `routingMaxHintAgeMs` | `RoutingMaxHintAge` | El tiempo máximo durante el que se reutiliza una ruta aprendida. `5000` por defecto. |
| `defaultTransactionOptions` | `IsolationLevel`, `TransactionMode`, `Locking` | Los valores por defecto de las transacciones y de las sentencias en autocommit. |
| `jsonb` | `Jsonb` | `parse` (por defecto) o `text`. Consulta [Documentos JSON](#json-documents). |
| `int64` | `Int64` | `auto` (por defecto), `number` o `bigint`. |
| `traceQueryText` | `TraceQueryText` | Agrega el texto SQL a los spans de OpenTelemetry. `false` por defecto. Los literales SQL pueden contener datos sensibles. |

Las claves de la cadena de conexión no distinguen entre mayúsculas y minúsculas,
y se eliminan los espacios a su alrededor. Una clave definida dos veces devuelve
un error. Para usar un punto y coma, o espacios al principio o al final de un
valor, pon el valor entre comillas simples o dobles.

`client.toString()` oculta los secretos, por ejemplo
`CamusClient(Endpoint=...;User=u;Password=***)`. Para escribir en el log una
cadena de conexión sin procesar de forma segura, usa
`redactConnectionString(...)`.

## Consultas y escrituras {#queries-and-writes}

Usa `query<T>()` para un `SELECT` cuyo resultado cabe en memoria:

```ts
interface Robot {
  id: string;
  name: string;
  year: number;
}

const result = await client.query<Robot>(
  'SELECT id, name, year FROM robots WHERE year = @year',
  { year: 1974 },
);

result.rows;
result.columns;
result.rowCount;
```

Si una proyección repite un nombre de columna, el resultado tiene todas las
columnas. La columna de más a la izquierda conserva el nombre original. Los
duplicados posteriores reciben un sufijo, como `name_2`.

Usa `queryOne<T>()` para la primera fila, y `scalar<T>()` para la primera
columna de la primera fila.

Usa `execute()` para las escrituras:

```ts
const result = await client.execute(
  'UPDATE robots SET year = @year WHERE id = @id',
  { year: 1984, id: '507f1f77bcf86cd799439011' },
);

result.affectedRows;
```

Los métodos de consulta también aceptan una escritura con una cláusula
`RETURNING`. Las filas devueltas tienen los valores guardados, por ejemplo los
valores por defecto. `QueryResult.affectedRows` es la cantidad de filas
escritas:

```ts
import { camus } from 'camusdb';

const inserted = await client.query<{ id: string; total: string }>(
  `INSERT INTO orders (id, total)
   VALUES (GEN_ID(), @total)
   RETURNING id, total`,
  { total: camus.numeric('19.99') },
);

const updated = await client.query<{ id: string; status: string }>(
  `UPDATE orders
   SET status = 'paid'
   WHERE id = @id
   RETURNING id, status`,
  { id },
);

inserted.affectedRows;
updated.rows;
```

`execute()` también puede ejecutar una sentencia con `RETURNING`. Sin embargo,
el servidor descarta entonces las filas devueltas, y solo recibes la cantidad.
Para un resultado grande de `RETURNING`, usa `queryStream()`. El `query()` en
búfer recibe todas las filas en una sola respuesta.

Para que la ruta de una sentencia de esquema sea explícita, usa `executeDdl()`.
Usa `insert(table, values)` para el endpoint de inserción con tipos:

```ts
import { CamusObjectId, camus } from 'camusdb';

await client.insert('robots', {
  id: camus.id(CamusObjectId.generateAsString()),
  name: 'R2-D2',
  year: camus.int64(1977),
});
```

### Consultas WITH y escrituras con join {#with-queries-and-joined-writes}

El conector encuentra la sentencia principal después de `WITH`. La trata de la
misma forma que una sentencia sin `WITH`. Usa `execute()` para un `WITH` seguido
de una escritura, o `query()` y `queryStream()` cuando la escritura tiene
`RETURNING`:

```ts
await client.execute(`
  WITH retired AS (SELECT id FROM customers WHERE closed = true)
  DELETE FROM orders AS o USING retired AS r WHERE r.id = o.customer_id
`);
```

Esto también funciona con sentencias preparadas y pipelines. Para las reglas del
servidor, consulta [Consultas WITH](/docs/sql-queries#with-queries) y
[Escrituras con join](/docs/sql-writes#joined-writes).

## Parámetros y tipos {#parameters-and-types}

Los parámetros se vinculan por nombre. La `@` inicial es opcional en el objeto
de parámetros:

```ts
await client.query('SELECT * FROM robots WHERE year = @year', {
  year: 1977,
});
```

El conector infiere el tipo de los valores comunes, como las cadenas y los
objetos `Date`. Cuando la inferencia no puede dar el tipo que necesitas, usa los
helpers `camus.*`:

```ts
import { camus, ColumnType } from 'camusdb';

await client.query('SELECT * FROM events WHERE id = @id AND event_uuid = @uuid', {
  id: camus.id('507f1f77bcf86cd799439011'),
  uuid: camus.uuid('550e8400-e29b-41d4-a716-446655440000'),
  price: camus.numeric('12345678901234567890.123456789'),
  tags: camus.array([], ColumnType.String),
});
```

| Tipo | En JavaScript |
| --- | --- |
| `INT64` | Exacto en los dos transportes. Con `int64: 'auto'`, los valores seguros son un `number`, y los valores más grandes son un `bigint`. Define `int64: 'bigint'` para tener un solo tipo. |
| `NUMERIC` | Texto decimal canónico. JavaScript no tiene un tipo decimal. Vincula los valores exactos con `camus.numeric(value)`, donde `value` puede ser, por ejemplo, una cadena decimal. Un `number` de JavaScript se vincula como `INT64` o `FLOAT64`. |
| `DATE`, `DATETIME` | Objetos `Date` en UTC, con precisión de milisegundos. Para el valor de ticks de .NET sin procesar, usa `ticksToDate` y `dateToTicks`. |
| `BYTES` | `Uint8Array`. |

CamusDB no admite `ARRAY(NUMERIC)`. El conector devuelve `CADB0400` para un
array numérico antes de enviar la solicitud.

Los vectores se guardan en columnas `BYTES` como valores `float32`
little-endian empaquetados:

```ts
import { CamusVector, camus } from 'camusdb';

await client.execute('INSERT INTO docs (id, embedding) VALUES (GEN_ID(), @embedding)', {
  embedding: camus.vector([0.1, 0.2, 0.3]),
});

const row = await client.queryOne<{ embedding: Uint8Array }>('SELECT embedding FROM docs LIMIT 1');
const values = CamusVector.toFloats(row!.embedding);
```

## Intervalos {#intervals}

`CamusInterval` conserva las partes de calendario de un intervalo, como los
meses. No convierte los meses de calendario en una cantidad fija de
milisegundos. Los resultados de intervalo son cadenas. Analízalos cuando
necesites sus partes:

```ts
import { CamusInterval } from 'camusdb';

const rows = await client.query<{ name: string; duration: string }>(
  `SELECT name, finished - started AS duration FROM jobs
   WHERE finished - started > CAST(@limit AS INTERVAL)`,
  { limit: CamusInterval.fromMilliseconds(60 * 60_000) },
);
for (const row of rows.rows) {
  console.log(row.name, CamusInterval.parse(row.duration).toMilliseconds());
}
```

Un parámetro `CamusInterval` se vincula como texto ISO 8601, como `PT1H`.
También puedes pasar texto ISO 8601 a `camus.interval(text)`. En SQL, necesitas
`CAST(@p AS INTERVAL)`. En el helper, `microseconds` es un `bigint`, y
`toString()` devuelve texto ISO 8601. `toMilliseconds()` lanza un `RangeError`
cuando el intervalo tiene meses.

`equals()` compara las tres partes, y SQL compara con 30 días por cada mes. Esto
significa que `P1M` y `P30D` son valores diferentes en el helper, y SQL los
trata como iguales. El servidor no tiene elementos de array de intervalo. Para
enviar texto de intervalo en un array, usa
`camus.array(items, ColumnType.String)`. Para la aritmética de calendario y los
límites, consulta [Intervalos](/docs/data-types#intervals).

## Documentos JSON {#json-documents}

Los objetos de JavaScript se vinculan como [documentos JSONB](/docs/json). Para
otros valores JSON, como texto JSON o un array JSON, usa `camus.jsonb(value)`.
Un array de JavaScript se vincula como `ARRAY`, y una cadena se vincula como
`STRING`.

```ts
await client.execute(
  'INSERT INTO events (id, payload) VALUES (GEN_ID(), @payload)',
  { payload: { kind: 'login', user: { id: 7 } } },
);

const payload = await client.scalar<string>(
  'SELECT payload FROM events LIMIT 1', undefined, { jsonb: 'text' },
);
```

Puedes elegir la decodificación para un cliente, o para una sentencia:

| Modo | Valor devuelto |
| --- | --- |
| `parse` (por defecto) | El valor de JavaScript analizado. Los enteros no seguros se convierten en `bigint`. Los números fraccionarios son un `number`, y pueden perder precisión o ceros finales. |
| `text` | Texto JSON de PostgreSQL, con todos los dígitos y la escala de cada número. |

Para que el texto sea el valor por defecto, define `jsonb: 'text'` en
`CamusClient`. En una cadena de conexión, define `Jsonb=text`.
`formatJsonb(text)` da formato a un documento de la misma forma. En el modo de
texto, un documento JSON null devuelve la cadena `'null'`, y el `NULL` de SQL
devuelve `null`. En el modo de análisis, los dos devuelven `null`.

El servidor no tiene `ARRAY(JSONB)`. Para enviar un array de documentos,
envuélvelo con `camus.jsonb`, y se envía como un solo documento.

## Límites y validación de las respuestas {#response-limits-and-validation}

El cuerpo de una respuesta REST puede tener como máximo 256 MiB, y una línea de
un resultado en streaming, como máximo 64 Mi caracteres. Una respuesta más
grande devuelve un `CamusError`. Para resultados grandes, usa `queryStream()` o
paginación.

El timeout de REST cubre el cuerpo y los encabezados, también en las llamadas de
inicio de sesión y de administración. Las filas en streaming no cuentan para ese
timeout. El streaming de gRPC tiene un timeout de espera separado para cada
fila.

Los endpoints y los nombres de bases de datos no pueden contener caracteres de
control. En el helper `callStatement()`, que construye un `CALL` para un
[procedimiento de C#](/docs/csharp-extensions#procedures), un nombre de
parámetro debe coincidir con `@?[A-Za-z0-9_]+`. Un nombre no válido devuelve
`CADB0400` antes de que se envíe la solicitud. Los mensajes de error del
servidor se sanean. Para la renovación, la duración de un token que indica el
servidor se limita a 24 horas.

## Streaming {#streaming}

`queryStream<T>()` lee las filas de una en una, a medida que avanza el iterador.
Funciona de la misma forma en REST y en gRPC. El resultado completo no se guarda
en memoria:

```ts
await using stream = await client.queryStream<Robot>('SELECT * FROM robots');

for await (const robot of stream) {
  console.log(robot.name);
}
```

## Transacciones y reintentos {#transactions-and-retries}

Usa `transaction()` para el caso habitual. Hace commit cuando la función
retorna, y hace rollback cuando la función lanza una excepción. Un conflicto
serializable vuelve a ejecutar la función en una transacción nueva. Esto
significa que la función debe poder ejecutarse más de una vez de forma segura.
`transaction()` devuelve el valor que devuelve la función.

```ts
await client.transaction(async (txn) => {
  await client.execute(
    'UPDATE accounts SET balance = balance - @amount WHERE id = @id',
    { amount, id: from },
    { transaction: txn },
  );

  await client.execute(
    'UPDATE accounts SET balance = balance + @amount WHERE id = @id',
    { amount, id: to },
    { transaction: txn },
  );
});
```

Usa `beginTransaction()` cuando la unidad de trabajo no cabe en una función:

```ts
await using txn = await client.beginTransaction();

await client.execute(
  'UPDATE robots SET year = @year WHERE id = @id',
  { year: 1984, id },
  { transaction: txn },
);

await txn.commit();
```

Las opciones de transacción son `isolationLevel`, `mode`, `locking`,
`deferBegin` y, con el enrutamiento aprendido, `affinity`. Con
`deferBegin: true`, el conector envía `BEGIN` con la primera sentencia, en lugar
de enviarlo en una solicitud separada. El conector exporta dos configuraciones
predefinidas: `OPTIMISTIC_TRANSACTION_OPTIONS` para el locking optimista, y
`SNAPSHOT_TRANSACTION_OPTIONS` para un snapshot serializable de solo lectura.

Usa `withRetry(...)` alrededor de tus propias unidades de trabajo idempotentes.
Para `CADB0509` `TransactionFinalizeUnresolved`, el conector envía de nuevo el
mismo commit con el mismo handle de transacción. Este error no significa que
debas ejecutar de nuevo la transacción.

### Transacciones en pipeline {#pipelined-transactions}

Usa un pipeline de transacción cuando varias sentencias tienen entradas
independientes. El conector las pone en cola. Sobre gRPC con frames de
solicitud, envía cada grupo en un solo mensaje del stream:

```ts
import { CamusLocking } from 'camusdb';

const txn = await client.beginTransaction({
  locking: CamusLocking.Optimistic,
  deferBegin: true,
});

const pipeline = txn.pipeline();
const first = pipeline.query<{ balance: number }>(
  'SELECT balance FROM accounts WHERE id = @id', { id: firstId },
);
const second = pipeline.query<{ balance: number }>(
  'SELECT balance FROM accounts WHERE id = @id', { id: secondId },
);

await pipeline.send();
console.log((await first).rows, (await second).rows);

pipeline.execute('UPDATE accounts SET balance = @balance WHERE id = @id', {
  id: firstId,
  balance: 100,
});
await pipeline.commit();
```

`pipeline.commit()` hace commit solo después de que todas las sentencias en cola
tienen éxito. `pipeline.exchanges` es la cantidad de viajes de ida y vuelta. Por
ejemplo, el pipeline anterior necesita 2 intercambios sobre gRPC y 5 sobre REST.
Sin frames de solicitud, por ejemplo sobre REST, las operaciones en cola se
ejecutan una después de otra, con el mismo resultado. El DDL y `TRUNCATE` no
pueden estar en un pipeline de transacción, y devuelven `CADB0538`.

## Sentencias preparadas {#prepared-statements}

El conector prepara automáticamente las sentencias repetidas. Por defecto, una
sentencia se prepara en su segunda ejecución, y se conservan los 128 registros
usados más recientemente. Para desactivar la preparación automática, define
`maxAutoPrepare: 0`.

```ts
await client.prepare('SELECT * FROM robots WHERE year = @year');

client.isPrepared('SELECT * FROM robots WHERE year = @year');
client.preparedStatementCount;
```

Las sentencias preparadas son una optimización. Si el servidor no acepta un
registro, el conector envía la sentencia inline.

## Autenticación {#authentication}

Con la autenticación desactivada, el conector no envía un encabezado
`Authorization`. Para iniciar sesión, pasa `user` y `password`. También puedes
iniciar sesión en tiempo de ejecución:

```ts
await client.login('app', await secrets.get('camus-password'));
await client.logout();
```

La contraseña se cambia por un bearer token. Los clientes con la misma identidad
y el mismo despliegue comparten el token. El token se renueva antes de que
expire. Si el servidor no lo acepta, el token se refresca una vez. Los errores
de privilegios no se reintentan.

Fuera de loopback, usa `https://` para las conexiones con credenciales. El
conector no envía credenciales a un endpoint `http://` remoto, salvo que
`allowInsecureCredentials` esté definido.

## Transporte y enrutamiento {#transport-and-routing}

REST es el transporte por defecto. Para usar gRPC, define `protocol: 'grpc'`.
Después apunta `endpoint` al puerto de gRPC:

```ts
const client = new CamusClient({
  endpoint: 'http://localhost:5096',
  database: 'test',
  protocol: 'grpc',
  backupEndpoint: 'http://localhost:5095',
});
```

Las sentencias de gRPC usan un pool pequeño de streams de `BatchExecute` de
larga duración. Envían el token causal de la sesión entre solicitudes. El token
causal es un timestamp del clúster ([HLC](/docs/concepts#hlc)). Permite que una
sesión lea sus escrituras en cualquier nodo.

Cuando el servidor admite frames de solicitud de gRPC, el conector empaqueta las
operaciones en espera en un solo mensaje del stream. Esto está activado por
defecto. Define `requestFrames: false` para desactivarlo, por ejemplo para medir
la diferencia.

Cuando se renueva un token de gRPC, el trabajo nuevo va a un stream nuevo. El
stream anterior sigue abierto para las transacciones que empezaron en él, hasta
que terminan o hasta que pasa `streamDrainTimeoutMs`.

En un clúster, el enrutamiento aprendido puede usar las recomendaciones de
enrutamiento del servidor para enviar las ejecuciones posteriores de una
sentencia directamente al nodo [líder](/docs/concepts#leader) de sus datos:

```ts
const client = new CamusClient({
  endpoint: ['http://a:5095', 'http://b:5095', 'http://c:5095'],
  database: 'test',
  routingMode: 'learned',
  routingNodes: {
    'camus-a:7070': 'http://a:5095',
    'camus-b:7070': 'http://b:5095',
    'camus-c:7070': 'http://c:5095',
  },
});
```

El mapa `routingNodes` es la autoridad. Una respuesta del servidor solo nombra
una identidad de nodo opaca. El conector solo enruta a los endpoints que nombra
el mapa y que también están en el pool de endpoints. Para más información,
consulta
[Recomendaciones de enrutamiento de SQL](/docs/sql-routing-advice).

## Helpers de administración {#administration-helpers}

El conector tiene helpers para la administración de bases de datos:

```ts
await client.createDatabase('analytics', { ifNotExists: true });
await client.dropDatabase('analytics');
await client.createBranchDatabase('feature-x', 'production');
await client.showBranches('production');
await client.showAncestors('feature-x');
client.changeDatabase('analytics');
```

También tiene helpers para el DDL de estrategia de almacenamiento, y para
reescribir los valores grandes que ya están guardados:

```ts
import { CamusColumnStorage, setColumnStorageStatement } from 'camusdb';

await client.executeDdl(
  setColumnStorageStatement('docs', 'embedding', CamusColumnStorage.Plain),
);

await client.rewriteStorage('docs', { timeoutSeconds: 3600 });
await client.rewriteStorage('docs', { inline: true, timeoutSeconds: 3600 });
```

`rewriteStorage(table)` ejecuta `ALTER TABLE ... REWRITE STORAGE`. Con
`inline: true`, vuelve a escribir los valores dentro de la fila, sin comprimir.
Los servidores más antiguos pueden leer esta forma antes de un downgrade.

Los helpers de secuencias construyen SQL válido y obtienen el siguiente valor
como un `bigint`:

```ts
import {
  createSequenceStatement,
  dropSequenceStatement,
  nextValueExpression,
} from 'camusdb';

await client.executeDdl(
  createSequenceStatement('ticket_numbers', { startWith: 1000, ifNotExists: true }),
);

await client.executeDdl(`
  CREATE TABLE tickets (
    id OID PRIMARY KEY NOT NULL,
    number INT64 DEFAULT (${nextValueExpression('ticket_numbers')}),
    subject STRING
  )
`);

const next = await client.nextSequenceValue('ticket_numbers');
await client.executeDdl(dropSequenceStatement('ticket_numbers', { ifExists: true }));
```

Un rollback no devuelve los valores de la secuencia. Con una opción de
transacción, `nextSequenceValue` se ejecuta en esa transacción. Sin embargo, el
servidor no emite dos veces el mismo valor de secuencia.

Usa `cacheHint(...)` para construir un hint de la caché de resultados de
consultas, y lee `result.cacheMetadata` para conocer el resultado:

```ts
import { cacheHint } from 'camusdb';

const hint = cacheHint('recent_orders', { ttlMs: 30_000, strict: true });
const result = await client.query(`SELECT id FROM orders ${hint}`);
// hint es "{cache=recent_orders, ttl=30000, strict}"
// result.cacheMetadata es { status: 'miss', name: 'recent_orders', isHit: false, ... }
```

La API de backups está disponible en `client.backups`. Se aplica al nodo
completo, y usa REST. Esto significa que un cliente de gRPC debe definir
`backupEndpoint`. El servidor debe tener configurado un directorio de backups.
Para más información, consulta
[Backup y restauración](/docs/backup-and-restore).

```ts
const full = await client.backups.takeFullBackup();
const catalog = await client.backups.listBackups();
const preview = await client.backups.previewGarbageCollection();
```

### Estadísticas del nodo {#node-statistics}

`nodeStats()` devuelve el uso de recursos de un nodo, sobre REST o gRPC. Para
inspeccionar un clúster, llámalo para cada endpoint configurado:

```ts
for (const endpoint of client.endpoints) {
  const stats = await client.nodeStats(endpoint);
  console.log(stats.address, stats.cpu.processCpuPercent);
}
```

Cada nodo responde solo por sí mismo. Un endpoint que pasas debe estar en
`client.endpoints`. Un campo que no está disponible es `-1`, con detalles en
`errors`. Con la autenticación activada, esta llamada necesita un superusuario o
`GRANT MONITOR ON *.*`.

## OpenTelemetry {#opentelemetry}

Con `@opentelemetry/api` instalado y un SDK de OpenTelemetry registrado, el
conector emite spans de cliente y la métrica `db.client.operation.duration` para
cada operación, como una sentencia o un commit. También registra métricas, como
los reintentos, bajo el alcance de instrumentación `camusdb`.

Los spans incluyen atributos como la base de datos y el código de error. Siguen
el contexto activo de OpenTelemetry. Esto significa que los spans de transporte
son hijos de la operación de base de datos. Define `traceQueryText: true` si
puedes registrar el texto SQL. Los valores de los parámetros no se registran.

## Ciclo de vida del proceso {#process-lifetime}

Un `CamusClient` es barato de crear y seguro de compartir. El estado de la
conexión, como los bearer tokens y las sentencias preparadas, se comparte en el
proceso por cada despliegue y configuración.

Cuando un proceso de Node.js se apaga, cierra los canales de gRPC compartidos:

```ts
import { CamusTransportPool } from 'camusdb';

await CamusTransportPool.closeAll();
```

## Aplicación de ejemplo {#sample-application}

CamusBooking usa el conector de TypeScript en una aplicación de Next.js que
reserva asientos y reintenta las solicitudes concurrentes. Para más información,
consulta
[Ejemplo avanzado CamusBooking](/docs/advanced-samples#camusbooking).
