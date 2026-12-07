---
sidebar_position: 3.73
translation_source: 1287c8cda72b717db263cc0f5001f62c5b5d3a56
---

# Estadísticas de sentencias

Las estadísticas de sentencias muestran las consultas que usan más tiempo en
total. Una consulta que tarda 2 ms puede costar más que un reporte lento si la
ejecutas un millón de veces al día. El
[log de consultas lentas](/docs/slow-query-log) no muestra una consulta así. Cada
ejecución es rápida. Las sentencias similares se agrupan, y los totales se
guardan por cada grupo. La funcionalidad se parece a `pg_stat_statements` en
PostgreSQL.

Los ejemplos de esta página usan los siguientes datos. Cárgalos antes de activar
la recopilación:

<details>
<summary>Datos de ejemplo para los ejemplos de esta página</summary>

```camussql
CREATE TABLE orders (
  id INT64 PRIMARY KEY NOT NULL,
  customer_id INT64 NOT NULL,
  status STRING NOT NULL,
  total FLOAT64 NOT NULL
);
CREATE INDEX orders_customer_idx ON orders (customer_id);
INSERT INTO orders (id, customer_id, status, total) VALUES
  (1, 7, 'shipped', 42.50),
  (2, 7, 'pending', 18.00),
  (3, 9, 'shipped', 99.90),
  (4, 12, 'pending', 7.25),
  (5, 9, 'cancelled', 15.00),
  (6, 14, 'shipped', 64.10);
```

</details>

## Activa la recopilación {#turn-on-collection}

La recopilación está desactivada por defecto. Para activarla en un nodo,
defínela en `config.yml`:

```yaml
statement_stats_enabled: true
statement_stats_max_shapes: 2000
```

Para activarla en todos los nodos de un clúster en ejecución, usa un
[ajuste del clúster](/docs/runtime-cluster-settings). El cambio se aplica a la
siguiente sentencia:

```camussql
SET CLUSTER SETTING statement_stats_enabled = true;
```

Después lee los totales:

```camussql
SHOW STATEMENT STATS;
SHOW STATEMENT STATS LIKE '%orders%';
```

`SHOW STATEMENT STATS` necesita un superusuario. Cuando desactivas la
recopilación, los totales existentes se conservan. Un cambio de
`statement_stats_max_shapes` necesita un reinicio.

## Cómo se agrupan las sentencias {#how-statements-are-grouped}

Una **forma** es una sentencia sin sus valores literales ni sus parámetros. Por
ejemplo, `WHERE id = 1` y `WHERE id = @id` tienen la misma forma. Una lista `IN`
de constantes y una lista `VALUES` con varias filas tienen una sola forma para
todas las longitudes. Los identificadores no distinguen entre mayúsculas y
minúsculas en una forma.

Por ejemplo, estas dos consultas solo se diferencian en un literal:

```camussql
SELECT id, total FROM orders WHERE customer_id = 7;
SELECT id, total FROM orders WHERE customer_id = 9;
```

