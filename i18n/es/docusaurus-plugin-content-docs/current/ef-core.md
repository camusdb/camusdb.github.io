---
sidebar_position: 7.2
description: "Usa CamusDB con Entity Framework Core. Define tus datos como clases de C#, consúltalos con LINQ, y deja que el proveedor CamusDB.EntityFrameworkCore escriba el SQL."
translation_source: 469309f2b37e0cfd53a4d2396c20b416a2aba893
---

# Proveedor de EF Core

`CamusDB.EntityFrameworkCore` permite que una aplicación .NET use CamusDB a
través de Entity Framework Core (EF Core), el mapeador objeto-relacional (ORM) de
.NET. Defines tus datos como clases de C# y los consultas con LINQ. EF Core
escribe el SQL y guarda los cambios de tus objetos.

Usa EF Core cuando tu aplicación ya lo usa, o cuando prefieres trabajar con
objetos. El proveedor se basa en el [driver de .NET](/docs/dotnet-driver). Esto
significa que el transporte y la autenticación funcionan de la misma forma. Esta
página describe `CamusDB.EntityFrameworkCore` 0.19.3. Para comparar los paquetes
de .NET, consulta
[Qué paquete de .NET usar](/docs/dotnet-driver#which-net-package-to-use).

Usa el proveedor de EF Core en estos casos:

- Quieres LINQ sobre tablas de CamusDB.
- Quieres el seguimiento de cambios (*change tracking*) de EF Core.
- Creas el esquema con `EnsureCreated()` o con migraciones de EF.
- Quieres concurrencia optimista con columnas de versión.

Si prefieres escribir SQL, o necesitas controlar cada comando y cada
transacción, usa el [driver de .NET](/docs/dotnet-driver).

Para una aplicación de Aspire, usa la
[integración de .NET Aspire](/docs/aspire#register-an-ef-core-context) para
registrar un contexto que usa un pool, con comprobaciones de salud y telemetría.

## Aplicación de ejemplo {#sample-application}

CamusShop es una tienda de robots que usa el proveedor de EF Core para las
migraciones y para un checkout con reintentos serializables. Consulta el
[ejemplo avanzado de CamusShop](/docs/advanced-samples#camusshop).

## Instala el paquete {#install}

```bash
dotnet add package CamusDB.EntityFrameworkCore
```

### Versiones compatibles {#supported-versions}

El paquete tiene un build para cada versión mayor de EF Core. NuGet selecciona
el build para tu framework de destino:

| Framework de destino | Versión mayor de EF Core |
| --- | --- |
| `net10.0` | 10 |
| `net11.0` o posterior | 11 |

En .NET 11, actualiza también tus referencias directas de EF Core a 11.x. Una
referencia 10.x puede causar `NU1605` durante la restauración.

`UseCamusDB` comprueba de inmediato la versión mayor de EF Core que está
cargada. Una discrepancia lanza `InvalidOperationException`, con las dos
versiones y las rutas de sus archivos. Para corregirlo, limpia la salida de
publicación. Después despliega el build del proveedor que corresponde, también
para las copias que cargan los plugins. El switch de AppContext
`CamusDB.EntityFrameworkCore.DisableEfCoreVersionCheck` desactiva la
comprobación. Úsalo solo para el diagnóstico.

## Configura el proveedor {#configure-the-provider}

Registra el proveedor con `UseCamusDB(...)`:

```csharp
using CamusDB.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

var options = new DbContextOptionsBuilder<AppDbContext>()
    .UseCamusDB("Endpoint=http://localhost:5095;Database=mydb;Timeout=30")
    .Options;
```

La cadena de conexión tiene las mismas claves que la del driver de .NET, por
ejemplo `Protocol=grpc`, o `User` y `Password`. Para la lista completa, consulta
[Cadena de conexión](/docs/dotnet-driver#connection-string). Para las conexiones
autenticadas, consulta [Autenticación](/docs/dotnet-driver#authentication).

Los comandos de EF Core también emiten las trazas y las métricas de
OpenTelemetry del driver. Para más información, consulta
[OpenTelemetry](/docs/dotnet-driver#opentelemetry).

También puedes configurar el proveedor en `OnConfiguring`:

```csharp
public sealed class AppDbContext : DbContext
{
    protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        => optionsBuilder.UseCamusDB(
            "Endpoint=http://localhost:5095;Database=mydb");
}
```

## Reutiliza una conexión existente {#reuse-an-existing-connection}

Para compartir una `CamusConnection`, o para gestionar una transacción fuera del
contexto, pasa la conexión:

```csharp
CamusConnection connection = new(
    new CamusConnectionStringBuilder(
        "Endpoint=http://localhost:5095;Database=mydb"));

var options = new DbContextOptionsBuilder<AppDbContext>()
    .UseCamusDB(connection)
    .Options;
```

El `DbContext` no es dueño de una conexión que le pasas, y no la libera.

## Define un modelo {#define-a-model}

Mapea una clave primaria ObjectId con el tipo de almacén (*store type*) `"id"` o
`"oid"`. Si el cliente debe crear el ObjectId, marca la propiedad como generada
al agregar:

```csharp
public sealed class Robot
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Kind { get; set; } = "";
    public int Year { get; set; }
    public double Price { get; set; }
    public bool Enabled { get; set; }
}

public sealed class AppDbContext : DbContext
{
    public DbSet<Robot> Robots => Set<Robot>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Robot>(b =>
        {
            b.ToTable("robots");
            b.HasKey(e => e.Id);

            b.Property(e => e.Id)
                .HasColumnType("id")
                .ValueGeneratedOnAdd();

            b.Property(e => e.Name).HasColumnType("string");
            b.Property(e => e.Kind).HasColumnType("string");
            b.Property(e => e.Year).HasColumnType("int64");
            b.Property(e => e.Price).HasColumnType("float64");
            b.Property(e => e.Enabled).HasColumnType("bool");
        });
    }
}
```

Para una clave primaria de tipo string mapeada a `"id"` o `"oid"`, el proveedor
genera un ObjectId de 24 caracteres en el cliente.

Para una restricción CHECK en el servidor, usa
`ToTable(t => t.HasCheckConstraint(...))`:

```csharp
modelBuilder.Entity<Robot>(b =>
{
    b.ToTable("robots", t =>
        t.HasCheckConstraint("ck_robots_price", "price >= 0"));
});
```

Una fila que no cumple la restricción CHECK lanza una `DbUpdateException`. Su
`CamusException` interna tiene el código `CADB0303`.

## Mapeo de tipos {#type-mapping}

El proveedor admite los siguientes mapeos de tipos CLR a tipos de almacén:

| Tipo CLR | Tipo de almacén de Camus | Tipo de DDL |
| --- | --- | --- |
| Clave `string` con `HasColumnType("id")` | `id` o `oid` | `OID` |
| `Guid` | `uuid` o `guid` | `UUID` |
| `string` | `string` | `STRING` |
| `string` con `HasMaxLength(n)` | `string` | `STRING(n)` |
| `bool` | `bool` | `BOOL` |
| `short`, `int`, `long` | `int64` | `INT64` |
| `float` | `float32` o `real` | `FLOAT32` |
| `double` | `float64` | `FLOAT64` |
| `decimal` | `numeric` o `decimal` | `NUMERIC` |
| `JsonDocument`, `JsonElement`, `JsonNode`, `JsonObject`, `JsonArray` | `jsonb` | `JSONB` |
| `string` con `HasColumnType("jsonb")` | `jsonb` | `JSONB` |
| `byte[]` | `bytes` o `blob` | `BYTES` |
| `DateOnly` | `date` | `DATE` |
| `DateTime`, `DateTimeOffset` | `datetime` o `timestamp` | `DATETIME` |
| `long[]`, `string[]`, `double[]`, `bool[]` | `array(int64)`, `array(string)`, `array(float64)`, `array(bool)` | `ARRAY(T)` |

Para una clave primaria ObjectId, usa `HasColumnType("id")` en una propiedad
`string`. Una propiedad `Guid` se mapea al tipo nativo `UUID`, y
`HasColumnType("uuid")` es opcional. No declares una propiedad `Guid` con
`HasColumnType("id")`. Los valores ObjectId ocupan 12 bytes. Modélalos como
cadenas o como `CamusObjectIdValue`.

`NUMERIC` tiene precisión y escala fijas. Esto significa que `HasPrecision(...)`
no cambia el tipo de columna generado. Una constante `decimal` en una consulta
LINQ se convierte en un literal `NUMERIC` con tipo.

El proveedor convierte los valores `DateTime` y `DateTimeOffset` a UTC.
`DateOnly` se mapea a una fecha de calendario.

Las propiedades de tipo array se mapean a columnas `ARRAY(T)` nativas. Un array
se lee y se escribe como un solo valor, y no se puede indexar. El proveedor no
admite valores por defecto ni datos semilla (*seed data*) para arrays.

Los siguientes miembros de arrays se traducen en una consulta. Las otras
consultas sobre los elementos de un array no se admiten.

| LINQ | SQL |
| --- | --- |
| `a.Length` / `a.Count()` | `cardinality(a)` |
| `a.Any()` | `cardinality(a) > 0` |
| `a.Contains(x)` | `array_contains(a, x)` |

A partir de EF Core 11, puedes mapear un array con `Property(e => e.Tags)` o con
`PrimitiveCollection(e => e.Tags)`. Las dos formas producen la misma columna y
admiten las mismas traducciones.

`TimeSpan` se mapea a un intervalo solo en las expresiones. No se permite una
propiedad `TimeSpan` en una entidad de tabla. Usa `HasConversion<long>()` para
ticks, o `HasConversion<string>()` para texto. Los modelos de lectura que usan
`ToView` o `ToSqlQuery` pueden tener resultados `TimeSpan`.

Una propiedad vectorial puede ser `float[]` o `byte[]` con
[`IsVector(dimensions)`](#vector-queries). Se guarda como bytes empaquetados. No
es un array de SQL.

## Crea las tablas {#create-tables}

`EnsureCreated()` crea las tablas del modelo. Si la base de datos no existe,
primero crea la base de datos:

```csharp
await using var ctx = new AppDbContext(options);
await ctx.Database.EnsureCreatedAsync();
```

Puedes llamarlo más de una vez. Envía `CREATE DATABASE IF NOT EXISTS` solo si la
base de datos no existe. Esto significa que una cuenta con privilegios de DDL
sobre una base de datos existente puede ejecutar `EnsureCreated()` o las
migraciones. No se necesita un superusuario.

`EnsureDeleted()` elimina la base de datos de la cadena de conexión:

```csharp
await ctx.Database.EnsureDeletedAsync();
```

## CRUD básico {#basic-crud}

### Inserción {#insert}

```csharp
await using var ctx = new AppDbContext(options);

ctx.Robots.Add(new Robot
{
    Name = "T-800",
    Kind = "cyborg",
    Year = 1984,
    Price = 10.0,
    Enabled = true
});

await ctx.SaveChangesAsync();
```

### Consulta {#query}

```csharp
await using var ctx = new AppDbContext(options);

Robot? robot = await ctx.Robots.FindAsync(id);

List<Robot> active = await ctx.Robots
    .Where(r => r.Enabled && r.Year > 1980)
    .ToListAsync();
```

### Actualización {#update}

```csharp
await using var ctx = new AppDbContext(options);

Robot robot = await ctx.Robots.FindAsync(id)
    ?? throw new InvalidOperationException("Not found");

robot.Price = 99.0;
await ctx.SaveChangesAsync();
```

### Eliminación {#delete}

```csharp
await using var ctx = new AppDbContext(options);

Robot robot = await ctx.Robots.FindAsync(id)
    ?? throw new InvalidOperationException("Not found");

ctx.Robots.Remove(robot);
await ctx.SaveChangesAsync();
```

### Actualización y eliminación masivas {#bulk-update-and-delete}

Usa `ExecuteUpdateAsync()` y `ExecuteDeleteAsync()` de EF Core cuando el cambio
se puede ejecutar como una sola sentencia en el servidor. Las entidades no se
cargan en el change tracker:

```csharp
int paid = await ctx.Orders
    .Where(o => o.Status == "open" && o.Total > 100)
    .ExecuteUpdateAsync(s => s
        .SetProperty(o => o.Status, "paid")
        .SetProperty(o => o.Total, o => o.Total * 2));

int removed = await ctx.Orders
    .Where(o => ctx.Customers.Any(c => c.Id == o.CustomerId && c.Name == "bob"))
    .ExecuteDeleteAsync();
```

Un filtro sobre la tabla de destino se envía como la cláusula `WHERE`. CamusDB
exige una cláusula `WHERE` en `UPDATE` y `DELETE`. Esto significa que una
operación que no tiene un filtro se envía con `WHERE TRUE`. Otros filtros, como
un join o `Take`, seleccionan las claves primarias del destino en una subconsulta
`WHERE <pk> IN (SELECT ...)`. Una fila de destino que el join encuentra dos
veces cambia una sola vez.

Un valor de `SetProperty` también puede leer una tabla del join o una
subconsulta correlacionada:

```csharp
await (from o in ctx.Orders
       join c in ctx.Customers on o.CustomerId equals c.Id
       where c.Region == "eu"
       select new { o, c })
    .ExecuteUpdateAsync(s => s.SetProperty(x => x.o.Region, x => x.c.Region));
```

Para esta consulta, el proveedor escribe `UPDATE ... FROM` o
`DELETE ... USING`. También usa estas formas para un filtro sobre una tabla que
no tiene una clave primaria de una sola columna. Ten en cuenta las siguientes
reglas:

- Estas formas necesitan CamusDB 0.18.3 o posterior.
- Una fila de destino que coincide con más de una fila del origen devuelve
  `CADB0400`. Esto ocurre antes de que se escriba cualquier cambio. Calcula
  agregados sobre el origen para obtener una fila por cada destino.
- Un join externo, o una consulta ordenada, limitada o agrupada, lanza
  `InvalidOperationException`.

Para más información, consulta
[UPDATE FROM y DELETE USING](/docs/sql-writes#joined-writes).

Las operaciones masivas omiten el change tracker, como en otros proveedores de
EF Core. Un token de versión de fila que gestiona el proveedor no cambia, salvo
que lo definas.

## Traducción de LINQ {#linq-translation}

El proveedor traduce las formas habituales de las consultas relacionales al SQL
de CamusDB:

- `Where`
- `OrderBy` / `ThenBy`
- `Skip` / `Take`
- `Distinct`
- Agregados escalares: `Count`, `Sum`, `Average`, `Min`, `Max`, `Any`
- `GroupBy` con agregados
- Joins, como se muestra en la siguiente tabla
- Subconsultas correlacionadas, como `Where(o => o.Items.Any(...))`

Una comprobación sobre una colección de parámetros, como `ids.Contains(e.Id)`,
se expande a `IN (@p0, @p1, ...)`. Un `Skip` que no tiene un `Take` emite solo
`OFFSET`.

Las formas de join de LINQ se traducen al siguiente SQL:

| Forma de LINQ | Forma de SQL |
| --- | --- |
| `join ... on ... equals ...`, `Join(...)`, navegación obligatoria | `INNER JOIN` |
| `GroupJoin(...).SelectMany(...DefaultIfEmpty())`, `LeftJoin(...)`, navegación opcional, `Include(...)` de una colección | `LEFT JOIN` |
| `RightJoin(...)` | `RIGHT JOIN` |
| `from a in A from b in B`, sin correlación | `CROSS JOIN` |

Un `SelectMany` correlacionado se traduce a `CROSS JOIN LATERAL`, o a
`LEFT JOIN LATERAL` con `DefaultIfEmpty`. Un límite para cada padre, como
`Take(2)`, puede usar `ROW_NUMBER()` en una tabla derivada. Esto también se
aplica a un include filtrado. `LATERAL` necesita CamusDB 0.18.4 o posterior. Si
el origen interno no tiene una clave o un orden explícito, su primera fila no
está definida.

```csharp
var top = await ctx.Customers
    .Select(c => new {
        c.Name,
        Top = c.Orders.Where(o => o.Total > c.Limit)
            .OrderByDescending(o => o.Total).Take(2).ToList()
    })
    .ToListAsync();
```

### Colecciones inline y de parámetros {#inline-and-parameter-collections}

Un array inline o de parámetros que usas de otra forma que con `Contains` se
convierte en un origen `VALUES`. Esto necesita CamusDB 0.18.4 o posterior.
`Contains` se expande a `IN`:

```csharp
long[] ids = [1, 2, 3];
var rows = await ctx.Customers.Where(c => ids.Any(i => i > c.Id)).ToListAsync();
```

Un array de parámetros vacío no produce filas en el origen. `Max` o `Min` de un
array inline sin filtrar se convierte en `GREATEST` o `LEAST`. Una colección
filtrada puede usar una subconsulta sobre `VALUES`. Estas colecciones son
locales a la consulta. No son columnas `ARRAY` mapeadas.

### Miembros de cadenas y conversiones {#string-members-and-conversions}

Las operaciones de cadenas se ejecutan en el servidor cuando se mapean a
funciones de CamusDB:

| LINQ | Función o predicado de SQL |
| --- | --- |
| `s.StartsWith(x)` | `starts_with(s, x)` |
| `s.EndsWith(x)` | `ends_with(s, x)` |
| `s.Contains(x)` | `contains(s, x)` |
| `s.ToUpper()` / `s.ToLower()` | `upper(s)` / `lower(s)` |
| `s.Trim()` / `s.TrimStart()` / `s.TrimEnd()` | `trim(s)` / `ltrim(s)` / `rtrim(s)` |
| `s.Replace(a, b)` | `replace(s, a, b)` |
| `s.Length` | `length(s)` |
| `s.Substring(i, n)`, `s[i]` | `substring(s, i + 1, n)`, o un carácter |
| `s.IndexOf(x)` | `strpos(s, x) - 1` |
| `string.IsNullOrWhiteSpace(s)` | Una comprobación de NULL o una regex de espacios en blanco |
| `int.Parse(s)`, `long.Parse`, `double.Parse`, `decimal.Parse`, `bool.Parse`, `Guid.Parse` | `CAST` al tipo de SQL que corresponde |
| `Guid.NewGuid()` | `gen_uuid_v4()` |

`ToString()` y `Convert.ToString()` se traducen de la siguiente forma:

| Tipo del valor | Traducción |
| --- | --- |
| `short` / `int` / `long` / `double` / `Guid` / `char` | `CAST(x AS STRING)` |
| `bool` | `True` o `False`, como en .NET |
| `decimal` / `float` / tipos de fecha y hora | No se traduce. El texto del servidor es diferente del texto de .NET. |

Los métodos `Trim` aceptan arrays de caracteres constantes.

Una subcadena que pasa del final del texto devuelve el texto disponible, o una
cadena vacía. En .NET, la misma llamada lanza una excepción.

`string.Compare(...)` y `a.CompareTo(b)` se traducen cuando comparas el
resultado con cero. Esto es útil para la paginación por keyset:

```csharp
List<Item> page = await ctx.Items
    .Where(i => i.Seq > cursorSeq ||
        (i.Seq == cursorSeq &&
         string.Compare(i.Code, cursorCode, StringComparison.Ordinal) > 0))
    .OrderBy(i => i.Seq)
    .ThenBy(i => i.Code)
    .Take(100)
    .ToListAsync();
```

Los helpers de expresiones regulares se mapean a las funciones de regex de
CamusDB:

```csharp
using System.Text.RegularExpressions;

List<Person> people = await ctx.People
    .Where(p => Regex.IsMatch(p.Email, "^[^@]+@[^@]+\\.[a-z]+$",
        RegexOptions.IgnoreCase))
    .Where(p => EF.Functions.RegexpLike(p.Name, "^[A-Z]"))
    .ToListAsync();
```

`Regex.IsMatch` y `Regex.Replace` se traducen. `EF.Functions` también tiene
helpers `Regexp*`, como `RegexpCount` y `RegexpSubstr`.

### Matemáticas y aritmética de fechas {#math-and-date-arithmetic}

Los siguientes métodos de `Math` se traducen a funciones del servidor:

| .NET | SQL |
| --- | --- |
| `Math.Abs` / `Math.Sign` | `abs` / `sign`. `Sign` de un `decimal` no se traduce. |
| `Math.Ceiling` / `Math.Floor` / `Math.Truncate` | `ceil` / `floor` / `trunc` |
| `Math.Sqrt` / `Math.Exp` / `Math.Pow` | `sqrt` / `exp` / `pow` |
| `Math.Log(x)` / `Math.Log10(x)` | `ln(x)` / `log10(x)` |
| `Math.Log(x, b)` | `log(b, x)` |
| `Math.Sin` / `Math.Cos` / `Math.Tan` | `sin` / `cos` / `tan` |
| `Math.Asin` / `Math.Acos` / `Math.Atan` / `Math.Atan2` | `asin` / `acos` / `atan` / `atan2` |
| `Math.Max` / `Math.Min` | `GREATEST` / `LEAST`. Necesitan CamusDB 0.18.4 o posterior. |

`Math.Round` se traduce a `round` solo con `MidpointRounding.AwayFromZero`. El
redondeo bancario por defecto y los métodos de `MathF` no se admiten.

Las siguientes partes de fechas se ejecutan en el servidor:

| Tipo | Partes |
| --- | --- |
| `DateTime` | `Year` / `Month` / `Day` / `DayOfWeek` / `DayOfYear` / `Hour` / `Minute` / `Second` / `Millisecond` |
| `DateOnly` | `Year` / `Month` / `Day` / `DayOfWeek` / `DayOfYear` |
| `DateTimeOffset` | No se admite. |

`Date` y `TimeOfDay` se traducen a truncamiento y resta. Todos los valores
temporales están en UTC.

```csharp
TimeSpan limit = TimeSpan.FromHours(1);
var slow = await ctx.Jobs
    .Where(j => j.Started > DateTime.UtcNow.AddDays(-7)
        && j.Finished - j.Started > limit)
    .Select(j => new { j.Name, Duration = j.Finished - j.Started })
    .ToListAsync();
```

La aritmética de fechas y la aritmética de `TimeSpan` se traducen a
[expresiones de intervalo](/docs/data-types#intervals):

- Se hace un cast de las duraciones de los parámetros a `INTERVAL`, y las
  diferencias entre timestamps se leen como `TimeSpan`.
- `AddYears` y `AddMonths` usan aritmética de calendario. `DateOnly.AddDays` usa
  aritmética de fechas.
- `TimeSpan.FromDays` y los métodos relacionados también aceptan columnas.
- `DateTime.UtcNow` y `DateTimeOffset.UtcNow` usan el `now()` de la
  transacción.

`DateTime.Now` y `DateTime.Today` no se admiten. Los miembros de componentes y
los miembros `Total*` de `TimeSpan` tampoco se admiten.

### Concatenación e interpolación de cadenas {#string-concatenation-and-interpolation}

El `+` de cadenas y `string.Concat` se traducen al `||` de SQL. Un operando
`NULL` se trata como una cadena vacía, como en C#. La interpolación de cadenas
simple también se traduce:

```csharp
var people = await ctx.People
    .Where(p => $"{p.First} {p.Last}" == "Ada Lovelace")
    .ToListAsync();
```

La interpolación admite argumentos de cadena y enteros en placeholders simples.
Los especificadores de formato y la alineación no se traducen. Los otros tipos de
argumentos tampoco se traducen. EF Core puede dar formato a estos valores en el
cliente, en la proyección final. En un filtro o en un ordenamiento, producen un
error de traducción.

### Operaciones de conjuntos {#set-operations}

| LINQ | SQL |
| --- | --- |
| `Union` | `UNION` |
| `Concat` | `UNION ALL` |
| `Intersect` | `INTERSECT` |
| `Except` | `EXCEPT` |

Para el comportamiento del servidor, consulta
[Combina resultados de consultas](/docs/sql-queries#set-operations).

## Documentos JSON {#json-documents}

Las propiedades de documentos se mapean a `JSONB`. Una propiedad string necesita
`HasColumnType("jsonb")`. Para un índice GIN, usa `HasMethod("gin")`:

```csharp
modelBuilder.Entity<Event>(b =>
{
    b.Property(e => e.Payload).HasColumnType("jsonb");
    b.HasIndex(e => e.Payload).HasMethod("gin");
});

var events = await ctx.Events
    .Where(e => EF.Functions.JsonContains(e.Payload, """{"kind": "login"}"""))
    .Where(e => EF.Functions.JsonExists(e.Payload, "user"))
    .ToListAsync();
```

Los otros helpers `EF.Functions.Json*`, como `JsonExistAny` y `JsonTypeof`,
también se traducen a las funciones `jsonb_*` que corresponden. Un predicado
compatible de nivel superior puede usar el índice GIN.

El proveedor compara el contenido de una propiedad `JsonNode`. Esto significa
que un cambio en el nodo se guarda. Para cambiar un valor `JsonDocument` o
`JsonElement`, reemplázalo. El acceso a miembros JSON, como
`RootElement.GetProperty(...)`, no se traduce. El mapeo `ToJson()` de tipos
owned o de tipos complejos de EF Core tampoco se traduce. Para los operadores de
documentos, usa SQL sin procesar. Para más información, consulta
[Documentos JSON](/docs/json).

## Consultas vectoriales {#vector-queries}

Declara un embedding `float[]` o `byte[]` con `IsVector`:

```csharp
public sealed class SearchDocument
{
    public string Id { get; set; } = "";
    public string Kind { get; set; } = "";
    public float[] Embedding { get; set; } = [];
}
```

Configura la propiedad en `OnModelCreating`:

```csharp
modelBuilder.Entity<SearchDocument>(b =>
{
    b.Property(d => d.Embedding).IsRequired().IsVector(768);
});
```

`IsVector(768)` define lo siguiente:

- El tipo de columna `BYTES(3072)`, que son 4 bytes por cada dimensión.
- `STORAGE PLAIN`. Un `HasStorage` posterior puede cambiar la estrategia de
  almacenamiento.
- Una comprobación de dimensiones llamada `CK_{table}_{column}_dims`.

Un valor `NULL` pasa la comprobación de dimensiones. Para no permitir `NULL`,
agrega `IsRequired()`. Para `float[]`, el proveedor empaqueta los valores, y
detecta los cambios en los elementos del array.

Para hacer un ranking de las filas, usa los helpers vectoriales con un vector de
consulta `float[]`:

```csharp
float[] query = await EmbedAsync("warehouse safety");
var nearest = await ctx.Set<SearchDocument>()
    .Where(d => d.Kind == "manual")
    .OrderBy(d => EF.Functions.L2Distance(d.Embedding, query))
    .Take(10)
    .ToListAsync();
```

El vector de consulta usa el mapeo de la columna, y se envía como bytes
empaquetados. Para una propiedad `byte[]`, empaqueta el vector de consulta con
`CamusVector.ToBytes(...)`.

Para dejar un embedding fuera de las cargas normales de entidades, usa
`IsVector(768, loadWithEntity: false)`. La propiedad debe ser obligatoria. Así,
un valor `NULL` significa que el vector no se cargó:

- Una consulta lee el vector si lo nombra, por ejemplo en un filtro o en un
  ordenamiento.
- `SaveChanges` no reemplaza un vector guardado con el `NULL` de un vector que
  no se cargó. Esto también se aplica a una entidad desconectada que se pasa a
  `Update`.
- Otras formas, como los includes de colecciones y las consultas divididas,
  cargan el vector.

Están disponibles los siguientes helpers:

| Helper | Función de SQL | Mejor orden |
| --- | --- | --- |
| `EF.Functions.L2Distance(a, b)` | `l2_distance(a, b)` | ascendente |
| `EF.Functions.CosineDistance(a, b)` | `cosine_distance(a, b)` | ascendente |
| `EF.Functions.InnerProduct(a, b)` | `inner_product(a, b)` | descendente |
| `EF.Functions.VectorDims(v)` | `vector_dims(v)` | no es una métrica de ranking |
| `EF.Functions.OctetLength(v)` | `octet_length(v)` | no es una métrica de ranking |

El ranking vectorial es exacto. Usa un `OrderBy` sobre una distancia con
`Take(k)`. Así, el servidor puede planificar una consulta top-k acotada. Para
más información, consulta [Búsqueda vectorial](/docs/vector-search).

## Transacciones {#transactions}

El proveedor admite las transacciones de EF Core:

```csharp
await using var ctx = new AppDbContext(options);
await using var tx = await ctx.Database.BeginTransactionAsync();

ctx.Robots.Add(new Robot { Name = "R2-D2", Kind = "mechanical", Year = 1977 });
await ctx.SaveChangesAsync();

await tx.CommitAsync();
```

Con un pool de endpoints, todos los comandos de una transacción van al mismo
nodo.

## Valores por defecto de las transacciones {#transaction-defaults}

El aislamiento Serializable es el valor por defecto del servidor. Para definir
las opciones de transacción por defecto de un contexto, usa las opciones del
proveedor:

```csharp
var options = new DbContextOptionsBuilder<AppDbContext>()
    .UseCamusDB("Endpoint=http://localhost:5095;Database=mydb", camus =>
    {
        camus.UseTransactionDefaults(new CamusTransactionOptions
        {
            IsolationLevel = CamusIsolationLevel.Serializable,
            Mode = CamusTransactionMode.ReadWrite,
            Locking = CamusLocking.Optimistic,
        });
    })
    .Options;
```

Para el locking optimista, puedes usar el atajo:

```csharp
var options = new DbContextOptionsBuilder<AppDbContext>()
    .UseCamusDB("Endpoint=http://localhost:5095;Database=mydb", camus =>
    {
        camus.UseOptimisticLocking();
        camus.EnableRetryOnFailure();
    })
    .Options;
```

`UsePessimisticLocking()` define el modo pesimista de forma explícita. Una
opción que no defines viene de la cadena de conexión. Si la cadena de conexión
no la define, se aplica el valor por defecto del servidor.

## Reintenta ante conflictos serializables {#retry-on-serializable-conflicts}

Serializable es el nivel de aislamiento por defecto de CamusDB. Esto significa
que `SaveChangesAsync()` y `CommitTransactionAsync()` pueden fallar cuando una
transacción concurrente gana un conflicto.

Para activar la estrategia de ejecución de EF Core, usa
`EnableRetryOnFailure()`:

```csharp
var options = new DbContextOptionsBuilder<AppDbContext>()
    .UseCamusDB("Endpoint=http://localhost:5095;Database=mydb", camus =>
    {
        camus.EnableRetryOnFailure();
    })
    .Options;
```

La estrategia usa las reglas de reintento del driver. Reintenta los códigos de
conflicto, como `CADB0502`. También reintenta algunos errores transitorios que
su mensaje identifica. Para los detalles, consulta
[Reintentos serializables](/docs/dotnet-driver#serializable-retries).

La estrategia no reintenta `CADB0509` `TransactionFinalizeUnresolved`. Este
código significa que el commit o el rollback todavía no tiene una respuesta
final. Envía de nuevo el mismo commit o rollback para la misma transacción, y no
repitas la unidad de trabajo.

Los ajustes de reintento por defecto son los siguientes:

| Parámetro | Valor por defecto | Descripción |
| --- | --- | --- |
| `maxRetryCount` | `15` | La cantidad máxima de reintentos. |
| `maxRetryDelay` | `1 s` | La espera máxima entre reintentos. |
| `retryDeadline` | `5 s` | El plazo, desde el primer fallo. |
| `medianFirstRetryDelay` | `30 ms` | La espera mediana del primer reintento. |

Puedes cambiarlos:

```csharp
camus.EnableRetryOnFailure(
    maxRetryCount: 5,
    maxRetryDelay: TimeSpan.FromMilliseconds(500),
    retryDeadline: TimeSpan.FromSeconds(3),
    medianFirstRetryDelay: TimeSpan.FromMilliseconds(20));
```

La estrategia de ejecución reintenta una operación de EF, como un
`SaveChangesAsync()`. Para una transacción explícita, inicia la transacción y
haz commit dentro de la estrategia. Así, un reintento repite la transacción desde
el principio.

```csharp
IExecutionStrategy strategy = ctx.Database.CreateExecutionStrategy();

await strategy.ExecuteAsync(async () =>
{
    ctx.ChangeTracker.Clear();
    await using var tx = await ctx.Database.BeginTransactionAsync();

    Robot robot = await ctx.Robots.SingleAsync(r => r.Name == "R2-D2");
    robot.Year = 1978;
    await ctx.SaveChangesAsync();

    await tx.CommitAsync();
});
```

`ChangeTracker.Clear()` quita las entidades de un intento que falló. Si inicias
una transacción fuera de la estrategia, la primera consulta o el primer
`SaveChangesAsync()` dentro de ella lanza `InvalidOperationException`. Es la
regla estándar de EF Core para una estrategia que reintenta.

## Sentencias preparadas {#prepared-statements}

El driver de .NET prepara automáticamente las consultas de EF Core y las
sentencias de `SaveChangesAsync()`, después de que el mismo SQL se ejecutó
suficientes veces. No necesitas configuración de EF ni llamadas a `Prepare()`.
Las consultas LINQ y las escrituras del seguimiento de cambios suelen producir el
mismo SQL parametrizado para cada operación. Esto significa que se benefician de
la preparación.

Una ejecución preparada se comporta como una inline, también en las
transacciones y en la caché de resultados de consultas.

Para cambiar la política, usa las claves de la cadena de conexión:

```csharp
var options = new DbContextOptionsBuilder<AppDbContext>()
    .UseCamusDB(
        "Endpoint=http://localhost:5095;Database=mydb;MaxAutoPrepare=256;AutoPrepareMinUsages=2")
    .Options;
```

`MaxAutoPrepare=0` desactiva la preparación automática. Para más información,
consulta [Sentencias preparadas](/docs/dotnet-driver#prepared-statements) en la
página del driver, y
[Parámetros y sentencias preparadas](/docs/prepared-statements).

## Caché de resultados de consultas {#query-result-cache}

Para usar la caché de resultados de consultas de CamusDB en una consulta LINQ,
agrega `WithCache(...)`. El proveedor agrega el hint `{cache=...}` al SQL
generado:

```csharp
using CamusDB.EntityFrameworkCore;

List<Order> recent = await ctx.Orders
    .Where(o => o.Status == 1)
    .OrderByDescending(o => o.Total)
    .Take(20)
    .WithCache("recent_orders", ttl: TimeSpan.FromSeconds(30), strict: true)
    .ToListAsync();
```

La caché se aplica a las lecturas en autocommit de una sola tabla. Una consulta
con un join, una consulta a través de una vista y una consulta en una
transacción explícita leen directamente del almacenamiento.

Para desalojar entradas de la caché, usa `EvictCacheAsync(...)` o
`EvictAllCacheAsync()` en la `CamusConnection`. Para más información, consulta
[Caché de resultados de consultas](/docs/query-result-cache).

## Migraciones {#migrations}

El proveedor incluye servicios en tiempo de diseño. Esto significa que las
herramientas estándar de EF pueden encontrarlo:

```bash
dotnet ef migrations add InitialCreate
dotnet ef database update
```

Se admiten las siguientes operaciones de migración:

| Operación | Forma de SQL |
| --- | --- |
| Crear una tabla | `CREATE TABLE IF NOT EXISTS ...` |
| Eliminar una tabla | `DROP TABLE ...` |
| Cambiar el nombre de una tabla | `ALTER TABLE ... RENAME TO ...` |
| Agregar una columna | `ALTER TABLE ... ADD COLUMN ...` |
| Eliminar una columna | `ALTER TABLE ... DROP COLUMN ...` |
| Cambiar el nombre de una columna | `ALTER TABLE ... RENAME COLUMN ... TO ...` |
| Cambiar la nulabilidad de una columna | `ALTER TABLE ... ALTER COLUMN ... SET NOT NULL` o `DROP NOT NULL` |
| Agregar una restricción CHECK | `ALTER TABLE ... ADD CONSTRAINT ... CHECK (...)` |
| Eliminar una restricción CHECK | `ALTER TABLE ... DROP CONSTRAINT ...` |
| Agregar una clave foránea | `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY ... REFERENCES ...` |
| Eliminar una clave foránea | `ALTER TABLE ... DROP CONSTRAINT ...` |
| Agregar una restricción única / clave alternativa | `CREATE UNIQUE INDEX ...` |
| Eliminar una restricción única / clave alternativa | `ALTER TABLE ... DROP INDEX ...` |
| Crear un índice | `CREATE INDEX IF NOT EXISTS ...` |
| Crear un índice único | `CREATE UNIQUE INDEX IF NOT EXISTS ...` |
| Eliminar un índice | `ALTER TABLE ... DROP INDEX ...` |
| Cambiar el nombre de un índice | `ALTER TABLE ... RENAME INDEX ... TO ...` |
| Definir el comentario de una tabla | `COMMENT ON TABLE ... IS ...` |
| Definir el comentario de una columna | `COMMENT ON COLUMN ... IS ...` |
| Definir el comentario de un índice | `COMMENT ON INDEX ... IS ...` |
| Crear una vista | `CREATE VIEW ... AS SELECT ...` |
| Eliminar una vista | `DROP VIEW ...` |
| Cambiar el nombre de una vista | `ALTER VIEW ... RENAME TO ...` |
| Vaciar una tabla | `TRUNCATE TABLE ...` |
| Datos semilla | `INSERT INTO ... VALUES (...)` |
| SQL sin procesar | Se envía tal como está escrito. |

Ejemplo:

```csharp
public partial class AddStockColumn : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<int>(
            name: "Stock",
            table: "products",
            type: "int64",
            nullable: false,
            defaultValue: 0);

        migrationBuilder.CreateIndex(
            name: "idx_products_name",
            table: "products",
            column: "Name",
            unique: true);

        migrationBuilder.AddCheckConstraint(
            name: "ck_products_stock",
            table: "products",
            sql: "Stock >= 0");
    }
}
```

Una migración puede cambiar la nulabilidad de una columna si el tipo almacenado
no cambia. No se admite un cambio del tipo de la columna.

`DropCheckConstraint` emite `DROP CONSTRAINT`. CamusDB encuentra la restricción
`CHECK` con nombre o la restricción `NOT NULL` con nombre.

## Comentarios {#comments}

Para los comentarios de tablas y de columnas, usa la API `HasComment` de EF
Core. Para los comentarios de índices, usa la extensión `HasComment` del
proveedor:

```csharp
modelBuilder.Entity<User>(b =>
{
    b.ToTable("users", t => t.HasComment("Application users"));
    b.Property(u => u.Email).HasComment("Unique login email address");
    b.HasIndex(u => u.Email, "email_idx").HasComment("Lookup by login email");
});
```

Cuando un comentario cambia, las migraciones emiten `COMMENT ON ...`. Cuando
quitas un comentario, emiten `COMMENT ON ... IS NULL`. EF Core no tiene una API
de modelo para los comentarios de bases de datos. Usa SQL sin procesar:

```csharp
migrationBuilder.Sql("COMMENT ON DATABASE app IS 'Application database'");
```

Los comentarios ayudan a las personas y a los agentes de IA que inspeccionan la
base de datos a través del servidor MCP de CamusDB.

## Vistas {#views}

Para mapear una entidad de solo lectura a una vista de CamusDB, usa
`ToView(...)`:

```csharp
modelBuilder.Entity<OpenOrder>().HasNoKey().ToView("open_orders");
```

EF Core no crea migraciones de vistas. El proveedor tiene helpers de migración
para ellas:

```csharp
protected override void Up(MigrationBuilder migrationBuilder)
{
    migrationBuilder.CreateView(
        "open_orders",
        "SELECT id, customer, total FROM orders WHERE status = 'open'");

    migrationBuilder.CreateView(
        "order_summary",
        "SELECT customer, SUM(total) AS total FROM orders GROUP BY customer",
        columns: ["customer", "total"],
        orReplace: true);

    migrationBuilder.RenameView("open_orders", "active_orders");
}

protected override void Down(MigrationBuilder migrationBuilder)
{
    migrationBuilder.DropView("order_summary", ifExists: true);
    migrationBuilder.DropView("active_orders", ifExists: true);
}
```

Usa `HasNoKey()` para el tipo de proyección de una vista, y no lo guardes con
`SaveChanges()`. Una lectura a través de una vista puede usar joins y
agregación. Sin embargo, la caché de resultados de consultas no se aplica a
ella.

Una vista materializada guarda sus filas. Para consultarla, mapéala como una
tabla, pero no escribas en ella. Para refrescarla, usa SQL:

```csharp
await ctx.Database.ExecuteSqlRawAsync(
    "REFRESH MATERIALIZED VIEW customer_totals");
```

## Vacía tablas {#truncate-tables}

Para vaciar una tabla base sin cargar sus filas en el change tracker, usa
`TruncateTableAsync(...)`:

```csharp
await ctx.Database.TruncateTableAsync("staging_imports");
ctx.ChangeTracker.Clear();
```

`TRUNCATE TABLE` no se permite en una transacción explícita. El esquema y los
índices de la tabla no cambian. Puedes recuperar el contenido anterior durante
el periodo de retención. Para más información, consulta
[TRUNCATE TABLE](/docs/truncate-table).

## Relaciones y claves foráneas {#relationships-and-foreign-keys}

Las migraciones y `EnsureCreated()` crean una restricción `FOREIGN KEY` de
CamusDB para cada relación del modelo de EF:

```csharp
modelBuilder.Entity<Customer>()
    .HasMany(c => c.Orders)
    .WithOne()
    .HasForeignKey(o => o.CustomerId);
```

El servidor comprueba la restricción al final de cada sentencia, en la
transacción de la sentencia:

- Una fila hija que no tiene una fila padre devuelve `CADB0304`.
- Eliminar una clave padre referenciada devuelve `CADB0305`.
- Actualizar una clave padre referenciada devuelve `CADB0306`.

El servidor admite las acciones `NO ACTION` y `RESTRICT`. EF Core usa la
eliminación en cascada por defecto para las relaciones obligatorias. El
proveedor envía las otras acciones, como `Cascade`, como `NO ACTION`. EF Core
aplica estas acciones a las entidades dependientes que el contexto rastrea. Si
las entidades dependientes no se rastrean, elimínalas primero. También puedes
usar `DeleteBehavior.Restrict`.

Una clave foránea necesita un índice cuyas columnas iniciales sean las columnas
que hacen la referencia. Las migraciones usan el índice que EF crea para la
relación. Si el modelo no tiene un índice para ella, `EnsureCreated()` deja que
el servidor cree uno.

Para usar las relaciones de EF para el orden y la navegación, sin crear
restricciones de clave foránea, usa `UseForeignKeyConstraints(false)`:

```csharp
optionsBuilder.UseCamusDB(connectionString, o =>
    o.UseForeignKeyConstraints(false));
```

## Concurrencia {#concurrency}

El proveedor admite dos estilos de concurrencia optimista de EF Core.

`[Timestamp]` o `IsRowVersion()` en una propiedad `byte[]` crea un token de
versión de fila que gestiona el proveedor. El proveedor escribe un token nuevo
en cada inserción y en cada actualización. EF agrega el token original a la
condición de la actualización:

```csharp
public sealed class Document
{
    public string Id { get; set; } = "";
    public string Body { get; set; } = "";

    [Timestamp]
    public byte[] Version { get; set; } = [];
}
```

Una escritura desactualizada lanza `DbUpdateConcurrencyException`.

`[ConcurrencyCheck]` se admite en propiedades enteras (`short`, `int` o
`long`):

```csharp
public sealed class Order
{
    public string Id { get; set; } = "";
    public string Status { get; set; } = "";

    [ConcurrencyCheck]
    public long Version { get; set; }
}
```

Incrementa la versión en el código de tu aplicación antes de guardar:

```csharp
order.Status = "shipped";
order.Version++;
await ctx.SaveChangesAsync();
```

En una transacción explícita, `SaveChangesAsync()` puede tener éxito y después
puede ocurrir un conflicto en `CommitTransactionAsync()`. Con el locking
optimista, los conflictos se comprueban en el commit. Para más información,
consulta
[Estrategia de locking](/docs/serializable-transactions#pessimistic-and-optimistic-locking).

## Limitaciones actuales {#current-limitations}

El proveedor no emula las funcionalidades de base de datos que CamusDB no
admite:

- El servidor admite claves foráneas `NO ACTION` y `RESTRICT`. EF aplica las
  otras acciones a las entidades dependientes que rastrea.
- No se admiten ciclos de claves foráneas entre dos o más tablas. Una tabla
  puede referenciarse a sí misma.
- No se admiten columnas calculadas.
- `ALTER COLUMN` solo puede cambiar la nulabilidad. Para cambiar el tipo
  almacenado, escribe una migración manual.
- Las migraciones no pueden agregar ni eliminar una clave primaria.
- Los predicados sobre arrays se limitan a las traducciones de
  [Mapeo de tipos](#type-mapping).
- Las escrituras masivas no admiten joins externos.

El modelo tiene estas limitaciones:

- Una clave debe ser una propiedad `string`, `Guid`, `short`, `int` o `long`.
- `[ConcurrencyCheck]` es para propiedades `short`, `int` y `long`. Para una
  versión de fila `byte[]`, usa `[Timestamp]` o `IsRowVersion()`.
- Los embeddings vectoriales se guardan en columnas `BYTES`. No hay un tipo
  vectorial separado.
- Un valor `NUMERIC` con más dígitos significativos que un `decimal` de .NET
  lanza una excepción cuando se lee en una propiedad `decimal`. Si esos valores
  pueden aparecer, mapea la propiedad como `string`.
