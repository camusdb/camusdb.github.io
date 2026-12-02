---
sidebar_position: 4.1
translation_source: 3e750c74dec74559177f724f7d9ec1d6bebc8521
---

# Funciones de cadena

Las funciones de cadena limpian valores `STRING`, buscan en ellos y extraen
partes de ellos. Por ejemplo, puedes quitar los espacios alrededor de un nombre
antes de compararlo, o encontrar las filas cuyo código empieza con un prefijo.
Un argumento `NULL` devuelve `NULL`. La excepción es `concat`, que omite los
argumentos `NULL`.

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `length(text)` | `INT64` | El número de caracteres (puntos de código Unicode). Un emoji cuenta como uno. |
| `octet_length(text)` | `INT64` | El tamaño del texto en bytes UTF-8. |
| `lower(text)` | `STRING` | El texto en minúsculas. El resultado no depende de una configuración regional. |
| `upper(text)` | `STRING` | El texto en mayúsculas. El resultado no depende de una configuración regional. |
| `trim(text [, characters])` | `STRING` | Quita los espacios en blanco, o los caracteres indicados, de los dos extremos. |
| `ltrim(text [, characters])` | `STRING` | Quita los espacios en blanco, o los caracteres indicados, del inicio. |
| `rtrim(text [, characters])` | `STRING` | Quita los espacios en blanco, o los caracteres indicados, del final. |
| `substring(text, start [, length])` | `STRING` | El texto desde la posición `start`, o como máximo `length` caracteres desde ella. Las posiciones empiezan en 1. |
| `substr(text, start [, length])` | `STRING` | Igual que `substring`. |
| `strpos(text, search)` | `INT64` | La posición de la primera coincidencia, o 0 si no hay ninguna. `POSITION(search IN text)` es igual. |
| `replace(text, search, replacement)` | `STRING` | Reemplaza cada coincidencia de `search`. Un `search` vacío devuelve el texto sin cambios. |
| `contains(text, search)` | `BOOL` | Si `text` contiene `search`. |
| `starts_with(text, prefix)` | `BOOL` | Si `text` empieza con `prefix`. |
| `ends_with(text, suffix)` | `BOOL` | Si `text` termina con `suffix`. |
| `concat(value, ...)` | `STRING` | Une uno o más valores como texto. Consulta [Unir valores como texto](#join-values-as-text). |
| `like_escape(pattern, escape)` | `STRING` | Reescribe un patrón `LIKE` que usa un carácter de escape personalizado para que use `\`. Consulta [Patrones LIKE](/docs/sql-expression-syntax#like-and-ilike-patterns). |

Un argumento de otro tipo devuelve `CADB0400`. Algunas de estas funciones
también reciben un valor `BYTES` y cuentan bytes. Para más información, consulta
[Funciones de texto que también reciben bytes](/docs/functions-bytes#text-functions-that-also-take-bytes).

## Ejemplos {#examples}

En estos ejemplos, la tabla `robots` tiene los nombres `'  R2-D2 '` y `'T-800'`.

```camussql
SELECT upper(trim(name)) AS normalized_name, length(name) AS name_length
FROM robots;
-- 'R2-D2', 8 y 'T-800', 5

SELECT name
FROM robots
WHERE starts_with(lower(trim(name)), 'r2');
-- '  R2-D2 '

SELECT substring('CamusDB', 2, 3);
-- 'amu'

SELECT strpos('CamusDB', 'DB');
-- 6

SELECT replace('aba', 'a', 'z');
-- 'zbz'

SELECT concat('robot-', 7, '-', true);
-- 'robot-7-true'
```

## Mayúsculas y espacios en blanco {#case-and-white-space}

Las funciones de búsqueda comparan los caracteres de forma exacta, y distinguen
entre mayúsculas y minúsculas. Por ejemplo, `contains('Robot', 'robot')`
devuelve `false`. Para ignorar las mayúsculas y minúsculas, aplica `lower` a los
dos valores, o usa `ILIKE`. Para que una búsqueda que no distingue entre
mayúsculas y minúsculas use un índice, crea un
[índice de expresiones](/docs/sql-indexes#expression-indexes) sobre
`lower(email)`.

Con un argumento, las funciones trim quitan los espacios en blanco de Unicode,
como las tabulaciones y los saltos de línea. Esto es diferente de PostgreSQL,
donde `trim(text)` solo quita espacios. Para quitar solo espacios, pasa el
conjunto `' '`, como en `trim(name, ' ')`.

Las longitudes y las posiciones cuentan puntos de código Unicode. Para más
información, consulta
[Caracteres y Unicode válido](/docs/data-types#characters-and-valid-unicode).

Las formas del estándar SQL `TRIM(BOTH 'x' FROM name)` y
`SUBSTRING(name FROM 2 FOR 3)` devuelven un error. Usa `trim(name, 'x')` y
`substring(name, 2, 3)`.

## Reglas de substring {#substring-rules}

Un inicio menor que 1 consume parte de la longitud, como en PostgreSQL.

```camussql
SELECT substr('abcde', 0, 2);     -- 'a'
SELECT substring('abcde', -1, 3); -- 'a'
SELECT substring('abcde', -5);    -- 'abcde'
SELECT substring('abcde', 9);     -- ''
```

Un inicio más allá del final devuelve una cadena vacía. Una longitud negativa
devuelve `CADB0400`, también cuando el inicio está más allá del final.

## Unir valores como texto {#join-values-as-text}

`concat` convierte cada argumento en texto y une los resultados. Usa la misma
representación de texto que `to_string`. Por ejemplo, un `UUID` se convierte en
texto en minúsculas con guiones, y un valor `BYTES` se convierte en `\x` seguido
de dígitos hexadecimales en minúsculas. Un argumento de tipo array devuelve
`CADB0400`. Para la representación de texto de cada tipo, consulta
[Representación de texto de cada tipo](/docs/functions-conversion#text-form-of-each-type).

`concat` omite los argumentos `NULL`, y devuelve `NULL` si todos sus argumentos
son `NULL`. El operador `||` también une valores como texto. Sin embargo, `||`
devuelve `NULL` cuando un operando es `NULL`.

```camussql
SELECT concat('R2', NULL, '-D2'); -- 'R2-D2'
SELECT 'R2' || NULL || '-D2';     -- NULL
```

## Páginas relacionadas {#related-pages}

- [Funciones de expresiones regulares](/docs/functions-regex)
- [Funciones de bytes](/docs/functions-bytes)
- [Funciones de conversión](/docs/functions-conversion)
- [Longitud de cadenas y de bytes](/docs/data-types#string-and-bytes-length)
