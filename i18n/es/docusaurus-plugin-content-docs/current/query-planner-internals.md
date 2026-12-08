---
sidebar_position: 6.5
translation_source: 0dab6b66512f832299a13f79f6bfba8cfdb9cc4a
---

# Funcionamiento interno del planificador de consultas

Esta página describe cómo CamusDB convierte el texto SQL en un plan físico, y
cómo ejecuta el plan contra la capa KV, el key/value store ordenado de las filas
y las entradas de índice.

Empieza con [Planificación de consultas](/docs/query-planning) para los ejemplos
de SQL y la optimización, y con [EXPLAIN](/docs/explain) para leer un plan. Esta
página sigue los mismos conceptos hasta la implementación.

## Qué decide el planificador {#what-the-planner-decides}

El planificador está entre la capa SQL y el key/value store transaccional que
[Kahuna](/docs/concepts#kahuna) proporciona en cada nodo. Responde estas
preguntas:

1. ¿Qué scan usa la consulta?
2. ¿Qué condiciones se pueden convertir en límites de ese scan?
3. ¿El plan puede omitir un ordenamiento?
4. ¿Qué algoritmo de join le conviene a la consulta?
5. ¿Dónde van las etapas posteriores, como la agregación y `DISTINCT`?

CamusDB tiene un planificador basado en reglas y optimizadores basados en
costos. El modelo de costos anota cada plan, y dirige algunas decisiones en
todos los casos. Mientras sus flags están activados, también dirige las
búsquedas del camino de acceso y del orden de los joins. Los flags están
activados por defecto.

El optimizador tiene estos niveles:

1. Estadísticas de tabla, del DML en vivo y de `ANALYZE`.
2. Estimaciones de cardinalidad, a partir del número de filas y de los
   histogramas.
3. Un modelo de costos ponderado. Consulta
   [Estadísticas y costo](#statistics-and-cost).
4. Una búsqueda sobre los caminos de acceso y los órdenes de joins.

## El pipeline {#the-pipeline}

Cada `SELECT` sigue este pipeline:

1. CamusDB analiza el texto SQL y lo convierte en un `NodeAst`.
2. Construye un modelo lógico de la consulta, con tipos.
3. Vincula los nombres de la consulta con el catálogo.
4. Produce un árbol del plan físico.
5. Ejecuta el plan, en el camino de una sola tabla o en el camino de joins.

```mermaid
flowchart TD
    S[Texto SQL] --> P["Análisis<br/>NodeAst"]
    P --> L["Modelo lógico<br/>SelectQuery"]
    L --> B["Vinculación con el catálogo<br/>BoundSelectQuery"]
    B --> Q["Plan físico<br/>QueryPlan"]
    Q -->|un origen| E1[QueryExecutor]
    Q -->|join o tabla derivada| E2[QueryJoinExecutor]
    E1 --> R["Filas<br/>QueryResultRow"]
    E2 --> R
```

| Etapa | Tipo principal | Propósito |
| --- | --- | --- |
| Análisis | `NodeAst` | El árbol de sintaxis sin procesar. |
| Modelo lógico | `SelectQuery` | La consulta en forma estructurada, por ejemplo sus filtros. |
| Modelo vinculado | `BoundSelectQuery` | La consulta lógica, con las tablas y los alias resueltos. |
| Plan físico | `QueryPlan` y `PhysicalPlanNode` | El árbol de operadores elegido, y una lista plana de pasos para el camino de una sola tabla. |
| Resultados | `QueryResultRow` | Las filas de salida. |

## Planes lógicos y planes físicos {#logical-plans-and-physical-plans}

El modelo lógico registra lo que pide la consulta. El plan físico registra cómo
obtiene CamusDB el resultado. Por ejemplo:

- La forma lógica es "las filas de `robots` donde `year = 2024`".
- La forma física es "un scan de rango de `year_idx`, desde `2024` hasta el
  siguiente límite de clave".

Las expresiones siguen siendo subárboles del AST hasta la ejecución. Los modelos
estructurados describen sobre todo la forma de la consulta y las relaciones
entre sus orígenes.

## Dos caminos de ejecución {#two-execution-paths}

| Camino | Uso | Ejecutor principal |
| --- | --- | --- |
| El camino lineal de una sola tabla | La consulta tiene un origen. | `QueryExecutor` |
| El camino de árbol | La consulta tiene un join o una tabla derivada. | `QueryJoinExecutor` |

Los dos caminos deben coincidir en todo el comportamiento visible. El camino de
árbol recorre el plan de forma recursiva, y después usa el pipeline compartido
posterior al scan para las etapas siguientes.

## Análisis y construcción {#parse-and-build}

El analizador admite estas formas:

- `SELECT [DISTINCT]`, `WHERE`, `GROUP BY` y `HAVING`.
- `ORDER BY`, `LIMIT` y `OFFSET`.
- Joins y tablas derivadas.
- Subconsultas, y listas de valores con `IN (...)` y `NOT IN (...)`.
- `EXPLAIN (LOGICAL|PHYSICAL|ANALYZE)`.

`SelectQueryCreator` convierte el árbol analizado en un registro `SelectQuery`.
El registro tiene un campo para cada cláusula, como `Where`, y un flag
`IsDistinct`.

## Vinculación {#binding}

`QueryBinder` hace lo siguiente:

- Resuelve los nombres de los orígenes y abre los descriptores de las tablas.
- Detecta las colisiones de alias.
- Construye el resolvedor de nombres de las filas. El resolvedor decide si una
  referencia a una columna es válida, o si necesita un calificador.
- Valida las referencias a columnas, y la concordancia entre `GROUP BY` y las
  proyecciones.
- Prepara las subconsultas `EXISTS` en el registro de subconsultas para la
  ejecución.

## Planificación de una sola tabla {#single-table-planning}

El planificador de una sola tabla trabaja por fases.

### 1. Selección del scan {#1-scan-selection}

El planificador analiza la condición, y elige uno de estos scans:

- Un scan completo de la tabla.
- Un scan con un índice forzado.
- Una búsqueda puntual en un índice único.
- Un scan de rango en un índice.
- Un scan del índice sobre una lista `IN`, cuando los sondeos repetidos son más
  baratos que un scan más amplio.

`PredicateAnalyzer` divide las condiciones en tres grupos:

- Comparaciones que un índice puede servir.
- Comparaciones entre columnas.
- Conjuncts residuales.

`IndexScanSelector` tiene dos modos. El modo heurístico le da un puntaje a cada
índice que se puede usar, con reglas como estas:

- Una igualdad completa sobre un índice único es mejor que todos los demás
  candidatos.
- Una igualdad sobre un índice no único, o un prefijo de igualdad, es un
  candidato fuerte.
- Un prefijo de igualdad con un rango sobre la columna siguiente puede dirigir
  un scan de rango compuesto.
- Una coincidencia con un prefijo de `ORDER BY` puede ganar, también si la
  consulta no filtra.
- Una lista `IN (...)` sobre una columna indexada puede competir con un scan de
  rango y con un scan completo.

El modo basado en costos está activado por defecto
(`cost_based_access_path_enabled`). Se aplica cuando la tabla tiene una
estimación positiva del número de filas y estadísticas analizadas. Un número de
filas que viene solo del DML no es suficiente. Compara los candidatos de índice
con un scan completo, y usa la estimación más barata. Las reglas del orden y de
`DISTINCT` también pueden cambiar el scan final.

Los scans que encuentran las filas para `UPDATE` y `DELETE` usan el modo
heurístico. Esto evita que los rangos de locks exclusivos crezcan de forma
inesperada.

### 2. Absorción de filtros {#2-filter-absorption}

El planificador elige primero los límites del scan. Después quita del filtro de
ejecución cada comparación que los límites ya implican. Las comparaciones que
quedan son el filtro residual.

### 3. Omisión del ordenamiento {#3-sort-elision}

Si el scan ya da las filas en el orden pedido, el planificador define
`OutputOrdering`. No agrega un `SortNode`.

El orden de un índice tiene una dirección. Un scan sobre `(year ASC)` sirve para
`ORDER BY year ASC`, y un scan sobre `(year DESC)` sirve para
`ORDER BY year DESC`. Una dirección diferente necesita un `SortNode`. Un scan
del índice hacia adelante no se invierte.

### 4. Estrategia de DISTINCT {#4-distinct-strategy}

Para `SELECT DISTINCT`, el planificador elige una de estas opciones:

- Un `DistinctNode` en streaming. Las columnas proyectadas deben ser
  identificadores simples `NOT NULL` en el orden del scan.
- Un `DistinctNode` con hash, cuando el streaming no es posible.

Un distinct en streaming también puede dar el orden de un `ORDER BY` que
coincide. En ese caso, el plan no necesita un `SortNode`.

### 5. Pushdown de LIMIT {#5-limit-pushdown}

Cuando la consulta es simple, el planificador hace pushdown del límite de filas
al scan, y la lectura de KV se puede detener antes de tiempo.

### 6. Construcción de la cadena de operadores {#6-building-the-operator-chain}

El planificador construye una cadena de operadores desde la hoja hasta la raíz:

| Forma de consulta | Cadena de operadores |
| --- | --- |
| Un select simple | `Scan -> [Filter] -> [Sort] -> [Aggregate] -> [Having] -> [Project] -> [Limit]` |
| Una consulta agrupada | `Scan -> [Filter] -> Aggregate -> [Having] -> [Sort] -> [Project] -> [Limit]` |
| Una consulta distinct | `Scan -> [Filter] -> [Aggregate] -> [Having] -> [Project] -> Distinct -> [Sort] -> [Limit]` |

### Lectura de menos columnas {#reading-fewer-columns}

`ProjectionPushdownPlanner` y `RequiredColumnAnalyzer` encuentran las columnas
que necesita la ejecución. El conjunto incluye las columnas que usan las etapas
posteriores, como las claves de join, además de la lista del select. Así, el
scan no decodifica las demás columnas.

Esto es diferente de la ejecución solo con el índice (*index-only*). La
decodificación parcial ahorra trabajo en una fila que se obtuvo, y un índice de
cobertura evita obtener la fila. Las dos deben conservar las columnas que
necesitan las etapas posteriores, también si esas columnas no están en el
resultado.

## Planificación de joins {#join-planning}

`JoinQueryPlanner` planifica las consultas con varios orígenes:

- Puede cambiar el orden de los joins.
- Hace pushdown de las condiciones que pertenecen a un solo origen.
- Separa las condiciones posteriores al join de las condiciones del scan.
- Construye los nodos de join. Consulta
  [Nodos del plan físico](#physical-plan-nodes).
- Construye un `SemiJoinNode` para una subconsulta `IN` o `NOT IN` indexada
  elegible.
- Representa una tabla derivada como un `DerivedTableScanNode`.

Para un join interno por igualdad, el planificador extrae los pares de claves
del join, también cuando no hay ningún índice disponible. Esto significa que los
hash joins y los merge joins son posibles, además de los nested loop joins con
índice.

Las reglas de selección principales son:

- Un `IndexNestedLoopJoinNode`, cuando la clave del join del lado derecho tiene
  un buen índice, y la estimación hace más baratos los sondeos repetidos.
- Un `MergeJoinNode`, cuando los dos lados se pueden leer en el orden de la
  clave del join, y el lado externo es lo bastante grande.
- Un `HashJoinNode`, cuando una tabla hash es más barata para un join por
  igualdad, o el lado derecho no tiene un índice que se pueda usar sobre la
  clave del join.
- Un `NestedLoopJoinNode`, para los demás joins.

Un hash join interno construye una tabla hash con el lado más pequeño, y sondea
la tabla con el otro lado. Un left hash join construye con el lado derecho, y la
entrada izquierda preservada es el lado de sondeo. Las filas del lado izquierdo
sin coincidencias reciben valores `NULL` en las columnas del lado derecho. Un
merge join lee dos entradas ordenadas, y mantiene en un buffer la secuencia
actual de claves iguales.

## El grafo de predicados de join {#the-join-predicate-graph}

Antes de elegir un orden, el planificador debe saber qué condiciones conectan
qué orígenes. `JoinPredicatePushdown` separa los filtros `WHERE` de un solo
origen de las condiciones que se deben ejecutar después de combinar los
orígenes. Después, `JoinGraph` construye un grafo con las condiciones elegibles
restantes y las cláusulas `ON`.

El planificador lee una por una las condiciones unidas por `AND`. Cada condición
es un **conjunct**. Las condiciones elegibles de `WHERE` entre tablas pueden
conectar tablas igual que las condiciones de `ON`.

Una hoja del grafo es una tabla o una tabla derivada, identificada por su alias.
Cada hoja tiene un bit en una máscara. Un conjunct guarda la máscara de los
orígenes a los que hace referencia. Por ejemplo, `a.id = b.a_id` nombra `{a,b}`.
`a.x + b.x = c.x` nombra `{a,b,c}`. La segunda puede conectar `c` con `{a,b}`.
No puede conectar `a` con `b` por sí sola. Necesita `c`.

El grafo divide los `AND` de nivel superior, y no divide otras expresiones
booleanas. Una expresión `OR` es un solo conjunct. Un literal `TRUE` no conecta
orígenes. Esto significa que el `ON TRUE` de un join con comas normalizado no
fuerza un producto cartesiano.

### Movimiento de una condición al primer join elegible {#moving-a-condition-to-the-earliest-eligible-join}

Para cada orden de orígenes propuesto, `JoinGraph.BuildTree` coloca un conjunct
móvil en el join donde entra en el árbol el último origen al que el conjunct
hace referencia. Una constante, o una condición que solo depende del primer
origen, va en el primer join. Las condiciones conservan su orden en el pool. Los
conjuncts de `ON` van antes que los conjuncts adoptados de `WHERE`. El builder
comprueba que colocó cada conjunct una sola vez.

```camussql
SELECT a.id, b.id, c.id
FROM a
JOIN b ON a.x = b.x
JOIN c ON b.y = c.y AND a.z = b.z
WHERE c.kind = 'active' AND c.code = a.code;
```

Para el orden `a, b, c`, la colocación es:

| Lugar | Condiciones |
| --- | --- |
| Entrada `c` | `c.kind = 'active'`, si se puede hacer su pushdown al scan. |
| Join de `a` con `b` | `a.x = b.x` y `a.z = b.z`. La segunda se movió desde el `ON` posterior. |
| Join del resultado con `c` | `b.y = c.y` y `c.code = a.code`. La segunda se movió desde `WHERE`. |

El ejemplo muestra la colocación. No significa que el optimizador elija este
orden. Otro orden coloca las mismas condiciones en joins diferentes.
`JoinOrderChoice` lleva el árbol reconstruido **con** su filtro restante
posterior al join. Esto significa que una condición que se tomó de `WHERE` no se
vuelve a evaluar allí.

### Condiciones que limitan el movimiento {#conditions-that-restrict-movement}

Un conjunct de `WHERE` entre tablas entra en el grafo si se cumplen todas estas
condiciones:

- Sus referencias a columnas se resuelven.
- No contiene una subconsulta.
- `FragmentFilterShippability.IsShippable` lo permite.

La última comprobación protege los
[joins por difusión](/docs/distributed-queries): una condición que se mueve no
debe agregar una condición que un par no pueda ejecutar.

Un conjunct de `WHERE` que no se puede enviar a un par se ejecuta después de los
joins. Un conjunct de `ON` que no se puede enviar a un par queda fijado, y no
agrega una conexión:

- Una condición volátil, como una con `random()`, queda fijada a su ámbito de
  join original. Todos los orígenes de ese ámbito se deben unir antes de que
  entre un origen de fuera. Esto preserva las combinaciones de filas que ve la
  condición.
- Las demás condiciones que no se pueden enviar, como las expresiones con
  parámetros, se quedan con los requisitos de orígenes de su cláusula `ON`.
  Siguen impidiendo la difusión en ese join.

Si un `ON` tiene una subconsulta, o una referencia a una columna que no se
resuelve a un solo origen, el grafo no acepta el árbol, y el planificador usa el
camino de predicado completo. El grafo tampoco acepta los árboles con joins
externos, ni los árboles con más de 64 hojas. La búsqueda basada en costos tiene
un límite de 30 hojas.

El movimiento de predicados no garantiza un orden de evaluación. Un cast o una
división se puede ejecutar antes de que un join posterior quite una fila, y
puede producir un error en esa fila. El pushdown al scan de una sola tabla tiene
el mismo efecto. No uses el orden de las condiciones de SQL para proteger una
expresión insegura.

## Búsqueda del orden de los joins {#join-order-search}

Hay dos formas de seleccionar un orden. Las dos conservan el orden de los joins
externos después de la normalización. Un `RIGHT JOIN` ya es un left join con las
entradas intercambiadas.

### Orden heurístico y corrección de productos cartesianos {#heuristic-order-and-cross-product-repair}

`JoinOrderOptimizer` le da un puntaje a cada hoja:

| Puntaje | Oportunidad de filtro |
| --- | --- |
| 0 | Una igualdad sobre un índice único. |
| 1 | Otra condición indexada. |
| 2 | Ninguna condición indexada de la que se pueda hacer pushdown. |

Prueba primero los puntajes más bajos. En los empates, gana el orden declarado.
Si puede, reconstruye un árbol left-deep con las condiciones `ON` completas. Una
condición `ON` volátil impide este reordenamiento.

Después, `Choose` busca un producto cartesiano que se pueda evitar. Si el árbol
heurístico tiene un join que ningún conjunct conecta, y el grafo permite un
orden conectado, reconstruye el árbol a través de `JoinGraph`. La corrección
prueba los orígenes en el orden de su puntaje, y agrega un origen cuando se
conecta con el conjunto actual. Si el árbol no tiene un producto cartesiano que
se pueda evitar, se aplica el plan de predicado completo. Una consulta que
necesita un producto cartesiano usa el orden heurístico.

Esta corrección no necesita estadísticas. Está disponible con el flag basado en
costos desactivado, antes de que se carguen los números de filas, por encima del
límite de 30 orígenes, y cuando el programa dinámico no encuentra un plan
completo.

### Programación dinámica sobre subconjuntos {#dynamic-programming-over-subsets}

`JoinEnumerator` usa un programa dinámico de abajo hacia arriba, al estilo de
System R. Guarda el plan más barato para cada subconjunto de orígenes, y no
vuelve a buscar en cada permutación. Sus candidatos son left-deep:
`((A join B) join C) join D`.

```text
best[{A}] = cost of scanning A as the first input

For increasing subset sizes:
    choose a source R in subset S
    L = S without R
    require a usable best[L]
    require R to connect to L
    require the subset to respect volatile-expression boundaries
    candidate = best[L] + cost of joining R to the result of L
    keep the candidate if it is strictly cheaper
```

La búsqueda empieza cuando `cost_based_join_order_enabled` es `true`, hay un
gestor de estadísticas disponible, y cada tabla base tiene un número de filas
cargado. Considera como máximo 30 hojas, y no enumera productos cartesianos. Si
no hay ningún orden conectado disponible, la heurística maneja la consulta.

Los candidatos de un subconjunto se prueban desde el último origen declarado
hacia atrás. La comparación estricta de costos hace que los empates sean
deterministas. Un orden declarado que empata con el mejor costo gana. El orden
ganador se reconstruye a través del grafo. Esto significa que la búsqueda del
orden y la reproducción desde la caché usan la misma regla de colocación.

### Cálculo del costo de un paso de join {#costing-one-join-step}

Sea `L` el número estimado de filas del resultado izquierdo actual, `R` las
filas del lado derecho después del filtro con pushdown, y `S` el costo del scan
de la tabla derecha. Los costos de los pasos de `CostEstimator` son estimaciones
relativas de trabajo:

| Candidato | Costo incremental | Elegibilidad |
| --- | --- | --- |
| Nested loop con índice | `0.65 × L + P × (w + m)` | Un índice que se puede usar sobre una clave de join del lado derecho. |
| Hash join | `S + L + 0.1 × min(L, R)` | Una clave de igualdad que se puede usar. |
| Nested loop | `S + max(1, L) × max(1, R) × 0.1` | El fallback cuando no hay ninguna clave de igualdad. |

En el costo del nested loop con índice, `0.65` es el costo de un hit del memo
para cada fila del lado izquierdo. `P` es el número esperado de claves de sondeo
distintas en las filas del lado izquierdo que tienen una clave, `m` es el número
de coincidencias de cada sondeo (al menos 1), y `w` es el peso del sondeo: 3
para un índice único, y 16 para un sondeo de rango. Si las filas sondeadas no
caben en el memo, cada fila del lado izquierdo con clave cuenta como un sondeo.

La búsqueda en el índice gana, salvo que el hash join sea estrictamente más
barato. La elegibilidad usa los mismos analizadores de claves que el builder
físico. Para una condición compuesta como `a.x = b.x AND a.y = b.y`, un índice
sobre `b.x` puede dar el sondeo, y la condición completa comprueba las dos
comparaciones.

`R` y `S` pueden ser muy diferentes. Un filtro con pushdown puede reducir la
tabla derecha a diez filas, y el scan puede leer un millón de filas. Para las
entradas derechas que se leen con un scan, `S` es el número de filas sin
filtrar. Un índice sobre el filtro no reduce el costo del scan derecho. La
primera entrada puede usar una hoja filtrada con un índice, de rango o de lista
`IN`, y el costo de su scan sigue la elección del builder.

El término `L` distingue entre sí los órdenes de joins que solo usan hash joins.
Cada join posterior procesa el resultado intermedio. Si se omitiera ese cargo,
muchos órdenes empatarían, porque leen las mismas tablas base.

Por ejemplo, considera un paso con `L = 100` y `R = 10`. `S` es `100000`, y el
índice único tiene 100 claves distintas. Los sondeos del índice cuestan
alrededor de `65 + 100 × (3 + 1) = 465`, y el hash join cuesta `100101`. Si el
costo del scan se calculara con diez filas, el hash join parecería más barato.
Estas son unidades del modelo, y no tiempos.

`JoinEnumerator.EstimateSteps` le pasa las estimaciones de cada paso ganador a
`JoinQueryPlanner`. El builder las usa para comparar los sondeos del índice con
un hash join, para elegir el lado de construcción y para aplicar el umbral del
merge join. El builder puede preferir un merge join cuando las dos entradas
tienen un orden que se puede usar y la estimación del lado izquierdo es de más
de 100 filas. **El programa dinámico no calcula el costo de los merge joins.**
Esto significa que el operador final no siempre es el operador cuyo costo
calculó la búsqueda.

### Una estimación de cardinalidad por subconjunto {#one-cardinality-estimate-per-subset}

El mejor plan en caché para `{A,B,C}` necesita una sola estimación de filas,
para cualquier árbol de joins de esos orígenes. `EstimateSubsetRows` la deriva
del conjunto de tablas y condiciones:

```text
rows[subset] = product of filtered leaf row counts
             × selectivity factors for predicate groups in the subset
             × factors for classes of equal columns
```

Para una igualdad entre dos claves, la selectividad es aproximadamente
`1 / max(NDV_left, NDV_right)`. **NDV** es el número de valores distintos. Una
clave que se sabe que es única usa el número de filas de su tabla como su NDV, y
una clave compuesta puede usar un NDV compuesto. Si ninguno de los dos lados
tiene un conteo, la selectividad de respaldo es `0.1`. Otras condiciones, como
las desigualdades y las expresiones, también usan un valor de respaldo.

Con 1,000 pedidos y 100 clientes, unidos por la clave única del cliente, la
estimación es `1000 × 100 / 100 = 1000` filas. Si un filtro deja pasar diez
clientes, la estimación es de 100 filas. Esto supone una distribución. No
demuestra que cada cliente tenga diez pedidos.

Las igualdades pueden ser redundantes:

```text
a.key = b.key AND b.key = c.key AND a.key = c.key
```

La tercera condición no restringe nada más. Tres selectividades independientes
darían una estimación demasiado baja del resultado. El estimador agrupa estas
columnas en una clase de equivalencia, y para `k` tablas usa `k - 1` factores.
Omite de los denominadores el conteo de valores distintos más pequeño. Las
clases de dos columnas entre las mismas tablas se agrupan. Así, las estadísticas
de las claves compuestas pueden tener en cuenta su correlación.

Estas clases mejoran las estimaciones, y no agregan aristas de join.
`a.key = b.key AND b.key = c.key` no conecta `a` y `c` directamente para la
búsqueda.

## Caché de planes {#plan-cache}

`PlanCache` es una caché LRU en cada proceso, y es thread-safe. Está desactivada
por defecto, con una capacidad de 512 entradas cuando está activada. La clave
combina la identidad de la base de datos con el `QueryShapeId`, que es
independiente de los literales.

La caché guarda **decisiones**, y no un árbol ejecutable con valores antiguos:

| Tipo de consulta | Decisión en caché | Trabajo en un hit |
| --- | --- | --- |
| Una sola tabla | El nombre del índice y el tipo de scan, o un scan de la tabla. | Reconstruye los límites a partir de los valores actuales, o restaura un scan ordenado o un scan completo del índice después de validar el índice. |
| Join | El orden de los alias y el `JoinBuildMode`. | Reconstruye el árbol de orígenes y sus condiciones a partir de la consulta vinculada actual. |

Hay tres modos de construcción de joins:

- `WholePredicate` reproduce el orden heurístico a través de `ReorderByAliases`.
- `Conjunct` reconstruye el orden corregido a través de `JoinGraph`.
- `CostBased` reconstruye a través del grafo, y vuelve a calcular las
  estimaciones de los pasos para la selección de operadores. No busca un orden
  nuevo.

El modo es necesario también cuando el orden de los alias no cambió. Una
condición puede haberse movido a un join anterior en el mismo orden, y una
reproducción que solo usa los alias perdería esa decisión. Una reconstrucción a
partir de la consulta actual también toma los literales de `ON` de esta
ejecución.

Una decisión en caché depende de estos valores:

- La identidad de la tabla.
- La versión del esquema.
- La generación del conjunto de índices.
- La generación del análisis.

Un cambio de esquema o de índices, o los histogramas y NDV nuevos, invalidan la
decisión. Los cambios del número de filas que causa el DML no cambian la
generación del análisis. Estas reglas son diferentes de las reglas de actualidad
de la [caché de resultados de consultas](/docs/query-result-cache).

Una reproducción que falla causa una planificación completa nueva. Internamente,
`ReplayFailures` cuenta los hits que no se pudieron reconstruir. Esto significa
que `Hits` por sí solo no demuestra que se omitió la búsqueda. La reproducción
de un join valida el grafo y el orden de los alias. También comprueba las
estimaciones que necesita el modo.

```mermaid
flowchart TD
    Q[Consulta vinculada] --> K["Clave: base de datos +<br/>QueryShapeId"]
    K --> C{"¿Decisión en caché?"}
    C -->|no| F[Búsqueda de planificación completa]
    C -->|sí| R["Reproducción: reconstruye límites y<br/>predicados con los valores actuales"]
    R -->|la reconstrucción falla| F
    R -->|ok| P[Plan físico]
    F --> P
    I["Cambio de esquema, de índice o de<br/>la generación del análisis"] -.->|invalida| C
```

Una caché independiente de los literales ahorra tiempo de planificación a cambio
de ser sensible al sesgo. Una elección de índice o un orden de joins en caché
puede ser válido, pero menos eficiente para otro valor. Las estadísticas nuevas
invalidan la entrada, pero los literales diferentes no.

## Nodos del plan físico {#physical-plan-nodes}

| Nodo | Significado |
| --- | --- |
| `TableScanNode` | Un scan completo de la tabla, o un scan con un índice forzado. |
| `IndexLookupNode` | Una búsqueda puntual en un índice único. |
| `IndexRangeScanNode` | Un rango de un índice. Los límites son opcionales. |
| `IndexInListScanNode` | Búsquedas en el índice para una lista `IN` literal, sin los valores duplicados. |
| `FilterNode` | Una condición residual. |
| `AggregateNode` | La etapa de agregación y agrupación. |
| `HavingFilterNode` | Un filtro después de la agregación. |
| `SortNode` | Un ordenamiento, que puede hacer spill. Un ordenamiento acotado se muestra como `topk`, y guarda las mejores `OFFSET + LIMIT` filas. |
| `ProjectNode` | La proyección y los alias. |
| `DistinctNode` | La eliminación de duplicados. |
| `LimitNode` | La etapa de límite y offset. |
| `SemiJoinNode` | La reescritura de una subconsulta `IN` o `NOT IN` indexada. |
| `NestedLoopJoinNode` | Un join que no sondea un índice en el lado derecho. |
| `IndexNestedLoopJoinNode` | Un join con un sondeo del índice en el lado derecho. |
| `HashJoinNode` | Un join por igualdad, interno o izquierdo, con una tabla hash, que puede hacer spill. |
| `MergeJoinNode` | Un join por igualdad, interno o izquierdo, sobre entradas ordenadas. |
| `DerivedTableScanNode` | Un scan de una tabla derivada. |

`QueryPlan` también tiene una vista plana `Steps` para el ejecutor lineal. El
árbol y la lista hacen referencia a las mismas instancias de los nodos.

## Ejecución {#execution}

### Camino de una sola tabla {#single-table-path}

`QueryExecutor` recorre la lista plana de pasos, y encadena operadores
`IAsyncEnumerable<QueryResultRow>`. Un scan lee filas de `KvTableStore`, y las
decodifica con `RowEncoder`. Después aplica los filtros inline y los límites de
filas del scan. Las etapas posteriores son estos operadores:

- `QuerySorter`
- `QueryAggregator`
- `QueryFilterer`, para `HAVING`
- `QueryProjector`
- `QueryDistincter`
- `QueryLimiter`

### Camino de joins {#join-path}

`QueryJoinExecutor` recorre el árbol del plan de forma recursiva:

- Un scan de tabla lee un origen, con el filtro del que el planificador hizo
  pushdown.
- Una tabla derivada materializa la consulta interna una sola vez.
- Un nested loop join combina las filas del lado izquierdo y del lado derecho, y
  después evalúa la condición `ON`.
- Un nested loop con índice sondea el índice del lado derecho para las claves de
  las filas del lado izquierdo.
- Un hash join carga el lado de construcción en una tabla hash sobre las
  columnas del join por igualdad, y después lee el otro lado y sondea la tabla.
  Si el lado de construcción supera el umbral de spill en filas o en bytes y el
  spill está activado, `GraceHashJoinAsync` particiona las dos entradas en
  archivos de spill por el hash de la clave. Después hace el join de un par de
  archivos a la vez. Con el spill desactivado, el join se ejecuta como un nested
  loop cuando la construcción supera `HashJoinMaxBuildRows` o
  `HashJoinMaxBuildBytes`.
- Un merge join lee juntas las entradas ordenadas. `MergeJoinNode` registra
  `LeftIsOrdered` y `RightIsOrdered`. Cuando los dos son `true`, el ejecutor
  procesa los dos lados en streaming, y mantiene en un buffer la secuencia
  actual de claves iguales del lado derecho. Si no, primero materializa y ordena
  el lado que no está ordenado. El planificador siempre define `LeftIsOrdered`.
  La entrada izquierda tiene el orden de un índice o un `SortNode`.

Después, el resultado pasa por el pipeline compartido posterior al scan.

## Funcionamiento interno de EXPLAIN {#explain-internals}

`PlanRenderer` es el renderizador de los diagnósticos del planificador. Da los
nombres de los nodos, el detalle de cada nodo y un recorrido en profundidad de
los nodos para `EXPLAIN`. También puede agregar metadatos del plan distribuido.
`ExplainExecutor` devuelve una fila para cada nodo del plan.

`EXPLAIN (ANALYZE)` también recopila estadísticas de ejecución. Ejecuta la
consulta, y llena contadores como `actual_rows` y `rows_read`. Cada operador
tiene un `actual_time_ms`, que incluye el tiempo de sus entradas. En el nodo
raíz, es el tiempo del plan completo.

Los planes de join usan el mismo camino. Un nodo de join registra el trabajo de
su lado derecho. El detalle del join nombra el lado derecho. Una tabla
almacenada en el lado derecho no tiene una fila aparte. Una tabla derivada en el
lado derecho recibe una fila `derived-table-scan`, con su plan interno. El
detalle también puede mostrar datos de ejecución, como
`ran=grace-hash`, y la estimación de la búsqueda del orden de los joins.

### Renderizado de las propiedades de un plan distribuido {#rendering-distributed-plan-properties}

`PlanRenderer.Render(plan, includeDistributedProperties: true)` agrega metadatos
del plan distribuido a la línea de cada nodo:

```text
table-scan(table=robots) order=[year ASC] decomposable=true dist=partitioned(id)
```

| Sufijo            | Significado |
|-------------------|---------|
| `order=[...]`     | El orden que el nodo garantiza en su salida, como un scan de un índice que sirve un `ORDER BY`. No aparece cuando el orden no está definido. |
| `decomposable=true/false` | Si el trabajo se puede dividir en un cálculo local para cada [partición](/docs/concepts#partition) y un merge en el coordinador. Los nodos de ordenamiento y de límite son `false`. Un `aggregate` es `true` para `COUNT`, `SUM`, `MIN` y `MAX`, y `AVG` es `false`. |
| `dist=...`        | Cómo se distribuyen las filas de salida: `gathered` en un nodo (una búsqueda puntual, o el [sharding por rangos de claves](/docs/concepts#hash-and-key-range-routing) desactivado), `partitioned(col1,col2)` para un scan con sharding por rangos de esas columnas, o `replicated`. Solo las hojas de scan tienen este sufijo. |

Las herramientas internas y las pruebas usan este modo. La sentencia SQL
`EXPLAIN` no lo muestra.

## Estadísticas y costo {#statistics-and-cost}

`StatisticsManager` guarda estadísticas de tabla orientativas en Kahuna:

- El número de filas de cada tabla, y el número de entradas de cada índice.
- Los límites mínimo y máximo de las columnas indexadas, que se actualizan de
  forma continua.
- Los histogramas de igual profundidad (*equi-depth*), del `ANALYZE` manual y
  del automático.
- Los conteos de valores distintos de las columnas y de los prefijos de los
  índices compuestos, del `ANALYZE` manual y del automático.

`ANALYZE TABLE <name>` hace un scan de la tabla, o toma una muestra de un número
configurado de filas de una tabla grande. Después reconstruye los histogramas y
los conteos de valores distintos en una sola pasada.

Las estadísticas que mantiene el DML, como el número de filas, son orientativas.
Una estadística que falta usa un valor por defecto, y no hace que una consulta
falle.

El ANALYZE automático usa el mismo camino de publicación. Se ejecuta desde un
scheduler en segundo plano, contra un snapshot de solo lectura que no toma
locks. Encuentra las tablas desactualizadas a partir del número de mutaciones
desde el último análisis. Limita la memoria con un sketch de reservorio y un
sketch HyperLogLog, y limita la velocidad del scan. Publica las estadísticas
nuevas de forma atómica después de comprobar la propiedad en el clúster.

`CostEstimator` anota cada nodo del plan con una cardinalidad y un costo
estimados, que muestra `EXPLAIN`. El planificador los usa para elegir entre un
rango de un índice y un scan completo, para elegir entre las búsquedas de
`IN (...)` y un scan más amplio, y para elegir el algoritmo de join. Las
búsquedas basadas en costos también los usan.

El costo es una suma ponderada de:

1. Las búsquedas puntuales en KV.
2. Las entradas de rango.
3. Las filas que se obtienen después de una coincidencia en el índice.
4. Las filas en memoria.
5. El `NetworkFactor`.

El `NetworkFactor` viene del tamaño estimado de las filas remotas y del número
de particiones. Es cero para un plan de un solo nodo, y para un plan sin
sharding.

### Claves de join sesgadas {#skewed-join-keys}

Una estimación de valores distintos supone que todas las claves son igual de
comunes. Esto puede dar una estimación muy por debajo del valor real para un
join en el que las dos tablas tienen muchas filas para los mismos valores
comunes, como los clientes y las tiendas de las mismas ciudades.

Para un join por igualdad de una columna que no es único en ninguno de los dos
lados, el estimador usa los dos histogramas cuando están disponibles.
`JoinKeyDistribution` toma los valores muy frecuentes de los valores más comunes
que `ANALYZE` guarda con cada histograma. Para un histograma más antiguo que no
tiene esa lista, usa los valores que llenan un bucket de igual profundidad
completo. Trata las demás filas como un resto uniforme, y suma las frecuencias
que coinciden. Si no hay valores muy frecuentes, o falta un histograma, se
aplica el modelo de valores distintos.

`stats_top_values` limita la lista de los valores más comunes (por defecto
`100`; `0` la desactiva). Cuando los valores distintos de una columna están
dentro del límite, su distribución es exacta.

La estimación también excluye la fracción medida de claves de join `NULL`. Una
clave `NULL` no coincide con ninguna fila, y no causa un sondeo del índice. Las
estadísticas más antiguas que no registran esta fracción suponen que cada fila
tiene una clave.

`ANALYZE` cubre la columna inicial de cada índice. Después cubre otras columnas
elegibles en el orden de la declaración, hasta `stats_analyze_max_columns`. Para
un join sesgado, las dos tablas necesitan estadísticas actualizadas. Los
histogramas no pueden describir todas las correlaciones entre columnas. Cuando
ajustes un join difícil, compara la estimación con el `actual_rows` de
`EXPLAIN (ANALYZE)`.

### Búsqueda durante la planificación en una tabla de dimensiones pequeña {#plan-time-lookup}

Las estadísticas pueden decir qué tan común es cada clave en una tabla de
hechos. Sin embargo, no pueden identificar la clave que selecciona un filtro
sobre otra tabla. Un filtro como `types.name = 'release dates'` puede
seleccionar una fila de dimensión cuya clave es muy común en la tabla de hechos.

`PlanTimeLeafLookup` lee esa clave, y no la adivina. Antes de la búsqueda de
joins, hace un scan de una tabla de dimensiones que califica, con la transacción
y el snapshot de la consulta, y evalúa el filtro de la hoja. Después, la
búsqueda de joins calcula el costo de un sondeo por cada clave conservada según
la proporción de esa clave en la columna de hechos. La proporción viene del
histograma de la columna. `EXPLAIN` también hace esta búsqueda durante la
planificación. Esto significa que muestra el plan que usaría la consulta. Las
filas que se leen cuentan en las filas leídas de la sentencia.

Una hoja califica cuando se cumplen todas estas condiciones:

- Su tabla tiene una clave única de una columna.
- La estimación de su número de filas es como máximo
  `stats_plan_time_lookup_max_rows` (por defecto `2000`; `0` desactiva la
  búsqueda).
- Su filtro tiene una igualdad o una lista `IN (...)` sobre constantes.

La búsqueda no da un resultado para una hoja, y la búsqueda de joins usa sus
estadísticas, cuando el scan encuentra más del doble del límite de filas (un
número de filas desactualizado ocultó una tabla más grande), o cuando el filtro
deja pasar más de 64 filas.

### Trazas de estimación y claves de búsqueda distintas {#estimate-traces-and-distinct-lookup-keys}

`EXPLAIN (ANALYZE)` muestra `estimate_trace`, una explicación en JSON de la
estimación de filas de cada nodo. Registra las reglas y las estadísticas que
contribuyeron. Esto te ayuda a distinguir las estadísticas desactualizadas de un
supuesto de la estimación. Las trazas solo se recopilan para los planes que se
ejecutan con `ANALYZE`.

La búsqueda de joins estima los sondeos del índice a partir de las claves
distintas que se esperan en la entrada izquierda filtrada, y no a partir de cada
fila con clave. La estimación es `d × (1 − (1 − r / N)^(N / d))`, como máximo
`min(r, d)`. Aquí, `N` es el número de filas y `d` es el conteo de valores
distintos. `r` es el número de filas con clave que se conservan. Si falta el
número de filas, la estimación es la cota. Si falta el conteo de valores
distintos, cada fila con clave cuenta como un sondeo. La fórmula supone valores
repartidos de manera uniforme, y el sesgo puede cambiar el número real de
sondeos. Cuando las filas sondeadas son más de las que caben en el memo, el
modelo suma el costo de un sondeo por cada fila con clave.

## Límites del modelo de costos {#cost-model-boundaries}

El modelo de costos es una aproximación con usos separados. `PlanCost.Total` le
da un peso de 1.0 a cada operación de almacenamiento, como una entrada de rango,
y de 0.1 a cada fila en memoria. Después suma `NetworkFactor`. Estas unidades
comparan alternativas. No son milisegundos ni E/S medida.

Un scan secundario sin índice de cobertura normalmente paga dos veces por cada
coincidencia: una vez por su entrada de índice, y otra por la fila. Esto explica
por qué un scan de rango y un scan de la tabla cuestan lo mismo cerca de la
mitad de la tabla. Los candidatos de cobertura no pagan por obtener la fila. La
selectividad y las reglas del planificador también deciden la elección final.

`CostEstimator.AnnotatePlan` llena los campos de `EXPLAIN` después de la
planificación. Estas anotaciones están separadas de las estimaciones de
subconjuntos de la búsqueda del orden de los joins, y pueden ser diferentes.
Para un join sobre otro join, la anotación resuelve la tabla base de una clave
del lado izquierdo a través de su alias, y usa su conteo de valores distintos.
No supone que una clave que es única en su tabla sea única después de que un
join anterior duplicó sus filas.

Los dos flags de búsqueda son `true` por defecto. Si los desactivas, se aplican
los caminos heurísticos. Las anotaciones de costos y la corrección de productos
cartesianos se mantienen.

## Metadatos y ejecución distribuida {#metadata-and-distributed-execution}

Los nodos físicos también tienen metadatos, como `OutputOrdering` y
`CanDecomposeToLocalPlusMerge`. Los metadatos describen el orden y el trabajo
estimado de un nodo, y si el trabajo se puede dividir en trabajo local y un
merge. No significan que cada operador se ejecute de forma remota.

Con la ejecución distribuida activada, los scans de tabla elegibles se pueden
convertir en fragmentos que se ejecutan en el [líder](/docs/concepts#leader) de
cada [span](/docs/concepts#ranges-and-spans) de claves. El coordinador reúne las
filas, y se hace pushdown de los filtros y los agregados parciales soportados.
Los hash joins internos elegibles pueden enviar un lado de construcción limitado
para los sondeos remotos. Los joins externos no usan este camino. Consulta
[Consultas distribuidas](/docs/distributed-queries) y
[Spill a disco](/docs/spill-to-disk).

## Limitaciones actuales {#current-gaps}

| Límite | Efecto |
| --- | --- |
| Búsqueda left-deep conectada, como máximo 30 orígenes | Las consultas con más orígenes, y las consultas que necesitan un producto cartesiano, usan la heurística. No hay una búsqueda bushy. |
| Ninguna alternativa de orden o de distribución en cada subconjunto | No se conserva un plan intermedio más caro que podría evitar un ordenamiento o un intercambio posterior. |
| El merge join está fuera de la comparación de costos de la búsqueda | El builder puede elegir un merge join después de que se selecciona el orden. |
| El costo de la búsqueda en el índice viene de estimaciones | El número de sondeos y las coincidencias de cada sondeo vienen de conteos de valores distintos que suponen un reparto uniforme. El sesgo puede cambiar el fan-out real. |
| Modelo de selectividad incompleto | La falta de estadísticas o las columnas correlacionadas pueden dar malas estimaciones de filas. |
| Un join externo en el árbol | La búsqueda del orden de los joins se omite para el árbol completo. |
| Los árboles heurísticos y corregidos usan las estimaciones del builder | Una entrada que es un join puede recibir el valor fijo de respaldo de 10,000 filas, y no una estimación del subconjunto. |
| Anotación de `EXPLAIN` separada | Las cardinalidades de los joins que muestra `EXPLAIN` no son una traza de los costos de la búsqueda. |
| `LOGICAL` renderiza el árbol físico | No muestra etapas de reescritura separadas. |
| Orden del índice hacia adelante | Un scan de un índice no se puede invertir para la dirección opuesta. |

## Dónde encontrar la implementación {#finding-the-implementation}

En el repositorio del motor, los controladores de consultas de abajo están en
`CamusDB.Core/Commands/Executor/Controllers/Queries/`, salvo que se indique otra
ruta. Lee la implementación junto con sus pruebas. Los comentarios que describen
etapas más antiguas del planificador pueden estar desactualizados.

| Área | Puntos de partida |
| --- | --- |
| Análisis y consulta lógica | `SQLParser/` y `Controllers/DML/SelectQueryCreator.cs`, en el proyecto core y en el ejecutor de comandos. |
| Vinculación y resolución | `QueryBinder.cs`, `Models/Queries/BoundSelectQuery.cs`. |
| Selección del scan de una sola tabla | `QueryPlanner.cs`, `PredicateAnalyzer.cs`, `IndexScanSelector.cs`. |
| Movimiento de predicados | `CommaJoinNormalizer.cs`, `JoinPredicatePushdown.cs`, `JoinGraph.cs`. |
| Búsqueda de joins | `JoinOrderOptimizer.cs`, `JoinEnumerator.cs`, `JoinOrderChoice.cs`. |
| Estadísticas y cálculo de costos | `CardinalityEstimator.cs`<br/>`CostEstimator.cs`<br/>`Statistics/` en core<br/>`Models/Plans/PlanCost.cs` en el ejecutor |
| Selección física del join | `JoinQueryPlanner.cs`, `JoinEquiJoinAnalyzer.cs`. |
| Decisiones de la caché | `QueryShapeComputer.cs`<br/>`PlanCache.cs`<br/>los métodos de reproducción de los dos planificadores |
| Ejecución | `QueryJoinExecutor.cs`<br/>`QueryScanner.cs`<br/>`QueryPostScanPipeline.cs`<br/>el `QueryExecutor.cs` del directorio padre |
| Explain | `PlanRenderer.cs` y `ExplainExecutor.cs`. |
| Planificación distribuida | `BroadcastJoinPlanner.cs`, `FragmentFilterShippability.cs`, `PlacementReader.cs`. |

`CamusDB.Tests/CommandsExecutor/TestJoinOrderConjunctGraph.cs` cubre la
colocación de condiciones y la reproducción desde la caché, entre otros casos.
Las demás pruebas del planificador, como `TestJoinQueryPlanner.cs`, cubren los
demás contratos de planificación.
`CamusDB.Cluster.Tests/TestClusterBroadcastJoin.cs` prueba el camino de los
joins distribuidos. Empieza con estas pruebas antes de cambiar el planificador.

## Páginas relacionadas {#related-pages}

- [Planificación de consultas](/docs/query-planning), para las capacidades
  visibles.
- [EXPLAIN](/docs/explain), para inspeccionar un plan.
- [Arquitectura](/docs/architecture), para la organización del sistema.
