---
sidebar_position: 3.22
description: "Revisa las estadísticas de tabla que usa el planificador de consultas de CamusDB: número de filas, límites de las columnas, histogramas, conteos de valores distintos, número de entradas de los índices y qué tan desactualizadas están."
translation_source: 7b65a41a40f87f6bf2e6641f373512748c40d3ac
---

# SHOW STATISTICS

`SHOW STATISTICS` muestra las estadísticas de tabla que usa el planificador de
consultas para elegir un plan: el número de filas y cómo se distribuyen los
valores de cada columna. Si estas estadísticas faltan o son antiguas, el
planificador puede elegir un plan lento, por ejemplo un scan completo en lugar
de un índice.

Usa `SHOW STATISTICS` en los siguientes casos:

- [`EXPLAIN`](/docs/explain) muestra una estimación de filas que está lejos del
  número real.
- Una consulta se volvió lenta después de una carga grande o de una eliminación
  grande.
- Quieres comprobar que el [ANALYZE automático](/docs/automatic-analyze)
  actualizó una tabla.

```camussql
SHOW STATISTICS FOR robots;
SHOW STATISTICS FOR TABLE robots;
```

La palabra clave `TABLE` es opcional. La sentencia necesita una base de datos
seleccionada, y funciona en `camus-cli`, a través de las API HTTP y gRPC, y como
sentencia preparada.

`EXPLAIN` muestra una estimación. Esta sentencia muestra las entradas de esa
estimación. También muestra cuándo se ejecutó `ANALYZE` por última vez sobre la
tabla, y cuánto cambiaron los datos desde entonces.

Las estadísticas de tabla no son lo mismo que las
[estadísticas del motor](/docs/engine-stats). `SHOW ENGINE STATS` muestra las
métricas en tiempo de ejecución de las capas de almacenamiento y de replicación.

## Columnas del resultado {#result-columns}

El resultado tiene una fila para cada objetivo de las estadísticas. La columna
`kind` indica qué describe una fila.

| Columna | Tipo | Significado |
| --- | --- | --- |
| `table` | `STRING` | La tabla a la que pertenecen las estadísticas. |
| `kind` | `STRING` | `table`, `column`, `key` o `index`. |
| `target` | `STRING` | `NULL` en la fila `table`. En las demás filas, el nombre de la columna, las columnas de la clave o el nombre del índice. |
| `estimated_rows` | `INT64` o `NULL` | El número estimado de filas de la tabla. En una fila `index`, el número de entradas del índice. |
| `distinct_count` | `INT64` o `NULL` | El número estimado de valores distintos, en una fila `column` o `key`. |
| `min_value` | `STRING` o `NULL` | El valor más pequeño que se vio en la columna. |
| `max_value` | `STRING` o `NULL` | El valor más grande que se vio en la columna. |
| `histogram_buckets` | `INT64` o `NULL` | El número de buckets de igual profundidad (*equi-depth*) del histograma de la columna. |
| `last_analyzed` | `STRING` o `NULL` | Cuándo se analizó la tabla por última vez. `NULL` si `ANALYZE` no se ha ejecutado. |
| `stale_mutations` | `INT64` o `NULL` | Las filas que cambiaron desde ese `ANALYZE`. |

`last_analyzed` y `stale_mutations` describen la tabla, y se repiten en cada
fila. Cualquier fila te dice cuánto puedes confiar en las demás.

Un `NULL` tiene uno de dos significados. O el valor no se aplica a la fila, como
`distinct_count` en una fila `index`, o todavía no se recopiló, como
`histogram_buckets` antes del primer `ANALYZE`.

### Tipos de fila {#row-kinds}

| `kind` | Una fila para | Valores |
| --- | --- | --- |
| `table` | La tabla. Esta fila siempre está presente. | `estimated_rows`, `last_analyzed`, `stale_mutations` |
| `column` | Cada columna con una estimación. | `distinct_count`, `min_value`, `max_value`, `histogram_buckets` |
| `key` | Cada prefijo de la clave de un índice compuesto, como `kind,year`. | `distinct_count` |
| `index` | Cada índice de la tabla. | `estimated_rows`, el número de entradas del índice |

Una tabla que todavía no se midió devuelve la fila `table`, con valores `NULL`.
Una columna aparece cuando tiene una estimación.

