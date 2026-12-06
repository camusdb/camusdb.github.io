---
sidebar_position: 7.25
translation_source: f48b5bd5d73345a0f4f232cb6be41cc87750adf4
---

import ThemedImage from '@theme/ThemedImage';
import useBaseUrl from '@docusaurus/useBaseUrl';

# Web Console

La Web Console es un espacio de trabajo en el navegador para CamusDB. Puedes
ejecutar SQL, leer planes de consulta como diagramas, y cambiar el esquema y las
filas. También puedes comprobar el estado de los nodos y los backups. No
necesitas un cliente SQL en cada máquina.

<ThemedImage
  alt="Web Console de CamusDB"
  sources={{
    light: useBaseUrl('/img/screenshots/webconsole-query-light.webp'),
    dark: useBaseUrl('/img/screenshots/webconsole-query-dark.webp'),
  }}
/>

## Inicio rápido {#quick-start}

Necesitas un servidor de CamusDB en ejecución. Por defecto, sirve REST en el
puerto `5095` y gRPC en el puerto `5096`. La consola puede usar cualquiera de
los dos protocolos.

Instala la consola como herramienta de .NET. Necesita el runtime de .NET 10 o
posterior:

```bash
dotnet tool install -g CamusDB.WebConsole
camusdb-webconsole --endpoint http://localhost:5095 --database demo
```

La consola se inicia en `http://127.0.0.1:5164` y abre tu navegador. Para
cambiar la conexión de tu sesión del navegador, haz clic en **Configure** en la
barra de la aplicación.

| Opción | Descripción |
| --- | --- |
| `--endpoint <url>` | El servidor de CamusDB. Por defecto, `http://localhost:5095`. |
| `--database <name>` | La base de datos que se abre primero. |
| `--protocol <name>` | `rest` (por defecto) o `grpc`. |
| `--user <name>` | El usuario con el que se inicia sesión. Escribe la contraseña en **Configure**. |
| `--port <number>` | El puerto de la consola. Por defecto, `5164`. `0` elige un puerto libre. |
| `--no-browser` | No abre el navegador. |
| `--version`, `--help` | Muestra la versión o la ayuda. |

No hay una opción para la contraseña, porque otros usuarios pueden leer una
línea de comandos en la lista de procesos. Usa **Configure** o la variable de
entorno `CamusDB__Password`. Para actualizar la herramienta, ejecuta
`dotnet tool update -g CamusDB.WebConsole`.

