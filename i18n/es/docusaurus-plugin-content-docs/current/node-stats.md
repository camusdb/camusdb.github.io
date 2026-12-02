---
sidebar_position: 3.65
translation_source: 4f83e8b42310a6f8829091fb17931a826e30ecc0
---

# Estadísticas de recursos del nodo

La llamada de estadísticas del nodo devuelve el uso de disco, CPU y memoria de
un nodo. Úsala para alertar antes de que el volumen de datos de un nodo se llene
demasiado. Cuando el espacio libre baja de la marca de agua de escritura, las
escrituras en ese nodo fallan.

- REST: `GET /v1/admin/stats`
- gRPC: `CamusSql.GetNodeStats`

La llamada devuelve las estadísticas del nodo que la recibe. Para monitorear un
clúster, llama a cada nodo. La llamada lee muestras en caché, y no hace un scan
de la base de datos.

## Autorización {#authorization}

Con la autenticación desactivada, cualquier cliente que pueda llegar al endpoint
puede llamarlo. Con la autenticación activada, quien llama debe ser superusuario
o tener el privilegio global `MONITOR`.

```camussql
CREATE USER monitoring IDENTIFIED BY 'use-a-secret';
GRANT MONITOR ON *.* TO monitoring;
```

Solo puedes otorgar `MONITOR` `ON *.*`. Otro destino devuelve `CADB0515`.
`ALL PRIVILEGES` no incluye `MONITOR`, y `MONITOR` no da acceso a los datos de
la aplicación. Una cuenta que solo tiene `MONITOR` no ve ninguna base de datos
en `SHOW DATABASES`.

| Quien llama | HTTP | gRPC |
| --- | --- | --- |
| Una solicitud que no tiene un token válido | `401`, `CADB0516 AuthenticationFailed` | `UNAUTHENTICATED` |
| Un usuario que no es superusuario y no tiene `MONITOR` | `403`, `CADB0517 InsufficientPrivilege` | `PERMISSION_DENIED` |

## Llama al endpoint {#call-the-endpoint}

```bash
curl -s \
  -H "Authorization: Bearer $TOKEN" \
  https://db1.example.com:7141/v1/admin/stats
```

El driver de .NET tiene la misma llamada para las conexiones REST y gRPC.

```csharp
CamusNodeStats stats = await connection.GetNodeStatsAsync();
CamusDiskVolumeStats? data = stats.DataVolume;

if (data is { BelowWatermark: true })
    Console.WriteLine("This node is refusing new writes");
```

`GetNodeStatsAsync()` llama al siguiente endpoint en la rotación de la
conexión. Para llamar a un nodo específico, usa `GetNodeStatsAsync(endpoint)`.
El endpoint debe ser una de las entradas de `Endpoint` en la cadena de conexión.

## Datos devueltos {#returned-data}

La respuesta REST usa nombres de campo en camelCase. gRPC usa los campos de
protobuf equivalentes en snake_case.

### Identidad del nodo {#node-identity}

| Campo | Significado |
| --- | --- |
| `nodeId` | El ID del nodo en el clúster. Puede estar vacío en las primeras etapas del inicio. |
| `endpoint` | La dirección interna del nodo en el clúster. |
| `version` | La versión del servidor y el commit del build, por ejemplo `0.18.4+f45cffac...`. |
| `clusterMode` | `true` en modo clúster. |
| `uptimeSeconds` | Los segundos desde que se inició el proceso. |
| `sampledAtUnixMs` | El momento en que se construyó la respuesta. |

### Volúmenes de disco {#disk-volumes}