Una fila `key` mide cuántas combinaciones distintas de valores tiene un prefijo
de un índice compuesto. Dos columnas pueden estar relacionadas, como una ciudad
y su código postal. Si el planificador multiplicara la selectividad de cada
columna, su estimación para `city = ? AND zip = ?` quedaría muy por debajo del
valor real. La fila `key` da el valor medido.

Las filas vienen en grupos, en este orden: la fila de la tabla, las columnas en
el orden del esquema, y después las claves y los índices en orden por nombre.
Esto facilita comparar dos resultados.

Las columnas y los índices que se están construyendo no se muestran, igual que
en [`SHOW COLUMNS` y `SHOW INDEXES`](/docs/sql-inspection).

## Estadísticas antes y después de ANALYZE {#statistics-before-and-after-analyze}

Crea la tabla `robots` del tutorial con un índice sobre `year`:

```camussql
CREATE TABLE robots (
  id OID PRIMARY KEY NOT NULL,
  name STRING NOT NULL,
  kind STRING NOT NULL,
  year INT64 DEFAULT (2024)
);
CREATE INDEX robots_year_idx ON robots (year);
```

Una tabla nueva solo devuelve la fila `table`:

```camussql
SHOW STATISTICS FOR robots;
```

```text
┌────────┬───────┬────────┬────────────────┬────────────────┬───────────┬───────────┬───────────────────┬───────────────┬─────────────────┐
│ table  │ kind  │ target │ estimated_rows │ distinct_count │ min_value │ max_value │ histogram_buckets │ last_analyzed │ stale_mutations │
├────────┼───────┼────────┼────────────────┼────────────────┼───────────┼───────────┼───────────────────┼───────────────┼─────────────────┤
│ robots │ table │ null   │ null           │ null           │ null      │ null      │ null              │ null          │ null            │
└────────┴───────┴────────┴────────────────┴────────────────┴───────────┴───────────┴───────────────────┴───────────────┴─────────────────┘
1 rows in set (00:00:00.0222006)
```

Inserta las cuatro filas del tutorial. Las estadísticas que actualizan las
escrituras aparecen de inmediato, antes de `ANALYZE`:

```camussql
INSERT INTO robots (id, name, kind, year) VALUES
  (GEN_ID(), 'R2-D2', 'utility', 1977),
  (GEN_ID(), 'C-3PO', 'protocol', 1977),
  (GEN_ID(), 'T-800', 'android', 1984),
  (GEN_ID(), 'K-2SO', 'security', 2024);
```

```camussql
SHOW STATISTICS FOR robots;
```

```text
┌────────┬────────┬─────────────────┬────────────────┬────────────────┬──────────────────────────┬──────────────────────────┬───────────────────┬───────────────┬─────────────────┐
│ table  │ kind   │ target          │ estimated_rows │ distinct_count │ min_value                │ max_value                │ histogram_buckets │ last_analyzed │ stale_mutations │
├────────┼────────┼─────────────────┼────────────────┼────────────────┼──────────────────────────┼──────────────────────────┼───────────────────┼───────────────┼─────────────────┤
│ robots │ table  │ null            │ 4              │ null           │ null                     │ null                     │ null              │ null          │ 4               │
│ robots │ column │ id              │ null           │ null           │ 6afe1cc33bd8878b74cf9b41 │ 6afe1cc33bd8878b74cf9b44 │ null              │ null          │ 4               │
│ robots │ column │ year            │ null           │ null           │ 1977                     │ 2024                     │ null              │ null          │ 4               │
│ robots │ index  │ robots_year_idx │ 4              │ null           │ null                     │ null                     │ null              │ null          │ 4               │
│ robots │ index  │ ~pk             │ 4              │ null           │ null                     │ null                     │ null              │ null          │ 4               │
└────────┴────────┴─────────────────┴────────────────┴────────────────┴──────────────────────────┴──────────────────────────┴───────────────────┴───────────────┴─────────────────┘
5 rows in set (00:00:00.0042444)
```

Todavía no hay `distinct_count` ni histograma. Las columnas `name` y `kind` no
están indexadas, y no aparecen. El planificador estima esta tabla con valores de
selectividad por defecto.

`ANALYZE` agrega los valores que faltan y reinicia `stale_mutations`:

```camussql
ANALYZE robots;
```

```text
┌────────┬─────────────────┬──────┬─────────┐
│ table  │ status          │ rows │ columns │
├────────┼─────────────────┼──────┼─────────┤
│ robots │ analyzed 4 rows │ 4    │ 4       │
└────────┴─────────────────┴──────┴─────────┘
1 rows in set (00:00:00.0401582)
```

