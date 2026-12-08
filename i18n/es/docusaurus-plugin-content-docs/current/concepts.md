---
description: Los términos de bases de datos distribuidas que usa la documentación de CamusDB, en lenguaje sencillo, con lo que cada uno significa para tu aplicación.
translation_source: c8de49947ef2723fa6aef5aae42bdc0b90600e41
---

# Conceptos clave

Esta página define los términos de bases de datos distribuidas que usan esta
documentación, los mensajes de error y [`SHOW RANGES`](/docs/show-ranges).
Estos términos te ayudan a predecir qué pasa cuando falla un nodo, por qué un
commit tarda lo que tarda y cuándo tu aplicación debe reintentar.

## Cómo guarda los datos un clúster de tres nodos {#how-a-three-node-cluster-stores-data}

Un clúster de tres nodos con los ajustes por defecto se ve así:

```mermaid
flowchart TB
    subgraph N1["Nodo 1"]
        direction TB
        A1["P1 líder"]:::leader
        A2["P2 follower"]
        A3["P3 follower"]
    end
    subgraph N2["Nodo 2"]
        direction TB
        B1["P1 follower"]
        B2["P2 líder"]:::leader
        B3["P3 follower"]
    end
    subgraph N3["Nodo 3"]
        direction TB
        C1["P1 follower"]
        C2["P2 follower"]
        C3["P3 líder"]:::leader
    end
    D["Tus tablas e índices"] -->|"divididos en las particiones P1, P2, P3"| N1
    D --> N2
    D --> N3
    classDef leader stroke-width:3px
```

CamusDB divide los datos en tres particiones. Cada nodo tiene una copia de cada
partición. Esto significa que cada partición tiene tres réplicas. Cada partición
elige un líder, que ordena sus escrituras. Dos particiones pueden elegir el
mismo nodo como líder. El diagrama solo muestra las particiones de datos.

## Clúster y replicación {#cluster-and-replication}

### Nodo y clúster {#node-and-cluster}

Un nodo es un proceso de CamusDB con un directorio de datos. Un clúster es un
grupo de nodos, configurados como pares, que actúan como una sola base de datos.
Puedes enviar SQL a cualquier nodo de un clúster.

Por defecto, CamusDB arranca en modo standalone: un nodo, una partición de datos
y ningún par. El SQL y las garantías transaccionales son las mismas en los dos
modos. Para más información, consulta [Modo clúster](/docs/cluster).

### Partición {#partition}

Una partición es una parte de los datos almacenados con su propio log replicado
y su propio líder. Es la unidad de replicación.

No declaras una partición, como harías con una partición de tabla de
PostgreSQL. CamusDB ubica cada tabla en una partición por ti. El ajuste
`initial_partitions` define el número de particiones de datos: 3 por defecto en
modo clúster, y 1 en modo standalone. También hay una partición interna del
sistema para los metadatos del clúster. La columna `partition_id` de
[`SHOW RANGES`](/docs/show-ranges) muestra qué partición sirve una tabla o un
índice.

### Réplica y factor de replicación {#replica-and-replication-factor}

Una réplica es la copia de una partición en un nodo. El factor de replicación
es el número de réplicas de cada partición.

Por defecto, CamusDB usa replicación completa: cuando
`kahuna.replication_factor` no está definido, cada nodo votante aloja todas las
particiones. Por lo tanto, un clúster de tres nodos guarda tres copias de todos
los datos. Si defines `kahuna.replication_factor: 3` en un clúster de cinco
nodos, cada partición se guarda en tres de los cinco nodos. Entonces cada nodo
guarda menos datos, y una escritura espera a una mayoría de las tres réplicas de
esa partición. Deberías usar un número impar.

En PostgreSQL, la replicación copia un servidor completo a sus standbys. En
CamusDB, cada partición se replica por separado. Una columna `replicas` vacía en
[`SHOW RANGES`](/docs/show-ranges) significa replicación completa. Para más
información, consulta [Modo clúster](/docs/cluster) y
[Configuración](/docs/configuration).

### Raft {#raft}

Raft es el algoritmo de consenso que mantiene idénticas las réplicas de una
partición. Consenso significa que las réplicas acuerdan una sola lista ordenada
de cambios, el log, incluso cuando los nodos caen o se pierden mensajes.

