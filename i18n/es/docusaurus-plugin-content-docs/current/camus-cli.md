---
sidebar_position: 1.5
translation_source: 1fdb827940586b068361c6d77dde73318a65e7a4
---

# camus-cli

![Shell interactivo de camus-cli](/img/screenshots/cli.webp)

`camus-cli` es el shell de SQL de línea de comandos de CamusDB. Úsalo para
probar una consulta o una transacción, o para leer un plan de consulta desde una
terminal. También puede ejecutar archivos `.sql` en CI y hacer backups. El
prompt tiene coloreado de sintaxis y autocompletado, y los scripts pueden leer
la salida en JSON o YAML.

Para un espacio de trabajo en el navegador, consulta
[Web Console](/docs/web-console). Para conectarte desde una aplicación, usa un
driver, como el [driver de .NET](/docs/dotnet-driver) o el
[driver de Python](/docs/python-driver).

## Inicio rápido {#quick-start}

Instala la herramienta de .NET:

```bash
dotnet tool install --global CamusDB.SqlSh
```

Conéctate a un servidor local:

```bash
camus-cli              # sin base de datos actual
camus-cli northwind    # base de datos actual "northwind"
```

El shell prueba gRPC en `http://localhost:5096`. Si eso falla, prueba REST en
`http://localhost:5095`. El banner muestra el endpoint y el transporte. Si no
indicas un nombre de base de datos, selecciona una con `use`:

```camussql
CREATE DATABASE IF NOT EXISTS test;
USE test;
```

Para actualizar la herramienta, ejecuta
`dotnet tool update --global CamusDB.SqlSh`.

### Conéctate con una cadena de conexión {#connect-with-a-connection-string}

```bash
camus-cli -c "Endpoint=https://db.example.com:5095;Database=northwind"
camus-cli -c "Endpoint=http://node1:5096,http://node2:5096;Protocol=grpc"
```

- `Endpoint` es obligatorio. Puede ser una lista de nodos separados por comas.
  Ten en cuenta que el shell no hace failover. Comprueba el primer nodo al
  iniciar y envía las sentencias a los nodos por turnos. Si uno de los nodos
  está detenido, el inicio o una sentencia enviada a ese nodo falla.
- Sin `Protocol`, el shell prueba gRPC y después REST en el mismo endpoint.
  `Protocol=grpc` o `Protocol=rest` usa un solo transporte.
- `-c` acepta las claves de la cadena de conexión del
  [driver de .NET](/docs/dotnet-driver).
- El shell se conecta al iniciar. Un endpoint que no se puede alcanzar devuelve
  un error de inmediato.

Las sentencias a nivel de servidor, como `CREATE DATABASE` y `SHOW DATABASES`,
no necesitan una base de datos actual. Las sentencias sobre tablas sí la
necesitan.

## Shell interactivo {#interactive-shell}

El prompt es `camus>`. Una sentencia que continúa en más líneas muestra `   ->`.
El shell maneja los siguientes comandos. Envía el resto del texto al servidor
como SQL.