```camussql
SHOW STATISTICS FOR robots;
```

```text
┌────────┬────────┬─────────────────┬────────────────┬────────────────┬──────────────────────────┬──────────────────────────┬───────────────────┬──────────────────────────┬─────────────────┐
│ table  │ kind   │ target          │ estimated_rows │ distinct_count │ min_value                │ max_value                │ histogram_buckets │ last_analyzed            │ stale_mutations │
├────────┼────────┼─────────────────┼────────────────┼────────────────┼──────────────────────────┼──────────────────────────┼───────────────────┼──────────────────────────┼─────────────────┤
│ robots │ table  │ null            │ 4              │ null           │ null                     │ null                     │ null              │ 2026-11-18T21:46:48.850Z │ 0               │
│ robots │ column │ id              │ null           │ 4              │ 6afe1cc33bd8878b74cf9b41 │ 6afe1cc33bd8878b74cf9b44 │ 4                 │ 2026-11-18T21:46:48.850Z │ 0               │
│ robots │ column │ name            │ null           │ 4              │ C-3PO                    │ T-800                    │ 4                 │ 2026-11-18T21:46:48.850Z │ 0               │
│ robots │ column │ kind            │ null           │ 4              │ android                  │ utility                  │ 4                 │ 2026-11-18T21:46:48.850Z │ 0               │
│ robots │ column │ year            │ null           │ 3              │ 1977                     │ 2024                     │ 4                 │ 2026-11-18T21:46:48.850Z │ 0               │
│ robots │ index  │ robots_year_idx │ 4              │ null           │ null                     │ null                     │ null              │ 2026-11-18T21:46:48.850Z │ 0               │
│ robots │ index  │ ~pk             │ 4              │ null           │ null                     │ null                     │ null              │ 2026-11-18T21:46:48.850Z │ 0               │
└────────┴────────┴─────────────────┴────────────────┴────────────────┴──────────────────────────┴──────────────────────────┴───────────────────┴──────────────────────────┴─────────────────┘
7 rows in set (00:00:00.0025324)
```

## Estadísticas de las escrituras y de ANALYZE {#statistics-from-writes-and-from-analyze}

El ejemplo muestra dos grupos de valores.

Las escrituras actualizan el primer grupo: el número de filas, el número de
entradas de cada índice y los límites de cada columna indexada. Estos valores
están aproximadamente al día en todo momento, y no necesitan mantenimiento.

`ANALYZE`, manual o [automático](/docs/automatic-analyze), construye el segundo
grupo:

- Los histogramas y los conteos de valores distintos de las columnas.
- Los conteos de valores distintos de los prefijos de las claves compuestas.
- Los límites de las columnas que no están indexadas, hasta
  `stats_analyze_max_columns` columnas. Estos límites no cambian hasta el
  siguiente `ANALYZE`.

`ANALYZE` también guarda hasta `stats_top_values` valores comunes por cada
columna, y la fracción de valores `NULL`. El planificador los usa para las
igualdades sesgadas y las estimaciones de joins. `SHOW STATISTICS` no los
muestra. Solo muestra que existe un histograma, y su número de buckets.

El segundo grupo hace que las estimaciones de rango y de igualdad sean precisas.
Un `NULL` en `histogram_buckets` o en `distinct_count` significa que el valor
falta.

## Léelo con EXPLAIN {#read-it-with-explain}

Usa `SHOW STATISTICS` para revisar las estimaciones que
[`EXPLAIN`](/docs/explain) muestra en `estimated_rows`.

- Una igualdad, `col = v`, usa la frecuencia guardada cuando `v` es un valor
  común. Los demás valores se reparten las filas restantes. La misma regla
  se aplica a los filtros y a los scans de índices. Esto significa que
  `ANALYZE` puede dar estimaciones distintas a un valor común y a uno poco
  frecuente en el mismo índice. Si `distinct_count` es `NULL`, el
  planificador usa una estimación fija.
- Un predicado de rango usa el histograma. Si `histogram_buckets` es `NULL`, se
  usa un valor fijo por defecto.
- `WHERE a = ? AND b = ?` sobre un índice compuesto usa la fila `key` de `a,b`,
  si existe.

