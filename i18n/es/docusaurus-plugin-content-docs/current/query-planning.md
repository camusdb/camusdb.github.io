---
sidebar_position: 3.1
translation_source: f3db48f81b579ddcae4de347fa6199e8f7984493
---

# Planificación de consultas

El planificador de consultas decide cómo ejecuta CamusDB tu SQL. Por ejemplo,
decide si hace un scan de una tabla o lee un índice, si ordena en memoria o lee
en el orden de un índice, y qué algoritmo de join usa.

Esta página describe lo que puede hacer el planificador y cómo puedes ayudarlo a
elegir bien. Para el pipeline interno, consulta
[Funcionamiento interno del planificador de consultas](/docs/query-planner-internals).
Para ver la elección para una consulta, usa [EXPLAIN](/docs/explain).

## Empieza con un ejemplo pequeño {#start-with-a-small-example}

Supón que `orders` tiene un millón de filas y un índice sobre `customer_id`:

```camussql
SELECT customer_id, total
FROM orders
WHERE customer_id = 17
ORDER BY total DESC
LIMIT 10;
```

El planificador toma varias decisiones. Puede hacer un scan de todos los
pedidos, o puede leer el índice de clientes. Después debe ordenar las filas por
`total`. Un índice sobre `customer_id` no da ese orden. Por último, devuelve
como máximo diez filas. Un resultado pequeño no siempre significa poco trabajo.
El motor puede necesitar leer muchas filas antes de saber qué diez filas
devolver.

Estos términos ayudan cuando lees un plan:

| Término | Significado |
| --- | --- |
| Camino de acceso | Cómo entran las filas en la consulta, por ejemplo un scan de la tabla o una búsqueda puntual. |
| Cardinalidad | El número de filas que se espera que produzca un operador. |
| Selectividad | La fracción de las filas de entrada que se espera que pase una condición. Un filtro que deja pasar 100 de 10,000 filas tiene una selectividad de 0.01. |

El optimizador compara el **trabajo estimado**. Un costo más bajo es una
predicción. Las estadísticas y el sesgo de los datos pueden hacer que otro plan
sea más rápido en la práctica.

## Qué puede hacer el planificador {#what-the-planner-can-do}

El planificador admite los siguientes caminos de acceso:

- Un scan completo de la tabla.
- Una búsqueda puntual en un índice único, como una igualdad sobre una clave
  primaria.
- Un scan de rango en un índice no único, para igualdades y rangos.
- Un scan con un índice de cobertura, que devuelve las columnas desde el índice
  y no obtiene la fila.
- Sondeos repetidos del índice para una lista `IN (...)` indexada.
- Un filtro sobre las filas de un scan, cuando un índice cubre parte de la
  condición.

También admite las siguientes operaciones:

- Ningún ordenamiento, cuando un índice da el orden necesario.
- Una detención anticipada de un scan para `LIMIT` y `OFFSET`.
- Agregados agrupados y globales.
- `DISTINCT` en streaming sobre una proyección indexada de columnas `NOT NULL`.
- Joins internos, externos y cruzados.
- Hash joins para joins por igualdad, también cuando el lado derecho no tiene un
  índice que se pueda usar. Un left join puede usar un hash join con el lado
  derecho como lado de construcción (*build side*), la entrada que se carga en
  la tabla hash en memoria.
- Merge joins, cuando los dos lados se pueden leer en el orden de la clave del
  join.
- Nested loop joins con índice, cuando un índice cubre la clave del join del
  lado derecho.
- Una subconsulta `IN` o `NOT IN` indexada que se reescribe como un semi-join
  (conserva cada fila externa que tiene una coincidencia) o como un anti-join
  (conserva cada fila externa que no tiene una coincidencia).
- Una búsqueda en el índice para una subconsulta `EXISTS` correlacionada
  elegible.
- Tablas derivadas y subconsultas.
- Un índice forzado, con `@{FORCE_INDEX=...}`.
- Una caché de resultados opcional para lecturas repetidas de una sola tabla,
  con `{cache=...}`.

El planificador tiene reglas, y un optimizador basado en costos que usa
estadísticas. `EXPLAIN` siempre muestra las estimaciones de costo. Dos búsquedas
basadas en costos están activadas por defecto:

