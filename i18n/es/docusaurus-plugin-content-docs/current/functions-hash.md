---
sidebar_position: 4.85
description: "Calcula resúmenes MD5, SHA-1, SHA-256 y SHA-512, HMAC y sumas de verificación CRC-32 en el SQL de CamusDB, con resultados que coinciden con PostgreSQL y MySQL."
translation_source: 9ccc5dccc7d00cc4c3524d2ec54875d9426751f9
---

# Funciones hash

Usa las funciones hash para sumas de verificación (*checksums*) y detección de
cambios en SQL. Por ejemplo, puedes encontrar las filas que cambiaron si
comparas un resumen (*digest*) de su contenido. Cada función de resumen recibe
un valor `string` o `bytes` y devuelve el resumen como texto hexadecimal en
minúsculas.

| Función | Resumen | Longitud del resultado |
|----------|--------|---------------|
| `md5(x)` | MD5 | 32 caracteres |
| `sha1(x)` | SHA-1 | 40 caracteres |
| `sha256(x)` | SHA-256 | 64 caracteres |
| `sha512(x)` | SHA-512 | 128 caracteres |

```camussql
SELECT md5('abc');                      -- 900150983cd24fb0d6963f7d28e17f72
SELECT sha256(X'616263');               -- ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad
SELECT substring(md5('x'), 1, 12);      -- 9dd4e461268c
```

## Resúmenes binarios, HMAC y CRC-32 {#binary-digests-hmac-and-crc-32}

| Función | Resultado | Notas |
|----------|--------|-------|
| `digest(x, algorithm)` | `bytes` | El resumen como bytes sin procesar, de pgcrypto de PostgreSQL. |
| `hmac(x, key, algorithm)` | `bytes` | El HMAC (RFC 2104) de `x` con `key`, de pgcrypto. |
| `crc32(x)` | `int64` | La suma de verificación CRC-32, de MySQL. El valor va de 0 a 4,294,967,295. |

El `algorithm` puede ser `'md5'`, `'sha1'`, `'sha256'`, `'sha384'` o
`'sha512'`, en mayúsculas o en minúsculas. Otro nombre, como `'sha224'`,
devuelve `CADB0400`. `x` y `key` pueden ser un valor `string` o `bytes`.

```camussql
SELECT digest('abc', 'sha256') = decode(sha256('abc'), 'hex');   -- true
SELECT encode(hmac('what do ya want for nothing?', 'Jefe', 'sha256'), 'hex');
-- 5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843
SELECT crc32('abc');                                              -- 891568578
```

`sha256(x)` devuelve texto hexadecimal. Para obtener los bytes sin procesar, usa
`digest(x, 'sha256')`. Para más información sobre `bytes` y el texto, consulta
[Funciones de bytes](/docs/functions-bytes).

Un HMAC con una clave secreta puede autenticar un mensaje. Un resumen por sí
solo no puede. Consulta [No son para seguridad](#not-for-security).

## Reglas {#rules}

- El hash de un `string` se calcula sobre sus bytes UTF-8. Esto significa que
  los resúmenes de texto coinciden con PostgreSQL y con otras herramientas que
  usan UTF-8.
- El hash de un valor `bytes` se calcula sobre sus bytes sin procesar.
- `NULL` da `NULL`.
- Otro tipo devuelve `CADB0400 InvalidInput`. Para calcular el hash de un
  número, primero haz un cast a cadena: `md5(x::text)`.
- Las funciones son deterministas. Puedes usarlas en `WHERE` y en restricciones
  `CHECK`. El valor por defecto de una columna puede usarlas con argumentos
  constantes. La [caché de resultados de consultas](/docs/query-result-cache)
  puede guardar sus resultados.

## Diferencias con PostgreSQL {#differences-from-postgresql}

`md5` devuelve el mismo texto que en PostgreSQL. En PostgreSQL, `sha1`, `sha256`
y `sha512` devuelven `bytea`. En CamusDB, devuelven texto hexadecimal, igual que
`encode(sha256(x), 'hex')` de PostgreSQL. pgcrypto también admite `sha224`, pero
CamusDB no.

Un resumen es el mismo en las dos bases de datos si la entrada es la misma. Por
ejemplo, `md5(random()::text)` es diferente. Los valores y el formato de texto
de `random()` son diferentes.

## Build del navegador {#browser-build}

.NET en WebAssembly no incluye MD5. El build del motor para el navegador, que se
usa en el [Playground del navegador](/docs/browser-playground), calcula las
variantes MD5 de estas funciones con una implementación aparte. Los resultados
son los mismos.

## No son para seguridad {#not-for-security}

MD5 y SHA-1 tienen ataques de colisión conocidos. Ten en cuenta que estas
funciones no son hashes de contraseñas: no usan salt ni factor de trabajo.
Úsalas para sumas de verificación y detección de cambios.
