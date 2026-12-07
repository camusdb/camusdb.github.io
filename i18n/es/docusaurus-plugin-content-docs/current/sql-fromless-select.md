---
sidebar_position: 2.45
translation_source: 72efa4b6c1964f58b99e25da3f5ca05bb7a3984b
---

# SELECT sin FROM

Un `SELECT` sin cláusula `FROM` evalúa sus expresiones contra una fila sintética
y devuelve una fila. Puedes usarlo para las comprobaciones de salud de la
conexión, para una prueba rápida de una conversión o de una función, y para las
consultas auxiliares que envían los ORM.

```camussql
SELECT 1 + 1;
```

También es la forma más corta de hacerle a la base de datos una pregunta de sí o
no:

```camussql
SELECT EXISTS (SELECT 1 FROM accounts WHERE email = @email);
```

## Formas admitidas {#supported-forms}

Las siguientes consultas evalúan expresiones, vinculan un parámetro y devuelven
dos columnas:

```camussql
SELECT upper('abc');
SELECT CAST('5' AS INT64);
SELECT CASE WHEN 1 = 1 THEN 'ok' ELSE 'fail' END;
SELECT @value;
SELECT 41 + 1 AS answer, 'ok' AS status;
```

Una columna sin nombre recibe un nombre ordinal, como `0` o `1`.

Un literal tiene un tipo SQL en los metadatos del resultado y en una tabla que
creas a partir de la consulta. Por ejemplo, `SELECT 1 AS id` devuelve una columna
`INT64`. Puedes combinar estas consultas con
[operaciones de conjuntos](/docs/sql-queries#set-operations):

```camussql
SELECT 1 AS id UNION ALL SELECT 2 ORDER BY 1;
```

Aquí, `ORDER BY` se aplica al resultado combinado.

`LIMIT` y `OFFSET` conservan u omiten la fila sintética. Las dos consultas
siguientes no devuelven filas:

```camussql
SELECT 1 LIMIT 0;
SELECT 1 LIMIT 1 OFFSET 1;
```

## Filtra la fila sintética {#filter-the-synthetic-row}

Con una cláusula `WHERE`, la fila se devuelve cuando la condición es `TRUE`.
Cuando la condición es `FALSE` o `NULL`, la consulta no devuelve filas. Puedes
usar esto para una comprobación condicional, o para una inserción que depende de
una comprobación de existencia:

```camussql
SELECT 'ready' WHERE TRUE;
SELECT 'ready' WHERE FALSE;   -- sin filas
SELECT 'seed' WHERE NOT EXISTS (SELECT 1 FROM accounts);
```

La condición debe ser booleana o `NULL`. `SELECT 5 WHERE 1` devuelve `CADB0400`.

Cuando el filtro quita la fila, las expresiones de la lista del select no se
evalúan. Sin embargo, una división constante por cero se detecta antes de la
ejecución. Esto significa que `SELECT 1 / 0 WHERE FALSE` devuelve `CADB0400`.
Para más información, consulta las
[comprobaciones de las sentencias](/docs/data-types#errors-before-reading-rows).

Una llamada a una secuencia, como `nextval('s')`, funciona en esta forma. Con una
cláusula `WHERE`, devuelve `CADB0547`, salvo que el filtro quite la fila. En ese
caso, la consulta no devuelve filas, y no se obtiene ningún valor.

## Subconsultas en la lista del select {#subqueries-in-the-select-list}

Una subconsulta en la lista del select se evalúa primero, y su resultado la
reemplaza. El ejemplo de `EXISTS` al principio de esta página funciona así.
También puedes comparar el resultado de una subconsulta escalar, o devolverlo:

```camussql
SELECT NOT EXISTS (SELECT 1 FROM accounts WHERE email = 'nobody@example.com');
SELECT (SELECT COUNT(*) FROM accounts) > 0;
SELECT (SELECT COUNT(*) FROM accounts);
```

En el nivel superior, no hay una fila externa. Esto significa que sus
subconsultas no pueden ser correlacionadas.

## En otra sentencia {#in-another-statement}

La consulta también funciona como subconsulta, como tabla derivada o como cuerpo
de una vista:

```camussql
SELECT (SELECT 1);                         -- 1
SELECT (SELECT 1 WHERE FALSE);             -- NULL
SELECT x FROM (SELECT 5 AS x) d;           -- 5
CREATE VIEW readiness AS SELECT 'ready' AS status;
```

También puede ser el origen de `INSERT ... SELECT` y de `CREATE TABLE ... AS`.

Las reglas de `WHERE`, `LIMIT` y `OFFSET` son las mismas. Los agregados y
`ORDER BY` no se admiten, y una llamada a una secuencia devuelve `CADB0547`.

Como subconsulta, puede leer una columna de la consulta externa en las
[posiciones admitidas](/docs/joins-and-subqueries#subqueries-in-where):

```camussql
SELECT u.id FROM app_users u WHERE EXISTS (SELECT 1 WHERE u.active = true);
```

`CREATE VIEW` comprueba los nombres y los tipos, pero no evalúa el cuerpo. Una
vista como `CREATE VIEW v AS SELECT 1 / 0 AS x` se crea, y una lectura de ella
devuelve el error. Una columna desconocida o un error de tipo en el cuerpo hace
que `CREATE VIEW` falle.

## Formas no admitidas {#unsupported-forms}

Las siguientes formas devuelven un error, también cuando la consulta tiene una
cláusula `WHERE`:

| Consulta | Error |
| --- | --- |
| `SELECT *` | `CADB0400`: `*` necesita una tabla. |
| `SELECT COUNT(*)` | `CADB0400`: un agregado necesita una tabla. Usa una subconsulta escalar, como `SELECT (SELECT COUNT(*) FROM accounts)`. |
| `SELECT 1 GROUP BY ...` o `SELECT 1 HAVING ...` | `CADB0406`, un error de sintaxis. |
| `SELECT 1 ORDER BY ...` | `CADB0400`: solo hay una fila que ordenar. |
| `SELECT missing_name` | `CADB0404` `UnknownColumn`. |

## EXPLAIN {#explain}

Si la consulta no tiene una cláusula `WHERE`, `EXPLAIN` devuelve un plan fijo:

```camussql
EXPLAIN SELECT 41 + 1 AS answer;
```

```text
physical  constant-source  1 row
physical  project          columns: answer
```

El plan también tiene un nodo `limit` cuando la consulta tiene `LIMIT` u
`OFFSET`.

Con una cláusula `WHERE`, el plan muestra el origen de una fila como
`function-scan` (`*single_row*`), y `EXPLAIN (ANALYZE)` mide el filtro y la lista
del select. Si la consulta no tiene una cláusula `WHERE`, `EXPLAIN (ANALYZE)`
devuelve `CADB0400`. No hay ningún acceso a tablas que medir.
