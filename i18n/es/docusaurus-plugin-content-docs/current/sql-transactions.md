---
sidebar_position: 2.5
translation_source: c74a308dbd7319be4fd72a51c8a7481f1d748b63
---

# Transacciones en SQL

Una transacción agrupa sentencias para que tengan éxito o fallen juntas. Iníciala
con `BEGIN` o `START TRANSACTION`, y termínala con `COMMIT` o `ROLLBACK`. En
esta transferencia, las dos actualizaciones hacen commit, o ninguna lo hace.

```camussql
BEGIN;
UPDATE accounts SET balance = balance - 100 WHERE id = @from;
UPDATE accounts SET balance = balance + 100 WHERE id = @to;
COMMIT;
```

Una sentencia fuera de una transacción hace commit por sí sola. Esto se llama
autocommit.

El shell [camus-cli](/docs/camus-cli) y la [Web Console](/docs/web-console)
aceptan `BEGIN` y `COMMIT` como sentencias. En el código de una aplicación, usa
los métodos de transacción de tu driver, o los
[endpoints de transacciones](/docs/http-api#explicit-transactions) de la API HTTP.
Los endpoints de SQL de la API HTTP devuelven `CADB0407` para `BEGIN`.

Esta página cubre la sintaxis de SQL. Para las garantías, consulta
[Transacciones y aislamiento](/docs/serializable-transactions).

## Aislamiento {#isolation}

Serializable es el valor por defecto. Para elegir el nivel de aislamiento,
ejecuta `SET TRANSACTION ISOLATION LEVEL` como la primera sentencia de la
transacción.

```camussql
BEGIN;
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
```

`READ ONLY` y `READ WRITE` solo están disponibles con `SERIALIZABLE`. Para más
información, consulta [Transacciones de solo lectura](#read-only-transactions).

```camussql
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE READ ONLY;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE READ WRITE;
```

Después de una lectura o una escritura, `SET TRANSACTION` devuelve `CADB0400`.

Con Read Committed, cada sentencia puede ver los commits de otras transacciones.
Esto significa que las lecturas no son repetibles entre sentencias. Para más
información, consulta
[Snapshots y límites de Read Committed](/docs/serializable-transactions#read-committed-snapshots-and-limits).

Para una decisión que lee y después escribe, mantén
[SELECT FOR UPDATE](/docs/sql-queries#for-update) y la escritura en una sola
transacción explícita. Los locks se liberan en el commit o el rollback. Una
lectura en autocommit que toma locks no puede proteger una solicitud posterior.

## Sentencias que fallan {#failed-statements}

Cuando una sentencia falla en una transacción explícita, la transacción se
aborta. Esto incluye una lectura cancelada y una sentencia que no está
permitida, como una escritura en una transacción de solo lectura. No puedes
hacer commit de las escrituras anteriores. Haz rollback e inicia una nueva
transacción. No hay savepoints para deshacer solo la sentencia que falló.

Sobre HTTP y gRPC, se hace rollback de la transacción cuando la sentencia falla.
Una sentencia posterior o un `COMMIT` en la misma transacción devuelve
`CADB0400` (`Unknown transaction`). `ROLLBACK` tiene éxito.

Ten en cuenta que, en la versión actual, una sentencia que no se puede analizar
no aborta la transacción. Por ejemplo, después de un error de sintaxis
(`CADB0406`), las escrituras anteriores y posteriores de la transacción pueden
hacer commit. Haz rollback después de cualquier error.

En el SQL de un [trigger o procedimiento](/docs/csharp-extensions#sql-in-a-trigger-or-procedure),
una sentencia que falla hace que la transacción solo pueda hacer rollback. Las
sentencias posteriores en ella devuelven `CADB0824` (`TransactionRollbackOnly`).

Corrige la entrada no válida antes de volver a intentarlo. Para un conflicto
reintentable, ejecuta de nuevo la unidad de trabajo desde `BEGIN`, como se
describe en [Reintentos y conflictos](/docs/serializable-retries).

## Transacciones de solo lectura {#read-only-transactions}

Una transacción de solo lectura es una buena opción para un reporte o una
exportación de datos. Lee un solo snapshot consistente y no toma locks. Además,
no puede cambiar datos por error.

Para que una transacción sea de solo lectura, ejecuta `SET TRANSACTION ISOLATION LEVEL
SERIALIZABLE READ ONLY` como su primera sentencia. También puedes iniciarla como
de solo lectura desde el cliente. Envía `"transactionMode": "ReadOnly"` sobre
HTTP, o `TRANSACTION_MODE_READ_ONLY` sobre gRPC.

```camussql
BEGIN;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE READ ONLY;
SELECT SUM(balance) FROM accounts;
UPDATE accounts SET balance = 0 WHERE id = @id;
-- CADB0849: cannot execute UPDATE in a read-only transaction
ROLLBACK;
```

En una transacción de solo lectura, estas sentencias devuelven `CADB0849`
(`ReadOnlyTransaction`) antes de cambiar nada.

- `INSERT`, incluidos `INSERT ... ON CONFLICT` e `INSERT ... SELECT`
- `UPSERT`
- `UPDATE` y `DELETE`, incluidos `UPDATE ... FROM` y `DELETE ... USING`
- `CREATE TABLE ... AS`
- Las sentencias de esquema, como `CREATE TABLE` o `TRUNCATE`
- `COMMENT ON` y `REFRESH MATERIALIZED VIEW`
- `nextval()` y `setval()`

`SELECT ... FOR UPDATE` devuelve `CADB0400` en una transacción de solo lectura.
Las mismas reglas se aplican a una sentencia en autocommit que pide una
transacción de solo lectura, y al SQL de los triggers y los procedimientos. Una
sentencia rechazada aborta la transacción, como se describe en
[Sentencias que fallan](#failed-statements).

Ten en cuenta que un `SELECT` en autocommit que no pide ningún modo puede llamar
a `nextval()`. Los endpoints de consulta leen de un snapshot de solo lectura para
ganar velocidad, pero la solicitud no pidió una transacción de solo lectura. Si
la solicitud envía `"transactionMode":
"ReadOnly"`, `nextval()` devuelve `CADB0849`.

Las sentencias a nivel de servidor, como `CREATE DATABASE` o `GRANT`, se
ejecutan fuera de cualquier transacción. El modo de acceso no se aplica a ellas.

Una sentencia `SET TRANSACTION ISOLATION LEVEL` que no nombra `READ ONLY` ni
`READ WRITE` no cambia el modo. Por ejemplo, una transacción que inicias como de
solo lectura desde el cliente no pasa a admitir escrituras.

El snapshot de una transacción de solo lectura se fija cuando se ejecuta
`SET TRANSACTION ... READ
ONLY`. Si inicias la transacción como de solo lectura desde el cliente, el
snapshot se fija cuando se inicia la transacción. Después de eso,
`SET TRANSACTION ... READ WRITE` devuelve `CADB0400`. Inicia una transacción de
lectura y escritura para las escrituras.

Una transacción Read Committed de solo lectura que inicias desde el cliente es
diferente. En ella, `SET TRANSACTION ISOLATION LEVEL SERIALIZABLE READ WRITE`
como la primera sentencia hace que la transacción sea Serializable y admita
escrituras.

## Cambios de esquema transaccionales {#transactional-schema-changes}

Por defecto, puedes aplicar en una sola transacción los cambios de esquema
admitidos y la migración de datos que los acompaña. Las sentencias posteriores
pueden usar el nuevo esquema de inmediato. `COMMIT` publica el nuevo esquema
junto con las escrituras de filas de la transacción. `ROLLBACK` descarta las dos
cosas. Algunos cambios en tablas existentes empiezan a aplicar las nuevas
restricciones antes del commit.

```camussql
BEGIN;
CREATE TABLE order_statuses (code STRING PRIMARY KEY, label STRING);
INSERT INTO order_statuses (code, label) VALUES ('pending', 'Pending');
COMMIT;
```

Define el ajuste de clúster `transactional_ddl_enabled` como `false` si tu
aplicación espera que las sentencias de esquema de una transacción explícita
hagan commit por separado. En ese modo, sus cambios se conservan después de un
`ROLLBACK` posterior. Ten en cuenta que CamusDB 0.19.0 tiene `false` como valor
por defecto. En esa versión, ejecuta
`SET CLUSTER SETTING transactional_ddl_enabled = true` para usar los cambios de
esquema transaccionales.

| Operación | Qué se admite con el DDL transaccional activado |
| --- | --- |
| Tablas | Crear o eliminar una tabla. Los cambios de nombre de las tablas también participan. `CREATE TABLE ... AS SELECT` incluye las filas seleccionadas en la transacción y está sujeto a los [límites de las transacciones](/docs/transaction-limits). |
| Columnas, índices y restricciones | Agregarlos o eliminarlos. También puedes cambiar el nombre de columnas e índices, o definir y quitar `NOT NULL`. Consulta [Cambios que hacen un scan de las filas existentes](#changes-that-scan-existing-rows). |
| Ajustes de almacenamiento | `ALTER TABLE ... SET` y `RESET`, y `ALTER COLUMN ... SET STORAGE`. |
| Vistas normales | Crear o reemplazar una vista. Puedes eliminarla o usar `ALTER VIEW` para cambiar su nombre o su propietario. |
| Vistas materializadas | Eliminar una vista materializada o cambiarle el nombre. |
| Secuencias | Crear o eliminar una secuencia. Los cambios de nombre y los cambios de opciones usan `ALTER SEQUENCE`. |
| Funciones, triggers y extensiones | Crearlos o eliminarlos. También puedes reemplazar una función o cambiar su propietario, y actualizar una extensión. |
| Comentarios | Los [comentarios de los objetos](/docs/comment-on) participan en la transacción. `COMMENT ON DATABASE` hace commit por separado. |

Con el ajuste activado, ejecuta estas sentencias en modo autocommit para evitar
`CADB0538`.

- [`TRUNCATE`](/docs/truncate-table)
- `ALTER TABLE ... REWRITE STORAGE`
- `ALTER SEQUENCE ... RESTART`
- `CREATE MATERIALIZED VIEW`
- `REFRESH MATERIALIZED VIEW`
- `CREATE TABLE ... RELINK`

`TRUNCATE` y `ALTER TABLE ... REWRITE STORAGE` también requieren autocommit
cuando el ajuste está desactivado. Lo mismo se aplica a
`ALTER SEQUENCE ... RESTART`.

El mismo error se aplica a la eliminación de una vista materializada si un
refresh interrumpido dejó almacenamiento por limpiar. Ejecuta
la eliminación en modo autocommit.

Las sentencias de administración del servidor y de las bases de datos, como
`CREATE DATABASE` y `GRANT`, hacen commit por separado con cualquiera de los dos
valores del ajuste.

### Cambios que hacen un scan de las filas existentes {#changes-that-scan-existing-rows}

Los cambios de esquema que hacen un scan de una tabla creada en la misma
transacción se pueden ejecutar después de escribir en ella. Leen las filas de la
propia transacción.

En una tabla con commit confirmado previamente, ejecuta estas operaciones antes
de cambiar el esquema de la tabla o de escribir sus filas. La construcción de un
índice o el llenado de una columna también se debe ejecutar antes de las
lecturas que toman locks sobre filas, como `SELECT ... FOR UPDATE` o las
lecturas con locks en Serializable. De lo contrario, la sentencia devuelve
`CADB0538`. Agregar una columna que admite valores nulos y no tiene valor por
defecto no necesita llenado.

La construcción en línea de un índice o el llenado de una columna empieza
durante la sentencia de esquema. Las escrituras concurrentes mantienen el nuevo
índice o la nueva columna antes de que se pueda leer. Las nuevas restricciones
`CHECK`, `NOT NULL` y de clave foránea rigen para las escrituras concurrentes en
cuanto empiezan a aplicarse. `COMMIT` hace que el cambio sea permanente, y
`ROLLBACK` lo elimina.

Cuando agregas una clave foránea a una tabla con commit confirmado previamente,
la tabla referenciada ya debe existir. La transacción debe agregar la clave antes
de cambiar el esquema o las filas de la tabla referenciada. Si la clave foránea
necesita un nuevo índice de soporte, la misma regla sobre los locks de fila se
aplica a la tabla que hace la referencia.

### Contadores de secuencias {#sequence-counters}

`nextval` y `setval` cambian los contadores de las secuencias de inmediato. Un
rollback deja esos cambios como están. En una secuencia existente, un
`ALTER SEQUENCE` que cambia cómo emite valores se aplica al contador durante el
commit. Los valores que se obtienen antes de ese momento usan la definición
anterior, incluidos los que se obtienen en la transacción que la modificó.

### Comportamiento del commit y de los reintentos {#commit-and-retry-behavior}

Una transacción puede cambiar el esquema de una sola base de datos. Un cambio de
esquema en una segunda base de datos devuelve `CADB0538`.

El primer cambio de esquema de una transacción toma un lock de DDL sobre la base
de datos hasta que la transacción termina. Los demás cambios de esquema en esa
base de datos esperan ese lock, también en autocommit. Después de 30 segundos,
devuelven `CADB0504`. Las escrituras no esperan este lock.

Con el DDL transaccional activado, las sentencias de esquema en autocommit
comparten el lock de DDL. El primer cambio de esquema de una transacción
explícita puede devolver `CADB0504` después de esperar 30 segundos a un cambio
de esquema activo en autocommit.

Cuando la transacción hace commit, las consultas que abren las tablas cambiadas
esperan el nuevo esquema. Una escritura concurrente que se planificó con el
esquema anterior puede devolver `CADB0502`, y debe reintentar desde `BEGIN`. Si
otro cambio de esquema hace commit mientras la transacción está abierta, su
`COMMIT` devuelve `CADB0502`.

Si `COMMIT` devuelve `CADB0509`, envía `COMMIT` de nuevo en la misma
transacción. Puede que las escrituras de filas ya hayan hecho commit mientras el
cambio de esquema espera su confirmación. No vuelvas a ejecutar el trabajo. Para
más información, consulta
[Reintenta una finalización sin resolver](/docs/serializable-retries#retry-an-unresolved-finalize).

## Estrategia de locking {#locking-strategy}

El locking pesimista es el valor por defecto. Toma locks antes de cambiar datos.
El locking optimista busca conflictos en el commit. Para elegir la estrategia,
ejecuta `SET TRANSACTION LOCKING` antes de cualquier lectura o escritura.

```camussql
BEGIN;
SET TRANSACTION LOCKING OPTIMISTIC;
```

Puedes combinarlo con `SET TRANSACTION ISOLATION LEVEL` en cualquier orden.
`SELECT ... FOR UPDATE` necesita locking pesimista. En una transacción
optimista, devuelve `CADB0400`.

El nivel de aislamiento decide lo que protege una transacción optimista. Para
las combinaciones, consulta
[Estrategia de locking](/docs/serializable-transactions#pessimistic-and-optimistic-locking).

## Prioridad {#priority}

La prioridad de una transacción decide qué transacción en espera empieza primero
cuando un nodo está sobrecargado. Las transacciones esperan para empezar solo
cuando el control de admisión del nodo está activado, y está desactivado por
defecto. Después de que una transacción empieza, su prioridad no cambia cómo se
ejecuta.

```camussql
BEGIN;
SET TRANSACTION PRIORITY BACKGROUND;
DELETE FROM events WHERE created_at < '2026-01-01';
COMMIT;
```

Hay cinco niveles, de `BACKGROUND` a `CRITICAL`. Un nivel desconocido devuelve
`CADB0400`. `SET TRANSACTION PRIORITY` también debe ir antes de cualquier
lectura o escritura.

Para los niveles y los ajustes del control de admisión, consulta
[Prioridad de las transacciones](/docs/transaction-priority).

## Temas relacionados {#related-topics}

- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Prioridad de las transacciones](/docs/transaction-priority)
- [Límites de las transacciones](/docs/transaction-limits)
- [Reintentos y conflictos](/docs/serializable-retries)
