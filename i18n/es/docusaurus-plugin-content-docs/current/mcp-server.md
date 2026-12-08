---
sidebar_position: 7.2
description: "Permite que los agentes de IA listen, expliquen y consulten datos de CamusDB a través del Model Context Protocol. Con la autenticación activada, el servidor aplica los privilegios del usuario de CamusDB con el que se conecta."
translation_source: a0eb3420c734d72104c77e186adcb386b996cbaa
---

# Servidor MCP

El servidor MCP de CamusDB permite que un agente de IA inspeccione y consulte
CamusDB a través de un conjunto de herramientas con tipos. El agente puede
ejecutar SQL de solo lectura y explicar consultas. También puede hacer algunas
tareas de configuración, como crear una tabla. Con la autenticación activada, el
servidor MCP se conecta como un usuario de CamusDB que tú eliges. Cada llamada se
comprueba contra los privilegios de ese usuario. Esto significa que un agente
cuyo usuario solo tiene `SELECT` no puede cambiar datos.

MCP es el Model Context Protocol. Cualquier cliente que admite MCP puede usar el
servidor. El cliente MCP inicia el servidor y se comunica con él a través de
`stdio`. El servidor se conecta a un nodo o a un clúster de CamusDB a través de
la biblioteca `CamusDB.Client`.

<ArchDiagram
  sources={[
    {label: 'Herramientas de esquema y de diagnóstico', icon: 'log'},
    {label: 'Herramientas de consulta', icon: 'log'},
    {label: 'Herramientas de escritura', icon: 'log'},
  ]}
  hub={{label: 'Servidor MCP de CamusDB', icon: 'chip'}}
  targets={[{label: 'CamusDB', sub: 'Nodo o clúster, a través de CamusDB.Client', icon: 'database'}]}
  title="Un agente de IA llama a las herramientas del servidor MCP de CamusDB. El servidor envía cada llamada a un nodo o a un clúster de CamusDB a través de CamusDB.Client."
/>

Las [skills para agentes de CamusDB](/docs/agent-skills) agregan orientación
sobre el SQL de CamusDB y el diseño de esquemas.

## Requisitos previos {#prerequisites}

- Un servidor de CamusDB en ejecución al que pueda llegar la máquina del cliente
  MCP.
- El SDK de .NET 10, para compilar el servidor MCP.
- El código fuente de `https://github.com/camusdb/camusdb-mcp`.

## Compila el servidor {#build}

Clona el repositorio y compílalo:

```bash
git clone https://github.com/camusdb/camusdb-mcp
cd camusdb-mcp
dotnet build camusdb-mcp.sln
```

El ejecutable está en:

```text
CamusDB.Mcp/bin/Debug/net10.0/CamusDB.Mcp
```

## Configuración {#configuration}

El servidor lee su configuración de variables de entorno:

| Variable | Valor por defecto | Descripción |
| --- | --- | --- |
| `CAMUS_MCP_CONNECTION_STRING` | ninguno | Una cadena de conexión completa, como `Endpoint=http://localhost:5095;Database=mydb;Timeout=30`. Cuando está definida, `CAMUS_MCP_ENDPOINT` se ignora. |
| `CAMUS_MCP_ENDPOINT` | `http://localhost:5095` | El endpoint de CamusDB. Para usar varios nodos, separa los endpoints con comas. |
| `CAMUS_MCP_DEFAULT_DATABASE` | ninguno | La base de datos para una llamada que omite el argumento `database`. Una clave `Database=...` en la cadena de conexión también la define. |
| `CAMUS_MCP_TIMEOUT_SECONDS` | `10` | El timeout de una sentencia. Solo se aplica con `CAMUS_MCP_ENDPOINT`. |
| `CAMUS_MCP_MAX_ROWS` | `1000` | El número máximo de filas que devuelve una herramienta. |
| `CAMUS_MCP_USER` | ninguno | El usuario de CamusDB con el que se inicia sesión. |
| `CAMUS_MCP_PASSWORD` | ninguno | La contraseña de `CAMUS_MCP_USER`. |
| `CAMUS_MCP_ACCESS_TOKEN` | ninguno | Un bearer token de otra fuente. Se usa en lugar de un usuario y una contraseña. |
| `CAMUS_MCP_TOKEN_LIFETIME_SECONDS` | `600` | La duración del token, cuando el servidor de CamusDB no informa una. |