- `cost_based_access_path_enabled` compara los caminos de acceso de cada tabla,
  sobre sus índices y sobre la tabla, y elige el más barato.
- `cost_based_join_order_enabled` compara órdenes de joins, y elige el plan
  conectado más barato. Consulta [Orden de joins por costo](#the-order-of-a-join-by-cost).

Esto significa que el plan de una sentencia puede cambiar cuando las
estadísticas muestran un plan más barato. Si desactivas un flag, el planificador
usa su regla para esa elección.

## Cómo elige CamusDB un scan {#how-camusdb-chooses-a-scan}

Si puede, CamusDB convierte una condición en una lectura ordenada de la capa de
almacenamiento key/value.

### Igualdad sobre un índice único {#equality-on-a-unique-index}

Una igualdad sobre un índice único se convierte en una búsqueda puntual:

```camussql
SELECT *
FROM robots
WHERE id = '507f1f77bcf86cd799439011';
```

Esta es la mejor búsqueda. Una clave primaria única o un índice `UNIQUE` le
permite al planificador obtener como máximo una fila.

### Igualdad sobre un índice no único {#equality-on-a-non-unique-index}

Una igualdad sobre un índice no único se convierte en un scan de rango acotado:

```camussql
SELECT *
FROM robots
WHERE year = 2024;
```

Si `year` no es único, CamusDB hace un scan del rango de las entradas de `2024`.

### Predicados de rango {#range-predicates}

Un rango también puede dirigir un scan del índice:

```camussql
SELECT *
FROM robots
WHERE year >= 2020 AND year < 2025;

SELECT *
FROM robots
WHERE year BETWEEN 2020 AND 2024;
```

### Listas IN {#in-lists}

Una condición `IN (...)` indexada se puede planificar como sondeos repetidos del
índice:

```camussql
SELECT *
FROM robots
WHERE year IN (2020, 2022, 2024);
```

Este plan ayuda más cuando un índice cubre la columna y la lista es pequeña o
moderada. Una lista `NOT IN (...)` es un filtro, y no tiene un plan de sondeos
del índice.

### Coincidencia de tipos en los predicados de índice {#type-matching-for-index-predicates}

El planificador compara una condición de índice con el tipo de la columna. Un
literal numérico se convierte al tipo de la columna antes de que el planificador
decida si un índice puede servir la condición. Un literal de texto también se
convierte para una columna `OID` o `UUID`, si el texto es un valor válido. Esto
significa que el SQL generado puede usar el índice cuando el literal tiene una
forma diferente de la del tipo guardado.

Un rango cuyo límite es `NULL` no puede dirigir una búsqueda ordenada. La
condición se aplica como un filtro, como exige la semántica de SQL.

### Filtros residuales {#residual-filters}

Cuando un índice cubre parte de una condición, CamusDB hace el scan con el
índice, y aplica el resto como un filtro:

```camussql
SELECT *
FROM robots
WHERE year >= 2020 AND name = 'R2';
```

Un índice sobre `year` reduce el scan, y `name = 'R2'` se aplica como un filtro.

Las condiciones de patrones, como `LIKE` y `~`, también son filtros. Se pueden
combinar con una condición indexable sobre otra columna:

```camussql
SELECT *
FROM robots
WHERE year >= 2020 AND name ~* '^r';
```

Un filtro cuenta en la estimación del costo. Después de `ANALYZE`, `LIKE` y
`ILIKE` se estiman a partir del histograma de la columna. El costo de un prefijo
fijo, como `name LIKE 'Rob%'`, se calcula como el de un rango. Una cadena `OR`
de patrones sobre la misma columna se estima como una sola condición. Las
condiciones de expresiones regulares usan una selectividad fija de respaldo.

### Índices de cobertura {#covering-indexes}

Un índice con `INCLUDE (...)` puede responder una consulta, y la fila no se
obtiene, si cada columna necesaria es una columna de la clave o una columna
incluida:

```camussql
CREATE INDEX orders_customer_idx
ON orders (customer_id)
INCLUDE (status, total);

SELECT customer_id, status, total
FROM orders
WHERE customer_id = 17;
```

Si una consulta usa una columna que no está en el índice, CamusDB puede usar el
índice, pero debe obtener cada fila. Consulta
[Índices](/docs/sql-indexes#covering-indexes).

## Índices compuestos {#composite-indexes}

Un índice compuesto ayuda más cuando las condiciones de la consulta siguen las
columnas del índice de izquierda a derecha. Dado un índice sobre `(kind, year)`:

```camussql
SELECT *
FROM robots
WHERE kind = 'service' AND year >= 2020;
```

CamusDB puede usar la igualdad sobre `kind` y el rango sobre `year`. El modelo
de costos calcula el costo de las columnas de igualdad con los conteos de
valores distintos, y el del rango con su histograma. Esto significa que un
candidato de igualdad más rango se puede comparar con índices que tienen el
mismo prefijo de igualdad. Cuando los candidatos tienen el mismo costo, el
planificador prefiere un índice de cobertura, después más columnas de la clave
acotadas, y después el nombre del índice.

Si una consulta no usa la columna más a la izquierda de un índice compuesto, es
posible que el planificador no pueda usar bien ese índice:

```camussql
SELECT *
FROM robots
WHERE year >= 2020;
```

Un índice compuesto único da una búsqueda puntual si la condición fija todas sus
columnas de la clave. Si una columna final de la clave puede ser `NULL`, un
prefijo no se trata como único.

## Estadísticas y el optimizador basado en costos {#the-statistics-and-the-cost-based-optimizer}

CamusDB recopila estadísticas ligeras de las escrituras en vivo, y estadísticas
más completas de `ANALYZE`. El planificador puede usar:

- El número de filas de cada tabla, y el número de entradas de cada índice.
- El mínimo y el máximo de cada columna indexada.
- Los histogramas de las columnas.
- Los conteos de valores distintos, para las columnas y para los prefijos de los
  índices compuestos.
- Los valores más comunes, y sus frecuencias.
- La fracción de valores `NULL` en cada columna analizada.

Para leerlas, usa [`SHOW STATISTICS FOR <table>`](/docs/show-statistics).
También muestra cuándo se analizó la tabla por última vez, y cuánto cambió
desde entonces.

Después de una carga masiva o de un cambio grande en los datos, ejecuta
`ANALYZE` para obtener estimaciones nuevas de inmediato:

```camussql
ANALYZE TABLE robots;
```

CamusDB también actualiza las estadísticas desactualizadas en segundo plano, por
defecto. Cuenta los cambios de filas desde el último análisis, y reconstruye
las estadísticas cuando cambian suficientes filas. Consulta
[ANALYZE automático](/docs/automatic-analyze).

El modelo de costos llena `estimated_rows` y `estimated_cost` en `EXPLAIN`. Las
estimaciones también deciden si se hace un scan de un rango o de la tabla
completa, y qué algoritmo de join se usa. También alimentan las dos búsquedas
basadas en costos.

Las estadísticas ausentes o desactualizadas no hacen que una consulta sea
incorrecta. El planificador usa una estimación por defecto. Si no puede calcular
el costo de un plan de forma fiable, usa sus reglas.

### Camino de acceso por costo {#access-path-by-cost}

Con `cost_based_access_path_enabled: true`, el planificador compara los
candidatos de índice de una tabla con un scan completo, si la tabla tiene un
número de filas positivo y estadísticas analizadas. Una tabla sin estadísticas
analizadas usa las reglas. Los scans que encuentran las filas para `UPDATE` y
`DELETE` también usan las reglas. Así, sus rangos de locks exclusivos siguen
siendo estrechos.

El flag también se aplica a algunos scans de índice filtrados en los planes de
join, con sus propias reglas de selección.

Esto importa cuando más de un índice puede servir una condición. Las reglas
pueden preferir el prefijo de igualdad más largo. La búsqueda basada en costos
puede preferir otro índice, o un scan completo, cuando las estadísticas muestran
menos datos que leer.

### Orden de joins por costo {#the-order-of-a-join-by-cost}

Para un join interno elegible, CamusDB busca órdenes **left-deep** conectados.
Hace un join de dos orígenes, después agrega un tercero al resultado, y después
un cuarto. Cada paso hace un join del resultado con una tabla más. Esto importa
porque un resultado intermedio es la entrada del siguiente join. Un resultado
más pequeño al principio puede ahorrar más trabajo que un resultado más pequeño
al final.

Con `cost_based_join_order_enabled: true` y el número de filas de todas las
tablas base, la búsqueda considera hasta **30 orígenes**. Usa los tamaños de las
tablas y la selectividad de los filtros, con los costos de los algoritmos de
join. Las estadísticas de `ANALYZE` mejoran las estimaciones. Sin embargo, el
número de filas es suficiente para usar la búsqueda.

La búsqueda solo hace joins de tablas que una condición conecta. Una condición
en `WHERE` conecta tablas igual que una condición en `ON`. Considera tres
tablas:

```camussql
SELECT c.name, p.title
FROM customers c, products p, orders o
WHERE c.id = o.customer_id
  AND p.id = o.product_id;
```

Ninguna condición conecta `customers` y `products` directamente. Un join de las
dos primero podría producir todos los pares de clientes y productos. CamusDB
puede hacer el join de `customers` con `orders` primero, y después agregar
`products`:

```mermaid
flowchart LR
    C[customers] ---|customer_id| O[orders]
    O ---|product_id| P[products]
```

El planificador pone cada condición en el primer join en el que están
disponibles todas sus tablas. Esto significa que una condición `ON` se puede
ejecutar antes de lo que indica su posición en el SQL, y una condición `WHERE`
puede pasar a formar parte de un join. Si la búsqueda basada en costos está
desactivada, CamusDB también evita un producto cartesiano innecesario como
este. Un producto cartesiano que pide la consulta se ejecuta.

Dos refinamientos mejoran las estimaciones de los joins:

- **Claves sesgadas.** `ANALYZE` guarda los valores más comunes de una columna
  y sus frecuencias (`stats_top_values`, por defecto `100`). Así, el
  planificador no supone que todas las claves de join son igual de comunes. Para
  un join sesgado, analiza las dos tablas.
- **Tablas de dimensiones filtradas.** Para una tabla pequeña con una clave
  única de una columna y un filtro constante de igualdad o `IN (...)`, CamusDB
  puede leer las claves que coinciden durante la planificación, y calcular el
  costo del join con ellas (`stats_plan_time_lookup_max_rows`, por defecto
  `2000`; `0` lo desactiva).

Para los detalles, consulta el funcionamiento interno del planificador:

- [Búsqueda del orden de los joins](/docs/query-planner-internals#join-order-search)
- [Movimiento de predicados](/docs/query-planner-internals#the-join-predicate-graph)
- [Claves de join sesgadas](/docs/query-planner-internals#skewed-join-keys)
- [Búsquedas durante la planificación](/docs/query-planner-internals#plan-time-lookup)

## Orden de las filas y omisión del ordenamiento {#row-order-and-skipping-the-sort}

Cuando un índice da las filas en el orden que necesita un `ORDER BY`, CamusDB no
necesita un ordenamiento aparte:

```camussql
SELECT *
FROM robots
ORDER BY year;
```

Con un índice sobre `year`, CamusDB hace el scan en ese orden. La dirección del
índice debe coincidir con la consulta: `(year ASC)` sirve para
`ORDER BY year ASC`, y `(year DESC)` sirve para `ORDER BY year DESC`. CamusDB no
hace scans de un índice hacia atrás.

Un índice compuesto también puede dar un orden, si la lista de `ORDER BY`
coincide con un prefijo del índice, de izquierda a derecha, con las mismas
direcciones. Se puede omitir una columna que fija un filtro de igualdad. Por
ejemplo, `(kind ASC, year DESC)` sirve para `ORDER BY kind ASC, year DESC`.

La consulta necesita un ordenamiento cuando ningún índice tiene el orden, cuando
el orden no coincide con un prefijo de un índice, o cuando la dirección es
diferente.

### Ordenamiento acotado con LIMIT {#a-bounded-sort-with-limit}

Cuando un ordenamiento alimenta un `LIMIT`, CamusDB puede conservar solo las
mejores `OFFSET + LIMIT` filas. `EXPLAIN` llama a este operador `topk`. Usa
menos memoria que un ordenamiento completo, pero lee toda la entrada que
califica para encontrar las mejores filas. Esto es diferente de una detención
anticipada de un scan ordenado.

La cota debe caber dentro de los límites del operador. Con el spill activado,
una cota por encima del umbral de spill usa el ordenamiento normal, que puede
hacer spill. Un offset grande aumenta el número de filas conservadas, también
cuando la página es pequeña.

## Pushdown de LIMIT {#limit-pushdown}

Cuando una consulta es simple, CamusDB puede detener el scan antes de tiempo:

```camussql
SELECT *
FROM robots
ORDER BY year
LIMIT 10;
```

Esto funciona mejor cuando el scan ya da el orden pedido, y ningún filtro se
ejecuta después del scan. La agrupación y `DISTINCT` también impiden una
detención anticipada.

## Scans paralelos y distribuidos {#parallel-and-distributed-scans}

Un scan completo de una tabla puede usar más de un thread en un nodo, cuando
defines `max_query_parallelism` con un valor mayor que `1`. El scan lee el
almacenamiento una vez, y las filas se decodifican en bloques en el pool de
threads:

```camussql
SET CLUSTER SETTING max_query_parallelism = 4;
```

Los bloques se usan en el orden en que se enviaron. Esto significa que una
consulta devuelve las mismas filas, en el mismo orden, que con el valor por
defecto de `1`. El ajuste tiene alcance de nodo, y `SET CLUSTER SETTING` lo
aplica a todos los nodos. Mejora el throughput de decodificación en filas
anchas, a cambio de un buffer por cada worker y de más lecturas concurrentes del
almacenamiento.

En un clúster, un scan completo elegible puede ejecutar un fragmento para cada
[span](/docs/concepts#ranges-and-spans), un rango contiguo de las claves de la
tabla, en el nodo que tiene esas filas. Los filtros y los agregados se aplican
antes de que las filas crucen la red. Esto está desactivado por defecto. Consulta
[Consultas distribuidas](/docs/distributed-queries).

## Joins {#joins}

El planificador normaliza la sintaxis de los joins:

- `JOIN` e `INNER JOIN` son el mismo join interno.
- `RIGHT JOIN` se ejecuta como un left join con los operandos intercambiados.
- `CROSS JOIN` no tiene una condición `ON`, y produce el producto cartesiano.
  Cuando la cláusula `FROM` solo tiene joins cruzados o con comas, una igualdad
  en `WHERE` se puede convertir en una condición de join.

Para los joins internos por igualdad y los left joins por igualdad elegibles, el
planificador elige uno de estos algoritmos:

| Plan de join | Cuándo es útil |
| --- | --- |
| `index-nested-loop-join` | El lado derecho tiene un índice sobre la clave del join, y el lado izquierdo es lo bastante pequeño para leer el índice una vez por cada fila. En un left join, las filas del lado izquierdo sin coincidencias se rellenan después del sondeo. |
| `hash-join` | El join es una igualdad, y una tabla hash es más barata que los sondeos repetidos, o el lado derecho no tiene un índice que se pueda usar. En un left join, el lado derecho es el lado de construcción. |
| `merge-join` | Los dos lados se pueden leer en el orden de la clave del join, normalmente a través de dos índices. En un left join, las filas del lado izquierdo sin coincidencias se rellenan. |
| `nested-loop-join` | El fallback para un join que no puede usar las otras formas. |

```camussql
SELECT u.email, p.title
FROM app_users u
JOIN posts p ON p.user_id = u.id;
```

Si el lado derecho tiene un índice sobre la clave del join, CamusDB puede usar un
nested loop join con índice, y no hace un scan del lado derecho para cada fila
del lado izquierdo. Por eso un índice sobre `posts(user_id)` ayuda a esta
consulta, y un índice sobre `posts(title)` no. Para un join más grande, el
planificador puede elegir un hash join o un merge join, cuando las estimaciones
muestran un plan más barato.

Cuando más de una igualdad de una cláusula `ON` puede dirigir un nested loop con
índice, CamusDB prefiere un índice único, sin importar su orden en el SQL. Un
sondeo único devuelve como máximo una fila. Un valor común en un índice no único
puede devolver miles.

Un nested loop join con índice lee una página de filas del lado izquierdo, y
sondea las claves distintas de la página en batches. Las claves repetidas
comparten un sondeo, y un memo limitado las guarda para las filas posteriores
del lado izquierdo. Una clave con más coincidencias que una página se lee página
por página. Los batches reducen las llamadas al almacenamiento, y no cambian el
orden de las filas ni las filas que rellena el join externo.

Un hash join carga un lado en una tabla hash en memoria. Para un join interno,
el planificador normalmente construye con el lado más pequeño, y lee el otro
lado (el lado de sondeo) contra la tabla. Para un left join, el lado preservado
debe ser el lado de sondeo. Esto significa que el lado de construcción es la
tabla derecha.

En un clúster con [consultas distribuidas](/docs/distributed-queries), un hash
join interno puede enviar un lado de construcción pequeño a los
[líderes](/docs/concepts#leader) de los
[rangos](/docs/concepts#ranges-and-spans) de la tabla de sondeo. Después, el
scan de sondeo más grande se ejecuta cerca de los datos. Un left join no usa
esta forma. Un sondeo remoto no puede rellenar las filas sin coincidencias.

Si el lado de construcción es más grande que el límite del hash join, CamusDB
puede hacer [spill a disco](/docs/spill-to-disk). Con el spill desactivado, el
join se ejecuta como un nested loop.

Un merge join necesita claves de igualdad que las dos entradas puedan dar en el
orden de la clave. Lee los dos streams a la vez, y solo la secuencia actual de
claves iguales está en memoria. Ayuda más en joins más grandes en los que las
dos tablas tienen un índice sobre las columnas del join.

Los joins externos también afectan dónde van los filtros. Un filtro sobre el
lado preservado puede bajar a esa entrada. Un filtro sobre el lado rellenado se
queda encima del join. Debajo del join, filtraría antes de rellenar las filas y
cambiaría el resultado.

## Reescritura de subconsultas IN y NOT IN {#in-and-not-in-subquery-rewrites}

Para una subconsulta no correlacionada elegible, CamusDB puede reescribir
`x IN (SELECT key FROM t)` como un semi-join, y `x NOT IN (SELECT key FROM t)`
como un anti-join. Las dos reescrituras necesitan un índice que se pueda usar en
el lado interno y una subconsulta simple. `EXPLAIN` muestra `semi-join` o
`anti-join`, con el índice.

Si el lado interno no sirve para una reescritura, CamusDB materializa el
resultado de la subconsulta, y aplica la condición externa de la forma normal.
`NOT IN` sigue las reglas de SQL para `NULL`. Un valor interno que admite `NULL`
puede necesitar un plan más conservador, como un anti-join que tiene en cuenta
los `NULL`.

## Planes de DISTINCT {#distinct-plans}

`SELECT DISTINCT` se ejecuta de una de dos formas:

- Distinct en streaming, cuando todas las columnas proyectadas son `NOT NULL` y
  las filas llegan en un orden de índice compatible.
- Distinct con hash, que guarda las filas que ya vio, y puede hacer
  [spill a disco](/docs/spill-to-disk) cuando crece el conjunto de trabajo.

El distinct en streaming usa memoria constante. También puede evitar un
ordenamiento aparte cuando el `ORDER BY` coincide con el orden del índice.
`SELECT DISTINCT *` usa distinct con hash, y también lo usa `SELECT DISTINCT`
sobre una columna que no está indexada o que puede ser `NULL`.

## Subconsultas correlacionadas {#correlated-subqueries}

Una subconsulta correlacionada se prepara una vez para la consulta externa, y se
evalúa con los valores de cada fila externa. Un `EXISTS` indexado simple puede
usar una búsqueda en el índice. Los cuerpos más complejos usan el pipeline
completo de consultas, también con joins y agregación.

En una sentencia, una caché limitada puede reutilizar el resultado de una
subconsulta cuando se repiten los mismos valores externos. No se comparte entre
ejecuciones. Los cuerpos volátiles, algunas referencias a través de los niveles
de las consultas que la contienen, y la búsqueda en el índice del `EXISTS`
indexado no usan esta caché. Deberías indexar las condiciones internas, y
comprobar el plan. Consulta las
[formas soportadas](/docs/joins-and-subqueries#subqueries-in-where).

## Tablas derivadas y subconsultas {#derived-tables-and-subqueries}

CamusDB puede planificar tablas derivadas en `FROM`, y subconsultas de todos los
tipos soportados:

```camussql
SELECT u.email, d.post_count
FROM app_users u
JOIN (
  SELECT user_id, COUNT(*) AS post_count
  FROM posts
  GROUP BY user_id
) d ON d.user_id = u.id;

SELECT id
FROM robots
WHERE year = (SELECT MAX(year) FROM robots);
```

Una subconsulta no correlacionada se puede evaluar una vez, y la condición
externa se planifica alrededor de su resultado.

Para un `EXISTS` correlacionado, CamusDB puede evitar un scan completo de la
tabla interna, si un índice tiene columnas iniciales de la clave que fijan
condiciones de igualdad. La clave de la búsqueda puede venir de una columna
externa o de un parámetro. La condición interna completa se evalúa sobre las
filas que devuelve la búsqueda. Esto significa que la búsqueda cambia la
cantidad de trabajo, y no cambia el resultado:

```camussql
CREATE INDEX posts_user_idx ON posts (user_id);

SELECT email
FROM app_users
WHERE EXISTS (
  SELECT *
  FROM posts
  WHERE posts.user_id = app_users.id
    AND posts.published = true
);
```

Si no existe un índice adecuado, se hace un scan de la tabla interna. En una
transacción Serializable, CamusDB protege el rango de la búsqueda. Esto
significa que una inserción concurrente en ese rango no puede crear un fantasma
que la consulta no vea.

## Fuerza un índice {#force-an-index}

Para forzar un índice, agrega un hint a la tabla:

```camussql
SELECT id, name
FROM robots@{FORCE_INDEX=robots_year_idx}
WHERE year >= 1980;
```

Si el índice puede acotar la condición, CamusDB usa ese scan acotado, y los
costos no se comparan. Si no puede, se aplica la selección automática del camino
de acceso, y un scan completo del índice nombrado es el fallback. Un nombre que
no es un índice de la tabla devuelve `CADB0405`.

Usa el hint para depurar y ajustar, y comprueba el camino de acceso con
`EXPLAIN`. Una sentencia con hint y una sentencia sin hint tienen formas
diferentes en la caché de planes.

## Reutilización de un plan {#reusing-a-plan}

La caché de planes opcional guarda las decisiones del optimizador para formas de
consulta repetidas. Está desactivada por defecto:

```yaml
plan_cache_enabled: false
plan_cache_max_entries: 512
```

Una forma de consulta es la estructura del SQL, sin los valores literales. Por
ejemplo, dos búsquedas con valores diferentes de `customer_id` pueden compartir
una decisión de scan. La caché reconstruye los límites y las condiciones a
partir de la consulta actual, y no reutiliza los valores ni las filas de la
primera consulta. Los cambios de esquema y las estadísticas nuevas de `ANALYZE`
invalidan las entradas afectadas.

El compromiso es entre el tiempo de planificación y el efecto de los valores
individuales. Un cliente puede tener diez pedidos, y otro puede tener un millón.
Una decisión puede ser correcta para los dos, pero menos eficiente para uno.
Consulta el
[funcionamiento interno de la caché de planes](/docs/query-planner-internals#plan-cache).

## Hint de la caché de resultados {#result-cache-hint}

Un `SELECT` repetido sobre una sola tabla puede activar la caché de resultados
del nodo:

```camussql
SELECT id, total
FROM orders {cache=recent_orders, ttl=30s}
WHERE status = 'paid';
```

La caché de resultados guarda el resultado completo en memoria después de una
lectura en autocommit exitosa. La caché de planes reutiliza una decisión del
optimizador. La caché de resultados devuelve las filas guardadas, y no lee el
almacenamiento.

- Solo un `SELECT` de una sola tabla en modo autocommit puede usar la caché. Un
  join no la usa, aunque tenga un hint.
- Una transacción explícita lee el almacenamiento.
- Con un hint, `EXPLAIN` agrega una fila `cache`.

Consulta [Caché de resultados de consultas](/docs/query-result-cache).

## Ayuda al planificador a elegir bien {#help-the-planner-choose-well}

- Indexa las columnas de las condiciones de igualdad y de rango, y las claves de
  los joins.
- En un índice compuesto, pon primero la columna por la que tus consultas
  filtran de forma más selectiva, si las consultas siguen ese orden.
- Para un merge join en un join por igualdad grande, indexa las dos claves del
  join.
- Cuando importa una lectura ordenada, agrega un índice que coincida con el
  prefijo del `ORDER BY` y con sus direcciones.
- Para una búsqueda frecuente que devuelve unas pocas columnas más, agrega
  columnas `INCLUDE`.
- Mantén actualizadas las estadísticas. Consulta
  [Estadísticas y el optimizador basado en costos](#the-statistics-and-the-cost-based-optimizer).
- Deja activados los dos flags basados en costos.
- Agrega `{cache=...}` solo a una lectura frecuente de una sola tabla con un
  resultado pequeño.
- Indexa las columnas internas correlacionadas de una condición `EXISTS`.
- Usa nombres calificados en los joins. Así, las condiciones no son ambiguas.
- Usa `EXPLAIN` para comprobar lo que eligió CamusDB.

## Límites actuales {#current-limits}

- Los valores sesgados o la falta de estadísticas pueden llevar a una mala
  elección, también con las dos búsquedas basadas en costos activadas.
- `EXPLAIN (LOGICAL)` etiqueta el mismo árbol físico. No muestra un plan lógico
  aparte.
- La búsqueda del orden de joins cubre los órdenes left-deep conectados. No
  busca planes bushy, en los que las dos entradas de un join son joins. No
  considera el valor que un orden de filas puede tener más adelante. Una
  consulta con más de 30 orígenes usa el orden de las reglas.
- Una consulta con un join externo usa su orden de joins declarado.
- `FULL OUTER JOIN` devuelve `CADB0533`, o un error de sintaxis cuando la tabla
  izquierda tiene un alias. `NATURAL JOIN` y `JOIN ... USING` devuelven un error
  de sintaxis.
- Un `RIGHT JOIN` cuyo operando izquierdo es un join devuelve `CADB0533`.
  Escríbelo como un left join con la tabla preservada a la izquierda.
- `COUNT(DISTINCT ...)` no está soportado.

Las formas de SQL no soportadas devuelven un error. Para las consultas
soportadas, un fallback cambia la estrategia de ejecución, y no cambia el
resultado.

## Investiga un plan lento {#investigate-a-slow-plan}

1. Usa `EXPLAIN` para ver los scans y el orden de joins. Los planes dependen de
   las estadísticas y de los índices. Trata los planes de ejemplo como
   ilustraciones.
2. Revisa `SHOW STATISTICS FOR orders` para cada tabla importante. Si las
   estadísticas faltan o están desactualizadas, ejecuta `ANALYZE TABLE orders`.
3. Revisa los requisitos del índice. ¿El índice empieza con las columnas
   filtradas? ¿Su dirección coincide con `ORDER BY`? ¿Tiene todas las columnas
   necesarias, también las columnas que solo se usan en filtros?
4. Usa `EXPLAIN (ANALYZE)` para comparar las filas estimadas y las reales, y el
   trabajo del almacenamiento. En un join, la fila del join muestra el trabajo
   de su lado derecho, y puede mostrar la estimación que eligió el orden de
   joins.
5. Si las consultas repetidas se comportan de forma diferente a un plan nuevo,
   es posible que la caché de planes reutilice una elección hecha para otro
   valor. Desactívala para comparar. Cambia un ajuste del optimizador a la vez,
   y mantén comparables los datos y las estadísticas.

## Páginas relacionadas {#related-pages}

- [EXPLAIN](/docs/explain), para el formato de la salida y ejemplos.
- [Funcionamiento interno del planificador de consultas](/docs/query-planner-internals),
  para el pipeline y la arquitectura del planificador.