El resultado es ancho. En camus-cli, termina la sentencia con
[`\G`](/docs/camus-cli#vertical-output) para imprimir una columna en cada línea:

```camussql
SHOW STATEMENT STATS LIKE '%orders%'\G
```

```text
*************************** 1. row ***************************
         node: localhost:0
     database: docs_inspect
     shape_id: cfb51db7d2b1b0af
         kind: select
   sample_sql: SELECT id, total FROM orders WHERE customer_id = 7
        calls: 2
       errors: 0
     total_ms: 5.248
    sum_sq_ms: 23.293000000000003
       min_ms: 0.442
       max_ms: 4.806
      mean_ms: 2.624
    stddev_ms: 2.182
           cv: 0.8315548780487805
    rows_read: 4
rows_returned: 4
   full_scans: 0
       spills: 0
      retries: 0
 plan_changes: 0
    last_plan: 7cd3803e726712ab
first_seen_at: 2026-11-18T21:52:07.715Z
 last_seen_at: 2026-11-18T21:52:07.728Z
1 rows in set (00:00:00.0247123)
```

Las dos consultas tienen una sola forma. Esto significa que `calls` es 2, y
`sample_sql` muestra el primer texto.

Cada fila se identifica por la base de datos y un `shape_id` de 16 caracteres.
Con el mismo build, el `shape_id` de una sentencia es el mismo en todos los nodos
y después de un reinicio.

Los totales se registran para las consultas y el DML, incluidos `RETURNING` e
`INSERT ... SELECT`. Otras sentencias, como el DDL y `SHOW`, no se registran.

Una ejecución se registra cuando termina, también si falla. Un cursor que está
abierto todavía no se cuenta.

## Lee el resultado {#read-the-result}

| Columnas | Significado |
| --- | --- |
| `node`, `database`, `shape_id`, `kind` | El nodo, la base de datos, la forma y el tipo de sentencia (`select`, `insert`, `update` o `delete`). |
| `sample_sql` | El primer texto de una sentencia de la forma. Los literales de contraseña se enmascaran, y el texto se corta a `slow_query_log_max_sql_length` caracteres. Otros literales pueden quedar en el texto. |
| `calls`, `errors` | Las ejecuciones que terminaron, y las ejecuciones que fallaron. |
| `total_ms`, `sum_sq_ms` | La suma de las duraciones, y la suma de las duraciones al cuadrado. |
| `min_ms`, `max_ms` | La ejecución más corta y la más larga desde que la forma apareció por primera vez. |
| `mean_ms`, `stddev_ms`, `cv` | La media, la desviación estándar y el coeficiente de variación (la desviación estándar dividida entre la media). |
| `rows_read`, `rows_returned` | Las filas leídas del almacenamiento, y las filas devueltas. En una escritura, `rows_returned` es el número de filas cambiadas. Las reglas son las mismas que en el [log de consultas lentas](/docs/slow-query-log). |
| `full_scans`, `spills` | Las ejecuciones con un scan completo de una tabla, y las ejecuciones que [hicieron spill a disco](/docs/spill-to-disk). |
| `retries` | Las ejecuciones que fallaron con un error reintentable (`CADB0502`, `CADB0504` o `CADB0505`). Un reintento exitoso del cliente no se cuenta. |
| `plan_changes`, `last_plan` | El número de veces que el plan fue diferente del plan de la ejecución anterior, y el hash del último plan. `last_plan` es `NULL` si no se construyó ningún plan. |
| `first_seen_at`, `last_seen_at` | Las horas UTC de la primera ejecución y de la última. |

Las filas se ordenan por `cv`, del más alto al más bajo. Una variación alta puede
venir de cambios de plan o de estados diferentes de la caché. Para encontrar la
causa, revisa el plan y el workload. El hash del plan cubre la estructura del
plan, como las tablas y los índices. Los valores literales y las estimaciones no
lo cambian.

Para empezar una investigación, revisa las siguientes columnas:

- Un `total_ms` alto muestra las formas que cuestan más tiempo en total.
- Un `rows_read` alto en comparación con `rows_returned` puede significar que
  falta un filtro o un índice.
- `full_scans` y `spills` muestran las formas cuyos planes hacen un scan o un
  spill.
- `plan_changes` muestra las formas cuyo plan cambió.

Para el plan de una ejecución, usa [EXPLAIN](/docs/explain). Para ver qué índices
usa el workload, consulta [Uso de índices](/docs/index-usage).

## Mide una ventana de tiempo {#measure-a-time-window}

Los totales crecen desde el inicio de la recopilación. Para medir una ventana de
tiempo, toma dos lecturas y resta las columnas que se acumulan. Por ejemplo:

- La duración media en la ventana es `Δtotal_ms / Δcalls`.
- La varianza en la ventana es `Δsum_sq_ms / Δcalls − (Δtotal_ms / Δcalls)²`.

Las demás columnas, como `min_ms` y `cv`, describen la vida completa de la forma.
No puedes restarlas.

## Capacidad {#capacity}

Las formas existentes no se eliminan para hacer espacio. Cuando la tabla está
llena, las formas nuevas no se registran. Para comprobarlo, lee las métricas:

```camussql
SHOW ENGINE STATS LIKE 'statement_stats.%';
```

```text
┌─────────────┬─────────┬─────────────────────────┬──────┬─────────┬───────┬───────┬──────┬──────┬──────┐
│ node        │ source  │ metric                  │ tags │ kind    │ count │ total │ min  │ max  │ last │
├─────────────┼─────────┼─────────────────────────┼──────┼─────────┼───────┼───────┼──────┼──────┼──────┤
│ localhost:0 │ camusdb │ statement_stats.dropped │      │ counter │ 0     │ 0     │ null │ null │ null │
│ localhost:0 │ camusdb │ statement_stats.shapes  │      │ gauge   │ 1     │ null  │ null │ null │ 1    │
└─────────────┴─────────┴─────────────────────────┴──────┴─────────┴───────┴───────┴──────┴──────┴──────┘
2 rows in set (00:00:00.0021135)
```

`statement_stats.shapes` es el número de formas. `statement_stats.dropped`
cuenta las formas que no se registraron. Si `dropped` sube, el resultado está
incompleto. Aumenta `statement_stats_max_shapes` y reinicia el nodo.

## Límites {#limits}

- Los totales se guardan en memoria, y un reinicio los pone en cero.
- Los totales describen un nodo. En un clúster, léelos en cada nodo.
- Para conservar un historial, guarda las lecturas fuera de la base de datos.

Para las ejecuciones individuales que superan un umbral de tiempo, usa el
[log de consultas lentas](/docs/slow-query-log).
