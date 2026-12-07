---
sidebar_position: 4.7
description: "Genera UUID de versión 4 y de versión 7 en CamusDB, guárdalos en una columna UUID nativa y elige el generador adecuado para tu patrón de inserciones."
translation_source: 777f07717984ab919e82286022ab1d2b37b4be5d
---

# Funciones de UUID

Una función de UUID genera un valor `UUID` nativo. Usa un UUID para un
identificador que debe ser único entre los nodos o entre los servicios de una
aplicación. No se necesita un contador central.

```camussql
CREATE TABLE events (
  id UUID PRIMARY KEY NOT NULL DEFAULT (gen_uuid_v7()),
  event_name STRING NOT NULL
);

INSERT INTO events (event_name)
VALUES ('robot-created');
```

Deberías guardar los UUID en una columna `UUID`. Un UUID se guarda como un valor
de 128 bits, y su codificación en el índice tiene el mismo orden que los
valores. Esto significa que una columna `UUID` usa menos memoria y menos disco
que el mismo valor como texto `STRING`.

## Las funciones {#the-functions}

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `gen_uuid_v4()` | `UUID` | Un UUID aleatorio de versión 4. |
| `gen_uuid_v7()` | `UUID` | Un UUID de versión 7: un prefijo con un timestamp Unix en milisegundos, seguido de bits aleatorios. |

Cada llamada devuelve un valor nuevo, también dos llamadas en la misma
sentencia. Como valor por defecto de una columna, la función se llama una vez
por cada fila insertada.

Un valor por defecto `UUID` debe estar en una columna `UUID`. En una columna
`STRING`, el valor por defecto devuelve `CADB0400`.

## Elige un generador {#choose-a-generator}

Un UUID de versión 7 empieza con la hora. Esto significa que los valores nuevos
están cerca unos de otros en un índice. Un UUID de versión 4 es aleatorio, y los
valores nuevos se reparten por todo el índice. Ten en cuenta que los valores del
mismo milisegundo no están en el orden de inserción.

Usa `gen_uuid_v7()` cuando importa la localidad de las inserciones y la tasa de
inserciones es baja. Los scans de filas recientes leen entonces una sola parte
del índice. Con el
[enrutamiento por hash](/docs/concepts#hash-and-key-range-routing), que se usa
por defecto, una tabla está en una [partición](/docs/concepts#partition). El
orden de las claves no crea entonces un hot spot.

Usa `gen_uuid_v4()` en las tablas con una tasa alta de inserciones cuando el
[sharding por rangos de claves](/docs/key-range-sharding) está activado. Con
claves ordenadas por tiempo, todas las inserciones van al último
[rango](/docs/concepts#ranges-and-spans) del índice, y ese rango se convierte en
un hot spot. Las claves aleatorias reparten las inserciones entre los rangos.

Para más información sobre las claves primarias, consulta
[Buenas prácticas](/docs/best-practices#primary-keys).

```camussql
CREATE TABLE import_jobs (
  id UUID PRIMARY KEY NOT NULL DEFAULT (gen_uuid_v4()),
  source_name STRING NOT NULL
);

INSERT INTO import_jobs (id, source_name)
VALUES (gen_uuid_v4(), 'external-import');
```

## Literales y casts {#literals-and-casts}

Un valor `UUID` se puede escribir como una de las siguientes cadenas:

- La forma canónica con guiones: `'550e8400-e29b-41d4-a716-446655440000'`.
- 32 dígitos hexadecimales: `'550e8400e29b41d4a716446655440000'`.

Los dígitos en mayúsculas y las llaves, como en
`'{550E8400-E29B-41D4-A716-446655440000}'`, también se leen. `camus-cli` y los
drivers muestran un valor en la forma canónica, en minúsculas. La API HTTP lo
devuelve como dos números de 64 bits. Para más información, consulta la
[API HTTP](/docs/http-api).

```camussql
CREATE TABLE integrations (
  id UUID PRIMARY KEY NOT NULL,
  name STRING NOT NULL
);

INSERT INTO integrations (id, name)
VALUES ('550e8400-e29b-41d4-a716-446655440000', 'billing');

INSERT INTO integrations (id, name)
VALUES ('550e8400e29b41d4a716446655440001', 'warehouse');

SELECT CAST('550e8400-e29b-41d4-a716-446655440000' AS UUID);
```

`GUID` es otro nombre de `UUID`, en las definiciones de columnas y en los casts.
`SHOW CREATE TABLE` muestra la columna como `UUID`:

```camussql
CREATE TABLE sessions (
  id GUID PRIMARY KEY NOT NULL DEFAULT (gen_uuid_v7())
);

SELECT CAST('550e8400-e29b-41d4-a716-446655440000' AS GUID);
```

El texto mal formado en un `INSERT` o en un `CAST` devuelve
`CADB0400 InvalidInput`.

## Filtros e índices {#filters-and-indexes}

Puedes usar una columna `UUID` como clave primaria, en índices únicos y
secundarios, y en filtros de igualdad y de rango:

```camussql
SELECT name
FROM integrations
WHERE id = '550e8400-e29b-41d4-a716-446655440000';

SELECT id, name
FROM integrations
WHERE id >= '550e8400-e29b-41d4-a716-446655440001';
```

Cuando comparas una columna `UUID` con una cadena entre comillas, la cadena se
convierte en un `UUID` antes de la comparación y antes de elegir un índice. Esto
significa que la primera consulta de arriba usa una búsqueda por clave primaria.

Ten en cuenta que el texto mal formado en un filtro no es un error. No es igual
a ningún valor `UUID`. Por ejemplo, `WHERE id = 'not-a-uuid'` no devuelve filas.
Comprueba el formato de los ID que vienen de la entrada de un usuario.
