---
sidebar_position: 3.8
translation_source: d0660d7eb7cef3871a435d8f2df1b6c74fc57675
---

# Recomendaciones de enrutamiento de SQL

En un clúster, un nodo que recibe una sentencia para datos que
[lidera](/docs/concepts#leader) otro nodo reenvía la sentencia a ese nodo. Esto
agrega un salto de red a la solicitud. Con las recomendaciones de enrutamiento,
la respuesta le dice al cliente qué nodo lidera los datos de la sentencia.
Entonces, el cliente puede enviar las ejecuciones posteriores de la misma
sentencia directamente a ese nodo. Las recomendaciones solo cambian adónde envía
el cliente una solicitud. Los resultados y las reglas de las transacciones son
los mismos.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N1 as Nodo 1
    participant N2 as Nodo 2 (lidera la tabla)
    C->>N1: Sentencia, pide metadatos de enrutamiento
    N1->>N2: Reenvía (salto extra)
    N2-->>N1: Resultado
    N1-->>C: Resultado y recomendación prefer con preferredNodeId
    Note over C,N1: Asigna preferredNodeId al Nodo 2 con el mapa del cliente
    C->>N2: La misma sentencia
    N2-->>C: Resultado, sin reenvío
    Note over C,N2: Reutiliza la ruta hasta que la recomendación expira
```

El [driver de .NET](/docs/dotnet-driver#learned-routing) y el
[conector de TypeScript](/docs/typescript-connector) usan las recomendaciones de
enrutamiento para el enrutamiento aprendido. Necesitas el resto de esta página
si escribes tu propio cliente, o si quieres saber por qué una respuesta no tiene
recomendación.

## Cuándo aparecen las recomendaciones {#when-advice-appears}

Una respuesta exitosa tiene una recomendación si se cumple todo lo siguiente:

- El nodo está en modo clúster. Un nodo standalone no envía recomendaciones.
- `sql_routing_advice_enabled` es `true`, el valor por defecto.
- La solicitud pide la versión 1 de los metadatos. En gRPC, define
  `SqlRequest.routing_accept_version = 1`. En la API HTTP, define
  `routingAcceptVersion: 1` en `/execute-sql-query` o
  `/execute-sql-non-query`.
- La sentencia usa una tabla, y el nodo conoce el líder de sus datos.

Una solicitud que no pide recomendaciones recibe la respuesta habitual. Por
ejemplo, la siguiente solicitud pide una recomendación:

```json
{
  "databaseName": "shop",
  "sql": "SELECT name FROM robots WHERE id = 1",
  "routingAcceptVersion": 1
}
```

La respuesta tiene un objeto `routing` junto a las filas:

```json
{
  "status": "ok",
  "routing": {
    "version": 1,
    "disposition": "prefer",
    "preferredNodeId": "localhost:7072",
    "reuseScope": "statementParametersIndependent",
    "dependencyToken": "C6F927DE2F723127A4C6F201",
    "maxAgeMs": 5000,
    "provenance": "placementHint",
    "reason": "singleTableHash"
  }
}
```

En gRPC, la recomendación es el campo `routing` de la respuesta. Una consulta en
streaming envía un mensaje `RoutingAdvice` después de las filas.

## Sentencias elegibles {#eligible-statements}

Una respuesta nombra un nodo si la sentencia usa una tabla base, y todos los
espacios de claves de esa tabla están en una partición. Con el
[enrutamiento por hash](/docs/concepts#hash-and-key-range-routing), el valor por
defecto, esto se cumple para cada tabla. Una tabla con sharding por rangos de
claves es elegible hasta la primera división de uno de sus espacios de claves.

El caso principal es una lectura o una escritura simple de una tabla. La ruta es
una propiedad de la tabla. Esto significa que una búsqueda que no encuentra
ninguna fila, o una escritura que no cambia ninguna fila, también recibe una
recomendación. El servidor decide la elegibilidad después de resolver los
nombres de la sentencia.

Otras sentencias reciben una recomendación `clear`, o ninguna recomendación:

| Sentencia | Recomendación |
| --- | --- |
| Joins, subconsultas y tablas derivadas | `clear`, motivo `ineligible` |
| Vistas y vistas materializadas | `clear`, motivo `ineligible` |
| Lecturas históricas, como `AS OF SYSTEM TIME '-1s'` | `clear`, motivo `ineligible` |
| Sentencias en una rama de base de datos | `clear`, motivo `ineligible` |
| Una tabla con sharding por rangos de claves después de una división | `clear`, motivo `ineligible` |
| Consultas con un [hint de caché](/docs/query-result-cache), como `{cache=name}` | `clear`, motivo `cacheAffinity` |
| Sentencias sin tabla, como `SHOW TABLES` y `SELECT 1` | Sin objeto `routing` |

## Metadatos {#metadata}

| Campo | Significado |
| --- | --- |
| `version` | Siempre `1`. Ignora las recomendaciones con una versión que no conoces. |
| `disposition` | `prefer`: envía las ejecuciones posteriores de esta sentencia a `preferredNodeId`. `clear`: olvida la ruta que aprendiste para esta sentencia. |
| `preferredNodeId` | Una identidad de nodo opaca. No es una dirección a la que conectarse. Asígnala a un endpoint en la configuración de tu cliente, e ignórala si tu mapa no la tiene. En la versión actual, la identidad es el host y el puerto de Raft del nodo. |
| `reuseScope` | `statementParametersIndependent`: la ruta es válida para todos los valores de los parámetros de la sentencia. |
| `dependencyToken` | Un valor opaco que cambia cuando cambian las dependencias de la sentencia, por ejemplo después de un cambio de esquema o de un `TRUNCATE`. No se puede ordenar. |
| `maxAgeMs` | El tiempo máximo para reutilizar la ruta, medido desde que la recibes. Una recomendación `clear` tiene `0`. |
| `provenance` | `placementHint`: la recomendación viene de lo que este nodo sabe sobre la ubicación. No prueba qué nodo ejecutó la sentencia. |
| `reason` | `singleTableHash`, `singleRangeTable`, `ineligible`, `placementUnknown` o `cacheAffinity`. |

Una recomendación puede estar desactualizada, por ejemplo después de un cambio
de líder. Una solicitud al líder anterior se reenvía, y el resultado es
correcto. Si el servidor no puede construir la recomendación después de que una
sentencia tiene éxito, la respuesta no tiene recomendación. El resultado de la
sentencia es el mismo.

## Transacciones {#transactions}

Las sentencias de una transacción explícita también pueden recibir
recomendaciones. Sin embargo, una recomendación no mueve una transacción en
curso. La transacción se ejecuta en el endpoint donde empezó, hasta que termina.
Una recomendación que aprendes en una transacción es útil para una transacción
posterior o para una sentencia en autocommit.

Cuando el enrutamiento aprendido está activado, el driver de .NET y el conector
de TypeScript pueden diferir `BEGIN` hasta la primera sentencia. Entonces, la
transacción empieza en el nodo que lidera los datos de esa sentencia. Para más
información, consulta [Driver de .NET](/docs/dotnet-driver#learned-routing) y
[Conector de TypeScript](/docs/typescript-connector#transport-and-routing).

Con el enrutamiento por rangos de claves, el coordinador de una transacción
diferida queda fijado a la partición de las filas de la primera tabla, mientras
esas filas son un solo rango. Una división durante la transacción puede agregar
reenvíos, pero los resultados son correctos. Una tabla cuyas filas ya están
divididas recibe un coordinador que no está fijado. Las sentencias en autocommit
no se fijan.

## Configuración {#configuration}

```yaml
sql_routing_advice_enabled: true
sql_routing_advice_ttl_ms: 5000
```

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `sql_routing_advice_enabled` | `true` | Envía recomendaciones de enrutamiento. Defínelo como `false` para desactivar las recomendaciones en el nodo. |
| `sql_routing_advice_ttl_ms` | `5000` | El valor de `maxAgeMs` en las recomendaciones. El rango válido es de `1` a `600000`. |

Los dos ajustes son ajustes de nodo, y un cambio necesita un reinicio.
