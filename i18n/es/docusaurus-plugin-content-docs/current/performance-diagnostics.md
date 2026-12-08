---
sidebar_position: 3.65
translation_source: 9da6e8b0aa0a24a9f041262924b5eb218ee2b5b0
---

# Diagnóstico de rendimiento

El diagnóstico de rendimiento muestra en qué usa su tiempo un nodo de CamusDB.
Conecta un resultado lento de tu aplicación con la etapa del servidor que lo
causó.

El diagnóstico solo funciona si lo activas. Con `diagnostics.enabled` y
`diagnostics.prometheus_enabled` activados, el servidor exporta métricas de
Prometheus. Con `diagnostics.enabled` activado y un endpoint de OTLP, envía las
métricas y las trazas muestreadas a un collector de OpenTelemetry.

- [Prometheus](https://prometheus.io/) es un sistema de monitoreo. Lee métricas
  numéricas de un endpoint HTTP a un intervalo fijo, y las guarda para gráficos y
  alertas. Grafana es una herramienta de dashboards común para Prometheus.
- [OpenTelemetry](https://opentelemetry.io/) es un estándar para métricas y
  trazas. Una traza registra los pasos de una solicitud y el tiempo de cada paso.
  Un collector recibe los datos, y una herramienta de trazas muestra una traza
  como una línea de tiempo.

## Encuentra qué etapa del servidor es lenta {#find-which-server-stage-is-slow}

Usa el diagnóstico cuando un workload es más lento de lo que esperas, y no sabes
qué parte es lenta. Conecta el resultado de un workload con una etapa del
servidor, como los scans o los commits de las transacciones.

El diagnóstico también te da un historial, porque Prometheus guarda las métricas.
Esto significa que puedes comparar una hora lenta con una normal, o un build con
el siguiente.

Para una primera revisión de una consulta lenta, no necesitas el diagnóstico. Usa
[`EXPLAIN (ANALYZE)`](/docs/explain) o el
[log de consultas lentas](/docs/slow-query-log). Para ver las sentencias que se
ejecutan ahora, usa la [actividad de consultas](/docs/query-activity).

Para las sentencias repetidas, las
[estadísticas de sentencias](/docs/statement-stats) muestran el costo total,
también por debajo del umbral de consultas lentas. El
[uso de índices](/docs/index-usage) muestra si las lecturas de un índice
justifican su costo de escritura.

Para una inspección rápida desde SQL, usa
[`SHOW ENGINE STATS`](/docs/engine-stats). Muestra las métricas del motor de
almacenamiento embebido ([Kahuna](/docs/concepts#kahuna)) y de la biblioteca de
consenso ([Kommander](/docs/concepts#kommander)). Su interruptor es
`engine_metrics_enabled`. No necesita el exportador de esta página.

El diagnóstico está desactivado por defecto. Con `diagnostics.enabled: false`,
CamusDB no registra un exportador ni un endpoint. El diagnóstico funciona en modo
standalone y en modo clúster. Cada nodo exporta las métricas de ese nodo.

## Activa el diagnóstico {#enable-diagnostics}

Agrega una sección `diagnostics` al archivo `config.yml` del nodo:

```yaml
diagnostics:
  enabled: true
  prometheus_enabled: true
  prometheus_path: /metrics
  otlp_endpoint:
  trace_sample_ratio: 0.01
  include_runtime_metrics: true
```

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `diagnostics.enabled` | `false` | El interruptor principal. Mientras es `false`, los demás ajustes no tienen efecto. |
| `diagnostics.prometheus_enabled` | `false` | Sirve el endpoint de scrape de Prometheus en el listener HTTP. |
| `diagnostics.prometheus_path` | `/metrics` | La ruta del endpoint de scrape. Debe empezar con `/`. |
| `diagnostics.otlp_endpoint` | vacío | La URL absoluta de un collector de OTLP. El servidor le envía las métricas y las trazas muestreadas. Opcional. |
| `diagnostics.trace_sample_ratio` | `0.01` | La proporción de muestreo de las trazas, de 0 a 1. |
| `diagnostics.include_runtime_metrics` | `true` | Incluye las métricas del runtime de .NET, como las métricas del garbage collector. |

Después haz un scrape del endpoint en el puerto HTTP:

```bash
curl -s http://localhost:5095/metrics | grep '^camus_'
```

El endpoint no tiene autenticación. Muestra metadatos operativos. Protégelo, o
haz que solo se pueda alcanzar desde una red de confianza.

`CAMUS_CONFIG_PATH=/path/to/config.yml` le indica al servidor que use otro
archivo de configuración. `CAMUS_DIAGNOSTICS_RUN_ID` agrega un ID de ejecución a
los datos exportados, como el atributo de recurso de OpenTelemetry
`camus.run_id`. En Prometheus, es la etiqueta `camus_run_id` de la métrica
`target_info`.

## Métricas del servidor {#server-metrics}

CamusDB exporta estas métricas desde el medidor (*meter*) `CamusDB.Server`:

| Instrumento | Nombre en Prometheus | Tipo | Etiquetas |
| --- | --- | --- | --- |
| `camus.request.count` | `camus_request_count_total` | contador | `operation`, `transport`, `outcome` |
| `camus.request.duration` | `camus_request_duration_milliseconds` | histograma | `operation`, `transport`, `outcome` |
| `camus.request.in_flight` | `camus_request_in_flight` | contador up-down | `transport` |
| `camus.execute.duration` | `camus_execute_duration_milliseconds` | histograma | `operation`, `statement` |
| `camus.sql.parse.cache` | `camus_sql_parse_cache_total` | contador | `result` |
| `camus.sql.parse.duration` | `camus_sql_parse_duration_milliseconds` | histograma | ninguna |
| `camus.query.rows` | `camus_query_rows_total` | contador | `scan`, `stage` |
| `camus.query.scan.duration` | `camus_query_scan_duration_milliseconds` | histograma | `scan` |
| `camus.query_cache.requests` | `camus_query_cache_requests_total` | contador | `result` |
| `camus.transaction.count` | `camus_transaction_count_total` | contador | `operation`, `outcome` |
| `camus.transaction.active` | `camus_transaction_active` | contador up-down | `transaction_mode` |
| `camus.transaction.commit.duration` | `camus_transaction_commit_duration_milliseconds` | histograma | `outcome` |
| `camus.transaction.staged_mutations` | `camus_transaction_staged_mutations` | histograma | ninguna |

Las métricas `camus.request.*` cuentan las solicitudes gRPC, con la etiqueta
`transport` en `grpc_unary` o `grpc_batch`. Para las solicitudes HTTP, usa las
métricas de ASP.NET Core del mismo scrape, como
`http_server_request_duration_seconds`.

Una métrica aparece en el scrape después de su primer uso. Por ejemplo,
`camus_query_cache_requests_total` aparece después de la primera consulta con un
hint de caché.

El medidor tiene más instrumentos para funcionalidades específicas:

| Instrumento | Qué cuenta |
| --- | --- |
| `camus.kv.scan_entries` | Las entradas que leen los scans de rango key/value. |
| `camus.kv.retryable_aborts`, `camus.kv.retry_waits` | Los abortos reintentables en las lecturas y las escrituras key/value, y las esperas de backoff de los reintentos. |
| `camus.point_read.row_id_cache.requests` | Las búsquedas puntuales por clave primaria, según el resultado de la caché de IDs de fila. |
| `camus.index_read.stale_entries` | Las entradas de índice que omitió una lectura del índice. Su fila ya no coincidía con la clave. |
| `camus.foreign_key.operations` | El trabajo de las comprobaciones de claves foráneas. |
| `camus.matview.refreshes`, `camus.matview.refresh.*` | Los refreshes de vistas materializadas, con su duración y su tamaño. |
| `camus.batch.request_frames` | Los frames de solicitudes que leen los streams gRPC `BatchExecute`. |

Los valores de las etiquetas vienen de un conjunto acotado. Los valores de tus
datos, como el texto SQL o las claves de las filas, no se usan como etiquetas.

Si `kahuna.wal_storage` es `solarium`, el exportador también lee el medidor del
WAL de [Solarium](https://solariumdb.github.io/). Tiene los mismos instrumentos
`raft.wal.*` que el WAL de RocksDB. Esto significa que las métricas del WAL están
disponibles con los dos motores.

## Métricas de las dependencias {#dependency-metrics}

El exportador también lee los medidores de las dependencias embebidas y del
runtime de .NET:

| Origen | Ejemplos |
| --- | --- |
| Kahuna | Los batches de escritura key/value, y los gauges de admisión de transacciones. |
| Kommander | Los batches escritos en el log de [Raft](/docs/concepts#raft), y las operaciones del WAL. |
| TTL por fila | Las filas expiradas, y los [spans](/docs/concepts#ranges-and-spans) de claves completados. |
| Runtime de .NET | El garbage collector y el pool de threads. |

Estas señales ayudan cuando uno de los siguientes factores limita un workload:

- La latencia de fsync del WAL.
- La densidad de los batches del almacenamiento.
- La presión sobre el runtime.
- El costo de los scans.
- La concurrencia de las solicitudes.

Las divisiones de rango también publican contadores a través del medidor de
Kahuna. Cuando el [sharding por rangos de claves](/docs/key-range-sharding) está
activado, puedes inspeccionarlos:

```camussql
SHOW ENGINE STATS LIKE 'kahuna.range%';
```

Las siguientes filas son las más útiles:

- `kahuna.range.splits`
- `kahuna.range.split.indivisible_refusals`
- `kahuna.range.split.no_relief_skips`
- `kahuna.range.split.settle_skips`
- `kahuna.range.merge.warm_skips`

Úsalas con [`SHOW RANGES`](/docs/show-ranges). `SHOW RANGES` muestra la ubicación
actual, y estos contadores muestran lo que intentó hacer el divisor de rangos.

## Trazas {#traces}

Mientras `diagnostics.otlp_endpoint` está definido, CamusDB puede emitir trazas
muestreadas desde la fuente de actividad (*activity source*) `CamusDB.Server`.
La traza de una solicitud tiene un span por cada paso medido, por ejemplo para el
análisis del SQL o para el commit de la transacción.

`diagnostics.trace_sample_ratio` define la proporción de solicitudes que se
trazan. Los errores usan atributos estables para el resultado y el código de
error. CamusDB no agrega texto SQL ni valores de las filas a un span.

## El script de snapshot {#the-snapshot-script}

El árbol del código fuente de CamusDB tiene un script que recopila un diagnóstico
local con un solo comando:

```bash
scripts/bottleneck-snapshot.sh /tmp/camus-bottleneck \
  --workers 64 \
  --duration 5m \
  --rows 100000 \
  --mode closed
```

El script inicia un servidor standalone en configuración Release con el
diagnóstico activado. Después ejecuta `CamusDB.Workload` sobre un conjunto de
datos determinista, y hace un scrape de `/metrics`. El directorio de salida no
debe existir. El script escribe el siguiente conjunto de archivos:

```text
server-command.txt
config-used.yml
server.log
server-metrics.txt
workload/manifest.json
workload/summary.json
workload/summary.md
workload/intervals.csv
workload/errors.json
workload/reconciliation.json
workload/bottleneck-report.md
```

`bottleneck-report.md` compara el throughput y la latencia del cliente con las
métricas del servidor y de las dependencias. Úsalo para encontrar lo siguiente
que debes investigar, antes de cambiar la configuración.

## La comprobación del overhead {#the-overhead-check}

El árbol del código fuente también tiene un script que mide el costo del
diagnóstico:

```bash
scripts/diagnostics-overhead.sh /tmp/camus-diagnostics-overhead \
  --runs 5 \
  --duration 60s
```

Alterna ejecuciones del workload con el diagnóstico desactivado y activado, cada
una contra un servidor standalone nuevo. Después imprime la mediana del
throughput de cada caso, y la diferencia. El overhead depende del entorno. Mídelo
en la misma configuración que planeas comparar.
