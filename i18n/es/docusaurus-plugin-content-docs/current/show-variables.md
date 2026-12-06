---
sidebar_position: 2.65
translation_source: 0fec641529edcffed9ece10e7127cdf6f33fbd52
---

# SHOW VARIABLES

`SHOW VARIABLES` muestra, desde un prompt de SQL, la configuración que usa un
nodo de CamusDB en ejecución.

La configuración de un nodo viene de varias capas, por ejemplo `config.yml` y
los [ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings).
Esto significa que el texto de `config.yml` no siempre muestra lo que usa el
nodo.

- Comprobar que un cambio tuvo efecto después de editar `config.yml` y
  reiniciar, o después de ejecutar `SET CLUSTER SETTING`.
- Encontrar la capa que definió un valor inesperado.
- Comparar nodos cuando un nodo se comporta distinto de los demás.
- Recopilar la configuración de un nodo para un reporte de errores.

Para el significado y los valores válidos de cada variable, consulta la
[referencia de ajustes](/docs/settings-reference).

```camussql
SHOW VARIABLES;
SHOW VARIABLES LIKE '%cache%';
SHOW VARIABLES LIKE 'ttl_%';
```

La última sentencia lista los ajustes de TTL. El ejemplo muestra cuatro filas.

```text
variable                          value   type   default  source   mutability  scope
────────────────────────────────  ──────  ─────  ───────  ───────  ──────────  ───────
ttl_default_delete_batch_size     100     int    100      default  runtime     cluster
ttl_default_job_cron              @daily  string @daily   default  runtime     cluster
ttl_enabled                       false   bool   true     config   runtime     cluster
ttl_span_lease_ms                 30000   int    30000    default  runtime     cluster
```

## Valores efectivos {#effective-values}

Las filas muestran los valores que usa el nodo después de combinar todas las
capas. `SHOW VARIABLES` no vuelve a leer `config.yml`. Si una variable de
entorno o un flag de la línea de comandos tiene prioridad sobre una clave, la
fila muestra ese valor. Una clave que comentaste en `config.yml` puede tomar
el valor de otra capa o el valor por defecto del nodo.

Algunos valores por defecto dependen del modo del nodo. Por ejemplo, la columna
`default` de `initial_partitions` muestra `1` en modo standalone y `3` en modo
clúster.

Las filas `kahuna.*` muestran los valores que usa el motor de almacenamiento
integrado. Sus valores por defecto pueden depender de otros ajustes. Por
ejemplo, el presupuesto de caché de RocksDB depende de `memory_profile` y de
la memoria de la máquina. Un campo que el motor resuelve al arrancar puede
mostrar `NULL`. Esto también aplica a los campos opcionales que carecen de
valor por defecto.

## Columnas {#columns}

