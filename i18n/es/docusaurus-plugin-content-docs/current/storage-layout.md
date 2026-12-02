---
sidebar_position: 6.1
translation_source: 09b2bc32c1045334704b915715240a96e5221a9f
---

# Valores grandes

CamusDB puede comprimir un valor grande, como un `STRING` largo o un documento
`JSONB`, y guardarlo fuera de la fila, de forma parecida a TOAST en PostgreSQL.
Los resultados de las consultas no cambian. El tamaño guardado, la E/S de una
consulta y el tamaño de cada versión de la fila se reducen.

Úsalo para valores grandes que la mayoría de las consultas no leen, como el
cuerpo de los documentos o las imágenes. No lo uses para valores que la mayoría
de las consultas leen, como los embeddings de una búsqueda vectorial exacta.

## Por qué ayuda el almacenamiento fuera de la fila {#why-out-of-line-storage-helps}

Cada fila se guarda como una entrada de clave/valor, y cada actualización
escribe una versión nueva de la fila. Cuando una fila contiene un valor grande,
pagas dos costos.

- Una consulta que lee solo columnas pequeñas también lee el valor grande del
  almacenamiento.
- Una actualización de una columna pequeña vuelve a escribir la fila completa,
  con otra copia del valor grande.

El almacenamiento fuera de la fila mueve el valor grande a una clave aparte, y
la fila guarda un pequeño puntero a él. Una consulta que no lee la columna
grande no obtiene el valor. Una actualización que no cambia la columna grande no
lo vuelve a escribir. La compresión reduce el tamaño del valor guardado cuando
ahorra suficiente espacio.

## Estrategias de almacenamiento {#storage-strategies}

Una estrategia de almacenamiento se aplica a los tipos de longitud variable:
`STRING`, `BYTES`, `JSONB` y `ARRAY`. Cada columna de estos tipos tiene una.

| Estrategia | Comprime | Guarda fuera de la fila | Úsala para |
| --- | --- | --- | --- |
| `EXTENDED` | Sí, cuando ahorra lo suficiente | Sí, a partir del umbral | La estrategia por defecto. La mayoría de las columnas grandes, como texto o JSON. |
| `MAIN` | Sí, cuando ahorra lo suficiente | No | Valores comprimibles que la mayoría de las consultas leen. |
| `EXTERNAL` | No | Sí, a partir del umbral | Valores que no se comprimen y que la mayoría de las consultas omiten, como las imágenes. |
| `PLAIN` | No | No | Valores que leen todas las consultas, como los embeddings para la búsqueda de vecinos más cercanos (KNN). |

Define la estrategia cuando creas la columna.

```camussql
CREATE TABLE docs (
  id OID PRIMARY KEY,
  title STRING,
  body STRING STORAGE EXTENDED,
  thumbnail BYTES STORAGE EXTERNAL,
  embedding BYTES(3072) STORAGE PLAIN
);
```

Para cambiarla más tarde, usa `ALTER COLUMN ... SET STORAGE`.

```camussql
ALTER TABLE docs ALTER COLUMN thumbnail SET STORAGE PLAIN;
```

`SHOW CREATE TABLE` muestra las estrategias que definiste. Una estrategia en una
columna de tamaño fijo, como `INT64` o `FLOAT64`, devuelve `CADB0414`
`ColumnStorageNotApplicable`.

## Cómo se guardan los valores {#how-values-are-stored}

Estos pasos se aplican a cada valor que no es `NULL`, en este orden.

1. Si la estrategia permite la compresión y el valor tiene al menos 256 bytes,
   el valor se comprime.
2. La forma comprimida se conserva solo si ahorra al menos
   `large_value_compression_min_saving_percent` (12 por ciento por defecto).
3. Si la estrategia permite el almacenamiento fuera de la fila y la forma
   guardada tiene al menos `large_value_threshold_bytes` (2048 bytes por
   defecto), el valor se guarda bajo una clave aparte. Si no, se guarda en la
   fila.

