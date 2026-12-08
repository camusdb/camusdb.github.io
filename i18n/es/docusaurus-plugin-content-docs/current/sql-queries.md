---
sidebar_position: 2.4
description: "Lee filas y dales forma con SELECT en CamusDB: filtra, ordena, pagina, agrupa, combina resultados de consultas, calcula funciones de ventana y toma un lock sobre las filas antes de una actualización."
translation_source: a9ec1df5db20fc4edee8c90503ce6a3186fe816f
---

# SELECT

`SELECT` lee filas y le da forma al resultado, desde un filtro simple hasta
reportes agrupados y funciones de ventana.

```camussql
SELECT id, name, year
FROM robots
WHERE year >= 1970
ORDER BY year DESC
LIMIT 25;
```

Esta página cubre las consultas sobre una tabla y las cláusulas que les dan
forma. Otras formas tienen sus propias páginas.

- [Joins y subconsultas](/docs/joins-and-subqueries), incluidas las tablas derivadas.
- [SELECT sin FROM](/docs/sql-fromless-select), como `SELECT 1 + 1`.
- [Lecturas históricas](/docs/time-travel-reads), para un snapshot del pasado.

Los ejemplos de esta página usan los siguientes datos:

<details>
<summary>Datos de muestra para los ejemplos de esta página</summary>

```camussql
CREATE TABLE robots (
  id OID PRIMARY KEY NOT NULL,
  name STRING NOT NULL,
  kind STRING NOT NULL,
  year INT64 DEFAULT (2024),
  enabled BOOL NOT NULL,
  status STRING NOT NULL
);
CREATE INDEX robots_year_idx ON robots (year);
INSERT INTO robots (id, name, kind, year, enabled, status) VALUES
  (GEN_ID(), 'R2-D2', 'utility', 1977, true, 'active'),
  (GEN_ID(), 'C-3PO', 'protocol', 1977, true, 'active'),
  (GEN_ID(), 'T-800', 'android', 1984, false, 'archived'),
  (GEN_ID(), 'K-2SO', 'security', 2024, true, 'active'),
  (GEN_ID(), 'T-1000', 'android', 1991, false, 'archived'),
  (GEN_ID(), 'BB-8', 'utility', 2015, true, 'active');

CREATE TABLE app_users (
  id INT64 PRIMARY KEY NOT NULL,
  username STRING NOT NULL,
  role STRING NOT NULL,
  department STRING NOT NULL
);
INSERT INTO app_users (id, username, role, department) VALUES
  (1, 'alice', 'admin', 'engineering'),
  (2, 'bob', 'editor', 'marketing'),
  (3, 'carol', 'editor', 'engineering'),
  (4, 'dave', 'viewer', 'sales'),
  (5, 'erin', 'editor', 'marketing'),
  (6, 'frank', 'viewer', 'engineering');

CREATE TABLE orders (
  id INT64 PRIMARY KEY NOT NULL,
  customer_id INT64 NOT NULL,
  total NUMERIC NOT NULL,
  status STRING NOT NULL
);
INSERT INTO orders (id, customer_id, total, status) VALUES
  (1, 1, 250, 'paid'),
  (2, 2, 1200, 'paid'),
  (3, 3, 80, 'pending'),
  (4, 1, 900, 'paid'),
  (5, 2, 300, 'pending'),
  (6, 3, 150, 'paid'),
  (7, 1, 400, 'paid'),
  (8, 1, 120, 'pending');

CREATE TABLE categories (
  id INT64 PRIMARY KEY NOT NULL,
  parent_id INT64,
  name STRING NOT NULL
);
INSERT INTO categories (id, parent_id, name) VALUES
  (1, NULL, 'Electronics'),
  (2, 1, 'Computers'),
  (3, 2, 'Laptops'),
  (4, 1, 'Phones'),
  (5, NULL, 'Home'),
  (6, 5, 'Kitchen');

CREATE TABLE current_orders (id INT64 PRIMARY KEY NOT NULL, customer_id INT64 NOT NULL);
CREATE TABLE archived_orders (id INT64 PRIMARY KEY NOT NULL, customer_id INT64 NOT NULL);
INSERT INTO current_orders (id, customer_id) VALUES (101, 1), (102, 2), (103, 1);
INSERT INTO archived_orders (id, customer_id) VALUES (51, 2), (52, 4), (53, 4);

CREATE TABLE campaign_members (customer_id INT64 PRIMARY KEY NOT NULL);
CREATE TABLE email_opt_outs (customer_id INT64 PRIMARY KEY NOT NULL);
INSERT INTO campaign_members (customer_id) VALUES (1), (2), (3), (5);
INSERT INTO email_opt_outs (customer_id) VALUES (2), (5);

CREATE TABLE users (id INT64 PRIMARY KEY, username STRING NOT NULL, status STRING NOT NULL);
INSERT INTO users (id, username, status) VALUES
  (1, 'alice_1', 'A'), (2, 'b', 'B'), (3, '9lives', 'X');

CREATE TABLE products (sku STRING PRIMARY KEY);
INSERT INTO products (sku) VALUES ('AB-1'), ('A B');

CREATE TABLE inventory (sku STRING PRIMARY KEY, quantity INT64 NOT NULL);
INSERT INTO inventory (sku, quantity) VALUES ('AB-1', 10);

CREATE TABLE jobs (id INT64 PRIMARY KEY, state STRING NOT NULL);
INSERT INTO jobs (id, state) VALUES (1, 'ready'), (2, 'ready'), (3, 'ready'), (4, 'done');
```

</details>

## Orden de las cláusulas {#clause-order}

Escribe las cláusulas en este orden.

```camussql
SELECT   [DISTINCT] projections
FROM     source [AS OF SYSTEM TIME ...] [@{hint}]
WHERE    row_filter
GROUP BY keys
HAVING   group_filter
ORDER BY sort_keys
LIMIT    n OFFSET m
```

