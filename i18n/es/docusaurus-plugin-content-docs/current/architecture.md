---
sidebar_position: 5
description: "Cómo funciona CamusDB desde el SQL hasta el disco: una capa SQL relacional sobre una capa de almacenamiento de clave/valor distribuida y transaccional que se encarga del particionado, el consenso y la persistencia."
translation_source: 2cac3ba1a49bc1244baab1f5dd4d5649aa91d852
---

# Arquitectura

Esta página muestra qué pasa entre el SQL que envías y el disco. Léela cuando
quieras razonar sobre la latencia o los fallos, o antes de contribuir a CamusDB.
No la necesitas para usar CamusDB.

En PostgreSQL o MySQL, un servidor analiza tu SQL y tiene todas las filas en su
disco. CamusDB divide ese trabajo en dos capas:

- La capa SQL planifica cada sentencia contra un esquema relacional, y convierte
  las filas y los índices en entradas de clave/valor.
- Una capa de almacenamiento distribuida y transaccional guarda esas entradas.
  Se encarga del [particionado](/docs/concepts#partition), del
  [consenso](/docs/concepts#raft), de la reproducción del
  [WAL](/docs/concepts#wal) y de la persistencia.

La capa SQL no sabe a qué nodo pertenece una clave, y la capa de almacenamiento
no sabe qué es una tabla. Por eso el mismo SQL funciona en un nodo o en un
clúster.

## Descripción general {#overview}

Un proceso de CamusDB es un nodo standalone o un nodo de un clúster.

En modo standalone, el proceso aloja un nodo de almacenamiento de
[Kahuna](/docs/concepts#kahuna) embebido. Es la configuración más simple para el
desarrollo y las pruebas.
[Componentes de almacenamiento](#storage-components) describe Kahuna y los demás
componentes de almacenamiento.

En modo clúster, varios procesos de CamusDB se unen a través de una lista
configurada de pares, y cada proceso puede servir la API de la base de datos.

La capa de almacenamiento divide las claves entre particiones de
[Raft](/docs/concepts#raft). Elige un [líder](/docs/concepts#leader) para cada
partición, y replica las escrituras a través de
[Kommander](/docs/concepts#kommander). Cuando un nodo recibe una solicitud de
datos que pertenecen al líder de otra partición, la capa de almacenamiento
enruta el trabajo al nodo que puede coordinarlo.

Cada solicitud SQL sigue este camino:

1. El cliente envía SQL a cualquier nodo de CamusDB, a través de una API o de un
   driver.
2. CamusDB analiza y valida la sentencia.
3. El ejecutor de consultas o de escrituras comprueba el catálogo y el estado de
   la transacción.
4. CamusDB codifica las filas y las entradas de índice como entradas de
   clave/valor.
5. [Kahuna](https://kahunakv.github.io/) coordina las lecturas y las escrituras
   transaccionales de clave/valor.
6. [Kommander](https://kahunakv.github.io/kommander.github.io/) escribe las
   entradas en el log de la partición. En modo clúster, también las replica a los
   demás nodos a través de Raft.
7. Las entradas con commit se aplican al almacenamiento persistente de
   clave/valor. Después de una caída, se reproducen desde el WAL.

```mermaid
flowchart LR
    C[Cliente] -->|"HTTP, gRPC,<br/>driver o herramienta"| SQL
    subgraph SQL["Capa SQL: conoce las tablas"]
        direction TB
        N[Cualquier nodo de CamusDB] --> P[Analiza y valida]
        P --> E["Ejecutor de consultas<br/>o de escrituras"]
    end
    SQL --> M["Mapeo de clave/valor<br/>las filas se convierten en claves"]
    M --> KV
    subgraph KV["Capa de almacenamiento: conoce las claves"]
        direction TB
        K["Kahuna<br/>clave/valor transaccional"] --> R["Kommander<br/>log de la partición, con replicación<br/>de Raft en modo clúster"]
        R --> S[("Disco<br/>estado de clave/valor y WAL")]
    end
```

## Capas {#layers}

Cada capa le da a la capa de arriba una interfaz más pequeña:

| Capa | Propósito |
| --- | --- |
| Interfaces de cliente | Aceptar SQL y operaciones de filas sobre REST con JSON y sobre gRPC. |
| Analizador y validador | Comprobar la sintaxis de las sentencias, y rechazar la entrada que no es válida. |
| Catálogo | Hacer seguimiento de los objetos del esquema y de sus versiones. |
| Ejecución de consultas y escrituras | Planificar y ejecutar las lecturas y las escrituras, incluido el mantenimiento de los índices. |
| Coordinación de transacciones | Abrir transacciones, y hacer commit y rollback de ellas. Coordinar las escrituras entre particiones con el [commit en dos fases](/docs/concepts#two-phase-commit). |
| Mapeo de clave/valor | Codificar las filas, las entradas de índice y otros datos de estado como entradas de clave/valor. |
| Almacenamiento de clave/valor distribuido | Ejecutar operaciones transaccionales de clave/valor con [Kahuna](https://kahunakv.github.io/). |
| Consenso y WAL | Ordenar las entradas replicadas del log de cada partición con [Kommander](https://kahunakv.github.io/kommander.github.io/), y recuperar el estado con commit. |
| Almacenamiento persistente | Guardar en disco el estado de clave/valor y el WAL de las particiones. |

## Capa SQL y de consultas {#sql-and-query-layer}

La capa SQL les da a las aplicaciones un modelo relacional, y las capas de abajo
trabajan con entradas de clave/valor. El planificador y el ejecutor admiten las
funcionalidades relacionales habituales, por ejemplo los joins internos y
externos, las subconsultas, las CTE, las funciones de ventana y las operaciones
de conjuntos. Para la sintaxis admitida y sus límites, consulta
[SELECT](/docs/sql-queries) y
[Joins y subconsultas](/docs/joins-and-subqueries). Para las etapas del
planificador y del ejecutor, consulta
[Planificación de consultas](/docs/query-planning) y
[Funcionamiento interno del planificador de consultas](/docs/query-planner-internals).

## Catálogo y esquema {#catalog-and-schema}

El catálogo guarda los descriptores de todos los objetos del esquema. Cada fila
registra su versión del esquema. Esto significa que una fila guardada se
decodifica con la estructura del esquema que la escribió.

Creas una base de datos antes de usarla. A cada nombre de base de datos le
corresponde un ID interno que no cambia. Las claves de almacenamiento y los
directorios de datos del modo standalone usan ese ID, no el nombre. Esto
significa que `RENAME DATABASE` actualiza el nombre y no mueve ningún dato.

Los metadatos del esquema se guardan en la misma capa de almacenamiento de
clave/valor que los datos de usuario. En modo clúster, los cambios de esquema se
replican y se recuperan igual que las filas y los índices.

Los cambios de esquema en línea pasan por varias etapas. Un nodo atrasado no
puede hacer trabajo normal en una tabla hasta que tenga el esquema con commit.
Para más información, consulta
[Cambios de esquema distribuidos](/docs/distributed-schema).

## Capa de almacenamiento {#storage-layer}

CamusDB convierte cada objeto relacional en una clave de clave/valor:

- Las filas de las tablas se guardan bajo un prefijo de fila.
- Las entradas de índices únicos y no únicos se guardan bajo un prefijo de
  índice.
- Los metadatos del esquema y del sistema se guardan bajo las claves de
  metadatos de la base de datos.
- Los locks y el estado de las transacciones son entradas de clave/valor que
  gestiona la capa de almacenamiento transaccional.

Las claves están ordenadas, y los scans de tablas y de índices las leen en
orden. La capa de almacenamiento distribuida se encarga del enrutamiento y de la
replicación de las claves.

Para la estructura de las claves y la codificación de los valores, consulta
[Almacenamiento](/docs/storage).

## Componentes de almacenamiento {#storage-components}

Tres componentes embebidos guardan las entradas de clave/valor:

| Componente | Función |
| --- | --- |
| [Kahuna](https://kahunakv.github.io/) | La capa transaccional de clave/valor, embebida en cada nodo. Ofrece transacciones, locks, lecturas [MVCC](/docs/concepts#mvcc) y scans de rango ordenados, y hace seguimiento de a qué partición pertenece cada clave. |
| [Kommander](https://kahunakv.github.io/kommander.github.io/) | La biblioteca de Raft. Elige un líder para cada partición, replica el log de la partición y da el orden que reproduce la recuperación. |
| [RocksDB](https://rocksdb.org/) | El motor de clave/valor embebido en disco. Por defecto, guarda el estado de clave/valor de Kahuna y el log de Raft de Kommander, como dos bases de datos separadas. |

RocksDB guarda las claves en orden, y esto permite hacer scans ordenados de
tablas y de índices. Recupera sus archivos después de una caída.

RocksDB hace durable el estado de un nodo. Kahuna y Kommander agregan la
replicación, los commits por [mayoría](/docs/concepts#majority), el liderazgo de
las particiones, la coordinación de transacciones y la reproducción del WAL.

Kahuna también puede usar SQLite o [Solarium](https://solariumdb.github.io/)
para el estado de clave/valor o para el WAL de Raft, y un backend en memoria
para el desarrollo y las pruebas. Solarium no necesita la biblioteca nativa de
RocksDB. Para los ajustes de los backends, consulta
[Almacenamiento](/docs/storage#the-rocksdb-backend) y
[la configuración de Solarium](/docs/configuration#solarium-storage-engine).
Para detalles de más bajo nivel, consulta
[la descripción general del almacenamiento de Kahuna](https://kahunakv.github.io/docs/storage/overview/).

## Transacciones {#transactions}

Todo el trabajo SQL ocurre en transacciones. Kahuna ofrece las lecturas
multiversión y la coordinación del commit.

Una sola sentencia recibe una transacción automáticamente. Los clientes pueden
abrir una transacción explícita para un trabajo con varias sentencias.

Cuando una transacción escribe claves en más de una partición, hace commit con
el commit en dos fases. Esto significa que una escritura entre particiones es
atómica. El consenso se aplica a cada partición por separado.

Para las garantías, consulta
[Transacciones y aislamiento](/docs/serializable-transactions). Para el flujo
del commit entre particiones y el modelo de timestamps, consulta
[Transacciones distribuidas y HLC](/docs/distributed-transactions).

## Replicación y recuperación {#replication-and-recovery}

En modo clúster, cada clave pertenece a una partición de Raft. Cada partición
elige un líder que ordena sus escrituras, y
[Kommander](https://kahunakv.github.io/kommander.github.io/) las replica.

<ReplicaRing
  center="Partición P (grupo de Raft)"
  client={{label: 'Nodo de CamusDB', icon: 'server'}}
  nodes={['Nodo 1', 'Nodo 2', 'Nodo 3']}
  title="Un nodo de CamusDB envía una escritura al Nodo 1, el líder del grupo de Raft de la partición P. El líder ordena la escritura y la replica a los followers Nodo 2 y Nodo 3."
/>

El líder escribe cada entrada en su write-ahead log cuando propone la entrada.
La entrada hace commit cuando una mayoría de las réplicas de la partición la ha
persistido.

Al reiniciar, las entradas del log con commit se reproducen en
[Kahuna](https://kahunakv.github.io/), y el key/value store se pone al día con
el historial con commit. Los checkpoints marcan el estado con commit más antiguo
como ya guardado, y esto limita la reproducción.

Para el camino de recuperación, consulta
[WAL y recuperación](/docs/wal-recovery).

## Modos de despliegue {#deployment-modes}

| Modo | Descripción |
| --- | --- |
| Standalone | Un proceso con un nodo de almacenamiento embebido. Es la mejor opción para el desarrollo y las pruebas. |
| Clúster | Varios procesos, con un líder para cada partición y un WAL replicado. |

Para los comandos de arranque, consulta [Modo clúster](/docs/cluster). Para los
ajustes, consulta [Configuración](/docs/configuration).

## Orden de lectura sugerido {#suggested-reading-order}

Para el modelo que ve el usuario, empieza con
[Descripción general de SQL](/docs/sql) y [SELECT](/docs/sql-queries).
[Conceptos clave](/docs/concepts) define los términos distribuidos que usa esta
página. Para el comportamiento de más bajo nivel, lee
[Almacenamiento](/docs/storage), [WAL y recuperación](/docs/wal-recovery) y
[Modo clúster](/docs/cluster).
