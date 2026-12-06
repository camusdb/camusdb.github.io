---
sidebar_position: 3.1
translation_source: 3eb8dfff7b7f1f3ac69670856a66bc427cc0b078
---

# Límites de las transacciones

Cada transacción de lectura y escritura tiene límites sobre cuánto tiempo puede
ejecutarse y cuánto puede escribir. Una transacción que está abierta durante
horas, o que cambia millones de filas, tiene locks que bloquean otras
transacciones, y su commit puede tardar mucho. Los límites protegen a todos los
clientes de la base de datos. Si una tarea llega a un límite, divide el trabajo
en transacciones más pequeñas.

| Límite | Valor por defecto | Se aplica a | Error |
| --- | --- | --- | --- |
| Duración | 1 hora | Transacciones serializables de lectura y escritura | `CADB0505 TransactionLifetimeExceeded` |
| Mutaciones por transacción | 20,000 | `INSERT`, `UPDATE` y `DELETE` de usuario | `CADB0506 TransactionMutationLimitExceeded` |
| Tiempo de inactividad entre sentencias | 5 minutos | Transacciones explícitas | `CADB0400` "Unknown transaction", en la siguiente sentencia |
| Transacciones explícitas abiertas | 10,000 por nodo | Transacciones explícitas | `CADB0558 ConcurrencyLimitExceeded` |

Una transacción de solo lectura no crea mutaciones, y el límite de mutaciones no
se aplica a ella.

También puedes limitar el número de sesiones de coordinador concurrentes en un
nodo con `kahuna.max_concurrent_sessions`. Este límite está desactivado por
defecto. Para más información, consulta
[Prioridad de las transacciones](/docs/transaction-priority).

## Transacciones explícitas abiertas {#open-explicit-transactions}

`max_open_explicit_transactions` limita el número de transacciones explícitas
abiertas en un nodo (por defecto `10000`). Iniciar una transacción por encima del
límite devuelve `CADB0558` `ConcurrencyLimitExceeded`, con HTTP 503. Deberías
esperar antes de reintentar. Un commit, un rollback o un timeout por inactividad
liberan un slot. Las sentencias en autocommit no usan un slot.

