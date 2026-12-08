---
sidebar_position: 4.5
translation_source: 326b0136ca4b5f816a953c3cb7223ea329b3de57
---

# Funciones de conversión

Las funciones de conversión cambian un valor de un tipo a otro. Por ejemplo,
puedes leer un número que se guardó como texto, o mostrar un UUID como texto en
un reporte. Cada función tiene las mismas reglas que el `CAST` correspondiente,
y `value::type` es igual que `CAST(value AS type)`. Una entrada `NULL` devuelve
`NULL`.

Estas tres consultas devuelven el mismo texto.

```camussql
SELECT to_string(year) AS year_text FROM robots;
SELECT CAST(year AS STRING) AS year_text FROM robots;
SELECT year::STRING AS year_text FROM robots;
```

## Las funciones {#the-functions}

Un valor que ya tiene el tipo del resultado se devuelve sin cambios. La tabla
lista los otros tipos de entrada de cada función.

| Función | Devuelve | Otras entradas |
| --- | --- | --- |
| `to_string(value)` | `STRING` | Todos los tipos escalares. Consulta [Representación de texto de cada tipo](#text-form-of-each-type). |
| `to_int64(value)` | `INT64` | `FLOAT64` / `FLOAT32` / `NUMERIC` / `BOOL` / un número `JSONB` / texto de un entero. Una fracción se redondea con la mitad alejándose de cero, y `true` se convierte en `1`. |
| `to_float64(value)` | `FLOAT64` | `FLOAT32` / `INT64` / `NUMERIC` / `BOOL` / un número `JSONB` / texto numérico. `'Infinity'` y `'NaN'` también son texto válido. |
| `to_float32(value)` | `FLOAT32` | `FLOAT64` / `INT64` / `NUMERIC` / texto numérico. |
| `to_bool(value)` | `BOOL` | Un booleano `JSONB` / el texto `true` o `false`, en mayúsculas o en minúsculas. |
| `to_date(value)` | `DATE` | `DATETIME` / texto con la forma `yyyy-MM-dd`. Un datetime se convierte en su fecha en UTC. |
| `to_datetime(value)` | `DATETIME` | `DATE` / texto ISO-8601. Una fecha se convierte en la medianoche UTC. |
| `to_bytes(value)` | `BYTES` | Texto hexadecimal que empieza con `0x` o `\x`. |
| `to_id(value)` | `OID` | Texto con 24 caracteres hexadecimales en minúsculas. |
| `str_id(value)` | `OID` | Igual que `to_id`. |

Una entrada de otro tipo devuelve `CADB0400`. Por ejemplo, `to_bool(1)` y
`to_int64` de un `DATE` devuelven un error.

El texto de un entero no puede tener una fracción. Esto significa que
`to_int64('2.5')` devuelve `CADB0400`. Para redondear el texto, primero
conviértelo a `NUMERIC`, como en `to_int64(CAST('2.5' AS NUMERIC))`.

El texto de un datetime puede tener hasta siete dígitos fraccionarios, como en
`2026-03-15T12:00:00.123Z`, o un desfase horario (*offset*), como en
`2026-03-15T12:00:00+02:00`. El resultado se convierte a UTC. El texto que no
tiene un desfase se lee como UTC. Sin embargo, las
[funciones de fecha y hora](/docs/functions-datetime), como `date_trunc`,
devuelven `CADB0400` para ese texto. Ten en cuenta que, en la versión actual, el
texto con fracciones de segundo debe terminar en `Z`. Otro texto con fracciones
de segundo devuelve un error. Un desfase de solo horas, como `+00`, también
devuelve un error. Escribe `+00:00` o `Z`. Un espacio en lugar de la `T` también
devuelve un error. Para leer otros formatos, usa `to_timestamp(text, pattern)` o
`to_date(text, pattern)`. Para más información, consulta
[Formato y análisis con patrones](/docs/functions-datetime#pattern-formatting-and-parsing).

El texto de bytes debe tener un número par de dígitos hexadecimales. No se
acepta texto en Base64. Para escribir un valor bytes en SQL, también puedes usar
un literal como `X'DEADBEEF'`.

## Tipos de destino de CAST {#cast-targets}

`CAST(value AS type)` y `value::type` aceptan estos nombres de tipo.

| Nombre de tipo | Tipo del resultado |
| --- | --- |
| `string`, `char`, `varchar`, `text` | `STRING` |
| `int64`, `bigint` | `INT64` |
| `int`, `integer` | `INT64`. Un valor fuera del rango de 32 bits devuelve `CADB0420`. |
| `smallint` | `INT64`. Un valor fuera del rango de 16 bits devuelve `CADB0420`. |
| `numeric`, `decimal` | `NUMERIC` |
| `float`, `float64`, `double`, `double precision` | `FLOAT64` |
| `float32`, `real` | `FLOAT32` |
| `bool`, `boolean` | `BOOL` |
| `oid`, `id`, `object_id` | `OID` |
| `uuid`, `guid` | `UUID` |
| `date` | `DATE` |
| `datetime`, `timestamp` | `DATETIME` |
| `bytes`, `blob` | `BYTES` |
| `jsonb`, `json` | `JSONB`. Solo se convierte el texto. Para crear un documento a partir de otro valor, usa `to_jsonb`. |
| `interval` | `INTERVAL`, a partir de texto. Consulta [Intervalos](/docs/data-types#intervals). |

Los casts a enteros de menor tamaño primero redondean un float, y después
comprueban el rango. Para las reglas de redondeo, consulta
[Casts de floats a enteros](/docs/data-types#casting-floats-to-integers).

Los nombres de PostgreSQL como `float8` y `timestamptz` devuelven `CADB0400`.
Usa los nombres de la tabla.

Los casts a tipos con tamaño, como `VARCHAR(10)` o `BYTES(16)`, truncan los
valores más largos. Para ver ejemplos, consulta
[Cast a una longitud](/docs/data-types#casting-to-a-length).

## Representación de texto de cada tipo {#text-form-of-each-type}

El cast a `STRING` y `concat` usan la misma representación de texto que
`to_string`. Cada representación de texto se convierte de nuevo en el mismo
valor con la función o el cast correspondiente.

| Tipo | Representación de texto | Ejemplo |
| --- | --- | --- |
| `UUID` | En minúsculas, con guiones | `550e8400-e29b-41d4-a716-446655440000` |
| `DATE` | `yyyy-MM-dd` | `2026-03-15` |
| `DATETIME` | ISO-8601 en UTC, con siete dígitos fraccionarios | `2026-03-15T12:00:00.0000000Z` |
| `BYTES` | `\x` seguido de dígitos hexadecimales en minúsculas | `\xdeadbeef` |
| `NUMERIC` | El texto decimal más corto | `12.5` |
| `FLOAT64`, `FLOAT32` | El texto más corto que se vuelve a leer como el mismo valor | `0.1`, `1E+20`, `NaN` |
| `BOOL` | `true` o `false` | `true` |
| `INTERVAL` | Duración ISO-8601 | `P1DT2H` |
| `JSONB` | Texto JSON | `{"a": 1}` |

`to_string` de un array devuelve `CADB0400`.

## Ejemplos {#examples}

```camussql
SELECT to_int64('42'), to_float64('42.5'), to_bool('TrUe');
-- 42, 42.5, true

SELECT to_int64(2.5), to_int64(-2.5);
-- 3, -3

SELECT to_date('2026-03-15'), to_datetime('2026-03-15T12:00:00Z');
-- 2026-03-15, 2026-03-15T12:00:00Z

SELECT CAST('0xDEADBEEF' AS BYTES), to_string(X'DEADBEEF');
-- los bytes DE AD BE EF, '\xdeadbeef'

SELECT CAST('550e8400-e29b-41d4-a716-446655440000' AS UUID);

SELECT CAST('1234567890.123456789' AS NUMERIC);

SELECT '42'::INT64 + 1;
-- 43

SELECT id
FROM robots
WHERE id = str_id('507f1f77bcf86cd799439011');
```

## Errores de conversión {#conversion-errors}

Una conversión que falla hace que la sentencia falle. El mensaje nombra el valor
y la forma esperada, como un entero de 64 bits o un UUID válido.

| Causa | Error |
| --- | --- |
| Texto que no es un valor válido del tipo de destino | `CADB0400` |
| Un tipo que no se puede convertir al tipo de destino, como `INT64` a `DATE` | `CADB0400` |
| Un entero fuera del rango de destino, o `NaN` o infinito convertido a un entero | `CADB0420` |
| Un float fuera del rango de `FLOAT64` o de `FLOAT32` | `CADB0421` |
| Un valor fuera del rango de `NUMERIC` | `CADB0417` |
| Texto que no es un documento JSON válido | `CADB0418` |

Cuando el texto de una fecha tiene un carácter como una semirraya (*en dash*) en
lugar de `-`, el mensaje nombra el carácter y su posición.

## Páginas relacionadas {#related-pages}

- [Tipos de datos](/docs/data-types)
- [Funciones de cadena](/docs/functions-string)
- [Funciones de fecha y hora](/docs/functions-datetime)
- [Funciones de ID de objeto](/docs/functions-object-id)
