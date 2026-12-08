---
sidebar_position: 4.9
translation_source: f041ca2951d3c00856fd21d1974ef594d20075af
---

# Funciones de arrays

Las funciones de arrays leen un valor `ARRAY(T)` completo. Úsalas en
proyecciones, filtros, valores por defecto y restricciones `CHECK`.

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `cardinality(array)` | `INT64` | El número de elementos, incluidos los elementos `NULL`. Un array vacío devuelve `0`. |
| `array_length(array, 1)` | `INT64` | La longitud de la primera dimensión. Un array vacío devuelve `NULL`, como en PostgreSQL. Cualquier dimensión distinta de `1` devuelve `NULL`. |
| `array_contains(array, value)` | `BOOL` | Si `value` es un elemento del array. |

Las tres funciones devuelven `NULL` para un array `NULL`.

## Longitud {#length}

Usa `cardinality` cuando un array vacío debe contar como `0`:

```camussql
SELECT cardinality(ARRAY['a', 'b', NULL]);
SELECT cardinality(ARRAY[]);
```

Usa `array_length(array, 1)` cuando quieres el comportamiento de las dimensiones
de PostgreSQL. Un array vacío no tiene una primera dimensión, y por eso devuelve
`NULL`:

```camussql
SELECT array_length(ARRAY['a', 'b'], 1);
SELECT array_length(ARRAY[], 1);
SELECT array_length(ARRAY['a', 'b'], 2);
```

## Pertenencia {#membership}

`array_contains(array, value)` sigue la misma lógica de tres valores que
`value IN (...)`:

- Un array vacío devuelve `false`, incluso cuando `value` es `NULL`.
- Un valor `NULL` devuelve `NULL`.
- Si no hay coincidencia, devuelve `NULL` cuando el array contiene un elemento
  `NULL`, y `false` en los demás casos.
- Los números se comparan por valor, y por eso
  `array_contains(ARRAY[1, 2], 2.0)` es `true`.
- Un valor que no se puede comparar con los elementos devuelve `CADB0400`, como
  en `array_contains(ARRAY[1, 2], 'a')`.

```camussql
SELECT array_contains(ARRAY['paid', 'shipped'], 'paid');
SELECT array_contains(ARRAY['paid', NULL], 'cancelled');
```

Puedes escribir la misma comprobación de pertenencia como `value = ANY(array)`.
CamusDB también admite `value = SOME(array)`, `value <> ALL(array)` y
comparaciones cuantificadas de orden, como `value > ALL(array)`. Consulta
[Sintaxis de expresiones de PostgreSQL](/docs/sql-expression-syntax#quantified-comparisons).

CamusDB todavía no admite `@>` ni `<@`.

## Restricciones CHECK {#check-constraints}

Las funciones de arrays son deterministas, y por eso puedes usarlas en una
restricción `CHECK`:

```camussql
CREATE TABLE posts (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  tags ARRAY(STRING)
    CHECK (cardinality(tags) <= 3 AND NOT array_contains(tags, 'banned'))
);
```

Una restricción `CHECK` solo rechaza `false`. Acepta `NULL`, y por eso el
ejemplo acepta un array `NULL`. También acepta un array que contiene un elemento
`NULL` y que no contiene `'banned'`, porque `NOT array_contains(...)` es
entonces desconocido, y no falso.
