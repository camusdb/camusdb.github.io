---
sidebar_position: 4.6
translation_source: b7f58e570dd795be7de655a02c47c328b74dd8c4
---

# Funciones de ID de objeto

Las funciones de ID de objeto crean o convierten valores `OID` de CamusDB. Úsalas
en claves primarias, inserciones, filtros y consultas con parámetros.

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `gen_id()` | `OID` | Genera un nuevo ID de objeto. La función es volátil. |
| `to_id(value)` | `OID` | Convierte un `OID`, o una cadena hexadecimal de 24 caracteres en minúsculas, en un ID de objeto. |
| `str_id(value)` | `OID` | Alias de `to_id(value)`. |

## Ejemplos {#examples}

```camussql
CREATE TABLE robots (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  name STRING NOT NULL
);

INSERT INTO robots (name)
VALUES ('R2-D2');

INSERT INTO robots (id, name)
VALUES (gen_id(), 'BB-8');

SELECT id, name
FROM robots
WHERE id = str_id('507f1f77bcf86cd799439011');

SELECT to_id(@id)
FROM robots
LIMIT 1;
```

`gen_id()` devuelve un valor `OID` cuya representación de texto tiene 24
caracteres hexadecimales en minúsculas.

`DEFAULT (gen_id())` en una columna `OID` se ejecuta una vez por cada fila
insertada. Esto significa que un ID omitido y un `DEFAULT` explícito reciben
cada uno su propio ObjectId.

`to_id` y `str_id` aceptan un valor `OID` existente o una cadena de exactamente
24 caracteres hexadecimales en minúsculas.

Para ver todas las reglas de conversión, consulta
[Funciones de conversión](/docs/functions-conversion).
