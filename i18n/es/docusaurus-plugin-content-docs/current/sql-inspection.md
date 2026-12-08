---
sidebar_position: 2.6
translation_source: fa1fbf86cf409258b4e8502ab5ac5b47bce63d46
---

# Inspeccionar la base de datos

Usa `SHOW` y `DESCRIBE` para ver el esquema y el estado de una base de datos.
Por ejemplo, puedes revisar una tabla antes de una migración, o encontrar los
privilegios de un usuario. Esta página lista las sentencias y enlaza con las
páginas que tienen los detalles.

## Bases de datos {#databases}

```camussql
SHOW DATABASES;
SHOW DATABASE;
```

`SHOW DATABASES` lista las bases de datos. `SHOW DATABASE` muestra la base de
datos actual y su comentario, si tiene uno.

### Ramas {#branches}

```camussql
SHOW BRANCHES FROM prod;
SHOW ANCESTORS FROM feature_checkout;
```

`SHOW BRANCHES` lista todas las ramas que están debajo de una base de datos,
incluidas las ramas de ramas. Cada fila muestra el nombre de la rama, su ID
interno, su profundidad, su padre y el momento del fork.

`SHOW ANCESTORS` devuelve la cadena de padres, con el padre más cercano primero.
Para una base de datos que no es una rama, el resultado está vacío.

Para más información, consulta [Ramas de base de datos](/docs/database-branching).

## Tablas y columnas {#tables-and-columns}

```camussql
SHOW TABLES;
SHOW TABLES FROM application;
SHOW TABLES IN application LIKE 'order%';
SHOW COLUMNS FROM robots;
DESCRIBE robots;
DESC robots;
SHOW CREATE TABLE robots;
```

`SHOW TABLES FROM <database>` y `SHOW TABLES IN <database>` listan las tablas de
otra base de datos. La base de datos actual no cambia, y la sentencia también
funciona cuando no hay una base de datos seleccionada.

Con la autenticación activada, una base de datos que no puedes ver devuelve
`DatabaseDoesntExist`. El resultado muestra solo las tablas sobre las que tienes
al menos un privilegio.

`SHOW CREATE TABLE` devuelve DDL que puedes ejecutar para crear la misma tabla.
La salida incluye los comentarios, los índices secundarios con sus columnas
`INCLUDE`, y las claves foráneas.

## Vistas {#views}

```camussql
SHOW VIEWS;
SHOW VIEWS LIKE 'open%';
SHOW CREATE VIEW open_orders;

SHOW MATERIALIZED VIEWS;
SHOW CREATE MATERIALIZED VIEW customer_totals;
```

Las vistas y las vistas materializadas no aparecen en `SHOW TABLES`.

`SHOW VIEWS` lista las vistas a las que puedes acceder.
`SHOW MATERIALIZED VIEWS` también muestra si cada vista está poblada, y el
snapshot de su último refresh.

Las formas `SHOW CREATE` imprimen una definición normalizada. Por ejemplo,
`SELECT *` se expande a la lista de columnas. Puedes ejecutar la salida para
crear el mismo objeto. Para más información, consulta [Vistas](/docs/views) y
[Vistas materializadas](/docs/materialized-views).

`SHOW COLUMNS` y `DESCRIBE` funcionan con vistas y con vistas materializadas.
`SHOW INDEXES` funciona con vistas materializadas.

## Índices {#indexes}

```camussql
SHOW INDEXES FROM robots;
SHOW INDEX FROM robots;
```

La columna `Include` lista las columnas adicionales de un índice de cobertura.
La columna `Key` da la lista de claves en SQL, incluidas las expresiones. Para
más información, consulta [Índices](/docs/sql-indexes).

## Objetos recuperables {#recoverable-objects}

```camussql
SHOW ORPHAN DATABASES;
SHOW ORPHAN TABLES;
```

Estas sentencias listan los objetos eliminados que puedes recuperar. Para
recuperar uno, pasa su `id` a `CREATE DATABASE ... RELINK TO` o a
`CREATE TABLE ... RELINK TO`. Para más información, consulta
[Recuperar objetos eliminados](/docs/recover-dropped-objects).

## Privilegios {#grants}

```camussql
SHOW GRANTS;
SHOW GRANTS FOR myapp;
```

