---
sidebar_position: 7.1
description: "CamusDB.Client es el proveedor ADO.NET de CamusDB. Conecta aplicaciones .NET con conexiones, comandos, lectores de datos y transacciones estándar, sobre HTTP/JSON o gRPC."
translation_source: 2fb7c51e8a2f735f59e08db08ff3c2dfe7145802
---

# Driver de .NET

`CamusDB.Client` conecta una aplicación .NET con CamusDB. Es un proveedor
ADO.NET. ADO.NET es la interfaz estándar de bases de datos de .NET, y funciona
igual con cada base de datos. Esto significa que el código ADO.NET que
escribiste para otra base de datos se lee igual con CamusDB.

Los otros paquetes de .NET se basan en el driver. El driver también te da acceso
directo a funcionalidades de CamusDB, como el transporte gRPC y las sentencias
preparadas. Tú usas métodos de ADO.NET y valores de .NET, y el driver gestiona
el protocolo de red y los handles de transacción. Esta página describe
`CamusDB.Client` 0.19.10.

## Qué paquete de .NET usar {#which-net-package-to-use}

| Paquete | Qué te da | Elígelo cuando | Frameworks de destino |
| --- | --- | --- | --- |
| [`CamusDB.Client`](/docs/dotnet-driver) | El driver ADO.NET. | Quieres control total del texto SQL y de cada comando. | `net8.0`, `net9.0`, `net10.0` |
| [`CamusDB.Dapper`](/docs/dapper) | Dapper sobre la misma conexión. Tú escribes el SQL, y Dapper mapea cada fila a un objeto de C#. | Escribes SQL, pero no quieres leer cada columna a mano. | `net8.0`, `net9.0`, `net10.0` |
| [`CamusDB.EntityFrameworkCore`](/docs/ef-core) | El proveedor de EF Core, con consultas LINQ y migraciones. | Tu modelo de datos son clases de C#, y EF Core escribe el SQL. | `net10.0`, `net11.0` |

Los tres paquetes comparten el mismo driver, y puedes usar más de uno en una
aplicación.

Para las pruebas de integración, [Testcontainers](/docs/testcontainers) inicia
un servidor temporal de CamusDB en Docker, y da cadenas de conexión para estos
paquetes. Para la orquestación local, las
[integraciones de .NET Aspire](/docs/aspire) conectan tu AppHost y tus servicios
con recursos de base de datos.

Usa el driver directamente en estos casos:

- Quieres control total del texto SQL.
- Usas funcionalidades del SQL de CamusDB que un ORM no expone.
- Quieres una dependencia pequeña, y no necesitas EF Core.
- Quieres controlar cada transacción de forma explícita.

## Aplicación de ejemplo {#sample-application}

