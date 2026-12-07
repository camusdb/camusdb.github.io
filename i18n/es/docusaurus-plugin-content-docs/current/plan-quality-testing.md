---
sidebar_position: 6.55
description: "Cómo prueba CamusDB su planificador de consultas. Los contadores de trabajo repetibles, los hashes de los resultados y las líneas base guardadas en el repositorio detectan un plan que devuelve las filas correctas pero lee muchos más datos."
translation_source: f1f8f4d490aaea45f9c9ebccbbd5928c12d8e9e8
---

# Pruebas de calidad de planes

Un cambio del planificador puede devolver las filas correctas y leer muchos más
datos que antes. Una prueba de corrección no detecta esto.
`CamusDB.PlanQuality.Tests` ejecuta un conjunto fijo de consultas sobre datos
generados. Compara el resultado y el trabajo de cada consulta con una línea base
guardada en el repositorio. Un cambio que hace que un plan lea muchos más datos
no pasa la compuerta (*gate*).

- [Proyecto de pruebas](https://github.com/camusdb/camusdb/tree/main/CamusDB.PlanQuality.Tests)
- [Workflow nocturno](https://github.com/camusdb/camusdb/actions/workflows/plan-quality-nightly.yml)
- [Guía para contribuidores](https://github.com/camusdb/camusdb/blob/main/docs/plan-quality-harness.md),
  que incluye cómo agregar una consulta

## Qué comprueba {#what-it-checks}

El arnés ejecuta cada consulta con `EXPLAIN (ANALYZE)` y como una consulta
normal. Registra las siguientes mediciones:

| Medición | Qué detecta |
| --- | --- |
| Hash del resultado | Filas incorrectas o que faltan. El hash no depende del orden de las filas ni del orden de las columnas. |
| Trabajo | Planes que leen más datos. El trabajo es `rows_read + kv_lookups + kv_scan_entries`, sumado entre los nodos del plan. |
| Filas leídas por la sentencia | Lecturas que no muestra ningún nodo del plan, como una subconsulta materializada. |
| Pasos de join con costo calculado | Más trabajo para elegir un orden de joins. |
| Huella del plan | Cambios en los operadores y en los detalles principales del plan. |
| Error de cardinalidad | Diferencias grandes entre las filas estimadas y las filas reales (q-error). |
| Tiempo de planificación y de ejecución | Consultas lentas, para investigar. Los tiempos no se califican. Las máquinas de CI varían demasiado. |

La compuerta falla en los siguientes casos:

- Una consulta devuelve un error, o tarda más que el timeout de las consultas.
- Un resultado cambia. En la suite del Join Order Benchmark, un resultado
  diferente del de SQLite también falla.
- El trabajo de una consulta crece más de 1.5 veces y en más de 100. Los mismos
  límites se aplican a las filas leídas por la sentencia y a los pasos de join
  con costo calculado.
- La media geométrica de las proporciones de trabajo de todas las consultas crece
  más del 5%. Esto detecta una pequeña pérdida de velocidad repartida entre
  muchas consultas.
- Las consultas del corpus no coinciden con la línea base, o la línea base es de otro
  conjunto de datos o de otra escala.

El límite de 100 es para las consultas pequeñas. Por ejemplo, una consulta cuyo
trabajo pasa de 3 a 6 duplica su trabajo, y pasa.

Un plan nuevo pasa si devuelve el mismo resultado y su trabajo está dentro de los
límites. El reporte lista estos cambios como notas para revisar:

- Una huella de plan que cambió.
- Trabajo que bajó más allá de los límites. Actualiza la línea base para conservar
  la mejora.
- Un q-error máximo que se movió más de 2 veces.

## Suites de pruebas {#test-suites}

| Suite | Cobertura | Cuándo se prueba |
| --- | --- | --- |
| Comercio minorista, pequeña | 99 consultas, desde caminos de acceso de una sola tabla hasta joins de 17 tablas. Los datos tienen sesgo, columnas correlacionadas, claves duplicadas y valores `NULL`. | En pull requests y pushes. |
| Comercio minorista, más grande | Las mismas consultas con la escala 4. Las tablas grandes tienen 4 veces más filas, y las tablas pequeñas conservan su tamaño. Esto muestra elecciones de planes que los datos pequeños ocultan. | Cada noche. |
| [Join Order Benchmark](https://www.vldb.org/pvldb/vol9/p204-leis.pdf) | 113 consultas con joins sobre datos sintéticos de IMDB. SQLite recibe las mismas filas generadas, y comprueba los resultados de forma independiente. | Cada noche. |

Los contadores deben ser iguales en cada ejecución. Por esta razón, los
generadores de datos usan semillas fijas y cargan las filas en un orden estable.
El arnés también usa `ANALYZE` en cada tabla. Desactiva las tareas en segundo
plano y las cachés que cambian los contadores, como el ANALYZE automático y la
caché de planes.

## Ejecuta las pruebas localmente {#run-locally}

Ejecuta la suite pequeña, como lo hace la comprobación de los pull requests:

```bash
dotnet test CamusDB.PlanQuality.Tests/CamusDB.PlanQuality.Tests.csproj \
  --filter TestCategory=PlanQuality
```

Ejecuta la suite más grande de comercio minorista:

```bash
PLAN_QUALITY_SCALE=4 dotnet test \
  CamusDB.PlanQuality.Tests/CamusDB.PlanQuality.Tests.csproj \
  --filter FullyQualifiedName~SmallTierGate
```

Prepara y ejecuta la suite del Join Order Benchmark:

```bash
scripts/plan-quality/job/prepare.sh /tmp/camusdb-job 0.003

JOB_DIR=/tmp/camusdb-job JOB_SCALE=0.003 dotnet test \
  CamusDB.PlanQuality.Tests/CamusDB.PlanQuality.Tests.csproj \
  --filter FullyQualifiedName~JobTierGate
```

`JOB_SCALE` debe ser la escala que le pasaste a `prepare.sh`. Existe una línea base
para las escalas `0.001` y `0.003`. La tarea nocturna usa `0.003`.

Las siguientes variables de entorno cambian una ejecución:

| Variable | Valor por defecto | Efecto |
| --- | --- | --- |
| `PLAN_QUALITY_SCALE` | `1` | La escala de los datos de comercio minorista. Cada escala tiene una línea base separada. |
| `PLAN_QUALITY_ONLY` | Todas las consultas | Una lista de IDs de consultas separados por comas, para investigar un subconjunto. Una ejecución parcial no puede actualizar una línea base. |
| `PLAN_QUALITY_REPORT_DIR` | `plan-quality` en el directorio de salida de las pruebas | El directorio de los reportes en Markdown y JSON. |
| `PLAN_QUALITY_QUERY_TIMEOUT_SEC` | `60` | El límite de tiempo de una consulta. La tarea nocturna del Join Order Benchmark usa `120`. |
| `PLAN_QUALITY_UPDATE_BASELINE` | Sin definir | `1` escribe una línea base nueva. Consulta [Actualiza una línea base](#update-a-baseline). |

## Lee un reporte {#read-a-report}

Cada ejecución escribe un reporte en Markdown y un reporte en JSON, también
cuando la compuerta falla. Para la suite pequeña con la escala 1, los archivos
son `small-sf1-report.md` y `small-sf1-run.json`. La tarea nocturna los sube.

El reporte en Markdown empieza con el resultado de la compuerta y los totales,
como la media geométrica de las proporciones de trabajo. Después revisa estas
secciones:

- **Failures** lista las consultas que no pasaron la compuerta, con el motivo. La
  sección se muestra cuando falló una consulta.
- **Notes (not failures)** lista los cambios para revisar, como las mejoras de
  trabajo y los planes que cambiaron.
- **Work by tag** agrupa el trabajo por tipo de consulta, por ejemplo `tables:3`.
- **Plan changes** compara los operadores de cada plan que cambió, antes y
  después.
- **Worst estimates** lista los nodos del plan con el q-error más grande.

Las secciones que terminan con "(not graded)" son para investigar. El reporte en
JSON tiene los contadores de cada nodo del plan, para una comparación
automatizada.

## Actualiza una línea base {#update-a-baseline}

Actualiza una línea base cuando un cambio del planificador es intencional, y
revisaste sus resultados y su trabajo:

```bash
PLAN_QUALITY_UPDATE_BASELINE=1 dotnet test \
  CamusDB.PlanQuality.Tests/CamusDB.PlanQuality.Tests.csproj \
  --filter FullyQualifiedName~SmallTierGate
```

La actualización necesita todas las consultas. Antes de escribir el archivo, el
arnés vuelve a ejecutar cada consulta con una configuración de referencia del
planificador, con las elecciones basadas en costos desactivadas. Si una consulta
falla, o un resultado es diferente, no se escribe ninguna línea base.

Haz commit de la línea base junto con el cambio del planificador, y describe por qué
cambiaron los planes. Las líneas base están en
`CamusDB.PlanQuality.Tests/Baselines`, con un archivo por cada suite y escala.

## Pruebas de SQL aleatorio {#randomized-sql-testing}

`CamusDB.SqlFuzz.Tests` genera SQL aleatorio. Compara consultas que deben
devolver las mismas filas, y encuentra resultados incorrectos que ningún error
muestra. No se necesita una segunda base de datos.

| Comprobación | Qué compara |
| --- | --- |
| Particionamiento de predicados (TLP) | Un resultado completo con las filas en las que un predicado es verdadero, falso o `NULL`. |
| Reescritura de conteos (NoREC) | Dos formas equivalentes de contar las filas que coinciden. |
| Equivalencia de planes | Los resultados con hints de índice o de scan completo, ajustes del planificador y estrategias de join forzadas. |
| Clasificación de errores | Los errores de SQL esperados frente a errores internos, cuelgues y JSON no válido de la API HTTP. |
| Integridad de las escrituras | El efecto esperado de cada escritura sobre las filas, los índices, las columnas de cobertura y los valores grandes. |

Ejecuta las cinco campañas desde un checkout de CamusDB:

```bash
SQLFUZZ_SEED=42 SQLFUZZ_BUDGET_SECONDS=30 \
  dotnet test CamusDB.SqlFuzz.Tests/CamusDB.SqlFuzz.Tests.csproj \
  --filter 'FullyQualifiedName~.FuzzCampaignTests.'
```

`SQLFUZZ_BUDGET_SECONDS` es el tiempo de cada comprobación. Sin `SQLFUZZ_SEED`,
la semilla viene del reloj, o del número de la ejecución en CI. La semilla se
imprime al inicio de la ejecución.

Para cada hallazgo, el fuzzer registra la semilla y la ronda. Reduce el SQL a un
caso más pequeño que falla, e imprime una prueba de regresión que puedes pegar en
`CamusDB.Tests`. Los archivos van a `sqlfuzz-findings` en el directorio de salida
de las pruebas. `SQLFUZZ_OUTPUT_DIR` cambia la ubicación.

Para reproducir un hallazgo, define las siguientes variables:

- `SQLFUZZ_SEED` y `SQLFUZZ_ROUND` con los valores registrados.
- `SQLFUZZ_ORACLE` con la comprobación que lo encontró: `tlp`, `norec`, `plan`,
  `error` o `dml`.

El [workflow nocturno](https://github.com/camusdb/camusdb/actions/workflows/sql-fuzz-nightly.yml)
usa una semilla nueva cada noche y sube los hallazgos. Ten en cuenta los
siguientes límites:

- El fuzzer usa una sesión a la vez. No prueba la concurrencia ni los fallos.
  Para las pruebas de fallos distribuidos, consulta [Caraxes](/docs/caraxes).
- Las comparaciones de filas omiten las formas que dependen del orden de las
  filas, como `LIMIT` y las funciones de ventana. La comprobación de errores las
  cubre.
- No se puede encontrar un defecto que afecta a todas las formas comparadas de
  una consulta.

Para todos los ajustes, consulta la
[guía del fuzzer](https://github.com/camusdb/camusdb/blob/main/docs/sql-fuzzer.md).

## Comparación con SQLite y PostgreSQL {#comparison-with-sqlite-and-postgresql}

El Join Order Benchmark también da una comparación de referencia con SQLite y
PostgreSQL. Las tres bases de datos reciben las mismas filas generadas y los
mismos índices. Cada una analiza las tablas y ejecuta las mismas 113 consultas.
Devuelven los mismos resultados.

| Medición | CamusDB | SQLite | PostgreSQL |
| --- | ---: | ---: | ---: |
| Configuración | Nodo embebido en el proceso de la prueba | Biblioteca dentro del proceso | Servidor local |
| Tiempo total de ejecución | 1.5 s | 7.2 s | 0.74 s |
| Tiempo total de planificación | 0.09 s | No se reporta por separado | 0.72 s |
| Consulta mediana | 2.8 ms | 0.4 ms | 0.7 ms |

Cada consulta tiene un calentamiento, y se usa la mejor de varias ejecuciones.
Los tiempos de CamusDB incluyen los contadores que recopila `EXPLAIN (ANALYZE)`.

La comparación es de referencia. No forma parte de la compuerta. Las tres bases
de datos tienen diseños diferentes de almacenamiento y de ejecución, y unas pocas
consultas difíciles pueden decidir el tiempo total. Por eso la compuerta califica
los contadores de trabajo y los hashes de los resultados.

## Alcance de un solo nodo {#single-node-scope}

Las suites prueban un nodo de CamusDB. No califican las
[consultas distribuidas](/docs/distributed-queries) ni la ubicación de los datos.
Estas necesitan pruebas de clúster y de inyección de fallos. Para más
información, consulta [Caraxes](/docs/caraxes).