La herramienta escucha solo en loopback. Las opciones de ASP.NET Core, como
`--urls`, cambian la dirección en la que escucha, y en ese caso la consola no
abre el navegador. Antes de servir a otras máquinas, lee
[Despliega en una red](#deploy-on-a-network).

### Ejecútala con Docker {#run-it-with-docker}

```bash
docker run --rm -p 127.0.0.1:8080:8080 \
  -e CamusDB__Endpoint=http://host.docker.internal:5095 \
  -e CamusDB__Database=demo \
  camusdb/camusdb-webconsole:latest
```

Abre `http://localhost:8080`.

- `host.docker.internal` es la máquina host en Docker Desktop. En Linux sin ese
  nombre, usa la IP de la LAN del host, o agrega
  `--add-host=host.docker.internal:host-gateway`.
- `127.0.0.1:` en `-p` publica el puerto solo en el host de Docker. Mantenlo
  hasta que haya delante una puerta de acceso con autenticación. Consulta
  [Despliega en una red](#deploy-on-a-network).

### Ejecútala desde el código fuente {#run-from-source}

Con el SDK de .NET 10, desde una copia local de
[camusdb-webconsole](https://github.com/camusdb/camusdb-webconsole):

```bash
cd src/CamusDB.WebConsole
dotnet run
```

Abre la dirección que imprime la aplicación.

## Ejecuta SQL {#run-sql}

El editor es Monaco, el editor de VS Code, con resaltado de sintaxis y
autocompletado para el SQL de CamusDB. Cada pestaña tiene su SQL y sus
resultados por separado.

| Comando | Tecla | Ejecuta |
| --- | --- | --- |
| **Run statement** | Ctrl/Cmd+Enter | La sentencia en la posición del cursor, o el texto seleccionado. |
| **Run script** | Alt+X | Cada sentencia de la pestaña o de la selección, en orden. Cada sentencia recibe una pestaña de resultados. El script se detiene en el primer fallo. |

- Antes de que ejecutes una sentencia que elimina datos, como `DROP TABLE` o
  `TRUNCATE`, la consola lista esas sentencias y pide confirmación. Un script
  pregunta una vez, antes de su primera sentencia. Si cancelas, no se ejecuta
  ninguna sentencia.
- Un script se divide en cada `;` que no está entre comillas ni en un
  comentario. Un cuerpo entre dólares (`$$ … $$`) cuenta como texto entre
  comillas. Esto significa que un `CREATE FUNCTION` con un cuerpo de C# es una
  sola sentencia.
- **Stop** cancela la sentencia actual y el resto del script.

El autocompletado ofrece palabras clave y funciones. También ofrece las tablas
de la base de datos de la sesión, y las columnas de las tablas que nombra la
sentencia. Las consultas `WITH` aparecen como tablas, y `alias.` lista solo las
columnas de esa tabla. Los nombres que son palabras clave reciben acentos
graves. El DDL que ejecutas desde el editor actualiza el autocompletado y el
árbol del esquema.

### Transacciones {#transactions}

Cada sentencia hace commit por sí sola, salvo que haya una transacción abierta.
Para abrir una transacción, ejecuta `BEGIN` o `START TRANSACTION`. Para
cerrarla, ejecuta `COMMIT` o `ROLLBACK`. También puedes usar los botones
**Commit** y **Rollback** de la barra de herramientas del editor. Mientras una
transacción está abierta, la barra de herramientas muestra su base de datos y
el número de sus sentencias.

- La transacción pertenece a la sesión y no a una sola pestaña. Todas las
  sentencias que envía la consola van en ella, también las ediciones de filas y
  los diálogos del esquema.
- Para definir el nivel de aislamiento, ejecuta
  `SET TRANSACTION ISOLATION LEVEL …` como la primera sentencia después de
  `BEGIN`.
- Si una sentencia de la transacción falla, CamusDB hace rollback de la
  transacción, y la consola la cierra. **Stop** tiene el mismo resultado.
- Mientras la transacción está abierta, la sesión no puede cambiar a otra base
  de datos.
- **Connect** en **Configure** hace rollback de la transacción abierta. Un
  cierre de sesión y el fin de la sesión tienen el mismo efecto.

Algunas sentencias se comportan de otra forma en una transacción:

| Sentencia | Resultado |
| --- | --- |
| `TRUNCATE`, `ALTER TABLE … REWRITE STORAGE`, `ALTER SEQUENCE … RESTART` | `CADB0538`. Se hace rollback de la transacción. |
| `CREATE`, `DROP`, `ALTER` o `RENAME DATABASE` | La consola no la envía. La transacción no se cierra. |
| Otro DDL, como `CREATE TABLE` o `GRANT` | Hace commit de inmediato. Un `ROLLBACK` no lo deshace. |
| DDL de esquema sobre una tabla en la que escribió la transacción | El `COMMIT` devuelve `CADB0502`, y las escrituras se pierden. |

Para más información, consulta [Transacciones en SQL](/docs/sql-transactions).

### Historial de consultas {#query-history}

El botón del reloj lista las últimas 200 sentencias, de la más reciente a la más
antigua. Cada entrada muestra detalles como la base de datos y la duración.
Puedes buscar texto en las entradas. Haz doble clic en una entrada para abrirla
en una pestaña nueva.

El historial está en el `localStorage` del navegador. La consola reemplaza cada
literal de cadena de `CREATE USER` y `ALTER USER` por `'********'`. Esto
significa que el historial no contiene contraseñas.

## Trabaja con los resultados {#work-with-results}

Cómo muestra una sentencia su resultado:

- Una consulta, como `SELECT` o `SHOW`, llena la cuadrícula.
- Una escritura con `RETURNING` muestra las filas devueltas y el número de filas
  afectadas.
- El resto del DML y del DDL muestra el número de filas afectadas y un mensaje
  de estado.
- Después de una cláusula `WITH`, decide la sentencia principal.
  `WITH s AS (…) UPDATE …` muestra un conteo, y
  `WITH s AS (…) DELETE … RETURNING …` muestra filas.

La cuadrícula da estilo a cada celda según su tipo. Los blobs se muestran en
hexadecimal. `NUMERIC` muestra su texto exacto, hasta 38 dígitos. `JSONB`
muestra el documento en la forma de texto de PostgreSQL, con el documento
completo en un tooltip. Un `null` de JSON se muestra como `null`, y un `NULL`
de SQL se muestra como `NULL`.

### Paginación {#paging}

Un `SELECT` sin un `LIMIT` o un `OFFSET` final carga una página de `MaxRows`
filas (por defecto, `1000`). Esto incluye `WITH … SELECT`. **Fetch more**
agrega la siguiente página. Deberías agregar `ORDER BY` cuando el orden de las
páginas debe ser estable.

- Un resultado tiene como máximo 100,000 filas. Para ver más, acota la consulta
  con `WHERE`, o usa `LIMIT` y `OFFSET`.
- Otras sentencias que devuelven filas, como `SHOW` o un `SELECT` con un
  `LIMIT`, cargan hasta `MaxRows` filas. La consola avisa cuando corta el
  resultado.

### Ordena y filtra {#sort-and-filter}

Haz clic en el encabezado de una columna para ordenar de forma ascendente. Haz
clic otra vez para ordenar de forma descendente, y una tercera vez para quitar
el orden. `NUMERIC` se ordena por su valor exacto, y `NULL` va primero.

| Pestaña | El orden y el filtro se aplican a |
| --- | --- |
| Pestaña de consulta | Las filas cargadas. Usa **Filter loaded rows** para filtrar. |
| Pestaña de datos (**Edit/View Data**) | La tabla, en el servidor. Un clic en un encabezado agrega `ORDER BY`, y el cuadro **WHERE** agrega una condición. La consola escribe la nueva consulta en el editor de la pestaña. |

### Copia celdas {#copy-cells}

Haz clic en una celda para seleccionarla. Usa Shift+clic o arrastra para
seleccionar un rectángulo. Ctrl/Cmd+A selecciona todas las filas cargadas, y
Esc borra la selección.

Ctrl/Cmd+C copia la selección como texto separado por tabulaciones, que una hoja
de cálculo pega como celdas. Haz clic derecho en una celda para otros formatos:

| Elemento | Copia |
| --- | --- |
| **Copy with headers** | Texto separado por tabulaciones, con los nombres de las columnas en la primera línea. |
| **Copy as CSV** / **Copy as JSON** | El mismo formato que **Export**. |
| **Copy as Markdown** | Una tabla de Markdown. |
| **Copy as SQL INSERT** | Un `INSERT` por cada fila. En una pestaña de datos, nombra la tabla. |

Una copia contiene solo las filas cargadas. Un nuevo orden o filtro borra la
selección. **Fetch more** también la borra.

### Exportación {#export}

**Export** en la barra de herramientas de los resultados descarga las filas
cargadas como CSV o JSON. La exportación usa el orden y el filtro de la
cuadrícula, y no vuelve a ejecutar la consulta. Para un resultado paginado, usa
primero **Fetch more** para incluir más filas.

En JSON, las fechas son texto ISO 8601 y los blobs están en hexadecimal. Los
valores `NUMERIC` son cadenas, para que no se pierda ningún dígito. Los valores
`JSONB` son documentos JSON. Un nombre de columna duplicado recibe un sufijo,
como `id_2`.

Para exportar todas las filas de una tabla, haz clic derecho en ella y elige
**Export Table**. La exportación se detiene en `MaxRows` filas, y avisa cuando
corta el resultado. Para un backup lógico completo, usa
[camus-dump](/docs/camus-dump).

## Planes de consulta {#query-plans}

Ejecuta `EXPLAIN` o una de sus formas, como `EXPLAIN (ANALYZE)`. Después, la
barra de herramientas de los resultados muestra un selector
**Table | Steps | Graph**. La consola abre el siguiente plan en la vista que
usaste por última vez.

<ThemedImage
  alt="Grafo de un plan de consulta en la Web Console de CamusDB"
  sources={{
    light: useBaseUrl('/img/screenshots/webconsole-plan-light.webp'),
    dark: useBaseUrl('/img/screenshots/webconsole-plan-dark.webp'),
  }}
/>

| Vista | Muestra |
| --- | --- |
| **Table** | Las filas del plan que devuelve CamusDB. |
| **Steps** | Una tarjeta por cada operador, desde el origen arriba hasta el resultado abajo. Una tarjeta muestra el operador y su parte del costo estimado. |
| **Graph** | Las filas que fluyen desde las tablas a la izquierda hasta el resultado a la derecha. El ancho de una banda sigue el número de filas en una escala logarítmica. Una banda roja marca un scan o un filtro que descartó más de la mitad de las filas que leyó. **Fit** reduce un diagrama ancho al tamaño del panel. |

Las vistas muestran la forma completa del plan:

- La entrada derecha de un join es un cuadro con borde discontinuo junto al
  join.
- Una operación de conjuntos, como `UNION`, muestra cada operando como una rama.
  `WITH RECURSIVE` muestra su término no recursivo y su término recursivo.
- *Computed once: name* marca un lector de una consulta `WITH` que el servidor
  calcula una vez y reutiliza.
- Las filas que se aplican a todo el plan, como `plan-info` y `distribution`,
  aparecen debajo del diagrama.

Con `ANALYZE`, cada operador también muestra las filas medidas y sus contadores,
como las búsquedas KV. El resumen muestra el tiempo de ejecución y el de
planificación. *Estimate off N×* marca un operador cuyas filas medidas difieren
de la estimación en diez veces o más.

Para abrir el inspector, haz clic en un operador. Con el teclado, selecciónalo
con Tab y presiona Enter. El inspector muestra los detalles del operador, como
los conteos de filas y el costo. Con `ANALYZE`, compara las filas medidas y las
estimadas. Si el servidor envía `estimate_trace`, también muestra cómo hizo la
estimación el planificador.

**Findings** lista las partes del plan que necesitan atención. Haz clic en un
hallazgo para seleccionar su operador.

| Hallazgo | Condición |
| --- | --- |
| *Hash join spilled to disk* | El join se ejecutó como `grace-hash` (solo con `ANALYZE`). |
| *Hash join fell back to a nested loop* | El join se ejecutó como `nested-loop-fallback` (solo con `ANALYZE`). |
| *Right side read for each left row* | El join se ejecutó como `nested-loop-rescan` (solo con `ANALYZE`). |
| *Window spilled to disk* | El operador de ventana hizo spill de filas a disco (solo con `ANALYZE`). |
| *Full scan of table* | Un `table-scan` lee 10,000 filas o más, y después del filtro queda el 20% o menos de ellas. |
| *Estimate off N×* | Las filas medidas y las estimadas difieren en diez veces o más, con 100 filas o más. |
| *Nested loop without an index* | Un `nested-loop-join` lee 1,000 filas o más del lado izquierdo, y su lado derecho no usa un índice. Una búsqueda por rango o una lista `IN` cuentan como uso de índice. |
| *Most of the cost* | Un operador tiene la mitad del costo estimado o más. |

Para los nombres de los operadores y los campos del plan, consulta
[EXPLAIN](/docs/explain).

## Explora y cambia el esquema {#browse-and-change-the-schema}

La barra lateral muestra un árbol de las bases de datos y sus objetos, como
tablas y funciones. Debajo de cada tabla, puedes ver objetos como sus columnas e
índices. Para filtrar por nombre, escribe en el cuadro de filtro. Haz clic en
una base de datos para que sea la base de datos de la sesión.

Haz doble clic en un objeto para poner una sentencia en la pestaña activa:

| Objeto | Inserta |
| --- | --- |
| Tabla | `SELECT * FROM table LIMIT 100` |
| Secuencia | `SHOW CREATE SEQUENCE sequence` |
| Función | `SHOW CREATE FUNCTION function` |
| Trigger | `SHOW CREATE TRIGGER trigger ON table` |

Pasa el cursor sobre un objeto para ver sus detalles. Por ejemplo, una clave
foránea muestra su tabla padre y sus acciones. Una función muestra su estado de
compilación en el nodo que respondió, como `compiled`.

### Menús contextuales {#context-menus}

Haz clic derecho en un objeto para ver sus acciones. Cada **Drop** pide
confirmación.

| Objeto | Acciones |
| --- | --- |
| Base de datos | **Create a Table**, **Create a Function**, **Rename Database**, **Drop Database** |
| Tabla | **Edit/View Data**, **Rename Table**, **Drop Table**, **Export Table**, **Add a Column**, **Add an Index**, **Add a Foreign Key**, **Add a Trigger** |
| Columna | **Rename Column** |
| Índice | **Rename Index** |
| Clave foránea | **Drop Constraint**. Esto también elimina un índice que creó la restricción. |
| Secuencia | **Show Create Sequence**, **Rename Sequence**, **Drop Sequence** |
| Función | **Show Create Function**, **Drop Function** |
| Trigger | **Show Create Trigger**, **Drop Trigger** |

Los diálogos ejecutan SQL normal. Para un cambio que un diálogo no puede hacer,
escribe el SQL en el editor.

- **Create a Table** define las columnas y la clave primaria. También puede
  agregar valores por defecto y claves foráneas de una sola columna. Una columna
  `INT64` puede tener un valor por defecto `nextval('sequence')`.
- **Add a Column** ejecuta `ALTER TABLE … ADD COLUMN`. Las filas existentes
  reciben un valor por defecto constante. Esto significa que una columna
  `NOT NULL` necesita un valor por defecto.
- **Add an Index** puede crear un índice `UNIQUE`. En una columna `JSONB`, crea
  un índice GIN de una sola columna, marcado como `(GIN)` en el árbol. Para más
  información, consulta [Documentos JSON](/docs/json).
- **Add a Foreign Key** admite uno o más pares de columnas. El servidor comprueba
  primero las filas existentes. Si una fila no tiene padre, devuelve
  `CADB0304`. El diálogo ofrece `NO ACTION` y `RESTRICT`, las acciones que
  admite CamusDB.
- **Rename** muestra la sentencia antes de que se ejecute. Los nombres deben
  coincidir con `[a-zA-Z_][a-zA-Z0-9_]*`. Una secuencia con un nombre nuevo
  actualiza los valores por defecto `nextval()` que la usan. Las pestañas
  abiertas y el historial de consultas no cambian.
- **Create a Function** y **Add a Trigger** ponen una plantilla de
  `CREATE FUNCTION` o de `CREATE TRIGGER … LANGUAGE csharp` en la pestaña
  activa. Edita la plantilla y después ejecútala. Para C# inline, el servidor
  necesita `inline_functions_enabled` o `inline_triggers_enabled`. Los dos están
  desactivados por defecto. Para más información, consulta
  [Extensiones de C#](/docs/csharp-extensions#inline-functions).

## Edita filas {#edit-rows}

**Edit/View Data** en una tabla abre una pestaña de datos. Cada fila recibe las
acciones **Edit** y **Delete**, que también están en el menú de clic derecho de
la fila. La pestaña ordena y filtra las filas en el servidor.

- El diálogo de edición sigue el esquema de la tabla. Los campos de la clave
  primaria son de solo lectura. Los campos que admiten nulos reciben un
  interruptor **NULL**.
- La consola comprueba cada valor contra el tipo de su columna, incluido el
  rango de los enteros, antes de construir la sentencia.
- `UPDATE` y `DELETE` encuentran la fila por su clave primaria. Para una tabla
  sin clave primaria, las acciones están desactivadas.
- Los valores `NUMERIC` se escriben como `NUMERIC '…'`. Esto significa que los
  decimales exactos conservan todos sus dígitos.
- Un campo `JSONB` se abre como un documento con sangría y se escribe como
  `JSONB '…'`. El texto `null` es un null de JSON. El interruptor **NULL** es el
  `NULL` de SQL.

Después de una edición o una eliminación, la pestaña vuelve a ejecutar su
consulta.

## Administración {#administration}

**Administration** en la barra de la aplicación abre vistas de un nodo: el nodo
que respondió a la conexión de la consola.

| Panel | Muestra o hace | Acceso con la autenticación activada |
| --- | --- | --- |
| Node | El espacio en disco, la CPU y la memoria. Puedes seleccionar un nodo de un pool de endpoints. | Superusuario o `MONITOR` |
| Engine stats | `SHOW ENGINE STATS` | Superusuario |
| Statements | `SHOW STATEMENT STATS`: los conteos y los tiempos de cada sentencia. | Superusuario |
| Index usage | `SHOW INDEX USAGE` para la base de datos actual: las lecturas y las escrituras de cada índice. | Superusuario |
| Variables | `SHOW VARIABLES`: los ajustes efectivos del nodo. | Superusuario |
| Backups | Los backups y el catálogo de backups. Consulta [Administra los backups](#manage-backups). | Superusuario |

Otorga `MONITOR` para comprobaciones de estado de solo lectura, y después vuelve
a conectarte:

```camussql
GRANT MONITOR ON *.* TO ops_user;
```

Los otros paneles necesitan un superusuario. Las estadísticas de sentencias
contienen el SQL de otros usuarios, y los backups cubren todas las bases de
datos del nodo. Para inspeccionar otro nodo en estos paneles, cambia la
conexión de la consola.

### Comprueba los recursos del nodo {#check-node-resources}

**Node** muestra el espacio libre de cada volumen del motor frente a la marca de
agua de escritura, y el uso de CPU y de memoria. *Below watermark* significa que
el nodo devuelve `CADB0536` para las escrituras. Haz clic en **Take reading**
para actualizar, o activa las mediciones automáticas a intervalos de 5
segundos. Para más información, consulta
[Estadísticas de recursos del nodo](/docs/node-stats).

### Encuentra las sentencias costosas {#find-expensive-statements}

Las [estadísticas de sentencias](/docs/statement-stats) están desactivadas por
defecto. Actívalas para el nodo:

```camussql
SET CLUSTER SETTING statement_stats_enabled = true;
```

En **Statements**, toma dos mediciones para comparar un intervalo, o activa la
actualización cada 10 segundos. Puedes filtrar por texto SQL o por base de
datos, y ordenar por columnas como el tiempo total y las llamadas.
**Reset baseline** vuelve a los totales acumulados.

### Revisa el uso de los índices {#review-index-usage}

**Index usage** puede filtrar los candidatos a eliminar: índices no únicos que
reciben escrituras pero no lecturas. Los contadores vuelven a cero cuando el
nodo se reinicia. Antes de eliminar un índice, comprueba cada nodo durante un
workload representativo. Para más información, consulta
[Uso de índices](/docs/index-usage).

### Administra los backups {#manage-backups}

El panel **Backups** necesita una configuración de backups en el servidor, y usa
la API REST de backups. Define `BackupEndpoint` cuando la consola se conecta por
gRPC, o cuando el endpoint es un pool. Un backup coordinado debe llegar al
coordinador de backups: el nodo que [lidera](/docs/concepts#leader) los
metadatos de backups del clúster. Para más información, consulta
[Backup y restauración](/docs/backup-and-restore).

## Configuración {#configuration}

La consola lee la sección `CamusDB` de `appsettings.json`. Puedes definir una
clave desde el entorno con el prefijo `CamusDB__`, por ejemplo
`CamusDB__Endpoint`. La herramienta de .NET y la imagen de Docker aceptan las
mismas variables.

| Clave | Por defecto | Descripción |
| --- | --- | --- |
| `Endpoint` | `http://localhost:5095` | La URL base de CamusDB. Con `grpc`, usa el puerto de gRPC, normalmente `5096`. |
| `Database` | `test` | La base de datos de la sesión. |
| `Protocol` | `rest` | `rest` o `grpc`. |
| `TimeoutSeconds` | `30` | El timeout de las solicitudes. Máximo `600`. |
| `MaxRows` | `1000` | Las filas de cada página, y el límite de filas para las exportaciones y los resultados que no se paginan. Máximo `100000`. |
| `User` | vacío | El usuario con el que se inicia sesión al arrancar. Vacío significa que no se inicia sesión. |
| `Password` | vacío | La contraseña de `User`. |
| `AccessToken` | vacío | Un bearer token de otra fuente. La consola lo usa tal cual. |
| `RequireAccessToken` | `false` | Rechaza el inicio de sesión con usuario y contraseña. Consulta [Consolas solo con token](#token-only-consoles). |
| `TokenLifetimeSeconds` | `0` | Cuánto tiempo se reutiliza un token cuando el servidor no da una expiración. `0` usa 10 minutos. |
| `LockEndpoint` | `false` | Rechaza los cambios de endpoint y de protocolo desde **Configure** y desde los lanzamientos desde un proveedor (*vendor launch*). |
| `AllowInsecureCredentials` | `false` | Envía credenciales a un endpoint `http://` que no es loopback. Úsalo solo cuando el enlace está protegido de otra forma, por ejemplo con un túnel. |
| `BackupEndpoint` | vacío | El endpoint REST del panel **Backups**. Vacío usa `Endpoint`. |
| `BackupTimeoutSeconds` | `0` | El timeout de las llamadas de backup. `0` usa 300 segundos. |

Mantén las contraseñas fuera de los archivos que guardas en el control de
versiones. Usa una variable de entorno o un almacén de secretos.

El estado de la interfaz, como las pestañas de SQL abiertas, se guarda en el
`localStorage` del navegador. El tema oscuro o claro se guarda en una cookie. La
consola no guarda una contraseña ni un token en el navegador.

## Autenticación {#authentication}

La autenticación de CamusDB está desactivada por defecto, y en ese caso la
consola no envía credenciales. En un servidor iniciado con
`CAMUSDB_AUTH_ENABLED=true`, inicia sesión con **Configure**. Usa un usuario y
una contraseña, o un token de acceso de otro sistema.

Con una contraseña, la consola inicia sesión una vez y obtiene un bearer token
de corta duración. Las sentencias posteriores envían solo el token. La consola
renueva el token antes de que expire. Si el servidor ya no acepta el token, por
ejemplo después de un cambio de contraseña, la consola vuelve a iniciar sesión.

- Las credenciales pertenecen a una sesión del navegador, y se guardan en la
  memoria del servidor de la consola. No forman parte de la cadena de conexión
  ni de la sesión de otro usuario.
- El chip de identidad de la barra de la aplicación cierra tu sesión. La consola
  revoca un token que ella creó. Olvida un token que tú proporcionaste, y no lo
  revoca.
- La consola no puede renovar un token proporcionado. La sesión termina cuando
  el token expira.

Administra los usuarios y los privilegios con SQL desde una sesión de
superusuario:

```camussql
CREATE USER app IDENTIFIED BY 'app-password';
GRANT SELECT, INSERT ON app_db.* TO app;
SHOW GRANTS FOR app;
```

Un usuario sin `SELECT` sobre una tabla ve el nombre de la tabla en el árbol del
esquema, y `Columns (no privilege)` cuando la expande. Para los privilegios,
consulta [Autenticación y autorización](/docs/sql-authentication). Para los
errores de `CADB0516` a `CADB0519`, consulta
[Códigos de error](/docs/error-codes#common-user-facing-errors).

### Consolas solo con token {#token-only-consoles}

Define `CamusDB__RequireAccessToken=true` cuando otro sistema emite los tokens,
como un broker de SSO o un [lanzamiento desde un proveedor](#vendor-launch), y
nadie escribe una contraseña en la consola. Entonces **Configure** muestra solo
el campo del token. Un nombre de usuario o una contraseña devuelve un error, sin
importar quién llama.

- El ajuste controla solo el método de inicio de sesión. Si la autenticación
  está desactivada en el servidor, la consola se conecta sin una identidad.
- Si también se definen `User` o `Password`, la consola no se inicia.

### TLS {#tls}

Con la autenticación activada, una solicitud con credenciales por HTTP sin TLS
devuelve un error, excepto desde loopback. Para cada servidor que no está en
loopback, usa un endpoint `https://`.

- Si TLS termina en un proxy delante de CamusDB, mantén el salto sin cifrar
  dentro de tu límite de confianza. Inicia el servidor con
  `--require-tls-when-auth-enabled false`.
- La consola tampoco envía credenciales a un endpoint `http://` que no es
  loopback. Define `CamusDB__AllowInsecureCredentials=true` solo cuando otra
  capa, como una VPN, protege ese enlace.

## Despliega en una red {#deploy-on-a-network}

La consola no tiene un inicio de sesión propio. Cualquiera que pueda llegar a
ella puede usar su conexión a CamusDB con todos sus privilegios, también para
DDL y backups. Antes de abrir el puerto a otras máquinas:

1. Pon delante un proxy inverso con autenticación o una VPN, con límites de
   conexiones y de solicitudes.
2. Activa la autenticación de CamusDB, o define
   `CamusDB__RequireAccessToken=true`.
3. Define `CamusDB__LockEndpoint=true` o `ConsoleLaunch__AllowedEndpoints`.
   Consulta [Seguridad del endpoint](#endpoint-safety).
4. Define límites de conexiones para el proceso, por ejemplo
   `Kestrel__Limits__MaxConcurrentConnections=500` y
   `Kestrel__Limits__MaxConcurrentUpgradedConnections=200`. Cada pestaña del
   navegador usa una conexión de larga duración, y el estado de su sesión está
   en memoria.

Cuando el proxy está en el mismo host, mantén `127.0.0.1:` en la opción `-p` de
Docker. Así, el proxy es la única forma de entrar. Un `-p 8080:8080` sin
dirección escucha en todas las direcciones del host, y en Linux las reglas de
firewall de Docker se saltan `ufw`.

### Seguridad del endpoint {#endpoint-safety}

**Configure** y los payloads de los lanzamientos desde un proveedor pueden
cambiar el endpoint de CamusDB. El proceso de la consola abre esa URL. Esto
significa que un visitante podría hacer que llegue a hosts internos, como los
servicios de metadatos de la nube. Define uno de estos controles:

- `CamusDB__LockEndpoint=true` bloquea todos los cambios de endpoint.
- `ConsoleLaunch__AllowedEndpoints` permite solo los endpoints de la lista. Se
  aplica a todos los cambios de endpoint, también a los de los payloads de
  lanzamiento.

```bash
ConsoleLaunch__AllowedEndpoints="https://db.acme.example,db.internal.example:5095"
```

| Entrada | Coincide con |
| --- | --- |
| `https://db.acme.example` | Ese host con ese esquema de URL y ese puerto (aquí, 443). |
| `db.acme.example` | Ese host con cualquier esquema y cualquier puerto. |
| `db.acme.example:5095` | Ese host en el puerto 5095, con cualquier esquema. |

Separa las entradas con comas. También funcionan los punto y coma y los
espacios en blanco. No se admiten comodines. Una entrada no válida detiene el
arranque. El `CamusDB:Endpoint` configurado siempre se acepta. Si no se define
ninguno de los dos controles, la consola escribe una advertencia en el log al
arrancar.

### Controles de seguridad {#security-controls}

La consola limita los inicios de sesión fallidos y las solicitudes de
lanzamiento desde un proveedor, y las conexiones abiertas del navegador de cada
dirección de cliente. Todos estos controles están activados por defecto.
Defínelos en la sección `Security`, o con variables de entorno `Security__`.

| Clave | Por defecto | Descripción |
| --- | --- | --- |
| `LoginThrottleEnabled` | `true` | Cuenta y ralentiza los inicios de sesión fallidos desde **Configure**. |
| `LoginFreeAttempts` | `3` | Los fallos que no agregan retraso. |
| `LoginMaxAttempts` | `10` | Los fallos de una dirección y un nombre de usuario antes de que los inicios de sesión se bloqueen durante el periodo de suspensión. |
| `LoginSprayMultiplier` | `5` | Multiplica `LoginMaxAttempts` para limitar una dirección entre todos los nombres de usuario. |
| `LoginWindowSeconds` | `300` | Cuánto tiempo se recuerdan los fallos. |
| `LoginLockoutSeconds` | `300` | Cuánto dura un rechazo. |
| `LoginMaxDelaySeconds` | `8` | El retraso más largo antes de un intento. |
| `MaxTrackedClients` | `20000` | El máximo de direcciones de cliente que se guardan en memoria. |
| `RateLimitEnabled` | `true` | Aplica un rate limit a los endpoints de lanzamiento desde un proveedor, para cada dirección. |
| `LaunchPermitLimit` | `30` | Las solicitudes de una dirección a cada endpoint de lanzamiento en una ventana. |
| `LaunchWindowSeconds` | `60` | La duración de la ventana del rate limit de los lanzamientos. |
| `MaxConnectionsPerClient` | `20` | Las conexiones abiertas del navegador para cada dirección. Las conexiones adicionales reciben HTTP `429`. `0` desactiva el límite. |

Estos controles usan la dirección remota del socket, e ignoran
`X-Forwarded-For`, porque quien llama puede definir ese encabezado. Detrás de un
proxy, todos los visitantes tienen la dirección del proxy. Configura encabezados
reenviados de confianza, o sube los límites y aplica límites en el proxy.

## Lanzamiento desde un proveedor {#vendor-launch}

Otro producto puede abrir la consola con otro nombre de marca. El token de
acceso de CamusDB no llega al navegador del usuario. Úsalo cuando tu aplicación
ya autentica a los usuarios y quiere ofrecer una consola de base de datos. La
funcionalidad está desactivada por defecto.

```bash
curl -X POST https://console.example.com/api/console/sessions \
  -H "X-Console-Key: $CONSOLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{
        "brandName": "Acme Data Console",
        "accessToken": "<camusdb-access-token>",
        "database": "analytics"
      }'
```

1. El backend del proveedor envía esta solicitud y obtiene un `launchUrl` de un
   solo uso que expira en 60 segundos.
2. El proveedor redirige el navegador a `launchUrl`.
3. La consola define una cookie de sesión `HttpOnly` y abre la consola.

El token se mueve solo entre los dos backends. No está en una URL ni en ninguna
parte de la página. Solo `brandName` es obligatorio. La solicitud también puede
tener `endpoint` y `protocol`, con las restricciones de
[Seguridad del endpoint](#endpoint-safety). `brandName` puede tener letras,
dígitos, espacios y `-_.,&'()+`, hasta 64 caracteres.

| Clave | Por defecto | Descripción |
| --- | --- | --- |
| `Enabled` | `false` | Activa los endpoints de lanzamiento. Cuando están desactivados, responden como rutas que no existen. |
| `ApiKey` | vacío | La clave que se envía como `X-Console-Key`. Al menos 32 caracteres. Genérala con `openssl rand -base64 32`. |
| `RequireHttps` | `true` | Rechaza crear enlaces de lanzamiento por HTTP sin TLS. |
| `CodeLifetimeSeconds` | `60` | La duración del código de lanzamiento de un solo uso. |
| `SessionLifetimeMinutes` | `60` | La duración de la sesión lanzada. |
| `DefaultBrandName` | `CamusDB Web Console` | El nombre que se muestra sin un lanzamiento desde un proveedor. |
| `MaxLiveEntries` | `2000` | El máximo de códigos y sesiones activos en total. En el límite, los lanzamientos nuevos reciben HTTP `503`. |
| `AllowedEndpoints` | vacío | La lista de endpoints permitidos. Consulta [Seguridad del endpoint](#endpoint-safety). |
| `PublicBaseUrl` | vacío | La URL pública de la consola, que se usa para construir los enlaces de lanzamiento. |

Define estas claves con el prefijo `ConsoleLaunch__`. Guarda `ApiKey` en una
variable de entorno.

- Los códigos y las sesiones están en la memoria del proceso. Varias instancias
  necesitan sesiones persistentes (*sticky sessions*).
- Una solicitud de lanzamiento puede tener como máximo 64 KB.
- Un cierre de sesión borra la conexión de la consola. Sin embargo, la cookie de
  lanzamiento dura hasta que expira, y una recarga restaura la sesión del
  proveedor. Para limitar esto, acorta `SessionLifetimeMinutes`.

## Páginas relacionadas {#related-pages}

- [camus-cli](/docs/camus-cli)
- [camus-dump](/docs/camus-dump)
- [EXPLAIN](/docs/explain)
- [Autenticación y autorización](/docs/sql-authentication)
- [Backup y restauración](/docs/backup-and-restore)
- [Extensiones de C#](/docs/csharp-extensions)
- [Driver de .NET](/docs/dotnet-driver)
