---
sidebar_position: 2.2
translation_source: a0707fee94f62111d33e704d69410d23796e9cfc
---

# Índices

Un índice es una copia ordenada de una o más columnas de una tabla, con un
puntero a cada fila. Con un índice, CamusDB puede encontrar las filas que
coinciden con un valor, y no necesita leer la tabla.

## Qué acelera un índice y qué costo tiene {#what-an-index-speeds-up-and-what-it-costs}

Si ningún índice coincide, una consulta que filtra por una columna lee todas las
filas de la tabla. Este costo crece con la tabla. Un índice puede acelerar las
búsquedas y garantizar la unicidad.

- Una búsqueda de las filas que tienen un valor, como `WHERE email = @email`.
- Un rango de valores, como `WHERE created_at >= @since`.
- Un `ORDER BY` con un `LIMIT`, como las 20 filas más recientes. CamusDB lee el
  índice en orden, y puede detenerse después de 20 filas.
- Una comprobación de unicidad. Un índice único devuelve un error para un
  duplicado.

Sin embargo, cada escritura también debe actualizar los índices de la tabla.
Esto significa que las escrituras son más lentas, y la tabla usa más
almacenamiento. Deberías agregar índices para las consultas que se ejecutan a
menudo o que deben ser rápidas.

Para ver si una consulta usa un índice, usa [`EXPLAIN`](/docs/explain). Para
encontrar los índices que las consultas no usan, consulta
[Uso de índices](/docs/index-usage).

## Índices que CamusDB crea por ti {#indexes-that-camusdb-creates-for-you}

Una clave primaria crea un índice, y una columna única también crea uno. Puedes
agregar más índices con `CREATE INDEX` o `ALTER TABLE`.

## Crea un índice {#create-an-index}

```camussql
CREATE INDEX robots_year_idx ON robots (year DESC);
CREATE UNIQUE INDEX robots_name_idx ON robots (name);
```

Un índice único sobre varias columnas garantiza la unicidad de la combinación de
sus valores.

```camussql
CREATE UNIQUE INDEX robots_kind_year_uq ON robots (kind, year);
```