`WHERE` filtra las filas de entrada antes de la agrupación, y `HAVING` filtra
los grupos después de ella. Las [funciones de ventana](#window-functions) se
calculan a continuación. Después de ellas, se aplican la proyección y
`DISTINCT`.

El `ORDER BY` final y la paginación se aplican al final, sobre el resultado
proyectado. Esto significa que pueden usar los alias de salida.

## Selecciona las columnas {#select-the-columns}

```camussql
SELECT * FROM robots;
SELECT id, name FROM robots;
SELECT r.id, r.name FROM robots r;
SELECT year + 100 AS display_year FROM robots;
SELECT upper(trim(name)) AS display_name FROM robots;
```

Puedes seleccionar cualquier expresión escalar, incluidas las llamadas a
funciones y la aritmética. Para las funciones, consulta
[Funciones](/docs/functions).

`AS` le da un nombre a una columna de salida. Una columna sin nombre recibe un
nombre a partir de su elemento del select.

| Elemento del select | Nombre de salida |
| --- | --- |
| Una columna | El nombre de la columna. |
| Una subconsulta escalar | El nombre de su columna interna. |
| Otra expresión, como una llamada a una función o un agregado | Su posición en la lista del select, contada desde cero, como `0`. |

Ten en cuenta que esto es diferente de PostgreSQL, que usa el nombre de la
función o `?column?`. Dale un alias a una columna calculada si algo la lee por
su nombre, como una vista o un cliente.

### DISTINCT {#distinct}

`DISTINCT` elimina las filas de salida duplicadas después de la proyección. Dos
valores `NULL` cuentan como iguales.

```camussql
SELECT DISTINCT kind FROM robots ORDER BY kind;
```

```text
┌──────────┐
│ kind     │
├──────────┤
│ android  │
│ protocol │
│ security │
│ utility  │
└──────────┘
4 rows in set (00:00:00.0283460)
```

```camussql
SELECT DISTINCT kind, year FROM robots ORDER BY kind, year;
```

```text
┌──────────┬──────┐
│ kind     │ year │
├──────────┼──────┤
│ android  │ 1984 │
│ android  │ 1991 │
│ protocol │ 1977 │
│ security │ 2024 │
│ utility  │ 1977 │
│ utility  │ 2015 │
└──────────┴──────┘
6 rows in set (00:00:00.0012607)
```

`android` y `utility` aparecen dos veces. `DISTINCT` compara la fila completa.

Hay tres formas que no se admiten.

| Forma | Resultado |
| --- | --- |
| `COUNT(DISTINCT column)` | Un error de sintaxis, `CADB0406`. |
| `SELECT DISTINCT ... GROUP BY ...` | `CADB0400`. La agrupación ya devuelve claves distintas. |
| `SELECT DISTINCT COUNT(*)` | `CADB0400`. |

Cuando un índice `NOT NULL` cubre las columnas distintas, el planificador lee
los valores distintos de ese índice, y no construye una tabla hash.
[`EXPLAIN`](/docs/explain) muestra qué camino se usa.

### Expresiones CASE {#case-expressions}

`CASE` elige un valor según condiciones. La forma de búsqueda comprueba sus
condiciones en orden.

```camussql
SELECT
  name,
  CASE
    WHEN year < 1980 THEN 'classic'
    WHEN year >= 1980 THEN 'modern'
    ELSE 'unknown'
  END AS era
FROM robots;
```

```text
┌────────┬─────────┐
│ name   │ era     │
├────────┼─────────┤
│ R2-D2  │ classic │
│ C-3PO  │ classic │
│ T-800  │ modern  │
│ K-2SO  │ modern  │
│ T-1000 │ modern  │
│ BB-8   │ modern  │
└────────┴─────────┘
6 rows in set (00:00:00.0023885)
```

La forma simple compara una expresión con cada valor de `WHEN`.

```camussql
SELECT
  status,
  CASE status
    WHEN 'A' THEN 'active'
    WHEN 'B' THEN 'blocked'
    ELSE 'other'
  END AS status_name
FROM users;
```

Gana la primera coincidencia. Una condición `WHEN` que es `NULL` no coincide. Si
ninguna condición coincide y no hay `ELSE`, el resultado es `NULL`.

`CASE` es una expresión escalar. Puedes usarla donde se permite una expresión
escalar, incluso dentro de un agregado. Esta es la forma habitual de escribir un
total condicional.

```camussql
SELECT SUM(CASE WHEN status = 'paid' THEN total ELSE 0 END) AS paid_total
FROM orders;
```

Todas las ramas de resultado deben tener un
[tipo común](/docs/data-types#conditional-result-types), incluidas las ramas
que no se usan. De lo contrario, la sentencia devuelve `CADB0400`. Para una
condición booleana corta, usa [`IF(condition, a, b)`](/docs/functions-null#if).

`CASE` y `END` son palabras clave reservadas. Para usar una como nombre de
columna, consulta [Acentos graves](/docs/sql#backticks).

## Filtra las filas {#filter-the-rows}

```camussql
SELECT id, name
FROM robots
WHERE year >= 1970 AND name ILIKE 'r%';

SELECT *
FROM robots
WHERE enabled OR year IS NULL;

SELECT year
FROM robots
WHERE year BETWEEN 2001 AND 2004;
```

| Categoría | Operadores |
| --- | --- |
| Comparación | `=`, `!=`, `<`, `>`, `<=`, `>=`, `BETWEEN ... AND ...` |
| Booleanos | `AND` / `OR` / una columna booleana, como `WHERE enabled` |
| Coincidencia de patrones | `LIKE`, `ILIKE`, `~`, `~*`, `!~`, `!~*` |
| Comprobaciones de nulos | `IS NULL`, `IS NOT NULL` |
| Pertenencia | `IN (...)`, `NOT IN (...)`, `IN (SELECT ...)`, `NOT IN (SELECT ...)` |
| Existencia | `EXISTS (SELECT ...)` |

Una condición, como en `WHERE` o en `JOIN ... ON`, debe ser booleana o `NULL`.
Un número o una cadena no se interpreta como verdadero o falso, y devuelve
`CADB0400`. Para más información, consulta las
[comprobaciones de las sentencias](/docs/data-types#errors-before-reading-rows).

`BETWEEN` incluye los dos extremos. Por ejemplo, `year BETWEEN 2001 AND 2004`
incluye 2001 y 2004.

### Coincidencia de patrones {#pattern-matching}

`LIKE` e `ILIKE` comparan el patrón con el valor completo. `%` coincide con
cualquier número de caracteres, y `_` coincide con un punto de código Unicode.
`ILIKE` ignora las mayúsculas y minúsculas, también en las letras que no son
ASCII. Una barra invertida escapa un comodín, y `ESCAPE` elige otro carácter de
escape. Para más información, consulta
[Patrones LIKE](/docs/sql-expression-syntax#like-and-ilike-patterns).

Usa un operador de expresión regular cuando los comodines no son suficientes.

| Operador | Coincide con | Mayúsculas y minúsculas |
| --- | --- | --- |
| `~` | Una expresión regular | Las distingue |
| `~*` | Una expresión regular | No las distingue |
| `!~` | Una expresión regular negada | Las distingue |
| `!~*` | Una expresión regular negada | No las distingue |

```camussql
SELECT username
FROM users
WHERE username ~ '^[a-zA-Z][a-zA-Z0-9_]{2,29}$';

SELECT sku
FROM products
WHERE sku !~ '\s';
```

Un patrón puede coincidir en cualquier posición del valor. Usa `^` y `$` para
que coincida con el valor completo.

Los dos operandos deben ser cadenas. Un número devuelve `CADB0407`. Cuando un
operando es `NULL`, el resultado es desconocido. La fila no pasa una cláusula
`WHERE`.

Los patrones usan la sintaxis de expresiones regulares de .NET. La comparación
sin distinguir mayúsculas y minúsculas usa la cultura invariante. Ten en cuenta
que las clases POSIX, como `[[:alpha:]]`, no se admiten. No devuelven ningún
error, pero no coinciden con letras. Usa `\p{L}` o `[a-zA-Z]`.

Un patrón mal formado devuelve `CADB0400 InvalidInput`. Cada coincidencia tiene
un timeout interno. Esto significa que un patrón patológico devuelve un error, y
no se queda colgado.

Para extraer o reemplazar texto con una expresión regular, consulta
[Funciones de expresiones regulares](/docs/functions-regex).

### Listas IN {#in-lists}

```camussql
SELECT id, name FROM robots WHERE year IN (2020, 2022, 2024);
SELECT id, name FROM robots WHERE status NOT IN ('deleted', 'archived');
SELECT id, name FROM robots WHERE id IN (@id1, @id2, @id3);
```

En una columna indexada, el planificador convierte una lista de valores en
búsquedas en el índice. Esto es más rápido que un scan para listas pequeñas y
medianas.

`NOT IN` sigue las reglas de SQL para `NULL`. Si la lista o la subconsulta tiene
un `NULL`, la comparación es desconocida para cada valor que no coincide con
ningún otro elemento. Esas filas se descartan. Por ejemplo,
`SELECT name FROM categories WHERE id NOT IN (SELECT parent_id FROM categories)`
no devuelve ninguna fila. La columna `parent_id` tiene valores `NULL`.

`IN` también acepta una subconsulta. Para más información, consulta
[Joins y subconsultas](/docs/joins-and-subqueries).

## Ordena y pagina {#sort-the-rows-and-divide-them-into-pages}

```camussql
SELECT id, name, year
FROM robots
WHERE year >= 1970
ORDER BY year DESC, name ASC
LIMIT 25 OFFSET 50;
```

`ASC` es el valor por defecto. En orden ascendente, los valores `NULL` van
primero. En orden descendente, van al final. Esto es lo contrario del valor por
defecto de PostgreSQL, y también se aplica al orden de las ventanas.
`NULLS FIRST` y `NULLS LAST` no se admiten.

Una posición de salida en `ORDER BY` cuenta las columnas en las que se expande
`*`. Por ejemplo, en `SELECT *, year + 1 AS next_year FROM robots ORDER BY 2`,
`2` es la segunda columna de `*`, que es `name`.

`LIMIT` y `OFFSET` aceptan un literal entero o un placeholder, como
`LIMIT @limit`. Un valor negativo devuelve `CADB0400`. Esto se aplica a todas
las sentencias que tienen un `LIMIT`, como una consulta anidada o un `UPDATE`.

En una consulta agrupada, `ORDER BY` puede usar un agregado, por su alias o por
su expresión. También puede usar una expresión agrupada.

```camussql
SELECT role, COUNT(*) AS cnt
FROM app_users
GROUP BY role
ORDER BY cnt DESC, role;
```

Un alias en `ORDER BY` tiene prioridad sobre una columna de la tabla con el
mismo nombre. Si dos columnas de salida tienen el mismo nombre y expresiones
diferentes, `ORDER BY name` es ambiguo. Devuelve `CADB0400`, incluso con
`LIMIT 0`. Usa alias únicos, o una posición que empieza en 1, como
`ORDER BY 2`. La misma columna seleccionada dos veces no es ambigua.

En una consulta que no tiene `GROUP BY`, `ORDER BY` también puede usar una
columna que la lista del select no incluye.

Tres formas de `ORDER BY` devuelven `CADB0400`.

- Una columna de la tabla en una consulta que tiene un agregado y no tiene
  `GROUP BY`, como `SELECT COUNT(*) AS c FROM robots ORDER BY year`. Ordena por
  el alias o por una posición.
- En una consulta agrupada, una expresión que no está ni en la lista del select
  ni en `GROUP BY`. Las filas se ordenan después de la proyección. Selecciona el
  valor y ordena por su alias.
- Una columna de la lista del select con una subconsulta escalar, indicada por
  su posición. El alias de una columna con una subconsulta correlacionada
  también devuelve este error. Puedes ordenar por el alias de una columna con
  una subconsulta no correlacionada. Para una correlacionada, selecciona desde
  una tabla derivada, como en
  `SELECT * FROM (SELECT id, (SELECT COUNT(*) FROM robots o WHERE o.year < r.year) AS older FROM robots r) AS t ORDER BY older`.

Si un índice da el orden pedido, se omite el ordenamiento. Esto significa que
`ORDER BY` con `LIMIT` sobre una columna indexada cuesta mucho menos que
ordenar la tabla. Para más información, consulta
[Planificación de consultas](/docs/query-planning).

## Parámetros {#parameters}

Los placeholders pueden reemplazar valores en los filtros y en la paginación.

```camussql
SELECT id, name
FROM robots
WHERE id = @id
LIMIT @limit;
```

El cliente que envía la sentencia vincula los valores. Para más información,
consulta [Parámetros y sentencias preparadas](/docs/prepared-statements).

## Calcula agregados sobre las filas {#aggregate-the-rows}

| Función | Resultado |
| --- | --- |
| `COUNT(*)` | El número de filas. |
| `COUNT(column)` | El número de valores no nulos. |
| `SUM(column)` | La suma de los valores no nulos. Una entrada `NUMERIC` devuelve `NUMERIC`, `INT64` devuelve `INT64`, y `FLOAT64` devuelve `FLOAT64`. |
| `AVG(column)` | El promedio de los valores no nulos. Una entrada `NUMERIC` devuelve `NUMERIC`. Otra entrada devuelve `FLOAT64`. |
| `MIN(column)` | El valor no nulo más pequeño. |
| `MAX(column)` | El valor no nulo más grande. |

Sin `GROUP BY`, un agregado reduce la tabla a una fila.

```camussql
SELECT COUNT(*), SUM(year), AVG(year), MIN(year), MAX(year)
FROM robots;
```

Una columna que no está en `GROUP BY` no se puede seleccionar junto con un
agregado. Por ejemplo, `SELECT name, COUNT(*) FROM robots` devuelve
`CADB0400`. Agrega `GROUP BY name` para corregirlo.

### GROUP BY {#group-by}

`GROUP BY` acepta columnas y expresiones.

```camussql
SELECT role, COUNT(*) AS cnt
FROM app_users
GROUP BY role;
```

```text
┌────────┬─────┐
│ role   │ cnt │
├────────┼─────┤
│ admin  │ 1   │
│ editor │ 3   │
│ viewer │ 2   │
└────────┴─────┘
3 rows in set (00:00:00.0003195)
```

```camussql
SELECT role, department, COUNT(*) AS cnt
FROM app_users
GROUP BY role, department;

SELECT year + 100 AS display_year
FROM robots
GROUP BY year + 100;
```

### HAVING {#having}

`HAVING` filtra los grupos después de la agregación. Puede usar tres tipos de
elemento.

- Un agregado, por su alias, como `cnt`, o por su expresión.
- Una clave de grupo, también con un alias de tabla, como `u.role`.
- Una comprobación `IN` o `NOT IN`, como `HAVING COUNT(*) IN (1, 2)`.

```camussql
SELECT role, COUNT(*) AS cnt
FROM app_users
GROUP BY role
HAVING cnt > 1
ORDER BY role;
```

```text
┌────────┬─────┐
│ role   │ cnt │
├────────┼─────┤
│ editor │ 3   │
│ viewer │ 2   │
└────────┴─────┘
2 rows in set (00:00:00.0019345)
```

```camussql
SELECT COUNT(*) AS total
FROM robots
HAVING total > 0;
```

`HAVING` necesita un `GROUP BY` o un agregado en la lista del select. De lo
contrario, devuelve `CADB0400`. Para filtrar las filas de entrada, usa `WHERE`.
Se aplica primero, y le da menos trabajo al agregado.

## Consultas WITH {#with-queries}

Una expresión de tabla común (CTE) le da un nombre a una consulta para una
sentencia. Usa `WITH` para dividir un reporte en pasos, o para usar un resultado
intermedio más de una vez.

```camussql
WITH totals AS (
  SELECT customer_id, SUM(total) AS spent
  FROM orders GROUP BY customer_id
), big_customers (customer_id, spent) AS (
  SELECT customer_id, spent FROM totals WHERE spent > 1000
)
SELECT customer_id, spent FROM big_customers ORDER BY spent DESC;
```

```text
┌─────────────┬───────┐
│ customer_id │ spent │
├─────────────┼───────┤
│ 1           │ 1670  │
│ 2           │ 1500  │
└─────────────┴───────┘
2 rows in set (00:00:00.0282098)
```

Una definición tiene la forma
`name [(column_names)] AS [MATERIALIZED | NOT MATERIALIZED] (query)`. La
consulta puede ser cualquier `SELECT`, incluido uno con una operación de
conjuntos u otro `WITH`.

Una lista de columnas cambia el nombre de las columnas en orden. Una lista más
corta no cambia los nombres restantes. Una lista más larga devuelve
`CADB0400`. Si dos columnas de salida tienen el mismo nombre, una referencia a
ese nombre es ambigua.

Una CTE es visible para las definiciones posteriores y para la sentencia,
incluidas sus subconsultas. Oculta una tabla o una vista con el mismo nombre. En
el cuerpo de la CTE y en las definiciones anteriores, el nombre hace referencia
a la tabla. Un `WITH` interno puede ocultar el nombre de una CTE externa.

Dos formas devuelven `CADB0400`.

- El mismo nombre de CTE dos veces en un `WITH`.
- Un hint de índice en una referencia a una CTE, como `x@{FORCE_INDEX=...}`.

### Reutilización y materialización {#reuse-and-materialization}

Una CTE que la sentencia lee una vez se hace inline, como una tabla derivada.
Una CTE que se lee más de una vez se calcula una sola vez, y los lectores
comparten sus filas. Para elegir, escribe `MATERIALIZED` para calcularla una
vez, o `NOT MATERIALIZED` para calcularla para cada lector.

Esto importa para las funciones volátiles. Dos lectores de una CTE que se
calcula una vez ven los mismos valores de `random()`.

```camussql
WITH x AS MATERIALIZED (SELECT random() AS r)
SELECT a.r = b.r AS same FROM x a, x b;   -- true; NOT MATERIALIZED da false
```

Una CTE que se calcula una vez se calcula por completo antes de que un lector
reciba filas, aunque el lector tenga un `LIMIT`. Sus filas pueden hacer
[spill a disco](/docs/spill-to-disk), y se liberan cuando termina la sentencia.
`EXPLAIN` marca un lector con `computed_once=<name>`. Para un resultado grande
que un lector lee en parte, `NOT MATERIALIZED` evita el cálculo completo.

Un `WITH` entre paréntesis, por ejemplo en una subconsulta, siempre se hace
inline, también con `MATERIALIZED`. Su consulta puede depender de filas
externas. En el cuerpo de una vista, las CTE se guardan como tablas derivadas.
Para más información, consulta [Vistas](/docs/views#cte-bodies).

### Sentencias admitidas y límites {#supported-statements-and-limits}

`WITH` puede iniciar una consulta o una sentencia de escritura, como `UPSERT`.
También funciona en otros tres lugares.

- `INSERT INTO ... WITH ... SELECT` y `CREATE TABLE ... AS`.
- Los cuerpos de las vistas y de las vistas materializadas.
- Las subconsultas, las tablas derivadas y los operandos de las operaciones de
  conjuntos.

El destino de una escritura es una tabla almacenada. Sus orígenes pueden leer
CTE, también en las [escrituras con join](/docs/sql-writes#joined-writes).

`WITH` tiene cuatro límites.

- Una escritura en el cuerpo de una CTE, como `AS (DELETE ... RETURNING ...)`,
  es un error de sintaxis.
- `SELECT ... FOR UPDATE` no puede leer una CTE.
- Una CTE que la sentencia no usa no se comprueba. Por ejemplo, una tabla
  desconocida en una definición que no se usa no devuelve ningún error.
- La expansión está limitada por los
  [límites de anidamiento y de tamaño de las sentencias](/docs/statement-nesting-limit#cte-expansion).

### CTE recursivas {#recursive-ctes}

`WITH RECURSIVE` recorre una jerarquía, como las categorías de productos o una
cadena de mando. Empieza con las filas raíz, y haz un join de las filas de cada
paso con sus filas hijas.

```camussql
WITH RECURSIVE tree (id, depth) AS (
  SELECT id, 0 FROM categories WHERE parent_id IS NULL
  UNION ALL
  SELECT c.id, t.depth + 1
  FROM tree AS t JOIN categories AS c ON c.parent_id = t.id
)
SELECT id, depth FROM tree ORDER BY depth, id;
```

```text
┌────┬───────┐
│ id │ depth │
├────┼───────┤
│ 1  │ 0     │
│ 5  │ 0     │
│ 2  │ 1     │
│ 4  │ 1     │
│ 6  │ 1     │
│ 3  │ 2     │
└────┴───────┘
6 rows in set (00:00:00.0069275)
```

Laptops (id 3) está debajo de Computers (id 2), que está debajo de Electronics
(id 1). Esto significa que su profundidad es 2.

La definición debe tener la forma `seed_query UNION [ALL] recursive_query`. La
consulta semilla se calcula una vez. Cada paso recursivo lee las filas del paso
anterior. La recursión termina cuando un paso no devuelve ninguna fila.

`UNION ALL` devuelve duplicados. `UNION` descarta las filas que ya se
devolvieron. Esto puede terminar el recorrido de un grafo con ciclos, si las
filas completas se repiten. Una columna de profundidad o de ruta hace que cada
fila sea diferente, y entonces necesitas una condición que termine la recursión.

El término recursivo tiene cuatro reglas.

- Debe leer la CTE una vez en sus orígenes de `FROM`, directamente o a través de
  una tabla derivada.
- No puede leer la CTE en una subconsulta de expresión, en el lado que admite
  nulos de un outer join, ni en los operandos restringidos de `INTERSECT ALL` y
  `EXCEPT`.
- El `SELECT` que lee la CTE no puede usar un agregado, y si lo usa, devuelve
  `CADB0400`. Un `SELECT` externo sobre una tabla derivada sí puede usar
  agregados. Las ventanas y las demás cláusulas, como `GROUP BY`, se admiten.
- El `UNION` entre los términos no puede tener cláusulas finales, como
  `ORDER BY` o `LIMIT`. Un término recursivo entre paréntesis sí puede
  tenerlas.

En `WITH RECURSIVE`, una definición puede leer una CTE posterior, y su nombre
oculta una tabla con el mismo nombre. La recursión mutua entre CTE no se admite.

Las columnas de la semilla definen los tipos del resultado. Un `NULL` sin tipo o
un parámetro sin cast en la semilla se convierte en `STRING`. Haz un cast de una
expresión de la semilla al tipo que necesita el término recursivo.

Con un lector, las filas se devuelven a medida que los pasos las producen, y un
`LIMIT` puede detener la recursión antes. Con más de un lector, el resultado
completo se calcula primero, y un `LIMIT` externo no detiene la recursión. Las
tablas de trabajo pueden hacer spill a disco. El conjunto de duplicados de
`UNION` se mantiene en memoria.

| Ajuste | Valor por defecto | Límite |
| --- | --- | --- |
| `max_recursive_cte_iterations` | `10000` | Los pasos recursivos que devuelven filas. |
| `max_recursive_cte_rows` | `10000000` | Las filas de salida de una consulta, incluidas las filas de la semilla. |

Una consulta que supera cualquiera de los dos límites devuelve
`CADB0560 RecursiveQueryLimitExceeded`. Los dos son ajustes del clúster en
tiempo de ejecución, y `0` desactiva un límite. Para recorrer un grafo, usa una
condición que termine la recursión.

`EXPLAIN` muestra `recursive-union` y `work-table-scan`. `EXPLAIN (ANALYZE)`
no cuenta por separado las filas de cada término.

Las cláusulas `SEARCH` y `CYCLE` de PostgreSQL y `CREATE RECURSIVE VIEW` no se
admiten. El cuerpo de una vista puede usar `WITH RECURSIVE`.

## Combina resultados de consultas {#set-operations}

Usa una operación de conjuntos para combinar en SQL las filas de consultas
separadas. Por ejemplo, puedes combinar los pedidos actuales y los archivados, o
excluir a los clientes que se dieron de baja.

```camussql
SELECT customer_id FROM current_orders
UNION
SELECT customer_id FROM archived_orders;
```

```text
┌─────────────┐
│ customer_id │
├─────────────┤
│ 1           │
│ 2           │
│ 4           │
└─────────────┘
3 rows in set (00:00:00.0005748)
```

`UNION` devuelve cada cliente una vez. Usa `UNION ALL` cuando las filas
repetidas importan, o cuando las entradas no se superponen y quieres omitir la
comprobación de duplicados.

### Elige una operación {#choose-an-operation}

Las filas coinciden por los valores en cada posición de columna. En una
operación de conjuntos, `NULL` coincide con `NULL`. Esto es diferente de la
comparación `NULL = NULL`.

| Operación | Resultado | Copias cuando la izquierda tiene m filas que coinciden y la derecha tiene n |
| --- | --- | --- |
| `UNION` | Las filas de cualquiera de las dos consultas, cada fila una vez. | 1 si m + n es mayor que 0 |
| `UNION ALL` | Todas las filas de las dos consultas. | m + n |
| `INTERSECT` | Las filas que están en las dos consultas, cada fila una vez. | 1 si m y n son mayores que 0 |
| `INTERSECT ALL` | Las filas que están en las dos entradas, con las copias que coinciden. | min(m, n) |
| `EXCEPT` | Las filas de la izquierda que la derecha no tiene, cada fila una vez. | 1 si m es mayor que 0 y n es 0 |
| `EXCEPT ALL` | Las filas de la izquierda menos las copias que coinciden de la derecha. | max(m − n, 0) |

Un operador que no tiene `ALL` significa `DISTINCT`. También puedes escribir
`DISTINCT` después del operador, y esto no cambia el resultado. Si no hay
`ORDER BY`, el orden del resultado no está definido.

Por ejemplo, busca los miembros de la campaña que no se dieron de baja.

```camussql
SELECT customer_id FROM campaign_members
EXCEPT
SELECT customer_id FROM email_opt_outs;
```

```text
┌─────────────┐
│ customer_id │
├─────────────┤
│ 1           │
│ 3           │
└─────────────┘
2 rows in set (00:00:00.0025822)
```

### Haz coincidir las columnas y los tipos {#match-columns-and-types}

Las dos consultas deben devolver el mismo número de columnas. Las columnas
coinciden por posición, y los nombres de salida vienen de la consulta de más a
la izquierda. Un número de columnas diferente o tipos incompatibles devuelven
`CADB0400 InvalidInput` antes de leer ninguna fila.

| Tipos de entrada en la misma posición | Tipo de salida |
| --- | --- |
| El mismo tipo | Ese tipo. |
| Un literal `NULL` o un placeholder en un lado | El tipo del otro lado. |
| Dos tipos numéricos | Su tipo aritmético común. Por ejemplo, `INT64` y `FLOAT64` dan `FLOAT64`. |
| `DATE` y `DATETIME` | `DATETIME`. |
| Un literal de cadena con `DATE` o `DATETIME` | El tipo temporal. Un literal no válido devuelve un error antes de leer ninguna fila. Una columna de cadena no se convierte. |
| Arrays | Los tipos de los elementos deben coincidir, o un lado debe estar vacío o no tener tipo. |
| Otros pares | Un error que indica la posición de la columna y los tipos. |

Los valores se convierten antes de compararse. Por ejemplo,
`SELECT 1 UNION SELECT 1.0` devuelve una fila. Una columna que solo tiene
valores `NULL` sin tipo tiene el tipo `STRING`, pero puede tomar el tipo del
otro operando en una operación de conjuntos que la contiene.

### Precedencia y paginación {#precedence-and-pagination}

`INTERSECT` tiene más precedencia que `UNION` y `EXCEPT`. `UNION` y `EXCEPT` se
agrupan de izquierda a derecha. Usa paréntesis para elegir otra agrupación.

```camussql
-- La intersección va primero: devuelve 1 y 2.
SELECT 1 AS id UNION SELECT 2 INTERSECT SELECT 2;

-- Los paréntesis cambian la agrupación: solo devuelve 2.
(SELECT 1 AS id UNION SELECT 2) INTERSECT SELECT 2;
```

Las cláusulas finales después de la última consulta, como `ORDER BY` y `LIMIT`,
se aplican al resultado combinado. Para darle cláusulas propias a una consulta,
ponla entre paréntesis.

```camussql
(SELECT customer_id FROM current_orders ORDER BY customer_id LIMIT 5)
UNION ALL
SELECT customer_id FROM archived_orders
ORDER BY 1 LIMIT 10 OFFSET 2;
```

El `ORDER BY` combinado acepta el nombre de una columna de salida o una posición
que empieza en 1. Una expresión como `ORDER BY id + 1` devuelve `CADB0400`.
Para ordenar por una expresión, pon la operación en una tabla derivada. Una
consulta entre paréntesis no puede tener un segundo conjunto de cláusulas
finales. Deja las cláusulas dentro de los paréntesis, o usa una tabla derivada.

### Usa resultados combinados en otros lugares {#use-combined-results-elsewhere}

Puedes usar una operación de conjuntos en cualquier lugar donde puede ir una
consulta, como en una tabla derivada o como el origen de `INSERT ... SELECT`.

```camussql
SELECT COUNT(*)
FROM (
    SELECT customer_id FROM current_orders
    UNION
    SELECT customer_id FROM archived_orders
) AS customers;

CREATE TABLE campaign_audience AS
SELECT customer_id FROM campaign_members
EXCEPT
SELECT customer_id FROM email_opt_outs;
```

Cada consulta necesita `SELECT` sobre sus tablas, incluidas las tablas de una
subconsulta en el `WHERE` de un operando. Estas subconsultas usan los
privilegios de quien la ejecuta en una sentencia, y los privilegios del
propietario de la vista en el cuerpo de una vista.

Todos los operandos leen el snapshot de la sentencia. Una cláusula
`AS OF SYSTEM TIME` en un operando devuelve `CADB0409`.

#### Vistas {#views}

Una [vista](/docs/views) o una [vista materializada](/docs/materialized-views)
puede guardar una operación de conjuntos como su cuerpo.

```camussql
CREATE VIEW all_order_customers AS
SELECT customer_id FROM current_orders
UNION
SELECT customer_id FROM archived_orders;
```

Cuando se crea la vista, el `*` de cada operando se expande a las columnas
actuales. Las columnas que se agregan después no cambian la vista. Los nombres
de salida vienen del operando de más a la izquierda. La vista depende de las
tablas y las columnas de los dos operandos. La vista sigue un cambio de nombre,
y eliminar una dependencia devuelve un error.

Para una operación de conjuntos en una tabla derivada o en una subconsulta del
cuerpo de una vista, lista las columnas. Un `*` en esos operandos devuelve
`CADB0400`. `SHOW CREATE VIEW` muestra la agrupación con paréntesis.

### Ejecución y límites {#execution-and-limits}

`UNION ALL` devuelve las filas de sus operandos a medida que se leen. Un
`LIMIT` externo puede detener los operandos antes. `UNION` usa el operador
`DISTINCT`. `INTERSECT` y `EXCEPT` construyen una tabla hash a partir del lado
derecho.

Con el [spill a disco](/docs/spill-to-disk) activado, `UNION` puede hacer spill
a través de `DISTINCT`. `INTERSECT` y `EXCEPT` dividen las dos entradas en
archivos de spill cuando la tabla hash llega a `spill_threshold_rows` filas
distintas o a `spill_threshold_bytes`. Cada par de particiones se procesa en
memoria, y no se vuelve a dividir. Con el spill desactivado, las tablas hash
están en memoria.

`EXPLAIN` muestra un nodo para la operación, como `union`, seguido de filas
`operand` para los planes izquierdo y derecho. `EXPLAIN (ANALYZE)` mide los dos
operandos, y el conteo de filas de la operación es la salida combinada. La
estimación de la operación es una estimación por defecto de tabla derivada. No
es una estimación de la superposición.

El resultado combinado no se guarda en la caché de resultados de consultas. Las
operaciones de conjuntos se pueden anidar hasta 64 niveles. Una sentencia más
profunda devuelve `CADB0413 StatementTooDeeplyNested`. `CORRESPONDING BY` no se
admite.

## Calcula sobre filas relacionadas {#window-functions}

Las funciones de ventana calculan un valor sobre filas relacionadas, como el
ranking de un pedido entre los pedidos de un cliente, o un total acumulado. Las
filas no se reducen a un solo resultado agregado. Agrega `OVER (...)` a una
función admitida.

```camussql
SELECT customer_id, id, total,
       row_number() OVER (
         PARTITION BY customer_id ORDER BY total DESC, id
       ) AS position,
       sum(total) OVER (PARTITION BY customer_id) AS customer_total
FROM orders;
```

```text
┌─────────────┬────┬───────┬──────────┬────────────────┐
│ customer_id │ id │ total │ position │ customer_total │
├─────────────┼────┼───────┼──────────┼────────────────┤
│ 1           │ 4  │ 900   │ 1        │ 1670           │
│ 1           │ 7  │ 400   │ 2        │ 1670           │
│ 1           │ 1  │ 250   │ 3        │ 1670           │
│ 1           │ 8  │ 120   │ 4        │ 1670           │
│ 2           │ 2  │ 1200  │ 1        │ 1500           │
│ 2           │ 5  │ 300   │ 2        │ 1500           │
│ 3           │ 6  │ 150   │ 1        │ 230            │
│ 3           │ 3  │ 80    │ 2        │ 230            │
└─────────────┴────┴───────┴──────────┴────────────────┘
8 rows in set (00:00:00.0075674)
```

`PARTITION BY` agrupa las filas para el cálculo. No cambia dónde se guardan las
filas. Si lo omites, todas las filas de entrada forman una partición. El
`ORDER BY` de la ventana define el orden del cálculo, y el `ORDER BY` final de
la consulta define el orden de la salida. Para numerar las filas en un orden
repetible, agrega una columna única, como `id`, al `ORDER BY` de la ventana.

### Funciones admitidas {#supported-functions}

| Función | Resultado |
| --- | --- |
| `row_number()` | La posición de la fila en su partición, empezando en 1. |
| `rank()`, `dense_rank()` | El ranking. `rank()` deja huecos después de los empates, y `dense_rank()` no. |
| `percent_rank()` | `(rank - 1) / (partition rows - 1)`, o 0 para una fila. |
| `cume_dist()` | La fracción de las filas de la partición hasta los pares (*peers*) de la fila actual, incluidos. |
| `ntile(k)` | Divide las filas en `k` grupos, numerados desde 1. Los grupos más grandes van primero. `k` debe ser positivo. |
| `lag(value [, offset [, default]])` | Un valor de una fila anterior. El desplazamiento es 1 por defecto, y el valor alternativo es `NULL` por defecto. |
| `lead(value [, offset [, default]])` | Un valor de una fila posterior, con los mismos valores por defecto que `lag`. |
| `first_value(value)`, `last_value(value)` | El valor de la primera o la última fila del marco (*frame*). |
| `nth_value(value, n)` | El valor en la posición `n` del marco, empezando en 1. Si el marco es más corto, el resultado es `NULL`. `n` debe ser positivo. |
| `count`, `sum`, `avg`, `min`, `max` | Un agregado sobre el marco, con el tipo de resultado y las reglas de nulos del agregado normal. |

Las funciones de ranking ignoran el marco, y `lag` y `lead` también. Un
desplazamiento negativo en `lag` o `lead` lee en la dirección contraria. El
valor alternativo debe tener un tipo compatible. Para los números, se usa el
tipo aritmético común. Un valor alternativo que es un placeholder se puede
ampliar a ese tipo, pero no se puede reducir. El valor alternativo se usa cuando
la fila pedida está fuera de la partición. Un valor `NULL` en una fila
existente se devuelve como `NULL`.

### Totales acumulados y marcos {#running-totals-and-frames}

Un marco selecciona las filas de la partición que usa un cálculo.

```camussql
SELECT customer_id, id, total,
       sum(total) OVER (
         PARTITION BY customer_id ORDER BY id
         ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
       ) AS running_total,
       total - lag(total, 1, 0) OVER (
         PARTITION BY customer_id ORDER BY id
       ) AS change_from_previous
FROM orders
ORDER BY customer_id, id;
```

```text
┌─────────────┬────┬───────┬───────────────┬──────────────────────┐
│ customer_id │ id │ total │ running_total │ change_from_previous │
├─────────────┼────┼───────┼───────────────┼──────────────────────┤
│ 1           │ 1  │ 250   │ 250           │ 250                  │
│ 1           │ 4  │ 900   │ 1150          │ 650                  │
│ 1           │ 7  │ 400   │ 1550          │ -500                 │
│ 1           │ 8  │ 120   │ 1670          │ -280                 │
│ 2           │ 2  │ 1200  │ 1200          │ 1200                 │
│ 2           │ 5  │ 300   │ 1500          │ -900                 │
│ 3           │ 3  │ 80    │ 80            │ 80                   │
│ 3           │ 6  │ 150   │ 230           │ 70                   │
└─────────────┴────┴───────┴───────────────┴──────────────────────┘
8 rows in set (00:00:00.0017953)
```

El primer pedido de cada cliente no tiene una fila anterior. Esto significa que
`lag` devuelve el valor alternativo `0`, y el cambio es el total.

`ROWS` cuenta filas físicas en el orden del cálculo. Un límite es
`CURRENT ROW`, o un límite `PRECEDING` o `FOLLOWING` con un desplazamiento `n`
o `UNBOUNDED`. Un desplazamiento debe ser un literal entero no negativo o un
placeholder. Por ejemplo, `ROWS BETWEEN 2 PRECEDING AND CURRENT ROW` cubre
hasta tres filas. Un solo límite, como `ROWS 2 PRECEDING`, termina en la fila
actual. Los marcos terminan en los bordes de la partición.

El marco por defecto es `RANGE BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW`.
Las filas con valores iguales en el orden de la ventana son **pares**, y este
marco incluye todos los pares de la fila actual. Si la ventana no tiene un
`ORDER BY`, todas las filas son pares. Entonces el marco es la partición
completa. `RANGE` acepta `CURRENT ROW` y los límites `UNBOUNDED`. Un
desplazamiento como `1 PRECEDING` devuelve `CADB0400`. Usa `ROWS` para un
desplazamiento.

Por esta razón, `last_value(total) OVER (ORDER BY id)` devuelve el valor de la
fila actual cuando `id` es único. Para leer el último valor de la partición,
usa `ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING`.

Los valores `NULL` van primero en orden ascendente y al final en orden
descendente, como en los demás ordenamientos. `NULLS FIRST` y `NULLS LAST` no
se admiten. Las filas con una clave de partición `NULL` forman una partición.

Un `sum` o un `avg` de ventana sobre `FLOAT64` suma valores exactos y redondea
una vez. Su resultado no depende del orden de las filas. Esto significa que
puede diferir de un agregado normal en el último dígito binario.

### Filtra el resultado de una ventana {#filter-a-window-result}

Las funciones de ventana se calculan después de los filtros y de la agrupación.
Para filtrar por un ranking calculado, usa una consulta externa. Esta consulta
devuelve los tres pedidos más grandes de cada cliente.

```camussql
SELECT customer_id, id, total
FROM (
  SELECT customer_id, id, total,
         row_number() OVER (
           PARTITION BY customer_id ORDER BY total DESC, id
         ) AS position
  FROM orders
) AS ranked
WHERE position <= 3
ORDER BY customer_id, total DESC, id;
```

```text
┌─────────────┬────┬───────┐
│ customer_id │ id │ total │
├─────────────┼────┼───────┤
│ 1           │ 4  │ 900   │
│ 1           │ 7  │ 400   │
│ 1           │ 1  │ 250   │
│ 2           │ 2  │ 1200  │
│ 2           │ 5  │ 300   │
│ 3           │ 6  │ 150   │
│ 3           │ 3  │ 80    │
└─────────────┴────┴───────┘
7 rows in set (00:00:00.0005590)
```

El pedido 8, el cuarto pedido más grande del cliente 1, se descarta.

Un `LIMIT` final reduce la salida. La función de ventana lee todas las filas de
entrada. Por ejemplo, `SELECT id, count(*) OVER () FROM orders LIMIT 5` cuenta
todos los pedidos. Las funciones de ventana también pueden usar las claves de
grupo y los agregados de una consulta agrupada, como
`rank() OVER (ORDER BY sum(total) DESC)` con `GROUP BY customer_id`.

### Ejecución y limitaciones {#execution-and-restrictions}

Las funciones de ventana se calculan en el nodo que ejecuta la sentencia,
después de reunir los resultados de los scans y de los agregados distribuidos.
Las funciones con las mismas expresiones de partición y de orden comparten un
ordenamiento. Los ordenamientos y los buffers de las particiones pueden hacer
[spill a disco](/docs/spill-to-disk). Sin embargo, las entradas y los
resultados de la ventana necesitan memoria en proporción a las filas de la
partición actual. Una partición grande puede usar mucha memoria, también con el
spill activado. Para el plan, consulta los
[planes de funciones de ventana](/docs/explain#window-functions).

Una llamada de ventana se permite en la lista del select y en el `ORDER BY`
final, también como parte de una expresión más grande. No se permite en cuatro
lugares.

- Dentro de otra llamada de ventana.
- En un filtro, una agrupación o una condición de join.
- En `UPDATE ... SET`, `INSERT ... VALUES`, el valor por defecto de una columna
  o una restricción `CHECK`.
- En `SELECT ... FOR UPDATE`.

Hay cuatro funcionalidades que no se admiten.

- Las ventanas con nombre: `OVER name` y `WINDOW name AS (...)`.
- Los marcos `GROUPS` / `EXCLUDE` / `FILTER` en agregados.
- Los agregados de extensiones con `OVER`.
- `SELECT DISTINCT *` con una llamada de ventana que solo está en `ORDER BY`.

Una subconsulta no correlacionada puede leer una consulta de ventana, también
desde una lista del select externa. Un `EXISTS` correlacionado con una consulta
interna sobre varios orígenes no se admite. Para más información, consulta las
[limitaciones de las subconsultas](/docs/joins-and-subqueries#subqueries-in-where).

`OVER` es una palabra reservada. Para usarla como identificador, ponla entre
acentos graves. Las palabras de los marcos, como `ROWS` y `PRECEDING`, son
identificadores válidos.

## Toma un lock sobre las filas antes de actualizarlas {#for-update}

Usa `SELECT ... FOR UPDATE` cuando una aplicación lee una fila y después la
cambia en la misma transacción, según lo que leyó. La sentencia toma el lock
exclusivo de fila que toman `UPDATE` y `DELETE`. El lock se mantiene hasta que
la transacción hace commit o rollback.

```camussql
BEGIN;
SELECT sku, quantity FROM inventory WHERE sku = @sku FOR UPDATE;
UPDATE inventory SET quantity = quantity - @sold
WHERE sku = @sku AND quantity >= @sold;
COMMIT;
```

Escribe la cláusula al final, después de `ORDER BY`, `LIMIT` y `OFFSET`.

```camussql
SELECT id FROM jobs WHERE state = 'ready' ORDER BY id LIMIT 10
FOR UPDATE OF jobs NOWAIT;
```

`OF` puede indicar la tabla o su alias. `FOR NO KEY UPDATE` significa lo mismo
que `FOR UPDATE`. `FOR SHARE` y `FOR KEY SHARE` no se admiten. `FOR SHARE`
devuelve `CADB0533`.

### Elige qué hacer con las filas que tienen un lock {#choose-how-to-handle-held-rows}

| Opción | Cuando otra transacción tiene el lock de la fila |
| --- | --- |
| `FOR UPDATE` | Usa las mismas [reglas de espera por locks de fila](/docs/serializable-transactions#row-lock-waits) que una escritura pesimista. |
| `FOR UPDATE NOWAIT` | Devuelve `CADB0555 LockNotAvailable`. No se reintenta automáticamente. |
| `FOR UPDATE SKIP LOCKED` | Omite la fila que tiene el lock y busca otras filas. |

Un commit que está terminando la replicación usa un presupuesto de espera
separado. La sentencia puede esperarlo incluso con `NOWAIT`.

Una sentencia que falla termina su transacción. La siguiente sentencia de esa
transacción devuelve `Unknown transaction`. Los savepoints no se admiten.

Para los workers de una cola, usa Read Committed con locking pesimista, el modo
de locking por defecto. Selecciona los trabajos libres, y actualiza los ID
devueltos antes de hacer commit.

```camussql
BEGIN;
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
SELECT id FROM jobs WHERE state = 'ready' ORDER BY id LIMIT 1
FOR UPDATE SKIP LOCKED;
-- Vincula el id devuelto como @job_id. Si no se devolvió ninguna fila, omite el UPDATE.
UPDATE jobs SET state = 'running' WHERE id = @job_id;
COMMIT;
```

`SKIP LOCKED` en Serializable devuelve `CADB0533`. Los locks de rango
compartidos de su scan harían que los workers entraran en conflicto cuando
actualizan trabajos diferentes. `FOR UPDATE` y `NOWAIT` funcionan en los dos
niveles de aislamiento. En Serializable, un scan de rango puede encontrar un
conflicto con un lock de predicado antes de llegar a un lock de fila. El scan
puede esperar ese lock incluso con `NOWAIT`. Si no puede esperar o su plazo
vence, devuelve `CADB0502`.

### Valores devueltos y alcance de los locks {#returned-values-and-lock-scope}

La sentencia hace un scan de las filas candidatas, las ordena y toma locks sobre
ellas en batches. Después lee sus valores más recientes con commit confirmado,
y vuelve a comprobar `WHERE`. Una fila eliminada, o una fila que ya no coincide,
se descarta. Las filas omitidas y las descartadas no cuentan para `LIMIT` ni
para `OFFSET`. Las filas posteriores que coinciden completan el resultado.

Los locks se liberan cuando termina la transacción. Esto incluye los locks de
las filas descartadas y de las filas que `OFFSET` omitió. La sentencia toma
locks sobre las candidatas que `LIMIT` y `OFFSET` necesitan, y no más. Si un
cambio concurrente mueve una fila en el orden, la fila puede aparecer en su
posición anterior con su valor nuevo.

Las lecturas normales de estas filas con `SELECT` no esperan. Otra escritura
pesimista, u otro `FOR UPDATE` sin opciones, espera el lock o devuelve
`CADB0502`. Las
[reglas de espera por locks de fila](/docs/serializable-transactions#row-lock-waits)
deciden cuál de los dos. Un `UPDATE` o un `DELETE` posterior en la misma
transacción usa los locks que ya tiene.

### Limitaciones y autocommit {#restrictions-and-autocommit}

La sentencia necesita los privilegios `SELECT` y `UPDATE` sobre una tabla.
Devuelve `CADB0400` en una transacción de solo lectura y en una transacción
optimista.

`FOR UPDATE` lee una tabla, y no admite tres tipos de consulta.

- Un origen que no es una tabla, como una vista, una tabla derivada o una CTE.
  Los joins tampoco se admiten.
- Una consulta que combina filas, como con agrupación, `DISTINCT`, funciones de
  ventana o una operación de conjuntos.
- Las lecturas históricas.

La cláusula solo se permite en el nivel superior. No puede estar en una
consulta anidada, como una subconsulta o el cuerpo de una vista. Tampoco puede
estar en una sentencia que guarda su resultado, como `INSERT ... SELECT` o
`CREATE TABLE ... AS SELECT`.

En modo autocommit, las API REST y gRPC ejecutan una lectura con lock en una
transacción de escritura. La transacción hace commit antes de enviar las filas,
y los locks se liberan cuando termina la sentencia. Para proteger una escritura
posterior, usa una transacción explícita. Para un `SKIP LOCKED` en autocommit,
define el aislamiento de la solicitud como Read Committed. El valor por defecto
del servidor es Serializable.

`EXPLAIN` planifica una lectura con lock y no toma locks. `EXPLAIN (ANALYZE)`
la ejecuta y toma locks reales. Para más información, consulta los
[planes de lecturas con lock](/docs/explain#locking-reads).

## Lee un snapshot del pasado {#read-a-past-snapshot}

`AS OF SYSTEM TIME` lee un snapshot consistente del pasado. Escríbelo después
del origen de `FROM` y antes de `WHERE`.

```camussql
SELECT id, name, year
FROM robots AS OF SYSTEM TIME '-10s'
WHERE year >= 1970
ORDER BY year DESC;
```

La cláusula funciona en sentencias de solo lectura en modo autocommit. Se
aplica a toda la sentencia, incluidos los joins y las subconsultas. Para los
formatos y los límites de retención, consulta
[Lecturas históricas](/docs/time-travel-reads).

## Fuerza un índice {#force-an-index}

Si sabes que un índice se ajusta mejor a un predicado de lo que sugiere la
estimación del planificador, indícalo en un hint.

```camussql
SELECT id, name
FROM robots@{FORCE_INDEX=robots_year_idx}
WHERE year >= 1980;
```

Un nombre de índice desconocido devuelve `CADB0405`. Comprueba el efecto con
[`EXPLAIN`](/docs/explain) antes de dejar un hint en el código de producción.
Cuando los datos cambian, un hint puede hacer que una consulta sea más lenta que
con la elección del planificador.
