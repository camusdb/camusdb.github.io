---
sidebar_position: 2.42
translation_source: 3a6f7d7ffcda9f7a5f2cff12527b1c2fff3661cc
---

# Joins y subconsultas

Esta página cubre las consultas que leen de más de un origen: joins,
subconsultas en una cláusula `WHERE` y subconsultas en una cláusula `FROM`.

Estos orígenes funcionan con las cláusulas de [SELECT](/docs/sql-queries).
Después de combinar los orígenes, las demás cláusulas de la consulta funcionan
como siempre.

La mayoría de los ejemplos de esta página usan los datos de muestra de abajo.

<details>
<summary>Datos de muestra para los ejemplos de esta página</summary>

```camussql
CREATE TABLE app_users (
  id INT64 PRIMARY KEY NOT NULL,
  email STRING NOT NULL,
  role STRING NOT NULL,
  active BOOL NOT NULL,
  post_count INT64
);

INSERT INTO app_users (id, email, role, active) VALUES
  (1, 'alice@example.com', 'admin', true),
  (2, 'bob@example.com', 'member', true),
  (3, 'carol@example.com', 'member', true),
  (4, 'dave@example.com', 'admin', false);

CREATE TABLE posts (
  id INT64 PRIMARY KEY NOT NULL,
  user_id INT64 NOT NULL,
  title STRING NOT NULL,
  published BOOL NOT NULL
);

INSERT INTO posts (id, user_id, title, published) VALUES
  (10, 1, 'Release notes', true),
  (11, 1, 'Scaling reads', true),
  (12, 1, 'Roadmap draft', false),
  (13, 2, 'Hello from Bob', true),
  (14, 2, 'Weekend plans', false),
  (15, 4, 'Ops checklist', false);

CREATE TABLE products (
  id INT64 PRIMARY KEY NOT NULL,
  name STRING NOT NULL,
  price NUMERIC NOT NULL
);

INSERT INTO products (id, name, price) VALUES
  (1, 'Desk lamp', 39.90),
  (2, 'Office chair', 189.00),
  (3, 'Monitor stand', 54.50),
  (4, 'USB-C hub', 29.99);

CREATE TABLE customers (
  id INT64 PRIMARY KEY NOT NULL,
  name STRING NOT NULL
);

INSERT INTO customers (id, name) VALUES
  (1, 'Ana'),
  (2, 'Ben'),
  (3, 'Chen');

CREATE TABLE orders (
  id INT64 PRIMARY KEY NOT NULL,
  customer_id INT64 NOT NULL,
  total NUMERIC NOT NULL
);

INSERT INTO orders (id, customer_id, total) VALUES
  (101, 1, 120.00),
  (102, 1, 45.50),
  (103, 1, 310.00),
  (104, 2, 75.25);
```

</details>

## Formas de join {#join-forms}

CamusDB admite cuatro formas de join en la cláusula `FROM`.

| Forma | Sintaxis | Filas devueltas |
| --- | --- | --- |
| Interno | `A JOIN B ON p` o `A INNER JOIN B ON p` | Cada par de filas para el que `p` es verdadero. |
| Externo izquierdo | `A LEFT JOIN B ON p` o `A LEFT OUTER JOIN B ON p` | Los pares del join interno. Cada fila de `A` que no tiene coincidencias también devuelve una fila, con las columnas de `B` en `NULL`. |
| Externo derecho | `A RIGHT JOIN B ON p` o `A RIGHT OUTER JOIN B ON p` | Las mismas filas que `B LEFT JOIN A ON p`. |
| Cruzado | `A CROSS JOIN B` | Todos los pares de filas. No se permite una cláusula `ON`. |

Los joins se encadenan de izquierda a derecha, y una cadena puede mezclar
formas.

```camussql
SELECT a.id, b.id, c.id
FROM a
JOIN b ON b.a_id = a.id
LEFT JOIN c ON c.b_id = b.id;
```

## Joins internos {#inner-joins}

`JOIN` e `INNER JOIN` son equivalentes. Esta consulta lista los posts de cada
usuario.

