---
sidebar_position: 7.15
translation_source: d9e1dfa4b6314294fe4be9e3e51f6af1447c78e2
---

# Dapper

`CamusDB.Dapper` te permite usar [Dapper](https://github.com/DapperLib/Dapper)
con el driver de .NET de CamusDB. Dapper es una biblioteca popular de .NET que
mapea cada fila del resultado de una consulta a un objeto de C#. Tú escribes el
SQL, y no lees cada columna a mano. El adaptador agrega helpers para los tipos de
CamusDB que Dapper no puede inferir, como los arrays nativos y los valores
`NUMERIC` de alta precisión.

Para comparar los paquetes de .NET y sus frameworks de destino, consulta
[Qué paquete de .NET usar](/docs/dotnet-driver#which-net-package-to-use).

## Cómo funciona el adaptador {#how-the-adapter-works}

El paquete se basa en `CamusDB.Client`. Una `CamusConnection` es una conexión
ADO.NET normal. Esto significa que `QueryAsync` y `ExecuteAsync` de Dapper
funcionan directamente sobre ella. El adaptador agrega helpers de parámetros y
type handlers.

## Instala el paquete {#install}

```bash
dotnet add package CamusDB.Dapper
```

`CamusDB.Dapper` depende de `CamusDB.Client`. También puedes agregar una
referencia directa a `CamusDB.Client`, si tu proyecto lista cada dependencia de
base de datos.

## Registra los handlers {#register-the-handlers}

Llama a `CamusDapper.Register()` una vez al iniciar la aplicación. Puedes
llamarlo más de una vez.

```csharp
using CamusDB.Dapper;

CamusDapper.Register();
```

Cada handler vincula un parámetro de su tipo de .NET, y lee una columna en ese
tipo.

| Tipo de .NET | Tipo de columna |
| --- | --- |
| `CamusObjectIdValue` | `OID` |
| `TimeSpan` / `CamusInterval` | `INTERVAL` |
| `JsonDocument` / `JsonElement` / `JsonNode` / `JsonObject` / `JsonArray` | `JSONB` |

## Abre una conexión {#open-a-connection}

La cadena de conexión es la misma que la del driver de .NET.

```csharp
using CamusDB.Client;
using CamusDB.Dapper;
using Dapper;

CamusDapper.Register();

await using CamusConnection connection = new(
    new CamusConnectionStringBuilder(
        "Endpoint=http://localhost:5095;Database=app"));

await connection.OpenAsync();
```

Para las opciones, como la autenticación y gRPC, consulta
[Cadena de conexión](/docs/dotnet-driver#connection-string). Los comandos de
Dapper emiten las trazas y las métricas del driver. Para más información,
consulta [OpenTelemetry](/docs/dotnet-driver#opentelemetry).

## Consulta filas {#query-rows}

Dapper mapea las columnas de cada fila a las propiedades de tu clase.

```csharp
public sealed class Robot
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Kind { get; set; }
    public long? Year { get; set; }
    public decimal? Price { get; set; }
    public bool? Enabled { get; set; }
}

IReadOnlyList<Robot> robots = (await connection.QueryAsync<Robot>(
    """
    SELECT id, name, kind, year, price, enabled
    FROM robots
    WHERE year >= @from
    ORDER BY year
    """,
    new { from = 1977 })).ToList();
```

Los otros métodos de Dapper, como `ExecuteAsync` y `ExecuteScalarAsync`,
funcionan de la misma forma. Un array de objetos de parámetros ejecuta la
sentencia una vez por cada objeto.

```csharp
int inserted = await connection.ExecuteAsync(
    """
    INSERT INTO robots (id, name, kind, year, price, enabled)
    VALUES (GEN_ID(), @Name, @Kind, @Year, @Price, @Enabled)
    """,
    new[]
    {
        new { Name = "R2-D2", Kind = "mechanical", Year = 1977, Price = 25.5, Enabled = true },
        new { Name = "T-800", Kind = "cyborg", Year = 1984, Price = 99.0, Enabled = false },
    });

long count = await connection.ExecuteScalarAsync<long>(
    "SELECT COUNT(*) FROM robots");
```

## Valores de CamusDB {#camusdb-values}

Dapper asigna el tipo de un parámetro según su tipo de .NET. Esto funciona para
la mayoría de los valores, incluidos un ID de objeto como `string`, un `Guid`
para una columna `UUID` y un `decimal` para una columna `NUMERIC`. Envuelve un
valor en `CamusValue` cuando quieras elegir el tipo de columna de CamusDB.

| Helper | Uso |
| --- | --- |
| `CamusValue.Id(...)` | Vincula un `OID` a partir de un `string` o de un `CamusObjectIdValue`. |
| `CamusValue.Uuid(...)` | Vincula un `UUID` a partir de un `Guid`. |
| `CamusValue.Numeric(...)` | Vincula un valor `NUMERIC` a partir de un `decimal` o de texto decimal. El texto puede tener más dígitos que un `decimal` de .NET. |
| `CamusValue.Jsonb(...)` | Vincula un solo documento `JSONB` a partir de texto o de un tipo de `System.Text.Json`. |
| `CamusValue.Array(...)` | Vincula un solo valor `ARRAY(T)` nativo. |
| `CamusValue.Vector(...)` | Empaqueta un vector de `float` para una columna `BYTES`. |

Un `CamusValue` también funciona en `DynamicParameters`.

```csharp
DynamicParameters parameters = new();
parameters.Add("years", CamusValue.Array(new long[] { 1977, 1984 }));

IEnumerable<Robot> robots = await connection.QueryAsync<Robot>(
    "SELECT * FROM robots WHERE year = ANY(@years)",
    parameters);
```

## Intervalos {#intervals}

Después de `CamusDapper.Register()`, un parámetro `TimeSpan` o `CamusInterval`
se envía como texto de intervalo ISO-8601. Un resultado de intervalo se puede
leer en cualquiera de los dos tipos.

```csharp
TimeSpan duration = await connection.ExecuteScalarAsync<TimeSpan>(
    "SELECT CAST(@duration AS INTERVAL)",
    new { duration = TimeSpan.FromHours(2) });
```

El parámetro llega como una cadena. Haz un cast a `INTERVAL` en el SQL. De lo
contrario, una expresión como `created_at + @duration` devuelve un error. Un
`TimeSpan` no puede contener meses, y un resultado con meses lanza una
`DataException`. Usa `CamusInterval` para los intervalos de calendario. Para más
información, consulta [Intervalos](/docs/dotnet-driver#intervals).

## Documentos JSON {#json-documents}

Después de `CamusDapper.Register()`, puedes usar los tipos de documento de
`System.Text.Json` como parámetros, y como propiedades que leen una columna
`JSONB`. Para vincular texto JSON, usa `CamusValue.Jsonb(text)`.

```csharp
var rows = await connection.QueryAsync(
    "SELECT id, payload FROM events WHERE payload @> @filter",
    new { filter = CamusValue.Jsonb("""{"kind": "login"}""") });
```

El texto JSON exacto se conserva, y el `null` de JSON es diferente del `NULL` de
SQL. Para más información, consulta
[Documentos JSON](/docs/dotnet-driver#json-documents).

## IDs de objeto {#object-ids}

Después de `CamusDapper.Register()`, Dapper puede vincular y leer
`CamusObjectIdValue`.

```csharp
using CamusDB.Core.Util.ObjectIds;

public sealed class EventRow
{
    public CamusObjectIdValue Id { get; set; }
    public string Name { get; set; } = "";
}

CamusObjectIdValue id = CamusObjectIdGenerator.Generate();

await connection.ExecuteAsync(
    "INSERT INTO events (id, name) VALUES (@id, @name)",
    new { id, name = "opened" });
```

Un modelo también puede guardar un ID de objeto como `string`. El servidor
convierte un parámetro `string` cuando lo comparas con una columna `OID`, o
cuando lo escribes en una.

## Valores numéricos {#numeric-values}

Un parámetro `decimal` se vincula como `NUMERIC`. Una columna `NUMERIC` se puede
leer en una propiedad `decimal` cuando el valor cabe en un `decimal` de .NET.
Para un valor con más dígitos, vincula el texto decimal.

```csharp
await connection.ExecuteAsync(
    "INSERT INTO invoices (id, total) VALUES (GEN_ID(), @total)",
    new { total = CamusValue.Numeric("12345678901234567890.123456789") });
```

Para leer todos los dígitos de un valor de alta precisión, usa una propiedad
`string`. Dapper mapea la columna `NUMERIC` a ella.

## Arrays {#arrays}

Por defecto, Dapper expande un parámetro de tipo array en una lista para
`IN @values`.

```csharp
IEnumerable<string> names = await connection.QueryAsync<string>(
    "SELECT name FROM robots WHERE name IN @names ORDER BY name",
    new { names = new[] { "R2-D2", "T-800" } });
```

Para vincular un solo valor `ARRAY(T)` nativo, envuélvelo con
`CamusValue.Array(...)`. El tipo de los elementos se conserva para un array
vacío y para un `NULL` con tipo.

```csharp
IEnumerable<string> names = await connection.QueryAsync<string>(
    "SELECT name FROM robots WHERE year = ANY(@years) ORDER BY name",
    new { years = CamusValue.Array(new long[] { 1977, 1984 }) });

IEnumerable<string> none = await connection.QueryAsync<string>(
    "SELECT name FROM robots WHERE year = ANY(@years)",
    new { years = CamusValue.Array(Array.Empty<long>()) });
```

Si tu código lee o escribe arrays nativos con frecuencia, registra un handler
de tipos de array. Así, un parámetro `long[]` se vincula como un solo valor
`ARRAY(INT64)`, y una columna `ARRAY(INT64)` se puede leer en `long[]`.

```csharp
CamusDapper.RegisterArrayTypeHandler<long>();

public sealed class TaggedRobot
{
    public string Id { get; set; } = "";
    public long[]? Tags { get; set; }
}

await connection.ExecuteAsync(
    "INSERT INTO tagged_robots (id, tags) VALUES (GEN_ID(), @tags)",
    new { tags = new long[] { 1, 2, 3 } });

TaggedRobot row = await connection.QuerySingleAsync<TaggedRobot>(
    "SELECT id, tags FROM tagged_robots WHERE 1 = ANY(tags)");
```

`CamusDapper.RegisterArrayTypeHandlers()` registra los handlers para arrays de
`long`, `int`, `double`, `bool`, `string` y `Guid`.

Un handler cambia el comportamiento de Dapper para ese tipo de array.
`IN @values` no se expande, y devuelve el error de sintaxis `CADB0406`. Escribe
`= ANY(@values)` para comprobar si un valor pertenece al array. Ten en cuenta
que la lista incluye `string`. Esto significa que `IN @names` con un `string[]`
falla después de `RegisterArrayTypeHandlers()`.

Registra los handlers de arrays al inicio, antes de la primera consulta. Dapper
guarda en caché cómo vincula los parámetros de cada texto SQL. Una sentencia que
se ejecutó antes del registro todavía puede expandir su array.

## Transacciones {#transactions}

Pasa la `CamusTransaction` del driver de .NET a cada llamada de Dapper.

```csharp
await using CamusTransaction tx = await connection.BeginTransactionAsync();

try
{
    await connection.ExecuteAsync(
        "INSERT INTO robots (id, name) VALUES (GEN_ID(), @name)",
        new { name = "R2-D2" },
        transaction: tx);

    long count = await connection.ExecuteScalarAsync<long>(
        "SELECT COUNT(*) FROM robots",
        transaction: tx);

    await tx.CommitAsync();
}
catch
{
    await tx.RollbackAsync();
    throw;
}
```

Si una transacción serializable entra en conflicto, vuelve a ejecutarla desde
`BEGIN`. El `SerializableRetryHelper` del driver puede hacerlo por ti. Para más
información, consulta
[Reintentos serializables](/docs/dotnet-driver#serializable-retries) y
[Reintentos y conflictos](/docs/serializable-retries).
