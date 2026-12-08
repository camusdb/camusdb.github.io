---
title: Funcionamiento interno de la caché de resultados de consultas
sidebar_position: 3.16
translation_source: 140d1aa88394fcc9d363acdff48d099c2d54660c
---

# Funcionamiento interno de la caché de resultados de consultas

Esta página es para los ingenieros que mantienen o amplían la caché de
resultados, y para los lectores que quieren comprobar cómo la caché evita datos
desactualizados en el nodo que recibió una escritura. Para usar o ajustar la
caché, lee [Caché de resultados de consultas](/docs/query-result-cache). Esta
página usa los términos que se definen allí, como huella y bucket.

La página también usa dos términos más.

- La compuerta de publicación hace que los commits y las publicaciones sean
  seguros cuando ocurren al mismo tiempo. Para cada
  [espacio de claves](/docs/concepts#key-space) (las claves que comparten un
  prefijo), tiene un contador de generación que solo aumenta, y un conteo de
  las escrituras en curso. Consulta [La compuerta de publicación](#the-publish-gate).
- `T_cache` es el timestamp del snapshot [HLC](/docs/concepts#hlc) en el que
  CamusDB calculó una entrada estricta. La validación estricta compara con él el
  valor `LastModified` de cada dependencia.

## El camino de lectura {#the-read-path}

Para una consulta que cumple las condiciones, `QueryExecutor` sigue seis pasos
(consulta `QueryWithCache`).

1. **Construye la huella.** La clave de la entrada se forma con las partes que
   describe [La huella](#the-fingerprint).
2. **Busca la huella.** Una entrada que no expiró es candidata a hit.
   Para un hit que no es estricto, CamusDB comprueba que las dependencias de
   esquema de la entrada estén actualizadas, y después devuelve las filas
   guardadas.
   Para un hit estricto, CamusDB valida la entrada contra el almacenamiento en
   vivo (consulta [TTL y validación estricta](#ttl-and-strict-validation)). Si
   la entrada es válida, devuelve las filas guardadas. Si no lo es, desaloja la
   entrada y registra la revalidación. Después ejecuta la consulta. El estado
   final es entonces `stale-revalidated`.
3. **Comprueba si hay un snapshot.** Una entrada estricta necesita un snapshot
   HLC real como `T_cache`. Dos tipos de lectura lo tienen. Uno es una lectura
   `AS OF SYSTEM TIME`. El otro es una lectura en autocommit con el aislamiento
   Serializable por defecto, cuando el
   [sharding por rangos de claves](/docs/key-range-sharding) está desactivado.
   Para las demás lecturas con un hint estricto, CamusDB devuelve filas en vivo y
   no publica una entrada. Una entrada que no es estricta no necesita un
   snapshot.
4. **Registra la generación.** Antes de ejecutar la consulta, CamusDB registra
   la generación actual del bucket de las filas de la tabla. Si hay una
   escritura en curso en ese bucket, CamusDB devuelve filas en vivo y no
   publica, con el motivo `in-flight-write`. La consulta no puede tener una
   condición de carrera con una escritura que está a punto de hacer commit.
5. **Ejecuta y recolecta las dependencias.** CamusDB ejecuta el plan real a
   través del recolector de dependencias (consulta
   [Captura de dependencias](#dependency-capture)), y materializa las filas
   mientras se envían al cliente en streaming.
6. **Publica la entrada.** Después de que el cliente leyó todas las filas,
   CamusDB intenta guardar la entrada a través de la compuerta de publicación.
   La compuerta vuelve a comprobar la generación. No guarda la entrada si una
   escritura en el bucket hizo commit durante la ejecución (consulta
   [La compuerta de publicación](#the-publish-gate)). Los límites de las
   entradas, como el límite de filas, también se aplican en este paso.

```mermaid
flowchart TD
    Q["SELECT que cumple las condiciones<br/>con un hint de caché"] --> F[Construye la huella]
    F --> P{"¿Entrada vigente?"}
    P -->|"sí, no estricta"| H["Hit: comprueba las dependencias de esquema,<br/>sirve las filas guardadas"]
    P -->|"sí, estricta"| V{"¿Sigue siendo válida?"}
    P -->|no| G{"¿Escritura en curso?"}
    V -->|"sí, la validación<br/>estricta pasa"| H
    V -->|"no, desaloja la entrada"| G
    G -->|"sí, en el bucket<br/>de las filas"| B["Bypass: ejecuta en vivo,<br/>no publica nada"]
    G -->|no| X[Ejecuta y recolecta las dependencias]
    X --> T{"¿Compuerta de publicación?"}
    T -->|"pasa, la generación<br/>no cambió, dentro de los límites"| M["Miss: guarda la entrada"]
    T -->|falla| N[Devuelve filas en vivo, no guarda nada]
```

Una enumeración cancelada o fallida no publica. El runner marca la lectura como
completa solo después de la última fila, y CamusDB omite la publicación en todos
los demás casos. Una entrada está completa o no se guarda.

Entre el paso 3 y el paso 4, las solicitudes concurrentes con la misma huella
comparten una ejecución. La primera consulta pasa a ser la propietaria y sigue
los pasos anteriores. Las demás consultas esperan.

El slot de espera lleva una señal de finalización, y no filas. Cuando la
propietaria indica que publicó, cada consulta en espera repite el paso 2.
Devuelve la entrada solo si una nueva búsqueda encuentra y valida la entrada. Si
no, ejecuta la consulta.

Una consulta en espera vuelve a buscar la entrada. Una escritura puede hacer
commit y desalojar la entrada entre la publicación de la propietaria y el
momento en que la consulta en espera despierta. Esa consulta en espera es una
consulta que empezó después de la invalidación. Si recibiera las filas de la
propietaria, devolvería un estado anterior a una escritura que hizo commit.
También omitiría las comprobaciones de esquema y de modo estricto que hacen los
demás lectores.

Una consulta en espera que llega al timeout, o cuya propietaria falló, ejecuta
la consulta por sí misma.

CamusDB registra solo la generación del bucket de las filas de la tabla, también
para un scan de índice. Cada escritura en una tabla escribe la clave de la fila.
Esto significa que la generación del bucket de las filas aumenta con cualquier
escritura en la tabla. Por lo tanto, el bucket de las filas también cubre los
scans de índice.

Un join no puede usar este camino. Lee los buckets de más de una tabla, y un
bucket no cubriría los demás.

## Captura de dependencias {#dependency-capture}

Los operadores de scan y de join envían lo que leen a un recolector de la
solicitud, el `QueryDependencyCollector`. CamusDB conecta el recolector solo en
el camino de la caché, y cada llamada que registra una dependencia comprueba si
está presente. Las consultas que no usan la caché no tienen un costo extra.

Las reglas dependen del tipo de scan.

- Un scan completo de la tabla registra tres elementos: el bucket de las filas
  como dependencia de rango, la versión del esquema de la tabla como dependencia
  de esquema, y la clave de cada fila que leyó como dependencia puntual.
- Una lectura de índice, como una búsqueda o una lista `IN`, registra tres
  elementos: el bucket del índice como dependencia de rango, la versión del
  esquema, y la clave de cada fila que leyó como dependencia puntual. El rango
  del índice detecta las filas insertadas y los cambios de pertenencia. La
  dependencia puntual de la fila detecta las actualizaciones de las columnas
  seleccionadas que el índice no contiene.
- CamusDB también registra las filas que un filtro descarta después. Una fila
  que no coincide ahora puede coincidir después de una actualización, y es una
  dependencia real.

Dos límites pueden recortar el conjunto.

- **Dependencias puntuales por entrada.** CamusDB descarta las dependencias
  puntuales por encima de este límite y usa la dependencia de rango para
  cubrirlas. Esto es seguro para una entrada que no es estricta. La invalidación
  en el mismo nodo busca la coincidencia por el rango.
- **Total de dependencias.** Cuando el conjunto supera este límite, CamusDB
  marca el recolector y no publica la entrada. Un conjunto incompleto podría no
  detectar un cambio. Un conjunto demasiado amplio es seguro, y solo desaloja la
  entrada con más frecuencia.

## Invalidación en el mismo nodo {#same-node-invalidation}

CamusDB invalida las entradas en el límite de la transacción. Las escrituras en
batch y las escrituras de una sola fila reciben la misma cobertura.

Para las escrituras de filas y de índices, `KvTransactionsManager.CommitAsync`
recolecta las claves modificadas de la transacción y deriva sus buckets del
espacio de claves. Después de un commit exitoso a través de
[Kahuna](/docs/concepts#kahuna), la capa de almacenamiento transaccional, le
pide a la caché que elimine cada entrada cuyo conjunto de dependencias se
superpone con una clave modificada o con un bucket modificado.

Una clave de fila modificada coincide con dos tipos de dependencia: una
dependencia de rango sobre el bucket de las filas (a través de su bucket), y una
dependencia puntual sobre la fila (de forma exacta).

Esto ocurre a través de la compuerta de publicación, y es atómico respecto a una
publicación concurrente (consulta [La compuerta de publicación](#the-publish-gate)).
Una transacción que hace rollback no invalida ninguna entrada.

Los cambios de esquema y de catálogo usan un mecanismo separado. Una sentencia
DDL no escribe claves de filas o de índices de la misma forma. Después de que
una sentencia DDL hace commit, el ejecutor desaloja cada entrada con una
dependencia de esquema sobre la tabla afectada, a través de
`InvalidateByTableId`. Una tabla eliminada desaloja por ID de tabla, y una base
de datos eliminada desaloja por base de datos.

La huella incluye las versiones del esquema. Una consulta posterior a un cambio
de esquema tiene una huella diferente, y no puede coincidir con una entrada de
antes del cambio.

El índice de dependencias, `DependencyIndex`, relaciona una clave con los IDs de
las entradas que dependen de ella. La clave puede ser un bucket, una clave
puntual, o la clave de esquema de una base de datos o de una tabla. El costo de
una invalidación depende de los espacios de claves que tocó una escritura y de
las entradas que se superponen con ellos. No depende del número total de
entradas en caché.

## La compuerta de publicación {#the-publish-gate}

La compuerta evita una condición de carrera. Una consulta tiene un miss y se
ejecuta, y publica una entrada al mismo tiempo que una escritura hace commit en
el mismo espacio de claves. Si la publicación ocurriera después de la
invalidación de la escritura, la entrada desactualizada quedaría en la caché.

`CachePublishGate` lo evita. Tiene dos valores para cada espacio de claves.

- Un contador de generación. Cada escritura que hace commit lo aumenta, y no
  disminuye.
- Un conteo de las escrituras en curso. CamusDB aumenta el conteo antes de un
  commit y lo disminuye después del commit.

El protocolo tiene dos partes.

En el camino de escritura, en `CommitAsync`, CamusDB marca los espacios de claves
modificados como en curso antes de hacer commit a través de Kahuna. Después
resuelve la marca a partir del resultado de la finalización. La compuerta pone
una barrera para cada escritura que podría ser visible, incluida una escritura
cuyo resultado de commit es desconocido.

| Resultado de la finalización | Significado | Acción de la compuerta |
| --- | --- | --- |
| `Committed` | El commit tuvo éxito. | Aumenta las generaciones, invalida bajo el lock de la compuerta y borra las marcas. |
| `MustRetry` después del límite de reintentos / `Errored` / una cancelación o una excepción después de que una solicitud de commit salió del nodo | El resultado es desconocido. El coordinador puede aplicar un commit y perder la respuesta, y las filas pueden ser legibles en este nodo. | Lo mismo que `Committed`. |
| `Aborted` / un rollback confirmado / un fallo antes de la primera solicitud de commit | El commit no ocurrió. | Solo borra las marcas. |

Una barrera para una escritura que no ocurrió cuesta una ejecución extra. Una
barrera que falta para una escritura que sí ocurrió devolvería filas anteriores
a una escritura que hizo commit. Las
[reglas de invalidación](/docs/query-result-cache#how-entries-are-keyed-and-invalidated)
prometen que esto no puede ocurrir en este nodo.

Por lo tanto, CamusDB trata un resultado desconocido como un commit. Si quien
llama reintenta más tarde el mismo handle y lo resuelve, la segunda barrera no
cambia nada. Las generaciones solo aumentan, y las entradas ya no están.

En el camino de lectura, CamusDB registra las generaciones de los espacios de
claves antes de ejecutar la consulta. Omite la caché si un espacio de claves
tiene una escritura en curso.

Después de la ejecución, CamusDB publica solo a través de
`TryPublishUnderGeneration`. Ese método toma el mismo lock que el camino de
commit, y vuelve a comprobar la generación. Inserta la entrada solo si la
generación no cambió.

Solo hay dos órdenes posibles. En el primero, la publicación ocurre por completo
antes de la invalidación de la escritura, y la invalidación elimina la entrada.
En el segundo, la generación aumentó, y CamusDB no guarda la entrada.

```mermaid
sequenceDiagram
    participant R as Consulta de lectura
    participant G as Compuerta de publicación
    participant W as Escritor
    participant K as Kahuna
    R->>G: Toma un snapshot de la generación del espacio de claves
    W->>G: Marca el espacio de claves como en curso
    W->>K: Hace commit
    K-->>W: Commit confirmado
    W->>G: Aumenta la generación, invalida, borra la marca
    R->>G: TryPublishUnderGeneration
    G-->>R: Rechazada, la generación cambió
    Note over R: Las filas en vivo ya llegaron al cliente. No se guarda nada desactualizado.
```

CamusDB toma el lock solo para actualizar sus estructuras en memoria. No lo toma
durante un commit de Kahuna. Por lo tanto, el lock es barato.

El protocolo puede rechazar una publicación que habría sido segura. Entonces la
consulta se vuelve a ejecutar porque cambió otra fila del mismo bucket. Una
entrada desactualizada no puede quedar después de una escritura que hizo commit.

## TTL y validación estricta {#ttl-and-strict-validation}

Las garantías anteriores no cubren las escrituras en otros nodos. Un commit en
otro nodo no cambia el índice en memoria de este nodo. Dos mecanismos limitan la
desactualización.

El primero es el TTL. Cada entrada expira después del `ttl` de su hint o del
valor por defecto configurado. CamusDB comprueba la expiración en cada búsqueda,
y una entrada expirada es un miss y se elimina. Un barrido en segundo plano
también elimina las entradas expiradas a intervalos, y no se quedan en memoria.

El segundo es la validación estricta. CamusDB valida una entrada `strict` contra
el almacenamiento en vivo en cada hit, antes de devolver las filas. El
`StrictValidator` hace tres pasos, en este orden.

1. **Dependencias de esquema.** La entrada está desactualizada si una tabla de
   la que depende ya no existe, o tiene una versión del esquema diferente.
2. **Dependencias puntuales.** CamusDB lee el último valor con commit confirmado
   de cada clave de fila. La entrada está desactualizada si falta una clave (una
   eliminación) o si tiene un valor `LastModified` más reciente que `T_cache`
   (una actualización).
3. **Dependencias de rango.** CamusDB hace un scan de cada bucket. Una clave con
   un valor `LastModified` más reciente que `T_cache` indica una fila insertada
   o un cambio que CamusDB no registró.

Las lecturas de la validación no forman parte de una transacción. Leen los
últimos valores con commit confirmado.

Un límite de claves por leer acota la validación, y la validación falla de forma
segura. Si fuera a superar el límite, CamusDB trata la entrada como
desactualizada y ejecuta la consulta.

Una validación fallida desaloja la entrada. La siguiente búsqueda no valida una
entrada que ya se sabe que está desactualizada.

La corrección también depende de dos reglas.

- **Una eliminación necesita una dependencia puntual.** La clave de una fila
  eliminada ya no existe, y un scan de rango no puede verla. Solo la dependencia
  puntual de la fila detecta la eliminación. Por eso, CamusDB no guarda una
  entrada estricta cuyas dependencias puntuales recortó el límite. Con
  dependencias puntuales incompletas, la entrada no podría detectar una
  eliminación, y CamusDB omite la publicación.
- **El modo estricto necesita un snapshot.** Solo los dos tipos de lectura del
  paso 3 de [El camino de lectura](#the-read-path) tienen un snapshot HLC. Para
  las demás lecturas, `T_cache` no tendría significado, y las comparaciones de
  `LastModified` fallarían. CamusDB no publica la entrada estricta, y devuelve
  filas en vivo.

La validación estricta puede costar tanto como un scan de rango. Úsala cuando
necesites resultados correctos entre varios nodos.

## La huella {#the-fingerprint}

Dos consultas con significados diferentes no deben compartir una entrada.

La huella es un hash de 128 bits que no es criptográfico: XxHash128 sobre una
cadena canónica inyectiva. No es una frontera de seguridad. Solo debe evitar las
colisiones accidentales, y un hash rápido sobre una codificación sin
ambigüedades es suficiente.

La forma canónica tiene seis partes, en este orden.

1. El ID de la base de datos.
2. El nombre de la familia.
3. El ID de la forma de la consulta.
4. Cada parámetro vinculado, ordenado por nombre.
5. Las dependencias de esquema con sus versiones, ordenadas por nombre de tabla.
6. Las opciones de la caché.

La codificación evita dos tipos de ambigüedad.

- Cada valor incluye su tipo. Por ejemplo, el entero `1` y la cadena `'1'`
  tienen codificaciones diferentes.
- Cada valor de longitud variable tiene un prefijo de longitud. Un valor que
  contiene un delimitador no puede parecer un conjunto diferente de valores. Los
  números de punto flotante usan un formato que no depende de la configuración
  regional, y la configuración regional de un nodo no puede cambiar una huella.

El ID de la forma de la consulta es un hash aparte de 64 bits de la estructura
de la consulta, con un placeholder para cada literal. La caché de
planes usa el mismo ID, que identifica como iguales las consultas que solo
difieren en sus constantes. La huella del resultado vuelve a agregar los valores
literales. La caché de planes los ignora a propósito, pero la caché de
resultados debe incluirlos.

## Páginas relacionadas {#related-pages}

- [Caché de resultados de consultas](/docs/query-result-cache)
- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Lecturas históricas](/docs/time-travel-reads)
