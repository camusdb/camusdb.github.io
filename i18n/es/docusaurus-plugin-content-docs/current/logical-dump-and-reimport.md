---
sidebar_position: 8.15
description: "Mueve los datos de CamusDB a través de una actualización que cambia el formato de almacenamiento: haz un dump en SQL con camus-dump, reimpórtalo con camus-cli y vuelve a crear lo que el dump no incluye."
translation_source: a01bb5193767110db45e113ebe429839d4af22e3
---

# Dump lógico y reimportación

Un dump lógico exporta tus datos como SQL desde una versión de CamusDB. Después
puedes importarlos en otra versión. Úsalo cuando una actualización cambia el
formato de almacenamiento en disco. El servidor nuevo no convierte los datos
antiguos. Esto es parecido a pasar de una versión mayor de PostgreSQL a otra
con `pg_dump` y `psql`.

También puedes usar un dump lógico para copiar un servidor a un entorno nuevo a
través de SQL, como alternativa a un [backup físico](/docs/backup-and-restore).

## Revisiones de almacenamiento {#storage-revisions}

Algunas versiones cambian la organización de los datos en disco. Una revisión
de almacenamiento marca un cambio así. Un servidor de una revisión nueva abre un
directorio de revisión separado bajo `data_dir`. No lee ni cambia los
directorios de las revisiones anteriores.

Para mover los datos de una revisión a la siguiente, haz un dump con
[`camus-dump`](/docs/camus-dump) y cárgalo con [`camus-cli`](/docs/camus-cli).
Los usuarios, los privilegios y las sesiones están en la misma revisión de
almacenamiento que las filas. Esto significa que el servidor nuevo también
empieza con un catálogo de usuarios vacío.

## Qué incluye el dump {#what-the-dump-includes}

`camus-dump` escribe un archivo SQL para cada base de datos, con los siguientes
objetos en orden de carga:

1. `CREATE EXTENSION` para cada extensión instalada, antes de los objetos que
   usan sus funciones.
2. Funciones inline de C#.
3. Secuencias, con sus opciones, sus comentarios y sus posiciones actuales
   (`setval`).
4. Tablas. Cada tabla tiene su DDL, después sus índices secundarios y después
   sus filas. El DDL de la tabla viene de `SHOW CREATE TABLE`, con los valores
   por defecto, las restricciones, las claves foráneas, los comentarios y los
   ajustes de TTL. Los índices conservan su dirección de ordenamiento, sus
   columnas `INCLUDE` y sus comentarios. Las tablas padre van antes que sus
   tablas hijas.
5. Triggers, después de las filas. Esto significa que la carga no los dispara.

