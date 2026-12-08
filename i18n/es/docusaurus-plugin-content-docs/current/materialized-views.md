---
sidebar_position: 2.8
description: "Las vistas materializadas de CamusDB guardan las filas de una consulta y responden las lecturas desde esa copia hasta que las refrescas. Las lecturas son más rápidas, y los resultados están tan al día como el último refresh."
translation_source: d95fb276e1ccdd2324e3fd544e0e41c9ca8309ba
---

# Vistas materializadas

Una vista materializada guarda el resultado de una consulta. Las lecturas usan
las filas guardadas, y las refrescas cuando quieres datos más nuevos. Usa una
cuando una consulta es costosa, como un agregado grande o un join amplio, y los
lectores pueden aceptar resultados del último refresh.

Una [vista](/docs/views) ejecuta su consulta en cada lectura y no guarda filas.
Una vista materializada ejecuta la consulta una vez por refresh:

- El costo de una lectura no crece con la tabla base. A medida que `orders`
  crece, el refresh tarda más, pero las lecturas de la vista materializada no se
  vuelven más lentas.
- Puedes indexar y analizar las filas guardadas como las de una tabla.
- Un refresh no bloquea a los lectores. Ven las filas anteriores hasta que las
  nuevas están completas.
- Todas las lecturas entre dos refreshes ven los mismos datos. Esto ayuda en los
  dashboards, donde varios paneles deberían coincidir.

Los ejemplos de esta página usan los siguientes datos:

<details>
<summary>Datos de muestra para los ejemplos de esta página</summary>

```camussql
CREATE TABLE orders (
  id INT64 PRIMARY KEY NOT NULL,
  customer STRING NOT NULL,
  total FLOAT64 NOT NULL,
  status STRING NOT NULL
);
INSERT INTO orders (id, customer, total, status) VALUES
  (1, 'acme', 1250.00, 'open'),
  (2, 'acme', 300.00, 'open'),
  (3, 'globex', 480.00, 'open'),
  (4, 'globex', 99.00, 'closed'),
  (5, 'initech', 2100.00, 'closed'),
  (6, 'initech', 75.50, 'open');
```

</details>

## Ejemplo rápido {#quick-example}

Crea una vista materializada con un índice, y después léela:

```camussql
CREATE MATERIALIZED VIEW customer_totals AS
  SELECT customer, SUM(total) AS total_spent, COUNT(*) AS orders_placed
  FROM orders
  GROUP BY customer;

CREATE INDEX customer_totals_customer ON customer_totals (customer);

SELECT total_spent FROM customer_totals WHERE customer = 'acme';
```

```text
┌─────────────┐
│ total_spent │
├─────────────┤
│ 1550        │
└─────────────┘
1 rows in set (00:00:00.0043153)
```

Un pedido nuevo no cambia las filas guardadas:

```camussql
INSERT INTO orders (id, customer, total, status) VALUES (7, 'acme', 200.00, 'open');

SELECT total_spent FROM customer_totals WHERE customer = 'acme';  -- todavía 1550
```

Refresca la vista materializada para leer los datos nuevos. Puedes ejecutar
`REFRESH` desde una tarea programada o después de una carga masiva:

```camussql
REFRESH MATERIALIZED VIEW customer_totals;

SELECT total_spent FROM customer_totals WHERE customer = 'acme';
```

```text
┌─────────────┐
│ total_spent │
├─────────────┤
│ 1750        │
└─────────────┘
1 rows in set (00:00:00.0292826)
```

