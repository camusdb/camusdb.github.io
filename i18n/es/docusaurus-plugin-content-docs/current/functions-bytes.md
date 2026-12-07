---
sidebar_position: 4.25
description: "Convierte valores bytes a hexadecimal, base64 y texto, lee y cambia bytes y bits individuales, y genera bytes aleatorios. Los nombres y las reglas siguen a PostgreSQL."
translation_source: f9948559f4dc5ee5d736b655aa5f938a3ca2a509
---

# Funciones de bytes

Usa estas funciones para trabajar con datos binarios en SQL. Por ejemplo, puedes
mostrar un token como texto hexadecimal, leer un payload en base64 de una API o
comprobar un bit de flag en un encabezado. Los nombres y las reglas siguen a
PostgreSQL, y algunos nombres de MySQL también están disponibles. Para las
funciones de resumen (*digest*), como `md5` y `sha256`, consulta
[Funciones hash](/docs/functions-hash).

Todas las funciones devuelven `NULL` cuando un argumento es `NULL`. Una entrada
no válida devuelve `CADB0400 InvalidInput`, por ejemplo un nombre de formato
incorrecto o un desplazamiento más allá del final. Ninguna función devuelve un
resultado parcial.

Un literal de bytes se escribe `X'DEADBEEF'`. Para las formas de literal y de
texto de `bytes`, consulta [Tipos de datos](/docs/data-types).

## Convierte entre bytes y texto {#convert-between-bytes-and-text}

| Función | Resultado | Notas |
| --- | --- | --- |
| `encode(bytes, format)` | `string` | `format` es `'hex'`, `'base64'` o `'escape'`, en mayúsculas o en minúsculas. |
| `decode(string, format)` | `bytes` | El inverso de `encode`: `decode(encode(b, f), f) = b` para cada formato. |
| `hex(x)` | `string` | MySQL. El texto hexadecimal en mayúsculas de un valor `bytes`, de los bytes UTF-8 de un `string` o de un `int64`. |
| `unhex(string)` | `bytes` | MySQL. Dígitos hexadecimales en mayúsculas o en minúsculas. |
| `to_base64(x)` | `string` | MySQL. El base64 de un valor `bytes`, o de los bytes UTF-8 de un `string`. |
| `from_base64(string)` | `bytes` | MySQL. |
| `convert_to(string, 'UTF8')` | `bytes` | Los bytes UTF-8 del texto. |
| `convert_from(bytes, 'UTF8')` | `string` | El texto que codifican los bytes UTF-8. |

```camussql
SELECT encode(X'DEADBEEF', 'hex');           -- deadbeef
SELECT encode(X'616263', 'base64');          -- YWJj
SELECT encode(X'00415C80', 'escape');        -- \000A\\\200
SELECT decode('YWJj', 'base64');             -- X'616263'
SELECT hex('abc'), hex(255), hex(-1);        -- 616263, FF, FFFFFFFFFFFFFFFF
SELECT convert_from(X'C3A9', 'UTF8');        -- é
```

### Formatos {#formats}

- **`hex`**. `encode` escribe los dígitos en minúsculas, y `decode` lee
  mayúsculas y minúsculas. Como en PostgreSQL, los espacios en blanco entre los
  pares de dígitos se ignoran. Los espacios en blanco dentro de un par, o un
  número impar de dígitos, son un error.
- **`base64`**. El alfabeto de RFC 4648 con relleno `=`. `decode` ignora los
  espacios en blanco. Esto significa que el texto con saltos de línea se
  decodifica.
- **`escape`**. Los bytes cero y los bytes de `0x80` a `0xFF` se convierten en
  escapes octales de tres dígitos (`\000`, `\377`). Una barra invertida se
  convierte en dos barras invertidas. Los demás bytes se escriben como sus
  caracteres ASCII. `decode` lee `\\` como una barra invertida y `\nnn` como un
  byte. Cualquier otra barra invertida es un error. Los caracteres que no son
  ASCII se leen como sus bytes UTF-8.

### Solo UTF-8 {#utf-8-only}

`convert_to` y `convert_from` reciben los nombres de codificación `UTF8` y
`UTF-8`, en mayúsculas o en minúsculas. Las demás codificaciones devuelven un
error. CamusDB guarda todo el texto como UTF-8.

El UTF-8 no válido en `convert_from` devuelve un error. La función no lo
reemplaza con el carácter de reemplazo U+FFFD.

### Diferencias con PostgreSQL y MySQL {#differences-from-postgresql-and-mysql}

- `encode(x, 'base64')` no agrega saltos de línea. PostgreSQL agrega uno después
  de cada 76 caracteres. `decode` lee las dos formas.
- `unhex` y `from_base64` devuelven un error para el texto mal formado. MySQL
  devuelve `NULL`.
- `unhex` devuelve un error para un número impar de dígitos. MySQL agrega un
  cero al inicio.
- `to_base64` no agrega saltos de línea. MySQL agrega uno después de cada 76
  caracteres.

## Funciones de texto que también reciben bytes {#text-functions-that-also-take-bytes}

