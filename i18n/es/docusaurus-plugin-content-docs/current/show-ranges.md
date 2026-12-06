---
sidebar_position: 3.74
translation_source: c51babbb18f7dd7e5751fb50b23538d47eb0835b
---

# SHOW RANGES

`SHOW RANGES` muestra cómo se divide y se ubica el
[espacio de claves](/docs/concepts#key-space) de una tabla o de un índice. El
espacio de claves es el conjunto de claves de almacenamiento que guardan las
filas o las entradas del índice. Usa la sentencia para responder las siguientes
preguntas:

- ¿La tabla está [enrutada por hash o por rangos de claves](/docs/concepts#hash-and-key-range-routing)?
- ¿Se dividió un [rango](/docs/concepts#ranges-and-spans)?
- ¿Qué [partición](/docs/concepts#partition) sirve una hot row o una clave de
  índice caliente?
- ¿El [líder](/docs/concepts#leader) de un rango está en este nodo? El líder es
  el nodo que coordina las escrituras del rango.

Para el costo de una consulta, usa [EXPLAIN](/docs/explain). Para las métricas
del nodo, usa [SHOW ENGINE STATS](/docs/engine-stats). Para listar los líderes y
las réplicas de las particiones desde un nodo, usa
[SHOW PARTITIONS](/docs/sql-inspection#raft-partitions).

Los ejemplos de esta página usan los siguientes datos:

<details>
<summary>Datos de ejemplo para los ejemplos de esta página</summary>

```camussql
CREATE TABLE users (
  id INT64 PRIMARY KEY NOT NULL,
  email STRING NOT NULL,
  name STRING NOT NULL
);
CREATE INDEX by_email ON users (email);
INSERT INTO users (id, email, name) VALUES
  (1000, 'ana@example.com', 'Ana'),
  (1500, 'a@example.com', 'Alex'),
  (2000, 'bo@example.com', 'Bo');
```

</details>

## Ejemplos {#examples}

```camussql
SHOW RANGES FROM TABLE users;
```

```text
┌──────────┬───────────┬─────────┬──────┬───────────┬─────────┬───────────────┬─────────────┬──────────────┬────────────┬─────────────┬─────────────────┬────────────────┬──────────┬───────────┐
│ relation │ key_space │ routing │ span │ start_key │ end_key │ raw_start_key │ raw_end_key │ partition_id │ generation │ leader      │ leader_is_local │ hosted_locally │ replicas │ probe_key │
├──────────┼───────────┼─────────┼──────┼───────────┼─────────┼───────────────┼─────────────┼──────────────┼────────────┼─────────────┼─────────────────┼────────────────┼──────────┼───────────┤
│ users    │ 1Il:1ZI|r │ hash    │ 1    │ null      │ null    │ null          │ null        │ 1            │ 0          │ localhost:0 │ True            │ True           │          │ null      │
└──────────┴───────────┴─────────┴──────┴───────────┴─────────┴───────────────┴─────────────┴──────────────┴────────────┴─────────────┴─────────────────┴────────────────┴──────────┴───────────┘
1 rows in set (00:00:00.0039400)
```

Este nodo usa el enrutamiento por hash, el valor por defecto. El espacio de
claves tiene un span en una partición.

```camussql
SHOW RANGES FROM INDEX users@users_pkey;
SHOW RANGE FROM TABLE users FOR ROW (1500);
SHOW RANGE FROM INDEX users@by_email FOR ROW ('a@example.com');
```

## Cómo se asigna un espacio de claves a los nodos {#how-a-key-space-maps-to-nodes}

Con el [sharding por rangos de claves](/docs/key-range-sharding), un espacio de
claves se puede dividir en varios spans. Cada span es un rango de claves que
sirve una partición. Cada partición tiene un nodo líder. `SHOW RANGES` devuelve
una fila por cada span.

```mermaid
flowchart TD
    KS["espacio de claves de las filas de users"] -->|claves menores que K| S1["span 1<br/>start_key NULL<br/>end_key K"]
    KS -->|claves a partir de K| S2["span 2<br/>start_key K<br/>end_key NULL"]
    S1 --> P1["partition_id 1"]
    S2 --> P2["partition_id 5"]
    P1 --> L1["líder: nodo A"]
    P2 --> L2["líder: nodo B"]
```

Por ejemplo, después de una división del espacio de claves de las filas de
`users`, el resultado tiene dos filas. La siguiente tabla muestra algunas de sus
columnas:

| `span` | `start_key` | `end_key` | `partition_id` | `generation` |
| --- | --- | --- | --- | --- |
| 1 | `NULL` | `6afef0a2d6062834bd492622` | 1 | 2 |
| 2 | `6afef0a2d6062834bd492622` | `NULL` | 5 | 2 |

Una clave de fila se basa en el ID interno de la fila, así que los límites de un
span de tabla son IDs de fila. Los spans de índice tienen límites formados por
los valores del índice.

Un espacio de claves enrutado por hash no se puede dividir. Tiene un span, sus
dos límites son `NULL` y su `generation` es `0`. Con el enrutamiento por hash,
las filas y los índices de una tabla están en la misma partición.

## Columnas del resultado {#result-columns}

| Columna | Tipo | Significado |
| --- | --- | --- |
| `relation` | `STRING` | El nombre de la tabla, o `table@index` para un índice. |
| `key_space` | `STRING` | El prefijo interno del espacio de claves, como `{databaseId}:{tableId}\|r` para las filas de la tabla o `{databaseId}:{tableId}\|i:{indexId}` para un índice. |
| `routing` | `STRING` | `key_range` o `hash`. |
| `span` | `INT64` | La posición del span en el espacio de claves, desde 1. No es un ID de rango estable. |
| `start_key` | `STRING` | El límite inferior decodificado. `NULL` significa que no hay límite. |
| `end_key` | `STRING` | El límite superior decodificado. `NULL` significa que no hay límite. |
| `raw_start_key` | `STRING` | El límite inferior codificado. |
| `raw_end_key` | `STRING` | El límite superior codificado. |
| `partition_id` | `INT64` | La partición que sirve el span. |
| `generation` | `INT64` | La versión del enrutamiento del rango. Aumenta cuando el rango cambia, por ejemplo después de una división. Es `0` para el enrutamiento por hash. |
| `leader` | `STRING` | El endpoint del líder, según lo conoce este nodo. `NULL` significa que es desconocido. |
| `leader_is_local` | `BOOL` | Si este nodo es el líder del span, hasta donde sabe este nodo. |
| `hosted_locally` | `BOOL` | Si este nodo tiene una copia de la partición. |
| `replicas` | `STRING` | Los endpoints de los nodos que tienen una copia ([réplica](/docs/concepts#replica-and-replication-factor)) de la partición, separados por comas. Un valor vacío significa replicación completa: todos los nodos tienen una copia. |
| `probe_key` | `STRING` | La clave que encontró `FOR ROW`. `NULL` en las demás formas. |

Para comparar dos resultados, usa `partition_id`. Una división puede cambiar los
números de `span`.

## FOR ROW {#for-row}

`SHOW RANGE ... FOR ROW` encuentra el span de una clave.

Para un índice, la clave del índice se calcula a partir de los valores que das.
No es necesario que la fila exista. Puedes dar solo las primeras columnas del
índice.

Para una tabla, la fila debe existir. Primero, la clave primaria se resuelve al
ID interno de la fila, y la clave de la fila se forma a partir de ese ID. Si
ninguna fila tiene esa clave primaria, la sentencia devuelve `CADB0405`:

```camussql
SHOW RANGE FROM TABLE users FOR ROW (9999);
```

```text
CamusException (CADB0405): No row in 'users' has that primary key. A table's row key is derived from the stored row id rather than from the primary key, so the row must exist before its span can be named. Ask SHOW RANGE FROM INDEX instead for a key-space question about a key that need not exist.
```

La búsqueda no toma locks. En una transacción serializable, no se agrega al
conjunto de lectura de la transacción.

## Destinos {#targets}

- `FROM TABLE t` muestra el espacio de claves de las filas de la tabla.
- `FROM INDEX t@i` muestra el espacio de claves de un índice secundario.
- `t@~pk` nombra el índice primario. Los alias `t@t_pkey` y `t@primary` también
  funcionan, si ningún índice real tiene ese nombre.
- Una vista no guarda filas, y devuelve `CADB0523`. Usa las tablas que lee la
  vista. Una vista materializada guarda filas, y tiene rangos como una tabla.

## Salida local del nodo {#node-local-output}

El resultado muestra el enrutamiento tal como lo conoce este nodo. Un nodo que
está atrasado puede mostrar una `generation` más antigua que otro nodo. El líder
es solo un hint. Una consulta encuentra el líder actual cuando se ejecuta.

## Permisos {#permissions}

`SHOW RANGES` necesita `SELECT` sobre la tabla. No se requiere un superusuario.
Los límites decodificados pueden contener valores de los datos. Por esta razón,
la sentencia necesita el mismo privilegio que una lectura de la tabla.

## Páginas relacionadas {#related-pages}

- [Sharding por rangos de claves](/docs/key-range-sharding)
- [EXPLAIN](/docs/explain)
- [Estadísticas del motor](/docs/engine-stats)
