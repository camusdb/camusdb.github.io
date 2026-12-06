---
sidebar_position: 3.15
translation_source: c73975c227bc1094735545a850b939e3da700364
---

# Actividad de consultas

Cuando una consulta es lenta, necesitas ver qué se está ejecutando, y es posible
que necesites detenerla. CamusDB muestra las sentencias y las conexiones de
clientes que están activas ahora. También muestra las transacciones abiertas.
Puede cancelar una consulta de lectura en ejecución, y hacer rollback de una
transacción abierta que bloquea otro trabajo.

Estas sentencias son de nivel de servidor. No necesitan una base de datos
seleccionada, y no abren una transacción.

```camussql
SHOW QUERIES;
SHOW QUERIES LIKE '%FROM orders%';
SHOW CLUSTER QUERIES;

SHOW CONNECTIONS;
SHOW CLUSTER CONNECTIONS;

SHOW TRANSACTIONS;
SHOW CLUSTER TRANSACTIONS;

CANCEL QUERY 'b71a90e314-45';
KILL TRANSACTION 'b71a90e314-t1764000000000.3';
```

Usa `SHOW QUERIES` para encontrar una sentencia lenta y su id.
`SHOW CONNECTIONS` muestra las conexiones de clientes del nodo.
`SHOW TRANSACTIONS` muestra las transacciones explícitas que los clientes tienen
abiertas, también las que esperan entre sentencias. Las formas de clúster le
preguntan a cada miembro y fusionan las filas.

## Consultas en ejecución {#running-queries}

`SHOW QUERIES` devuelve una fila por cada sentencia que se está ejecutando en el
nodo, de la más antigua a la más nueva. La salida incluye la propia sentencia
`SHOW QUERIES`.