```camussql
SELECT u.email, p.title
FROM app_users u
JOIN posts p ON p.user_id = u.id
ORDER BY u.email, p.title;
```

```text
┌───────────────────┬────────────────┐
│ email             │ title          │
├───────────────────┼────────────────┤
│ alice@example.com │ Release notes  │
│ alice@example.com │ Roadmap draft  │
│ alice@example.com │ Scaling reads  │
│ bob@example.com   │ Hello from Bob │
│ bob@example.com   │ Weekend plans  │
│ dave@example.com  │ Ops checklist  │
└───────────────────┴────────────────┘
6 rows in set (00:00:00.0330492)
```

El join interno deja fuera a carol, que no escribió ningún post.

Pon la condición del join en la cláusula `ON`, y las condiciones sobre una sola
tabla en la cláusula `WHERE`.

```camussql
SELECT u.email, p.title
FROM app_users u
JOIN posts p ON p.user_id = u.id
WHERE u.role = 'admin' AND p.published = true
ORDER BY u.email, p.title;
```

Dale un alias a cada origen, y califica cada referencia a una columna. Si una
columna está en los dos lados, su nombre sin calificar es ambiguo. Por ejemplo,
`SELECT id` en este join devuelve `CADB0400` (`Ambiguous column: id`).

Los joins funcionan con la agrupación. Esta consulta cuenta los posts de cada
rol.

```camussql
SELECT u.role, COUNT(*) AS cnt
FROM app_users u
JOIN posts p ON p.user_id = u.id
GROUP BY u.role
ORDER BY u.role;
```

```text
┌────────┬─────┐
│ role   │ cnt │
├────────┼─────┤
│ admin  │ 4   │
│ member │ 2   │
└────────┴─────┘
2 rows in set (00:00:00.0017451)
```

## Joins externos {#outer-joins}

Un join externo izquierdo devuelve todas las filas del lado izquierdo, también
las filas que no tienen coincidencias.

```camussql
SELECT u.email, p.title
FROM app_users u
LEFT JOIN posts p ON p.user_id = u.id
ORDER BY u.email, p.title;
```

```text
┌───────────────────┬────────────────┐
│ email             │ title          │
├───────────────────┼────────────────┤
│ alice@example.com │ Release notes  │
│ alice@example.com │ Roadmap draft  │
│ alice@example.com │ Scaling reads  │
│ bob@example.com   │ Hello from Bob │
│ bob@example.com   │ Weekend plans  │
│ carol@example.com │ null           │
│ dave@example.com  │ Ops checklist  │
└───────────────────┴────────────────┘
7 rows in set (00:00:00.0035828)
```

Una fila del lado izquierdo con coincidencias devuelve una fila por cada
coincidencia. Una fila del lado izquierdo sin coincidencias devuelve una fila,
con todas las columnas del lado derecho en `NULL`.

La cláusula `ON` decide si una fila del lado derecho coincide. La cláusula
`WHERE` filtra las filas unidas después del join. En los joins externos, las
dos cláusulas dan resultados diferentes.

```camussql
-- Usuarios sin posts.
SELECT u.email
FROM app_users u
LEFT JOIN posts p ON p.user_id = u.id
WHERE p.id IS NULL;
```

```text
┌───────────────────┐
│ email             │
├───────────────────┤
│ carol@example.com │
└───────────────────┘
1 rows in set (00:00:00.0015867)
```

```camussql
-- Usuarios con un post publicado. El predicado WHERE sobre el lado derecho elimina las filas rellenadas con NULL.
SELECT u.email, p.title
FROM app_users u
LEFT JOIN posts p ON p.user_id = u.id
WHERE p.published = true;
```

Una clave de join `NULL` no coincide con otra clave de join `NULL`. La
comparación `NULL = NULL` es desconocida. Una fila con una clave de join `NULL`
se rellena con `NULL`, salvo que otra condición de `ON` coincida con ella.

CamusDB ejecuta `RIGHT JOIN` como un left join con los operandos
intercambiados. `SELECT *` lista las columnas en el orden de las tablas de la
consulta, como en PostgreSQL.

