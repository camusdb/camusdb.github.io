---
sidebar_position: 3.3
description: "CamusDB.Workload genera un workload repetible de lecturas y escrituras, comprueba los datos después de la ejecución y escribe resultados que puedes comparar entre builds o configuraciones."
translation_source: 3fe4ca4f8d22d6308dc8f8c804273c50dc556d47
---

# Utilidad de workload

`CamusDB.Workload` mide y comprueba un servidor de CamusDB bajo carga. Crea un
conjunto de datos repetible, y envía lecturas y escrituras a través del cliente
de CamusDB. Después de la ejecución, verifica los datos. Los resultados se
escriben como archivos que puedes comparar entre dos builds del servidor o entre
dos configuraciones.

Puedes usarla para las siguientes tareas:

- Comprobar que un despliegue maneja correctamente las lecturas y las escrituras
  concurrentes.
- Medir el efecto de un cambio de configuración, como un ajuste del
  [write-ahead log (WAL)](/docs/concepts#wal).
- Comparar el cliente gRPC con el cliente REST.
- Registrar una línea base a partir de mediciones repetidas, y probar un build
  posterior contra ella.

La utilidad está en el repositorio del código fuente de CamusDB. Iníciala con
`dotnet run` desde una copia del código. Para enviar el mismo workload a un
clúster de Docker mientras se inyectan fallos, consulta
[Caraxes](/docs/caraxes).

## Conjunto de datos {#data-set}

El workload por defecto usa esta tabla:

```camussql
CREATE TABLE workload_accounts (
  id OID PRIMARY KEY,
  owner INT64 NOT NULL,
  balance INT64 NOT NULL,
  version INT64 NOT NULL,
  payload STRING NOT NULL
);

CREATE INDEX workload_accounts_owner ON workload_accounts (owner);
```

Las filas se generan a partir de la semilla, el número de filas y el tamaño del
payload. Los mismos valores dan la misma huella del conjunto de datos. El
comando `run` usa la huella para comprobar que los datos son los que espera.

Con `--tables` mayor que `1`, las filas se reparten entre
`workload_accounts_00`, `workload_accounts_01`, etc. Esto pone datos en cada
[partición](/docs/concepts#partition), para un workload que toca varios
[rangos](/docs/concepts#ranges-and-spans) de claves. Usa el mismo valor de
`--tables` para `init` y `run`.

La preparación y las comprobaciones después de la ejecución no forman parte del
intervalo medido.

## Inicializa los datos {#initialize}

Ejecuta `init` una vez para crear el esquema y las filas:

```bash
dotnet run -c Release --project CamusDB.Workload -- init \
  --endpoint http://127.0.0.1:5096 \
  --database workload \
  --protocol grpc \
  --rows 100000 \
  --payload-bytes 256 \
  --batch 500
```

Puedes volver a ejecutar `init` sin riesgo. Si el esquema y las filas existen,
los datos no cambian.

Las siguientes opciones se aplican a `init` y a los otros comandos que se
conectan a un servidor:

| Opción | Valor por defecto | Significado |
| --- | --- | --- |
| `--endpoint` | Obligatoria | El endpoint del servidor. Con `--protocol grpc`, usa el puerto gRPC, como `http://127.0.0.1:5096`. Se permite un pool de endpoints separados por comas. |
| `--database` | Obligatoria | La base de datos del workload. |
| `--protocol` | `grpc` | El protocolo del cliente: `grpc` o `rest`. |
| `--seed` | `1847` | La semilla de los datos generados y de la elección de las operaciones. |
| `--rows` | `100000` | El número de filas, entre todas las tablas del workload. |
| `--tables` | `1` | El número de tablas del workload. No puede ser mayor que `--rows`. |
| `--payload-bytes` | `256` | El tamaño de la cadena de payload de cada fila. |
| `--no-auto-prepare` | `false` | Agrega `MaxAutoPrepare=0` a cada cadena de conexión. |
| `--connection-options` | Ninguno | Pares adicionales de la cadena de conexión para cada conexión, como `CoalescingDelay=0;ChannelPoolSize=4`. Se registran en `manifest.json`. |
| `--routing-mode` | El del driver | El enrutamiento aprendido de sentencias: `Off`, `Learned` o `Auto`. El valor por defecto del driver es `Auto`, que tiene efecto cuando `--routing-nodes` asigna dos o más endpoints diferentes. |
| `--routing-nodes` | Ninguno | Un mapa de las identidades de nodo del servidor a los miembros del pool de endpoints, como `node-a:7070=http://a:5095,node-b:7070=http://b:5095`. |
| `--request-timeout` | El del cliente | El timeout en segundos de cada solicitud. Para `run` con `--workload tpch`, el valor por defecto es `600`. |

`init` también acepta `--batch`, las filas de cada transacción de la carga
inicial (`500` por defecto). Con `--workload tpch` o `--workload tpcc`, también
carga las tablas de ese workload. Consulta
[Workload analítico](#analytical-workload-tpch) y
[Workload transaccional](#transactional-workload-tpcc).

## Ejecuta el workload {#run}

`run` hace los siguientes pasos en orden. Escribe los resultados medidos antes
de que empiecen las comprobaciones. Esto significa que una comprobación que no
puede terminar no descarta los resultados.

```mermaid
flowchart TD
    V{"¿Carga inicial hecha?"} -->|no| X["Se detiene: usa init primero,<br/>o pasa --init-if-missing"]
    V -->|sí| W[Calentamiento]
    W --> M[Medición]
    M --> D[Drenaje del trabajo en curso]
    D --> R["Escribe los resultados medidos<br/>resumen, intervalos, errores"]
    R --> C[Comprueba los datos]
    C --> J["Escribe reconciliation.json<br/>y define el código de salida"]
```

El modo open loop envía un número objetivo de operaciones por segundo:

```bash
dotnet run -c Release --project CamusDB.Workload -- run \
  --endpoint http://127.0.0.1:5096 \
  --database workload \
  --protocol grpc \
  --output /tmp/camus-workload-run \
  --mode open \
  --target-ops 800 \
  --workers 64 \
  --connections 8 \
  --duration 5m \
  --warmup 30s \
  --drain 10s
```

El modo closed loop le da a cada worker una operación a la vez. Úsalo para
encontrar el punto de saturación:

```bash
dotnet run -c Release --project CamusDB.Workload -- run \
  --endpoint http://127.0.0.1:5096 \
  --database workload \
  --protocol grpc \
  --output /tmp/camus-workload-closed \
  --mode closed \
  --workers 64 \
  --connections 8 \
  --duration 5m \
  --warmup 30s
```

Las siguientes opciones se aplican a `run`:

| Opción | Valor por defecto | Significado |
| --- | --- | --- |
| `--output` | Obligatoria | El directorio de salida. No debe existir. |
| `--mode` | `open` | `open` para una tasa objetivo, `closed` para saturar los workers. |
| `--target-ops` | `800` | Open loop: las operaciones por segundo que se envían. |
| `--workers` | `64` | El número de workers concurrentes. |
| `--concurrency-sweep` | Ninguno | Closed loop: una lista de números de workers separados por comas, como `1,8,16,32,64,128`. |
| `--read-percent` | `60` | El porcentaje de operaciones que son lecturas puntuales de solo lectura. |
| `--write-percent` | `40` | El porcentaje de transacciones de escritura. Los dos porcentajes deben sumar `100`. |
| `--writes-per-transaction` | `1` | Las actualizaciones de filas de cada transacción de escritura. |
| `--duration` | `5m` | El intervalo medido. |
| `--warmup` | `30s` | El periodo de calentamiento antes de la medición. |
| `--drain` | `10s` | Open loop: la espera del trabajo en curso después de la medición. |
| `--stop-after-completed` | `0` | Termina el intervalo medido después de este número de operaciones exitosas, o al llegar a `--duration`. `0` usa la duración completa. Las tasas se calculan sobre el tiempo medido. |
| `--connections` | `8` | El número de conexiones de lectura. Se abre el mismo número de conexiones de escritura. |
| `--max-in-flight` | `4096` | Open loop: el máximo de operaciones pendientes y en curso. Por encima de él, la utilidad cuenta una operación programada que se descartó (*schedule drop*). |
| `--init-if-missing` | `false` | Crea el conjunto de datos y hace su carga inicial si no existe. La preparación no se mide. |
| `--locking` | `optimistic` | El locking de las transacciones de escritura: `optimistic` o `pessimistic`. |
| `--isolation` | `read_committed` | El aislamiento de las transacciones de escritura: `read_committed` o `serializable`. La utilidad lo define en cada transacción de escritura. Esto significa que su valor por defecto reemplaza el valor por defecto del servidor, `serializable`. |
| `--workload` | `accounts` | La forma del workload. Consulta [Workloads](#workloads). |
| `--expect-faults` | `false` | Para pruebas de caos. Los conflictos y los incumplimientos del ritmo en open loop se convierten en advertencias, y no hacen inválida la ejecución. |
| `--reconcile-timeout` | `600` | Los segundos durante los que las comprobaciones después de la ejecución reintentan mientras un clúster se estabiliza. |
| `--reconcile-request-timeout` | `120` | El timeout en segundos de cada solicitud de preparación y de comprobación. Reserva `--request-timeout` para las operaciones medidas. |
| `--scan-probe-interval` | `off` | Cuenta las filas con `SELECT COUNT(*)` en cada gateway con este intervalo, como `5s`. Un conteo menor que el número de filas hace fallar la ejecución. Un probe fallido también la hace fallar, salvo que `--expect-faults` esté definida. |
| `--scan-probe-timeout` | `60` | El timeout en segundos de cada probe de scan. |
| `--no-row-attribution` | `false` | Workloads de transferencias: comprueba solo el saldo total. Consulta [Workloads](#workloads). |
| `--metrics-endpoint` | Ninguno | Los endpoints de Prometheus de los nodos, como `name=url`. Repite la opción, o separa los valores con comas. |
| `--metrics-interval` | `5s` | El intervalo de recolección para `--metrics-endpoint`. |
| `--node-endpoint` | Ninguno | La base de la API HTTP de cada nodo, como `name=url`. La ejecución escribe `cluster-facts.json` con la versión, la salud y la ubicación de cada nodo. |
| `--pipeline` | `false` | gRPC: envía cada transacción de escritura como frames en pipeline. Consulta [Escrituras en pipeline](#pipelined-writes). |

`--metrics-endpoint` y `--node-endpoint` son más útiles en un clúster. La
primera registra cómo se movieron entre los nodos el trabajo y el trabajo
pendiente. La segunda registra la configuración que midió la ejecución, como el
build y la ubicación. `compare` la usa para rechazar dos resultados que se
parecen pero que no son el mismo experimento.

## Workloads {#workloads}

| Workload | Qué prueba | Comprobación después de la ejecución |
| --- | --- | --- |
| `accounts` | Actualizaciones de lectura, modificación y escritura. Cada worker actualiza un conjunto separado de filas. | El número de filas y las versiones de las filas. Un conflicto hace inválida la ejecución. |
| `bank` | Transferencias entre filas con contención. | `SUM(balance)` no cambia. |
| `fanout` | Transferencias cuyas dos partes están en tablas diferentes. Necesita `--tables` de `2` o más. | `SUM(balance)` no cambia. |
| `tokens` | Cada escritura elimina una fila de token e inserta la siguiente, en una transacción. | Cada uno de los slots de `--tokens` (`2000` por defecto) tiene exactamente una fila. |
| `append` | Transacciones list-append para [Elle](#elle-histories). | Un historial para el verificador `list-append` de Elle. |
| `rw` | Escrituras ciegas y lecturas puntuales de registros de un solo valor. | Un historial para el verificador `rw-register` de Elle. |
| `predicate` | Lecturas de grupos con un predicado, contra inserciones y actualizaciones. | Un historial para el verificador `rw-register` de Elle. |
| `tpch` | 22 consultas analíticas. | Cada respuesta coincide con una respuesta de referencia. |
| `tpcc` | Los cinco tipos de transacción de TPC-C. | Las condiciones de consistencia de TPC-C. |

En el workload `accounts`, dos workers no escriben la misma fila. Un conflicto
es evidencia en contra de la ejecución, y la utilidad no lo reintenta. Ten en
cuenta que, en un nodo con un perfil de memoria pequeño, como
`--memory-profile dev`, pueden ocurrir algunos conflictos `CADB0504` cuando se
desalojan filas de la caché. La ejecución se marca entonces como inválida. Usa
el perfil de memoria por defecto para las mediciones.

Los workloads de transferencias (`bank` y `fanout`) también comprueban el saldo
y la versión de cada fila. Escriben `transfer-ledger.csv`, y las comprobaciones
de las filas pueden escribir detalles de las infracciones que muestran qué filas
y qué intentos rompieron el invariante. `--no-row-attribution` comprueba solo el
total. Cuesta menos, pero puede pasar por alto dos escrituras filtradas
opuestas que se cancelan entre sí. Úsala si el scan completo de las filas tarda
demasiado.

### Escrituras en pipeline {#pipelined-writes}

Con `--pipeline`, los workloads `accounts`, `bank` y `fanout` envían cada
transacción de escritura por gRPC como frames de batch. El cliente usa el
contrato `txn_start_ref` y `COMMIT_IF_OK` del servidor cuando el servidor
anuncia que lo admite. En el workload `bank`, los seis intercambios (`START`,
dos lecturas, dos actualizaciones, `COMMIT`) pasan a ser dos.

Si el servidor o el protocolo no puede usar el pipeline, el cliente envía un
intercambio para cada paso. El campo `exchangesPerWriteTxn` de `summary.json`
muestra lo que logró la ejecución. Un resultado con `--pipeline` y un resultado
sin esa opción miden un comportamiento diferente del cliente.

### Historiales de Elle {#elle-histories}

[Elle](https://github.com/jepsen-io/elle) es el verificador de aislamiento de
transacciones del proyecto Jepsen. Una suma conservada puede mostrar que no se
creó ni se perdió dinero. Sin embargo, no puede mostrar ciclos de dependencias,
como las actualizaciones perdidas o el write skew. Un historial de Elle sí
puede.

Los workloads `append`, `rw` y `predicate` registran un historial en
`history.edn` y `elle.json`. La utilidad no comprueba el historial. Ejecuta el
verificador de Elle por separado.

- `append` usa una tabla `elle_append` separada. Una transacción lee una lista o
  le agrega un valor único.
- `rw` escribe y lee registros de un solo valor.
- `predicate` lee grupos con un predicado. Una lectura de grupo registra cada
  clave que puede coincidir con el predicado, incluidas las claves que no
  existen. Esto le permite al verificador encontrar filas que aparecen.

Por ejemplo, cambia el endpoint y las opciones del conjunto de datos del comando
`run` de arriba:

```bash
dotnet run -c Release --project CamusDB.Workload -- run \
  --endpoint http://localhost:5096 --protocol grpc --database workload \
  --workload rw --rw-access join --isolation serializable --duration 60s \
  --mode closed --workers 8 --output runs/rw-join
```

| Opción | Valor por defecto | Significado |
| --- | --- | --- |
| `--txn-mode` | `explicit` | `explicit` usa `BEGIN` y `COMMIT`. `autocommit` hace de cada sentencia una transacción. `pipeline` envía las sentencias como frames, con `BEGIN` en el primer frame y el commit en el último. |
| `--elle-key-distribution` | `uniform` para `append`, `exponential` para los otros | `uniform` elige cada clave activa con la misma probabilidad. `exponential` pone cerca de la mitad de los pasos en la primera clave, un cuarto en la siguiente, etc. |
| `--rw-keys`, `--rw-max-writes-per-key`, `--rw-max-txn-length` | `10`, `32`, `4` | Los registros activos, las escrituras antes de que se reemplace una clave y el máximo de pasos de una transacción. |
| `--rw-key-type` | `int64` | También `string` o `numeric`. |
| `--rw-access` | `pk` | `pk`, `secondary` (una copia de la clave sin índice), `index` o `join`. El modo `pipeline` admite `pk` y `join`. |
| `--predicate-groups`, `--predicate-group-size` | `8`, `8` | Los grupos activos, y las claves posibles de cada grupo. |
| `--predicate-max-writes-per-group`, `--predicate-max-txn-length` | `12`, `3` | Las escrituras antes de que se reemplace un grupo, y el máximo de pasos de una transacción. |
| `--predicate-read` | `index` | `index` lee por una columna de grupo indexada, `scan` por una sin índice y `range` por límites de la clave primaria. |
| `--append-keys` | `10` | Las listas activas. Menos claves dan más contención. |
| `--append-max-writes-per-key` | `64` | Los appends antes de que se reemplace una lista. Esto limita la longitud de cada lista para el verificador. |
| `--append-max-txn-length` | `4` | El máximo de pasos de lectura o de append de una transacción. |

En el modo `autocommit`, cada transacción tiene un paso. Esto significa que no
puede probar invariantes entre sentencias. `--txn-mode` es independiente de
`--pipeline`. Compara resultados que usan el mismo modo.

Después del drenaje, estos workloads también leen el estado final y lo comparan
con el log de intentos de escritura. El resultado está en
`reconciliation.json`. Se comprueba si existen los siguientes problemas:

- Una escritura confirmada al cliente que se perdió.
- Una escritura que devolvió un error pero que se hizo visible.
- Un valor duplicado o desconocido.
- Una respuesta diferente a través de un camino de acceso diferente.

Una escritura con un resultado desconocido puede tener cualquiera de los dos
resultados. Un conteo con predicado se compara con las filas solo si las dos
lecturas usaron el mismo snapshot de transacción. Dos sentencias separadas en
modo Read Committed o autocommit pueden ver un cambio concurrente.

### Workload analítico: tpch {#analytical-workload-tpch}

`--workload tpch` prueba consultas analíticas, como joins y agrupaciones, con
las 22 consultas de TPC-H sobre ocho tablas generadas. La preparación registra
una respuesta de referencia para cada consulta antes de la medición. Cada
ejecución de la consulta se comprueba contra ella. Los datos cargados también se
comprueban contra los números de filas y los datos conocidos del generador, por
ejemplo para Q1 y Q6.

```bash
dotnet run -c Release --project CamusDB.Workload -- init \
  --endpoint http://127.0.0.1:5096 --database analytics \
  --workload tpch --tpch-scale 0.01 --rows 1000

dotnet run -c Release --project CamusDB.Workload -- run \
  --endpoint http://127.0.0.1:5096 --database analytics \
  --workload tpch --tpch-scale 0.01 --rows 1000 \
  --mode closed --read-percent 100 --write-percent 0 --workers 4 \
  --duration 5m --output /tmp/camus-tpch
```

La escala es `0.01` por defecto, unas 86,000 filas. Con `1`, son unos 8.66
millones de filas. Las tablas se agregan junto al conjunto de datos base de
cuentas. `--tpch-load-connections` define la concurrencia de la carga (`8` por
defecto). `init` y `run` deben usar la misma escala y la misma semilla.

Este workload necesita `--mode closed` y `--read-percent 100`. Por defecto, se
usan las 22 consultas. `--tpch-queries 1,3,6` o `--tpch-queries 1-6,14`
selecciona algunas de ellas. Cada consulta seleccionada debe completar una
ejecución verificada en el intervalo medido.

Los resultados están en `tpch.json`, con la latencia y la verificación de cada
consulta. Las respuestas de referencia están en `tpch-reference.json`, y las
diferencias están en `tpch-mismatches.jsonl`. Ten en cuenta que estos números no
son puntuaciones de TPC-H. Las puntuaciones publicadas usan reglas diferentes.

### Workload transaccional: tpcc {#transactional-workload-tpcc}

`--workload tpcc` prueba transacciones de entrada de pedidos. Usa la mezcla
estándar de los cinco tipos de transacción de TPC-C:

| Transacción | Parte |
| --- | --- |
| New-Order | 45% |
| Payment | 43% |
| Order-Status | 4% |
| Delivery | 4% |
| Stock-Level | 4% |

```bash
dotnet run -c Release --project CamusDB.Workload -- init \
  --endpoint http://127.0.0.1:5096 --database orders_bench \
  --workload tpcc --tpcc-warehouses 1 --tpcc-scale 0.01 --rows 1000

dotnet run -c Release --project CamusDB.Workload -- run \
  --endpoint http://127.0.0.1:5096 --database orders_bench \
  --workload tpcc --tpcc-warehouses 1 --tpcc-scale 0.01 --rows 1000 \
  --mode closed --read-percent 0 --write-percent 100 --workers 4 \
  --duration 5m --output /tmp/camus-tpcc
```

Este workload necesita `--write-percent 100`. Ese valor selecciona la mezcla
completa, incluidas sus transacciones de solo lectura. Las transacciones de
escritura usan `--isolation` y `--locking`, y un conflicto se reintenta en una
transacción nueva. Los tipos de solo lectura usan snapshots Serializable.
Delivery usa una transacción para cada distrito.

`--tpcc-warehouses` es `1` por defecto. Un almacén con `--tpcc-scale 1` son unas
500,000 filas. Los workers se asignan a los almacenes según el índice del
worker, módulo el número de almacenes. Deberías usar al menos tantos workers
como almacenes. `--tpcc-scale` es `1` por defecto, y puede ir de `0.01` a `1`.
Reduce los tamaños de los datos para pruebas más pequeñas, y es independiente
del número de almacenes. `init` y `run` deben usar el mismo número de almacenes,
la misma escala y la misma semilla. `--tpcc-load-connections` es `8` por
defecto.

Las condiciones de consistencia se comprueban antes y después de la ejecución, y
cada transacción registra las anomalías que encuentra. La ejecución falla en los
siguientes casos:

- Se encontró una anomalía.
- Una comprobación final falló.
- Un tipo de transacción no tuvo ningún commit medido.

`tpcc.json` tiene la latencia y el throughput de cada tipo, y los resultados de
consistencia. `tpcc-anomalies.jsonl` lista las anomalías. El workload no tiene
tiempo de tecleo (*keying time*) ni tiempo para pensar (*think time*). Esto
significa que su tasa de New-Order no se puede comparar con un tpmC publicado.

## Archivos de salida {#output-files}

Una ejecución escribe los archivos de esta tabla, también cuando falla una
comprobación. Escribe `reconciliation.json` después de las comprobaciones, y los
demás archivos antes de ellas.

| Archivo | Contenido |
| --- | --- |
| `manifest.json` | Los ajustes de la ejecución, como la versión de la herramienta, el endpoint, el workload y la huella del conjunto de datos. |
| `summary.json` | El throughput, la latencia, los errores, `exchangesPerWriteTxn` y la validez, para scripts. |
| `summary.md` | Un resumen para leer. |
| `intervals.csv` | Muestras de cada segundo: las operaciones ofrecidas, iniciadas, completadas, fallidas y en curso, y la latencia. |
| `errors.json` | Los conteos de errores por código, con mensajes de ejemplo. |
| `reconciliation.json` | Las comprobaciones de las escrituras con commit confirmado y de las versiones finales de las filas. |
| `run-meta.json` | La hora de inicio del intervalo medido, y las duraciones del calentamiento, la medición y el drenaje. |
| `client-resources.json` | El uso de CPU y de memoria del generador de carga, para mostrar un cuello de botella en el cliente. |

Algunas opciones y algunos workloads agregan archivos:

| Archivo | Se escribe cuando |
| --- | --- |
| `scan-probe.csv` | `--scan-probe-interval` está definida. |
| `history.edn`, `elle.json` | El workload es `append`, `rw` o `predicate`. |
| `transfer-ledger.csv` | El workload es `bank` o `fanout`. |
| `token-ledger.csv` | El workload es `tokens`. |
| `tpch.json`, `tpch-reference.json`, `tpch-mismatches.jsonl` | El workload es `tpch`. |
| `tpcc.json`, `tpcc-anomalies.jsonl` | El workload es `tpcc`. |
| `node-metrics.csv`, `node-metrics-meta.json`, `bottleneck-report.md` | `--metrics-endpoint` está definida. |
| `cluster-facts.json` | `--node-endpoint` está definida. |

En `errors.json`, la sección `classes` agrupa los mensajes que se diferencian
solo en detalles como los IDs o los conteos. Esto separa los fallos diferentes
que tienen el mismo código de error de CamusDB.

El proceso termina con un código mayor que cero cuando la ejecución es inválida
o una comprobación falla. Con `--concurrency-sweep`, cada número de workers es
una ejecución completa en `<output>/workers-N`. El nivel superior tiene
`sweep.csv` y `sweep.md` con un resumen de todos los puntos.

## Reporte de cuellos de botella {#bottleneck-report}

El reporte compara el throughput y la latencia del cliente con las métricas del
servidor. Con las métricas y los datos de cada nodo, también puede mostrar cómo
se reparten las solicitudes y los [líderes](/docs/concepts#leader) entre los
nodos, y dónde el almacenamiento o el WAL limita el throughput. Úsalo para
encontrar la etapa que necesita atención antes de afinar algo.

El servidor sirve métricas de Prometheus cuando `diagnostics.prometheus_enabled`
es `true`. Para más información, consulta
[Diagnóstico de rendimiento](/docs/performance-diagnostics). Una ejecución con
`--metrics-endpoint` construye `bottleneck-report.md`. El comando `report` lo
construye después, a partir de un archivo recolectado de `/metrics` o de
`node-metrics.csv`:

```bash
dotnet run -c Release --project CamusDB.Workload -- report \
  --output /tmp/camus-workload-run \
  --metrics /tmp/server-metrics.txt

dotnet run -c Release --project CamusDB.Workload -- report \
  --output /tmp/camus-workload-run \
  --node-metrics /tmp/camus-workload-run/node-metrics.csv
```

El reporte se escribe en el directorio de la ejecución.

## Comparación y línea base {#compare-and-baseline}

`compare` compara dos directorios de ejecución. Si un campo que define el
experimento es diferente, como el aislamiento o el build, el par no se puede
comparar. Para probar el efecto de un campo, permite esa diferencia con
`--allow`:

```bash
dotnet run -c Release --project CamusDB.Workload -- compare \
  --baseline /tmp/camus-workload-base \
  --candidate /tmp/camus-workload-candidate \
  --allow isolation \
  --require-ratio 1.10 \
  --p99-budget-ms 250 \
  --output /tmp/camus-workload-comparison
```

Las diferencias en campos como `workers` y `connections` se muestran, pero no
impiden comparar el par. `--require-ratio`, `--require-ops` y `--p99-budget-ms`
convierten la comparación en un criterio de aprobación. Con `--output`, el
resultado también se escribe en `comparison.md`. El código de salida es uno de
los siguientes valores:

| Código de salida | Significado |
| --- | --- |
| `0` | Los resultados son comparables, y el candidato pasa. |
| `1` | Los resultados son comparables, y el candidato no cumple un criterio de aprobación. |
| `3` | Los resultados no se pueden comparar. |

`baseline` resume varios directorios de ejecución del mismo workload. Úsalo para
conocer la mediana y la variación antes de juzgar a un candidato posterior:

```bash
dotnet run -c Release --project CamusDB.Workload -- baseline \
  --runs /tmp/run-1,/tmp/run-2,/tmp/run-3 \
  --output /tmp/camus-workload-baseline
```

Una línea base necesita al menos tres resultados utilizables, con un coeficiente de
variación de 10% o menos en el throughput. Con `--output`, el resultado también
se escribe en `baseline.md`. El código de salida es `0` para una línea base
establecida, `1` cuando no está establecida y `3` cuando los resultados no se
pueden comparar.

## Limpieza {#cleanup}

`cleanup` elimina la base de datos del workload. Debes confirmar el nombre:

```bash
dotnet run -c Release --project CamusDB.Workload -- cleanup \
  --endpoint http://127.0.0.1:5096 \
  --database workload \
  --protocol grpc \
  --confirm workload
```

Un nombre vacío, el nombre de la base de datos por defecto y un nombre que no
coincide con `--confirm` devuelven el código de salida `2`.
