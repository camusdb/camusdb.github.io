---
title: Referencia de ajustes
description: Cada clave que acepta un nodo de CamusDB, con su valor por defecto, su tipo y si un cambio necesita un reinicio.
hide_table_of_contents: true
translation_source: 539e84c69128cfee5014aeb66d02789527109f8b
---

# Referencia de ajustes

Esta página lista los ajustes que lee un nodo de CamusDB, con el valor por
defecto y el tipo de cada uno. Cada
variable que lista [`SHOW VARIABLES`](/docs/show-variables) tiene una entrada aquí.
Usa esta página para buscar un valor que ves en esa salida, o para elegir un
valor antes de editar `config.yml`.

Para saber cómo escribir `config.yml`, en qué orden se aplican las capas de
configuración y cuáles son las opciones de la línea de comandos, consulta
[Configuración](/docs/configuration).

La mayoría de las claves son claves de primer nivel en `config.yml`. Dos mapas
anidados tienen sus propias tablas: [Claves de Kahuna](#kahuna-keys) y
[Claves de diagnóstico](#diagnostics-keys).


La columna **Cambio** indica cuándo se aplica un valor nuevo.

- **runtime**: puedes cambiar el valor con
  [`SET CLUSTER SETTING`](/docs/runtime-cluster-settings), y la siguiente
  sentencia o pasada en segundo plano lo usa.
- **restart**: edita `config.yml` y reinicia el nodo. `SET CLUSTER SETTING`
  devuelve un error para estas claves.

Algunas claves runtime no se aplican de inmediato. Sus filas y sus notas lo
indican.

La columna **Alcance** indica si los valores de los nodos deben coincidir.

- **cluster**: todos los nodos deben usar el mismo valor. Un cambio en tiempo de
  ejecución se aplica a todos los nodos.
- **node**: los nodos pueden usar valores diferentes, definidos en el
  `config.yml` de cada nodo. Sin embargo, un valor de `SET CLUSTER SETTING` se
  aplica a todos los nodos, y sobrescribe el archivo.

Los tamaños están en bytes y las duraciones en milisegundos, salvo que el nombre
de la clave indique otra cosa (`_seconds`, `_mb`).

## Identidad del nodo y membresía del clúster {#node-identity-and-cluster-membership}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `data_dir` | `$CAMUS_HOME/data` cuando `CAMUS_HOME` está definida. Si no, `$XDG_DATA_HOME/camusdb` o `~/.local/share/camusdb`, y `%LOCALAPPDATA%\camusdb` en Windows | ruta | restart | node | Dónde guarda sus datos el nodo. |
| `mode` | `standalone` | `standalone` o `cluster` | restart | node | `standalone` es un solo nodo. `cluster` es un nodo de un [clúster](/docs/cluster) de Raft. |
| `memory_profile` | `prod` | `prod` o `dev` | restart | node | Calcula el tamaño de las cachés de almacenamiento que dejas sin definir. Consulta [Perfil de memoria](/docs/configuration#memory-profile). |
| `node_name` | `""`, y después el nombre de la máquina en modo clúster | string | restart | node | El nombre de este nodo en el clúster. |
| `raft_node_id` | `1` | int | restart | node | El ID numérico del nodo en Raft. Debe ser mayor que `0`. |
| `raft_host` | `localhost` | string | restart | node | El nombre de host del endpoint de Raft de este nodo. |
| `raft_port` | `7070` | puerto | restart | node | El puerto para el tráfico de Raft entre nodos. |
| `initial_partitions` | `1` en modo standalone, `3` en modo clúster | int | restart | cluster | El número inicial de particiones del pool de hash, que se fija en el primer arranque. Los valores posteriores se ignoran con una advertencia. Debe ser al menos `1`. |
| `peers` | `[]` | lista de `host:port` | restart | node | Los endpoints de Raft de los otros nodos, o los nodos semilla cuando `join_existing` está activado. |
| `http_peers` | `[]` | lista de `host:port` | restart | node | La dirección HTTP de cada par, en el mismo orden que `peers`. Las dos listas deben tener la misma longitud. |
| `join_existing` | `false` | bool | restart | node | Se une a un clúster en ejecución como un miembro nuevo, con `peers` como lista de semillas. Solo en modo clúster. |
| `pitr_bootstrap_from` | sin definir | ID de backup | restart | node | Inicializa con este backup un nodo que se une, antes de que se una. Necesita `join_existing` y `kahuna.backup_dir`. Consulta [Backup y restauración](/docs/backup-and-restore#seed-a-joining-node-from-a-backup). |
| `pitr_bootstrap_target_time_ms` | `0` | tiempo Unix, ms | restart | node | El punto en el tiempo con el que se inicializa el nodo. `0` es el último punto que cubre la cadena. Necesita `pitr_bootstrap_from`. |
| `schema_ack_wait_timeout_ms` | `30000` | ms | restart | node | Cuánto tiempo espera una sentencia DDL a que los nodos activos acusen recibo de la versión anterior del esquema. Consulta [Cambios de esquema distribuidos](/docs/distributed-schema). |
| `schema_ack_live_node_lease_ms` | `30000` | ms | restart | node | Cuánto tiempo después de su último contacto un nodo cuenta como activo para esa espera. `-1` espera a todos los nodos configurados. |
| `schema_freshness_check_interval_ms` | `10000` | ms | restart | node | Cada cuánto un nodo del clúster compara el esquema de cada base de datos abierta con su checkpoint durable, y vuelve a cargar el esquema cuando está atrasado. |
| `unhosted_control_log_probe_interval_ms` | `250` | ms | restart | node | Cada cuánto un nodo hace un probe del checkpoint de un log de control (de esquema o de ajustes del clúster) cuya partición de Raft no aloja. Esto importa cuando `kahuna.replication_factor` es menor que el número de nodos. `0` o menos desactiva el probe. |
| `coordinator_job_sweep_interval_ms` | `10000` | ms | restart | node | Cada cuánto el líder del esquema de cada base de datos abierta termina un cambio de esquema por etapas cuyo ejecutor se detuvo, por ejemplo un `CREATE INDEX`. Un intento fallido se reintenta con un backoff que se duplica cada vez. Esto se aplica en modo standalone y en modo clúster. `0` o menos desactiva el barrido. |
| `registry_generation_lease_ms` | `250` | ms | restart | cluster | Cuánto tiempo confía un nodo del clúster en los nombres de bases de datos que tiene en caché. `DROP DATABASE` y `RENAME DATABASE` esperan a que pase un lease antes de terminar. `0` desactiva la caché. Se ignora en modo standalone. |
| `database_idle_eviction_ms` | `900000` | ms | restart | node | El tiempo de inactividad después del cual este nodo cierra una base de datos sin uso y libera su memoria. Con `0` o menos, la base de datos no se cierra. |
| `extension_assemblies` | `[]` | lista de rutas | restart | node | Las DLL de [extensiones de C#](/docs/csharp-extensions) que se cargan con las comprobaciones de ensamblados seguros. |
| `unsafe_extension_assemblies` | `[]` | lista de rutas | restart | node | Las DLL de extensiones revisadas que omiten las comprobaciones de ensamblados seguros. |

## Funciones y triggers inline de C# {#inline-c-functions-and-triggers}

Todas las claves de abajo necesitan un reinicio, excepto `max_inline_definitions_per_user_per_minute`. Consulta las [definiciones inline de C#](/docs/csharp-extensions#inline-functions).

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
| --- | --- | --- | --- | --- | --- |
| `inline_functions_enabled` | `false` | bool | restart | cluster | Permite `CREATE FUNCTION`. Desactivarlo no detiene las funciones existentes. |
| `inline_triggers_enabled` | `false` | bool | restart | cluster | Permite `CREATE TRIGGER ... LANGUAGE csharp`. Desactivarlo no detiene los triggers existentes. |
| `inline_function_call_timeout_ms` | `1000` | ms | restart | cluster | El presupuesto de tiempo de cada llamada a una función o ejecución de un trigger, sin contar el SQL anidado del trigger. Cero o menos lo desactiva. |
| `inline_function_allocation_limit_bytes` | `16777216` (16 MiB) | bytes | restart | cluster | La memoria administrada que puede asignar cada llamada o ejecución, sin contar el SQL anidado. Cero o menos lo desactiva. |
| `inline_function_array_limit` | `1048576` | elementos | restart | cluster | El número máximo de elementos en `new T[n]`. Cero o menos lo desactiva. Las demás asignaciones usan el presupuesto de memoria en cualquier caso. |
| `inline_function_source_limit_bytes` | `65536` | bytes UTF-8 | restart | cluster | El tamaño máximo del cuerpo del código fuente. Debe ser positivo. |
| `inline_function_compile_timeout_ms` | `10000` | ms | restart | node | El plazo de compilación, incluida la espera por un slot de compilación. Debe ser positivo. |
| `inline_function_compile_concurrency` | `2` | int | restart | node | Las compilaciones inline concurrentes en este nodo. Debe ser positivo. |
| `max_inline_functions_per_database` | `256` | int | restart | cluster | El número máximo de funciones inline en una base de datos. Cero o menos lo desactiva. |
| `max_inline_definitions_per_user_per_minute` | `60` | sentencias | runtime | cluster | Las sentencias inline `CREATE [OR REPLACE] FUNCTION` y `CREATE TRIGGER ... LANGUAGE csharp` que un usuario que no es superusuario puede ejecutar por minuto en un nodo. La siguiente devuelve `CADB0848`. Cero o menos lo desactiva. Consulta el [rate limit de compilación](/docs/csharp-extensions#compile-rate-limit). |

## Red, TLS y protocolos de cliente {#network-tls-and-client-protocols}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `http_port` | `5095` | puerto | restart | node | El puerto de la [API HTTP](/docs/http-api). |
| `https_port` | `7141` | puerto | restart | node | El puerto HTTPS. Está abierto si `https_certificate` está definido. |
| `https_certificate` | `""` | ruta | restart | node | El certificado PFX para el puerto HTTPS. Si está vacío, no hay HTTPS. |
| `http3_enabled` | `false` | bool | restart | node | También sirve HTTP/3 en el puerto HTTPS. Consulta [HTTP/3](/docs/configuration#http3-on-the-https-port). |
| `grpc_enabled` | `true` | bool | restart | node | Abre la [API gRPC](/docs/grpc-api) para los clientes. |
| `grpc_port` | `5096` | puerto | restart | node | El puerto de la API gRPC. |
| `grpc_certificate` | `""` | ruta | restart | node | El certificado PFX para el puerto gRPC. Si está vacío, se usa `raft_certificate`. |
| `grpc_tls_enabled` | `true` | bool | restart | node | Con `false`, gRPC se sirve como h2c sin cifrar, aunque haya un certificado definido. |
| `grpc_batch_max_in_flight` | `64` | int | runtime | node | Las operaciones que un stream de `BatchExecute` puede ejecutar a la vez antes de aplicar contrapresión (*backpressure*). |
| `raft_certificate` | `""` | ruta | restart | node | El certificado PFX para el puerto de Raft en modo clúster. |
| `raft_mutual_tls_enabled` | `false` | bool | restart | node | En modo clúster, cada par debe presentar un certificado de cliente cuya cadena llegue a `raft_peer_ca`. Necesita `raft_certificate` y `raft_peer_ca`. |
| `raft_peer_ca` | `""` | ruta | restart | node | El archivo PEM con la CA a la que debe llegar la cadena de los certificados de los pares. Usa una CA que firme solo los certificados de los nodos de este clúster. Cualquier certificado que haya firmado se acepta como par de confianza. |
| `peer_tls_enabled` | `false` | bool | restart | node | Se conecta a los endpoints HTTP de los pares por HTTPS. Consulta [Transporte entre pares del clúster](/docs/configuration#cluster-peer-transport). |
| `require_tls_when_auth_enabled` | `true` | bool | runtime | node | Con la autenticación activada, una solicitud sin cifrar desde otro host devuelve `CADB0519`. Las solicitudes desde loopback se permiten. |
| `sql_routing_advice_enabled` | `true` | bool | restart | node | Agrega [recomendaciones de enrutamiento](/docs/sql-routing-advice) a las respuestas para los clientes que las piden. |
| `sql_routing_advice_ttl_ms` | `5000` | ms | restart | node | La antigüedad máxima con la que un cliente puede reutilizar una ruta anunciada. De `1` a `600000`. |

## Autenticación y sesiones {#authentication-and-sessions}

La autenticación se activa con `CAMUSDB_AUTH_ENABLED`, y sus secretos vienen
solo del entorno. Consulta [Autenticación y autorización](/docs/sql-authentication).

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `password_hash_iterations` | `600000` | int | restart | cluster | Las iteraciones de PBKDF2-HMAC-SHA256 para los hashes de contraseñas nuevos. Los hashes existentes conservan el número guardado. |
| `login_kdf_max_concurrency` | `8` | int | restart | node | Las comprobaciones de contraseñas que pueden ejecutarse a la vez. Las demás esperan en una cola. |
| `login_max_attempts_per_minute` | `20` | int | restart | node | Los intentos de inicio de sesión por cuenta y dirección de origen en un minuto móvil. |
| `login_max_attempts_per_source_per_minute` | `200` | int | restart | node | Los intentos de inicio de sesión por dirección de origen en un minuto móvil, entre todas las cuentas. |
| `login_rate_limit_max_entries` | `100000` | int | restart | node | Las claves de las que hace seguimiento cada rate limiter de inicio de sesión. Cuando el mapa por origen está lleno, los inicios de sesión fallan. Cuando el mapa por cuenta está lleno, no se hace seguimiento de las cuentas nuevas, pero se aplica el límite por origen. |
| `access_token_ttl` | `900000` | ms | restart | cluster | La vida útil absoluta de un token de acceso. |
| `authentication_cache_ttl` | `1000` | ms | restart | node | Cuánto tiempo confía un nodo en un token o en una comprobación de privilegios en caché. `0` desactiva la caché. |
| `authentication_cache_max_entries` | `10000` | int | restart | node | El límite de tamaño de la caché de autenticación de cada nodo. |
| `session_reaper_interval_ms` | `300000` | ms | restart | node | Cada cuánto se eliminan los registros de sesiones expiradas. `0` o menos desactiva el barrido. |
| `expired_session_retention_ms` | `300000` | ms | restart | cluster | Cuánto tiempo se conserva un registro de sesión después de que expira. Esto permite que un stream de larga duración distinga una expiración de una revocación. |

Las cinco claves de abajo vienen solo de variables de entorno. `config.yml` no
las acepta. [`SHOW VARIABLES`](/docs/show-variables) las lista con el origen
`env` cuando la variable está definida, y oculta los tres secretos.

| Clave | Variable de entorno | Tipo | Cambio | Alcance | Descripción |
|-----|----------------------|------|--------|-------|-------------|
| `authentication_enabled` | `CAMUSDB_AUTH_ENABLED` | bool | restart | cluster | `true` activa la autenticación. Cada solicitud necesita un token válido, y cada sentencia comprueba privilegios. Cualquier otro valor, o ningún valor, desactiva la autenticación. |
| `access_token_server_key` | `CAMUSDB_AUTH_TOKEN_KEY` | secreto | restart | cluster | La clave que calcula el hash (HMAC) del secreto de cada token de acceso antes de que el catálogo de sesiones lo guarde. Esto significa que una copia del catálogo no da tokens que se puedan usar. Obligatoria mientras la autenticación está activada. Al menos 32 bytes. Todos los nodos necesitan el mismo valor. |
| `bootstrap_superuser` | `CAMUSDB_BOOTSTRAP_USER` | string | restart | node | El nombre del primer superusuario. CamusDB lo crea en el primer arranque con autenticación, cuando todavía no existe ningún usuario. Un usuario creado con la autenticación desactivada cuenta. Después, el valor se ignora, y no se escribe ninguna advertencia en el log. |
| `bootstrap_superuser_password` | `CAMUSDB_BOOTSTRAP_PASSWORD` | secreto | restart | node | La contraseña del superusuario inicial. Se usa una vez, y no se guarda en texto plano. |
| `node_secret` | `CAMUSDB_NODE_SECRET` | secreto | restart | node | El secreto compartido para las rutas de reenvío entre nodos mientras la autenticación está activada. Si no está definido, esas rutas devuelven un error en un nodo del clúster. Al menos 32 bytes cuando está definido. Todos los nodos necesitan el mismo valor. |

## Transacciones y locking {#transactions-and-locking}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `default_isolation_level` | `serializable` | `serializable` o `read_committed` | runtime | cluster | El nivel de aislamiento de una transacción que no define uno. Consulta [Transacciones y aislamiento](/docs/serializable-transactions). |
| `default_transaction_locking` | `pessimistic` | `pessimistic` o `optimistic` | runtime | cluster | El modo de locking de una transacción que no define uno. |
| `default_read_validation` | `none` | `none` o `track_and_validate` | runtime | cluster | La validación del conjunto de lecturas de una transacción que no define una. Consulta [Funcionamiento interno de las transacciones y los locks](/docs/transactions-locking-internals). |
| `default_decision_durability` | `best_effort` | `best_effort` o `durable` | runtime | cluster | La durabilidad de la decisión de commit de una transacción que no define una. Consulta [Funcionamiento interno de las transacciones y los locks](/docs/transactions-locking-internals). |
| `default_transaction_priority` | `normal` | `background`, `low`, `normal`, `high`, `critical` | runtime | cluster | La prioridad de una transacción que no define una. Solo la usa la compuerta de admisión, y la compuerta está desactivada mientras `kahuna.max_concurrent_sessions` es `0`. Consulta [Prioridad de las transacciones](/docs/transaction-priority). |
| `transaction_admission_wait_ms` | `0` | ms | runtime | cluster | Cuánto tiempo espera una transacción en la cola de la compuerta de admisión antes de ser rechazada. `0` usa `kahuna.default_admission_wait_ms`. |
| `range_lock_expires_ms` | `150000` | ms | runtime | cluster | El lease inicial de un lock de rango. El coordinador lo renueva mientras la transacción está viva. Debe ser al menos el doble de `kahuna.collection_interval_ms`. `0` o menos desactiva la expiración. |
| `max_serializable_transaction_lifetime_ms` | `3600000` | ms | runtime | cluster | El tiempo máximo que puede ejecutarse una transacción serializable. |
| `transactional_ddl_enabled` | `true` | bool | runtime | cluster | Hace que los cambios de esquema compatibles hagan commit y rollback con una transacción explícita. Consulta [Cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes). |
| `transactional_ddl_resolve_after_ms` | `30000` | ms | runtime | node | La antigüedad a partir de la cual el líder del esquema puede resolver un cambio de esquema pendiente después de un commit interrumpido. Con `0`, el cambio se puede resolver en la siguiente pasada de recuperación. |
| `transaction_finalize_retry_budget_ms` | `15000` | ms | runtime | cluster | Cuánto tiempo reintenta `COMMIT` o `ROLLBACK` mientras el resultado todavía no se conoce. Al menos `2000`, o `0` o menos para desactivar los reintentos. |
| `sequence_retry_budget_ms` | `10000` | ms | runtime | cluster | Cuánto tiempo reintenta una llamada a un contador interno de ID (ID de base de datos, ID de tabla) mientras el almacenamiento pide un reintento. |
| `transaction_idle_timeout_ms` | `300000` | ms | runtime | cluster | Cuánto tiempo puede esperar una transacción explícita a su cliente después de `BEGIN` o después de que termina una sentencia. `0` o menos desactiva el rollback por inactividad. Consulta [Timeout por inactividad](/docs/transaction-limits#idle-timeout). |
| `transaction_reaper_interval_ms` | `30000` | ms | runtime | node | Cada cuánto el reaper busca transacciones inactivas. |
| `abandoned_transaction_release_after_ms` | `0` | ms | runtime | cluster | La antigüedad a partir de la cual un rollback de una transacción que el coordinador ya no conoce libera sus locks y sus escrituras preparadas restantes. Con `0`, el valor se calcula como el mayor entre `kahuna.max_transaction_timeout_ms` y `max_serializable_transaction_lifetime_ms`, más 30 segundos. Un valor negativo desactiva la liberación. Un valor positivo debe ser al menos `max_serializable_transaction_lifetime_ms`. |
| `lock_escalation_threshold` | `1000` | int | runtime | cluster | El número de locks compartidos puntuales en un bucket de una tabla o de un índice a partir del cual una transacción serializable de lectura y escritura toma un solo lock compartido sobre el bucket. |
| `optimistic_intent_wait_ms` | `100` | ms | runtime | cluster | Cuánto tiempo espera una lectura optimista de una fila a la escritura sin commit de otra transacción antes de leer el valor con commit confirmado que hay debajo. `0` desactiva la espera, y Kahuna la limita a `1000`. |
| `serializable_optimistic_point_locks` | `false` | bool | runtime | cluster | Las lecturas optimistas Serializable de una sola clave usan validación. `true` restablece los locks compartidos puntuales. Los scans conservan los locks de rango. Consulta [Estrategia de locking](/docs/serializable-transactions#pessimistic-and-optimistic-locking). |
| `transaction_read_reuse_enabled` | `true` | bool | runtime | node | Permite que un `UPDATE` o un `DELETE` optimista Serializable reutilice una lectura anterior por clave cuando la transacción valida las lecturas puntuales en el commit. Con `false`, la escritura vuelve a leer la fila. |
| `lock_wait_deadline_ms` | `500` | ms | runtime | cluster | El tiempo máximo que puede esperar la adquisición de un lock a un lock en conflicto. Consulta [Esperas por locks de fila](/docs/serializable-transactions#row-lock-waits). |
| `replication_wait_deadline_ms` | `5000` | ms | runtime | cluster | El tiempo máximo que un lock o una escritura espera por una clave cuyo valor se está replicando, o cuyo escritor anterior hizo commit pero todavía no se asentó. Esta espera no es un conflicto de locks, y su presupuesto es independiente de `lock_wait_deadline_ms`. Después del presupuesto, la sentencia devuelve un error reintentable. Debe ser mayor que `0`. |
| `max_mutations_per_transaction` | `20000` | int | runtime | cluster | El número de escrituras de filas y de entradas de índice que puede hacer una transacción. `0` o menos desactiva el límite. |
| `key_range_sharding` | `false` | bool | restart | cluster | El modo de enrutamiento, que se fija al crear el clúster. Un nodo que no lo define usa el modo guardado. Un nodo con un valor explícito diferente no arranca. Consulta [Sharding por rangos de claves](/docs/configuration#key-range-sharding-and-range-splits). |

## Límites de recursos de las solicitudes {#request-resource-limits}

Estos ajustes en tiempo de ejecución limitan el trabajo y el estado de un nodo.
Un valor de `0` o menos desactiva el límite.

| Clave | Valor por defecto | Unidad | Cambio | Alcance | Significado |
| --- | --- | --- | --- | --- | --- |
| `statement_timeout_ms` | `0` | ms | runtime | cluster | El tiempo máximo que puede ejecutarse una sentencia SQL. Una sentencia que supera el límite devuelve `CADB0562`. Un commit no se detiene. `0` significa sin límite. |
| `max_statement_bytes` | `8388608` (8 MiB) | bytes UTF-8 | runtime | node | El tamaño máximo del texto SQL antes de analizarlo. Un texto más grande devuelve `CADB0557`, HTTP 413. Los valores de los parámetros vinculados no cuentan. |
| `max_buffered_result_rows` | `1000000` | filas | runtime | node | Las filas de una respuesta en búfer. Más filas devuelven `CADB0556`. |
| `max_buffered_result_bytes` | `268435456` (256 MiB) | bytes estimados | runtime | node | La estimación de memoria de una respuesta en búfer. Una estimación mayor devuelve `CADB0556`. |
| `max_open_explicit_transactions` | `10000` | transacciones | runtime | node | Las transacciones explícitas abiertas por nodo. Un `BEGIN` que supera el límite devuelve `CADB0558`, HTTP 503. El autocommit no cuenta. |
| `max_client_connections` | `10000` | conexiones | runtime | node | Las conexiones de clientes abiertas, por REST o gRPC. Una conexión que supera el límite se cierra antes de leer una solicitud. Las conexiones de Raft no cuentan. |
| `max_databases` | `10000` | bases de datos | runtime | cluster | Las bases de datos del registro. Una base de datos o una rama nueva que supera el límite devuelve `CADB0408`. Esto incluye un `RELINK`. |
| `cluster_activity_max_concurrent_fan_outs` | `8` | solicitudes | runtime | node | Las solicitudes concurrentes de `SHOW CLUSTER QUERIES` / `SHOW CLUSTER CONNECTIONS`. Más solicitudes devuelven `CADB0558`. |

Los resultados en búfer se comprueban antes del commit. Esto significa que una
sentencia que supera un límite hace rollback. La estimación de bytes incluye el
overhead en memoria y cuenta las cadenas a dos bytes por carácter. No es el
tamaño del payload JSON. Las lecturas en streaming normales no están sujetas a
estos límites de resultados. Sin embargo, las escrituras con `RETURNING` y las
lecturas que toman locks guardan sus resultados en búfer antes de un autocommit.
También pueden llegar a estos límites en un endpoint de streaming.

Bajar el límite de conexiones no cierra las conexiones existentes. El slot de
una transacción se libera cuando la transacción termina, o cuando su `BEGIN`
falla. El límite de bases de datos se comprueba con la vista del registro del
nodo que ejecuta la sentencia. Varias creaciones concurrentes en nodos
diferentes pueden superarlo durante poco tiempo. Esto significa que no es una
cuota global estricta.

Las sentencias preparadas también tienen el límite separado
`max_prepared_statement_bytes`. Para recomendaciones de operación, consulta
[límites de las transacciones](/docs/transaction-limits) y
[actividad de consultas](/docs/query-activity).

### Timeout de las sentencias {#statement-timeout}

Usa `statement_timeout_ms` para limitar el tiempo de ejecución de una sentencia
SQL, incluida una consulta que hace un scan de muchas filas para devolver un
resultado pequeño.

```camussql
SET CLUSTER SETTING statement_timeout_ms = 30000;
```

El ajuste se aplica en todo el clúster, a partir de la siguiente sentencia. El
valor por defecto es `0`, que deja el timeout desactivado. Cada reintento
automático de una sentencia Serializable en autocommit recibe un plazo nuevo.

Una sentencia que llega al timeout devuelve `CADB0562`. Una sentencia en
autocommit hace rollback. Si la sentencia formaba parte de una transacción
explícita, haz rollback de esa transacción antes de reintentar. El timeout cubre
las lecturas y las escrituras, incluida la carga de la consulta en
`CREATE TABLE ... AS SELECT`. Los commits y el DDL de esquema, como el backfill
de un índice, pueden ejecutarse más allá del plazo.

## Sentencias preparadas {#prepared-statements}

Consulta [Sentencias preparadas](/docs/prepared-statements).

Ten en cuenta que, en la versión actual, un valor de `SET CLUSTER SETTING` no
llega al registro de sentencias preparadas de REST, tampoco después de un
reinicio. `SHOW VARIABLES` muestra el valor nuevo, pero las preparaciones de
REST usan el valor de `config.yml`. Define las claves `rest_*`,
`prepared_statement_*` y `max_prepared_statement_bytes` en `config.yml`. Las dos
claves de gRPC se aplican de inmediato.

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `prepared_statement_idle_timeout_ms` | `600000` | ms | runtime | node | Una sentencia preparada de REST que no se usa durante este tiempo se descarta. Con `0`, solo se descarta cuando se cierra. |
| `prepared_statement_sweep_interval_ms` | `60000` | ms | runtime | node | El intervalo del barrido de sentencias preparadas de REST. |
| `max_prepared_statement_bytes` | `65536` | bytes | runtime | node | El texto de sentencia más grande que se puede preparar por REST. Una preparación por gRPC usa `max_statement_bytes`. `0` significa sin límite. |
| `rest_max_prepared_statements` | `8192` | int | runtime | node | Las sentencias preparadas de REST en este nodo, entre todos los principals. `0` significa sin límite. |
| `rest_max_prepared_statements_per_principal` | `512` | int | runtime | node | Las sentencias preparadas de REST que puede tener un principal. `0` significa sin límite. |
| `rest_max_prepared_statement_bytes` | `67108864` | bytes | runtime | node | El texto total de las sentencias preparadas de REST en este nodo. `0` significa sin límite. |
| `rest_max_prepared_statement_bytes_per_principal` | `8388608` | bytes | runtime | node | El texto de sentencias preparadas de REST que puede tener un principal. `0` significa sin límite. |
| `grpc_max_prepared_statements_per_stream` | `512` | int | runtime | node | Las sentencias preparadas que puede tener un stream de `BatchExecute` de gRPC. `0` significa sin límite. |
| `grpc_max_prepared_statement_bytes_per_stream` | `8388608` | bytes | runtime | node | El texto de sentencias preparadas que puede tener un stream de gRPC. `0` significa sin límite. |

## Planificación de consultas y estadísticas {#query-planning-and-statistics}

Consulta [Planificación de consultas](/docs/query-planning) y
[`SHOW STATISTICS`](/docs/show-statistics).

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `cost_based_access_path_enabled` | `true` | bool | runtime | cluster | Elige entre índices y un scan completo según el costo, en las tablas analizadas. |
| `cost_based_join_order_enabled` | `true` | bool | runtime | cluster | Elige el orden de los joins según el costo. |
| `net_weight` | `0.01` | double | runtime | cluster | El costo para el planificador de cada byte que se lee de otro nodo. `0` desactiva el costo de red. |
| `stats_flush_interval_ms` | `5000` | ms | runtime | cluster | El intervalo mínimo entre escrituras de las estadísticas en memoria de una tabla al almacenamiento. `0` escribe después de cada cambio. `-1` desactiva la escritura en segundo plano. |
| `stats_analyze_sample_rows` | `100000` | filas | runtime | cluster | Las filas que lee un `ANALYZE` manual, las primeras en el orden de almacenamiento. `0` lee todas las filas. |
| `stats_histogram_buckets` | `100` | int | runtime | cluster | Los buckets del histograma por columna. Debe ser al menos `1`. |
| `stats_top_values` | `100` | int | runtime | cluster | Los valores más comunes que se guardan por columna. `0` los desactiva. |
| `stats_analyze_max_columns` | `32` | int | runtime | cluster | Las columnas por tabla que recopila `ANALYZE`. La primera columna de cada índice siempre se recopila. |
| `stats_plan_time_lookup_max_rows` | `2000` | filas | runtime | node | La tabla pequeña más grande cuyas filas filtradas lee el planificador de joins mientras planifica. `0` desactiva esta búsqueda. |
| `plan_cache_enabled` | `false` | bool | runtime | node | Guarda en caché las decisiones de camino de acceso y de orden de joins por forma de consulta. |
| `plan_cache_max_entries` | `512` | int | runtime | node | El límite de tamaño de la caché de planes. |
| `bound_query_cache_enabled` | `true` | bool | runtime | node | Reutiliza la resolución de nombres del texto de `SELECT` en caché entre ejecuciones. |

## ANALYZE automático {#automatic-analyze}

Consulta [ANALYZE automático](/docs/automatic-analyze).

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `auto_analyze_enabled` | `true` | bool | runtime | cluster | Actualiza las estadísticas en segundo plano. |
| `auto_analyze_check_interval_ms` | `60000` | ms | runtime | cluster | Cada cuánto el líder busca tablas desactualizadas. `0` o menos desactiva el ciclo. |
| `auto_analyze_fraction_stale_rows` | `0.20` | double | runtime | cluster | Una tabla está desactualizada cuando sus cambios desde el último `ANALYZE` llegan a esta fracción de sus filas, más `auto_analyze_min_stale_rows`. |
| `auto_analyze_min_stale_rows` | `500` | filas | runtime | cluster | El mínimo de cambios antes de que una tabla pueda estar desactualizada. |
| `auto_analyze_max_concurrent` | `1` | int | runtime | node | El número de análisis en segundo plano que pueden ejecutarse a la vez en este nodo. |
| `auto_analyze_max_rows_per_second` | `50000` | filas/s | runtime | cluster | El rate limit del scan. `0` o menos quita el límite. |
| `auto_analyze_histogram_sample_rows` | `10000` | filas | runtime | cluster | El tamaño de la muestra por columna para los histogramas en segundo plano. |
| `auto_analyze_hll_precision` | `11` | int | runtime | cluster | La precisión del sketch de conteo de valores distintos. De `4` a `16`. |
| `auto_analyze_load_pause_threshold` | `16` | int | runtime | node | Pausa el análisis en segundo plano mientras el nodo tiene más transacciones explícitas y solicitudes HTTP o gRPC en curso que este número. `0` o menos desactiva la pausa. |
| `auto_analyze_ownership_check_rows` | `1000` | filas | runtime | cluster | Las filas que recorre el scan entre las comprobaciones de liderazgo perdido y de carga en primer plano. |

## Ejecución de consultas {#query-execution}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `max_query_parallelism` | `1` | int | runtime | node | Los workers que puede usar un scan completo de una tabla. Con `1`, el scan es secuencial. Más workers usan más memoria, y no cambian los resultados ni el orden de las filas. |
| `index_scan_fetch_batch_size` | `64` | filas | runtime | node | Los ID de fila que reúne un scan de un índice que no es de cobertura antes de obtener las filas en un solo batch. |
| `distributed_query_execution` | `false` | bool | restart | cluster | Divide los scans elegibles de tablas con sharding por rangos de claves en fragmentos por rango. Consulta [Consultas distribuidas](/docs/distributed-queries). |
| `broadcast_join_max_build_rows` | `10000` | filas | runtime | node | El lado de construcción más grande de un hash join que se puede enviar a fragmentos remotos. `0` desactiva los broadcast joins. |
| `hash_join_max_build_rows` | `1000000` | filas | runtime | node | Con el spill desactivado, un hash join cuyo lado de construcción tiene más filas que este valor se ejecuta como un nested loop join. |
| `hash_join_max_build_bytes` | `1073741824` | bytes estimados | runtime | node | Con el spill desactivado, un hash join cuyo lado de construcción supera esta estimación se ejecuta como un nested loop join. `0` o menos lo desactiva. |
| `max_recursive_cte_iterations` | `10000` | pasos | runtime | cluster | Los pasos recursivos que producen filas en cada ejecución de una CTE. `0` desactiva el límite. Más pasos devuelven `CADB0560`. |
| `max_recursive_cte_rows` | `10000000` | filas | runtime | cluster | El total de filas en cada ejecución de una CTE recursiva, incluidas las filas iniciales. `0` desactiva el límite. Consulta [CTE recursivas](/docs/sql-queries#recursive-ctes). |
| `max_table_function_rows` | `5000000` | filas | runtime | cluster | El número máximo de filas que produce una lectura de una función en FROM, antes del filtrado. `0` o menos lo desactiva. Consulta los [límites de las funciones de tabla](/docs/functions-set-returning#row-limit). |
| `regex_match_timeout_ms` | `250` | ms | runtime | node | El tiempo límite de una coincidencia de [regex](/docs/functions-regex). |
| `slot_backed_decode` | `true` | bool | runtime | node | Un modo interno de decodificación de filas. Conserva el valor por defecto. |
| `borrowed_decode` | `adaptive` | `adaptive`, `force_eager`, `force_borrowed` | runtime | node | Una política interna de decodificación zero-copy. Conserva el valor por defecto. |

## Spill a disco {#spill-to-disk}

Consulta [Spill a disco](/docs/spill-to-disk).

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `spill_enabled` | `true` | bool | runtime | node | Permite que los operadores grandes, como los ordenamientos y los joins, escriban en archivos temporales. |
| `spill_threshold_rows` | `500000` | filas | runtime | node | Las filas en memoria de un operador antes de que haga spill. Debe ser mayor que `0`. |
| `spill_threshold_bytes` | `268435456` | bytes | runtime | node | Los bytes en memoria de un operador antes de que haga spill. El operador hace spill con el primer límite al que llega. |
| `spill_merge_fan_in` | `16` | int | runtime | node | Los archivos de spill que se combinan en una pasada. Debe ser mayor que `0`. |
| `spill_max_frame_bytes` | `268435456` | bytes | runtime | node | El registro más grande que puede declarar un archivo de spill. Una longitud mayor se trata como corrupción. |
| `spill_max_total_bytes` | `8589934592` | bytes | runtime | node | El tamaño total de todos los archivos de spill en este nodo. Una sentencia que lo superaría falla. |

`SHOW VARIABLES` también lista `force_spill_threshold_rows`, con el valor
`null`. Es un hook de pruebas que hace que los operadores hagan spill con
entradas pequeñas. Ninguna capa de configuración lo define, y no es para uso en
producción.

## Cachés {#caches}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `sql_parser_cache_ttl_seconds` | `300` | segundos | runtime | node | El tiempo de inactividad después del cual una sentencia analizada se quita de la caché. `0` desactiva la caché. |
| `sql_parser_cache_max_entries` | `2048` | int | runtime | node | El límite de tamaño de la caché del parser. `0` significa sin límite. |
| `sql_parser_cache_sweep_seconds` | `60` | segundos | runtime | node | Cada cuánto se quitan las entradas expiradas de la caché del parser. Debe ser mayor que `0`. |
| `sql_parser_cache_max_bytes` | `67108864` | bytes | runtime | node | El límite aproximado de memoria de la caché del parser. `0` significa sin límite. |
| `regex_cache_max_entries` | `1024` | int | runtime | node | Los patrones de regex compilados que se guardan en memoria. `0` desactiva la caché. |
| `point_read_row_id_cache_enabled` | `true` | bool | restart | node | Guarda en caché los ID de fila de las claves primarias. Un hit puede ahorrar una lectura del almacenamiento en las búsquedas puntuales y en la búsqueda inicial de las actualizaciones y las eliminaciones elegibles por clave primaria. |
| `point_read_row_id_cache_max_entries` | `1000000` | int | restart | node | El número de claves que se recuerdan por tabla. La caché se vacía cuando se llena. |

## Caché de resultados de consultas {#query-result-cache}

La caché de resultados está activada por defecto. Una consulta la usa con un
hint `{cache=…}`. Define `query_result_cache_enabled: false` para desactivar la
caché por completo. Consulta
[Caché de resultados de consultas](/docs/query-result-cache) para ver el
propósito de cada ajuste y las recomendaciones para operadores.

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `query_result_cache_enabled` | `true` | bool | restart | node | Activa o desactiva la caché de resultados. |
| `query_result_cache_default_ttl_ms` | `5000` | ms | runtime | node | La vida útil de una entrada cuyo hint no define un TTL. Un cambio se aplica a las entradas nuevas. |
| `query_result_cache_max_entries` | `1024` | int | runtime | node | El número máximo de entradas en la caché. Un valor más bajo desaloja entradas de inmediato. |
| `query_result_cache_max_bytes` | `67108864` | bytes | runtime | node | El tamaño total de todas las entradas. Un valor más bajo desaloja entradas de inmediato. |
| `query_result_cache_max_entry_bytes` | `1048576` | bytes | runtime | node | Un resultado más grande no se guarda en caché. |
| `query_result_cache_max_entry_rows` | `10000` | filas | runtime | node | Un resultado con más filas no se guarda en caché. |
| `query_result_cache_max_deps` | `4096` | int | runtime | node | Las dependencias de una entrada. |
| `query_result_cache_max_point_deps` | `2048` | int | runtime | node | Las dependencias de claves puntuales de una entrada. |
| `query_result_cache_max_ranges` | `256` | int | runtime | node | Las dependencias de rango de una entrada. |
| `query_result_cache_singleflight_wait_ms` | `250` | ms | runtime | node | Cuánto tiempo espera una consulta el resultado de una consulta idéntica que está en curso. Después de la espera, la consulta se ejecuta por separado. |
| `query_result_cache_strict_validation_max_keys` | `10000` | int | runtime | node | Las claves que comprueba la validación estricta antes de volver a calcular la entrada. |
| `query_result_cache_sweep_interval_ms` | `10000` | ms | runtime | node | Cada cuánto se quitan las entradas expiradas. |

## Límites del esquema {#schema-limits}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `max_identifier_length` | `64` | unidades UTF-16 | runtime | cluster | El nombre más largo de un objeto nuevo, como una tabla o una columna. Un valor más bajo no afecta los nombres existentes. |
| `max_columns_per_table` | `512` | int | runtime | cluster | Las columnas por tabla. |
| `max_indexes_per_table` | `64` | int | runtime | cluster | Los índices secundarios por tabla. |
| `max_tables_per_database` | `10000` | int | runtime | cluster | Las tablas por base de datos. |
| `max_index_columns` | `32` | int | runtime | cluster | Las columnas de clave y de `INCLUDE` de un índice. Consulta [Índices](/docs/sql-indexes). |
| `max_index_include_tuple_bytes` | `4096` | bytes | runtime | cluster | El tamaño codificado de los valores de `INCLUDE` en una entrada de índice. Una fila más grande se rechaza. |
| `max_view_expansion_depth` | `32` | int | runtime | cluster | La profundidad de anidamiento de [vistas](/docs/views) sobre vistas. |
| `max_view_expanded_relations` | `10000` | int | runtime | cluster | Las referencias a vistas que puede agregar la expansión de una sentencia. Una sentencia que supera el límite devuelve `CADB0563`. |
| `max_view_expanded_nodes` | `2000000` | int | runtime | cluster | Los nodos del árbol de sintaxis que puede producir la expansión de una sentencia. Una sentencia que supera el límite devuelve `CADB0563`. |
| `max_view_definition_bytes` | `1048576` | bytes | runtime | cluster | El tamaño del cuerpo de una vista o de una vista materializada, que se comprueba en el `CREATE`. |
| `max_view_definition_nodes` | `200000` | int | runtime | cluster | Los nodos del árbol de sintaxis del cuerpo de una vista, que se comprueban en el `CREATE`. |
| `max_view_output_columns` | `1600` | int | runtime | cluster | Las columnas de salida de una vista o de una vista materializada, que se comprueban en el `CREATE`. |
| `max_view_direct_dependencies` | `1000` | int | runtime | cluster | Las relaciones que lee directamente el cuerpo de una vista, que se comprueban en el `CREATE`. |
| `max_tables_per_statement` | `64` | int | runtime | cluster | Las tablas que lee una sentencia, incluidas las tablas de las subconsultas y de los cuerpos de las vistas. Una sentencia que supera el límite devuelve `CADB0564`. |

El límite de tablas por sentencia cuenta por separado las referencias repetidas.
Incluye las funciones en `FROM` y la tabla de destino de un `UPDATE` o un
`DELETE`. Una tabla derivada cuenta como al menos una relación, aunque no lea
ninguna tabla.

En todas las claves excepto `max_view_expansion_depth`, `0` o menos desactiva el
límite.

## Valores grandes y espacio en disco {#large-values-and-disk-space}

Los ajustes `large_value_*` controlan cómo se comprimen y se guardan fuera de
sus filas los valores grandes, como los valores `STRING` o `BYTES` largos.
Consulta [Valores grandes](/docs/storage-layout).

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `large_value_threshold_bytes` | `2048` | bytes | runtime | cluster | El tamaño guardado a partir del cual un valor sale de su fila, cuando la estrategia de almacenamiento de la columna lo permite. |
| `large_value_compression_enabled` | `true` | bool | runtime | cluster | Permite que las escrituras compriman valores de 256 bytes o más. Las lecturas funcionan en cualquier caso. |
| `large_value_compression_min_saving_percent` | `12` | porcentaje | runtime | cluster | Un valor comprimido que ahorra menos se guarda sin comprimir. |
| `large_value_rewrite_batch_rows` | `200` | filas | runtime | cluster | Las filas de cada transacción de `ALTER TABLE ... REWRITE STORAGE`. Como máximo, la mitad de `max_mutations_per_transaction`. |
| `large_value_resolve_batch_bytes` | `67108864` | bytes | runtime | node | El tamaño decodificado de los valores comprimidos y fuera de la fila que una lectura resuelve a la vez. |
| `min_free_disk_bytes` | `67108864` | bytes | runtime | node | Una sentencia que escribe filas devuelve `CADB0536` cuando el volumen de datos tiene menos espacio libre. Esto incluye `DELETE` y `CREATE TABLE ... AS SELECT`. Las lecturas y los rollbacks funcionan, y también el DDL que no escribe filas, como `DROP TABLE`. `0` o menos desactiva la comprobación. Ten en cuenta que, en la versión actual, la construcción del índice de un `CREATE INDEX` y una transacción con `max_mutations_per_transaction` definido como `0` omiten esta comprobación. |

## TTL por fila {#row-level-ttl}

Consulta [TTL por fila](/docs/row-level-ttl). Las claves `ttl_default_*` se
aplican a una tabla que no define un valor.

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `ttl_enabled` | `true` | bool | runtime | cluster | Activa el barrido de filas expiradas. Solo participan las tablas con una expresión de TTL. |
| `ttl_default_job_cron` | `@daily` | `@hourly`, `@daily`, `@weekly`, `@monthly` | runtime | cluster | La programación del barrido de una tabla. |
| `ttl_default_select_batch_size` | `500` | filas | runtime | cluster | Las filas que se leen en cada batch mientras se buscan filas expiradas. |
| `ttl_default_delete_batch_size` | `100` | filas | runtime | cluster | Las filas que se eliminan en cada transacción. |
| `ttl_default_select_rate_limit` | `0` | filas/s | runtime | cluster | El rate limit de lectura. `0` significa sin límite. |
| `ttl_default_delete_rate_limit` | `100` | filas/s | runtime | cluster | El rate limit de eliminación. `0` significa sin límite. |
| `ttl_spans_per_table` | `64` | int | runtime | cluster | El número de spans en los que se divide una tabla en cada ejecución. |
| `ttl_max_concurrent_spans_per_node` | `1` | int | runtime | node | El número de spans que procesa un nodo a la vez. |
| `ttl_load_pause_threshold` | `16` | int | runtime | node | Pausa el barrido mientras el nodo tiene más transacciones explícitas y solicitudes HTTP o gRPC en curso que este número. `0` o menos desactiva la pausa. |
| `ttl_span_lease_ms` | `30000` | ms | runtime | cluster | El lease sobre un span tomado. Otro nodo se hace cargo de un span cuyo lease vence. Un nodo en ejecución usa el valor con el que arrancó, y un valor nuevo necesita un reinicio. |
| `ttl_span_lease_renew_interval_ms` | `10000` | ms | runtime | cluster | Cada cuánto el propietario renueva el lease de su span. Debe ser menor que `ttl_span_lease_ms`. Un nodo en ejecución usa el valor con el que arrancó, y un valor nuevo necesita un reinicio. |

## Vistas materializadas y ramas {#materialized-views-and-branches}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `materialized_view_refresh_enabled` | `true` | bool | runtime | node | Permite que este nodo ejecute refreshes de [vistas materializadas](/docs/materialized-views). Las lecturas y el DDL funcionan en cualquier caso. |
| `materialized_view_refresh_chunk_rows` | `10000` | filas | runtime | cluster | Las filas que escribe un refresh en cada transacción. Como máximo, la mitad de `max_mutations_per_transaction`. |
| `materialized_view_refresh_takeover_attempts` | `3` | int | runtime | cluster | Las veces que se reinicia un refresh interrumpido antes de abandonarlo. Después de eso, la vista tiene su contenido anterior. |
| `materialized_view_refresh_hold_lease_ms` | `300000` | ms | runtime | cluster | El lease sobre el historial que lee un refresh en ejecución. Se renueva durante el refresh. Al menos `5000`. |
| `branch_snapshot_hold_lease_ms` | `300000` | ms | runtime | cluster | El lease sobre el historial que una [rama](/docs/database-branching) retiene en su base de datos padre. Se renueva mientras la rama existe. Al menos `5000`. |
| `snapshot_hold_retry_budget_ms` | `10000` | ms | runtime | cluster | Cuánto tiempo reintenta durante una elección de líder una sentencia que necesita un snapshot hold, como la creación de una rama. `0` o menos lo intenta una vez. |

## Objetos eliminados {#dropped-objects}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `orphan_retention_ms` | `604800000` | ms | runtime | cluster | Cuánto tiempo se puede [recuperar](/docs/recover-dropped-objects) una base de datos o una tabla eliminada. `0` o menos desactiva la liberación automática del espacio. |
| `orphan_reclaim_interval_ms` | `300000` | ms | runtime | cluster | Cada cuánto un nodo elegido libera el espacio de los objetos eliminados que expiraron. `0` o menos desactiva el barrido. |
| `fence_lease_ms` | `30000` | ms | runtime | cluster | El lease sobre el lock que toma una sentencia `DROP` o `RELINK` sobre una base de datos o una tabla. El barrido de liberación toma el mismo lock. Si quien tiene el lock sufre una caída, el lock se libera después del lease. |
| `fence_lease_renew_interval_ms` | `10000` | ms | runtime | cluster | Cada cuánto quien tiene el lock renueva ese lease. Debe ser menor que `fence_lease_ms`. |
| `keyspace_purge_batch_size` | `512` | claves | runtime | node | Las claves de cada batch de purga de bases de datos eliminadas y de la limpieza en segundo plano de tablas e índices eliminados. Un batch más grande usa más memoria y menos viajes de ida y vuelta de Raft. |

## Observabilidad y dashboard {#observability-and-the-dashboard}

| Clave | Valor por defecto | Tipo | Cambio | Alcance | Descripción |
|-----|---------|------|--------|-------|-------------|
| `engine_metrics_enabled` | `true` | bool | restart | node | Recopila métricas del motor de almacenamiento para [`SHOW ENGINE STATS`](/docs/engine-stats). |
| `slow_query_log_enabled` | `false` | bool | runtime | node | Registra las sentencias lentas. Activarlo o desactivarlo se aplica en la siguiente sentencia. Consulta [Log de consultas lentas](/docs/configuration#slow-query-log). |
| `slow_query_log_threshold_ms` | `1000` | ms | runtime | node | Se registran las sentencias que tardan al menos este tiempo. `0` registra todas las sentencias. |
| `slow_query_log_max_entries` | `200` | int | restart | node | El número máximo de entradas en el log. |
| `slow_query_log_max_sql_length` | `4096` | caracteres | runtime | node | El texto SQL que se guarda por cada entrada lenta o muestra de estadísticas de sentencias. |
| `statement_stats_enabled` | `false` | bool | runtime | node | Recopila [estadísticas de sentencias](/docs/statement-stats) por forma. Desactivarlo conserva los totales. |
| `statement_stats_max_shapes` | `2000` | int | restart | node | El número máximo de formas registradas. Al llegar al límite, las formas nuevas no se registran. |
| `index_usage_enabled` | `true` | bool | runtime | node | Recopila los contadores de [uso de índices](/docs/index-usage). Desactivarlo no reinicia los contadores. |
| `query_activity_enabled` | `true` | bool | runtime | node | Lista las sentencias en ejecución para [`SHOW QUERIES`](/docs/query-activity) y `CANCEL QUERY`. |
| `query_activity_max_sql_length` | `1024` | caracteres | runtime | node | El texto SQL que se muestra en cada fila de `SHOW QUERIES`. |
| `cluster_activity_peer_timeout_ms` | `2000` | ms | runtime | node | Cuánto tiempo espera a cada par una sentencia de actividad de todo el clúster, como `SHOW CLUSTER QUERIES`. Un `CANCEL QUERY` o un `KILL TRANSACTION` reenviado también lo usa. Un kill espera la mitad de ese tiempo a su rollback. |
| `dashboard_enabled` | `true` | bool | restart | node | Sirve el [dashboard del operador](/docs/operator-dashboard). |
| `dashboard_refresh_seconds` | `2` | segundos | runtime | node | El intervalo de actualización de la barra superior del dashboard. El servidor lo limita al rango de `1` a `300`. |
| `query_tracing_enabled` | `false` | bool | runtime | node | Escribe una línea en el log por cada paso del plan ejecutado. |
| `lock_tracing_enabled` | `false` | bool | runtime | node | Escribe una línea en el log por cada lock que se toma. |

## Claves de Kahuna {#kahuna-keys}

Las claves de abajo van bajo el mapa `kahuna:`. El nodo las lee cuando arranca.
Esto significa que un cambio necesita un reinicio, y `SET CLUSTER SETTING`
devuelve un error para ellas. Cada nodo lee estas claves de su `config.yml`.
Cuando una fila lo indica, todos los nodos necesitan el mismo valor.

"Por defecto de Kahuna" significa que el valor viene del propio motor de
almacenamiento.

### Almacenamiento y log de Raft {#storage-and-raft-log}

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.storage` | `rocksdb` | `memory`, `sqlite`, `rocksdb`, `solarium` | El backend de almacenamiento key/value. |
| `kahuna.storage_revision` | `v2` | string | La revisión del formato en disco del key/value store. Lee [Sección del motor Kahuna](/docs/configuration#kahuna-engine-section) antes de cambiarla. |
| `kahuna.wal_storage` | `rocksdb` | `memory`, `sqlite`, `rocksdb`, `solarium` | El backend del log de Raft. |
| `kahuna.solarium_environment` | `default` | `default`, `io_uring` | La E/S de archivos para las capas de [Solarium](https://solariumdb.github.io/). io_uring necesita soporte de Linux. |
| `kahuna.storage_compaction_rate_mbps` | sin definir | MB/s, entero | El ritmo de flush y de compactación del KV para RocksDB o Solarium. 0 significa sin límite. |
| `kahuna.storage_max_background_compactions` | sin definir | int | La concurrencia de compactación del KV. 0 usa el valor por defecto del motor. |
| `kahuna.wal_revision` | `v2` | string | La revisión del formato en disco del log de Raft. |
| `kahuna.wal_sync_writes` | `true` (por defecto de Kahuna) | bool | Controla la sincronización de las escrituras del log de Raft en los backends que la respetan. Con `false`, una caída del sistema operativo o una pérdida de energía pueden perder entradas recientes del log. Los metadatos de Raft en SQLite usan `synchronous=NORMAL` independientemente de este ajuste. |
| `kahuna.raft_lost_acknowledged_entries_policy` | `quarantine` | `quarantine`, `accept_and_log` | La política, que solo se cambia con un reinicio, para cuando la recuperación encuentra entradas del log con acuse de recibo que se perdieron. Consulta [daños en el almacenamiento y entradas del log perdidas](/docs/configuration#storage-damage-and-lost-log-entries) antes de cambiarla. |
| `kahuna.wal_group_commit_linger_ms` | `0` (por defecto de Kahuna) | ms | Cuánto tiempo espera un escritor del log para agrupar más commits en un solo fsync. `0` desactiva la espera. |
| `kahuna.wal_single_fsync_commit` | `true` | bool | Responde con éxito a una escritura en autocommit en cuanto la guarda una mayoría, y escribe su marcador de commit con el siguiente flush. Esto quita un fsync del camino de commit. |
| `kahuna.wal_shard_write_buffer_size_mb` | sin definir (`64`) | MiB | Consulta [Column families de los shards del WAL de Raft](/docs/configuration#raft-wal-shard-column-families) para esta clave y las siete siguientes. De `1` a `65536`. |
| `kahuna.wal_shard_min_write_buffer_number_to_merge` | sin definir (`2`) | int | De `1` a `64`. |
| `kahuna.wal_shard_max_write_buffer_number` | sin definir (`4`) | int | De `1` a `64`. Debe ser mayor que el número de merge. |
| `kahuna.wal_shard_level0_file_num_compaction_trigger` | sin definir (`8`) | int | De `1` a `64`. |
| `kahuna.wal_shard_level0_slowdown_writes_trigger` | sin definir (`28`) | int | De `1` a `64`. |
| `kahuna.wal_shard_level0_stop_writes_trigger` | sin definir (`44`) | int | De `1` a `64`. |
| `kahuna.wal_shard_max_bytes_for_level_base_mb` | sin definir (`256`) | MiB | De `1` a `65536`. |
| `kahuna.wal_shard_universal_compaction` | sin definir (`false`) | bool | Usa la compactación universal. Por defecto se usa la compactación por niveles. |

### Transacciones y admisión {#transactions-and-admission}

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.default_transaction_timeout_ms` | `5000` (por defecto de Kahuna) | ms | El timeout de la sesión cuando quien llama no pasa ninguno. No debe superar `kahuna.max_transaction_timeout_ms`. |
| `kahuna.max_transaction_timeout_ms` | `300000`, que sube a `max_serializable_transaction_lifetime_ms` cuando ese valor es mayor | ms | El límite superior de cualquier timeout de sesión. Un valor explícito debe ser al menos `max_serializable_transaction_lifetime_ms`. |
| `kahuna.max_concurrent_sessions` | `0` | int | Las sesiones abiertas a la vez en este nodo. Las transacciones adicionales esperan en una cola por prioridad. `0` desactiva la [compuerta de admisión](/docs/transaction-priority). |
| `kahuna.default_admission_wait_ms` | `5000` (por defecto de Kahuna) | ms | Cuánto tiempo espera una transacción en la cola de la compuerta antes de ser rechazada. No debe superar `kahuna.max_admission_wait_ms`. |
| `kahuna.max_admission_wait_ms` | `30000` (por defecto de Kahuna) | ms | El límite superior de cualquier espera de admisión. |
| `kahuna.transaction_priority_reserved_slots` | `0` | int | Los slots de sesión que solo pueden usar las transacciones `high` y `critical`. Debe ser menor que `kahuna.max_concurrent_sessions`. |
| `kahuna.transaction_priority_aging_threshold` | `1000` (por defecto de Kahuna) | ms | La espera después de la cual una transacción en la cola sube un nivel de prioridad. `0` desactiva el envejecimiento. |
| `kahuna.transaction_priority_max_queued` | `4096` (por defecto de Kahuna) | int | Las transacciones que pueden esperar en la compuerta. Las demás se rechazan con un error reintentable. `0` significa sin límite. |
| `kahuna.transaction_outcome_retention_ttl_ms` | `300000` (por defecto de Kahuna) | ms | Cuánto tiempo se conserva el registro del resultado de una transacción terminada. `0` desactiva la poda por antigüedad. Consulta [Retención de los resultados de las transacciones](/docs/configuration#transaction-outcome-retention). |
| `kahuna.transaction_outcome_retention_max` | `10000` (por defecto de Kahuna) | int | Los registros de resultados que se conservan por nodo. |
| `kahuna.one_phase_apply_time_validation` | `true` | bool | Permite que una lectura, modificación y escritura elegible en una sola partición haga commit en una ronda de Raft. Todos los nodos necesitan el mismo valor. Consulta [Validación al aplicar en una fase](/docs/configuration#one-phase-apply-time-validation). |
| `kahuna.staged_base_fence_retention_ms` | `600000` (por defecto de Kahuna) | ms | Cuánto tiempo recuerda la barrera de validación las claves con commit confirmado. Todos los nodos necesitan el mismo valor. Debe ser mayor que `0`. |
| `kahuna.durable_materialize_on_resolve` | `true` | bool | Una transacción que hizo commit escribe sus valores en las réplicas cuando se resuelve. Con `false`, escribe un registro separado para cada clave. Durante un rolling upgrade desde una versión de Kahuna anterior a 1.10.1, defínelo como `false` hasta que todos los nodos estén actualizados. |
| `kahuna.durable_merge_adjacent_settles` | `false` | bool | Combina los asentamientos adyacentes en una sola entrada del log de Raft. Consulta [Entradas del log por commit](/docs/configuration#log-entries-per-commit). |
| `kahuna.durable_one_phase_bundle_entry` | `false` | bool | Agrupa un commit en una fase en una sola entrada del log de Raft antes del asentamiento. Primero actualiza todos los nodos a builds con Kahuna.Core 1.19.0 o posterior. Consulta [Entradas del log por commit](/docs/configuration#log-entries-per-commit). |
| `kahuna.scan_page_retry_budget_ms` | `5000` (por defecto de Kahuna) | ms | Cuánto tiempo reintenta una página de un scan de rango los errores transitorios. Después, el scan devuelve un error que nombra el rango. Mantenlo por debajo del plazo de los comandos del cliente. |

### Workers y threads {#workers-and-threads}

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.locks_workers` | max(32, 4 × núcleos de CPU) | int | Los actores de locks. Cada recurso de lock lo atiende uno de ellos. |
| `kahuna.key_value_workers` | max(32, 4 × núcleos de CPU) | int | Los actores key/value. Cada clave la atiende uno de ellos. |
| `kahuna.background_writer_workers` | `1` (por defecto de Kahuna) | int | Los workers que escriben los objetos cambiados en el backend de almacenamiento. |
| `kahuna.read_io_threads` | `4` (por defecto de Kahuna) | int | Los threads que atienden las lecturas del log de Raft. |
| `kahuna.write_io_threads` | `8` (por defecto de Kahuna) | int | Los threads que hacen flush de las escrituras del log de Raft. |

Las cinco deben ser mayores que `0` cuando están definidas.

### Tiempos de Raft {#raft-timing}

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.start_election_timeout_ms` | `2000` en modo clúster, `500` en modo standalone | ms | El límite inferior del timeout de elección aleatorio. Debe ser menor que `kahuna.end_election_timeout_ms`. |
| `kahuna.end_election_timeout_ms` | `4000` en modo clúster, `1500` en modo standalone | ms | El límite superior del timeout de elección aleatorio. |
| `kahuna.start_election_timeout_increment_ms` | `100` (por defecto de Kahuna) | ms | Se suma al límite inferior después de cada ronda de elección fallida. |
| `kahuna.end_election_timeout_increment_ms` | `200` (por defecto de Kahuna) | ms | Se suma al límite superior después de cada ronda de elección fallida. |
| `kahuna.heartbeat_interval_ms` | `100` (por defecto de Kahuna) | ms | Cada cuánto un líder envía heartbeats. |
| `kahuna.recent_heartbeat_ms` | un cuarto de `kahuna.heartbeat_interval_ms` | ms | Un líder omite el heartbeat a un par con el que tuvo contacto dentro de este tiempo. Debe ser menor que `kahuna.heartbeat_interval_ms`. |
| `kahuna.voting_timeout_ms` | `1500` (por defecto de Kahuna) | ms | Cuánto tiempo espera un candidato los votos antes de empezar una nueva ronda de elección. |

### Cachés, desalojo y compactación del log {#caches-eviction-and-log-compaction}

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.max_entries_per_actor` | calculado a partir de la memoria | int | Las entradas en caché por actor. Consulta [Valores por defecto de las cachés proporcionales a la memoria](/docs/configuration#cache-defaults-proportional-to-memory). |
| `kahuna.max_bytes_per_actor` | calculado a partir de la memoria | bytes | El límite de caché por actor. Consulta [Valores por defecto de las cachés proporcionales a la memoria](/docs/configuration#cache-defaults-proportional-to-memory). |
| `kahuna.cache_entry_ttl_ms` | `300000` (por defecto de Kahuna) | ms | El tiempo de inactividad después del cual el barrido de recolección puede desalojar una entrada en caché. |
| `kahuna.cache_entries_to_remove` | `1000` (por defecto de Kahuna) | int | Las entradas que desaloja una pasada de recolección. |
| `kahuna.collection_interval_ms` | `60000` (por defecto de Kahuna) | ms | El intervalo del barrido de recolección. `range_lock_expires_ms` debe ser al menos el doble de este valor. |
| `kahuna.compact_every_operations` | `1000` (por defecto de Kahuna) | int | Los batches del log de Raft persistidos entre pasadas de compactación. |
| `kahuna.compact_number_entries` | `50` (por defecto de Kahuna) | int | Las entradas recientes que una pasada de compactación deja en el log. |
| `kahuna.max_entries_per_compaction` | `5000` (por defecto de Kahuna) | int | Las entradas del log que puede eliminar una pasada. |
| `kahuna.rocksdb_shared_memory` | `true` | bool | Una sola caché de bloques de RocksDB y un solo presupuesto de write buffers para el key/value store y el log de Raft. Solo se aplica cuando los dos usan `rocksdb`. |
| `kahuna.rocksdb_shared_memory_budget_mb` | calculado a partir de la memoria | MiB | La caché compartida de RocksDB o de [Solarium](https://solariumdb.github.io/), con un tamaño calculado a partir de la memoria de la máquina o del contenedor. |
| `kahuna.rocksdb_shared_memtable_budget_mb` | calculado a partir de la memoria | MiB | El subpresupuesto compartido de memtables para RocksDB o Solarium. No debe superar `kahuna.rocksdb_shared_memory_budget_mb`. |
| `kahuna.rocksdb_direct_reads` | `false` | bool | Lee los archivos SST con E/S directa, sin pasar por la caché de páginas del sistema operativo. |

Las claves de número y de tamaño de arriba deben ser mayores que `0` cuando
están definidas. Las cuatro claves que se calculan a partir de la memoria usan
valores fijos pequeños con `memory_profile: dev`. Consulta
[Perfil de memoria](/docs/configuration#memory-profile).

### Claves de agregación de escrituras {#write-aggregation-keys}

Consulta [Agregación de escrituras](/docs/configuration#write-aggregation).

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.key_value_write_max_in_flight_batches_per_partition` | `1` (por defecto de Kahuna) | int | Los batches de escritura que una partición puede tener esperando a Raft. De `1` a `64`. |
| `kahuna.key_value_write_linger_ms` | `0` en modo standalone, `1` en modo clúster | ms | Cuánto tiempo puede esperar la escritura más antigua de la cola cuando no hay ningún batch en curso. De `0` a `1000`. |
| `kahuna.key_value_write_post_completion_hold_ms` | `0` en modo standalone, `1` en modo clúster | ms | La espera después de que termina un batch, antes de enviar el siguiente. De `0` a `1000`. |
| `kahuna.key_value_write_precise_wake` | `true` | bool | Usa un thread dedicado para los temporizadores del agregador. |
| `kahuna.key_value_write_fill_target_trigger` | `true` | bool | Envía un batch retenido en cuanto llega al objetivo de llenado aprendido. |
| `kahuna.key_value_write_max_batch_items` | `512` (por defecto de Kahuna) | int | Los elementos de cada batch de escritura. De `1` a `65536`. |

### Backup y recuperación a un punto en el tiempo {#backup-and-point-in-time-recovery}

Consulta [Backup y restauración](/docs/backup-and-restore).

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.backup_dir` | sin definir (backups desactivados) | ruta | El directorio de los backups. Definirlo activa los backups. No debe estar en blanco si está presente. |
| `kahuna.pitr_window_seconds` | `3600` (por defecto de Kahuna) | segundos | Hasta qué punto del pasado puede llegar una restauración. De `1` a `21600`. |
| `kahuna.base_snapshot_interval_seconds` | `1800` (por defecto de Kahuna) | segundos | Cada cuánto se toma una nueva imagen base. No debe superar `kahuna.pitr_window_seconds`. |
| `kahuna.restore_root` | sin definir | ruta | Activa la restauración remota, con los destinos limitados a este directorio. |
| `kahuna.allow_unconfined_remote_restore` | `false` | bool | Permite una restauración remota a cualquier ruta cuando `kahuna.restore_root` no está definido. No es seguro. |
| `kahuna.backup_cluster_id` | sin definir | string | La identidad del clúster que se escribe en los manifiestos de los backups. Todos los nodos necesitan el mismo valor. |
| `kahuna.backup_mac_key_file` | sin definir | ruta | El archivo de clave que firma y verifica los manifiestos de los backups. Todos los nodos necesitan el mismo archivo. |
| `kahuna.backup_retention_max_chains` | `0` | int | Las cadenas de backups que se conservan. `0` significa sin límite. |
| `kahuna.backup_retention_max_age_seconds` | `0` | segundos | La antigüedad máxima de una cadena. `0` significa sin límite. |
| `kahuna.backup_retention_max_bytes` | `0` | bytes | El tamaño total de los backups. `0` significa sin límite. |
| `kahuna.backup_gc_interval_seconds` | `3600` (por defecto de Kahuna) | segundos | El intervalo de la limpieza de backups. `0` desactiva el temporizador. |
| `kahuna.backup_restore_throttle_bytes_per_sec` | `0` | bytes/s | El rate limit de copia de una restauración. `0` significa sin límite. |

`SHOW VARIABLES` también lista un `pitr_window_seconds` de primer nivel. Es una
copia del valor efectivo de `kahuna.pitr_window_seconds`, `3600` cuando esa
clave no está definida. El comando de restauración lo usa para rechazar un
momento de destino fuera de la ventana. No puedes definirlo directamente. Define
`kahuna.pitr_window_seconds` en su lugar.

### Retención del historial de filas {#row-history-retention}

Consulta [Retención persistente de revisiones MVCC](/docs/configuration#persistent-mvcc-revision-retention) y
[Lecturas históricas](/docs/time-travel-reads).

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.persistent_revision_retention_age_seconds` | `kahuna.pitr_window_seconds` cuando las dos claves de retención no están definidas | segundos | La antigüedad después de la cual se podan las versiones antiguas de las filas. `0` desactiva la poda por antigüedad. Un valor distinto de cero debe ser al menos la ventana de PITR. |
| `kahuna.persistent_revision_retention_count` | `0` | int | Las versiones de fila que se conservan por clave. `0` desactiva la poda por número. |

### Divisiones y merges de rangos {#range-splits-and-merges}

Estas claves solo se aplican con
[sharding por rangos de claves](/docs/key-range-sharding). Consulta
[Sharding por rangos de claves y división de rangos](/docs/configuration#key-range-sharding-and-range-splits).

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.range_split_threshold` | `0` | claves | El número de claves muestreadas a partir del cual un rango se divide. `0` desactiva las divisiones por número de claves. Un valor distinto de cero debe ser al menos el doble de `kahuna.range_split_min_range_size`. |
| `kahuna.range_split_min_range_size` | `10` (por defecto de Kahuna) | claves | Las claves que debe conservar cada rango hijo después de una división. |
| `kahuna.range_split_load_threshold` | `0` | operaciones/s | La carga sostenida a partir de la cual un rango se divide. `0` desactiva las divisiones por carga. |
| `kahuna.range_split_load_min_queue_depth` | `8` (por defecto de Kahuna) | int | Las escrituras pendientes en el log que también debe mostrar una partición. |
| `kahuna.range_split_load_min_commit_wait_ms` | `0` (por defecto de Kahuna) | ms | La espera de commit que también debe mostrar una partición. `0` desactiva esta comprobación. |
| `kahuna.range_split_load_window_ms` | `15000` (por defecto de Kahuna) | ms | Cuánto tiempo debe durar la carga antes de una división. |
| `kahuna.range_split_load_poll_interval_ms` | `5000` (por defecto de Kahuna) | ms | Cada cuánto se toma una muestra de la carga. Debe ser menor que la ventana. |
| `kahuna.range_split_load_imbalance_max` | `0.8` (por defecto de Kahuna) | fracción | Una división se cancela si un hijo recibiría al menos esta proporción de las escrituras. Mayor que `0.5`, y como máximo `1.0`. |
| `kahuna.range_split_settle_window_ms` | `10000` (por defecto de Kahuna) | ms | Cuánto tiempo se deja sin cambios un rango hijo nuevo. Debe ser al menos `kahuna.min_leader_stability_ms`. |
| `kahuna.range_split_indivisible_cooldown_ms` | `300000` (por defecto de Kahuna) | ms | Cuánto tiempo se omite un rango que no se pudo dividir. |
| `kahuna.range_move_settle_timeout_ms` | `10000` (por defecto de Kahuna) | ms | La pausa más larga del rango que se mueve durante una división o un merge, mientras se asientan sus escrituras pendientes. |
| `kahuna.range_merge_min_size` | `10` (por defecto de Kahuna) | claves | Se puede hacer merge de dos rangos vecinos más pequeños que este valor. `0` desactiva los merges. |
| `kahuna.enable_load_reports` | `false` | bool | Comparte entre los nodos los reportes de carga por partición, también cuando ninguna funcionalidad los usa. |

### Ubicación de réplicas y balanceo de líderes {#replica-placement-and-leader-balancing}

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `kahuna.replication_factor` | `0` | int | Las réplicas por partición de datos. `0` ubica cada partición en todos los nodos. Usa preferiblemente un número impar. Consulta [Modo clúster](/docs/cluster). |
| `kahuna.zone` | sin definir | string | La etiqueta del dominio de fallo de este nodo, como un rack o una zona de disponibilidad. Las réplicas de un rango se reparten entre zonas. |
| `kahuna.enable_placement_rebalancer` | `false` | bool | Mueve réplicas con el tiempo: repara los rangos que perdieron una réplica, y equilibra la distribución a medida que los nodos se unen y salen. |
| `kahuna.placement_pass_interval_ms` | `5000` (por defecto de Kahuna) | ms | El intervalo de la pasada de ubicación. |
| `kahuna.max_replica_moves_per_pass` | `4` (por defecto de Kahuna) | int | Los movimientos de réplicas que puede iniciar una pasada. |
| `kahuna.max_concurrent_replica_transfers` | `1` (por defecto de Kahuna) | int | Los movimientos de balanceo en curso. |
| `kahuna.max_concurrent_replica_repairs` | `3` (por defecto de Kahuna) | int | Los movimientos de reparación en curso. |
| `kahuna.replica_count_deadband` | `1` (por defecto de Kahuna) | int | El desbalance en el número de réplicas por nodo que se tolera antes de balancear. |
| `kahuna.decommission_drain_timeout_ms` | `120000` (por defecto de Kahuna) | ms | Cuánto tiempo espera el retiro de un nodo a que se muevan las réplicas del nodo que sale, antes de quitar el nodo de todos modos. |
| `kahuna.raft_snapshot_max_pending_bytes` | sin definir (por defecto de Kahuna) | bytes | El snapshot más grande que un nodo puede preparar para inicializar una réplica nueva. Una réplica que necesita un snapshot más grande no se puede inicializar. Defínelo en aproximadamente el doble del snapshot de partición más grande. Todos los nodos necesitan el mismo valor. |
| `kahuna.raft_snapshot_transfer_step_timeout_ms` | sin definir (por defecto de Kahuna) | ms | Cuánto tiempo puede pasar sin avanzar un paso de una transferencia saliente de snapshot. La exportación de una partición es un paso, y una partición grande tarda más. Defínelo por encima de la exportación más larga del log del nodo. Todos los nodos necesitan el mismo valor. |
| `kahuna.enable_leader_balancer` | `false` | bool | Mueve los líderes de Raft entre nodos para repartir la carga. Todos los nodos necesitan el mismo valor. |
| `kahuna.leader_balancer_interval_ms` | `30000` (por defecto de Kahuna) | ms | El intervalo del balanceador de líderes. |
| `kahuna.leader_balancer_report_interval_ms` | `5000` (por defecto de Kahuna) | ms | Cada cuánto publica cada nodo su reporte de carga. |
| `kahuna.leader_balancer_report_ttl_ms` | `20000` (por defecto de Kahuna) | ms | La antigüedad después de la cual se ignora un reporte de carga. Debe ser mayor que el intervalo de los reportes. |
| `kahuna.min_leader_stability_ms` | `5000` (por defecto de Kahuna) | ms | El tiempo mínimo entre dos movimientos del líder de una partición por parte del balanceador. |

Excepto `kahuna.replication_factor` y `kahuna.replica_count_deadband`, las
claves numéricas de esta tabla deben ser mayores que `0` cuando están definidas.

## Claves de diagnóstico {#diagnostics-keys}

Las claves bajo el mapa `diagnostics:` exportan las métricas y las trazas del
servidor. Todo está desactivado por defecto. El nodo lee estas claves al
arrancar. Esto significa que un cambio necesita un reinicio. Consulta
[Diagnóstico de rendimiento](/docs/performance-diagnostics).

| Clave | Valor por defecto | Tipo | Descripción |
|-----|---------|------|-------------|
| `diagnostics.enabled` | `false` | bool | Activa el diagnóstico. Con `false`, las demás claves no tienen efecto. |
| `diagnostics.prometheus_enabled` | `false` | bool | Sirve un endpoint de scrape de Prometheus en el puerto HTTP. |
| `diagnostics.prometheus_path` | `/metrics` | ruta | La ruta del endpoint de scrape. Debe empezar con `/`. |
| `diagnostics.otlp_endpoint` | sin definir | URL | La dirección del collector de OTLP. Definirla activa el exportador de OTLP. Debe ser una URL absoluta. |
| `diagnostics.trace_sample_ratio` | `0.01` | de `0` a `1` | La proporción de solicitudes que se trazan. |
| `diagnostics.include_runtime_metrics` | `true` | bool | También exporta las métricas del runtime de .NET y del proceso (GC, thread pool, CPU). |
