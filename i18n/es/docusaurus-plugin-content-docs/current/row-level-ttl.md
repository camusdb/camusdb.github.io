---
sidebar_position: 3.68
translation_source: ee464e5311167960041a7ed501bf494e37e171c1
---

# TTL por fila

CamusDB puede eliminar por ti las filas expiradas. Indicas una columna que
contiene el momento de expiración de cada fila, y un barrido en segundo plano
elimina las filas cuyo momento ya pasó. Nadie tiene que ejecutar un `DELETE`.

Los parámetros siguen una convención común de SQL para el TTL por fila, también
en sus nombres y sus valores por defecto. Algunos parámetros aceptan menos
valores que esa convención, y otros no se admiten. Consulta
[Límites de los parámetros](#limits-of-the-parameters).

## Reemplaza tus tareas de limpieza {#replace-your-cleanup-jobs}

TTL significa *time to live* (tiempo de vida): cuánto tiempo permanece una fila
en la tabla antes de que se elimine. Muchas tablas contienen datos que solo son
útiles durante un tiempo limitado.

- Sesiones de login y tokens de acceso.
- Carritos y reservas temporales.
- Logs de eventos y telemetría que una regla de retención solo te permite
  conservar durante un período fijo.
- Copias en caché de datos de otro sistema.

Si no usas TTL, debes escribir y programar una tarea de limpieza. La tarea debe
eliminar filas en batches pequeños, para evitar una transacción grande que haga
más lenta la aplicación. También debe continuar después de un fallo o de un
reinicio. El TTL por fila hace este trabajo en la base de datos. Indicas la
columna de expiración una vez, y CamusDB elimina las filas expiradas.

No necesitas TTL para los datos que conservas para siempre, ni para las filas
que la aplicación elimina como parte de su trabajo normal.

Las filas expiradas no se eliminan en el momento exacto en que expiran. Una
consulta puede ver una fila expirada hasta que el barrido llega a ella. Lee
[Las filas expiradas siguen visibles](#the-one-thing-to-know-an-expired-row-stays-visible)
antes de depender del TTL para la corrección.

## Actívalo {#turn-it-on}

El interruptor del nodo `ttl_enabled` está activado por defecto. Para usar TTL en
una tabla, indica su columna de expiración.

```camussql
ALTER TABLE sessions SET (ttl_expiration_expression = 'expires_at');
```

La columna puede ser un `DATETIME`, un `DATE` o un `INT64` con milisegundos desde
la época Unix. Una columna de otro tipo devuelve `CADB0400`. Hasta que una tabla
indica una columna de expiración, el barrido la ignora.

Una fila expira cuando el valor de su columna está en el pasado. Un valor `NULL`
no expira. Úsalo para conservar una fila para siempre. No necesitas una columna
de indicador aparte.

`ttl_enabled: false` detiene el barrido en el nodo, y no se elimina ninguna fila
expirada en ese nodo.

### Desactívalo {#turn-it-off}

```camussql
ALTER TABLE sessions SET (ttl_pause = 'true');   -- detiene el barrido y conserva la configuración
ALTER TABLE sessions RESET (ttl);                -- quita todos los parámetros de TTL
```

`RESET` también puede recibir un solo parámetro, como en `RESET (ttl_job_cron)`.
Esto devuelve ese parámetro a su valor por defecto del nodo.

## Parámetros {#parameters}

Define los parámetros con `ALTER TABLE t SET (key = value, ...)`, y quítalos con
`RESET`.

En un clúster, puedes enviar `ALTER TABLE ... SET` y `ALTER TABLE ... RESET` a
cualquier nodo. Consulta
[Cambios de esquema distribuidos](/docs/distributed-schema#how-a-schema-change-flows).

| Parámetro | Tipo | Valor por defecto | Qué hace |
|---|---|---|---|
| `ttl_expiration_expression` | nombre de columna | (ninguno) | La columna que contiene el momento de expiración. Al definirlo, se activa el TTL para la tabla. |
| `ttl_pause` | booleano | `false` | Detiene el barrido. La configuración no cambia. |
| `ttl_job_cron` | macro de cron | `'@daily'` | Cada cuánto hace CamusDB el barrido de la tabla. |
| `ttl_select_batch_size` | entero | `500` | Filas que se leen en cada batch del scan. |
| `ttl_delete_batch_size` | entero | `100` | Filas que se eliminan por transacción. |
| `ttl_select_rate_limit` | entero | `0` | Máximo de filas por segundo que lee el scan. `0` significa sin límite. |
| `ttl_delete_rate_limit` | entero | `100` | Máximo de filas que se eliminan por segundo. `0` significa sin límite. |
| `ttl_grace_ms` | entero | `0` | Retraso adicional después del momento de expiración antes de que se pueda eliminar una fila. |

Los valores de `ttl_job_cron` son `'@hourly'`, `'@daily'`, `'@weekly'` y
`'@monthly'`.
`'@midnight'` es otra forma de escribir `'@daily'`. La macro define con qué
frecuencia empieza el barrido, sin una hora fija del día. Por ejemplo, `@daily`
significa aproximadamente una vez al día.

También puedes definir los parámetros en `CREATE TABLE ... WITH (...)`.
`SHOW CREATE TABLE` imprime esa forma, y puedes ejecutar su salida para volver a
crear la tabla.

```camussql
SHOW CREATE TABLE sessions;
-- CREATE TABLE `sessions` (...) WITH (ttl_expiration_expression = 'expires_at', ttl_grace_ms = 5000);
```

### Valores por defecto del nodo {#node-defaults}

Cada parámetro de optimización de una tabla tiene un valor por defecto en el
nodo. Define una política para el clúster, y sobrescríbela solo en las tablas
que necesitan un valor diferente.

| Clave de configuración | Valor por defecto | Valor por defecto de |
|---|---|---|
| `ttl_enabled` | `true` | El interruptor principal |
| `ttl_default_job_cron` | `'@daily'` | `ttl_job_cron` |
| `ttl_default_select_batch_size` | `500` | `ttl_select_batch_size` |
| `ttl_default_delete_batch_size` | `100` | `ttl_delete_batch_size` |
| `ttl_default_select_rate_limit` | `0` | `ttl_select_rate_limit` |
| `ttl_default_delete_rate_limit` | `100` | `ttl_delete_rate_limit` |
| `ttl_spans_per_table` | `64` | En cuántos [spans](/docs/concepts#ranges-and-spans) (rangos de las claves de la tabla) divide la tabla una ejecución |
| `ttl_max_concurrent_spans_per_node` | `1` | Cuántos spans procesa un nodo a la vez |
| `ttl_load_pause_threshold` | `16` | El barrido se pausa mientras el nodo tiene más transacciones explícitas y solicitudes HTTP o gRPC en curso que este número |
| `ttl_span_lease_ms` | `30000` | El [lease](/docs/concepts#lease) (una reserva que expira si no se renueva) sobre un span |
| `ttl_span_lease_renew_interval_ms` | `10000` | Cada cuánto renueva un worker su reserva |

## Las filas expiradas siguen visibles hasta el barrido {#the-one-thing-to-know-an-expired-row-stays-visible}

Una fila expirada se puede leer hasta que el barrido la elimina. El TTL elimina
las filas en segundo plano. No las filtra de las lecturas. Un `SELECT` devuelve
una fila expirada si el barrido todavía no llegó a ella. Un filtro en el momento
de la lectura agregaría un costo a cada consulta de una tabla con TTL.

Si tu aplicación necesita una expiración exacta, filtra de forma explícita.

```camussql
SELECT * FROM sessions WHERE expires_at > NOW();
```

`ttl_job_cron` define el tiempo máximo durante el que una fila expirada es
visible. Para un máximo más corto, haz el barrido con más frecuencia.

No se puede usar TTL en una tabla a la que hace referencia una clave foránea de
otra tabla. El barrido elimina filas en segundo plano, y no comprueba las claves
foráneas. Los dos órdenes devuelven `CADB0533`: activar el TTL en una tabla
referenciada, y agregar una clave foránea que hace referencia a una tabla con
TTL.

## Optimización {#tuning}

Ajusta primero `ttl_delete_rate_limit`. Controla el efecto del barrido en el
clúster. Los tamaños de batch controlan el tamaño de cada transacción. El valor
por defecto de 100 filas por segundo es bajo a propósito.

Los batches de eliminación son pequeños. Cada fila cuesta una mutación por cada
entrada de índice, más una por la fila. Una tabla con cuatro índices usa cinco
mutaciones por fila. Mantén `ttl_delete_batch_size` muy por debajo del límite de
20,000 mutaciones de una transacción. Las transacciones de eliminación cortas
también evitan que las escrituras en primer plano esperen los locks del barrido.

Las transacciones del barrido tienen la prioridad `Background`. La prioridad se
aplica cuando hay un límite de concurrencia configurado, y decide qué
transacción se admite primero. Después de que se admite, una transacción del
barrido toma locks exclusivos normales, y bloquea a las escrituras en primer
plano como cualquier otra transacción. Mantén los batches pequeños y las
transacciones cortas para proteger tu latencia.

Los spans dividen el trabajo, y `ttl_max_concurrent_spans_per_node` define
cuánto de ese trabajo se procesa a la vez. El límite se aplica a cada nodo. Un
clúster de N nodos puede procesar N veces esa cantidad de spans a la vez. Los
rate limits también se aplican a cada nodo, y los spans concurrentes de una
tabla los comparten. Más concurrencia no multiplica la tasa.

Un worker solo lee su span, y más spans no agregan trabajo de scan.

Actualmente, los spans dividen el espacio de IDs de fila en partes iguales, y la
mayoría de las filas de una tabla activa caen en un solo span. Un ID de fila
contiene un timestamp en segundos, y cada uno de los 64 spans cubre unos dos
años. Esto significa que un `ttl_spans_per_table` más alto no reparte entre los
workers una tabla que sobre todo recibe filas nuevas.

La distribución no afecta la corrección. El barrido no omite filas. Puede leer
una fila más de una vez, por ejemplo cuando un worker continúa un span desde su
último checkpoint, pero elimina cada fila como máximo una vez.

Usa `ttl_grace_ms` para compensar el desfase de reloj (*clock skew*). Retrasa la
eliminación de una fila después de su momento de expiración, y esto cubre a
quienes escriben con relojes atrasados. Para conservar una fila 30 días, define
la columna 30 días en el futuro. No uses un período de gracia de 30 días para
esto.

## Monitoreo {#monitoring}

```camussql
SHOW ENGINE STATS LIKE 'ttl.%';
```

| Métrica | Significado |
|---|---|
| `ttl.rows_expired` | Filas que el barrido eliminó en este nodo |
| `ttl.rows_skipped_recheck` | Filas que estaban expiradas en el momento del scan, pero no en el momento de la eliminación |
| `ttl.rows_failed` | Filas cuya eliminación falló, o cuyo resultado CamusDB no pudo determinar |
| `ttl.spans_completed` | Spans que este nodo terminó |
| `ttl.spans_reclaimed` | Spans que este nodo tomó de un worker cuyo lease expiró |
| `ttl.runs_planned` | Ejecuciones que este nodo creó como planificador |
| `ttl.runs_completed` | Ejecuciones que este nodo cerró como terminadas |
| `ttl.sweep_duration_ms` | Tiempo total que este nodo dedicó a los barridos |

También hay filas por cada tabla, con las etiquetas `db=…` y `table=…`.

| Métrica | Significado |
|---|---|
| `ttl.table.state` | 0 idle, 1 paused, 2 progressing, 3 waiting, 4 failing, 5 stalled |
| `ttl.table.spans_done` y `ttl.table.span_count` | Progreso de la ejecución abierta |
| `ttl.table.rows_deleted` y `ttl.table.rows_failed` | Totales de esta ejecución |
| `ttl.table.horizon_ms` | El momento con el que esta ejecución compara las filas |
| `ttl.table.last_observed_ms` | Cuándo comprobó el barrido esta tabla por última vez |

Lee `ttl.table.state` antes que los totales. Un total del nodo solo muestra si
el TTL funciona. Los números de las tablas sanas pueden ocultar una tabla que se
detuvo.

Cuatro de estos estados se parecen vistos desde afuera.

- `idle`: la tabla no tiene filas expiradas que eliminar.
- `waiting`: otro nodo tiene los spans.
- `stalled`: una ejecución abierta superó su intervalo y no avanzó.
- `failing`: CamusDB intenta eliminar filas, y las eliminaciones fallan.
  Comprueba `ttl.rows_failed`.

Cada contador se aplica a un nodo y empieza en cero cuando se inicia el nodo.
Súmalos entre los nodos de un clúster. Los contadores necesitan la recolección
de métricas.

`ttl.rows_failed` debe ser cero. Un valor más alto significa que una transacción
de eliminación falló, o que CamusDB no pudo determinar su resultado. Estas filas
quedan antes del checkpoint del barrido, y el siguiente intento las reintenta.
No se pierden datos. Sin embargo, un valor que se mantiene por encima de cero
significa que cada ejecución avanza menos de lo que parece.

`ttl.rows_skipped_recheck` cuenta las filas que cambiaron después del scan.
CamusDB vuelve a comprobar cada fila con un lock en el momento de la
eliminación. Una fila no se elimina si su momento de expiración se pospuso
entre el scan y la eliminación. En una tabla de sesiones, un conteo
pequeño y constante es normal: cuenta las sesiones que se renovaron antes de que
el barrido llegara a ellas. Un valor cercano a `ttl.rows_expired` significa que
el barrido compite con el tráfico real. Cambia su intervalo y sus tamaños de
batch.

Si `ttl.rows_expired` no crece en una tabla que esperas que se reduzca, comprueba
cuatro puntos en este orden.

1. `ttl_enabled` en el nodo.
2. `ttl_pause` en la tabla.
3. Si el intervalo de `ttl_job_cron` ya pasó desde la última ejecución.
4. Si la columna de expiración es `NULL` en las filas que esperabas que
   desaparecieran.

## Límites de los parámetros {#limits-of-the-parameters}

CamusDB admite un subconjunto de los parámetros de TTL comunes.

Dos parámetros aceptan menos valores.

- `ttl_expiration_expression` recibe un nombre de columna. Una expresión SQL,
  como `created_at + INTERVAL '1 day'`, devuelve un error que dice que las
  expresiones todavía no se admiten.
- `ttl_job_cron` solo recibe las macros `@`. Las expresiones CRON de cinco
  campos devuelven un error.

Cuatro parámetros no están disponibles, y devuelven "Unknown table setting".

- `ttl_expire_after`. Necesitaría una columna de expiración oculta. Usa
  `ttl_expiration_expression` con tu propia columna.
- `ttl_disable_changefeed_replication`. CamusDB no tiene changefeeds.
- `ttl_row_stats_poll_interval` y `ttl_label_metrics`, que son específicos de
  Prometheus. Usa `SHOW ENGINE STATS`.

Un parámetro es una extensión de CamusDB.

- `ttl_grace_ms` agrega un período de gracia después del momento de expiración.
  Un nombre de columna por sí solo no puede expresar un período de gracia.

## Cómo funciona {#how-it-works}

Un planificador trabaja en un nodo elegido para cada base de datos. Cuando pasó
el intervalo de una tabla, el planificador crea una ejecución. Una ejecución
registra la tabla, un momento de expiración del
[reloj lógico híbrido](/docs/concepts#hlc) y una cantidad de spans. Todos los
workers comparan sus filas con ese único momento, y dos nodos no pueden diferir
sobre una fila en el límite de un span.

Los workers se ejecutan en todos los nodos. Un worker reserva un span con un
lease sobre la clave del span. Si un worker se detiene, solo su span espera.
Otro worker puede reservar el span cuando el lease expira.

Un worker procesa cada span en cuatro pasos.

1. Hace un scan de un batch acotado.
2. Selecciona las filas expiradas.
3. Las elimina en transacciones pequeñas.
4. Escribe un checkpoint después de que las eliminaciones hacen commit.

```mermaid
flowchart TD
    P["Planificador<br/>un nodo elegido por base de datos"] -->|pasó el intervalo| M["Manifiesto de la ejecución<br/>tabla, horizonte del HLC, cantidad de spans"]
    M --> SP[Spans de la tabla]
    W[Worker en cualquier nodo] -->|reserva un span con un lease| SP
    SP --> A[Scan de un batch acotado]
    A --> B[Selecciona las filas expiradas<br/>en el horizonte]
    B --> C["Vuelve a comprobar con un lock y después elimina<br/>la fila y sus entradas de índice en transacciones pequeñas"]
    C --> D[Escribe el checkpoint del span]
    D -->|siguiente batch| A
```

El checkpoint se guarda aparte de la reserva, y no expira. Un worker que se hace
cargo de un span continúa desde el último checkpoint.

Las eliminaciones usan la ruta normal de eliminación, que quita una fila y todas
sus entradas de índice en una transacción.

CamusDB descarta una ejecución cuyo ID de tabla no coincide con el esquema
actual. Una ejecución que quedó de un `DROP` no puede eliminar filas de una
tabla nueva con el mismo nombre.

Un [`TRUNCATE`](/docs/truncate-table) detiene una ejecución de TTL de inmediato.
La ejecución no elimina filas del contenido anterior ni del nuevo. Consulta
[TRUNCATE TABLE](/docs/truncate-table#row-level-ttl).