Este es un [ajuste del clúster en tiempo de ejecución](/docs/runtime-cluster-settings).
Un valor de `0` o menos desactiva el límite. Para los límites de tamaño del SQL,
de memoria de los resultados y de conexiones de clientes, consulta los
[límites de recursos de las solicitudes](/docs/settings-reference#request-resource-limits).

## Timeout por inactividad {#idle-timeout}

Una transacción explícita puede esperar a su cliente hasta
`transaction_idle_timeout_ms` (5 minutos por defecto). El reloj de inactividad
empieza en `BEGIN` y se reinicia cuando termina cada sentencia. Para los
resultados en streaming, eso incluye escribir las filas al cliente. Una sentencia
en ejecución puede superar este límite de inactividad.

Una tarea en segundo plano hace rollback de las transacciones inactivas y libera
sus locks. La siguiente sentencia devuelve `CADB0400` "Unknown transaction". Las
transacciones en autocommit pertenecen a sus solicitudes. Son elegibles para la
limpieza por inactividad si fallan tanto el commit como el rollback.

La tarea en segundo plano busca transacciones inactivas cada
`transaction_reaper_interval_ms` (por defecto `30000`). Esto significa que una transacción puede seguir abierta hasta un intervalo
después de su timeout por inactividad.

Los dos ajustes son ajustes en tiempo de ejecución, y un cambio se aplica en la
siguiente ejecución de la tarea. Un valor de `0` o menos en
`transaction_idle_timeout_ms` desactiva el rollback por inactividad. El límite de
duración se sigue aplicando a una transacción serializable de lectura y
escritura abandonada.

## Límite de mutaciones {#mutation-limit}

Cada transacción de lectura y escritura puede acumular como máximo
`max_mutations_per_transaction` mutaciones de key/value antes de hacer commit.
Una sentencia que superaría el límite devuelve `CADB0506`, antes de que
cualquier escritura llegue al almacenamiento.

Un reintento del mismo trabajo en una sola transacción volverá a fallar. Divide
el trabajo en transacciones más pequeñas.

`max_mutations_per_transaction` es un ajuste del clúster en tiempo de ejecución
(consulta [Configuración](/docs/configuration)). Deberías definirlo en `0` o
menos solo si quieres desactivar el límite de mutaciones para el DML de usuario.

## Qué cuenta como una mutación {#what-counts-as-a-mutation}

Cada fila se guarda como una entrada de fila. Cada entrada de clave primaria y
cada entrada de índice secundario se guardan por separado. Una mutación es una
escritura o una eliminación de una de estas entradas.

El número de índices cambia el número de filas que puede escribir una
transacción.

| Operación | Mutaciones |
| --- | --- |
| Insertar una fila en una tabla con `K` índices secundarios | `2 + K` |
| Eliminar una fila de una tabla con `K` índices secundarios | `2 + K` |
| Actualizar una fila y cambiar `M` columnas indexadas | `1 + 2M` |

Cada inserción en una tabla con dos índices secundarios cuesta cuatro
mutaciones.

```text
1 row + 1 primary key entry + 2 secondary index entries = 4 mutations
```

Con el límite por defecto de 20,000 mutaciones, una transacción puede insertar
5,000 de estas filas.

Cada valor grande que se guarda fuera de su fila agrega una mutación cuando
insertas o eliminas la fila. Una actualización que no cambia el valor grande no
agrega una mutación por él. Para más información, consulta
[Valores grandes](/docs/storage-layout).

El conteo solo sube dentro de una transacción. Si actualizas la misma fila dos
veces, cuenta dos veces, porque hay que hacer commit de los dos
[write intents](/docs/concepts#write-intent) (las escrituras provisionales que
se vuelven definitivas en el commit).

## Qué hacer ante CADB0506 {#what-to-do-about-cadb0506}

`CADB0506 TransactionMutationLimitExceeded` significa que la transacción es
demasiado grande. No es una señal para reintentar.

Un batch más pequeño puede actualizar un rango de IDs de pedidos por
transacción.

```camussql
UPDATE orders
SET status = 'shipped'
WHERE shipped_at IS NOT NULL
  AND id >= @start_id
  AND id < @end_id;
```

Ejecuta la sentencia una vez por cada rango, y mueve el rango cada vez, hasta
que la tarea termine.

Para vaciar una tabla, usa [`TRUNCATE`](/docs/truncate-table) en lugar de
`DELETE`. `TRUNCATE` reemplaza el [espacio de claves](/docs/concepts#key-space)
de la tabla, y no cuenta mutaciones.

## Límite de duración {#lifetime-limit}

Una transacción serializable de lectura y escritura puede estar abierta como
máximo `max_serializable_transaction_lifetime_ms` (por defecto, una hora). Este
límite evita que una transacción mantenga locks de lectura y write intents
durante mucho tiempo.

Después del límite, `COMMIT` devuelve `CADB0505 TransactionLifetimeExceeded`.
Una sentencia que lee filas que la transacción todavía no leyó ni cambió
devuelve el mismo error. Esto incluye un `UPDATE` o un `DELETE`, que primero lee
sus filas. Un `INSERT`, o un `UPDATE` de una fila que la transacción ya leyó o
cambió, puede tener éxito, pero el `COMMIT` falla.

`CADB0505` es reintentable. Haz rollback de la transacción, y después ejecútala
otra vez desde `BEGIN`.

Una sentencia de esquema en autocommit cuyo trabajo hace commit por separado,
como `CREATE INDEX` o `DROP TABLE`, puede completarse después de este plazo. El
límite se sigue aplicando a la transacción que carga las filas de
[`CREATE TABLE ... AS SELECT`](/docs/insert-select-and-ctas#table-creation-and-row-loading-commit-separately).

## Trabajo interno {#internal-work}

Los cambios de esquema y el backfill de índices pueden escribir muchas filas o
entradas de índice. Estas transacciones internas no tienen límite de mutaciones.
El DML de usuario siempre se cuenta.

`ALTER TABLE ... REWRITE STORAGE` y los refreshes de vistas materializadas
trabajan en batches, y cada batch tiene el límite de mutaciones normal. Sus
tamaños de batch, `large_value_rewrite_batch_rows` y
`materialized_view_refresh_chunk_rows`, deben ser como máximo la mitad de
`max_mutations_per_transaction`. Si bajas `max_mutations_per_transaction` por
debajo del doble de un tamaño de batch, el nodo no se inicia. Baja también los
tamaños de batch.

## Páginas relacionadas {#related-pages}

- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Reintentos y conflictos](/docs/serializable-retries)
- [Códigos de error](/docs/error-codes)
