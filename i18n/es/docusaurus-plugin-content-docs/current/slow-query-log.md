---
sidebar_position: 3.72
translation_source: b0c754fc139b349b838a7fe9f2e8c2b9205850ec
---

# Log de consultas lentas

Cuando un nodo está lento, necesitas encontrar las sentencias que lo causan. El
log de consultas lentas registra las sentencias que tardan más que un umbral, y
puedes leerlas con SQL.

```camussql
SHOW SLOW QUERIES;
SHOW SLOW QUERIES LIKE '%FROM orders%';
```

El log está desactivado por defecto, y su tamaño en memoria es limitado. Úsalo
para diagnosticar un nodo lento.

## Actívalo {#enable-it}

Configura el nodo.

```yaml
slow_query_log_enabled: true
slow_query_log_threshold_ms: 1000
slow_query_log_max_entries: 200
slow_query_log_max_sql_length: 4096
```

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `slow_query_log_enabled` | `false` | Activa o desactiva el log. |
| `slow_query_log_threshold_ms` | `1000` | Registra las sentencias que duran este tiempo o más. `0` registra todas las sentencias. |
| `slow_query_log_max_entries` | `200` | Las entradas que se conservan antes de que se sobrescriba la más antigua. |
| `slow_query_log_max_sql_length` | `4096` | Los caracteres del texto SQL que se guardan en cada entrada. |

`SHOW VARIABLES LIKE 'slow_query%'` muestra los valores del nodo que
inspeccionas.

Puedes activar el log en tiempo de ejecución, también en un nodo que se inició
con el log desactivado. `slow_query_log_enabled`, `slow_query_log_threshold_ms`
y `slow_query_log_max_sql_length` cambian con `SET CLUSTER SETTING`, a partir de
la siguiente sentencia. Un cambio de `slow_query_log_max_entries` necesita un
reinicio.

Para el costo total de las sentencias repetidas, también de las rápidas, usa las
[estadísticas de sentencias](/docs/statement-stats). Puedes activar las dos
funcionalidades por separado.

## Qué registra {#what-it-records}

Cada entrada tiene los datos que suelen explicar una sentencia lenta.

- `full_scan`: el plan leyó una tabla completa, y no usó un índice.
- `spilled`: un operador, como un ordenamiento o un hash join, escribió en
  disco.
- `rows_read` y `rows_returned`: una sentencia que lee muchas más filas de las
  que devuelve suele necesitar un índice mejor.
- `outcome` y `error_code`: si la sentencia terminó, y el código de un fallo.

Las filas más recientes aparecen primero.

| Columna | Tipo | Significado |
| --- | --- | --- |
| `seq` | `INT64` | El orden de registro en este nodo. Sigue aumentando después de que el buffer circular da la vuelta. |
| `started_at` | `STRING` | La hora de inicio de la sentencia, en UTC. |
| `duration_ms` | `FLOAT64` | La duración según el reloj de pared. |
| `database` | `STRING` | La base de datos de la sentencia. |
| `user` | `STRING` | El usuario autenticado, o `NULL` cuando la autenticación está desactivada. |
| `kind` | `STRING` | El tipo de sentencia, como `select` o `create_table`. |
| `rows_returned` | `INT64` | Las filas devueltas, o las filas afectadas por una escritura. |
| `rows_read` | `INT64` | Las filas leídas del almacenamiento antes de los filtros, en todas las partes del plan. Un join con nested loop cuenta otra vez cada lectura de su lado derecho. En un scan [distribuido](/docs/distributed-queries), las filas se cuentan cuando llegan al coordinador. Las filas que otro nodo leyó y no envió no se cuentan. |
| `full_scan` | `BOOL` | Si una parte de la sentencia leyó una tabla completa, también el lado derecho de un join. |
| `spilled` | `BOOL` | Si un operador bloqueante hizo spill a disco. |
| `outcome` | `STRING` | `completed`, `abandoned` o `failed`. |
| `error_code` | `STRING` | El código de error de una sentencia que falló. |
| `truncated` | `BOOL` | Si el SQL guardado se acortó. |
| `sql` | `STRING` | El texto de la sentencia, hasta `slow_query_log_max_sql_length`. Los literales de contraseña se reemplazan con `'***'`. |