| Comando | Acción |
| --- | --- |
| `use <database>` | Hace que `<database>` sea la base de datos actual. |
| `\d [name]`, `\d+ [name]` | Lista las relaciones, o describe una. Consulta [Describe objetos](#describe-objects). |
| `\dt`, `\dv`, `\dm`, `\ds`, `\di [pattern]` | Lista tablas, vistas, vistas materializadas, secuencias o índices. |
| `\df [pattern]`, `\df+ [pattern]` | Lista las funciones inline. |
| `\l` | Lista las bases de datos. |
| `source <file> [--force]` | Ejecuta un archivo de sentencias. Consulta [Ejecuta archivos con source](#source-files). |
| `\export csv\|json\|yaml [to <file>] <query>` | Escribe las filas de una consulta en un archivo. Consulta [Exporta un conjunto de resultados](#export-a-result-set). |
| `\plan [flow\|table]` | Elige cómo muestra `EXPLAIN` un plan. |
| `show prepared [sql]`, `\prepared` | Muestra las sentencias que el driver preparó. |
| `backup …` | Hace y gestiona [backups](#backups). |
| `clear` | Limpia la pantalla. |
| `help`, `\h`, `\?`, `?`, `/help` | Lista los comandos del shell. |
| `exit`, `quit`, `\q`, `/quit`, `/exit` | Sale del shell. |

Un prefijo `/` funciona igual que `\` para `\d`, `\df`, `\l`, `\plan` y
`\export`.

### Edita y ejecuta sentencias {#edit-and-run-statements}

`Enter` envía la sentencia. Empieza una línea nueva en los siguientes casos:

- La sentencia tiene una comilla o un paréntesis abierto.
- La sentencia tiene un cuerpo `$$` abierto.
- La línea termina con una coma.

Un `Enter` pegado agrega una línea, y no envía la sentencia.

| Tecla | Acción |
| --- | --- |
| `Enter` | Ejecuta la sentencia actual. |
| `Shift+Enter` | Línea nueva. Usa `Alt+Enter` o `Ctrl+O` si la terminal no reporta `Shift+Enter`. |
| `Up` / `Down` | Línea anterior o siguiente. En la primera o la última línea, recorre el historial. |
| `Ctrl+Left` / `Ctrl+Right` | Mueve el cursor una palabra. |
| `Home` / `End` | Inicio o final de la línea. |
| `PageUp` / `PageDown` | Primera o última línea. |
| `Tab` / `Ctrl+Tab` | Sugerencia de autocompletado siguiente o anterior. |

El editor colorea la sintaxis de SQL. Las funciones inline de la base de datos
actual se colorean como funciones.

### Autocompletado {#completion}

`Tab` completa la palabra que está en el cursor, según su contexto:

| Después de | Sugiere |
| --- | --- |
| `from`, `into`, `update`, `join`, `table`, `view`, `desc`, `truncate`, `references`, `delete … using` | Tablas y vistas. En una sentencia `WITH`, sus nombres de CTE aparecen primero. |
| `\d`, `\d+` | Tablas, vistas y secuencias. |
| `drop index`, `alter table <t> drop index`, `show ranges from index` | Índices, como `table.index`, como nombre del índice o como `table@index`. |
| `alter sequence`, `drop sequence`, `show create sequence` | Secuencias. |
| `drop function`, `show create function`, `\df` | Funciones inline. |
| `create trigger <name> on`, `show triggers on` | Tablas. |
| `drop trigger`, `show create trigger` | Triggers. |
| `set cluster setting`, `reset cluster setting` | Claves de configuración. |
| `language` | `csharp`. |
| `call`, `external name` | Procedimientos y tipos de trigger de las extensiones de C# cargadas. |
| Cualquier otra palabra | Palabras clave, funciones y comandos del shell. |

Los nombres se cargan al iniciar, y otra vez después de `use` o de un cambio de
esquema. Los nombres de las extensiones de C# se cargan una vez al iniciar con
`SHOW EXTENSIONS`, que necesita un superusuario.

```camussql
select * from us<Tab>
with t as (select 1) select * from <Tab>
show ranges from index users@<Tab>
```

### Cambia de base de datos {#switch-databases}

```camussql
use northwind;
use `order details`;
```

`use` se vuelve a conectar con la base de datos nueva, que debe existir. Pon
entre acentos graves o comillas dobles un nombre que sea una palabra clave o
que tenga espacios. `use` también funciona en scripts. Esto significa que un
script puede cambiar de base de datos.

### Transacciones {#transactions}

```camussql
begin;
update accounts set balance = balance - 100 where id = 1;
update accounts set balance = balance + 100 where id = 2;
commit;
```

- Solo puede haber una transacción abierta a la vez.
- `exit` y `use` devuelven un error mientras hay una transacción abierta.
  Ejecuta `commit` o `rollback` antes.
- Si una sentencia de la transacción falla, la transacción termina. Esto
  también se aplica a un `commit` o un `rollback` que falla.

`start transaction` es lo mismo que `begin`. Consulta
[Transacciones en SQL](/docs/sql-transactions).

### Historial {#history}

El shell guarda las últimas 2,000 sentencias al salir y con `Ctrl+C`.

| Plataforma | Ruta |
| --- | --- |
| Cualquiera, cuando `XDG_STATE_HOME` está definido | `$XDG_STATE_HOME/camusdb/history.json` |
| Linux y macOS | `~/.config/camusdb/history.json` |
| Windows | `%LOCALAPPDATA%\camusdb\history.json` |

Solo tu usuario puede leer el archivo. Una sentencia con una contraseña, como
`CREATE USER … IDENTIFIED BY` o `ALTER USER`, no se guarda en el disco. `Up` la
recupera hasta que termina la sesión. `--no-history` desactiva el historial.

## Describe objetos {#describe-objects}

Los comandos `\d` funcionan como los comandos de psql con los mismos nombres:

```text
camus> \d robots
Table "robots"
┌──────────┬─────────┬──────────┬─────────┐
│ Column   │ Type    │ Nullable │ Default │
├──────────┼─────────┼──────────┼─────────┤
│ id       │ OID     │ not null │         │
│ name     │ STRING  │ not null │         │
│ year     │ INT64   │          │ 2024    │
│ owner_id │ OID     │          │         │
│ price    │ FLOAT64 │          │         │
└──────────┴─────────┴──────────┴─────────┘
Indexes:
    "~pk" PRIMARY KEY (id)
    "~fk_robots_owner_id_fkey" (owner_id)
    "robots_name_idx" UNIQUE (name)
    "robots_year_idx" (year) INCLUDE (price)
Foreign-key constraints:
    "robots_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES owners (id)
```

| Objeto | `\d` muestra | `\d+` agrega |
| --- | --- | --- |
| Tabla | Columnas, índices, restricciones CHECK, claves foráneas y triggers. | Comentarios, opciones `WITH` y los cuerpos de los triggers inline. |
| Vista | Columnas. | La definición de la vista. |
| Vista materializada | Columnas, índices y estado de los datos. | La definición de la vista. |
| Secuencia | Ajustes y la columna propietaria. | El comentario. |

- Las letras se combinan: `\dtv` lista tablas y vistas.
- Los nombres y los patrones aceptan los comodines `*` y `?`, y no distinguen
  entre mayúsculas y minúsculas. Un nombre entre acentos graves coincide de
  forma exacta.
- `\d` no lista las claves foráneas de otras tablas que hacen referencia a la
  tabla.
- Los comandos `\d` necesitan una base de datos actual y siempre imprimen
  tablas. Para filas que lee un programa, usa las sentencias `SHOW` de
  [Inspeccionar la base de datos](/docs/sql-inspection).

## Funciones y triggers inline {#inline-functions-and-triggers}

Escribe las [funciones y los triggers inline de C#](/docs/csharp-extensions#inline-functions)
como SQL normal. El shell lee el cuerpo entre comillas de dólar como texto sin
procesar:

```camussql
CREATE FUNCTION slugify(s STRING) RETURNS STRING LANGUAGE csharp AS $$
    return s.Trim().ToLowerInvariant().Replace(' ', '-');
$$;

CREATE TRIGGER slug ON posts BEFORE INSERT, UPDATE LANGUAGE csharp AS $$
    if (NEW!.title is { } title)
        NEW.slug = slugify(title);
$$;
```

- El cuerpo puede contener puntos y coma, comillas y comentarios.
- `Enter` en un cuerpo abierto agrega una línea. La sentencia se envía después
  del `$$` de cierre y del `;`.
- Un cuerpo que contiene `$$` usa comillas con etiqueta, como `$fn$ … $fn$`.

`\df` lista las funciones inline de la base de datos actual. `\df+` agrega la
generación, el estado de compilación en este nodo y la sentencia
`CREATE FUNCTION`. `\d <table>` lista los triggers de la tabla.

Cuando un cuerpo no compila (`CADB0838`), o usa un tipo o un miembro que no está
permitido (`CADB0839`), el shell marca la posición con un acento circunflejo:

```text
CamusException (CADB0838): Function 'broken' does not compile: (2,12): CS0103: The name 'z' does
not exist in the current context

      return z.Trim();
             ^ CS0103: The name 'z' does not exist in the current context
```

## Salida {#output}

```text
+----+------+
| id | name |
+----+------+
| 1  | Ada  |
+----+------+
1 rows in set (00:00:00.0123456)

Query OK, 1 rows affected (00:00:00.0123456)
```

- Las consultas imprimen una tabla. El DDL imprime `Query OK`, y las escrituras
  imprimen el número de filas afectadas.
- Una escritura con `RETURNING` imprime las filas devueltas, y después
  `Query OK`.
- La sentencia que va después de una cláusula `WITH` decide la salida.
  `WITH … SELECT` imprime filas, y `WITH … UPDATE … RETURNING` imprime las
  filas devueltas.
- Los valores se imprimen en una forma que puedes volver a escribir en SQL. Por
  ejemplo, `BYTES` se imprime como un literal `x'…'`, y `NUMERIC` imprime todos
  sus dígitos.

Un error muestra su [código de error](/docs/error-codes) y su mensaje. Cuando el
mensaje indica una posición, el shell imprime la línea con un `^` debajo de la
columna. Algunos errores agregan un hint. Por ejemplo, `CADB0560` y `CADB0561`
muestran la sentencia `SET CLUSTER SETTING` que sube el límite.

### Salida vertical {#vertical-output}

Termina una sentencia con `\G` en lugar de `;` para imprimir una columna por
línea. Esto ayuda con las filas anchas y los valores JSON largos.

```text
camus> select * from users\G
*************************** 1. row ***************************
  id: 1
name: Ada
1 rows in set (00:00:00.0123456)
```

### Planes de consulta {#query-plans}

El shell dibuja `EXPLAIN` como un flujo, desde el origen arriba hasta el
resultado abajo. Cada operador es un recuadro con el color de su familia, con
una barra para su parte del costo del plan. Las flechas muestran las filas que
fluyen entre los operadores.

```text
╭─ SOURCE ─────────────────────────────────────────────────────────────────╮
│ table-scan  title  Highest cost                                          │
│ Reads every row of the table.                                            │
│ table=title                                                              │
│ est. cost 600 (83%)                                                      │
│ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━──────────── │
╰──────────────────────────────────────────────────────────────────────────╯
                                      │ est. 60 rows
                                      ▼
╭─ JOIN ───────────────────────────────────────────────────────────────────╮    ┌┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┐
│ index-nested-loop-join                                                   │ ◀╌╌┆ Right input                ┆
│ For each left row, finds the matching right rows through an index.       │    ┆ looked up in index         ┆
│ on=ci.movie_id = t.id, index=movie_id_cast_info, left=t.id,              │    ┆ movie_id_cast_info         ┆
│ right=movie_id                                                           │    └┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┘
│ est. cost 120 (17%)                                                      │
│ ━━━━━━━━━━━━──────────────────────────────────────────────────────────── │
╰──────────────────────────────────────────────────────────────────────────╯
```

- `Highest cost` marca el operador más costoso.
- Un recuadro con borde discontinuo muestra la entrada derecha de un join.
- Los recuadros anidados muestran las ramas de un plan. Consulta la tabla de
  abajo.
- `Computed once` marca a un lector de una CTE que el servidor calcula una vez y
  reutiliza.
- Con `EXPLAIN (ANALYZE)`, las flechas muestran las filas medidas y las
  estimadas, y cada operador muestra sus contadores de almacenamiento.
  `Estimate off Nx` marca una diferencia de diez veces o más.

| Recuadro anidado | Rama |
| --- | --- |
| `LEFT OPERAND`, `RIGHT OPERAND` | Los operandos de una operación de conjuntos. |
| `NON-RECURSIVE TERM`, `RECURSIVE TERM` | Los términos de `WITH RECURSIVE`. |
| `QUERY OF <alias>` | Una tabla derivada, una CTE o una vista. |
| `LEFT INPUT`, `RIGHT INPUT` | Un join sobre una tabla derivada. |

`\plan table` imprime las filas del plan sin procesar, y `\plan flow` vuelve al
diagrama. `\G`, `--format json|yaml` y `--tui` siempre imprimen las filas sin
procesar. Consulta [EXPLAIN](/docs/explain).

### Exporta un conjunto de resultados {#export-a-result-set}

`\export` escribe las filas de una consulta en un archivo CSV, JSON o YAML:

```camussql
\export csv select * from titles
\export json to titles.json select id, title from titles where production_year > 2000
/export yaml to 'my titles.yaml' select * from titles
```

- Sin `to <file>`, el nombre es la primera tabla después de `FROM` más un
  timestamp, como `titles-20261014-134650.csv`. En el prompt, puedes editar la
  sugerencia. En un script, el shell la usa.
- Pon entre comillas un nombre de archivo con espacios. Un archivo existente se
  reemplaza.
- JSON y YAML tienen la misma forma que [`--format`](#json-and-yaml-output). CSV
  tiene una fila de encabezado. En CSV, `NULL` es un campo vacío, `BYTES` está
  en base64, y los arrays y `JSONB` son texto JSON.
- Las filas se escriben en un archivo temporal. Una consulta que falla no cambia
  el archivo de destino.

## Modo de pantalla completa {#full-screen-mode}

`--tui` abre un modo de pantalla completa con tres paneles:

```bash
camus-cli northwind --tui
```

![TUI de pantalla completa de camus-cli](/img/screenshots/tui.webp)

| Panel | Muestra |
| --- | --- |
| Data Catalog | Bases de datos, tablas y columnas. Un punto verde marca la base de datos actual. |
| Query Editor | Pestañas de SQL con coloreado y autocompletado. |
| Query Results | Las filas de la última consulta de la pestaña activa, y una línea de log por sentencia. |

| Tecla | Acción |
| --- | --- |
| `Tab` / `Shift+Tab` | Panel siguiente o anterior. |
| `Ctrl+R`, `F5`, `Shift+Enter` | Ejecuta la sentencia que está en el cursor. |
| `Ctrl+G`, `F6` | Ejecuta todas las sentencias del editor. |
| `Esc` | Cancela la consulta en ejecución, o cierra la ayuda. |
| `Ctrl+C` | Cancela la consulta en ejecución. Sin actividad, sale. |
| `F1` | Muestra todas las teclas. |
| `F2` | Activa o desactiva el límite de visualización de 500 filas. |
| `F4` | Vuelve a cargar el catálogo. |
| `Ctrl+T` / `Ctrl+D` | Abre o cierra una pestaña. |
| `Ctrl+O`, `F8` / `F7` | Pestaña siguiente o anterior. `Alt+1` a `Alt+9` van a una pestaña. |
| `Ctrl+S` | Guarda el texto de todas las pestañas. |
| `Ctrl+Q` | Sale. |
| `Ctrl+N` / `Ctrl+P` | Sugerencia de autocompletado siguiente o anterior en el editor. |

- **Pestañas.** Puedes abrir hasta 9 pestañas. Cada pestaña tiene un editor y
  resultados separados. Todas las pestañas comparten una conexión. Esto
  significa que la base de datos actual y una transacción abierta se aplican a
  todas las pestañas. Se ejecuta una sentencia a la vez, y sus filas van a la
  pestaña donde empezó.
- **Catálogo.** `Enter` sobre una base de datos la selecciona con `use`.
  `Space` pone el nombre seleccionado en el editor. El catálogo se vuelve a
  cargar después de un DDL en esta sesión. Presiona `F4` para ver los cambios de
  otras sesiones.
- **Resultados.** Las flechas seleccionan una celda, y `Enter` muestra el valor
  completo. `c` copia la celda, y `Shift+C` copia la fila. `m` muestra los
  últimos 500 mensajes. La copia usa OSC 52, y funciona en las terminales que lo
  admiten.
- **Paginación.** La cuadrícula lee 200 filas a la vez a medida que te
  desplazas. El límite de visualización de 500 filas está activado al iniciar.
  No agrega un `LIMIT` a la sentencia.
- **Pestañas guardadas.** El texto de las pestañas se guarda en `tui-tabs.json`,
  junto al archivo de historial, al salir y con `Ctrl+S`. Los resultados no se
  guardan.
- Con una transacción abierta, `Ctrl+Q` y `Ctrl+C` preguntan antes de hacer
  rollback y salir.
- Los comandos `backup` no se ejecutan en `--tui`.

El modo necesita una terminal ANSI. Consulta
[Detección de la terminal](#terminal-detection).

## Scripts y automatización {#scripts-and-automation}

### Ejecuta SQL con -e {#run-sql-with--e}

```bash
camus-cli northwind -e "select * from users"
camus-cli demo -e "insert into users (id, name) values (1, 'Ada'); select * from users"
camus-cli demo -e "select * from users\G" > users.txt
```

La salida coincide con la del prompt, excepto por el banner de conexión. La
salida estándar empieza con la línea de la versión, como
`CamusDB SQL Shell 0.19.1`. Para una salida que contenga solo filas, usa
[JSON o YAML](#json-and-yaml-output). Una sentencia que falla hace que el
proceso termine con el código de salida `1`.

### Ejecuta un archivo .sql con -f {#run-a-sql-file-with--f}

```bash
camus-cli northwind -f schema.sql
cat schema.sql | camus-cli northwind -f -
camus-cli demo -f seed.sql -e "select count(*) from users"
```

`-f` lee el archivo como un stream. Esto significa que el tamaño del archivo no
importa. En la primera sentencia que falla, `-f` imprime el error y la línea de
la sentencia, y termina con el código de salida `1`. `-f -` lee la entrada
estándar. Con `-f` y `-e` juntos, el archivo se ejecuta primero.

### Ejecuta archivos con source {#source-files}

```camussql
source ./seed.sql
source ./seed.sql --force
```

`source` ejecuta un archivo desde el prompt, con las mismas reglas que `-f`.
`--force` continúa después de los fallos e imprime un resumen al final. Ten en
cuenta que un fallo en una transacción abierta detiene el archivo. El servidor
termina esa transacción.

Las sentencias se dividen en los puntos y coma que están fuera de:

- Cadenas entre comillas simples y entre comillas dobles, e identificadores
  entre acentos graves.
- Cuerpos entre comillas de dólar (`$$ … $$`, `$tag$ … $tag$`).
- Comentarios de línea `--` y comentarios de bloque `/* */`.
- Comentarios de línea `#` antes del primer token de una sentencia.

Después del primer token, `#` es un operador: XOR, o el inicio de los
[operadores de JSONB](/docs/json) `#>`, `#>>` y `#-`. El shell lo envía al
servidor. Por ejemplo, `SELECT 1 # note` devuelve `CADB0406`. Usa `--` para un
comentario al final de una línea. El shell lee las comillas duplicadas
(`'it''s'`) y los escapes con barra invertida. Quita los comentarios antes de
enviar una sentencia.

En un script, termina con `;` un comando del shell como `\plan table`. Si falta
el `;`, el shell lee la siguiente sentencia como parte del comando y no la
ejecuta.

### Salida en JSON y YAML {#json-and-yaml-output}

Usa `--format json` o `--format yaml` con `-e` o `-f` cuando un programa lee
las filas:

```bash
camus-cli demo -e "select id, name from users" --format json | jq '.[].name'
```

- La salida estándar contiene solo filas. Las líneas de estado y los errores van
  al error estándar.
- Cada sentencia que devuelve filas escribe un documento: un array JSON de
  objetos, o una secuencia YAML de mapeos separados por `---`. Sin filas, se
  escribe `[]`. El DDL no escribe ningún documento.

| Tipo SQL | JSON | YAML |
| --- | --- | --- |
| `INT64`, `FLOAT32`, `FLOAT64` | Número. `NaN` y los infinitos son cadenas. | Número, `.nan`, `.inf`, `-.inf`. |
| `BOOL`, `NULL` | `true`, `false`, `null` | `true`, `false`, `null` |
| `NUMERIC` | Cadena. Esto conserva todos los dígitos. | Cadena |
| `STRING`, `UUID`, `DATE`, `TIMESTAMP` | Cadena | Cadena |
| `INTERVAL` | Cadena ISO-8601, como `P1DT2H`. | Cadena |
| `BYTES` | Cadena base64 | `!!binary` |
| Array | Array | Secuencia de flujo (`[1, 2, 3]`) |
| `JSONB` | El documento, con todos los dígitos numéricos. | El documento en sintaxis de flujo. |

## Modo de solo lectura {#read-only-mode}

Inicia el shell con `--read-only` para evitar escrituras accidentales, por
ejemplo cuando inspeccionas una base de datos de producción:

```bash
camus-cli northwind --read-only
```

El shell solo envía estas sentencias:

- `SELECT`, consultas `WITH` y operaciones de conjuntos.
- `EXPLAIN`, `SHOW`, `DESC` y `DESCRIBE`.
- `BEGIN`, `START TRANSACTION`, `COMMIT`, `ROLLBACK` y `SET TRANSACTION`.
- Comandos del shell como `use`, `\d` y `\export`. `\export` comprueba su
  consulta.
- `backup list`, `backup chain` y `backup gc preview`.

El shell no envía otras sentencias, incluidas las sentencias que no reconoce.
También busca escrituras que la primera palabra oculta:

- Una cláusula `WITH` antes de una sentencia de escritura.
- Lecturas que toman locks, como `FOR UPDATE` o `FOR SHARE`.
- Llamadas a `nextval` o `setval`.
- `ANALYZE <table>`, que guarda estadísticas nuevas.

```text
camus> delete from users where id = 1;
Refused by --read-only: DELETE is not a statement that only reads.
The shell did not send the statement. To run writes, start the shell without --read-only.
```

Una sentencia que la comprobación detiene no llega al servidor, y una
transacción abierta continúa. Con `-e` o `-f`, el script se detiene con el
código de salida `1`.

La comprobación está en el shell, y no lee los cuerpos de las funciones de C#.
Úsala para evitar errores. Para asegurarte de que un usuario no pueda escribir,
dale a ese usuario una cuenta del servidor solo con
[privilegios](/docs/sql-authentication#grant-privileges) de lectura.

## Sentencias preparadas {#prepared-statements}

Después de que el driver ve el mismo texto SQL dos veces, prepara la sentencia
en el servidor y la reutiliza. El resultado es idéntico al de una ejecución
inline. `show prepared` muestra el estado de la última sentencia, o de la
sentencia que le pasas:

```text
camus> show prepared
Prepared statements: 1 (MaxAutoPrepare=128, AutoPrepareMinUsages=2)
  prepared     select id from robots where year = 1984
(the statement you ran last)
```

Una sentencia que escribes en el prompt suele mostrar `inline`. Sus valores
literales hacen que el texto sea diferente cada vez. Las sentencias de los
archivos de `source` y de las aplicaciones se repiten de forma exacta y llegan
a la forma preparada. Define los umbrales en la cadena de conexión:

- `MaxAutoPrepare` es el número de sentencias que se mantienen preparadas. `0`
  desactiva la funcionalidad.
- `AutoPrepareMinUsages` es el número de ejecuciones antes de que el driver
  prepare una sentencia.

Consulta [Parámetros y sentencias preparadas](/docs/prepared-statements).

## Backups {#backups}

Los comandos `backup` hacen y gestionan backups en línea mientras el servidor
atiende tráfico:

```text
backup full                            take a full backup
backup incremental <parent-backup-id>  add an incremental backup to a chain
backup coordinated                     take a cluster-wide consistent backup
backup list                            list the node's backup catalog
backup chain <leaf-backup-id>          find and validate a restore chain
backup gc preview                      show what retention would delete
backup gc                              run retention now
```

```text
camus> backup full
    Backup Id: 971a0a88-3d36-42c6-b36b-8d1e773f40c4
         Type: Full
Created (UTC): 2026-08-10 03:45:47
       Parent: (none)
   Partitions: 4
Backup OK (00:00:03.117)
```

- Un backup cubre todas las bases de datos del nodo. Esto significa que no
  necesita una base de datos actual.
- Los comandos funcionan en el prompt y en scripts. No funcionan en `--tui`.
- El servidor debe tener los backups configurados (`kahuna.backup_dir`). Si no,
  cada comando devuelve `CADB0700`.
- Con la autenticación activada, conéctate como superusuario. Con la
  autenticación desactivada, el servidor solo permite llamadas de backup desde
  la misma máquina (loopback).
- La API de backups es solo REST. Con una cadena de conexión `-c` que define
  `Protocol=grpc`, agrega `BackupEndpoint=` con el endpoint HTTP del servidor.
- `backup coordinated` debe llegar al coordinador de backups, el nodo que en ese
  momento es [líder](/docs/concepts#leader) de los metadatos de backups. Cuando
  `Endpoint` lista varios nodos, define `BackupEndpoint=` con el coordinador.
- `BackupTimeout=` define el timeout de los backups en segundos. El valor por
  defecto es `300`.
- `backup chain` comprueba que una cadena se puede restaurar antes de que la
  necesites.
- Un backup incremental se convierte en un backup completo cuando su padre es
  más antiguo que el límite de retención. El comando muestra el cambio.

La retención empieza después de cada backup y a intervalos regulares. Usa
`backup gc` para liberar espacio de inmediato después de bajar un límite.
`backup gc preview` no elimina nada.

El shell no puede restaurar. Consulta
[Backup y restauración](/docs/backup-and-restore#the-restore-runbook).

## Autenticación {#authentication}

La autenticación de CamusDB está desactivada por defecto. En un servidor con la
autenticación activada, inicia sesión con un usuario:

```bash
camus-cli northwind -u app         # pide la contraseña
CAMUS_PASSWORD=app-secret camus-cli northwind -u app
```

El driver envía la contraseña una vez y recibe un token de corta duración. Las
sentencias posteriores solo envían el token, y el driver lo renueva antes de
que expire.

- `-p` sin valor también pide la contraseña. Evita `-p <password>` en un host
  compartido. Otros usuarios pueden leer la línea de comandos de un proceso.
- `CAMUS_USER` y `CAMUS_PASSWORD` definen los valores por defecto. `User=` y
  `Password=` en `-c` también funcionan. Un flag tiene prioridad sobre la misma
  clave en `-c`.
- `--token` o `CAMUS_ACCESS_TOKEN` pasa un token de otra fuente. El shell no lo
  renueva, y la sesión termina cuando el token expira.

Las credenciales no se envían a un endpoint `http://` en otra máquina. El shell
devuelve `CADB0519` antes de que la contraseña salga de la máquina. Usa
`https://` para los servidores remotos. Si TLS termina delante del servidor en
una red de confianza, agrega `--allow-insecure-credentials`. Entonces el shell
imprime una advertencia y se conecta.

Gestiona los usuarios y los privilegios desde una sesión de superusuario. Estas
sentencias no necesitan una base de datos actual:

```camussql
CREATE USER app IDENTIFIED BY 'app-secret';
GRANT SELECT, INSERT ON northwind.* TO app;
SHOW GRANTS FOR app;
```

Consulta [Autenticación y autorización](/docs/sql-authentication) y los
[códigos de error](/docs/error-codes#common-user-facing-errors) `CADB0516` a
`CADB0519`.

## Referencia de la línea de comandos {#command-line-reference}

```text
camus-cli [database] [options]
camus-cli workload <init|run> <bank|northwind|factory|tpcc|tpcb> [options]
```

| Opción | Descripción |
| --- | --- |
| `[database]` | La base de datos actual al iniciar. |
| `-c`, `--connection-source` | La cadena de conexión completa. Debe contener `Endpoint`. |
| `-e`, `--execute` | Ejecuta SQL y sale. |
| `-f`, `--file` | Ejecuta un archivo `.sql` y sale. `-f -` lee la entrada estándar. |
| `--format` | La salida de `-e` y `-f`: `table` (por defecto), `json` o `yaml`. |
| `-u`, `--user` | El usuario con el que se inicia sesión. |
| `-p`, `--password` | La contraseña. Sin valor, el shell la pide. |
| `--token` | Un bearer token, en lugar de un usuario y una contraseña. |
| `--allow-insecure-credentials` | Envía las credenciales a un endpoint `http://` remoto. |
| `--read-only` | Rechaza las sentencias que pueden cambiar los datos o el servidor. |
| `--no-history` | No carga ni guarda el historial. |
| `--tui` | Abre el modo de pantalla completa. |
| `--force-rich` | Usa el editor enriquecido en una terminal que no se reconoce. |
| `--diagnose-terminal` | Imprime las capacidades de la terminal que se detectan y sale. |
| `-h`, `--help` | Muestra la ayuda. |
| `-v`, `--version` | Muestra la versión. |

| Variable | Descripción |
| --- | --- |
| `CAMUS_USER` | Valor por defecto de `-u`. |
| `CAMUS_PASSWORD` | Valor por defecto de `-p`. Así, la contraseña no está en la línea de comandos. |
| `CAMUS_ACCESS_TOKEN` | Valor por defecto de `--token`. |
| `CAMUS_FORCE_RICH` | `1`, `true` o `yes` funciona como `--force-rich`. |

## Workloads {#workloads}

`camus-cli workload` crea datos de ejemplo y pone carga sobre un servidor, para
demos y experimentos rápidos. `init` crea el esquema y los datos. `run` pone
carga sobre el servidor durante un tiempo definido.

```bash
camus-cli workload init bank --database demo --rows 5000
camus-cli workload run bank --database demo --concurrency 8 --duration 120
```

| Opción | Descripción |
| --- | --- |
| `-c`, `--connection-source` | La cadena de conexión. El valor por defecto es el mismo que el del shell. |
| `--database` | La base de datos de destino. Por defecto, `demo`. |
| `--rows N` | Las filas que crea `init`: cuentas para `bank` y `tpcb`, almacenes para `tpcc`. Por defecto, `1000`. |
| `--concurrency N` | Workers en paralelo para `run`, y escritores para `init`. Por defecto, `64`. |
| `--duration N` | El tiempo de ejecución en segundos. Por defecto, `60`. |
| `--locking MODE` | `optimistic` (por defecto) o `pessimistic`. |
| `--isolation LEVEL` | `serializable` (por defecto) o `read-committed`. |
| `--no-prepare` | Ejecuta cada sentencia inline, para compararla con el camino preparado por defecto. |
| `-u`, `-p`, `--allow-insecure-credentials` | Igual que en el shell. |

Para la validación repetible y la medición del rendimiento, consulta la
[Utilidad de workload](/docs/workload-utility).

## Solución de problemas {#troubleshooting}

### Detección de la terminal {#terminal-detection}

El editor enriquecido y `--tui` necesitan una terminal ANSI interactiva.
Algunas terminales reportan un valor de `TERM` desconocido, como Rio
(`TERM=rio`). En ese caso, el shell usa un prompt simple. Comprueba lo que
detecta el shell:

```bash
camus-cli --diagnose-terminal
```

Para usar el editor enriquecido en una terminal así, haz una de estas cosas:

- Agrega `--force-rich`.
- Define `CAMUS_FORCE_RICH=1`.
- Ejecútalo con un `TERM` conocido, por ejemplo
  `TERM=xterm-256color camus-cli`.

### El shell no sale {#the-shell-does-not-exit}

Hay una transacción abierta. Ejecuta `commit` o `rollback` primero.

### Se inicia una versión antigua {#an-old-version-starts}

```bash
camus-cli -v
dotnet tool update --global CamusDB.SqlSh --no-http-cache
```

NuGet guarda en caché las respuestas del feed de paquetes hasta 30 minutos.
Esto significa que una actualización puede no ver una versión que se publicó
hace poco. `--no-http-cache` vuelve a leer el feed.

## Páginas relacionadas {#related-pages}

- [Web Console](/docs/web-console)
- [camus-dump](/docs/camus-dump)
- [Descripción general de SQL](/docs/sql)
- [Inspeccionar la base de datos](/docs/sql-inspection)
- [Backup y restauración](/docs/backup-and-restore)
- [Autenticación y autorización](/docs/sql-authentication)
- [Driver de .NET](/docs/dotnet-driver)
