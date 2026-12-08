---
sidebar_position: 4.15
translation_source: 942ddd11870b5fbed66b532d160171c4afb38fa7
---

# Funciones de sesión

Las funciones de sesión devuelven el usuario y la base de datos de la sentencia.
Por ejemplo, puedes filtrar las filas del usuario actual, o guardar quién
escribió una fila en un `INSERT`. Un script también puede comprobar que está
conectado a la base de datos correcta. Las funciones no reciben argumentos.

## Las funciones {#the-functions}

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `current_database()` | `STRING` | La base de datos de la sentencia. |
| `current_user()` | `STRING` | El nombre del usuario autenticado. Es `NULL` mientras la autenticación está desactivada. En el SQL de un [trigger inline](/docs/csharp-extensions#trigger-recompilation-and-ownership), es el propietario del trigger. |
| `current_role()` | `STRING` | El mismo valor que `current_user()`. |
| `is_superuser()` | `BOOL` | Si el usuario de la sesión es un superusuario. Es `NULL` mientras la autenticación está desactivada. |

```camussql
SELECT current_user(), current_database(), is_superuser();
```

Puedes llamar a una función de sesión donde se permite una función escalar, por
ejemplo en un filtro o en un [`SELECT` sin `FROM`](/docs/sql-fromless-select):

```camussql
SELECT id, total
FROM orders
WHERE owner = current_user();
```

## NULL significa que no hay identidad {#null-means-no-identity}

Mientras la autenticación está desactivada, el servidor no verifica una
identidad. Esto significa que `current_user()` devuelve `NULL`. Para más
información, consulta [Autenticación y autorización](/docs/sql-authentication).

`current_role()` devuelve el mismo valor que `current_user()`. CamusDB otorga
los privilegios directamente a los usuarios, y una sesión no tiene un rol
aparte. `current_role()` existe para que funcione el SQL escrito para otros
motores.

## La caché de resultados no se usa {#the-result-cache-isnt-used}

El valor de una función de sesión depende de la sesión. Todos los que llaman a
un nodo comparten la
[caché de resultados de consultas](/docs/query-result-cache) de ese nodo. Si la
caché guardara `SELECT current_user()`, quien llama después podría recibir la
identidad de otro usuario. Por esta razón, una consulta que llama a una función
de sesión no se guarda en la caché. Con un hint de caché, la respuesta tiene el
`cacheStatus` `bypass` y el motivo `non-deterministic`.

## No se permiten en DEFAULT ni en CHECK {#not-allowed-in-default-or-check}

Un `DEFAULT` o una condición `CHECK` se evalúa de nuevo en escrituras
posteriores, que no tienen la sesión de la sentencia DDL. Esto significa que el
resultado sería incorrecto más tarde. Por esta razón, el DDL con una función de
sesión en `DEFAULT` o en `CHECK` devuelve `CADB0400`:

```camussql
CREATE TABLE owners (
  id INT64 PRIMARY KEY NOT NULL,
  owner STRING(64) DEFAULT(current_user())     -- CADB0400
);

CREATE TABLE orders (
  id INT64 PRIMARY KEY NOT NULL,
  owner STRING(64) NOT NULL,
  CONSTRAINT owner_is_caller CHECK (owner = current_user())   -- CADB0400
);
```

Un `DEFAULT` es para generadores que se ejecutan una vez por cada fila, como
`gen_id()` y `now()`. Escribe el valor de la sesión en la sentencia:

```camussql
CREATE TABLE tickets (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  owner STRING(64)
);

INSERT INTO tickets (owner) VALUES (current_user());
```

## is_superuser() no necesita privilegios {#is_superuser-needs-no-privilege}

La función solo responde por la sesión de quien llama. No puede preguntar por
otro usuario. Quien llama ya puede conocer el mismo dato: una sentencia que
necesita un superusuario devuelve un error para los demás usuarios. Esto
significa que la función no revela información nueva.

## Páginas relacionadas {#related-pages}

- [Funciones](/docs/functions) para las otras categorías.
- [Autenticación y autorización](/docs/sql-authentication) para los usuarios y
  los privilegios.
- [Vistas](/docs/views). Una vista puede llamar a estas funciones. Los valores
  vienen de la sentencia que lee la vista.
