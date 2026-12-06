---
sidebar_position: 2.15
translation_source: 37854b32bc0224fb82632b54316ff27c6c778195
---

# Restricciones CHECK

Una restricción `CHECK` evita que entren en una tabla valores no válidos, como
un precio negativo o un estado desconocido. La regla se guarda en la base de
datos. Esto significa que se aplica a todos los clientes, incluidos otros
servicios y el SQL ad hoc. La validación en el código de la aplicación solo
protege las escrituras que pasan por esa aplicación.

Una restricción CHECK es una expresión booleana, con la misma sintaxis `CHECK`
que en PostgreSQL. Se evalúa cada vez que se inserta o se actualiza una fila.

```camussql
CREATE TABLE products (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  name STRING NOT NULL,
  price FLOAT64 CHECK (price > 0)
);
```

Si un `INSERT` o un `UPDATE` hace que la expresión sea `false`, la sentencia
devuelve `CADB0303 CheckConstraintViolation`.

```text
new row violates check constraint "products_price_check"
```

## Restricciones CHECK a nivel de tabla {#table-level-checks}

Usa una restricción a nivel de tabla cuando la regla compara varias columnas, o
cuando quieres elegir el nombre de la restricción.

```camussql
CREATE TABLE products (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  price FLOAT64,
  discounted_price FLOAT64,
  CONSTRAINT valid_discount CHECK (price > discounted_price)
);
```

Una restricción CHECK a nivel de tabla también es útil para un conjunto de
valores permitidos.

```camussql
CREATE TABLE customers (
  id INT64 NOT NULL PRIMARY KEY,
  name STRING NOT NULL,
  telephone STRING,
  email STRING,
  status STRING,
  CONSTRAINT valid_status CHECK (status IN ('active', 'inactive', 'blocked'))
);
```

Una restricción CHECK a nivel de columna también puede hacer referencia a otra
columna de la misma fila.

```camussql
CREATE TABLE products (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  price FLOAT64,
  discounted_price FLOAT64 CHECK (price > discounted_price)
);
```

## Agrega o elimina una restricción CHECK {#add-or-drop-a-check}

Para agregar una restricción CHECK a una tabla, usa
`ALTER TABLE ... ADD CONSTRAINT`.

```camussql
ALTER TABLE products
ADD CONSTRAINT positive_price CHECK (price > 0);
```

Se hace un scan de las filas existentes antes de que el cambio de esquema haga
commit. Si una fila viola la nueva restricción, el `ALTER TABLE` devuelve
`CADB0303`. La restricción no se agrega.

La nueva restricción se aplica a las escrituras antes de que empiece el scan.
Esto significa que un `INSERT` o un `UPDATE` que hace commit durante el scan
también debe cumplir la nueva regla. Una fila que viola la regla no puede entrar
detrás del scan.

Para eliminar una restricción CHECK, usa su nombre.

```camussql
ALTER TABLE products DROP CONSTRAINT positive_price;
```

### Cambia el nombre de una columna con una restricción CHECK o elimínala {#rename-or-drop-a-checked-column}

Cambiar el nombre de una columna actualiza las restricciones CHECK que hacen
referencia a ella. Las restricciones conservan sus nombres y usan el nuevo
nombre de la columna en `SHOW CREATE TABLE`.

```camussql
ALTER TABLE products RENAME COLUMN price TO unit_price;
SHOW CREATE TABLE products;
```

Para eliminar una columna a la que hace referencia una restricción CHECK,
elimina primero la restricción. `DROP COLUMN` devuelve `CADB0530` y nombra la
restricción. PostgreSQL elimina la restricción CHECK que depende de la columna
como parte de `DROP COLUMN`.

## Nombres de las restricciones {#constraint-names}

Los nombres de las restricciones son únicos en una tabla. Una segunda
restricción con el mismo nombre devuelve `CADB0400`.

| Definición | Nombre de la restricción |
| --- | --- |
| `price FLOAT64 CHECK (price > 0)` | `products_price_check` |
| `CONSTRAINT valid_discount CHECK (...)` | `valid_discount` |
| `CHECK (price > 0)` | `products_checkN`, por ejemplo `products_check1` |

