---
sidebar_position: 3.6
description: "CamusDB actualiza las estadísticas del optimizador en segundo plano cuando una tabla cambia lo suficiente. Consulta cuándo se analiza una tabla, cuánto cuesta la tarea y cómo ajustarla o desactivarla."
translation_source: 2e9d280cbfb123d0dd327c9f602cb0a84d8b7955
---

# ANALYZE automático

El [planificador de consultas](/docs/query-planning) usa estadísticas de tabla,
como histogramas y conteos de valores distintos, para elegir entre un índice y un
scan completo, y para ordenar los joins. Las escrituras actualizan el número de
filas de inmediato. Sin embargo, los histogramas y los conteos de valores
distintos se reconstruyen con `ANALYZE`. A medida que cambian los datos, se
desactualizan. Entonces, una consulta que era rápida puede recibir un plan lento.

El ANALYZE automático actualiza estas estadísticas por ti. Una tarea en segundo
plano encuentra las tablas que cambiaron lo suficiente desde su último
`ANALYZE`, y las vuelve a analizar. No necesitas programar `ANALYZE` por tu
cuenta. La tarea está activada por defecto.

La tarea está limitada para proteger un nodo ocupado:

- Lee como máximo 50,000 filas por segundo, y analiza una tabla a la vez.
- Se pausa mientras el nodo está ocupado con trabajo en primer plano.
- Sus lecturas no toman locks. No bloquea tus escrituras, y no puede hacer que
  tus transacciones aborten.

## Revisa una tabla {#check-a-table}

[`SHOW STATISTICS`](/docs/show-statistics) muestra cuándo se analizó una tabla
por última vez, y cuántas filas cambiaron desde entonces:

```camussql
SHOW STATISTICS FOR orders;
```

Los siguientes valores son de la fila `table` de una tabla nueva con 650 filas,
antes y después de un análisis en segundo plano:

| Cuándo | `estimated_rows` | `last_analyzed` | `stale_mutations` |
| --- | --- | --- | --- |
| Antes | `650` | `NULL` | `650` |
| Después | `650` | `2026-11-19T17:37:05.092Z` | `0` |

Cada análisis en segundo plano también escribe una línea en el log del servidor:

```text
info: CamusDB.Core.ICamusDB[0] Auto-analyzed table orders in database shop
```

Un análisis que falla escribe en el log una advertencia con el texto
`Auto-analyze of table orders in database shop failed` y la excepción.

## Cuándo se analiza una tabla {#when-a-table-is-analyzed}

Una tabla se vuelve a analizar cuando sus cambios desde el último `ANALYZE`
llegan a este umbral:

```text
stale_mutations >= auto_analyze_fraction_stale_rows * row_count + auto_analyze_min_stale_rows
```

Con los valores por defecto, el umbral es el 20% de las filas más 500. Por
ejemplo, una tabla con 10,000 filas se analiza después de 2,500 cambios.

Cada fila que escribe una sentencia cuenta como un cambio. Por ejemplo, un
`UPDATE` de 1,000 filas suma 1,000, y un `DELETE` suma uno por cada fila
eliminada.

Una tabla con menos de 500 cambios no se analiza. Esto incluye una tabla nueva.
Por ejemplo, una tabla de referencia con 50 filas no tiene histogramas hasta que
ejecutas `ANALYZE` por tu cuenta.

Si necesitas estadísticas nuevas de inmediato, por ejemplo después de una carga
masiva, deberías ejecutar `ANALYZE` por tu cuenta.

```mermaid
flowchart TD
    T["Espera auto_analyze_check_interval_ms"] --> L{"¿Es el líder del registro<br/>de bases de datos?"}
    L -->|no| T
    L -->|sí| B{"¿El trabajo en primer plano<br/>supera el umbral?"}
    B -->|sí| T
    B -->|no| S{"¿Alguna tabla supera<br/>el umbral?"}
    S -->|no| T
    S -->|sí| R["Hace un scan de una tabla a la vez,<br/>a ritmo limitado, sin locks"]
    R -->|completo| P["Publica las estadísticas,<br/>reinicia stale_mutations"]
    R -->|se detuvo antes| A["No publica nada,<br/>reintenta en un barrido posterior"]
```

## Cuánto cuesta la tarea {#what-the-job-costs}

