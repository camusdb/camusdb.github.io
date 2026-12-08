---
sidebar_position: 6
translation_source: f63104cb34ef991d8dd46f0130ebe0e41d07e538
---

# Cambios de esquema distribuidos

En un clúster de CamusDB, todos los nodos aplican los mismos cambios de esquema
en el mismo orden. Un cambio en línea no deja que los lectores y los escritores
vean dos estructuras de tabla incompatibles. Un solo servidor de PostgreSQL o
MySQL obtiene esta propiedad de un catálogo que leen todas las sesiones. En un
clúster, un cambio de esquema llega a los nodos en momentos distintos. Si los
nodos no se coordinaran, un nodo podría escribir filas con una estructura nueva
mientras otro nodo las lee con la anterior.

CamusDB replica el esquema igual que los datos. En modo clúster, los cambios de
esquema pasan por el log replicado que protege las escrituras de datos. Esto te
da las siguientes propiedades:

1. Los cambios de esquema tienen una sola fuente de verdad ordenada.
2. Todos los nodos llegan a la misma versión del esquema, y un nodo lento no
   bloquea el DDL por mucho tiempo.
3. Los cambios en línea son por etapas. Los lectores y los escritores no
   alternan entre dos estructuras incompatibles.
4. El DDL de tablas e índices se puede enviar a cualquier nodo. Una sentencia
   DDL reintentada no se aplica dos veces.
5. Los reinicios y los cambios de líder no pierden los cambios de esquema con
   commit confirmado.
6. Cambiar un nombre solo cambia los metadatos, y no reescribe las filas.

## La fuente de verdad {#the-source-of-truth}