Un `RIGHT JOIN` cuyo operando izquierdo es un join devuelve `CADB0533`.
Reescribe la consulta con la tabla preservada en el lado izquierdo, a menudo
con una tabla derivada.

## Joins cruzados {#cross-joins}

`CROSS JOIN` devuelve el producto cartesiano, que empareja cada fila de un lado
con cada fila del otro.

```camussql
SELECT r.name, c.currency
FROM robots r
CROSS JOIN currencies c;
```

Es lo mismo que la forma con comas sin un predicado de igualdad. Cuando todos
los orígenes son joins cruzados, CamusDB puede tomar una igualdad de la cláusula
`WHERE` y planificarla como un predicado de join.

### Cómo se ejecutan los joins {#how-joins-execute}

Para un join interno o externo izquierdo con una clave de igualdad, el
planificador elige una de tres estrategias.

| Estrategia | CamusDB la elige cuando | Costo |
| --- | --- | --- |
| Búsqueda por índice | El lado derecho tiene un índice sobre la columna de la igualdad, y el lado externo es pequeño. | Un sondeo por cada fila externa. |
| Hash join | El lado derecho no tiene un índice que se pueda usar, o el lado externo es grande en comparación con el lado indexado. | Construye una tabla hash con el lado que se estima más pequeño (el lado de construcción), y después busca en ella cada fila del otro lado (el lado de sondeo). |
| Merge join | Dos índices compatibles ya devuelven los dos lados en el orden de la clave del join, y el lado externo es grande. | Procesa los dos lados como flujos. No hay una fase de construcción. |

Un join por igualdad sin índice usa un hash join. Esto significa que no se hace
un scan de la tabla interna por cada fila externa. Un join que no tiene una
clave de igualdad que se pueda usar, como `ON o.total > c.credit_limit`, usa un
nested loop. Una igualdad entre columnas de tipos declarados diferentes, o
sobre una columna de array, no es una clave que se pueda usar.

Un índice sobre la columna del join del lado derecho ayuda más cuando el lado
externo es pequeño. En ese caso, cada fila externa necesita una búsqueda en el
índice.

Un hash join grande puede escribir filas intermedias en disco, y esto limita su
uso de memoria. Para esto se necesita el [spill a disco](/docs/spill-to-disk).
Con el spill a disco desactivado, un hash join cuyo lado de construcción supera
`hash_join_max_build_rows` cambia a un nested loop.

En un clúster con las [consultas distribuidas](/docs/distributed-queries)
activadas, CamusDB puede enviar por difusión (*broadcast*) el lado de
construcción pequeño de un hash join a los nodos que tienen las
[particiones](/docs/concepts#partition) de la tabla de sondeo (las unidades en
las que el clúster divide sus datos). Esos nodos hacen el sondeo localmente y
devuelven solo las filas que coinciden. El resultado es el mismo en los dos
casos.

CamusDB no usa un hash join por difusión para un join externo izquierdo. Un
sondeo remoto puede devolver coincidencias, pero no puede producir las filas
del lado preservado rellenadas con `NULL`.

### Joins con comas {#comma-joins}

Por compatibilidad, CamusDB admite joins con comas. Un predicado de igualdad en
la cláusula `WHERE` se convierte en una condición de join. Un predicado sobre un
solo origen es un filtro.

```camussql
SELECT r.name, u.amount
FROM robots r, user_robots u
WHERE r.id = u.robots_id AND r.enabled = true
ORDER BY u.amount;
```

En código nuevo, prefiere un `JOIN ... ON` explícito. Separa la condición del
join de los filtros, y esto hace que los dos sean más fáciles de leer y de
cambiar.

### Transacciones Serializable e índices para joins {#serializable-transactions-and-join-indexes}

En una transacción Serializable de lectura y escritura, los joins y las
lecturas de subconsultas protegen las filas que coinciden y las claves
ausentes, igual que las lecturas de una sola tabla. Los locks duran hasta que
termina la transacción, incluida la protección contra filas nuevas que
coinciden.