| Columna | Significado |
| --- | --- |
| `variable` | La clave en `snake_case`, tal como la escribes en `config.yml`. Las claves de la sección `kahuna:`, que configura la capa de almacenamiento integrada [Kahuna](/docs/concepts#kahuna), usan nombres con puntos, como `kahuna.wal_sync_writes`. |
| `value` | El valor efectivo. Un campo sin definir aparece como `NULL` de SQL. |
| `type` | `bool`, `int`, `long`, `double`, `string`, `enum`, `duration_ms` o `list`. |
| `default` | El valor que usa el nodo cuando ninguna capa define la variable. |
| `source` | La capa que proporcionó el valor: `default`, `config`, `env`, `cli` o `cluster`. La capa más alta es `cluster`, después `cli`, `env`, `config` y `default`. |
| `mutability` | `runtime`: un valor nuevo se aplica de inmediato. `restart`: el nodo lee el valor cuando arranca. |
| `scope` | `cluster`: todos los nodos deben tener el mismo valor, porque una diferencia cambiaría el comportamiento de las transacciones. `node`: los nodos pueden tener valores distintos, por ejemplo para los tamaños de las cachés locales. |

Cada valor usa el mismo formato que en `config.yml`. Puedes copiar un valor de
la salida al archivo. Los booleanos están en minúsculas, y los números no tienen
separadores ni unidades. Por ejemplo, 64 MiB es `67108864`. Los valores de tipo
enum usan guiones bajos, como `read_committed`. Las duraciones están en
milisegundos.

Las filas se ordenan por nombre con una comparación ordinal. Esto significa que
puedes comparar la salida de dos nodos línea por línea.

Cuando `key_range_sharding` no está definido en el nodo, el nodo usa el modo de
enrutamiento que el clúster registró al crearse. En un clúster creado con
enrutamiento por rangos de claves, la fila muestra `true` con el origen
`cluster`. En un clúster creado con enrutamiento por hash, la fila muestra
`false` con el origen `default`. No puedes cambiar este valor en tiempo de
ejecución. Para más información, consulta
[El modo se fija al crear el clúster](/docs/key-range-sharding#the-mode-is-fixed-when-the-cluster-is-created).

## Patrones de LIKE {#like-patterns}

El patrón opcional busca coincidencias con el nombre de la variable. Usa los
mismos [comodines y escapes](/docs/sql-expression-syntax#like-and-ilike-patterns)
que una consulta. `%` coincide con cualquier secuencia de caracteres, y `_`
coincide con exactamente un carácter. Para buscar un guion bajo literal,
escápalo: `SHOW VARIABLES LIKE 'ttl\_%'`.

La coincidencia distingue entre mayúsculas y minúsculas, como en `SHOW TABLES` y
`SHOW ENGINE STATS`. Todos los nombres de las variables están en minúsculas.
Esto significa que `LIKE 'TTL_%'` no coincide con ninguna fila.

Un patrón que no coincide con ninguna variable no devuelve filas. El patrón
puede ser cualquier literal de cadena, incluida una cadena `E'...'`.

## Secretos y claves que no se listan {#secrets-and-keys-that-arent-listed}

Los secretos se enmascaran. La salida lista `bootstrap_superuser_password`,
`access_token_server_key` y `node_secret`, porque puede que necesites saber si
un secreto está definido. Un secreto definido muestra `********`, y un secreto
sin definir muestra un valor vacío.

`kahuna.backup_mac_key_file` contiene una ruta de archivo, y su valor se muestra
completo.

Se omiten algunos ajustes de despliegue.

- Las claves de despliegue y de topología, como `mode` y los puertos.
- Las rutas de los certificados, como `https_certificate`.
- La sección `diagnostics:`.

Para encontrar el puerto de un nodo, lee el archivo de configuración o el banner
de arranque.

Los valores calculados, como el umbral efectivo de spill, tampoco se listan. Los
ajustes que los producen sí se listan.

## Salida local del nodo {#node-local-output}

`SHOW VARIABLES` describe el nodo que recibe la sentencia. No se envía al
[líder](/docs/concepts#leader).

Los nodos de un clúster pueden tener valores distintos por motivos válidos, como
un `data_dir` distinto, o un `config.yml` viejo en una máquina. Una respuesta
del líder ocultaría estas diferencias. Para comparar la configuración de un
clúster, ejecuta la sentencia en cada nodo. La misma regla se aplica a
[`SHOW ENGINE STATS`](/docs/engine-stats).

## Permisos {#permissions}

Con la autenticación activada, la sentencia requiere un superusuario. Los
secretos se enmascaran. Sin embargo, la salida muestra la configuración de
seguridad completa del nodo, como si se requiere TLS y los rate limits. Los
demás usuarios reciben `CADB0517`, con HTTP 403.

Con la autenticación desactivada, cualquiera que llame puede ejecutar la
sentencia.

## Cambia los ajustes {#change-settings}

`SHOW VARIABLES` es de solo lectura. CamusDB no admite `SET GLOBAL` ni variables
de sesión.

Para cambiar un ajuste `runtime` en todos los nodos, usa
`SET CLUSTER SETTING <name> = <value>`. Para restablecerlo, usa
`RESET CLUSTER SETTING <name>`. Las dos sentencias requieren un superusuario. Un
ajuste `restart` devuelve `CADB0400` con `SET CLUSTER SETTING`. Cámbialo en
`config.yml` y reinicia el nodo. Para más información, consulta
[Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings).

Un cambio en `config.yml` necesita un reinicio. Un ajuste del clúster tiene
prioridad sobre el archivo hasta que lo restableces.

`SET TRANSACTION` no cambia la configuración. Define el aislamiento y el locking
de la transacción actual. Las variables `default_*` se aplican a una transacción
que no define estos valores.

## Consulta también {#see-also}

- [Referencia de ajustes](/docs/settings-reference), para los valores válidos de
  cada variable.
- [Configuración](/docs/configuration), para el formato del archivo y los flags
  de la CLI.
- [Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings),
  para `SET CLUSTER SETTING`.
- [Estadísticas del motor](/docs/engine-stats), para `SHOW ENGINE STATS`, la
  sentencia de las métricas en tiempo de ejecución.
