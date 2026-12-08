---
sidebar_position: 7.3
translation_source: d30309b52256e4c772d130fa095041c8c5939392
---

# camus-dump

`camus-dump` es una utilidad de backup lógico para CamusDB. Lee una base de
datos y escribe su esquema y sus filas como SQL. También puede escribir los
usuarios y sus privilegios. Después puedes cargar ese SQL con `camus-cli` o con
otro cliente de SQL de CamusDB.

El dump escribe literales exactos para los valores de CamusDB, por ejemplo para
los valores `NUMERIC` y los floats de precisión completa.

Por defecto, el dump es consistente entre tablas. Fija un instante cuando
empieza, y lee todas las tablas como estaban en ese instante. Lee
[Punto en el tiempo](#point-in-time) antes de desactivar ese comportamiento.

## Elige un dump o un backup físico {#choose-a-dump-or-a-physical-backup}

Usa `camus-dump` cuando quieres SQL legible, por ejemplo para revisar una base
de datos o para copiar datos a otro sistema a través de SQL de CamusDB normal. Los
datos deben ser lo bastante pequeños para volver a cargarlos en un tiempo
razonable.

Para la recuperación ante desastres, o para una base de datos de decenas de
gigabytes o más, usa [Backup y restauración](/docs/backup-and-restore). Un
backup físico cubre un nodo completo, y puede restaurar a un punto en el tiempo
elegido sin volver a cargar cada fila. Para más información, consulta
[Backups físicos frente a dumps lógicos](/docs/backup-and-restore#physical-backups-versus-logical-dumps).

## Instala la herramienta {#install}

Instala la herramienta global. Necesita el SDK de .NET 10:

```bash
dotnet tool install --global CamusDB.Dump
```

El comando es `camus-dump`.

## Uso básico {#basic-usage}

Haz un dump de una base de datos en la salida estándar:

```bash
camus-dump --endpoint http://localhost:5096 --database factory
```

Haz un dump de una tabla con 100 filas en cada `INSERT`, y escríbelo en un
archivo:

```bash
camus-dump \
  --endpoint http://localhost:5096 \
  --database factory \
  --table orders \
  --batch 100 \
  --output orders.sql
```

Haz un dump de la base de datos como estaba hace cinco minutos, en una forma que
puedes cargar en un esquema existente:

```bash
camus-dump \
  --endpoint http://localhost:5096 \
  --database factory \
  --as-of -5m \
  --if-not-exists \
  --output factory.sql
```

Haz un dump de cada base de datos del servidor en un archivo separado:

```bash
camus-dump \
  --endpoint http://localhost:5096 \
  --all-databases \
  --output-directory backup/
```

Haz un dump en un archivo comprimido:

```bash
camus-dump \
  --endpoint http://localhost:5096 \
  --database factory \
  --output factory.sql.gz
```

La extensión `.gz` selecciona gzip. También puedes pasar `--compress gzip`, y
enviar el stream comprimido a otro comando con un pipe.

Por defecto, `camus-dump` usa gRPC en `http://localhost:5096`, el puerto gRPC
por defecto de CamusDB. Para usar REST, pasa `--protocol rest` con el endpoint
REST.

## Opciones de conexión {#connection-options}

| Opción | Descripción |
| --- | --- |
| `-c`, `--connection-source` | Una cadena de conexión completa. Las otras opciones de conexión completan las claves que la cadena de conexión no define. |
| `-e`, `--endpoint` | El endpoint del servidor, o un pool de endpoints separados por comas. Por defecto, `http://localhost:5096`. |
| `-d`, `--database` | La base de datos del dump. Por defecto, `test`. |
| `-A`, `--all-databases` | Hace un dump de todas las bases de datos del servidor. |
| `-X`, `--exclude-database` | Con `--all-databases`, omite estas bases de datos. Usa nombres separados por comas, o repite la opción. |
| `--protocol` | `grpc` (por defecto) o `rest`. El puerto del endpoint debe corresponder al protocolo. REST en el puerto gRPC devuelve *An HTTP/1.x request was sent to an HTTP/2 only endpoint*. |
| `--timeout` | El timeout de cada sentencia, en segundos. Por defecto, `10`. |

Por ejemplo, con una cadena de conexión:

```bash
camus-dump \
  --connection-source "Endpoint=http://localhost:5096;Database=factory;Protocol=grpc"
```

## Autenticación {#authentication}

La autenticación de CamusDB está desactivada por defecto. Si la autenticación
está activada, pasa credenciales o un bearer token:

```bash
CAMUSDB_PASSWORD=app-secret \
camus-dump -e https://camus.internal:5096 -d factory -u app
```

Para escribir la contraseña en un prompt:

```bash
camus-dump -e https://camus.internal:5096 -d factory -u app --ask-password
```

Para usar un token de otra fuente:

```bash
CAMUSDB_ACCESS_TOKEN="camus_..." \
camus-dump -e https://camus.internal:5096 -d factory
```

| Opción | Descripción |
| --- | --- |
| `-u`, `--user` | El usuario con el que se inicia sesión. |
| `-p`, `--password` | La contraseña. Otros procesos pueden ver una contraseña en la línea de comandos. Usa `CAMUSDB_PASSWORD` o `--ask-password`. |
| `-W`, `--ask-password` | Pide la contraseña en un prompt. |
| `--access-token` | Un bearer token de otra fuente. Otros procesos pueden verlo en la línea de comandos. Usa `CAMUSDB_ACCESS_TOKEN`. |
| `--token-lifetime` | Cuánto tiempo se reutiliza un token, en segundos, cuando el servidor no da una expiración. Por defecto, `600`. |

La utilidad intercambia la contraseña una vez por un bearer token de corta
duración. Las sentencias posteriores envían el token. Con gRPC, el inicio de
sesión usa el servicio `CamusAuth` en el mismo canal. El usuario necesita los
privilegios para las sentencias `SHOW` y `SELECT` que ejecuta el dump.

Fuera de loopback, usa una dirección `https://`. Mientras TLS es obligatorio,
una solicitud con credenciales sobre HTTP sin TLS devuelve un error, excepto
desde loopback. Si una VPN o un túnel SSH protege el enlace, pasa
`-c "AllowInsecureCredentials=true"` para enviar credenciales por ese enlace.

## Elige qué incluir en el dump {#choose-what-to-dump}

| Opción | Descripción |
| --- | --- |
| `-t`, `--table` | Hace un dump solo de estas tablas. Usa nombres separados por comas, o repite la opción. |
| `-x`, `--exclude-table` | Omite estas tablas. Usa nombres separados por comas, o repite la opción. |
| `-w`, `--where` | Incluye solo las filas que cumplen esta condición, en cada tabla del dump. El texto se agrega después de `WHERE` como SQL sin procesar. No lo construyas a partir de entradas que no son de confianza. |
| `--as-of` | Lee todas las tablas como estaban en este punto en el tiempo. |
| `--no-as-of` | Lee los datos más recientes con commit confirmado. |
| `--all-users` | También exporta todas las cuentas y los privilegios, incluidos los privilegios `MONITOR`. Necesita un superusuario, y un servidor con `SHOW USERS` y `SHOW GRANTS FOR *`. |
| `--users` | También exporta estas cuentas y sus privilegios. Úsala para servidores más antiguos, o para algunas de las cuentas. |
| `--no-create-table` | No escribe `CREATE TABLE`. |
| `--no-data` | No escribe `INSERT`. |
| `--no-indexes` | No escribe el DDL de los índices secundarios. |

Por ejemplo:

```bash
camus-dump -e http://localhost:5096 -d factory \
  --table orders \
  --where "status = 'open'" \
  --output open-orders.sql
```

## Haz un dump de todas las bases de datos {#dump-all-databases}

`--all-databases` lista las bases de datos con `SHOW DATABASES`, y hace el dump
de una a la vez. Omite las bases de datos que nombra `--exclude-database`:

```bash
# Todas las bases de datos, en un stream de secciones
camus-dump -A -o server.sql

# Todas las bases de datos excepto dos, en un archivo para cada base de datos
camus-dump -A -X scratch,tempdb --output-directory backup/
```

La utilidad lee todas las bases de datos como estaban en el mismo instante. Fija
ese instante una vez, antes de la primera sentencia. Sin embargo,
`--single-transaction` lee cada base de datos en una transacción separada. Esto
significa que cada base de datos es consistente, pero las bases de datos no
comparten un snapshot.

Cada sección empieza con `CREATE DATABASE IF NOT EXISTS` y `USE`. Esto significa
que un archivo puede restaurar todas las bases de datos. `USE` no es SQL del
servidor, y el servidor devuelve un error para él. El cliente lo lee y envía las
siguientes sentencias a esa base de datos. `camus-cli` entiende `USE`.

Con `--output-directory`, la utilidad escribe un archivo `<database>.sql` para
cada base de datos. Cada archivo también empieza con
`CREATE DATABASE IF NOT EXISTS` y `USE`. Si tu cliente no entiende `USE`, haz un
dump de cada base de datos con `-d` y sin `--create-database`. Ese archivo no
tiene `USE`, y lo cargas sobre una conexión a la base de datos de destino.

Las otras opciones se aplican a cada base de datos. `-t` y `-x` buscan nombres
de tablas en todas las bases de datos, y `-w` filtra las filas de cada tabla.
Una condición sobre una columna que solo tienen algunas tablas falla en las
otras tablas.

## Punto en el tiempo {#point-in-time}

Por defecto, el dump no lee los datos más recientes. Cuando empieza, fija un
instante un segundo por detrás del reloj, y lee cada tabla con
[`AS OF SYSTEM TIME`](/docs/time-travel-reads). Esto significa que una escritura
del último segundo antes del dump no está en él.

Sin un instante fijo, un usuario podría escribir una fila entre los scans de la
primera y la última tabla. Esa fila estaría en el dump, pero una fila a la que
hace referencia, en una tabla que ya se había leído, podría no estar. El dump
restauraría entonces un estado que la base de datos no tuvo.

El encabezado del dump registra el instante. Puedes usarlo para repetir el dump:

```text
-- Point in time: 2026-07-29 19:15:35.277+00:00
-- Rows read with AS OF SYSTEM TIME '2026-07-29 19:15:35.277+00:00'; table definitions and indexes are current.
```

Para seleccionar otro instante, usa `--as-of`:

```bash
# Hace cinco minutos
camus-dump -d factory --as-of -5m

# Un instante UTC absoluto, por ejemplo el que registró un dump anterior
camus-dump -d factory --as-of "2026-07-29 19:15:35.277+00:00"

# Milisegundos desde la época Unix
camus-dump -d factory --as-of 1721420000000
```

Un desplazamiento debe ser negativo. Su unidad puede ir de milisegundos (`ms`) a
días (`d`), por ejemplo `-30s` o `-2h`. La utilidad lo convierte en un instante
absoluto una vez, antes de la primera sentencia. Esto significa que todas las
tablas comparten un snapshot.

Ten en cuenta lo siguiente:

- Solo las filas son históricas. `SHOW CREATE TABLE` y `SHOW INDEXES` no tienen
  una forma de lectura histórica. Esto significa que el esquema del dump es el
  actual. Una tabla creada después del instante está en el dump sin filas.
- Una fila hija del instante puede fallar al cargarse si su fila padre no está
  en el snapshot. El dump ordena las tablas y las filas según sus claves
  foráneas. Sin embargo, no puede agregar una fila padre que no está en el
  snapshot.
- La retención de las versiones antiguas de las filas limita hasta dónde puedes
  leer. Por defecto, es de una hora. Un instante anterior al historial
  conservado devuelve `CADB0847`, y el dump imprime un hint. Para más
  información, consulta [Lecturas históricas](/docs/time-travel-reads).
- `--single-transaction` reemplaza el instante fijo. CamusDB no acepta un
  `SELECT` con `AS OF SYSTEM TIME` en una transacción explícita, que ya lee de un
  solo snapshot. `--single-transaction` con `--as-of` es un error.
- `--no-as-of` lee los datos más recientes con commit confirmado, y las tablas
  no comparten un snapshot.

## Forma de la salida {#shaping-the-output}

| Opción | Descripción |
| --- | --- |
| `-b`, `--batch` | Las filas de cada sentencia `INSERT`. Por defecto, `100`. |
| `-o`, `--output` | Escribe en un archivo, en lugar de la salida estándar. |
| `--output-directory` | Escribe un archivo `<database>.sql` para cada base de datos en este directorio. El directorio se crea si no existe. No se puede usar con `-o`. |
| `-z`, `--compress` | `gzip` o `none`. El valor por defecto es `gzip` cuando el nombre del archivo de `--output` termina en `.gz`. Con `--output-directory`, los archivos gzip se llaman `<database>.sql.gz`. |
| `--defer-indexes` | Escribe las sentencias `CREATE INDEX` de cada tabla después de sus filas. |
| `--add-drop-table` | Escribe `DROP TABLE IF EXISTS` y `DROP SEQUENCE IF EXISTS` antes del primer `CREATE`. |
| `--if-not-exists` | Escribe `CREATE TABLE IF NOT EXISTS`, para cargar en un esquema existente. |
| `--create-database` | Escribe `CREATE DATABASE IF NOT EXISTS` y `USE` para la base de datos del dump. `--all-databases` lo hace por defecto. |
| `--single-transaction` | Lee todas las tablas de un solo snapshot Serializable del presente, en lugar de un instante pasado fijo. La lectura no toma locks. |
| `--strict` | Falla, en lugar de escribir `NULL`, para un valor que no tiene un literal SQL exacto. |
| `--no-header` | No escribe el encabezado de comentarios. |
| `--no-progress` | No muestra barras de progreso en el error estándar cuando escribes en `--output` o `--output-directory`. |

Para una restauración, deberías empezar con `--batch 100`. Una fila en cada
`INSERT` suele ser mucho más lenta. Un batch muy grande puede llegar al límite de
mutaciones de la transacción, o al límite de tamaño de mensaje del transporte en
tablas anchas.

`--defer-indexes` carga las filas de una tabla antes de construir los índices
secundarios. Puede ayudar a una tabla con un índice secundario. Para una tabla
con varios índices, puede ser más lento. Cada construcción diferida de un índice
hace un scan de la tabla. Mantén el destino fuera de servicio hasta que se
construyan los índices diferidos. Si el servidor de origen no admite
`SHOW CREATE TABLE ... WITHOUT INDEXES`, `--defer-indexes` imprime una
advertencia y no puede diferir los índices inline.

Cuando escribes en un archivo o en un directorio, las barras de progreso se
muestran en el error estándar. La salida estándar es solo para el SQL.

Solo su propietario puede leer y escribir los archivos de salida. Si la ruta de
salida es un enlace simbólico, el dump devuelve un error, y no sigue el enlace.

## Usuarios y privilegios {#users-and-grants}

`camus-dump` también puede exportar cuentas y privilegios:

```bash
camus-dump -e https://db1.internal:5096 -u admin -A --all-users \
  --output-directory backup/

camus-dump -e https://db1.internal:5096 -u admin -d shop \
  --users app,reporting -o shop.sql
```

`--all-users` usa `SHOW USERS` y `SHOW GRANTS FOR *`. Necesita un superusuario y
un servidor que admita esas sentencias. `--users` lee cada cuenta nombrada con
`SHOW GRANTS FOR name`. Esto también funciona con servidores más antiguos que no
pueden listar todas las cuentas.

La exportación tiene dos partes. Las sentencias `CREATE USER IF NOT EXISTS` van
antes de los datos, y las sentencias `GRANT` van después. Un privilegio necesita
su cuenta, y también su base de datos y su tabla. Con `--output-directory`, las
dos partes son `users.sql` y `grants.sql`. Cárgalas en este orden:

```bash
camus-cli -c "Endpoint=http://db1.internal:5095;Database=test" -f backup/users.sql
camus-cli -c "Endpoint=http://db1.internal:5095;Database=test" -f backup/shop.sql
camus-cli -c "Endpoint=http://db1.internal:5095;Database=test" -f backup/grants.sql
```

Las contraseñas no se exportan. El servidor guarda solo verificadores de
contraseñas. Una cuenta restaurada no puede iniciar sesión hasta que definas una
contraseña nueva con `ALTER USER name IDENTIFIED BY '...'`. El estado de
superusuario tampoco se exporta. Es una propiedad del usuario inicial, no un
privilegio.

## Contenido del dump {#dump-contents}

Un dump puede tener las siguientes sentencias, en este orden:

1. Comentarios de encabezado, con el punto en el tiempo de las filas.
2. `CREATE USER IF NOT EXISTS` para las cuentas exportadas.
3. `CREATE DATABASE IF NOT EXISTS` y `USE`.
4. `CREATE EXTENSION` para las extensiones instaladas, y `CREATE FUNCTION` para
   las funciones inline de C#.
5. `DROP TABLE IF EXISTS` y `DROP SEQUENCE IF EXISTS`, con
   `--add-drop-table`.
6. `CREATE SEQUENCE`, cada una seguida de `SELECT setval(...)` para su posición.
7. Las tablas. Una tabla tiene su `CREATE TABLE`, después sus sentencias
   `CREATE INDEX IF NOT EXISTS` y después sus filas. Con `--defer-indexes`, los
   índices van después de las filas.
8. `CREATE TRIGGER`, después de todas las filas. Esto significa que la carga no
   dispara los triggers.
9. `GRANT` para las cuentas exportadas.
10. Un comentario `-- Dump completed`.

El dump no incluye las vistas ni las vistas materializadas. Anótalas con
`SHOW CREATE VIEW` y `SHOW CREATE MATERIALIZED VIEW`, y vuelve a crearlas después
de la carga. Para más información, consulta
[Dump lógico y reimportación](/docs/logical-dump-and-reimport).

Un dump tiene la siguiente forma:

```camussql
CREATE DATABASE IF NOT EXISTS factory;
USE factory;

CREATE TABLE IF NOT EXISTS `orders` (
  `id` OID NOT NULL DEFAULT (gen_id()),
  `name` STRING(20) NULL,
  PRIMARY KEY (`id`)
);

INSERT INTO `orders` (`id`, `name`)
VALUES
  (STR_ID('507f1f77bcf86cd799439011'), 'first order'),
  (STR_ID('507f1f77bcf86cd799439012'), 'second order');
```

## Codificación de los literales {#literal-encoding}

`camus-dump` escribe cada valor como un literal de SQL de CamusDB que da el mismo
valor guardado cuando se carga:

| Tipo | Forma en el dump |
| --- | --- |
| `OID` | `STR_ID('...')` |
| `STRING` | `'...'`, o `E'...'` si la cadena tiene una barra invertida o un carácter de control |
| `INT64` | Un literal entero |
| `FLOAT64`, `FLOAT32` | Un literal numérico con todos sus dígitos |
| `NUMERIC` | `NUMERIC '...'`, un literal con tipo exacto |
| `BOOL` | `true` o `false` |
| `BYTES` | `X'...'`, un literal hexadecimal |
| `DATE` | Una cadena `yyyy-MM-dd` entre comillas |
| `DATETIME` | Una cadena ISO 8601 entre comillas, con siete dígitos fraccionarios cuando hace falta |
| `UUID` | Una cadena UUID canónica entre comillas |
| `JSONB` | `JSONB '...'` |
| `ARRAY` | `ARRAY[...]` |
| `NULL` | `NULL` |

Una cadena con caracteres especiales, como barras invertidas o caracteres NUL,
se vuelve a cargar sin cambios. Para las reglas de los literales, consulta
[Tipos de datos](/docs/data-types#string-literals).

El dump escribe cada índice dos veces: en el `CREATE TABLE`, y como una
sentencia `CREATE INDEX IF NOT EXISTS` separada. La definición de un índice
tiene la dirección de ordenamiento y el comentario de cada columna, si el
servidor de origen los devuelve. Esto significa que los índices están en el dump
también con `--no-create-table`, y que `--defer-indexes` puede construirlos
después de las filas.

Para los [índices de expresiones](/docs/sql-indexes#expression-indexes), usa una
versión de camus-dump que lea la columna `Key` de `SHOW INDEXES`. Las versiones
anteriores se detienen con un error cuando encuentran una clave con una
expresión.

## Secuencias y valores de identidad {#sequences-and-identity-values}

El dump restaura las secuencias y sus posiciones.

Las secuencias independientes van antes de las tablas. El valor por defecto de
una columna puede usar una. A cada `CREATE SEQUENCE` le sigue
`SELECT setval('name', n)`, que restaura su posición. Las columnas de identidad
y las columnas `serial` crean sus secuencias a través de `CREATE TABLE`. Su
`setval` va después de las filas de la tabla.

Las filas se insertan con valores explícitos, que no mueven una secuencia. Sin
`setval`, una secuencia restaurada podría devolver valores que ya tienen las
filas restauradas. Ten en cuenta que cada `setval` tarda unos cinco segundos.
Espera el lease del almacenamiento. Un dump con muchas secuencias tarda más en
cargarse. Para más información, consulta [Secuencias](/docs/sequences).

`GENERATED ALWAYS AS IDENTITY` normalmente no acepta un valor proporcionado. Las
sentencias `INSERT` de esas tablas usan `OVERRIDING SYSTEM VALUE`. Esto
significa que las filas restauradas conservan sus valores de identidad.

Las definiciones y las posiciones de las secuencias son las actuales cuando
empieza el dump. No son históricas con `--as-of`. El servidor no conserva el
historial de las secuencias. `--no-create-table` omite `CREATE SEQUENCE`, y
`--no-data` omite las posiciones.

## Claves foráneas {#foreign-keys}

`camus-dump` ordena las tablas y las filas para que una restauración pueda
comprobar todas las claves foráneas en una sola pasada.

Una tabla se escribe después de las tablas a las que hace referencia. Con
`--add-drop-table`, las eliminaciones están en el orden opuesto: las tablas
hijas antes que sus tablas padre.

En una tabla que hace referencia a sí misma, las filas padre se escriben antes
que sus filas hijas. Las filas que se hacen referencia entre sí en un ciclo no
se pueden cargar con sentencias separadas. La utilidad las escribe juntas en un
solo `INSERT` al final de la tabla, e imprime una advertencia. Ese `INSERT` no
sigue `--batch`.

Si un filtro, como `--table` o `--where`, deja fuera una tabla padre o una fila
padre, ese padre ya debe existir en el destino. La utilidad imprime una
advertencia cuando una tabla del dump hace referencia a una tabla que los
filtros de tablas excluyen.

## Valores con pérdida {#lossy-values}

La mayoría de los valores guardados tienen un literal SQL exacto. `camus-dump`
imprime una advertencia para cada valor que no puede restaurar de forma exacta.
Sin embargo, con gRPC, un `camus-dump` compilado antes de que existiera un tipo
de columna lee esa columna como `NULL` y no imprime ninguna advertencia. Por
ejemplo, camus-dump 0.9.5 escribe los valores `JSONB` y `NUMERIC` como `NULL`.
Comprueba la versión con `camus-dump --version`, y actualiza la herramienta
cuando actualices el servidor.

Un float no finito se escribe como un cast, por ejemplo
`CAST('NaN' AS float64)` o `CAST('-Infinity' AS float32)`. El dump imprime
entonces una nota. Un servidor más antiguo no acepta estos casts. Para más
información, consulta
[Valores de punto flotante](/docs/data-types#floating-point-values).
`camus-dump` 0.18.0 y las versiones posteriores conservan estos valores con los
dos protocolos. Una versión anterior puede escribir `NULL` en su lugar.

Los valores `DATETIME` conservan su precisión completa. Un valor con una
fracción más pequeña que un milisegundo se escribe con siete dígitos
fraccionarios.

## Restaura un dump {#restore-a-dump}

Para restaurar un dump, cárgalo con `camus-cli`. Pon la base de datos de destino
en la cadena de conexión:

```bash
camus-cli -c "Endpoint=http://localhost:5096;Protocol=grpc;Database=factory" \
  -f factory.sql
```

`-f` se detiene en el primer error. Si el dump no tiene `CREATE DATABASE`, crea
primero la base de datos de destino. En una sesión interactiva de `camus-cli`,
también puedes cargar un archivo con `source`:

```camussql
CREATE DATABASE IF NOT EXISTS factory;
use factory;
source ./factory.sql
```

Para restaurar un dump comprimido, descomprímelo hacia el cliente:

```bash
gunzip -c factory.sql.gz | camus-cli factory -f -
```

Un dump completo termina cada sección de base de datos con un comentario
`-- Dump completed`, salvo que hayas usado `--no-header`. Comprueba que ese
comentario existe cuando un dump pasó a un almacenamiento de objetos, o por un
pipeline que puede conservar una subida parcial.

Para cargas interactivas, consulta [camus-cli](/docs/camus-cli).
