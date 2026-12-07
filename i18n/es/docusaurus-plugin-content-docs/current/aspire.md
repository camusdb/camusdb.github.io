---
sidebar_position: 7.3
translation_source: d755ff10380fef95b4353e9a25c4a23fb6a03d51
---

# .NET Aspire

Las integraciones de [Aspire](https://aspire.dev/) de CamusDB ejecutan una base
de datos junto a tus servicios, y pasan sus datos de conexión a través del
modelo de aplicación. El AppHost inicia un contenedor standalone o un clúster
local de CamusDB, y crea las bases de datos que declaras. Las integraciones de
servicio registran el driver de .NET o un contexto de EF Core, con
comprobaciones de salud y telemetría.

Con estos paquetes, tu aplicación local tiene una configuración de base de datos
repetible. No necesitas coordinar a mano los puertos ni el orden de inicio. El
código fuente y los ejemplos listos para ejecutar están en
[camusdb-aspire](https://github.com/camusdb/camusdb-aspire).

## Elige un paquete {#choose-a-package}

| Paquete | Dónde instalarlo | Propósito | Frameworks de destino |
| --- | --- | --- | --- |
| `CamusDB.Aspire.Hosting` | AppHost | Inicia un servidor standalone o un clúster. Crea bases de datos, y proporciona cadenas de conexión. | .NET 8 |
| `CamusDB.Aspire.Client` | Servicio | Registra conexiones de ADO.NET, con comprobaciones de salud y telemetría. | .NET 8, 9, 10 |
| `CamusDB.Aspire.EntityFrameworkCore` | Servicio | Registra un contexto de EF Core que usa un pool, con reintentos y comprobaciones de salud. | .NET 10 |

Los paquetes (versión 0.19.0) usan Aspire 13.6.5 y las bibliotecas de cliente de
CamusDB 0.19.5 o posteriores. Aspire 13.6.4 y las versiones anteriores tienen
avisos de seguridad conocidos, altos y críticos. La versión 0.17.0 y las
versiones anteriores de los paquetes requieren Aspire 13.6.4, así que usa la
versión 0.19.0 o posterior. Usa `Aspire.AppHost.Sdk` 13.6.5 o posterior en tu
AppHost. Los ejemplos de AppHost necesitan el SDK de .NET 10 y un runtime de
contenedores. El paquete de hosting usa por defecto la imagen del servidor
`docker.io/camusdb/camusdb:0.19.0`. Para usar otra imagen, define la etiqueta de
la imagen, como se muestra en
[Autenticación y opciones del servidor](#authentication-and-server-options).

## Agrega CamusDB al AppHost {#add-camusdb-to-the-apphost}

Instala el paquete en tu proyecto AppHost:

```bash
dotnet add package CamusDB.Aspire.Hosting
```

En `AppHost.cs`, declara el servidor y la base de datos. Después haz referencia
a la base de datos desde tu servicio:

```csharp
using Aspire.Hosting;

var builder = DistributedApplication.CreateBuilder(args);

var camus = builder.AddCamusDB("camus")
    .WithDataVolume();
var appDb = camus.AddDatabase("appdb");

builder.AddProject<Projects.ApiService>("api")
    .WithReference(appDb)
    .WaitFor(appDb);

builder.Build().Run();
```

Reemplaza `Projects.ApiService` con el tipo de proyecto generado de tu servicio.
Con `WithDataVolume()`, los archivos de la base de datos están en un volumen con
nombre, y se conservan cuando el contenedor se vuelve a crear. Para un
contenedor desechable, omítelo. Para guardar los datos en una carpeta del host,
usa `WithDataBindMount(path)`.

Para un servidor standalone, el AppHost comprueba el endpoint HTTP `/health`.
Después crea cada base de datos de `AddDatabase` si no existe. Un recurso de
base de datos pasa a estar sano después de que se crea la base de datos. Esto
significa que `WaitFor(appDb)` espera a la base de datos, y que
`WithReference(appDb)` proporciona la cadena de conexión del servicio.

```mermaid
flowchart TD
    A["El AppHost inicia CamusDB"] --> H["La comprobación de salud HTTP del servidor tiene éxito"]
    H --> D["Crea la base de datos si no existe"]
    D --> R["El recurso de base de datos pasa a estar sano"]
    R --> S["Inicia el servicio que espera a la base de datos"]
    D -.-> C["Cadena de conexión de la base de datos"]
    C -.-> S
```

El AppHost solo crea la base de datos. Administra las tablas y las migraciones a
través de tu aplicación o de tu flujo de trabajo de migraciones.

## Ejecuta un clúster local {#run-a-local-cluster}

Usa `AddCamusDBCluster` para desarrollar contra la replicación y para probar
fallos de nodos. No necesitas configurar pares ni exportar certificados. El
valor por defecto es de tres nodos. Reemplaza el recurso standalone en tu
AppHost con:

```csharp
var camus = builder.AddCamusDBCluster("camus", nodes: 3)
    .WithDataVolume();
var appDb = camus.AddDatabase("appdb");

builder.AddProject<Projects.ApiService>("api")
    .WithReference(appDb)
    .WaitFor(appDb);
```

El dashboard muestra un recurso de clúster y tres contenedores de nodos, de
`camus-1` a `camus-3`. Cada nodo recibe un volumen de datos separado. Con
`WithDataBindMount(path)`, cada nodo usa una subcarpeta, como `path/camus-1`.

El AppHost genera una CA del clúster y certificados de nodos en cada ejecución.
Raft usa TLS en la red de contenedores, y su puerto no se publica en el host.
Los endpoints HTTP y gRPC de los clientes van sin cifrar. Esto significa que la
configuración es solo para el desarrollo local. Cuando tu máquina se detiene,
todos los nodos se detienen.

### Estado listo y conexiones {#readiness-and-connections}

Cada nodo comprueba `/v1/cluster/health`. En el primer inicio, todos los nodos
deben estar sanos antes de que el AppHost cree las bases de datos e inicie los
servicios que las esperan. Después del inicio, el recurso de clúster está sano
mientras una mayoría de los nodos está sana. Esto significa que los servicios
dependientes pueden reiniciarse mientras uno de los tres nodos está caído. La
descripción del estado de salud muestra la cantidad. Si no hay una mayoría, el
recurso no está sano. Después de que todos los nodos se detienen, el inicio
vuelve a necesitar todos los nodos.

La cadena de conexión de una base de datos lista el endpoint de cada nodo. El
cliente de .NET rota las solicitudes entre los miembros del pool, y omite
durante 30 segundos un nodo que no responde. La solicitud que encuentra el fallo
puede fallar. La rotación de endpoints no la envía otra vez. Sigue las
[reglas de reintento del driver](/docs/dotnet-driver) para tu operación. Con
gRPC, `BackupEndpoint` apunta al endpoint HTTP del primer nodo.

`WithProtocol(CamusDBProtocol.Grpc)` y `WithAuthentication()` también funcionan
en los clústeres. Con la autenticación, los nodos comparten la clave de los
tokens y el secreto de los nodos, y los pares de Raft usan TLS mutuo. Las
propiedades de conexión de un clúster tienen listas de endpoints en `Uri` y
`GrpcUri`, y `Database` para un recurso de base de datos. Un clúster no tiene
propiedades de un solo endpoint, como `Host`.

### Configura todos los nodos {#configure-all-the-nodes}

Para aplicar ajustes comunes de la imagen o del entorno, usa `ConfigureNodes`:

```csharp
builder.AddCamusDBCluster("camus", nodes: 3)
    .ConfigureNodes(node => node
        .WithImageTag("0.19.0")
        .WithEnvironment("CAMUS_INITIAL_PARTITIONS", "8"));
```

Usa la misma imagen y los mismos ajustes en todos los nodos. Los nodos usan por
defecto el perfil de memoria `dev`. Para cambiarlo, define
`CAMUS_MEMORY_PROFILE`. Deberías usar un número impar de nodos: tres nodos
toleran un nodo no disponible, y cinco toleran dos. `nodes: 1` usa el modo
clúster, pero no tiene redundancia. Consulta
[Amplía un clúster de un nodo](/docs/growing-a-one-node-cluster).

## Registra el cliente de ADO.NET {#register-the-adonet-client}

Instala el paquete en el proyecto del servicio:

```bash
dotnet add package CamusDB.Aspire.Client
```

Registra el mismo nombre de conexión que en `AddDatabase`:

```csharp
using CamusDB.Client;
using Microsoft.Extensions.Hosting;

var builder = WebApplication.CreateBuilder(args);
builder.AddCamusDBClient("appdb");

var app = builder.Build();

app.MapGet("/database-status", async (CamusConnection connection) =>
{
    await connection.OpenAsync();
    await using CamusCommand command = connection.CreateCamusCommand(
        "SELECT 'ready' AS status");
    return (string?)await command.ExecuteScalarAsync();
});

app.Run();
```

La integración registra un `CamusConnectionStringBuilder` singleton, que
comparte el estado de salud de los endpoints y el estado de los tokens de
acceso, y una `CamusConnection` transient. Abre una conexión inyectada antes de
ejecutar comandos. Para el resto de la API del driver, consulta el
[driver de .NET](/docs/dotnet-driver).

### Varias bases de datos {#multiple-databases}

En el AppHost, haz referencia a cada recurso de base de datos desde el servicio.
Después usa registros con clave (*keyed*) para elegir una conexión:

```csharp
builder.AddKeyedCamusDBClient("orders");
builder.AddKeyedCamusDBClient("users");
```

Por ejemplo, en un endpoint, resuelve la conexión de pedidos con
`[FromKeyedServices("orders")] CamusConnection connection`. El atributo está en
`Microsoft.Extensions.DependencyInjection`.

## Registra un contexto de EF Core {#register-an-ef-core-context}

Instala el paquete en el proyecto del servicio:

```bash
dotnet add package CamusDB.Aspire.EntityFrameworkCore
```

Cuando el servicio usa EF Core, registra tu contexto en lugar del cliente de
ADO.NET:

```csharp
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Hosting;

var builder = WebApplication.CreateBuilder(args);
builder.AddCamusDBDbContext<AppDbContext>("appdb");

var app = builder.Build();
app.Run();

public sealed class AppDbContext(DbContextOptions<AppDbContext> options)
    : DbContext(options)
{
}
```

La integración llama a `AddDbContextPool` y a `UseCamusDB`. Tu contexto debe
aceptar `DbContextOptions<AppDbContext>` en su constructor. Los reintentos de
los fallos transitorios están activados por defecto, a través de
`EnableRetryOnFailure()`. Para personalizar el registro, pasa
`configureSettings` o `configureDbContextOptions`:

```csharp
builder.AddCamusDBDbContext<AppDbContext>("appdb",
    configureSettings: settings => settings.DisableRetry = true);
```

Para el mapeo de entidades y las migraciones, consulta el
[proveedor de EF Core](/docs/ef-core).

## Cadenas de conexión y protocolos {#connection-strings-and-protocols}

El AppHost expone `http` en el puerto 5095 del contenedor y `grpc` en el 5096.
Los puertos del host se asignan de forma dinámica, salvo que pases `httpPort` y
`grpcPort` a `AddCamusDB`.

Para abrir una conexión del driver, haz referencia a un **recurso de base de
datos**, como `appDb`. La cadena de conexión de un recurso de servidor no tiene una clave
`Database`, y `CamusConnection` necesita una.

HTTP es el valor por defecto. Para usar gRPC, configura el servidor antes de
construir la aplicación:

```csharp
using Aspire.Hosting.ApplicationModel;

var camus = builder.AddCamusDB("camus")
    .WithProtocol(CamusDBProtocol.Grpc);
var appDb = camus.AddDatabase("appdb");
```

La cadena de conexión selecciona entonces el endpoint gRPC y define
`Protocol=grpc`. También tiene el endpoint HTTP como `BackupEndpoint`, para la
API REST de backups. El endpoint gRPC usa HTTP/2 sin cifrar.

Los recursos standalone también exponen las propiedades de conexión como
variables de entorno, por ejemplo `Host` como `APPDB_HOST`:

| Propiedad | Valor |
| --- | --- |
| `Host`, `Port`, `GrpcPort` | El host y los puertos HTTP y gRPC. |
| `Uri`, `GrpcUri` | Los endpoints HTTP y gRPC. |
| `Database` | La base de datos, para un recurso de base de datos. |
| `Username`, `Password` | Las credenciales, con la autenticación. |

## Autenticación y opciones del servidor {#authentication-and-server-options}

La autenticación está desactivada por defecto. Para activarla, pasa un parámetro
secreto:

```csharp
var password = builder.AddParameter("camus-password", secret: true);
var camus = builder.AddCamusDB("camus")
    .WithAuthentication(password: password)
    .WithDataVolume();
```

El usuario de bootstrap por defecto es `admin`. Si llamas a
`WithAuthentication()` y no pasas un parámetro de contraseña, se genera una
contraseña. La integración también genera la clave de los tokens de acceso, y
agrega las credenciales a las cadenas de conexión.

Esta configuración de autenticación es para el desarrollo local. El contenedor
sirve HTTP sin cifrar, y se inicia con `--require-tls-when-auth-enabled=false`.
Los clientes reciben `AllowInsecureCredentials=true`. La contraseña no puede
contener una comilla simple (`'`).

Las credenciales de bootstrap se aplican si el catálogo de usuarios del servidor
está vacío. Si cambias el parámetro de contraseña, una cuenta existente en un
volumen de datos persistente no cambia. Administra esa cuenta con la
[autenticación de SQL](/docs/sql-authentication).

Las opciones estándar de contenedores de Aspire seleccionan una etiqueta de
imagen y definen las variables de entorno del servidor:

```csharp
builder.AddCamusDB("camus")
    .WithImageTag("0.19.0")
    .WithEnvironment("CAMUS_LOG_LEVEL", "Debug")
    .WithEnvironment("CAMUS_INITIAL_PARTITIONS", "8");
```

## Configuración del cliente y observabilidad {#client-configuration-and-observability}

Las dos integraciones de servicio leen `ConnectionStrings:{connectionName}`, que
`WithReference` proporciona normalmente. Para ejecutar un servicio sin AppHost,
también puedes definir un `ConnectionString` en sus secciones de ajustes.

Los ajustes se aplican en este orden, y los valores posteriores tienen
prioridad:

1. La sección compartida: `Aspire:CamusDB:Client` o
   `Aspire:CamusDB:EntityFrameworkCore`.
2. La sección con nombre: `Aspire:CamusDB:Client:{name}` para un cliente con
   clave, o `Aspire:CamusDB:EntityFrameworkCore:{context type name}` para EF
   Core.
3. `ConnectionStrings:{connectionName}` para la cadena de conexión.
4. El callback `configureSettings`.

Por ejemplo, para desactivar las trazas de la integración del cliente:

```json
{
  "Aspire": {
    "CamusDB": {
      "Client": {
        "DisableTracing": true
      }
    }
  }
}
```

Todos los flags de desactivación son `false` por defecto:

| Ajuste | Qué hace la funcionalidad cuando está activada |
| --- | --- |
| `DisableHealthChecks` | Cliente: un ping al servidor llamado `CamusDB` o `CamusDB_{name}`. EF Core: una comprobación `CanConnectAsync` con el nombre del tipo del contexto. |
| `DisableTracing` | Registra la fuente de actividad `CamusDB.Client`. |
| `DisableMetrics` | Registra el medidor (*meter*) `CamusDB.Client`. EF Core también registra `Microsoft.EntityFrameworkCore`. |
| `DisableRetry` | Solo EF Core: los reintentos del proveedor para los fallos transitorios. |

Configura los endpoints de salud y los exportadores de OpenTelemetry en tu
servicio, normalmente a través de los service defaults de Aspire. La integración
no expone un endpoint de salud ni configura un exportador.

## Ejecuta la aplicación de ejemplo {#run-the-sample-application}

El directorio `playground` del repositorio tiene un AppHost y una API mínima con
`GET /todos` y `POST /todos`:

```bash
git clone https://github.com/camusdb/camusdb-aspire.git
cd camusdb-aspire
dotnet run --project playground/CamusDB.AppHost
```

El playground tiene las siguientes opciones:

| Opción | Efecto |
| --- | --- |
| `Playground:Authentication` | Activa la autenticación. |
| `Playground:Grpc` | Usa gRPC. |
| `Playground:Ephemeral` | Omite los volúmenes de datos. |
| `Playground:ClusterNodes` | El número de nodos. `0`, el valor por defecto, es el modo standalone. Defínelo como `3` para un clúster. |

```bash
dotnet run --project playground/CamusDB.AppHost -- --Playground:Authentication=true
dotnet run --project playground/CamusDB.AppHost -- --Playground:ClusterNodes=3
```

### Prueba el ejemplo Notes de tres nodos {#try-the-three-node-notes-example}

El repositorio también tiene un
[ejemplo de clúster](https://github.com/camusdb/camusdb-aspire/tree/main/examples/ClusterExample)
con una página que agrega notas y lee la cantidad de notas a través de cada
nodo. Con Docker y el SDK de .NET 10 instalados, ejecuta esto desde la raíz del
repositorio:

```bash
dotnet run --project examples/ClusterExample/ClusterExample.AppHost
```

En el dashboard de Aspire, espera a que los recursos estén sanos, y abre la URL
**Notes** de la API. Detén `camus-3`, y agrega una nota en la página recargada.
Dos nodos son una mayoría. Reinicia el nodo para ver cómo se pone al día. Si
detienes un segundo nodo, el clúster pierde su mayoría y deja de estar sano.

El ejemplo guarda sus datos en tres volúmenes, que se conservan entre
ejecuciones. Antes de ejecutarlo otra vez, detén el AppHost y espera a que
terminen sus contenedores. De lo contrario, dos contenedores pueden intentar
abrir los datos del mismo nodo.
