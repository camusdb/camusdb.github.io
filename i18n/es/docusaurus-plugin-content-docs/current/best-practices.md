---
sidebar_position: 1.8
translation_source: 2946fbd7c2ba90b3e20eb72dc9d894c60c7bf12e
---

# Buenas prácticas

Estas prácticas ayudan a que tu esquema y tu workload escalen en CamusDB. Algunas
se aplican a todos los despliegues. Otras se aplican cuando el
[sharding por rangos de claves](/docs/key-range-sharding) está activado. Cada
sección dice qué caso se aplica.

## Cómo ubica los datos CamusDB {#how-camusdb-places-data}

Lee esta sección primero. Las demás prácticas se derivan de ella.

- **El [enrutamiento por hash](/docs/concepts#hash-and-key-range-routing)** es el
  valor por defecto. Las filas y los índices secundarios de una tabla están en
  una [partición](/docs/concepts#partition), una porción de los datos que replica
  un grupo de nodos. La clave que elijas no reparte una tabla entre particiones.
- **El sharding por rangos de claves** enruta cada
  [espacio de claves](/docs/concepts#key-space) por orden de clave. Las filas de
  una tabla y cada uno de sus índices secundarios son espacios de claves
  separados. Cada espacio de claves empieza como un
  [rango](/docs/concepts#ranges-and-spans), y puede dividirse en rangos que
  sirven particiones distintas.

CamusDB guarda cada fila bajo un ID de fila interno. La clave primaria es un
índice único que asocia cada clave con su ID de fila. El ID de fila es un
ObjectId con un prefijo de timestamp. Para la estructura de las claves, consulta
[Almacenamiento](/docs/storage).

Esto significa que tu clave primaria controla adónde van las entradas del índice
primario. No controla el orden de los IDs de fila. Con el sharding por rangos de
claves, las filas nuevas van al rango más nuevo del espacio de claves de las
filas, con cualquier clave primaria. Las prácticas siguientes reparten las
escrituras entre los índices primarios y secundarios.

## Claves primarias {#primary-keys}

### Toda tabla necesita una clave primaria {#every-table-needs-a-primary-key}

Un `CREATE TABLE` sin una clave primaria devuelve un error:

```text
CADB0400: A primary key column is mandatory in the table
```

CamusDB no agrega una clave oculta. Elige una clave que usen consultas reales.
Entonces, el índice primario hace un trabajo útil.

### Evita las claves que siempre aumentan {#avoid-keys-that-always-increase}

Con el sharding por rangos de claves, una clave que siempre aumenta envía todas
las inserciones al último rango del índice primario. Ese rango se convierte en
un hot spot. Una división no ayuda: las claves nuevas van otra vez al rango más
nuevo.

Las siguientes claves aumentan con el tiempo:

- Los valores de secuencias, incluidos `SERIAL` y las columnas de identidad.
- Un `DATETIME` o un `DATE` como primera columna de la clave.
- Un `OID` de `gen_id()`. Un ObjectId empieza con un timestamp en segundos.
- Un `UUID` de `gen_uuid_v7()`. Un UUID de versión 7 empieza con un timestamp en
  milisegundos.

Una secuencia tiene un segundo costo. Es un solo contador lógico, y cada
inserción que necesita un valor pasa por él. Consulta
[Secuencias](/docs/sequences).

### Usa una clave bien repartida {#use-a-well-spread-key}

Cuando el sharding por rangos de claves está activado, usa `gen_uuid_v4()` en las
tablas con una tasa alta de inserciones. Un UUID de versión 4 es aleatorio. Esto
significa que las claves nuevas se reparten entre todos los rangos del índice
primario:

```camussql
CREATE TABLE players (
  id UUID PRIMARY KEY NOT NULL DEFAULT (gen_uuid_v4()),
  name STRING(64) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT (now())
);
```

CamusDB no tiene secuencias con los bits invertidos (*bit-reversed sequences*).
Usa `gen_uuid_v4()`.

`gen_id()` y `gen_uuid_v7()` son buenas opciones en estos casos:

- El despliegue usa el enrutamiento por hash. La tabla está en una partición, y
  el orden de las claves no causa un hot spot en un rango.
- La tasa de inserciones es baja, y las filas nuevas se leen juntas. Una clave
  ordenada por tiempo pone esas filas cerca unas de otras en el índice.

Para los generadores, consulta [Funciones de UUID](/docs/functions-uuid).

### Adapta una clave compuesta al patrón de acceso {#match-a-composite-key-to-the-access-pattern}

Pon primero una columna bien repartida por la que filtren todas las consultas,
como `tenant_id` o `player_id`. Pon en segundo lugar la columna de ordenamiento:

```camussql
CREATE TABLE match_events (
  player_id UUID NOT NULL,
  created_at DATETIME NOT NULL DEFAULT (now()),
  kind STRING(32) NOT NULL,
  score INT64 NOT NULL
) PRIMARY KEY (player_id, created_at DESC);
```

Las entradas de cada jugador están juntas en el índice primario. Una consulta de
los eventos recientes de un jugador lee un span contiguo de ese índice:

```camussql
SELECT created_at, kind, score
FROM match_events
WHERE player_id = @player_id
ORDER BY created_at DESC
LIMIT 20;
```

Las inserciones de jugadores diferentes van a partes diferentes del espacio de
claves. Esto significa que la clave no tiene un hot spot global. La consulta lee
el índice primario, y después obtiene cada fila por su ID de fila. Una clave
primaria no admite `INCLUDE`.

## Índices secundarios {#secondary-indexes}

### La regla de los hot spots se aplica a los índices {#the-hotspot-rule-applies-to-indexes}

Con el sharding por rangos de claves, cada índice secundario tiene rangos
separados. Un índice cuya primera columna clave es una columna de tiempo se
convierte en un hot spot, por la misma razón que una clave primaria:

```camussql
-- Cada inserción escribe en el último rango de este índice.
CREATE INDEX match_events_created_idx ON match_events (created_at);
```

CamusDB no tiene índices con sharding por hash. Pon una columna bien repartida,
o una columna por la que siempre filtras, delante de la columna de tiempo:

```camussql
CREATE INDEX match_events_kind_idx ON match_events (kind, created_at);
```

Una columna con pocos valores, como `kind`, reparte las escrituras solo entre
esos valores. Una columna como `player_id` las reparte mejor.

### Usa índices de cobertura en los caminos de lectura muy usados {#use-covering-indexes-on-hot-read-paths}

Para declarar un índice de cobertura, usa `INCLUDE (...)`. CamusDB no tiene la
palabra clave `STORING`. Las columnas incluidas se guardan con cada entrada del
índice. Esto significa que una consulta cubierta no obtiene la fila:

```camussql
CREATE INDEX match_events_kind_idx
ON match_events (kind, created_at)
INCLUDE (score);
```

`EXPLAIN` muestra `index-only=true` en el scan cuando el índice cubre la
consulta. Los valores incluidos de una entrada tienen un límite de 4 KiB
(`max_index_include_tuple_bytes`). Consulta [Índices](/docs/sql-indexes).

### Agrega índices para consultas reales {#add-indexes-for-real-queries}

Cada índice agrega una mutación a la inserción y a la eliminación de cada fila.
Una actualización de una columna indexada también escribe el índice. Estas
mutaciones cuentan para el límite de 20,000 mutaciones por transacción. Consulta
[Límites de las transacciones](/docs/transaction-limits).

Con el sharding por rangos de claves, los rangos de un índice pueden estar en
una partición distinta de la partición de la fila. Entonces la escritura es una
escritura distribuida. Para encontrar los índices que usan tus consultas,
consulta [Uso de índices](/docs/index-usage). Deberías eliminar un índice que
ninguna consulta usa.

## Diseño de filas y columnas {#row-and-column-design}

### Mantén pequeñas las filas {#keep-rows-small}

Una fila es la unidad de almacenamiento y de versionado. Una actualización de
una columna escribe una versión nueva de la fila.

Los valores `STRING`, `BYTES`, `JSONB` y `ARRAY` grandes se mueven fuera de la
fila. Con la estrategia por defecto, `EXTENDED`, un valor igual o mayor que
`large_value_threshold_bytes` (2048 bytes por defecto) se guarda bajo una clave
aparte. Una actualización que no cambia esa columna no vuelve a escribir el
valor. Esto significa que no necesitas una tabla aparte para un valor grande.
Consulta [Valores grandes](/docs/storage-layout).

Un valor más pequeño se guarda en la fila. Mueve un valor así a una tabla aparte
si está junto a columnas que cambian a menudo. Por ejemplo, un perfil JSON de
1 KiB en la misma fila que un contador de partidas se vuelve a escribir en cada
partida.

### Evita una única hot row {#avoid-a-single-hot-row}

Un contador global, o una fila de configuración que todas las transacciones
actualizan, hace que todos los escritores entren en conflicto en una clave.
Entonces las transacciones serializables abortan con
`CADB0502 TransactionConflict`, y cada cliente debe ejecutar su trabajo de nuevo.

Divide el contador entre varias filas. Cada escritor actualiza un shard, por
ejemplo uno aleatorio:

```camussql
CREATE TABLE stat_counters (
  name STRING(64) NOT NULL,
  shard INT64 NOT NULL,
  value INT64 NOT NULL
) PRIMARY KEY (name, shard);

UPDATE stat_counters
SET value = value + 1
WHERE name = 'matches_played' AND shard = @shard;

SELECT SUM(value) AS total
FROM stat_counters
WHERE name = 'matches_played';
```

También puedes calcular el total más tarde a partir de las filas de origen, por
ejemplo con una [vista materializada](/docs/materialized-views) que refrescas de
forma programada.

### Usa claves foráneas donde la integridad importa {#use-foreign-keys-where-integrity-matters}

Una [clave foránea](/docs/foreign-keys) protege la integridad. Sin embargo,
agrega trabajo a cada escritura que cambia una columna de la restricción:

- Una escritura en la tabla hija toma un lock compartido sobre cada clave padre
  distinta hasta que termina la transacción. Una eliminación de ese padre, o una
  actualización de su clave, espera el lock o debe reintentar.
- Una eliminación de un padre, o una actualización de una clave padre, lee el
  índice de la tabla hija.
- La tabla hija necesita un índice sobre las columnas que hacen referencia al
  padre. Si ningún índice sirve, CamusDB crea un índice `~fk_` propio de la clave
  foránea. Este índice agrega una escritura más a cada inserción en la tabla
  hija.
- Una actualización que no cambia una columna de la restricción no hace trabajo
  de claves foráneas.

Evalúa cada clave foránea en una tabla con muchas escrituras. Una fila padre a
la que hacen referencia muchas filas hijas, y que además cambia a menudo, es un
punto de contención.

## Transacciones y contención {#transactions-and-contention}

### Mantén las transacciones pequeñas y cortas {#keep-transactions-small-and-short}

Una transacción pequeña toma menos locks, y entra menos en conflicto con otras
transacciones. Si puedes, toca el rango de claves de una sola entidad, como un
jugador.

Una transacción que toca más de una partición hace commit con el commit en dos
fases. Consulta [Transacciones distribuidas](/docs/distributed-transactions).

Cada transacción de lectura y escritura tiene estos límites:

| Límite | Valor por defecto | Error |
| --- | --- | --- |
| Duración de una transacción serializable de lectura y escritura | 1 hora | `CADB0505 TransactionLifetimeExceeded` |
| Mutaciones por transacción | 20,000 | `CADB0506 TransactionMutationLimitExceeded` |

### Reintenta en el cliente {#retry-on-the-client}

Las transacciones serializables pueden abortar por diseño. Tu aplicación debe
manejar esto:

| Código | Acción |
| --- | --- |
| `CADB0502`, `CADB0504`, `CADB0505` | Ejecuta la transacción de nuevo desde `BEGIN`. |
| `CADB0509` | Envía de nuevo el mismo `COMMIT` o `ROLLBACK`. No vuelvas a ejecutar el trabajo. |
| `CADB0506` | No reintentes. Divide el trabajo en transacciones más pequeñas. |

El servidor reintenta una sentencia serializable en autocommit después de un
conflicto, un número limitado de veces. Para una transacción explícita, tu
aplicación debe reintentar. Mantén fuera de la transacción los efectos
secundarios que no puedes repetir.

Cada driver tiene un helper para esto:

- .NET: `SerializableRetryHelper`. Consulta [Driver de .NET](/docs/dotnet-driver).
- TypeScript: `transaction(...)` y `withRetry(...)`. Consulta
  [TypeScript](/docs/typescript-connector).
- Python: `camusdb.run_transaction(...)` y `camusdb.aio.run_transaction(...)`.
  Consulta [Python](/docs/python-driver#transactions-and-retries).

Para las reglas completas, consulta
[Reintentos y conflictos](/docs/serializable-retries).

### Usa lecturas históricas cuando no necesites los datos más recientes {#use-historical-reads-when-you-dont-need-the-latest-data}

`AS OF SYSTEM TIME` lee un snapshot del pasado con commit confirmado, y no
bloquea a los escritores. Úsalo para dashboards y leaderboards que pueden tener
unos segundos de antigüedad:

```camussql
SELECT player_id, score
FROM leaderboard AS OF SYSTEM TIME '-10s'
ORDER BY score DESC
LIMIT 100;
```

Consulta [Lecturas históricas](/docs/time-travel-reads).

## Operaciones {#operations}

### Usa TTL por fila para las filas expiradas {#use-row-level-ttl-for-expired-rows}

Un `DELETE` grande es una transacción grande. Puede llegar al límite de
mutaciones, y tiene locks sobre las filas durante mucho tiempo. Usa el
[TTL por fila](/docs/row-level-ttl) para eliminar las filas expiradas en batches
pequeños en segundo plano:

```camussql
CREATE TABLE sessions (
  id UUID PRIMARY KEY NOT NULL DEFAULT (gen_uuid_v4()),
  player_id UUID NOT NULL,
  expires_at DATETIME NOT NULL
) WITH (ttl_expiration_expression = 'expires_at');
```

Ten en cuenta lo siguiente:

- Puedes leer una fila expirada hasta que el barrido la elimina. Si tu aplicación
  necesita una expiración exacta, filtra con `WHERE expires_at > NOW()`.
- Una tabla con TTL no puede ser la tabla padre de una clave foránea. Los dos
  órdenes devuelven `CADB0533`: una clave foránea a una tabla con TTL, y el TTL
  en una tabla referenciada.
- Cada fila eliminada cuesta una mutación por la fila, y una más por cada entrada
  de índice.

Si debes eliminar filas por tu cuenta, elimínalas en batches muy por debajo del
límite de 20,000 mutaciones.

## Páginas relacionadas {#related-pages}

- [Sharding por rangos de claves](/docs/key-range-sharding)
- [SHOW RANGES](/docs/show-ranges)
- [Índices](/docs/sql-indexes)
- [Reintentos y conflictos](/docs/serializable-retries)
- [Límites de las transacciones](/docs/transaction-limits)
- [TTL por fila](/docs/row-level-ttl)
