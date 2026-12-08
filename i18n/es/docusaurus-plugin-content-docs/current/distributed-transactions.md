---
sidebar_position: 4
description: "Cómo usa CamusDB el commit en dos fases para que una transacción haga commit en todas las particiones o aborte en todas. En un clúster, una transacción se comporta como en un solo nodo."
translation_source: f719ca2b04c1679ee61dedaaf03727048bcf5ddf
---

# Transacciones distribuidas y HLC

En un clúster de CamusDB, una transacción se comporta como una transacción en
un nodo, también cuando cambia datos en más de una
[partición](/docs/concepts#partition). Una partición es una porción de los
datos que un grupo de nodos replica en conjunto. La capa de almacenamiento
coordina el trabajo con [commit en dos fases](/docs/concepts#two-phase-commit)
(2PC). Esto significa que la transacción hace commit en todas sus particiones,
o en ninguna.

```camussql
BEGIN;
UPDATE accounts SET balance = balance - 30 WHERE id = 1;
INSERT INTO ledger (account_id, amount) VALUES (1, -30);
COMMIT;
```

Las dos tablas pueden estar en particiones diferentes, con nodos líderes
diferentes. No necesitas saber dónde está una fila. Tampoco necesitas código de
compensación para una transferencia que tuvo éxito en una partición y falló en
otra, porque eso no puede pasar. Usas `BEGIN` y `COMMIT` como siempre. Lo único
que se agrega es un bucle de reintentos para los conflictos, que las
transacciones serializables también necesitan en un solo nodo. Para más
información, consulta [Reintentos y conflictos](/docs/serializable-retries).

No necesitas esta página para escribir código de aplicación correcto. Léela
cuando quieras saber qué pasa debajo de `COMMIT` en un clúster, o cuando
diagnostiques un commit lento entre particiones.

El HLC del título es un [reloj lógico híbrido](/docs/concepts#hlc). Le da a
cada transacción un timestamp que todos los nodos ordenan de la misma manera,
aunque sus relojes difieran un poco. Consulta
[Cómo encajan los timestamps HLC](#how-hlc-timestamps-fit-in).

Dos componentes hacen este trabajo:

- [Kahuna](/docs/concepts#kahuna) ejecuta el trabajo transaccional de
  clave/valor.
- [Kommander](/docs/concepts#kommander) replica cada partición con el algoritmo
  de consenso [Raft](/docs/concepts#raft). Raft hace commit de una escritura
  cuando una [mayoría](/docs/concepts#majority) de las copias de la partición
  la tiene.

## Garantías entre particiones {#guarantees-across-partitions}

Una transacción distribuida tiene las garantías de una transacción SQL local:

- `BEGIN` y `COMMIT` pueden incluir muchas sentencias.
- Las escrituras son atómicas, también cuando las filas están en particiones
  diferentes. Si una sentencia falla, se hace rollback de las escrituras en
  todas las particiones.
- Una escritura con commit confirmado no se hace visible en una partición antes
  que en otra.
- Una escritura en conflicto devuelve un error o espera. Dos escrituras en
  conflicto no se combinan.
- Una transacción serializable tiene un snapshot estable o locks de lectura y
  escritura entre particiones, según el modo de la transacción.

Una transacción serializable de solo lectura lee un solo snapshot y no toma
locks. Un cliente puede continuarla entre solicitudes con el ID de la
transacción. Esta es la mejor manera de obtener un reporte consistente entre
particiones. Para más información, consulta
[Transacciones serializables de solo lectura](/docs/transactions-locking-internals#serializable-read-only-transactions).

## Cómo funciona un commit {#how-a-commit-works}

En PostgreSQL, un servidor decide si una transacción hizo commit. En un
clúster, dos claves pueden pertenecer a particiones con
[líderes](/docs/concepts#leader) diferentes. Un líder es el nodo que acepta las
escrituras de una partición. Ningún nodo puede marcar por sí solo que la
transacción hizo commit hasta que todas las particiones que cambió estén
listas. El commit en dos fases resuelve esto. Primero, cada participante
prepara. Después, todos los participantes hacen commit, o todos hacen rollback.

Una transacción de lectura y escritura sigue este camino:

1. `BEGIN` le pide a Kahuna que inicie una transacción. Kahuna devuelve un ID
   de transacción HLC, que es el timestamp de inicio. También devuelve un
   handle a una sesión del coordinador, el registro en el servidor que sigue la
   transacción hasta que termina.
2. Las sentencias SQL leen y escriben filas, y toman locks. Cada operación
   registra en el coordinador sus escrituras, sus locks y sus lecturas con
   seguimiento.
3. CamusDB fija la versión del esquema de cada tabla que usa el trabajo.
4. En `COMMIT`, CamusDB comprueba las versiones fijadas del esquema. Una
   transacción no puede hacer commit contra una definición de tabla que cambió
   de forma incompatible mientras se ejecutaba. Después, CamusDB envía el
   handle de la transacción a Kahuna.
5. Kahuna comprueba las dependencias de lectura, si la transacción necesita esa
   comprobación.
6. Kahuna prepara las escrituras registradas en cada partición que cambió la
   transacción, con un timestamp de commit nuevo. Estas particiones son los
   participantes.
7. Si el modo de la transacción lo necesita, Kahuna busca en las claves que leyó
   la transacción un [write intent](/docs/concepts#write-intent), una escritura
   sin commit de otra transacción.
8. Si todos los participantes prepararon, Kahuna hace commit de las escrituras
   preparadas en todos ellos. Si un participante no pudo preparar, Kahuna hace
   rollback del trabajo preparado en todos ellos.
9. El coordinador libera los locks y termina la sesión.

```mermaid
sequenceDiagram
    participant App as Aplicación
    participant C as CamusDB
    participant K as Coordinador de Kahuna
    participant P1 as Partición A
    participant P2 as Partición B
    App->>C: BEGIN
    C->>K: Abre una transacción
    K-->>C: Timestamp HLC y handle del coordinador
    App->>C: Lecturas y escrituras SQL
    C->>K: Registra escrituras, locks y lecturas
    App->>C: COMMIT
    Note over C: Valida las versiones fijadas del esquema
    C->>K: Hace commit del handle de la transacción
    Note over K: Valida las dependencias de lectura
    K->>P1: Prepara las mutaciones registradas
    K->>P2: Prepara las mutaciones registradas
    alt La preparación tuvo éxito en todas partes
        K->>P1: Commit
        K->>P2: Commit
    else La preparación falló en un participante
        K->>P1: Rollback
        K->>P2: Rollback
    end
    Note over K: Libera los locks, finaliza la sesión
```

El resultado es un commit atómico entre particiones. Los datos no necesitan
estar en un solo líder. Las pruebas de clúster de CamusDB cubren este camino.
Para el orden en que Kahuna hace commit en los participantes y hace durable la
decisión, consulta
[Funcionamiento interno de las transacciones](/docs/transactions-locking-internals#the-durability-of-a-commit-decision).

## Durabilidad ante un cambio de líder {#durability-across-a-leader-change}

Las escrituras transaccionales con commit confirmado pasan por el mismo log
replicado que las demás escrituras: el [write-ahead log](/docs/concepts#wal) de
la partición. Un participante hizo commit de forma durable cuando su partición
aceptó el commit mediante Kommander, y Kahuna puede restaurar la entrada con
commit confirmado.

Esto protege los commits durante los fallos:

- Si un nodo se reinicia después de que se respondió a un commit, el nodo
  restaura las entradas del log con commit confirmado y las aplica al
  key/value store.
- Si cambia el líder de una partición, el líder nuevo continúa desde un estado
  del log que Raft dejó seguro.
- Cuando una transacción tiene una decisión de commit durable, la partición que
  guarda la decisión puede terminar el commit en los demás participantes. Esto
  funciona también cuando el coordinador original ya no existe.
- Si ocurre un fallo antes de que la decisión de commit sea durable, no se
  informa que la transacción hizo commit. Para hacer el cambio, tu aplicación
  debe ejecutar la operación de nuevo desde `BEGIN`.

Esto significa que una transacción SQL no puede hacer commit a medias. Hace
commit mediante el camino de commit replicado, o falla y se puede reintentar.

## Reintentos internos {#internal-retries}

La capa de almacenamiento puede reintentar una parte de una transacción sin
aplicarla dos veces. Cada operación registrada tiene un ID de operación. Si una
escritura llega a un participante pero se pierde el acuse de recibo, un
reintento con el mismo ID devuelve el resultado registrado, y la fila no se
escribe por segunda vez. El commit y el rollback también se pueden reintentar
con el mismo handle de transacción.

Estos reintentos son internos. Si una transacción serializable explícita falla,
tu aplicación debe ejecutarla de nuevo desde `BEGIN`. El siguiente intento
puede ver datos diferentes.

## Detección de conflictos {#conflict-detection}

La implementación actual usa los siguientes mecanismos:

- Locks exclusivos de clave para las escrituras, con el locking pesimista por
  defecto.
- Locks de rango que protegen los scans de las transacciones serializables de
  lectura y escritura.
- Las claves que cambió la transacción, registradas en el coordinador para el
  commit.
- Timestamps de transacción del HLC.
- Comprobaciones de dependencias de lectura y de write intents en el
  coordinador de Kahuna.

### Conflictos entre escrituras {#write-write-conflicts}

Cuando dos transacciones actualizan la misma clave, una de ellas debe esperar,
abortar o fallar al preparar. Las dos no pueden hacer commit de escrituras en
conflicto en la misma clave. Con el locking pesimista por defecto, la segunda
actualización espera hasta que la primera transacción hace commit o rollback.
Después, aplica su cambio sobre el valor nuevo.

### Protección contra fantasmas {#phantom-protection}

Cada scan de una transacción serializable de lectura y escritura toma un lock
de rango compartido sobre el [span](/docs/concepts#ranges-and-spans) que lee. Un
span es una serie continua de claves. Esto se cumple con el
[enrutamiento por hash y por rangos de claves](/docs/concepts#hash-and-key-range-routing),
y con los dos modos de locking. Las transacciones Read Committed no toman locks
de scan.

Una transacción concurrente no puede insertar, cambiar ni eliminar una fila en
un rango con lock hasta que la transacción que tiene el lock hace commit o
rollback. Esto evita los fantasmas. Los demás lectores pueden continuar.

### Conflictos entre lecturas y escrituras {#read-write-conflicts}

El coordinador de Kahuna también comprueba el conjunto de lecturas. Busca datos
que la transacción leyó y que cambiaron antes del commit.

El modo de locking optimista comprueba las dependencias de lectura, y también
busca un write intent concurrente antes del commit final. Para elegirlo, usa
`SET TRANSACTION LOCKING OPTIMISTIC`, el campo `locking` por HTTP o gRPC, o el
ajuste `default_transaction_locking`. Para más información, consulta
[Estrategia de locking](/docs/sql-transactions#locking-strategy).

Cuando tu aplicación recibe un fallo de serialización, reintenta la
transacción.

## Cómo encajan los timestamps HLC {#how-hlc-timestamps-fit-in}

Una transacción distribuida necesita un orden que sea el mismo en todos los
nodos. CamusDB obtiene este orden de los timestamps del reloj lógico híbrido
(HLC), mediante Kahuna.

El reloj de pared por sí solo no basta:

- Los relojes de nodos diferentes difieren un poco.
- Varios eventos pueden ocurrir en un mismo tic del reloj.
- Un nodo puede recibir un timestamp que va adelantado respecto a su reloj.

Un HLC combina el tiempo físico con un contador lógico. El resultado está cerca
del tiempo real, y da un orden causal estable entre nodos.

Un timestamp HLC tiene tres partes:

| Parte | Significado |
| --- | --- |
| `L` | El tiempo físico en milisegundos. |
| `C` | Un contador para los eventos que el tiempo físico por sí solo no puede ordenar. |
| `N` | El ID del nodo que emitió el timestamp. |

Los timestamps se ordenan por `L`, luego por `C` y luego por `N`. El ID del
nodo desempata. Esto significa que los timestamps de dos nodos no pueden ser
iguales. La API HTTP devuelve un timestamp de esta forma, por ejemplo
`"causalToken": {"n": 1, "l": 1795120912682, "c": 8}`.

Cuando una transacción se inicia, Kahuna le da un ID de transacción HLC. Este
timestamp de inicio identifica la transacción hasta que termina.

En el commit, Kahuna calcula un timestamp de commit nuevo. Es más nuevo que el
timestamp de inicio, y más nuevo que cada valor que la transacción cambió o del
que dependió. Esto significa que si la transacción B lee un valor con el que la
transacción A hizo commit después de que B empezó, el timestamp de commit de B
avanza, y queda después del timestamp de commit de A. Un timestamp más viejo
rompería el orden serial.

## Fallos reintentables {#retryable-failures}

La mayoría de los fallos abortan la transacción sin cambios con commit
confirmado. Algunos ejemplos son un conflicto y una preparación fallida.
Ejecuta la transacción de nuevo desde `BEGIN`.

`CADB0509 TransactionFinalizeUnresolved` es la excepción. El resultado todavía
no es definitivo. Envía de nuevo el mismo `COMMIT` o `ROLLBACK` para la misma
transacción. No vuelvas a ejecutar la operación de negocio.

Para cada causa de reintento y cada código de error, y la acción para cada uno,
consulta [Reintentos y conflictos](/docs/serializable-retries). Para elegir un
nivel de aislamiento, consulta
[Transacciones y aislamiento](/docs/serializable-transactions#isolation-levels).
Serializable es el valor por defecto. Read Committed está disponible si lo
eliges.

## Consulta también {#see-also}

- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Reintentos y conflictos](/docs/serializable-retries)
- [Arquitectura](/docs/architecture)
- [Modo clúster](/docs/cluster)
- [WAL y recuperación](/docs/wal-recovery)
