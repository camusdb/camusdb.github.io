---
sidebar_position: 2.7
translation_source: 8d62e5c6731328c7e2dc36c75f172e5b7c1bbecf
---

# Vistas

Una vista es una consulta guardada que lees como una tabla. Define un join o un
filtro una vez, y todas las consultas que leen la vista usan la misma lógica.
Las vistas también te permiten:

- Darle a un usuario acceso a filas y columnas seleccionadas de una tabla. El
  usuario no necesita un privilegio sobre la tabla.
- Cambiar el nombre de tablas y columnas. Las consultas que leen la vista
  siguen funcionando.

Una vista no guarda filas. Cada lectura ejecuta la consulta de la vista sobre
los datos actuales, y el resultado siempre está al día. Para calcular un
resultado una vez y leerlo muchas veces, usa una
[vista materializada](/docs/materialized-views).

La sintaxis sigue la de PostgreSQL. Las diferencias se listan en
[Diferencias con PostgreSQL](#differences-from-postgresql).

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
CREATE TABLE customers (
  name STRING PRIMARY KEY NOT NULL,
  region STRING NOT NULL
);
INSERT INTO customers (name, region) VALUES
  ('acme', 'EU'),
  ('globex', 'US'),
  ('initech', 'APAC');
CREATE TABLE archived_orders (
  id INT64 PRIMARY KEY NOT NULL,
  customer STRING NOT NULL
);
```

</details>

## Ejemplo rápido {#quick-example}

Crea una vista para los pedidos abiertos y léela como una tabla:

```camussql
CREATE VIEW open_orders AS
  SELECT id, customer, total
  FROM orders
  WHERE status = 'open';

SELECT customer, SUM(total) AS outstanding
FROM open_orders
GROUP BY customer;
```

```text
┌──────────┬─────────────┐
│ customer │ outstanding │
├──────────┼─────────────┤
│ acme     │ 1550        │
│ globex   │ 480         │
│ initech  │ 75.5        │
└──────────┴─────────────┘
3 rows in set (00:00:00.0264609)
```

Puedes hacer un join con una vista, y otras vistas pueden leerla:

```camussql
SELECT o.id, c.region
FROM open_orders o
INNER JOIN customers c ON o.customer = c.name;

CREATE VIEW large_open_orders AS
  SELECT id, customer FROM open_orders WHERE total > 1000;
```

Para darles otros nombres a las columnas de la vista, lístalos después del
nombre de la vista:

```camussql
CREATE VIEW order_summary (order_id, who, amount) AS
  SELECT id, customer, total FROM orders;
```

## Cómo lee CamusDB una vista {#how-camusdb-reads-a-view}

Antes de planificar una sentencia, CamusDB reemplaza cada referencia a una vista
por la consulta de la vista, como una subconsulta en la cláusula `FROM`. Una
consulta sobre una vista se planifica y se ejecuta como la misma consulta
escrita a mano. Usa el mismo optimizador y los mismos índices. También puede
hacer [spill a disco](/docs/spill-to-disk) y toma los mismos locks serializables
sobre los rangos de las tablas que lee.

Esto afecta a dos herramientas de diagnóstico:

- [`EXPLAIN`](/docs/explain) muestra la consulta expandida. Un plan no contiene
  un nodo de scan de vista.
- Una vista no tiene estadísticas. Los planes usan las estadísticas de las
  tablas que lee la vista. [`SHOW STATISTICS`](/docs/show-statistics) sobre una
  vista te remite a esas tablas.

Una referencia a una vista usa el nombre de la vista como su alias por defecto.
Un alias explícito lo reemplaza:

```camussql
SELECT open_orders.customer FROM open_orders;
SELECT o.customer FROM open_orders o;
```

Una vista puede ser el origen de `CREATE TABLE ... AS` o de `INSERT ... SELECT`,
y una vista materializada puede leerla. Las columnas de destino reciben los
tipos de salida de la consulta de la vista:

```camussql
CREATE TABLE open_copy AS SELECT id, customer FROM open_orders;

INSERT INTO archived_orders (id, customer)
SELECT id, customer FROM open_orders;
```

Para más información, consulta [Copiar resultados de consultas](/docs/insert-select-and-ctas).

También puedes escribir a través de una vista simple. Consulta
[Escribe a través de una vista](#write-through-a-view).

## Escribe a través de una vista {#write-through-a-view}

Las sentencias DML pueden tener como destino una vista cuyo cuerpo lee una
tabla, como en PostgreSQL. CamusDB reescribe la sentencia como la misma
sentencia sobre la tabla. Esto significa que la escritura se ejecuta en tu
transacción, con los locks y las restricciones de la tabla:

```camussql
CREATE VIEW acme_orders AS
  SELECT id, customer, total FROM orders WHERE customer = 'acme';

INSERT INTO acme_orders (id, customer, total) VALUES (10, 'acme', 5);
UPDATE acme_orders SET total = total + 1 WHERE TRUE;   -- solo las filas de acme
DELETE FROM acme_orders WHERE total < 20;              -- solo las filas de acme
```

Un `UPDATE` o un `DELETE` cambia solo las filas que muestra la vista. El `WHERE`
del cuerpo se agrega a la sentencia. En un `INSERT`, una columna que la vista
no expone recibe su valor por defecto. Una sentencia no puede nombrar esa
columna: `DELETE FROM acme_orders WHERE status = 'closed'` devuelve `CADB0404`.
De lo contrario, el número de filas afectadas podría revelar los valores de una
columna oculta. `RETURNING` funciona, con las columnas de la vista.

Si la vista no tiene una opción de comprobación (*check option*), un `INSERT`
puede escribir una fila que la vista no muestra, por ejemplo una fila con
`customer = 'globex'`. Para evitarlo, usa
[`WITH CHECK OPTION`](#with-check-option).

### Vistas a través de las que puedes escribir {#which-views-you-can-write-through}

Puedes escribir a través de una vista si su cuerpo lee exactamente una tabla, o
una vista a través de la que puedes escribir. Además, el cuerpo no puede tener
nada de lo siguiente:

- Agrupación, como un agregado o `GROUP BY`. Tampoco se permite una función de
  ventana.
- `DISTINCT`, `LIMIT` u `OFFSET`.
- Una operación de conjuntos, como `UNION`.
- Una subconsulta en su `WHERE`.

Una escritura en otra vista devuelve `CADB0525`, y el mensaje nombra la regla
que la vista no cumple. CamusDB no tiene reglas ni triggers `INSTEAD OF`. Esto
significa que una vista así es de solo lectura. Tampoco se puede escribir en una
vista materializada ni en una vista sobre una vista materializada.

Una columna de salida que es una columna de la tabla se puede escribir. Otra
columna de salida es calculada. Puedes leerla, también en un `WHERE`, pero una
escritura en ella devuelve `CADB0526`:

```camussql
CREATE VIEW doubled AS SELECT id, total, total * 2 AS twice FROM orders;
UPDATE doubled SET total = 1 WHERE twice = 60;   -- OK
UPDATE doubled SET twice = 1 WHERE id = 1;       -- CADB0526
```

Los upserts, como `INSERT ... ON CONFLICT`, no pueden tener como destino una
vista. Las escrituras con join, como `UPDATE ... FROM`, tampoco pueden tener
como destino una vista. Devuelven `CADB0533`. Escribe en la tabla.

### WITH CHECK OPTION {#with-check-option}

Con una opción de comprobación, una fila que se escribe a través de la vista
debe ser una fila que la vista muestra. De lo contrario, la sentencia devuelve
`CADB0527` y no escribe filas:

```camussql
CREATE VIEW acme_only AS
  SELECT id, customer, total FROM orders WHERE customer = 'acme'
  WITH CHECK OPTION;

INSERT INTO acme_only (id, customer, total) VALUES (11, 'globex', 1);
-- CADB0527: new row violates check option for view "acme_only"
```

La vista no muestra una fila cuya condición es `NULL`, y esa fila también
falla. Ten en cuenta que una restricción `CHECK` deja pasar un resultado `NULL`.

| Forma | Comprueba |
| --- | --- |
| `WITH CHECK OPTION` o `WITH CASCADED CHECK OPTION` | La condición de esta vista y la de cada vista que está debajo de ella. |
| `WITH LOCAL CHECK OPTION` | La condición de esta vista. Debajo de ella, solo las vistas que tienen una opción de comprobación. |

Al crear la vista, `WITH CHECK OPTION` comprueba si la consulta de la vista es
actualizable. Si la consulta lee otra vista, esa vista subyacente se comprueba
en el momento de la escritura. Por ejemplo, una escritura a través de una vista
sobre una vista de agregados devuelve `CADB0525`. Reemplazar una vista
subyacente por una vista de agregados puede causar el mismo error.

### Privilegios para las escrituras {#privileges-for-writes}

Necesitas el privilegio de escritura de la sentencia sobre la vista, por ejemplo
`INSERT`. No necesitas un privilegio sobre la tabla. El propietario de la vista
necesita ese privilegio sobre la tabla, y también `SELECT` para `UPDATE` y
`DELETE`, como para una lectura. Si el propietario no lo tiene, la escritura
devuelve `CADB0517`. El mensaje nombra al propietario. Una subconsulta que
escribes en la sentencia lee sus tablas con tus privilegios.

## Lo que puede contener el cuerpo de una vista {#what-a-view-body-can-contain}

La consulta de la definición de una vista se llama el cuerpo de la vista. Las
subconsultas de la cláusula `WHERE` del cuerpo siguen las mismas reglas que en
una consulta de nivel superior. Esto incluye las subconsultas correlacionadas y
`EXISTS`. Las subconsultas leen sus tablas con los privilegios del propietario
de la vista, como el resto del cuerpo.

### Operaciones de conjuntos {#set-operations}

Un cuerpo puede combinar consultas con `UNION`, `INTERSECT` y `EXCEPT`,
incluidas las variantes `ALL`:

```camussql
CREATE VIEW order_customers AS
SELECT customer FROM orders
UNION
SELECT customer FROM archived_orders;
```

- Los nombres de las columnas de salida vienen de la consulta de más a la
  izquierda.
- El `*` de cada consulta se expande cuando creas la vista.
- La vista depende de las tablas y las columnas de los dos lados.
- Una operación de conjuntos en una subconsulta del cuerpo debe listar sus
  columnas. Ahí no se permite `*`.

Para las reglas de nombres y de agrupación, consulta
[operaciones de conjuntos](/docs/sql-queries#views).

### Consultas WITH {#cte-bodies}

Las vistas y las vistas materializadas aceptan
[consultas `WITH`](/docs/sql-queries#with-queries), también llamadas
expresiones de tabla comunes (CTE). El cuerpo guardado reemplaza cada referencia
a una CTE por una subconsulta, y `SHOW CREATE VIEW` muestra esas subconsultas.

Ten en cuenta que cada referencia a una CTE en el cuerpo de una vista se calcula
por separado. La reutilización de una CTE que se calcula una vez en una consulta
de nivel superior no se aplica en una vista.

Una CTE recursiva se guarda con su cláusula `WITH RECURSIVE`, envuelta en una
subconsulta.
`SHOW CREATE VIEW` imprime esa forma, y la salida se puede volver a analizar.

## Comprobaciones al crear una vista {#checks-when-you-create-a-view}

Cuando ejecutas `CREATE VIEW`, CamusDB resuelve cada nombre del cuerpo. Un error aparece cuando creas la vista, antes de que alguien la lea:

```camussql
CREATE VIEW v AS SELECT id FROM no_such_table;
-- CADB0011: table 'no_such_table' does not exist
```

CamusDB no ejecuta el cuerpo al crear la vista. Por ejemplo,
`CREATE VIEW deferred AS SELECT (SELECT 1 / 0) AS x` se ejecuta sin errores, y
el error aparece cuando lees la vista. Los nombres desconocidos y los errores de
tipo conocidos fallan al crear la vista.

### Dale un nombre a cada columna de salida {#name-each-output-column}

Cada expresión de la lista del select necesita un nombre:

```camussql
CREATE VIEW v AS SELECT total + 1 FROM orders;
```

```text
CamusException (CADB0400): Column 1 of the view body is an expression with no name; add an alias (AS <name>)
```

```camussql
CREATE VIEW v AS SELECT total + 1 AS total_plus_one FROM orders;  -- OK
```

PostgreSQL nombra esa columna `?column?`. CamusDB exige un alias.

### `SELECT *` se expande al crear la vista {#select-star}

Como PostgreSQL, CamusDB fija las columnas de una vista cuando la creas. Una
columna que se agrega después a la tabla base no aparece en la vista:

```camussql
CREATE VIEW all_orders AS SELECT * FROM orders;   -- orders tiene 4 columnas
ALTER TABLE orders ADD COLUMN note STRING(64);

SELECT * FROM all_orders;                          -- todavía 4 columnas
```

```text
┌────┬──────────┬───────┬────────┐
│ id │ customer │ total │ status │
├────┼──────────┼───────┼────────┤
│ 1  │ acme     │ 1250  │ open   │
│ 2  │ acme     │ 300   │ open   │
│ 3  │ globex   │ 480   │ open   │
│ 4  │ globex   │ 99    │ closed │
│ 5  │ initech  │ 2100  │ closed │
│ 6  │ initech  │ 75.5  │ open   │
└────┴──────────┴───────┴────────┘
6 rows in set (00:00:00.0282012)
```

Para agregar la columna nueva, ejecuta `CREATE OR REPLACE VIEW` con el mismo
cuerpo. El `*` se expande de nuevo, y `note` pasa a ser la última columna de la
vista.

Un cuerpo no puede combinar `*` con otras columnas, como en
`SELECT *, total FROM orders`. Esa sentencia devuelve el error `CADB0400`.

### No permitido en el cuerpo de una vista {#not-allowed-in-a-view-body}

| No permitido | Motivo |
| --- | --- |
| `AS OF SYSTEM TIME` | Un timestamp fijo ataría la vista a un solo momento. Un tiempo relativo como `'-2h'` daría resultados diferentes a lectores en momentos diferentes. Para una copia de un momento dado, usa `CREATE TABLE ... AS SELECT ... AS OF SYSTEM TIME`. |
| Hints de índice | Un hint guardado puede durar más que las estadísticas que lo justificaron. |
| Hints de caché | Las vistas no pueden usar la caché de resultados. Consulta [Las vistas y la caché de resultados](#views-and-the-result-cache). |

Un hint de índice en una referencia a una vista también es un error, porque una
vista no tiene índices.

## Reemplaza una vista {#replace-a-view}

`CREATE OR REPLACE VIEW` puede cambiar el cuerpo y agregar columnas al final.
Debe conservar los nombres, los tipos y el orden de las columnas existentes:

```camussql
CREATE VIEW v AS SELECT id, customer FROM orders;

CREATE OR REPLACE VIEW v AS SELECT id, customer, total FROM orders;  -- OK
CREATE OR REPLACE VIEW v AS SELECT id FROM orders;                   -- CADB0529
CREATE OR REPLACE VIEW v AS SELECT id, status FROM orders;           -- CADB0529
```

Otras vistas y los clientes dependen de las columnas existentes. Si un reemplazo
las cambiara sin avisar, esos lectores podrían devolver datos incorrectos sin
generar ningún error.

Para cambiar las columnas, elimina la vista y vuelve a crearla. La eliminación
falla mientras otras vistas dependen de ella, y el error las lista.

Un cambio en el cuerpo surte efecto en la siguiente lectura:

```camussql
CREATE OR REPLACE VIEW v AS
  SELECT id, customer, total FROM orders WHERE status = 'closed';
```

## Cambia el nombre de una vista {#rename-a-view}

```camussql
ALTER VIEW open_orders RENAME TO active_orders;
```

Las vistas que leen la vista siguen funcionando después del cambio de nombre.

## Cambios de esquema debajo de una vista {#schema-changes-under-a-view}

Una vista sigue las tablas y las columnas que lee por su ID interno. Esto
significa que los cambios de nombre no afectan a la vista, y que una eliminación
que rompería la vista falla.

### Cambia el nombre de tablas y columnas {#a-rename-is-transparent}

```camussql
CREATE VIEW open_orders AS
  SELECT id, customer, total FROM orders WHERE status = 'open';

ALTER TABLE orders RENAME TO sales;
ALTER TABLE sales RENAME COLUMN total TO amount;

SELECT id, total FROM open_orders;   -- funciona, y la columna todavía se llama total
```

`SHOW CREATE VIEW` imprime los nombres actuales:

```camussql
SHOW CREATE VIEW open_orders;
-- CREATE VIEW `open_orders` AS SELECT id, customer, amount AS total FROM sales AS orders WHERE status = 'open'
```

La tabla a la que le cambiaste el nombre aparece con su nombre original como
alias (`sales AS
orders`). Las referencias a columnas calificadas del cuerpo usan ese alias, y
el alias no cambia. Una columna a la que le cambiaste el nombre se imprime con
su nombre de salida como alias (`amount AS total`). Cuando un nombre no cambió,
no se imprime ningún alias.

El cambio de nombre de una columna falla en dos casos:

1. La vista se creó con una versión de CamusDB que no seguía las columnas por
   ID.
2. Una cláusula `ORDER BY`, `GROUP BY` o `HAVING` del cuerpo usa un nombre que
   coincide con una de las columnas de salida de la vista. Estas cláusulas
   pueden hacer referencia a una columna de salida o a una columna base, y
   CamusDB no adivina a cuál te referías.

### Elimina una tabla, una vista o una columna {#drop-a-table-view-or-column}

Una eliminación falla si una vista depende del objeto:

```camussql
CREATE VIEW inner_v AS SELECT id, total FROM orders;
CREATE VIEW outer_v AS SELECT id FROM inner_v WHERE total > 10;

DROP VIEW inner_v;
```

```text
CamusException (CADB0530): Cannot drop view 'inner_v' because other objects depend on it: outer_v. Use DROP VIEW ... CASCADE to drop them too.
```

```camussql
DROP VIEW inner_v CASCADE;   -- también elimina outer_v
```

Las tablas y las columnas están protegidas de la misma forma:

```camussql
DROP TABLE orders;
-- CADB0530: Cannot drop table 'orders' because other objects depend on it: open_orders. Drop them first.

ALTER TABLE orders DROP COLUMN total;
-- CADB0530: Cannot drop column 'total' of table 'orders' because other objects
--           depend on it: open_orders. Drop or replace them first.
```

`DROP TABLE` y `DROP COLUMN` no admiten `CASCADE`. Primero elimina o reemplaza
las vistas dependientes.

Una columna cuenta como dependencia aunque el cuerpo la use solo en una cláusula
`WHERE` o en una subconsulta. El cuerpo de una vista materializada protege las
columnas que lee en cada refresh.

Ten en cuenta que la comprobación puede pasar por alto una referencia a una
columna que CamusDB no puede asociar con exactamente una tabla. Una vista con
una referencia así no bloquea la eliminación de la columna.

### Ciclos {#cycles}

Una vista no puede depender de sí misma. CamusDB busca ciclos cuando ejecutas
`CREATE VIEW` o `CREATE OR REPLACE VIEW`:

```camussql
CREATE VIEW a AS SELECT id FROM b;
CREATE OR REPLACE VIEW b AS SELECT id FROM a;
-- CADB0528: infinite recursion detected in the definition of view 'b'
```

[`max_view_expansion_depth`](#configuration) también limita la profundidad con
la que se pueden anidar las vistas.

### Límites de tamaño {#size-limits}

La profundidad de anidamiento no limita el tamaño al que se expande una vista.
Por ejemplo, cuando cada una de diez vistas lee dos veces la vista que está
debajo de ella, una lectura de la vista superior expande 1024 copias de la vista
inferior. Varios límites acotan este trabajo:

- Las tablas del cuerpo de una vista cuentan para
  [`max_tables_per_statement`](/docs/settings-reference) (64 por defecto). Una
  sentencia que supera el límite devuelve `CADB0564`. Con los valores por
  defecto, este límite suele detener primero una cadena así.
- `max_view_expanded_relations` y `max_view_expanded_nodes` limitan la
  expansión de una sentencia. `CREATE VIEW` expande las vistas de su cuerpo con
  los mismos límites. Una escritura a través de una vista también cuenta para
  `max_view_expanded_nodes`.
- En el `CREATE`, también se limita el tamaño de una definición, por ejemplo sus
  columnas de salida.

Los límites de las vistas devuelven `CADB0563`, y el mensaje nombra el ajuste.
Consulta [Configuración](#configuration).

### Prefijos de nombre reservados {#reserved-name-prefixes}

Los nombres de las tablas y de las vistas, incluidas las vistas materializadas,
no pueden empezar con `__camus_rel_`.
Los nombres de las columnas no pueden empezar con `__camus_col_`. CamusDB usa
estos prefijos en los cuerpos guardados de las vistas. La regla se aplica a
`CREATE`, `ALTER` y `RENAME TO`:

```camussql
CREATE TABLE __camus_rel_7 (id INT64 PRIMARY KEY);
-- CADB0400: table name '__camus_rel_7' starts with '__camus_rel_', which is reserved
```

## Propiedad y seguridad {#ownership-and-security}

Una vista lee sus tablas con los privilegios de su propietario. Un usuario con
acceso a la vista puede leer las filas y las columnas que expone, aunque no
pueda leer la tabla base:

```camussql
-- como alice, que puede leer orders
CREATE VIEW cheap_orders AS SELECT id, total FROM orders WHERE total < 25;
GRANT SELECT ON shop.cheap_orders TO bob;

-- como bob, que no puede leer orders en absoluto
SELECT * FROM cheap_orders;   -- funciona: exactamente las filas que expone la vista
SELECT * FROM orders;         -- CADB0517
```

CamusDB comprueba los privilegios de quien llama sobre la vista y los
privilegios del propietario sobre las tablas del cuerpo. Una vista puede dar
acceso a una parte de una tabla. No puede dar más acceso del que tiene su
propietario.

```mermaid
flowchart LR
    B[bob] -->|"lee la vista<br/>comprueba: bob sobre cheap_orders"| V[cheap_orders]
    V -->|"el cuerpo se ejecuta como alice<br/>comprueba: alice sobre orders"| O[(orders)]
    B -.->|"lee orders directamente<br/>CADB0517"| O
```

Reglas de propiedad:

- Da acceso con `GRANT SELECT ON db.my_view TO someone`. Para eliminar,
  cambiar el nombre, reemplazar o describir una vista, un usuario también
  necesita un privilegio sobre la vista.
  `SHOW VIEWS` lista solo las vistas a las que puedes acceder.
- `ALTER VIEW v OWNER TO u` transfiere una vista a otro usuario. Solo un
  superusuario o el propietario actual puede ejecutarlo. Un privilegio `ALTER`
  sobre la vista no es suficiente. El propietario nuevo debe existir.
- `CREATE OR REPLACE VIEW` no cambia el propietario.
- El propietario se guarda por ID. Si eliminas al propietario y creas un usuario
  con el mismo nombre, el usuario nuevo no es el propietario. Las lecturas de la
  vista fallan hasta que vuelvas a crear la vista o la transfieras.
- Los privilegios del propietario se aplican solo a las referencias a través de
  la vista. Si una consulta también lee la tabla base directamente, esa
  referencia usa los privilegios de quien llama.
- En una cadena de vistas, cada vista lee con los privilegios de su propietario.
  Cada lectura comprueba que el propietario de una vista puede leer las vistas
  de su cuerpo. Si después se revoca un privilegio, una lectura de la vista
  externa devuelve `CADB0517`, y el mensaje nombra al propietario.

## Las vistas y la caché de resultados {#views-and-the-result-cache}

Las consultas que leen una vista no se sirven desde la
[caché de resultados de consultas](/docs/query-result-cache). La caché sigue los
cambios en las tablas físicas, y una vista no es una tabla física.

Un hint `{cache=name}` en una referencia a una vista no causa un error. La
respuesta muestra el hint como un bypass con el motivo `DerivedSource`, y las
filas se leen del almacenamiento.

Las vistas materializadas son tablas físicas. La caché las maneja como a
cualquier otra tabla.

## Inspecciona las vistas {#inspect-views}

```camussql
SHOW VIEWS;
```

```text
┌───────────────────┬────────────────────┐
│ views             │ comment            │
├───────────────────┼────────────────────┤
│ open_orders       │ Orders not shipped │
│ large_open_orders │ NULL               │
└───────────────────┴────────────────────┘
2 rows in set (00:00:00.0013000)
```

La columna `comment` muestra el comentario de cada vista. Para definir uno, usa
`COMMENT ON VIEW`. `IS NULL` lo quita. Para una vista materializada, usa
`COMMENT ON MATERIALIZED VIEW`:

```camussql
COMMENT ON VIEW open_orders IS 'Orders not shipped';
COMMENT ON VIEW open_orders IS NULL;
```

```camussql
SHOW VIEWS LIKE 'open%';
SHOW CREATE VIEW open_orders;
SHOW COLUMNS FROM open_orders;
```

`SHOW TABLES` lista solo tablas, como `\dt` en PostgreSQL.

`SHOW CREATE VIEW` imprime una definición normalizada. Como `pg_get_viewdef` en
PostgreSQL, no devuelve el texto que escribiste:

```camussql
CREATE VIEW v AS SELECT id,total FROM orders WHERE a OR b AND c;

SHOW CREATE VIEW v;
-- CREATE VIEW `v` AS SELECT id, total FROM orders WHERE a OR (b AND c)
```

Puedes ejecutar la salida para volver a crear la vista. Al analizarla, da la
misma consulta.

## En un clúster {#in-a-cluster}

En un clúster, puedes enviar el DDL de las vistas a cualquier nodo. Consulta
[Cambios de esquema distribuidos](/docs/distributed-schema#how-a-schema-change-flows).

## Configuración {#configuration}

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `max_view_expansion_depth` | `32` | La profundidad máxima de las vistas anidadas en otras vistas. |
| `max_view_expanded_relations` | `10000` | Las referencias a vistas que puede agregar la expansión de una sentencia. Una vista cuenta cada vez que se expande. |
| `max_view_expanded_nodes` | `2000000` | Los nodos del árbol de sintaxis que puede producir la expansión de una sentencia. |
| `max_view_definition_bytes` | `1048576` | Los bytes del cuerpo de una vista, que se comprueban en el `CREATE`. |
| `max_view_definition_nodes` | `200000` | Los nodos del árbol de sintaxis del cuerpo de una vista, que se comprueban en el `CREATE`. |
| `max_view_output_columns` | `1600` | Las columnas de salida de una vista, que se comprueban en el `CREATE`. |
| `max_view_direct_dependencies` | `1000` | Las relaciones que lee directamente el cuerpo de una vista, que se comprueban en el `CREATE`. |

Estos son ajustes del clúster en tiempo de ejecución. Un valor de `0` o menos
desactiva un límite.

Para más información, consulta [Configuración](/docs/configuration) y
[`SHOW VARIABLES`](/docs/show-variables).

## Diferencias con PostgreSQL {#differences-from-postgresql}

| Área | CamusDB | Notas |
| --- | --- | --- |
| Columnas de expresiones sin nombre | No se permiten | PostgreSQL las nombra `?column?`. Agrega un alias con `AS`. |
| Vistas actualizables | Se admiten en vistas simples | Una vista sobre una tabla, con `WITH CHECK OPTION` opcional. Consulta [Escribe a través de una vista](#write-through-a-view). |
| Reglas y triggers `INSTEAD OF` | No se admiten | Una vista a través de la que no puedes escribir es de solo lectura. |
| `DROP TABLE ... CASCADE` | No se admite | Primero elimina las vistas dependientes. |
| Vistas `security_invoker` | No se admiten | Una vista siempre lee con los privilegios de su propietario. |
| Vistas recursivas | Usa `WITH RECURSIVE` en el cuerpo | `CREATE RECURSIVE VIEW` no se admite. |
| Vistas entre bases de datos | No se admiten | Una vista no puede leer tablas de otra base de datos. |
| Vistas temporales | No se admiten | CamusDB no tiene relaciones temporales. |
| `*` combinado con otras columnas | No se permite | Consulta [`SELECT *` se expande al crear la vista](#select-star). |
| `AS OF SYSTEM TIME` en un cuerpo | No se permite | Consulta [No permitido en el cuerpo de una vista](#not-allowed-in-a-view-body). |

## Todavía no implementado {#not-implemented-yet}

- **Cambios de nombre de columnas en dos casos.** Consulta
  [Cambia el nombre de tablas y columnas](#a-rename-is-transparent).

## Páginas relacionadas {#related-pages}

- [Vistas materializadas](/docs/materialized-views), para los resultados guardados.
- [Inspeccionar la base de datos](/docs/sql-inspection), para las sentencias `SHOW`.
- [Autenticación y autorización](/docs/sql-authentication), para los privilegios.
- [Códigos de error](/docs/error-codes), para los códigos `CADB05xx` de esta página.
