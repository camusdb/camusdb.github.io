---
sidebar_position: 2.1
translation_source: 4e9c86e5eb6619b0b011c19e84f499c61df2b579
---

# Tablas y columnas

Una definición de tabla permite que la base de datos haga cumplir tus reglas de
datos, como las restricciones `CHECK` y las claves foráneas. Esto significa que
todos los clientes que escriben en la tabla siguen las mismas reglas. Las
sentencias son similares a `CREATE TABLE` y `ALTER TABLE` de PostgreSQL o MySQL.
Una diferencia te ayuda cuando cometes un error: por defecto, puedes
[recuperar](#drop-a-table) una tabla eliminada durante un periodo de retención.

Las sentencias de tablas se aplican a la base de datos actual. Primero crea o
selecciona la base de datos.

Para las migraciones que deben hacer commit de cambios de esquema y de datos en
conjunto, consulta
[Cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes).

## Crea una tabla {#create-a-table}

```camussql
CREATE TABLE robots (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  name STRING NOT NULL,
  year INT64 DEFAULT (2024),
  active BOOL DEFAULT (true)
);
```

Para crear una tabla solo si no existe, agrega `IF NOT EXISTS`.

```camussql
CREATE TABLE IF NOT EXISTS robots (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  name STRING NOT NULL
);
```

Para crear una tabla a partir del resultado de una consulta, usa
`CREATE TABLE ... AS`.

```camussql
CREATE TABLE vintage_robots AS
SELECT name, year
FROM robots
WHERE year < 1990;

CREATE TABLE empty_robot_archive AS
SELECT *
FROM robots
WITH NO DATA;
```

`CREATE TABLE ... AS` agrega una columna de clave primaria generada, y solo
copia las columnas del resultado. Los índices, las restricciones, los valores
por defecto y los comentarios de la tabla de origen no se copian. Para más
información, consulta [Copiar resultados de consultas](/docs/insert-select-and-ctas).

Una restricción inline en la lista de columnas puede definir una clave primaria
o hacer que una columna sea única.

```camussql
CREATE TABLE app_users (
  id STRING PRIMARY KEY NOT NULL,
  email STRING UNIQUE NOT NULL,
  display_name STRING NOT NULL
);
```

Las columnas de la clave primaria siempre son `NOT NULL`, también cuando la
definición de la columna no lo indica.

Usa una restricción `CHECK` cuando una columna o una fila debe cumplir una
condición. La condición se comprueba antes de cada inserción y de cada
actualización.

```camussql
CREATE TABLE products (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  name STRING NOT NULL,
  price FLOAT64 NOT NULL CHECK (price > 0),
  discounted_price FLOAT64,
  CONSTRAINT valid_discount CHECK (discounted_price IS NULL OR price > discounted_price)
);
```

Para más información, consulta [Restricciones CHECK](/docs/check-constraints).

Usa una restricción `FOREIGN KEY` cuando una tabla hija debe hacer referencia a
una clave de la tabla padre.

```camussql
CREATE TABLE cities (
  name STRING PRIMARY KEY NOT NULL
);

CREATE TABLE weather (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  city STRING REFERENCES cities (name)
);
```

También puedes agregar o eliminar una clave foránea más tarde.

```camussql
ALTER TABLE weather
ADD CONSTRAINT weather_city_fk
FOREIGN KEY (city) REFERENCES cities (name);

ALTER TABLE weather DROP CONSTRAINT weather_city_fk;
```

Para más información, consulta [Claves foráneas](/docs/foreign-keys).

Declara una clave primaria compuesta después de la lista de columnas.

```camussql
CREATE TABLE readings (
  sensor_id STRING NOT NULL,
  ts INT64 NOT NULL,
  value FLOAT64 NOT NULL
) PRIMARY KEY (sensor_id ASC, ts DESC);
```

También puedes declarar claves e índices con el estilo de índice en
`CREATE TABLE`.

```camussql
CREATE TABLE robots (
  id OID NOT NULL DEFAULT (gen_id()),
  code STRING NOT NULL,
  name STRING,
  PRIMARY KEY (id),
  UNIQUE KEY code_uk (code),
  KEY name_idx (name),
  KEY code_lookup_idx (code) INCLUDE (name)
);
```

`KEY ... INCLUDE (...)` crea un índice secundario de cobertura. Para más
información, consulta [Índices](/docs/sql-indexes#covering-indexes).

## Tipos de columna {#column-types}

Para los tipos de columna y sus alias, como `INT` para `INT64`, consulta
[Tipos de datos](/docs/data-types).

## Valores por defecto de las columnas {#column-defaults}

Usa `DEFAULT (...)` para definir un valor por defecto. Una inserción usa el
valor por defecto cuando omite la columna o pone `DEFAULT` en su lista
`VALUES`.

```camussql
CREATE TABLE events (
  id UUID PRIMARY KEY NOT NULL DEFAULT (gen_uuid_v7()),
  event_name STRING NOT NULL,
  priority INT64 DEFAULT (0)
);

INSERT INTO events (event_name)
VALUES ('robot-created');

INSERT INTO events (event_name, priority)
VALUES ('robot-updated', DEFAULT);
```

Un valor por defecto es un literal o una sola llamada a una función, entre
paréntesis, como `DEFAULT (0)` o `DEFAULT (upper('new'))`. Los argumentos de la
llamada pueden ser expresiones, como en `DEFAULT (abs(1 + 2))`. Un operador
fuera de una llamada devuelve el error de sintaxis `CADB0406`, como en
`DEFAULT (1 + 2)` o `DEFAULT (random() * 10)`.

La mayoría de los valores por defecto se evalúan una vez, cuando ejecutas el
DDL, y el valor se guarda en el esquema. Esto incluye los literales y las
llamadas a funciones deterministas, como `upper('new')`.

Los siguientes valores por defecto se evalúan de nuevo para cada fila
insertada, también en un `INSERT` de varias filas.

- Una función volátil sin argumentos, como `gen_id()` o `now()`.
- `nextval('sequence_name')`.

| Expresión por defecto | Tipo de columna | Uso |
| --- | --- | --- |
| `DEFAULT (gen_id())` | `OID` | Generar un ObjectId para cada fila. |
| `DEFAULT (gen_uuid_v4())` | `UUID` o `GUID` | Generar un UUID aleatorio para cada fila. |
| `DEFAULT (gen_uuid_v7())` | `UUID` o `GUID` | Generar un UUID ordenado por tiempo para cada fila. |
| `DEFAULT (random())` | `FLOAT64` | Generar un número aleatorio para cada fila. |
| `DEFAULT (now())` | `TIMESTAMP` | Guardar la hora de inicio de la transacción. |
| `DEFAULT (clock_timestamp())` | `TIMESTAMP` | Guardar la hora de la inserción. |
| `DEFAULT (nextval('sequence_name'))` | `INT64` | Obtener el siguiente valor de una secuencia. |

Los valores por defecto que se basan en la hora de inicio de la transacción,
como `now()`, les dan el mismo valor a todas las filas de una transacción.
Para la lista de funciones volátiles, consulta [Funciones](/docs/functions).

Un valor por defecto volátil debe ser una llamada sin argumentos. Por ejemplo,
`DEFAULT (round(random()))` devuelve `CADB0400`. Las funciones de sesión, como
`current_user()`, no pueden ser valores por defecto. Un valor por defecto
también debe coincidir con el tipo de la columna. Por ejemplo,
`DEFAULT (gen_id())` en una columna `UUID` devuelve `CADB0400`.

Para restablecer un valor guardado, consulta
[Valores por defecto en las escrituras](/docs/sql-writes#defaults).

## Columnas de identidad {#identity-columns}

Usa una columna de identidad cuando una tabla necesita un número legible para
cada fila.

```camussql
CREATE TABLE invoices (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  invoice_no INT64 GENERATED BY DEFAULT AS IDENTITY,
  total FLOAT64 NOT NULL
);

CREATE TABLE tickets (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  ticket_no INT64 GENERATED ALWAYS AS IDENTITY,
  subject STRING NOT NULL
);
```

Las dos formas de identidad toman un valor de la secuencia cuando una inserción
omite la columna o usa `DEFAULT`. `SERIAL` y `BIGSERIAL` son formas cortas de
una columna de identidad `INT64`.

Para más información, consulta [Secuencias](/docs/sequences).

## Modifica una tabla {#alter-a-table}

```camussql
ALTER TABLE robots ADD COLUMN model STRING NULL;
ALTER TABLE robots ADD COLUMN notes STRING NULL COMMENT 'Operator notes';
ALTER TABLE robots DROP COLUMN model;
```

Ten en cuenta que `DROP COLUMN` no elimina una restricción `CHECK` que usa la
columna. Después, `SHOW CREATE TABLE` muestra una restricción sobre una columna
que no existe, y su salida devuelve un error cuando la ejecutas. Primero elimina
la restricción con `ALTER TABLE ... DROP CONSTRAINT`.

```camussql
ALTER TABLE robots DROP PRIMARY KEY;
ALTER TABLE robots ADD PRIMARY KEY (id);
```

`ADD PRIMARY KEY` en una tabla que ya tiene una clave primaria devuelve
`CADB0400`.

## Cambia el nombre de una tabla {#rename-a-table}

```camussql
ALTER TABLE robots RENAME TO machines;
```

Después del cambio de nombre, el nombre anterior deja de ser válido. Las filas y
los índices no cambian.

Cambiar el nombre de una tabla a un nombre que ya existe devuelve `CADB0013`
`TableAlreadyExists`. Cambiar el nombre de una tabla que no existe devuelve
`CADB0011` `TableDoesntExist`.

## Cambia el nombre de una columna {#rename-a-column}

```camussql
ALTER TABLE machines RENAME COLUMN name TO display_name;
```

El cambio de nombre solo cambia el esquema. Los valores están disponibles con el
nombre nuevo, y las consultas no pueden usar el nombre anterior.

Sin embargo, una restricción `CHECK` que usa la columna hace referencia al
nombre anterior después del cambio, y no se aplica. Elimina la restricción antes
de cambiar el nombre, y vuelve a agregarla con el nombre nuevo.

Cambiar el nombre de una columna que no existe devuelve `CADB0404`
`UnknownColumn`. Cambiar el nombre de una columna a un nombre que ya existe
devuelve `CADB0403` `DuplicateColumn`.

## Elimina una tabla {#drop-a-table}

```camussql
DROP TABLE robots;
DROP TABLE IF EXISTS robots;
DROP TABLE robots FORCE;
```

Cuando la eliminación surte efecto, la tabla ya no aparece en `SHOW TABLES` y su
nombre queda disponible. Una eliminación normal en una base de datos raíz
conserva la tabla como objeto huérfano recuperable durante el periodo de
retención configurado.

Para ver las tablas recuperables de la base de datos actual, usa
`SHOW ORPHAN TABLES`. Para recuperar una con un nombre nuevo, usa `RELINK TO`
con su ID de objeto huérfano.

```camussql
SHOW ORPHAN TABLES;
CREATE TABLE robots_recovered RELINK TO 'A0';
```

La tabla recuperada tiene sus datos originales y su esquema local. Para el
comportamiento de las claves foráneas, consulta
[Recuperar una tabla](/docs/recover-dropped-objects#recover-a-table).

`FORCE` omite la retención y purga los datos de la tabla en segundo plano. Para
más información, consulta [Recuperar objetos eliminados](/docs/recover-dropped-objects).
En una transacción explícita, la eliminación sigue las reglas de los
[cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes).

## Mayúsculas y minúsculas en los identificadores {#identifier-case}

CamusDB guarda los nombres con las mayúsculas y minúsculas que usas, pero las
búsquedas de nombres ignoran las mayúsculas y minúsculas. Para más información,
consulta [Identificadores y mayúsculas](/docs/sql#identifiers-and-case).

## Comentarios del esquema {#schema-comments}

Las tablas, las columnas y los índices secundarios inline aceptan una cláusula
`COMMENT '<text>'`. También puedes definir o quitar un comentario más tarde con
`COMMENT ON`. Para más información, consulta
[Comentarios del esquema](/docs/comment-on).

## Estrategias de almacenamiento de columnas {#column-storage-strategies}

En las columnas `STRING`, `BYTES` y `ARRAY`, `STORAGE` controla si los valores
grandes se pueden comprimir o guardar fuera de la fila.

```camussql
CREATE TABLE docs (
  id OID PRIMARY KEY,
  title STRING,
  body STRING STORAGE EXTENDED,
  image BYTES STORAGE EXTERNAL,
  embedding BYTES(3072) STORAGE PLAIN
);
```

Las estrategias son `EXTENDED` (la estrategia por defecto), `MAIN`, `EXTERNAL` y
`PLAIN`. Un tipo de tamaño fijo, como `INT64`, no puede tener una estrategia
(`CADB0414`).

Para cambiar una estrategia más tarde, usa `ALTER COLUMN ... SET STORAGE`.

```camussql
ALTER TABLE docs ALTER COLUMN image SET STORAGE PLAIN;
```

El cambio se aplica a las escrituras nuevas. Usa `REWRITE STORAGE` para
convertir las filas existentes.

```camussql
ALTER TABLE docs REWRITE STORAGE;
```

Para saber cómo elegir una estrategia, consulta [Valores grandes](/docs/storage-layout).

## Ajustes de la tabla {#table-settings}

Usa `ALTER TABLE ... SET (...)` para cambiar un ajuste de la tabla.

```camussql
ALTER TABLE application_logs
SET (sql_stats_automatic_collection_enabled = false);

ALTER TABLE application_logs
SET (sql_stats_automatic_collection_enabled = true);
```

`sql_stats_automatic_collection_enabled` controla si el ANALYZE automático
puede actualizar las estadísticas de la tabla. El valor por defecto es `true`.
Con `false`, la tabla queda excluida de la recolección de estadísticas en
segundo plano. Un `ANALYZE TABLE application_logs` manual funciona como
siempre.

Los ajustes de la tabla también pueden habilitar el TTL por fila.

```camussql
ALTER TABLE sessions
SET (ttl_expiration_expression = 'expires_at', ttl_job_cron = '@hourly');

ALTER TABLE sessions
RESET (ttl);
```

Para los parámetros de TTL, consulta [TTL por fila](/docs/row-level-ttl).

Los nombres de los ajustes no distinguen entre mayúsculas y minúsculas. Un
nombre de ajuste desconocido devuelve `CADB0400`.

## Páginas relacionadas {#related-pages}

- [Bases de datos](/docs/databases)
- [Recuperar objetos eliminados](/docs/recover-dropped-objects)
- [Tipos de datos](/docs/data-types)
- [Restricciones CHECK](/docs/check-constraints)
- [Índices](/docs/sql-indexes)
- [Inspeccionar la base de datos](/docs/sql-inspection)
- [Códigos de error](/docs/error-codes)