Cada partición tiene un grupo de Raft. El líder propone cada cambio, y los
followers lo guardan. El cambio hace commit cuando una mayoría de las réplicas
lo ha persistido. No llamas a Raft directamente. Ves sus efectos como cambios de
líder, como reintentos durante una elección y como una latencia de commit que
incluye un viaje de ida y vuelta por la red a otras réplicas. CamusDB usa
[Kommander](#kommander) para Raft.

### Líder {#leader}

El líder es la réplica que coordina las escrituras de una partición en un
momento dado. Las demás réplicas son followers. No necesitas saber qué nodo es
el líder. Puedes enviar SQL a cualquier nodo, y CamusDB enruta cada escritura al
líder de la partición a la que pertenece la clave.

PostgreSQL tiene un primario por servidor, y el failover necesita herramientas
adicionales. En CamusDB, cada partición tiene su propio líder. Cuando un líder
falla, los demás votantes de esa partición eligen un líder nuevo de forma
automática. Las escrituras en esa partición esperan durante la elección. Si una
sentencia no puede terminar dentro de los reintentos internos, devuelve
`CADB0504` `TransactionMustRetry`. Ejecuta la transacción de nuevo desde
`BEGIN`. Para más información, consulta
[Reintentos y conflictos](/docs/serializable-retries).

Por defecto, CamusDB no mueve los líderes para repartir la carga. Para hacerlo,
activa `kahuna.enable_leader_balancer`, o mueve un líder con
[una transferencia de liderazgo](/docs/cluster#transfer-partition-leadership).
La columna `leader` de [`SHOW RANGES`](/docs/show-ranges) es un hint, porque el
líder puede cambiar después de que la leas.

### Mayoría {#majority}

Una mayoría, o quórum, es más de la mitad de las réplicas votantes de una
partición. Una escritura hace commit después de que una mayoría la haya
persistido, y un líder nuevo necesita los votos de una mayoría.

| Réplicas votantes | Mayoría | Réplicas que pueden fallar |
| --- | --- | --- |
| 1 | 1 | 0 |
| 2 | 2 | 0 |
| 3 | 2 | 1 |
| 5 | 3 | 2 |

Dos réplicas no pueden sobrevivir a un fallo, y cuatro réplicas pueden
sobrevivir a uno, igual que tres. Por eso los números impares funcionan mejor.
Una partición que pierde su mayoría deja de hacer commit. Esto evita que haya dos
copias que no coinciden. Con replicación completa, si pierdes la mayoría de los
nodos, todas las particiones se detienen. Con un factor de replicación, se
detienen las particiones que perdieron la mayoría de sus réplicas, y las demás
particiones continúan. Para más información, consulta
[Una partición sin mayoría deja de hacer commit](/docs/cluster#a-partition-without-a-majority-stops-committing).

### Learner y votante {#learner-and-voter}

Un votante es una réplica que cuenta para la mayoría y vota en las elecciones.
Un learner recibe el log pero no cuenta.

Un nodo nuevo se une al clúster como learner. Copia los datos, y cuando lleva un
rato al día, se convierte en votante. Una réplica nueva de una partición sigue
el mismo camino. Esto significa que un nodo muy atrasado no puede frenar ni
bloquear los commits de las demás réplicas. El
[Operador de Kubernetes](/docs/kubernetes-operator) muestra cada miembro como
`Voter` o `Learner`. Una transferencia de liderazgo solo puede tener como
destino a un votante.

## Cómo se ubican los datos {#how-data-is-placed}

### Espacio de claves {#key-space}

CamusDB guarda todos los datos, incluidas las filas y los índices, como pares
clave/valor. Un prefijo de clave agrupa las claves relacionadas. Las claves de
una base de datos empiezan con el ID de la base de datos, y las claves de una
tabla empiezan con `{databaseId}:{tableId}`.

Un espacio de claves es el conjunto de claves que comparten un prefijo hasta la
última `/`. Las filas de una tabla forman un espacio de claves,
`{databaseId}:{tableId}|r`. Cada índice secundario forma otro,
`{databaseId}:{tableId}|i:{indexId}`. Puedes pensar en un espacio de claves como
el archivo de PostgreSQL de una tabla o de un índice. El enrutamiento trabaja
sobre espacios de claves, y la columna `key_space` de `SHOW RANGES` los muestra.
Para ver la estructura completa, consulta
[Almacenamiento](/docs/storage#key-layout).

### Rangos y spans {#ranges-and-spans}

Un rango es una parte continua de un espacio de claves, desde una clave inicial
hasta una clave final, que sirve una partición. Con el enrutamiento por hash, un
espacio de claves es un solo rango que cubre todas sus claves. Con el
enrutamiento por rangos de claves, un espacio de claves empieza como un rango y
puede dividirse en rangos hijos que sirven particiones distintas.

Las divisiones están desactivadas por defecto. Para activarlas, define
`kahuna.range_split_threshold` para el tamaño, o
`kahuna.range_split_load_threshold` para la carga. Mientras una parte de un
rango se mueve, las escrituras en ella devuelven el error reintentable
`CADB0504`. Para más información, consulta
[Divisiones automáticas](/docs/key-range-sharding#automatic-splits).

Un span es una serie continua de claves entre dos límites. Un scan lee un span,
y un scan serializable toma un lock sobre el span que lee. Esto evita los
fantasmas (filas que otra transacción inserta en un rango que ya leíste).
[`SHOW RANGES`](/docs/show-ranges) devuelve una fila por span. Su columna `span`
es una posición, y puede cambiar entre dos llamadas. Para comparar la salida de
dos llamadas, usa `partition_id`.

### Enrutamiento por hash y por rangos de claves {#hash-and-key-range-routing}

El enrutamiento decide qué partición sirve una clave.

- **El enrutamiento por hash** es el valor por defecto. CamusDB calcula el hash
  del prefijo de la tabla, y las filas y los índices de una tabla están en una
  partición. Las tablas distintas se reparten entre particiones, pero una tabla
  no puede repartirse.
- **El enrutamiento por rangos de claves** (`key_range_sharding: true`) divide
  las filas y cada índice elegible en rangos que pueden dividirse y moverse a
  otras particiones. Entonces, una tabla grande o muy usada puede usar varios
  líderes. El ajuste se aplica al reiniciar, y debe ser el mismo en todos los
  nodos.

Una consulta devuelve las mismas filas con los dos modos. Cambian la ubicación y
el costo de red. La columna `routing` de [`SHOW RANGES`](/docs/show-ranges)
muestra `hash` o `key_range`. Para más información, consulta
[Sharding por rangos de claves](/docs/key-range-sharding).

## Tiempo y versiones {#time-and-versions}

### Write-ahead log {#wal}

Como PostgreSQL, CamusDB escribe cada cambio en un write-ahead log (WAL) antes
de aplicar el cambio a los datos almacenados. Sin embargo, cada partición tiene
un log propio, y Raft lo replica.

Una entrada pasa por dos estados:

- **Propuesta.** El líder escribe la entrada en su log cuando la propone.
- **Con commit.** La entrada hace commit cuando una mayoría de las réplicas de
  la partición la ha persistido. Después, CamusDB la aplica y le confirma la
  escritura al cliente.

Después de una caída, un nodo reproduce las entradas con commit que todavía no
se aplicaron a los datos almacenados. El modo standalone usa el mismo log, y la
única réplica es la mayoría. Para más información, consulta
[WAL y recuperación](/docs/wal-recovery).

### MVCC {#mvcc}

Con el control de concurrencia multiversión (MVCC), una escritura crea una
versión nueva de una clave y deja la versión anterior en su lugar. Kahuna llama
revisiones a estas versiones. Cada revisión con commit tiene el timestamp
[HLC](#hlc) de su commit. Una lectura elige un timestamp de snapshot y ve, para
cada clave, la revisión con commit más nueva en ese momento. Una lectura no ve
datos sin commit.

PostgreSQL conserva las versiones viejas de las filas hasta que `VACUUM` las
elimina. CamusDB elimina las revisiones viejas en segundo plano. Por defecto,
las conserva durante la ventana de recuperación a un punto en el tiempo,
`kahuna.pitr_window_seconds` (3600 segundos). Define
`kahuna.persistent_revision_retention_age_seconds` para una edad mayor, o
`kahuna.persistent_revision_retention_count` para un número máximo por clave. Un
snapshot más viejo que la retención no está garantizado. Esto limita las
[lecturas históricas](/docs/time-travel-reads). Para más información, consulta
[Configuración](/docs/configuration#persistent-mvcc-revision-retention).

### Reloj lógico híbrido {#hlc}

PostgreSQL ordena las transacciones con un contador en un servidor. Un clúster
no tiene un contador único, y los relojes de pared de máquinas distintas se
desfasan. CamusDB ordena los eventos con un reloj lógico híbrido (HLC). Un
timestamp HLC está cerca de la hora del reloj de pared, y todos los nodos están
de acuerdo en el orden de los timestamps.

Un timestamp HLC tiene tres partes. Puedes verlas en salidas como
[`SHOW BRANCHES`](/docs/database-branching):

```text
HLC(1:1795038481949:17)
```

- `N` (aquí `1`) es el ID del nodo que lo emitió.
- `L` (aquí `1795038481949`) es el tiempo físico del reloj de pared en
  milisegundos.
- `C` (aquí `17`) es un contador lógico para eventos del mismo milisegundo.

Los timestamps se ordenan por `L`, luego por `C` y luego por `N`. Los ID de
transacción, los timestamps de commit y las revisiones de MVCC usan timestamps
HLC. Para más información, consulta
[Transacciones distribuidas y HLC](/docs/distributed-transactions#how-hlc-timestamps-fit-in).

## Transacciones {#transactions}

### Commit en dos fases {#two-phase-commit}

Cuando una transacción escribe en más de una partición, un solo líder no puede
hacer commit de ella. El commit en dos fases (2PC) resuelve esto:

1. **Preparar.** El coordinador le pide a cada participante que prepare. Cada
   participante guarda sus cambios de forma durable como
   [intents preparados](#write-intent).
2. **Commit.** Si todos los participantes prepararon, el coordinador registra la
   decisión de commit, y los participantes hacen commit. Si un participante
   falló, todos abortan.

El coordinador es una sesión de Kahuna que sigue la transacción. Un participante
es una partición que tiene claves que escribió la transacción. El registro de la
decisión se guarda en una partición, el ancla (*anchor*). Cuando ese registro
dice commit, la transacción hace commit aunque falle el nodo del coordinador. La
recuperación termina a los demás participantes. Si el coordinador desaparece
antes de que exista una decisión, la transacción se aborta cuando vence el plazo
del registro. Todas las transacciones SQL que escriben usan este camino durable,
sea cual sea el valor de `default_decision_durability`.

Una transacción cuyas escrituras están todas en una partición a menudo puede
hacer commit en una sola ronda replicada
(`kahuna.one_phase_apply_time_validation`, activado por defecto).

PostgreSQL tiene `PREPARE TRANSACTION` y `COMMIT PREPARED`, pero tú debes
ejecutar el coordinador. En CamusDB, `COMMIT` lo hace. Para más información,
consulta [Transacciones distribuidas y HLC](/docs/distributed-transactions) y
[Funcionamiento interno de las transacciones](/docs/transactions-locking-internals#the-durability-of-a-commit-decision).

### Write intent {#write-intent}

Un write intent es el valor provisional que una transacción pone en una clave
que escribe. También es un lock exclusivo, muy parecido al lock de fila que
PostgreSQL toma sobre una fila actualizada. Con el locking pesimista por
defecto, una segunda transacción que escribe la misma clave espera como máximo
`lock_wait_deadline_ms`. Después, devuelve un error reintentable (`CADB0502` o
`CADB0504`). Un write intent se guarda en la memoria del líder de la partición,
y expira. Esto significa que una transacción abandonada no puede tener un lock
sobre una clave para siempre.

Un intent preparado es la forma durable que escribe la fase de preparación del
[2PC](#two-phase-commit). Pasa por el log de la partición. Esto significa que
otra réplica o un nodo reiniciado puede reconstruirlo. Su valor es invisible
hasta que la decisión dice commit. Una lectura cuyo snapshot es más viejo que el
timestamp de commit del intent ve la revisión anterior. Una lectura más nueva
que encuentra un intent sin decidir reintenta. Esto evita un valor obsoleto.

### Lease {#lease}

Un lease es un derecho que expira si su dueño no lo renueva. Si el dueño cae, el
derecho expira, y ningún proceso tiene que detectar la caída primero. CamusDB
usa tres tipos:

- **Lease de lock.** Un lock tiene un vencimiento que su dueño renueva mientras
  trabaja. Un lock de rango empieza con `range_lock_expires_ms` (150000 ms), y
  el coordinador lo renueva mientras la transacción está abierta. El trabajo en
  segundo plano, como el [TTL por fila](/docs/row-level-ttl), también usa leases
  para reservar spans.
- **Lease de sesión.** La sesión del coordinador de cada transacción tiene un
  timeout, `max_serializable_transaction_lifetime_ms` (una hora por defecto). Si
  un cliente desaparece antes de `COMMIT` o `ROLLBACK`, Kahuna elimina la sesión
  después de ese timeout más un periodo de gracia corto. Después, deja de
  renovar los locks de rango de la sesión. Para más información, consulta
  [Funcionamiento interno de las transacciones](/docs/transactions-locking-internals#the-lifetime-and-an-abandoned-transaction).
- **Lease de secuencia.** Un nodo que tiene en caché un bloque de valores de una
  [secuencia](/docs/sequences) lo comprueba contra el contador durable cuando
  vence su lease de unos cinco segundos. Por eso `setval` y
  `ALTER SEQUENCE ... RESTART` pueden tardar unos cinco segundos.

## Componentes {#components}

### Kahuna {#kahuna}

[Kahuna](https://kahunakv.github.io/) es el key/value store transaccional sobre
el que está construido CamusDB. Ofrece MVCC y transacciones, y enruta las claves
a las particiones. CamusDB integra Kahuna en su proceso, y no despliegas un
servicio de almacenamiento aparte. La capa SQL convierte las filas y los índices
en claves, y Kahuna las guarda. Sus ajustes están bajo `kahuna:` en
`config.yml`. Para más información, consulta [Arquitectura](/docs/architecture).

### Kommander {#kommander}

[Kommander](https://kahunakv.github.io/kommander.github.io/) es la biblioteca de
[Raft](#raft) que usa Kahuna. Elige el líder de cada partición y replica el WAL.
También es parte del proceso de CamusDB.

### RocksDB {#rocksdb}

[RocksDB](https://rocksdb.org/) es el motor de clave/valor embebido en disco que
guarda los datos de cada nodo. Es el valor por defecto tanto para el estado de
clave/valor almacenado (`kahuna.storage`) como para el WAL
(`kahuna.wal_storage`), en modo standalone y en modo clúster. RocksDB hace
durables los datos de un nodo. La replicación y el consenso vienen de Kahuna y
Kommander. SQLite y [Solarium](#solarium) son backends alternativos opcionales.
Para más información, consulta
[Almacenamiento](/docs/storage#the-rocksdb-backend).

### Solarium {#solarium}

[Solarium](https://solariumdb.github.io/) es un motor de clave/valor embebido
escrito en C#. Puedes usarlo en lugar de RocksDB o SQLite para el estado de
clave/valor almacenado, el WAL de Raft, o ambos. No necesita la biblioteca
nativa de RocksDB. Sus cachés usan tanto memoria nativa como el heap de .NET.
Cuenta las dos cuando dimensiones la memoria del nodo. Para la configuración y
la migración, consulta
[Almacenamiento con Solarium](/docs/storage#solarium-backend).

## Temas relacionados {#related-topics}

- [Arquitectura](/docs/architecture)
- [Modo clúster](/docs/cluster)
- [Almacenamiento](/docs/storage)
- [WAL y recuperación](/docs/wal-recovery)
- [Transacciones distribuidas y HLC](/docs/distributed-transactions)
- [Sharding por rangos de claves](/docs/key-range-sharding)
- [Lecturas históricas](/docs/time-travel-reads)
- [Funcionamiento interno de las transacciones](/docs/transactions-locking-internals)
