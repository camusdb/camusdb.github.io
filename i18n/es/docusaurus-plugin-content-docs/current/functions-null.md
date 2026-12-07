---
sidebar_position: 4.55
translation_source: d3a499653052c85488543fcc9ae27f13500ebd14
---

# Funciones de NULL

Un `NULL` en un resultado a menudo necesita un valor por defecto, como una
etiqueta para un tag que falta o `0` para una suma vacía. Las funciones de NULL
devuelven un valor alternativo cuando una expresión es `NULL`, o convierten un
valor en `NULL`. `IF` devuelve uno de dos valores según una condición booleana.

La mayoría de las funciones escalares devuelven `NULL` cuando un argumento es
`NULL`. Estas funciones no lo hacen.

## Las funciones {#the-functions}

| Función | Devuelve | Resultado |
| --- | --- | --- |
| `coalesce(value, ...)` | El tipo común de los argumentos | El primer argumento que no es `NULL`. Recibe uno o más argumentos. Si todos los argumentos son `NULL`, el resultado es `NULL`. |
| `ifnull(value, fallback)` | El tipo común de los argumentos | `fallback` si `value` es `NULL`; si no, `value`. La forma de dos argumentos de `coalesce`. |
| `nvl(value, fallback)` | El tipo común de los argumentos | Un alias de `ifnull`. |
| `nullif(value, other)` | El tipo de `value` | `NULL` si `value = other` es verdadero; si no, `value`. |
| `if(condition, a, b)` | El tipo común de `a` y `b` | `a` si `condition` es verdadera; si no, `b`. Consulta [IF](#if). |
| `greatest(value, ...)`, `least(value, ...)` | El tipo común de los argumentos | El argumento más grande o más pequeño que no es `NULL`. Consulta [GREATEST y LEAST](#greatest-and-least). |

Para el tipo común, consulta [Reglas de tipos](#type-rules).

## Ejemplos {#examples}

Devuelve una etiqueta cuando `tag` es `NULL`:

```camussql
SELECT name, COALESCE(tag, 'untagged') AS tag
FROM items;
```

Usa más de dos opciones:

```camussql
SELECT COALESCE(preferred_name, display_name, username, 'anonymous') AS label
FROM users;
```

Dale un valor por defecto a un agregado. Un `SUM` sobre ninguna fila devuelve
`NULL`:

```camussql
SELECT COALESCE(SUM(amount), 0) AS total
FROM sales
WHERE category = 'missing';
```

Evita la división por cero. Una fila donde `cnt` es `0` devuelve `NULL`, y la
consulta no falla:

```camussql
SELECT id, total / NULLIF(cnt, 0) AS ratio
FROM counts;
```

Convierte una cadena vacía en `NULL`, y después aplica un valor alternativo:

```camussql
SELECT COALESCE(NULLIF(tag, ''), 'untagged') AS tag
FROM items;
```

## IF {#if}

Usa `IF(condition, true_result, else_result)` para un valor condicional:

```camussql
SELECT IF(quantity > 0, 'in stock', 'sold out') AS availability
FROM inventory;
SELECT IF(true, 1, 1 / 0); -- devuelve 1; el resultado que no se usa no se evalúa
```

Una condición verdadera devuelve el segundo argumento. Una condición falsa o
`NULL` devuelve el tercero. La condición debe ser `BOOL`: `IF(1, 2, 3)` devuelve
`CADB0400`. Los dos resultados necesitan un tipo común, igual que las ramas de
una expresión `CASE`.

## NULLIF {#nullif}

`nullif(value, other)` es lo contrario de `ifnull`. Es igual que
`CASE WHEN value = other THEN NULL ELSE value END`.

- La comparación usa las reglas de `=`. Por ejemplo, `nullif(2, 2.0)` y
  `nullif(NUMERIC '2', 2)` devuelven `NULL`.
- Si `value` es `NULL`, el resultado es `NULL`.
- Si `other` es `NULL`, la comparación es desconocida. El resultado es `value`.
- El resultado tiene el tipo de `value`. Por ejemplo, `nullif(1, 2.5)` devuelve
  el valor `INT64` `1`.
- Los dos argumentos se evalúan.

## GREATEST y LEAST {#greatest-and-least}

Usa `GREATEST` para un límite inferior, o `LEAST` para un límite superior:

```camussql
SELECT GREATEST(0, stock - @sold) AS remaining FROM inventory;
SELECT LEAST(total, @discount_cap) AS capped_discount FROM orders;
SELECT GREATEST(NULL, 2, 1); -- 2
```

Los argumentos `NULL` se ignoran. El resultado es `NULL` si todos los argumentos
son `NULL`. Este es el comportamiento de PostgreSQL. En MySQL, un solo argumento
`NULL` hace que el resultado sea `NULL`.

Los argumentos tienen un tipo común: `GREATEST(3, 2.5)` devuelve el valor
`FLOAT64` `3.0`. Todos los argumentos se evalúan. Los valores se comparan según
el orden de SQL. Esto significa que `NaN` está por encima de infinito, y que la
comparación de cadenas distingue entre mayúsculas y minúsculas:
`GREATEST('a', 'B')` devuelve `'a'`. Para comparar valores entre filas, usa
`MAX` o `MIN`.

## Reglas de tipos {#type-rules}

Estas funciones y `CASE` usan las mismas
[reglas de resultados condicionales](/docs/data-types#conditional-result-types).
El tipo del resultado sale de los tipos de todos los argumentos, también de los
argumentos que una fila no usa. Los tipos numéricos se amplían. Los tipos que no
se pueden combinar devuelven `CADB0400` antes de leer las filas.

Por ejemplo:

- `COALESCE(score, 3.5)` devuelve `FLOAT64` cuando `score` es `INT64`. Un
  `score` que no es `NULL` también se convierte.
- `COALESCE(1, 'fallback')` devuelve `CADB0400`. Una cadena no se convierte en
  un número.
- `COALESCE(d, DATE '2026-01-01')` devuelve `DATE`. Para combinar una columna de
  fecha con una columna `STRING`, haz un cast de la cadena:
  `COALESCE(d, CAST(s AS DATE))`.

El mensaje de error nombra los dos tipos:

```text
CamusException (CADB0400): No common type for the results of COALESCE: Integer64 and String; write a CAST to make the types agree
```

## Orden de evaluación {#evaluation-order}

`COALESCE` y sus formas de dos argumentos evalúan los argumentos de izquierda a
derecha. Se detienen en el primer valor que no es `NULL`:

```camussql
SELECT COALESCE(1, 1 / 0); -- 1; la división no se evalúa
SELECT COALESCE(NULL, 2);  -- 2
```

Un error de tipo no se omite. `COALESCE(1, upper('a'))` devuelve `CADB0400`:
`upper` devuelve `STRING`, y `STRING` e `INT64` no tienen un tipo común. Una
llamada a una función integrada con tipos de argumentos conocidos da su tipo de
resultado, también cuando no se evalúa. Por ejemplo, `COALESCE(1, sqrt(4.0))`
devuelve `FLOAT64`.

Algunos valores se calculan antes que la expresión de la fila. Que un argumento
no se use no evita sus errores:

- Una subconsulta no correlacionada. Por ejemplo,
  `COALESCE(1, (SELECT id FROM orders))` devuelve `CADB0400` si la subconsulta
  devuelve más de una fila.
- Un agregado, como `SUM(1 / cnt)`.
- Una función de ventana.

Esto también se aplica a `IF`. Una subconsulta correlacionada se evalúa para
cada fila, y se omite en un argumento que no se usa.