CamusBank usa `CamusDB.Client` directamente para las transferencias y sus
reintentos. Consulta el
[ejemplo avanzado de CamusBank](/docs/advanced-samples#camusbank).

## Instala el paquete {#install}

```bash
dotnet add package CamusDB.Client
```

## Abre una conexión {#open-a-connection}

```csharp
using CamusDB.Client;

await using CamusConnection connection =
    new(new CamusConnectionStringBuilder(
        "Endpoint=http://localhost:5095;Database=test"));

await connection.OpenAsync();
```

`ChangeDatabase("otherdb")` cambia la base de datos de destino de la conexión.
La base de datos debe existir. Si la aplicación la crea, consulta
[Administración de bases de datos](#database-administration).

## Ejecuta DDL {#run-ddl}

Usa `CreateCamusCommand(...)` para las sentencias SQL:

```csharp
await using CamusCommand ddl = connection.CreateCamusCommand("""
    CREATE TABLE robots (
        id OID PRIMARY KEY NOT NULL,
        name STRING NOT NULL,
        kind STRING,
        year INT64,
        price FLOAT64,
        enabled BOOL
    )
    """);

bool created = await ddl.ExecuteDDLAsync();
```

`ExecuteDDLAsync()` también sirve para otro DDL de CamusDB, por ejemplo:

- Restricciones, como `CHECK` y las restricciones `NOT NULL` con nombre.
- Operaciones de índices y cambios de nombre de tablas.
- `TRUNCATE TABLE`.
- DDL de funciones inline y de extensiones, también con cuerpos entre comillas
  de dólar.
- Cambios de esquema que no tienen un método helper.

## Inserta filas {#insert-rows}

Para insertar filas, usa el helper de inserción o SQL con parámetros.

### Helper de inserción {#insert-helper}

```csharp
using CamusDB.Core.Util.ObjectIds;

await using CamusInsertCommand insert = connection.CreateInsertCommand("robots");

insert.Parameters.Add("id", ColumnType.Id, CamusObjectIdGenerator.Generate());
insert.Parameters.Add("name", ColumnType.String, "T-800");
insert.Parameters.Add("kind", ColumnType.String, "cyborg");
insert.Parameters.Add("year", ColumnType.Integer64, 1984);
insert.Parameters.Add("price", ColumnType.Float64, 10.0);
insert.Parameters.Add("enabled", ColumnType.Bool, true);

int inserted = await insert.ExecuteNonQueryAsync();
```

### SQL con parámetros {#parameterized-sql}

```csharp
await using CamusCommand insert = connection.CreateCamusCommand("""
    INSERT INTO robots (id, name, year, kind, price, enabled)
    VALUES (GEN_ID(), @name, @year, @kind, @price, @enabled)
    """);

insert.Parameters.Add("@name", ColumnType.String, "R2-D2");
insert.Parameters.Add("@year", ColumnType.Integer64, 1977);
insert.Parameters.Add("@kind", ColumnType.String, "mechanical");
insert.Parameters.Add("@price", ColumnType.Float64, 25.5);
insert.Parameters.Add("@enabled", ColumnType.Bool, true);

int inserted = await insert.ExecuteNonQueryAsync();
```

### RETURNING {#returning}

Para una escritura con una lista `RETURNING`, usa `ExecuteReaderAsync()` o
`ExecuteScalarAsync()`:

```csharp
await using CamusCommand update = connection.CreateCamusCommand("""
    UPDATE robots
    SET year = @year
    WHERE name = @name
    RETURNING id, name, year
    """);

update.Parameters.Add("@name", ColumnType.String, "R2-D2");
update.Parameters.Add("@year", ColumnType.Integer64, 1977);

await using CamusDataReader returned = await update.ExecuteReaderAsync();
while (await returned.ReadAsync())
{
    string id = returned.GetString(0);
    long year = returned.GetInt64(2);
}

int affected = returned.RecordsAffected;
```

`ExecuteNonQueryAsync()` devuelve la cantidad de filas afectadas. El driver le
indica al servidor que descarte las filas devueltas. Sin embargo, el servidor
valida la lista `RETURNING`, y comprueba el privilegio `SELECT` sobre la tabla.

`ExecuteReaderAsync()` y `ExecuteScalarAsync()` reciben todas las filas
devueltas en una sola respuesta. En gRPC, una respuesta más grande que el límite
de mensajes devuelve `CADB0550` antes del commit. Para un
`INSERT ... SELECT ... RETURNING` grande, usa `ExecuteStreamReaderAsync()`. Así,
las filas se envían en streaming.

## Consulta filas {#query-rows}

Usa `ExecuteReaderAsync()` para leer filas:

```csharp
await using CamusCommand select = connection.CreateSelectCommand(
    "SELECT id, name, year FROM robots WHERE year = @year");

select.Parameters.Add("@year", ColumnType.Integer64, 1977);

await using CamusDataReader reader = await select.ExecuteReaderAsync();

while (await reader.ReadAsync())
{
    string id = reader.GetString(0);
    string name = reader.GetString(1);
    long year = reader.GetInt64(2);
}
```

`ExecuteReaderAsync()` lee el resultado completo antes de devolver. Para un
`SELECT` grande, usa `ExecuteStreamReaderAsync()`. Lee las filas a medida que
llegan desde el endpoint de streaming del servidor:

```csharp
await using CamusCommand select = connection.CreateSelectCommand(
    "SELECT id, name, year FROM robots WHERE year > @year");

select.Parameters.Add("@year", ColumnType.Integer64, 1900);

await using CamusDataReader reader =
    await select.ExecuteStreamReaderAsync();

while (await reader.ReadAsync())
{
    string name = reader.GetString(1);
    long year = reader.GetInt64(2);
}
```

El camino de streaming usa la misma API del lector. No muestra los metadatos de
la caché. Después de entregar filas, no puede volver a ejecutar la sentencia
tras un conflicto serializable. Si necesitas el reintento automático de una
sentencia, usa el lector con buffer.

El lector tiene los getters con tipo estándar, como `GetString` o `GetInt64`.
`GetFieldValue<T>` lee otros tipos que el proveedor admite, como `DateOnly`.
`IsDBNull` comprueba si un valor es `NULL`.

### Consultas y escrituras WITH {#with-queries-and-writes}

Usa las API normales de consulta y de ejecución para las
[consultas WITH](/docs/sql-queries#with-queries), también con una escritura
después de la cláusula `WITH`. El driver encuentra la sentencia principal
después de las definiciones de las CTE. Esto significa que
`WITH ... UPDATE ... RETURNING` se trata como una escritura que devuelve filas.
Se manejan los comentarios iniciales y los cuerpos entre comillas de dólar, y
las sentencias `WITH` se pueden preparar. Las escrituras con join siguen las
reglas de [UPDATE FROM y DELETE USING](/docs/sql-writes#joined-writes).

## Parámetros {#parameters}

Los parámetros son solo de entrada. Se admiten las siguientes correspondencias
de valores:

| Tipo de Camus | Valores de .NET habituales |
| --- | --- |
| `ColumnType.Id` | `string`, `Guid`, `CamusObjectIdValue` |
| `ColumnType.Uuid` | `Guid`, `string` con un UUID canónico |
| `ColumnType.String` | `string` |
| `ColumnType.Integer64` | `short`, `int`, `long` y otros valores enteros |
| `ColumnType.Numeric` | `decimal`, `string` con texto decimal, valores enteros |
| `ColumnType.Float64` | `double`, `decimal` y otros valores de punto flotante |
| `ColumnType.Float32` | `float` y otros valores de punto flotante |
| `ColumnType.Bool` | `bool` |
| `ColumnType.Bytes` | `byte[]`, `ReadOnlyMemory<byte>`, `Memory<byte>`, `ArraySegment<byte>`, `IEnumerable<byte>` |
| `ColumnType.Date` | `DateOnly`, `DateTime`, `DateTimeOffset`, `string` con una fecha/hora ISO |
| `ColumnType.DateTime` | `DateTime`, `DateTimeOffset`, `string` con una fecha/hora ISO |
| `ColumnType.Array` | `IEnumerable` de un tipo escalar admitido |
| `ColumnType.Null` | `null`, `DBNull.Value` |

Ejemplos:

```csharp
command.Parameters.Add("@id", ColumnType.Id, Guid.NewGuid());
command.Parameters.Add("@ref", ColumnType.Uuid, Guid.NewGuid());
command.Parameters.Add("@count", ColumnType.Integer64, 5);
command.Parameters.Add("@total", ColumnType.Numeric, 123.45m);
command.Parameters.Add("@price", ColumnType.Float64, 19.99);
command.Parameters.Add("@payload", ColumnType.Bytes, new byte[] { 0xDE, 0xAD });
command.Parameters.Add("@day", ColumnType.Date, new DateOnly(2026, 5, 1));
command.Parameters.Add("@happened", ColumnType.DateTime, DateTimeOffset.UtcNow);
command.Parameters.Add("@note", ColumnType.Null, null);
```

Para un array, pasa `isArray: true`. Define el tipo de los elementos de forma
explícita cuando el array está vacío o todos sus valores son `NULL`:

```csharp
command.Parameters.Add(
    "@tags",
    ColumnType.Integer64,
    new long[] { 1, 2, 3 },
    isArray: true);

command.Parameters.Add(
    "@empty_tags",
    ColumnType.String,
    Array.Empty<string>(),
    isArray: true);
```

El driver convierte las fechas y las fechas con hora a UTC antes de enviarlas.
Los valores `DATE` se guardan a medianoche UTC, y los valores `DATETIME` se leen
con `DateTimeKind.Utc`.

## Tipos de datos {#data-types}

| Tipo de DDL de SQL | Tipo del driver | Tipo habitual de lectura/escritura |
| --- | --- | --- |
| `OID`, `OBJECT_ID` | `ColumnType.Id` | `string`, `Guid`, `CamusObjectIdValue` |
| `UUID`, `GUID` | `ColumnType.Uuid` | `Guid` |
| `STRING`, `STRING(N)` | `ColumnType.String` | `string` |
| `INT64`, `BIGINT`, `INT`, `INTEGER`, `SMALLINT` | `ColumnType.Integer64` | `long`, `int`, `short` |
| `NUMERIC`, `DECIMAL` | `ColumnType.Numeric` | `decimal`, `string` decimal exacto |
| `FLOAT64` | `ColumnType.Float64` | `double` |
| `FLOAT32`, `REAL` | `ColumnType.Float32` | `float` |
| `BOOL`, `BOOLEAN` | `ColumnType.Bool` | `bool` |
| `BYTES`, `BLOB` | `ColumnType.Bytes` | `byte[]` |
| `DATE` | `ColumnType.Date` | `DateOnly`, `DateTime` |
| `DATETIME`, `TIMESTAMP` | `ColumnType.DateTime` | `DateTime`, `DateTimeOffset` |
| `JSONB`, `JSON` | `ColumnType.Jsonb` | Texto JSON en la lectura. `JsonDocument`, `JsonElement`, `JsonNode` o texto con tipo en la escritura. |
| `ARRAY(T)` | `ColumnType.Array` | `object?[]` en la lectura, `IEnumerable` en la escritura |

Las declaraciones de enteros comparten `ColumnType.Integer64` y los mismos
valores en el protocolo de red. El servidor comprueba el
[rango declarado de la columna](/docs/data-types#integer-type-names).

Guarda los UUID en una columna `UUID` nativa, y no como texto en un `STRING`. El
tipo nativo es más compacto, y se compara como un valor de ancho fijo.

`NUMERIC` es un tipo decimal exacto con precisión y escala fijas. Un parámetro
`decimal` se vincula como `NUMERIC`. Para un valor con más dígitos de los que
puede contener un `decimal` de .NET, usa `ColumnType.Numeric` con un `string`.
Lee los valores pequeños con `GetDecimal()` o `GetFieldValue<decimal>()`. Para
leer cualquier valor de forma exacta, usa `GetString()`.

### Intervalos {#intervals}

Usa parámetros `TimeSpan` para las duraciones fijas, y `CamusInterval` para los
intervalos de calendario. Los dos se vinculan como texto ISO 8601. Haz un cast
del parámetro en el SQL. Así, el servidor lo trata como un intervalo:

```csharp
await using CamusCommand command = connection.CreateCamusCommand("""
    SELECT finished - started AS duration FROM jobs
    WHERE finished - started > CAST(@limit AS INTERVAL)
    """);
command.Parameters.Add("limit", ColumnType.Null, TimeSpan.FromHours(1));
await using CamusDataReader reader = await command.ExecuteReaderAsync();
while (await reader.ReadAsync())
{
    CamusInterval duration = reader.GetInterval(0);
    Console.WriteLine(duration);
}
```

Los resultados de intervalo tienen metadatos `STRING`. `GetString()` devuelve su
texto ISO 8601, y `GetInterval()` o `GetFieldValue<CamusInterval>()` analiza
las tres partes. `GetTimeSpan()` y `GetFieldValue<TimeSpan>()` leen los
intervalos que no tienen meses. Una parte de meses lanza
`InvalidCastException`. `CamusInterval.Parse()` y `ToTimeSpan()` hacen la misma
conversión fuera de un lector.

Los meses no se pueden convertir en una duración fija, porque la longitud de un
mes varía.
Los intervalos son [valores de expresiones](/docs/data-types#intervals), y las
columnas de tabla y los elementos de array no pueden ser intervalos. Para enviar
un array de textos de intervalo, define `ArrayElementType = ColumnType.String`.

### Documentos JSON {#json-documents}

Usa parámetros JSONB para guardar y consultar [documentos JSON](/docs/json).
Los valores de `System.Text.Json`, como `JsonElement`, son `ColumnType.Jsonb`.
Para texto sin procesar, define el tipo de forma explícita:

```csharp
using System.Text.Json;

await using CamusCommand command = connection.CreateCamusCommand(
    "SELECT payload FROM events WHERE payload @> @filter");
command.Parameters.Add("filter", ColumnType.Jsonb, """{"kind": "login"}""");
await using CamusDataReader reader = await command.ExecuteReaderAsync();
while (await reader.ReadAsync())
{
    JsonElement payload = reader.GetFieldValue<JsonElement>(0);
}
```

`GetString()` y `GetValue()` devuelven la forma de texto JSON de PostgreSQL,
con los dígitos exactos de los números. `GetFieldValue<T>()` puede analizar un
tipo JSON, como `JsonElement` o `JsonNode`. `CamusJsonb.Format(text)` produce
la misma forma de texto.

Un documento JSON `null` se lee como la cadena `"null"`, y el `NULL` de SQL se
lee como `DBNull`. Sobre REST, un servidor anterior que no admite la opción
`jsonbAsText` no puede distinguir los dos. Los arrays de documentos JSONB no se
admiten. Vincula un solo documento que sea un array JSON.

### Infinito y NaN {#infinity-and-nan}

El driver lee y vincula infinito y NaN, en REST y en gRPC. Usa los valores
especiales de `double`, como `double.NaN`, con `ColumnType.Float64`. Usa los
valores de `float` para `Float32`. El lector devuelve valores de punto flotante
nativos de .NET, también en los arrays de punto flotante. Consulta el
[comportamiento de los valores de punto flotante](/docs/data-types#floating-point-values).

## Transacciones {#transactions}

Para iniciar una transacción, usa `BeginTransactionAsync()`:

```csharp
CamusTransaction tx = await connection.BeginTransactionAsync();

await using CamusCommand insert = connection.CreateCamusCommand("""
    INSERT INTO robots (id, name, year)
    VALUES (GEN_ID(), @name, @year)
    """);

insert.Transaction = tx;
insert.Parameters.Add("@name", ColumnType.String, "HAL 9000");
insert.Parameters.Add("@year", ColumnType.Integer64, 1968);

await insert.ExecuteNonQueryAsync();
await tx.CommitAsync();
```

Para abortar la transacción, usa `await tx.RollbackAsync()`.

Después de un commit, `tx.CommitTimestamp` tiene el timestamp de commit HLC de
la transacción. Es `null` antes del commit, después de un rollback o de un
commit que falló, y para una transacción que no escribió. Dos transacciones que
escriben la misma fila siguen el orden de sus timestamps de commit. Para las
otras reglas de orden, consulta
[Timestamp de commit](/docs/grpc-api#commit-timestamp).

`CamusTransactionOptions` define el comportamiento de concurrencia de una
transacción explícita:

| Opción | Valores | Valor por defecto |
| --- | --- | --- |
| `IsolationLevel` | `Serializable`, `ReadCommitted` | El valor por defecto del servidor, `Serializable`. |
| `Mode` | `ReadWrite`, `ReadOnly` | `ReadWrite` |
| `Locking` | `Pessimistic`, `Optimistic` | El valor por defecto del servidor, `Pessimistic`. |
| `Affinity` | El texto SQL exacto de una sentencia con una ruta aprendida. | `null` |

```csharp
CamusTransaction tx = await connection.BeginTransactionAsync(
    new CamusTransactionOptions
    {
        IsolationLevel = CamusIsolationLevel.Serializable,
        Mode = CamusTransactionMode.ReadWrite,
        Locking = CamusLocking.Optimistic,
    });
```

Para un snapshot serializable de solo lectura, usa las opciones de snapshot
predefinidas:

```csharp
CamusTransaction snapshot =
    await connection.BeginTransactionAsync(CamusTransactionOptions.Snapshot);
```

Los valores por defecto de la cadena de conexión se aplican a las transacciones
y a las sentencias en autocommit:

```text
Endpoint=http://localhost:5095;Database=test;IsolationLevel=Serializable;Locking=Optimistic;TransactionMode=ReadWrite
```

Las opciones de cada transacción tienen prioridad sobre los valores por defecto
de la cadena de conexión, y estos tienen prioridad sobre el valor por defecto
del servidor.

Con el enrutamiento aprendido activado, `BeginTransactionAsync()` puede esperar
hasta la primera sentencia para enviar `BEGIN`. Después, el driver inicia la
transacción en el endpoint aprendido de esa sentencia. Las sentencias
posteriores, y el commit o el rollback, van al mismo endpoint. Si no se conoce
ninguna ruta, el driver usa la rotación de endpoints.

Usa `CamusTransactionOptions.Affinity` cuando una sentencia posterior deba
elegir el endpoint de la transacción. El valor es el texto SQL exacto de esa
sentencia. Con `RoutingMode=Off`, `BeginTransactionAsync()` envía `BEGIN` de
inmediato.

En el modo con enrutamiento, los IDs de la transacción, como `TransactionId`,
son cero hasta que la transacción se inicia. Para distinguir una transacción
diferida de una que ya se inició, usa `IsStarted`.

## Errores {#errors}

Una sentencia que falla lanza `CamusException`, que deriva de `DbException`. Su
propiedad `Code` tiene el código de error de CamusDB, como `CADB0300` para una
clave duplicada. Deberías basar el manejo de errores en `Code`. El texto del
mensaje puede cambiar entre versiones. Para los códigos, consulta
[Códigos de error](/docs/error-codes).

```csharp
catch (CamusException ex) when (ex.Code == "CADB0300")
{
    // Ya existe una fila con esta clave.
}
```

## Reintentos serializables {#serializable-retries}

Serializable es el nivel de aislamiento por defecto. Cuando dos transacciones
serializables de lectura y escritura entran en conflicto, CamusDB aborta una de
ellas. Después, tu aplicación debe repetir esa unidad de trabajo desde el
principio.

`SerializableRetryHelper` se encarga de esto. Trata los siguientes códigos como
reintentables:

| Código | Nombre | Significado |
| --- | --- | --- |
| `CADB0502` | `TransactionConflict` | Un conflicto de locks abortó la transacción. |
| `CADB0504` | `TransactionMustRetry` | Una condición transitoria, como un cambio de [líder](/docs/concepts#leader), agotó los reintentos internos. |
| `CADB0505` | `TransactionLifetimeExceeded` | Una transacción serializable de lectura y escritura estuvo abierta más tiempo que el límite de duración. |

También reintenta un error transitorio cuyo mensaje tiene un marcador, como
`MustRetry` o `AlreadyLocked`. Algunos casos de contención de esquema y de
secuencias no tienen un código propio, y solo el mensaje los identifica.

El helper no reintenta `CADB0509` `TransactionFinalizeUnresolved`. Este código
significa que un commit o un rollback todavía no tiene una respuesta final.
Reintenta la misma finalización en la misma transacción, y no repitas el
trabajo.

Si escribes el bucle de reintentos, usa `SerializableRetryHelper.IsRetryable(...)`:

```csharp
catch (CamusException ex) when (SerializableRetryHelper.IsRetryable(ex))
{
    // Repite toda la transacción desde el principio.
}
```

Para envolver una unidad de trabajo, usa
`SerializableRetryHelper.ExecuteAutocommitAsync(...)`:

```csharp
await SerializableRetryHelper.ExecuteAutocommitAsync(async ct =>
{
    CamusTransaction tx = await connection.BeginTransactionAsync(ct);
    try
    {
        await using CamusCommand update = connection.CreateCamusCommand("""
            UPDATE robots SET price = @price WHERE name = @name
            """);

        update.Transaction = tx;
        update.Parameters.Add("@price", ColumnType.Float64, 99.0);
        update.Parameters.Add("@name", ColumnType.String, "T-800");

        await update.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);
    }
    catch
    {
        await tx.RollbackAsync(ct);
        throw;
    }
}, maxAttempts: 5, cancellationToken);
```

Si el callback devuelve un valor, `ExecuteAutocommitAsync<T>(...)` devuelve el
valor del intento que tuvo éxito.

En una transacción de varias sentencias, no reintentes solo la sentencia que
falló. Inicia una nueva transacción, y ejecuta de nuevo todas las lecturas y
escrituras de la unidad:

```csharp
const int MaxAttempts = 5;

for (int attempt = 1; ; attempt++)
{
    CamusTransaction tx = await connection.BeginTransactionAsync();
    try
    {
        long balance = await ReadBalance(tx, accountId);
        if (balance < amount)
            throw new InvalidOperationException("Insufficient funds");

        await Debit(tx, accountId, balance - amount);
        await tx.CommitAsync();
        break;
    }
    catch (CamusException ex) when (SerializableRetryHelper.IsRetryable(ex))
    {
        await tx.RollbackAsync();
        if (attempt >= MaxAttempts)
            throw;

        await Task.Delay(Math.Min(20 * (1 << (attempt - 1)), 400));
    }
    catch
    {
        await tx.RollbackAsync();
        throw;
    }
}
```

El helper espera 20 ms antes del primer reintento. La espera se duplica hasta
400 ms, con un jitter aleatorio del 25%. Es la misma secuencia de esperas que
usan los helpers de TypeScript y de Python. Antes de `CamusDB.Client` 0.19.10,
el helper esperaba 40 ms antes del primer reintento.

## Sentencias preparadas {#prepared-statements}

El driver prepara automáticamente el SQL repetido. Cuando el mismo SQL se
ejecutó suficientes veces, las ejecuciones posteriores usan una sentencia
preparada. El código de tu aplicación no cambia:

```csharp
for (int i = 0; i < 100; i++)
{
    await using CamusCommand select = connection.CreateSelectCommand(
        "SELECT name FROM robots WHERE year = @year");

    select.Parameters.Add("@year", ColumnType.Integer64, 1984);

    await using CamusDataReader reader = await select.ExecuteReaderAsync();
    while (await reader.ReadAsync())
        Console.WriteLine(reader.GetString(0));
}
```

Por defecto, la primera ejecución es inline, y la segunda prepara la sentencia.
Para cambiar esa política, usa la cadena de conexión:

```csharp
CamusConnectionStringBuilder eager = new(
    "Endpoint=http://localhost:5095;Database=test;MaxAutoPrepare=512;AutoPrepareMinUsages=1");

CamusConnectionStringBuilder off = new(
    "Endpoint=http://localhost:5095;Database=test;MaxAutoPrepare=0");
```

Cuando sabes que una sentencia es frecuente, llama a `Prepare()` o
`PrepareAsync()`:

```csharp
await using CamusCommand insert = connection.CreateCamusCommand("""
    INSERT INTO robots (id, name, year)
    VALUES (GEN_ID(), @name, @year)
    """);

await insert.PrepareAsync();

foreach (Robot robot in robots)
{
    insert.Parameters.Clear();
    insert.Parameters.Add("@name", ColumnType.String, robot.Name);
    insert.Parameters.Add("@year", ColumnType.Integer64, robot.Year);

    await insert.ExecuteNonQueryAsync();
}
```

Una ejecución preparada se comporta como una inline, también en las
transacciones y en la caché de resultados de consultas. ADO.NET vincula los
parámetros por nombre, y el driver asigna cada nombre al orden posicional del
servidor.

El DML y las consultas se pueden preparar. Las otras sentencias se ejecutan
inline. Si el servidor devuelve un handle desconocido, el driver prepara la
sentencia de nuevo, y repite la ejecución una vez.

Para el diagnóstico, usa `CamusConnectionStringBuilder.PreparedStatementCount`
e `IsPrepared(sql)`. Para el alcance de los handles y los límites del servidor,
consulta [Parámetros y sentencias preparadas](/docs/prepared-statements).

## Vectores {#vectors}

La búsqueda vectorial de CamusDB usa una columna `BYTES` con valores `float32`
empaquetados en little-endian. El driver tiene un helper para ese formato:

```csharp
float[] embedding = await EmbedAsync("robot assembly manual");
byte[] packed = CamusVector.ToBytes(embedding);

command.Parameters.Add("@embedding", ColumnType.Bytes, packed);
```

Para leer un vector, usa `GetVector(...)`:

```csharp
float[] embedding = reader.GetVector(reader.GetOrdinal("embedding"));
```

La dimensión no forma parte del tipo `BYTES`. Para exigirla, usa una
restricción CHECK:

```csharp
await connection.CreateCamusCommand("""
    CREATE TABLE documents (
        id OID PRIMARY KEY NOT NULL DEFAULT(gen_id()),
        body STRING NOT NULL,
        embedding BYTES NOT NULL,
        CONSTRAINT embedding_768d CHECK (vector_dims(embedding) = 768)
    )
    """).ExecuteDDLAsync();
```

Pasa el vector de la consulta como un parámetro, y ordena los resultados con una
función vectorial:

```csharp
byte[] query = CamusVector.ToBytes(await EmbedAsync("warranty claims"));

await using CamusCommand search = connection.CreateSelectCommand("""
    SELECT id, l2_distance(embedding, @query) AS distance
    FROM documents
    ORDER BY distance ASC
    LIMIT 10
    """);

search.Parameters.Add("@query", ColumnType.Bytes, query);
```

Consulta [Búsqueda vectorial](/docs/vector-search).

## Caché de resultados de consultas {#query-result-cache}

La caché de resultados de consultas usa un hint `{cache=...}` después de la
referencia a la tabla. También puedes construir el hint con `CamusCacheHint`:

```csharp
string hint = CamusCacheHint.Build(
    "recent_orders",
    ttl: TimeSpan.FromSeconds(30),
    strict: true);

await using CamusCommand select = connection.CreateSelectCommand(
    $"SELECT id, total FROM orders {hint} WHERE status = @status");

select.Parameters.Add("@status", ColumnType.Integer64, 1);

await using CamusDataReader reader = await select.ExecuteReaderAsync();

CamusCacheMetadata? cache = reader.CacheMetadata;
CamusCacheMetadata? lastCache = select.LastCacheMetadata;
```

`CamusCacheMetadata` da la decisión de la caché del servidor, por ejemplo `Hit`.
Para desalojar familias de la caché, usa la conexión:

```csharp
await connection.EvictCacheAsync("recent_orders");
await connection.EvictAllCacheAsync();
```

Las entradas de la caché pertenecen a la base de datos actual. Consulta
[Caché de resultados de consultas](/docs/query-result-cache).

## Autenticación {#authentication}

La autenticación de CamusDB está desactivada por defecto. Si la cadena de
conexión no tiene credenciales, el driver no envía un encabezado
`Authorization`.

Para un servidor con la autenticación activada, agrega `User` y `Password`:

```csharp
CamusConnectionStringBuilder builder = new(
    "Endpoint=https://db.example.com:7141;Database=app;User=myapp;Password=app-secret");
```

El driver intercambia la contraseña por un bearer token de vida corta, con el
endpoint REST `/login` o con el servicio gRPC `CamusAuth`. Después, las
sentencias envían el token, y no la contraseña. El driver guarda en caché el
token de cada conjunto de credenciales, y renueva el token antes de la
expiración que da el servidor. Si un token en caché expiró o se rotó, el driver
vuelve a iniciar sesión y envía la sentencia otra vez. Los errores de permisos
no se reintentan.

También puedes iniciar sesión de forma explícita, por ejemplo con una contraseña
de un gestor de secretos:

```csharp
await using CamusConnection connection = new(
    new CamusConnectionStringBuilder("Endpoint=https://db.example.com:7141;Database=app"));

await connection.OpenAsync();
string token = await connection.LoginAsync("myapp", passwordFromSecretManager);
await connection.LogoutAsync();
```

`AccessToken=...` usa un token de otra fuente. El driver no lo renueva. Cuando
el token expira o se revoca, el servidor devuelve `CADB0516`.

Para un despliegue con autenticación que no está en loopback, usa una dirección
`https://`. El driver no envía credenciales `Password` ni `AccessToken` a un
endpoint remoto sin cifrar, salvo que la cadena de conexión defina
`AllowInsecureCredentials=true`. Consulta
[Autenticación y autorización](/docs/sql-authentication).

## Cadena de conexión {#connection-string}

Una cadena de conexión debe tener `Endpoint` (el endpoint base de CamusDB) y
`Database`:

```csharp
using CamusDB.Client;

CamusConnectionStringBuilder builder =
    new("Endpoint=http://localhost:5095;Database=test");

await using CamusConnection connection = new(builder);
await connection.OpenAsync();
```

| Clave | Obligatoria | Descripción |
| --- | --- | --- |
| `Endpoint` | Sí | La URL base del nodo. Usa el puerto REST, o el puerto gRPC con `Protocol=grpc`. |
| `Database` | No | El nombre de la base de datos de las solicitudes. Lo necesitan las transacciones, las inserciones con tipo y las sentencias que usan una tabla. |
| `Timeout` | No | El timeout de las solicitudes, en segundos. Por defecto, `10`. |
| `Protocol` | No | `rest` (por defecto) o `grpc`. |
| `User` | No | El usuario con el que se inicia sesión. Alias: `UserId`, `Uid`, `Username`. |
| `Password` | No | La contraseña de `User`. Alias: `Pwd`. |
| `AccessToken` | No | Un bearer token de otra fuente. El driver no inicia sesión. |
| `TokenLifetime` | No | La duración de respaldo de un token, en segundos, si el servidor no informa una expiración. Por defecto, `600`. |
| `MaxAutoPrepare` | No | La cantidad máxima de sentencias preparadas del driver. Por defecto, `128`. `0` desactiva la preparación automática. |
| `AutoPrepareMinUsages` | No | Las ejecuciones del mismo SQL antes de que el driver lo prepare. Por defecto, `2`. |
| `IsolationLevel` | No | El aislamiento por defecto de las transacciones y de las sentencias en autocommit: `Serializable` o `ReadCommitted`. |
| `TransactionMode` | No | El modo de transacción por defecto: `ReadWrite` o `ReadOnly`. |
| `Locking` | No | El modo de locking por defecto: `Pessimistic` u `Optimistic`. |
| `ChannelPoolSize` | No | Solo gRPC. Los streams `BatchExecute` de larga duración de cada endpoint. Por defecto, `8`. |
| `CoalescingThreshold` | No | Solo gRPC. Las operaciones que el vaciado de un batch intenta reunir antes de dejar de esperar. Por defecto, `10`. `1` desactiva la agrupación (*coalescing*). |
| `CoalescingDelay` | No | Solo gRPC. Los milisegundos de espera para formar un batch más grande. Por defecto, `0`. Las operaciones en espera pueden compartir un frame cuando `RequestFrames` está activado. Define `1` o `2` cuando muchos de quienes llaman envían ráfagas por una misma conexión. |
| `RequestFrames` | No | Solo gRPC. Indica si el cliente puede empaquetar las operaciones en espera en frames de stream negociados. Por defecto, `true`. |
| `TraceQueryText` | No | Agrega el texto SQL a los spans del driver como `db.query.text`. Por defecto, `false`. Los literales SQL pueden contener valores sensibles. |
| `BackupEndpoint` | No | El endpoint HTTP de la API de administración de backups. Por defecto, `Endpoint`. Obligatorio con `Protocol=grpc`. |
| `BackupTimeout` | No | El timeout de la administración de backups, en segundos. Por defecto, `300`. |
| `AllowInsecureCredentials` | No | `true` permite enviar credenciales a un endpoint sin cifrar que no es loopback. Úsalo si otra capa de confianza protege ese salto. |
| `RoutingMode` | No | El enrutamiento aprendido de sentencias: `Auto` (por defecto), `Learned` u `Off`. |
| `RoutingNodes` | No | Un mapa de las identidades de los nodos del servidor a las direcciones de `Endpoint`. Pon el valor entre comillas. Contiene `=`. |
| `RoutingMaxHintAge` | No | La edad máxima de una ruta aprendida, en milisegundos. Por defecto, `5000`. |

`Endpoint` también puede ser un pool separado por comas:

```text
Endpoint=http://localhost:5095,http://localhost:5096,http://localhost:5097;Database=test
```

El cliente usa cada endpoint por turnos. Cuando una solicitud no puede llegar a
un endpoint, el driver omite ese endpoint durante 30 segundos. Todas las
conexiones con el mismo valor de `Endpoint` comparten la rotación y el estado de
salud.

Las claves de la cadena de conexión no distinguen entre mayúsculas y minúsculas,
y se eliminan los espacios a su alrededor. Una clave repetida es un error. Pon
entre comillas simples o dobles un valor que tiene un punto y coma o espacios
alrededor. Para incluir el carácter de comillas, duplícalo.

`CamusConnectionStringBuilder.ToString()` devuelve la cadena de conexión
original, con las credenciales. Para los logs, usa `ToRedactedString()` o
`CamusConnectionStringBuilder.Redact(...)`. Estos métodos ocultan las claves de
las credenciales. Una `CamusConnection` usa la cadena de conexión con la que se
construyó. Si después le asignas un valor diferente, lanza
`NotSupportedException`.

## Transporte {#transport}

El driver puede usar el endpoint REST o el endpoint gRPC, con las mismas API de
`CamusCommand` y `CamusTransaction`:

```csharp
CamusConnectionStringBuilder rest = new(
    "Endpoint=http://localhost:5095;Database=test");

CamusConnectionStringBuilder grpc = new(
    "Endpoint=http://localhost:5096;Database=test;Protocol=grpc");
```

REST y gRPC usan puertos separados en el servidor. Con `Protocol=grpc`, apunta
`Endpoint` al puerto gRPC. Usa `http://` para HTTP/2 local sin cifrar, o
`https://` para un despliegue con TLS.

Con gRPC, el driver multiplexa todas las operaciones sobre un pool pequeño de
streams `BatchExecute` de larga duración. Las sentencias en autocommit usan el
pool completo. Las operaciones de una transacción usan un solo stream. Así, el
servidor las ve en orden. Cambia los ajustes del pool si un workload medido lo
necesita. Los frames del stream son una optimización del transporte. No hacen
que las operaciones sean atómicas, y cada operación recibe un resultado
separado.

## Enrutamiento aprendido {#learned-routing}

Un servidor de CamusDB puede agregar metadatos de enrutamiento a una respuesta
SQL exitosa. Con el enrutamiento aprendido activado, el driver usa esos
metadatos para enviar las ejecuciones posteriores de la misma sentencia al nodo
que es líder de los datos de la sentencia. Es una optimización de latencia. El
servidor devuelve el resultado correcto en cualquier nodo.

```csharp
CamusConnectionStringBuilder builder = new(
    "Endpoint=http://a:5095,http://b:5095,http://c:5095;Database=test;RoutingMode=Learned;" +
    "RoutingNodes='camus-a:7070=http://a:5095,camus-b:7070=http://b:5095,camus-c:7070=http://c:5095'");
```

`RoutingNodes` es la autoridad de enrutamiento. El servidor da una identidad de
nodo opaca. El driver la usa si la cadena de conexión asigna esa identidad a una
dirección del pool de `Endpoint`. No se conecta a una dirección que viene en una
respuesta del servidor.

`RoutingMode=Auto` (el valor por defecto) pide recomendaciones de enrutamiento
cuando `RoutingNodes` nombra al menos dos endpoints distintos.
`RoutingMode=Learned` las pide cuando al menos una identidad está asignada.
`RoutingMode=Off` desactiva la funcionalidad, y el driver usa la rotación de
endpoints.

El driver aprende una ruta para cada base de datos y texto SQL exacto. Una ruta
dura lo que sea más corto entre `maxAgeMs` del servidor y `RoutingMaxHintAge`.
La caché tiene un tamaño fijo. Una ruta desactualizada cuesta un salto de
reenvío extra hasta que expira o una respuesta más nueva la reemplaza. Los
workloads con parámetros y con sentencias preparadas son los que más se
benefician. Reutilizan el mismo texto SQL.

`CamusCommand.LastRoutingAdvice` muestra la última recomendación, para el
diagnóstico. Para las sentencias elegibles y el contrato del protocolo de red,
consulta
[Recomendaciones de enrutamiento de SQL](/docs/sql-routing-advice).

## Ping {#ping}

Para comprobar la conectividad, usa un comando ping:

```csharp
await using CamusCommand ping = connection.CreatePingCommand();
int result = await ping.ExecuteNonQueryAsync();
```

## Estadísticas de recursos del nodo {#node-resource-stats}

El cliente puede leer estadísticas operativas sobre REST o gRPC. Si no pasas un
argumento, la llamada consulta el siguiente endpoint de la rotación. También
puedes pasar uno de los endpoints de la cadena de conexión:

```csharp
CamusNodeStats current = await connection.GetNodeStatsAsync();
CamusNodeStats node = await connection.GetNodeStatsAsync("http://db2.example.com:5095");
```

El endpoint debe coincidir exactamente con una entrada de `Endpoint`. Otro valor
lanza `ArgumentException`. Esto significa que el cliente no envía sus
credenciales a una dirección desconocida.

El resultado tiene el uso de recursos y la identidad del nodo. Con la
autenticación activada, la conexión necesita un superusuario, o una cuenta con
el privilegio global `MONITOR`. Consulta
[Estadísticas de recursos del nodo](/docs/node-stats).

## Administración de bases de datos {#database-administration}

Abrir una conexión no crea su base de datos. Crea o elimina las bases de datos
de forma explícita:

```csharp
await connection.CreateDatabaseAsync(ifNotExists: true);
await connection.CreateDatabaseAsync("otherdb", ifNotExists: true);

await connection.DropDatabaseAsync("old_test_db");
```

`CreateDatabaseAsync()` y `DropDatabaseAsync()` actúan sobre la base de datos de
la cadena de conexión, o sobre el nombre que pasas. La creación de una base de
datos reintenta un conjunto pequeño de conflictos de esquema transitorios.

La cadena de conexión necesita una clave `Database`, también para una conexión
que solo crea o elimina bases de datos. `OpenAsync()` no contacta al servidor.
Esto significa que la base de datos nombrada todavía no tiene que existir.

Para una rama copy-on-write, usa los helpers de ramas:

```csharp
await connection.CreateBranchDatabaseAsync(
    branchName: "factory_test",
    sourceDatabaseName: "factory",
    ifNotExists: true);

IReadOnlyList<CamusBranchRow> branches =
    await connection.ShowBranchesAsync("factory");

IReadOnlyList<CamusBranchRow> ancestors =
    await connection.ShowAncestorsAsync("factory_test");
```

Consulta [Ramas de base de datos](/docs/database-branching).

## Backups {#backups}

`connection.Backups` es la API de administración de backups en línea. Puedes
hacer backups, leer el catálogo de backups y aplicar la retención:

```csharp
CamusBackupInfo full = await connection.Backups.TakeFullBackupAsync();
CamusBackupInfo incremental =
    await connection.Backups.TakeIncrementalBackupAsync(full.BackupId);

IReadOnlyList<CamusBackupInfo> chain =
    await connection.Backups.GetChainAsync(incremental.BackupId);

IReadOnlyList<CamusBackupInfo> catalog =
    await connection.Backups.ListBackupsAsync();

CamusBackupGcResult preview =
    await connection.Backups.PreviewGarbageCollectionAsync();

CamusBackupGcResult applied =
    await connection.Backups.CollectGarbageAsync();
```

Los backups cubren el nodo completo, y no solo la `Database` de la conexión. El
servidor debe tener configurado `kahuna.backup_dir`.

La API de administración de backups es solo REST. Si la conexión usa
`Protocol=grpc`, define `BackupEndpoint` con el endpoint HTTP. Un backup
completo puede tardar, y `BackupTimeout` define su timeout:

```text
Endpoint=http://localhost:5096;Database=test;Protocol=grpc;BackupEndpoint=http://localhost:5095;BackupTimeout=300
```

Consulta [Backup y restauración](/docs/backup-and-restore).

## OpenTelemetry {#opentelemetry}

`CamusDB.Client` emite trazas y métricas a través de las API `ActivitySource` y
`Meter` de .NET. El driver no depende del SDK de OpenTelemetry. Las dos fuentes
se llaman `CamusDB.Client`, como `CamusTelemetry.ActivitySourceName` y
`CamusTelemetry.MeterName`.

Registra las fuentes con el SDK de OpenTelemetry, y configura el exportador de
tu aplicación:

```csharp
using CamusDB.Client;

builder.Services.AddOpenTelemetry()
    .WithTracing(tracing =>
        tracing.AddSource(CamusTelemetry.ActivitySourceName))
    .WithMetrics(metrics =>
        metrics.AddMeter(CamusTelemetry.MeterName));
```

El paquete opcional `CamusDB.OpenTelemetry` tiene métodos de extensión para el
mismo registro:

```bash
dotnet add package CamusDB.OpenTelemetry
```

```csharp
using OpenTelemetry.Metrics;
using OpenTelemetry.Trace;

builder.Services.AddOpenTelemetry()
    .WithTracing(tracing => tracing.AddCamusDBInstrumentation())
    .WithMetrics(metrics => metrics.AddCamusDBInstrumentation());
```

El paquete depende solo de `OpenTelemetry.Api`. La aplicación elige y configura
el SDK de OpenTelemetry y los exportadores.

### Trazas {#traces}

El driver crea un span `ActivityKind.Client` para estas operaciones:

- Cada ejecución de un comando.
- Cada inserción con tipo a través de `CamusInsertCommand`.
- `BEGIN`, `COMMIT` y `ROLLBACK`. Un solo span de finalización cubre todos los
  reintentos después de `CADB0509 TransactionFinalizeUnresolved`.
- Cada intercambio de pipeline, como un span `BATCH`.

Dapper y EF Core usan las mismas API de comandos, y sus operaciones también
reciben spans del driver. Un span es hijo de la actividad actual de la
aplicación. Los spans del transporte HTTP o gRPC, cuando están activados, son
hijos del span del driver.

El nombre de un span tiene la forma `{operation} {target}`, como `SELECT shop`.
El destino es la tabla de una inserción con tipo, y la base de datos para las
otras operaciones. El driver agrega estos atributos:

| Atributo | Valor |
| --- | --- |
| `db.system.name` | `camusdb` |
| `db.namespace` | La base de datos de la cadena de conexión. |
| `db.operation.name` | El verbo SQL, o `BEGIN`, `COMMIT`, `ROLLBACK` o `BATCH`. |
| `db.collection.name` | La tabla de una inserción con tipo. |
| `db.operation.batch.size` | La cantidad de operaciones de un intercambio de pipeline. |
| `server.address`, `server.port` | El endpoint que recibió la operación, después del enrutamiento. |
| `camusdb.transport` | `rest` o `grpc`. |
| `db.query.text` | El texto SQL, si `TraceQueryText=true`. |
| `error.type` | El código `CADBxxxx`, o el tipo de excepción de un fallo fuera de CamusDB. |
| `db.response.status_code` | El código `CADBxxxx` de una operación de CamusDB que falló. |

El texto SQL está desactivado por defecto. Un literal puede contener datos
sensibles. Para activarlo en una conexión, usa:

```text
Endpoint=http://localhost:5095;Database=app;TraceQueryText=true
```

El driver no registra los valores de los parámetros. Un reintento durante un
span del driver agrega un evento `camusdb.retry`, con `camusdb.retry.kind` y
`error.type`.

El span de una consulta con buffer termina cuando el comando devuelve. El span
de una consulta con streaming sigue abierto hasta que el lector termina o se
cierra. Esto significa que su duración incluye el tiempo que la aplicación tarda
en leer el stream.

### Métricas {#metrics}

El medidor (*meter*) `CamusDB.Client` emite las siguientes métricas:

| Métrica | Tipo | Significado |
| --- | --- | --- |
| `db.client.operation.duration` | Histograma, segundos | La duración de las operaciones que producen spans. Sus atributos no incluyen el texto SQL. |
| `camusdb.client.operation.retries` | Contador | Las operaciones que se enviaron de nuevo. `camusdb.retry.kind` es `finalize`, `autocommit`, `token_renewal` o `create_database`. |
| `camusdb.client.auth.logins` | Contador | Los inicios de sesión que el driver envió para obtener un bearer token, según si una sentencia los esperó. |
| `camusdb.client.endpoint.quarantines` | Contador | Las veces que un fallo del transporte hizo que el driver omitiera un endpoint durante 30 segundos. |
| `camusdb.client.endpoint.quarantined` | Gauge | `1` mientras se omite un endpoint, y `0` mientras puede recibir tráfico. |
| `camusdb.client.prepared_statement.lookups` | Contador | Las búsquedas de sentencias preparadas, por resultado: `hit`, `registered` o `miss`. |
| `camusdb.client.prepared_statement.registrations` | Contador | Los intentos de preparación, por resultado: `success`, `refused` o `unsupported`. |
| `camusdb.client.prepared_statement.evictions` | Contador | Las sentencias preparadas que se liberaron para dar lugar a sentencias usadas más recientemente. |
| `camusdb.client.prepared_statement.count` | Contador up-down | Las sentencias de la caché de sentencias preparadas del driver. |

Las métricas de operaciones usan atributos de baja cardinalidad, como la base de
datos y el código de error. Las métricas de sentencias preparadas usan
`db.namespace` y `camusdb.prepared_statement.result`.

Usa estas señales en conjunto:

- Más cuarentenas de endpoints muestran fallos del transporte.
- Los conteos de reintentos separan los tipos de reintento, como los conflictos
  y las renovaciones de tokens.
- Una cantidad de sentencias preparadas igual a `MaxAutoPrepare`, con desalojos
  en aumento, muestra que la caché es demasiado pequeña para las sentencias
  activas.

Cuando no hay ningún listener activo, el driver no crea spans ni etiquetas para
una operación. `OpenAsync()` no abre una conexión física con la base de datos.
Esto significa que el driver no publica las métricas `db.client.connection.*`.
Si la aplicación también usa `OpenTelemetry.Instrumentation.EntityFrameworkCore`,
una consulta de EF Core produce un span de EF Core y un span del driver de
CamusDB.

## Notas sobre ADO.NET {#adonet-notes}

- El proveedor puede usar REST/JSON o gRPC con la misma superficie de ADO.NET.
  Consulta [Transporte](#transport).
- `Cancel()` funciona a través de tokens de cancelación.
- Las lecturas concurrentes pueden compartir una sesión de conexión.
- Los comandos de una transacción van al endpoint de la transacción. Esto
  importa cuando la cadena de conexión tiene varios endpoints.
