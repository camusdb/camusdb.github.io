---
sidebar_position: 7.4
translation_source: 8edd0438679b3e40963a1ec385e5f2f7a0c03d4b
---

# Pruebas de caos con Caraxes

![Un dragón de neón que ataca pirámides brillantes de bases de datos](/img/caraxes.png)

Caraxes es el arnés de pruebas que ataca CamusDB a propósito. Inicia un clúster
real en Docker, le envía carga SQL e inyecta fallos, como caídas y particiones
de red. Después comprueba que ningún dato con commit confirmado se perdió ni se
corrompió, y da un veredicto PASS o FAIL con la evidencia.

Las pruebas unitarias en un nodo no pueden mostrar qué pasa cuando un líder
muere durante un commit o cuando un disco se atasca bajo carga. Caraxes hace que
estos eventos sean repetibles y comprueba el resultado. Está en el repositorio
[`camusdb-caraxes`](https://github.com/camusdb/camusdb-caraxes) y genera la
carga con [`CamusDB.Workload`](/docs/workload-utility).

Un PASS es evidencia sobre una ejecución. Un build o un calendario de fallos
diferente necesita una ejecución nueva.

La tabla lista fallos que encontró Caraxes. Ahora sus verificaciones protegen
contra ellos.

| Área | Fallo |
|---|---|
| Atomicidad | Las transferencias bancarias cambiaron el saldo total bajo contención. Esto significa que una transferencia no era atómica. |
| Scans | Los scans devolvieron conteos incompletos mientras había escrituras en curso. Una verificación después de la ejecución no podía verlos. |
| Replicación | Se sobrescribieron escrituras confirmadas al cliente cuando dos nodos aplicaron valores diferentes en la misma revisión. |
| Recuperación | Defectos en la recuperación después de una caída y en la reelección, también al volver a unirse al clúster y en la transferencia de [líder](/docs/concepts#leader). |
| Discos | Comportamiento incorrecto con un disco lleno o atascado. |
| Ubicación | Defectos de ubicación / división de rangos / balanceador de líderes que aparecen cuando todas las [particiones](/docs/concepts#partition) tienen trabajo. |
| Medición | Resultados de rendimiento falsos, por ejemplo por un cliente saturado o por una comparación de builds. |

## Inicio rápido {#quick-start}

Una ejecución necesita tres cosas en el host.

- SDK de .NET 10
- Docker con `docker compose`
- Una copia del código de CamusDB, por defecto en `~/camusdb`

Ejecuta los comandos de esta página desde la raíz del repositorio de Caraxes.
Este comando inicia el escenario smoke.

```bash
dotnet run --project Caraxes -- run --scenario scenarios/smoke-optimistic.yml
```

Caraxes construye la imagen del nodo desde `docker/Dockerfile` en tu copia del
código de CamusDB. Esto significa que una ejecución prueba el código que está en
tu disco. CI puede usar el código de salida directamente. Consulta
[Códigos de salida](#exit-codes).

## Cómo funciona una ejecución {#how-a-run-works}

`run` hace el ciclo completo en ocho pasos.

1. Publica `CamusDB.Workload` desde la copia del código de CamusDB.
2. Inicia el clúster y espera hasta que todos los nodos estén listos.
3. Hace la carga inicial de los datos.
4. Espera `settle_seconds` (30 por defecto) para que el liderazgo de las
   particiones se estabilice.
5. Inicia el workload medido, con el calendario de fallos en paralelo.
6. Recoge los resultados del workload y los datos de los nodos, como los logs y
   los crash dumps.
7. Relaciona los fallos con los errores y escribe el veredicto.
8. Elimina el clúster, salvo que `teardown` sea `false`.

```mermaid
sequenceDiagram
    participant CX as Caraxes
    participant W as Contenedor del workload
    participant N as Nodos camus1 ... camusN
    CX->>N: Inicia el clúster, espera hasta que esté listo
    CX->>W: init
    W->>N: Hace la carga inicial de los datos por TLS
    par Ejecución medida
        W->>N: SQL por TLS
    and Calendario de fallos
        CX->>N: Inyecta y sana fallos
    end
    W-->>CX: Resultados del workload
    N-->>CX: Métricas, logs, crash dumps
    Note over CX: Escribe el veredicto PASS o FAIL
    CX->>N: Elimina el clúster, salvo que teardown sea false
```

El workload es un contenedor de un solo uso en la red de Docker del clúster. Se
conecta a los nodos por TLS con sus nombres internos del clúster, y no tienes
que cambiar la confianza en los certificados del host.

El comando `run` tiene cuatro opciones que se usan a menudo.

| Opción | Efecto |
|---|---|
| `--tag <name>` | Guarda la ejecución en un directorio separado, `runs/scenarios/<scenario>-<tag>`. Si la omites, una ejecución reemplaza a la anterior. |
| `--skip-build` | Reutiliza la imagen existente. |
| `--run-root <dir>` | Define el directorio de la salida de la ejecución. El valor por defecto es `./runs`. |
| `--correctness-only` | Muestra el tiempo de recuperación y la recuperación del throughput, pero no hacen fallar la ejecución. Úsala en máquinas de CI de velocidad desconocida. Las verificaciones de corrección se aplican como siempre. |

## Archivos de escenario {#scenario-files}

Un escenario es un archivo YAML. Su `name` es obligatorio y sigue el patrón
`[a-z0-9][a-z0-9-]*`. Este escenario mata un nodo al azar durante 20 segundos en
un workload bancario.

```yml
name: bank-kill
cluster:
  name: bank-kill
  nodes: 3
  replication_factor: 3
  locking: optimistic
  isolation: read_committed
workload:
  kind: bank
  rows: 20000
  target_ops: 400
  duration: 60s
nemesis:
  seed: 7
  events:
    - { at: 20s, fault: kill, target: random, duration: 20s }
checks:
  max_recovery_seconds: 45
```

| Bloque | Propósito |
|---|---|
| `cluster` | La forma del clúster y los ajustes de CamusDB. Consulta [Especificación del clúster](#cluster-spec). |
| `workload` | La carga que se genera. Consulta [Workloads](#workloads). |
| `nemesis` | Los fallos que se inyectan. El nombre viene de Jepsen. Consulta [Fallos](#faults). |
| `checks` | Las reglas para pasar y fallar. Consulta [Veredicto](#verdict). |
| `elle` | Los ajustes del verificador de aislamiento. Consulta [Elle](#isolation-checks-with-elle). |
| `backup_verify` | Verificaciones de restauración después de una ejecución con backups. Consulta [Backups](#backups-and-node-replacement). |
| `schema_verify` | Verificaciones después de un cambio de esquema en línea. Consulta [Cambios de esquema](#online-schema-changes). |
| `settle_seconds` | Espera después de la carga inicial para que el liderazgo se estabilice. Por defecto, `30`. `0` omite la espera. |
| `teardown` | Elimina el clúster después de la ejecución. Por defecto, `true`. |
| `capture_node_logs` | Guarda los logs de los nodos antes de eliminar el clúster. Por defecto, `true`. |
| `precondition_device_gb` | Escribe esta cantidad de datos sincronizados durante el calentamiento para llevar el disco del host a su estado estable. |
| `drain_observation_seconds` | Lee las métricas de los nodos durante este tiempo después de que termina el workload. |
| `drain_observation_interval_seconds` | Intervalo de esas lecturas de métricas. Por defecto, `15`. |
| `node_log_tail` | Líneas de cada log de nodo que se guardan. El valor por defecto, `0`, guarda todas las líneas. |

Una duración tiene la unidad `ms`, `s`, `m` o `h`, como en `250ms`. Un número
sin unidad indica segundos.

## Workloads {#workloads}

Cada tipo de workload tiene una verificación de corrección diferente. Elige el
tipo según el fallo que quieres detectar.

| `kind` | Qué hace | Qué detecta |
|---|---|---|
| `accounts` | Lectura, modificación y escritura sobre filas que no entran en conflicto. Es el valor por defecto. | Límites de throughput y recuperación después de los fallos. |
| `bank` | Transfiere dinero entre dos filas cualesquiera, entre particiones. | Un `SUM(balance)` que cambió, lo que significa que una transferencia no fue atómica. Esta verificación siempre está activa. |
| `fanout` | Transferencias bancarias entre dos tablas diferentes. Necesita `tables: 2` o más. | Lo mismo que `bank`, con carga en todas las particiones. Úsalo para pruebas de división de rangos / ubicación / failover. |
| `tokens` | Cada escritura elimina una fila e inserta su sucesora en una transacción. | Borrados perdidos / inserciones perdidas / una fila eliminada que vuelve / gastos dobles / entradas de índice desactualizadas. |
| `append` | Transacciones list-append de Elle. | Actualizaciones perdidas / write skew / read skew / lecturas sucias / lecturas de escrituras abortadas. |
| `rw` | Registros de lectura y escritura de Elle: lecturas de una sola fila y escrituras ciegas. | Las mismas anomalías en lecturas y escrituras puntuales, a través de la clave primaria / un scan / un índice / un join. |
| `predicate` | Lee grupos de filas con una cláusula `WHERE` y escribe filas en los grupos. | Fantasmas y write skew en lecturas con predicado, y un `COUNT(*)` que no coincide con las filas leídas. |

Una suma conservada no puede detectar todos los órdenes incorrectos de las
transacciones. Los tipos de Elle cubren ese vacío.

**Probe de scan en vivo.** `scan_probe_interval: 5s` envía `SELECT COUNT(*)` a
cada nodo gateway durante la ejecución. Un conteo incompleto hace fallar la
ejecución. Esto detecta defectos de scan que solo aparecen mientras hay
escrituras en curso.

**Workload de borrados.** Con el tipo `tokens`, una tabla tiene exactamente
`tokens` filas (2,000 por defecto) en cada estado con commit confirmado. Cada
movimiento lee una fila a través de un índice no único. Después elimina la fila
e inserta la versión siguiente. El índice no es único, y solo la detección de
conflictos del motor evita un gasto doble. Después de la ejecución, cada
posición debe tener exactamente una fila en la versión esperada.

**Divisiones de rango.** Con `key_range_sharding: true` y umbrales de división
en el bloque `kahuna:`, `fanout` les da a los rangos suficientes claves para
dividirse. Un nodo con ajustes de división incorrectos inicia con normalidad, y
no ocurre ninguna división. Define `checks.require_split: true` para que la
ejecución falle como VACUOUS cuando no ocurrió ninguna división. VACUOUS
significa que la ejecución no probó lo que dice probar. Consulta
[Sharding por rangos de claves](/docs/key-range-sharding).

### Verificaciones de aislamiento con Elle {#isolation-checks-with-elle}

[Elle](https://github.com/jepsen-io/elle) es el verificador de aislamiento del
proyecto Jepsen. Los tres workloads de Elle registran cada intento en
`history.edn`. Después de la ejecución, Elle busca en ese historial ciclos de
dependencias que el nivel de aislamiento prohíbe.

Compila y comprueba el jar de Elle una vez, y después ejecuta un escenario de
Elle.

```bash
tools/elle/build.sh     # compila elle-cli con Elle 0.2.8 en Docker
tools/elle/validate.sh  # lo ejecuta contra historiales con veredictos conocidos
dotnet run --project Caraxes -- run --scenario scenarios/append-smoke.yml
```

`build.sh` compila el jar en Docker, y se detiene con un error ante un jar con
otra versión de Elle. La última versión publicada de elle-cli incluye Elle
0.2.7, que tiene un defecto en su verificador de registros de lectura y
escritura. El host necesita Docker, git y `unzip`.

Las anomalías que hacen fallar la ejecución dependen del nivel de aislamiento.

| Nivel | Prohibidas |
|---|---|
| Read committed | G0 (ciclos de escritura), G1a (lecturas abortadas), G1b (lecturas intermedias), G1c (flujo circular de información). |
| Serializable | Las anomalías de read committed / G-single / G2-item / G2 / actualizaciones perdidas / inconsistencia interna. También una discrepancia del `COUNT(*)` con predicado cuando las dos lecturas comparten un snapshot de transacción. |
| Todos los niveles | Errores del estado final. Consulta el siguiente párrafo. |

Por defecto, el modelo sigue el nivel de aislamiento. Es `read-committed` en una
ejecución read committed, y `serializable` en las demás. El aislamiento por
defecto del clúster es `read_committed`. Ninguno de los dos modelos exige el
orden en tiempo real, y un snapshot de solo lectura puede quedar por detrás de una
escritura que ya devolvió su resultado. Define
`elle.consistency_models: strict-serializable` si quieres probar el orden en
tiempo real.

**Verificación del estado final.** Cuando los escritores se detienen, el
workload vuelve a leer cada clave que escribió. Compara el valor con su log de
intentos de escritura.

- Una lista debe contener cada append confirmado al cliente exactamente una vez.
- Un registro debe tener un valor que produjo una escritura confirmada al
  cliente o sin resolver.
- Todos los caminos de acceso, como la clave primaria y el índice, deben devolver
  el mismo valor.
- Un conteo de filas sobre el rango de claves detecta claves primarias
  duplicadas.

**Cómo llegan las sentencias al servidor.** `txn_mode` envía las mismas
transacciones por un camino diferente del servidor.

- `explicit` (por defecto): `BEGIN`, un viaje de ida y vuelta por sentencia, y
  después `COMMIT`.
- `autocommit`: cada sentencia es una transacción separada.
- `pipeline`: todas las sentencias en frames de pipeline.

`rw_access: secondary` y `rw_access: index` no funcionan en el modo `pipeline`.

**Historial demasiado corto.** Un clúster atascado puede pasar con un historial
casi vacío. `checks.min_committed_txns` hace fallar esa ejecución como VACUOUS.
`workload.stop_after_completed` termina la ejecución después de un número fijo
de operaciones. Así, la duración de la ejecución no depende de la velocidad de
la máquina.

```yml
workload:
  kind: rw                  # o append, predicate
  rw_key_type: int64        # int64 | string | numeric
  rw_access: pk             # pk | secondary | index | join
  txn_mode: explicit        # explicit | autocommit | pipeline
  stop_after_completed: 0   # 0 ejecuta la duración completa
checks:
  min_committed_txns: 1000
elle:
  gated: true               # false reporta los hallazgos sin hacer fallar la ejecución
```

| Clave de `elle` | Valor por defecto | Significado |
|---|---|---|
| `enabled` | `true` | Ejecuta la verificación. `false` no da un veredicto de aislamiento. |
| `jar` | `tools/elle/elle-cli-0.1.11-elle0.2.8-standalone.jar` | Ruta al jar de elle-cli que compila `build.sh`. |
| `image` | `eclipse-temurin:21-jdk` | Imagen de Docker que aporta `java`. Debe ser una imagen de JDK. |
| `consistency_models` | derivado | Vacío usa `serializable`, o `read-committed` en una ejecución read committed. |
| `anomalies` | ninguna | Anomalías adicionales que se buscan, como `G1a,G1b`. |
| `gated` | `true` | `false` muestra los hallazgos de Elle como `MEASURED, NOT GATED`. |
| `cycle_search_timeout_ms` | el valor por defecto de Elle | Súbelo si Elle devuelve `unknown`. |
| `heap_mb` | el valor por defecto de la JVM | Heap de la JVM para historiales largos. |
| `plots` | `false` | Diagramas de los ciclos. Necesita una imagen con Graphviz. |

Elle escribe `elle-result.json`. `valid? = true` pasa, y `false` falla.
`unknown` también falla. Significa que la búsqueda no demostró el modelo.

## Fallos {#faults}

El bloque `nemesis` inyecta fallos mientras el workload está en curso. Los
tiempos de los eventos se cuentan desde el inicio del contenedor del workload,
lo que incluye el `warmup` (15 s por defecto). Caraxes alinea cada fallo con los
resultados por segundo de `intervals.csv` según la hora UTC.

Cada evento tiene un tiempo `at` (`0s` por defecto), un `fault`, un `target`
(`random` por defecto) y una `duration` (`10s` por defecto). `nemesis.seed` es
`1` por defecto.

| Fallo | Qué hace | Cómo se sana |
|---|---|---|
| `kill` | Mata el proceso del nodo (SIGKILL). | Se reinicia el contenedor. |
| `stop` | Detiene el nodo de forma ordenada (SIGTERM). | Se reinicia el contenedor. |
| `pause` | Congela el proceso (SIGSTOP). Las conexiones siguen abiertas. | Se reanuda el proceso. |
| `partition` | Aísla el nodo de todos sus pares. | Se eliminan las reglas del firewall. |
| `slow` | Agrega latencia de red. Define `delay_ms`, `100` por defecto. | Se elimina el retraso. |
| `loss` | Descarta paquetes. Define `loss_percent`, `10` por defecto. | Se elimina la pérdida. |
| `fill-disk` | Escribe en `/data` hasta que el disco se llena. | Se elimina el archivo que llena el disco. |
| `slow-disk` | Limita la E/S del disco del nodo. | Se quita el límite. |
| `clock-skew` | Mueve el reloj de pared del nodo en `offset_ms` (+10 s por defecto). | Se restaura la hora real. |
| `leader-transfer` | Pasa el liderazgo de las particiones del nodo a otros nodos. Define `to` para elegir uno. | No necesita sanarse. |
| `remove-node` | Drena el nodo del clúster y después lo detiene. | No se sana. Es una reducción permanente del clúster. |
| `backup` | Hace un backup en línea bajo carga. | No necesita sanarse. |
| `add-node` | Arranca un nodo de reemplazo que se une al clúster. | El nodo se pone al día y se convierte en [votante](/docs/concepts#learner-and-voter). |
| `sql` | Ejecuta una sentencia SQL, como un cambio de esquema en línea. | No necesita sanarse. |
| `disk-corrupt` | Mata el nodo (SIGKILL) y daña un archivo de datos de su volumen. Consulta [Corrupción del almacenamiento](#storage-corruption). | Se reinicia el nodo. |
| `split` | Divide un espacio de claves de una tabla en su clave mediana. Consulta [Divisiones de rango](#range-splits). | No necesita sanarse. La ventana del fallo se cierra después de `duration`. |

| `target` | Nodo que recibe el fallo |
|---|---|
| Un nombre de nodo, como `camus2` | Ese nodo. |
| `random` | Un nodo elegido a partir de la semilla. Esto hace que la ejecución sea reproducible. |
| `leader` | El nodo que lidera más particiones cuando se dispara el evento. |
| `zone:<name>` | Todos los nodos de esa zona de fallo, a la vez. |

Define `heal: false` para dejar un fallo activo durante el resto de la
ejecución. Cuando termina el workload, Caraxes sana los fallos abiertos que
puede sanar. Un fallo con `heal: false` y un fallo `remove-node` siguen activos.

Un calendario `random` con semilla da un soak test de caos en lugar de una línea
de tiempo fija.

```yml
nemesis:
  seed: 42
  random:
    faults: [kill, pause, partition, slow, slow-disk]
    min_interval: 10s
    max_interval: 18s
    duration: 12s
```

`count` limita el número de fallos. El valor por defecto, `0`, inyecta fallos
hasta que termina el workload. `min_interval` es `10s` por defecto, y
`max_interval`, `20s`. `duration` es `10s` por defecto. Un calendario `random`
no puede elegir el fallo `sql`.

### Fallos de disco {#disk-faults}

`fill-disk` necesita `cluster.data_tmpfs_mb`, que pone `/data` en un disco RAM
con tamaño limitado. El nodo lleno debe rechazar las escrituras con `CADB0536`
(`InsufficientDiskSpace`). Después de que se libera el espacio, debe volver a
aceptar escrituras, y no debe necesitar un reinicio. Un disco RAM se pierde al
reiniciar. Esto significa que este fallo solo prueba la presión sobre el disco.

`slow-disk` limita el disco real que está detrás del volumen de datos del nodo.
Solo el disco es lento, y el resto del nodo está sano. El valor por defecto
`write_bps: 4096` actúa como un disco en pausa, y unos pocos MiB por segundo
actúan como un disco lento. `write_iops` y `read_bps` (`0` por defecto, sin
límite) agregan más límites. `device` define el `MAJ:MIN` del disco, que Caraxes
encuentra por defecto. `slow-disk` no funciona con `data_tmpfs_mb`.

```yml
nemesis:
  events:
    - { at: 4m, fault: slow-disk, target: camus1, duration: 30s }
    - { at: 7m, fault: slow-disk, target: camus2, duration: 60s, write_bps: 2097152 }
```

### Corrupción del almacenamiento {#storage-corruption}

`disk-corrupt` mata el nodo con SIGKILL, daña un archivo de datos de su volumen
y reinicia el nodo cuando el fallo se sana. No funciona con `data_tmpfs_mb`.
Caraxes registra cada daño en
`runs/clusters/<cluster>/storage-damage/storage-damage.jsonl`.

| Clave | Valor por defecto | Significado |
|---|---|---|
| `damage` | (obligatoria) | `bit-flip` / `truncate-tail` / `truncate-middle` / `chunk-shuffle` / `chunk-duplicate` / `chunk-replace`. |
| `damage_layer` | `store` | `store` para el key/value store, o `wal` para el log de Raft. |
| `damage_file` | `sst` | `sst` (el más grande) / `live-log` / `closed-log` / `manifest`. |
| `damage_seed` | `1` | Semilla del daño, para una ejecución reproducible. |
| `damage_count` | `2` | Bits para `bit-flip`, o bloques para `chunk-shuffle`. Los otros daños la ignoran. |

Consulta `scenarios/corrupt-store-sst-bitflip-rf1.yml` y
`scenarios/corrupt-store-sst-bitflip-rf3.yml`.

### Desfase de reloj {#clock-skew}

`clock-skew` necesita `cluster.clock_skew: true`. Solo mueve el reloj de pared
del nodo. `offset_ms` no puede ser `0` y debe estar dentro de ±12 horas. Ese
reloj alimenta el [reloj lógico híbrido](/docs/concepts#hlc) de CamusDB y los
timeouts que se basan en él. Las elecciones de Raft usan un reloj separado, y el
fallo no las afecta. Los escenarios incluidos prueban saltos desde más de 5
segundos hasta varios minutos. Una ejecución de ±2 segundos es el control.

```yml
cluster:
  clock_skew: true
nemesis:
  events:
    - { at: 15s, fault: clock-skew, target: camus1, duration: 20s, offset_ms: 10000 }
```

### Divisiones de rango {#range-splits}

`split` divide un espacio de claves de una tabla de la base de datos del
workload en su clave mediana. A la hora programada, llama a
[`POST /v1/cluster/split-range`](/docs/key-range-sharding#split-a-range-manually).
Primero le hace la solicitud al nodo destino, y después a los demás nodos. Sigue
el hint de líder, y reintenta los rechazos que pueden desaparecer con el tiempo.
La ejecución falla si una división programada no hizo commit o no empezó.

| Clave | Valor por defecto | Significado |
|---|---|---|
| `split_table` | `workload_accounts` | La tabla que se divide. |
| `split_index` | (espacio de filas) | Un índice de la tabla que se divide. `primary` o `<table>_pkey` nombra el índice primario. |
| `split_timeout_seconds` | `60` | Límite de tiempo de un evento de división. |
| `split_retries` | `60` | Intentos, con medio segundo entre ellos. |

Consulta `scenarios/bank-split-kill-window.yml`.

### Backups y reemplazo de nodos {#backups-and-node-replacement}

Con `cluster.backups: true`, el fallo `backup` hace backups durante la carga, y
Caraxes evalúa su costo. `backup_kind` es `incremental` (el valor por defecto),
`full` o `coordinated`.

Después, `backup_verify` comprueba en cuatro pasos que no se perdieron datos.

1. Hace un backup incremental final después de que se detiene la carga.
2. Lee una huella de los datos en vivo: el número de filas, `SUM(balance)` y
   `SUM(version)`.
3. Restaura la cadena de backups e inicia el clúster desde ella.
4. Lee la huella desde cada nodo y la compara con la de los datos en vivo.

La huella incluye `SUM(version)` porque las transferencias no cambian
`SUM(balance)`. `SUM(version)` crece con cada escritura, y detecta una
restauración que perdió las últimas escrituras.

`add-node` reemplaza un nodo que se perdió para siempre. Por defecto, siembra el
nodo nuevo desde la cadena de backups. El nodo reproduce el backup y después
recibe del clúster los cambios más recientes. Define `seed_from_backup: false`
para iniciar el nodo vacío y enviarle un snapshot completo. `node_name` define el
nombre del nodo nuevo. El valor por defecto es el siguiente índice libre. El
nodo nuevo debe convertirse en votante y alojar las particiones esperadas.
También debe leer los mismos datos que los otros nodos.

```yml
nemesis:
  events:
    - { at: 20s,  fault: backup,   target: camus1, duration: 5s }
    - { at: 40s,  fault: kill,     target: camus3, heal: false }
    - { at: 100s, fault: add-node, target: camus1, duration: 5s }
```

Consulta [Backup y restauración](/docs/backup-and-restore).

### Cambios de esquema en línea {#online-schema-changes}

El fallo `sql` ejecuta una sentencia en un nodo durante el workload, como
`CREATE INDEX` o `ALTER TABLE ... ADD COLUMN`. La clave `sql` es la sentencia.
`sql_timeout_seconds` (1800 por defecto) limita una sentencia, y debe cubrir el
backfill de la tabla más grande. Programa kills alrededor de ella para provocar
la caída del nodo que aplica el cambio. Los errores reintentables se reintentan
hasta `sql_retries` veces (10 por defecto). `expect` define el resultado
exigido: `ok` (por defecto), `error` o `any`.

Después del workload, `schema_verify` comprueba el resultado del cambio.

- Todos los nodos reportan el mismo esquema, y el esquema es estable.
- Un índice contiene las mismas filas y valores que la tabla.
- Una columna nueva tiene su valor por defecto en cada fila.
- Ninguna clave foránea apunta a una fila padre que no existe.
- El workload no vio errores que no pudiera reintentar.
- Con `require_resume: true`, un nodo escribió en su log que reanudó el cambio
  interrumpido. Si falta esa línea del log, el kill no alcanzó el cambio, y la
  ejecución falla como VACUOUS.

Consulta `scenarios/schema-add-column-kill.yml` y `scenarios/schema-index-kill.yml`.

## Veredicto {#verdict}

Un escenario pasa cuando se cumplen las tres condiciones.

- El workload aceptó la ejecución, y sus verificaciones de corrección se
  cumplieron.
- La ejecución no tuvo errores internos. Esta condición se aplica a los
  escenarios que no tienen un bloque `nemesis`. En un escenario con un bloque
  `nemesis`, los errores internos se reportan en `errors.json`, y no hacen
  fallar la ejecución por sí solos.
- Todas las reglas de `checks` pasaron.

Para cada fallo, Caraxes mide tres valores: la tasa máxima de errores, si el
workload completó operaciones durante el fallo, y el tiempo desde que el fallo
se sana hasta que la tasa de errores baja a 1 por ciento o menos. Escribe los
resultados en `analysis.md` y `scenario.json`.

```text
# Fault analysis - bank-kill

- Baseline (clean seconds): error rate 0.00 %, write p99 1,382.0 ms
- In-fault: error rate 40.45 %, write p99 392.9 ms (0.3x baseline)
- Max recovery time: 5.5 s; all healed faults recovered: yes

| fault | healed | window (s) | peak error | failed | progressed | recovery (s) |
|---|---|---|---|---|---|---|
| kill/camus2 | yes | 20.3 | 100 % | 4,074 | yes | 5.5 |
```

| Clave de `checks` | Valor por defecto | Hace fallar la ejecución cuando |
|---|---|---|
| `max_recovery_seconds` | `45` | Un fallo sanado tardó más que esto en recuperarse. |
| `min_recovered_throughput_fraction` | `0.9` | El throughput no volvió a esta fracción de su nivel previo al fallo. `0` la desactiva. |
| `min_throughput_under_fault_fraction` | `0` | El throughput durante un fallo bajó de esta fracción. Úsala para operaciones que no son interrupciones del servicio, como los backups. |
| `require_recovery` | `true` | Un fallo sanado no se recuperó. |
| `require_progress_under_fault` | `true` | Ninguna operación se completó durante un fallo (una interrupción total). |
| `grade_recovery` | `true` | `false` muestra los resultados de recuperación y no hace fallar la ejecución. `--correctness-only` la define. |
| `require_node_health` | `true` | Un nodo dejó de responder a `/ping` fuera de una ventana de fallo. |
| `require_no_divergent_apply` | `true` | Los logs de los nodos muestran que dos nodos aplicaron valores diferentes en la misma revisión. Esto significa que se perdió una escritura confirmada al cliente. |
| `min_committed_txns` | `0` | Un historial de Elle tiene menos transacciones con commit confirmado que esto. |
| `require_split` | `false` | No ocurrió ninguna división de rango durante la ejecución. |
| `require_replica_move` | `false` | Ninguna réplica se movió durante la ejecución. |
| `require_client_headroom` | `false` | El generador de carga fue el cuello de botella. Úsala en una ejecución de capacidad. |
| `require_cluster_facts` | `false` | La ejecución no puede registrar qué build midió. Úsala en una ejecución de capacidad. |
| `require_quiet_host` | `false` | El host estaba ocupado antes de que empezara la ejecución. Úsala en una ejecución de capacidad. |
| `require_spread_leadership` | `false` | El liderazgo estaba en pocos nodos cuando empezó la ejecución medida. |

Las verificaciones de salud de los nodos y de aplicación divergente se aplican a
todos los escenarios, también a los que no inyectan fallos.

## Evidencia de capacidad {#capacity-evidence}

Un número de throughput por sí solo es fácil de malinterpretar. Caraxes registra
el contexto que lo explica.

| Archivo | Muestra |
|---|---|
| `cluster-facts.json` | El build y los ajustes de cada nodo, con la ubicación de sus datos. No compares resultados con huellas diferentes. |
| `node-metrics.csv`, `bottleneck-report.md` | El trabajo por nodo / el camino de commit / el crecimiento del trabajo pendiente. Muestran cuándo un solo líder hace todas las escrituras. |
| `client-resources.json` | CPU / memoria / trabajo pendiente del thread pool del generador de carga. Úsalo para comprobar que un resultado lento no se debe al cliente. |
| `host-io.csv` | El comportamiento del disco del host durante la ejecución. |
| `precondition.json` | Los datos de calentamiento que se escribieron para llevar el disco del host a su estado estable. |

Cada configuración de disco, como un disco RAM o un disco preacondicionado, es
una línea base diferente. No compares resultados entre configuraciones de disco.

Para definir una línea base, repite un escenario al menos tres veces y combina
los resultados.

```bash
for i in 1 2 3; do
  dotnet run --project Caraxes -- run --scenario scenarios/capacity-baseline.yml --tag r$i
done

CamusDB.Workload baseline --runs \
  runs/scenarios/capacity-baseline-r1/artifacts/run,\
  runs/scenarios/capacity-baseline-r2/artifacts/run,\
  runs/scenarios/capacity-baseline-r3/artifacts/run
```

`baseline` define una línea base cuando tiene al menos tres resultados
comparables y su coeficiente de variación es de 10 por ciento o menos. También
muestra la dispersión entre ellos, como contexto. `CamusDB.Workload compare`
devuelve un error para dos resultados de builds o de formas de workload
diferentes. Consulta [Utilidad de workload](/docs/workload-utility).

## Barridos de matriz {#matrix-sweeps}

Una matriz prueba cada combinación de ajustes y escribe un reporte.

```bash
dotnet run --project Caraxes -- matrix --matrix scenarios/matrix-resilience.yml
```

Un archivo de matriz tiene bloques base `cluster`, `workload` y `checks`, más
`axes`. También puede definir `elle`, `teardown` y `settle_seconds`. Cada celda
es un escenario separado con un clúster separado.

```yml
axes:
  locking: [optimistic, pessimistic]
  nemesis:
    - name: none
    - name: kill
      seed: 7
      events:
        - { at: 20s, fault: kill, target: random, duration: 20s }
```

Los ejes son `locking`, `isolation`, `txn_mode`, `nodes`, `sharding`,
`parallelism`, `workers` y `nemesis`.

`--list-cells` imprime los nombres de las celdas, y `--correctness-only`
funciona igual que en `run`. Con `--cell <name>`, cada trabajo de CI puede
probar una celda. El barrido escribe `matrix-report.md` y `matrix.json`, y
termina con un código distinto de cero si una celda falló.

## Prueba de balance de líderes {#leader-balance-test}

Esta prueba comprueba el balanceador de líderes en un clúster inactivo.

```bash
dotnet run --project Caraxes -- leader-balance --spec scenarios/leader-balance.yml
```

Mata el nodo que lidera más particiones, y después lo reinicia. La prueba
comprueba que el balanceador le devuelve el liderazgo. La prueba pasa cuando el
nodo recupera al menos la mitad de su parte justa y la distribución del
liderazgo es casi pareja. `leader-balance` acepta `--skip-build`.

## Comandos del clúster {#cluster-commands}

Estos comandos administran un clúster fuera de una ejecución de prueba.

```bash
dotnet run --project Caraxes -- up --spec scenarios/cluster-3.yml       # inicia y espera hasta que esté listo
dotnet run --project Caraxes -- status --spec scenarios/cluster-3.yml   # salud y ubicación
dotnet run --project Caraxes -- logs --spec scenarios/cluster-3.yml --node camus2
dotnet run --project Caraxes -- down --spec scenarios/cluster-3.yml     # elimina contenedores y volúmenes
```

`up` acepta `--skip-build` y `--ready-timeout <seconds>` (180 por defecto).
`down` acepta `--keep-volumes`. `logs` acepta `--tail <lines>` (200 por
defecto).

Los nodos se llaman de `camus1` a `camusN`. El nodo `i` publica REST en el
puerto del host `15095 + i - 1` y gRPC en `16095 + i - 1`. Así, un clúster de
Caraxes puede ejecutarse junto a un servidor local en los puertos 5095 y 5096.

## Especificación del clúster {#cluster-spec}

Solo `name` es obligatorio. Caraxes comprueba la especificación antes de iniciar
nada. Un archivo `--spec` inválido termina con el código `2`. Un bloque
`cluster` inválido en un archivo de escenario o de matriz termina con el código
`1`.

| Clave | Valor por defecto | Significado |
|---|---|---|
| `name` | (obligatoria) | Nombre en minúsculas `[a-z0-9-]` para los contenedores / los volúmenes / la etiqueta de la imagen. |
| `nodes` | `3` | Número de nodos. |
| `partitions` | `3` | Particiones iniciales. |
| `replication_factor` | `3` | [Réplicas](/docs/concepts#replica-and-replication-factor) por partición. `0` pone cada partición en todos los nodos. |
| `placement_rebalancer` | `true` | Repara y equilibra la ubicación de las réplicas. |
| `leader_balancer` | `true` | Reparte el liderazgo de las particiones entre los nodos. |
| `zones` | `[]` | Una etiqueta de zona de fallo por nodo. |
| `locking` | `optimistic` | Define `default_transaction_locking`. |
| `isolation` | `read_committed` | Define `default_isolation_level`. Esto reemplaza el valor por defecto del servidor, `serializable`. |
| `read_validation` | (valor por defecto del motor) | Define `default_read_validation`. |
| `key_range_sharding` | `false` | Define `key_range_sharding`. |
| `distributed_query_execution` | `false` | Define `distributed_query_execution`. Consulta [Consultas distribuidas](/docs/distributed-queries). |
| `max_query_parallelism` | `1` | Define `max_query_parallelism`. |
| `diagnostics` | `true` | Activa OpenTelemetry y `/metrics` en todos los nodos. |
| `tls` | `true` | TLS en el puerto gRPC de los clientes. El tráfico de Raft usa TLS en los dos casos. |
| `clock_skew` | `false` | Carga el shim de reloj que necesita el fallo `clock-skew`. |
| `backups` | `false` | Le da a cada nodo un directorio de backups. El fallo `backup` lo necesita, y también `add-node` con `seed_from_backup: true` (el valor por defecto). |
| `data_tmpfs_mb` | `0` | Pone `/data` en un disco RAM con tamaño limitado. `fill-disk` lo necesita. |
| `memory_limit_mb` | `0` | Límite de memoria del contenedor por nodo. |
| `gc_heap_hard_limit_mb` | `0` | Límite del heap de .NET. Con `memory_limit_mb` definido y esta clave en `0`, el heap recibe el 60 por ciento y el motor de almacenamiento recibe el resto. |
| `subnet` | `10.101.0` | Los tres primeros octetos de la red `/24` del clúster. |
| `first_ip` | `2` | El último octeto de la dirección del nodo 1. |
| `base_rest_port` | `15095` | Puerto REST del host para el nodo 1. |
| `base_grpc_port` | `16095` | Puerto gRPC del host para el nodo 1. |
| `base_raft_port` | `7070` | Puerto interno de [Raft](/docs/concepts#raft) del nodo 1. No se publica en el host. |
| `spare_certs` | `5` | Nombres de certificado adicionales. `add-node` los usa, y no necesita certificados nuevos. |
| `camusdb_repo` | `~/camusdb` | Ruta a la copia del código de CamusDB. |
| `image` | (derivado) | Etiqueta de la imagen. Vacío usa `caraxes/camusdb:{name}`. |
| `kahuna` | `{}` | Ajustes directos para la sección `kahuna:` generada de la configuración. |
| `camusdb` | `{}` | Ajustes directos para la configuración generada de CamusDB. `kahuna` y `data_dir` no se permiten aquí. |
| `log_levels` | `{}` | Nivel de log por categoría, para una ejecución de diagnóstico. |
| `env` | `{}` | Variables de entorno adicionales para todos los nodos. |

## Claves de workload {#workload-keys}

Las claves de `workload` corresponden a opciones de
[`CamusDB.Workload`](/docs/workload-utility). Una ejecución de caos prueba el
comportamiento bajo fallos. Sus valores por defecto ponen menos carga en el
clúster que los valores por defecto de la herramienta independiente.

| Clave | Valor por defecto | Significado |
|---|---|---|
| `kind` | `accounts` | El tipo de workload. Consulta [Workloads](#workloads). |
| `database` | `caraxes` | La base de datos de la carga inicial y del workload. |
| `seed` | `1847` | Semilla de los datos y del workload. |
| `rows` | `100000` | Filas de la carga inicial. |
| `tables` | `1` | Tablas entre las que se reparten las filas. `fanout` necesita 2 o más. |
| `payload_bytes` | `256` | Tamaño del payload por fila. |
| `batch` | `500` | Filas por transacción de la carga inicial. |
| `mode` | `open` | `open` para una tasa fija, `closed` para saturación. |
| `target_ops` | `500` | Operaciones por segundo en el modo `open`. |
| `workers` | `32` | Workers concurrentes. |
| `connections` | `8` | Conexiones de cliente. |
| `max_in_flight` | `4096` | Límite de concurrencia. |
| `read_percent` / `write_percent` | `60` / `40` | Mezcla de operaciones. Deben sumar 100. |
| `writes_per_transaction` | `1` | Escrituras por transacción de escritura. |
| `duration` | `60s` | Ventana medida. |
| `warmup` | `15s` | Calentamiento que no se mide. |
| `drain` | `10s` | Tiempo de drenaje después de la ventana medida. |
| `stop_after_completed` | `0` | Termina la ejecución después de esta cantidad de operaciones. `0` usa la duración completa. |
| `locking` / `isolation` | (clúster) | Vacío usa el valor del clúster. |
| `routing_mode` | (valor por defecto del driver) | `off`, `learned` o `auto`. |
| `connection_options` | (vacío) | Ajustes adicionales de la cadena de conexión. |
| `gateway` | (todos los nodos) | Envía todas las solicitudes a través de un nodo. |
| `no_auto_prepare` | `false` | Desactiva las sentencias preparadas automáticas. |
| `request_timeout` | `0` | Timeout de las solicitudes en segundos. `0` usa el valor por defecto del cliente. |
| `expect_faults` | `true` | Trata los conflictos y las operaciones que no cumplen el ritmo como normales bajo fallos. |
| `reconcile_timeout` | `0` | Tiempo adicional para la verificación después de la ejecución. |
| `scan_probe_interval` | (desactivado) | Envía probes de `COUNT(*)` en vivo con este intervalo. |
| `scan_probe_timeout` | `0` | Timeout del probe en segundos. |
| `node_metrics` | `true` | Recoge métricas por nodo. Necesita `diagnostics`. |
| `metrics_interval` | `5s` | Intervalo de recolección de las métricas. |
| `cluster_facts` | `true` | Escribe `cluster-facts.json`. |
| `tokens` | `2000` | Solo `tokens`: filas de la tabla de tokens. |
| `pipeline` | `false` | Envía las escrituras en frames de pipeline durante la ejecución medida. |
| `txn_mode` | `explicit` | Solo tipos de Elle: `explicit` / `autocommit` / `pipeline`. |
| `elle_key_distribution` | (según el tipo) | Solo tipos de Elle: `uniform` o `exponential`. `rw` y `predicate` usan `exponential` por defecto. |
| `append_keys`, `append_max_writes_per_key`, `append_max_txn_length` | `10`, `64`, `4` | Solo `append`: listas activas, appends por lista, pasos por transacción. |
| `rw_keys`, `rw_max_writes_per_key`, `rw_max_txn_length` | `10`, `32`, `4` | Solo `rw`: registros activos, escrituras por registro, pasos por transacción. |
| `rw_key_type` | `int64` | Solo `rw`: `int64` / `string` / `numeric`. |
| `rw_access` | `pk` | Solo `rw`: `pk` / `secondary` (scan) / `index` / `join`. |
| `predicate_groups`, `predicate_group_size` | `8`, `8` | Solo `predicate`: grupos activos y claves por grupo. |
| `predicate_max_writes_per_group`, `predicate_max_txn_length` | `12`, `3` | Solo `predicate`: escrituras por grupo, pasos por transacción. |
| `predicate_read` | `index` | Solo `predicate`: `index` / `scan` / `range`. |

## Artefactos {#artifacts}

Cada ejecución escribe en `runs/`, o en el directorio que define `--run-root`.
Puedes eliminar los archivos, pero son la evidencia del veredicto.
`scenario.json` registra el commit de CamusDB que Caraxes compiló. Úsalo para
rastrear un veredicto hasta su código.

| Ruta | Contiene |
|---|---|
| `runs/scenarios/<name>/scenario.json` | Ajustes / commit de CamusDB / veredicto / notas / análisis de fallos. |
| `runs/scenarios/<name>/analysis.md` | El análisis de fallos en forma legible. |
| `runs/scenarios/<name>/timeline.jsonl` | Una línea por fallo / sanación / error / nota. |
| `runs/scenarios/<name>/node-health.csv` | Muestras de `/ping` por nodo. |
| `runs/scenarios/<name>/artifacts/run/` | Resultados del workload: `summary.md` / `intervals.csv` / `errors.json` / `reconciliation.json` / métricas / logs de los nodos. |
| `runs/scenarios/<name>/artifacts/run/history.edn` | Historial de Elle para los tipos de Elle. |
| `runs/scenarios/<name>/artifacts/run/elle-result.json` | Veredicto de Elle. Las explicaciones están en `elle/`. |
| `runs/scenarios/<name>/artifacts/run/divergent-applies.txt` | Líneas de log de aplicaciones divergentes, cuando se encuentran. |
| `runs/scenarios/<name>/backup-verify.json` | Resultados de la verificación de backups. |
| `runs/scenarios/<name>/artifacts/run/schema-verify.json` | Resultados de la verificación del esquema. |
| `runs/clusters/<cluster>/dumps/camusN/` | Crash dumps. Se guardan fuera de `/data`, y eliminar el clúster no los borra. Un clúster iniciado con `up` usa `runs/<cluster>/dumps/camusN/`. |
| `runs/matrix/<name>/` | `matrix-report.md` y `matrix.json`. Las celdas están en `cells/scenarios/<cell>/`, y sus clústeres, en `cells/clusters/`. |
| `runs/leader-balance/<cluster>/` | `leader-balance.md` y `leaders.jsonl`. |

## Códigos de salida {#exit-codes}

| Código | Significado |
|---|---|
| `0` | PASS. |
| `1` | FAIL, o el arnés falló. Esto incluye un valor incorrecto en el bloque `cluster` o `nemesis` de un escenario, como un nombre de fallo desconocido. |
| `2` | La línea de comandos o un archivo `--spec` no es válido, o un archivo de escenario o de matriz tiene un error de YAML o una clave desconocida. |
| `130` | Se detuvo con Ctrl-C. |

## Escenarios incluidos y CI {#bundled-scenarios-and-ci}

| Archivo o familia | Prueba |
|---|---|
| `cluster-3.yml`, `cluster-5.yml`, `cluster-zones.yml` | Especificaciones de clúster para reutilizar. |
| `smoke-optimistic.yml`, `smoke-pessimistic.yml` | Líneas base que no inyectan fallos. |
| `kill-follower.yml`, `partition-and-slow.yml`, `zone-failure.yml`, `soak-random.yml` | Recuperación de fallos de proceso / de red / de zona. |
| `disk-full.yml`, `bank-slow-disk-pause-nvme.yml` | Discos llenos y atascados. |
| `corrupt-store-*.yml` | Corrupción del almacenamiento con factor de replicación 1 y 3. |
| `append-clock-*.yml` | Saltos de reloj de diferentes tamaños. |
| `bank-backup-*` | Restauración de backups y reemplazo de nodos. |
| `schema-*.yml` | Cambios de esquema en línea con kills. |
| `tokens-*.yml` | Corrección de los borrados bajo fallos / divisiones / cambios de líder. |
| `bank-*.yml`, `fanout-*.yml`, `split-*.yml` | El invariante bancario bajo fallos / modos de locking / divisiones / soak tests largos. |
| `append-*.yml`, `rw-*.yml`, `predicate-*.yml` | Historiales de Elle, también bajo fallos. |
| `matrix-elle-*.yml` | Barridos de Elle de locking / aislamiento / `txn_mode` en 1 y 3 nodos. |
| `capacity-baseline.yml`, `bank-cap-*`, `tables-scale-*` | Límites de capacidad y escalado. |
| `leader-*.yml`, `leaders-*.yml` | Balance y transferencia de líderes. |

El directorio `scenarios/` tiene más archivos para investigaciones específicas.

GitHub Actions inicia estos workflows de forma programada.

- [Append nocturno](https://github.com/camusdb/camusdb-caraxes/actions/workflows/nightly-append.yml):
  los escenarios list-append de Elle excepto `append-autocommit.yml` y
  `append-pipeline.yml`, más los escenarios bank de división y de ubicación y
  `bank-split-kill-window.yml`.
- [Elle nocturno](https://github.com/camusdb/camusdb-caraxes/actions/workflows/nightly-elle.yml):
  las matrices de los tres tipos de Elle, que no inyectan fallos, y pruebas de
  kill en un clúster de un nodo.
- [Volumen semanal de Elle](https://github.com/camusdb/camusdb-caraxes/actions/workflows/weekly-elle-volume.yml):
  cada domingo, uno de seis archivos `matrix-elle-volume-*`, elegido según la
  semana ISO. Cada archivo tiene 12 celdas. Una celda se detiene en un millón de
  transacciones con commit confirmado, y falla si no llega a un millón en 4
  horas.

Todavía no se cubren los fallos de dispositivo de bloques mediante
device-mapper. Necesitan acceso de root en el host.

## Páginas relacionadas {#related-pages}

- [Utilidad de workload](/docs/workload-utility): el generador de carga que usa
  Caraxes.
- [Modo clúster](/docs/cluster): cómo se ubican las particiones y las réplicas.
- [Transacciones distribuidas y HLC](/docs/distributed-transactions): el camino de
  commit que prueba un kill bajo carga.
- [Un dragón para atacar nuestra propia base de datos](/blog/a-dragon-to-attack-our-own-database/):
  la historia detrás de Caraxes.
- [Kahuna Jepsen](https://github.com/kahunakv/kahuna-jepsen): pruebas de Jepsen
  para la capa de key/value y de locking que está debajo de CamusDB.
- [Kommander Jepsen](https://github.com/kahunakv/kommander-jepsen): pruebas de
  Jepsen para la biblioteca de Raft que está debajo de Kahuna.
