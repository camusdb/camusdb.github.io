---
sidebar_position: 6
translation_source: 8488a7496ec9fabd701c174fa56b5d2e2db74229
---

# Funcionamiento interno de las transacciones

Esta página describe cómo usa CamusDB Kahuna y Kommander para ejecutar SQL
transaccional. Explica la implementación que hay detrás de las garantías de
[Transacciones y aislamiento](/docs/serializable-transactions).

## Capas de CamusDB, Kahuna y Kommander {#camusdb-kahuna-and-kommander-layers}

CamusDB se apoya en dos bibliotecas para el almacenamiento, el
[MVCC](/docs/concepts#mvcc) (control de concurrencia multiversión, en el que
una escritura agrega una versión nueva de una fila) y la replicación. El camino
de los datos tiene tres capas:

- CamusDB analiza y planifica el SQL, convierte las filas y las entradas de
  índice en claves, y fija el esquema.
- [Kahuna](/docs/concepts#kahuna) es el key/value store transaccional. Ofrece
  las versiones de MVCC, los locks, los
  [write intents](/docs/concepts#write-intent) (escrituras provisionales sin
  commit), la coordinación de transacciones y el
  [commit en dos fases](/docs/concepts#two-phase-commit).
- [Kommander](/docs/concepts#kommander) ofrece la replicación de
  [Raft](/docs/concepts#raft), con commits ordenados y durables entre nodos.

Esto significa que el aislamiento de CamusDB depende sobre todo de cómo se
traduce cada operación SQL a una transacción de Kahuna.

## El modelo de claves KV {#the-kv-key-model}

Cada fila y cada entrada de índice tiene una clave determinista:

- Una fila primaria es `{databaseId}:{tableId}|r/{rowId}`.
- Una entrada de un índice único es `{databaseId}:{tableId}|i:{indexId}/{value}`.
- Una entrada de un índice no único es
  `{databaseId}:{tableId}|i:{indexId}/{value}{rowId}`.
- Los metadatos del esquema son `{databaseId}/meta/...`.

Los ID de las bases de datos y de las tablas son identidades de almacenamiento
estables. Esto significa que cambiar un nombre no reescribe las filas ni las
entradas de índice.

En un [espacio de claves](/docs/concepts#key-space) de filas o de un índice
(todas las claves que comparten un prefijo), la parte de cada clave antes del
primer `|` es el grupo de ubicación. Con el
[enrutamiento por hash](/docs/concepts#hash-and-key-range-routing), Kahuna
calcula el hash de ese grupo. Así, las filas y los índices de una tabla están
en la misma [partición](/docs/concepts#partition). Esta estructura decide lo
siguiente:

1. La partición a la que se enruta una clave.
2. La partición de cada write intent.
3. El alcance de los locks de rango.
4. Las escrituras de filas y de índices que mantiene una transacción.
5. La versión del esquema que valida el commit.

## Transacciones a cargo del coordinador {#coordinator-owned-transactions}

Cada transacción de lectura y escritura tiene un handle de transacción de
Kahuna con dos partes:

- `TransactionId`, un timestamp del [reloj lógico híbrido](/docs/concepts#hlc)
  (HLC) que asigna Kahuna.
- `CoordinatorKey`, una clave de enrutamiento estable hacia la sesión del
  coordinador: el registro en el servidor que sigue la transacción hasta que
  termina.

El coordinador de Kahuna es dueño del conjunto de trabajo de la transacción:
las claves modificadas, los locks, las observaciones de lectura si se les hace
seguimiento, y el estado del commit en dos fases. Cada operación transaccional
registra su efecto confirmado en el coordinador. Cada registro tiene el handle
de la transacción y un ID de operación.

El ID de operación hace que un registro se pueda repetir sin riesgo. Un
participante (una partición con parte del trabajo de la transacción) puede
aplicar una escritura y perder la respuesta. Un reintento con el mismo ID de
operación devuelve otra vez la respuesta en caché. Esto significa que el
coordinador registra el efecto, y la escritura no se aplica dos veces. Un
reintento de un batch que envía un subconjunto distinto del trabajo usa un ID
de operación nuevo.

Una finalización también se puede repetir sin riesgo. Todas las solicitudes de
finalización de una sesión comparten un slot de finalización, también la
limpieza de una sesión abandonada. Cuando dos llaman al mismo tiempo, ven el
mismo intento. Un resultado reintentable `MustRetry` no vuelve a abrir la
sesión para operaciones de datos nuevas.

## Qué se incorpora al conjunto de trabajo {#what-folds-into-the-working-set}

El coordinador incorpora cada operación exitosa al conjunto de trabajo:

| Operación | Lo que registra el coordinador |
| --- | --- |
| Una escritura o una eliminación | La clave modificada, y su lock puntual implícito. |
| Un lock puntual explícito | El descriptor del lock puntual. |
| Un lock de rango | El descriptor del lock de rango, con sus límites y su modo. |
| Una lectura del último valor con commit confirmado, con seguimiento de lecturas | Si la clave existe, y su revisión base. |
| Un scan registrado | Observaciones de lectura de las filas que devolvió el scan. |

El commit y el rollback finalizan a partir de este estado en el servidor.
CamusDB no envía una lista de claves o de locks al final de la transacción. Un
rollback usa el mismo handle, y deshace el estado registrado.

Para los pasos de un commit, consulta
[Cómo funciona un commit](/docs/distributed-transactions#how-a-commit-works).

## Transacciones serializables de solo lectura {#serializable-read-only-transactions}

Una transacción serializable de solo lectura lee en un solo timestamp de
snapshot HLC fijado. Todas sus sentencias leen la misma vista de MVCC, entre
particiones. No toma locks y no escribe. Esto también se cumple con el sharding
por rangos de claves. Esto significa que una lectura de snapshot no espera a un
escritor, y un escritor no la espera a ella.

Un cliente puede continuar una transacción así entre solicitudes con su ID de
transacción. El servidor guarda el timestamp del snapshot, y finaliza la
transacción vacía en el commit o el rollback. Deberías usar transacciones de
snapshot de solo lectura para los reportes y otras lecturas de varias
sentencias.

## Snapshots por sentencia en Read Committed {#read-committed-statement-snapshots}

En una transacción Read Committed explícita y pesimista, cada `SELECT` abre una
vista de lectura en un timestamp que se fija cuando se inicia la sentencia. La
vista se usa para todas las lecturas de la sentencia, incluidos los joins y las
lecturas por índice. La sentencia también ve las escrituras anteriores de su
transacción.

Estas lecturas no dejan fijaciones de lectura, y no toman locks de rango de
scan. La fase de lectura de un `UPDATE` o un `DELETE`, y el origen de un
`INSERT ... SELECT`, también usan un snapshot de la sentencia. El snapshot
termina antes de las escrituras. Las escrituras y sus comprobaciones leen los
últimos valores con commit confirmado, por ejemplo una comprobación de
unicidad o una de clave foránea. Las transacciones optimistas y las que validan
lecturas registran observaciones de lectura, y no usan snapshots por sentencia.

## El camino rápido de identidad cero {#the-zero-identity-fast-path}

Algunas lecturas usan una identidad de transacción cero. No inician una
transacción de Kahuna, y no registran operaciones. Un `SELECT` en autocommit
usa esta identidad con un timestamp de lectura fijado, en los dos niveles de
aislamiento. Las lecturas internas del último valor también pueden usarla. El
commit y el rollback no hacen ningún trabajo para esta identidad.

## Modos de locking {#locking-modes}

Kahuna admite dos modos de locking. El valor por defecto es el locking
pesimista.

### Locking pesimista {#pessimistic-locking}

Una transacción pesimista toma un lock antes de que continúe el trabajo en
conflicto:

- Una escritura toma un lock puntual exclusivo antes de cambiar una clave.
- Cuando hay contención, las reglas de conflicto de Kahuna deciden si una
  escritura espera o aborta.
- Un conflicto se suele detectar cuando se pide el lock.
- Una lectura serializable está protegida por un lock puntual o por un lock de
  rango, según la forma de la lectura.

Para elegirlo de forma explícita, usa `SET TRANSACTION LOCKING PESSIMISTIC`, el
campo `locking` de una solicitud HTTP o gRPC, o
`default_transaction_locking: pessimistic`.

### Locking optimista {#optimistic-locking}

Una transacción optimista no toma locks de escritura exclusivos mientras se
ejecuta. Valida en el commit:

- Una escritura registra la clave modificada y un lock puntual implícito.
- Una lectura registra una observación de cada clave que tocó.
- Los conflictos entre escrituras se detectan en el paso de preparación.
- Los conflictos entre lecturas y escrituras se detectan cuando se validan las
  observaciones de lectura.

Una observación es la revisión de la fila. Esto significa que una escritura con
commit confirmado en cualquier columna de una fila que leyó la transacción la
invalida. Un scan registra cada fila que visitó, también las filas que descartó
su cláusula `WHERE`. Entonces, una transacción optimista que hace un scan de
una tabla con escrituras constantes puede fallar al hacer commit, en los dos
niveles de aislamiento.

Read Committed con locking optimista no toma locks. No protege contra una fila
nueva que coincide con un predicado anterior.

Serializable con locking optimista es un híbrido. Las escrituras son
optimistas, y las lecturas de una sola clave se validan por defecto, pero los
scans toman locks de rango.
[`serializable_optimistic_point_locks`](/docs/serializable-transactions#pessimistic-and-optimistic-locking)
con el valor `true` restablece los locks puntuales compartidos.

Para usar locking optimista, usa `SET TRANSACTION LOCKING OPTIMISTIC`, el campo
`locking` de una solicitud HTTP o gRPC, o
`default_transaction_locking: optimistic`. El modo se fija cuando se abre la
sesión del coordinador. En una transacción explícita,
`SET TRANSACTION LOCKING` debe ser la primera sentencia, y más tarde devuelve
`CADB0400`.

## Seguimiento y validación de lecturas {#read-tracking-and-validation}

Cuando el coordinador hace seguimiento de las lecturas de una transacción,
puede comprobar en el commit que las filas que leyó la transacción no
cambiaron. Se hace seguimiento de las lecturas en estos casos:

- Las transacciones optimistas.
- Las transacciones que piden validación de lecturas.

No se hace seguimiento de las lecturas de un snapshot histórico fijado, ni de
las lecturas de identidad cero. Mientras el seguimiento está activado, todos
los caminos de lectura deben pasar la clave del coordinador, por ejemplo las
lecturas puntuales y los scans de índices. Si no, el coordinador no sabe de qué
revisiones con commit confirmado depende la transacción.

## Locks de rango {#range-locks}

Un scan serializable en una transacción de lectura y escritura toma un lock de
rango para proteger su predicado. El coordinador es dueño de los locks de
rango:

- Un lock de rango nuevo se registra en el coordinador.
- El coordinador renueva los locks de rango vigentes en cada tic de su
  intervalo de recolección.
- El commit o el rollback libera los locks.
- El tiempo de vida de la transacción y el timeout de la sesión limitan una
  sesión abandonada.

`range_lock_expires_ms` es el TTL inicial de un lock de rango (por defecto
`150000`). Al arrancar, un valor positivo debe ser al menos el doble del
intervalo de recolección de Kahuna (por defecto `60000`). Si no, el servidor no
arranca.

## Locks de lecturas puntuales {#point-read-locks}

Una transacción serializable de lectura y escritura puede proteger las lecturas
puntuales, como una búsqueda por ID de fila o en un índice único:

- Los locks puntuales compartidos permiten lectores concurrentes.
- Un escritor que entra en conflicto con un lock de lectura espera o aborta.
- Si la transacción escribe la clave más tarde, el lock se puede promover a la
  protección de escritura que necesita el commit.

## Escalado de locks {#lock-escalation}

Una transacción serializable de lectura y escritura puede reemplazar muchos
locks puntuales de un bucket por un lock compartido sobre el bucket. Un bucket
es el espacio de claves de las filas de una tabla, o de las entradas de un
índice. El umbral es `lock_escalation_threshold` (por defecto `1000`).

Los locks de fila de una página de scan se piden en un batch, con una sola
decisión de escalado para la página. Esto significa que:

- Las lecturas pequeñas conservan locks puntuales precisos.
- Las lecturas grandes no necesitan una contabilidad de locks ilimitada.
- Las lecturas posteriores en el mismo bucket ya están cubiertas.
- La transacción puede proteger una parte de la tabla o del índice mayor que
  las filas que leyó.

## Durabilidad de una decisión de commit {#the-durability-of-a-commit-decision}

Todas las escrituras SQL son persistentes. Para cada transacción que escribe
una clave persistente, Kahuna escribe un registro de decisión canónico antes de
devolver el resultado. Esto significa que la recuperación puede terminar la
transacción después de que se pierde un coordinador.

`default_decision_durability` puede ser `best_effort` (el valor por defecto) o
`durable`. Para los datos SQL, los dos dan la misma garantía. Se diferencian en
las claves en memoria (efímeras): `durable` devuelve un error para una
transacción que cambió una. CamusDB no escribe claves efímeras.

El registro de decisión está en la partición de una clave ancla (*anchor*): la
primera clave persistente confirmada que cambió la transacción. El ancla no es
una fila que vean los usuarios. Un commit tiene estos pasos:

1. En la partición ancla, una sola propuesta replicada inicializa el registro y
   prepara los intents de esa partición. Los demás participantes preparan al
   mismo tiempo.
2. Si la transacción hace seguimiento de las lecturas, se valida el conjunto de
   lecturas.
3. El registro pasa de sin decidir a commit, o a abort. Este es el punto sin
   retorno, y el commit devuelve su resultado aquí.
4. Los valores con commit confirmado se instalan, y los intents se asientan, en
   una tarea en segundo plano. Un lector que encuentra un intent pendiente lo
   resuelve a partir del registro.

```mermaid
sequenceDiagram
    participant C as Coordinador
    participant A as Participante ancla
    participant P as Otro participante
    C->>A: Inicializa el registro y prepara, en una sola propuesta
    C->>P: Prepara
    Note over C: Valida el conjunto de lecturas, si se hace seguimiento de las lecturas
    C->>A: Cambia el registro a Commit
    Note over A: Punto sin retorno. El commit responde aquí.
    C-->>P: Instala los valores y asienta los intents, en segundo plano
```

Si el coordinador se pierde antes de la decisión, la transacción se da por
abortada. Después de la decisión, un rollback no es válido. La recuperación
termina a los participantes a partir del registro. Cada participante escribe
un recibo de terminación cuando hace commit. Con el recibo, la recuperación
puede distinguir un participante que ya hizo commit de uno que necesita
trabajo. Las operaciones de recuperación se pueden repetir sin riesgo.

Cuando todos los participantes están en la partición ancla, los pasos
anteriores a la decisión se convierten en una sola propuesta replicada.

El registro de decisión protege la transacción después de que existe. No hace
durable la sesión del coordinador desde `BEGIN`.

## MVCC y el HLC {#mvcc-and-the-hlc}

Kahuna guarda las versiones con commit confirmado y los write intents en curso.
Los lectores ven las versiones con commit confirmado, y omiten los datos sin
commit. Los escritores se coordinan mediante locks y write intents.

Cada transacción de lectura y escritura empieza con un ID de transacción HLC.
En el commit, Kahuna le da un timestamp de commit. El timestamp de commit es
mayor que los timestamps de los valores que escribió la transacción, y que los
de las lecturas que registró en el coordinador. Los clientes no asignan
timestamps. Para las garantías de orden, consulta
[Timestamp de commit](/docs/grpc-api#commit-timestamp).

## Tiempo de vida de una transacción y transacciones abandonadas {#the-lifetime-and-an-abandoned-transaction}

Una transacción serializable de lectura y escritura tiene un límite de tiempo
de vida, `max_serializable_transaction_lifetime_ms` (una hora por defecto). El
límite se comprueba cuando la transacción toma un lock de rango, y en el
commit. Después del límite, la transacción devuelve
`CADB0505 TransactionLifetimeExceeded`. La aplicación debe reintentarla desde
`BEGIN`.

El mismo valor es el timeout de la sesión del coordinador de Kahuna. Esto acota
la limpieza de una sesión abandonada en el servidor, por ejemplo cuando un
cliente abre una transacción y desaparece.

CamusDB también hace rollback de una transacción explícita que está inactiva
durante `transaction_idle_timeout_ms`. Consulta
[Límites de las transacciones](/docs/transaction-limits#idle-timeout). El
timeout de la sesión de Kahuna es el último mecanismo de limpieza.

## Ajustes relacionados {#related-settings}

```yaml
default_isolation_level: serializable
default_transaction_locking: pessimistic
range_lock_expires_ms: 150000
max_serializable_transaction_lifetime_ms: 3600000
lock_escalation_threshold: 1000
lock_wait_deadline_ms: 500
key_range_sharding: false
default_read_validation: none
default_decision_durability: best_effort
```

| Ajuste | Efecto |
| --- | --- |
| `default_isolation_level` | `serializable` o `read_committed`. |
| `default_transaction_locking` | `pessimistic` o `optimistic`. |
| `range_lock_expires_ms` | El TTL inicial de un lock de rango. `0` o menos desactiva la expiración. Un valor positivo debe ser al menos el doble del intervalo de recolección de Kahuna. |
| `max_serializable_transaction_lifetime_ms` | El límite de tiempo de vida de una transacción serializable de lectura y escritura, y el timeout de la sesión de Kahuna. `0` o menos desactiva el límite. |
| `lock_escalation_threshold` | Los locks de lecturas puntuales de un bucket que se convierten en un solo lock sobre el bucket. |
| `lock_wait_deadline_ms` | La espera individual más larga por un lock antes de que se devuelva un conflicto. |
| `key_range_sharding` | Enruta por rangos de claves los espacios de filas de las tablas y los índices secundarios elegibles. |
| `default_read_validation` | `none` o `track_and_validate`. Con `track_and_validate`, las transacciones pesimistas también validan sus lecturas en el commit. Las transacciones optimistas siempre validan sus lecturas. |
| `default_decision_durability` | `best_effort` o `durable`. Consulta [Durabilidad de una decisión de commit](#the-durability-of-a-commit-decision). |

Todos estos ajustes, salvo `key_range_sharding`, son ajustes del clúster en
tiempo de ejecución. Puedes cambiarlos con
[`SET CLUSTER SETTING`](/docs/runtime-cluster-settings). Un valor por defecto
nuevo se aplica a las transacciones que empiezan después del cambio.

## Comportamiento en un clúster {#behavior-in-a-cluster}

El modo clúster usa el mismo modelo de transacciones SQL:

- Cada partición tiene un líder de Raft.
- Cada escritura se enruta al líder de su partición.
- Una escritura en varias particiones usa el commit en dos fases entre los
  líderes de los participantes.
- Los timestamps HLC ordenan las transacciones en todo el clúster.
- El enrutamiento por rangos de claves les da a los scans límites más precisos
  para los locks de rango.

El aislamiento Serializable se aplica en un clúster igual que en un nodo. El
conjunto de pruebas de transacciones cubre las anomalías clásicas, como el
write skew y las actualizaciones perdidas, en un nodo y en un clúster.

## Interacción con los cambios de esquema {#interaction-with-schema-changes}

Una transacción fija la versión del esquema de cada tabla y de cada vista que
usa. Si una sentencia DDL de otra sesión cambia la tabla o la vista antes de que
termine la transacción, la siguiente sentencia que la usa o el commit devuelve
`CADB0502`, y la transacción no hace commit.
Esto significa que una sentencia DML no puede hacer commit contra una
definición de tabla que cambió una sentencia DDL.

## Mapa del código {#code-map}

Para contribuir, empieza por estas áreas:

- `CamusDB.Core/Transactions/`
- `CamusDB.Core/Storage/Kv/KvTableStore.cs`
- `CamusDB.Core/Commands/Executor/Controllers/Queries/`
- `CamusDB.Core/Commands/Executor/Controllers/QueryExecutor.cs`
- El código de transacciones y de almacenamiento de Kahuna, detrás de `IKahuna`
