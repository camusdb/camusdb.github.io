---
sidebar_position: 7.25
translation_source: 5146897dba16e2d41cbe492c767268c029a30884
---

# Testcontainers

Los paquetes de [Testcontainers](https://testcontainers.com/) de CamusDB te
permiten probar consultas y código de aplicación contra un servidor de base de
datos temporal. Una prueba inicia un servidor standalone de CamusDB en Docker, y
el contenedor se elimina cuando termina la prueba o el fixture. Esto significa
que no necesitas una instancia de prueba compartida.

Usa un contenedor para cada prueba para lograr aislamiento, o comparte uno
mediante un fixture de xUnit para reducir el tiempo de inicio. Ten en cuenta que
las pruebas que comparten un fixture también comparten sus datos. Cuando las
pruebas deben ser independientes, restablece los datos o usa una base de datos
distinta para cada clase de prueba.

## Elige un paquete {#choose-a-package}

Los paquetes admiten .NET 8 y versiones posteriores. Necesitas un host de Docker
que Testcontainers pueda encontrar, en tu máquina o en CI.

| Paquete | Uso |
| --- | --- |
| `CamusDB.Testcontainers` | `CamusDbBuilder` y `CamusDbContainer`, para cualquier framework de pruebas. |
| `CamusDB.Testcontainers.Xunit` | `CamusDbFixture` y `CamusDbAdoNetFixture` para xUnit.net v2. |
| `CamusDB.Testcontainers.XunitV3` | Los mismos fixtures para xUnit.net v3. |

Instala el paquete de fixtures que corresponde a tu versión de xUnit. Los dos
paquetes de fixtures usan el espacio de nombres `CamusDB.Testcontainers.Xunit`,
e incluyen el paquete base como dependencia.

Los paquetes (versión 0.18.0) inician por defecto la imagen del servidor
`camusdb/camusdb:0.19.0`. Para usar otra imagen del servidor, pasa la imagen al
builder, como se muestra en [Configura el servidor](#configure-the-server).

El código fuente y las pruebas de integración están en
[camusdb-testcontainers](https://github.com/camusdb/camusdb-testcontainers).

## Inicia una base de datos de prueba {#start-a-test-database}

```bash
dotnet add package CamusDB.Testcontainers
```

Este ejemplo crea una base de datos `shop` con una tabla `products`. Inserta un
producto y lo vuelve a leer con los helpers de HTTP del contenedor.

```csharp
using CamusDB.Testcontainers;

await using CamusDbContainer database = new CamusDbBuilder().Build();
await database.StartAsync();

await database.CreateDatabaseAsync("shop");
await database.ExecuteDdlAsync("shop",
    "CREATE TABLE products (id INT64 PRIMARY KEY NOT NULL, name STRING NOT NULL)");
await database.ExecuteNonQueryAsync("shop",
    "INSERT INTO products (id, name) VALUES (1, 'kettle')");

string json = await database.ExecuteQueryAsync("shop",
    "SELECT name FROM products WHERE id = 1");
```

`await using` libera el contenedor al final del ámbito. `StartAsync` termina
cuando el servidor puede ejecutar sentencias. Por defecto, espera hasta que una
sentencia `SHOW DATABASES` se ejecute con éxito, o hasta que un inicio de sesión
tenga éxito si la autenticación está activada.

Si agregas tu propia estrategia de espera, esta reemplaza a la estrategia por
defecto. No uses solo `/health` como condición. El listener HTTP responde a
`/health` antes de que el almacenamiento esté listo.

### Helpers de HTTP {#http-helpers}

El contenedor tiene helpers que envían SQL a través de la API HTTP. No necesitan
un driver.

| Método | Propósito |
| --- | --- |
| `CreateDatabaseAsync(name)` | Crea una base de datos si no existe. No devuelve un cuerpo de respuesta. |
| `ExecuteDdlAsync(database, sql)` | Envía un cambio de esquema, como `CREATE TABLE`. |
| `ExecuteNonQueryAsync(database, sql)` | Envía un cambio de datos, como `INSERT`. |
| `ExecuteQueryAsync(database, sql)` | Envía una consulta. |
| `GetAccessTokenAsync()` | Devuelve el bearer token. La autenticación debe estar activada. |

Usa el helper que corresponde a la sentencia. Por ejemplo, un `INSERT` que se
envía con `ExecuteDdlAsync` devuelve `CADB0407`.

Los helpers de SQL devuelven el cuerpo JSON de la respuesta como una cadena. Por
ejemplo, el cuerpo de un `INSERT` tiene el número de filas cambiadas en `rows`.
Una respuesta con un estado de error lanza una `InvalidOperationException`. El
mensaje de la excepción incluye el cuerpo de la respuesta, con el código de
error de CamusDB. Cada helper también recibe un token de cancelación opcional.

Para resultados con tipo y parámetros, usa el
[driver de .NET](/docs/dotnet-driver) con la cadena de conexión del contenedor.

## Conéctate con el driver de .NET {#connect-with-the-net-driver}

Los paquetes no dependen de `CamusDB.Client`. Agrega el driver cuando necesites
parámetros o transacciones.

```bash
dotnet add package CamusDB.Client
```

Este ejemplo abre una conexión a la base de datos `shop` del primer ejemplo, y
lee el nombre del producto.

```csharp
using CamusDB.Client;

await using CamusConnection connection = new(
    new CamusConnectionStringBuilder(database.GetConnectionString("shop")));
await connection.OpenAsync();

await using CamusCommand command = connection.CreateCamusCommand(
    "SELECT name FROM products WHERE id = 1");
string? name = (string?)await command.ExecuteScalarAsync();
```

El contenedor mapea los puertos HTTP y gRPC a puertos aleatorios del host. Lee
las direcciones y las cadenas de conexión después de `StartAsync`, y no fijes
los puertos del host en el código.

| Método | Resultado |
| --- | --- |
| `GetConnectionString()` | Una cadena de conexión HTTP. No selecciona una base de datos. |
| `GetConnectionString("shop")` | Una cadena de conexión HTTP con `Database=shop`. |
| `GetGrpcConnectionString("shop")` | Una cadena de conexión gRPC con `Protocol=grpc` y `Database=shop`. El argumento de la base de datos es opcional. |
| `GetHttpAddress()` | La dirección de la API HTTP. |
| `GetGrpcAddress()` | La dirección de la API gRPC, sobre HTTP/2 sin cifrar. |

La cadena de conexión gRPC también define `BackupEndpoint` como la dirección
HTTP. Los comandos de backup del driver usan la API HTTP. [Dapper](/docs/dapper)
y [EF Core](/docs/ef-core) usan las mismas cadenas de conexión que el driver.

## Comparte un contenedor con xUnit {#share-a-container-with-xunit}

El paquete de fixtures para xUnit.net v3 es `CamusDB.Testcontainers.XunitV3`, y
el paquete para v2 es `CamusDB.Testcontainers.Xunit`. Los ejemplos de esta
sección usan v3.

```bash
dotnet add package CamusDB.Testcontainers.XunitV3
```

Este fixture crea una base de datos `inventory` y agrega una fila antes de la
primera prueba.

```csharp
using System.Threading;
using System.Threading.Tasks;
using CamusDB.Testcontainers;
using CamusDB.Testcontainers.Xunit;
using Xunit;
using Xunit.Sdk;

public sealed class InventoryFixture(IMessageSink messageSink)
    : CamusDbFixture(messageSink)
{
    protected override CamusDbBuilder Configure()
        => new CamusDbBuilder().WithMemoryProfile("dev");

    protected override async Task InitializeDatabaseAsync(
        CamusDbContainer container, CancellationToken ct)
    {
        await container.CreateDatabaseAsync("inventory", ct);
        await container.ExecuteDdlAsync("inventory",
            "CREATE TABLE items (id INT64 PRIMARY KEY NOT NULL, name STRING NOT NULL)", ct);
        await container.ExecuteNonQueryAsync("inventory",
            "INSERT INTO items (id, name) VALUES (1, 'bolt')", ct);
    }
}

public sealed class InventoryTests(InventoryFixture fixture)
    : IClassFixture<InventoryFixture>
{
    [Fact]
    public async Task ReadsSeededItem()
    {
        string json = await fixture.Container.ExecuteQueryAsync("inventory",
            "SELECT name FROM items WHERE id = 1",
            TestContext.Current.CancellationToken);
        Assert.Contains("bolt", json);
    }
}
```

Para xUnit.net v2, cambia dos cosas en estos ejemplos. Importa
`Xunit.Abstractions` para `IMessageSink`, y quita el argumento
`TestContext.Current.CancellationToken`.

El fixture inicia un contenedor para la clase de prueba, y libera el contenedor
después de la última prueba. Usa su propiedad `Container` en las pruebas.
`HttpAddress` y `GrpcAddress` dan las direcciones de las dos API.
`InitializeDatabaseAsync` se ejecuta después de que el contenedor se inicia.
Sobrescríbelo para crear bases de datos y agregar datos.

Para compartir un contenedor entre clases de prueba, usa una colección de xUnit.
Cada clase con el atributo `[Collection("Inventory")]` recibe el mismo fixture.

```csharp
[CollectionDefinition("Inventory")]
public sealed class InventoryCollection : ICollectionFixture<InventoryFixture>
{
}

[Collection("Inventory")]
public sealed class OrderTests(InventoryFixture fixture)
{
    [Fact]
    public async Task CanReadInventory()
    {
        string json = await fixture.Container.ExecuteQueryAsync("inventory",
            "SELECT name FROM items WHERE id = 1",
            TestContext.Current.CancellationToken);
        Assert.Contains("bolt", json);
    }
}
```

### Fixture de ADO.NET {#adonet-fixture}

`CamusDbAdoNetFixture` les da a las pruebas conexiones y comandos de ADO.NET.
Sus métodos, como `OpenConnectionAsync()` y `CreateCommand(sql)`, vienen de la
clase `DbContainerFixture` de Testcontainers. El fixture crea la base de datos
`DatabaseName` (por defecto `test`) antes de llamar a `InitializeDatabaseAsync`.
`ConnectionString` selecciona esa base de datos sobre HTTP.

Tu fixture proporciona la `DbProviderFactory`. Esto significa que tu proyecto de
pruebas elige la versión de `CamusDB.Client`. `CamusProviderFactory.Instance`
está en `CamusDB.Client` 0.16.1 y versiones posteriores.

```csharp
using System.Data.Common;
using System.Threading;
using System.Threading.Tasks;
using CamusDB.Client;
using CamusDB.Testcontainers;
using CamusDB.Testcontainers.Xunit;
using Xunit.Sdk;

public sealed class RobotsFixture(IMessageSink messageSink)
    : CamusDbAdoNetFixture(messageSink)
{
    public override DbProviderFactory DbProviderFactory
        => CamusProviderFactory.Instance;

    protected override async Task InitializeDatabaseAsync(
        CamusDbContainer container, CancellationToken ct)
    {
        await using DbCommand command = CreateCommand(
            "CREATE TABLE robots (id INT64 PRIMARY KEY NOT NULL, name STRING NOT NULL)");
        await command.ExecuteNonQueryAsync(ct);
    }
}
```

Para usar gRPC, sobrescribe `ConnectionString` en tu fixture con la cadena de
conexión gRPC.

```csharp
public override string ConnectionString
    => Container.GetGrpcConnectionString(DatabaseName);
```

## Configura el servidor {#configure-the-server}

Este ejemplo fija la imagen del servidor y cambia tres opciones del servidor.

```csharp
await using CamusDbContainer database = new CamusDbBuilder("camusdb/camusdb:0.19.0")
    .WithMemoryProfile("dev")
    .WithPartitions(1)
    .WithSetting("query_result_cache_enabled", "false")
    .Build();
await database.StartAsync();
```

| Opción del builder | Comportamiento |
| --- | --- |
| `new CamusDbBuilder(image)` | Selecciona la imagen de Docker. El valor por defecto es `camusdb/camusdb:0.19.0`. |
| `WithMemoryProfile("dev")` | Selecciona el [perfil de memoria](/docs/configuration#memory-profile) `dev`, con unos 96 MiB de cachés del servidor. No limita la memoria total del proceso. |
| `WithPartitions(n)` | Define el número de [particiones](/docs/concepts#partition). El valor por defecto de la imagen es `4`. |
| `WithSetting(key, value)` | Escribe un ajuste en el archivo `config.yml` del contenedor. |
| `WithAuthentication(user, password)` | Activa la autenticación y crea un superusuario con estas credenciales. |

Las opciones estándar del builder de Testcontainers, como `WithEnvironment`,
también funcionan.

`WithSetting` escribe el valor en `/etc/camusdb/config.yml` como un escalar YAML
sin procesar. Por ejemplo, `"false"` se convierte en un booleano. Una clave con
puntos se convierte en un mapeo anidado, como en
`.WithSetting("kahuna.backup_dir", "/data/backups")`. Una clave mal escrita
detiene el servidor al iniciar, con `Unknown config option`. Para las claves,
consulta la [referencia de ajustes](/docs/settings-reference).

La línea de comandos de la imagen define el puerto HTTP y el directorio de
datos. También define el número de particiones a partir de `WithPartitions`. Un
valor de `WithSetting` para uno de estos ajustes no tiene efecto.

### Autenticación {#authentication}

```csharp
await using CamusDbContainer database = new CamusDbBuilder()
    .WithAuthentication("admin", "test-password")
    .Build();
await database.StartAsync();
```

El módulo genera una clave aleatoria para firmar los tokens de acceso. Los
helpers de HTTP inician sesión con las credenciales del superusuario, y obtienen
un token nuevo unos 30 segundos antes de que expire el actual.
`GetAccessTokenAsync()` devuelve el token actual. Con la autenticación
desactivada, lanza una `InvalidOperationException`.

Las cadenas de conexión incluyen `User` y `Password`, con
`AllowInsecureCredentials=true`. El módulo también define
`require_tls_when_auth_enabled: false`. Estos dos ajustes permiten que el host de
pruebas inicie sesión a través de la conexión sin cifrar con el contenedor. No
configuran TLS.
