---
sidebar_position: 3.74
translation_source: d353aa542b3fd027a4671f54e0db2ae236b30902
---

# Uso de índices

Cada índice agrega trabajo a cada escritura. `SHOW INDEX USAGE` muestra si un
índice vale ese costo. Cuenta las lecturas y las escrituras de cada índice, como
las estadísticas de índices de PostgreSQL.

Los ejemplos de esta página usan estos datos:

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

```camussql
SHOW INDEX USAGE;
SHOW INDEX USAGE FROM orders;
```

La primera forma muestra los índices de la base de datos actual. La segunda forma
muestra los índices de una tabla. La recopilación está activada por defecto. La
sentencia necesita un superusuario, y un privilegio `MONITOR` no es suficiente.

## Lee los contadores {#read-the-counters}

Ejecuta una búsqueda por cliente, y después lee los contadores de la tabla:

```camussql
SELECT id, status, total FROM orders WHERE customer_id = 7;
```

```camussql
SHOW INDEX USAGE FROM orders;
```

```text
┌─────────────┬──────────────┬────────┬─────────────────────┬────────┬───────┬──────────────────┬──────────────┬──────────────────────────┬────────┬──────────────────────────┐
│ node        │ database     │ table  │ index               │ unique │ reads │ constraint_reads │ entries_read │ last_read_at             │ writes │ tracked_since            │
├─────────────┼──────────────┼────────┼─────────────────────┼────────┼───────┼──────────────────┼──────────────┼──────────────────────────┼────────┼──────────────────────────┤
│ localhost:0 │ docs_inspect │ orders │ ~pk                 │ True   │ 0     │ 6                │ 6            │ 2026-11-18T21:50:44.458Z │ 6      │ 2026-11-18T21:17:59.716Z │
│ localhost:0 │ docs_inspect │ orders │ orders_customer_idx │ False  │ 1     │ 0                │ 2            │ 2026-11-18T21:50:50.646Z │ 6      │ 2026-11-18T21:50:44.440Z │
└─────────────┴──────────────┴────────┴─────────────────────┴────────┴───────┴──────────────────┴──────────────┴──────────────────────────┴────────┴──────────────────────────┘
2 rows in set (00:00:00.0010887)
```

La búsqueda es una lectura de `orders_customer_idx`, y devolvió dos entradas.
Las seis `constraint_reads` de `~pk` son las comprobaciones de la clave primaria
de las seis inserciones. Cada comprobación también suma uno a `entries_read`.

| Columna | Significado |
| --- | --- |
| `node`, `database`, `table`, `index` | El índice. `~pk` es la clave primaria. |
| `unique` | Si el índice es único. La clave primaria es única. |
| `reads` | Las lecturas de consultas a través del índice. Una lista `IN` o un sondeo de join en batch cuenta como una sola lectura. |
| `constraint_reads` | Las lecturas del índice para las comprobaciones de claves únicas y de claves foráneas. |
| `entries_read` | Las entradas que encontraron las lecturas de consultas y las comprobaciones de claves foráneas, más una por cada comprobación de una clave única. Una comprobación de una clave única cuenta también cuando no encuentra una entrada. |
| `last_read_at` | La hora UTC de la última lectura, o `NULL` si no hubo ninguna. |
| `writes` | Las entradas que el DML insertó o eliminó. Una clave de índice que cambió cuenta dos veces: se elimina la entrada anterior, y se inserta la entrada nueva. Una clave que no cambió cuenta cero. |
| `tracked_since` | La hora UTC desde la que este nodo hace seguimiento del índice. |

Aparecen todos los índices que se pueden leer, también con los contadores en
cero. Un índice en backfill no se muestra. Todavía no puede servir lecturas.

Un scan completo de la tabla no lee un índice, y no suma a `reads`. `EXPLAIN` no
cuenta lecturas. `EXPLAIN (ANALYZE)` ejecuta la consulta, y sus lecturas cuentan.
Las escrituras cuentan cuando se escribe su batch, también si la transacción hace
rollback después.

## Evalúa un índice sin uso {#evaluate-an-unused-index}

Un índice con cero `reads`, cero `constraint_reads` y algunas `writes` durante un
periodo representativo es un candidato para revisar. Antes de eliminarlo, revisa
todos los nodos. Incluye las tareas y los reportes que se ejecutan con poca
frecuencia. Una clave primaria o un índice único hace cumplir una restricción,
también cuando las consultas no lo leen.

Para medir un intervalo, compara dos lecturas. Un índice que ya existía cuando el
nodo abrió su tabla por primera vez tiene seguimiento desde el inicio del nodo.
Un índice nuevo en una tabla que ya tiene seguimiento lo tiene desde que el nodo
lo ve por primera vez. Revisa `tracked_since` antes de decidir que un cero
significa que un índice no se usa.

Para las sentencias detrás del workload, consulta
[Estadísticas de sentencias](/docs/statement-stats). Para los tamaños de los
índices y las estadísticas del optimizador, consulta
[SHOW STATISTICS](/docs/show-statistics).

## Configuración y límites {#configuration-and-limits}

```yaml
index_usage_enabled: true
```

`index_usage_enabled` es un ajuste del nodo en tiempo de ejecución. Cuando lo
desactivas, las lecturas y las escrituras nuevas no se cuentan, y los contadores
existentes se conservan. Un periodo con la recopilación desactivada es un hueco
en la ventana de observación.

Los contadores están en memoria en cada nodo, y vuelven a cero cuando el nodo se
reinicia. Un índice que usa otro nodo puede parecer sin uso en este nodo. Para
conservar un historial, guarda las lecturas fuera de CamusDB.
