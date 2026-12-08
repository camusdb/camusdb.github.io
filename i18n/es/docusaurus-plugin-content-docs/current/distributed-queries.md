---
sidebar_position: 3.3
translation_source: 33aaa6950aaabd89f3d3641e3e3e1cb6006e99ab
---

# Consultas distribuidas

La ejecución distribuida de consultas hace más rápidos los scans y los
agregados grandes en un clúster. CamusDB envía cada parte de un scan elegible
al nodo que guarda esas filas. Los filtros y los agregados se ejecutan donde
están los datos, las partes se ejecutan al mismo tiempo, y solo vuelven los
resultados. Un solo nodo no tiene que leer todas las filas a través de la red y
hacer todo el trabajo. Los resultados de las consultas son los mismos con la
funcionalidad activada o desactivada.

En un clúster, CamusDB reparte las filas de una tabla entre
[particiones](/docs/concepts#partition). Cada partición tiene un
[líder](/docs/concepts#leader), y ese líder guarda los datos de la
partición.

```yaml
key_range_sharding: true
distributed_query_execution: true
```

La funcionalidad está desactivada por defecto. Cuando está desactivada, la
planificación y la ejecución son las mismas que en un solo nodo.

Cuando está activada, CamusDB divide un scan elegible en un fragmento para cada
[span](/docs/concepts#ranges-and-spans) de la tabla. Un span es un rango
contiguo de las claves de la tabla, y la ubicación de la tabla indica qué
partición sirve cada span. Un fragmento para datos de otro nodo se ejecuta en
ese nodo. Después, el coordinador, el nodo que recibió la consulta, combina los
resultados.

Si un fragmento falla en un par, el coordinador puede terminar ese span
localmente.

## De dónde viene el ahorro {#where-the-savings-come-from}

- **Los filtros se ejecutan donde están los datos.** Un par aplica el filtro
  antes de enviar las filas. Un scan en el que coincide una fila de cada mil
  envía por la red una fila de cada mil.
- **Los spans se ejecutan al mismo tiempo.** En una tabla con cuatro spans, el
  scan se hace en cuatro líderes a la vez. El tiempo de un scan completo depende
  del span más grande.
- **Los agregados se combinan antes de viajar.** Cada span calcula resultados
  parciales para agregados como `COUNT` y `SUM`. El coordinador los fusiona. Un
  rollup sobre cien millones de filas envía una fila por grupo por cada span.
- **El coordinador usa menos memoria.** Fusiona los streams de resultados. No
  decodifica cada fila de la tabla.
- **Los resultados siguen siendo correctos cuando cambia la ubicación o falla un
  par.** Los spans siempre cubren el espacio de claves completo, y un fragmento
  que falla continúa localmente. Una ubicación desactualizada o un par que falla
  solo cuesta un reintento.

## Actívala {#turn-it-on}

| Ajuste | Valor por defecto | Alcance | Significado |
| --- | --- | --- | --- |
| `key_range_sharding` | `false` | cluster | Obligatorio. La distribución divide una tabla por rango de claves, y la tabla debe usar el enrutamiento por rangos de claves. |
| `distributed_query_execution` | `false` | cluster | Activa los fragmentos de consulta y los envía a los pares. |
| `max_query_parallelism` | `1` | node | El número de workers concurrentes de decodificación de filas para cada scan completo. Se aplica con o sin distribución, también en un nodo standalone. |
| `broadcast_join_max_build_rows` | `10000` | node | El lado de construcción (*build side*) más grande de un hash join, en filas, que CamusDB puede enviar a los spans remotos de la otra tabla. Consulta [Hash joins por difusión](#broadcast-hash-joins). `0` desactiva los joins por difusión (*broadcast*). |

`distributed_query_execution` es un ajuste `restart` con alcance `cluster`, y
todos los nodos deben tener el mismo valor. Defínelo en `config.yml`, y después
reinicia el nodo.

`max_query_parallelism` y `broadcast_join_max_build_rows` son ajustes `runtime`
con alcance `node`. Puedes cambiarlos mientras un nodo está en ejecución.
`SET CLUSTER SETTING` aplica el valor nuevo en todos los nodos, y tiene
prioridad sobre el `config.yml` de cada nodo.

```camussql
SET CLUSTER SETTING max_query_parallelism = 4;
SET CLUSTER SETTING broadcast_join_max_build_rows = 50000;
```

Para saber cómo llega un cambio en vivo a los nodos, consulta
[Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings).
Para ver el valor que usa un nodo, consulta
[`SHOW VARIABLES`](/docs/show-variables).

En un despliegue en clúster, define `http_peers` junto con `peers`. Los
fragmentos viajan por HTTP, y CamusDB usa las dos listas paralelas para asociar
la dirección interna del clúster de cada par con su dirección HTTP. Si omites
`http_peers`, CamusDB supone que todos los nodos usan el puerto HTTP del nodo
actual. Esto es cierto en la configuración de Docker Compose, pero suele ser
falso en un clúster que configuras a mano. Consulta [Modo clúster](/docs/cluster).

## Qué consultas se distribuyen {#which-queries-are-distributed}

Un `gather` divide un scan elegible en spans.

- La sentencia es un scan completo de las filas primarias. Los scans de índices
  y las búsquedas se quedan en el coordinador.
- El nodo está en modo clúster, con el sharding por rangos de claves activado.
- La ubicación actual de la tabla tiene más de un span.
- La transacción no valida sus lecturas en el commit. Hay dos tipos de
  transacción que sí lo hacen: las transacciones optimistas, y las
  transacciones pesimistas con la validación de lecturas `track_and_validate`
  (consulta `default_read_validation`). CamusDB debe construir el conjunto de
  lecturas (*read set*) de una transacción así a partir de un solo stream de
  sesión.
- La transacción todavía no escribió. Después de una escritura en cualquier
  tabla, las lecturas de todos los spans usan la sesión de la transacción y
  reflejan sus cambios pendientes.
- La sentencia no es la parte de lectura de un `UPDATE` o un `DELETE`, que toma
  locks de predicado exclusivos.

Las demás sentencias se planifican como si la funcionalidad estuviera
desactivada.

CamusDB decide para cada sentencia, con la ubicación actual. Un plan distribuido
no entra en la caché de planes. Cuando una tabla se divide en más spans, la
siguiente consulta los usa.

## Cómo se ejecuta un fragmento {#how-a-fragment-is-executed}

Los spans locales y remotos usan el mismo timestamp de lectura. En Read
Committed, un commit que llega después del snapshot de la sentencia no es
visible en ninguno de sus spans. La siguiente sentencia puede ver ese commit.

Un `gather` ejecuta su scan una vez para cada span, en el rango de IDs de fila
de ese span. Después combina los resultados en el orden de los spans. Los spans
son contiguos y están en orden ascendente, y juntos cubren el espacio de claves
completo. El stream combinado es igual a las filas de un scan completo normal.
Los operadores como `ORDER BY` y `LIMIT` funcionan como siempre por encima del
gather.

CamusDB puede enviar un span a un par cuando otro nodo es el líder del span, y el
par puede evaluar el filtro de la consulta.

Un filtro puede ir a un par solo si depende únicamente de la fila. Estos filtros
se quedan en el coordinador.

| Filtro | Motivo |
| --- | --- |
| Subconsultas y `EXISTS` | El par necesitaría el ejecutor del coordinador. |
| Placeholders de parámetros | Los valores están en el coordinador. |
| Funciones volátiles como `NOW()` | La evaluación en distintos nodos podría producir valores distintos. |

Estas consultas se quedan en el nodo local aunque otro nodo sea el líder del
span.

- Un scan sin filtro. Ya transmite las páginas de un span remoto a través del
  coordinador.
- Una consulta que puede usar la [caché de resultados](/docs/query-result-cache).
  La caché necesita registrar cada fila que leyó el scan de la consulta.

Un span que no se envía a un par se lee con un scan local, en el mismo gather y
al mismo tiempo que los spans remotos.

```mermaid
flowchart TD
    C[Cliente] --> G["Coordinador<br/>gather"]
    G --> S1["Span 1<br/>scan local"]
    G -->|"POST /internal/query-fragment"| S2["Líder del span 2<br/>scan y filtro"]
    G -->|"POST /internal/query-fragment"| S3["Líder del span 3<br/>scan y filtro"]
    S1 -->|todas las filas del scan| M["El coordinador combina<br/>los resultados en el orden de los spans"]
    S2 -->|solo las filas que pasan el filtro| M
    S3 -->|solo las filas que pasan el filtro| M
    M --> O["Operadores sobre el gather<br/>ORDER BY, LIMIT"]
```

Con un `LIMIT`, el gather toma como máximo `limit + offset` filas que coinciden
de cada span. Un fragmento remoto deja de enviar filas cuando llega a ese
número.

### Cuando falla un par {#when-a-peer-fails}

Un fragmento remoto puede fallar durante el scan. En ese caso, el coordinador
continúa ese span localmente, después de la última fila que recibió. No se
pierde ninguna fila, y ninguna fila se devuelve dos veces.

CamusDB también borra la ubicación de la tabla que tiene en caché, y la
siguiente consulta la vuelve a buscar. El evento se cuenta en
`distributed.fragment_fallbacks`.

```mermaid
sequenceDiagram
    participant Co as Coordinador
    participant P as Par (líder del span)
    Co->>P: Fragmento remoto para el span
    P-->>Co: Filas que pasan el filtro, en stream
    Note over P: El par falla a mitad del scan
    Co->>Co: Continúa el span localmente después de la última fila recibida
    Co->>Co: Invalida la ubicación de la tabla en caché
    Note over Co: No se pierde ninguna fila, y ninguna se entrega dos veces
```

Si el coordinador cancela la consulta o se detiene, sus fragmentos remotos
también se detienen.

## Agregados {#aggregates}

Un agregado que está justo encima de un gather puede ejecutarse como un
resultado parcial para cada span. Cada fragmento calcula los agregados de su
span y envía una fila por grupo, y el coordinador fusiona esas filas en el
resultado final.

`COUNT` se fusiona con una suma, igual que `SUM`. El coordinador toma el valor
parcial más pequeño para `MIN` y el más grande para `MAX`. `AVG` se envía como
una suma y un conteo, y CamusDB divide después de fusionarlos. Por eso, el
promedio de una columna entera es correcto, y no es una división entera. Los
valores `NULL` y las entradas vacías dan los mismos resultados que sin
distribución.

La división se aplica a un agregado simple con un alias, en el que las claves de
grupo son nombres de columnas de la lista del select. Para estas formas de
consulta, el coordinador calcula los agregados de las filas que reunió el
gather.

- Una cláusula `HAVING`.
- Una expresión como clave de grupo.
- Un agregado global con más de un elemento en la lista del select, o un `AVG`
  global.
- `EXPLAIN (ANALYZE)`, que muestra el plan que midió.
- Una consulta que puede usar la caché de resultados.

## Hash joins por difusión {#broadcast-hash-joins}

Un hash join primero carga una entrada, el lado de construcción, en una tabla
hash en memoria. Después lee el lado de sondeo (*probe side*) y busca cada fila
en la tabla hash. Cuando el lado de construcción es pequeño, es más barato
enviarlo a los datos que enviar el lado de sondeo al coordinador.

Después de la fase de construcción, CamusDB envía un lado de construcción de como
máximo `broadcast_join_max_build_rows` filas a los líderes de los spans de la
tabla de sondeo. Cada par hace un scan de su span, y aplica el filtro de sondeo
y la condición `ON` con las filas de construcción. Devuelve solo las filas de
sondeo que coincidieron, junto con sus filas de construcción correspondientes.
Después, el coordinador construye la salida con su copia del lado de
construcción.

```mermaid
sequenceDiagram
    participant Co as Coordinador
    participant P1 as Líder del span de sondeo 1
    participant P2 as Líder del span de sondeo 2
    Note over Co: Termina la fase de construcción. El lado de construcción es lo bastante pequeño para enviarlo por difusión.
    Co->>P1: Filas de construcción
    Co->>P2: Filas de construcción
    P1->>P1: Hace el scan del span, aplica el filtro de sondeo y el predicado ON
    P2->>P2: Hace el scan del span, aplica el filtro de sondeo y el predicado ON
    P1-->>Co: Filas de sondeo que coinciden, con sus filas de construcción
    P2-->>Co: Filas de sondeo que coinciden, con sus filas de construcción
    Co->>Co: Arma la salida con su propia copia del lado de construcción
```

CamusDB decide en tiempo de ejecución, cuando ya existe la tabla hash de
construcción. La decisión usa el número real de filas de construcción. Un join
que el optimizador esperaba pequeño, pero que es grande, usa el sondeo local.

Una difusión necesita un sondeo elegible y un lado de construcción lo bastante
pequeño para enviarlo a los pares.

1. La ejecución distribuida está activada, y `broadcast_join_max_build_rows` es
   mayor que `0`.
2. El lado de construcción tiene al menos una fila y como máximo
   `broadcast_join_max_build_rows` filas.
3. El lado de sondeo es una tabla base que se lee por sus filas primarias. Su
   ubicación tiene varios spans, y al menos un líder de span está en otro nodo.
4. La transacción cumple las condiciones de
   [Qué consultas se distribuyen](#which-queries-are-distributed). Las consultas
   que recopilan dependencias de la caché de resultados también se quedan en el
   coordinador.
5. La condición `ON` puede ir a un par, según las reglas anteriores.
6. El filtro de sondeo también puede ir a un par.

Si una condición no se cumple, CamusDB usa el sondeo local. Después de un fallo
remoto durante el join, CamusDB también usa el sondeo local. La salida es la
misma en todos los casos.

Para desactivar los joins por difusión, define `broadcast_join_max_build_rows`
como `0`. El resto de la ejecución distribuida no se ve afectado.

## Míralo en EXPLAIN {#see-it-in-explain}

Con la distribución activada, cada `EXPLAIN` tiene una fila `distribution`.
Muestra si CamusDB dividió el plan en fragmentos, y el motivo cuando no lo hizo.

```camussql
EXPLAIN SELECT * FROM orders WHERE status = 'open';
```

```text
physical  distribution  distributed=yes
physical  gather        gather(spans: 4, remote_leader_fraction: 0.75)
physical  table-scan    table=orders
```

Un plan que se quedó local nombra la condición que no se cumplió.

```text
physical  distribution  distributed=no (placement has a single span)
```

Los motivos corresponden a las condiciones de
[Qué consultas se distribuyen](#which-queries-are-distributed).

- `key-range sharding is off`
- `not a primary-row full scan`
- `standalone node`
- `placement has a single span`
- `transaction folds reads (optimistic read-set needs one session stream)`
- `transaction has uncommitted writes (a peer reads committed rows only)`
- `exclusive predicate locks (DML write path)`

Un join muestra `distributed=no (not eligible)`. Un
[hash join por difusión](#broadcast-hash-joins) se decide en tiempo de
ejecución. Solo `EXPLAIN (ANALYZE)` lo muestra, como `ran=broadcast` en la fila
`hash-join`.

`EXPLAIN (ANALYZE)` agrega una fila `gather-span` para cada span. La fila
muestra la partición y el nodo que produjeron las filas.

```text
analyze  gather-span  partition 1: mode=local, rows_delivered=25000
analyze  gather-span  partition 2: mode=remote, node=10.0.0.2:7070, rows_delivered=31, rows_shipped=31, remote_rows_scanned=24180
analyze  gather-span  partition 3: mode=remote-fallback, node=10.0.0.3:7070, rows_delivered=24903, rows_shipped=12
```

El campo `mode` te indica dónde se ejecutó el scan.

- Un span `local` devuelve cada fila de su scan. Su filtro se aplica por encima
  del gather, en el coordinador.
- Un span `remote` devuelve solo las filas que coinciden. `remote_rows_scanned`
  es el número de filas que leyó el par. La diferencia entre los dos números es
  el tráfico que ahorró el filtro remoto.
- `remote-fallback` significa que el par falló después de enviar `rows_shipped`
  filas, y el coordinador terminó el span.

La columna `actual_rows` de la fila contiene `rows_delivered`, y su columna
`rows_read` contiene `remote_rows_scanned`. Puedes leer los números en estas
columnas y omitir el texto de detalle.

Para el resto del formato de salida, consulta [EXPLAIN](/docs/explain).

## Contadores {#counters}

`SHOW ENGINE STATS` muestra estos contadores con el origen `camusdb`. Cada
contador cubre la vida del proceso. Los contadores solo aparecen mientras la
ejecución distribuida está activada.

```camussql
SHOW ENGINE STATS LIKE 'distributed.%';
```

| Métrica | Significado |
| --- | --- |
| `distributed.fragments_dispatched` | Fragmentos remotos que este nodo inició como coordinador. |
| `distributed.fragment_fallbacks` | Fragmentos remotos que fallaron y que este nodo terminó localmente. |
| `distributed.fragments_served` | Fragmentos que este nodo ejecutó para un par. |
| `distributed.partial_aggregate_gathers` | Agregaciones que se ejecutaron como resultados parciales para cada span, fusionados en el coordinador. |
| `distributed.rows_shipped_in` | Filas que este nodo recibió de sus pares: las filas que coinciden, más los grupos de los agregados parciales. |
| `distributed.rows_shipped_out` | Filas que este nodo envió a sus pares. |

Cada nodo es a la vez coordinador y servidor para sus pares. Recopila los
contadores de todos los nodos y compáralos. Una diferencia grande entre los
fragmentos enviados y los servidos muestra dos patrones: un nodo que sirve a
todos los demás, y fallbacks que ocurren en un par.

Los contadores solo crecen. Para obtener una tasa, ejecuta la sentencia dos
veces y resta los valores. Con la funcionalidad desactivada, las filas no
aparecen. Un resultado vacío significa que la distribución está desactivada.

## Tráfico entre nodos {#the-traffic-between-two-nodes}

Un fragmento viaja por una ruta HTTP interna, `POST /internal/query-fragment`.
El par devuelve en stream las filas que coinciden a medida que pasan su filtro,
en uno de dos formatos.

- NDJSON, un objeto JSON por línea, con los bytes de la fila en base64.
- Frames binarios de fragmentos, con los bytes de la fila tal como están.

El coordinador pide el formato binario cuando lo admite. Un par más antiguo
puede responder con NDJSON, y un coordinador más antiguo no pide frames
binarios. Esto significa que un rolling upgrade es seguro. El formato binario
elimina el overhead de base64 en los scans que devuelven muchas filas.

El secreto del nodo autentica la ruta. Los tokens de los clientes no funcionan
en ella. Con la autenticación activada, define `CAMUSDB_NODE_SECRET` con el
mismo valor en todos los nodos. Consulta
[Autenticación y autorización](/docs/sql-authentication).

La ruta es solo para los nodos. No es una API para clientes, y puede cambiar en
cualquier versión.

## Scans paralelos en un nodo {#parallel-scans-on-one-node}

`max_query_parallelism` es un ajuste aparte. No necesita un clúster ni el
sharding por rangos de claves.

Con un valor mayor que `1`, un scan completo de las filas primarias lee las
filas una vez, y las decodifica en bloques de tamaño fijo en el pool de threads.
El consumidor toma los bloques en el orden en que se despacharon.

```camussql
SET CLUSTER SETTING max_query_parallelism = 4;
```

El orden de las filas es el mismo que en un scan secuencial, para todas las
formas de plan. El filtro y los registros se quedan en un solo thread
consumidor.

El ajuste aumenta el throughput de decodificación en filas anchas. Usa un buffer
acotado por worker, y más lecturas concurrentes del almacenamiento. El valor por
defecto, `1`, usa el scan secuencial.

## Límites {#limits}

- Los fragmentos necesitan un scan completo de las filas primarias.
- Las escrituras no se dividen en fragmentos. `UPDATE` y `DELETE` leen con locks
  de predicado exclusivos, y estas lecturas se quedan en el coordinador.
- Las consultas que pueden usar la caché de resultados se quedan en el nodo
  local.
- `EXPLAIN (ANALYZE)` desactiva la agregación parcial. El plan que muestra es el
  plan que midió.
- Los planes distribuidos dependen de la ubicación actual, y no usan la caché de
  planes.

## Páginas relacionadas {#related-pages}

- [Modo clúster](/docs/cluster), para saber cómo se encuentran los nodos.
- [Planificación de consultas](/docs/query-planning), para la selección de
  planes en general.
- [EXPLAIN](/docs/explain), para leer un plan.
- [Estadísticas del motor](/docs/engine-stats), para las demás métricas.
- [Configuración](/docs/configuration), para todos los ajustes de esta página.
