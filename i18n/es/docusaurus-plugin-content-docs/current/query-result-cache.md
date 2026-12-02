---
sidebar_position: 3.15
translation_source: 95703eee47a171201bfa68b9c580b7b93d20c93e
---

# Caché de resultados de consultas

La caché de resultados de consultas guarda en memoria el resultado de un
`SELECT`. Cuando la misma consulta se ejecuta otra vez con los mismos valores,
CamusDB devuelve el resultado guardado. No vuelve a ejecutar la consulta ni a
leer el almacenamiento.

## Cuándo usar la caché {#when-to-use-the-cache}

Muchas aplicaciones repiten la misma lectura, como un leaderboard o un panel de
un dashboard que se actualiza a intervalos cortos. Los datos detrás de estas
lecturas cambian con mucha menos frecuencia de la que los clientes los leen,
pero cada lectura cuesta una ejecución completa de la consulta.

La caché elimina ese costo repetido. Un hit devuelve el resultado desde memoria,
y tiene tres beneficios.

- Menor latencia para la consulta en caché.
- Menos carga sobre el almacenamiento y sobre los
  [líderes](/docs/concepts#leader) de las particiones (los nodos que sirven cada
  parte de los datos). Esto deja más capacidad para las escrituras y otras
  consultas.
- No hay un servicio de caché aparte que operar, ni código de invalidación en la
  aplicación. Una escritura en el mismo nodo elimina automáticamente las
  entradas afectadas.

La caché no es una buena opción en tres casos.

- Los valores de la consulta son diferentes en casi cada solicitud, y rara vez
  se pide dos veces el mismo resultado.
- Los datos cambian con casi cada solicitud, y cada entrada se elimina antes de
  que una segunda lectura pueda usarla.
