---
sidebar_position: 5
translation_source: 3c783fff3e075c4df5d2737b289baa3f190b1fdd
---

# Reintentos y conflictos

Con el aislamiento serializable, dos transacciones que entran en conflicto no
pueden hacer commit las dos. CamusDB aborta una de ellas, y la aplicación debe
ejecutarla de nuevo desde el principio. Cada driver tiene un helper de
reintentos para esto. Pones el trabajo de base de datos en un callback, y el
helper ejecuta el callback de nuevo después de un conflicto reintentable. No
necesitas escribir el bucle de reintentos ni el backoff.

## Usa las bibliotecas de cliente {#use-the-client-libraries}

| Biblioteca | API | Qué hace |
| --- | --- | --- |
| [.NET](/docs/dotnet-driver#serializable-retries) | `SerializableRetryHelper.ExecuteAutocommitAsync(...)` | Ejecuta el callback de nuevo después de un conflicto reintentable. Para una transacción explícita, inicia la transacción y haz commit de ella en el callback. |
| [TypeScript](/docs/typescript-connector#transactions-and-retries) | `client.transaction(...)` | Inicia una transacción y hace commit cuando el callback devuelve. Después de un conflicto reintentable, ejecuta el callback de nuevo en una nueva transacción. `withRetry(...)` reintenta una unidad de trabajo que tú gestionas. |
| [Python](/docs/python-driver#transactions-and-retries) | `camusdb.run_transaction(...)` | Inicia la transacción y hace commit, y ejecuta el callback de nuevo después de un conflicto reintentable. `camusdb.aio.run_transaction(...)` es la forma para asyncio. |

Por defecto, los helpers hacen como máximo cinco intentos, incluido el primero.
Esto significa que hay como máximo cuatro reintentos, después de esperas de 20,
40, 80 y 160 ms. Si permites más intentos, la espera se duplica hasta 400 ms.
Cada espera tiene un jitter aleatorio del 25%. Los tres helpers usan estas
esperas. Cuando se agotan los intentos, o el error no es reintentable, el helper
lanza el error.

Antes de `CamusDB.Client` 0.19.10 y `camusdb-py` 0.2.6, los helpers de .NET y
de Python esperaban 40 ms antes del primer reintento.

Una sentencia o una transacción que gestionas directamente no se repite. Usa un
helper alrededor de la operación de negocio completa.

### .NET {#net}

Con una `CamusConnection` abierta, inicia la transacción en el callback. Así,
cada intento usa una nueva transacción. Si el callback lanza una excepción, se
hace rollback de la transacción cuando se libera:

```csharp
using CamusDB.Client;

await SerializableRetryHelper.ExecuteAutocommitAsync(async ct =>
{
    await using var tx = await connection.BeginTransactionAsync(ct);
    await using var command = connection.CreateCamusCommand("""
        UPDATE products SET stock = stock - 1 WHERE name = @name AND stock > 0
        """);
    command.Transaction = tx;
    command.Parameters.Add("@name", ColumnType.String, "kettle");
    await command.ExecuteNonQueryAsync(ct);
    await tx.CommitAsync(ct);
}, maxAttempts: 5);
```

Para una sola sentencia en autocommit, el callback puede ejecutar el comando
directamente.

### TypeScript {#typescript}

`transaction()` gestiona la transacción y los reintentos. Si el callback lanza
una excepción, se hace rollback de la transacción:

```ts
await client.transaction(async (txn) => {
  await client.execute(
    'UPDATE products SET stock = stock - 1 WHERE name = @name AND stock > 0',
    { name: 'kettle' },
    { transaction: txn },
  );
}, { maxAttempts: 5 });
```

### Python {#python}

Llama al helper cuando la conexión no tiene una transacción abierta. De lo
contrario, lanza `ProgrammingError`. El helper inicia cada intento y hace commit
de él. Si el callback lanza un error, se hace rollback del intento:

```python
import camusdb


def reserve_kettle(conn):
    return conn.execute(
        "UPDATE products SET stock = stock - 1 WHERE name = @name AND stock > 0",
        {"name": "kettle"},
    ).rowcount


with camusdb.connect(
    endpoint="http://localhost:5095", database="shop", autocommit=True,
) as conn:
    changed = camusdb.run_transaction(conn, reserve_kettle, max_attempts=5)
```

Para asyncio, pasa un callback asíncrono a
`await camusdb.aio.run_transaction(conn, callback, max_attempts=5)`.

### Escribe un callback repetible {#write-a-repeatable-callback}

Pon todas las lecturas y escrituras de la operación en el callback. Un conflicto
aborta la transacción. Esto significa que el siguiente intento debe leer los
datos de nuevo. No puede usar valores de un intento anterior.

Deja que los errores lleguen al helper. No captures un conflicto para después
continuar con la transacción abortada.

El callback se puede ejecutar más de una vez. Pon los efectos secundarios
externos, como los correos electrónicos o los pagos, después de que el helper
devuelve.

## Qué causa un reintento {#what-causes-a-retry}

Un error reintentable significa que la transacción no hizo commit, y que el
mismo trabajo puede tener éxito en un nuevo intento. Las causas habituales son:

- Una transacción concurrente que leyó o escribió las mismas filas.
- Un cambio de esquema en una tabla que usa la transacción. La siguiente
  sentencia o el commit devuelve `CADB0502`. Consulta
  [Cambios de esquema distribuidos](/docs/distributed-schema).
- En un clúster, un cambio de líder o una partición que no está disponible por
  poco tiempo. Consulta
  [Transacciones distribuidas y HLC](/docs/distributed-transactions).
- Una transacción serializable de lectura y escritura que estuvo abierta más
  tiempo que su límite de duración.

## Qué errores reintentar, y cómo {#which-errors-to-retry-and-how}

La siguiente tabla muestra la recuperación que usan los drivers para cada
código. Normalmente usas los helpers, y no necesitas comprobar estos códigos:

| Código | Error | Recuperación |
| --- | --- | --- |
| `CADB0502` | `TransactionConflict` | El helper ejecuta el callback de nuevo. |
| `CADB0504` | `TransactionMustRetry` | El helper ejecuta el callback de nuevo. |
| `CADB0505` | `TransactionLifetimeExceeded` | El helper ejecuta el callback de nuevo. |
| `CADB0503` | `SchemaCatchingUp` | Los helpers no lo reintentan. Reintenta después de que el nodo se ponga al día, o usa otro nodo. |
| `CADB0509` | `TransactionFinalizeUnresolved` | El método de commit o de rollback envía la misma solicitud de nuevo. El callback no se ejecuta de nuevo. Consulta [Reintenta una finalización sin resolver](#retry-an-unresolved-finalize). |
| `CADB0506` | `TransactionMutationLimitExceeded` | Divide el trabajo en transacciones más pequeñas. Un reintento del mismo trabajo vuelve a fallar. |
| `CADB0555` | `LockNotAvailable` | No se reintenta. `FOR UPDATE NOWAIT` pidió fallar de inmediato ante una fila con lock. |

Los helpers también reintentan algunos errores transitorios que no tienen un
código propio. Su mensaje contiene un marcador, como `MustRetry`. Para la lista
completa de códigos, consulta [Códigos de error](/docs/error-codes).

## Reintenta desde BEGIN {#replay-from-begin}

Al reintentar desde `BEGIN`, se inicia una nueva transacción y se repiten todas
las lecturas y escrituras. No se reintenta solo la sentencia que falló. Los
helpers de TypeScript y de Python gestionan la transacción por ti. El helper de
.NET repite el callback que contiene tu transacción.

```mermaid
flowchart TD
    A["Llama al helper del cliente"] --> B["Ejecuta el callback en una nueva transacción"]
    B --> C["Commit"]
    C -->|Éxito| D["Devuelve el resultado"]
    B -->|Conflicto reintentable| E["Helper de reintentos del cliente"]
    C -->|Conflicto reintentable| E
    E -->|"Backoff; quedan intentos"| B
    E -->|Límite alcanzado| F["Lanza el error a la aplicación"]
```

Si tu aplicación gestiona las transacciones directamente, o usa el protocolo
HTTP o gRPC, escribe un bucle de reintentos con las reglas de la tabla anterior.

## Reintenta una finalización sin resolver {#retry-an-unresolved-finalize}

`CADB0509 TransactionFinalizeUnresolved` significa que el resultado de un
`COMMIT` o de un `ROLLBACK` todavía no se conoce. Primero, el servidor reintenta
la finalización durante hasta `transaction_finalize_retry_budget_ms` (15
segundos por defecto).

Es posible que la transacción ya haya hecho commit. Por este motivo, los drivers
no repiten el callback. Envían de nuevo el mismo `COMMIT` o `ROLLBACK` en la
misma transacción, una cantidad limitada de veces. Si tu aplicación recibe el
error, reintenta la finalización en el mismo handle de transacción. No inicies
la operación de nuevo. Los clientes de protocolo deben seguir la misma regla.

Después de que empieza una finalización, una nueva sentencia en la transacción
devuelve un error.

Si el cliente deja el resultado sin resolver, el nodo que ejecutó la
transacción sigue intentando resolverlo en segundo plano. Esto también aplica
a autocommit, donde el cliente no tiene un handle de transacción. Al repetir
`COMMIT` con el mismo handle puedes recibir el resultado registrado. Si una
escritura en autocommit devuelve `CADB0509`, verifica el resultado antes de
volver a enviarla.

## Mantén las transacciones cortas {#keep-transactions-short}

Las transacciones cortas causan menos conflictos y menos reintentos. Deberías
dejar las llamadas de red y las pausas largas fuera de una transacción de base
de datos.

Una transacción serializable de lectura y escritura tiene un límite de duración,
`max_serializable_transaction_lifetime_ms` (una hora por defecto). Sus locks de
rango se renuevan mientras está abierta. Sin embargo, después del límite
devuelve `CADB0505 TransactionLifetimeExceeded`.

Se hace rollback de una transacción explícita que está inactiva durante
`transaction_idle_timeout_ms` (cinco minutos por defecto). Su siguiente
sentencia devuelve `CADB0400` "Unknown transaction". Consulta
[Límites de las transacciones](/docs/transaction-limits#idle-timeout).

Para los reportes y otras lecturas de varios pasos que necesitan una vista
estable, usa una transacción de snapshot de solo lectura. No entra en conflicto
con las transacciones que escriben.

## Páginas relacionadas {#related-pages}

- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Reintentos en .NET](/docs/dotnet-driver#serializable-retries)
- [Transacciones en TypeScript](/docs/typescript-connector#transactions-and-retries)
- [Transacciones en Python](/docs/python-driver#transactions-and-retries)
- [Límites de las transacciones](/docs/transaction-limits)
- [Códigos de error](/docs/error-codes)