Con `--all-users`, el dump también escribe `users.sql` con las cuentas y
`grants.sql` con los privilegios. Para más información, consulta
[Usuarios y privilegios](/docs/camus-dump#users-and-grants) y
[Claves foráneas](/docs/camus-dump#foreign-keys).

El dump de una rama contiene todos los datos que la rama puede leer. La copia
reimportada es una base de datos normal. No está vinculada con su padre
original.

### Vuelve a crear lo que el dump no incluye {#recreate-what-the-dump-leaves-out}

| Objeto | Antes de mover los datos | Después de la reimportación |
| --- | --- | --- |
| Vistas | `SHOW VIEWS` y `SHOW CREATE VIEW name` | Ejecuta el `CREATE VIEW` que se imprime. |
| Vistas materializadas | `SHOW MATERIALIZED VIEWS` y `SHOW CREATE MATERIALIZED VIEW name` | Ejecuta la sentencia que se imprime, y después `REFRESH MATERIALIZED VIEW`. |
| Contraseñas | Ninguna acción. No se pueden exportar. | Define una contraseña para cada cuenta con `ALTER USER name IDENTIFIED BY '...'`. |
| Estado de superusuario | Ninguna acción. | El nuevo usuario inicial es el superusuario. Las otras cuentas son cuentas normales. |
| Ajustes del clúster | `SHOW CLUSTER SETTINGS` | Ejecuta `SET CLUSTER SETTING` para cada valor. |
| Estadísticas de las tablas | Ninguna acción. | Ejecuta `ANALYZE` para cada tabla. |
| Backups físicos | Ninguna acción. | Haz un backup completo nuevo después de la carga. |

```mermaid
flowchart TD
    A["Versión anterior<br/>directorio de la revisión antigua"] -->|"camus-dump"| F["Archivos SQL<br/>usuarios, bases de datos, privilegios"]
    A -.->|anota| R["Vistas, vistas materializadas,<br/>ajustes del clúster"]
    F -->|"camus-cli -f"| B["Versión nueva<br/>directorio de la revisión nueva"]
    R -.->|ejecuta las sentencias| B
    B --> V["Verifica y después haz<br/>un backup completo nuevo"]
```

### Extensiones y código inline {#extensions-and-inline-code}

Las DLL de las extensiones no están en el dump. Antes de cargarlo, instala los
mismos builds de las extensiones y sus dependencias en cada nodo de destino.
Después configura sus rutas y reinicia los nodos. Si una versión no está
disponible, `CREATE EXTENSION` falla. Solo un superusuario puede leer las
extensiones instaladas. Un dump hecho por otro usuario no las incluye, e
imprime una advertencia. Para más información, consulta
[Extensiones de C#](/docs/csharp-extensions).

Las funciones y los triggers inline necesitan `inline_functions_enabled: true`
y `inline_triggers_enabled: true` en la configuración del servidor de destino.
Los dos están desactivados por defecto, y un cambio necesita un reinicio. El
dump imprime una advertencia cuando incluye código inline. Un trigger sin
propietario en el servidor de origen, por ejemplo uno creado con la
autenticación desactivada, pertenece al usuario que carga el dump.

Ten en cuenta que `camus-dump` incluye las extensiones desde la versión 0.16.0,
y las funciones y los triggers inline desde la versión 0.18.0. Con una versión
anterior, vuelve a crearlos a partir de tus propios scripts.

## Haz el dump {#dump}

Ejecuta el dump antes de la actualización, o ejecuta la versión anterior de
CamusDB sobre el directorio de la revisión antigua:

```bash
camus-dump -e http://db1.internal:5096 --all-databases --all-users -b 100 \
  --output-directory /backup/camusdb-old/
```

- `--all-databases` hace un dump de cada base de datos en `<database>.sql`, en
  el directorio de salida.
- `--all-users` escribe `users.sql` y `grants.sql`, y necesita un superusuario.
  Contra un servidor más antiguo que no admite `SHOW USERS`, indica las cuentas
  con `--users name1,name2`.
- `-b` define el número de filas de cada `INSERT`. `100` evita un viaje de ida y
  vuelta por cada fila, y no hace que las sentencias sean demasiado grandes para
  las tablas anchas. Es el valor por defecto desde `camus-dump` 0.12.1.

Con la autenticación activada, usa `--ask-password` (`-W`) para escribir la
contraseña. Una contraseña en `-p` es visible para otros procesos:

```bash
camus-dump -e https://db1.internal:5096 -u admin -W \
  --all-databases --all-users -b 100 \
  --output-directory /backup/camusdb-old/
```

También puedes definir `CAMUSDB_PASSWORD` desde un almacén de secretos.

Anota el número de filas para la verificación:

```bash
camus-cli -c "Endpoint=http://db1.internal:5095;Database=shop" \
  -e "SELECT COUNT(*) FROM orders"
```

## Reimporta {#reimport}

Inicia la nueva versión de CamusDB sobre el `data_dir` de destino. Si la
autenticación está activada, crea el superusuario inicial como se describe en
[Autenticación y autorización](/docs/sql-authentication). Si el dump tiene
código inline, activa primero los ajustes de inline.

Carga los archivos con `camus-cli`. Cada archivo de base de datos empieza con
`CREATE DATABASE IF NOT EXISTS` y `USE`. Esto significa que la base de datos de
la cadena de conexión no necesita existir:

```bash
camus-cli -c "Endpoint=http://db1.internal:5095;Database=test" \
  -f /backup/camusdb-old/users.sql
camus-cli -c "Endpoint=http://db1.internal:5095;Database=test" \
  -f /backup/camusdb-old/shop.sql
```

Carga los objetos en este orden:

1. Los usuarios, desde `users.sql`.
2. Cada archivo de base de datos.
3. Las vistas y las vistas materializadas.
4. Los privilegios, desde `grants.sql`. Un privilegio necesita que su objeto
   exista.
5. Los ajustes del clúster.
6. `ANALYZE` para cada tabla.
7. Una contraseña para cada cuenta.

`camus-cli -f` se detiene en el primer error. Corrige la causa, elimina la base
de datos cargada en parte y vuelve a cargar el archivo. Puedes repetir
`CREATE DATABASE IF NOT EXISTS`. Sin embargo, las sentencias `INSERT` fallan
con las filas que ya se cargaron.

## Verifica {#verify}

Después de la carga, ejecuta las siguientes comprobaciones:

```camussql
SHOW DATABASES;
SHOW TABLES;
SHOW INDEXES FROM orders;
SELECT COUNT(*) FROM orders;
```

Compara el número de filas con el servidor antiguo. Prueba las consultas y los
índices importantes antes de enviar el tráfico de la aplicación al servidor
nuevo.

Un dump de una versión más antigua del servidor puede no tener la dirección de
ordenamiento ni los comentarios de los índices, y no se pueden recuperar
después. Después de una reimportación así, comprueba los índices descendentes
en `SHOW INDEXES`.

Haz un [backup físico](/docs/backup-and-restore) completo nuevo después de la
verificación. Luego elimina los directorios de las revisiones antiguas de todos
los nodos.

## Tamaño de batch y valores grandes {#batch-size-and-large-values}

Para el efecto de `--batch` y `--defer-indexes` en una restauración, consulta
[Forma de la salida](/docs/camus-dump#shaping-the-output). Dos límites se
aplican al tamaño de batch:

- El límite de mutaciones de la transacción. Una fila cuesta al menos dos
  mutaciones, más una por cada entrada de índice secundario y una por cada
  valor grande fuera de la fila.
- El tamaño de mensaje del transporte. Los mensajes de gRPC son mucho más
  pequeños que los cuerpos de las solicitudes HTTP. Las filas anchas pueden
  llegar al límite de gRPC antes que al límite de mutaciones.

Un dump escribe cada valor completo, también si el valor se guardó comprimido o
fuera de la fila. Por ejemplo, una tabla con valores de 1 MB llega al límite de
mensaje de gRPC con pocas filas por sentencia.

Una fila que se vuelve a cargar se guarda con las
[reglas de valores grandes](/docs/storage-layout) actuales. Un valor que se
guarda fuera de la fila cuesta una mutación más. Usa un `--batch` más pequeño
para las tablas con valores `STRING`, `BYTES` o `ARRAY` grandes.
