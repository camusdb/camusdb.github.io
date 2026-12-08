---
sidebar_position: 2.44
description: "Búsqueda semántica, recomendaciones y recuperación para LLM en CamusDB. Guarda embeddings en tablas normales y filtra por columnas normales en la misma consulta."
translation_source: 1b5623abe118bc514a49eeb9efda0c6053b1b020
---

# Búsqueda vectorial

La búsqueda vectorial encuentra filas con un significado parecido al de una
consulta. Úsala para la búsqueda semántica ("buscar artículos sobre reembolsos"
también encuentra "devolución del dinero"), para recomendaciones ("productos
parecidos a este") y para la recuperación en aplicaciones de LLM, donde obtienes
los pasajes más relevantes para un prompt. Los vectores están en tablas normales
de CamusDB, y una búsqueda puede filtrar por columnas normales, como un ID de
tenant, en la misma consulta.

Un vector, también llamado embedding, es una lista de números float32 que un
modelo de aprendizaje automático produce para un documento, una imagen o una
oración. El modelo pone cerca los elementos relacionados. Así, la distancia
entre dos vectores mide cuánto se parecen los elementos.

CamusDB guarda los vectores en columnas `BYTES` y los clasifica con funciones de
distancia. Una consulta de vecinos más cercanos es un `SELECT` normal con
`ORDER BY` y `LIMIT`:

```camussql
SELECT id
FROM docs
WHERE tenant_id = @tenant
ORDER BY l2_distance(embedding, @q)
LIMIT 10;
```

La búsqueda es exacta. CamusDB lee cada fila que permite la cláusula `WHERE` y
devuelve las filas que de verdad son las más cercanas. No hay aproximación ni un
ajuste de recall que configurar. El costo crece de forma lineal con el número de
filas. Lee [Costo](#cost) antes de usarla en una tabla muy grande.

## Cómo se guarda un vector {#how-a-vector-is-stored}

Un vector se guarda como `BYTES`. Usa el helper de vectores de .NET o de
TypeScript para empaquetar tu embedding, y después vincúlalo como parámetro. El
driver se encarga de la codificación. En Python, vincula los bytes empaquetados.
Consulta
[Envía el vector de consulta como parámetro](#send-the-query-vector-as-a-parameter).

<details>
<summary>Formato binario para productores de vectores personalizados</summary>

Un vector es un valor `BYTES` con este formato:

1. Los elementos son números float32 IEEE-754.
2. Cada elemento es little-endian.
3. Los elementos están empaquetados juntos, sin encabezado y sin relleno.

La dimensión es el número de bytes dividido entre cuatro. Un embedding de 768
dimensiones usa 3,072 bytes. Por ejemplo, el valor float32 `1.0` es
`0x3F800000`, que se guarda como los cuatro bytes `00 00 80 3F`, con el byte
bajo primero.

El esquema no registra este formato. Los clientes pueden leer los vectores de
otros clientes porque todos lo usan.

</details>

Define el tamaño máximo y la dimensión en el esquema:

```camussql
CREATE TABLE docs (
  id OID PRIMARY KEY NOT NULL,
  tenant_id INT64,
  embedding BYTES(3072) NOT NULL STORAGE PLAIN,
  CONSTRAINT embedding_is_768d CHECK (vector_dims(embedding) = 768)
);
```

`STORAGE PLAIN` guarda cada embedding en su fila. Consulta
[Estrategia de almacenamiento para embeddings](#storage-strategy-for-embeddings).

### Define la dimensión con una restricción CHECK {#set-the-dimension-with-a-check-constraint}

`BYTES(N)` define una longitud máxima. Un embedding de 767 elementos cabe en una
columna `BYTES(3072)`. Un valor de más de `N` bytes devuelve
`CADB0302 ValueTooLong`. El máximo por defecto de `BYTES` es 10,485,760 bytes.
Consulta [Tipos de datos](/docs/data-types).

La restricción `CHECK` define la dimensión exacta. Una fila con otra dimensión
devuelve `CADB0303`. Si omites la restricción, CamusDB guarda un vector corto, y
una consulta posterior que lo compara con un vector de longitud completa
devuelve un error.

Estas funciones son útiles en una restricción así:

| Función | Devuelve |
| --- | --- |
| `octet_length(bytes or string)` | El número de bytes. Para una cadena, es el número de bytes en UTF-8: `octet_length('áé')` es 4, y `length('áé')` es 2. |
| `vector_dims(bytes)` | El número de elementos, que es `octet_length / 4`. Un número de bytes que no es múltiplo de cuatro devuelve `CADB0410`. |

Un embedding `NULL` pasa `CHECK (vector_dims(embedding) = 768)`, porque
`vector_dims(NULL)` es `NULL`, y una restricción solo falla con `false`. Usa
`NOT NULL` para exigir un vector. Consulta
[Restricciones CHECK](/docs/check-constraints).

### Estrategia de almacenamiento para embeddings {#storage-strategy-for-embeddings}

Un embedding es un valor `BYTES`, y se le aplican las reglas de
[Valores grandes](/docs/storage-layout). Un embedding de 768 dimensiones ocupa
3,072 bytes. Esto supera el umbral por defecto de 2,048 bytes, y con la
estrategia por defecto, `EXTENDED`, cada embedding se guarda fuera de su fila.

Un scan exacto de vecinos más cercanos lee el embedding de cada fila candidata.
Los valores guardados fuera de la fila agregan una lectura extra por cada batch.
Además, los vectores float32 rara vez se comprimen bien. Elige la estrategia
según las consultas que leen la columna:

- Usa `PLAIN` cuando las consultas de vecinos más cercanos hacen un scan del
  embedding. El valor se guarda en la fila y no se comprime.
- Usa `EXTERNAL` cuando la mayoría de las consultas no leen el embedding. El
  valor se guarda fuera de la fila, y CamusDB no intenta comprimirlo.

Para cambiar una tabla existente, define la estrategia y reescribe las filas
guardadas:

```camussql
ALTER TABLE docs ALTER COLUMN embedding SET STORAGE PLAIN;
ALTER TABLE docs REWRITE STORAGE;
```

## Funciones de distancia {#distance-functions}

Las tres funciones reciben dos vectores de la misma dimensión y devuelven
`FLOAT64`.

| Función | Significado | El más cercano es | Ordena con |
| --- | --- | --- | --- |
| `l2_distance(a, b)` | Distancia euclidiana | menor | `ASC`, el valor por defecto |
| `cosine_distance(a, b)` | `1 - cosine_similarity` | menor | `ASC` |
| `inner_product(a, b)` | Producto escalar | mayor | `DESC` |

`inner_product` ordena en la dirección opuesta a las otras dos. Un ordenamiento
ascendente sobre `inner_product` devuelve las filas menos parecidas. CamusDB no
devuelve un error por esto, y la consulta parece correcta.

```camussql
-- Distancia coseno: la fila más cercana primero.
SELECT id FROM docs ORDER BY cosine_distance(embedding, @q) LIMIT 10;

-- Producto escalar: la fila más parecida primero.
SELECT id FROM docs ORDER BY inner_product(embedding, @q) DESC LIMIT 10;
```

Resultados de las funciones:

- `l2_distance` devuelve la distancia real, con la raíz cuadrada aplicada.
- `cosine_distance` devuelve un valor desde 0, para la misma dirección, hasta 2,
  para direcciones opuestas. El redondeo no puede hacerlo negativo.
- CamusDB convierte cada elemento a `double` antes del cálculo. Esto conserva el
  orden de los vecinos cercanos en dimensiones altas.

Las funciones usan instrucciones SIMD cuando el hardware las admite. SIMD aplica
una operación a varios números a la vez. Los resultados y los errores son los
mismos que sin SIMD, pero el orden de la suma puede cambiar los últimos bits de
un resultado. Los hosts big-endian, y los vectores más cortos que un grupo SIMD,
usan el bucle normal.

### Devuelve la distancia como columna {#return-the-distance-as-a-column}

Para devolver también la distancia, ordena por un alias:

```camussql
SELECT id, l2_distance(embedding, @q) AS distance
FROM docs
ORDER BY distance
LIMIT 10;
```

Para saber cómo `ORDER BY` resuelve un alias, consulta
[Ordena y pagina](/docs/sql-queries#sort-the-rows-and-divide-them-into-pages).

## Envía el vector de consulta como parámetro {#send-the-query-vector-as-a-parameter}

Envía el vector de consulta como parámetro vinculado. Como literal hexadecimal,
un vector de 768 dimensiones agrega unos 6 KB de texto a cada sentencia. Así,
cada consulta tiene un texto de sentencia diferente, y CamusDB no puede
reutilizar el plan.

| Driver | Vincula un embedding |
| --- | --- |
| [.NET](/docs/dotnet-driver) | `CamusVector.ToBytes(embedding)`, que se pasa como parámetro `ColumnType.Bytes`. Dapper también tiene `CamusValue.Vector(embedding)`. |
| [TypeScript](/docs/typescript-connector) | `camus.vector(embedding)`, que se pasa en el objeto de parámetros con nombre. |
| [Python](/docs/python-driver) | Vincula los bytes float32 empaquetados como un valor `bytes` de Python. El driver de Python todavía no tiene un helper de vectores. |

Por ejemplo, con un cliente de TypeScript y un embedding de la misma dimensión
que los vectores guardados:

```ts
const rows = await client.query(
  'SELECT id FROM docs ORDER BY l2_distance(embedding, @q) LIMIT 10',
  { q: camus.vector(embedding) },
);
```

El texto de la sentencia no cambia, y mil vectores de consulta diferentes
comparten un plan en caché. Los drivers de .NET y de TypeScript pueden preparar
de forma automática las sentencias repetidas. Consulta
[Parámetros y sentencias preparadas](/docs/prepared-statements).

Otras notas:

- El servidor escribe en el log el texto de la sentencia pero no los valores de
  los parámetros, y los embeddings no aparecen en los archivos de log.
- Un vector de 3,072 bytes está muy por debajo de los límites del transporte:
  4 MB para un mensaje gRPC y 30 MB para el cuerpo de una solicitud, por defecto.
- `LIMIT` también puede ser un parámetro. CamusDB vincula el valor antes de
  construir el plan, y un límite con parámetro acota el ordenamiento de la misma
  forma.

## Planes con topk acotado y con ordenamiento completo {#bounded-topk-and-full-sort-plans}

Usa `EXPLAIN` para ver cómo CamusDB clasifica una consulta. Con un `LIMIT`, el
ordenamiento está acotado, y el plan muestra un nodo `topk`. Por ejemplo, para
una tabla `v` y un vector de consulta literal:

```text
physical  limit       10
physical  project
physical  topk        k: 10, l2_distance(emb, [BytesLiteral]) ASC
physical  table-scan  table=v
```

Sin `LIMIT`, el plan muestra un nodo `sort`, que clasifica todas las filas que
coinciden. Un nodo `sort` guarda su entrada completa y puede hacer spill a disco.
Un nodo `topk` guarda como máximo `k` filas, donde `k` es `offset + limit`. Por eso, una consulta exacta de
vecinos más cercanos con un `LIMIT` usa una cantidad fija de memoria para
cualquier tamaño de tabla. Si el spill a disco está activado y las `k` filas
superan el umbral de bytes del spill, el nodo `topk` cambia a un ordenamiento
externo.

```mermaid
flowchart LR
    S["Scan de las filas<br/>que admite WHERE"] --> D[Distancia de<br/>cada fila]
    D -->|con LIMIT| K["topk<br/>guarda offset + limit filas"]
    D -->|sin LIMIT| O["sort<br/>guarda todas las filas, puede hacer spill"]
    K --> R[Filas más cercanas]
    O --> R
```

`EXPLAIN (ANALYZE)` muestra el trabajo de cada nodo. El nodo de scan cuenta cada
fila que leyó, y el nodo `topk` cuenta solo las filas que conservó.

### Cuándo se aplica la cota {#when-the-bound-applies}

La cota `k` es de `offset + limit` filas. CamusDB debe clasificar las filas que
omite `OFFSET`. CamusDB usa un ordenamiento completo en estos casos:

- El valor de `LIMIT` es desconocido o negativo.
- El valor de `OFFSET` es negativo.
- `OFFSET + LIMIT` se desborda, o es mayor que el entero máximo de 32 bits.
- El spill a disco está activado, y la cota es mayor que el umbral del spill.
  Consulta [Spill a disco](/docs/spill-to-disk).
- Un nodo entre el ordenamiento y el límite cambia el número de filas, como un
  agregado. Por ejemplo, `SELECT count(*) FROM t ORDER BY x LIMIT 1` debe contar
  todas las filas.

`LIMIT 0` no devuelve filas. CamusDB no lee la entrada y no evalúa la expresión
de ordenamiento.

### Orden de las claves iguales {#order-of-equal-keys}

El nodo `topk` y el ordenamiento completo devuelven las mismas filas, y ponen
los valores `NULL` en la misma posición. Pueden devolver en un orden diferente
las filas con claves iguales. SQL no especifica ese orden. Agrega una segunda
clave a `ORDER BY` cuando necesites un orden fijo.

## Errores {#errors}

| Condición | Error |
| --- | --- |
| El número de bytes no es divisible entre cuatro | `CADB0410`, vector mal formado |
| Un vector tiene cero elementos | `CADB0410`, vector mal formado |
| Los dos vectores tienen dimensiones diferentes | `CADB0411`, las dimensiones no coinciden, con las dos dimensiones en el mensaje |
| Un elemento es `NaN` o un infinito | `CADB0412`, valor de vector no válido |
| `cosine_distance` recibe un vector de magnitud cero | `CADB0412`, valor de vector no válido |

Estos errores devuelven HTTP 400. Consulta [Códigos de error](/docs/error-codes).

CamusDB busca `NaN` e infinitos cuando una función de vectores lee el valor. El
tipo de la columna no indica que los bytes son un vector, y una escritura en una
columna `BYTES` no busca estos valores.

## Transacciones y lecturas históricas {#transactions-and-time-travel}

Una consulta de vecinos más cercanos es una lectura normal, y se aplican las
reglas de visibilidad habituales:

- Clasifica las filas sin commit de la transacción actual.
- Ignora las filas de las transacciones que hicieron rollback.
- Con `AS OF SYSTEM TIME`, clasifica las filas del snapshot pasado.

Consulta [Transacciones y aislamiento](/docs/serializable-transactions) y
[Lecturas históricas](/docs/time-travel-reads).

## Comportamiento en un clúster {#cluster-behavior}

Cada nodo clasifica la tabla completa, incluidos los
[spans](/docs/concepts#ranges-and-spans) (rangos de claves) cuyos
[líderes](/docs/concepts#leader) son otros nodos. La respuesta es la misma en
cada nodo.

El coordinador, el nodo que recibió la consulta, hace la clasificación. Por eso,
una consulta puede enviar todas las filas que coinciden por la red hasta ese
nodo. CamusDB no tiene un operador top-k distribuido que limite este tráfico.
Consulta [Consultas distribuidas](/docs/distributed-queries).

## Costo {#cost}

Estas cifras vienen de un Apple M3 con 10,000 filas, 768 dimensiones y las
funciones de distancia SIMD activas:

| Consulta | Tiempo |
| --- | ---: |
| `ORDER BY l2_distance(...) LIMIT 10` | 12 ms |
| `ORDER BY l2_distance(...)` sin límite | 50 ms |
| `SELECT id FROM docs` sin ordenamiento | 6 ms |

El `LIMIT` reduce el tiempo a cerca de una cuarta parte del ordenamiento
completo. El valor de `k` importa poco: un límite de 10 y un límite de 100
tardan lo mismo, porque el costo viene de leer y clasificar todas las filas.

Un cálculo de distancia en el mismo hardware cuesta:

| Dimensiones | `l2_distance` | `inner_product` | `cosine_distance` |
| ---: | ---: | ---: | ---: |
| 128 | 53 ns | 50 ns | 67 ns |
| 768 | 240 ns | 214 ns | 320 ns |
| 1536 | 459 ns | 405 ns | 607 ns |

El costo crece de forma lineal con el producto de las filas por las dimensiones.
Según estas cifras, la misma consulta sobre un millón de filas tarda unos 1.2 s
en el mismo hardware.

Para mantener las consultas rápidas:

1. Usa un `LIMIT` con cada `ORDER BY` vectorial.
2. Reduce las filas candidatas con una cláusula `WHERE`. CamusDB aplica el
   filtro antes de la clasificación, y un filtro selectivo reduce las filas que
   mide.

## Límites {#limits}

CamusDB todavía no admite estas funcionalidades:

- Un índice aproximado. No hay índice HNSW, ni índice IVF, ni cuantización. Cada
  consulta es un scan exacto.
- Un tipo de índice vectorial. Un índice normal no puede ayudar a un
  ordenamiento por distancia, porque una distancia no sigue el orden de los
  bytes guardados.
- Un tipo vectorial nativo. La dimensión está en una restricción `CHECK`, y el
  catálogo no registra el tipo de los elementos.
- Un top-k distribuido. Consulta [Comportamiento en un clúster](#cluster-behavior).

## Páginas relacionadas {#related-pages}

- [Tipos de datos](/docs/data-types)
- [Restricciones CHECK](/docs/check-constraints)
- [Funciones](/docs/functions)
- [EXPLAIN](/docs/explain)
- [Parámetros y sentencias preparadas](/docs/prepared-statements)
- [Códigos de error](/docs/error-codes)