Una vista materializada también puede combinar consultas con `UNION`,
`INTERSECT` o `EXCEPT`. Los dos lados cuentan como dependencias, y sus columnas
quedan fijas al crear la vista. Para más información, consulta
[las operaciones de conjuntos en las vistas](/docs/sql-queries#views).

## Elige una vista, una vista materializada o una copia de tabla {#choose-a-view-a-materialized-view-or-a-table-copy}

| | Lecturas | Frescura | Almacenamiento | Se puede indexar |
| --- | --- | --- | --- | --- |
| Una [vista](/docs/views) | Ejecuta la consulta | Siempre al día | Ninguno | No |
| Una vista materializada | Lee las filas guardadas | La del último `REFRESH` | Una copia completa | Sí |
| Un [`CREATE TABLE ... AS SELECT`](/docs/insert-select-and-ctas) | Lee las filas guardadas | Fija desde la creación | Una copia completa | Sí |

Usa una vista cuando la consulta es barata o la respuesta debe estar al día.

Usa una vista materializada cuando la consulta es costosa y se acepta una
respuesta de antigüedad conocida.

Usa `CREATE TABLE ... AS SELECT` para una copia que haces una sola vez. El
resultado es una tabla normal que no está vinculada a la consulta que la llenó.

## Úsala como una tabla de solo lectura {#use-it-like-a-read-only-table}

Una vista materializada se guarda como una tabla. Además del índice del ejemplo
rápido, puedes analizarla y agregarle un comentario. `COMMENT ON TABLE` también
funciona en una vista materializada:

```camussql
ANALYZE TABLE customer_totals;
COMMENT ON MATERIALIZED VIEW customer_totals IS 'nightly rollup';
```

```camussql
SHOW COLUMNS FROM customer_totals;
```

```text
┌───────────────┬─────────┬──────┬─────┬──────────┬───────┐
│ Field         │ Type    │ Null │ Key │ Default  │ Extra │
├───────────────┼─────────┼──────┼─────┼──────────┼───────┤
│ id            │ OID     │ NO   │ PRI │ gen_id() │       │
│ customer      │ STRING  │ YES  │     │ NULL     │       │
│ total_spent   │ FLOAT64 │ YES  │     │ NULL     │       │
│ orders_placed │ INT64   │ YES  │     │ NULL     │       │
└───────────────┴─────────┴──────┴─────┴──────────┴───────┘
4 rows in set (00:00:00.0004396)
```

CamusDB agrega la columna `id` como una clave primaria generada. `SELECT *` la
incluye.

Los índices se conservan entre refreshes. Las siguientes funcionalidades manejan
una vista materializada como una tabla:

- El backup y la recuperación a un punto en el tiempo.
- Las [ramas de base de datos](/docs/database-branching).
- El [TTL](/docs/row-level-ttl).
- La [caché de resultados de consultas](/docs/query-result-cache).

Después de un refresh, el planificador usa los nuevos conteos de filas y de
entradas de índice. Los histogramas de un `ANALYZE` anterior describen las filas
anteriores, y el refresh los elimina. El
[ANALYZE automático](/docs/automatic-analyze) los reconstruye para una vista con
al menos 624 filas, con los ajustes por defecto. Para una vista más pequeña,
ejecuta `ANALYZE TABLE` después del refresh.
[`SHOW STATISTICS FOR <view>`](/docs/show-statistics) muestra las estadísticas
de las filas actuales.

Las escrituras en una vista materializada devuelven un error:

```camussql
INSERT INTO customer_totals (customer, total_spent) VALUES ('acme', 1);
```

```text
CamusException (CADB0525): 'customer_totals' is a materialized view and cannot be written to directly; its contents come from its defining query. Use REFRESH MATERIALIZED VIEW to update them, or write to the underlying table.
```

## Las columnas quedan fijas al crear la vista {#the-shape-is-fixed-at-creation}

CamusDB obtiene las columnas a partir de la consulta cuando creas la vista
materializada. Un refresh usa las mismas columnas. Una columna que se agrega
después a una tabla base no aparece en la vista materializada. Las vistas siguen
la misma regla.

Cada columna de salida necesita un nombre, como en
[`CREATE TABLE ... AS SELECT`](/docs/insert-select-and-ctas). Para darles otros
nombres a las columnas guardadas, lístalos después del nombre de la vista:

```camussql
CREATE MATERIALIZED VIEW open_orders (order_id, amount) AS
  SELECT id, total FROM orders WHERE status = 'open';
```

Las columnas guardadas son `order_id` y `amount`, más el `id` generado.

Otras reglas para el cuerpo:

- El cuerpo puede leer una vista.
- Una columna de subconsulta escalar tiene su tipo declarado, aunque la
  subconsulta no devuelva ningún valor.
- Las comprobaciones de nombres al crear la vista no ejecutan la consulta. La
  consulta se ejecuta cuando se guardan las filas, salvo que uses
  `WITH NO DATA`.
- Con datos, que es el valor por defecto, las filas se cargan en un
  almacenamiento que las otras sesiones no pueden ver. La vista materializada
  aparece en un solo cambio de esquema cuando termina la carga. Si la carga
  falla, por ejemplo por una división por cero, la sentencia devuelve el error, y
  la vista materializada no existe.

## Crea una vista materializada antes de llenarla {#create-a-materialized-view-before-you-fill-it}

`WITH NO DATA` crea la vista materializada y no ejecuta la consulta. Las lecturas
fallan hasta el primer refresh. Esto significa que un `REFRESH` olvidado devuelve
un error, y los lectores no reciben un resultado vacío por equivocación:

```camussql
CREATE MATERIALIZED VIEW customer_totals AS SELECT ... WITH NO DATA;

SELECT * FROM customer_totals;
```

```text
CamusException (CADB0531): Materialized view 'customer_totals' has not been populated. Run REFRESH MATERIALIZED VIEW customer_totals before querying it.
```

```camussql
REFRESH MATERIALIZED VIEW customer_totals;   -- ahora se puede leer
```

`REFRESH MATERIALIZED VIEW ... WITH NO DATA` vacía una vista materializada y la
devuelve a este estado. Úsalo para vaciar una vista materializada. `TRUNCATE` en
una vista materializada devuelve el error `CADB0525`.

## Los refreshes no bloquean a los lectores {#a-refresh-never-blocks-readers}

Un refresh construye una tabla nueva con las filas nuevas. Después mueve el
nombre de la vista materializada a la tabla nueva en un solo cambio de esquema
atómico:

- Una lectura que empezó antes del cambio continúa con las filas anteriores.
- Una lectura que empieza después del cambio ve las filas nuevas completas.

Ningún lector espera, y ningún lector de ningún nodo del clúster ve un resultado
construido a medias.

```mermaid
sequenceDiagram
    participant A as Lector en curso
    participant R as REFRESH
    participant M as customer_totals
    participant B as Lector posterior
    A->>M: Lee el contenido anterior en su snapshot
    R->>R: Construye y llena una relación nueva
    R->>M: Mueve el nombre a la relación nueva<br/>en un solo cambio de esquema atómico
    A->>M: Continúa con el contenido anterior
    B->>M: Lee el contenido nuevo, completo
```

Otras garantías de un refresh:

- La reconstrucción lee sus tablas de origen en un solo snapshot. El resultado
  coincide con un estado que la base de datos tuvo en un momento dado, sin
  importar cuánto tarde la reconstrucción.
- La reconstrucción escribe en transacciones de
  `materialized_view_refresh_chunk_rows` filas. Esto permite que una vista
  materializada crezca más allá del límite de mutaciones por transacción.
  Consulta [Límites de las transacciones](/docs/transaction-limits).
- Si un refresh falla, la vista materializada no cambia. La reconstrucción
  parcial se descarta.

`SHOW ORPHAN TABLES` lista las tablas eliminadas recuperables y el contenido que
retiró un `TRUNCATE`. Los refreshes reemplazan filas derivadas, que no se
muestran en esa lista.

`REFRESH MATERIALIZED VIEW ... CONCURRENTLY` devuelve el error `CADB0533`. En
PostgreSQL, `CONCURRENTLY` permite que los lectores continúen durante un refresh,
y un refresh de CamusDB ya funciona así. `CONCURRENTLY` en PostgreSQL también
escribe solo las filas que cambiaron. CamusDB no implementa eso.

## Un refresh a la vez {#one-refresh-at-a-time}

Solo se puede ejecutar un refresh de una vista materializada a la vez en el
clúster. Un segundo `REFRESH` devuelve el error `CADB0532`, en cualquier nodo.

Un refresh puede detenerse a la mitad si el proceso se cae o el nodo pierde su
[liderazgo](/docs/concepts#leader) (su función de nodo coordinador). Un proceso
en segundo plano reinicia entonces el refresh desde el principio. Solo un nodo
puede hacerse cargo del refresh, y
`materialized_view_refresh_takeover_attempts` limita el número de reinicios.

Los lectores ven las filas anteriores hasta que se completa un reinicio. Si se
agotan los intentos, la vista materializada no se actualiza, y CamusDB escribe en
el log un error que la nombra. Ejecuta `REFRESH` para intentarlo de nuevo.

## Dependencias y ciclo de vida {#dependencies-and-lifecycle}

```camussql
ALTER MATERIALIZED VIEW customer_totals RENAME TO totals_by_customer;
DROP MATERIALIZED VIEW totals_by_customer;
DROP MATERIALIZED VIEW IF EXISTS totals_by_customer CASCADE;
```

- Una vista puede leer una vista materializada. Entonces, eliminar la vista
  materializada necesita `CASCADE`, que también elimina la vista. Las tablas
  están protegidas de la misma forma. `DROP TABLE` no admite `CASCADE`, así que
  elimina primero las vistas dependientes.
- Un cambio de nombre no afecta a las vistas que leen la vista materializada.
  Consulta [Cambia el nombre de tablas y columnas](/docs/views#a-rename-is-transparent).
- Las tablas y las vistas, incluidas las vistas materializadas, comparten un solo
  espacio de nombres. Una tabla no puede tener el mismo nombre que una vista
  materializada.
- Usa `DROP MATERIALIZED VIEW` para eliminar una vista materializada. `DROP TABLE`
  devuelve un error que nombra la sentencia correcta.
- Un [`TRUNCATE`](/docs/truncate-table) de una tabla base deja desactualizada una
  vista materializada dependiente, como cualquier otra escritura en esa tabla.
  Consulta [Vistas dependientes](/docs/truncate-table#a-dependent-view).

Una lectura de una vista materializada comprueba los privilegios de quien llama,
como en una tabla. Esto es diferente de una vista, que lee sus tablas con los
privilegios de su propietario.

## Inspecciona las vistas materializadas {#inspect-materialized-views}

```camussql
SHOW MATERIALIZED VIEWS;
```

```text
┌────────────────────┬───────────┬────────────────────────┬────────────────┐
│ materialized_views │ populated │ refreshed_at           │ comment        │
├────────────────────┼───────────┼────────────────────────┼────────────────┤
│ customer_totals    │ True      │ HLC(1:1795038630137:7) │ nightly rollup │
└────────────────────┴───────────┴────────────────────────┴────────────────┘
1 rows in set (00:00:00.0011032)
```

`populated` muestra si la vista materializada tiene datos. `refreshed_at` muestra
el snapshot del último refresh como un timestamp del
[reloj lógico híbrido](/docs/distributed-transactions) (HLC). Una vista
materializada que se creó `WITH NO DATA` muestra `False` y un `refreshed_at`
vacío hasta su primer refresh.

```camussql
SHOW MATERIALIZED VIEWS LIKE 'cust%';
SHOW CREATE MATERIALIZED VIEW customer_totals;
SHOW COLUMNS FROM customer_totals;
SHOW INDEXES FROM customer_totals;
```

`SHOW TABLES` lista solo tablas.

`SHOW CREATE MATERIALIZED VIEW` imprime `WITH NO DATA` para una vista
materializada que no está poblada. Su salida vuelve a crear la misma vista
materializada sin poblar.

## En un clúster {#in-a-cluster}

En un clúster, puedes enviar el DDL de las vistas materializadas y
`REFRESH MATERIALIZED VIEW` a cualquier nodo. El nodo que recibe la sentencia se
encarga de la reconstrucción. El líder del esquema publica el cambio. Consulta
[Cambios de esquema distribuidos](/docs/distributed-schema#how-a-schema-change-flows).

## Configuración {#configuration}

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `materialized_view_refresh_chunk_rows` | `10000` | Las filas que CamusDB escribe por transacción durante una reconstrucción. Mantenlo muy por debajo de `max_mutations_per_transaction`. |
| `materialized_view_refresh_enabled` | `true` | Defínelo como `false` para rechazar los refreshes en un nodo que no debe ejecutar trabajo masivo. `WITH NO DATA` se permite con cualquiera de los dos valores. |
| `materialized_view_refresh_takeover_attempts` | `3` | Cuántas veces reinicia CamusDB un refresh interrumpido por una caída o un cambio de liderazgo. Con `0`, no reinicia ninguno y solo libera el almacenamiento abandonado. |
| `materialized_view_refresh_hold_lease_ms` | `300000` | Cuánto tiempo puede retener un refresh su snapshot de origen antes de tener que renovar el lease. Mínimo `5000` ms. |

Estos ajustes aparecen en [`SHOW VARIABLES`](/docs/show-variables).

## Todavía no implementado {#not-implemented-yet}

- El refresh incremental (`REFRESH MATERIALIZED VIEW ... CONCURRENTLY`). Consulta
  [Los refreshes no bloquean a los lectores](#a-refresh-never-blocks-readers).
- La reanudación de un refresh interrumpido desde donde se detuvo. El nodo que se
  hace cargo lo reinicia desde el principio. Consulta
  [Un refresh a la vez](#one-refresh-at-a-time).

## Páginas relacionadas {#related-pages}

- [Vistas](/docs/views), para las vistas normales y las reglas que comparten los
  dos tipos.
- [Copiar resultados de consultas](/docs/insert-select-and-ctas), para las copias
  que haces una sola vez.
- [Códigos de error](/docs/error-codes), para los códigos de esta página.