- Una lectura debe ver de inmediato una escritura de otro nodo. La caché de un
  nodo no ve una escritura en otro nodo hasta que la entrada expira. El modo
  `strict` elimina ese retraso, con un costo en cada hit. Consulta
  [Modo estricto](#strict-mode).

## Cómo funciona la caché {#how-the-cache-works}

La caché de resultados guarda resultados completos de `SELECT` en memoria, en
cada nodo. Una consulta activa la caché con un hint, como en
`SELECT * FROM orders {cache=recent_orders}`. Después, CamusDB puede servir
desde memoria una consulta idéntica posterior, y no lee el almacenamiento. Esa
consulta debe ser la misma consulta, con los mismos valores vinculados y el
mismo esquema.

Una escritura que hizo commit en el mismo nodo desaloja las entradas que
dependen de ella antes de que una búsqueda posterior pueda ver la escritura. Por
lo tanto, un lector en el mismo nodo no ve datos desactualizados.

La caché no ve de inmediato una escritura en otro nodo. Un TTL para cada entrada
limita esa desactualización, y el modo `strict` opcional la elimina en cada hit.

La caché está activada por defecto, y solo se aplica a las consultas con un
hint. Es seguro dejarla activada. Define `query_result_cache_enabled: false`
para desactivarla.

Esta página cubre lo que necesitas para usar y ajustar la caché. Para los
mecanismos, consulta
[Funcionamiento interno de la caché de resultados de consultas](/docs/query-result-cache-internals).

## Claves e invalidación de las entradas {#how-entries-are-keyed-and-invalidated}

El resto de esta página usa cuatro ideas.

- **Cada consulta nombra una familia.** Un `SELECT` activa la caché con un hint
  `{cache=name}`, y `name` es la familia. La clave de la entrada tiene más
  partes, como la forma de la consulta y los valores vinculados. Dos consultas
  comparten una entrada si todas las partes coinciden. Consulta
  [Vocabulario](#vocabulary).
- **La caché está en memoria, en cada nodo.** Es una caché L1, una caché de
  primer nivel en el proceso del servidor, y cada proceso tiene una. CamusDB no
  la comparte en un clúster ni la replica, y está vacía después de un reinicio.
  Un hit en el nodo A no te dice nada sobre el nodo B.
- **Las lecturas registran dependencias, y las escrituras las invalidan.**
  Mientras se ejecuta una consulta en caché, CamusDB registra los
  [espacios de claves](/docs/concepts#key-space) (las claves que comparten un
  prefijo, como las filas de una tabla) en los que la consulta hizo un scan, y
  las filas que leyó. Cuando una transacción hace commit en este nodo, CamusDB
  compara sus claves modificadas con esas dependencias, y elimina cada entrada
  que se superpone.
- **Las escrituras en el mismo nodo son exactas. Para las escrituras en otros
  nodos, el límite es el TTL o el modo estricto.** Después de que una escritura
  hace commit en este nodo, CamusDB no puede servir una entrada desactualizada
  para el espacio de claves de la escritura, aunque una consulta se estuviera
  ejecutando al mismo tiempo. La caché de este nodo no ve una escritura en otro
  nodo hasta que expira el TTL de la entrada. Una entrada `strict` es la
  excepción: CamusDB primero valida cada hit contra el almacenamiento en vivo.
  Consulta [Modo estricto](#strict-mode).

### Vocabulario {#vocabulary}

Un **nombre de familia** es el `name` de `{cache=name}`. Agrupa un conjunto de
entradas con parámetros diferentes, y `EVICT CACHE 'name'` se aplica a una
familia. CamusDB convierte el nombre a minúsculas, y los nombres de familia no
distinguen entre mayúsculas y minúsculas.

Una **huella del resultado** (*result fingerprint*) es la clave de una entrada.
Es un hash de 128 bits sobre el ID de la base de datos, el nombre de la familia,
la forma de la consulta, los valores vinculados con su tipo, las versiones del
esquema y las opciones de la caché. Dos consultas con significados diferentes no
comparten una huella. Cada valor incluye su tipo, y el entero `1` y la cadena
`'1'` no comparten una entrada. Consulta
[La huella](/docs/query-result-cache-internals#the-fingerprint).

El **conjunto de dependencias** es aquello de lo que depende una entrada. Tiene
tres tipos de dependencia.

- Una **dependencia de rango** es un bucket del espacio de claves en el que la
  consulta hizo un scan: el bucket de las filas de una tabla, o el bucket de un
  índice. Detecta las filas insertadas.
- Una **dependencia puntual** es la clave completa de una fila que leyó la
  consulta. Detecta las actualizaciones y las eliminaciones de la fila.
- Una **dependencia de esquema** es el `tableId` y el `schemaVersion` que usaron
  el plan y el decodificador de filas.

Un **bucket del espacio de claves** es la unidad de invalidación: las filas de
una tabla, o un índice. CamusDB asigna cada clave modificada a su bucket para
encontrar las entradas afectadas.

## Usa la caché {#use-the-cache}

### El hint de caché {#the-cache-hint}

Pon `{cache=name}` justo después de una referencia a una tabla, después de su
alias opcional.

```camussql
SELECT id, total FROM orders {cache=recent_orders} WHERE status = 1 ORDER BY total DESC LIMIT 20;
```

Pon las opciones dentro de las llaves, separadas por comas, en cualquier orden.

```camussql
SELECT * FROM orders {cache=hot_orders, ttl=30s};        -- TTL de esta entrada
SELECT * FROM orders {cache=hot_orders, strict};         -- valida cada hit contra el almacenamiento en vivo
SELECT * FROM orders {cache=hot_orders, ttl=5m, strict};
```

`ttl=<n>[unit]` define el TTL de esta entrada. La unidad puede ser `ms`, `s`,
`m` o `h`. Un número sin unidad significa milisegundos. El valor debe ser un
entero positivo dentro del rango de un `int`. `ttl=0`, un desbordamiento, una
unidad desconocida, un valor que no es un entero y una opción desconocida
devuelven `CADB0400`.

`strict` valida la entrada contra el almacenamiento en vivo en cada hit. Úsalo
cuando un lector no debe ver datos desactualizados de otro nodo. Consulta
[Modo estricto](#strict-mode).

El hint guarda en caché el resultado completo del `SELECT`, en cualquier lugar
de la sentencia donde aparezca. Una sentencia puede tener un hint. Un segundo
hint es un error de sintaxis (`CADB0406`).

`@{cache=name}` es otra forma del hint, y acepta las mismas opciones. Coincide
con la sintaxis de los hints de índice, como en `@{FORCE_INDEX=idx}`.

### Desaloja entradas manualmente {#evict-entries-manually}

```camussql
EVICT CACHE 'recent_orders';   -- elimina todas las entradas de esa familia en la base de datos actual
EVICT CACHE ALL;               -- elimina todas las entradas de la caché de resultados de la base de datos actual
```

Las dos sentencias se aplican solo a la base de datos actual. `EVICT CACHE ALL`
no cambia las entradas de otras bases de datos. El nombre de la familia es una
cadena entre comillas, y no distingue entre mayúsculas y minúsculas.

`EVICT` es una palabra reservada. `CACHE` y `ALL` no lo son, y las tablas o
columnas llamadas `cache` o `all` funcionan como antes.

### Qué consultas pueden usar la caché {#what-is-eligible-for-the-cache}

Una consulta usa la caché solo si cumple seis condiciones.

- Tiene un hint `{cache=…}`.
- Es una lectura en autocommit. El cliente no envía un ID de transacción con
  ella. Un `BEGIN … READ ONLY` explícito tiene un snapshot fijo, y siempre lee
  el almacenamiento en vivo.
- No es un `SELECT ... FOR UPDATE`. Las filas en caché no pueden tomar locks de
  fila.
- Lee una sola tabla. Un join o una vista omiten la caché, y también una
  operación de conjuntos, como `UNION`.
- No usa una función volátil, como una función de reloj o una función
  aleatoria.
- La caché está activada.

Las demás consultas leen el almacenamiento en vivo. Un hint en un join, o un
hint que solo está en una subconsulta del `WHERE`, no se usa. La respuesta
muestra el estado `bypass` con el motivo, como `join` o `inner-hint`.

### Lee el estado de la caché {#read-the-cache-status}

Cada respuesta a una consulta con un hint tiene metadatos de la caché.

| Campo | Significado |
|-------|---------|
| `cacheStatus` | Uno de los valores de estado que se describen más abajo. |
| `cacheBypassReason` | El motivo de un `bypass` o de una publicación fallida (consulta más abajo). En los demás casos, es nulo. |
| `cacheName` | El nombre de la familia. Aparece cuando la consulta tenía un hint. |
| `cachedAtHlc` | El timestamp [HLC](/docs/concepts#hlc) (el valor del reloj de todo el clúster) en el que CamusDB calculó la entrada. Solo aparece en los hits. |
| `ageMs` | La edad aproximada de la entrada, en milisegundos. Solo aparece en los hits. |

Una respuesta a una consulta que no tiene un hint no tiene estos campos. Esto
significa que los clientes existentes no se ven afectados.

gRPC devuelve los mismos cinco valores en un mensaje `CacheMetadata` final,
después de la última fila de un stream de `ExecuteQuery`, y en el mensaje
`QueryComplete` de una consulta en un `BatchExecute`. Si falta el mensaje, la
sentencia no tenía un hint. Sobre REST, si falta `cacheStatus`, significa lo
mismo.

Los valores de estado tienen estos significados.

- `hit`: CamusDB devolvió las filas guardadas.
- `miss`: CamusDB ejecutó la consulta y guardó una entrada nueva.
- `bypass`: CamusDB ejecutó la consulta y no guardó una entrada. La consulta no
  cumplía las condiciones, o había una escritura en curso.
- `evicted-before-publish`: CamusDB ejecutó la consulta y devolvió filas
  correctas, pero no pudo guardar la entrada nueva.
- `stale-revalidated`: CamusDB encontró una entrada estricta, comprobó que
  estaba desactualizada y volvió a ejecutar la consulta.

El motivo de `bypass` indica por qué no se usó la caché.

| Motivo | Significado |
| --- | --- |
| `in-flight-write` | Una escritura en el espacio de claves del scan estaba haciendo commit. |
| `cache-disabled` | La caché está desactivada, y la consulta cumplía las demás condiciones. |
| `oversized-result` | El resultado superó el límite de filas o de bytes de una entrada, o la caché está llena. |
| `dependency-limit` | La consulta tenía demasiadas dependencias para registrarlas, o una entrada estricta perdió algunas de sus dependencias de fila por el límite. |
| `join` | La consulta hace un join de tablas. |
| `derived-source` | La consulta lee a través de una vista. |
| `inner-hint` | El hint está en una subconsulta del `WHERE`, y el `SELECT` externo no tiene uno. |
| `in-transaction` | La consulta está en una transacción explícita o en una transacción de escritura. |
| `non-deterministic` | La consulta tiene una función volátil. |

## Reglas de corrección {#how-the-cache-stays-correct}

Estas reglas describen lo que puedes observar. La
[página de funcionamiento interno](/docs/query-result-cache-internals) explica
cada mecanismo.

- Una escritura que hizo commit en este nodo desaloja cada entrada que depende
  de las filas o de los espacios de claves que cambió, antes de que la escritura
  sea visible. Una transacción que hace rollback no desaloja ninguna entrada.
  Una sentencia DDL desaloja cada entrada que depende de la tabla que cambió, y
  una nueva versión del esquema también cambia la huella.
- Una consulta que empieza mientras una escritura en la misma tabla está
  haciendo commit se ejecuta y no guarda una entrada. Su estado es `bypass` con
  el motivo `in-flight-write`.
- Cuando una escritura en la misma tabla hace commit mientras se ejecuta una
  consulta, CamusDB devuelve las filas en vivo y no las guarda. El estado es
  `evicted-before-publish` con el motivo `in-flight-write`.
- Los misses concurrentes con la misma huella comparten una ejecución. Las demás
  consultas esperan hasta `query_result_cache_singleflight_wait_ms`, y después
  buscan ellas mismas en la caché. Una consulta en espera no recibe filas que
  omitieron sus comprobaciones.
- Una consulta cancelada o fallida no guarda un resultado parcial.
- Cuando un resultado supera un límite de la caché, como el límite de filas,
  CamusDB devuelve las filas en vivo y no guarda una entrada. El estado es
  `evicted-before-publish` con el motivo `oversized-result` o
  `dependency-limit`.

### Modo estricto {#strict-mode}

Una entrada que no es estricta puede quedar atrasada respecto a una escritura en
otro nodo hasta que expira su TTL. Una entrada `strict` elimina ese retraso. En
cada hit, antes de devolver las filas, CamusDB comprueba contra el
almacenamiento en vivo las versiones del esquema, cada fila que leyó la consulta
y cada bucket del scan. Cualquier cambio en esas filas hace que la entrada esté
desactualizada, también una inserción o una eliminación. Entonces CamusDB
desaloja la entrada y ejecuta la consulta. El estado es `stale-revalidated`.

El modo estricto tiene tres límites.

- **Necesita un timestamp de snapshot.** Solo dos tipos de lectura lo tienen:
  una lectura `AS OF SYSTEM TIME`, y una lectura en autocommit con el
  aislamiento Serializable por defecto cuando el
  [sharding por rangos de claves](/docs/key-range-sharding) está desactivado.
  Para las demás lecturas, un hint `strict` devuelve filas en vivo y no guarda
  una entrada.
- **Necesita todas las dependencias de fila.** CamusDB no guarda una entrada
  estricta cuyas dependencias de fila superaron
  `query_result_cache_max_point_deps`. Si faltan filas, la entrada no podría
  detectar una eliminación.
- **Puede ser costoso.** Una validación puede costar tanto como un scan de
  rango. Si tuviera que leer más de
  `query_result_cache_strict_validation_max_keys` claves, CamusDB trata la
  entrada como desactualizada y ejecuta la consulta.

## Configuración {#configuration}

Define estas claves en `config.yml`. Un cambio en `query_result_cache_enabled`
necesita un reinicio. Puedes cambiar las demás claves en un nodo en ejecución
con [`SET CLUSTER SETTING`](/docs/runtime-cluster-settings). Un valor más bajo
de `query_result_cache_max_entries` o de `query_result_cache_max_bytes`
desaloja entradas de inmediato. Un nuevo valor de
`query_result_cache_default_ttl_ms` se aplica a las entradas nuevas, y las
entradas existentes conservan su expiración.

| Clave | Valor por defecto | Significado |
|-----|---------|---------|
| `query_result_cache_enabled` | `true` | El interruptor principal. Cuando está desactivado, un hint da `bypass` con el motivo `cache-disabled`, y CamusDB no hace ningún trabajo de caché. Desactívalo para eliminar la memoria de la caché y el pequeño trabajo de registro en cada escritura, si no usas `{cache=…}`. |
| `query_result_cache_default_ttl_ms` | `5000` | El TTL de una entrada cuyo hint no define `ttl`. |
| `query_result_cache_max_entries` | `1024` | El número máximo de entradas. Por encima de ese número, CamusDB desaloja la entrada usada menos recientemente. |
| `query_result_cache_max_bytes` | `67108864` | El presupuesto de bytes para todas las entradas (64 MiB). |
| `query_result_cache_max_entry_bytes` | `1048576` | El límite de bytes de una entrada (1 MiB). CamusDB no guarda un resultado más grande. |
| `query_result_cache_max_entry_rows` | `10000` | El límite de filas de una entrada. CamusDB no guarda un resultado más grande. |
| `query_result_cache_max_deps` | `4096` | El límite del total de dependencias de una entrada. Por encima de él, CamusDB no publica la entrada. |
| `query_result_cache_max_point_deps` | `2048` | El límite de dependencias puntuales de una entrada. Por encima de él, se descartan las dependencias puntuales adicionales. Una entrada estricta no se publica. |
| `query_result_cache_max_ranges` | `256` | El límite de dependencias de rango de una entrada. |
| `query_result_cache_singleflight_wait_ms` | `250` | Cuánto tiempo espera un miss concurrente con la misma huella a la primera consulta antes de ejecutar la consulta por sí mismo. Consulta [Reglas de corrección](#how-the-cache-stays-correct). |
| `query_result_cache_strict_validation_max_keys` | `10000` | El número máximo de claves que lee la validación estricta. Por encima de él, la entrada se trata como desactualizada. |
| `query_result_cache_sweep_interval_ms` | `10000` | El intervalo del barrido de TTL en segundo plano. |

Cuando se llega a un límite, la consulta devuelve filas en vivo correctas. La
caché no guarda la entrada, o desaloja otra entrada para hacer espacio. No
guarda una entrada incompleta o demasiado grande.

Agrega un hint `{cache=…}` a las consultas que se ejecutan con frecuencia, que
se repiten con los mismos parámetros y que leen datos que cambian con mucha
menos frecuencia de la que los clientes los leen.

En un clúster, cada nodo tiene una caché separada. Con las entradas por defecto,
un lector en un nodo puede quedar atrasado respecto a una escritura en otro
nodo, y el TTL limita ese retraso. Baja `query_result_cache_default_ttl_ms` para
reducir el retraso, o usa `{cache=…, strict}` en las consultas que no deben
tener retraso. Esa opción cuesta un scan de validación por cada hit.

Define `query_result_cache_max_bytes` y `query_result_cache_max_entries` según
el conjunto de trabajo que quieres tener en memoria. CamusDB no guarda en caché
un resultado demasiado grande.

## Límites {#limits}

- La caché es local de cada nodo. No se comparte entre nodos, las escrituras en
  otros nodos no la invalidan de inmediato, y no se conserva después de un
  reinicio. El TTL o el modo estricto limitan la desactualización entre nodos.
- La caché cubre solo las lecturas de una tabla. Los joins y las vistas la
  omiten.
- La caché cubre solo las lecturas en autocommit. Las transacciones explícitas,
  incluidas las transacciones `READ ONLY`, leen el almacenamiento en vivo.
- La clave de una entrada depende de los valores de la consulta. Una consulta
  con una función volátil omite la caché con el motivo `non-deterministic`.
- Las escrituras no leen la caché. `UPDATE ... WHERE` y `DELETE ... WHERE` leen
  el almacenamiento en vivo.