## Lee el resultado {#read-the-result}

El ejemplo usa estos datos:

<details>
<summary>Datos de ejemplo para el ejemplo de esta página</summary>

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

Para ver entradas con una tabla pequeña, registra todas las sentencias con un
umbral de `0`. Después ejecuta dos búsquedas.

```camussql
SET CLUSTER SETTING slow_query_log_enabled = true;
SET CLUSTER SETTING slow_query_log_threshold_ms = 0;
SELECT id, total FROM orders WHERE status = 'pending';
SELECT id, total FROM orders WHERE customer_id = 7;
```

El resultado es ancho. En camus-cli, termina la sentencia con
[`\G`](/docs/camus-cli#vertical-output) para imprimir una columna en cada línea.

```camussql
SHOW SLOW QUERIES LIKE '%orders%'\G
```

```text
*************************** 1. row ***************************
          seq: 2
   started_at: 2026-11-18T21:52:37.566Z
  duration_ms: 0.7152
     database: docs_inspect
         user: null
         kind: select
rows_returned: 2
    rows_read: 2
    full_scan: False
      spilled: False
      outcome: completed
   error_code: null
    truncated: False
          sql: SELECT id, total FROM orders WHERE customer_id = 7
*************************** 2. row ***************************
          seq: 1
   started_at: 2026-11-18T21:52:37.547Z
  duration_ms: 1.0149
     database: docs_inspect
         user: null
         kind: select
rows_returned: 2
    rows_read: 6
    full_scan: True
      spilled: False
      outcome: completed
   error_code: null
    truncated: False
          sql: SELECT id, total FROM orders WHERE status = 'pending'
2 rows in set (00:00:00.0256024)
```

La búsqueda por `status` no tiene un índice. Leyó las seis filas para devolver
dos, y muestra `full_scan`. En una tabla grande, esto significa que la condición
necesita un índice. La búsqueda por `customer_id` usa `orders_customer_idx`, y
lee las filas que devuelve.

Una sentencia que lee las filas que devuelve, pero muestra `spilled`, tiene
otro problema: la memoria o un ordenamiento sin límite. Agrega un `LIMIT`, sube
el umbral de spill o inspecciona el plan con `EXPLAIN`.

Cuando termines, ejecuta `RESET CLUSTER SETTING slow_query_log_threshold_ms;`.
Después, el log registra solo las sentencias lentas.

`SHOW SLOW QUERIES` no se registra. Esto significa que un dashboard o un
cliente que consulta el log periódicamente no lo llena.

En `CREATE USER ... IDENTIFIED BY ...` y `ALTER USER ... IDENTIFIED BY ...`, el
literal de la contraseña se reemplaza con `'***'` antes de guardar la entrada.
Una contraseña que vinculas como parámetro no está en el texto de la sentencia.

## Dashboard {#dashboard}

La vista **Slow queries** del [dashboard del operador](/docs/operator-dashboard)
muestra las entradas recientes y resalta los scans completos y los spills. Se
actualiza cada 15 segundos mientras está abierta. Selecciona una entrada para
leer su SQL en el panel de detalles.

## Permisos y límites {#permissions-and-limits}

Con la autenticación activada, `SHOW SLOW QUERIES` necesita un superusuario. Las
filas tienen el texto SQL de otros usuarios, con sus literales. Esto significa
que los privilegios sobre tablas no pueden filtrar la salida de forma segura.

- Las entradas están en memoria, y un reinicio las borra.
- El resultado es local del nodo. En un clúster, inspecciona cada nodo.
- El buffer circular tiene un tamaño fijo. Si `seq` aumentó más que el tamaño
  del buffer entre dos lecturas, se sobrescribieron entradas.
- No es un log de auditoría. Las sentencias por debajo del umbral no se
  registran.

## Páginas relacionadas {#related-pages}

- [EXPLAIN](/docs/explain)
- [Planificación de consultas](/docs/query-planning)
- [Spill a disco](/docs/spill-to-disk)
- [Estadísticas del motor](/docs/engine-stats)
- [Configuración](/docs/configuration)
