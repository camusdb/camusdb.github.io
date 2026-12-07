---
sidebar_position: 4.5
translation_source: 01ad562019ccdf9cebbac0ea5daf42b5078ab153
---

# Funciones de expresiones regulares

Las funciones de expresiones regulares aplican una expresión regular (*regex*) a
un valor `STRING`. Úsalas para validar un formato, extraer partes de un valor o
limpiar texto. Puedes usarlas donde se permite una función escalar, por ejemplo
en una cláusula `WHERE` o en una restricción `CHECK`.

CamusDB también admite los operadores de coincidencia de PostgreSQL, como `~` y
`~*`. Usa `regexp_like` cuando necesitas un argumento de flags, o cuando una
función se lee con más claridad.

## Las funciones {#the-functions}

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `regexp_like(text, pattern [, flags])` | `BOOL` | Si `text` coincide con `pattern`. |
| `regexp_match(text, pattern [, flags])` | `ARRAY<STRING>` o `NULL` | La primera coincidencia, como un array. Tiene los grupos de captura si el patrón tiene grupos. Si no, tiene la coincidencia completa. |
| `regexp_replace(text, pattern, replacement [, flags])` | `STRING` | Reemplaza la primera coincidencia. Con el flag `g`, reemplaza todas las coincidencias. |
| `regexp_count(text, pattern [, start [, flags]])` | `INT64` | Cuenta las coincidencias que no se solapan, desde la posición `start`. |
| `regexp_instr(text, pattern)` | `INT64` | La posición inicial de la primera coincidencia, o `0` si no hay ninguna. |
| `regexp_instr(text, pattern, start, N, endoption, flags, subexpr)` | `INT64` | La posición de la coincidencia número N, o de un grupo de captura. |
| `regexp_substr(text, pattern)` | `STRING` o `NULL` | La primera subcadena que coincide. |
| `regexp_substr(text, pattern, start, N, flags, subexpr)` | `STRING` o `NULL` | La coincidencia número N, o un grupo de captura. |
| `regexp_split_to_array(text, pattern [, flags])` | `ARRAY<STRING>` | Divide `text` en cada coincidencia. |

Las posiciones empiezan en 1. `regexp_matches` y `regexp_split_to_table`
devuelven conjuntos, y todavía no se admiten. Devuelven `CADB0400`. Usa
`regexp_match` y `regexp_split_to_array`.

## Ejemplos {#examples}

Encuentra las filas que coinciden con un patrón:

```camussql
SELECT name
FROM customers
WHERE regexp_like(email, '^[^@]+@example\.com$', 'i');
```

Extrae los grupos de captura de la primera coincidencia:

```camussql
SELECT regexp_match('invoice-2026-0007', 'invoice-(\d{4})-(\d+)') AS parts;
-- ["2026", "0007"]
```

Reemplaza la primera coincidencia, o todas las coincidencias con el flag `g`:

```camussql
SELECT regexp_replace('aabbcc', 'b', 'X');        -- "aaXbcc"
SELECT regexp_replace('aabbcc', 'b', 'X', 'g');   -- "aaXXcc"
```

En el texto de reemplazo, una referencia inversa (*back reference*) como `\1` se
refiere a un grupo de captura, como en PostgreSQL. `\&` se refiere a la
coincidencia completa:

```camussql
SELECT regexp_replace(
  '2026-07-13',
  '(\d{4})-(\d{2})-(\d{2})',
  '\3/\2/\1'
);
-- "13/07/2026"
```

Un signo de dólar en el texto de reemplazo es un carácter literal:

```camussql
SELECT regexp_replace('foo', '(o)', 'x$1');
-- "fx$1o"
```

Cuenta las coincidencias, y encuentra una posición:

```camussql
SELECT regexp_count('ababab', 'ab');              -- 3
SELECT regexp_instr('hello world', 'world');      -- 7
```

Extrae la segunda palabra:

```camussql
SELECT regexp_substr('abc def ghi', '\w+', 1, 2);
-- "def"
```

