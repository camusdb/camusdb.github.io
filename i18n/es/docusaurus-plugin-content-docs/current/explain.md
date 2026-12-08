---
sidebar_position: 3.2
translation_source: b2077685a079e85f1ff9dcc7e9abed94f3ae2a91
---

# EXPLAIN

`EXPLAIN` muestra cómo CamusDB planea ejecutar una consulta. Ponlo delante de un
`SELECT`, y CamusDB devuelve el plan en lugar de las filas. El plan muestra las
tablas y los índices que lee la consulta, y las filas estimadas en cada paso.

```camussql
EXPLAIN SELECT * FROM robots WHERE year = 2023;
```

```text
stage     node               detail
physical  index-range-scan   index=year_idx, from>=2023, to<2024
```

El ejemplo supone un índice `year_idx` sobre la columna `year`. El plan lee ese
índice, y no hace un scan de la tabla completa.

## Cuándo usar EXPLAIN {#when-to-use-explain}

El [planificador de consultas](/docs/query-planning) decide cómo ejecuta CamusDB
cada consulta. Dos consultas que se parecen pueden hacer cantidades de trabajo
muy diferentes. `EXPLAIN` te muestra ese trabajo antes de que se convierta en un
problema en producción.

Usa `EXPLAIN` cuando:

- Una consulta es lenta, y quieres saber por qué.
- Agregaste un índice, y quieres comprobar que una consulta lo usa.
- Una consulta lee muchas más filas de las que devuelve. Un scan completo de la
  tabla para un filtro sobre un solo valor es un ejemplo común.
- Quieres comparar dos formas de escribir la misma consulta.

Usa `EXPLAIN (ANALYZE)` cuando las estimaciones no son suficientes. Ejecuta la
consulta y agrega los conteos reales junto a las estimaciones. Una diferencia
grande entre los dos suele significar que las
[estadísticas](/docs/show-statistics) de la tabla faltan o están
desactualizadas.

Si eres nuevo en los planes de consulta, empieza con
[Planificación de consultas](/docs/query-planning). Después usa esta página como
la referencia de cada nodo y de cada columna de la salida.

## Sintaxis {#syntax}

```camussql
EXPLAIN SELECT ...
EXPLAIN (PHYSICAL) SELECT ...   -- lo mismo que un EXPLAIN normal
EXPLAIN (LOGICAL)  SELECT ...   -- el mismo plan, con stage = "logical"
EXPLAIN (ANALYZE)  SELECT ...   -- ejecuta la consulta y agrega los contadores reales
```

Un `EXPLAIN` normal construye el plan físico, y no ejecuta la consulta externa.
`EXPLAIN (ANALYZE)` ejecuta la consulta completa y lee todas sus filas. Después
muestra los contadores reales junto a las estimaciones. Una opción desconocida,
como `EXPLAIN (VERBOSE)`, devuelve `CADB0400`.

Ten en cuenta lo siguiente:

- **Subconsultas.** El planificador ejecuta una sola vez una subconsulta no
  correlacionada, y usa el resultado como un valor. Esto significa que
  `EXPLAIN` sobre una sentencia así lee el almacenamiento para la subconsulta.
- **`SELECT` sin `FROM` ni `WHERE`.** Una [sentencia](/docs/sql-fromless-select)
  así no tiene un árbol de plan. `EXPLAIN` muestra una forma fija: un `project`
  sobre un `constant-source`, con un `limit` si hay uno. `EXPLAIN (ANALYZE)`
  devuelve `CADB0400` para ella. No hay ningún acceso a una tabla que medir. Con
  un `WHERE`, el plan es un `function-scan` de `*single_row*`, y
  `EXPLAIN (ANALYZE)` funciona.

Todas las formas de `EXPLAIN` usan la vista de lectura de la consulta. En una
transacción Read Committed, las lecturas del almacenamiento usan un solo
timestamp de la sentencia.

## Lecturas con locks {#locking-reads}

Todas las formas aceptan `SELECT ... FOR UPDATE`, también con `NOWAIT` y
`SKIP LOCKED`. `EXPLAIN` no toma locks de fila, y funciona en transacciones de
solo lectura u optimistas. Necesita los privilegios `SELECT` y `UPDATE`.
`EXPLAIN (ANALYZE)` ejecuta la lectura con locks con las reglas de su
transacción. Sus locks duran hasta que termina la transacción.

El plan tiene un paso `lock_rows` por encima del ordenamiento y por debajo de la
paginación. Con `ANALYZE`, su detalle tiene los siguientes contadores:

| Contador | Significado |
| --- | --- |
| `locked` | Los locks de fila tomados, también para las filas que la nueva comprobación descarta después. |
| `skipped-held` | Las filas omitidas porque `SKIP LOCKED` encontró que otra transacción tenía el lock. Cero para las demás políticas. |
| `recheck-dropped` | Las filas con lock que se eliminaron, o que cambiaron y ya no coinciden, antes de la nueva lectura con lock. |