Para ver los nombres guardados, usa `SHOW CREATE TABLE`.

```camussql
SHOW CREATE TABLE products;
```

```text
┌──────────┬────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Table    │ Create Table                                                                                                                                                                           │
├──────────┼────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ products │ CREATE TABLE `products` ( `id` OID NOT NULL DEFAULT(gen_id()), `name` STRING NOT NULL, `price` FLOAT64 NULL, PRIMARY KEY (`id`), CONSTRAINT `products_price_check` CHECK (price > 0)); │
└──────────┴────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
1 rows in set (00:00:00.0197653)
```

Una restricción CHECK a nivel de columna no puede tener un nombre que tú elijas.
La sintaxis `price FLOAT64 CONSTRAINT positive_price CHECK (...)` devuelve un
error de sintaxis. Si necesitas un nombre estable, usa una restricción CHECK con
nombre a nivel de tabla.

## Valores NULL {#null-values}

Una restricción CHECK usa la lógica de tres valores de SQL. Una fila viola una
restricción CHECK solo si la expresión es `false`.

| Resultado de la restricción | Resultado de la escritura |
| --- | --- |
| `true` | Se acepta la fila. |
| `false` | Se rechaza la fila. |
| desconocido (`NULL`) | Se acepta la fila. |

Por ejemplo, en la siguiente tabla se permite una fila en la que `price` es
`NULL`. El resultado de la restricción `price > 0` es entonces desconocido. Si
una inserción omite una columna que admite `NULL` y la columna no tiene valor
por defecto, su valor es `NULL` en la restricción, también cuando se usa en una
expresión como `ABS(price) < 1000`.

```camussql
CREATE TABLE products (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  price FLOAT64 CHECK (price > 0)
);
```

Para exigir un valor y también comprobar su rango, usa `NOT NULL` y `CHECK`
juntos.

```camussql
CREATE TABLE products (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  price FLOAT64 NOT NULL CHECK (price > 0)
);
```

## Expresiones admitidas {#supported-expressions}

Una expresión de una restricción CHECK debe ser una condición determinista sobre
una fila.

- Comparaciones, como `=` y `<=`.
- `AND`, `OR` y `NOT`.
- Aritmética.
- `BETWEEN`.
- `LIKE` e `ILIKE`.
- Operadores de expresiones regulares, como `~` y `!~*`.
- `IS NULL` e `IS NOT NULL`.
- `IN` con una lista de literales.
- `CASE ... END`.
- Funciones escalares deterministas, y `CAST`.
- Subíndices de arrays, como `tags[1]`.

`CREATE TABLE` y `ADD CONSTRAINT` comprueban la definición antes de hacer un scan
de cualquier fila. Una definición no válida devuelve `CADB0400`.

- Una subconsulta o una función de agregado.
- Una función volátil, como `now()` o `gen_id()`.
- Una columna desconocida.
- Una condición que no es booleana, como `CHECK (v + 1)`.
- Una llamada a una función con un número incorrecto de argumentos.
- Operandos de tipos que no se pueden comparar, como una columna `STRING` y un
  número.

