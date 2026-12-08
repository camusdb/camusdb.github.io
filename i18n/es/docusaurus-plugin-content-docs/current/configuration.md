---
sidebar_position: 8
translation_source: 9371c89ab267a7fdb5963265710c651064ed5a6e
---

# Configuración

La configuración de un nodo controla cómo se inicia y cómo funciona, por ejemplo sus puertos y su motor de almacenamiento. La
[referencia de ajustes](/docs/settings-reference) lista todas las claves.

No necesitas un archivo de configuración para iniciar un nodo local. Los
valores por defecto integrados sirven para el desarrollo y para el tutorial.
Edita la configuración cuando necesites cambiar cómo se inicia un nodo.

- Preparas un nodo para producción, por ejemplo con TLS
  y autenticación.
- Configuras un [clúster](/docs/cluster). Cada nodo necesita su nombre y sus pares.
  El clúster también necesita un número de [particiones](/docs/concepts#partition).
- Activas una funcionalidad que está desactivada por defecto, como el
  [diagnóstico de rendimiento](/docs/performance-diagnostics).
- Despliegas [extensiones de C#](/docs/csharp-extensions).

Algunos ajustes pueden cambiar mientras el clúster está en ejecución. Consulta
[Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings). Para ver los valores
que usa un nodo en ejecución, ejecuta [`SHOW VARIABLES`](/docs/show-variables).

## El archivo de configuración {#the-configuration-file}

Al arrancar, CamusDB lee el primer archivo de configuración que encuentra. Para
un nodo instalado, ejecuta `camusdb init` para escribir un archivo inicial propio.

```bash
camusdb init
```

El archivo es `~/.camusdb/config.yml` en macOS y Linux, o
`%APPDATA%\camusdb\config.yml` en Windows. Para mover la configuración del
usuario y el directorio de datos por defecto, define `CAMUS_HOME`.

`CamusDB/Config/config.yml` en el árbol del código fuente es una referencia comentada. No guardes en él los ajustes de un nodo instalado. Un checkout o un pull
puede reemplazarlo.

CamusDB combina el archivo YAML seleccionado con los flags de la CLI y las
variables de entorno en una sola configuración resuelta.

## Búsqueda de la configuración {#configuration-discovery}

CamusDB usa el primer archivo de configuración que encuentra.

1. `--config <path>`
2. `CAMUS_CONFIG_PATH`
3. `./camusdb.yml`
4. `./Config/config.yml`
5. `~/.camusdb/config.yml` en macOS y Linux, o
   `%APPDATA%\camusdb\config.yml` en Windows
6. Los valores por defecto integrados

Si `--config` o `CAMUS_CONFIG_PATH` nombra un archivo que no existe, el nodo no
se inicia. No usa la siguiente ubicación.

Para ver lo que resolvió un nodo, ejecuta [`SHOW VARIABLES`](/docs/show-variables). La
columna `source` nombra la capa que proporcionó cada valor.

## Precedencia {#precedence}

Gana la capa más alta.

1. Un flag de la CLI. Solo los flags que pasas tienen prioridad sobre YAML.
2. Una variable de entorno. Por ejemplo, `CAMUS_KEY_RANGE_SHARDING` tiene
   prioridad sobre `key_range_sharding`. `CAMUSDB_AUTH_ENABLED` activa la
   autenticación, y los secretos de autenticación solo se leen del entorno.
3. `config.yml`.
4. El valor por defecto integrado, como se lista en la
   [referencia de ajustes](/docs/settings-reference).

Por ejemplo, si YAML tiene `mode: cluster`, `--mode standalone` inicia el nodo en
modo standalone. Si no pasas el flag,
el nodo se inicia en modo clúster.

## Flags de la CLI y campos de YAML {#cli-flags-and-yaml-fields}

| Campo de YAML | Flag de la CLI | Valor por defecto |
|------------|----------|---------|
| archivo de configuración | `--config` | El orden de búsqueda anterior. |
| `data_dir` | `--data-dir` | `$CAMUS_HOME/data` cuando `CAMUS_HOME` está definido. Si no, `$XDG_DATA_HOME/camusdb` o `~/.local/share/camusdb` en macOS y Linux, y `%LOCALAPPDATA%\camusdb` en Windows. |
| `mode` | `--mode` | `standalone` |
| `memory_profile` | `--memory-profile` | `prod` |
| `node_name` | `--raft-nodename` | `""`. En modo clúster, el nombre de la máquina. |
| `raft_node_id` | `--raft-nodeid` | `1` |
| `raft_host` | `--raft-host` | `localhost` |
| `raft_port` | `--raft-port` | `7070` |
| `initial_partitions` | `--initial-cluster-partitions` | `1` en modo standalone, `3` en modo clúster. |
| `peers` | `--initial-cluster` | `[]` |
| `http_peers` | `--http-peers` | `[]` |
| `join_existing` | `--join-existing` | `false`. Se une a un clúster en ejecución con `peers` como semillas. Consulta [Ampliar un clúster](/docs/growing-a-one-node-cluster). |
| `pitr_bootstrap_from` | `--pitr-bootstrap-from` | Sin definir. El ID del backup con el que se inicializa un nodo que se une. Consulta [Backup y restauración](/docs/backup-and-restore#seed-a-joining-node-from-a-backup). |
| `pitr_bootstrap_target_time_ms` | `--pitr-bootstrap-target-time-ms` | `0`, el punto más reciente de la cadena. |
| `schema_ack_wait_timeout_ms` | `--schema-ack-wait-timeout-ms` | `30000` |
| `schema_ack_live_node_lease_ms` | `--schema-ack-live-node-lease-ms` | `30000` |
| `http_port` | `--http-port` | `5095` |
| `https_port` | `--https-port` | `7141` |
| `https_certificate` | `--https-certificate` | `""` |
| `raft_certificate` | `--raft-certificate` | `""` |
| `grpc_port` | `--grpc-port` | `5096` |
| `require_tls_when_auth_enabled` | `--require-tls-when-auth-enabled` | `true` |
| `extension_assemblies` | `--extension-assemblies` | `[]`. Las rutas absolutas de las DLL de extensiones de C# seguras. |
| `unsafe_extension_assemblies` | `--unsafe-extension-assemblies` | `[]`. Las rutas absolutas de las DLL de extensiones revisadas. No se aplican las comprobaciones de ensamblados seguros. |
| `key_range_sharding` | La variable `CAMUS_KEY_RANGE_SHARDING`. | `false` |

Las listas de extensiones hacen que las extensiones estén disponibles en un nodo
después de un reinicio. Un superusuario también debe ejecutar `CREATE EXTENSION`
en cada base de datos que las usa. Despliega los mismos builds en todos los
nodos. Consulta
[Despliegue de extensiones de C#](/docs/csharp-extensions#deploy-extensions).

Las demás claves solo existen en YAML. La [referencia de ajustes](/docs/settings-reference)
las lista.

## Funciones y triggers inline de C# {#inline-c-functions-and-triggers}

Las definiciones inline permiten que los usuarios de la base de datos creen
funciones de C# y triggers de fila, y no necesitas desplegar DLL. Las dos
funcionalidades están desactivadas por defecto, y se activan por separado.

```yaml
inline_functions_enabled: true
inline_triggers_enabled: true
```

Un cambio necesita un reinicio. Usa los mismos valores en todos los nodos. Si
desactivas una funcionalidad, no se permiten definiciones nuevas. Las funciones
existentes se pueden llamar, y los triggers existentes se siguen disparando.
Consulta [funciones inline](/docs/csharp-extensions#inline-functions) y
[triggers inline](/docs/csharp-extensions#inline-triggers). Para los
presupuestos, consulta la
[referencia de ajustes](/docs/settings-reference#inline-c-functions-and-triggers).

Los cuerpos inline se comprueban con una lista de permitidos (*allowlist*), y se
ejecutan con presupuestos de recursos. Las comprobaciones ocurren entre
operaciones del framework. Un límite estricto del heap del proceso es la última
protección de la memoria. Consulta
[Valores por defecto de las cachés proporcionales a la memoria](#cache-defaults-proportional-to-memory).

## HTTP/3 en el puerto HTTPS {#http3-on-the-https-port}

La API REST también puede servir HTTP/3 sobre QUIC. HTTP/3 está desactivado por
defecto. Para activarlo, define `http3_enabled: true`. El nodo también necesita
un certificado HTTPS.

```yaml
https_port: 7141
https_certificate: /etc/camusdb/api.pfx
http3_enabled: true
```

El puerto HTTPS sirve HTTP/3 después de que el nodo se reinicia.

- **TLS.** HTTP/3 siempre usa TLS. Esto significa que solo se aplica al puerto
  HTTPS. Si `https_certificate` no está definido, el nodo no tiene un puerto
  HTTPS, y HTTP/3 no está disponible. Los demás puertos no cambian.
- **UDP.** QUIC usa UDP. Abre `https_port` para UDP y para TCP, en el firewall
  y en los mapeos de puertos del contenedor, por ejemplo
  `-p 7141:7141/tcp -p 7141:7141/udp`.
- **Una biblioteca de QUIC.** Linux y macOS necesitan `libmsquic`. Windows
  necesita Windows 11 o Windows Server 2022, o una versión posterior. Si falta la
  biblioteca, el puerto solo sirve HTTP/1.1 y HTTP/2. En macOS, .NET no busca en
  la carpeta de bibliotecas de Homebrew. Inicia el nodo con
  `DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib` en el entorno del proceso del
  nodo. macOS elimina las variables `DYLD_*` en los binarios del sistema, como
  `nohup`.

Un cliente que se conecta por TCP recibe un encabezado `Alt-Svc` en cada
respuesta. El encabezado le indica que el mismo puerto sirve HTTP/3. Después, los
navegadores y otros clientes HTTP/3 usan HTTP/3 para las solicitudes posteriores.

Si `http3_enabled` está activado, pero HTTP/3 no puede iniciarse, el nodo se
inicia y escribe en el log una advertencia con la causa. `SHOW CONNECTIONS`
muestra una conexión HTTP/3 con el protocolo `HTTP/3`.

## Listener gRPC {#grpc-listener}

La API gRPC para clientes está activada por defecto.

```yaml
grpc_enabled: true
grpc_port: 5096
grpc_batch_max_in_flight: 64
grpc_tls_enabled: true
```

`grpc_port` es independiente del puerto HTTP. Si `raft_certificate` está
definido, el listener gRPC usa ese certificado, a menos que `grpc_certificate`
nombre otro certificado PFX. Si no hay certificado, el listener usa HTTP/2 sin
cifrar. Úsalo para el desarrollo local y para redes de prueba privadas.

En un nodo standalone con `https_certificate` definido, el puerto HTTP y un
puerto gRPC sin cifrar responden a cada solicitud con una redirección `307` al
puerto HTTPS. Esto también se aplica a las solicitudes de loopback y con la
autenticación desactivada. Los clientes gRPC no siguen la redirección. Para usar
gRPC en un nodo así, define `grpc_certificate`, y conéctate al puerto gRPC con
`https://`.

`grpc_tls_enabled: false` fuerza HTTP/2 sin cifrar en el puerto gRPC de
clientes, también cuando hay un certificado definido. El puerto de Raft no
cambia. Úsalo solo en una red de confianza, o detrás de un proxy que termina TLS
para los clientes.

Usa `grpc_certificate` cuando el puerto de Raft y el puerto gRPC de clientes
sirven a dominios de confianza distintos. Un certificado interno del clúster
suele ser correcto para Raft, pero los clientes necesitan un certificado que
reconozca su almacén de confianza (*trust store*).

`grpc_batch_max_in_flight` define cuántas operaciones puede ejecutar a la vez un
stream de `BatchExecute` antes de que el servidor aplique contrapresión
(*back-pressure*). Consulta [API gRPC](/docs/grpc-api).

## Transporte entre pares del clúster {#cluster-peer-transport}

En modo clúster, CamusDB usa los endpoints HTTP de los demás nodos para las
solicitudes internas, por ejemplo los cambios de esquema reenviados. Si esos
endpoints sirven HTTPS, define `peer_tls_enabled: true`.

```yaml
peer_tls_enabled: true
```

Una entrada de `http_peers` con un esquema `https://` explícito tiene prioridad
sobre este ajuste para ese par. Si el TLS entre pares está desactivado, el
secreto compartido de los nodos para las rutas internas se envía por HTTP sin
cifrar. Al arrancar, CamusDB escribe advertencias en el log para las
configuraciones de clúster con tráfico sin cifrar entre nodos o hacia los
clientes.

## Dashboard {#dashboard}

El dashboard del operador está activado por defecto en el puerto HTTP.

```yaml
dashboard_enabled: true
dashboard_refresh_seconds: 2
```

Con `dashboard_enabled: false`, las páginas y los endpoints del dashboard
devuelven 404. Con la autenticación desactivada, ábrelo desde el nodo con
`localhost` o con una dirección de loopback. Con la autenticación activada, el
dashboard usa una cookie de sesión y aplica los privilegios del usuario. Para
más información, consulta [Dashboard del operador](/docs/operator-dashboard).

## Logs de commit y rollback {#transaction-lifecycle-logs}

El servidor registra los commits y rollbacks de transacciones en el nivel
`Debug` de la categoría `CamusDB.Core.Transactions.KvTransactionsManager`.
La configuración de desarrollo oculta estos mensajes. Para verlos, inicia el
servidor con la variable de entorno
`CAMUS_LOG_FILTERS=CamusDB.Core.Transactions.KvTransactionsManager=Debug`.

## Log de consultas lentas {#slow-query-log}

El log de consultas lentas está desactivado por defecto.

```yaml
slow_query_log_enabled: false
slow_query_log_threshold_ms: 1000
slow_query_log_max_entries: 200
slow_query_log_max_sql_length: 4096
```

Actívalo cuando diagnostiques un nodo. Registra las sentencias lentas en memoria,
y `SHOW SLOW QUERIES` las muestra. El log es local del nodo, y un reinicio lo
vacía. Puedes activarlo en tiempo de ejecución. Consulta
[Log de consultas lentas](/docs/slow-query-log).

## Estadísticas de sentencias y uso de índices {#statement-statistics-and-index-usage}

Usa las [estadísticas de sentencias](/docs/statement-stats) para encontrar formas
de consulta costosas, y el [uso de índices](/docs/index-usage) para encontrar
índices que no se usan.

```yaml
statement_stats_enabled: false
statement_stats_max_shapes: 2000
index_usage_enabled: true
```

Los dos interruptores pueden cambiar en tiempo de ejecución. Un cambio de la
capacidad de formas necesita un reinicio. Las dos funcionalidades cuentan en
memoria en cada nodo. Un reinicio pone sus conteos en cero.

## Sharding por rangos de claves y división de rangos {#key-range-sharding-and-range-splits}

`key_range_sharding` está desactivado por defecto para los clústeres nuevos. Un
clúster registra su modo de enrutamiento cuando se crea, y un reinicio no puede
cambiarlo para los datos existentes.

```yaml
key_range_sharding: false
```

Cuando está activado, los espacios de claves de las tablas y de los índices se
pueden dividir por rango de claves. Las divisiones están desactivadas hasta que
defines un umbral. Las divisiones por cantidad usan `range_split_threshold`. Las
divisiones por carga usan `range_split_load_threshold`, con una compuerta de
profundidad de cola y una compuerta opcional de espera de commit.

```yaml
kahuna:
  range_split_threshold: 0        # por defecto: desactivado
  range_split_load_threshold: 0   # por defecto: desactivado
```

Las demás claves de división y de merge están en la
[referencia de ajustes](/docs/settings-reference#kahuna-keys). Consulta
[Sharding por rangos de claves](/docs/key-range-sharding) y
[`SHOW RANGES`](/docs/show-ranges).

## Retención de los resultados de las transacciones {#transaction-outcome-retention}

Kahuna puede conservar el resultado final de una transacción después de que
termina. CamusDB usa estos registros para continuar una finalización, o para
diagnosticar un commit incierto. Por defecto, un registro se conserva durante
300000 ms (5 minutos), con un máximo de 10000 registros. Para una investigación
o una ejecución larga de inyección de fallos, sube los dos valores a la vez.

```yaml
kahuna:
  transaction_outcome_retention_ttl_ms: 600000
  transaction_outcome_retention_max: 100000
```

`transaction_outcome_retention_ttl_ms` define el límite de edad, y `0` desactiva
la poda por edad. `transaction_outcome_retention_max` define el número máximo de
registros. Si el límite de cantidad desaloja los registros primero, un límite de
edad grande no ayuda.

## Sección del motor Kahuna {#kahuna-engine-section}

El mapa `kahuna:` ajusta [Kahuna](/docs/concepts#kahuna), la capa transaccional
de key/value de cada nodo. A través de Kahuna, también ajusta
[Kommander](/docs/concepts#kommander) (la biblioteca de Raft) y el motor de
almacenamiento. El motor es RocksDB por defecto, y SQLite y
[Solarium](https://solariumdb.github.io/) son las alternativas. Consulta
[Arquitectura: componentes de almacenamiento](/docs/architecture#storage-components).

El mapa se aplica en modo standalone y en modo clúster. Una clave sin definir usa
los valores base de CamusDB para el modo. El nodo lee el mapa al arrancar, y un
cambio necesita un reinicio. [Claves de Kahuna](/docs/settings-reference#kahuna-keys)
lista las claves y sus valores por defecto. Una clave desconocida detiene el
nodo al arrancar, y el mensaje de error lista las claves aceptadas. El bloque
`kahuna:` comentado de `CamusDB/Config/config.yml` describe cada clave.

`storage_revision` nombra el directorio bajo `{data_dir}/kv` que abre Kahuna.
Los valores base de CamusDB lo fijan, junto con la revisión del WAL, a la
disposición actual de las claves. No lo cambies a una revisión anterior para
llegar a datos más antiguos. Un servidor que encuentra el directorio de una
revisión anterior no lo modifica. Para mover datos entre revisiones, usa un
[dump lógico y una reimportación](/docs/logical-dump-and-reimport).

Kahuna atiende las claves y los locks con un conjunto fijo de workers en memoria
llamados actores (`key_value_workers` y `locks_workers`). Cada actor de
key/value guarda en caché las entradas que atiende, y las desaloja de dos
maneras.

- Un límite de tamaño: `max_entries_per_actor` y `max_bytes_per_actor`.
- Un barrido periódico: en cada `collection_interval_ms`, una pasada desaloja
  hasta `cache_entries_to_remove` entradas más antiguas que `cache_entry_ttl_ms`.

Tres claves controlan la compactación del log de Raft. `compact_every_operations`
define cada cuánto ocurre, `compact_number_entries` define cuántas entradas
recientes se conservan, y `max_entries_per_compaction` limita una pasada.
`compact_every_operations` cuenta batches del WAL persistidos, y un batch puede
tener muchas entradas. Con el log de Raft en RocksDB, una pasada también elimina
los archivos que están por debajo del límite de compactación persistido. Esto
significa que puede liberar más disco del que sugiere
`max_entries_per_compaction`.

Los backends de almacenamiento son `memory`, `sqlite`, `rocksdb` y `solarium`.
RocksDB guarda las escrituras recientes en buffers de memoria (memtables), y
después hace flush de ellas a archivos ordenados en disco (archivos SST).
Consulta [El backend de RocksDB](/docs/storage#the-rocksdb-backend).

`kahuna.rocksdb_direct_reads` está desactivado en los valores base de CamusDB.
Con lecturas con buffer, una lectura que no encuentra el dato en la caché de
bloques (*block cache*) de RocksDB se puede servir desde la caché de páginas
(*page cache*) del sistema operativo. Esto ayuda cuando el mismo disco también
atiende los fsync del WAL de Raft. Para leer solo de la caché de bloques de
RocksDB, sin pasar por la caché de páginas, defínelo como `true`.

### Daños en el almacenamiento y entradas del log perdidas {#storage-damage-and-lost-log-entries}

Con RocksDB o Solarium, un almacén que detecta daños deja de servir datos. El
nodo cede el liderazgo y no se postula como candidato, y no reescribe los
archivos dañados. Una lectura que devuelve `CADB0837 StorageCorrupted` falló. No
significa que no haya filas. No reintentes este error como si fuera un conflicto
transitorio. Consulta la
[salud del almacenamiento](/docs/cluster#check-storage-health).

Después de un reinicio, `kahuna.raft_lost_acknowledged_entries_policy` controla
qué hace una réplica que descubre que perdió entradas del log cuya recepción
había confirmado.

| Valor | Comportamiento |
| --- | --- |
| `quarantine` (por defecto) | La réplica no vota ni se postula como candidata hasta que su líder la repara. Con una sola réplica, ningún par puede repararla. Entonces la partición no tiene líder, y se escribe una entrada de log de nivel Critical. |
| `accept_and_log` | Escribe la pérdida en el log, y continúa. Esto desactiva la protección. No restaura las entradas. Con una sola réplica, la pérdida es permanente. |

Un cambio de la política necesita un reinicio. Es independiente de la reparación
de un almacenamiento dañado, o de una restauración desde un
[backup](/docs/backup-and-restore).

Solarium también detiene el servicio y reporta un fallo cuando detecta
corrupción. SQLite no tiene checksums de página, y su reproducción del WAL se
puede detener en un frame dañado. Sus metadatos de Raft usan
`synchronous=NORMAL`, sin importar el valor de `wal_sync_writes`. Ten en cuenta
que un endpoint que informa buena salud no verifica cada byte almacenado.

### Motor de almacenamiento Solarium {#solarium-storage-engine}

[Solarium](https://solariumdb.github.io/) es un motor de key/value de código
administrado. Puede guardar el estado de KV y el WAL de Raft. No necesita una
biblioteca nativa. CamusDB incluye sus proveedores, y no necesitas una DLL de
extensión.

```yaml
kahuna:
  storage: solarium
  wal_storage: solarium
  solarium_environment: default
```

Todos los nodos deben usar los mismos `storage` y `wal_storage`. Los archivos de
Solarium y de RocksDB no son compatibles. Para cambiar de motor, usa un
[dump lógico y una reimportación](/docs/logical-dump-and-reimport). El bootstrap
de PITR con `pitr_bootstrap_from` necesita RocksDB en las dos capas.

`solarium_environment` selecciona la E/S de archivos de las dos capas de
Solarium. `default` es el entorno portable. `io_uring` necesita un kernel de
Linux que pueda crear un ring, y si no, el nodo no se inicia. Los ajustes de
RocksDB y los ajustes de los shards del WAL no se aplican a Solarium, excepto
las dos claves de presupuesto compartido que se describen abajo.

#### Presupuestos de caché y de memtables {#managed-memory-budgets}

Solarium guarda las entradas de las memtables y los bloques de datos en caché en
memoria nativa. Las particiones de índice y de filtro, cerca del 2% de los bytes
de las tablas, son memoria administrada. Esto significa que los presupuestos
compartidos de caché y de memtables quedan fuera del límite del heap del GC,
pero cuentan para la memoria total del nodo o del contenedor.

`rocksdb_shared_memory_budget_mb` y `rocksdb_shared_memtable_budget_mb` definen
los presupuestos compartidos de caché y de memtables de Solarium. Los
presupuestos positivos son compartidos, sin importar el valor de
`rocksdb_shared_memory`. Ese interruptor solo se aplica a RocksDB. Los
presupuestos de `prod` sin definir se calculan a partir de la memoria de la
máquina o del contenedor, como en RocksDB. Los valores explícitos tienen
prioridad.

El log de arranque muestra estos presupuestos como nativos. Deja espacio para
ellos junto al heap administrado.
[Estadísticas de recursos del nodo](/docs/node-stats) muestra
`gc_memory_limit_bytes`.

La unidad de flush del WAL de Solarium, con margen, es de 256 MiB. El
presupuesto de memtables calculado intenta cubrirla, pero se detiene en la mitad
de la caché compartida. Con un tamaño de caché del 10%, la unidad cabe a partir
de unos 5 GiB de memoria de la máquina. Un nodo más pequeño puede escribir en el
log advertencias sobre flushes forzados del WAL. Para evitarlas, define los dos
presupuestos explícitamente.

#### Ritmo de flush y de compactación {#flush-and-compaction-pacing}

Para RocksDB y Solarium, `storage_compaction_rate_mbps` limita las escrituras de
flush y de compactación del key/value store, en MB/s decimales. Cero o sin
definir no las limita. `storage_max_background_compactions` define el número de
compactaciones en paralelo, y cero o sin definir usa el valor por defecto del
motor. Los dos son no negativos, y un cambio necesita un reinicio.

Solarium hace una compactación a la vez por defecto, sin límite de ritmo.
Definir un ritmo también permite max(2, CPUs / 2) compactaciones, a menos que
definas la concurrencia. RocksDB usa max(2, CPUs / 2) por defecto. Elige el
ritmo según el disco y el workload. Con muy poco ancho de banda, se acumulan
compactaciones pendientes. Entonces las escrituras se pueden volver más lentas.

### Validación al aplicar en una fase {#one-phase-apply-time-validation}

`kahuna.one_phase_apply_time_validation` está activado por defecto. Permite que
una transacción elegible de lectura, modificación y escritura
(*read-modify-write*) haga commit en una sola ronda durable de Raft. La
transacción debe tener una sola partición participante, con su ancla en esa
partición, y un conjunto de lectura que se pueda validar ahí. Las transacciones
entre particiones usan el commit en dos fases.

`kahuna.staged_base_fence_retention_ms` (por defecto `600000`) define hasta qué
punto del pasado recuerda la barrera de validación las claves escritas en
transacciones. Deberías definirlo por encima de la duración más larga de
transacción que permitas. Si no, una transacción larga puede devolver un error.
Su base de validación puede ser más antigua que la ventana.

Trata el ajuste como un interruptor de todo el clúster.

- Dales a todos los nodos los mismos valores para las dos claves.
- Durante un rolling upgrade entre versiones de Kahuna, define
  `one_phase_apply_time_validation: false` hasta que todos los nodos admitan la
  comprobación.
- Si inicias un directorio de datos o un snapshot más antiguo que el ledger de
  commits confirmados (*committed-head ledger*), inícialo una vez con el ajuste
  desactivado, y deja que ocurra un checkpoint. Después, quita ese ajuste y
  reinicia.

### Entradas del log por commit {#log-entries-per-commit}

Kahuna.Core 1.19.0 agrega dos ajustes de arranque que pueden reducir el número de
entradas del log de Raft que se escriben para las transacciones durables. Los dos
tienen el valor `false` por defecto.

- `kahuna.durable_merge_adjacent_settles` combina en una sola entrada del log las
  operaciones adyacentes que aplican escrituras con commit confirmado. La entrada
  combinada usa el formato de settlement existente, y no necesita un orden
  especial de actualización.
- `kahuna.durable_one_phase_bundle_entry` escribe el registro, la preparación y
  la decisión de un commit en una fase en una sola entrada. Antes de activarlo en
  cualquier nodo, actualiza todos los nodos a builds con Kahuna.Core 1.19.0 o
  posterior. Mantén esos builds en los nodos que se unen o que reproducen un log
  con entradas agrupadas (*bundle entries*).

Puedes desactivar cualquiera de los dos ajustes. Desactivar el ajuste de
entradas agrupadas cambia las escrituras futuras. Los nodos todavía necesitan un
build compatible para leer las entradas que ya están en el log.

### Retención persistente de revisiones MVCC {#persistent-mvcc-revision-retention}

Kahuna guarda varias versiones de cada fila. Así, los lectores ven un snapshot
consistente ([MVCC](/docs/concepts#mvcc)). Cada versión se guarda en la capa de
key/value. Esto significa que, si no se poda el historial, el historial y el uso
de disco de una tabla muy usada crecen durante toda la vida del almacén.

Cuando las dos claves de retención no están definidas, el historial se conserva
por edad, alineado con la ventana de recuperación a un punto en el tiempo
(`kahuna.pitr_window_seconds`, por defecto `3600`). Las restauraciones dentro de
la ventana siguen siendo válidas, y se puede recuperar el espacio de las
revisiones más antiguas. Las lecturas de snapshots más antiguos que la edad de
retención no están garantizadas. Una rama fija el snapshot desde el que se hizo
el fork, y la recuperación de espacio respeta esa fijación.

- `kahuna.persistent_revision_retention_age_seconds` define un límite de edad
  explícito. Debe ser al menos la ventana de PITR, y `0` desactiva la poda por
  edad.
- `kahuna.persistent_revision_retention_count` define un límite de revisiones
  por clave. El valor por defecto `0` lo desactiva. Un límite de cantidad puede
  eliminar historial dentro de la ventana de PITR en las claves muy usadas.
  Deberías preferir el límite de edad.

### Agregación de escrituras {#write-aggregation}

Kahuna agrupa las escrituras de key/value en batches de Raft antes de la
replicación. Por defecto, un thread de temporizador dedicado despierta al batch
cuando llega su plazo. Un batch también se puede enviar antes, cuando alcanza el
tamaño aprendido de la carga reciente.

| Clave | Valor por defecto | Efecto |
| --- | --- | --- |
| `kahuna.key_value_write_max_in_flight_batches_per_partition` | `1` | Los batches de una partición que pueden esperar a Raft al mismo tiempo. Cámbialo solo después de una prueba A/B con tu workload. |
| `kahuna.key_value_write_linger_ms` | `0` standalone, `1` clúster | Cuánto puede esperar la escritura más antigua en la cola, mientras no hay ningún batch en curso, antes de que se envíe un batch. |
| `kahuna.key_value_write_max_batch_items` | `512` | El máximo de elementos en un batch. |
| `kahuna.key_value_write_post_completion_hold_ms` | `0` standalone, `1` clúster | Cuánto espera el agregador después de que se completa un batch antes de enviar el siguiente. |
| `kahuna.key_value_write_precise_wake` | `true` | Usa un thread de temporizador dedicado para despertar al agregador. Puede despertarlo más cerca del plazo. |
| `kahuna.key_value_write_fill_target_trigger` | `true` | Envía un buffer en cuanto alcanza el objetivo de llenado aprendido, y no siempre espera al temporizador. |

El modo standalone envía un batch en cuanto la partición está lista. Un nodo con
poca CPU y alta concurrencia puede definir los dos retrasos en `1` ms para
acumular batches más grandes, a costa de más latencia. Un clúster de un nodo usa
los valores por defecto del clúster. Los ajustes explícitos tienen prioridad
sobre los valores por defecto en los dos modos.

### Garbage collection y batches de escrituras {#garbage-collection-and-write-batching}

El servidor que se distribuye desactiva la adaptación dinámica de la garbage
collection de .NET. Esto ayuda a que un líder muy ocupado evite garbage
collections pequeñas y frecuentes cuando el agregador de escrituras hace ciclos
rápidos. Este valor por defecto puede aumentar el uso de memoria administrada en
reposo.

Si defines `DOTNET_GCDynamicAdaptationMode=1` con el GC de servidor y ciclos
cortos de batches de escrituras, el servidor escribe una advertencia en el log al
arrancar. Para ejecutarlo con la adaptación activada, define
`kahuna.key_value_write_precise_wake: false` y mantén
`kahuna.key_value_write_post_completion_hold_ms` en 1 o más.

### Column families de los shards del WAL de Raft {#raft-wal-shard-column-families}

Ocho claves `kahuna.wal_shard_*` reemplazan los ajustes de column family de
RocksDB del log de Raft. CamusDB no las define por defecto, y se aplican los
valores por defecto de Kommander. Se aplican cuando `kahuna.wal_storage` es
`rocksdb`.

| Clave | Valor por defecto de Kommander | Significado |
|-----|-------------------|---------|
| `wal_shard_write_buffer_size_mb` | `64` | El tamaño de la memtable de un shard. |
| `wal_shard_min_write_buffer_number_to_merge` | `2` | Las memtables inmutables que se combinan en un flush. |
| `wal_shard_max_write_buffer_number` | `4` | Las memtables de un shard. Debe ser mayor que la cantidad que se combina. |
| `wal_shard_level0_file_num_compaction_trigger` | `8` | Los archivos L0 que inician una compactación. |
| `wal_shard_level0_slowdown_writes_trigger` | `28` | Los archivos L0 a partir de los cuales las escrituras se vuelven más lentas. |
| `wal_shard_level0_stop_writes_trigger` | `44` | Los archivos L0 a partir de los cuales las escrituras se detienen. |
| `wal_shard_max_bytes_for_level_base_mb` | `256` de RocksDB | El tamaño del nivel base para la compactación por niveles. |
| `wal_shard_universal_compaction` | `false` | Usa la compactación universal, y no la compactación por niveles. |

Las unidades de flush más grandes pueden reducir la amplificación de escritura
en el log de Raft. Sin embargo, también aumentan la presión de memoria y el
trabajo de reproducción al reiniciar. Con la compactación universal, se ignora `wal_shard_max_bytes_for_level_base_mb`.

### Perfil de memoria {#memory-profile}

`memory_profile` (o `--memory-profile`) selecciona los valores por defecto de los
cuatro tamaños de caché que se describen abajo. No cambia la cantidad de workers
ni la durabilidad. Una aplicación solo puede notar el perfil en la frecuencia con
la que una lectura viene de la caché.

| Perfil | Caché de bloques | Subpresupuesto de memtables | Cachés de los actores | Total |
|---------|-------------|---------------------|--------------|-------|
| `prod` (por defecto) | 10% de la memoria de la máquina, hasta 2 GiB | Una cuarta parte de la caché de bloques, que se sube a la unidad de flush del log de Raft cuando es posible, hasta 1 GiB | Topes basados en el 6.25% del presupuesto del heap administrado. Consulta el [tamaño de las cachés](#cache-defaults-proportional-to-memory). | Depende del motor y del límite del heap. |
| `dev` | 64 MiB | 16 MiB | 32 MiB | Unos 96 MiB, en cualquier máquina. |

Usa `dev` para un nodo que comparte una máquina de desarrollo con tu aplicación.
Sus presupuestos son fijos. Esto significa que el nodo tiene el mismo tamaño en
una estación de trabajo de 64 GiB y en un contenedor de 2 GiB. Cuando el
conjunto de trabajo (*working set*) es más grande que la caché, `dev` cuesta
throughput. Consulta la medición de TPC-C en
[Valores por defecto de las cachés proporcionales a la memoria](#cache-defaults-proportional-to-memory).
No uses `dev` en un servidor.

Un presupuesto `kahuna.*` explícito siempre tiene prioridad sobre el perfil.
Puedes combinar `dev` con un presupuesto más grande.

Las cachés son límites, y se llenan a medida que se usan. Una ráfaga de
escrituras grandes puede llevar la memoria residente muy por encima del total de
las cachés. Las asignaciones administradas transitorias y el garbage collector de
.NET causan la mayor parte de ese pico. El garbage collector de servidor es el
valor por defecto, con un heap por cada núcleo. `DOTNET_gcServer=0` cambia esa
parte del uso de memoria. Es un ajuste del runtime, y no un ajuste de CamusDB.

`CAMUS_THREADPOOL_MIN_THREADS` reemplaza el mínimo de worker threads de .NET. El
valor por defecto es `1024` worker threads y `512` threads de completion port.
Úsalo para pruebas de carga o diagnósticos, cuando las métricas del runtime
muestran trabajo en cola en el thread pool. Es una variable de entorno, y se lee
cuando se inicia el proceso.

### Valores por defecto de las cachés proporcionales a la memoria {#cache-defaults-proportional-to-memory}

Con `memory_profile: prod`, la mayoría de las claves sin definir conservan el
valor por defecto de Kahuna. Los cuatro tamaños de caché son distintos. Si no
los defines, CamusDB los calcula al arrancar a partir de la memoria del nodo. Se
usan dos tamaños de memoria.

- La memoria de la máquina determina el tamaño de la caché de bloques y del presupuesto de memtables. Es el límite de cgroup del contenedor, si hay uno definido.
  Si no, es la RAM física.
- El presupuesto del heap administrado determina el tamaño de las cachés de los actores. Es el límite del GC: un límite estricto explícito, el valor por defecto del runtime en un contenedor
  (normalmente el 75% del límite del contenedor), o la memoria de la máquina.

RocksDB y Solarium guardan estos presupuestos de almacenamiento en memoria
nativa, fuera de un límite estricto del heap de .NET, pero cuentan para el límite
del contenedor. Deja espacio para los dos cuando definas `DOTNET_GCHeapHardLimit`
o un límite similar del runtime.

Una medición llevó a este comportamiento. Con una caché de bloques fija de
320 MiB, un conjunto de trabajo de TPC-C de 1.2 GB necesitaba una lectura de disco
para casi cada sentencia. Cuando la caché se dimensionó según la máquina, el
mismo workload pasó de 24.5 a 119.6 transacciones por segundo, con 8 clientes.

| Clave | Valor calculado cuando no está definida | Límites |
|-----|---------------------|-------|
| `rocksdb_shared_memory_budget_mb` | 10% de la memoria de la máquina. | De 64 MiB a 2 GiB. El mínimo de 320 MiB no se aplica en nodos pequeños. |
| `rocksdb_shared_memtable_budget_mb` | Una cuarta parte de la caché de bloques, que se sube a la unidad de flush del log de Raft cuando es posible. | De 16 MiB a 1 GiB. El mínimo de 128 MiB no se aplica en nodos pequeños. |
| `max_bytes_per_actor` | Una cuota del presupuesto de las cachés de los actores, o hasta cuatro cuotas con un presupuesto del heap administrado de al menos 2 GiB. | De 1 MiB a 2 GiB por actor. |
| `max_entries_per_actor` | `max_bytes_per_actor` dividido entre unos 512 B. | De 2k a 4M. El mínimo de 10k no se aplica en nodos pequeños. |

El presupuesto de las cachés de los actores es el 6.25% del presupuesto del heap
administrado, con un mínimo de 64 MiB. Una cuota es ese presupuesto dividido
entre `key_value_workers`. Con un presupuesto del heap de 2 GiB o más, cada
actor puede usar cuatro cuotas, hasta el presupuesto de las cachés de los
actores. Esto les da más espacio a los actores muy ocupados. Cuatro cuotas por
actor permiten un tope combinado de hasta cuatro veces el presupuesto antes de
que se apliquen los límites por actor de la tabla.

Por ejemplo, con un heap administrado de 8 GiB y 32 workers, el presupuesto de
las cachés de los actores es de 512 MiB. Cada worker puede guardar en caché
hasta 64 MiB, con un tope combinado de 2 GiB. Para ajustar el tope a tu
workload, define `max_bytes_per_actor` y `max_entries_per_actor`
explícitamente.

El key/value store y el WAL de Raft comparten los dos presupuestos de RocksDB.
Consulta [Memoria compartida de RocksDB](/docs/storage#shared-rocksdb-memory).

El subpresupuesto de memtables se descuenta del presupuesto de la caché de
bloques, y no debe ser más grande. Los dos valores se comparan después de
combinar todas las capas. Esto significa que reemplazar solo uno de ellos puede
dar un par no válido, como un total de 100 MiB con un presupuesto de memtables
explícito de 512 MiB. Define los dos valores juntos. El valor por defecto
calculado de las memtables no supera el total.

Cuando `rocksdb_shared_memory` está activado, y tanto el key/value store como el
WAL de Raft usan RocksDB, CamusDB intenta mantener el presupuesto de memtables
calculado lo bastante grande para la unidad de flush del log de Raft. La unidad
es de 192 MiB con los ajustes por defecto de los shards del WAL. Si en un
contenedor pequeño ese presupuesto no cabe en la mitad de la caché de bloques,
CamusDB usa el valor más pequeño, y Kommander escribe una advertencia en el log
al arrancar. Para corregirlo, sube los dos presupuestos de RocksDB
explícitamente, o reduce los tamaños de los shards del WAL.

## Errores de validación {#validation-errors}

Una configuración no válida detiene el nodo al arrancar con `InvalidConfig`.

| Condición |
|-----------|
| Un `mode` desconocido, o un `memory_profile` que no es `prod` ni `dev`. |
| Un puerto fuera del rango de 1 a 65535. |
| Un número distinto de `http_peers` y de `peers`. |
| Un `default_isolation_level` no válido. |
| Un `range_lock_expires_ms` demasiado corto para el intervalo de recolección. |
| Un `transaction_finalize_retry_budget_ms` por debajo del presupuesto mínimo seguro. |
| Un `spill_threshold_rows` o un `spill_merge_fan_in` de 0 o menos. |
| Un `large_value_rewrite_batch_rows` de 0 o menos, o mayor que la mitad de `max_mutations_per_transaction` cuando ese límite está activado. |
| Un `slow_query_log_threshold_ms` menor que 0, o una capacidad de consultas lentas menor que 1. |
| Un límite de la caché del parser menor que 0, o un intervalo de barrido menor que 1. |
| Una clave `kahuna` desconocida, o un `kahuna.storage` o un `kahuna.wal_storage` desconocidos. |
| Un `kahuna.raft_lost_acknowledged_entries_policy` no válido (los valores son `quarantine` y `accept_and_log`). |
| Un `kahuna.solarium_environment` no válido, o un ritmo o una concurrencia de compactación negativos. |
| Un `kahuna.start_election_timeout_ms` igual o mayor que `kahuna.end_election_timeout_ms`. |
| Un `kahuna.recent_heartbeat_ms` efectivo igual o mayor que el `kahuna.heartbeat_interval_ms` efectivo. |
| Un `kahuna.staged_base_fence_retention_ms` de 0 o menos. |
| Un `kahuna.persistent_revision_retention_count` o un `kahuna.persistent_revision_retention_age_seconds` negativos. |
| Un `kahuna.persistent_revision_retention_age_seconds` mayor que cero, pero menor que el `kahuna.pitr_window_seconds` efectivo. |
| Un `kahuna.wal_shard_write_buffer_size_mb` o un `kahuna.wal_shard_max_bytes_for_level_base_mb` fuera del rango de 1 a 65536. |
| Un conteo `kahuna.wal_shard_*` fuera del rango de 1 a 64. |
| Un `kahuna.wal_shard_max_write_buffer_number` efectivo igual o menor que el `kahuna.wal_shard_min_write_buffer_number_to_merge` efectivo. |
| Triggers `kahuna.wal_shard_level0_*` efectivos que no aumentan estrictamente. |
| Un ajuste de división de rangos que no se puede cumplir, como una ventana. |

Para la documentación inline de cada campo, consulta `CamusDB/Config/config.yml`.