Divide el texto en un array:

```camussql
SELECT regexp_split_to_array('one,two,three', ',');
-- ["one", "two", "three"]
```

## Flags {#flags}

El argumento opcional `flags` es un `STRING` de cero o más caracteres de flag:

| Flag | Significado |
| --- | --- |
| `i` | Una coincidencia que no distingue entre mayúsculas y minúsculas. |
| `c` | Una coincidencia que distingue entre mayúsculas y minúsculas. Cancela un `i` anterior en la misma cadena. |
| `m` | Modo multilínea. `^` y `$` pueden coincidir en los límites de las líneas. |
| `n` | Un alias del modo multilínea. |
| `s` | Modo de una sola línea (*singleline*). `.` puede coincidir con un salto de línea. |
| `x` | Los espacios sin escapar del patrón se ignoran. |
| `g` | Reemplazo global para `regexp_replace`. Las demás funciones lo ignoran. |

Un flag desconocido devuelve `CADB0400`.

## Reglas de coincidencia {#matching-rules}

Un patrón puede coincidir en cualquier lugar de la cadena. Para que coincida con
el valor completo, usa `^` y `$`:

```camussql
SELECT regexp_like('abc123', '^abc\d+$');
```

CamusDB usa el motor de expresiones regulares de .NET, que admite las
construcciones comunes, como los grupos de captura. Las clases POSIX con nombre,
como `[[:alpha:]]`, no se admiten. Un patrón así no es un error, pero coincide
con un texto diferente. Usa `\p{L}` o `[a-zA-Z]`.

`regexp_match` devuelve la primera coincidencia:

- Si el patrón no tiene grupos de captura, el resultado es un array de un
  elemento con la coincidencia completa.
- Si el patrón tiene grupos de captura, el array tiene los grupos. Un grupo que
  no coincidió es `NULL`.
- Si no hay ninguna coincidencia, el resultado es `NULL`.

Los argumentos de inicio y las posiciones que se devuelven cuentan puntos de
código Unicode desde 1. Sin embargo, la búsqueda de coincidencias usa unidades
UTF-16. Por ejemplo, `regexp_count('🙂', '.')` devuelve 2. PostgreSQL devuelve 1.
Un resultado con la mitad de un par sustituto devuelve `CADB0400`. Si puedes,
nombra el carácter en el patrón: `regexp_replace('a🙂', '🙂', 'b')` devuelve `ab`.

Los argumentos de posición de `regexp_instr` y `regexp_substr` siguen estas
reglas:

- `start` y `N` deben ser `1` o más, y deben caber en un entero de 32 bits.
- `subexpr` selecciona un grupo de captura. `0` significa la coincidencia
  completa.
- Con `endoption = 0`, `regexp_instr` devuelve el inicio de la coincidencia. Con
  `endoption = 1`, devuelve la posición después de la coincidencia.
- Si no se encuentra la coincidencia o el grupo, `regexp_instr` devuelve `0`. En
  ese caso, `regexp_substr` devuelve `NULL`.

Si el patrón no coincide, `regexp_split_to_array` devuelve la cadena como un
array de un elemento. Un patrón vacío divide la cadena en sus caracteres.

Con un argumento `start`, `^` se refiere al inicio de la cadena, y no a la
posición de inicio. En el modo multilínea, `^` y `$` también pueden coincidir en
los límites de las líneas.

## Valores NULL y errores {#nulls-and-errors}

Una función de expresiones regulares devuelve `NULL` si una entrada obligatoria
es `NULL`. Si las entradas no son `NULL`, y no se encuentra la coincidencia, una
función de posición devuelve `0`.

Un patrón mal formado devuelve `CADB0400`. Los argumentos no válidos, como un
flag desconocido, también devuelven `CADB0400`.

`regex_match_timeout_ms` (por defecto, 250) limita el tiempo de una
coincidencia. `regex_cache_max_entries` (por defecto, 1024) limita los patrones
compilados en la memoria de un nodo. Consulta la
[referencia de ajustes](/docs/settings-reference).
