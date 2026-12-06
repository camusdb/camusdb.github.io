---
sidebar_position: 7.4
description: "camusdb-py conecta aplicaciones de Python con CamusDB a través de una interfaz DB-API 2.0 y una interfaz asyncio nativa, con parámetros con nombre y transacciones explícitas."
translation_source: 111cf2988733bae5b7aee0a13e352a4f8c603be1
---

# Driver de Python

`camusdb-py` conecta aplicaciones de Python con CamusDB a través de la conocida
interfaz DB-API 2.0. También tiene una interfaz asyncio nativa para los
servicios que usan E/S asíncrona. El driver gestiona el protocolo HTTP y los
handles de transacción. Tú vinculas valores de Python, y no necesitas conocer el
formato de los mensajes REST.

Úsalo para servicios y scripts de Python. El nombre del paquete es
`camusdb-py`, y el nombre de importación es `camusdb`. El código fuente y los
ejemplos de integración están en
[camusdb-py](https://github.com/camusdb/camusdb-py). Esta página describe la
versión 0.2.3.

## Instala el paquete {#install}

El driver necesita Python 3.10 o posterior:

```bash
pip install camusdb-py
```

Para HTTP/2 sobre HTTPS, instala `'camusdb-py[http2]'` y pasa `http2=True`. El
driver no admite gRPC ni HTTP/3.

## Crea una base de datos y consúltala {#create-a-database-and-query-it}

Inicia CamusDB con la [guía de instalación](/docs/server-installation). Este
ejemplo usa su puerto REST por defecto, 5095:

```python
import camusdb

with camusdb.connect("Endpoint=http://localhost:5095;Database=shop") as conn:
    # Crea la base de datos una vez, con una cuenta que puede crear bases de datos.
    conn.create_database(if_not_exists=True)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS products (
            id OID PRIMARY KEY NOT NULL,
            name STRING NOT NULL,
            stock INT64 NOT NULL
        )
    """)
    cursor = conn.execute(
        "INSERT INTO products (id, name, stock) VALUES (GEN_ID(), @name, @stock) RETURNING id",
        {"name": "kettle", "stock": 10},
    )
    (product_id,) = cursor.fetchone()
    conn.commit()

    for name, stock in conn.execute(
        "SELECT name, stock FROM products WHERE stock > @minimum",
        {"minimum": 0},
    ):
        print(name, stock)
```

`connect()` no envía ninguna solicitud. La base de datos debe existir antes de
su primera sentencia de datos. Al final del bloque `with`, la conexión hace
commit y se cierra. Después de una excepción, hace rollback. El DDL de esquema
se ejecuta por separado, y un rollback no lo deshace.

## Ajustes de conexión {#connection-settings}

Pasa una cadena de conexión o argumentos de palabra clave. Si los combinas, un
argumento de palabra clave reemplaza el mismo ajuste de la cadena:

```python
conn = camusdb.connect(
    "Endpoint=http://localhost:5095;Database=shop",
    timeout=30,
    autocommit=True,
)
```

| Palabra clave | Clave de la cadena de conexión | Valor por defecto y comportamiento |
| --- | --- | --- |
| `endpoint` | `Endpoint` | Obligatorio. Una URL de REST o varias URL. |
| `database` | `Database` | Obligatorio. |
| `timeout` | `Timeout` | 10 segundos por cada solicitud. |
| `autocommit` | `Autocommit` | `False`: la primera sentencia de datos inicia una transacción. |
| `isolation_level` | `IsolationLevel` | El valor por defecto del servidor. `Serializable` o `ReadCommitted`. |
| `read_only` | `TransactionMode` | El valor por defecto del servidor. `True`/`False` en Python, o `ReadOnly`/`ReadWrite` en la cadena. |
| `locking` | `Locking` | El valor por defecto del servidor. `Pessimistic` u `Optimistic`. |
| `user`, `password` | `User`, `Password` | Credenciales opcionales de inicio de sesión. |
| `access_token` | `AccessToken` | Un bearer token opcional que gestionas tú. El driver no lo renueva. |
| `http2` | `HttpVersion` | `False`. HTTP/2 necesita la dependencia opcional y HTTPS. `HttpVersion=3` usa HTTP/2. |
| `token_lifetime` | `TokenLifetime` | 600 segundos, si la respuesta del inicio de sesión no indica una duración. |
| `allow_insecure_credentials` | `AllowInsecureCredentials` | `False`. Consulta [Autenticación](#authentication). |
| `backup_endpoint` | `BackupEndpoint` | Un nodo REST opcional para la administración de backups. |
| `backup_timeout` | `BackupTimeout` | 300 segundos por cada solicitud de backup. |
| `row_factory` | Ninguna | Filas como tuplas por defecto. |

Un endpoint debe tener un host y un puerto válidos. No puede tener un nombre de
usuario y una contraseña en la URL, ni segmentos de ruta `.` y `..`. Pasa las
credenciales con `user` y `password`. Un endpoint no válido devuelve un error en
`connect()`.

Las claves de la cadena de conexión no distinguen entre mayúsculas y
minúsculas. Pon entre comillas un valor con punto y coma, y duplica una comilla
interna, por ejemplo `Password='pa;ss''word'`. Una clave repetida devuelve
`CADB0400`. Antes de escribir una cadena de conexión en el log, usa
`camusdb.redact_connection_string(text)`.

Con varios endpoints, las solicitudes rotan entre los nodos, y una transacción
continúa en el nodo donde empezó. Un endpoint que no responde se omite durante
30 segundos. La solicitud que falló lanza `OperationalError`, y no se envía a
otro nodo. El código te indica si la solicitud se envió:

- `CADB0001`: el driver no pudo conectarse, así que la solicitud no se envió.
  Es seguro enviarla de nuevo.
- `CADB0000`: la conexión falló después de enviar la solicitud. Es posible que
  la solicitud ya se haya ejecutado, así que su resultado es desconocido.

Los drivers de .NET y de TypeScript usan los dos códigos de la misma forma. Las
conexiones a los mismos nodos comparten en el proceso la rotación y el estado de
salud.

### Autenticación {#authentication}

Con `user` y `password`, el driver inicia sesión y envía un bearer token en
caché con las solicitudes posteriores. Las conexiones con los mismos nodos y las
mismas credenciales comparten la caché en el proceso.

El driver renueva el token en segundo plano al 80% de su duración, y las
solicitudes siguen usando el token anterior. Una solicitud espera un inicio de
sesión cuando no hay token, o cuando el token llega al 95% de su duración.
Después de una renovación en segundo plano que falla, el driver espera al menos
5 segundos. Un inicio de sesión rechazado porque el servidor está ocupado
(`CADB0518`) se reintenta hasta tres veces. Si un token administrado ya no es
válido, el driver vuelve a iniciar sesión y envía la solicitud una vez más.

Las credenciales necesitan HTTPS, salvo que el endpoint sea una dirección de
loopback. Un endpoint sin cifrar lanza `InterfaceError` (`CADB0519`) en
`connect()`. Define `allow_insecure_credentials=True` solo si hay un terminador
TLS de confianza delante del salto sin cifrar. También puedes llamar a
`conn.login(user, password)` y a `conn.logout()`. Para los usuarios y los
privilegios, consulta
[Autenticación y autorización](/docs/sql-authentication).

## Parámetros y valores {#parameters-and-values}

Usa placeholders `@name` con un mapeo. Una clave puede incluir la `@` o no
incluirla. Deberías vincular siempre los valores, y no escribirlos en el texto
SQL:

```python
cursor = conn.execute(
    "SELECT name FROM products WHERE stock >= @minimum AND name = @name",
    {"minimum": 1, "@name": "kettle"},
)
```

`paramstyle` es `"named"`. El driver envía valores con tipo:

| Valor de Python | Tipo de CamusDB | Valor de Python devuelto |
| --- | --- | --- |
| `None` | `NULL` | `None` |
| `bool` | `BOOL` | `bool` |
| `int` | `INT64` | `int` |
| `float` | `FLOAT64` | `float` |
| `decimal.Decimal` | `NUMERIC` | `decimal.Decimal` |
| `str` | `STRING` | `str` |
| `camusdb.ObjectId` | `OID` | `str` |
| `bytes`, `bytearray`, `memoryview` | `BYTES` | `bytes` |
| `datetime.date` | `DATE` | `datetime.date` |
| `datetime.datetime` | `DATETIME` | Un `datetime.datetime` en UTC, con precisión de microsegundos |
| `uuid.UUID` | `UUID` | `uuid.UUID` |
| `dict` | `JSONB` | El texto JSON de PostgreSQL, como un `str` |
| `list`, `tuple` | `ARRAY(T)` | `list` |
| `datetime.timedelta`, `camusdb.Interval` | Texto de intervalo, con un cast en SQL | `str`. Analízalo con `Interval`. |

Los enteros deben caber en 64 bits. Los floats pueden ser infinitos o NaN,
también en valores y arrays `FLOAT32`. Un datetime naive se interpreta como UTC.
Un decimal se envía como texto, y no se convierte en float. `NUMERIC` tiene
[38 dígitos de precisión y una escala de 9](/docs/data-types).

El tipo de un array viene de su primer elemento que no es `NULL`. Los elementos
decimales de un array se envían como `FLOAT64`, y pierden la exactitud de un
decimal. Para un array vacío, o para un tipo que Python no puede expresar, como
`FLOAT32`, usa `Typed`:

```python
from camusdb import ColumnType, Typed

empty_ids = Typed([], ColumnType.ARRAY, element_type=ColumnType.INT64)
single_precision = Typed(9.5, ColumnType.FLOAT32)
```

Los resultados `FLOAT32` son floats de Python. Una cadena también se puede
vincular a una columna `OID`. `camusdb.ObjectId.generate()` crea un ID en el
cliente.

### Intervalos {#intervals}

Los parámetros `datetime.timedelta` y `camusdb.Interval` se vinculan como texto
de intervalo ISO 8601. Haz un cast en SQL. Las celdas del resultado son cadenas
de Python:

```python
import datetime as dt
from camusdb import Interval

cursor = conn.execute(
    "SELECT name, finished - started AS duration FROM jobs "
    "WHERE finished - started > CAST(@limit AS INTERVAL)",
    {"limit": dt.timedelta(hours=1)},
)
for name, duration in cursor:
    print(name, Interval.parse(duration).to_timedelta())
```

Un `Interval` guarda los meses de calendario separados de los días y los
microsegundos. `str(value)` devuelve su texto ISO 8601. Si hay meses,
`to_timedelta()` lanza `ValueError`. Conserva los intervalos de calendario, como
los resultados de `AGE`, como valores `Interval`. La igualdad de `Interval`
compara las tres partes. SQL compara los intervalos con meses de 30 días. Esto
significa que dos valores que SQL considera iguales pueden ser valores
`Interval` diferentes.

Una lista de valores timedelta necesita un tipo de elemento `STRING` explícito:
`Typed(values, ColumnType.ARRAY, element_type=ColumnType.STRING)`. El servidor
no tiene un tipo de columna de intervalo. Consulta
[Intervalos](/docs/data-types#intervals).

### Documentos JSON {#json-documents}

Un `dict` se vincula como [JSONB](/docs/json). Una `list` se vincula como
`ARRAY`. Para enviar una lista como un solo documento de array JSON, o para
vincular texto JSON sin procesar, usa `Typed`:

```python
from camusdb import ColumnType, Typed

conn.execute(
    "INSERT INTO events (id, payload) VALUES (GEN_ID(), @payload)",
    {"payload": {"kind": "login", "user": {"id": 7}}},
)
cur = conn.execute(
    "SELECT payload FROM events WHERE payload @> @filter",
    {"filter": Typed('{"kind": "login"}', ColumnType.JSONB)},
)
payload_text = cur.fetchone()[0]
```

Un resultado JSONB es una cadena con la forma de texto JSON de PostgreSQL, con
los dígitos exactos de sus números. Un documento JSON null es `"null"`, y el
`NULL` de SQL es `None`. Para analizar fracciones exactas, usa
`json.loads(payload_text, parse_float=decimal.Decimal)`. Para dar formato a
texto JSON, usa `camusdb.format_jsonb(text)`.

Los arrays de valores JSONB no se admiten. Envía un solo documento de array
JSON. Un documento con más de 512 niveles de profundidad lanza `DataError` antes
de enviarse. Una respuesta mal formada del servidor lanza `InterfaceError`.

## Lee los resultados {#read-results}

`execute()` devuelve un cursor con todas sus filas en memoria. Recórrelo, o usa
los métodos fetch de DB-API, como `fetchmany()`. `cursor.arraysize` define el
tamaño por defecto de `fetchmany()`.

Por defecto, el servidor limita un resultado en búfer a 1,000,000 filas y
256 MiB. Un resultado más grande devuelve `CADB0556`. Para lecturas grandes, usa
streaming. Consulta
[Límites de recursos de las solicitudes](/docs/settings-reference#request-resource-limits).

`cursor.description` tiene descripciones de columnas de DB-API, con un
`camusdb.ColumnType` como código de tipo. `rowcount` es la cantidad de filas
devueltas o afectadas, y `-1` para el DDL. `lastrowid` siempre es `None`. Para
obtener las claves generadas, usa `RETURNING`, como en el primer ejemplo.

Para obtener filas como diccionarios o como named tuples, define una fábrica de
filas (*row factory*) en la conexión o en el cursor:

```python
from camusdb.rows import dict_row, namedtuple_row

conn.row_factory = dict_row
product = conn.execute("SELECT name, stock FROM products LIMIT 1").fetchone()
cursor = conn.cursor(row_factory=namedtuple_row)
```

`cursor.executemany(sql, parameter_mappings)` ejecuta la sentencia una vez por
cada mapeo, y `rowcount` es el total. No es una sola solicitud masiva.
`cursor.insert(table, row)` usa la ruta HTTP de inserción con tipos, y no
escribes SQL.

### Lee resultados grandes en streaming {#stream-large-results}

Para leer un resultado grande como un stream, usa `stream()`. Lee el iterador
hasta el final, o ciérralo, para liberar su conexión HTTP:

```python
from contextlib import closing

with closing(conn.cursor().stream("SELECT id, name, stock FROM products")) as rows:
    for row in rows:
        print(row)
```

La descripción está disponible cuando llega la primera fila. Las escrituras con
`RETURNING` también pueden usar streaming. Se puede lanzar un error durante la
iteración. Después de que llegan filas, la sentencia ya no se puede repetir
después de un conflicto de serialización. El timeout se aplica a cada espera de
datos, y no al stream completo.

## Transacciones y reintentos {#transactions-and-retries}

El autocommit está desactivado por defecto. La primera sentencia de datos inicia
una transacción, y `commit()` o `rollback()` la termina. Una conexión que se
cierra hace rollback de su trabajo abierto. Con `autocommit=True`, cada
sentencia es independiente. Para agrupar varias sentencias, usa
`transaction()`:

```python
with camusdb.connect(
    endpoint="http://localhost:5095", database="shop", autocommit=True,
) as conn:
    with conn.transaction(isolation_level="Serializable"):
        conn.execute(
            "UPDATE products SET stock = stock - 1 WHERE name = @name AND stock > 0",
            {"name": "kettle"},
        )
```

Un bloque de transacción se inicia de inmediato. Hace commit al final, o hace
rollback después de una excepción. Las transacciones no se anidan. Los ajustes
de transacción de una conexión, como el nivel de aislamiento, no pueden cambiar
mientras hay una transacción abierta.

Después de que falla una sentencia, el servidor descarta la transacción.
Entonces el driver lanza `InternalError` para cada sentencia o commit hasta que
llamas a `rollback()`. Para incluir el DDL admitido en la misma transacción que
tus escrituras, activa los
[cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes).
Usa autocommit para `TRUNCATE`.

Para repetir todas las lecturas y escrituras después de un conflicto de
serialización, usa `run_transaction()`. Llámalo cuando la conexión no tiene una
transacción abierta:

```python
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

Un conflicto reintentable lanza `SerializationFailure`, una subclase de
`OperationalError`. Para los códigos, consulta
[Reintentos y conflictos](/docs/serializable-retries#which-errors-to-retry-and-how).
El helper los reintenta con backoff y jitter. El callback debe poder ejecutarse
de nuevo de forma segura. Pon los efectos secundarios externos fuera de él. Para
un bucle de reintentos personalizado, usa `camusdb.is_retryable(exc)`.

Un commit sin resolver (`CADB0509`) es diferente. `commit()` envía de nuevo el
mismo commit, hasta 10 veces. No repite el trabajo.

## asyncio {#asyncio}

La interfaz asíncrona tiene el mismo comportamiento de transacciones y de
parámetros:

```python
import asyncio
import camusdb.aio


async def main():
    async with await camusdb.aio.connect(
        endpoint="http://localhost:5095", database="shop", autocommit=True,
    ) as conn:
        cursor = await conn.execute(
            "SELECT name, stock FROM products WHERE stock > @minimum",
            {"minimum": 0},
        )
        async for name, stock in cursor:
            print(name, stock)

        async with conn.transaction():
            await conn.execute(
                "UPDATE products SET stock = stock + 1 WHERE name = @name",
                {"name": "kettle"},
            )


asyncio.run(main())
```

Usa `await` con `connect()` y con los métodos que envían solicitudes, como
`execute()` y `commit()`. No uses `await` con `cursor()` ni con `transaction()`.
Usa `async for` con `cursor.stream(sql, parameters)`, y lee el iterador hasta el
final o ciérralo. `camusdb.aio.run_transaction()` recibe un callback asíncrono.

## Errores y administración {#errors-and-administration}

Los errores del driver tienen un `code` y un `message`. Usan las clases de
DB-API:

| Clase | Errores |
| --- | --- |
| `IntegrityError` | Violaciones de restricciones. |
| `DataError` | Valores no válidos. |
| `ProgrammingError` | Errores de SQL y de privilegios. |
| `OperationalError` | Fallos de conexión y de transacción. |
| `InterfaceError` | Uso incorrecto del driver, y respuestas mal formadas del servidor. |

`camusdb.codes` tiene constantes con nombre para los
[códigos de error del servidor](/docs/error-codes).

Las conexiones también tienen métodos de administración, como
`create_database()`. Para cambiar de base de datos, define `conn.database`
cuando no hay ninguna transacción abierta. La administración de bases de datos
se ejecuta fuera de la transacción de datos de la conexión. Consulta
[Ramas de base de datos](/docs/database-branching).

`conn.execute()` también puede ejecutar el DDL de funciones inline y de
extensiones, como `CREATE OR REPLACE FUNCTION`. El cuerpo de una función entre
comillas de dólar es un solo literal. Esto significa que un punto y coma en el
cuerpo no termina la sentencia. Consulta
[Extensiones de C#](/docs/csharp-extensions).

### Estadísticas del nodo y backups {#node-statistics-and-backups}

`conn.node_stats()` devuelve las lecturas de recursos del nodo seleccionado,
como el espacio libre en disco. Para inspeccionar un pool, pasa cada nodo:

```python
for endpoint in conn.endpoints:
    stats = conn.node_stats(endpoint)
    print(endpoint, stats.data_volume.available_bytes)
```

Una lectura no disponible es `-1`, y el motivo está en `stats.errors`. Con la
autenticación activada, el servidor exige un superusuario o `MONITOR`. Consulta
[Estadísticas de recursos del nodo](/docs/node-stats).

`conn.backups` gestiona los backups en línea:

```python
full = conn.backups.take_full()
incremental = conn.backups.take_incremental(full.backup_id)
chain = conn.backups.chain(incremental.backup_id)
preview = conn.backups.preview_garbage_collection()
```

Tiene más métodos, como `list()` y `take_coordinated()`. Los backups cubren
todas las bases de datos del nodo, y necesitan la configuración de backups del
servidor. Con la autenticación activada, quien llama debe ser un superusuario.
Si la autenticación está desactivada, los backups solo funcionan desde la misma
máquina. Para un backup coordinado del clúster, define `backup_endpoint` como el
coordinador de backups. Un backup completo puede reemplazar una base incremental
que no está disponible. Comprueba `was_substituted`. El driver no puede
restaurar backups. Consulta [Backup y restauración](/docs/backup-and-restore).

La conexión de asyncio tiene los mismos métodos de administración, con `await`.

## Límites actuales {#current-limits}

- `threadsafety` es `1`. Los threads pueden compartir el módulo, pero cada
  thread necesita una conexión separada.
- El driver no hace seguimiento de los tokens causales. La rotación de endpoints
  por sí sola no permite leer tus propias escrituras entre nodos. Consulta
  [Tokens causales](/docs/grpc-api#causal-tokens).
- El driver no admite gRPC ni HTTP/3. Las sentencias preparadas y OpenTelemetry
  tampoco están disponibles.
- Las claves de ajuste del driver de .NET, como `RoutingMode`, se aceptan y no
  tienen efecto. `Protocol=grpc` lanza `NotSupportedError`.
