---
sidebar_position: 2.35
translation_source: 0d008d22d62494674ff4924e96f06c462fa69d18
---

# Copiar resultados de consultas

Dos sentencias escriben el resultado de una consulta en una tabla en un solo
paso. Las filas se quedan en el servidor, y el cliente no las obtiene ni las
vuelve a enviar.

- `INSERT INTO ... SELECT` copia los resultados de una consulta en una tabla
  existente.
- `CREATE TABLE ... AS SELECT` (CTAS) crea una tabla nueva a partir de los
  resultados de una consulta.

Úsalas para archivar pedidos antiguos, construir una tabla de resumen o
recuperar filas de antes de un `UPDATE` equivocado.

Las dos sentencias usan la misma sintaxis que PostgreSQL y MySQL. En CamusDB,
el origen también puede leer un estado pasado de los datos con una
[lectura histórica (*time travel*)](#time-travel-recover-historical-data). Esto
convierte una copia en una herramienta de recuperación.

Los ejemplos de esta página usan los datos de abajo.

<details>
<summary>Datos de ejemplo para los ejemplos de esta página</summary>

```camussql
CREATE TABLE orders (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  customer STRING NOT NULL,
  total NUMERIC NOT NULL,
  status STRING NOT NULL,
  created_at DATETIME NOT NULL
);

CREATE TABLE archived_orders (
  id OID PRIMARY KEY NOT NULL,
  customer STRING NOT NULL,
  total NUMERIC NOT NULL,
  status STRING,
  created_at DATETIME
);

INSERT INTO orders (customer, total, status, created_at) VALUES
  ('acme', 45.00, 'cancelled', '2025-12-03T09:15:00Z'),
  ('globex', 75.50, 'closed', '2026-02-10T14:30:00Z'),
  ('initech', 320.00, 'open', '2026-03-15T11:00:00Z'),
  ('acme', 180.00, 'open', '2026-04-02T16:45:00Z'),
  ('umbrella', 60.00, 'open', '2026-04-20T08:05:00Z');

CREATE TABLE inventory (
  sku STRING NOT NULL,
  quantity INT64 NOT NULL DEFAULT (0),
  location STRING,
  PRIMARY KEY (sku)
);

INSERT INTO inventory (sku, quantity, location) VALUES
  ('KETTLE-01', 5, 'A1'),
  ('MUG-02', 40, 'B3');

CREATE TABLE stock_import (
  sku STRING NOT NULL,
  quantity INT64 NOT NULL,
  PRIMARY KEY (sku)
);

INSERT INTO stock_import (sku, quantity) VALUES
  ('KETTLE-01', 12),
  ('TEAPOT-03', 7);

CREATE TABLE pairs (
  id INT64 PRIMARY KEY NOT NULL,
  a INT64,
  b INT64
);

INSERT INTO pairs (id, a, b) VALUES (1, 10, 20);

CREATE TABLE payments (
  id INT64 PRIMARY KEY NOT NULL,
  amount NUMERIC NOT NULL
);
```

</details>

## Ejemplo rápido {#quick-example}

```camussql
-- Copia filas entre tablas
INSERT INTO archived_orders (id, customer, total)
SELECT id, customer, total FROM orders WHERE created_at < '2026-01-01';

-- Copia todas las columnas, en el orden del esquema
INSERT INTO archived_orders SELECT * FROM orders WHERE status = 'closed';

-- Construye una tabla nueva a partir del resultado de una consulta
CREATE TABLE order_totals AS
SELECT customer, SUM(total) AS total_spent FROM orders GROUP BY customer;

-- Copia la estructura, sin filas
CREATE TABLE IF NOT EXISTS orders_empty AS SELECT * FROM orders WITH NO DATA;
```

La consulta de origen puede usar las mismas funcionalidades que un `SELECT`
independiente, incluidos los joins y los parámetros. El origen también puede ser
una [vista](/docs/views). Leer una vista no hace que la vista admita escrituras.

## INSERT INTO ... SELECT {#insert-into--select}

Las columnas se asocian por posición. La primera columna de salida del origen va
a la primera columna de destino, sin importar sus nombres.

```camussql
-- copia b en a, y a en b
INSERT INTO pairs (id, a, b) SELECT id + 100, b, a FROM pairs;
```

```text
┌─────┬────┬────┐
│ id  │ a  │ b  │
├─────┼────┼────┤
│ 1   │ 10 │ 20 │
│ 101 │ 20 │ 10 │
└─────┴────┴────┘
```

Las dos listas deben tener el mismo número de columnas. Si no coinciden, se
devuelve el error `CADB0400` antes de ejecutar la consulta. Si omites la lista de
columnas, el destino son todas las columnas de la tabla, en el orden del
esquema, como con `INSERT ... VALUES`.

Cada valor se convierte al tipo de su columna de destino. Las columnas de
destino que la sentencia no nombra reciben sus valores por defecto. Un valor por
defecto que llama a una función, como `gen_uuid_v7()`, se evalúa para cada fila,
y cada fila recibe un valor diferente.

Las filas pasan por el mismo camino de inserción que `INSERT ... VALUES`.
`NOT NULL`, `CHECK`, los índices únicos y el TTL se aplican de la misma forma.

La sentencia es atómica. Si una fila viola una restricción, no se inserta
ninguna fila. El resultado es el número de filas insertadas, y un origen vacío
devuelve `0`.

Se permite un `ORDER BY` en el origen, pero no define el orden en el que se
guardan las filas.

### Maneja las claves existentes {#handle-existing-keys}

Pon `ON CONFLICT` después de la consulta de origen para omitir o actualizar las
filas que ya existen. Por ejemplo, importa un snapshot del inventario y deja las
demás columnas como están.

```camussql
INSERT INTO inventory (sku, quantity)
SELECT sku, quantity FROM stock_import
ON CONFLICT (sku) DO UPDATE SET quantity = excluded.quantity
RETURNING sku, quantity;
```

```text
┌───────────┬──────────┐
│ sku       │ quantity │
├───────────┼──────────┤
│ KETTLE-01 │ 12       │
│ TEAPOT-03 │ 7        │
└───────────┴──────────┘
Query OK, 2 rows affected (00:00:00.0094279)
```

La sentencia actualizó la fila `KETTLE-01` y no cambió su ubicación. Después
insertó `TEAPOT-03`.

La tabla de destino necesita un índice único sobre las columnas del conflicto.
`UPSERT INTO inventory (sku, quantity) SELECT ...` es una forma más corta para
la clave primaria. Para las filas de entrada duplicadas, los privilegios y los
triggers, consulta el [manejo de conflictos](/docs/sql-writes#on-conflict).

### Copia una tabla en sí misma {#copy-a-table-into-itself}

`INSERT INTO t SELECT ... FROM t` lee el origen completo antes de escribir la
primera fila. Esto significa que la sentencia no lee las filas que inserta, y
siempre termina.

### RETURNING {#returning}

Un `INSERT ... SELECT` puede terminar con una lista `RETURNING` que devuelve
valores de las filas copiadas.

```camussql
INSERT INTO archived_orders (id, customer, total)
SELECT id, customer, total
FROM orders
WHERE total > 100
RETURNING id, customer;
```

```text
┌──────────────────────────┬──────────┐
│ id                       │ customer │
├──────────────────────────┼──────────┤
│ 6afe1def3bd8878b74cfc3f4 │ initech  │
│ 6afe1def3bd8878b74cfc3f5 │ acme     │
└──────────────────────────┴──────────┘
Query OK, 2 rows affected (00:00:00.0058727)
```

Consulta [RETURNING](/docs/sql-writes#returning).

### Límite de tamaño y locks {#size-limit-and-locks}

Una transacción puede insertar como máximo `max_mutations_per_transaction` filas
(20,000 por defecto). Una copia más grande devuelve `CADB0506`. Divide la copia
en varias transacciones con una cláusula `WHERE` o un `LIMIT`. Un valor de `0` o
menos desactiva el [límite de mutaciones](/docs/transaction-limits#mutation-limit).

Durante la copia, CamusDB toma un lock sobre el rango de claves que leyó el scan
del origen. Las escrituras concurrentes en ese rango esperan hasta que termina
la transacción, y una copia grande puede hacer esperar a los escritores durante
mucho tiempo. Un origen con
[lectura histórica](#time-travel-recover-historical-data) no toma estos locks.

## CREATE TABLE ... AS SELECT {#create-table--as-select}

La tabla nueva recibe las columnas de salida de la consulta de origen, con los
tipos que la consulta le devuelve a un cliente. Usa `SHOW COLUMNS` para
inspeccionar el resultado.

```camussql
SHOW COLUMNS FROM order_totals;
```

```text
┌─────────────┬─────────┬──────┬─────┬──────────┬───────┐
│ Field       │ Type    │ Null │ Key │ Default  │ Extra │
├─────────────┼─────────┼──────┼─────┼──────────┼───────┤
│ id          │ OID     │ NO   │ PRI │ gen_id() │       │
│ customer    │ STRING  │ YES  │     │ NULL     │       │
│ total_spent │ NUMERIC │ YES  │     │ NULL     │       │
└─────────────┴─────────┴──────┴─────┴──────────┴───────┘
```

La tabla nueva no hereda de las tablas de origen los índices, las restricciones
`CHECK`, las restricciones `NOT NULL`, los valores por defecto, los comentarios
ni los ajustes de la tabla.

`WITH NO DATA` crea la tabla y no carga ninguna fila. `WITH DATA` es el valor por
defecto. Con `IF NOT EXISTS`, si la tabla existe, la sentencia no tiene efecto y
la consulta de origen no se ejecuta.

Un parámetro en la lista del select le da a su columna el tipo del valor
proporcionado. Por ejemplo, un `@price` FLOAT64 en `SELECT @price AS price` crea
una columna FLOAT64. Un parámetro NULL crea una columna STRING. Escribe
`CAST(@price AS FLOAT64)` cuando el tipo debe ser fijo. `INSERT ... SELECT` usa
los valores de los parámetros de la misma forma para determinar los tipos de las
expresiones del origen.

### Clave primaria {#primary-key}

Cada tabla de CamusDB necesita una clave primaria, y el resultado de una
consulta no tiene una. CTAS agrega una primera columna,
`id OID NOT NULL DEFAULT gen_id()`, como clave primaria. El origen no la llena.
Si la consulta ya devuelve una columna llamada `id`, la columna de la clave se
llama `id2`, después `id3`, y así sucesivamente.

CamusDB no usa una columna de la consulta como clave, porque los resultados de
una consulta pueden repetir valores. Para usar la clave que elijas, primero crea
la tabla y después llénala con `INSERT INTO ... SELECT`.

### Nombres y tipos de las columnas {#column-names-and-types}

Cada columna de salida debe tener un nombre y un tipo. Estas proyecciones
devuelven el error `CADB0400`.

| Proyección | Problema | Solución |
| --- | --- | --- |
| `SELECT total + 1 FROM orders` | La expresión no tiene nombre. | `SELECT total + 1 AS total_plus_one` |
| `SELECT NULL AS x` | `NULL` no tiene tipo. | `SELECT CAST(NULL AS INT64) AS x` |
| `SELECT * FROM orders o JOIN archived_orders a ON o.id = a.id` | Dos columnas de salida se llaman `id`. | Lista las columnas, con un alias para cada nombre duplicado. |

Una subconsulta escalar tiene su tipo declarado, aunque no devuelva ningún
valor. Esta sentencia crea una columna NUMERIC cuando `payments` está vacía.

```camussql
CREATE TABLE payment_summary AS
SELECT (SELECT MAX(amount) FROM payments) AS largest_payment;
```

Una columna de subconsulta escalar puede tomar el nombre de su columna interna.
Un agregado como `MAX` necesita un alias.

### Cuándo se vuelven visibles la tabla y las filas {#table-creation-and-row-loading-commit-separately}

Con los
[cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes)
activados, una transacción explícita publica la tabla y sus filas juntas. Hacer
rollback de esa transacción descarta las dos cosas.

En modo autocommit, la tabla se publica antes de que se carguen las filas. Otras
sesiones pueden ver una tabla vacía hasta que las filas hacen commit. Si la carga
falla, o si el servidor determina que la transacción en autocommit no hizo
commit, intenta eliminar la tabla nueva. Una caída o un fallo de la limpieza
puede dejar una tabla vacía. Antes de reintentar, busca fallos de limpieza en el
log del servidor.

Si el resultado del commit es desconocido, el servidor deja la tabla en su
lugar. Antes de volver a ejecutar la copia, comprueba si las filas esperadas
hicieron commit.

Si desactivas los cambios de esquema transaccionales, una transacción explícita
también publica la tabla por separado. Un rollback después de una carga exitosa
descarta las filas sin commit y deja la tabla.

## Lecturas históricas: recupera datos del pasado {#time-travel-recover-historical-data}

Las dos sentencias aceptan `AS OF SYSTEM TIME` en el origen. El origen lee los
datos como estaban en un momento del pasado, y la sentencia escribe en el
presente.

```camussql
-- Guarda una tabla como estaba antes de un UPDATE equivocado
CREATE TABLE orders_before_incident AS
SELECT customer, total FROM orders AS OF SYSTEM TIME '2026-08-07 14:00:00+00:00';

-- Devuelve las filas históricas a la tabla activa
INSERT INTO orders (id, customer, total, status, created_at)
SELECT gen_id(), customer, total, status, created_at
FROM orders AS OF SYSTEM TIME '-2h'
WHERE customer = 'acme';
```

El snapshot puede ser un desplazamiento negativo como `'-2h'`, un timestamp
absoluto, un valor de época Unix en milisegundos o un parámetro. Se aplica a la
consulta de origen completa, y un agregado sobre el origen devuelve el valor
histórico.

Un origen con lectura histórica no toma un lock sobre el rango que lee, porque
los datos del pasado no pueden cambiar. No hace esperar a los escritores
concurrentes, y no puede leer las filas que escribe la sentencia.

Un `SELECT` histórico devuelve el error `CADB0409` en una transacción explícita.
Una copia con un origen con lectura histórica sí funciona en una. El origen lee
en el snapshot, y las escrituras forman parte de tu transacción.

### Qué pueden recuperar las lecturas históricas y qué no {#what-time-travel-can-and-cannot-recover}

Las lecturas históricas leen las filas del pasado con el esquema actual.

- **Filas actualizadas:** copia los valores de antes de la actualización.
- **Filas eliminadas:** un snapshot de antes de la eliminación devuelve las filas
  eliminadas.
- **Columnas eliminadas:** no puedes recuperarlas. CamusDB lee los valores del
  pasado con el esquema actual.
- **Una tabla que eliminaste y volviste a crear:** la tabla nueva tiene un ID
  interno diferente, y su historial no incluye las filas anteriores.
- **Snapshots anteriores al fork de una rama:** la copia devuelve `CADB0850`.
  Consulta [Lecturas históricas en una rama](/docs/time-travel-reads#branch-databases).
- **Snapshots antiguos:** las lecturas históricas solo alcanzan las versiones de
  fila que el almacenamiento todavía no liberó. Un snapshot que necesita
  versiones liberadas devuelve `CADB0847 SnapshotTooOld`. Para más información,
  consulta [Lecturas históricas](/docs/time-travel-reads). Cuando una
  recuperación no devuelve filas, CamusDB escribe una advertencia en el log.

Durante una copia, CamusDB detiene la liberación de las versiones de fila en el
snapshot de la copia. Esta protección empieza cuando empieza la copia. No puede
traer de vuelta las versiones que se liberaron antes.

## Número de filas y advertencias de copias vacías {#row-counts-and-empty-copy-warnings}

Las dos sentencias devuelven el número de filas escritas. Una copia con lectura
histórica que no escribe filas también devuelve una advertencia, al cliente y en
el log del servidor. La advertencia identifica la tabla de destino.

```text
AS OF SYSTEM TIME copy into 'recovered' inserted no rows. The source may have
been empty at that snapshot; the history may be older than the configured
revision retention and already reclaimed; or the rows were deleted after the
snapshot …
```

Para los campos de la respuesta, consulta las referencias de la
[API HTTP](/docs/http-api#post-execute-sql-ddl) y de la
[API gRPC](/docs/grpc-api#sql-service).

## Privilegios {#privileges}

`INSERT ... SELECT` necesita `Insert` sobre la tabla de destino y `Select` sobre
cada tabla de origen, incluidas las tablas que la consulta lee a través de un
join o de una subconsulta.

`CREATE TABLE ... AS SELECT` necesita `CreateTable` sobre la base de datos y
`Select` sobre cada tabla de origen.