Para una base de datos en modo clúster, la fuente de verdad es el log del
esquema con commit confirmado en [Kommander](/docs/concepts#kommander).
Kommander es la biblioteca de [Raft](/docs/concepts#raft) que replica los logs
de CamusDB. Raft es el protocolo de consenso que hace que los nodos acuerden un
solo orden de entradas.

Cada cambio de esquema es un registro pequeño en el log, por ejemplo "agregar
una columna" o "avanzar un índice a su siguiente estado". Todos los nodos
aplican las entradas con commit confirmado en el mismo orden. Los metadatos del
key/value store son un checkpoint para reinicios más rápidos. Después de un
reinicio, un nodo carga el checkpoint y reproduce las entradas del log con
commit confirmado posteriores a él. Esto significa que un reinicio o un cambio
de líder no pierde el trabajo de esquema con commit confirmado.

## Versiones y convergencia {#versions-and-convergence}

Cada cambio de esquema recibe una versión, y las versiones solo aumentan. Una
base de datos tiene una versión del esquema, y también la tienen sus tablas y
sus filas almacenadas. Las versiones responden dos preguntas:

1. ¿Qué esquema usa una transacción?
2. ¿Llegaron todos los nodos activos al mismo esquema?

Cada nodo activo acusa recibo de las versiones del esquema que aplica. Antes de
que un cambio en línea pase a su siguiente etapa, el líder del esquema espera a
que los nodos activos apliquen la etapa actual. El líder del esquema es el nodo
que [lidera](/docs/concepts#leader) el log del esquema de la base de datos.
Espera a los miembros de Raft que están activos. Un nodo caído o
inactivo no bloquea una sentencia DDL.

El líder del esquema también les pide su versión aplicada a los nodos que
tienen la base de datos abierta. Esto importa con una ubicación parcial de las
[réplicas](/docs/concepts#replica-and-replication-factor), en la que cada
[partición](/docs/concepts#partition) tiene copias solo en algunos de los
nodos. Un acuse de recibo perdido no puede hacer que una sentencia DDL responda
antes de tiempo.

Como resultado, las versiones del esquema de los nodos están cerca unas de
otras. Una transacción y la codificación de las filas siempre ven un esquema
coherente.

## Cómo fluye un cambio de esquema {#how-a-schema-change-flows}

En un clúster, una solicitud DDL que admite reenvío sigue este camino:

1. Un cliente envía una sentencia DDL a un nodo.
2. Un follower reenvía la sentencia, o el cambio que resulta de ella, al líder.
3. El líder valida el cambio contra la versión actual del esquema.
4. El líder escribe el cambio en el log del esquema, y Raft hace commit de él.
5. Cada nodo aplica el cambio con commit confirmado.
6. Si el cambio tiene una siguiente etapa, el líder espera a que los nodos
   activos acusen recibo de la versión aplicada antes de la siguiente etapa.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N as Cualquier nodo
    participant L as Líder del esquema
    participant R as Log del esquema (Raft)
    participant A as Cada nodo
    C->>N: Sentencia DDL
    opt El nodo no es el líder del esquema
        N->>L: Reenvía la sentencia o el cambio con un ID de operación estable
    end
    L->>L: Valida contra la versión actual del esquema
    L->>R: Escribe el cambio de esquema como una entrada del log
    Note over R: Raft hace commit de la entrada
    R->>A: Cambio con commit confirmado
    A->>A: Aplica el cambio localmente
    A-->>L: Acusa recibo de la versión aplicada
    Note over L,A: Espera a que los nodos activos converjan<br/>antes de la siguiente etapa
    L-->>N: Listo
    N-->>C: Listo
```

Una solicitud reenviada tiene un ID de operación estable. Esto significa que un
reintento después de una respuesta perdida no aplica el cambio dos veces.

### A dónde enviar el DDL {#ddl-that-isnt-forwarded}

La siguiente tabla muestra a dónde enviar las sentencias de esquema en un
clúster.

| Sentencia | A dónde enviarla |
| --- | --- |
| Tablas, columnas, índices, restricciones, cambios de nombre, `TRUNCATE` y `COMMENT ON` | Cualquier nodo. |
| DDL de vistas y de vistas materializadas, incluido `REFRESH MATERIALIZED VIEW` | Cualquier nodo. Un follower reenvía el cambio de esquema para su publicación. |
| `ALTER TABLE ... SET` y `ALTER TABLE ... RESET` | Cualquier nodo. |
| Funciones, triggers y extensiones | El líder del esquema de la base de datos. Otro nodo devuelve `CADB0099` y nombra al líder. |
| DDL de secuencias | El líder del esquema de la base de datos. Otro nodo devuelve `CADB0504`. |

## Un nodo lento y el progreso acotado del DDL {#a-slow-node-and-bounded-progress-of-a-ddl-statement}

La espera por el nodo más lento está acotada. Después de que un paso del
esquema hace commit, el líder espera a que todos los nodos activos acusen
recibo de él. Un nodo puede ser lento, o estar inaccesible por un tiempo.
Después de una demora acotada, el líder continúa el cambio por etapas si una
[mayoría](/docs/concepts#majority) de los nodos aplicó el paso. Esto significa
que un nodo lento no detiene los cambios de esquema.

Un nodo necesita un lease de esquema válido para ejecutar sentencias en una
base de datos. El líder puede continuar sin un nodo inaccesible después de
que venza su lease. Esto puede sumar hasta 15 segundos a un cambio de esquema
con el valor por defecto de `schema_ack_live_node_lease_ms`, `30000`. Usa
`-1` para que el líder no omita nodos por el vencimiento de su lease.

Un nodo que no puede renovar su lease o que lleva más de una versión de
retraso puede devolver `CADB0503 SchemaCatchingUp` para las lecturas y
escrituras en esa base de datos. Reintenta cuando se ponga al día o usa otro
nodo. Una transacción de escritura cuyo lease dejó de ser válido devuelve
`CADB0502` al hacer commit. Reintenta esa transacción desde `BEGIN`.

## Reconciliación de la frescura del esquema {#schema-freshness-reconciliation}

Un nodo puede perderse un cambio de esquema, por ejemplo cuando la base de
datos no está abierta en ese nodo. Para repararlo, el nodo compara la versión
del esquema en memoria con la versión del checkpoint durable. Si la memoria
está atrasada, vuelve a cargar el esquema. La comprobación ocurre:

- Cuando se abre una base de datos.
- Antes de un error `CADB0011` (la tabla no existe). Un `CREATE TABLE` perdido
  puede parecer una tabla que no existe en un nodo.
- En una comprobación periódica en segundo plano, en modo clúster.

El intervalo de la comprobación en segundo plano es
`schema_freshness_check_interval_ms`, por defecto `10000`. Cuando el esquema
está al día, cada comprobación cuesta una pequeña lectura de clave/valor por
cada base de datos abierta. Un valor de `0` o menos desactiva la comprobación.

## Estados de un cambio de esquema en línea {#online-schema-change-states}

Una columna o un índice nuevo se hace visible en pasos:

| Estado | Significado |
| --- | --- |
| `DeleteOnly` | El elemento nuevo está en los metadatos, pero las lecturas y las escrituras todavía no lo usan. |
| `WriteOnly` | Las escrituras nuevas mantienen el elemento, pero las lecturas todavía no dependen de él. |
| `Public` | El elemento es visible para las consultas. |

```mermaid
stateDiagram-v2
    [*] --> DeleteOnly : Agrega los metadatos
    DeleteOnly --> WriteOnly : El clúster converge
    WriteOnly --> Public : Backfill terminado, el clúster converge
    note right of WriteOnly : Backfill de las filas existentes
    Public --> [*]
```

Agregar una columna o un índice se hace por etapas de esta manera. Eliminar una
columna puede hacerse por etapas, en el orden inverso. En modo autocommit,
eliminar un índice también se hace por etapas en el orden inverso. Sus entradas
se eliminan en segundo plano después de que la sentencia responde.

## Backfill {#backfill}

Cuando una columna nueva con un valor por defecto o un índice nuevo necesita
las filas existentes, un coordinador mueve el elemento un estado a la vez.
Espera a que el clúster converja en cada paso, y hace el backfill de las filas
existentes antes de que el elemento pase a `Public`. El coordinador registra el
progreso del backfill. Si el líder del esquema cambia durante el backfill, el
líder nuevo continúa desde el progreso registrado. No reinicia el trabajo.

Los nodos standalone también registran como trabajos las construcciones de
índices ordenados. Después de un reinicio, el nodo puede reanudar una
construcción interrumpida cuando se abre la base de datos. Si la construcción
falla, sus entradas se eliminan. Por ejemplo, agregar un índice único falla si
las filas existentes tienen claves duplicadas.

Agregar una restricción `CHECK` o definir `NOT NULL` también hace un scan de
las filas existentes. Durante la validación, los cambios de esquema en otras
tablas pueden avanzar en cualquiera de los dos modos. Los cambios de esquema en
la tabla que se valida esperan.

## Cambiar un nombre solo cambia los metadatos {#renames-change-metadata-only}

Cambiar el nombre de un objeto del esquema no reescribe las filas almacenadas.
Las filas y las entradas de índice usan ID internos estables, y no contienen
nombres. Esto significa que cambiar un nombre solo cambia los metadatos.

Una tabla nueva recibe un ID corto en base62, que se asigna antes de que el DDL
haga commit. El cambio replicado lleva el ID asignado. Esto significa que todos
los nodos usan la misma identidad de tabla. Las tablas con ID anteriores de 24
caracteres siguen siendo válidas.

## Transacciones y cambios de esquema {#transactions-and-schema-changes}

Una transacción fija las versiones del esquema de las tablas y vistas que usa.
Si otra sesión cambia la definición de una de ellas antes de que termine la
transacción, la siguiente sentencia que la usa o el commit devuelve `CADB0502`.
Ejecuta la transacción otra vez desde `BEGIN`. Esto significa que una consulta
larga o una escritura larga ve un solo esquema coherente, y no mezcla una
estructura anterior con una nueva.

El DDL distribuido necesita más coordinación que el DDL en un solo nodo, y un
nodo atrasado puede devolver `CADB0503` durante un tiempo. A cambio, los
cambios de esquema son explícitos y recuperables.

## Páginas relacionadas {#related-pages}

- [Arquitectura](/docs/architecture), para la estructura general del sistema.
- [Almacenamiento](/docs/storage), para el mapeo a clave/valor.
- [WAL y recuperación](/docs/wal-recovery), para la reproducción del log y la
  durabilidad.
- [Modo clúster](/docs/cluster), para configurar los nodos.