Los siguientes ajustes limitan el scan en segundo plano:

| Límite | Valor por defecto | Ajuste |
| --- | --- | --- |
| Filas leídas por segundo | `50000` | `auto_analyze_max_rows_per_second` |
| Tablas que se analizan a la vez | `1` | `auto_analyze_max_concurrent` |
| Valores de la muestra para el histograma de cada columna | `10000` | `auto_analyze_histogram_sample_rows` |
| Trabajo en primer plano por encima del cual se pausa la tarea | `16` | `auto_analyze_load_pause_threshold` |

El scan lee todas las filas de la tabla. Con el ritmo por defecto, una tabla con
10 millones de filas tarda al menos 200 segundos. El uso de memoria depende del
tamaño de la muestra y del número de columnas. No crece con la tabla.

El trabajo en primer plano es el número de transacciones explícitas y de
solicitudes HTTP o gRPC en curso en el nodo. Por encima del umbral, no empieza un
barrido. Un scan en curso se detiene en su siguiente batch de 1,000 filas.

El scan lee un snapshot y no toma locks. Si se detiene antes de terminar, por
ejemplo en un apagado o cuando sube la carga, no se escribe ninguna estadística.
La tabla se vuelve a analizar en un barrido posterior.

Las estadísticas nuevas se publican en una sola transacción. Las escrituras que
hacen commit durante el scan no se pierden del número de filas ni del número de
entradas de los índices.

## Resultados en segundo plano y manuales {#background-and-manual-results}

Las dos formas reinician `stale_mutations`. Leen la tabla de maneras diferentes:

| | `ANALYZE` manual | Tarea en segundo plano |
| --- | --- | --- |
| Filas leídas | Las primeras 100,000 filas en el orden de almacenamiento (`stats_analyze_sample_rows`). `0` lee todas las filas. | Todas las filas, a ritmo limitado. |
| Histogramas | Se construyen con las filas leídas. | Se construyen con una muestra aleatoria de hasta 10,000 valores por cada columna. |
| Valores distintos | Se cuentan de forma exacta en las filas leídas. | Se estiman, con un error de alrededor del 2.3% con la precisión por defecto. |

Por ejemplo, después de un análisis en segundo plano de una tabla con 650 IDs
únicos, `distinct_count` mostró `660` para `id`.

Las dos formas recopilan estadísticas de las mismas columnas. La primera columna
de cada índice va primero. Las demás columnas siguen en el orden de declaración,
hasta 32 columnas en total (`stats_analyze_max_columns`). Las columnas de tipo
`BOOL`, `BYTES`, `JSONB` y `ARRAY` no reciben estadísticas de columna.
`SHOW STATISTICS` no muestra ninguna fila para ellas.

### Ejecuta ANALYZE en una transacción {#run-analyze-in-a-transaction}

Puedes ejecutar `ANALYZE` en una transacción explícita que no ha escrito nada.
El scan lee un snapshot aparte, y no puede hacer que tu transacción aborte.

En una transacción con escrituras sin commit, `ANALYZE` devuelve `CADB0522`.
También se hace rollback de la transacción. De lo contrario, en las estadísticas
faltarían las filas que escribiste. Haz commit de las escrituras antes de
ejecutar `ANALYZE`.

## Desactiva la tarea para una tabla {#turn-the-job-off-for-one-table}

Puedes desactivar la tarea para una tabla, por ejemplo una tabla de log grande
que solo recibe inserciones, donde repetir el análisis no es útil:

```camussql
ALTER TABLE application_logs SET (sql_stats_automatic_collection_enabled = false);
```

Para volver a activarla, define el valor como `true`, o quita el ajuste:

```camussql
ALTER TABLE application_logs RESET (sql_stats_automatic_collection_enabled);
```

También puedes definirlo cuando creas la tabla:

```camussql
CREATE TABLE application_logs (
  id INT64 PRIMARY KEY,
  message STRING
) WITH (sql_stats_automatic_collection_enabled = false);
```

El ajuste se guarda con el esquema de la tabla, y se conserva después de un
reinicio. `SHOW CREATE TABLE` lo muestra en una cláusula `WITH`. El valor debe
ser `true` o `false`. Otros valores devuelven `CADB0400`. Un `ANALYZE` manual
funciona sobre la tabla con cualquiera de los dos valores.