`SHOW GRANTS` lista tus privilegios. La forma con `FOR` muestra los privilegios
de otro usuario, y necesita un superusuario. Para más información, consulta
[Autenticación y autorización](/docs/sql-authentication).

## Planes de consulta {#query-plans}

```camussql
EXPLAIN SELECT * FROM robots WHERE year = 2024;
EXPLAIN (LOGICAL) SELECT * FROM robots WHERE year = 2024;
EXPLAIN (PHYSICAL) SELECT * FROM robots WHERE year = 2024;
EXPLAIN (ANALYZE) SELECT * FROM robots WHERE year = 2024 LIMIT 5;
```

Para la salida, consulta [EXPLAIN](/docs/explain).

## Estadísticas {#statistics}

```camussql
SHOW STATISTICS FOR robots;
SHOW STATISTICS FOR TABLE robots;

ANALYZE robots;
ANALYZE TABLE robots;
```

`SHOW STATISTICS` muestra las estimaciones que usa el planificador para una
tabla:

1. El número de filas.
2. El valor mínimo y el máximo de cada columna.
3. El tamaño de cada histograma.
4. El número estimado de valores distintos.
5. El número de entradas de cada índice.
6. La antigüedad de las estadísticas.

La sentencia necesita `SELECT` sobre la tabla. Para más información, consulta
[SHOW STATISTICS](/docs/show-statistics).

`ANALYZE` hace un scan de la tabla, y reconstruye los histogramas y los conteos
de valores distintos. Deberías ejecutarlo después de una carga masiva o de una
eliminación grande, o cuando las estimaciones no coinciden con los datos. Las
estadísticas también se actualizan en segundo plano. Para más información,
consulta [ANALYZE automático](/docs/automatic-analyze) y
[Planificación de consultas](/docs/query-planning).

## Estadísticas del workload {#workload-statistics}

```camussql
SHOW STATEMENT STATS;
SHOW STATEMENT STATS LIKE '%orders%';
SHOW INDEX USAGE;
SHOW INDEX USAGE FROM orders;
```

Las [estadísticas de sentencias](/docs/statement-stats) agrupan el SQL repetido
por forma y muestran el costo total de cada forma. Su recopilación está
desactivada por defecto. El [uso de índices](/docs/index-usage) cuenta las
lecturas y las escrituras de cada índice. Su recopilación está activada por
defecto.

Las dos sentencias necesitan un superusuario. Los contadores se guardan en
memoria, para un solo nodo.

## Extensiones {#extensions}

```camussql
SHOW EXTENSIONS;
```

Esta sentencia necesita un superusuario. Lista los builds de extensiones que el
nodo cargó, y las extensiones instaladas en la base de datos actual. La columna
`status` muestra uno de los siguientes valores:

| `status` | Significado |
| --- | --- |
| `available` | El nodo cargó el build, pero esta base de datos no lo usa. |
| `installed` | La base de datos usa el build, y está listo. |
| `missing` | La base de datos usa un build que este nodo no cargó. El nodo no tiene la DLL de esa versión, o sus archivos tienen un hash diferente. |