Si las estimaciones son incorrectas y las estadísticas faltan o son antiguas,
ejecuta `ANALYZE`. Si las estimaciones son incorrectas, pero `last_analyzed` es
reciente y `stale_mutations` es bajo, la causa probablemente está en el modelo
de costos. Para más información, consulta
[Planificación de consultas](/docs/query-planning).

## Desactualización {#staleness}

`stale_mutations` cuenta las filas que cambiaron las escrituras desde el último
`ANALYZE`.

Compáralo con el umbral del [ANALYZE automático](/docs/automatic-analyze). Con
los valores por defecto, una tabla se vuelve a analizar cuando
`stale_mutations` llega al 20% de `estimated_rows` más 500. Esto te indica qué
tan pronto se volverá a analizar una tabla. También explica por qué una tabla
pequeña no se analiza automáticamente.

## Estadísticas después de TRUNCATE {#statistics-after-truncate}

Después de un [`TRUNCATE`](/docs/truncate-table), las estadísticas anteriores no
se usan. El resultado muestra la fila `table` con valores `NULL`, y el
planificador trata la tabla como una tabla sin mediciones. Ejecuta `ANALYZE`
después de volver a cargar la tabla.

## Formatos de los valores {#value-formats}

Un límite se muestra en forma literal:

- Las fechas y los timestamps usan ISO-8601.
- Los UUID usan la forma canónica.
- Los números no usan separadores de dígitos.

`last_analyzed` es un timestamp UTC en formato ISO-8601, con milisegundos, por
ejemplo `2026-08-15T09:33:13.289Z`.

Los límites de texto usan el orden ordinal, que es el orden de bytes de los
índices. Por ejemplo, `'árbol'` va después de `'zebra'`, como en un scan de un
índice.

Los siguientes tipos de columna tienen estadísticas limitadas:

| Tipo | Estadísticas |
| --- | --- |
| `BOOL` | Una fila si la columna está indexada. Su `distinct_count` es `0`, y los límites y `histogram_buckets` son `NULL`. |
| `UUID` | Límites y un conteo de valores distintos. `histogram_buckets` es `NULL`. |
| `BYTES`, `JSONB`, `ARRAY` | La columna no aparece. |

## Alcance y actualidad {#scope-and-freshness}

Los valores son los del nodo que responde. Un nodo que hace seguimiento de la
tabla incluye sus escrituras que todavía no guardó en el almacenamiento.

`ANALYZE` en un nodo no actualiza las estadísticas que cargó otro nodo. Esto
significa que dos nodos pueden mostrar valores diferentes para la misma tabla
durante un tiempo. Para comprobar el resultado de un `ANALYZE`, ejecuta
`SHOW STATISTICS` en el nodo que lo ejecutó.

Las estadísticas que faltan o que no se pueden leer se muestran como `NULL`. No
hacen que la sentencia falle.

## Vistas materializadas {#materialized-views}

Una [vista materializada](/docs/materialized-views) guarda filas. Esto significa
que tiene estadísticas, y puedes usarla con esta sentencia.

Un refresh cuenta las filas y las entradas de índice a medida que las escribe.
Justo después de un refresh, la vista tiene conteos exactos, y ninguna
distribución. `last_analyzed` es `NULL`, y `stale_mutations` muestra las filas
que escribió el refresh. Con los ajustes por defecto, el ANALYZE automático
completa el resto para una vista con al menos 624 filas. Para una vista más
pequeña, ejecuta `ANALYZE`.

Una [vista](/docs/views) no guarda filas, y no tiene estadísticas. La sentencia
devuelve `CADB0523`, con un mensaje que te indica que revises las tablas de la
vista.

## Permisos {#permissions}

`SHOW STATISTICS` necesita el privilegio `SELECT` sobre la tabla. Los límites
son valores reales de las columnas, así que la regla es la misma que para un
`SELECT` sobre la tabla.

Ten en cuenta que la sentencia no necesita un superusuario. Las sentencias que
describen el nodo, como `SHOW VARIABLES`, sí lo necesitan.

`STATISTICS` no es una palabra reservada. Puedes usarla como nombre de tabla o
de columna.

## Páginas relacionadas {#related-pages}

- [ANALYZE automático](/docs/automatic-analyze), que actualiza estas
  estadísticas en segundo plano.
- [Planificación de consultas](/docs/query-planning), que describe cómo las usa
  el planificador.
- [EXPLAIN](/docs/explain), que muestra las estimaciones.
- [Estadísticas del motor](/docs/engine-stats), para las métricas en tiempo de
  ejecución de un nodo.
