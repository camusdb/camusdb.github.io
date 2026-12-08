---
sidebar_position: 1.6
description: "Deshaz un DROP TABLE o un DROP DATABASE accidental en CamusDB. Un objeto eliminado se puede recuperar durante un periodo de retención configurable, y RELINK lo trae de vuelta sin una restauración completa."
translation_source: ebf055fa35c6311ff8663b2190af4fe8c518769f
---

# Recuperar objetos eliminados

Puedes deshacer un `DROP TABLE` o un `DROP DATABASE` accidental sin restaurar un
backup. Una base de datos o una tabla eliminada se puede recuperar durante un
periodo de retención configurable, y una sentencia `RELINK` la trae de vuelta.
Esto también ayuda después de un script de limpieza equivocado o de una
migración destructiva. En PostgreSQL o MySQL, tendrías que restaurar un backup.

Una eliminación normal de una base de datos raíz o de una de sus tablas libera
el nombre cuando la eliminación surte efecto. El objeto eliminado se conserva
como objeto huérfano (*orphan*) durante el periodo de retención.

## Flujo de trabajo rápido {#quick-workflow}

Elimina una base de datos y después lista los objetos huérfanos recuperables.

```camussql
DROP DATABASE test;
SHOW ORPHAN DATABASES;
```

```text
┌────┬─────────────┬──────────────────────────┬──────────────────────────┐
│ id │ former_name │ dropped_at               │ expires_at               │
├────┼─────────────┼──────────────────────────┼──────────────────────────┤
│ 2  │ test        │ 2026-11-19T02:37:58.896Z │ 2026-11-26T02:37:58.896Z │
└────┴─────────────┴──────────────────────────┴──────────────────────────┘
```

Las horas están en UTC. Recupera la base de datos con un nombre y después
comprueba sus tablas.

```camussql
CREATE DATABASE test RELINK TO '2';
USE test;
SHOW TABLES;
```

El mismo patrón funciona para una tabla de la base de datos actual.

```camussql
DROP TABLE orders;
SHOW ORPHAN TABLES;
```

```text
┌────┬───────────────┬─────────────┬──────────────────────────┬──────────────────────────┐
│ id │ kind          │ former_name │ dropped_at               │ expires_at               │
├────┼───────────────┼─────────────┼──────────────────────────┼──────────────────────────┤
│ 2  │ dropped table │ orders      │ 2026-11-19T02:37:39.320Z │ 2026-11-26T02:37:39.320Z │
└────┴───────────────┴─────────────┴──────────────────────────┴──────────────────────────┘
```

```camussql
CREATE TABLE orders RELINK TO '2';
```

`RELINK TO` recibe el `id` de `SHOW ORPHAN TABLES` o de `SHOW ORPHAN DATABASES`.
Deberías tratar el ID como una cadena opaca.

## Tipos de tablas huérfanas {#orphan-table-kinds}

La columna `kind` de `SHOW ORPHAN TABLES` muestra uno de dos tipos.

| `kind` | Qué es | ¿`former_name` es una tabla viva? |
| --- | --- | --- |
| `dropped table` | Una tabla que se eliminó. | No. El nombre está libre. |
| `retired contents` | Las filas anteriores de una tabla después de un [`TRUNCATE`](/docs/truncate-table). | La tabla original puede tener filas nuevas o puede haberse eliminado. |