El argumento `database` es opcional en cada herramienta. Si una llamada lo omite,
o le da un valor vacío, la herramienta usa `CAMUS_MCP_DEFAULT_DATABASE`. Si no
hay un valor por defecto definido, una herramienta que necesita una base de datos
devuelve `CADB0400`. `select_query` también se ejecuta sin una base de datos,
para una sentencia que no necesita ninguna, como `SHOW DATABASES`.

La base de datos por defecto no limita al agente. Una llamada puede nombrar
cualquier base de datos a la que pueda llegar el usuario de MCP. Para limitar las
bases de datos, usa privilegios (consulta [Privilegios](#privileges)).

También puedes poner las credenciales en la cadena de conexión, por ejemplo
`User=mcp;Password=...`. Las otras claves son `AccessToken` y `TokenLifetime`.
Una variable `CAMUS_MCP_*` reemplaza la clave que corresponde y sus alias, como
`Uid` y `Pwd`.

### Configura un cliente MCP {#configure-an-mcp-client}

La mayoría de los clientes MCP usan un bloque de configuración JSON. Define
`command` como la ruta del ejecutable, y pasa las variables en `env`:

```json
{
  "mcpServers": {
    "camusdb": {
      "command": "/path/to/camusdb-mcp/CamusDB.Mcp/bin/Debug/net10.0/CamusDB.Mcp",
      "env": {
        "CAMUS_MCP_ENDPOINT": "http://localhost:5095",
        "CAMUS_MCP_DEFAULT_DATABASE": "mydb"
      }
    }
  }
}
```

Para un servidor con la autenticación activada, agrega las credenciales como se
muestra en [Autenticación](#authentication).

## Autenticación {#authentication}

La autenticación de CamusDB está desactivada por defecto. Si la autenticación
está desactivada en el servidor, no definas las variables de credenciales.

Si el servidor se inicia con `CAMUSDB_AUTH_ENABLED=true`, dale al servidor MCP un
usuario de CamusDB:

```json
{
  "mcpServers": {
    "camusdb": {
      "command": "/path/to/camusdb-mcp/CamusDB.Mcp/bin/Debug/net10.0/CamusDB.Mcp",
      "env": {
        "CAMUS_MCP_ENDPOINT": "https://camus.internal:7141",
        "CAMUS_MCP_DEFAULT_DATABASE": "analytics",
        "CAMUS_MCP_USER": "mcp",
        "CAMUS_MCP_PASSWORD": "app-secret"
      }
    }
  }
}
```

La contraseña se envía una vez, a cambio de un bearer token de corta duración.
Las llamadas posteriores envían el token. Se conserva un token para cada conjunto
de credenciales, durante la vida del proceso. El token se renueva antes de que
expire.

Si otro proceso crea el token, usa `CAMUS_MCP_ACCESS_TOKEN`:

```json
{
  "mcpServers": {
    "camusdb": {
      "command": "/path/to/camusdb-mcp/CamusDB.Mcp/bin/Debug/net10.0/CamusDB.Mcp",
      "env": {
        "CAMUS_MCP_ENDPOINT": "https://camus.internal:7141",
        "CAMUS_MCP_DEFAULT_DATABASE": "analytics",
        "CAMUS_MCP_ACCESS_TOKEN": "camus_..."
      }
    }
  }
}
```

Un token de acceso no se puede renovar. El servidor MCP necesita la contraseña
para obtener un token nuevo. Cuando el token expira o se revoca, las llamadas a
las herramientas devuelven `CADB0516`. Para un servidor MCP de larga duración,
deberías usar `CAMUS_MCP_USER` y `CAMUS_MCP_PASSWORD`.

### Privilegios {#privileges}

Otorga al usuario de MCP solo los privilegios que el agente necesita. Una
sentencia necesita un privilegio sobre cada tabla que lee, incluidas las tablas
de los joins y de las subconsultas:

```camussql
CREATE USER mcp IDENTIFIED BY 'app-secret';
GRANT SELECT ON analytics.* TO mcp;
```

Con este privilegio, el agente puede leer `analytics` y no puede cambiar datos.
Las herramientas de escritura, como `create_table` e `insert_rows`, están
disponibles para el agente. Sin embargo, devuelven `CADB0517` para este usuario.

Ninguna herramienta crea usuarios ni cambia privilegios. Hazlo desde una conexión
de superusuario.

### Errores de autenticación {#authentication-errors}

| Código | Significado |
| --- | --- |
| `CADB0516` | Las credenciales faltan, son incorrectas, expiraron o se revocaron. Corrige el entorno de MCP y reinicia el servidor, o proporciona un token nuevo. |
| `CADB0517` | El usuario no tiene un privilegio sobre una tabla que usa la sentencia. Otorga al usuario de MCP acceso a la base de datos o a la tabla. |
| `CADB0518` | Demasiados intentos de inicio de sesión para la cuenta. Espera a que termine la ventana del rate limit. |
| `CADB0519` | El endpoint sin cifrar está en otro host, y CamusDB exige TLS. Usa un endpoint `https://`, o un proxy de confianza que termine TLS. |

Cuando una llamada a una herramienta falla, el resultado tiene `isError: true`, y
el agente ve el código de error y el mensaje, por ejemplo
`An error occurred invoking 'select_query': CADB0517: ...`. Para los códigos de
esta tabla, el mensaje termina con `Hint:` y lo que debes hacer. El servidor MCP
también escribe cada llamada que falla en su log, en stderr.

### TLS {#tls}

Con la autenticación activada, una solicitud sin cifrar desde otro host devuelve
`CADB0519`. Las solicitudes desde loopback se permiten. Esto significa que el
desarrollo local sobre
`http://localhost` funciona, y no necesitas un certificado. Para otros hosts, usa
`https://`. Un nodo de CamusDB por defecto sirve HTTP en el puerto 5095, y HTTPS
en el puerto 7141 cuando el nodo tiene un certificado.

Si TLS termina en un proxy delante de CamusDB, mantén la conexión sin cifrar del
proxy dentro de tu red de confianza. Después inicia CamusDB con
`require_tls_when_auth_enabled: false` o `--require-tls-when-auth-enabled false`.

## Herramientas {#tools}

Cada llamada a una herramienta usa una conexión nueva y el modo autocommit. Una
transacción no continúa de una llamada a la siguiente.

### Herramientas de esquema {#schema-tools}

Estas herramientas solo leen:

| Herramienta | Resultado |
| --- | --- |
| `list_databases` | Las bases de datos. |
| `list_tables` | Las tablas de una base de datos. |
| `list_views` | Las vistas y las vistas materializadas de una base de datos. Para una vista materializada, también muestra si la vista está poblada y cuándo se refrescó por última vez. |
| `list_sequences` | Las secuencias de una base de datos y sus opciones, de `SHOW SEQUENCES`. |
| `list_branches` | Las ramas de una base de datos. |
| `list_ancestors` | Los padres de una rama, del más cercano al más lejano. La lista está vacía para una base de datos que no es una rama. |
| `list_indexes` | Los índices de una tabla. Un índice que se está construyendo no aparece en la lista. |
| `get_table_schema` | Las columnas de una tabla, de `SHOW COLUMNS`. |
| `list_functions` | Las funciones inline de C# de una base de datos, de `SHOW FUNCTIONS`. |
| `list_triggers` | Los triggers de una base de datos, o de una tabla con el argumento `table`. |
| `show_create` | El DDL que crea un objeto. `kind` es `table` (el valor por defecto), `view`, `materialized_view`, `sequence`, `function` o `trigger`. Un trigger también necesita `table`. Para una tabla, `withoutIndexes: true` omite los índices secundarios. |
| `get_table_statistics` | Las estadísticas del optimizador de una tabla, de `SHOW STATISTICS FOR TABLE`. |

### Herramientas de diagnóstico {#diagnostic-tools}

Estas herramientas solo leen. La mayoría necesita un superusuario cuando la
autenticación está activada, y la mayoría solo muestra el nodo que responde.
Algunas reciben un argumento `like`, un patrón `LIKE` de SQL que filtra las
filas.

| Herramienta | Resultado |
| --- | --- |
| `get_statement_stats` | Las [estadísticas de sentencias](/docs/statement-stats) de cada forma de sentencia. La recolección está desactivada por defecto. |
| `get_slow_queries` | El [log de consultas lentas](/docs/slow-query-log), con las más recientes primero. El log está desactivado por defecto. |
| `get_index_usage` | Los contadores de [uso de índices](/docs/index-usage) de una base de datos, o de una tabla. |
| `list_running_queries` | Las sentencias en ejecución. Un usuario que no es superusuario solo ve sus propias sentencias. Con `cluster: true`, muestra todos los nodos. |
| `list_connections` | Las conexiones abiertas. Con `cluster: true`, muestra todos los nodos. |
| `get_engine_stats` | Las [métricas del motor](/docs/engine-stats) del nodo. |
| `get_settings` | La salida de `SHOW VARIABLES` del nodo, y los [ajustes del clúster](/docs/runtime-cluster-settings). |
| `list_extensions` | Las [extensiones de C#](/docs/csharp-extensions) que cargó el nodo. |

Para otras sentencias `SHOW`, como `SHOW GRANTS`, usa `select_query`.

### Herramientas de consulta {#query-tools}

| Herramienta | Descripción |
| --- | --- |
| `select_query` | Ejecuta una sentencia `SELECT`, `SHOW` o `DESCRIBE`, incluidas las operaciones de conjuntos, como `UNION`, y las consultas `WITH` o `WITH RECURSIVE`. Una sentencia que puede cambiar datos, también después de una cláusula `WITH`, devuelve `CADB0400` y no se envía a CamusDB. El resultado tiene como máximo `CAMUS_MCP_MAX_ROWS` filas. El argumento `maxRows` puede bajar este límite. `truncated: true` significa que existen más filas. |
| `explain_query` | Ejecuta `EXPLAIN`. Si el SQL no empieza con `EXPLAIN`, se agrega la palabra clave. El SQL puede ser un `SELECT` con una cláusula `WITH`. `mode` es `plan` (el valor por defecto), `logical`, `physical` o `analyze`. `analyze` ejecuta la consulta y muestra los valores medidos de cada operador. |

`select_query` recibe parámetros con nombre. El SQL se refiere a ellos como
`@name`. El tipo JSON de cada valor define el tipo de CamusDB:

| Valor JSON | Tipo de CamusDB |
| --- | --- |
| cadena | `STRING` |
| `true` o `false` | `BOOL` |
| entero que cabe en 64 bits | `INT64` |
| otro número con hasta 15 dígitos significativos | `FLOAT64` |
| otro número con más dígitos | `NUMERIC`, a partir del texto exacto |
| `null` | `NULL` |
| array de valores de un solo tipo JSON | array, por ejemplo para `WHERE id = ANY(@ids)` |

Un array numérico se vincula como `INT64` si todos sus elementos son enteros. De
lo contrario, se vincula como `FLOAT64`. Un valor `NUMERIC` en un resultado se
devuelve como texto decimal exacto.

### Herramientas de escritura {#write-tools}

Estas herramientas construyen el SQL a partir de argumentos estructurados, y
después lo ejecutan:

| Herramienta | Descripción |
| --- | --- |
| `create_database` | Crea una base de datos. `ifNotExists: true` no devuelve un error si la base de datos existe. |
| `create_table` | Crea una tabla a partir de una lista de columnas con tipo. |
| `insert_rows` | Inserta filas. Cada fila es un objeto de nombres de columnas y valores. Los valores se envían como parámetros. |

En `create_table`, cada columna tiene un `name` y un `type`, y estos flags
opcionales:

- `primary`: la columna es parte de la clave primaria.
- `notNull`: la columna no acepta `NULL`.
- `index`: se crea en la columna un índice llamado `ix_<table>_<column>`.
- `unique`: dos filas no pueden tener el mismo valor en la columna.
- `default`: una expresión SQL para el valor por defecto, por ejemplo `0` o
  `'hello'`.

Se aceptan los siguientes tipos:

| Tipo | Alias |
| --- | --- |
| `oid` | `object_id` |
| `int64` | |
| `int`, `smallint` (un `int64` con un [rango más pequeño](/docs/data-types#type-reference)) | |
| `float64`, `float32` | `float`, `real` |
| `numeric` (precisión 38 y escala 9 fijas) | `decimal` |
| `string`, `string(N)` | `varchar`, `char`, `text` |
| `bool` | `boolean` |
| `bytes`, `bytes(N)` | `blob` |
| `date`, `datetime` | `timestamp` |
| `uuid` | `guid` |
| `array(T)`, para un tipo escalar `T` | |
| `serial` (una columna de identidad `int64`) | `bigserial` |

`insert_rows` envía las filas en bloques de 500. Cada bloque hace commit por
separado. Esto significa que, si un bloque falla, los bloques anteriores
conservan su commit. La herramienta también recibe las siguientes opciones:

- `onConflict`: `error` (el valor por defecto) hace fallar el bloque cuando una
  clave existe. `do_nothing` omite la fila. `upsert` actualiza la fila guardada,
  y necesita el privilegio `UPDATE`.
- `conflictColumns`: la clave única que compara `upsert`. El valor por defecto es
  la clave primaria.
- `returning`: las columnas que se leen de cada fila escrita, o `["*"]`. Úsalo
  para obtener valores generados, como los IDs.

El resultado cuenta las filas insertadas y las actualizadas. Las filas omitidas
no se cuentan.

## Límite de seguridad {#safety-boundary}

`select_query` y `explain_query` reciben texto SQL del agente. Antes de que el
SQL se envíe a CamusDB, el servidor MCP lo comprueba. Una sentencia que puede
cambiar datos devuelve `CADB0400`. La comprobación tiene los siguientes pasos:

1. Se omiten los comentarios SQL y los paréntesis de apertura antes de la primera
   palabra clave. Esto significa que un comentario no puede ocultar la primera
   palabra clave, como en `/* SELECT */ DELETE ...`.
2. Si la primera palabra clave es `WITH`, la comprobación omite la cláusula
   `WITH` y lee la palabra clave que sigue. Las consultas con nombre de la
   cláusula solo pueden leer, porque CamusDB solo acepta una consulta ahí. Sin
   embargo, la sentencia después de la cláusula puede escribir, como en
   `WITH s AS (...) DELETE ...`. La comprobación lee los literales de cadena, los
   nombres entre comillas, el texto entre comillas de dólar y los comentarios
   como lo hace el analizador léxico de CamusDB. Esto significa que un `)` en una
   cadena no puede terminar la cláusula antes de tiempo. Si la comprobación no
   puede leer la cláusula, devuelve el error.
3. La palabra clave debe estar en una lista de permitidos. Para `select_query`,
   la lista es `SELECT`, `SHOW`, `DESCRIBE` y `DESC`. Para `explain_query`, es
   `EXPLAIN` y `SELECT`. Después de una cláusula `WITH`, solo se permite
   `SELECT`.
4. Una llamada a `nextval` o `setval` devuelve el error. Estas funciones cambian
   una secuencia.
5. Una lectura que toma locks sobre filas, como `SELECT ... FOR UPDATE`, devuelve
   el error. Cada llamada a una herramienta hace commit de inmediato. Esto
   significa que el lock solo puede bloquear a quienes escriben. Con
   `explain_query`, se permite en todos los modos, excepto `analyze`.

```mermaid
flowchart TD
    Q["SQL para select_query"] --> S["Omite los comentarios y<br/>los paréntesis de apertura"]
    S --> W{"¿La primera palabra<br/>clave es WITH?"}
    W -->|no| K{"¿La palabra clave es SELECT,<br/>SHOW, DESCRIBE o DESC?"}
    W -->|sí| C{"¿Se puede leer<br/>la cláusula WITH?"}
    C -->|no| R["CADB0400, no se envía<br/>a CamusDB"]
    C -->|sí| X{"¿La palabra clave después de<br/>la cláusula es SELECT?"}
    X -->|no| R
    K -->|no| R
    X -->|sí| L{"¿nextval, setval<br/>o FOR UPDATE?"}
    K -->|sí| L
    L -->|sí| R
    L -->|no| P{"¿La autenticación está activada y el<br/>usuario de MCP no tiene el privilegio?"}
    P -->|sí| E["CADB0517 de CamusDB"]
    P -->|no| OK["Filas, como máximo<br/>CAMUS_MCP_MAX_ROWS"]
```

Las herramientas de escritura solo aceptan nombres que coinciden con
`^[a-zA-Z_][a-zA-Z0-9_]*$`. Todos los valores se envían como parámetros de
CamusDB, y ningún valor se pone en el texto SQL.

## Notas de seguridad {#security-notes}

El servidor MCP puede hacer todo lo que puede hacer su usuario de CamusDB. Con la
autenticación desactivada, cualquiera que pueda iniciar el servidor y llegar a
CamusDB tiene acceso completo.

El cliente MCP inicia el servidor. Cualquiera que pueda iniciar o cambiar ese
proceso puede usar su acceso a CamusDB. Si el archivo de configuración del
cliente MCP contiene `CAMUS_MCP_PASSWORD` o `CAMUS_MCP_ACCESS_TOKEN`, mantén el
archivo en secreto.

Para los flujos de trabajo con agentes, deberías:

- Conectar el servidor MCP a una base de datos o a una rama que el agente pueda
  inspeccionar o cambiar.
- Usar una [rama de base de datos](/docs/database-branching) para los
  experimentos con el esquema y los datos.
- Darle al usuario de MCP los privilegios mínimos que funcionan. Si el servidor
  MCP tiene un error, los privilegios de CamusDB siguen limitando lo que puede
  hacer.
- Para las sesiones largas, usar `CAMUS_MCP_USER` y `CAMUS_MCP_PASSWORD`. Esto
  permite que el cliente renueve los tokens. Usa `CAMUS_MCP_ACCESS_TOKEN` para
  las sesiones cortas, o para las sesiones que gestiona otro sistema.

Para los usuarios y los privilegios, consulta
[Autenticación y autorización](/docs/sql-authentication).