```mermaid
flowchart TD
    B{¿Comprimir?} -->|"la estrategia lo permite<br/>y el valor tiene al menos 256 bytes"| C[Comprime el valor]
    B -->|no| F[Conserva la forma original]
    C --> D{¿Ahorra lo suficiente?}
    D -->|"sí, al menos<br/>el porcentaje mínimo"| E[Conserva la forma comprimida]
    D -->|no| F
    E --> G{¿Fuera de la fila?}
    F --> G
    G -->|"la estrategia lo permite y la<br/>forma guardada alcanza el umbral"| H["Guarda el valor bajo una clave aparte<br/>la fila guarda un puntero"]
    G -->|no| I[Conserva el valor en la fila]
```

La compresión va primero. Esto significa que un valor de texto que al
comprimirse queda por debajo del umbral se guarda en la fila, y una lectura de
esa columna no necesita una segunda búsqueda de clave.

Cada fila registra cómo se guardan sus valores. Si cambias un ajuste o una
estrategia, las filas existentes siguen siendo legibles.

## Costo de las consultas y de las escrituras {#query-and-write-cost}

- Una consulta que no nombra una columna fuera de la fila no obtiene su valor.
  `SELECT *` nombra todas las columnas, y obtiene todos los valores fuera de la
  fila.
- Una consulta que lee una columna fuera de la fila obtiene los valores en
  batches.
- Una consulta descomprime un valor cuando lee esa columna.
- Una actualización que no asigna una columna grande no obtiene ese valor ni lo
  vuelve a escribir. Sin embargo, el valor se obtiene si un índice o una
  restricción `CHECK` usa la columna.

## Límites de las transacciones {#transaction-limits}

Cada valor fuera de la fila es una clave más, y una mutación más. Una inserción
o una eliminación de una fila con `k` valores fuera de la fila cuesta `k`
mutaciones más que la misma fila guardada inline.

Por ejemplo, considera una tabla que tiene una clave primaria y cuatro columnas
grandes guardadas fuera de la fila, y ningún índice secundario. Cada fila
insertada cuesta seis mutaciones.

```text
row + primary-key entry + 4 large values = 6 mutations
```

Con el valor por defecto de `max_mutations_per_transaction`, 20,000, una
sentencia puede insertar 3,333 de estas filas. Para más información, consulta
[Límites de las transacciones](/docs/transaction-limits).

## Ajustes {#settings}

Estos [ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings)
controlan cómo se guardan las filas nuevas, y el tamaño de los batches de
lectura y de reescritura.

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `large_value_threshold_bytes` | `2048` | El tamaño guardado a partir del cual un valor sale de la fila. Con `0` o menos, los valores nuevos se guardan en la fila. |
| `large_value_compression_enabled` | `true` | Si las escrituras nuevas pueden comprimir valores. Las lecturas ignoran este ajuste. |
| `large_value_compression_min_saving_percent` | `12` | El ahorro mínimo para conservar un valor comprimido. |
| `large_value_rewrite_batch_rows` | `200` | Las filas de cada transacción de `ALTER TABLE ... REWRITE STORAGE`. Como máximo, la mitad de `max_mutations_per_transaction`. |
| `large_value_resolve_batch_bytes` | `67108864` | Los bytes decodificados de valores grandes que obtiene un batch de lectura o de reescritura. Un valor de `0` o menos quita el límite. |

Un cambio de ajuste se aplica a las filas que se escriben después del cambio.
Las filas existentes no cambian.

`large_value_resolve_batch_bytes` cambia el uso de memoria y el número de veces
que se obtienen valores. No cambia los resultados de las consultas. Una fila más
grande que el límite se lee sola.

## Datos existentes {#existing-data}

Las filas escritas antes de esta funcionalidad se guardan inline y sin
comprimir. Siguen siendo legibles, y no tienes que convertirlas.

- Las inserciones y las actualizaciones nuevas usan las reglas actuales.
- `ALTER TABLE ... ALTER COLUMN ... SET STORAGE` solo cambia las escrituras
  futuras.
