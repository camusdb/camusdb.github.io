---
sidebar_position: 2.15
translation_source: 17e075e4763c6677d624d43ce7dc864a197be4d3
---

# Comentarios del esquema

Un comentario del esquema es una descripción que se guarda con el objeto mismo.
El próximo desarrollador que lea el esquema no tiene que buscar en una wiki ni
preguntarle a nadie. Un comentario puede decir si `status` es texto libre o uno
de tres valores, o a quién pertenece `legacy_orders` y si puedes eliminarla.

Los comentarios también ayudan a los agentes de IA. Un agente que se conecta a
través del [servidor MCP de CamusDB](/docs/mcp-server) puede leerlos con
`SHOW CREATE TABLE` y `SHOW DATABASE`. Un comentario claro le dice al agente para
qué sirve un objeto antes de que escriba una consulta o proponga un cambio.

Puedes comentar bases de datos, tablas, columnas, índices secundarios,
secuencias, vistas y vistas materializadas, con la forma `COMMENT ON ... IS` de
PostgreSQL. Un comentario es solo metadatos. No cambia los resultados de las
consultas ni los planes de consulta.

## COMMENT ON {#comment-on}

Usa `COMMENT ON` para definir o actualizar un comentario en un objeto existente:

```camussql
COMMENT ON DATABASE app IS 'Primary application database';
COMMENT ON TABLE users IS 'Application users';
COMMENT ON COLUMN users.email IS 'Unique login email address';
COMMENT ON INDEX users.email_idx IS 'Lookup by login email';
COMMENT ON SEQUENCE user_no IS 'Human-facing user number';
COMMENT ON VIEW active_users IS 'Users who signed in this month';
COMMENT ON MATERIALIZED VIEW daily_signups IS 'Refreshed nightly';
```

`COMMENT ON VIEW` y `COMMENT ON MATERIALIZED VIEW` necesitan `ALTER` sobre el
objeto. `COMMENT ON VIEW` en una vista materializada devuelve `CADB0523`, con el
nombre de la sentencia que debes usar.

`COMMENT ON DATABASE` nombra su destino. Las otras formas se aplican a la base de
datos actual. Esto significa que puedes ejecutar `COMMENT ON DATABASE` desde una
conexión a otra base de datos.

Las columnas y los índices pertenecen a una tabla. Por esta razón,
`COMMENT ON COLUMN` y `COMMENT ON INDEX` necesitan un nombre con la tabla, como
`users.email`. Un nombre sin la tabla devuelve `CADB0400`.

## Quita un comentario {#remove-a-comment}

`IS NULL` quita un comentario:

```camussql
COMMENT ON COLUMN users.email IS NULL;
```

Una cadena vacía no es lo mismo que no tener un comentario:

```camussql
COMMENT ON COLUMN users.email IS '';
```

Después de `IS NULL`, `SHOW CREATE TABLE` no muestra una cláusula de comentario.
Después de `IS ''`, muestra `COMMENT ''`.

## Comentarios inline {#inline-comments}

Cuando creas una tabla, puedes agregar los comentarios inline:

```camussql
CREATE TABLE users (
  id OID PRIMARY KEY NOT NULL COMMENT 'Internal user identifier',
  email STRING NOT NULL COMMENT 'Unique login email address',
  KEY email_idx (email) COMMENT 'Lookup by login email'
) COMMENT 'Application users';
```

Puedes usar la misma cláusula en `ALTER TABLE ... ADD COLUMN`:

```camussql
ALTER TABLE users
ADD COLUMN nickname STRING NULL COMMENT 'Display name';
```

La sintaxis es `COMMENT '<text>'`, sin `=`.

`CREATE DATABASE` no tiene una cláusula de comentario inline. Para comentar una
base de datos, usa `COMMENT ON DATABASE`.

## Lee los comentarios {#read-comments}

`SHOW CREATE TABLE` muestra todos los comentarios de una tabla:

```camussql
SHOW CREATE TABLE users;
```

La salida se ve así:

```camussql
CREATE TABLE `users` (
  `id` OID NOT NULL COMMENT 'Internal user identifier',
  `email` STRING NOT NULL COMMENT 'Unique login email address',
  PRIMARY KEY (`id`),
  KEY `email_idx` (`email`) COMMENT 'Lookup by login email'
) COMMENT 'Application users';
```

Si ejecutas este DDL de nuevo, crea los mismos comentarios.

`SHOW DATABASE` devuelve el nombre y el comentario de la base de datos actual:

```camussql
SHOW DATABASE;
```

```text
┌──────────┬──────────────────────────────┐
│ database │ comment                      │
├──────────┼──────────────────────────────┤
│ app      │ Primary application database │
└──────────┴──────────────────────────────┘
```

Los comentarios de las secuencias están en la columna `comment` de
[`SHOW SEQUENCES`](/docs/sequences). Los comentarios de las vistas y de las
vistas materializadas están en la columna `comment` de
[`SHOW VIEWS`](/docs/views#inspect-views) y de
[`SHOW MATERIALIZED VIEWS`](/docs/materialized-views#inspect-materialized-views).

Ten en cuenta que `SHOW COLUMNS` no incluye los comentarios. Para los comentarios
de columnas y de índices, usa `SHOW CREATE TABLE`.

## Cambios de nombre {#renames}

Un comentario permanece en su objeto después de un cambio de nombre:

- El comentario de una base de datos, después de `RENAME DATABASE` o de
  `ALTER DATABASE ... RENAME TO`.
- El comentario de una tabla, después de `ALTER TABLE ... RENAME TO`.
- El comentario de una columna, después de
  `ALTER TABLE ... RENAME COLUMN ... TO ...`.
- El comentario de un índice, después de
  `ALTER TABLE ... RENAME INDEX ... TO ...`.
- El comentario de una secuencia, después de `ALTER SEQUENCE ... RENAME TO`.

## Límites y escapes {#limits-and-escapes}

Un comentario puede tener como máximo 65,535 unidades de código UTF-16. Si un
comentario supera el límite, `CADB0511 CommentTooLong` nombra el objeto e indica
la longitud.

Un comentario puede contener cualquier carácter, como una comilla o un salto de
línea. `SHOW CREATE TABLE` vuelve a escribir cada comentario como una cadena SQL
válida. Usa una cadena con escapes `E'...'` cuando un carácter de control
necesita un escape.

Para incluir una comilla simple, escríbela dos veces:

```camussql
COMMENT ON COLUMN users.email IS 'The user''s email';
```

Para escribir un carácter de control, usa `E'...'`. En una cadena normal, una
barra invertida es un carácter normal:

```camussql
COMMENT ON TABLE users IS E'first line\nsecond line';
COMMENT ON TABLE users IS 'C:\Users\data';
```

Un escape mal formado devuelve `CADB0400` `InvalidInput`. Para las reglas de los
escapes, consulta [Literales de cadena](/docs/data-types#string-literals).

## Palabra clave reservada y objetos no admitidos {#reserved-keyword-and-unsupported-objects}

`COMMENT` es una palabra clave reservada. Si un esquema existente tiene un objeto
llamado `comment`, pon el nombre entre acentos graves:

```camussql
SELECT `comment` FROM posts;
```

No puedes comentar índices de clave primaria, restricciones, ramas ni funciones.
