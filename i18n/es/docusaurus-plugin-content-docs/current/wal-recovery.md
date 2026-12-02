---
sidebar_position: 7
translation_source: e4fca0cd9688c03727f9752421aa9a59462eb970
---

# WAL y recuperación

Cuando `COMMIT` responde, el cambio se puede recuperar después de una caída del
proceso, un reinicio del nodo o un cambio de [líder](/docs/concepts#leader).
CamusDB escribe cada cambio en un [write-ahead log](/docs/concepts#wal) (WAL)
antes de aplicarlo a los datos almacenados. Al arrancar, un nodo reproduce las
entradas del log con commit confirmado que todavía no están en los datos
almacenados. Una transacción que no hizo commit no se aplica.

La idea es la misma que la del WAL de PostgreSQL o la del redo log de MySQL.
Sin embargo, cada [partición](/docs/concepts#partition) tiene un log aparte, y
[Raft](/docs/concepts#raft) lo replica. En un clúster, una entrada hace commit
cuando una [mayoría](/docs/concepts#majority) de las réplicas de la partición la
ha persistido. Esto significa que una escritura con commit confirmado no depende
de una sola máquina.

El WAL no necesita configuración. Lee esta página para entender por qué una
escritura con commit confirmado sobrevive a una caída, para ajustar la
compactación del log o para diagnosticar un reinicio lento.

## El log y el key/value store {#the-log-and-the-keyvalue-store}

Un nodo guarda sus datos en dos lugares bajo `data_dir`. El WAL es el registro
de lo que hizo commit, y en qué orden. El key/value store tiene los datos
actuales que producen las entradas con commit confirmado.

| Almacén | Directorio | Contenido | Ajuste del backend |
| --- | --- | --- | --- |
| WAL de Raft | `wal` | Las entradas del log de cada partición, en orden de commit | `kahuna.wal_storage` |
| Key/value store | `kv` | Los datos actuales, como filas y entradas de índice | `kahuna.storage` |

Los dos almacenes usan RocksDB por defecto. SQLite y
[Solarium](https://solariumdb.github.io/) son alternativas. Para los ajustes del
backend, y para `wal_sync_writes`, consulta
[Almacenamiento](/docs/storage#the-rocksdb-backend).

## El camino de escritura {#the-write-path}

Una escritura se vuelve durable en tres pasos.

1. El líder de la partición agrega el cambio a su WAL como una entrada del log
   de Raft. Con `wal_sync_writes: true`, el valor por defecto, la entrada se
   sincroniza al disco.
2. La entrada hace commit cuando una mayoría de las réplicas la ha persistido.
   `COMMIT` responde después de este paso. Un nodo standalone tiene una réplica,
   y esa réplica es la mayoría.
3. Un escritor en segundo plano aplica el cambio con commit confirmado al
   key/value store.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant L as Líder de la partición
    participant R as Otras réplicas
    participant K as Key/value store
    C->>L: COMMIT
    L->>L: Agrega la entrada al WAL
    L->>R: Replica la entrada
    R-->>L: Persistida
    Note over L: Una mayoría la persistió: la entrada hace commit
    L-->>C: COMMIT responde
    L-)K: Aplica el cambio más tarde, en segundo plano
```

Si el nodo se detiene entre el paso 2 y el paso 3, el key/value store todavía no
tiene el cambio. El WAL lo tiene, y el reinicio lo reproduce.

## El camino de recuperación {#the-recovery-path}

Al arrancar, cada partición se restaura desde su WAL.

- Las entradas con commit confirmado que el key/value store no tiene se
  reproducen en él.
- Una entrada que no hizo commit no se aplica. Se queda en el log hasta que el
  líder de la partición hace commit de ella o la reemplaza, como exige Raft.

Las bases de datos se abren después de que todas las particiones terminan la
restauración. Esto significa que una consulta lee los datos reproducidos.

```mermaid
flowchart TD
    A[Lee el WAL de la partición] --> B{Estado de la entrada}
    B -->|hizo commit, no está en el key/value store| C[Reprodúcela en el key/value store]
    B -->|no hizo commit| P[Consérvala en el log, sin aplicar,<br/>hasta que el líder la resuelva]
    C --> D[Abre las bases de datos]
    D --> E[Atiende consultas]
```

El tiempo de reinicio crece con el número de entradas con commit confirmado que
el key/value store no tenía cuando el nodo se detuvo. Al arrancar, el log del
nodo tiene una línea `KeyValueRestorer` por cada partición. Su conteo `replayed`
muestra el tamaño de la reproducción.

## Comportamiento después de un fallo {#behavior-after-a-failure}

| Fallo | Resultado |
| --- | --- |
| Caída antes del commit | El cambio no se aplica, y no se informa que la transacción hizo commit. Reinténtala desde `BEGIN`. |
| Caída después de que `COMMIT` responde, antes de la escritura en el key/value store | La entrada con commit confirmado se reproduce al reiniciar. |
| Respuesta perdida de `COMMIT` | El resultado puede ser desconocido. Consulta [Reintenta una finalización sin resolver](/docs/serializable-retries#retry-an-unresolved-finalize). |
| Fallo del líder | Una réplica que tiene todas las entradas con commit confirmado se convierte en líder. Esta es una regla de Raft. |
| Reinicio del nodo | El nodo reproduce sus particiones. Después vuelve a unirse al clúster como réplica o como candidato a líder. |

Estos resultados suponen que los archivos en disco están intactos. Si una réplica
descubre al reiniciar que perdió entradas cuya recepción había confirmado, por
defecto no vota ni actúa como líder hasta que un par la repare. Una partición con
una sola réplica no se puede reparar desde un par. La reproducción del log no
repara archivos dañados de RocksDB ni de Solarium. Para la política y para los
archivos dañados, consulta
[Daños en el almacenamiento y entradas del log perdidas](/docs/configuration#storage-damage-and-lost-log-entries).

## Transacciones entre particiones {#transactions-across-partitions}

Una transacción puede cambiar claves en varias particiones. Su decisión de commit
se guarda en el log de una de ellas. Cuando esa decisión ya hizo commit, la
transacción termina en todas las particiones, aunque se detenga el nodo que la
coordinó. Si ocurre un fallo antes de que la decisión haga commit, la transacción
no hace commit. Para ver los pasos, consulta
[Durabilidad de una decisión de commit](/docs/transactions-locking-internals#the-durability-of-a-commit-decision).

## Checkpoints y compactación {#checkpoints-and-compaction}

Después de que el escritor en segundo plano aplica las escrituras de una
partición al key/value store, el líder de la partición escribe una entrada de
checkpoint en el log. Esto ocurre unos 30 segundos después de la primera
escritura desde el último checkpoint. Después, las entradas del log anteriores
al último checkpoint se pueden compactar. Esto significa que las entradas viejas
se eliminan del WAL. Para los ajustes de la compactación, consulta
[Sección del motor Kahuna](/docs/configuration#kahuna-engine-section).

## Páginas relacionadas {#related}

- [Almacenamiento](/docs/storage)
- [Backup y restauración](/docs/backup-and-restore), para reconstruir un nodo a
  partir de un backup o para devolverlo a un punto en el tiempo
- [Transacciones distribuidas y HLC](/docs/distributed-transactions)
- [Descripción general del almacenamiento de Kahuna](https://kahunakv.github.io/docs/storage/overview/)
