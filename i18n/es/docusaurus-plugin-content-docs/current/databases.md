---
sidebar_position: 1.5
description: "Mantén separadas las aplicaciones, los entornos o los clientes en un nodo o un clúster de CamusDB. Cada base de datos tiene sus propias tablas, objetos del esquema y privilegios."
translation_source: f86f331b7769fc3c8cded81fd3abec8ebc9a0316
---

# Bases de datos

Una base de datos separa un conjunto de tablas de otro. Puedes tener varias
aplicaciones o varios clientes en un nodo o un clúster de CamusDB. Cada base de
datos tiene tablas y privilegios separados. Como en PostgreSQL o MySQL, un
programa cliente selecciona una base de datos antes de trabajar con tablas.

## Cuándo usar una base de datos separada {#when-to-use-a-separate-database}

Usa una base de datos separada para mantener un conjunto de datos aparte de otro:

- Una base de datos para cada aplicación o servicio del mismo servidor.
- Una base de datos para cada entorno, como desarrollo y staging.
- Una base de datos para cada cliente, cuando cada cliente debe tener un conjunto
  separado de tablas.

Varias operaciones actúan sobre una base de datos completa. Puedes
[crear una rama](/docs/database-branching) de una base de datos para obtener una
copia aislada para una prueba. Puedes [recuperar](/docs/recover-dropped-objects)
una base de datos eliminada durante el periodo de retención. También puedes darle
a un usuario acceso a una sola base de datos. Sin embargo, un
[backup](/docs/backup-and-restore) siempre cubre todas las bases de datos del
nodo.

## Crea una base de datos {#create-a-database}

Debes crear una base de datos antes de usarla:

```camussql
CREATE DATABASE app;
```

Para que un script de preparación se pueda volver a ejecutar sin riesgo, usa
`IF NOT EXISTS`:

```camussql
CREATE DATABASE IF NOT EXISTS app;
```

Una consulta o una sentencia de tablas para una base de datos que no existe
devuelve `CADB0010 DatabaseDoesntExist`. Una base de datos no se crea cuando usas
su nombre por primera vez.

Con la autenticación activada, una base de datos sobre la que no tienes ningún
privilegio devuelve el mismo error. Esto significa que un usuario no puede
averiguar si existe una base de datos oculta.

## Conéctate a una base de datos {#connect-to-a-database}

Puedes seleccionar la base de datos de las siguientes formas:

- `camus-cli app`, o una sentencia `use app;` en camus-cli.
- La base de datos en la cadena de conexión de un driver.
- El nombre de la base de datos en una solicitud a la
  [API HTTP](/docs/http-api) o a la [API gRPC](/docs/grpc-api).

## Crea una rama de una base de datos {#branch-a-database}

```camussql
CREATE DATABASE feature_checkout BRANCH FROM app;
```

Una rama es una copia aislada de una base de datos en un punto en el tiempo.
Puedes usarla para probar una funcionalidad o una migración con datos realistas.
La base de datos de origen no cambia. Para más información, consulta
[Ramas de base de datos](/docs/database-branching).

## Lista las bases de datos {#list-databases}

```camussql
SHOW DATABASES;
```

`SHOW DATABASES` funciona cuando no hay una base de datos seleccionada.

Con la autenticación activada, `SHOW DATABASES` lista solo las bases de datos a
las que puedes acceder. Uno de los siguientes privilegios hace visible una base
de datos:

- Un privilegio global.
- Un privilegio sobre `db.*`.
- Un privilegio sobre una tabla de la base de datos.

Para listar las ramas de una base de datos, o los padres de una rama, usa
`SHOW BRANCHES FROM` y `SHOW ANCESTORS FROM`. Para más información, consulta
[Inspecciona las ramas](/docs/database-branching#inspect-the-branches).

## Elimina una base de datos {#drop-a-database}

```camussql
DROP DATABASE IF EXISTS app;
```

Con `IF EXISTS`, una base de datos que no existe no es un error.

Después de una eliminación, puedes volver a usar el nombre de inmediato. Los datos
se conservan como un objeto huérfano recuperable durante el periodo de retención,
que es de siete días por defecto. Para recuperarlos, usa
`CREATE DATABASE ... RELINK TO`. Para más información, consulta
[Recuperar objetos eliminados](/docs/recover-dropped-objects).

`DROP DATABASE ... FORCE` elimina los datos, y no puedes recuperarlos. La
eliminación de una [rama](/docs/database-branching#drop-a-branch) también es
permanente.

Una base de datos que tiene una rama no se puede eliminar. Elimina primero las
ramas.

## Cambia el nombre de una base de datos {#rename-a-database}

Las dos sentencias siguientes son equivalentes:

```camussql
RENAME DATABASE app TO app_prod;
ALTER DATABASE app RENAME TO app_prod;
```

Las claves de almacenamiento de las tablas y de las filas usan un ID interno de
la base de datos, y no contienen el nombre. Esto significa que un cambio de
nombre no mueve ni copia datos. Para la disposición de las claves, consulta
[Almacenamiento](/docs/storage#key-layout).

Después de un cambio de nombre:

- El nombre anterior devuelve `CADB0010`.
- El nombre nuevo abre las mismas tablas y los mismos datos.
- El comentario de `COMMENT ON DATABASE` no cambia.

Deberías cambiar el nombre de una base de datos cuando ninguna aplicación la usa.
Una transacción abierta que envía su siguiente sentencia con el nombre anterior
recibe `CADB0010`, y se hace rollback de la transacción.

Un cambio de nombre a un nombre que ya existe devuelve `CADB0012`. Un cambio de
nombre a un nombre reservado devuelve `CADB0018`.

## Nombres reservados {#reserved-names}

Los siguientes nombres están reservados:

| Nombre | Propósito |
| --- | --- |
| `_system` | El registro interno de bases de datos y los metadatos del clúster. |
| `information_schema` | Reservado para la compatibilidad con SQL en una versión posterior. |

Un `CREATE DATABASE` o un cambio de nombre a uno de estos nombres devuelve
`CADB0018 DatabaseNameReserved`. La comprobación ignora las mayúsculas y
minúsculas.

## Códigos de error {#error-codes}

| Código | Nombre | Causa típica |
| --- | --- | --- |
| `CADB0010` | `DatabaseDoesntExist` | La base de datos no existe. Con la autenticación activada, no tienes ningún privilegio sobre ella. |
| `CADB0012` | `DatabaseAlreadyExists` | Un `CREATE DATABASE` o un cambio de nombre usa un nombre que ya existe. |
| `CADB0018` | `DatabaseNameReserved` | Un `CREATE DATABASE` o un cambio de nombre usa `_system` o `information_schema`. |
| `CADB0508` | `DatabaseHasLiveDescendants` | Un `DROP DATABASE` de una base de datos que tiene ramas. Elimina primero las ramas. |
| `CADB0510` | `OrphanNotFound` | Un `CREATE DATABASE ... RELINK TO` usa un ID de objeto huérfano que no existe, que ya se recuperó o que se eliminó. |

## Páginas relacionadas {#related-pages}

- [Tutorial](/docs/intro)
- [Ramas de base de datos](/docs/database-branching)
- [Recuperar objetos eliminados](/docs/recover-dropped-objects)
- [Descripción general de SQL](/docs/sql)
- [Comentarios del esquema](/docs/comment-on)
- [API HTTP](/docs/http-api)
- [API gRPC](/docs/grpc-api)
- [Códigos de error](/docs/error-codes)
