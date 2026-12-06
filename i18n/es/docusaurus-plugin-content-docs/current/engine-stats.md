---
sidebar_position: 3.66
translation_source: 19926f5ec7aade10ba9e894659ff8b6b2dd7a1c8
---

# Estadísticas del motor

`SHOW ENGINE STATS` muestra, desde un prompt de SQL, si el motor de
almacenamiento o la capa de consenso causa una operación lenta o una latencia
que sube. No necesitas un sistema de monitoreo para usarlo.

```camussql
SHOW ENGINE STATS;
SHOW ENGINE STATS LIKE 'raft.executor%';
```

La sentencia muestra las métricas de las dos bibliotecas del proceso de CamusDB:
[Kahuna](/docs/concepts#kahuna), el key/value store transaccional, y
[Kommander](/docs/concepts#kommander), la biblioteca de [Raft](/docs/concepts#raft)
que replica los datos entre nodos. CamusDB lee sus métricas de .NET
directamente, y agrega algunos contadores. Con el diagnóstico de rendimiento
activado, la sentencia también muestra las métricas del servidor, como
`camus.execute.duration`.

`SHOW ENGINE STATS` inspecciona el motor. No muestra las estadísticas de las
tablas. Para la vista que tiene el optimizador de tus datos, consulta
[`SHOW STATISTICS FOR <table>`](/docs/show-statistics) y
[Planificación de consultas](/docs/query-planning).

## Distingue un pico de un patrón {#tell-a-spike-from-a-pattern}

Kommander escribe en el log advertencias de latencia como esta:

```text
warn: Kommander.IRaft[0] [RaftPartitionExecutor/1] Slow dispatch: CheckLeader took 468ms
```

Esa línea trata de un solo despacho lento. `SHOW ENGINE STATS` muestra si es un
pico o un patrón, desde la consola SQL:

```camussql
SHOW ENGINE STATS LIKE 'raft.executor.operation_duration_ms';
```

```text
┌─────────────┬───────────┬─────────────────────────────────────┬────────────────────────────────────────────┬───────────┬───────┬────────────────────┬─────────┬──────────┬─────────┐
│ node        │ source    │ metric                              │ tags                                       │ kind      │ count │ total              │ min     │ max      │ last    │
├─────────────┼───────────┼─────────────────────────────────────┼────────────────────────────────────────────┼───────────┼───────┼────────────────────┼─────────┼──────────┼─────────┤
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Client,partition_id=0      │ histogram │ 105   │ 38.674300000000024 │ 0.0002  │ 34.6909  │ 0.1197  │
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Client,partition_id=1      │ histogram │ 2635  │ 71.44910000000004  │ 0.0001  │ 6.7377   │ 0.0997  │
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Control,partition_id=0     │ histogram │ 9400  │ 603.7856999999972  │ 0.0021  │ 43.7292  │ 0.0276  │
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Control,partition_id=1     │ histogram │ 9400  │ 524.1932999999975  │ 0.0002  │ 43.2406  │ 0.0041  │
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Maintenance,partition_id=0 │ histogram │ 1     │ 12.2922            │ 12.2922 │ 12.2922  │ 12.2922 │
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Maintenance,partition_id=1 │ histogram │ 1     │ 0.1983             │ 0.1983  │ 0.1983   │ 0.1983  │
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Replication,partition_id=0 │ histogram │ 19078 │ 282.3444999999984  │ 0       │ 29.1557  │ 0.001   │
│ localhost:0 │ kommander │ raft.executor.operation_duration_ms │ operation_class=Replication,partition_id=1 │ histogram │ 25772 │ 620.3006000000038  │ 0       │ 126.0075 │ 0.0007  │
└─────────────┴───────────┴─────────────────────────────────────┴────────────────────────────────────────────┴───────────┴───────┴────────────────────┴─────────┴──────────┴─────────┘
8 rows in set (00:00:00.0326698)
```

`max` es el despacho más lento desde que se inició el proceso. `last` es el
despacho más reciente.

Compara `max` con el promedio, que es `total` dividido entre `count`. Un `max`
muy por encima del promedio, con un `last` normal, es la firma de una pausa
periódica. La presión sostenida se ve distinta. En la salida de arriba, la fila
`Replication` de la partición 1 tiene un promedio de unos 0.02 ms por despacho,
y su `max` es de 126 ms. Para encontrar la causa, consulta
[Correlaciona un despacho lento con un ciclo en segundo plano](#correlate-a-slow-dispatch-with-a-background-cycle).

## Columnas del resultado {#result-columns}

| Columna | Significado |
|---|---|
| `node` | La dirección interna en el clúster del nodo que produjo la fila. |
| `source` | `kommander` o `kahuna` para las métricas de las bibliotecas. `camusdb` para los contadores que mantiene CamusDB. `camusdb.server` para las métricas del servidor, que aparecen cuando el [diagnóstico de rendimiento](/docs/performance-diagnostics) está activado. |
| `metric` | El nombre del instrumento, tal como lo publica la biblioteca. |
| `tags` | Pares `k=v`, separados por comas y ordenados por clave. Vacío si la métrica no tiene etiquetas. |
| `kind` | `counter`, `histogram` o `gauge`. |
| `count` | El total de un contador, el número de observaciones de un histograma, o `1` para un gauge. |
| `total` | El total de un contador, o la suma de un histograma. `NULL` para un gauge. |
| `min`, `max`, `last` | La distribución de un histograma. `last` también es el valor actual de un gauge, y `min` y `max` son `NULL` para un gauge. Los tres son `NULL` para un contador. |

Las filas se ordenan por `source`, después por `metric` y después por `tags`.
Esto significa que puedes comparar la salida de dos ejecuciones línea por línea.

## Lee la ventana correctamente {#read-the-window-correctly}

Ten en cuenta lo siguiente cuando leas los números:

- Los contadores y los histogramas se acumulan desde el inicio del proceso, y no
  se reinician. Para medir una ventana, ejecuta la sentencia dos veces y resta.
  Una sola lectura de `raft.wal.batches_total` no te dice la tasa actual.
- Un gauge no tiene historial. El gauge se muestrea cuando se ejecuta la
  sentencia, y el resultado solo tiene `last`. Un contador observable se muestra
  como un gauge cuyo `last` es su total acumulado.
- Una métrica aparece después de su primer evento. Por ejemplo, las métricas
  `kahuna.collect.*` aparecen después del primer ciclo de recolección, y puede
  faltar un contador que está en cero.
- La sentencia es local a un nodo, y no se reenvía al
  [líder](/docs/concepts#leader). En un clúster, cada nodo responde solo por su
  proceso. Esto significa que puedes inspeccionar directamente un nodo lento.
  Para ver el clúster completo, ejecuta la consulta en cada nodo. La columna
  `node` nombra el nodo de cada fila.

## Correlaciona un despacho lento con un ciclo en segundo plano {#correlate-a-slow-dispatch-with-a-background-cycle}

Un pico de latencia una vez por minuto suele tener una sola causa: un ciclo
periódico en segundo plano que compite con el ejecutor de Raft. El ejecutor
despacha las operaciones de Raft de cada [partición](/docs/concepts#partition).
Toma dos lecturas, con un minuto de diferencia:

```camussql
SHOW ENGINE STATS LIKE 'raft.executor%';   -- lectura 1
-- espera
SHOW ENGINE STATS LIKE 'raft.executor%';   -- lectura 2
```

Compara las dos lecturas. Si el `max` de `raft.executor.operation_duration_ms`
saltó mientras `raft.executor.operations_total` creció solo un poco, la carga no
causó la pausa.

Después, amplía el filtro y busca una métrica que creció en el mismo intervalo:

- `kahuna.kv.write.*` para los batches de escrituras.
- `raft.wal.*` para los flushes del WAL.
- `kahuna.backup.*` para un backup o un ciclo de recuperación a un punto en el
  tiempo.

Las estadísticas del ciclo de recolección de Kahuna responden esa pregunta de
la forma más directa:

| Métrica | Qué te dice |
|---|---|
| `kahuna.collect.cycles` | Los ciclos de recolección que se ejecutaron. Úsala para calcular promedios por ciclo. |
| `kahuna.collect.cycle.duration` | Cuánto tiempo retuvo un ciclo de recolección el thread del buzón (*mailbox*) del actor. Un pico aquí coincide con el pico de latencia que causa. |
| `kahuna.collect.evicted` | Las entradas que liberó el ciclo, etiquetadas con el motivo, como `reason=expiry`. |
| `kahuna.collect.inspected` | Las entradas que revisó el ciclo, etiquetadas `scan=expiry` o `lru`. Un valor muy por encima del número de entradas desalojadas significa que los ciclos gastan su presupuesto en entradas fijadas. |
| `kahuna.collect.backlogged` | Los ciclos que tenían más trabajo que su presupuesto. Un valor cercano al número de ciclos significa que la recolección no puede seguir el ritmo. |

Estas métricas son buenos puntos de partida:

| Métrica | Qué te dice |
|---|---|
| `raft.executor.operation_duration_ms` | La latencia de despacho de cada operación, por partición y por clase de operación. |
| `raft.executor.rejections_total` | Las propuestas (escrituras enviadas a Raft) que no se aceptaron cuando la cola de una partición estaba llena. Un valor mayor que cero durante un periodo largo significa sobrecarga. |
| `raft.wal.batch_size` | La eficiencia de los batches del WAL. Una media cercana a 1 significa que las escrituras no se agrupan. |
| `raft.heartbeat_delay_ms` | La presión de scheduling en el líder. Un valor muy por encima del intervalo de heartbeats significa falta de CPU. |
| `raft.elections_started_total` | Los cambios de liderazgo. |
| `raft.transport.channel_rebuilds_total` | Las reconstrucciones de canales gRPC entre nodos que se quedaron en TransientFailure. Un número que crece indica una recuperación repetida del transporte. |
| `raft.transport.channels_in_transient_failure` | Los canales entre nodos que están ahora en TransientFailure, etiquetados por par. Úsala para encontrar un par que no se puede alcanzar o que está atascado. |
| `kahuna.kv.write.batches` y `kahuna.kv.write.entries` | La agregación de escrituras. Las entradas divididas entre los batches dan el factor de agrupación promedio. |

## Permisos {#permissions}

Con la autenticación activada, `SHOW ENGINE STATS` necesita un superusuario. Un
privilegio `MONITOR` no es suficiente. `SHOW DATABASES` muestra solo lo que
puede alcanzar quien llama. Sin embargo, las métricas del motor describen la
topología de Raft y el volumen de trabajo del nodo completo, y un privilegio
sobre una base de datos no puede restringir esa vista.

Con la autenticación desactivada, cualquier cliente puede ejecutar la sentencia.

## Configuración {#configuration}

```yml
engine_metrics_enabled: true   # por defecto
```

Leer los medidores cuesta una llamada a un delegado y una búsqueda en un
diccionario por cada medición. Mientras el ajuste está desactivado, CamusDB no
conecta un listener, y los medidores no tienen costo. Desactívalo solo para
medir ese costo. Un cambio necesita un reinicio.

Mientras la recopilación está desactivada, la sentencia devuelve cero filas, y
no un error. Esto significa que un script que consulta periódicamente muchos
nodos no necesita un caso especial para los nodos con la funcionalidad
desactivada.

Este ajuste no depende de la sección `diagnostics:`, que configura la
exportación a OpenTelemetry y Prometheus. Puedes activar cualquiera de los dos,
o ambos. Para más información, consulta
[Diagnóstico de rendimiento](/docs/performance-diagnostics).

## Capacidad de las estadísticas de sentencias {#statement-statistics-capacity}

Cuando las [estadísticas de sentencias](/docs/statement-stats) están activadas,
el origen `camusdb` tiene dos filas más: `statement_stats.shapes`, el número
actual de formas, y `statement_stats.dropped`, las formas que no se admitieron
porque el almacén estaba lleno:

```camussql
SHOW ENGINE STATS LIKE 'statement_stats.%';
```

Un número de formas descartadas que sube significa que las estadísticas de
sentencias omiten formas nuevas. Si esa pérdida importa para tu análisis,
aumenta `statement_stats_max_shapes` y reinicia.

## Fallbacks de joins {#join-fallbacks}

`join.nested_loop_fallbacks` (origen `camusdb`) cuenta los hash joins que se
ejecutaron como nested loops. Su lado de construcción superaba el límite de
filas o de bytes mientras el spill a disco estaba desactivado. Cuenta cada
ejecución de un join así, desde el inicio del proceso. La fila aparece mientras
el spill a disco está desactivado, o después de un fallback.

Un número que crece puede explicar joins lentos cuyos planes muestran un hash
join. Busca `ran=nested-loop-fallback` en [`EXPLAIN (ANALYZE)`](/docs/explain).
Cada fallback también escribe en el log del servidor una advertencia con rate
limit, con la base de datos y el tamaño de la construcción. Para corregirlo,
activa el spill a disco, o revisa los
[límites de construcción](/docs/spill-to-disk#hash-join-limits-with-spill-disabled).

## Páginas relacionadas {#related}

- [Estadísticas de sentencias](/docs/statement-stats), para los totales
  acumulados por forma de consulta.
- [Uso de índices](/docs/index-usage), para los índices que el workload lee y
  escribe.
- [`SHOW RANGES`](/docs/show-ranges), para la ubicación actual de los rangos de
  una tabla o de un índice.
- [Log de consultas lentas](/docs/slow-query-log), para las sentencias que
  superan un umbral de duración.
- [Dashboard del operador](/docs/operator-dashboard), para una vista en el
  navegador de las métricas del motor y de otros datos operativos.