El resultado es ancho. En camus-cli, termina la sentencia con
[`\G`](/docs/camus-cli#vertical-output) para imprimir una columna en cada línea.

```camussql
SHOW QUERIES LIKE '%FROM orders%'\G
```

```text
*************************** 1. row ***************************
        query_id: b71a900b3a-672
            node: localhost:0
   connection_id: b71a900b3a-c305
  client_address: ::1
       transport: grpc-stream
       user_name: null
   database_name: 
  transaction_id: null
       isolation: null
            kind: show_queries
           phase: planning
      started_at: 2026-11-18T22:00:14.810Z
      elapsed_ms: 0.1583
   rows_returned: 0
     cancellable: True
cancel_requested: False
             sql: SHOW QUERIES LIKE '%FROM orders%'
           error: null
1 rows in set (00:00:00.0243941)
```

El patrón también coincide con el texto de la sentencia `SHOW QUERIES`. Esto
significa que su fila aparece en el resultado.

| Columna | Significado |
| --- | --- |
| `query_id` | El id para `CANCEL QUERY`. Es único en el clúster. |
| `node` | La dirección interna del clúster del nodo que ejecuta la sentencia. |
| `connection_id` | La conexión que llevó la sentencia, si la hay. |
| `client_address` | La dirección IP del cliente. |
| `transport` | `http`, `grpc`, `grpc-stream` o `embedded`. |
| `user_name` | El usuario autenticado, o `NULL` cuando la autenticación está desactivada. |
| `database_name` | La base de datos de contexto de la sentencia. |
| `transaction_id` | El handle de la transacción explícita, si la sentencia forma parte de una. |
| `isolation` | El nivel de aislamiento de la transacción que ejecuta la sentencia. Una sentencia en autocommit muestra el nivel de la transacción que CamusDB crea para ella. `NULL` para una sentencia de nivel de servidor, como `SHOW QUERIES`. |
| `kind` | El tipo de sentencia, como `select` o `create_table`. |
| `phase` | `planning` antes de que se lea la primera fila, y después `executing`. |
| `started_at` | La hora de inicio en UTC. |
| `elapsed_ms` | Cuánto tiempo lleva ejecutándose la sentencia. |
| `rows_returned` | Las filas que el cliente leyó hasta ahora. |
| `cancellable` | Si `CANCEL QUERY` puede detener la sentencia ahora. |
| `cancel_requested` | Si se pidió una cancelación. |
| `sql` | El texto de la sentencia. Los literales de credenciales se enmascaran, y la longitud está limitada. |
| `error` | `NULL` en las filas normales. Las formas de clúster lo usan cuando un nodo no respondió. |

Una sentencia que devuelve filas aparece en la lista hasta que termina su
cursor. Si un cliente lee lentamente, la consulta es visible, y `rows_returned`
crece a medida que el cliente lee filas.

## Conexiones de clientes {#client-connections}

`SHOW CONNECTIONS` devuelve una fila por cada conexión TCP o QUIC de un cliente
al nodo. Hace seguimiento de los puertos de clientes del nodo, incluido el
puerto gRPC. Las conexiones QUIC existen cuando `http3_enabled` está activado.
No se hace seguimiento del puerto interno que usan los nodos para comunicarse
entre sí.

```camussql
SHOW CONNECTIONS;
```

```text
┌─────────────────┬─────────────┬────────────────┬──────────┬────────┬───────────┬──────────────────────────┬──────────┬─────────┬──────────┬────────────────┬──────────────┬───────┐
│ connection_id   │ node        │ client_address │ protocol │ kind   │ user_name │ opened_at                │ age_ms   │ idle_ms │ requests │ active_queries │ open_streams │ error │
├─────────────────┼─────────────┼────────────────┼──────────┼────────┼───────────┼──────────────────────────┼──────────┼─────────┼──────────┼────────────────┼──────────────┼───────┤
│ b71a900b3a-c209 │ localhost:0 │ ::1            │ HTTP/2   │ client │ null      │ 2026-11-18T21:52:48.230Z │ 100.3253 │ 0       │ 11       │ 1              │ 8            │ null  │
└─────────────────┴─────────────┴────────────────┴──────────┴────────┴───────────┴──────────────────────────┴──────────┴─────────┴──────────┴────────────────┴──────────────┴───────┘
1 rows in set (00:00:00.0036435)
```

| Columna | Significado |
| --- | --- |
| `connection_id` | El id de la columna `connection_id` de `SHOW QUERIES`. |
| `node` | El nodo de la conexión. |
| `client_address` | La dirección IP del cliente. |
| `protocol` | `HTTP/1.1`, `HTTP/2` o `HTTP/3`. gRPC usa `HTTP/2`. `HTTP/3` aparece en el puerto HTTPS cuando `http3_enabled` está activado. |
| `kind` | `client`, o `peer` para otro nodo que llama a un endpoint interno. |
| `user_name` | El usuario de la última sentencia de la conexión. |
| `opened_at` | La hora UTC en que se aceptó la conexión. |
| `age_ms` | Cuánto tiempo lleva abierta la conexión. |
| `idle_ms` | El tiempo desde la última solicitud. `0` mientras se ejecuta una sentencia. |
| `requests` | Las solicitudes que se iniciaron en la conexión. |
| `active_queries` | Las sentencias que se están ejecutando ahora en la conexión. |
| `open_streams` | Streams de `BatchExecute` abiertos. |
| `error` | `NULL` en las filas normales. Las formas de clúster lo usan cuando un nodo no respondió. |

HTTP/2 puede llevar muchas llamadas concurrentes en una conexión. Esto significa
que un canal gRPC suele aparecer como una sola fila de conexión.

## Cancela una consulta {#cancel-a-query}

`CANCEL QUERY '<query_id>'` le pide a CamusDB que detenga una consulta en
ejecución. Puedes enviar la cancelación a cualquier nodo. El id identifica el
nodo dueño de la consulta, y la cancelación se reenvía a ese nodo. Con la API
HTTP, envía `CANCEL QUERY` a `/execute-sql-non-query`.

Las sentencias de lectura se pueden cancelar. Un `SELECT`, un `SHOW` o un
`EXPLAIN ANALYZE` se detiene en el siguiente límite entre filas. Después de que
una escritura o un cambio de esquema empieza a cambiar datos, continúa hasta su
commit o su rollback. Muestra `cancellable = false`.

El cliente de la sentencia cancelada recibe `CADB0554` (HTTP 409). Las filas que
leyó antes de la cancelación son filas reales.

Una cancelación surte efecto la próxima vez que la sentencia comprueba si se
canceló. Si el servidor ya escribió filas en el buffer de red, un cliente lento
puede recibir esas filas antes del error.

| Código | Significado |
| --- | --- |
| `CADB0551` | Ninguna consulta visible en ejecución tiene ese id. La consulta terminó, o el id es incorrecto. Una consulta de otro usuario también da este error. |
| `CADB0552` | La sentencia no se puede cancelar ahora. Por ejemplo, es una escritura, o todavía se está analizando. |
| `CADB0553` | El nodo que puede ser dueño de la consulta no respondió antes del timeout. La consulta puede seguir ejecutándose. |
| `CADB0554` | La sentencia cancelada devuelve este código a su cliente. |

## Transacciones abiertas {#open-transactions}

`SHOW TRANSACTIONS` devuelve una fila por cada transacción explícita abierta del
nodo, de la más antigua a la más nueva. Una transacción explícita es una que un
cliente inició con `BEGIN` y en la que todavía no hizo commit ni rollback. Una
transacción inactiva entre sentencias también aparece en la lista. La
transacción que CamusDB crea para una sentencia en autocommit no aparece.
`SHOW QUERIES` muestra esa sentencia.

| Columna | Significado |
| --- | --- |
| `transaction_id` | El id para `KILL TRANSACTION`. Su última parte es el handle que muestra la columna `transaction_id` de `SHOW QUERIES`. |
| `node` | El nodo de la transacción. |
| `database_name` | La base de datos en la que se inició la transacción. |
| `user_name` | El usuario que la inició, o `NULL` cuando la autenticación está desactivada. |
| `client_address` | La dirección IP del cliente al iniciarla. |
| `transport` | `http`, `grpc`, `grpc-stream` o `embedded`. |
| `isolation` | El nivel de aislamiento de la transacción. |
| `locking` | El modo de locking de la transacción. |
| `mode` | El modo de lectura/escritura de la transacción. |
| `started_at` | La hora UTC en que se inició la transacción. |
| `age_ms` | Cuánto tiempo lleva abierta la transacción. |
| `idle_ms` | Cuánto tiempo lleva esperando a su cliente desde su última sentencia. `0`, salvo que `state` sea `idle`. |
| `state` | `idle`, `running`, `finalizing` (en un commit o un rollback) o `killing` (terminada mientras se ejecuta una sentencia). |
| `query_id` | El id de `SHOW QUERIES` de una sentencia que se está ejecutando en ella ahora. |
| `last_sql` | La última sentencia que ejecutó. Los literales de credenciales se enmascaran, y la longitud está limitada. |
| `modified_keys` | El número de claves que escribió. Cada clave escrita tiene un lock hasta que termina la transacción. |
| `holds_ddl_lock` | `true` cuando su DDL tiene el lock de DDL de la base de datos (DDL transaccional). Las demás sentencias DDL de esa base de datos la esperan. |
| `error` | `NULL` en las filas normales. Las formas de clúster lo usan cuando un nodo no respondió. |

## Termina una transacción {#kill-a-transaction}

`KILL TRANSACTION '<transaction_id>'` hace rollback de una transacción abierta y
libera sus locks. Cuando la terminación tiene éxito, la transacción ya no
aparece en `SHOW TRANSACTIONS`.
Puedes enviar la terminación a cualquier nodo. El id identifica el nodo dueño de
la transacción y su proceso. Un id de antes de un reinicio no puede terminar una
transacción del nodo reiniciado.

El cliente de la transacción terminada recibe `CADB0565` en su siguiente
sentencia y en su `COMMIT`. Su `ROLLBACK` tiene éxito. El nodo escribe una línea
de advertencia en el log por cada terminación. La línea nombra la transacción y
el usuario que la terminó.

Si se está ejecutando una sentencia de la transacción, la terminación surte
efecto de inmediato: la transacción no ejecuta ninguna sentencia nueva, y no
puede hacer commit. El rollback empieza cuando termina esa sentencia. Una
lectura se detiene en su siguiente fila, y una escritura se detiene antes de su
siguiente escritura, las dos con `CADB0565`. Si la sentencia no termina dentro
de la mitad de `cluster_activity_peer_timeout_ms`, la terminación devuelve
`CADB0568`. En ese caso, la fila muestra `state = 'killing'`. Vuelve a enviar
la misma terminación para comprobar el rollback. La terminación también
devuelve `CADB0568` cuando el propio rollback tarda más que esa espera.

Si un `COMMIT` o un `ROLLBACK` de la transacción ya empezó, solo gana uno de los
dos. Una terminación que perdió frente a un commit devuelve `CADB0501`, y el
mensaje dice que la transacción hizo commit.

| Código | Significado |
| --- | --- |
| `CADB0565` | La transacción terminada devuelve este código a su cliente. |
| `CADB0566` | Ninguna transacción abierta visible tiene ese id. La transacción terminó, o el id es incorrecto. Una transacción de otro usuario también da este error. |
| `CADB0567` | El nodo que puede ser dueño de la transacción no respondió antes del timeout. La transacción puede estar abierta. |
| `CADB0568` | La terminación está en efecto, y el rollback todavía no terminó. Espera a una sentencia en ejecución, o está en curso. |
| `CADB0569` | La terminación está en efecto, pero el rollback falló. El nodo de almacenamiento libera los locks cuando expira la sesión de la transacción. |
| `CADB0501` | Ganó un commit o un rollback de la transacción, o todavía no se conoce el resultado de su último commit. |

## Vincula un ID {#bind-an-id}

Pasa un ID de consulta o de transacción como un parámetro de cadena vinculado,
por HTTP o gRPC. Las dos sentencias se pueden
[preparar](/docs/prepared-statements) y ejecutar con un ID distinto cada vez. Se
pueden ejecutar con un nombre de base de datos vacío.

```camussql
CANCEL QUERY @id;
KILL TRANSACTION @id;
```

Por ejemplo, envía este cuerpo al endpoint HTTP `/execute-sql-non-query`.

```json
{
  "databaseName": "",
  "sql": "KILL TRANSACTION @id",
  "parameters": {
    "@id": {"type": 3, "strValue": "b71a90e314-t1764000000000.3"}
  }
}
```

Un parámetro sin vincular, o un valor que no es una cadena, devuelve
`CADB0400`. Un ID de cadena desconocido devuelve `CADB0551` para una consulta, o
`CADB0566` para una transacción.

## Encuentra y termina una transacción que bloquea {#find-and-end-a-blocking-transaction}

Las escrituras en una tabla fallan con un error de conflicto o de lock, o un
cambio de esquema espera, y `SHOW QUERIES` no muestra ninguna sentencia que lo
explique. A menudo, una transacción inactiva tiene los locks.

1. Lista las transacciones abiertas del clúster.

   ```camussql
   SHOW CLUSTER TRANSACTIONS;
   ```

2. Busca una fila de esa base de datos con `state = 'idle'` y un `idle_ms`
   grande. Una transacción que bloquea tiene `modified_keys` mayor que `0`, o
   `holds_ddl_lock = true`. `last_sql` muestra lo que hizo. `user_name` y
   `client_address` muestran de quién es.

3. Termínala con `KILL TRANSACTION`.

   ```camussql
   KILL TRANSACTION 'b71a90e314-t1764000000000.3';
   ```

4. Reintenta la escritura bloqueada, y avísale al dueño del cliente.

Si no la terminas, el recolector de transacciones inactivas hace rollback de la
transacción después de `transaction_idle_timeout_ms` (5 minutos por defecto).

También puedes encontrar y terminar la transacción desde el
[dashboard del operador](/docs/operator-dashboard#view-activity).

## Visibilidad y permisos {#visibility-and-permissions}

Cuando la autenticación está desactivada, quien llama ve todas las filas, puede
cancelar cualquier consulta cancelable, y puede terminar cualquier transacción.

Con la autenticación activada, la visibilidad y el control dependen del rol del
usuario.

- Un superusuario ve todas las filas, puede cancelar cualquier consulta
  cancelable, y puede terminar cualquier transacción.
- Un usuario normal solo ve sus propias filas.
- Un usuario normal solo puede cancelar sus consultas y terminar sus
  transacciones.

Cancelar la consulta de otro usuario devuelve `CADB0551`, y terminar la
transacción de otro usuario devuelve `CADB0566`: los mismos errores que un id
desconocido. Esto significa que los ids no revelan la actividad de otros
usuarios.

## Formas de clúster {#cluster-forms}

Las formas `SHOW CLUSTER` le piden a cada miembro del clúster sus filas locales.
Si un nodo no responde antes de `cluster_activity_peer_timeout_ms`, da una fila
con `node` y `error` definidos, y las demás columnas son `NULL`. Esto significa
que un nodo inalcanzable no hace fallar la consulta de actividad.

Una solicitud de clúster contacta a todos los miembros. Un nodo admite como
máximo `cluster_activity_max_concurrent_fan_outs` solicitudes de clúster al
mismo tiempo (8 por defecto). Las demás solicitudes devuelven `CADB0558` y HTTP
503. Este límite protege las conexiones entre nodos del polling frecuente de los
dashboards.

En un nodo standalone, las formas de clúster devuelven las mismas filas que las
formas locales.

## Ajustes en tiempo de ejecución {#runtime-settings}

Los siguientes ajustes en tiempo de ejecución controlan la funcionalidad. Su
alcance es el nodo, y puedes cambiarlos con
[`SET CLUSTER SETTING`](/docs/runtime-cluster-settings).

| Ajuste | Valor por defecto | Propósito |
| --- | --- | --- |
| `query_activity_enabled` | `true` | Muestra en la lista las sentencias en ejecución y permite `CANCEL QUERY`. |
| `query_activity_max_sql_length` | `1024` | El número máximo de caracteres del texto de una sentencia en `SHOW QUERIES`. |
| `cluster_activity_peer_timeout_ms` | `2000` | La espera por otros nodos, para las formas de clúster y las cancelaciones reenviadas. Una terminación reenviada también lo usa, y una terminación espera la mitad de este valor a que termine su rollback. |
| `cluster_activity_max_concurrent_fan_outs` | `8` | Las solicitudes concurrentes de actividad del clúster que admite un nodo. `0` o menos desactiva el límite. |

```camussql
SET CLUSTER SETTING query_activity_max_sql_length = 4096;
SET CLUSTER SETTING cluster_activity_peer_timeout_ms = 5000;
```

Cuando `query_activity_enabled` está desactivado, las sentencias nuevas no
aparecen en la lista, y `CANCEL QUERY` no puede encontrarlas. Las sentencias que
ya aparecen salen de la lista cuando terminan. `SHOW CONNECTIONS` sigue
funcionando.

## Límites {#limits}

- Las API de filas tipadas, como `/query` y el servicio gRPC `CamusRows`, no
  aparecen en la lista. No envían texto SQL.
- Los scans que una [consulta distribuida](/docs/distributed-queries) ejecuta en
  otros nodos no aparecen en esos nodos. La sentencia del nodo coordinador sí
  aparece.
- Una transacción explícita inactiva entre sentencias no está en
  `SHOW QUERIES`. Está en `SHOW TRANSACTIONS`.
- Un error de conflicto no nombra la transacción que tiene el lock, y
  `SHOW TRANSACTIONS` no muestra las tablas sobre las que una transacción tiene
  locks. Usa los pasos de
  [Encuentra y termina una transacción que bloquea](#find-and-end-a-blocking-transaction).
- No existe una sentencia `KILL CONNECTION`.