Una entrada de un join cuyo filtro no puede usar un índice hace un scan de todo
el rango de filas de la tabla y toma un lock sobre él, y las transacciones que
escriben deben esperar. Indexa las columnas filtradas del join para reducir esa
protección. Los parámetros se resuelven durante la planificación del join, y un
`WHERE j.key = @key` indexado puede usar una búsqueda acotada. Esto se aplica
tanto al locking Serializable pesimista como al optimista. Los snapshots de
solo lectura no toman esos locks. Consulta
[Transacciones y aislamiento](/docs/serializable-transactions).

## Límites actuales de los joins {#current-join-limits}

`FULL JOIN` y `FULL OUTER JOIN` todavía no están soportados. Devuelven
`CADB0533`, o un error de sintaxis cuando la tabla izquierda tiene un alias.
`NATURAL JOIN` y `JOIN ... USING (...)` tampoco están soportados, y devuelven un
error de sintaxis.

Una consulta con un join externo usa el orden de joins de la sentencia. El
planificador no reordena un árbol de joins que contiene un join externo.

## Subconsultas {#subqueries-in-where}

Una subconsulta usa la respuesta de otra consulta en la misma sentencia, y la
aplicación no necesita una solicitud separada. Una subconsulta **no
correlacionada** no hace referencia a la fila externa, y CamusDB la evalúa una
sola vez antes de leer las filas externas. Una subconsulta **correlacionada**
hace referencia a una columna externa, y su resultado depende de esa fila.

| Posición | Subconsultas soportadas |
| --- | --- |
| Lista del select de una consulta que no agrupa ni calcula agregados / SELECT WHERE | Escalares / EXISTS / IN / NOT IN / comparaciones cuantificadas. Correlacionadas o no correlacionadas. |
| UPDATE SET/WHERE, DELETE WHERE | Las mismas formas correlacionadas y no correlacionadas, con la fila destino como ámbito externo. |
| HAVING, JOIN ON, INSERT VALUES, ON CONFLICT DO UPDATE | Solo las formas no correlacionadas. |
| GROUP BY u ORDER BY | Las subconsultas devuelven `CADB0400`. |