La primera entrada de `disks` tiene el rol `data`. Se agrega una segunda entrada
con el rol `wal` cuando el directorio del
[write-ahead log](/docs/concepts#wal) (WAL) está en otro volumen.

| Campo | Significado |
| --- | --- |
| `role` | `data` o `wal`. |
| `path` | El directorio que se mide. |
| `mountPoint` | El punto de montaje del volumen. |
| `totalBytes` | El tamaño del volumen. |
| `freeBytes` | El espacio libre del volumen. |
| `availableBytes` | El espacio libre que puede usar el proceso de CamusDB. |
| `usedBytes` | El espacio usado del volumen. |
| `minFreeDiskBytes` | La marca de agua de escritura (`min_free_disk_bytes`). |
| `belowWatermark` | `true` cuando las nuevas escrituras en este nodo fallan por falta de espacio. |
| `engineBytes` | El tamaño de los archivos del motor de almacenamiento. En la entrada `data`, incluye el WAL cuando el WAL está en el mismo volumen. |

`belowWatermark` usa la misma lectura del disco que la comprobación de
escritura. Mientras su valor es `true`, una sentencia DML devuelve
`CADB0536 InsufficientDiskSpace`. Esto incluye `DELETE`. Las lecturas y el DDL
funcionan, por ejemplo `DROP TABLE` y `TRUNCATE TABLE`.
`CREATE TABLE ... AS SELECT` escribe filas, y devuelve `CADB0536`. Deberías
alertar antes de ese punto, por ejemplo cuando `availableBytes` baja de unas
cuantas veces `minFreeDiskBytes`. Para el ajuste, consulta
[`min_free_disk_bytes`](/docs/settings-reference).

La comprobación de escritura solo vigila el volumen de datos. En la entrada
`wal`, `minFreeDiskBytes` es `0` y `belowWatermark` es `false`. Si el WAL está
en un volumen separado, pon una alerta sobre su `availableBytes`.

### CPU {#cpu}

| Campo | Significado |
| --- | --- |
| `processCpuPercent` | El uso de CPU del proceso, como porcentaje de todos los procesadores del nodo. |
| `processCpuWindowMs` | La ventana de tiempo de `processCpuPercent`. Es de 60 segundos, y más corta en el primer minuto después del inicio. |
| `processorCount` | Los procesadores que puede usar .NET. Se aplica el límite de CPU del contenedor. |
| `loadAverage1m`, `loadAverage5m`, `loadAverage15m` | Las cargas promedio del host. Están disponibles en Linux y macOS. |

### Memoria {#memory}

| Campo | Significado |
| --- | --- |
| `processWorkingSetBytes` | La memoria residente del proceso de CamusDB. |
| `gcHeapBytes` | El tamaño del heap administrado. |
| `gcCommittedBytes` | La memoria que el garbage collector tiene comprometida. |
| `gcMemoryLimitBytes` | El límite del heap administrado. `0` significa que no hay un límite definido. |
| `hostTotalBytes`, `hostAvailableBytes` | La memoria del nodo. Se aplica el límite de cgroup de Linux. |

## Valores faltantes y antigüedad de las muestras {#missing-values-and-sample-age}

Un valor que el nodo no puede leer es `-1`. Esto significa que puedes distinguir
un valor faltante de un `0` real. Cada entrada del array `errors` tiene un
`field`, como `cpu.load_average_1m`, y un `message` con el motivo. Un probe que
falla no hace fallar la respuesta.

| Valores | Antigüedad |
| --- | --- |
| Espacio en disco y `belowWatermark` | Como máximo 2 segundos |
| CPU, cargas promedio y memoria del host | Como máximo 5 segundos |
| `engineBytes` y `mountPoint` | Como máximo 60 segundos |
| `processWorkingSetBytes`, `gcHeapBytes`, `gcCommittedBytes` | Se leen en el momento de la llamada |

## Páginas relacionadas {#related-pages}

- [Autenticación y autorización](/docs/sql-authentication)
- [API gRPC](/docs/grpc-api)
- [Driver de .NET](/docs/dotnet-driver)
- [Dashboard del operador](/docs/operator-dashboard)
- [Spill a disco](/docs/spill-to-disk)
