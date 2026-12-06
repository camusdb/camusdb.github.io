---
sidebar_position: 2.75
toc_max_heading_level: 2
translation_source: 4a1af185329856252c582d4b0f7d1c76ebb855bb
---

# Parámetros y sentencias preparadas

Los parámetros mantienen el SQL separado de los datos de la aplicación. Evitan la
inyección de SQL, y puedes ejecutar la misma sentencia de nuevo con valores
diferentes. Los drivers de [.NET](/docs/dotnet-driver),
[TypeScript](/docs/typescript-connector) y [Python](/docs/python-driver)
vinculan parámetros con nombre y codifican los valores por ti.

## Usa parámetros a través de tu driver {#use-parameters-through-your-driver}

### El cliente de .NET {#the-net-client}

Con una `CamusConnection` abierta:

```csharp
await using var command = connection.CreateCamusCommand(
    "SELECT name FROM robots WHERE year = @year");
command.Parameters.Add("@year", ColumnType.Integer64, 1977L);
await using var reader = await command.ExecuteReaderAsync();
```

### El conector de TypeScript {#the-typescript-connector}

Con un cliente configurado:

```ts
const rows = await client.query(
  'SELECT name FROM robots WHERE year = @year', { year: 1977 },
);
```

### El driver de Python {#the-python-driver}

Con una conexión de Python abierta:

```python
rows = conn.execute(
    "SELECT name FROM robots WHERE year = @year", {"year": 1977},
).fetchall()
```

Los drivers de .NET y de TypeScript preparan automáticamente las sentencias
repetidas. Gestionan los handles del servidor, y registran una sentencia de
nuevo cuando su handle expira. También puedes preparar una sentencia antes de su
primera ejecución, con `CamusCommand.PrepareAsync()` o `client.prepare(sql)`.
Para las opciones de optimización, consulta las API de
[.NET](/docs/dotnet-driver#prepared-statements) y de
[TypeScript](/docs/typescript-connector#prepared-statements).

El driver de Python vincula parámetros, pero no usa sentencias preparadas del
lado del servidor.

Una sentencia preparada pertenece al nodo que la preparó. No se replica. Detrás
de un balanceador de carga, un driver prepara cada sentencia una vez en cada
nodo al que llega.

## Qué ahorra la preparación {#what-preparing-saves}

Una solicitud inline envía el texto completo de la sentencia cada vez, y el
servidor lo analiza de nuevo. Una sentencia preparada se analiza y se registra
una vez. Esto significa que cada ejecución posterior omite la transferencia del
texto y el análisis.

Las siguientes mediciones son de un `INSERT` con 5 columnas parametrizadas
(consulta `CamusDB.MicroBenchmarks/BENCH-RESULTS.md`):

| | Inline | Preparada |
|---|---:|---:|
| Bytes en la red, por ejecución | 198 B | 43 B |
| Prólogo del transporte (análisis del mensaje más análisis para el enrutamiento) | 9,040.5 ns / 6152 B | 134.5 ns / 856 B |

Después de eso, la ejecución es la misma, por ejemplo el aislamiento y los
reintentos. Necesitas los [helpers de reintento](/docs/serializable-retries)
para las transacciones, como de costumbre.

## Qué puedes preparar {#what-you-can-prepare}

Puedes preparar sentencias `SELECT`, `INSERT`, `UPDATE`, `DELETE` y `SHOW`.
Esto incluye las sentencias a nivel de nodo, como `SHOW VARIABLES`, y
[SELECT FOR UPDATE](/docs/sql-queries#for-update). Un `SELECT FOR UPDATE`
preparado toma locks de fila en el momento de la ejecución.

Las sentencias de administración del esquema, de bases de datos y de usuarios
devuelven `CADB0400` cuando intentas prepararlas.

Los privilegios no se comprueban cuando preparas una sentencia. Se comprueban en
cada ejecución, para el usuario de esa solicitud.

## Nombres de parámetros {#parameter-names}

Un nombre que aparece más de una vez vincula un solo valor, y todas sus
apariciones usan ese valor. Esto también se aplica a los nombres en
subconsultas:

```camussql
SELECT id FROM orders WHERE created_at >= @since OR updated_at >= @since
```

Los drivers de .NET y de TypeScript aceptan un nombre con o sin la `@` inicial.
Un parámetro que no recibe un argumento es un error, y no se convierte en
`NULL`. Un argumento que no coincide con ningún parámetro se ignora. Si escribes
mal el nombre de un argumento, su parámetro no recibe un argumento, y la
sentencia devuelve un error.

## Límites {#limits}

Cada límite es una clave de `config.yml` (consulta
[Configuración](/docs/configuration)). Para todas las claves excepto
`prepared_statement_sweep_interval_ms`, `0` significa sin límite. Un valor
negativo detiene el inicio.

| Clave | Valor por defecto | Significado |
|---|---:|---|
| `grpc_max_prepared_statements_per_stream` | 512 | Las sentencias de un stream `BatchExecute`. |
| `rest_max_prepared_statements_per_principal` | 512 | Las sentencias REST de un usuario, en un nodo. |
| `rest_max_prepared_statements` | 8192 | Las sentencias REST de un nodo, para todos los usuarios. |
| `max_prepared_statement_bytes` | 65536 | La sentencia más grande, en los dos transportes. El tamaño incluye el nombre de la base de datos, el SQL y los nombres de los parámetros, en UTF-16. |
| `grpc_max_prepared_statement_bytes_per_stream` | 8 MiB | El texto de las sentencias de un stream `BatchExecute`. |
| `rest_max_prepared_statement_bytes_per_principal` | 8 MiB | El texto de las sentencias de un usuario de REST. |
| `rest_max_prepared_statement_bytes` | 64 MiB | El texto de las sentencias de un nodo. |
| `prepared_statement_idle_timeout_ms` | 600000 | Cuánto tiempo se conserva una sentencia REST que no se usa. `0` desactiva la limpieza. |
| `prepared_statement_sweep_interval_ms` | 60000 | El intervalo de la limpieza. El valor debe ser mayor que 0. |

Los límites de cantidad y los límites de bytes funcionan en conjunto. Un límite
de cantidad por sí solo no limita la memoria, porque cada sentencia puede ser
tan grande como `max_prepared_statement_bytes`.

El SQL inline, incluida una sentencia que preparas, también se compara con
[max_statement_bytes](/docs/settings-reference#request-resource-limits), en
UTF-8, antes del análisis.

Una sentencia más grande que `max_prepared_statement_bytes` devuelve
`CADB0400`. Un registro que supera un límite de cantidad o de bytes devuelve
`CADB0521` `PreparedStatementLimitExceeded`, con HTTP 429.

Un handle activo no se elimina para hacer espacio. La sentencia nueva devuelve
un error, y el cliente debe cerrar las sentencias que ya no necesita. Las
sentencias REST que expiraron se eliminan primero. Esto significa que llegas a
un límite cuando todas tus sentencias están en uso.

## Páginas relacionadas {#related-pages}

- [Driver de .NET](/docs/dotnet-driver)
- [Conector de TypeScript](/docs/typescript-connector)
- [Driver de Python](/docs/python-driver)
- [API HTTP](/docs/http-api#prepared-statements) y
  [API gRPC](/docs/grpc-api#prepared-statements), para los mensajes que envía un
  cliente personalizado.
