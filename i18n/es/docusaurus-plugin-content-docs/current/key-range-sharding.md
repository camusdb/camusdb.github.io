---
sidebar_position: 8.35
description: "Reparte una tabla grande o muy usada de CamusDB entre varias particiones de un clúster con sharding por rangos de claves, para que un solo líder de partición no coordine todas las escrituras."
translation_source: 36f7ce70fab05d2754a73bcb2e8c4c75413a33a8
---

# Sharding por rangos de claves

El sharding por rangos de claves reparte una tabla grande o muy usada entre
varias [particiones](/docs/concepts#partition) de un [clúster](/docs/cluster).
Por defecto, cada tabla está en una partición. Esto significa que un solo
[líder](/docs/concepts#leader) de partición coordina todas las escrituras a esa
tabla.

## Reparte una tabla entre particiones {#spread-one-table-across-partitions}

Por defecto, CamusDB ubica los [espacios de claves](/docs/concepts#key-space)
de las tablas y los índices por hash. Un espacio de claves es el conjunto de
claves de almacenamiento que guardan las filas de una tabla, o las entradas de
un índice. Con el
[enrutamiento por hash](/docs/concepts#hash-and-key-range-routing), las filas de
una tabla, y cada uno de sus índices secundarios, corresponden a una partición.
Distintas tablas pueden estar en distintas particiones, pero una tabla no puede
repartirse entre ellas.

El enrutamiento por hash es simple, y es adecuado para la mayoría de las tablas.
Sin embargo, tiene límites para una tabla muy grande o muy usada.

- Todas las escrituras a la tabla pasan por el mismo líder de partición. Cuando
  ese líder está saturado, tener más nodos en el clúster no ayuda a esa tabla.
- Todas las filas de la tabla están en una partición. Un scan grande lee todos
  sus datos de esa partición.

El sharding por rangos de claves ubica los espacios de claves por orden de
clave. Un espacio de claves empieza como un
[rango](/docs/concepts#ranges-and-spans), una porción contigua de claves.
Después, un rango puede dividirse en rangos hijos en distintas particiones, y
distintos líderes coordinan las escrituras a cada rango. CamusDB puede dividir
un rango automáticamente cuando crece demasiado o recibe demasiada carga.
Consulta [Divisiones automáticas](#automatic-splits).

```mermaid
flowchart TB
    subgraph HR["Enrutamiento por hash"]
        direction LR
        HT[Espacio de claves de la tabla] --> HP[Partición 1]
    end
    HR ~~~ KR
    subgraph KR["Enrutamiento por rangos de claves"]
        direction LR
        KT[Espacio de claves de la tabla] -->|división| R1[Rango hijo 1]
        KT -->|división| R2[Rango hijo 2]
        R1 --> P1["Partición 1<br/>líder A"]
        R2 --> P2["Partición 2<br/>líder B"]
    end
```

El enrutamiento por rangos de claves ayuda cuando una partición limita la
capacidad de una tabla.

- Una tabla o un índice recibe más escrituras de las que puede coordinar un
  líder de partición.
- Una tabla es demasiado grande para una partición.
- Un scan sobre una tabla grande debe ejecutarse en varios nodos. Úsalo con las
  [consultas distribuidas](/docs/distributed-queries).

No lo necesitas para un nodo standalone ni para un conjunto de datos pequeño.
Tampoco lo necesitas para un workload que reparte sus escrituras entre muchas
tablas. Una consulta devuelve las mismas filas en los dos modos de enrutamiento.
La ubicación, la concurrencia y el costo de red son distintos. Antes de diseñar
las claves de una tabla enrutada por rangos de claves, lee
[Buenas prácticas](/docs/best-practices).

## Actívalo {#turn-it-on}

Define `key_range_sharding` en `config.yml` antes de iniciar el clúster.

```yaml
key_range_sharding: true
initial_partitions: 4
```

La variable de entorno `CAMUS_KEY_RANGE_SHARDING` (`1`, `true`, `0` o `false`)
tiene prioridad sobre el valor del YAML.

### El modo se fija al crear el clúster {#the-mode-is-fixed-when-the-cluster-is-created}

Un clúster registra su modo de enrutamiento cuando se inicia por primera vez.

- Si `key_range_sharding` no está definido, el nodo usa el modo registrado.
  `SHOW VARIABLES` muestra el valor con el origen `cluster`.
- Si el valor configurado coincide con el modo registrado, el nodo se inicia
  normalmente.
- Si el valor configurado es distinto, el nodo no se inicia. Escribe
  `Startup failed` en el log, y termina con el código 1.

Un reinicio no puede mover los datos existentes entre la ubicación por hash y la
ubicación por rangos de claves. Para cambiar el modo, crea un clúster nuevo, y
[haz un dump de los datos y reimpórtalos](/docs/logical-dump-and-reimport).

Un clúster que se creó antes de que CamusDB registrara el modo lo obtiene del
mapa de rangos del primer nodo actualizado. Inicia primero un nodo existente.
Así, el mapa de rangos está disponible antes de que se una un nodo nuevo con un
directorio de datos vacío.

## Comparación entre el enrutamiento por hash y por rangos de claves {#hash-routing-compared-with-key-range-routing}

| Área | Enrutamiento por hash | Enrutamiento por rangos de claves |
| --- | --- | --- |
| Filas de la tabla | Una partición | Uno o más rangos. El primer rango está en la partición que da el enrutamiento por hash. |
| Índices secundarios | La partición de las filas de la tabla | Rangos separados para cada índice |
| Locks de los scans serializables de lectura y escritura | Cubren el espacio de claves completo | Cubren solo los rangos que lee el scan |
| Scans | Responde una partición | Responden todos los rangos que lee el scan, y los resultados se fusionan en orden de clave |
| División | No aplica | Los rangos pueden dividirse por tamaño o por carga |

Un scan es ordenado y completo. Una consulta devuelve las mismas filas si un
espacio de claves tiene un rango o muchos. Solo las transacciones serializables
de lectura y escritura toman locks de rango en sus scans. Los scans de Read
Committed y las sentencias `SELECT` en autocommit no los toman. En los dos modos
de enrutamiento, una lectura en autocommit usa un solo snapshot.

El primer rango de una tabla usa la partición que el enrutamiento por hash le da
a la tabla. Los demás espacios de claves de la tabla, como un índice nuevo, se
ubican en la misma partición hasta una división. Ten en cuenta que dos tablas
pueden caer por hash en la misma partición, y otra partición puede quedar vacía.

El balanceador de líderes mueve líderes. No mueve rangos. Solo una división o un
movimiento de rango cambia la partición de un rango.

## Número de particiones {#partition-count}

Un nodo standalone, o un clúster con una partición, puede usar el enrutamiento
por rangos de claves. Sin embargo, no puede distribuir el trabajo. Para que las
divisiones de rango muevan trabajo a otras particiones, define
`initial_partitions: 2` o más.

## Índices elegibles {#eligible-indexes}

Todos los tipos de columna que se pueden indexar, incluido `STRING`, tienen una
codificación de claves que conserva el orden. Cuando el sharding por rangos de
claves está activado, todos los índices secundarios se enrutan por rangos de
claves.

Un índice se enruta por hash solo si una de sus columnas clave no se puede
resolver en el esquema. Una tabla puede tener espacios de claves enrutados por
rangos y espacios de claves enrutados por hash.

Para ver el modo de enrutamiento de una tabla o de un índice, usa
[`SHOW RANGES`](/docs/show-ranges).

## Divisiones automáticas {#automatic-splits}

La división automática está desactivada hasta que defines un umbral.
`key_range_sharding: true` no activa una política de rebalanceo.

El umbral por cantidad divide un rango según su tamaño.

```yaml
kahuna:
  range_split_threshold: 1000
  range_split_min_range_size: 10
```

`range_split_threshold` debe ser `0` o al menos el doble de
`range_split_min_range_size`. `0` desactiva la rama por cantidad.

El umbral por carga divide los rangos de las particiones con mucha carga.

```yaml
kahuna:
  range_split_load_threshold: 500
  range_split_load_min_queue_depth: 8
  range_split_load_min_commit_wait_ms: 0
  range_split_load_window_ms: 15000
  range_split_load_poll_interval_ms: 5000
  range_split_load_imbalance_max: 0.8
  range_split_settle_window_ms: 10000
  range_split_indivisible_cooldown_ms: 300000
  range_move_settle_timeout_ms: 10000
  range_merge_min_size: 10
  enable_load_reports: true
```

Las divisiones por carga necesitan varias particiones y una fuente de reportes
de carga.

- `key_range_sharding: true`.
- Dos o más particiones iniciales.
- Modo clúster. Un nodo standalone no tiene otro nodo al que mover la carga.
- Una fuente de reportes de carga. Por ejemplo, el balanceador de líderes o
  `enable_load_reports`.

El balanceador de líderes también saca del nodo caliente al líder del rango hijo.
Para usarlo, define `enable_leader_balancer: true`.

`range_move_settle_timeout_ms` es lo que le cuesta al workload un intento de
división o de merge. Mientras CamusDB espera a que se drene el rango que se
mueve, las escrituras a ese rango devuelven un error reintentable. Con `0`,
CamusDB no espera. Con escrituras continuas, esto suele hacer que fallen todos
los intentos. El servidor limita el valor máximo.

:::caution CamusDB 0.16.3
CamusDB 0.16.3 puede perder escrituras ya confirmadas al cliente cuando un rango
se mueve con carga de escritura. Usa CamusDB 0.16.4 o posterior antes de dividir
rangos mientras hay escrituras.
:::

## Divide un rango manualmente {#split-a-range-manually}

Para dividir un rango en un momento controlado, por ejemplo en una prueba de
recuperación, usa `POST /v1/cluster/split-range`. Para el crecimiento y la
carga, deberías usar las divisiones automáticas.

```bash
curl -X POST http://localhost:5095/v1/cluster/split-range \
  -H 'Content-Type: application/json' \
  -d '{"database":"shop","table":"orders","maxKeys":1000000}'
```

El nodo hace un scan del espacio de claves, y elige una clave mediana que
todavía no sea el inicio de un rango. No puedes dar la clave de división. El
orden de los IDs de fila guardados no sigue los valores de las columnas de tu
aplicación.

- Para dividir las filas, omite `index`.
- Para dividir un índice, define `index` con su nombre. `primary` y
  `<table>_pkey` nombran el índice primario.

`maxKeys` es `1000000` por defecto, y debe ser `2` o más. Si el espacio de
claves tiene más claves, la división se rechaza. El nodo no hace una división a
partir de un scan parcial.

Con la autenticación activada, quien llama debe ser superusuario. Con la
autenticación desactivada, el endpoint solo acepta solicitudes desde loopback.

| Estado HTTP | Significado |
| --- | --- |
| 200 | La división se completó. |
| 400 | La entrada no es válida, por ejemplo `maxKeys` menor que 2. |
| 409 | La división se rechazó. `status` y `reason` dan la causa. |

Por ejemplo, `NoRange` significa que el espacio de claves está enrutado por
hash, o que su mapa de rangos no está disponible. La división también se puede
rechazar cuando el backend no puede dividir el rango o ubicar el hijo.

| Campo de la respuesta | Significado |
| --- | --- |
| `success` | Si la división se completó. |
| `status` | El nombre del resultado, como `Succeeded`, `NotLeader` o `NoRange`. |
| `reason` | La causa de un rechazo. |
| `keySpace` | El espacio de claves que se seleccionó. |
| `splitKey` | El nuevo límite, como una clave opaca. |
| `keysSeen` | El número de claves que el nodo leyó en el scan. |
| `descriptorsBefore` | El número de rangos antes del intento. |
| `newPartitionId` | La partición del nuevo rango hijo. |
| `leaderHint` | El líder, cuando el nodo que recibió la solicitud no puede hacer la división. |
| `determinate` | `false` cuando el mapa de rangos todavía puede cambiar después de la respuesta. |

Antes de hacer el scan para buscar una clave de división, el nodo comprueba si
es el líder de la partición dueña del mapa de rangos. Con `NotLeader`, reintenta
en el nodo que indica `leaderHint`, si hay un hint disponible.

`MedianScanFailed` significa que el scan para buscar una clave de división no
pudo terminar. El nodo no intentó la división, y puedes reintentar la solicitud.

Si `determinate` es `false`, la división puede aplicarse más tarde. Antes de
reintentar, ejecuta `SHOW RANGES` otra vez y compara el número de rangos con
`descriptorsBefore`.

## Lectura de la actividad de las divisiones {#reading-split-activity}

`SHOW ENGINE STATS` muestra los contadores de las divisiones de rango de cada
espacio de claves.

| Contador | Significado |
| --- | --- |
| `kahuna.range.splits` | Divisiones automáticas que hicieron commit. Una división manual no se cuenta. |
| `kahuna.range.split.indivisible_refusals` | Una sola clave caliente tenía la carga, y una división no podía ayudar. |
| `kahuna.range.split.no_relief_skips` | No había un par disponible para el rango hijo. |
| `kahuna.range.split.settle_skips` | Un rango hijo nuevo está en su ventana de asentamiento. |
| `kahuna.range.merge.warm_skips` | Un candidato a merge tiene demasiada carga. |

`SHOW RANGES` muestra los rangos actuales. `SHOW ENGINE STATS` muestra lo que
intentó el divisor.

## Escrituras concurrentes {#concurrent-writes}

Una escritura que está en curso mientras se mueve un límite de rango recibe un
error reintentable.

- `CADB0504` significa que el enrutamiento cambió, o que el rango se puso en
  pausa, antes de que se aplicara la escritura.
- `CADB0502` significa que la transacción entró en conflicto con un lock. Esto
  incluye el lock exclusivo de un movimiento de rango. Una transacción cuyo
  propio lock se movió a otra partición también lo recibe en `COMMIT`, con el
  motivo `LostLock`.

Las sentencias en autocommit se reintentan un número limitado de veces. Una
transacción explícita con más de una sentencia debe empezar otra vez desde
`BEGIN`. Para más información, consulta
[Reintentos y conflictos](/docs/serializable-retries).

## Fragmentos de consulta remotos {#remote-query-fragments}

Con las [consultas distribuidas](/docs/distributed-queries) activadas, un scan
sobre rangos que lideran otros nodos se ejecuta como fragmentos remotos en esos
nodos. Para el transporte, su autenticación y sus formatos de transmisión,
consulta
[El tráfico entre dos nodos](/docs/distributed-queries#the-traffic-between-two-nodes).

## Páginas relacionadas {#related}

- [SHOW RANGES](/docs/show-ranges)
- [Consultas distribuidas](/docs/distributed-queries)
- [Reintentos y conflictos](/docs/serializable-retries)
- [Configuración](/docs/configuration)
