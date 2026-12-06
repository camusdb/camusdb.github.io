---
sidebar_position: 3.55
translation_source: 6a0564a43c36921d0a3dfa7dedc1502c2d3051fe
---

# Autenticación y autorización

La autenticación comprueba quién es un cliente. La autorización comprueba qué
puede hacer ese cliente. Con las dos activadas, cada cliente se conecta como un
usuario con nombre, y cada usuario solo puede leer o cambiar las bases de datos
y las tablas sobre las que le otorgas privilegios.

## Cuándo activar la autenticación {#when-to-enable-authentication}

La autenticación está desactivada por defecto, y esto facilita iniciar un nodo
local. Con la autenticación desactivada, cualquier cliente que pueda llegar al
puerto de red del nodo tiene acceso completo a todas las bases de datos de ese
nodo.

Activa la autenticación cuando:

- El nodo es accesible desde una red que no controlas por completo, como una
  red en la nube o internet.
- Más de una aplicación o equipo usa el mismo servidor, y cada uno solo debe
  ver sus datos.
- Quieres el mínimo privilegio. Por ejemplo, un servicio de reportes solo
  recibe acceso de lectura, y solo un administrador puede ejecutar DDL.
- Una revisión de seguridad o una norma de cumplimiento exige usuarios con
  nombre y contraseñas.

Puedes dejarla desactivada para el desarrollo local y para un nodo de pruebas en
una máquina privada. Un despliegue de desarrollo existente sigue funcionando
hasta que un operador activa la autenticación.

## Qué cambia cuando la activas {#what-changes-when-you-enable-it}

Con la autenticación activada, CamusDB falla en modo cerrado (*fail closed*):

- El servidor no se inicia con un catálogo de usuarios vacío. Debes
  proporcionar credenciales de bootstrap para un administrador.
- Cada solicitud debe incluir un bearer token válido.
- CamusDB comprueba cada sentencia contra los privilegios que requieren sus
  tablas y sus bases de datos.
