---
sidebar_position: 2.3
translation_source: 857b51fb191545effb1a77873b5254c81beb05ae
---

# Insertar, actualizar y eliminar

Esta página muestra cómo agregar, cambiar y quitar filas. Las sentencias se
parecen a las de PostgreSQL. Incluyen [`RETURNING`](#returning), que devuelve
las filas cambiadas en el mismo viaje de ida y vuelta. Esto significa que no
necesitas un `SELECT` adicional para obtener los IDs generados o los totales
nuevos.

CamusDB también protege contra errores comunes. Cada sentencia es atómica: se
escriben todas sus filas o ninguna. `UPDATE` y `DELETE` exigen una
[cláusula `WHERE`](#a-where-clause-is-mandatory). Si falta el filtro, la
sentencia no puede cambiar ni eliminar una tabla completa por accidente.

Cada escritura forma parte de una transacción. Si no abres una, CamusDB abre una
transacción para la sentencia y hace commit de ella. Para el trabajo de varias
sentencias, consulta [Transacciones en SQL](/docs/sql-transactions).

## INSERT {#insert}

Una sentencia puede insertar una fila o muchas.

```camussql
INSERT INTO robots (id, name, year)
VALUES (GEN_ID(), 'R2-D2', 1977);

INSERT INTO robots (id, name, year)
VALUES
  (GEN_ID(), 'C-3PO', 1977),
  (GEN_ID(), 'T-800', 1984);
```

Un `INSERT` de varias filas es atómico: se insertan todas las filas o ninguna.

### Incluye cada columna una sola vez {#target-each-column-once}

Una columna puede aparecer una sola vez en la lista de columnas de un `INSERT` o
en la lista de un `UPDATE ... SET`. Esta regla se aplica a todas las listas de
columnas de una escritura, como la parte de actualización de `ON CONFLICT`. Los
nombres no distinguen entre mayúsculas y minúsculas, y
`SET quantity = 1, Quantity = 2` devuelve `CADB0403` (`DuplicateColumn`) antes
de cualquier escritura.

Una subconsulta no correlacionada puede dar un valor o un filtro de una
escritura, también dentro de un `CASE` o de una llamada a una función. Se evalúa
una vez antes de la escritura. Una subconsulta correlacionada funciona en
`UPDATE ... SET` y `WHERE`, y en `DELETE ... WHERE`. Su fila externa es la fila
de destino, y estas subconsultas leen en el timestamp de la sentencia. Consulta
las [reglas de las subconsultas](/docs/joins-and-subqueries#subqueries-in-where).

### Valores por defecto {#defaults}

En `INSERT ... VALUES` y `UPSERT ... VALUES`, escribe `DEFAULT` para usar el
mismo valor que obtendrías si omitieras la columna. Con la
[definición de tabla](/docs/sql-schema#create-a-table) de ejemplo, esta
inserción genera un ID para la fila nueva.

```camussql
INSERT INTO robots (id, name, year)
VALUES (DEFAULT, 'K-2SO', 2016);
```

Un valor por defecto de secuencia o de identidad toma un valor para cada fila
que lo usa. Para más información, consulta
[Valores por defecto de las columnas](/docs/sql-schema#column-defaults).

Usa `SET column = DEFAULT` en un `UPDATE` o en un `ON CONFLICT DO UPDATE` para
restablecer una columna. Un valor por defecto de función se evalúa para cada
fila actualizada. Si la columna no tiene un valor por defecto declarado, la
asignación usa `NULL` y se aplican las restricciones de la columna. Si el valor
por defecto toma valores de una secuencia, asigna un valor de forma explícita.
La forma de actualización devuelve `CADB0533` para un valor por defecto de
secuencia.

Escribe `DEFAULT` como el valor completo o como la asignación completa. Por
ejemplo, `SET quantity = DEFAULT + 1` devuelve `CADB0400`.

También puedes generar un ID de objeto inline.

```camussql
INSERT INTO robots (id, name) VALUES (GEN_ID(), 'R2-D2');
INSERT INTO robots (id, name) VALUES (STR_ID('507f1f77bcf86cd799439011'), 'C-3PO');
```

`GEN_ID()` crea un ID de objeto nuevo. `STR_ID()` lee un ID de objeto existente
a partir de su cadena hexadecimal. Consulta
[Funciones de ID de objeto](/docs/functions-object-id).

### INSERT ... SELECT {#insert--select}

`INSERT ... SELECT` copia el resultado de una consulta en una tabla existente.

```camussql
INSERT INTO archived_robots (id, name, year)
SELECT id, name, year
FROM robots
WHERE year < 2000;
```

CamusDB asocia las columnas por posición. Para todas las reglas, consulta
[Copiar resultados de consultas](/docs/insert-select-and-ctas#insert-into--select).
La misma página muestra cómo crear la tabla de destino a partir de la consulta.

### Omite o actualiza las filas en conflicto {#on-conflict}

Usa `ON CONFLICT` para manejar una clave única existente en la misma sentencia.
No necesitas una comprobación separada de la fila. Por ejemplo, esta sentencia
suma cada entrega de inventario a la cantidad guardada.

```camussql
CREATE TABLE inventory (
  sku STRING NOT NULL,
  quantity INT64 NOT NULL DEFAULT (0),
  location STRING,
  PRIMARY KEY (sku)
);
```

```camussql
INSERT INTO inventory (sku, quantity) VALUES ('KETTLE-01', 5)
ON CONFLICT (sku) DO UPDATE
SET quantity = inventory.quantity + excluded.quantity
RETURNING sku, quantity;
```

```text
┌───────────┬──────────┐
│ sku       │ quantity │
├───────────┼──────────┤
│ KETTLE-01 │ 5        │
└───────────┴──────────┘
Query OK, 1 rows affected (00:00:00.0417096)
```

La primera ejecución inserta la cantidad 5. Si ejecutas la misma sentencia otra
vez, la parte de actualización suma 5 a la fila guardada.

```text
┌───────────┬──────────┐
│ sku       │ quantity │
├───────────┼──────────┤
│ KETTLE-01 │ 10       │
└───────────┴──────────┘
Query OK, 1 rows affected (00:00:00.0111309)
```

En la parte de actualización, los nombres de columna sin calificar y
`inventory.column` leen la fila guardada. `excluded.column` lee la fila
propuesta, después de aplicar los valores por defecto, la conversión de tipos y
los triggers `BEFORE INSERT`. Todas las expresiones `SET` leen los valores
guardados anteriores, y `SET a = b, b = a` intercambia los dos valores. Para
restablecer una columna, usa [`SET column = DEFAULT`](#defaults) con `VALUES` o
con un `SELECT` de origen.

`DO NOTHING` ignora las filas duplicadas.

```camussql
INSERT INTO inventory (sku, quantity) VALUES ('KETTLE-01', 5)
ON CONFLICT (sku) DO NOTHING;
```

```text
Query OK, 0 rows affected (00:00:00.0010853)
```

La fila omitida no cuenta como afectada.

La cláusula va después de `VALUES` o del `SELECT` de origen, y antes de
`RETURNING`. También funciona con las cláusulas de override de identidad.

#### Elige un destino del conflicto {#choose-a-conflict-target}

El destino del conflicto (*conflict target*) define qué índices únicos deciden
si una fila se omite o se actualiza.

| Objetivo | Conflictos que maneja |
| --- | --- |
| `ON CONFLICT (a, b)` | Los índices únicos que tienen exactamente esas columnas, en cualquier orden. |
| `ON CONFLICT ON CONSTRAINT index_name` | El índice único con ese nombre. Usa `<table>_pkey` para la clave primaria. |
| `ON CONFLICT DO NOTHING` | Todos los índices únicos, incluida la clave primaria. |

`DO UPDATE` exige un objetivo. Si falta el objetivo, devuelve `CADB0400`. El
objetivo debe ser un índice único que existe y que ya se construyó. Una
restricción `CHECK` o de clave foránea no puede ser un objetivo. Un duplicado en
otro índice único es un error, como siempre. Las claves únicas que contienen
`NULL` no entran en conflicto. Estas claves no tienen una entrada en el índice.

Las filas propuestas deben pasar las comprobaciones `NOT NULL` y `CHECK` antes
del manejo de conflictos. `DO NOTHING` no omite una fila inválida.

#### Actualizaciones condicionales y claves repetidas {#conditional-updates-and-repeated-keys}

Agrega `WHERE` después de `SET` para actualizar solo los conflictos
seleccionados.

```camussql
INSERT INTO inventory (sku, quantity) VALUES ('KETTLE-01', 5)
ON CONFLICT (sku) DO UPDATE SET quantity = excluded.quantity
WHERE inventory.quantity < excluded.quantity;
```

Si la condición no es verdadera, la fila se omite. La parte de actualización no
puede asignar una columna de la clave primaria. Las subconsultas no
correlacionadas, como `IN` y `EXISTS`, se evalúan una vez antes de las
escrituras. Las subconsultas correlacionadas devuelven un error en esa parte.

Una sentencia `DO UPDATE` no puede afectar dos veces la misma fila guardada ni
la misma clave nueva, aunque su condición haya omitido el primer conflicto. Dos
filas propuestas con la misma clave devuelven `CADB0400` (`InvalidInput`). Con
`DO NOTHING`, las copias posteriores se omiten después de la primera inserción.

#### Forma abreviada UPSERT {#upsert-shorthand}

`UPSERT INTO` usa la clave primaria como su destino del conflicto y reemplaza
cada columna de la lista que no es clave con su valor propuesto.

```camussql
UPSERT INTO inventory (sku, quantity)
VALUES ('KETTLE-01', 12)
RETURNING sku, quantity;
```

```text
┌───────────┬──────────┐
│ sku       │ quantity │
├───────────┼──────────┤
│ KETTLE-01 │ 12       │
└───────────┴──────────┘
Query OK, 1 rows affected (00:00:00.0089565)
```

Esto define la cantidad como 12. Las columnas que no están en la lista
conservan sus valores guardados en una actualización, y reciben sus valores por
defecto en una inserción. Si no hay lista de columnas, se incluyen todas las
columnas. Una lista que solo tiene columnas de la clave primaria no cambia una
fila existente. Proporciona la clave que quieres hacer coincidir. Una clave
primaria nueva generada no coincide con una clave única diferente, como una
dirección de correo electrónico.

#### Transacciones, triggers y límites {#transactions-triggers-and-limits}

CamusDB toma locks sobre las claves en conflicto antes de comprobar los valores
más recientes con commit confirmado, también en el modo optimista. Los upserts
concurrentes pueden devolver conflictos reintentables. En ese caso,
[reintenta la transacción](/docs/serializable-retries). Un duplicado en un
índice fuera del objetivo no es un resultado reintentable.

Los upserts disparan triggers según estas reglas.

- `BEFORE INSERT` se dispara para cada fila propuesta, incluida una fila
  omitida.
- Después, una inserción exitosa dispara `AFTER INSERT`. Un conflicto que
  actualiza dispara `BEFORE UPDATE` y `AFTER UPDATE`.
- Una fila omitida no dispara los triggers de actualización ni `AFTER INSERT`.
- Los triggers `AFTER` esperan hasta que terminan todas las escrituras y las
  comprobaciones de claves foráneas de la sentencia.

`RETURNING` devuelve las filas insertadas y las filas actualizadas con sus
valores nuevos, en el orden de las filas propuestas. Las filas omitidas no
aparecen. El número de filas afectadas es la suma de las inserciones y las
actualizaciones. Estas escrituras cuentan para el límite de mutaciones de la
transacción, y las filas omitidas no cuentan. El SQL que ejecuta un trigger
`BEFORE INSERT` cuenta como siempre. Los valores por defecto de secuencia se
reservan antes de las comprobaciones de conflictos, y las propuestas omitidas o
actualizadas pueden usar valores de la secuencia.

`DO NOTHING` necesita el privilegio `INSERT`. `DO UPDATE` y `UPSERT` necesitan
`INSERT` y `UPDATE`, también cuando ninguna fila entra en conflicto. `RETURNING`
también necesita `SELECT`.

En una rama, las claves heredadas pueden entrar en conflicto. Una actualización
escribe la copia de la fila que pertenece a la rama, y la base de datos padre
no cambia. Los
upserts solo existen en SQL: las APIs tipadas de inserción de HTTP y gRPC no
tienen una forma de upsert. Algunas formas no se admiten, como
`ON DUPLICATE KEY UPDATE` de MySQL y `MERGE`. Tampoco se admite un alias en la
tabla de destino de un `INSERT`. El nombre de una restricción de clave primaria
que declara el usuario no puede ser un destino del conflicto. Usa las columnas
de la clave primaria o `<table>_pkey`. Las palabras clave de upsert, como
`UPSERT` y `EXCLUDED`, también pueden ser identificadores.

## UPDATE {#update}

Cambia las columnas que elijas en las filas que cumplen una condición. Las
columnas que no están en `SET` no cambian.

```camussql
UPDATE robots
SET name = @name, year = @year
WHERE id = @id
RETURNING id, name, year;
```

Una asignación puede ser cualquier expresión escalar, como una operación
aritmética sobre el valor actual. Este ejemplo reduce el inventario si quedan
suficientes unidades.

```camussql
UPDATE inventory
SET quantity = quantity - @sold
WHERE sku = @sku AND quantity >= @sold
RETURNING sku, quantity;
```

Cada expresión `SET` lee los valores que tenía la fila antes de la
actualización. Las asignaciones ocurren al mismo tiempo, y `SET a = b, b = a`
intercambia los valores. Para definir como `NULL` una columna que admite
valores nulos, usa `SET column = NULL`.

Las columnas de la clave primaria no pueden cambiar. Los valores actualizados
deben respetar los tipos de las columnas y todas las restricciones.
CamusDB actualiza los índices afectados y dispara los triggers `UPDATE` de la
tabla. Un fallo de una restricción o de un trigger hace rollback de los cambios
de la sentencia.

### Limita las filas actualizadas {#limit-updated-rows}

Pon `LIMIT` después de `WHERE`, antes de una lista `RETURNING` opcional.

```camussql
UPDATE robots
SET year = year + 1
WHERE year < 1980
LIMIT @batch_size
RETURNING id, year;
```

El límite puede ser un literal entero o un parámetro entero vinculado.
`LIMIT 0` no cambia ninguna fila. El límite se aplica a las filas candidatas que
encuentra el scan. Una comprobación posterior de cambios concurrentes puede
omitir una candidata, y el número de filas afectadas puede ser menor. Consulta
[Actualizaciones y eliminaciones concurrentes](#concurrent-updates-and-deletes).

`UPDATE` no admite `ORDER BY` ni `OFFSET`. No supongas cuáles de las filas que
coinciden selecciona una actualización con límite. Para usar valores de otras
tablas, usa [`UPDATE ... FROM`](#joined-writes) o una subconsulta.

```camussql
UPDATE counters
SET n = (SELECT COUNT(*) FROM messages)
WHERE id = @id;
```

Para las formas de subconsulta que se admiten, consulta las
[reglas de las subconsultas](/docs/joins-and-subqueries#subqueries-in-where).

## DELETE {#delete}

`DELETE` quita las filas que cumplen una condición, junto con sus entradas de
índice.

```camussql
DELETE FROM robots
WHERE year < 1970
RETURNING id, name;
```

El número de filas afectadas es el número de filas eliminadas. `RETURNING`
devuelve los valores que tenían antes de la eliminación. Si no hay `RETURNING`,
la sentencia solo devuelve el número. Una clave foránea puede impedir que se
elimine una fila padre referenciada, y un trigger `DELETE` puede rechazar la
eliminación. Consulta [claves foráneas](/docs/foreign-keys) y
[triggers de C#](/docs/csharp-extensions#triggers).

Una subconsulta puede seleccionar las filas a partir de otra tabla. Esta
sentencia elimina las sesiones que no tienen mensajes.

```camussql
DELETE FROM sessions
WHERE id NOT IN (
  SELECT sessionid FROM messages WHERE sessionid IS NOT NULL
);
```

El filtro `IS NOT NULL` de este ejemplo es importante. Un `NULL` en el
resultado de la subconsulta hace que la condición `NOT IN` sea desconocida.
Consulta [IN y NOT IN](/docs/joins-and-subqueries#in-and-not-in). `ORDER BY` y
`OFFSET` no se admiten. Para encontrar filas a través de otras tablas, usa
[`DELETE ... USING`](#joined-writes).

### Limita las filas eliminadas {#limit-deleted-rows}

Acota una operación de limpieza con un `LIMIT` literal o con parámetro.

```camussql
DELETE FROM events
WHERE created_at < @cutoff
LIMIT @batch_size
RETURNING id;
```

El límite va después de `WHERE` y antes de `RETURNING`. Funciona igual que en
`UPDATE`. `LIMIT 0` no elimina ninguna fila, y los cambios concurrentes pueden
reducir el número de filas afectadas. El orden en el que se seleccionan las
filas no está especificado.

Para una limpieza grande, repite eliminaciones con límite y haz commit de cada
batch por separado. En las actualizaciones por batches, haz que la condición de
cada batch excluya las filas que ya se procesaron. Un
`SET quantity = quantity + 1 WHERE quantity > 0 LIMIT 100` repetido puede
seleccionar filas que ya cambió antes.

`LIMIT` no divide una sentencia en transacciones, y no quita el
[límite de mutaciones de la transacción](/docs/transaction-limits). Varias
escrituras con límite en una transacción explícita comparten ese límite,
incluidas las escrituras de sus triggers. `LIMIT` tampoco limita cuántas filas
lee el scan para encontrar coincidencias. Crea un índice sobre el filtro donde
ayude. Los conjuntos grandes de filas que coinciden pueden
[hacer spill a disco](/docs/spill-to-disk#delete-and-update).

Para eliminar continuamente las filas expiradas, usa el
[TTL por fila](/docs/row-level-ttl). Para vaciar una tabla completa, usa
[TRUNCATE](/docs/truncate-table). No elimina las filas una por una, y su
comportamiento con las transacciones y los triggers es diferente.

## La cláusula WHERE es obligatoria {#a-where-clause-is-mandatory}

`UPDATE` y `DELETE` necesitan una cláusula `WHERE`. Si olvidas el filtro, la
sentencia devuelve `CADB0400` y no cambia ninguna fila. Esto se aplica a un
`UPDATE robots SET ...` y a un `DELETE FROM robots` sin filtro.

La regla se aplica a `UPDATE` y `DELETE` independientes. La parte
`ON CONFLICT DO UPDATE` selecciona su fila a través de una clave única, y su
`WHERE` es opcional.

Para cambiar todas las filas a propósito, escribe `WHERE TRUE`.

```camussql
UPDATE robots SET year = 2000 WHERE TRUE;
DELETE FROM robots WHERE TRUE;
```

Estas sentencias comprueban las restricciones y ejecutan los triggers de fila
como siempre.

Una escritura en una tabla completa es una sola transacción, y se le aplican los
[límites de las transacciones](/docs/transaction-limits). Para eliminar las
filas expiradas en batches, usa una [política de TTL](/docs/row-level-ttl).

Para vaciar una tabla completa, usa [`TRUNCATE`](/docs/truncate-table).
Reemplaza el [espacio de claves](/docs/concepts#key-space) de las filas de la
tabla y no lee ninguna fila. El límite de mutaciones no se le aplica.

## RETURNING {#returning}

Una sentencia de escritura puede devolver valores de las filas que escribió.
Agrega una lista `RETURNING` al final de la sentencia.

Los ejemplos de esta sección usan los datos de ejemplo de abajo.

<details>
<summary>Datos de ejemplo para los ejemplos de RETURNING</summary>

```camussql
CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  customer STRING NOT NULL,
  total NUMERIC NOT NULL
);

CREATE TABLE archived_orders (
  id INT64 PRIMARY KEY,
  customer STRING NOT NULL,
  total NUMERIC NOT NULL
);

INSERT INTO orders (customer, total)
VALUES ('carol', 150), ('dave', 240.50);
```

</details>

```camussql
INSERT INTO orders (customer, total)
VALUES ('alice', 10), ('bob', 20)
RETURNING id, total * 2 AS doubled;
```

```text
┌────┬─────────┐
│ id │ doubled │
├────┼─────────┤
│ 3  │ 20      │
│ 4  │ 40      │
└────┴─────────┘
Query OK, 2 rows affected (00:00:00.0187316)
```

```camussql
INSERT INTO archived_orders
SELECT * FROM orders WHERE total > 100
RETURNING *;
```

```camussql
UPDATE orders
SET total = total * 2
WHERE customer = 'alice'
RETURNING id, total;
```

```text
┌────┬───────┐
│ id │ total │
├────┼───────┤
│ 3  │ 20    │
└────┴───────┘
Query OK, 1 rows affected (00:00:00.0067243)
```

```camussql
DELETE FROM orders
WHERE total > 100
LIMIT 10
RETURNING *;
```

```text
┌────┬──────────┬───────┐
│ id │ customer │ total │
├────┼──────────┼───────┤
│ 1  │ carol    │ 150   │
│ 2  │ dave     │ 240.5 │
└────┴──────────┴───────┘
Query OK, 2 rows affected (00:00:00.0076340)
```

En `UPDATE` y `DELETE`, la lista `RETURNING` va después del `LIMIT`, si la
sentencia tiene uno.

El resultado tiene la misma forma que el resultado de un `SELECT`: un esquema de
columnas, y después una fila por cada fila que escribió la sentencia. El número
de filas afectadas es el número de filas devueltas.

<span id="insert-returning"></span>

### Qué puede contener RETURNING {#what-returning-can-contain}

La lista `RETURNING` es una lista de select sobre la tabla de destino.

| Elemento | Notas |
| --- | --- |
| `*` | Todas las columnas de la tabla de destino, en el orden del esquema. En las [escrituras con join](#joined-writes), un `*` sin calificar devuelve un error. |
| Un nombre de columna | También un nombre calificado, como `orders.total`. |
| Una expresión escalar | Una operación aritmética / un `CASE` / un cast / una función escalar. |
| Un alias | Un elemento con `AS`, como `total * 2 AS doubled`. |
| Un parámetro vinculado | Como `@tag`. |

Un elemento que no se puede evaluar una vez por cada fila escrita devuelve un
error antes de que se escriba cualquier fila.

| Elemento | Error |
| --- | --- |
| Un agregado como `COUNT(*)` o `SUM(x)` | `CADB0400` `InvalidInput` |
| Una subconsulta | `CADB0400` `InvalidInput` |
| Una llamada a una secuencia, como `nextval` | `CADB0547` `SequenceCallNotAllowedHere` |
| Un nombre que no es una columna de la tabla de destino | `CADB0404` `UnknownColumn` |

### Qué valores se devuelven {#what-values-come-back}

`RETURNING` devuelve la fila guardada, después de aplicar los valores por
defecto y la conversión de tipos.

| Sentencia | Imagen de la fila |
| --- | --- |
| `INSERT` | La fila insertada. |
| `INSERT ... ON CONFLICT`, `UPSERT` | Las filas insertadas y las filas actualizadas con sus valores nuevos; las filas omitidas no aparecen. |
| `UPDATE` | La fila nueva, después de la cláusula `SET`. |
| `DELETE` | La fila eliminada. |

- Una columna que un `INSERT` no define tiene su valor por defecto.
- Una columna que un `UPDATE` no cambia tiene su valor guardado.
- Un valor por defecto de función, como `gen_id()` o `now()`, se evalúa para
  cada fila insertada.
- Un valor se devuelve después de convertirlo al tipo de la columna.
- Una columna que no recibe un valor ni tiene un valor por defecto devuelve
  `NULL`.
- Un valor grande guardado fuera de la fila se devuelve completo.

Las filas insertadas se devuelven en el orden de inserción. En
`INSERT ... SELECT`, es el orden de la consulta de origen. `UPDATE` y `DELETE`
devuelven las filas en el orden en que CamusDB las cambia. No dependas de ese
orden.

### Transacciones y reintentos {#transactions-and-retries}

Una escritura en autocommit con `RETURNING` que se envía a un endpoint de
consultas usa una transacción de lectura y escritura. CamusDB hace commit de la
escritura antes de enviar el esquema o cualquier fila. Un cliente no recibe
filas de un intento que no hizo commit, y un conflicto de Serializable se puede
reintentar en una transacción nueva antes de que se envíe cualquier fila.

En una transacción explícita, las filas se devuelven antes del `COMMIT` final,
como en cualquier otra sentencia. Si la transacción hace rollback, las
escrituras se descartan.

### Privilegios {#privileges}

Una escritura con `RETURNING` necesita el privilegio de escritura y `SELECT`
sobre la tabla de destino. La lista `RETURNING` lee valores guardados, incluidos
los valores por defecto. Por ejemplo, un usuario que solo tiene `UPDATE` puede
ejecutar un `UPDATE` normal, pero `UPDATE ... RETURNING` devuelve un error para
ese usuario.

En `INSERT ... SELECT ... RETURNING`, las tablas de origen también necesitan
`SELECT`, igual que en un `INSERT ... SELECT` normal.

### Límites de tamaño {#size-limits}

Las filas devueltas que se acumulan antes del commit también respetan
`max_buffered_result_rows` (1,000,000) y `max_buffered_result_bytes` (256 MiB
de memoria estimada). Por encima de cualquiera de los dos límites, la sentencia
devuelve `CADB0556` y hace rollback. Un endpoint de consultas con streaming
evita el límite de gRPC para un solo mensaje, pero estos límites se aplican
cuando una escritura debe acumular las filas de `RETURNING` antes del commit.
Reduce el batch o las columnas devueltas, o aumenta los límites. Consulta
[Límites de recursos de las solicitudes](/docs/settings-reference#request-resource-limits).

Las filas devueltas permanecen en la memoria del servidor hasta que termina la
sentencia. `max_mutations_per_transaction` también limita el número de filas
escritas.

Sobre gRPC, una respuesta acumulada en buffer tiene todas las filas devueltas en
un solo mensaje, y un cliente de gRPC con la configuración por defecto acepta
como máximo 4 MiB por mensaje. Si las filas de `RETURNING` superan ese tamaño,
la sentencia devuelve `CADB0550` `ReturningResultTooLarge` antes del commit, y
se hace rollback de la sentencia.

Para conjuntos grandes de filas devueltas, tienes dos opciones.

- Recibe las filas en streaming: `ExecuteStreamReaderAsync()` en .NET, o
  `queryStream()` en TypeScript.
- Pide solo el número de filas: `ExecuteNonQueryAsync()` en .NET, o `execute()`
  en TypeScript. El servidor descarta las filas devueltas. Comprueba la lista
  `RETURNING` y los privilegios como siempre.

Consulta las referencias de la [API HTTP](/docs/http-api#post-execute-sql-non-query)
y de la [API gRPC](/docs/grpc-api#sql-service) para ver los campos de la
solicitud.

## Actualizaciones y eliminaciones concurrentes {#concurrent-updates-and-deletes}

Una sola sentencia `UPDATE` o `DELETE` está protegida de los commits
concurrentes en la misma fila. CamusDB encuentra las filas candidatas, toma
locks exclusivos de fila, vuelve a leer las filas, vuelve a evaluar la cláusula
`WHERE`, y después calcula la escritura a partir de esa lectura hecha con el
lock.

Por ejemplo, `UPDATE accounts SET balance = balance + 1 WHERE id = ...` suma al
saldo más reciente con commit confirmado de esa fila. Si otra transacción cambió
la fila y esta ya no cumple la condición, o si la eliminó, CamusDB la omite.

Para proteger de otras escrituras las filas de una lectura anterior, usa
[SELECT FOR UPDATE](/docs/sql-queries#for-update) en una transacción explícita.

Esta protección cubre una sola sentencia. Una lectura en una sentencia y una
escritura en una sentencia posterior forman un patrón de leer y después
escribir. Usa Serializable en ese caso, o escribe el cambio como un solo
`UPDATE`.

## UPDATE FROM y DELETE USING {#joined-writes}

Estas sentencias usan las filas de otra tabla para ajustar saldos y para quitar
los registros de los clientes cerrados.

```camussql
UPDATE accounts AS a
SET balance = a.balance + d.amount
FROM deltas AS d
WHERE d.account_id = a.id
RETURNING a.id, a.balance;

DELETE FROM orders AS o
USING customers AS c
WHERE c.id = o.customer_id AND c.closed = true
RETURNING o.id;
```

Solo cambia la tabla de destino. La lista `FROM` o `USING` puede contener las
mismos orígenes que un `SELECT`, como vistas y joins. Para un batch inline, usa
un [origen VALUES](/docs/joins-and-subqueries#values-sources).

```camussql
UPDATE accounts AS a SET balance = a.balance + d.amount
FROM (VALUES (1, 25), (2, -10)) AS d (id, amount)
WHERE a.id = d.id;
```

Un alias de la tabla de destino también funciona en una escritura que solo tiene
la tabla de destino, como en
`UPDATE accounts AS a SET balance = 0 WHERE a.id = @id`. Con un alias, califica
las columnas de destino con el alias. Un nombre de columna sin calificar que
tienen tanto la tabla de destino como un origen es ambiguo (`CADB0400`). Un
self join necesita un alias en al menos una de las copias de la tabla de
destino.

### Coincidencias y escrituras concurrentes {#matching-and-concurrent-writes}

La sentencia recopila las claves de destino que coinciden y los valores de los
orígenes antes de escribir. Por eso, un self join lee las filas como las encontró
la fase de búsqueda de coincidencias. Después, la sentencia toma un lock sobre
cada fila de destino y la vuelve a leer. Las asignaciones leen los valores
actuales de esa fila y los valores de los orígenes que se recopilaron antes. Por
ejemplo, `a.balance + d.amount` suma el monto recopilado al saldo que se leyó
con el lock. Todas las asignaciones leen la misma fila de destino, la de antes
de la actualización. Las subconsultas de las asignaciones se calculan en la fase
de búsqueda de coincidencias.

Después del lock, CamusDB vuelve a comprobar cada término `AND` que hace
referencia a una columna de destino y que no contiene una subconsulta. Si los
cambios concurrentes hacen que una fila no pase esa comprobación, la fila se
omite. Una fila omitida no se cuenta. Se aplican todas las reglas de las
escrituras normales, como los triggers y las restricciones. En Serializable, la
fase de búsqueda de coincidencias toma locks exclusivos de rango sobre las
tablas de destino y de origen. La fase de escritura también toma locks
exclusivos sobre las filas de destino.

Si una fila de destino coincide con más de una fila de origen, un `UPDATE`
devuelve `CADB0400` y no escribe ninguna fila. PostgreSQL elige una de las
coincidencias, y no indica cuál. Cuando varias modificaciones corresponden a una
sola fila, primero haz la agregación en el origen.

```camussql
UPDATE accounts AS a
SET balance = a.balance + d.amount
FROM (SELECT account_id, SUM(amount) AS amount FROM deltas GROUP BY account_id) AS d
WHERE d.account_id = a.id;
```

Un `DELETE` elimina una fila de destino una sola vez, aunque coincida con varias
filas de origen.

### Límites de las escrituras con join {#joined-write-limits}

- `WHERE` es obligatorio. Usa `WHERE TRUE` cuando deben cambiar todas las filas
  que coinciden.
- `LIMIT` no se admite en estas formas, ni en un `UPDATE` o un `DELETE` cuya
  tabla de destino tiene un alias. Un `UPDATE` y un `DELETE` normales sí lo
  admiten.
- `RETURNING` solo puede contener columnas de destino y expresiones sobre la
  tabla de destino. Las columnas de los orígenes y un `RETURNING *` sin calificar
  devuelven `CADB0400`. Si una escritura tiene un alias de destino pero no tiene
  `FROM` ni `USING`, admite `RETURNING *`.
- No se admiten las asignaciones a la clave primaria. `EXPLAIN` no admite las
  sentencias `UPDATE` ni `DELETE`, tampoco fuera de las escrituras con join, y
  devuelve un error de sintaxis.
- La sentencia necesita `UPDATE` o `DELETE` sobre la tabla de destino, y
  `SELECT` sobre cada tabla que lee, incluida la tabla de destino.

`USING` es una palabra reservada. Pon entre acentos graves una tabla o una
columna llamada `using`, como en `` `using` ``. Los nombres más largos, como
`using_id`, no se ven afectados.