- `ALTER TABLE ... REWRITE STORAGE` convierte las filas existentes.

Ejecuta una reescritura cuando quieras las filas existentes en la forma actual,
idealmente cuando la tabla recibe pocas escrituras.

```camussql
ALTER TABLE docs REWRITE STORAGE;
```

La reescritura tiene seis propiedades.

- Convierte `large_value_rewrite_batch_rows` filas en cada transacción. En una
  tabla muy usada, deberías usar un valor más pequeño.
- La reescritura no cambia los IDs de las filas ni los valores. Tampoco cambia
  las entradas de índice.
- Una fila que ya está en la forma de destino no se vuelve a escribir.
- Si la sentencia se detiene, ejecútala otra vez. Continúa después del último
  batch con commit confirmado.
- No sobrescribe una escritura concurrente de un usuario. Una fila que un usuario
  cambia se reintenta al final. Una fila que sigue cambiando se convierte con una
  escritura posterior de un usuario.
- Una escritura concurrente de un usuario puede recibir el error reintentable
  `CADB0502` `TransactionConflict` mientras un batch de la reescritura hace
  commit.

Para volver a convertir todos los valores a la forma inline y sin comprimir, usa
la opción `INLINE`.

```camussql
ALTER TABLE docs REWRITE STORAGE INLINE;
```

## Downgrades y rolling upgrades {#downgrades-and-rolling-upgrades}

Un binario anterior a esta funcionalidad no puede leer una fila comprimida ni
una fila con un valor fuera de la fila. Para hacer un downgrade a un binario
anterior, sigue estos cuatro pasos.

1. Define `large_value_threshold_bytes` como `0`.
2. Define `large_value_compression_enabled` como `false`.
3. Ejecuta `ALTER TABLE <table> REWRITE STORAGE INLINE` en cada tabla.
4. Comprueba que la reescritura no haya pospuesto ninguna fila.

Durante un rolling upgrade, no guardes valores grandes hasta que todos los nodos
ejecuten una versión que pueda leerlos. Un nodo con una versión anterior no
puede leer estas filas, tampoco cuando una consulta distribuida se las envía.

## Interacción con otras funcionalidades {#interaction-with-other-features}

- **Ramas.** Una rama lee los valores fuera de la fila heredados de su base de
  datos padre en el timestamp del fork. Una escritura en la rama guarda los
  valores nuevos solo en la rama.
- **Lecturas históricas (*time travel*).** Un valor fuera de la fila se lee en
  el mismo timestamp que su fila. Una reescritura escribe versiones nuevas de las
  filas, y las versiones anteriores no cambian.
- **Backups.** Un backup físico contiene los valores fuera de la fila.
- **Dump lógico y reimportación.** Un dump escribe el valor completo como SQL.
  Una reimportación guarda las filas con las reglas actuales.
- **Índices.** Una entrada de índice guarda el propio valor indexado.
- **`TRUNCATE TABLE` y `DROP TABLE`.** El contenido retirado o eliminado incluye
  los valores fuera de la fila. Se eliminan junto con el contenido.

## Códigos de error {#error-codes}

| Código | Nombre | Significado |
| --- | --- | --- |
| `CADB0414` | `ColumnStorageNotApplicable` | Se definió una estrategia de almacenamiento para un tipo de columna de tamaño fijo. |
| `CADB0540` | `LargeValueCorrupt` | Un valor grande guardado no se pudo descomprimir, o no coincidió con la suma de verificación (*checksum*) de su fila. |
| `CADB0541` | `LargeValueNotResolved` | Un error interno. Repórtalo. |

Una lectura que no usa un snapshot fijo puede ver una fila y su valor fuera de
la fila de dos versiones distintas, durante una actualización concurrente. Una
suma de verificación en el puntero detecta esto, y la fila se lee otra vez. Si
la fila sigue cambiando, la lectura devuelve el error reintentable `CADB0504`
`TransactionMustRetry`.
