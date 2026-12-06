---
sidebar_position: 6
translation_source: f56549e0ea22c0cb79833110c35dc343285ce80f
---

# Almacenamiento

Esta página muestra cómo CamusDB guarda las tablas como entradas de clave/valor.
Te ayuda a estimar el costo de un índice y el tamaño de una fila, y a leer los
rangos de [`SHOW RANGES`](/docs/show-ranges). No la necesitas para usar CamusDB.

CamusDB guarda los datos relacionales en [Kahuna](/docs/concepts#kahuna), el
key/value store transaccional de cada nodo. Cada fila es una entrada de
clave/valor. Las entradas de índice y los metadatos del esquema también son
entradas de clave/valor. Kahuna enruta y replica estas entradas, y hace commit
de ellas en transacciones.

Para los controles de los valores grandes, como la compresión y el
almacenamiento fuera de la fila, consulta [Valores grandes](/docs/storage-layout).

## La pila de almacenamiento {#the-storage-stack}

El siguiente diagrama muestra las capas por las que pasa una escritura:

```mermaid
flowchart TD
    Q["Motor SQL<br/>encuentra las filas y los índices que hay que cambiar"] --> M["Mapeo de clave/valor<br/>codifica las claves y los valores"]
    M --> K["Kahuna<br/>transacciones y locks"]
    K --> D[("RocksDB<br/>estado de clave/valor en disco")]
    K --> R["Kommander<br/>log de Raft, en modo clúster"]
    R --> W[("RocksDB<br/>log de Raft en disco")]
```

[Kommander](/docs/concepts#kommander) replica las entradas a través del log de
[Raft](/docs/concepts#raft). [RocksDB](/docs/concepts#rocksdb), u otro backend
configurado, las escribe en disco. Para más información sobre cada componente,
consulta [Arquitectura: componentes de almacenamiento](/docs/architecture#storage-components).
Para el camino de recuperación, consulta [WAL y recuperación](/docs/wal-recovery).

## Backend de RocksDB {#the-rocksdb-backend}

RocksDB es el backend por defecto del estado de clave/valor y del log de Raft,
en modo standalone y en modo clúster. Puedes seleccionar uno de los siguientes
backends para cada capa:

| Backend | Uso |
| --- | --- |
| `rocksdb` | El valor por defecto. |
| `sqlite` | Una alternativa embebida. Ten en cuenta que SQLite no tiene checksums de página. |
| `solarium` | Un motor de código administrado, sin biblioteca nativa. Consulta [Backend de Solarium](#solarium-backend). |
| `memory` | Solo para desarrollo y pruebas. Los datos se pierden cuando el nodo se detiene. |

RocksDB es una base de datos de clave/valor embebida y ordenada. Es un árbol LSM
(*log-structured merge-tree*). Cada escritura va a un archivo de log durable y a
un buffer en memoria, llamado memtable. Más tarde, RocksDB escribe la memtable
en archivos ordenados en disco, llamados archivos SST. La compactación en
segundo plano combina estos archivos. Esto hace que las lecturas sean más
rápidas.

Estos son los ajustes principales del almacenamiento:

```yaml
kahuna:
  storage: rocksdb
  wal_storage: rocksdb
  wal_sync_writes: true
```

`storage` selecciona el backend del estado de clave/valor. `wal_storage`
selecciona el backend del write-ahead log (WAL) de Raft. Con
`wal_sync_writes: true`, el valor por defecto, el WAL se sincroniza al disco en
cada escritura. Deberías usar `false` solo para benchmarks y pruebas que no
necesitan durabilidad después de una caída.

## Backend de Solarium {#solarium-backend}

[Solarium](https://solariumdb.github.io/) es un motor de almacenamiento de
código administrado. Para usarlo, define `kahuna.storage` como `solarium`.
También puedes usarlo para el log de Raft, con `kahuna.wal_storage`. No
necesitas una biblioteca nativa de RocksDB. CamusDB incluye la integración del
motor.

Los dos motores no pueden leer los archivos del otro. Para mover datos de un
motor al otro, usa un [dump lógico y una reimportación](/docs/logical-dump-and-reimport).
El bootstrap de PITR necesita RocksDB en las dos capas. Para los ajustes de
Solarium y sus presupuestos de memoria, consulta
[Motor de almacenamiento Solarium](/docs/configuration#solarium-storage-engine).

## Memoria compartida de RocksDB {#shared-rocksdb-memory}

Cuando RocksDB es el backend de las dos capas, el proceso de CamusDB tiene dos
bases de datos de RocksDB:

- La base de datos de clave/valor de Kahuna. Tiene los datos SQL y el estado de
  las transacciones.
- La base de datos del WAL de Raft de Kommander. Tiene las entradas del log de
  consenso.

Las dos bases de datos están separadas en disco. Esto significa que la
recuperación del WAL y la compactación no dependen de los archivos de datos.

Dos estructuras usan la mayor parte de la memoria de RocksDB:

- La caché de bloques (*block cache*), que tiene los bloques de datos que
  RocksDB leyó de los archivos SST.
- Las memtables.

Por defecto, Kahuna crea una caché de bloques y un administrador de buffers de
escritura (*write buffer manager*), y se los da a las dos bases de datos de
RocksDB. Puedes definir los presupuestos explícitamente:

```yaml
kahuna:
  rocksdb_shared_memory: true
  rocksdb_shared_memory_budget_mb: 320
  rocksdb_shared_memtable_budget_mb: 128
```

El presupuesto total limita la caché de bloques compartida. El presupuesto de
memtables es parte del presupuesto total. Esto significa que un solo objetivo de
memoria cubre las lecturas y las escrituras de las dos bases de datos.

```mermaid
flowchart LR
    subgraph B["Un presupuesto de memoria compartido"]
        direction TB
        C[Caché de bloques compartida]
        C ~~~ M
        M["Administrador de buffers de escritura compartido<br/>memtables"]
    end
    B --- K[("KV y locks de Kahuna<br/>RocksDB")]
    B --- W[("WAL de Raft de Kommander<br/>RocksDB")]
```

Ten en cuenta lo siguiente:

- El uso compartido está activado si `storage` y `wal_storage` son los dos
  `rocksdb`.
- Si no defines los presupuestos, se calculan a partir de la memoria de la
  máquina o del contenedor. Para las reglas, consulta
  [Valores por defecto de las cachés proporcionales a la memoria](/docs/configuration#cache-defaults-proportional-to-memory).
- El presupuesto de memtables no debe ser más grande que el presupuesto total.
- Con `rocksdb_shared_memory: false`, cada base de datos de RocksDB tiene
  presupuestos de memoria separados.
- El uso compartido no cambia el formato de los datos ni la recuperación.

Al arrancar, el nodo escribe en el log los presupuestos que usa:

```text
RocksDB shared memory: block cache 64 MiB, memtable budget 16 MiB; Raft-log flush unit plus headroom 192 MiB (NOT covered: Raft-log flushes will be budget-forced).
```

`NOT covered` significa que el presupuesto de memtables es más pequeño que una
unidad de flush del log de Raft. Entonces el log de Raft hace flush cuando el
presupuesto se llena, y algunas entradas del log se escriben en disco cuando,
de otro modo, se eliminarían en memoria. Usa un presupuesto total más grande
para los nodos con un conjunto grande de datos calientes o con ráfagas de
escrituras. Si el presupuesto de memtables es demasiado pequeño, RocksDB hace
flush con más frecuencia.

## Bases de datos en el espacio de claves compartido {#databases-in-the-shared-key-space}

Todas las bases de datos de un proceso usan un nodo de Kahuna. Una base de datos
nueva no recibe un motor de almacenamiento ni un directorio aparte. Su ID de
base de datos la aísla en el [espacio de claves](/docs/concepts#key-space)
compartido. Para más información sobre las bases de datos, consulta
[Bases de datos](/docs/databases).

Para abrir una base de datos, CamusDB lee sus metadatos del esquema del
key/value store. Cada tabla se abre cuando una sentencia la usa por primera vez.
Al arrancar, las bases de datos se abren después de que termina la
[recuperación del WAL](/docs/wal-recovery#the-recovery-path).

## Disposición de las claves {#key-layout}

Cada clave de datos de usuario empieza con el ID de la base de datos. Esto
significa que dos bases de datos pueden tener tablas con los mismos nombres, y
sus claves no colisionan.

| Objeto | Forma de la clave | Valor |
| --- | --- | --- |
| Entrada del registro de bases de datos | `_system/dbregistry/db:{databaseName}` | El ID de la base de datos y sus metadatos, como la hora de creación. |
| Secuencia de IDs de bases de datos | `_system/dbregistry/seq` | La secuencia que asigna los IDs de las bases de datos. |
| Secuencia de IDs de tablas | `_system/tableseq` | La secuencia que asigna los IDs de las tablas. |
| Metadatos del sistema | `{databaseId}/meta/system` | Los metadatos internos de la base de datos. |
| Versión del esquema | `{databaseId}/meta/version` | La versión del esquema que aplicó CamusDB. |
| Esquema de la tabla | `{databaseId}/meta/table:{tableId}` | El esquema serializado de una tabla. |
| Historial del esquema de la tabla | `{databaseId}/meta/history:{tableId}:{version}` | Una versión anterior del esquema de la tabla, que se usa para decodificar filas más antiguas. |
| Estado del coordinador de DDL | `{databaseId}/meta/coordinator:{tableId}~{element}` | El estado de un cambio de esquema de varios pasos, como el backfill de un índice. |
| Estadísticas de la tabla | `{databaseId}:stats:{tableId}` | Las estadísticas de la tabla para el planificador. |
| Fila | `{databaseId}:{tableId}\|r/{rowId}` | El valor de la fila. |
| Entrada de índice único | `{databaseId}:{tableId}\|i:{indexId}/{encodedKey}` | El ID de la fila como texto UTF-8. |
| Entrada de índice no único | `{databaseId}:{tableId}\|i:{indexId}/{encodedKey}{rowId}` | El ID de la fila como texto UTF-8. |
| Valor grande | `{databaseId}:{tableId}\|v/{rowId}{ordinal}` | Los bytes de una celda de longitud variable guardada fuera de la fila. `{ordinal}` son cuatro dígitos hexadecimales. |

Otros metadatos, como las vistas y las funciones, usan claves de la forma
`{databaseId}/meta/{kind}:{id}`. Todas las claves de metadatos de una base de
datos están en el bucket `{databaseId}/meta`. Esto significa que CamusDB puede
cargarlas y purgarlas como un grupo.

Una tabla nueva recibe un ID corto en base62 de la secuencia persistente
`_system/tableseq`, como `1` o `A0`. Un ID no se vuelve a usar después de que se
elimina su tabla. Las tablas que crearon versiones anteriores pueden tener IDs
hexadecimales de 24 caracteres. Las dos formas pueden estar en la misma base de
datos.

El ID de la fila tiene 24 caracteres hexadecimales en minúsculas. Una clave de
índice no único tiene el ID de la fila justo después de la clave codificada, sin
separador. La longitud fija le permite a CamusDB volver a separar el ID de la
fila.

Una transacción también puede usar una clave de enrutamiento,
`{databaseId}:{tableId}|tx/{transactionId}`, para ubicar su coordinador en la
[partición](/docs/concepts#partition) que tiene la tabla. Esta clave no se
guarda, y una transacción no siempre usa una.

### Grupos de ubicación {#placement-groups}

Las posiciones de `|` y de `/` en una clave importan. La parte anterior al
primer `|` es el grupo de ubicación, `{databaseId}:{tableId}`. La parte anterior
a la última `/` es el bucket que lee un scan, como `{databaseId}:{tableId}|r`
para las filas o `{databaseId}:{tableId}|i:{indexId}` para un índice. Con el
[enrutamiento por hash](/docs/concepts#hash-and-key-range-routing), el valor por
defecto, todos los buckets de una tabla están en un grupo de ubicación. Esto
significa que todas las claves de una tabla están en la misma partición.
Entonces, una transacción que lee una entrada de índice y escribe su fila puede
hacer commit en una partición.

```mermaid
flowchart LR
    subgraph G["Grupo de ubicación {databaseId}:{tableId}"]
        R["Clave de fila<br/>…|r/{rowId}"] --> RV[Valor de la fila]
        U["Clave de índice único<br/>…|i:{indexId}/{encodedKey}"] --> UV[rowId]
        N["Clave de índice no único<br/>…|i:{indexId}/{encodedKey}{rowId}"] --> NV[rowId]
    end
    UV -.->|ubica| R
    NV -.->|ubica| R
```

Los objetos del esquema tienen IDs estables, y sus nombres son metadatos. Esto
significa que un cambio de nombre no reescribe las filas ni las entradas de
índice.

Esta disposición de las claves es parte de la revisión de almacenamiento. Para
mover datos de una revisión de almacenamiento a la siguiente, usa un
[dump lógico y una reimportación](/docs/logical-dump-and-reimport).

## Valores de las filas {#row-values}

CamusDB guarda cada fila como un valor binario. El ID de la fila no está en el
valor, porque ya está en la clave. El valor tiene las siguientes partes:

1. La versión del esquema de la fila, en 4 bytes.
2. Un mapa de bits de nulos, con un bit por cada columna.
3. Un mapa de bits de booleanos, con un bit por cada columna `BOOL`.
4. Las celdas de ancho fijo, en desplazamientos (*offsets*) fijos.
5. El desplazamiento final de cada celda de longitud variable, en 4 bytes.
6. Las celdas de longitud variable.

CamusDB usa la versión del esquema y el
[historial del esquema](#key-layout) para decodificar las filas que se
escribieron antes de un `ALTER TABLE`. Una fila que tiene celdas comprimidas o
fuera de la fila también tiene un bloque final (*trailer*). Para más
información, consulta [Valores grandes](/docs/storage-layout).

| Tipo de columna | Se guarda como |
| --- | --- |
| `OID` | 12 bytes, fijo. |
| `UUID` | 16 bytes, fijo. |
| `NUMERIC` | 16 bytes, fijo: un entero de 128 bits con una escala de 9 dígitos fraccionarios. |
| `INT64`, `FLOAT64` | 8 bytes, fijo. |
| `FLOAT32` | 4 bytes, fijo. |
| `DATE`, `DATETIME` | 8 bytes, fijo: ticks UTC. Un `DATE` está a la medianoche. |
| `BOOL` | Un bit en el mapa de bits de booleanos. |
| `STRING` | Bytes UTF-8, longitud variable. |
| `BYTES`, `JSONB` | Los bytes del valor, longitud variable. |
| `ARRAY(T)` | Los elementos codificados, longitud variable. |
| `NULL` | Un bit en el mapa de bits de nulos. Una celda de ancho fijo con `NULL` también usa sus bytes. |

Una cadena `NULL` y una cadena vacía solo se diferencian en el mapa de bits de
nulos. El lector decodifica solo las celdas que necesita una consulta, en
desplazamientos que se calculan a partir de la versión del esquema.

## Codificación de los índices {#index-encoding}

Las claves de índice deben ordenarse en el mismo orden que los valores SQL que
contienen. Cada valor de una clave de índice compuesta empieza con `0` para
`NULL` o con `1` para un valor. Esto significa que `NULL` se ordena antes que
todos los valores. El valor se codifica así:

| Tipo | Codificación de la clave |
| --- | --- |
| `INT64`, `DATE`, `DATETIME` | 16 caracteres hexadecimales del valor de 64 bits, con el bit de signo invertido. |
| `FLOAT64`, `FLOAT32` | 16 u 8 caracteres hexadecimales de una transformación de los bits IEEE 754 que conserva el orden. `-0` se guarda como `0`. |
| `NUMERIC` | 19 caracteres, de ancho fijo, del valor de 128 bits con el bit de signo invertido. |
| `UUID` | 19 caracteres, de ancho fijo. |
| `OID` | 14 caracteres, de ancho fijo. |
| `BOOL` | `0` o `1`. |
| `STRING` | Un código ASCII de las unidades de código UTF-16, con un terminador. |
| `BYTES` | 2 caracteres hexadecimales por cada byte, con un terminador. |

La capa de clave/valor hace un scan de las claves en orden lexicográfico. Este
orden es el orden SQL de las columnas indexadas. Las claves `STRING` se ordenan
según el orden ordinal de UTF-16, e ignoran las reglas de la configuración
regional.

No puedes usar columnas `ARRAY` ni `JSONB` en una clave primaria ni en un índice
ordenado. Para `JSONB`, usa un [índice GIN](/docs/sql-indexes). Una columna
clave descendente debe ser de un tipo de ancho fijo. Para más información,
consulta [Índices](/docs/sql-indexes).

Para identificadores UUID, deberías usar una columna `UUID`, y no `STRING`. Un
`UUID` usa 16 bytes en la fila y 19 caracteres en una clave de índice. La forma
de texto usa 36 bytes en la fila y más en cada clave de índice.

## Escrituras y locks {#writes-and-locks}

Una escritura se ejecuta así:

1. Se inicia una transacción.
2. Se toma un lock sobre cada clave que la transacción va a escribir. Con el
   locking pesimista por defecto, el lock es exclusivo y se toma antes de la
   escritura. Con el locking optimista, los conflictos se detectan en el commit.
3. Se escriben o se eliminan las claves.
4. Las escrituras y los locks se registran en el coordinador de transacciones de
   Kahuna.
5. Se hace commit de la transacción, o se hace rollback.

Una escritura entre particiones usa el
[commit en dos fases](/docs/concepts#two-phase-commit). Las transacciones son
Serializable por defecto. Una transacción Serializable lee versiones de filas
con commit confirmado ([MVCC](/docs/concepts#mvcc)), y busca conflictos. Hasta
el commit, sus escrituras son [write intents](/docs/concepts#write-intent). Para
más información, consulta
[Estrategia de locking](/docs/sql-transactions#locking-strategy).

## Scans {#scans}

Un scan completo de la tabla lee el bucket de las filas:

```text
{databaseId}:{tableId}|r
```

Un scan de índice lee el bucket del índice:

```text
{databaseId}:{tableId}|i:{indexId}
```

Los IDs de fila y las claves de índice codificadas están ordenados. Esto
significa que CamusDB lee las filas y las entradas de índice del almacenamiento
en un orden conocido. Después aplica el resto de la consulta, como los filtros y
los ordenamientos.

## Modo standalone y modo clúster {#standalone-mode-and-cluster-mode}

En modo standalone, el proceso de CamusDB tiene un nodo de Kahuna integrado, que
usan todas las bases de datos. Esta es la configuración más simple para los
tutoriales y el desarrollo local.

En modo clúster, cada proceso también tiene un nodo de Kahuna, conectado a los
demás nodos mediante descubrimiento estático. CamusDB divide los datos en
particiones de Raft, y cada partición elige un [líder](/docs/concepts#leader) a
través de Kommander. Para los comandos de arranque y la configuración, consulta
[Modo clúster](/docs/cluster).