Una función desconocida devuelve `CADB0407`. Para más información, consulta
[Errores antes de leer filas](/docs/data-types#errors-before-reading-rows).

Un literal de cadena se convierte al tipo de la columna para tipos como `UUID` y
`DATE`. Por ejemplo, `CHECK (d > '2020-01-01')` en una columna `DATE` compara
fechas. Ten en cuenta que un literal que no es un valor válido de ese tipo es
distinto de todos los valores. Esto significa que `CHECK (u <> 'zzz')` en una
columna `UUID` no rechaza ninguna fila.

### Expresiones regulares {#regular-expressions}

Las expresiones regulares son útiles para comprobar formatos.

```camussql
CREATE TABLE users (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  username STRING NOT NULL,
  CONSTRAINT username_format
    CHECK (username ~ '^[a-zA-Z][a-zA-Z0-9_]{2,29}$')
);

CREATE TABLE products (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  sku STRING NOT NULL,
  CONSTRAINT sku_has_no_whitespace CHECK (sku !~ '\s')
);
```

Una restricción CHECK con una expresión regular sigue la misma regla de `NULL`
que las otras restricciones CHECK. Si el valor o el patrón es `NULL`, el
resultado es desconocido. Entonces se acepta la fila. Una restricción `NOT NULL`
puede rechazarla.

Un patrón mal formado devuelve `CADB0400` en `CREATE TABLE` o en
`ADD CONSTRAINT`. Un error de una expresión regular durante una escritura, como
un timeout al buscar coincidencias, devuelve `CADB0303`.

### Expresiones CASE {#case-expressions}

Usa `CASE ... END` cuando la regla depende de otra columna.

```camussql
CREATE TABLE entries (
  id INT64 NOT NULL PRIMARY KEY,
  kind STRING NOT NULL,
  value INT64 NOT NULL,
  CONSTRAINT valid_value_for_kind CHECK (
    CASE
      WHEN kind = 'discount' THEN value < 0
      ELSE value >= 0
    END
  )
);
```

### Columnas de arrays {#array-columns}

Una restricción CHECK puede comprobar una columna `ARRAY(T)` completa con
`cardinality` y `array_contains`, o una posición con un subíndice.

```camussql
CREATE TABLE posts (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  tags ARRAY(STRING)
    CHECK (cardinality(tags) <= 3 AND NOT array_contains(tags, 'banned'))
);
```

Las dos funciones devuelven `NULL` para un array `NULL`. Esto significa que un
array `NULL` pasa la restricción.

Para una regla de longitud, usa `cardinality`. Devuelve `0` para un array vacío.
`array_length(tags, 1)` devuelve `NULL` para un array vacío, y un resultado
desconocido no rechaza la fila.

`array_contains` sigue las reglas de `IN`. Si el array tiene un elemento `NULL`
y ninguna coincidencia, el resultado es desconocido. En ese caso, una
restricción CHECK sobre `NOT array_contains(...)` no rechaza la fila. Para más
información, consulta [Funciones de arrays](/docs/functions-array).

## Restricciones NOT NULL con nombre {#named-not-null-constraints}

Una restricción `NOT NULL` también puede tener un nombre. Después puedes
eliminarla por su nombre.

```camussql
CREATE TABLE employees (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  name STRING CONSTRAINT employees_name_not_null NOT NULL
);

ALTER TABLE employees DROP CONSTRAINT employees_name_not_null;
```

También puedes agregar o quitar `NOT NULL` en una columna.

```camussql
ALTER TABLE employees ALTER COLUMN name SET NOT NULL;
ALTER TABLE employees ALTER COLUMN name DROP NOT NULL;
```

`SET NOT NULL` hace un scan de la tabla antes de que el cambio de esquema haga
commit. Si una fila tiene un valor `NULL`, la sentencia devuelve `CADB0301`. La
columna no cambia. Como con una restricción CHECK, la nueva regla se aplica a
las escrituras antes de que empiece el scan.

Si `SET NOT NULL` crea una restricción sin nombre, el nombre es
`{table}_{column}_not_null`, por ejemplo `employees_name_not_null`.

Una columna de la clave primaria siempre es `NOT NULL`. `DROP NOT NULL` en una
columna así devuelve `CADB0400`.

## Códigos de error {#error-codes}

| Código | Nombre | Causa |
| --- | --- | --- |
| `CADB0301` | `NotNullViolation` | Una escritura pone `NULL` en una columna `NOT NULL`, o `SET NOT NULL` encuentra un valor `NULL`. |
| `CADB0303` | `CheckConstraintViolation` | Una fila viola una restricción `CHECK`, o `ADD CONSTRAINT ... CHECK` encuentra una fila que la viola. |
| `CADB0400` | `InvalidInput` | La definición de la restricción CHECK no es válida, o el nombre de la restricción ya existe. |
| `CADB0530` | `DependentObjectsExist` | Una restricción CHECK hace referencia a la columna que se está eliminando. |

## Páginas relacionadas {#related-pages}

- [Tablas y columnas](/docs/sql-schema)
- [Tipos de datos](/docs/data-types)
- [Insertar, actualizar y eliminar](/docs/sql-writes)
- [Búsqueda vectorial](/docs/vector-search), que usa una restricción CHECK para
  definir la dimensión de un embedding
- [Códigos de error](/docs/error-codes)