- Una solicitud sin cifrar desde otro host devuelve un error.
  Para las excepciones, consulta [TLS](#tls).

CamusDB guarda una contraseña solo como un verificador PBKDF2-HMAC-SHA256 con
sal. Las solicitudes normales de los clientes envían un bearer token de corta
duración, y la contraseña no se vuelve a enviar.

## Activa la autenticación {#enable-authentication}

Define el interruptor de la autenticación y los secretos con variables de
entorno o con un proveedor de secretos. No pongas una clave de tokens ni una
contraseña de bootstrap en `config.yml`. El ajuste de TLS no es un secreto, y
se explica en [TLS](#tls).

| Variable de entorno | Obligatoria | Significado |
| --- | --- | --- |
| `CAMUSDB_AUTH_ENABLED` | sí | Defínela como `true` para activar la autenticación y la autorización. Otros valores las dejan desactivadas. |
| `CAMUSDB_AUTH_TOKEN_KEY` | sí, con la autenticación activada | La clave del servidor para el HMAC de los secretos de los tokens de acceso en reposo. Debe tener al menos 32 bytes. Usa un valor aleatorio, como la salida de `openssl rand -hex 32`. Todos los nodos del clúster deben usar el mismo valor. |
| `CAMUSDB_BOOTSTRAP_USER` | solo en el primer arranque con autenticación | El nombre del primer superusuario, que se usa cuando el catálogo de autenticación está vacío. |
| `CAMUSDB_BOOTSTRAP_PASSWORD` | solo en el primer arranque con autenticación | La primera contraseña del superusuario inicial. |
| `CAMUSDB_NODE_SECRET` | en un clúster con autenticación | El secreto compartido para las rutas internas entre nodos. Si lo defines, debe tener al menos 32 bytes. Todos los nodos del clúster deben usar el mismo valor. |

Por ejemplo:

```bash
export CAMUSDB_AUTH_ENABLED=true
export CAMUSDB_AUTH_TOKEN_KEY="$(openssl rand -hex 32)"
export CAMUSDB_BOOTSTRAP_USER=admin
export CAMUSDB_BOOTSTRAP_PASSWORD="$(openssl rand -base64 24)"
export CAMUSDB_NODE_SECRET="$(openssl rand -hex 32)"
```

Al arrancar, se aplican estas reglas:

1. Si el catálogo de autenticación está vacío, CamusDB crea un superusuario
   inicial con los valores proporcionados.
2. Si el catálogo de autenticación está vacío y faltan los valores de
   bootstrap, el arranque falla.
3. Cuando existe al menos un usuario, CamusDB ignora los valores de bootstrap.

No crees usuarios mientras la autenticación está desactivada. Un usuario creado
en ese momento cuenta como un usuario existente. En el primer arranque con
autenticación, se omite el bootstrap. Ninguno de los usuarios es superusuario,
y no se escribe ninguna advertencia en el log. Para recuperarte, reinicia con la
autenticación desactivada y elimina esos usuarios. Después vuelve a arrancar con
los valores de bootstrap. Crea los otros usuarios como el superusuario inicial.

El arranque también falla cuando `CAMUSDB_AUTH_TOKEN_KEY`, o un
`CAMUSDB_NODE_SECRET` configurado, tiene menos de 32 bytes. En un solo nodo, el
secreto del nodo es opcional. Si no está definido, las rutas que llegan desde
los pares devuelven un error.

No hay ningún usuario por defecto ni ninguna contraseña por defecto.

## Inicio y cierre de sesión {#login-and-logout}

En el código de la aplicación, define el usuario y la contraseña en tu driver de
[.NET](/docs/dotnet-driver#authentication),
[TypeScript](/docs/typescript-connector#authentication) o
[Python](/docs/python-driver#authentication). El driver se encarga del inicio de
sesión y de la renovación del token. Un token de tu propio servicio de tokens
tiene un ciclo de vida separado. Consulta las opciones del driver.

Un operador crea los usuarios y los privilegios. Después de conectarse, las
aplicaciones usan sus métodos normales de consultas y de transacciones.

<details>
<summary>Protocolo de inicio de sesión y de tokens para clientes personalizados</summary>

Usa `/login` para cambiar un nombre de usuario y una contraseña por un bearer
token:

```http
POST /login
Content-Type: application/json

{ "user": "admin", "password": "secret" }
```

Una respuesta exitosa se ve así:

```json
{
  "status": "ok",
  "token": "camus_<id>.<secret>",
  "expiresAtUnixMs": 1785270000000,
  "expiresInSeconds": 900
}
```

Envía el token con cada solicitud HTTP posterior:

```http
POST /execute-sql-query
Authorization: Bearer camus_<id>.<secret>
Content-Type: application/json

{
  "databaseName": "app",
  "sql": "SELECT * FROM orders"
}
```

Para revocar el token actual, envía `/logout` con el mismo encabezado
`Authorization`:

```http
POST /logout
Authorization: Bearer camus_<id>.<secret>
```

Por defecto, un token tiene una vida útil absoluta de 15 minutos. No hay
refresh token, y un cliente vuelve a iniciar sesión cuando su token expira.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N as Nodo de CamusDB
    C->>N: POST /login con el usuario y la contraseña
    Note over N: Comprueba la contraseña contra el verificador PBKDF2 guardado
    N-->>C: token, expiresAtUnixMs, expiresInSeconds
    C->>N: POST /execute-sql-query con el token en Authorization Bearer
    Note over N: Comprueba los privilegios de la sentencia
    N-->>C: Filas
    Note over C,N: El token expira. No hay refresh token.
    C->>N: POST /login de nuevo
    N-->>C: Token nuevo
    C->>N: POST /logout con el token
    N-->>C: Token revocado
```

La respuesta del inicio de sesión muestra el plazo del token de dos formas:

- `expiresAtUnixMs` es el tiempo Unix absoluto en UTC, en milisegundos, a
  partir del cual CamusDB deja de aceptar el token.
- `expiresInSeconds` es el mismo plazo, como una duración que mide el
  servidor.

Usa estos campos para decidir cuándo renovar el token. No supongas una vida útil
fija, porque un operador puede cambiar `access_token_ttl` (milisegundos, por
defecto `900000`). Renueva el token antes de que venza el plazo.

Un cambio de contraseña, un `DROP USER` o una llamada a `/logout` invalida los
tokens del usuario.

## Tokens de gRPC {#grpc-tokens}

Un cliente gRPC envía el mismo bearer token en los metadatos de la solicitud:

```text
authorization: Bearer camus_<id>.<secret>
```

Usa el servicio gRPC `CamusAuth` para obtener y revocar tokens:

| RPC | Propósito |
| --- | --- |
| `Login(LoginRequest)` | Cambia `user` y `password` por `token`, `expires_at_unix_ms` y `expires_in_seconds`. |
| `Logout(LogoutRequest)` | Revoca el token de los metadatos `authorization`. Un segundo cierre de sesión no causa ningún problema. |

Un despliegue que solo usa gRPC no necesita la API HTTP ni `/login`.

Los errores de autenticación y de autorización corresponden a códigos de estado
normales de gRPC:

| Condición | Estado de gRPC |
| --- | --- |
| Falta un token, o el token no es válido o expiró | `UNAUTHENTICATED` |
| Quien llama está autenticado, pero no tiene un privilegio | `PERMISSION_DENIED` |
| Se alcanzó el rate limit de inicio de sesión o el límite de KDF | `RESOURCE_EXHAUSTED` |

Consulta la [API gRPC](/docs/grpc-api) para ver la referencia del servicio.

</details>

## TLS {#tls}

Con la autenticación activada, una solicitud sin cifrar desde otro host devuelve
`CADB0519` (HTTP 400) por defecto, también cuando no lleva una credencial. Las
solicitudes desde loopback están permitidas, y no necesitas un certificado para
desarrollar en un solo host.

Usa HTTPS en producción, o termina TLS delante de la API HTTP. Usa TLS también
para gRPC.

TLS puede terminar delante del nodo, por ejemplo en un ingress o en un service
mesh. Entonces el proceso de CamusDB solo ve la conexión de confianza sin
cifrar. En esa configuración, desactiva la comprobación del transporte, y
mantén activados la autenticación y los privilegios:

```yaml
require_tls_when_auth_enabled: false
```

También puedes usar el flag de la CLI:

```bash
camusdb --require-tls-when-auth-enabled false
```

Este ajuste no es un secreto, y va en la configuración normal. No lo desactives
en un nodo al que los clientes pueden llegar directamente.

### TLS entre nodos {#tls-between-nodes}

En un clúster con autenticación, los nodos también se autentican entre sí. El
tráfico de replicación entre nodos no lleva un token de usuario. Cada nodo
demuestra su identidad con un certificado de cliente en el puerto de Raft (TLS
mutuo). Las siguientes claves de `config.yml` lo activan. Defínelas en todos los
nodos, y reinicia los nodos.

```yaml
mode: cluster
raft_certificate: /etc/camusdb/tls/node.pfx
raft_mutual_tls_enabled: true
raft_peer_ca: /etc/camusdb/tls/ca.crt
```

`raft_certificate` es un archivo PFX, y no debe estar protegido con contraseña.
El puerto de Raft lo sirve, y el nodo lo presenta a sus pares. Debe permitir la
autenticación de cliente, es decir, el uso extendido de clave `clientAuth` o
ningún uso extendido de clave. `raft_peer_ca` es un archivo PEM con la CA a la
que debe llegar la cadena de los certificados de los pares. Cualquier
certificado que firmó esta CA se acepta como par. Esto significa que deberías
usar una CA que solo firme los certificados de los nodos de este clúster. No se
comprueba la revocación.

Un nodo con la autenticación activada y al menos una entrada en `peers` no se
inicia cuando `raft_mutual_tls_enabled` está desactivado. Un clúster de un solo
nodo no lo necesita. Define también el mismo `CAMUSDB_NODE_SECRET` en todos los
nodos. Para ver las claves, consulta la
[referencia de ajustes](/docs/settings-reference).

## Administra los usuarios {#manage-users}

Las sentencias de administración de usuarios son sentencias de nivel de
servidor. No necesitan una base de datos, pero requieren un superusuario.

```camussql
CREATE USER myapp IDENTIFIED WITH sha256_password BY 'app-password';
CREATE USER myapp IDENTIFIED BY 'app-password';
CREATE USER IF NOT EXISTS myapp IDENTIFIED BY 'app-password';
CREATE USER grant_target;

ALTER USER admin IDENTIFIED BY 'new-password' REPLACE 'current-password';
ALTER USER admin IDENTIFIED WITH sha256_password BY 'new-password' REPLACE 'current-password';
ALTER USER myapp IDENTIFIED BY 'new-password';

DROP USER myapp;
DROP USER IF EXISTS myapp;
```

CamusDB solo admite `sha256_password`, y lo usa por defecto cuando omites
`IDENTIFIED WITH`.

`CREATE USER grant_target` crea un usuario sin contraseña que puede recibir
privilegios. Ese usuario no puede iniciar sesión hasta que le defines una
contraseña con `ALTER USER`.

Usa un parámetro vinculado para las contraseñas:

```camussql
CREATE USER myapp IDENTIFIED BY @password;
ALTER USER admin IDENTIFIED BY @new_password REPLACE @current_password;
```

Con un parámetro, la contraseña en texto plano no aparece en el historial del
shell ni en los logs de consultas. Una contraseña puede tener como máximo 1 KiB.
Los logs del servidor no muestran los literales de contraseña de una sentencia
`ALTER USER ... REPLACE ...`.

Cuando un usuario cambia su contraseña, la sentencia debe incluir `REPLACE` con
la contraseña actual. Esto también se aplica a un superusuario que cambia su
propia contraseña. Un superusuario no necesita la contraseña actual para
restablecer la contraseña de otro usuario. Un cambio de contraseña invalida los
tokens existentes del usuario, incluido el token de la solicitud.

### Lista las cuentas {#list-accounts}

Usa `SHOW USERS` para listar el catálogo de usuarios:

```camussql
SHOW USERS;
SHOW USERS LIKE 'app_%';
```

El resultado tiene una fila por cuenta, ordenadas por nombre de usuario:

| Columna | Significado |
| --- | --- |
| `user` | El nombre de la cuenta, con las mayúsculas y minúsculas que se usaron al crearla. |
| `id` | El ID inmutable de la cuenta, o `NULL` para las cuentas antiguas que se crearon antes de que existieran los IDs. |
| `superuser` | Si la cuenta omite las comprobaciones de privilegios. |
| `has_password` | Si la cuenta puede iniciar sesión. |
| `grants` | El número de registros de privilegios de la cuenta. |
| `created_at` | La hora de creación en UTC. |

La salida no incluye hashes de contraseñas ni otros datos de las contraseñas. `SHOW USERS` requiere un superusuario, porque muestra todas las cuentas
del servidor.

## Otorga privilegios {#grant-privileges}

Usa `GRANT` y `REVOKE` para administrar los privilegios sobre los objetos:

```camussql
GRANT SELECT, INSERT ON app.* TO myapp;
GRANT SELECT ON app.orders TO reader;
GRANT ALTER, INDEX ON app.orders TO migrator;
GRANT ALL PRIVILEGES ON app.* TO poweruser;
GRANT MONITOR ON *.* TO monitoring;

REVOKE INSERT ON app.* FROM myapp;

SHOW GRANTS FOR myapp;
SHOW GRANTS FOR *;
SHOW GRANTS;
```

`SHOW GRANTS FOR <user>` devuelve los privilegios de ese usuario. `SHOW GRANTS`
devuelve los privilegios del usuario autenticado.

`SHOW GRANTS FOR *` devuelve los privilegios de todas las cuentas, ordenados por
nombre de cuenta y por objeto. Las cuentas que no tienen privilegios no
aparecen. Para listar todas las cuentas, usa `SHOW USERS`. La sentencia requiere
un superusuario.

Con la autenticación activada, solo un superusuario puede ver los privilegios de
otro usuario. Los otros usuarios pueden ver sus propios privilegios. El error de
`SHOW GRANTS FOR <other>` no muestra si ese usuario existe.

CamusDB admite estos privilegios:

| Privilegio | Permite |
| --- | --- |
| `SELECT` | Leer los datos de una tabla, y sus metadatos con `SHOW COLUMNS` y `SHOW CREATE TABLE`. |
| `INSERT` | Insertar una fila. |
| `UPDATE` | Actualizar una fila. |
| `DELETE` | Eliminar una fila. |
| `CREATE TABLE` | Crear una tabla, una vista, una vista materializada o una secuencia en el alcance. |
| `DROP` | Eliminar una tabla en el alcance. Eliminar una base de datos necesita un superusuario. |
| `ALTER` | Modificar los metadatos de una tabla o de una base de datos en el alcance. |
| `INDEX` | Crear, modificar o eliminar un índice en el alcance. |
| `CREATE` | Crear una función inline de C# en el alcance. Crear una base de datos necesita un superusuario. |
| `MONITOR` | Leer las estadísticas de recursos del nodo. Solo es válido en `*.*`, y no da acceso a los datos de la aplicación. |
| `ALL PRIVILEGES` | Todos los privilegios concretos anteriores, excepto `MONITOR`. |

Para crear una clave foránea, también necesitas `SELECT` sobre la tabla padre
referenciada. No hay un privilegio `REFERENCES` separado.

Un privilegio tiene uno de tres alcances, del más amplio al más reducido:

| Alcance | Ejemplo | Significado |
| --- | --- | --- |
| Global | `*.*` | Todas las bases de datos y todas las tablas. |
| Base de datos | `app.*` | Todas las tablas de una base de datos. |
| Tabla | `app.orders` | Una tabla. |

Los privilegios se suman. Otorgar un privilegio que el usuario ya tiene no tiene
ningún efecto. `REVOKE` solo quita un privilegio del alcance que coincide. Un
privilegio en otro alcance no cambia. Un `REVOKE` que no quita ningún privilegio
termina con éxito y una advertencia, y la advertencia nombra los privilegios de
alcance más amplio que todavía lo otorgan. Por ejemplo, después de
`GRANT SELECT ON app.* TO reader`,
`REVOKE SELECT ON app.orders FROM reader` termina con éxito con esta advertencia:

```text
REVOKE removed nothing: reader has no SELECT grant on app.orders. The grant on app.* still gives SELECT.
```

Después, `reader` puede leer `app.orders` como antes. Un `REVOKE` que solo
quita algunos de los privilegios que nombra advierte sobre los demás.
`REVOKE ALL PRIVILEGES` nombra los privilegios que tiene el registro de
privilegios de su alcance, así que solo advierte cuando ese registro no tiene
ninguno. Comprueba el resultado con `SHOW GRANTS FOR`.

Un privilegio se aplica a la identidad inmutable de una base de datos o de una
tabla. Después de cambiar el nombre, el privilegio se aplica como antes. Una
tabla que eliminas y vuelves a crear no recibe los privilegios de la tabla
anterior.

`GRANT` no crea usuarios, y no puede convertir a un usuario en superusuario.
Solo el bootstrap define el atributo de superusuario.

## Aplica los cambios de autorización {#apply-authorization-changes}

La mayoría de los cambios de privilegios no necesitan un flush manual:

```camussql
FLUSH PRIVILEGES;
FLUSH SESSIONS;
```

Las dos sentencias requieren un superusuario y no devuelven filas.

Cada nodo guarda en caché las decisiones de autorización durante, como máximo,
el TTL de la caché de autorización, que es de 1 segundo por defecto. Un `GRANT`,
un `REVOKE`, un `DROP USER` o un cambio de contraseña se aplica a la siguiente
solicitud en el nodo donde se hizo. Los otros nodos ven el cambio cuando su
decisión en caché expira y vuelven a leer el catálogo. Con un TTL de `0`, los
cambios se aplican de inmediato en todos los nodos, y cada solicitud hace una
búsqueda en el catálogo. Los streams de batch de gRPC de larga duración vuelven
a resolver la autorización con la misma frecuencia.

### Streams de batch de gRPC y expiración del token {#grpc-batch-streams-and-token-expiry}

Un stream de `BatchExecute` envía su bearer token una vez, cuando se abre el
stream. La vida útil del token limita durante cuánto tiempo el token puede abrir
un stream nuevo o hacer una llamada unaria. No termina un stream de batch que se
abrió mientras el token era válido.

Después de que el token expira, el stream resuelve la autorización a partir de
la cuenta con la que se autenticó, con el mismo TTL de la caché de
autorización. Los privilegios que se otorgan o se revocan llegan a la siguiente
operación dentro de ese tiempo.

Una revocación anticipada de la sesión termina el stream. `/logout`,
`FLUSH SESSIONS`, un cambio de contraseña y `DROP USER` invalidan la sesión. Un
stream que termina de esta forma devuelve `UNAUTHENTICATED` con `CADB0516`. El
cliente debe volver a iniciar sesión y abrir un stream nuevo.

El servidor conserva por poco tiempo los registros de sesiones expiradas, y un
stream abierto puede distinguir una expiración normal de una revocación. Un
stream nuevo necesita un token válido. Renueva el token antes de
`expiresAtUnixMs`.

`FLUSH PRIVILEGES` hace que este nodo descarte las decisiones de autorización en
caché y vuelva a leer el catálogo de usuarios y de privilegios. También
incrementa un contador de versión de la caché de autorización para todo el
clúster. Después, los otros nodos descartan las decisiones del catálogo anterior
dentro del mismo TTL. No revoca sesiones, y los clientes no necesitan volver a
iniciar sesión.

`FLUSH SESSIONS` elimina todas las sesiones guardadas, y todos los clientes de
todos los nodos deben volver a iniciar sesión. Úsalo para invalidar las
credenciales que están fuera del servidor. Los cambios normales de privilegios
no lo necesitan.

## Reglas de control de acceso {#enforcement-rules}

Con la autenticación activada, CamusDB comprueba cada sentencia antes de
ejecutarla.

Para leer una tabla, una sentencia necesita `SELECT` sobre cada tabla a la que
hace referencia en cualquier parte de la sentencia, por ejemplo en un join o en
una subconsulta. El `EXPLAIN` de una consulta necesita los mismos privilegios
que la consulta.

`SELECT ... FOR UPDATE` también requiere `UPDATE` sobre su tabla, también en un
`EXPLAIN` normal. Consulta
[lecturas que toman locks sobre filas](/docs/sql-queries#for-update).

Una escritura necesita el privilegio de escritura correspondiente:

- `INSERT` para una inserción.
- `UPDATE` para una actualización.
- `DELETE` para una eliminación.

`INSERT ... ON CONFLICT DO UPDATE` y `UPSERT` requieren `INSERT` y `UPDATE`.
CamusDB comprueba los dos antes de la ejecución, también si ninguna fila entra
en conflicto. `DO NOTHING` solo requiere `INSERT`. Consulta
[manejo de conflictos](/docs/sql-writes#on-conflict).

Una escritura con `RETURNING` también necesita `SELECT` sobre la tabla de
destino. El flag de solicitud que solo pide el conteo (`discard_returning_rows`
en gRPC, `discardReturningRows` sobre HTTP y en el conector de TypeScript) no
quita esa comprobación. El método `ExecuteNonQueryAsync()` del driver de .NET
define ese flag.

[`TRUNCATE`](/docs/truncate-table) necesita `DELETE` y `DROP` sobre la tabla de
destino. CamusDB comprueba los dos privilegios por separado, y se pueden otorgar
por separado.

El DDL necesita el privilegio de DDL correspondiente, o un superusuario. Dos
áreas necesitan un superusuario: la administración de usuarios y de
privilegios, y el DDL del ciclo de vida de las bases de datos. Las rutas HTTP
`/create-db`, `/drop-db` y `/close-db` también requieren un superusuario.

La API gRPC tipada de filas comprueba la tabla de la solicitud. `InsertRow`
necesita `INSERT`, `Query` y `QueryById` necesitan `SELECT`, `UpdateRows` y
`UpdateById` necesitan `UPDATE`, y `DeleteRows` y `DeleteById` necesitan
`DELETE`.

Las rutas del clúster que muestran la topología o cambian el estado del clúster
requieren un superusuario. `/v1/cluster/health` responde sin una credencial, y
un orquestador puede usarla para comprobar el nodo. Solo un superusuario ve los
campos detallados: el rol del nodo, las [particiones](/docs/concepts#partition)
que aloja y las particiones cuya replicación se detuvo. Con la autenticación
desactivada, las rutas de salida del clúster y de
[factor de replicación](/docs/concepts#replica-and-replication-factor) solo
aceptan solicitudes desde loopback.

Un usuario que no tiene ningún privilegio en una base de datos no puede ver su
nombre. Una sentencia en esa base de datos devuelve `CADB0010`
`DatabaseDoesntExist`, el mismo error que para un nombre desconocido. Esto se
aplica a todas las API de cliente. Un privilegio global, un privilegio sobre
`db.*` o un privilegio sobre una tabla de la base de datos hace visible la base
de datos. Cada sentencia necesita su privilegio sobre la tabla, como siempre.

Las sentencias de catálogo siguen la misma regla:

- `SHOW DATABASES` solo lista las bases de datos a las que puede acceder quien
  llama.
- `SHOW TABLES` y `SHOW TABLES FROM db` solo listan las tablas sobre las que
  quien llama tiene un privilegio. Un destino invisible de
  `SHOW TABLES FROM db` devuelve `DatabaseDoesntExist`.
- `SHOW BRANCHES`, `SHOW ANCESTORS` y `SHOW ORPHAN DATABASES` omiten las bases
  de datos que quien llama no puede ver.

Algunas sentencias no abren una tabla, como `SHOW TABLES` y un `SELECT` sin
cláusula `FROM`. Un usuario autenticado puede ejecutarlas cuando la base de
datos actual es visible para él.

La inspección a nivel de base de datos, como `SHOW DATABASE` y
`SHOW ORPHAN TABLES`, necesita `SELECT` en el alcance de base de datos: un
privilegio sobre `db.*` o `*.*`, o un superusuario. Un privilegio sobre una
tabla hace visible la base de datos, pero no permite estas lecturas.

La inspección de una tabla necesita `SELECT` sobre esa tabla, por ejemplo
`SHOW CREATE TABLE` o [`SHOW STATISTICS`](/docs/show-statistics).

[`SHOW PARTITIONS`](/docs/sql-inspection#raft-partitions) requiere un
superusuario y se puede ejecutar antes de seleccionar una base de datos.

`SHOW ENGINE STATS` muestra el funcionamiento interno de un nodo. Necesita un
superusuario, y los privilegios sobre bases de datos o tablas no se aplican a
esta sentencia.

Las llamadas REST y gRPC de
[estadísticas de recursos del nodo](/docs/node-stats) aceptan un superusuario o
una cuenta con `MONITOR`. `MONITOR` no forma parte de `ALL PRIVILEGES`, y es más
reducido que el acceso de superusuario a propósito.

Las sentencias de configuración también necesitan un superusuario:
`SHOW VARIABLES`, `SHOW CLUSTER SETTINGS` y
[`SET` y `RESET CLUSTER SETTING`](/docs/runtime-cluster-settings).

Una regla es más estricta de lo necesario. Un `UPDATE` o un `DELETE` con una
subconsulta que lee otra tabla necesita el privilegio de escritura sobre esa
segunda tabla. `SELECT` sería suficiente.

## Valores por defecto en tiempo de ejecución {#runtime-defaults}

Estos valores por defecto son ajustes de seguridad a nivel de proceso:

| Ajuste | Clave | Valor por defecto | Significado |
| --- | --- | --- | --- |
| Vida útil del token de acceso | `access_token_ttl` | 900000 ms (15 minutos) | La vida útil absoluta de un bearer token. |
| TTL de la caché de autorización | `authentication_cache_ttl` | 1000 ms (1 segundo) | La antigüedad máxima de un token o de una decisión de privilegios en caché en otro nodo. Un cambio hecho en este nodo se aplica a la siguiente solicitud. Con `0`, cada solicitud hace una búsqueda en el catálogo. |
| Retención de sesiones expiradas | `expired_session_retention_ms` | 300000 ms (5 minutos) | Cuánto tiempo conserva el servidor el registro de una sesión expirada, para que un stream de batch de gRPC activo pueda distinguir una expiración normal del token de una revocación. |
| Iteraciones del hash de contraseñas | `password_hash_iterations` | 600,000 | El factor de trabajo de PBKDF2-HMAC-SHA256, que se guarda con cada credencial. |
| Concurrencia de KDF en el inicio de sesión | `login_kdf_max_concurrency` | 8 | El número máximo de comprobaciones de contraseñas simultáneas en un nodo. |
| Intentos de inicio de sesión por minuto | `login_max_attempts_per_minute` | 20 | El rate limit de inicio de sesión para una cuenta desde una dirección de origen. Los inicios de sesión exitosos también cuentan. |
| Intentos de inicio de sesión por origen por minuto | `login_max_attempts_per_source_per_minute` | 200 | El rate limit de inicio de sesión para todas las cuentas desde una dirección de origen. Los inicios de sesión exitosos también cuentan. |
| Entradas del rate limiter de inicio de sesión | `login_rate_limit_max_entries` | 100,000 | El número máximo de claves de las que hace seguimiento cada contador del rate limit de inicio de sesión. |
| Intervalo del barrido de sesiones | `session_reaper_interval_ms` | 300000 ms (5 minutos) | Cada cuánto se eliminan las sesiones expiradas del dashboard y de los bearer tokens. `0` o menos desactiva el barrido. |
| Entradas máximas de la caché de identidades | `authentication_cache_max_entries` | 10,000 | El tamaño máximo de la caché de identidades autenticadas en un nodo. |
| Exigencia de TLS | `require_tls_when_auth_enabled` | `true` | Rechaza cada solicitud sin cifrar desde otro host. Las solicitudes desde loopback están permitidas. La forma de la línea de comandos es `--require-tls-when-auth-enabled true\|false`. |

Todos estos ajustes necesitan un reinicio, excepto
`require_tls_when_auth_enabled`.

## Errores {#errors}

Un error de autenticación no muestra qué credencial era incorrecta.

| Código | Estado HTTP | Significado |
| --- | --- | --- |
| `CADB0512 UserAlreadyExists` | 409 | `CREATE USER` apunta a un usuario existente, y la sentencia no tiene `IF NOT EXISTS`. |
| `CADB0513 UserDoesNotExist` | 404 | `ALTER USER`, `DROP USER`, `GRANT` o `REVOKE` apunta a un usuario desconocido. |
| `CADB0514 UnsupportedAuthPlugin` | 400 | `IDENTIFIED WITH` nombra un plugin de autenticación que CamusDB no admite. |
| `CADB0515 InvalidPrivilege` | 400 | `GRANT` o `REVOKE` usa un privilegio desconocido o no válido. |
| `CADB0516 AuthenticationFailed` | 401 | Las credenciales faltan, no son válidas, expiraron o se revocaron, o el nombre de usuario o la contraseña son incorrectos. |
| `CADB0517 InsufficientPrivilege` | 403 | Quien llama está autenticado, pero no tiene el privilegio que necesita la sentencia. |
| `CADB0518 TooManyAuthAttempts` | 429 | Quien llama superó el rate limit de inicio de sesión, o el límite de comprobaciones de contraseñas simultáneas. |
| `CADB0519 InsecureTransport` | 400 | Llegó una solicitud sin cifrar desde otro host mientras se exige TLS. Una solicitud anónima también lo recibe. |

Para los otros códigos, consulta [Códigos de error](/docs/error-codes).