Estas reglas también se aplican en expresiones, como una rama `CASE` o un
argumento de función. También se aplican las reglas de las
[definiciones CHECK](/docs/check-constraints) y de
[RETURNING](/docs/sql-writes#returning).

### Subconsultas escalares {#scalar-subqueries}

Una subconsulta escalar devuelve una columna, y representa un solo valor.

```camussql
SELECT id, name
FROM robots
WHERE year = (SELECT MAX(year) FROM robots)
ORDER BY name;
```

Cero filas dan `NULL`. Más de una fila es un error. `SELECT *` y
`SELECT alias.*` funcionan cuando se expanden a exactamente una columna. Esto se
cumple para todos los tipos de subconsulta, como `IN` y `ANY`. Más de una
columna expandida devuelve un error.

### Subconsultas en proyecciones y escrituras {#subqueries-in-projections-and-writes}

Esta sentencia compara cada producto con el precio más alto.

```camussql
SELECT id, price, (SELECT MAX(price) FROM products) - price AS price_gap
FROM products;
```

```text
┌────┬───────┬───────────┐
│ id │ price │ price_gap │
├────┼───────┼───────────┤
│ 1  │ 39.9  │ 149.1     │
│ 2  │ 189   │ 0         │
│ 3  │ 54.5  │ 134.5     │
│ 4  │ 29.99 │ 159.01    │
└────┴───────┴───────────┘
4 rows in set (00:00:00.0019268)
```

Una subconsulta puede proporcionar el valor que se inserta.

```camussql
INSERT INTO counters (name, value)
VALUES ('orders', (SELECT COUNT(*) FROM orders));
```

Un `EXISTS` también puede producir un booleano en la lista del select o en una
rama `CASE`.

```camussql
SELECT id,
       CASE WHEN EXISTS (SELECT 1 FROM stock_alerts WHERE active = true)
            THEN 'check stock' ELSE 'ready' END AS status
FROM products;
```

Estas subconsultas no correlacionadas se ejecutan una sola vez por sentencia.
Las subconsultas también pueden estar en la lista del select de una tabla
derivada o del cuerpo de una vista.

Una subconsulta correlacionada devuelve `CADB0533` en algunas posiciones.
Algunos ejemplos son `HAVING` y la lista del select de una consulta que agrupa o
calcula agregados. Para todas las posiciones, consulta la tabla del inicio de
esta sección.

### Valores correlacionados {#correlated-values}

Una subconsulta correlacionada puede calcular un valor para cada fila externa.
Tu aplicación no necesita una solicitud separada para cada fila.

```camussql
SELECT u.id,
       (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS post_count,
       EXISTS (SELECT 1 FROM posts p WHERE p.user_id = u.id) AS has_posts
FROM app_users u;
```

```text
┌────┬────────────┬───────────┐
│ id │ post_count │ has_posts │
├────┼────────────┼───────────┤
│ 1  │ 3          │ True      │
│ 2  │ 2          │ True      │
│ 3  │ 0          │ False     │
│ 4  │ 1          │ True      │
└────┴────────────┴───────────┘
4 rows in set (00:00:00.0180690)
```

La misma subconsulta puede proporcionar un valor en un `UPDATE`.

```camussql
UPDATE app_users
SET post_count = (SELECT COUNT(*) FROM posts p WHERE p.user_id = app_users.id)
WHERE active = true;
```

Las subconsultas escalares correlacionadas devuelven NULL cuando no hay filas, y
fallan si se lee más de una fila. IN/NOT IN y ANY/SOME/ALL también aceptan
cuerpos correlacionados, con sus
[reglas habituales de NULL y de conjunto vacío](/docs/sql-expression-syntax#null-rules).
Una subconsulta escalar hereda el nombre de salida de su consulta interna, pero
un alias explícito hace que el resultado sea más claro para quien hace la
consulta y en las definiciones guardadas.

Una subconsulta escalar correlacionada con un agregado también expone el tipo
de su resultado. Por ejemplo, `MAX(created_at)` sobre una columna `DATETIME`
produce una columna `DATETIME` en el resultado externo. Una vista creada en
una versión anterior puede conservar el tipo `STRING`. Si `CREATE OR REPLACE
VIEW` devuelve `CADB0529` por ese cambio de tipo,
[elimina la vista y créala de nuevo](/docs/views#replace-a-view).

Un nombre se resuelve en la consulta más cercana, o si no, en una consulta que
la contiene. Una columna o un alias interno puede ocultar un nombre externo.
Califica las columnas para que el ámbito quede claro. En UPDATE y DELETE, los
cuerpos correlacionados leen la tabla destino y las demás tablas en el
timestamp de la sentencia. No ven los cambios que hizo antes la misma
sentencia.

Un error de valor en una subconsulta correlacionada solo ocurre si la expresión
que la rodea usa ese valor. Una rama `CASE` que no se usa o un valor
alternativo de `COALESCE` puede evitar el error. Los errores de nombres y los
errores de tipo conocidos fallan antes de leer filas.

`EXPLAIN` evalúa las subconsultas no correlacionadas cuando prepara el plan.
Por eso, un `EXPLAIN` normal puede leer datos para una consulta interna. No
ejecuta la consulta externa. Consulta [EXPLAIN](/docs/explain).

### IN y NOT IN {#in-and-not-in}

`IN` y `NOT IN` aceptan una subconsulta correlacionada o no correlacionada que
devuelve exactamente una columna.

```camussql
SELECT email
FROM app_users
WHERE id IN (
  SELECT user_id
  FROM posts
  WHERE published = true
)
ORDER BY email;
```

```text
┌───────────────────┐
│ email             │
├───────────────────┤
│ alice@example.com │
│ bob@example.com   │
└───────────────────┘
2 rows in set (00:00:00.0082250)
```

Cuando la consulta interna está indexada y es elegible, CamusDB usa un
semi-join para `IN`. Un semi-join devuelve cada fila externa que tiene al menos
una coincidencia. Para `NOT IN`, usa un anti-join, que devuelve cada fila
externa que no tiene coincidencias. No materializa primero el resultado interno
completo.

`NOT IN` sigue las reglas de SQL para `NULL`. Un solo `NULL` en el resultado
interno hace que el resultado sea desconocido para todas las filas que no
coinciden. CamusDB descarta esas filas, y la consulta suele devolver cero
filas. Un resultado interno vacío hace que `NOT IN` sea verdadero, también para
un valor externo `NULL`. Usa `NOT EXISTS` cuando la columna interna puede ser
`NULL`.

Las subconsultas `IN` y `NOT IN` con más de una columna devuelven un error. Las
formas correlacionadas se evalúan para cada fila externa. La reescritura como
semi-join y anti-join se aplica a las formas no correlacionadas elegibles.

### EXISTS {#exists}

`EXISTS` funciona con subconsultas correlacionadas y no correlacionadas. Solo
importa si existe una fila, así que la lista del select interna puede ser `*` o
cualquier columna.

```camussql
SELECT email
FROM app_users
WHERE EXISTS (
  SELECT *
  FROM posts
  WHERE posts.user_id = app_users.id
)
ORDER BY email;
```

```text
┌───────────────────┐
│ email             │
├───────────────────┤
│ alice@example.com │
│ bob@example.com   │
│ dave@example.com  │
└───────────────────┘
3 rows in set (00:00:00.0019840)
```

Este cuerpo no filtra por `published`. Esto significa que Dave, cuyo único post
no está publicado, también coincide.

En un cuerpo `EXISTS` normal, se ignoran las cláusulas que no pueden cambiar si
existe una fila. Algunos ejemplos son la lista del select y `ORDER BY`. Esto
significa que `EXISTS (SELECT 1 / 0 FROM posts)` no divide por cero. Los nombres
desconocidos y los errores de tipo conocidos en las cláusulas ignoradas
devuelven errores. Las cláusulas que pueden cambiar si existe una fila se
aplican como siempre, como `HAVING` y `OFFSET`. `LIMIT 0` devuelve falso y no
lee filas.

Un cuerpo `EXISTS` correlacionado puede ser una consulta completa, con joins,
agregados, funciones de ventana y subconsultas anidadas. También puede omitir
`FROM` y leer solo valores externos. Un `LIMIT` o un `OFFSET` negativo devuelve
un error.

Estos cuerpos funcionan en las posiciones correlacionadas de la tabla del
inicio de esta sección. Pueden estar en un `CASE` o en una comparación. No se
admite un nombre externo en el argumento de una función de tabla. En un join,
CamusDB evalúa la correlación donde están disponibles todos los alias externos
a los que hace referencia.

Para un `EXISTS` correlacionado, CamusDB usa un índice sobre la tabla interna
cuando la cláusula `WHERE` interna fija las columnas iniciales del índice con
igualdades. El otro lado de una igualdad puede ser un valor de la fila externa,
un literal o un parámetro.

```camussql
CREATE INDEX posts_user_idx ON posts (user_id);

SELECT email
FROM app_users
WHERE EXISTS (
  SELECT *
  FROM posts
  WHERE posts.user_id = app_users.id
    AND posts.published = true
);
```

Para un cuerpo `EXISTS` simple sobre una tabla, el índice reduce las filas
candidatas, y CamusDB aplica la condición completa después de la búsqueda. Los
cuerpos más complejos usan el pipeline completo de consultas. CamusDB puede
reutilizar los resultados para valores externos repetidos en una sentencia.
Consulta
[planificación de subconsultas correlacionadas](/docs/query-planning#correlated-subqueries).

## Tablas derivadas {#derived-tables}

Una tabla derivada es un `SELECT` entre paréntesis en la cláusula `FROM`.
Necesita un alias. Sin él, la consulta devuelve un error de sintaxis.

```camussql
SELECT post_count
FROM (
  SELECT user_id, COUNT(*) AS post_count
  FROM posts
  GROUP BY user_id
) d
WHERE d.post_count = 2
ORDER BY post_count;
```

Una tabla derivada participa en un join como cualquier otro origen. Esa es la
forma habitual de filtrar una tabla con agregados por grupo.

```camussql
SELECT u.email, d.post_count
FROM app_users u
JOIN (
  SELECT user_id, COUNT(*) AS post_count
  FROM posts
  GROUP BY user_id
) d ON d.user_id = u.id
WHERE d.post_count >= 1
ORDER BY u.email;
```

La consulta interna puede usar subconsultas en su cláusula `WHERE`, como `IN` y
un `EXISTS` correlacionado. Esto también funciona debajo de un agregado
externo.

```camussql
SELECT COUNT(*)
FROM (
  SELECT u.id FROM app_users u
  WHERE EXISTS (SELECT 1 FROM posts p WHERE p.user_id = u.id)
) AS authors;
```

Estas subconsultas también funcionan en los operandos de las operaciones de
conjuntos. Usan los privilegios de quien ejecuta la consulta en una consulta
directa, y los privilegios del propietario de la vista en el cuerpo guardado de una
vista.

Las columnas de una tabla derivada toman sus nombres de la proyección interna.
Dales alias a las columnas calculadas, o escribe una lista de columnas después
del alias de la tabla derivada.

```camussql
SELECT d.customer, d.spent
FROM (SELECT customer_id, SUM(total) FROM orders GROUP BY customer_id)
  AS d (customer, spent);
```

```text
┌──────────┬───────┐
│ customer │ spent │
├──────────┼───────┤
│ 1        │ 475.5 │
│ 2        │ 75.25 │
└──────────┴───────┘
2 rows in set (00:00:00.0282673)
```

Los nombres de la lista de columnas reemplazan los nombres de salida por
posición. Una lista más corta cambia el nombre solo de las primeras columnas, y
una lista más larga devuelve `CADB0400`. Los nombres duplicados hacen que una
referencia sea ambigua. Para una consulta con nombre que se reutiliza dentro de
una sentencia, consulta [Consultas WITH](/docs/sql-queries#with-queries).

## Orígenes LATERAL {#lateral}

`LATERAL` permite que un origen de `FROM` lea columnas de los orígenes que están
a su izquierda. Esta consulta obtiene los dos pedidos más caros de cada cliente,
con una consulta pequeña por cliente.

```camussql
SELECT c.id AS customer_id, o.id AS order_id, o.total
FROM customers AS c
CROSS JOIN LATERAL (
  SELECT id, total FROM orders
  WHERE customer_id = c.id ORDER BY total DESC LIMIT 2
) AS o;
```

```text
┌─────────────┬──────────┬───────┐
│ customer_id │ order_id │ total │
├─────────────┼──────────┼───────┤
│ 1           │ 103      │ 310   │
│ 1           │ 101      │ 120   │
│ 2           │ 104      │ 75.25 │
└─────────────┴──────────┴───────┘
3 rows in set (00:00:00.0023440)
```

El cliente 3 no hizo ningún pedido, y `CROSS JOIN LATERAL` no devuelve ninguna
fila para él.

Para devolver también las filas del lado izquierdo cuya consulta lateral no
devuelve filas, usa `LEFT JOIN LATERAL (...) AS o ON true`. En ese caso, las
columnas del lado derecho son `NULL`. `LATERAL` funciona con una coma y con los
joins `CROSS`, `INNER` y `LEFT`. `RIGHT JOIN LATERAL` devuelve `CADB0400`.
`CROSS APPLY` y `OUTER APPLY` devuelven un error de sintaxis.

Un nombre se resuelve en la consulta lateral, o si no, en los orígenes de la
izquierda, o si no, en las consultas que la contienen. Un origen lateral no
puede leer un origen que está a su derecha. Una tabla derivada que no es
`LATERAL` no puede leer otros elementos de la misma cláusula `FROM`. Un segundo
origen lateral puede leer los resultados del primero.

Los argumentos de las funciones de tabla pueden leer columnas de la izquierda,
y no necesitas escribir `LATERAL`.

```camussql
SELECT t.id, n FROM tasks AS t, generate_series(1, t.repetitions) AS n;
```

Esto también funciona con las funciones de tabla JSON, como
`jsonb_each(t.payload)`, y con las funciones de tabla de las extensiones. Los
argumentos que no hacen referencia a una columna se evalúan una sola vez. Las
tablas derivadas y las listas VALUES necesitan un LATERAL explícito para hacer
referencia a la izquierda.

El planificador conserva el orden de joins escrito y usa nested loops para los
orígenes laterales. `EXPLAIN` marca el join como `lateral`. Los valores
repetidos del lado izquierdo pueden compartir un resultado pequeño dentro de la
sentencia; los cuerpos volátiles se ejecutan otra vez por cada fila del lado
izquierdo. Los orígenes laterales funcionan en las vistas y en las escrituras
que leen una consulta, como `INSERT ... SELECT` y `UPDATE ... FROM`. `LATERAL`
es una palabra reservada; usa acentos graves para los identificadores llamados `` `lateral` ``.

## Orígenes VALUES {#values-sources}

Una lista `VALUES` te da una relación pequeña, y no necesitas crear una tabla.
Puedes hacer un join entre mapeos inline y filas guardadas, o usarlos en
[escrituras con join](/docs/sql-writes#joined-writes).

```camussql
SELECT p.id, v.label
FROM products AS p
JOIN (VALUES (1, 'featured'), (3, 'clearance')) AS v (id, label)
  ON v.id = p.id;
```

```text
┌────┬───────────┐
│ id │ label     │
├────┼───────────┤
│ 1  │ featured  │
│ 3  │ clearance │
└────┴───────────┘
2 rows in set (00:00:00.0011044)
```

El alias de la relación es obligatorio. Si no das una lista de columnas, las
columnas se llaman `column1`, `column2`, y así sucesivamente. Una lista más
corta cambia el nombre de las primeras columnas. Demasiados nombres, o filas de
ancho desigual, devuelven un error. Un elemento puede ser cualquier expresión,
como un parámetro o una subconsulta escalar. `DEFAULT` devuelve un error, y
también los agregados integrados y las llamadas a funciones de ventana. Un
agregado de una extensión se evalúa sobre la única fila de su elemento.

Los tipos de las columnas siguen las
[reglas de UNION](/docs/sql-queries#match-columns-and-types). Los enteros y los
números de punto flotante se amplían. Texto y números en una misma columna
devuelven un error. Una columna que solo tiene valores `NULL` no tiene tipo.
Solo `ORDER BY` garantiza el orden del resultado.

`LATERAL` puede expandir cada fila del lado izquierdo en varios valores con
nombre.

```camussql
SELECT p.id, v.dimension, v.size
FROM packages AS p
CROSS JOIN LATERAL (VALUES ('width', p.width), ('height', p.height))
  AS v (dimension, size);
```

Un origen `VALUES` funciona donde funciona una tabla derivada, como en una
vista o en una escritura con join. `SHOW CREATE` muestra la sintaxis `VALUES`
de una vista.

Una sentencia `VALUES (1), (2)` independiente devuelve un error de sintaxis,
igual que un cuerpo `WITH c AS (VALUES ...)`. Envuélvelos en
`SELECT * FROM (VALUES ...) AS v`. Las cláusulas como `ORDER BY` y `LIMIT` no
pueden ir dentro de los paréntesis de `VALUES`.

Una lista se ejecuta como una tabla derivada de filas unidas con `UNION ALL`.
Para miles de filas reutilizables, usa una tabla guardada. `EXPLAIN` muestra la
lista como un nodo `values` con el detalle `alias=v, rows=N`.

## Comprueba el plan {#check-the-plan}

La elección del plan importa sobre todo en las consultas con varios orígenes.
`EXPLAIN` muestra la estrategia de join elegida y si CamusDB usó un índice.

```camussql
EXPLAIN SELECT u.email, p.title
FROM app_users u
JOIN posts p ON p.user_id = u.id;
```

Consulta [EXPLAIN](/docs/explain) para la referencia de la salida, y
[Planificación de consultas](/docs/query-planning) para las reglas detrás de la
elección.
