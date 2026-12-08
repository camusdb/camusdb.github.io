---
sidebar_position: 4
translation_source: c0cf9ebdbe99aacb1208972e42907670df65b105
---

# Funciones

Las funciones integradas te permiten limpiar y convertir valores en la consulta,
y tu aplicación no tiene que hacer ese trabajo. Por ejemplo, puedes normalizar
texto o agrupar timestamps por intervalos en la misma sentencia que lee o
escribe las filas. Muchas funciones tienen un nombre que conoces de PostgreSQL o
de MySQL, como `now()` y `date_trunc`.

Puedes usar una función escalar en cualquier lugar donde se permite un valor,
por ejemplo en un filtro `WHERE` o en el valor por defecto de una columna. Las
funciones también se pueden anidar:

```camussql
SELECT upper(trim(name)) AS display_name
FROM robots
WHERE abs(year - 2000) <= 5;
```

Los nombres de las funciones no distinguen entre mayúsculas y minúsculas.

Para agregar tus propias funciones escalares en C#, consulta
[Extensiones de C#](/docs/csharp-extensions). El mismo sistema de extensiones
también admite funciones de tabla, agregados, triggers de fila y procedimientos
almacenados.

## Categorías {#categories}

- Las [funciones de sesión](/docs/functions-session) devuelven la base de datos
  y el usuario actuales.
- Las [funciones de cadena](/docs/functions-string) inspeccionan y cambian
  texto.
- Las [funciones de bytes](/docs/functions-bytes) codifican y decodifican
  valores binarios.
- Las [funciones matemáticas](/docs/functions-math) redondean y calculan valores
  numéricos.
- Las [funciones hash](/docs/functions-hash) calculan resúmenes (*digests*) y
  sumas de verificación (*checksums*).
- Las [funciones de fecha y hora](/docs/functions-datetime) calculan fechas y
  timestamps, y les dan formato.
- Las [funciones que devuelven conjuntos](/docs/functions-set-returning)
  devuelven filas en una cláusula `FROM`, como una serie de enteros.
- Las [funciones JSON](/docs/functions-json) validan texto JSON y extraen
  valores con rutas.
- Las [funciones JSONB](/docs/json#functions) construyen y cambian documentos
  `JSONB`, con los nombres de las funciones de PostgreSQL.
- Las [funciones de expresiones regulares](/docs/functions-regex) buscan
  coincidencias en el texto y lo reemplazan con expresiones regulares.
- Las [funciones de conversión](/docs/functions-conversion) convierten valores,
  también con la sintaxis `CAST` de SQL.
- Las [funciones de NULL](/docs/functions-null) devuelven un valor alternativo
  para un `NULL`.
- Las [funciones de UUID](/docs/functions-uuid) generan UUID de versión 4 y de
  versión 7.
- Las [funciones de ID de objeto](/docs/functions-object-id) generan y
  convierten valores `OID`.
- Las [funciones de arrays](/docs/functions-array) devuelven la longitud de un
  array y comprueban si contiene un valor.
- Las [funciones de secuencias](/docs/sequences#use-values) obtienen y definen
  los valores de contadores con nombre.
- Las [funciones de vectores](/docs/vector-search) devuelven las dimensiones de
  un vector y comparan vectores.

Las [funciones de ventana](/docs/sql-queries#window-functions) calculan el
ranking de las filas y los totales acumulados para cada fila. Usan `OVER (...)`.
Solo puedes usarlas en la lista del select y en el `ORDER BY` final.

## Valores NULL y funciones volátiles {#nulls-and-volatile-functions}

La mayoría de las funciones devuelven `NULL` cuando un argumento es `NULL`.
[Funciones de NULL](/docs/functions-null) cubre las excepciones, como `coalesce`
y `nullif`. La página de cada categoría muestra otras excepciones.

El resultado de una función volátil puede cambiar con el tiempo. La siguiente
tabla muestra cuándo cambia:

| Cambia | Funciones |
| --- | --- |
| En cada llamada | `gen_id()`, `gen_uuid_v4()`, `gen_uuid_v7()`, `random()`, `gen_random_bytes(n)`, `clock_timestamp()`, `sysdate()` |
| En cada sentencia | `statement_timestamp()` |
| En cada transacción | `now()`, `current_timestamp()`, `transaction_timestamp()`, `current_date()`, `unix_timestamp()`, `unix_timestamp_ms()` |
| En cada llamada, con una secuencia | `nextval`, `currval`, `lastval`, `setval` |

Las dos formas de [`age`](/docs/functions-datetime) también son volátiles. El
resultado de la forma con un argumento depende de la fecha actual.

Las funciones volátiles como `gen_id()` y `now()` funcionan como valores por
defecto de una columna. No uses una función que cambia en cada llamada en un
filtro que debe devolver las mismas filas cada vez.

El resultado de una [función de sesión](/docs/functions-session) depende de
quien llama. Esa página también cubre su uso en `DEFAULT` y en `CHECK`.

La mayoría de las funciones escalares evalúan todos sus argumentos antes de la
llamada. `IF` y `CASE` evalúan solo el resultado seleccionado. Para las reglas
de tipos de los resultados condicionales, consulta las
[reglas de tipos condicionales](/docs/data-types#conditional-result-types).
