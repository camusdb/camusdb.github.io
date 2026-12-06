---
sidebar_position: 3.25
translation_source: 5b3366a4f3f685198df21599060f903309cc88f3
---

# Spill a disco

El spill a disco permite que un operador de una consulta mueva un buffer
intermedio grande a un archivo temporal. Así, los ordenamientos, los joins y las
agrupaciones grandes necesitan menos memoria. CamusDB envía en streaming los
resultados de las consultas al cliente, pero algunos operadores deben reunir
filas intermedias antes de poder producir una salida. Algunos operadores también
guardan otro estado en memoria, como se describe más abajo.

El spill está activado por defecto en el servidor. Un operador trabaja en
memoria hasta que su buffer supera un umbral de filas o de bytes. Después
escribe archivos temporales bajo `data_dir`. El spill está desactivado en el
playground del navegador, porque su sistema de archivos también está en memoria.

## Evita que las consultas grandes usen toda la memoria {#keep-large-queries-from-using-all-memory}

Con el spill desactivado, un operador guarda todas sus filas intermedias en
memoria. Un ordenamiento, un join o un `GROUP BY` sobre millones de filas puede
usar una gran parte de la memoria del nodo, y varias consultas así a la vez
pueden usarla toda. Entonces el nodo puede volverse lento para todos los
clientes, o el proceso puede detenerse.

Mantén el spill activado cuando:

- Tu workload tiene reportes, exportaciones o trabajos batch grandes, con un
  `ORDER BY`, un `GROUP BY`, un `DISTINCT` o un hash join grande.
- Ejecutas sentencias `UPDATE` o `DELETE` masivas que coinciden con muchas
  filas.
- El nodo tiene poca memoria, por ejemplo un contenedor pequeño o una máquina
  virtual con un límite de memoria.

El costo es la velocidad. Una consulta que hace spill lee y escribe archivos
temporales, y tarda más que la misma consulta en memoria. Las consultas por
debajo de los umbrales no crean archivos de spill y no se ven afectadas. Para
medir el camino en memoria, define `spill_enabled: false`.

## Qué puede hacer spill {#what-can-spill}

El spill se aplica a los operadores que deben reunir filas antes de producir una
salida:

| Operador | Por qué usa un buffer | Comportamiento del spill |
| --- | --- | --- |
| Ordenamiento de `ORDER BY` | Necesita todas las filas antes de poder devolver una salida ordenada. | Un merge sort externo. |
| Hash join | Construye una tabla hash con un lado del join (el lado de construcción), y después lee el otro lado (el lado de sondeo). | Un hash join grace o híbrido, que divide las filas en archivos de spill cuando el lado de construcción es demasiado grande. |
| `GROUP BY` | Tiene un acumulador por grupo. | Distribuye las filas por hash de la clave de grupo en particiones de spill (grupos de filas en disco, sin relación con las particiones del clúster), y después calcula los agregados de una partición a la vez. |
| `SELECT DISTINCT` | Guarda las filas del resultado que ya vio. | Divide las filas por hash en archivos de spill, y después quita los duplicados de una partición a la vez. |
| `UNION` | Quita los duplicados de las dos entradas. | La misma eliminación de duplicados por particiones que `DISTINCT`. |
| `INTERSECT`, `EXCEPT`, incluido `ALL` | Cuenta las filas distintas del lado derecho. Un `EXCEPT` sin `ALL` también lleva la cuenta de las filas del lado izquierdo que devolvió. | Divide las dos entradas por hash en particiones, y combina cada par de particiones en memoria. |
| Funciones de ventana | Ordenan la entrada y reúnen la partición actual de la ventana. | Ordenamientos externos y buffers de particiones que pueden hacer spill. Los argumentos, los valores de ordenamiento y los resultados de la partición actual se quedan en memoria. |
| Tablas derivadas y subconsultas | Guardan las filas para que la consulta externa haga un scan de ellas. | Un buffer de spill que CamusDB puede volver a leer. |
| Conjuntos de filas que coinciden de `DELETE` y `UPDATE` | Deben reunir las filas que coinciden antes del cambio. | Un buffer de spill que CamusDB puede volver a leer. |

Los operadores de streaming no hacen spill, porque no necesitan un buffer
grande. Por ejemplo:

