---
sidebar_position: 2.21
description: "Guarda, consulta e indexa documentos JSON en columnas JSONB de CamusDB, con los operadores, las funciones y los índices GIN de jsonb de PostgreSQL."
translation_source: 3474d00299f129d511aac31059517f68118b9a74
---

# Documentos JSON

Una columna `JSONB` guarda cada valor como un documento JSON. Puedes guardar
datos que no encajan en un conjunto fijo de columnas junto a tus columnas
relacionales. También puedes consultar esos datos con SQL e indexarlos. Algunos
ejemplos típicos son los payloads de eventos y los atributos de productos que
cambian según la categoría.

`JSONB` sigue a PostgreSQL. El nombre del tipo, los operadores, las funciones y
los índices GIN son los mismos. Si tu aplicación ya usa `jsonb` de PostgreSQL,
la mayor parte de su SQL funciona en CamusDB sin cambios. Para las excepciones,
consulta [Diferencias con PostgreSQL](#differences-from-postgresql).

## Ejemplo rápido {#quick-example}

```camussql
CREATE TABLE events (
  id INT64 PRIMARY KEY,
  payload JSONB NOT NULL
);

INSERT INTO events (id, payload)
VALUES (1, '{"user": {"id": 7, "tags": ["vip"]}, "kind": "login"}');
```

```camussql
-- Lee un campo como texto
SELECT payload -> 'user' ->> 'id' AS user_id FROM events;
```

```text
┌─────────┐
│ user_id │
├─────────┤
│ 7       │
└─────────┘
1 rows in set (00:00:00.0007401)
```

```camussql
-- Busca los documentos que contienen un valor
SELECT id FROM events WHERE payload @> '{"kind": "login"}';
```

```text
┌────┐
│ id │
├────┤
│ 1  │
└────┘
1 rows in set (00:00:00.0011844)
```

```camussql
-- Cambia una parte de un documento y después léelo
UPDATE events
SET payload = jsonb_set(payload, '{user,tags}', '["vip", "beta"]')
WHERE id = 1;

SELECT payload FROM events;
```

```text
┌───────────────────────────────────────────────────────────────┐
│ payload                                                       │
├───────────────────────────────────────────────────────────────┤
│ {"kind": "login", "user": {"id": 7, "tags": ["vip", "beta"]}} │
└───────────────────────────────────────────────────────────────┘
1 rows in set (00:00:00.0003869)
```

La salida tiene `kind` antes de `user`. CamusDB guarda las claves en un orden
canónico. Consulta [Qué guarda CamusDB](#what-camusdb-stores).

```camussql
-- Indexa todas las claves y los valores de la columna
CREATE INDEX events_payload_gin ON events USING GIN (payload);
```

Un **documento** es un valor JSON, por ejemplo un objeto o una cadena. Una celda
`JSONB` contiene un documento o un `NULL` de SQL. El `null` de JSON y el `NULL`
de SQL son valores diferentes: `'null'::jsonb IS NULL` es falso.

## El tipo JSONB {#the-jsonb-type}

`JSONB` es el tipo, y `JSON` es un alias. Puedes usar los dos nombres en
cualquier lugar donde va un nombre de tipo. `SHOW CREATE TABLE` muestra `JSONB`.
Las dos palabras no son reservadas. Esto significa que una tabla o una columna
puede llamarse `json` o `jsonb`.

### Escribe un documento {#write-a-document}

| Forma | Ejemplo |
| --- | --- |
| Texto que se escribe en una columna `JSONB` | `INSERT INTO t (doc) VALUES ('{"a": 1}')` |
| Literal con tipo | `JSONB '{"a": 1}'`, `JSON '[1, 2]'` |
| Cast | `'{"a": 1}'::jsonb`, `CAST(@p AS JSONB)` |
| Función constructora | `jsonb_build_object('a', 1)`, `to_jsonb(42)` |

El texto que no es JSON válido devuelve `InvalidJsonText` (`CADB0418`), y la
sentencia no escribe la fila. Las entradas no válidas son las mismas que en
PostgreSQL:

- Una coma final.
- Un cero a la izquierda, como `01`.
- `NaN`.
- Un escape de un sustituto aislado, o `\u0000` en una cadena.

Un cast solo convierte texto. Para crear un documento a partir de un valor de
otro tipo, usa `to_jsonb`, por ejemplo `to_jsonb(42)` o `to_jsonb(now())`.

### Lee un documento {#read-a-document}

- `CAST(doc AS STRING)` y `doc::string` devuelven el texto del documento.
- `->>` y `#>>` devuelven el texto de una parte del documento.
- Un documento escalar admite un cast a un número o a `BOOL`, como en
  PostgreSQL: `('42'::jsonb)::int64`. Un documento del tipo incorrecto devuelve
  el mensaje de PostgreSQL, como `cannot cast jsonb object to type bigint`. Un
  cast a `INT64` redondea con la mitad alejándose de cero.

La forma de texto es la misma que en PostgreSQL. Tiene un espacio después de
cada `:` y de cada `,`, y las claves están en el orden guardado.

```camussql
SELECT '{"b":1,   "a":[1,2]}'::jsonb;
-- {"a": [1, 2], "b": 1}
```

### Qué guarda CamusDB {#what-camusdb-stores}

Como `jsonb` de PostgreSQL, CamusDB guarda una forma canónica del documento, y
no el texto de entrada:

- **Orden de las claves.** Las claves se ordenan con las claves más cortas
  primero (por longitud en bytes UTF-8), y después por bytes. Este es el orden
  de PostgreSQL. El orden de entrada se pierde.
- **Claves duplicadas.** Gana el último valor: `'{"a": 1, "a": 2}'` guarda
  `{"a": 2}`.
- **Los espacios en blanco** se eliminan.
- **Los números son exactos.** Un número conserva todos sus dígitos y su
  escala. `1.50` se lee como `1.50`, y `123456789012345678901234567890` se lee
  sin cambios. La notación exponencial se convierte en dígitos: `1e3` se lee
  como `1000`.
- **Las cadenas** tienen los mismos caracteres. Los escapes se decodifican en la
  entrada, y la salida escapa solo lo que JSON exige.

Los números exactos importan para el dinero y los identificadores. Un documento
no pasa por un valor de punto flotante cuando se escribe o se lee.

### Compara, ordena y agrupa {#compare-sort-and-group}

Las comparaciones de valores `JSONB` usan las reglas de PostgreSQL. Esto incluye
el ordenamiento, la agrupación y los joins:

- Los tipos se ordenan como `object > array > boolean > number > string > null`.
- Un objeto con más pares es mayor. Un array con más elementos es mayor. Cuando
  las cantidades son iguales, los miembros se comparan en el orden guardado.
- Los números se comparan por valor. Esto significa que
  `'1.0'::jsonb = '1'::jsonb` es verdadero, y los dos valores quedan en un mismo
  grupo.
- Las cadenas se comparan por bytes.
- Un array vacío de primer nivel se ordena por debajo de todos los escalares de
  primer nivel, también `null`. Esta es una regla de PostgreSQL, y CamusDB
  también la usa.

Cuando comparas un documento con texto, el texto se lee como un documento:
`doc = '{"a": 1}'`. Un texto que no es JSON válido no es igual a ningún
documento.

### Dónde no puede ir JSONB {#where-jsonb-cant-go}

Un documento no tiene una codificación de claves ordenada. Esto significa que
una columna `JSONB` no puede estar en una clave primaria, en una restricción
`UNIQUE` ni en un índice ordenado. Tampoco puede estar en una clave foránea.
Para indexar una columna `JSONB`, usa un [índice GIN](#gin-indexes).

`ARRAY(JSONB)` no es un tipo. Un array de documentos es un documento:
`'[{"a": 1}, {"a": 2}]'::jsonb`.

## Operadores {#operators}

Cada operador tiene el significado de PostgreSQL.

| Operador | Operando derecho | Resultado | Ejemplo |
| --- | --- | --- | --- |
| `->` | Clave de texto o índice entero | `JSONB` | `doc -> 'user'`, `doc -> 0`, `doc -> -1` |
| `->>` | Clave de texto o índice entero | `STRING` | `doc ->> 'kind'` |
| `#>` | Ruta | `JSONB` | `doc #> '{user,tags,0}'` |
| `#>>` | Ruta | `STRING` | `doc #>> ARRAY['user', 'id']` |
| `@>` | `JSONB` | `BOOL` | `doc @> '{"kind": "login"}'` |
| `<@` | `JSONB` | `BOOL` | `'{"kind": "login"}' <@ doc` |
| `?` | Texto | `BOOL` | `doc ? 'kind'` |
| `?\|` | Array de texto | `BOOL` | `doc ?\| ARRAY['a', 'b']` |
| `?&` | Array de texto | `BOOL` | `doc ?& '{a,b}'` |
| `\|\|` | `JSONB` | `JSONB` | `doc \|\| '{"seen": true}'` |
| `-` | Texto, array de texto o entero | `JSONB` | `doc - 'tmp'`, `doc - 0`, `doc - ARRAY['a', 'b']` |
| `#-` | Ruta | `JSONB` | `doc #- '{user,tags}'` |

Reglas:

- Una **ruta** es un array de cadenas, como `ARRAY['a', 'b']`. También puedes
  escribir su forma de texto de PostgreSQL, como `'{a,b}'`. Un paso entero en
  una ruta selecciona un elemento de un array.
- Un **índice negativo** cuenta desde el final de un array.
- Una ruta que no existe devuelve `NULL` de SQL, y lo mismo ocurre con una clave
  o un índice que falta. No es un error.
- `@>` es la **contención**: cada parte del documento derecho está en el
  documento izquierdo. Un array contiene otro array cuando contiene cada uno de
  sus elementos, en cualquier orden. `'[1, 2, 3]'::jsonb @> '[3, 1]'` es
  verdadero. Por debajo del primer nivel, un escalar no contiene un array:
  `'{"a": [1]}'::jsonb @> '{"a": 1}'` es falso.
- `?` es verdadero cuando el texto es una clave de primer nivel de un objeto, un
  elemento de cadena de primer nivel de un array, o la propia cadena de primer
  nivel.
- Un **escalar de primer nivel** funciona como un array de un elemento, por
  ejemplo para `-> 0` y `@>`, como en PostgreSQL. `'"a"'::jsonb ? 'a'` es
  verdadero.
- `||` combina dos objetos, y el lado derecho gana en una clave compartida. Une
  dos arrays uno detrás del otro. Un operando escalar se convierte en un array
  de un elemento.
- El texto en el lugar de un documento se analiza como un documento:
  `doc @> '{"a": 1}'`.

Los ejemplos de `orders` y `users` de esta página usan estos datos:

<details>
<summary>Datos de los ejemplos de esta página</summary>

```camussql
CREATE TABLE orders (
  id INT64 PRIMARY KEY,
  customer_id INT64 NOT NULL,
  total NUMERIC NOT NULL,
  details JSONB NOT NULL
);

INSERT INTO orders (id, customer_id, total, details) VALUES
  (15, 1, 49.90, '{"shipping": {"city": "Berlin"}, "items": [{"sku": "MUG-01", "qty": 2}]}'),
  (16, 2, 120.00, '{"shipping": {"city": "Madrid"}, "items": [{"sku": "LAMP-02", "qty": 1}], "coupon": "WELCOME10"}'),
  (17, 1, 35.50, '{"shipping": {"city": "Berlin"}, "items": [{"sku": "TEA-03", "qty": 3}, {"sku": "MUG-01", "qty": 1}], "draft_note": "Leave at the door"}');

CREATE TABLE users (
  id INT64 PRIMARY KEY,
  name STRING NOT NULL,
  tags ARRAY(STRING)
);

INSERT INTO users (id, name, tags) VALUES
  (1, 'alice', ARRAY['admin', 'beta']),
  (2, 'bob', ARRAY['beta']),
  (3, 'carol', NULL);
```

</details>

Estas consultas usan los operadores sobre la columna `details` de `orders`:

```camussql
-- Pedidos enviados a Berlín
SELECT id FROM orders WHERE details @> '{"shipping": {"city": "Berlin"}}';
```

```text
┌────┐
│ id │
├────┤
│ 15 │
│ 17 │
└────┘
2 rows in set (00:00:00.0281239)
```

```camussql
-- Pedidos que tienen un campo coupon
SELECT id FROM orders WHERE details ? 'coupon';
```

```text
┌────┐
│ id │
├────┤
│ 16 │
└────┘
1 rows in set (00:00:00.0017898)
```

```camussql
-- La primera línea de cada pedido
SELECT id, details -> 'items' -> 0 ->> 'sku' AS first_sku FROM orders;
```

```text
┌────┬───────────┐
│ id │ first_sku │
├────┼───────────┤
│ 15 │ MUG-01    │
│ 16 │ LAMP-02   │
│ 17 │ TEA-03    │
└────┴───────────┘
3 rows in set (00:00:00.0008012)
```

```camussql
-- Marca un pedido como revisado y elimina un campo temporal
UPDATE orders
SET details = (details || '{"reviewed": true}') - 'draft_note'
WHERE id = 17;
```

### Precedencia de operadores {#operator-precedence}

Los operadores JSONB tienen más precedencia que las comparaciones, como `IS` e
`IN`. Esto significa que estos filtros funcionan como se leen:

```camussql
SELECT id FROM events WHERE payload ->> 'deleted_at' IS NULL;
SELECT id FROM events WHERE payload ->> 'kind' IN ('login', 'logout');
SELECT id FROM events WHERE payload -> 'user' ->> 'id' = '7';
```

Como en PostgreSQL, los operadores JSONB tienen la precedencia de `||`, y se
agrupan de izquierda a derecha. Por ejemplo, `'x' || payload ->> 'kind'`
significa `('x' || payload) ->> 'kind'`. Esa expresión devuelve `CADB0418`,
porque `'x'` no es un documento JSON. Para concatenar el texto extraído,
escribe `'x' || (payload ->> 'kind')`. La aritmética tiene más precedencia. Esto
significa que `payload -> 0 + 1` selecciona el elemento 1. Para más información,
consulta [Precedencia de operadores](/docs/sql-expression-syntax#operator-precedence).

### Operadores junto a placeholders y XOR {#operators-next-to-placeholders-and-xor}

- `<@` es el operador "está contenido en" si no lo sigue directamente el nombre
  de un placeholder. `x <@p` significa `x < @p`. Escribe `x <@ @p` para el
  operador.
- `#-` es el operador que elimina una ruta, como en PostgreSQL. Ten en cuenta
  que esto cambió el SQL existente: antes de `JSONB`, `x #-1` significaba
  `x XOR -1`. Para XOR, escribe `x # -1`, con un espacio.
- Los operadores `?` no entran en conflicto con los placeholders de CamusDB, que
  usan `@name`. Sin embargo, una biblioteca de cliente que usa `?` para los
  parámetros puede reescribir estos operadores. Con una biblioteca así, usa las
  funciones, como `jsonb_exists(doc, key)`.

## Funciones {#functions}

Si PostgreSQL tiene un nombre `json_*` para una función, también puedes usarlo
en CamusDB, por ejemplo `json_build_object` o `json_agg`. La excepción es
`json_array_length`, que es una [función JSON de texto](/docs/functions-json).
La mayoría de las funciones son estrictas: un argumento `NULL` de SQL devuelve
`NULL` de SQL. Como en PostgreSQL, las funciones constructoras, como
`jsonb_build_object`, convierten un valor `NULL` de SQL en `null` de JSON. Una
clave de objeto `NULL` es un error.

### Construye documentos {#build-documents}

| Función | Resultado |
| --- | --- |
| `to_jsonb(value)` (`to_json`) | El valor como documento. `INT64` y `NUMERIC` son exactos. Un float usa su texto más corto de ida y vuelta (*round-trip*), y `NaN` y los infinitos se convierten en cadenas. `DATE` se convierte en `"yyyy-MM-dd"`, y `DATETIME` se convierte en `"yyyy-MM-ddTHH:mm:ss[.fff]+00:00"`. `BYTES` se convierte en `"\x…"`. Un array se convierte en un array JSON. Un documento no cambia. |
| `jsonb_build_object(k1, v1, …)` (`json_build_object`) | Un objeto a partir de pares de clave y valor. |
| `jsonb_build_array(v1, …)` (`json_build_array`) | Un array con los argumentos. |
| `jsonb_object(text_array)`, `jsonb_object(keys, values)` (`json_object`) | Un objeto con valores de cadena, a partir de un array plano de claves y valores o de dos arrays. |

```camussql
SELECT jsonb_build_object('id', id, 'name', name, 'tags', tags) AS profile FROM users;
```

```text
┌───────────────────────────────────────────────────────┐
│ profile                                               │
├───────────────────────────────────────────────────────┤
│ {"id": 1, "name": "alice", "tags": ["admin", "beta"]} │
│ {"id": 2, "name": "bob", "tags": ["beta"]}            │
│ {"id": 3, "name": "carol", "tags": null}              │
└───────────────────────────────────────────────────────┘
3 rows in set (00:00:00.0265592)
```

El `NULL` de SQL en los `tags` de carol se convierte en `null` de JSON.

### Inspecciona documentos {#inspect-documents}

| Función | Resultado |
| --- | --- |
| `jsonb_typeof(doc)` (`json_typeof`) | El tipo del documento, como `object` o `null`. |
| `jsonb_array_length(doc)` | El número de elementos. Un objeto o un escalar es un error. El nombre `json_array_length` pertenece a las [funciones JSON de texto](/docs/functions-json). |
| `jsonb_extract_path(doc, step, …)` (`json_extract_path`) | Lo mismo que `#>`, con los pasos como argumentos. |
| `jsonb_extract_path_text(doc, step, …)` (`json_extract_path_text`) | Lo mismo que `#>>`. |
| `jsonb_exists(doc, key)` | Lo mismo que `?`. |
| `jsonb_exists_any(doc, keys)` | Lo mismo que `?\|`. |
| `jsonb_exists_all(doc, keys)` | Lo mismo que `?&`. |

### Cambia documentos {#change-documents}

| Función | Resultado |
| --- | --- |
| `jsonb_set(doc, path, value [, create_missing])` | El documento con el valor de `path` reemplazado. Cuando `create_missing` es verdadero (el valor por defecto), se agrega una última clave que falta. Un índice de array fuera de rango agrega el valor al principio o al final. |
| `jsonb_set_lax(doc, path, value [, create_missing [, null_value_treatment]])` | Como `jsonb_set`, con una regla para un valor `NULL` de SQL: `'raise_exception'`, `'use_json_null'` (el valor por defecto), `'delete_key'` o `'return_target'`. |
| `jsonb_insert(doc, path, value [, insert_after])` | El documento con el valor insertado en un array antes del índice (o después de él), o agregado en una clave nueva. Una clave existente es un error. |
| `jsonb_strip_nulls(doc)` (`json_strip_nulls`) | El documento sin los campos de objeto que son `null` de JSON, en todos los niveles. |
| `jsonb_pretty(doc)` | El texto del documento con sangrías de 4 espacios, como lo imprime PostgreSQL. |

Un elemento `NULL` de SQL en la ruta de una función de cambio es un error, como
en PostgreSQL.

### Expande documentos en filas {#expand-documents-into-rows}

Estas funciones que devuelven conjuntos van en la cláusula `FROM`. Cada una
también tiene un nombre `json_*`, como `json_each`.

| Función | Columnas |
| --- | --- |
| `jsonb_each(doc)` | `key STRING`, `value JSONB` |
| `jsonb_each_text(doc)` | `key STRING`, `value STRING` |
| `jsonb_object_keys(doc)` | Una columna `STRING`, con el nombre de la relación |
| `jsonb_array_elements(doc)` | `value JSONB` |
| `jsonb_array_elements_text(doc)` | `value STRING` |

```camussql
SELECT key, value FROM jsonb_each('{"a": 1, "b": [2]}');
```

```text
┌─────┬───────┐
│ key │ value │
├─────┼───────┤
│ a   │ 1     │
│ b   │ [2]   │
└─────┴───────┘
2 rows in set (00:00:00.0023297)
```

```camussql
SELECT e.value
FROM jsonb_array_elements(@items) AS e
WHERE e.value ->> 'in_stock' = 'true';
```

Una lista de alias de columnas cambia el nombre de las columnas desde la
izquierda: `jsonb_each(@doc) AS e(k, v)`. Las claves de los objetos se devuelven
en el orden guardado. Un documento del tipo incorrecto devuelve el mensaje de
PostgreSQL antes de la primera fila, como
`cannot call jsonb_each on a non-object`.

Un argumento que no hace referencia a una columna se evalúa una sola vez. Un
argumento también puede leer las columnas de un origen de `FROM` que está a su
izquierda, como en `FROM t, jsonb_each(t.doc)`. En ese caso, la función se llama
para cada fila de la izquierda, como un `LATERAL` implícito. Para más
información, consulta [Orígenes LATERAL](/docs/joins-and-subqueries#lateral).

`key` es una palabra reservada en CamusDB (`PRIMARY KEY`). Sin embargo, puedes
usarla como nombre de columna en una expresión y después de un punto, como en
`SELECT key` y `e.key`. Esto significa que puedes leer las columnas de
`jsonb_each` por su nombre.

### Agregados {#aggregates}

| Agregado | Resultado |
| --- | --- |
| `jsonb_agg(value)` (`json_agg`) | Un array de los valores del grupo. Un valor `NULL` de SQL se convierte en `null` de JSON. |
| `jsonb_object_agg(key, value)` (`json_object_agg`) | Un objeto. Una clave `NULL` es un error. Gana el último valor de una clave repetida. |

Un grupo sin filas devuelve `NULL` de SQL. `ORDER BY` dentro de la llamada,
como en `jsonb_agg(x ORDER BY y)`, no se admite. Los elementos están en el orden
en que las filas llegan al agregado. El estado de estos agregados cuenta para
`spill_threshold_bytes`, fila por fila, cuando la agrupación puede hacer spill a
disco. Un resultado de más de 268,435,455 bytes devuelve `CADB0422`
(`JsonbValueTooLarge`), y ningún documento parcial.

```camussql
SELECT customer_id, jsonb_agg(jsonb_build_object('id', id, 'total', total)) AS orders
FROM orders
GROUP BY customer_id;
```

```text
┌─────────────┬────────────────────────────────────────────────────────┐
│ customer_id │ orders                                                 │
├─────────────┼────────────────────────────────────────────────────────┤
│ 1           │ [{"id": 15, "total": 49.9}, {"id": 17, "total": 35.5}] │
│ 2           │ [{"id": 16, "total": 120}]                             │
└─────────────┴────────────────────────────────────────────────────────┘
2 rows in set (00:00:00.0056203)
```

### Funciones JSON de texto {#text-json-functions}

Las [funciones JSON](/docs/functions-json) más antiguas, como `json_extract` y
`json_valid`, funcionan como antes. Reciben texto JSON en un valor `STRING`, y
usan rutas `$.a.b[0]`. Un argumento `JSONB` se lee como su texto. Esto significa
que cada nombre de función tiene un solo comportamiento.

## Índices GIN {#gin-indexes}

Sin un índice, un filtro como `payload @> '{"kind": "login"}'` lee todas las
filas de la tabla. Un índice GIN (índice invertido generalizado) resuelve esto.
Asocia cada clave y cada valor de cada documento con las filas que los
contienen. Esto significa que CamusDB lee solo las filas que pueden coincidir.

```camussql
CREATE INDEX events_payload_gin ON events USING GIN (payload);
```

Estas formas crean el mismo índice:

```camussql
CREATE INDEX events_payload_gin ON events USING GIN (payload jsonb_path_ops);
CREATE INVERTED INDEX events_payload_gin ON events (payload);

CREATE TABLE events (
  id INT64 PRIMARY KEY,
  payload JSONB,
  INVERTED INDEX events_payload_gin (payload)
);
```

Un índice GIN tiene exactamente una columna, y la columna debe ser `JSONB`. No
se admiten columnas `INCLUDE` ni `DESC`. Los nombres de clase de operadores
`jsonb_ops` y `jsonb_path_ops` crean el mismo índice. `SHOW INDEXES` muestra el
tipo de índice `GIN`. `SHOW CREATE TABLE` muestra la forma inline
`INVERTED INDEX`. `DROP INDEX` elimina el índice.

### Cómo funciona un scan de GIN {#how-a-gin-scan-works}

```mermaid
flowchart LR
  Q["WHERE payload @> '{&quot;kind&quot;: &quot;login&quot;}'"] --> G["Índice GIN:<br/>busca la entrada<br/>kind = login"]
  G --> C["Filas candidatas"]
  C --> F["Filtro:<br/>comprueba el predicado completo<br/>en cada fila"]
  F --> R["Resultado"]
```

El índice guarda una entrada para cada valor hoja distinto de un documento, con
su ruta. Una consulta busca las entradas de su predicado, y obtiene un conjunto
de filas candidatas. Las entradas no guardan las posiciones en los arrays. Esto
significa que una candidata puede tener todas las entradas y no cumplir el
operador. Por este motivo, CamusDB comprueba el predicado completo en cada
candidata. El índice puede devolver filas de más, pero no omite ninguna fila que
coincide.

Las candidatas están limitadas por `spill_threshold_rows` y
`spill_threshold_bytes`. Si superan cualquiera de los dos límites, la consulta
continúa como un scan de la tabla con el mismo filtro. Esto también se aplica
cuando el spill a disco está desactivado, y no necesita archivos temporales.

### Filtros que usan un índice GIN {#filters-that-use-a-gin-index}

El planificador usa un índice GIN para las siguientes condiciones `WHERE` de
primer nivel cuando el otro operando es una constante, como un literal o un
parámetro:

| Condición | Búsqueda en el índice |
| --- | --- |
| `col @> doc`, `doc <@ col` | Cada parte de `doc` |
| `col ? key` | La clave, o el elemento de cadena que coincide |
| `col ?\| keys` | Cualquiera de las claves |
| `col ?& keys` | Todas las claves |
| `col ->> 'k' = text`, `text = col ->> 'k'` | El valor en `k` como cadena, o como el número o el booleano con ese texto |
| `col -> 'k' = doc` | Lo mismo que `col @> {"k": doc}` |

Las formas de función, como `jsonb_exists(col, key)`, usan el índice de la
misma manera. El planificador combina con `AND` varias condiciones de este tipo
sobre un índice.

El planificador no usa un índice GIN para:

- Una condición bajo `OR` o `NOT`.
- `col <@ doc`. El GIN de PostgreSQL tampoco lo admite.
- La contención de un documento vacío o de un escalar, como `col @> '{}'`.
  Estas condiciones coinciden con demasiadas filas para reducir el scan.
- `col ->> 'k' = text` cuando el texto empieza con `{` o `[`.
- Un join. Un scan de GIN es un camino de acceso para una sola tabla.

El planificador selecciona un scan de GIN si ningún índice ordenado reduce el
scan. Un hint `FORCE_INDEX` que nombra un índice GIN lo usa cuando el filtro
puede usar ese índice.

### Comprueba el plan {#check-the-plan}

Para comprobar que una consulta usa el índice, usa [`EXPLAIN`](/docs/explain):

```camussql
EXPLAIN SELECT id FROM events WHERE payload @> '{"kind": "login"}';
```

El plan muestra un nodo `gin-scan` con el detalle
`index=<name>, groups=<n>, entries=<m>`, debajo del nodo `filter` que comprueba
cada fila candidata.

### Costo de escritura {#write-cost}

Un índice GIN hace que las escrituras sean más costosas, y que las lecturas sean
más rápidas:

- Un `INSERT` escribe una entrada de índice por cada hoja distinta del
  documento. Un `DELETE` las elimina. Un `UPDATE` escribe solo las entradas que
  cambiaron.
- Un documento `NULL` no tiene entradas.
- Las entradas se escriben en la misma transacción que la fila. Esto significa
  que un rollback no deja entradas.
- Un documento grande con muchas hojas necesita muchas escrituras de entradas.
  Estas escrituras cuentan para el
  [límite de mutaciones de la transacción](/docs/transaction-limits). Una
  sentencia que supera el límite falla. El índice no omite entradas.

`CREATE INDEX` sobre una tabla existente llena el índice en batches mientras
las escrituras continúan.

### Locks con aislamiento serializable {#locks-under-serializable-isolation}

En una transacción Serializable de lectura y escritura, un scan de GIN toma
locks compartidos sobre sus rangos del índice y sobre cada fila que obtiene,
también sobre las candidatas que la nueva comprobación descarta. Los locks de
fila también importan cuando una actualización concurrente no cambia el JSON
indexado: esa actualización debe respetar la lectura. Los locks duran hasta que
termina la transacción, con locking pesimista y con locking optimista.

Las entradas comunes pueden cubrir rangos grandes y bloquear a más escritores.
Los snapshots de solo lectura no toman estos locks de lectura. Para más
información, consulta [Transacciones y aislamiento](/docs/serializable-transactions).

## Almacenamiento {#storage}

CamusDB guarda cada documento en una forma binaria compacta
([CBOR](https://www.rfc-editor.org/rfc/rfc8949) canónico), y no como texto. Los
números se guardan de forma exacta, y no se guardan como floats. Una lectura de
una clave no analiza el documento completo: `->` devuelve una porción de los
bytes guardados.

Una celda `JSONB` usa las reglas de valores grandes de una celda `STRING`. Se
comprime con LZ4 cuando eso ahorra espacio, y una celda grande se guarda fuera
de la fila. La cláusula `STORAGE` funciona igual que para `STRING`, y el valor
por defecto es `EXTENDED`. Consulta [Valores grandes](/docs/storage-layout).

El equipo de CamusDB midió el tamaño guardado con los archivos de ejemplo de
simdjson, como un porcentaje del texto JSON minificado:

| Corpus | Texto minificado | Celda guardada | Texto + LZ4 | Celda guardada + LZ4 |
| --- | --- | --- | --- | --- |
| amazon_cellphones (una fila por línea) | 283,837 B | 94% | 80% | 79% |
| canada.json (números) | 2,251,027 B | 61% | 45% | 42% |
| citm_catalog.json | 501,093 B | 68% | 5% | 4% |
| github_events (una fila por evento) | 53,924 B | 91% | 46% | 44% |
| twitter.json (una fila por tweet) | 570,598 B | 71% | 41% | 34% |

## APIs de cliente {#client-apis}

Usa el driver para vincular documentos y leer resultados. El driver se encarga
de la codificación:

| Driver | API de la aplicación |
| --- | --- |
| [.NET](/docs/dotnet-driver#json-documents) | Vincula `JsonDocument` u otro tipo de `System.Text.Json`, o usa `ColumnType.Jsonb` para texto JSON sin procesar. Lee texto JSON o un valor JSON con tipo. Un null de JSON es `"null"`, y un `NULL` de SQL es `DBNull`. |
| [TypeScript](/docs/typescript-connector#json-documents) | Vincula un objeto de JavaScript o `camus.jsonb(value)`. Por defecto, los resultados son valores de JavaScript ya analizados. Para conservar todos los dígitos decimales, y para distinguir un null de JSON de un `NULL` de SQL, usa `jsonb: 'text'`. |
| [Python](/docs/python-driver#json-documents) | Vincula un dict, o usa `Typed` para texto JSON o para un documento que es un array JSON. Los resultados son texto JSON. Un null de JSON es `'null'`, y un `NULL` de SQL es `None`. |

Para los detalles de cada driver, consulta las guías enlazadas. Para escribir tu
propio cliente, consulta las referencias de la
[API HTTP](/docs/http-api#jsonb-values) y de la
[API gRPC](/docs/grpc-api#value-encoding).

## Límites {#limits}

| Límite | Valor |
| --- | --- |
| Profundidad de anidamiento | 512 niveles. Un documento más profundo devuelve `JsonNestingTooDeep` (`CADB0419`). No puedes cambiar este límite. |
| Tamaño de los números | 131,072 dígitos antes del punto decimal y una escala de 16,383, los límites de `numeric` de PostgreSQL. |
| Tamaño de un documento construido | 268,435,455 bytes (2²⁸ − 1). Un agregado JSON más grande devuelve `CADB0422`. También se aplican otros límites, como los límites de las transacciones. |

Una celda guardada que no se puede decodificar devuelve `JsonbValueCorrupt`
(`CADB0559`). CamusDB no devuelve una parte de un documento.

## Diferencias con PostgreSQL {#differences-from-postgresql}

| Tema | PostgreSQL | CamusDB |
| --- | --- | --- |
| Tipo `json` | El texto de entrada se guarda como se escribió, también sus espacios en blanco y el orden de sus claves. | Un alias de `JSONB`. El texto es canónico. |
| `jsonb_path_ops` | Un índice más pequeño que sirve solo para `@>`. | El mismo índice que `jsonb_ops`. Sirve para todos los operadores GIN. |
| Una columna de texto como operando de documento | No se permite. El operador necesita `jsonb`. | Se analiza como un documento, igual que un literal. |
| Texto JSON no válido comparado con un documento | El literal devuelve un error. | No es igual a ningún documento. |
| `jsonb_agg(x ORDER BY y)` | Se admite. | No se admite. |
| `LATERAL`, como en `FROM t, jsonb_each(t.doc)` | Se admite. | Se admite. La palabra clave es opcional para las funciones de tabla. |
| Rutas SQL/JSON (`jsonpath`, `@?`, `@@`, `jsonb_path_query`) | Se admiten. | No se admiten. |
| Subíndices (`doc['key']`) | Se admiten. | No se admiten. |
| `row_to_json`, `jsonb_to_record`, `jsonb_populate_record` | Se admiten. | No se admiten. |
| Índice de expresiones sobre `(doc ->> 'k')` | Se admite. | [Se admite](/docs/sql-indexes#expression-indexes). |

## Temas relacionados {#related-topics}

- [Tipos de datos](/docs/data-types)
- [Índices](/docs/sql-indexes)
- [Funciones JSON](/docs/functions-json) para texto
- [EXPLAIN](/docs/explain)
- [Valores grandes](/docs/storage-layout)
- [API HTTP](/docs/http-api) y [API gRPC](/docs/grpc-api)