En una tabla con datos, la construcción de un índice ordenado lee las filas
existentes antes de que el índice esté disponible para las consultas. En modo
standalone y en modo clúster, los cambios de esquema en otras tablas pueden
avanzar durante ese scan. Los cambios de esquema en la tabla indexada esperan.
Para más información, consulta [Backfill](/docs/distributed-schema#backfill).

## Orden de las columnas del índice {#index-column-order}

Cada columna del índice puede tener `ASC` o `DESC`. El valor por defecto es
`ASC`.

```camussql
CREATE INDEX robots_year_asc_idx ON robots (year ASC);
CREATE INDEX robots_year_desc_idx ON robots (year DESC);
CREATE INDEX robots_kind_year_idx ON robots (kind ASC, year DESC);
```

El orden importa para `ORDER BY`. CamusDB hace el scan de un índice hacia
adelante. Esto significa que la dirección de la consulta debe coincidir con la
dirección del índice. Entonces el planificador puede devolver las filas en el
orden del índice.

```camussql
CREATE INDEX robots_year_desc_idx ON robots (year DESC);

SELECT *
FROM robots
ORDER BY year DESC;
```

Este índice sirve para `ORDER BY year DESC`. Para `ORDER BY year ASC`, la
consulta necesita un índice ascendente o un ordenamiento.

En un índice compuesto, las columnas y las direcciones de `ORDER BY` deben
coincidir con un prefijo del índice, de izquierda a derecha. Por ejemplo,
`(kind ASC, year DESC)` sirve para `ORDER BY kind ASC, year DESC`.

Las columnas descendentes se admiten en los tipos de ancho fijo, como `INT64`,
`DATETIME` y `UUID`. Una columna `STRING` o `BYTES` descendente devuelve
`CADB0400`. Una columna `ARRAY(T)` no puede ser clave de un índice.

Los nombres de las columnas de la clave no distinguen mayúsculas de
minúsculas. Si nombras la misma columna dos veces, como en `(year, YEAR)`,
se devuelve `CADB0400`. Esto también se aplica a las claves que declaras en
`CREATE TABLE`. Usa `INCLUDE` para las columnas que van aparte de la clave.

## DDL de índices en ALTER TABLE {#index-ddl-in-alter-table}

```camussql
ALTER TABLE robots ADD INDEX robots_kind_year_idx (kind, year DESC);
ALTER TABLE robots ADD UNIQUE INDEX robots_code_year_uq (code, year);
ALTER TABLE robots ADD UNIQUE INDEX robots_code_uq (code) INCLUDE (name);
ALTER TABLE robots ADD INDEX robots_kind_idx (kind) INCLUDE (name, year);
ALTER TABLE robots DROP INDEX robots_kind_year_idx;
```

## Elimina un índice {#drop-an-index}

Eliminar un índice secundario conserva su tabla y sus filas.

```camussql
DROP INDEX robots_year_idx ON robots;
DROP INDEX IF EXISTS robots.robots_year_idx;
ALTER TABLE robots DROP INDEX IF EXISTS robots_year_idx;
```

Las tres formas hacen lo mismo. Los nombres de los índices son únicos dentro de
una tabla. Esto significa que `DROP INDEX` necesita la tabla, y
`DROP INDEX robots_year_idx` devuelve `CADB0400`. Si el nombre de la tabla tiene
un punto, usa la forma con `ON`.

`IF EXISTS` omite un índice o una tabla que no existe, pero no omite las
dependencias. No se puede eliminar un índice que una clave foránea usa.
Eliminarlo devuelve `CADB0530` hasta que elimines la restricción. Para una clave
primaria, usa `ALTER TABLE ... DROP PRIMARY KEY`.

En modo autocommit, la eliminación espera a que los nodos activos quiten el
índice de su esquema. Después, una tarea en segundo plano borra sus entradas.
Puedes volver a usar el nombre del índice en cuanto la eliminación tiene éxito.
Si un reinicio o un cambio de líder del esquema interrumpe la limpieza, la tarea
continúa después.

En una transacción explícita, la eliminación sigue las reglas de los
[cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes).

## Cambia el nombre de un índice {#rename-an-index}

```camussql
ALTER TABLE robots RENAME INDEX robots_name_idx TO robots_display_name_idx;
```

Un cambio de nombre cambia el nombre en el esquema, y conserva los datos del
índice. Necesita el privilegio `ALTER`. Un cambio de nombre de un índice que no
existe, o a un nombre que ya existe, devuelve `CADB0400`.

## Índices de expresiones {#expression-indexes}

Indexa un valor calculado para acelerar las consultas que filtran u ordenan por
ese valor. Por ejemplo, usa `lower(email)` para buscar una dirección de correo
electrónico sin importar las mayúsculas y minúsculas. Un índice único también
evita que dos filas guarden la misma dirección normalizada.

```camussql
CREATE UNIQUE INDEX users_lower_email ON users ((lower(email)));

SELECT id FROM users WHERE lower(email) = 'alice@example.com';
```

Un índice ordenado puede mezclar expresiones y columnas en su clave. Encierra
cada expresión entre paréntesis. Una llamada a una función también se puede
escribir directamente como parte de la clave, como en
`CREATE INDEX users_lower_email ON users (lower(email))`. Puedes usar
expresiones en `ALTER TABLE ... ADD INDEX` y en las definiciones inline de `KEY`
o `UNIQUE KEY`.

Una expresión debe usar valores de la fila indexada y devolver un tipo con una
codificación de clave ordenada. Sus llamadas a funciones deben ser a funciones
integradas inmutables. Por ejemplo, `doc ->> 'email'` se puede indexar como
texto. Una función de reloj o una subconsulta devuelve `CADB0423`. Lo mismo se
aplica a los [argumentos de zona horaria](/docs/functions-datetime#time-zones).
Las claves primarias y las claves GIN aceptan nombres de columnas. La lista
`INCLUDE` también acepta nombres de columnas.

Usa en la consulta la misma expresión que en la definición del índice. El
planificador puede reconocerla en las comparaciones de `WHERE` y en `ORDER BY`.
Busca `expressions=[...]` en el detalle de [EXPLAIN](/docs/explain). Las claves
de expresiones no tienen estadísticas. Las búsquedas de los joins y los
`GROUP BY` o `DISTINCT` en streaming usan claves de columnas.

Un índice único de expresiones admite varios resultados NULL. Para usarlo como
destino en un upsert, usa `ON CONFLICT ON CONSTRAINT index_name`.
`ON CONFLICT DO NOTHING` también lo comprueba cuando omites el destino del
conflicto.

`SHOW INDEXES` devuelve la lista de claves en formato SQL en su columna `Key`.
Usa ese campo cuando reconstruyas un índice, porque las expresiones pueden
contener comas. `SHOW CREATE TABLE` incluye los índices de expresiones en la
definición de la tabla. Elimina un índice afectado antes de eliminar una columna
que su expresión lee.

Puedes indexar un [cast con longitud](/docs/data-types#casting-to-a-length). Usa
la misma longitud de destino en la consulta para que el planificador pueda
reconocer la expresión.

Durante un rolling upgrade, espera a que todos los nodos admitan los índices de
expresiones antes de crear uno. Un nodo con una versión anterior no puede
escribir en un índice de expresiones.

Reconstruye los índices de expresiones creados por un build anterior si usan un
[tipo de resultado común](/docs/data-types#conditional-result-types) entre
columnas de tipos diferentes. El índice anterior puede contener claves calculadas
a partir de los valores de filas individuales. Por ejemplo, cuando `i` es un
entero y `f` es un número de punto flotante, `COALESCE(i, f) / 4` da `0.5` para
`i = 2, f = NULL`. Un índice anterior puede guardar `0` para esa fila. Usa
`DROP INDEX` y `CREATE INDEX` para reconstruirlo.

## Índices de cobertura {#covering-indexes}

Un índice de cobertura (*covering index*) guarda columnas adicionales con cada
entrada de un índice secundario. Esas columnas no forman parte de la clave del
índice. Cuando una consulta necesita solo la clave y las columnas incluidas,
CamusDB devuelve el resultado desde el índice, y no obtiene la fila.

Usa un índice de cobertura para una lectura frecuente que filtra por algunas
columnas y devuelve otras pocas columnas.

### Crea un índice de cobertura {#create-a-covering-index}

Agrega `INCLUDE (...)` después de las columnas de la clave.

```camussql
CREATE INDEX orders_customer_idx
ON orders (customer_id)
INCLUDE (status, total, created_at);
```

`customer_id` es la clave del índice. Controla el orden del índice y los límites
de un scan. Las columnas incluidas son valores guardados. No cambian el orden, y
una búsqueda no puede usarlas como columnas de la clave.

Un índice único también puede incluir columnas.

```camussql
CREATE UNIQUE INDEX users_email_idx
ON users (email)
INCLUDE (display_name, status);
```

`UNIQUE` se aplica a las columnas de la clave. En este ejemplo, `email` debe ser
único, y las columnas incluidas no forman parte de la restricción.

### Sintaxis inline {#inline-syntax}

Para declarar un índice de cobertura en `CREATE TABLE`, agrega `INCLUDE (...)` a
la clave.

```camussql
CREATE TABLE orders (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  customer_id INT64 NOT NULL,
  status STRING(32) NOT NULL,
  total FLOAT64 NOT NULL,
  KEY orders_customer_idx (customer_id) INCLUDE (status, total)
);
```

También puedes agregar uno con `ALTER TABLE ... ADD INDEX`. Consulta
[DDL de índices en ALTER TABLE](#index-ddl-in-alter-table). Para cambiar las
columnas incluidas de un índice, elimina el índice y vuelve a crearlo.

### Consultas cubiertas {#covered-queries}

Una consulta está cubierta cuando el índice tiene todas las columnas que la
consulta necesita, en su clave o en sus columnas incluidas.

```camussql
CREATE INDEX orders_customer_idx
ON orders (customer_id)
INCLUDE (status, total);

SELECT customer_id, status, total
FROM orders
WHERE customer_id = 17;
```

`orders_customer_idx` cubre esta consulta. Seleccionar `note` requiere obtener
la fila.

```camussql
SELECT customer_id, status, note
FROM orders
WHERE customer_id = 17;
```

CamusDB puede usar el índice para encontrar las filas que coinciden. Sin
embargo, debe obtener cada fila para leer `note`.

### Reglas y límites {#rules-and-limits}

- Una columna incluida debe existir en la tabla.
- Una columna incluida no puede ser también una columna de la clave del mismo
  índice.
- Una columna incluida no puede tener `ASC` ni `DESC`. No está ordenada.
- Una columna incluida puede ser `NULL`.
- Una columna incluida puede tener cualquier tipo de columna, incluidos `BYTES` y
  `ARRAY(T)`. Se guarda en el valor de la entrada, y no se codifica en la clave.
- Una condición sobre una columna incluida filtra las entradas, y no limita el
  scan. Para buscar por una columna, ponla en la clave.
- Una clave primaria no admite `INCLUDE`. La fila ya tiene todas las columnas.
- No se puede eliminar una columna que un índice usa, aunque sea una columna
  incluida. Primero elimina o cambia el índice.
- Un índice puede tener como máximo 32 columnas, sumando las columnas de la
  clave y las incluidas (`max_index_columns`).
- Los valores incluidos codificados de una entrada tienen un límite de 4 KiB
  (`max_index_include_tuple_bytes`).

Para estos ajustes, consulta la [referencia de ajustes](/docs/settings-reference).
Un valor de `0` o menos desactiva el límite.

### Inspecciona el esquema {#inspect-the-schema}

`SHOW INDEXES` muestra las columnas incluidas, y `SHOW CREATE TABLE` muestra la
cláusula `INCLUDE (...)`.

```camussql
SHOW INDEXES FROM orders;
SHOW CREATE TABLE orders;
```

### Lee el plan con EXPLAIN {#read-the-plan-with-explain}

`EXPLAIN` muestra `index-only=true` en un scan cubierto. `EXPLAIN (ANALYZE)`
también muestra `rows_read = 0` en el scan cuando obtiene cero filas de la
tabla.

```camussql
EXPLAIN (ANALYZE)
SELECT customer_id, status, total
FROM orders
WHERE customer_id = 17;
```

## Índices GIN para documentos JSON {#gin-indexes-for-json-documents}

Un índice ordenado no puede indexar una columna `JSONB`. Para buscar en
documentos JSON, crea un índice GIN (índice invertido generalizado). Asocia cada
clave y cada valor de cada documento con las filas que los tienen.

```camussql
CREATE INDEX events_payload_gin ON events USING GIN (payload);

SELECT id FROM events WHERE payload @> '{"kind": "login"}';
```

El planificador usa un índice GIN para la contención (`@>`), las comprobaciones
de claves, como `?`, y la igualdad en un campo, como
`payload ->> 'kind' = 'login'`. Un índice GIN tiene exactamente una columna
`JSONB`. No puede tener columnas `INCLUDE` ni `DESC`. `SHOW INDEXES` muestra el
tipo de índice `GIN`.

Para las demás formas y el costo de escritura, consulta
[Índices GIN](/docs/json#gin-indexes).

## Planes de consulta {#query-plans}

Un scan de índice puede servir para una sola búsqueda o dirigir una parte mayor
del plan de la consulta.

- Búsquedas puntuales.
- Scans de rango.
- Búsquedas de los valores de un `IN (...)` en el índice.
- Scans ordenados.
- Joins con índice.
- Lecturas solo del índice mediante las columnas `INCLUDE`.
- Búsquedas en documentos `JSONB`, mediante un
  [índice GIN](#gin-indexes-for-json-documents).

Para el comportamiento del planificador, consulta
[Planificación de consultas](/docs/query-planning). Para ejemplos de consultas
que usan índices, consulta [SELECT](/docs/sql-queries) y
[Joins y subconsultas](/docs/joins-and-subqueries).

## Permisos {#permissions}

Para crear o eliminar un índice, necesitas el privilegio `INDEX` sobre la tabla.