Para comprobar un despliegue, compara `version` y `sha256` en cada nodo. Para
todas las columnas, consulta
[Extensiones de C#](/docs/csharp-extensions#inspect-loaded-extensions).

## Ubicación de los rangos {#range-placement}

```camussql
SHOW RANGES FROM TABLE robots;
SHOW RANGES FROM INDEX robots@robots_year_idx;
SHOW RANGE FROM TABLE robots FOR ROW ('507f1f77bcf86cd799439011');
```

`SHOW RANGES` muestra cómo este nodo enruta el
[espacio de claves](/docs/concepts#key-space) de una tabla o un índice. El
espacio de claves es el conjunto de claves de almacenamiento que guardan las
filas o las entradas del índice. Para cada [span](/docs/concepts#ranges-and-spans)
de claves, el resultado muestra la [partición](/docs/concepts#partition) que lo
sirve, y si el [líder](/docs/concepts#leader) de la partición está en este nodo.

Para más información, consulta [SHOW RANGES](/docs/show-ranges).

## Particiones de Raft {#raft-partitions}

Usa `SHOW PARTITIONS` para comprobar qué nodos lideran o alojan particiones, y
para detectar réplicas que se están quedando atrás.

```camussql
SHOW PARTITIONS;
```

El resultado tiene una fila por partición, empezando por la partición de sistema
`0`. Cada fila describe lo que sabe el nodo que responde. Ejecuta la sentencia
en cada nodo para comparar sus vistas durante una elección o un cambio de
ubicación.

| Columnas | Qué comprobar |
| --- | --- |
| `partition_id`, `kind`, `state`, `routing`, `hash_start`, `hash_end`, `generation` | El rol de la partición, su rango de enrutamiento y la generación del mapa. |
| `node`, `leader`, `leader_source`, `leader_is_local`, `hosted_locally` | El nodo que responde, su hint del líder y su rol local. `leader_source` es `local` para las particiones alojadas, o `gossip` para los hints de los reportes de carga de los pares sobre particiones no alojadas. Un líder NULL es desconocido. |
| `term`, `commit_index` | El término de Raft local y la frontera de commit. Los dos son NULL para las particiones que el nodo no aloja. La partición `0` también devuelve un término NULL. |
| `replication_factor`, `voters`, `learners`, `removing`, `awaiting_placement` | Los roles de las réplicas y el estado de la ubicación. Un factor de `0` con una lista `voters` vacía significa replicación completa. |
| `log_ops_per_sec`, `wal_queue_depth`, `commit_wait_ms` | La carga de escritura del líder, del líder local o del último reporte de un par. Un cero puede indicar que falta un reporte. |
| `max_follower_lag`, `stalled_followers` | La vista del líder sobre el lag de los followers y los followers detenidos. Estas métricas son NULL en los nodos que no lideran la partición. |

Ejecuta la sentencia directamente contra un nodo. Funciona de forma
independiente de la base de datos seleccionada y del estado de la transacción.
Cuando la autenticación está activada, necesita un superusuario. Para encontrar
la partición que sirve un span de una tabla o un índice, usa
[SHOW RANGES](/docs/show-ranges).

## Estado del nodo {#node-state}

Estas sentencias `SHOW` muestran el estado del servidor. Con la autenticación
activada, necesitan un superusuario. Sin embargo, cualquier usuario puede ver
sus propias filas en `SHOW QUERIES` y `SHOW CONNECTIONS`, y sus propias
transacciones en `SHOW TRANSACTIONS`.

| Sentencia | Resultado | Página |
| --- | --- | --- |
| `SHOW VARIABLES` | La configuración efectiva, con el valor por defecto, el origen, la mutabilidad y el alcance de cada valor. | [SHOW VARIABLES](/docs/show-variables) |
| `SHOW ENGINE STATS` | Las métricas de las capas de almacenamiento y de replicación ([Kahuna](/docs/concepts#kahuna) y [Kommander](/docs/concepts#kommander)), para [Raft](/docs/concepts#raft), el [write-ahead log](/docs/concepts#wal) y el almacenamiento. | [Estadísticas del motor](/docs/engine-stats) |
| `SHOW SLOW QUERIES` | Las sentencias recientes de este nodo que superaron el umbral de consultas lentas. | [Log de consultas lentas](/docs/slow-query-log) |
| `SHOW QUERIES`, `SHOW CONNECTIONS` | Las sentencias en ejecución y las conexiones de los clientes. `CANCEL QUERY` detiene una lectura en ejecución. | [Actividad de consultas](/docs/query-activity) |
| `SHOW TRANSACTIONS` | Las transacciones explícitas abiertas, también las inactivas. `KILL TRANSACTION` hace rollback de una. | [Actividad de consultas](/docs/query-activity#open-transactions) |
| `SHOW CLUSTER SETTINGS` | Los ajustes que se cambiaron para todo el clúster. | [Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings) |

La mayoría de estas sentencias aceptan un filtro `LIKE`:

```camussql
SHOW VARIABLES LIKE 'query_result_cache_%';
SHOW ENGINE STATS LIKE 'raft.executor%';
SHOW SLOW QUERIES LIKE '%orders%';
SHOW QUERIES LIKE '%FROM orders%';
SHOW CLUSTER SETTINGS LIKE 'ttl_%';
```

Estas sentencias no necesitan una base de datos seleccionada.

`SHOW VARIABLES` y `SHOW ENGINE STATS` muestran los valores de un nodo. Para
comparar los nodos de un clúster, ejecútalas en cada nodo.
`SHOW CLUSTER SETTINGS` muestra el mismo resultado en todos los nodos.