El `actual_rows` del paso es `locked − recheck-dropped`, antes de que un `OFFSET`
posterior quite filas. Para las reglas, consulta
[Toma un lock sobre las filas antes de actualizarlas](/docs/sql-queries#for-update).

## Funciones de ventana {#window-functions}

Las [consultas de ventana](/docs/sql-queries#window-functions) muestran un nodo
`window`, con una entrada para cada combinación distinta de partición y orden.
Las funciones que leen un marco lo incluyen en el detalle. Por ejemplo:

```camussql
EXPLAIN (ANALYZE)
SELECT customer_id, id,
       sum(total) OVER (
         PARTITION BY customer_id ORDER BY id
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS running_total
FROM orders;
```

```text
node    detail
window  partition=[customer_id] order=[id] functions=[sum(total) rows between unbounded preceding and current row] partitions=4 rows=6 spilled=0
```

| Contador | Significado |
| --- | --- |
| `partitions` | Las particiones calculadas, sumadas entre las especificaciones de ventana. Son grupos de ventana de SQL, y no particiones del almacenamiento. |
| `rows` | Las filas procesadas, sumadas entre las especificaciones. Una fila puede contar más de una vez. |
| `spilled` | Los buffers de particiones que se movieron a disco. |

El paso de la ventana se ejecuta en el nodo que ejecuta la sentencia. Va después
de su consulta de entrada y antes de los pasos finales, como el ordenamiento. Su
entrada puede usar scans distribuidos y agregados parciales.

## Columnas del resultado {#result-columns}

### EXPLAIN sin ANALYZE {#explain-without-analyze}

| Columna | Tipo | Descripción |
| --- | --- | --- |
| `stage` | `STRING` | `"physical"` para `EXPLAIN` y `EXPLAIN (PHYSICAL)`. `"logical"` para `EXPLAIN (LOGICAL)`. |
| `node` | `STRING` | El nombre del nodo. Consulta [Nombres de los nodos](#node-names). |
| `detail` | `STRING` | Los datos principales del nodo. |
| `estimated_rows` | `INT64` | Las filas de salida estimadas del nodo. `NULL` cuando no se calcula el costo del plan. |
| `estimated_cost` | `FLOAT64` | El costo ponderado del nodo según el modelo de costos. Un valor más bajo es más barato. `NULL` cuando no se calcula el costo del plan. |
| `depth` | `INT64` | El nivel en el árbol: `0` para la raíz, y uno más por cada nivel hacia abajo. `NULL` para las filas informativas. |

Las estimaciones usan las estadísticas de la tabla cuando están disponibles, como
el número de filas y el mínimo y el máximo de cada columna. Después de
`ANALYZE`, también usan histogramas y conteos de valores distintos. Si no hay
estadísticas, una estimación usa un valor fijo por defecto. Esto significa que
los números dependen de las estadísticas que recopiló CamusDB, y son diferentes
entre despliegues. Cuando una estimación parece incorrecta,
[`SHOW STATISTICS FOR <table>`](/docs/show-statistics) muestra sus entradas.

Con el [sharding por rangos de claves](/docs/concepts#hash-and-key-range-routing),
`estimated_cost` también incluye un costo de red. En un solo nodo, ese costo es 0.

Las estimaciones son predicciones. Por ejemplo, la falta de estadísticas o los
datos sesgados pueden hacer que una estimación sea muy diferente de la
ejecución.

`(LOGICAL)` y `(PHYSICAL)` muestran el mismo árbol físico. Solo cambia la
etiqueta de `stage`. Para el modelo de costos, consulta
[Funcionamiento interno del planificador de consultas](/docs/query-planner-internals#statistics-and-cost).

### EXPLAIN (ANALYZE) {#explain-analyze}

El resultado tiene todas las columnas de `EXPLAIN`, y las siguientes columnas.
La columna `stage` es `"analyze"` en todas las filas.

| Columna | Tipo | Descripción |
| --- | --- | --- |
| `actual_rows` | `INT64` | Las filas que este operador pasó a su padre. |
| `rows_read` | `INT64` | Las filas que un scan obtuvo y decodificó del almacenamiento, antes de un filtro. `0` para los operadores de pipeline, que leen de un cursor. |
| `actual_time_ms` | `FLOAT64` | Los milisegundos de tiempo real del operador, incluidas sus entradas. En la fila raíz, es el tiempo del plan completo. Consulta [Tiempos de los operadores](#operator-times). |
| `kv_lookups` | `INT64` | Las búsquedas puntuales en el key/value store, para las búsquedas en índices únicos. |
| `kv_scan_entries` | `INT64` | Las entradas de clave/valor que visitó un scan, para los scans de tablas y los scans de rango de índices. |
| `estimate_trace` | `STRING` | JSON que explica la estimación de filas, como la fórmula y las estadísticas que usó. `NULL` cuando no hay una estimación. |

En un nodo de scan, `actual_rows` es como máximo `rows_read`. `rows_read` cuenta
las filas decodificadas del almacenamiento antes de los predicados.
`actual_rows` cuenta las filas que pasaron los filtros.

Usa `estimate_trace` cuando las filas estimadas y las reales son diferentes.
Muestra las reglas de selectividad y las estadísticas detrás de la estimación,
como los conteos de valores distintos. Explica la estimación, y no mide la
ejecución. Para comparar estimaciones de forma repetible, consulta
[Pruebas de calidad de planes](/docs/plan-quality-testing).

### Tiempos de los operadores {#operator-times}

Cada operador tiene un temporizador con `EXPLAIN (ANALYZE)`. Las demás consultas
no tienen temporizadores.

- El tiempo incluye las entradas del operador. No incluye el trabajo del padre
  entre dos filas. Esto significa que una fila no muestra más tiempo que su
  padre.
- La fila raíz muestra el tiempo del plan completo.
- Una fila `filter` se ejecuta en el scan que tiene debajo, y muestra el tiempo
  de ese scan.
- Un operador que se ejecuta más de una vez, como la entrada de construcción del
  fallback de un hash join, muestra el tiempo total de todas sus ejecuciones.

Los temporizadores cuestan unos 18 ns por cada fila en cada operador. Para la
mayoría de las consultas, esto es menos del 1% del tiempo de ejecución. Una
consulta cuyos operadores casi no hacen trabajo por cada fila puede ser
alrededor de un 4% más lenta con `ANALYZE`.

### Contadores de ejecución de un join {#runtime-counters-for-a-join}

Un plan de join se muestra como una cadena. Cada nodo de join tiene una entrada
visible, que es su lado izquierdo. Su detalle nombra el lado derecho. Una tabla
guardada en el lado derecho no tiene una fila de scan aparte. Para más
información, consulta [Lectura de un plan de join](#reading-a-join-plan). Esto
significa que los contadores de almacenamiento de una fila de join describen el
trabajo en su lado derecho:

- `nested-loop-join` cuenta cada nueva lectura del lado derecho. Por ejemplo,
  cuatro filas del lado izquierdo contra siete filas del lado derecho reportan
  28 filas leídas.
- `index-nested-loop-join` sondea una página de filas externas a la vez. Las
  claves distintas de una página comparten una lectura del índice en batch y una
  lectura de filas en batch. Un sondeo de un índice único suma a `kv_lookups`.
  Un scan de un índice no único suma a `kv_scan_entries`. Las claves repetidas
  se pueden responder desde el memo del join. Esto significa que los contadores
  describen los sondeos distintos, y no las filas externas.
- `hash-join` cuenta una lectura del lado derecho, sea ese lado el de
  construcción o el de sondeo.
- `merge-join` suma a la fila del join las lecturas de su entrada derecha
  ordenada.

La fila raíz de un plan de join es el último join. El trabajo después del último
join, como la agrupación o un `LIMIT`, no se muestra como una fila aparte.

Una fila de join puede tener el siguiente detalle de ejecución:

| Sufijo | Significado |
| --- | --- |
| `ran=grace-hash` | Un hash join hizo spill a disco y se ejecutó como un Grace hash join. |
| `ran=nested-loop-fallback` | Con el spill a disco desactivado, la construcción del hash superó `hash_join_max_build_rows` o `hash_join_max_build_bytes`. El join se ejecutó como un nested loop. |
| `ran=nested-loop-rescan` | El nested loop join volvió a leer su lado derecho para cada fila del lado izquierdo. |
| `ran=broadcast` | Un hash join distribuido envió el lado de construcción pequeño a los nodos que tienen los [rangos](/docs/concepts#ranges-and-spans) de la tabla de sondeo, y el sondeo se hizo allí. |
| `probe-memo-hits=<n>` | El nested loop join con índice respondió `n` claves repetidas desde su memo, y no leyó el almacenamiento para ellas. |
| `probe-batches=<n>` | El nested loop join con índice envió `n` batches al índice. Una página que respondió el memo no se cuenta. |
| `join-order-est-rows=<n>` | La estimación de filas de la búsqueda del orden de joins, junto a la estimación del plan y a las filas reales. |
| `lateral-runs=<n>` | Las filas del lado izquierdo para las que un `nested-loop-join` ejecutó su cuerpo `LATERAL`. |
| `lateral-kept-reads=<n>` | Las filas del lado izquierdo que leyeron las filas conservadas de una ejecución anterior con los mismos valores del lado izquierdo. Se muestra cuando es mayor que cero. |
| `lateral-ms=<ms>` | El tiempo total del cuerpo `LATERAL`. Es parte del `actual_time_ms` del join. |

`estimated_rows` viene del plan, y `join-order-est-rows` viene de la búsqueda del
orden de joins que eligió el orden. Pueden ser diferentes. Con los dos junto a
`actual_rows`, puedes ver qué estimación se acercó más. Para el motivo, consulta
[Límites del modelo de costos](/docs/query-planner-internals#cost-model-boundaries).

La fila `plan-info` de `EXPLAIN (ANALYZE)` también tiene datos de la
planificación:

| Sufijo | Significado |
| --- | --- |
| `planning-ms=<ms>` | El tiempo de vincular y planificar la consulta, incluidas las subconsultas que se convirtieron en literales. Varía entre ejecuciones. |
| `join-order=cost-based` | La búsqueda basada en costos eligió el orden de joins. |
| `join-order=heuristic` | La heurística eligió o corrigió el orden. La búsqueda estaba desactivada o no estaba disponible. |
| `join-order=greedy` | La búsqueda llegó a su presupuesto de 2,000,000 pasos con costo calculado, y el planificador usó un orden voraz (*greedy*). El orden voraz agrega, en cada paso, la tabla conectada con el resultado estimado más pequeño. |
| `join-steps-costed=<n>` | Los pasos de join que evaluó la búsqueda basada en costos. Es el mismo para la misma consulta y las mismas estadísticas. Es `0` cuando se omite la búsqueda. |

`EXPLAIN` vuelve a planificar la consulta y no lee la caché de planes. Esto
significa que muestra el orden que elige una búsqueda nueva, también cuando
`plan_cache_enabled` está activado.

## Nombres de los nodos {#node-names}

El resultado tiene una fila para cada nodo del plan físico, en orden en
profundidad, con cada padre antes de sus hijos.

| Nombre del nodo | Cuándo aparece | Detalle |
| --- | --- | --- |
| `table-scan` | Un scan completo de la tabla, o un scan con un índice forzado | `table=<name>`. Un índice forzado agrega `, forced-index=<name>`. |
| `index-lookup` | Una igualdad sobre un índice único | `index=<name>, key=<value>` |
| `index-range-scan` | Un predicado de rango, como `<` o `BETWEEN`, o una igualdad sobre un índice no único | `index=<name>, from>=<val>, to<<val>` |
| `index-in-list` | `x IN (v1, v2, …)` sobre una columna indexada. El índice se lee una vez para cada valor distinto. | `index=<name>, values=<n>` |
| `gin-scan` | Un filtro `JSONB` que sirve un [índice GIN](/docs/json#gin-indexes). Un nodo `filter` encima de él comprueba cada fila candidata. | `index=<name>, groups=<n>, entries=<m>`, donde `entries` es el número de búsquedas en el índice |
| `filter` | Un predicado que el índice no satisface | `<expr>` |
| `aggregate` | Un `GROUP BY` o una función de agregado | `group=[<exprs>], aggs=[<calls>]` |
| `window` | Funciones de ventana con una cláusula `OVER` | Las especificaciones de ventana, con contadores de ejecución con `ANALYZE` |
| `having-filter` | Una cláusula `HAVING`, después de la agregación | `<expr>` |
| `sort` | Un `ORDER BY` que el orden del scan no satisface | `<col> ASC/DESC, ...` |
| `topk` | Un `ORDER BY` con un `LIMIT`. Conserva `offset + limit` candidatos, y puede ordenar en disco al llegar al límite de spill. | `k: <n>, <col> ASC/DESC, ...` |
| `limit` | Un `LIMIT` o un `OFFSET` | `<n>`, o `<n> offset <m>` |
| `project` | La proyección de columnas, después de las demás etapas | Normalmente vacío |
| `distinct` | Un `SELECT DISTINCT` | `streaming: true` para la forma ordenada, que necesita memoria constante. Si no, `hash`. |
| `semi-join` | Un `IN (subquery)` sobre una columna interna indexada. Devuelve cada fila externa que tiene una coincidencia. | `outer=<col>, inner=<table>.<col>, index=<name>` |
| `anti-join` | Un `NOT IN (subquery)` sobre una columna interna indexada `NOT NULL`. Devuelve cada fila externa que no tiene una coincidencia. | `outer=<col>, inner=<table>.<col>, index=<name>` |
| `null-aware-anti-join` | Un `NOT IN (subquery)` sobre una columna interna indexada que admite NULL. Sigue la lógica de tres valores de SQL. | `outer=<col>, inner=<table>.<col>, index=<name>` |
| `nested-loop-join` | Un join que no puede usar un índice en el lado derecho | `on=<expr>, right=<alias>`. Un lado derecho `LATERAL` agrega `lateral`. |
| `index-nested-loop-join` | Un join en el que un índice cubre la clave del join del lado derecho | `on=<expr>, index=<name>, left=<col>, right=<col>` |
| `hash-join` | Un join por igualdad con una tabla hash en memoria. Se elige en lugar de un nested loop con índice cuando el lado externo es grande en comparación con el lado interno. | `on=<left>=<right>, build=<alias>`. Un filtro que se aplica a la tabla derecha aparece como `build-filter=` si esa tabla construye la tabla hash, o como `probe-filter=` si la consulta. |
| `merge-join` | Un join por igualdad sobre entradas ordenadas | `on=<left>=<right>, right-order=forced-index=<name>` o `right-order=sort` |
| `recursive-union` | Un lector de una CTE recursiva | El nombre de la CTE y el alias del lector, seguidos de los planes de la semilla y del término recursivo |
| `work-table-scan` | Las filas del paso recursivo anterior | La tabla de trabajo de la CTE |
| `values` | Una lista `VALUES` como único origen | `alias=<name>, rows=<n>` |
| `derived-table-scan` | Una subconsulta en `FROM`, incluida una CTE expandida | `alias=<alias>`, con `computed_once=<name>` para el resultado compartido de una CTE |
| `function-scan` | Una función de tabla en `FROM` | `function=<name>, alias=<alias>` |
| `constant-source` | La única fila de un `SELECT` sin `FROM`. No lee ninguna tabla. | `1 row` |
| `union` | Un `UNION` o un `UNION ALL` | `distinct: hash` o `all` |
| `intersect`, `except` | Un `INTERSECT` o un `EXCEPT`, con `ALL` opcional | `hash` o `all, hash` |
| `operand` | La entrada izquierda o derecha de una operación de conjuntos. Su plan sigue a esta fila. | `left` o `right` |
| `lock_rows` | Toma locks sobre las filas y las vuelve a leer para `SELECT FOR UPDATE` | `for update`, opcionalmente con `nowait` o `skip locked` |

Más detalles:

- Las [operaciones de conjuntos](/docs/sql-queries#set-operations) muestran los
  dos planes de entrada debajo de filas `operand`. Con `ANALYZE`, el
  `actual_rows` de un operando es su número de filas de salida, y la operación
  padre muestra el número combinado. `, spill` en un detalle hash significa que
  el spill a disco está activado. No significa que haya ocurrido un spill.
- Un `IN` o un `NOT IN` no correlacionado sobre una columna interna indexada se
  convierte en uno de los nodos de join de arriba. Si la columna interna no
  tiene un índice, la subconsulta se materializa. En ese caso no aparece ningún
  nodo de join.
- Una fila `distinct` muestra `streaming: true` cuando la entrada llega en un
  orden de índice que cubre todas las columnas de `DISTINCT`, y todas esas
  columnas son `NOT NULL`. Si no, muestra `hash`.
- En un `hash-join`, `build=<alias>` nombra el lado que se carga en la tabla
  hash. Para un join interno, el planificador elige el lado con la estimación
  más pequeña, que usa menos memoria. Para un join externo izquierdo, el lado de
  construcción es la tabla derecha. Esto significa que el lado preservado se
  puede sondear en el orden del stream.
- Un nodo de join agrega `kind=left-outer` para un `LEFT [OUTER] JOIN`. Un
  `RIGHT JOIN` se ejecuta como un left join con los operandos intercambiados. Un
  join interno no muestra ningún tipo.
- Un `merge-join` procesa las dos entradas en streaming cuando las dos llegan en
  orden, desde un scan con índice forzado o desde un ordenamiento. El join solo
  mantiene en un buffer la secuencia actual de claves iguales. Esto significa
  que necesita memoria para una secuencia, y no para sus entradas.

Un scan ordenado que usa un [índice de expresiones](/docs/sql-indexes#expression-indexes)
lista sus expresiones de clave como `expressions=[...]` en la columna `detail`.

El plan depende de la configuración del planificador. La misma consulta puede
mostrar un índice o un orden de joins diferente, según los
[flags basados en costos](/docs/query-planning#what-the-planner-can-do) y las
estadísticas. La salida es correcta para la configuración que la produjo.

Los ejemplos de abajo muestran las columnas que son la parte estable de la
salida, como `node` y `detail`. Los ejemplos de `EXPLAIN (ANALYZE)` muestran más
columnas. Los ejemplos omiten la fila `plan-info`.

## Lectura de un plan de join {#reading-a-join-plan}

Un plan de join es una vista compacta de la ejecución, y su orden puede ser
diferente del texto SQL. Lee el scan que está cerca del final como la primera
entrada, y después sigue los joins hacia arriba. Las filas se devuelven con el
padre primero. La columna `node` no tiene sangría. Usa `depth` para encontrar
cada subárbol.

Una tabla guardada en el lado derecho de un join no tiene una fila de scan
aparte. Una tabla derivada en el lado derecho recibe una fila
`derived-table-scan`, con su plan interno.

El diagrama muestra las tres filas para
`customers c JOIN orders o ON o.customer_id = c.id JOIN line_items li ON li.order_id = o.id`,
cuando el planificador usa el orden escrito. Solo la primera tabla tiene una
fila de scan. Cada fila de join incluye las lecturas de la tabla que agrega.

```mermaid
flowchart TD
    J2["Fila 1: join<br/>agrega line_items"] -->|entrada izquierda| J1["Fila 2: join<br/>agrega orders"]
    J1 -->|entrada izquierda| S["Fila 3: table-scan<br/>table=customers"]
    J2 -.->|"lado derecho,<br/>sin fila"| LI[("line_items")]
    J1 -.->|"lado derecho,<br/>sin fila"| O[("orders")]
    S --> C[("customers")]
```

Los detalles del join describen partes de ese trabajo:

- `index=...` nombra el índice de sondeo de un nested loop con índice.
- `build=...` nombra el lado de construcción de un hash join.
- `right-order=forced-index=...` nombra el índice que ordena la entrada derecha
  de un merge join. `right-order=sort` significa que la entrada derecha necesita
  un ordenamiento.

### Dónde aparecen las condiciones de join en el plan {#where-join-conditions-appear-in-the-plan}

Cuando el planificador reconstruye un join interno elegible a través de su grafo
de predicados, cada condición que se puede mover se evalúa donde entra en el
árbol la última tabla a la que hace referencia. Esto significa que una condición
de un `ON` posterior, o una condición `WHERE` entre tablas, puede aparecer en un
join anterior.

Por ejemplo, una igualdad `a.z = b.z` puede estar en la cláusula `ON` que agrega
`c`. Si el join de `a` y `b` se hace primero, el planificador puede evaluar esa
igualdad allí. Un hash join puede mostrarla como un par de claves adicional.

La parte de una condición de join que muestra `EXPLAIN` depende del operador:

| Operador o etapa | Lo que muestra EXPLAIN |
| --- | --- |
| Nested loop y nested loop con índice | La expresión `on=` completa. |
| Hash join y merge join | Los pares de claves de igualdad. Las demás condiciones de `ON` se evalúan, pero no se muestran todas. |
| Filtro final después de los joins | No tiene una fila aparte en el plan. |

Una condición que no se muestra puede evaluarse. Para las reglas, consulta
[El grafo de predicados de join](/docs/query-planner-internals#the-join-predicate-graph).

Un `nested-loop-join` con `on=true` es un paso de producto cartesiano. Una
consulta cuyas tablas no están conectadas lo necesita. También puede quedar
cuando el planificador no puede reconstruir la consulta de forma segura.

## Tablas derivadas y CTE {#derived-tables-and-ctes}

`EXPLAIN` muestra los operadores internos de una tabla derivada debajo de su
fila `derived-table-scan`, también en los joins y para las CTE inline. La raíz
interna está un nivel más abajo que su contenedor. Una entrada derivada en el
lado derecho aparece debajo de su join, antes de la entrada izquierda. Usa
`depth` para distinguir los hermanos.

Con `ANALYZE`, los operadores internos muestran los contadores de su ejecución.
El `rows_read` del contenedor es cero, y el scan interno muestra las lecturas
del almacenamiento. El contenedor y la raíz interna muestran el tiempo de las
solicitudes a esa consulta. Una CTE que se calcula una vez muestra su plan
interno debajo de su primer lector. Los lectores posteriores muestran el tiempo
de sus lecturas de las filas conservadas. Un origen `LATERAL` muestra su marca
`lateral`, y no un plan interno para cada fila del lado izquierdo.

## Filas informativas {#informational-rows}

`EXPLAIN` puede agregar filas informativas después de las filas de los nodos. No
son operadores del plan: su `estimated_rows` y su `estimated_cost` son `NULL`, y
cada una muestra un dato sobre el plan.

| Nombre del nodo | Cuándo aparece | Detalle |
| --- | --- | --- |
| `plan-info` | En la mayoría de los planes | `shape=<id>, schema-deps=[<table id>@<schema version>, ...]`. Un ID de tabla es un ID interno corto, y las filas del plan muestran los nombres de las tablas. `EXPLAIN (ANALYZE)` agrega los datos de planificación de arriba. |
| `cache` | La consulta tiene un hint de la caché de resultados, como `{cache=…}` | `family=<name>, eligible=<true\|false>[, reason=<why>], ttl=<n>ms\|default, strict=<true\|false>` |

La fila `cache` muestra si CamusDB puede guardar este resultado en caché. Es una
propiedad del plan. No revisa la caché, y no muestra si existe una entrada en
este momento. El resultado en tiempo de ejecución es el `cacheStatus` de la
respuesta de la consulta.

`eligible=true` significa que la forma de la consulta se puede guardar en caché,
y la funcionalidad está activada. `eligible=false` da el motivo por el que el
hint no se aplica:

- `reason=join` significa que la consulta es un join. Solo se guardan en caché
  los resultados de una sola tabla.
- `reason=cache-disabled` significa que la caché de resultados está desactivada
  (`query_result_cache_enabled: false`).

`ttl` y `strict` repiten las opciones del hint. `ttl=default` significa que el
hint no define `ttl=`. En tiempo de ejecución, la caché solo se aplica a las
lecturas en modo autocommit. Una transacción explícita lee el almacenamiento en
vivo. La fila `cache` solo aparece para una consulta con un hint. Para más
información, consulta
[Caché de resultados de consultas](/docs/query-result-cache).

## Ejemplos prácticos {#worked-examples}

### Scan completo de la tabla {#full-table-scan}

```camussql
EXPLAIN SELECT * FROM robots;
```

```text
stage     node        detail
physical  table-scan  table=robots
```

La consulta no tiene una cláusula `WHERE`. Esto significa que ningún índice es
útil.

### Igualdad sobre un índice no único {#equality-on-a-non-unique-index}

```camussql
EXPLAIN SELECT * FROM robots WHERE year = 2023;
```

El ejemplo supone un índice no único `year_idx` sobre la columna `year`.

```text
stage     node               detail
physical  index-range-scan   index=year_idx, from>=2023, to<2024
```

Para un índice no único, una igualdad se convierte en un scan de rango. Para los
números y los demás tipos ordinales, el rango es semiabierto: cubre `>= value` y
`< successor(value)`. Para las columnas `STRING` y `OID`, el rango es inclusivo:
`from>=value, to<=value`. Las dos formas devuelven las mismas filas.

El nodo `index-lookup` solo aparece para una igualdad sobre un índice único,
como una clave primaria, donde puede coincidir como máximo una fila.

### Igualdad sobre una clave primaria {#equality-on-a-primary-key}

```camussql
EXPLAIN SELECT * FROM robots WHERE id = '507f1f77bcf86cd799439011';
```

```text
stage     node          detail
physical  index-lookup  index=~pk, key=507f1f77bcf86cd799439011
```

`~pk` es único. Esto significa que el planificador lee una clave, y no hace un
scan de un rango.

### Scan de rango con un filtro residual {#range-scan-with-a-residual-filter}

```camussql
EXPLAIN SELECT * FROM robots WHERE year >= 2020 AND name = 'Bishop';
```

Cuando el rango sobre `year` es selectivo, el plan puede verse así:

```text
stage     node               detail
physical  filter             name = 'Bishop'
physical  index-range-scan   index=year_idx, from>=2020
```

`year >= 2020` dirige el scan de rango del índice. El índice no puede servir
`name = 'Bishop'`. Esto significa que el predicado aparece como un `filter`
encima del scan. Si el rango coincide con la mayoría de las filas, el
planificador puede elegir un `table-scan` con los dos predicados en el `filter`.

### Agregado con GROUP BY {#aggregate-with-group-by}

```camussql
EXPLAIN SELECT year, COUNT(*) FROM robots GROUP BY year;
```

```text
stage     node        detail
physical  project
physical  aggregate   group=[year], aggs=[count(*)]
physical  table-scan  table=robots
```

### Resultados agrupados top-k {#top-k-grouped-results}

Una consulta agrupada que se ordena por el alias de un agregado, con un
`LIMIT`, puede agregar `top_k` al detalle del agregado. `k` es
`OFFSET + LIMIT`:

```camussql
EXPLAIN SELECT customer_id, MAX(total) AS largest_order
FROM orders GROUP BY customer_id
ORDER BY largest_order DESC LIMIT 5;
```

El detalle del agregado incluye `top_k=[largest_order DESC, k: 5]`. Las formas
elegibles son un `COUNT` o un `MAX` descendente, o un `MIN` ascendente, sobre
una columna `NOT NULL`. Una cláusula `HAVING` hace que la consulta no sea
elegible.

Para `MAX DESC` o `MIN ASC` con solo columnas agrupadas y el agregado ordenado
en la lista del select, cada span del clúster envía solo sus k primeros grupos
locales, incluidos los empates. Una agrupación `COUNT DESC` que hizo spill puede
omitir las particiones de spill que no pueden superar el k-ésimo conteo actual.
Estas optimizaciones no cambian el resultado. Si necesitas un orden determinista
para las filas empatadas, agrega más claves a `ORDER BY`.

### SELECT DISTINCT: streaming y hash {#select-distinct-streaming-and-hash}

```camussql
EXPLAIN SELECT DISTINCT code FROM teams;   -- code es NOT NULL y tiene un índice
```

```text
stage     node        detail
physical  distinct    streaming: true
physical  project
physical  table-scan  table=teams, forced-index=code_idx
```

Cuando las columnas de `DISTINCT` son un prefijo de las columnas de un índice, y
todas son `NOT NULL`, el scan devuelve las filas en el orden del índice.
Entonces el nodo `distinct` quita los duplicados adyacentes con memoria
constante. Si no, la fila `distinct` muestra `hash`, y CamusDB usa un conjunto
hash.

### Hash join para un join por igualdad sin índice en la clave del join {#hash-join-for-an-equi-join-with-no-join-key-index}

```camussql
EXPLAIN SELECT o.name, li.product
        FROM orders o
        JOIN line_items li ON li.order_id = o.id;
-- orders.id es la PK; line_items.order_id no tiene un índice secundario
```

```text
stage     node        detail
physical  hash-join   on=o.id=order_id, build=o
physical  table-scan  table=orders
```

`build=o` significa que CamusDB carga `orders` en la tabla hash. Su estimación
tiene menos filas que la estimación de `line_items`. El planificador elige el
lado de construcción a partir de las estimaciones. La entrada derecha no tiene
una fila de scan aparte.

Si el lado de construcción supera `spill_threshold_rows` (por defecto, 500,000)
o `spill_threshold_bytes`, el join usa el [spill a disco](/docs/spill-to-disk).
Con el spill a disco desactivado, los límites son `hash_join_max_build_rows` (por
defecto, 1,000,000) y `hash_join_max_build_bytes`. Por encima de cualquiera de
los dos, el join se ejecuta como un nested loop para esa consulta.

### Merge join con índices en la clave del join en los dos lados {#merge-join-with-join-key-indexes-on-both-sides}

```camussql
EXPLAIN SELECT o.name, li.product
        FROM orders o
        JOIN line_items li ON li.order_id = o.ext_key;
-- orders tiene el índice orders_ext_key_idx sobre (ext_key)
-- line_items tiene el índice li_order_id_idx sobre (order_id)
-- plan de ejemplo: orden compatible, y una estimación del lado izquierdo de más de 100 filas
```

```text
stage     node              detail
physical  merge-join        on=o.ext_key=order_id, right-order=forced-index=li_order_id_idx
physical  table-scan        table=orders, forced-index=orders_ext_key_idx
```

Las dos entradas usan un índice forzado. El scan izquierdo tiene una fila, y
`right-order` en el join describe el scan derecho. Las filas de las dos entradas
llegan en el orden de la clave del join. Esto significa que el join procesa los
dos lados en streaming a la vez, y solo mantiene en un buffer la secuencia
actual de claves iguales.

### Subconsulta IN reescrita como semi-join {#in-subquery-rewritten-as-a-semi-join}

```camussql
EXPLAIN SELECT * FROM robots WHERE owner_id IN (SELECT id FROM owners);
```

```text
stage     node        detail
physical  semi-join   outer=owner_id, inner=owners.id, index=~pk
physical  table-scan  table=robots
```

Un índice cubre la columna interna `owners.id`. Esto significa que el `IN` se
ejecuta como un semi-join que sondea ese índice, y la subconsulta no se
materializa.

### ORDER BY resuelto con un índice {#order-by-satisfied-by-an-index}

```camussql
EXPLAIN SELECT * FROM robots ORDER BY year;
```

```text
stage     node              detail
physical  index-range-scan  index=year_idx
```

No aparece ningún nodo `sort`. El scan del índice devuelve las filas en el orden
pedido.

### Pushdown de LIMIT {#limit-pushdown}

```camussql
EXPLAIN SELECT * FROM robots LIMIT 10;
```

```text
stage     node        detail
physical  limit       10
physical  table-scan  table=robots
```

El scan se detiene después de las primeras 10 filas.

### EXPLAIN ANALYZE en un scan completo de la tabla {#explain-analyze-on-a-full-table-scan}

```camussql
EXPLAIN (ANALYZE) SELECT * FROM robots;
```

```text
stage    node        detail        estimated_rows  actual_rows  rows_read  actual_time_ms  kv_lookups  kv_scan_entries
analyze  table-scan  table=robots  42              42           42         6.1             0           42
```

La tabla tiene 42 filas, y no hay ningún filtro. Esto significa que todos los
contadores de filas son 42.

### EXPLAIN ANALYZE en un scan de rango de un índice no único con LIMIT {#explain-analyze-on-a-non-unique-index-range-scan-with-limit}

```camussql
EXPLAIN (ANALYZE) SELECT * FROM robots WHERE year = 2022 LIMIT 5;
```

El ejemplo supone el índice `year_idx`, y siete robots con `year = 2022`.

```text
stage    node              detail                               estimated_rows  actual_rows  rows_read  actual_time_ms  kv_scan_entries
analyze  limit             5                                    5               5            0          16.8            0
analyze  index-range-scan  index=year_idx, from>=2022, to<2023  6               5            5          16.2            5
```

- El nodo `limit` devuelve 5 filas. Su tiempo es el tiempo del plan completo.
- El scan se detiene después de 5 filas, cuando el `limit` tiene sus filas. Lee
  5 entradas del índice y 5 filas. Su tiempo es parte del tiempo del `limit`.

### EXPLAIN ANALYZE en un join {#explain-analyze-on-a-join}

```camussql
EXPLAIN (ANALYZE)
SELECT c.name, o.total
FROM customers c
JOIN orders o ON o.customer_id = c.id;
```

Con un índice sobre `orders(customer_id)`, un plan posible se ve así:

```text
stage    node                    detail                                      actual_rows  rows_read  kv_lookups  kv_scan_entries
analyze  index-nested-loop-join  on=o.customer_id=c.id, index=orders_idx     6            6          0           10
analyze  table-scan              table=customers                             4            4          0           4
```

Lee las filas de abajo hacia arriba. El scan lee los cuatro clientes. El join
sondea el índice del lado derecho para esos clientes, y devuelve seis pedidos.
La entrada derecha no tiene una fila aparte. Esto significa que la fila del join
incluye esas lecturas.

## Filas de filtro en EXPLAIN ANALYZE {#filter-rows-in-explain-analyze}

Un `filter` se ejecuta en el ciclo del scan, y no como una etapa aparte. Esto
significa lo siguiente:

- El `actual_rows` de una fila `filter` es el número de filas que pasaron el
  predicado.
- Los contadores de almacenamiento de una fila `filter` son `0`. El nodo de scan
  que tiene debajo muestra el costo del almacenamiento.
- El `actual_time_ms` de una fila `filter` es el tiempo del scan que tiene
  debajo.
