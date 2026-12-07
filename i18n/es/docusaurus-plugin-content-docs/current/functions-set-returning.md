---
sidebar_position: 4.35
translation_source: da20850480da64537cee546bc4111158d43924d2
---

# Funciones que devuelven conjuntos

Una función que devuelve conjuntos devuelve filas. La usas en la cláusula
`FROM`, donde funciona como una tabla con una columna. Por ejemplo, puedes
generar datos de prueba, o crear una fila para cada número de un rango.

CamusDB ofrece `generate_series`:

```camussql
SELECT *
FROM generate_series(1, 5);
```

```text
┌─────────────────┐
│ generate_series │
├─────────────────┤
│ 1               │
│ 2               │
│ 3               │
│ 4               │
│ 5               │
└─────────────────┘
5 rows in set (00:00:00.0305745)
```

La siguiente sentencia inserta 10,000 filas:

```camussql
INSERT INTO scores (id, score)
SELECT i, i * 10
FROM generate_series(1, 10000) AS i;
```

## generate_series {#generate_series}

```camussql
generate_series(start, stop)
generate_series(start, stop, step)
```

Los argumentos y la columna del resultado son `INT64`. El paso por defecto es
`1`. La serie incluye el valor final cuando llega exactamente a él.

| Llamada | Filas |
| --- | --- |
| `generate_series(1, 5)` | `1, 2, 3, 4, 5` |
| `generate_series(5, 1, -2)` | `5, 3, 1` |
| `generate_series(1, 10, 3)` | `1, 4, 7, 10` |
| `generate_series(1, 4, 2)` | `1, 3` |
| `generate_series(7, 7)` | `7` |
| `generate_series(1, 0)` | Ninguna fila. |
| `generate_series(1, NULL)` | Ninguna fila. |
| `generate_series(1, 5, 0)` | `CADB0400`. El paso no puede ser cero. |

Un paso negativo cuenta hacia atrás. Si el paso se aleja del valor final, la
función no devuelve filas. Si el siguiente valor desborda `INT64`, la serie
termina ahí.

Un argumento puede ser cualquier expresión entera, incluido un parámetro:

```camussql
SELECT n
FROM generate_series(1 + 1, @last, abs(@step)) AS n;
```

Un argumento también puede leer las columnas de una tabla que está a su
izquierda en `FROM`. En ese caso, la función se llama una vez por cada fila de
esa tabla, con o sin la palabra clave `LATERAL`. El siguiente ejemplo usa una
tabla `tasks`:

<details>
<summary>Datos de ejemplo para este ejemplo</summary>

```camussql
CREATE TABLE tasks (
  id INT64 PRIMARY KEY,
  name STRING NOT NULL,
  repetitions INT64 NOT NULL
);

INSERT INTO tasks (id, name, repetitions) VALUES
  (1, 'Send reminder email', 3),
  (2, 'Rotate API key', 1),
  (3, 'Archive old logs', 0);
```

</details>

```camussql
SELECT t.id, n FROM tasks AS t, generate_series(1, t.repetitions) AS n;
```

```text
┌────┬───┐
│ id │ n │
├────┼───┤
│ 1  │ 1 │
│ 1  │ 2 │
│ 1  │ 3 │
│ 2  │ 1 │
└────┴───┘
4 rows in set (00:00:00.0086141)
```

La tarea 3 tiene cero repeticiones. Su serie está vacía, y el resultado no
incluye la tarea 3.

En una subconsulta, un argumento también puede leer una columna de la consulta
externa, como en
`EXISTS (SELECT 1 FROM generate_series(1, t.n) AS g WHERE g = 2)`. Para las
reglas de alcance y de joins, consulta
[Orígenes LATERAL](/docs/joins-and-subqueries#lateral).

## Alias {#aliases}

Si no das un alias, la relación y su columna se llaman las dos
`generate_series`. Un alias de la relación también es el nombre por defecto de
la columna:

```camussql
SELECT i
FROM generate_series(1, 3) AS i;
```

```text
┌───┐
│ i │
├───┤
│ 1 │
│ 2 │
│ 3 │
└───┘
3 rows in set (00:00:00.0010521)
```

Para darle un nombre a la columna, agrega un alias de columna:

```camussql
SELECT s.value
FROM generate_series(1, 3) AS s(value);
```

```text
┌───────┐
│ value │
├───────┤
│ 1     │
│ 2     │
│ 3     │
└───────┘
3 rows in set (00:00:00.0014245)
```

La lista de alias de columnas debe tener exactamente un nombre.

## Dónde puedes usarla {#where-you-can-use-it}

Puedes usar `generate_series` en cualquier lugar donde puede estar una tabla:

- Sola, o en cualquier join.
- En una tabla derivada, una vista, una vista materializada o una subconsulta
  `IN` o `EXISTS`.
- Como el origen de `INSERT ... SELECT` o de `CREATE TABLE ... AS SELECT`.
- Con `WHERE`, `GROUP BY`, `ORDER BY`, `DISTINCT`, `LIMIT` y `OFFSET`.

Las filas se producen en streaming. Un `LIMIT 10` sobre una serie muy grande se
detiene después de diez filas. La función no lee una tabla ni toma locks, y no
necesita un privilegio. Una tabla con la que haces un join necesita sus
privilegios habituales.

`EXPLAIN` muestra la función como un `function-scan`. Con argumentos literales,
la estimación de filas es exacta. Con un parámetro o una llamada a una función
como argumento, el planificador usa su estimación por defecto.

En un clúster, la serie se genera en el nodo que ejecuta la sentencia.

## Límite de filas {#row-limit}

Una lectura de una función en `FROM` puede devolver como máximo
`max_table_function_rows` filas (por defecto, `5000000`). La cuenta incluye las
filas que `WHERE` quita después. Un join que lee la función otra vez inicia una
cuenta nueva. El límite se aplica a `generate_series`, a las funciones de tabla
JSON y a las funciones de tabla de las extensiones.

La siguiente fila después del límite devuelve
`CADB0561 TableFunctionRowLimitExceeded`. Un reintento con la misma entrada
volverá a fallar. Reduce el rango, o cambia este
[ajuste del clúster en tiempo de ejecución](/docs/runtime-cluster-settings). Un
valor de `0` o menos desactiva el límite.

Un `LIMIT` que detiene la lectura antes de tiempo evita el error. Sin embargo,
un `LIMIT` después de un ordenamiento o de un agregado no puede detener la
lectura, porque el ordenamiento o el agregado necesita todas las filas de
entrada. Por ejemplo,
`SELECT n FROM generate_series(1, 1000000000) AS n LIMIT 10` devuelve diez
filas, pero un `COUNT(*)` de esa serie alcanza el límite.

## Límites actuales {#current-limits}

- Una función que devuelve conjuntos debe estar en `FROM`. En la lista del
  `SELECT`, devuelve `CADB0533`.
- Solo están disponibles las series de enteros. Un argumento de fecha devuelve
  `CADB0400`.
- `WITH ORDINALITY` y `unnest` no se admiten. Las funciones de tabla JSON y las
  de las extensiones tienen sus propias páginas de referencia.
- Un `INSERT ... SELECT` desde una serie es una sola transacción, y se le aplica
  el [límite de mutaciones de una transacción](/docs/transaction-limits).
