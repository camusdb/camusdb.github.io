---
sidebar_position: 4.4
translation_source: a896e7a3d4e6019e5a37d762fcf8a9678f647c40
---

# Funciones JSON

Las funciones JSON leen valores de texto JSON guardado en un valor `STRING`, por
ejemplo el payload de un evento que una aplicación guarda como texto. El JSON no
válido devuelve `NULL`. Esto significa que una fila incorrecta no detiene la
consulta. Para encontrar las filas incorrectas, usa `json_valid`.

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `json_valid(json)` | `BOOL` | Si `json` es texto JSON válido. `NULL` devuelve `false`. |
| `json_type(json)` | `STRING` | El tipo del valor raíz: `object` / `array` / `string` / `number` / `boolean` / `null`. |
| `json_extract(json, path)` | `STRING` | El texto JSON en `path`. Un valor de cadena se devuelve con sus comillas. |
| `json_value(json, path)` | El tipo del valor | El valor escalar en `path`. Consulta [Tipos de valor](#value-types). |
| `json_array_length(json)` | `INT64` | La longitud del array raíz. |
| `json_array_length(json, path)` | `INT64` | La longitud del array en `path`. |
| `json_contains(value, candidate)` | `BOOL` | Si `value` contiene `candidate`. Consulta [Reglas de contención](#containment-rules). |

Un valor que falta devuelve `NULL`, y una llamada mal formada devuelve
`CADB0400`.

| Entrada | Resultado |
| --- | --- |
| Texto JSON no válido, o un argumento `NULL` | `NULL`. `json_valid` devuelve `false`. |
| Una ruta que no está en el documento | `NULL` |
| `json_array_length` de un valor que no es un array | `NULL` |
| Un argumento que no es `STRING` ni `JSONB` | `CADB0400` |
| Una ruta que la [sintaxis de rutas](#json-paths) no admite | `CADB0400` |

Un argumento `STRING` puede tener como máximo 64 niveles de anidamiento. Para
estas funciones, el texto con más niveles es JSON no válido. Un argumento
`JSONB` puede anidarse hasta el límite de los documentos, que es de 512 niveles.
Para los documentos con mucho anidamiento, deberías usar `JSONB`.

:::tip
Para guardar y consultar documentos JSON, usa una
[columna `JSONB`](/docs/json). Valida los documentos al escribirlos, admite los
operadores de PostgreSQL y las funciones `jsonb_*`, y puede usar un índice GIN.
Las funciones de esta página leen un argumento `JSONB` como su texto.
:::

## Rutas JSON {#json-paths}

Una ruta empieza con `$`, el valor raíz. Cada paso después de él lee un nivel
del documento.

| Paso | Significado |
| --- | --- |
| `.name` | Una propiedad de un objeto. El nombre puede tener letras, dígitos y `_`. |
| `[n]` | Un elemento de un array. Los índices empiezan en 0. |

Por ejemplo, `$.meta.enabled` lee una propiedad anidada, y `$.tags[1]` lee el
segundo elemento de un array.

Otra sintaxis, como `$.*` o `$.tags[-1]`, devuelve `CADB0400`. Sin embargo, una
fila en la que falta un paso anterior devuelve `NULL`. Una propiedad cuyo nombre
tiene otros caracteres, como `order-id`, no se puede leer con una ruta. Haz un
cast del texto a `JSONB` y usa el operador `->>`.

```camussql
SELECT CAST(payload AS JSONB) ->> 'order-id'
FROM orders;
```

## Tipos de valor {#value-types}

El tipo del resultado de `json_value` sigue el tipo del valor JSON.

| Valor JSON | Resultado |
| --- | --- |
| Un número que cabe en `INT64` | `INT64` |
| Otro número | `FLOAT64`. Un número fuera del rango de `FLOAT64` devuelve `NULL`. |
| Una cadena | `STRING` |
| `true` o `false` | `BOOL` |
| `null`, un objeto o un array | `NULL` |

El tipo puede ser diferente en cada fila. Un resultado `STRING` en una operación
aritmética devuelve `CADB0400`. Si un documento puede guardar un número como
cadena, haz un cast del resultado, por ejemplo
`CAST(json_value(payload, '$.count') AS INT64)`.

## Ejemplos {#examples}

En estos ejemplos, una fila de la tabla `robots` tiene el `payload`
`{"tags":["a","b"],"meta":{"count":3,"enabled":true}}`.

```camussql
SELECT name
FROM robots
WHERE json_valid(payload) = true
  AND json_type(payload) = 'object';

SELECT json_extract(payload, '$.tags[1]')
FROM robots;
-- "b", con sus comillas

SELECT json_value(payload, '$.meta.count')
FROM robots;
-- 3, como INT64

SELECT json_array_length(payload, '$.tags')
FROM robots;
-- 2

SELECT json_contains(
  '{"meta":{"enabled":true,"count":3}}',
  '{"meta":{"enabled":true}}'
);
-- true
```

## Reglas de contención {#containment-rules}

`json_contains(value, candidate)` compara la estructura de dos valores JSON.

- Un candidato que es un objeto coincide cuando el objeto del valor tiene cada
  propiedad del candidato, y el valor de cada propiedad contiene el valor
  correspondiente del candidato.
- Un candidato que es un array coincide cuando cada elemento del candidato está
  contenido en al menos un elemento del array del valor. El orden no importa.
- Un candidato escalar coincide con un valor igual del mismo tipo JSON. Los
  números `1` y `1.0` son iguales.

El candidato debe tener el mismo tipo JSON que el valor. Por ejemplo,
`json_contains('[1, 2]', '1')` devuelve `false`. Ten en cuenta que esto es
diferente del operador `@>` de PostgreSQL, que sí encuentra un escalar dentro de
un array.