Cuando recuperas `retired contents`, las filas se convierten en una tabla nueva
y separada. La tabla de `former_name` no cambia. Para más información, consulta
[TRUNCATE TABLE](/docs/truncate-table#recovery-of-the-previous-contents).

Todos los objetos huérfanos de base de datos vienen de una base de datos
eliminada. Por esta razón, `SHOW ORPHAN DATABASES` no tiene una columna `kind`.

## Qué hace un DROP normal {#what-a-regular-drop-does}

Una eliminación normal es recuperable.

```camussql
DROP DATABASE sales;
DROP TABLE orders;
```

- Puedes volver a usar el nombre de la base de datos o de la tabla de inmediato.
- `SHOW DATABASES` y `SHOW TABLES` no listan el objeto.
- Las consultas contra el objeto eliminado devuelven un error.
- El objeto huérfano conserva la definición y los datos de la tabla.
- Con `RELINK TO`, puedes recuperar el objeto huérfano con su nombre anterior o
  con otro nombre libre.

```mermaid
stateDiagram-v2
    state "Objeto vivo" as Live
    state "Objeto huérfano (recuperable)" as Orphan
    state "Recuperado con un nombre libre" as Recovered
    state "Eliminado de forma permanente" as Gone
    [*] --> Live
    Live --> Orphan: DROP
    Live --> Gone: DROP ... FORCE
    Orphan --> Recovered: CREATE ... RELINK TO id
    Orphan --> Gone: se elimina después del periodo de retención
```

Los ID de los objetos no se reutilizan. Si eliminas `sales` y después creas una
base de datos nueva llamada `sales`, la base de datos nueva recibe un ID nuevo.
Los datos anteriores todavía se pueden recuperar con su ID de objeto huérfano.

```camussql
DROP DATABASE sales;
CREATE DATABASE sales;

SHOW ORPHAN DATABASES;
CREATE DATABASE sales_before_migration RELINK TO '7';
```

La base de datos nueva sigue en línea mientras recuperas los datos anteriores
con otro nombre.

## Recupera una base de datos {#recover-a-database}

Puedes ejecutar `SHOW ORPHAN DATABASES` desde cualquier conexión. No necesita
una base de datos actual.

Para recuperar la base de datos, créala con cualquier nombre libre y el ID del
objeto huérfano.

```camussql
CREATE DATABASE sales_recovered RELINK TO '7';
USE sales_recovered;
SHOW TABLES;
```

La base de datos recuperada tiene las tablas y los datos que tenía cuando se
eliminó.

## Recupera una tabla {#recover-a-table}

La recuperación de tablas se aplica a la base de datos actual. Selecciona la
base de datos que tenía la tabla y después lista sus tablas huérfanas.

```camussql
USE sales;
SHOW ORPHAN TABLES;
```

Recupera la tabla con cualquier nombre libre.

```camussql
CREATE TABLE orders_recovered RELINK TO 'A0';
SELECT * FROM orders_recovered LIMIT 10;
```

La tabla recuperada tiene las filas, los índices y las restricciones que tenía
cuando se eliminó. Sin embargo, sus claves foráneas no se restauran, porque la
tabla padre pudo cambiar mientras la tabla hija estaba eliminada. Para volver a
agregar una clave foránea, usa `ALTER TABLE ... ADD CONSTRAINT`. Esa sentencia
comprueba las filas recuperadas antes de que se aplique la restricción.

## Eliminación permanente con FORCE {#permanent-drop-with-force}

`FORCE` hace que la eliminación sea permanente.

```camussql
DROP DATABASE staging FORCE;
DROP TABLE scratch FORCE;
DROP DATABASE IF EXISTS old_test FORCE;
DROP TABLE IF EXISTS temp_rows FORCE;
```

Una eliminación forzada omite la retención. El objeto no aparece en la lista de
objetos huérfanos.

`DROP TABLE ... FORCE` quita la tabla del esquema y libera su nombre. Las filas
y las entradas de índice se purgan en segundo plano después de que la
eliminación surte efecto. Si un reinicio o un cambio del líder del esquema
interrumpe la limpieza, la purga continúa después. Esto también se aplica a
`DROP TABLE` en una rama de base de datos. Los objetos huérfanos de
[truncados](/docs/truncate-table) anteriores siguen siendo recuperables durante
su periodo de retención.

En una transacción explícita, la eliminación de la tabla sigue las reglas de los
[cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes).
`DROP DATABASE ... FORCE` espera a que termine su purga.

## Ajustes de retención {#retention-settings}

Dos ajustes controlan durante cuánto tiempo es posible la recuperación.

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `orphan_retention_ms` | `604800000` (siete días) | Cuánto tiempo se puede recuperar un objeto huérfano antes de que se pueda eliminar. Un valor de `0` o menos conserva los objetos huérfanos indefinidamente. |
| `orphan_reclaim_interval_ms` | `300000` (cinco minutos) | Cada cuánto la tarea en segundo plano elimina los objetos huérfanos vencidos. Un valor de `0` o menos desactiva la tarea. |

Los dos son [ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings).
También puedes definirlos en `config.yml`.

```yaml
# Mantén recuperables las bases de datos y las tablas eliminadas durante 30 días.
orphan_retention_ms: 2592000000
orphan_reclaim_interval_ms: 300000
```

La columna `expires_at` muestra cuándo se puede eliminar el objeto huérfano.
Puedes recuperarlo hasta que la tarea en segundo plano lo elimine realmente.

## Usos prácticos {#practical-uses}

- Recupérate de un `DROP DATABASE` o de un `DROP TABLE` accidental.
- Deshaz un script de migración que eliminó la tabla equivocada.
- Trae de vuelta la base de datos anterior después de que un despliegue creó una
  nueva con el mismo nombre.
- Recupera una tabla con un nombre temporal para una auditoría o una
  comparación.
- Haz más segura la limpieza: usa primero un `DROP` normal, y `FORCE` después,
  cuando estés seguro de que nadie necesita los datos.

Las eliminaciones recuperables no reemplazan los backups. Necesitas
[backups](/docs/backup-and-restore) para la recuperación ante desastres, para la
retención a largo plazo y para la pérdida de un clúster o de un volumen de
almacenamiento. Una eliminación recuperable es más rápida mientras los datos
están en el mismo clúster.

## Límites {#limits}

Las eliminaciones recuperables se aplican a las bases de datos raíz y a las
tablas de las bases de datos raíz. Los siguientes objetos no se pueden
recuperar.

- Las columnas eliminadas.
- Las ramas de base de datos eliminadas.
- Las tablas eliminadas en una rama de base de datos.
- Los objetos eliminados con `FORCE`.
- Los objetos huérfanos eliminados después del periodo de retención.

Para más información sobre las ramas, consulta
[Ramas de base de datos](/docs/database-branching).

## Errores {#errors}

| Error | Cuándo ocurre |
| --- | --- |
| `CADB0510` `OrphanNotFound` | `RELINK TO` nombra un ID de objeto huérfano que no existe o que se eliminó. |
| `CADB0012` `DatabaseAlreadyExists` | `CREATE DATABASE ... RELINK TO` nombra una base de datos que ya existe, o un objeto huérfano que ya se recuperó. |
| `CADB0013` `TableAlreadyExists` | `CREATE TABLE ... RELINK TO` nombra una tabla que ya existe, o un objeto huérfano que ya se recuperó. |

## Páginas relacionadas {#related-pages}

- [Bases de datos](/docs/databases)
- [Tablas y columnas](/docs/sql-schema)
- [Inspeccionar la base de datos](/docs/sql-inspection)
- [Configuración](/docs/configuration)
- [Backup y restauración](/docs/backup-and-restore)
- [Códigos de error](/docs/error-codes)