- Un scan simple.
- `UNION ALL`, que concatena sus entradas.
- Un agregado global, como `COUNT(*)` sin `GROUP BY`.
- Un `DISTINCT` en streaming sobre un índice ordenado.
- Un merge join, que lee dos entradas ordenadas por la clave del join y solo
  mantiene en un buffer el grupo actual de claves iguales.

Otras notas sobre lo que hace spill:

- Una [función de ventana](/docs/sql-queries#window-functions) procesa una
  partición de SQL a la vez. El spill no limita toda su memoria: los valores de
  entrada y los resultados de la ventana crecen con el número de filas de la
  partición. `EXPLAIN (ANALYZE)` muestra los buffers de particiones que hicieron
  spill en el [nodo `window`](/docs/explain#window-functions).
- Los estados de los agregados JSONB (`jsonb_agg` y `jsonb_object_agg`) cuentan
  sus bytes a medida que crecen en un grupo. Un spill por bytes puede ocurrir
  con pocos grupos. El límite de tamaño de un documento se aplica como siempre.
- Los scans GIN usan los umbrales de filas y de bytes para limitar cuántos
  candidatos reúnen, también con el spill desactivado. Por encima del límite,
  cambian a un scan de la tabla. Consulta
  [Índices JSONB](/docs/json#how-a-gin-scan-works).
- Para una consulta `GROUP BY ... ORDER BY COUNT(...) DESC LIMIT n` elegible,
  CamusDB lleva el conteo de grupo más alto posible en cada partición de spill.
  Puede omitir una partición que no puede superar el n-ésimo resultado actual.
  Busca `top_k` en el [plan del agregado](/docs/explain#top-k-grouped-results).
  El scan de la entrada no se omite.

### Ordenamientos acotados {#bounded-sorts}

Un `ORDER BY` con `LIMIT` reúne solo `LIMIT + OFFSET` candidatos cuando ese
número está dentro del umbral de filas del spill. Si los bytes reunidos superan
el umbral de bytes, cambia a un ordenamiento externo. Una cota mayor usa desde
el principio el ordenamiento normal, que puede hacer spill.

## DELETE y UPDATE {#delete-and-update}

`DELETE` y `UPDATE` reúnen todas las filas que coinciden antes de cambiar
ninguna fila. Un cambio durante el scan podría cambiar el índice que está
leyendo el scan, y el scan podría omitir filas o leerlas dos veces.

Con el spill activado, las filas reunidas pueden hacer spill a un archivo
temporal. Después, la fase de cambio vuelve a leer las filas del archivo y
aplica los mismos cambios que desde la memoria.

## Archivos temporales {#temporary-files}

Los archivos de spill están bajo `data_dir`:

```text
{data_dir}/tmp/spill/{instanceId}/{scopeId}/
```

Cada proceso tiene un directorio `{instanceId}`, y cada operador que hace spill
recibe un directorio `{scopeId}` aparte.

CamusDB elimina los archivos de spill cuando termina la operación, cuando se
cancela y cuando falla. Pueden quedar archivos si el proceso se termina a la
fuerza durante una consulta. Al iniciar, CamusDB quita los directorios de spill
de los procesos que ya no están en ejecución.

## Configuración {#configuration}

Configura el spill en `config.yml`. Todos los ajustes de abajo son ajustes
`runtime` con alcance `node`. También puedes cambiarlos sin reiniciar, con
[`SET CLUSTER SETTING`](/docs/runtime-cluster-settings).

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `spill_enabled` | `true` | El interruptor principal. Cuando es `false`, ningún operador hace spill. |
| `spill_threshold_rows` | `500000` | El número máximo de filas que un operador guarda en memoria antes de hacer spill. |
| `spill_threshold_bytes` | `268435456` | El máximo de bytes estimados que un operador guarda en memoria antes de hacer spill (256 MiB). Un operador hace spill cuando llega a cualquiera de los dos límites. `0` o menos quita el límite de bytes, y solo se aplica el límite de filas. |
| `spill_merge_fan_in` | `16` | El número máximo de secuencias de spill (archivos de spill ordenados) que CamusDB lee a la vez en una pasada de merge. |
| `spill_max_total_bytes` | `8589934592` | El tamaño máximo de los archivos de spill en un nodo. `0` o menos quita este límite. |
| `spill_max_frame_bytes` | `268435456` | El registro más grande que CamusDB lee de un archivo de spill (256 MiB). Una longitud mayor significa que el archivo está corrupto, y la consulta devuelve `CADB0507`. |

Por ejemplo:

```yaml
spill_enabled: true
spill_threshold_rows: 500000
spill_threshold_bytes: 268435456
spill_merge_fan_in: 16
spill_max_total_bytes: 8589934592
```

Para todos los ajustes de inicio, consulta [Configuración](/docs/configuration).

### Límites del hash join con el spill desactivado {#hash-join-limits-with-spill-disabled}

Con `spill_enabled: false`, `hash_join_max_build_rows` (por defecto `1000000`)
y `hash_join_max_build_bytes` (por defecto `1073741824`, 1 GiB de bytes
estimados) limitan el buffer de construcción de un hash join. Por encima de
cualquiera de los dos límites, el join cambia a un nested loop join. Un límite
de bytes de `0` o menos quita ese límite. Los nested loops también usan estos
límites para el lado derecho, y vuelven a leer las entradas más grandes para
cada fila del lado izquierdo. Un join así puede volverse mucho más lento a
medida que crecen las dos entradas.

Cada fallback incrementa `join.nested_loop_fallbacks` en
[SHOW ENGINE STATS](/docs/engine-stats#join-fallbacks), y puede escribir una
advertencia del servidor en el log, como máximo una vez por minuto.
`EXPLAIN (ANALYZE)` muestra `ran=nested-loop-fallback`. Con el spill activado,
una construcción grande usa un hash join particionado.

## Límites de disco {#disk-limits}

Los archivos de spill comparten un volumen con el motor de almacenamiento.
CamusDB limita el spill antes de que pueda usar el espacio en disco que
necesitan las escrituras normales.

Cada escritura de spill debe pasar estas dos comprobaciones:

- `spill_max_total_bytes` limita el tamaño total de los archivos de spill en el
  nodo, para todas las consultas que hacen spill juntas. Una escritura por
  encima de este límite hace fallar la sentencia con `CADB0549`
  `SpillLimitExceeded`.
- `min_free_disk_bytes` es el espacio libre mínimo del directorio de datos. Una
  escritura de spill que bajaría de ese valor devuelve `CADB0536`
  `InsufficientDiskSpace`.

En los dos casos, la sentencia falla, CamusDB elimina los archivos de spill de
esa operación, y un `DELETE` o un `UPDATE` que hace spill no cambia ninguna
fila.

## Comportamiento después de un fallo {#behavior-after-a-failure}

Si un operador debe hacer spill pero CamusDB no puede crear o abrir un archivo
de spill, la consulta devuelve `CADB0507` (`SpillStorageUnavailable`). CamusDB
no cambia a un uso de memoria sin límite cuando el almacenamiento de spill no
está disponible.

```mermaid
flowchart TD
    O[El operador guarda filas en un buffer] --> E{"¿spill_enabled?"}
    E -->|no| M[Camino normal en memoria]
    E -->|sí| T{"¿El buffer es demasiado grande?"}
    T -->|no| M
    T -->|"sí, supera spill_threshold_rows<br/>o spill_threshold_bytes"| C{"¿Se abre el archivo de spill?"}
    C -->|"no, no se puede<br/>crear ni abrir"| X1[Falla con CADB0507]
    C -->|sí| W{"¿Está dentro de los límites de disco?"}
    W -->|"no, supera spill_max_total_bytes<br/>o min_free_disk_bytes"| X2["Falla con CADB0549<br/>o CADB0536"]
    W -->|sí| S[Escribe las filas en archivos de spill]
    S --> D["Elimina los archivos de spill cuando<br/>termina la operación"]
```

Causas típicas:

- El proceso de CamusDB no puede escribir en `data_dir`.
- El disco de `data_dir` está lleno.
- Alguien quitó los directorios temporales de spill o cambió sus permisos.

Corrige el problema de almacenamiento, y después vuelve a ejecutar la consulta.

## Notas de operación {#operational-notes}

- El spill se aplica a un operador. No es un presupuesto de memoria para una
  consulta completa.
- Un operador por debajo de los dos umbrales no crea ningún archivo de spill.
- `spill_max_total_bytes` es un presupuesto para todos los archivos de spill del
  nodo. No se reserva para cada consulta.
- El spill reduce la presión de memoria y agrega E/S de disco. Las consultas
  grandes y las escrituras masivas pueden tardar más. El estado de los
  operadores en memoria también necesita capacidad.