Estas funciones reciben un valor `string` o `bytes`, y cuentan bytes en un valor
`bytes`. Cuando una función recibe dos valores, los dos deben tener el mismo
tipo. Por ejemplo, `contains(bytes, string)` es un error. Usa `convert_to` o
`convert_from` para convertir.

| Función | Resultado para bytes | Notas |
| --- | --- | --- |
| `length(x)` | `int64` | El número de bytes. Igual que `octet_length`. |
| `substring(x, start [, count])` | `bytes` | `start` cuenta desde 1. |
| `strpos(x, part)` | `int64` | La posición, contada desde 1, del primer `part` en `x`, o `0`. Un `part` vacío da `1`. |
| `position(part IN x)` | `int64` | La forma del estándar SQL de `strpos(x, part)`. |
| `trim(x [, set])`, `ltrim`, `rtrim` | `bytes` | Quita los bytes `0x00` de los extremos. Con `set`, quita los bytes que están en `set`. |
| `starts_with(x, part)`, `ends_with`, `contains` | `bool` | |

```camussql
SELECT substring(X'0102030405', 2, 3);       -- X'020304'
SELECT position(X'03' IN X'010203');          -- 3
SELECT trim(X'0000410000');                   -- X'41'
SELECT trim(X'0102030201', X'0102');          -- X'03'
SELECT trim('xyaxy', 'yx');                   -- a
```

`substring` y las funciones trim devuelven el tipo de su primer argumento.

Las funciones trim también reciben un conjunto para un `string`, como lo hace
`btrim(text, text)` de PostgreSQL. Un conjunto vacío no quita caracteres. Si
omites el conjunto, un `string` pierde los espacios en blanco de sus extremos.

### Límites de `position(part IN x)` {#limits-of-positionpart-in-x}

`IN` tiene más precedencia que los operadores aritméticos. Pon paréntesis
alrededor de un `part` que usa un operador: `position((a + b) IN x)`.

El valor `x` debe ser uno de los siguientes:

- Una columna, un literal o un parámetro.
- Una llamada a una función, un `CAST` o un `CASE`.

`x` no puede empezar con un paréntesis. En esa posición, `IN (` inicia una lista
`IN`. Una llamada así devuelve `CADB0407`. Para otra expresión, usa
`strpos(x, part)`.

## Lee y cambia bytes y bits {#read-and-change-bytes-and-bits}

| Función | Resultado | Notas |
| --- | --- | --- |
| `get_byte(bytes, n)` | `int64` | El byte en el desplazamiento `n`, de 0 a 255. |
| `set_byte(bytes, n, value)` | `bytes` | Una copia con el byte en el desplazamiento `n` cambiado. `value` va de 0 a 255. |
| `get_bit(bytes, n)` | `int64` | El bit en el desplazamiento `n`, `0` o `1`. |
| `set_bit(bytes, n, value)` | `bytes` | Una copia con el bit en el desplazamiento `n` cambiado. `value` es `0` o `1`. |
| `bit_length(x)` | `int64` | Ocho veces la longitud en bytes de un valor `bytes`, o de la forma UTF-8 de un `string`. |
| `bit_count(bytes)` | `int64` | El número de bits con el valor `1`. |

Los desplazamientos empiezan en 0, como en PostgreSQL. El bit `n` es el bit
`n % 8` del byte `n / 8`, y el bit 0 de un byte es su bit menos significativo.
Por ejemplo, el bit 15 es el bit más significativo del segundo byte.

```camussql
SELECT get_byte(X'0AFF', 1);                  -- 255
SELECT set_byte(X'0000', 1, 255);             -- X'00FF'
SELECT get_bit(X'0080', 15);                  -- 1
SELECT set_bit(X'FF', 7, 0);                  -- X'7F'
SELECT bit_count(X'FF0F');                    -- 12
```

Un desplazamiento menor que 0 o más allá del último byte (o bit) es un error. Un
valor vacío no tiene desplazamientos. Esto significa que cualquier
desplazamiento es un error.

`set_byte` y `set_bit` no cambian su entrada. Para cambiar un valor guardado,
escribe el resultado de vuelta:
`UPDATE t SET b = set_byte(b, 0, 1) WHERE id = 1`.

## Bytes aleatorios {#random-bytes}

`gen_random_bytes(n)` devuelve `n` bytes del generador criptográfico de números
aleatorios. `n` puede ir de 1 a 1024, el mismo límite que pgcrypto de
PostgreSQL.

Cada llamada devuelve bytes nuevos. Una consulta que usa la función no se guarda
en la [caché de resultados de consultas](/docs/query-result-cache).

La función no puede ser el `DEFAULT` de una columna. Un valor por defecto
volátil debe ser una llamada sin argumentos, como `gen_uuid_v7()`. Otros valores
por defecto devuelven `CADB0400`.

## Tamaños y valores grandes {#sizes-and-large-values}

Un resultado puede ser tan grande como su entrada. Cuando escribes un resultado
en una columna `bytes(N)`, el límite de longitud `N` se aplica igual que a
cualquier otro valor. Un valor demasiado largo devuelve `CADB0302 ValueTooLong`.

Las funciones leen las columnas que se guardan fuera de la fila
(`STORAGE EXTERNAL`, consulta [Valores grandes](/docs/storage-layout)) de la
misma forma que cualquier otra columna.