En un clúster, puedes enviar `ALTER TABLE ... SET` y `ALTER TABLE ... RESET` a
cualquier nodo. Consulta
[Cambios de esquema distribuidos](/docs/distributed-schema#how-a-schema-change-flows).

## Desactiva la tarea para todas las tablas {#turn-the-job-off-for-all-tables}

Todos los ajustes de esta página pueden cambiar en tiempo de ejecución:

```camussql
SET CLUSTER SETTING auto_analyze_enabled = false;
RESET CLUSTER SETTING auto_analyze_enabled;
```

Para cambiar el valor por defecto al inicio, define la clave en `config.yml`.
Para más información, consulta
[Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings).

Un cambio surte efecto en el siguiente barrido. Ten en cuenta que un
`auto_analyze_check_interval_ms` más corto se aplica cuando termina la espera
actual. Con el valor por defecto, esto puede tardar hasta 60 segundos.

## Ajustes {#settings}

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `auto_analyze_enabled` | `true` | Activa o desactiva la tarea. Cuando está desactivada, las estadísticas cambian después de un `ANALYZE` manual. |
| `auto_analyze_check_interval_ms` | `60000` | El tiempo entre barridos. `0` o menos desactiva la tarea. |
| `auto_analyze_fraction_stale_rows` | `0.20` | La parte del número de filas que cuenta para el umbral. |
| `auto_analyze_min_stale_rows` | `500` | El número mínimo de cambios antes de que se analice una tabla. |
| `auto_analyze_max_concurrent` | `1` | El número de tablas que el nodo analiza al mismo tiempo. |
| `auto_analyze_max_rows_per_second` | `50000` | El rate limit del scan. `0` o menos quita el límite. |
| `auto_analyze_histogram_sample_rows` | `10000` | El tamaño de la muestra para el histograma de cada columna. |
| `auto_analyze_hll_precision` | `11` | La precisión de la estimación de valores distintos, de `4` a `16`. Cada paso hacia arriba duplica la memoria por columna y reduce el error. El valor por defecto usa unos 2 KB por columna. |
| `auto_analyze_load_pause_threshold` | `16` | El trabajo en primer plano por encima del cual se pausa la tarea. `0` o menos desactiva la pausa. |
| `auto_analyze_ownership_check_rows` | `1000` | Las filas entre las comprobaciones de carga y de liderazgo durante un scan. |
| `stats_top_values` | `100` | Los valores más comunes que se guardan por columna, para las dos formas de `ANALYZE`. `0` no guarda ninguno. |
| `stats_analyze_max_columns` | `32` | El número máximo de columnas por tabla, para las dos formas. `0` solo recopila las primeras columnas de los índices. |

`auto_analyze_max_concurrent` y `auto_analyze_load_pause_threshold` se aplican a
un nodo. Los demás ajustes se aplican al clúster. Para todos los ajustes de
estadísticas, consulta la [Referencia de ajustes](/docs/settings-reference).

## En un clúster {#in-a-cluster}

Un nodo analiza las tablas de todas las bases de datos: el líder de la
[partición](/docs/concepts#partition) del registro de bases de datos. Encuentra
las tablas que cambiaron en cualquier nodo. Después de un failover, el nuevo
líder continúa el trabajo. Si el liderazgo se mueve durante un scan, el líder
anterior no publica su resultado.

Ten en cuenta los siguientes límites:

- Al conteo de cambios que lee la tarea le pueden faltar escrituras recientes de
  otros nodos. Esto puede retrasar un análisis. No afecta tus datos.
- Después de una publicación, el nodo que publicó vuelve a planificar las
  consultas en caché sobre esa tabla. Una consulta en curso continúa con su plan.
- Los demás nodos usan las estadísticas que cargaron hasta que vuelven a cargar
  las estadísticas de la tabla, por ejemplo después de un reinicio. Hasta
  entonces, sus planes usan las estadísticas anteriores.

## Páginas relacionadas {#related-pages}

- [SHOW STATISTICS](/docs/show-statistics)
- [Planificación de consultas](/docs/query-planning)
- [EXPLAIN](/docs/explain)
- [Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings)
- [Referencia de ajustes](/docs/settings-reference)
