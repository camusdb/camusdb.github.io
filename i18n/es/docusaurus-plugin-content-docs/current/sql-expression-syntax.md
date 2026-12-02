---
sidebar_position: 2.25
translation_source: 3bf633741a86bd5a939eb16ac4444a07159e0b91
---

# Sintaxis de expresiones de PostgreSQL

CamusDB acepta las formas de expresión de PostgreSQL que son comunes en el SQL
generado y en los scripts de migración. Estas formas funcionan en CamusDB tal
como están escritas.

| Forma | Ejemplo | Significado |
| --- | --- | --- |
| Funciones de ventana | `row_number() OVER (PARTITION BY customer_id ORDER BY id)` | [Numera las filas de cada cliente](/docs/sql-queries#window-functions). |
| Literales de intervalo | `now() - INTERVAL '7 days'` | [Aritmética de calendario y de duraciones](/docs/data-types#intervals). |
| Separadores de dígitos | `200_000` | El número `200000`. |
| `^` | `2 ^ 3` | [Potencia, igual que `pow(2, 3)`](#power). |
| `%` | `i % 3` | El resto de `i / 3`, igual que `mod(i, 3)`. |
| `::` | `x::text` | Igual que `CAST(x AS text)`. |
| Subíndice | `tags[1]` | El primer elemento de un array. |
| Comparación cuantificada | `'news' = ANY (tags)` | `true` cuando el array contiene el valor. |
| Comparación cuantificada | `score > ALL (limits)` | `true` cuando el valor es mayor que todos los elementos del array. |
| Operadores JSONB | `payload ->> 'kind'` | [Leen y cambian documentos JSON](#jsonb-operators). |

Este `INSERT` usa tres de estas formas para generar filas de prueba.

```camussql
INSERT INTO orders
SELECT
  i,
  1 + (i % 200_000),
  (ARRAY['paid', 'shipped', 'delivered'])[1 + i % 3]
FROM series;
```

## Separadores de dígitos {#digit-separators}

Un literal numérico puede tener un guion bajo entre dos dígitos para
agruparlos. Los guiones bajos no cambian el valor.

```camussql
SELECT 200_000;
SELECT 1_000.000_5;
SELECT 1e1_0;
SELECT id FROM robots LIMIT 1_000;
```

La regla se aplica a todos los números, también en `LIMIT` y en tamaños como
`STRING(1_0)`. Un guion bajo que no está entre dos dígitos devuelve `CADB0406`,
como en `200_` o `1_e5`. Un nombre que empieza con un guion bajo, como `_000`,
es un identificador.

Los literales numéricos hexadecimales, como `0xFF`, no están soportados.
Devuelven `CADB0400`. Para un valor de bytes, escribe `X'FF'`.

## El operador `%` {#the--operator}

`a % b` es el resto de `a / b`. Tiene la misma precedencia que `*` y `/`, y
agrupa de izquierda a derecha.

```camussql
SELECT 1 + 7 % 3 * 2;   -- 3
SELECT 17 % 5 % 3;      -- 2
```

`%` es una llamada a la función `mod`. Esto significa que tiene los mismos tipos
de resultado y los mismos errores que `mod`.

- Dos operandos `INT64` devuelven un `INT64`. Un operando `NUMERIC` con un
  `INT64` o con otro `NUMERIC` devuelve `NUMERIC`. Un operando de punto flotante
  devuelve `FLOAT64`.
- El resultado tiene el signo del dividendo. `-7 % 3` es `-1`.
- Un operando `NULL` da `NULL`.
- Un divisor igual a cero es un error.

Las definiciones guardadas y `EXPLAIN` pueden mostrar `%` como `mod(a, b)`.

## Potencia {#power}

`a ^ b` es igual que `pow(a, b)`, y devuelve `FLOAT64`. Para XOR, usa `#`. La
precedencia de `^` es la misma que en PostgreSQL.

| Expresión | Resultado | Interpretación |
| --- | --- | --- |
| `2 * 3 ^ 2` | 18 | La potencia tiene más precedencia que la multiplicación. |
| `-2 ^ 2` | 4 | El menos unario tiene más precedencia que la potencia: `(-2) ^ 2`. |
| `2 ^ 3 ^ 2` | 64 | Las potencias agrupan de izquierda a derecha: `(2 ^ 3) ^ 2`. |

Escribe `-(2 ^ 2)` para obtener -4 y `2 ^ (3 ^ 2)` para obtener 512. Para los
argumentos `NULL` y los errores, consulta [pow](/docs/functions-math).

## Precedencia de operadores {#operator-precedence}

La tabla lista los operadores de la precedencia más alta a la más baja. Una
fila con agrupación a la izquierda agrupa de izquierda a derecha. Usa
paréntesis para que una expresión mixta sea clara.

| Operadores | Agrupación |
| --- | --- |
| `::`, subíndices de arrays | Izquierda |
| `-` unario, `~` prefijo | Derecha |
| `^` | Izquierda |
| `*`, `/`, `%` | Izquierda |
| `+`, `-` | Izquierda |
| Operadores de concatenación / de bits / de regex / JSONB | Izquierda, todos en un mismo nivel |
| `BETWEEN` / `IN` / `LIKE` / `ILIKE`, también con `NOT` | No asociativo |
| `<`, `>`, `<=`, `>=`, `=`, `<>`, `!=` | No asociativo |
| `IS` | No asociativo |
| `NOT` | Derecha |
| `AND` | Izquierda |
| `OR` | Izquierda |

Este orden es el mismo que en PostgreSQL, con una diferencia. En CamusDB, el
`~` prefijo tiene la misma precedencia que el menos unario. Por ejemplo,
`1 + 1 IS NULL` es `(1 + 1) IS NULL`. `6 | 1 & 3` es `(6 | 1) & 3`, que es 3.
Una serie de comparaciones encadenadas, como `a = b = c`, devuelve `CADB0406`.
Une las comparaciones separadas con `AND`.

Una vista o una restricción `CHECK` creada con una versión anterior mantiene su
agrupación original. Su SQL guardado tiene paréntesis que fijan la agrupación.
Por ejemplo, un `a = b IS NULL` antiguo se puede guardar como
`a = (b IS NULL)`. Para usar la agrupación actual, revisa `SHOW CREATE VIEW` o
`SHOW CREATE TABLE`, y vuelve a crear la definición.

## Patrones de LIKE e ILIKE {#like-and-ilike-patterns}

`LIKE` busca una coincidencia con la cadena completa. `%` coincide con
cualquier secuencia de caracteres, incluida una vacía. `_` coincide con un
punto de código Unicode, como un emoji. `ILIKE` ignora las mayúsculas y
minúsculas. Los saltos de línea son caracteres normales en las dos formas.

Una barra invertida escapa el siguiente carácter del patrón. En un literal de
cadena normal, las barras invertidas son caracteres literales. Una cadena con
escapes necesita dos barras invertidas.

```camussql
SELECT 'a_' LIKE 'a\_';              -- true
SELECT 'ab' LIKE 'a_';               -- true
SELECT 'a%' LIKE E'a\\%';            -- true
SELECT 'a_' LIKE 'a#_' ESCAPE '#';    -- true
SELECT 'a\b' LIKE 'a\b' ESCAPE '';    -- true; desactiva el escape
```

`ESCAPE` funciona con `LIKE` y con `ILIKE`, y con sus formas `NOT`. Su valor
puede ser un punto de código, una cadena vacía para desactivar el escape, o
`NULL` para un resultado desconocido. Puede ser un parámetro o una columna. Una
cadena de escape más larga devuelve `CADB0400`. `SHOW CREATE` y `EXPLAIN`
pueden mostrar la cláusula como `like_escape(pattern, escape)`.

Un patrón que termina con su carácter de escape devuelve `CADB0400` solo si la
comparación llega a ese carácter. Por ejemplo, `'b' LIKE 'a\'` es falso.
`'a\' LIKE 'a\'` devuelve el error. `SHOW ... LIKE` usa las mismas reglas.

**Los patrones guardados usan estas reglas desde su siguiente evaluación.** Las
versiones anteriores trataban `_` y la barra invertida como caracteres
literales. Después de una actualización, un `CHECK` puede rechazar un valor que
antes aceptaba, y los resultados de una vista pueden cambiar. Una vista
materializada conserva sus filas antiguas hasta que se vuelve a refrescar.
Escapa los guiones bajos y las barras invertidas literales en los patrones
guardados donde haga falta. Durante una actualización, los servidores de
versiones diferentes pueden dar resultados diferentes.

## Valores en listas IN {#in-list-values}

Una lista `IN` o `NOT IN` puede contener columnas, además de literales y
parámetros.

```camussql
SELECT id FROM orders WHERE status IN (preferred_status, 'pending');
```

Una columna de la lista usa el valor de la fila actual. Para una lista de
constantes, el hash se calcula una sola vez, y la lista puede usar un índice.
Una lista con una columna se evalúa para cada fila, y no puede usar un índice.
Otras expresiones en una lista, como `IN (quantity + 1, 2)`, devuelven
`CADB0406`. En esos casos, usa una subconsulta o comparaciones separadas.

## El cast `::` {#the--cast}

`x::type` es una forma corta de `CAST(x AS type)`. Usa los mismos nombres de
tipo que `CAST`, como `text` e `int`. Para la lista, consulta
[Tipos de destino de CAST](/docs/functions-conversion#cast-targets).

```camussql
SELECT '42'::int + 1;
SELECT random()::text;
SELECT @p::int64;
SELECT '42'::text::int64;
```

`::` tiene más precedencia que los otros operadores, como en PostgreSQL. En
`a + b::int`, solo se convierte `b`. Para convertir una expresión más grande,
ponla entre paréntesis, como en `(a + b)::text`. `SHOW CREATE VIEW` y las
restricciones `CHECK` muestran la forma `CAST(x AS type)`.

## Subíndices de arrays {#array-subscripts}

`value[n]` lee el elemento `n` de un array. El primer elemento es el `1`.

```camussql
SELECT tags[1] FROM posts;
SELECT (ARRAY['paid', 'shipped', 'delivered'])[1 + i % 3] FROM series;
SELECT ARRAY['a', 'b'][2];
```

Las reglas son las mismas que en PostgreSQL.

- Un índice menor que 1 o mayor que la longitud del array da `NULL`.
- Un array `NULL` o un índice `NULL` da `NULL`.
- Un índice que no es entero es un error.
- Aplicar un subíndice a un valor que no es un array es un error.

Un subíndice funciona en cualquier expresión, como una condición `WHERE` o una
restricción `CHECK`. Los slices de arrays, como `tags[1:2]`, no están
soportados. Tampoco está soportada la actualización de un solo elemento, como
`UPDATE t SET tags[1] = 'x'`.

## Elementos de arrays {#array-elements}

Cada elemento de `ARRAY[...]` puede ser cualquier expresión, como un cast o un
agregado.

```camussql
SELECT ARRAY[n::string, 'hello'] FROM t;
SELECT ARRAY[o.name, t.n::string] FROM t JOIN o ON t.id = o.id;
SELECT ARRAY[min(n), max(n)] FROM t;
```

Los elementos se convierten a un tipo común. Por ejemplo, `ARRAY[1, 2.5]` tiene
elementos `FLOAT64`. En CamusDB, `ARRAY[1, '2']` devuelve `CADB0400`. Escribe
`ARRAY[1, CAST('2' AS INT64)]` para obtener el array de enteros que PostgreSQL
inferiría.

Para las reglas de tipos, consulta
[Literales de array](/docs/data-types#array-literals). Para funciones como
`cardinality`, consulta [Funciones de arrays](/docs/functions-array).

## Subconsultas en expresiones {#subqueries-in-expressions}

Una subconsulta entre paréntesis puede ser un valor en una expresión.

| Subconsulta | Posiciones |
| --- | --- |
| No correlacionada | `WHERE` / listas del select / `HAVING` / `JOIN ON` / expresiones de escritura. También anidada en una rama `CASE` / un argumento de función / una comparación / un límite de `BETWEEN`. |
| Correlacionada: escalar / `EXISTS` / `IN` / `NOT IN` / cuantificada | `SELECT ... WHERE` / listas del select elegibles / `UPDATE ... SET` y `WHERE` / `DELETE ... WHERE` |

```camussql
SELECT id, EXISTS (SELECT 1 FROM stock_alerts WHERE active = true) AS has_alerts
FROM products;
```

Una subconsulta no correlacionada se ejecuta una sola vez. Para las posiciones
correlacionadas y los ejemplos, consulta
[Subconsultas en WHERE](/docs/joins-and-subqueries#subqueries-in-where).

## Comparaciones cuantificadas {#quantified-comparisons}

Una comparación cuantificada compara un valor con cada elemento de un array, o
con cada fila de una subconsulta. Todos los operadores de comparación funcionan
con cada cuantificador.

| Forma | Significado |
| --- | --- |
| `x op ANY (a)` | `true` cuando `x op element` es verdadero para al menos un elemento de `a`. |
| `x op SOME (a)` | Sinónimo de `ANY`. |
| `x op ALL (a)` | `true` cuando `x op element` es verdadero para todos los elementos de `a`. |

`op` es uno de los seis operadores de comparación, y `!=` es igual que `<>`.
Los nombres de los cuantificadores no distinguen entre mayúsculas y minúsculas.

El operando derecho puede ser una expresión de array o una subconsulta. Una
expresión de array puede ser un literal, una columna o un parámetro.

```camussql
SELECT * FROM posts WHERE 'news' = ANY (tags);
SELECT * FROM users WHERE id = ANY (ARRAY[1, 2, 3]);
SELECT * FROM users WHERE id = ANY (@ids);
SELECT * FROM t WHERE x = ANY (SELECT y FROM u);
SELECT * FROM t WHERE x <> ALL (SELECT y FROM u);
SELECT * FROM runs WHERE duration > ALL (ARRAY[10, 20]);
SELECT * FROM runs WHERE duration <= ANY (SELECT budget FROM limits);

CREATE TABLE posts (
  id INT64 PRIMARY KEY,
  tags ARRAY(STRING) CHECK ('banned' <> ALL (tags))
);

CREATE TABLE runs (
  id INT64 PRIMARY KEY,
  scores ARRAY(INT64) CHECK (0 < ALL (scores))
);
```

Una subconsulta no correlacionada se ejecuta una sola vez, antes de que empiece
el scan externo. Una subconsulta correlacionada lee los valores de cada fila
externa, en las
[posiciones de subconsultas](/docs/joins-and-subqueries#subqueries-in-where)
soportadas. CamusDB puede reutilizar su resultado para valores repetidos en la
misma sentencia. `IN (SELECT ...)` usa la misma regla.

Una subconsulta a la derecha no es un array. Las reglas de tipos de los
elementos de un array no se aplican a ella, y sus filas pueden tener tipos
diferentes. Cada fila se compara con el operando izquierdo con la misma regla
que usa el operador fuera de un cuantificador. Un literal `ARRAY[...]` devuelve
un error si los elementos no tienen un tipo común.

### Reglas de NULL {#null-rules}

El resultado es el mismo que el de la expansión con `OR` y `AND`, y usa sus
reglas de `NULL`.

- `x op ANY (a1, a2)` es `(x op a1) OR (x op a2)`.
- `x op ALL (a1, a2)` es `(x op a1) AND (x op a2)`.
- `ANY` es `true` cuando una comparación es `true`. `ALL` es `false` cuando una
  comparación es `false`. Una respuesta decidida se aplica, también cuando otro
  elemento es `NULL`.
- Si ninguna comparación decide la respuesta, un elemento `NULL` hace que el
  resultado sea `NULL`.
- Un valor izquierdo `NULL` da `NULL` cuando el conjunto tiene elementos.
- Un array vacío, o una subconsulta que no devuelve filas, da `false` para
  `ANY` y `true` para `ALL`. Esto también se cumple para un valor izquierdo
  `NULL`, porque no se hace ninguna comparación.
- Un array `NULL` da `NULL`. Un array `NULL` es diferente de un array vacío.

Cada comparación de elementos tiene el mismo significado que el operador fuera
de un cuantificador. Los valores numéricos mixtos se comparan por valor. Un par
que el operador no puede comparar, como un número y una cadena, devuelve el
mismo error que fuera de un cuantificador.

Una cláusula `WHERE` devuelve una fila si el resultado es `true`. Una
restricción `CHECK` falla si el resultado es `false`. Esto significa que
`CHECK ('banned' <> ALL (tags))` permite un array `NULL`. También permite un
array que contiene un elemento `NULL` y no contiene `'banned'`.

### Forma guardada {#stored-form}

Algunas formas son pruebas de pertenencia, y se guardan en una forma
equivalente. Las definiciones guardadas y `EXPLAIN` muestran esa forma.

| Escribes | CamusDB muestra |
| --- | --- |
| `x = ANY (ARRAY[1, 2])` | `x IN (1, 2)` |
| `x <> ALL (ARRAY[1, 2])` | `x NOT IN (1, 2)` |
| `x = ANY (tags)` | `array_contains(tags, x)` |
| `x <> ALL (tags)` | `NOT array_contains(tags, x)` |
| `x = ANY (SELECT y FROM u)` | `x IN (SELECT y FROM u)` |
| `x <> ALL (SELECT y FROM u)` | `x NOT IN (SELECT y FROM u)` |

`= SOME` se muestra de la misma forma que `= ANY`.

Los demás pares de operador y cuantificador se muestran como los escribiste.
Una subconsulta recibe un par de paréntesis extra.

| Escribes | CamusDB muestra |
| --- | --- |
| `x < ALL (ARRAY[1, 2])` | `x < ALL (ARRAY[1, 2])` |
| `x >= ANY (tags)` | `x >= ANY (tags)` |
| `x <> ANY (SELECT y FROM u)` | `x <> ANY ((SELECT y FROM u))` |

### Uso de índices {#index-use}

Un literal `ARRAY[...]` se convierte en una lista `IN` solo en una forma de
pertenencia, cuando todos sus elementos son constantes o parámetros. El
planificador puede usar entonces un índice sobre `x`, como para `x IN (1, 2)`.
Otras expresiones de array se convierten en una llamada a `array_contains`, que
se evalúa para cada fila.

`x = ANY (@ids)` y `x = ANY (tags)` no usan un índice. Las formas con un
operador de orden, como `<`, tampoco usan un índice. Se evalúan para cada fila.

### Formas que devuelven un error {#forms-that-return-an-error}

- Un cuantificador sin argumento, o con más de un argumento, devuelve
  `CADB0406`.
- Un cuantificador en el lado izquierdo, como en `ANY (tags) = x`, devuelve
  `CADB0400`. Un cuantificador en otra posición, como en `SELECT any(tags)`,
  también devuelve `CADB0400`.
- Un literal de array en texto, como `x = ANY ('{a,b}')`, devuelve `CADB0400`.

Una columna puede tener el nombre de un cuantificador, como `any`. La palabra es
un cuantificador solo cuando la sigue un argumento entre paréntesis en el lado
derecho de una comparación.

## Operadores JSONB {#jsonb-operators}

CamusDB acepta los operadores de PostgreSQL para documentos `JSONB`, como `->>`
y `@>`. Para la lista completa, consulta [Operadores](/docs/json#operators).

```camussql
SELECT payload -> 'user' ->> 'id'
FROM events
WHERE payload @> '{"kind": "login"}'
  AND payload ->> 'deleted_at' IS NULL;
```

Estos operadores tienen la misma precedencia que `||`, como en PostgreSQL. La
aritmética tiene más precedencia, y las comparaciones tienen menos. Pon una
extracción entre paréntesis cuando la concatenes, como en
`'kind=' || (payload ->> 'kind')`. Si omites los paréntesis, `||` se aplica
primero, y la sentencia devuelve `CADB0418`.

`#-`, sin espacio entre los dos caracteres, es el operador que elimina una
ruta. Para un XOR con un número negativo, escribe `x # -1`, con un espacio.
`x <@p` significa `x < @p`. Para los operadores junto a placeholders, consulta
[Operadores junto a placeholders y XOR](/docs/json#operators-next-to-placeholders-and-xor).

:::caution camus-cli 0.18.4 y anteriores
Estas versiones de `camus-cli` tratan `#` como el inicio de un comentario,
excepto en los operadores JSONB que empiezan con `#`. Envían solo la parte de la
línea anterior al `#`, y no devuelven ningún error. camus-cli 0.19.0 envía `#`
al servidor como XOR. Actualiza el shell antes de usar XOR en él.
:::

## Caracteres y límites de las sentencias {#characters-and-statement-boundaries}

Un carácter desconocido fuera de un texto entre comillas o de un comentario
devuelve `CADB0406` con su línea y su columna. Por ejemplo, una barra invertida
inesperada o un `$` solo es un error. Los cuerpos de C# entre comillas de dólar
(`$$ ... $$` o `$tag$ ... $tag$`) se permiten en las
[definiciones inline de funciones y triggers](/docs/csharp-extensions#inline-functions).

Los espacios en blanco pueden ser espacios, tabulaciones, saltos de línea,
saltos de página y tabulaciones verticales. Un espacio de no separación
(U+00A0) o una marca de orden de bytes (U+FEFF) no es un espacio en blanco. Si
un carácter invisible causa un error de sintaxis, revisa el SQL que copiaste.

Los identificadores sin acentos graves usan letras ASCII, dígitos y guiones
bajos. Un literal o un identificador entre acentos graves no puede contener un
salto de línea o una tabulación sin escapar. Para esos caracteres, usa una
cadena con escapes, como `E'line\nnext'`.

Una solicitud de SQL al servidor contiene una sola sentencia. Se permiten
puntos y coma extra al final, pero una segunda sentencia devuelve `CADB0406`.
Los clientes que ejecutan scripts envían cada sentencia como una solicitud
separada.
