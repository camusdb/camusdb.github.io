---
sidebar_position: 1.6
description: "Clona una base de datos de CamusDB en un punto en el tiempo sin copiar filas. Prueba migraciones, reproduce bugs o intenta correcciones de datos sin riesgo para la base de datos de origen."
translation_source: fe4caa518a34723cdb79e61c74bf79984fe7f6ea
---

# Ramas de base de datos

Una rama de base de datos (*database branch*) es un clon aislado de una base de
datos en un punto en el tiempo. Úsala para probar una migración de esquema,
reproducir un bug de producción o intentar una corrección de datos arriesgada
con datos realistas. Tus cambios en la rama no llegan a la base de datos de
origen. Cuando terminas, conservas la rama o la eliminas.

En PostgreSQL, la herramienta más parecida es `CREATE DATABASE ... TEMPLATE`,
que copia todos los archivos de la plantilla. Una rama de CamusDB no copia
ninguna fila cuando la creas.

```camussql
CREATE DATABASE bug_repro BRANCH FROM prod;
USE bug_repro;

-- Esta escritura está solo en bug_repro. prod no cambia.
UPDATE orders SET status = 'refunded' WHERE status = 'paid';
```

La rama empieza con el esquema y los datos del origen en el momento del fork.
Las ramas son copy-on-write: las lecturas de las filas heredadas vienen del
snapshot del origen, y las escrituras y los cambios de esquema van a un overlay
privado de la rama.

- Una base de datos para cada funcionalidad, para el desarrollo y la CI.
- Una prueba de una migración de esquema con datos parecidos a los de
  producción.
- La reproducción de un bug de producción, sin escrituras en producción.
- Un experimento destructivo que descartas.
- Una base de datos aislada para cada desarrollador o cada ejecución de pruebas.

![Diagrama de las ramas de base de datos de CamusDB](/img/database_branching.png)

## Crea una rama {#create-a-branch}

Primero crea la base de datos de origen.

```camussql
CREATE DATABASE prod;
USE prod;

CREATE TABLE orders (
  id OID PRIMARY KEY,
  status STRING,
  total FLOAT64
);
```

Después crea una rama a partir de ella.

```camussql
CREATE DATABASE feature_checkout BRANCH FROM prod;
USE feature_checkout;
```

En un script de preparación que debe poder repetirse sin riesgo, usa
`IF NOT EXISTS`.

```camussql
CREATE DATABASE IF NOT EXISTS feature_checkout BRANCH FROM prod;
```

Sin `IF NOT EXISTS`, un nombre que ya existe devuelve `CADB0012`. El origen debe
existir, y no puede tener un cambio de esquema en curso.

## Qué ve una rama {#what-a-branch-sees}

Una rama lee a través de una cadena.

1. Su overlay privado.
2. La base de datos de origen, en el timestamp del fork.
3. Los ancestros más profundos, si el origen también es una rama.

Ganan los datos más cercanos.

- Después de que cambias una fila en la rama, las lecturas ven la versión de la
  rama.
- Un borrado en la rama oculta la fila heredada.
- Una fila que la rama no cambió se lee del snapshot del origen.

```mermaid
flowchart TD
    R[Lectura de una fila en la rama] --> O{Overlay de la rama}
    O -->|cambiada en la rama| W[Devuelve la versión de la rama]
    O -->|borrada en la rama| H[La fila heredada se oculta]
    O -->|sin cambios| S["Snapshot del origen<br/>en el timestamp del fork"]
    S -.->|el origen también es una rama| A[Ancestros más profundos]
```

```camussql
USE prod;
INSERT INTO orders VALUES (GEN_ID(), 'paid', 120.50);

CREATE DATABASE bug_repro BRANCH FROM prod;
USE bug_repro;

-- Lee las filas de prod en el momento del fork.
SELECT * FROM orders;
```

```text
┌──────────────────────────┬────────┬───────┐
│ id                       │ status │ total │
├──────────────────────────┼────────┼───────┤
│ 6afe1d173bd8878b74cf9bf8 │ paid   │ 120.5 │
└──────────────────────────┴────────┴───────┘
1 rows in set (00:00:00.0146317)
```

```camussql
-- Esta escritura es privada de bug_repro.
UPDATE orders SET status = 'refunded' WHERE status = 'paid';
SELECT * FROM orders;
```

```text
┌──────────────────────────┬──────────┬───────┐
│ id                       │ status   │ total │
├──────────────────────────┼──────────┼───────┤
│ 6afe1d173bd8878b74cf9bf8 │ refunded │ 120.5 │
└──────────────────────────┴──────────┴───────┘
1 rows in set (00:00:00.0047559)
```

```camussql
-- prod no cambia.
USE prod;
SELECT * FROM orders;
```

```text
┌──────────────────────────┬────────┬───────┐
│ id                       │ status │ total │
├──────────────────────────┼────────┼───────┤
│ 6afe1d173bd8878b74cf9bf8 │ paid   │ 120.5 │
└──────────────────────────┴────────┴───────┘
1 rows in set (00:00:00.0003449)
```

La fila es `refunded` en `bug_repro` y `paid` en `prod`.

La rama no ve los cambios que hace la base de datos padre después del fork. La
base de datos padre y las otras ramas no ven los cambios de la rama. Los dos
lados comparten las filas escritas antes del fork, y ninguna de ellas se copia.

```mermaid
flowchart TD
    S["filas de prod escritas<br/>antes del fork"] --> F(("Fork en el<br/>timestamp T"))
    F --> P["escrituras de prod después de T<br/>solo prod las ve"]
    F --> B["escrituras de bug_repro después de T<br/>solo bug_repro las ve"]
    S -.->|"se leen donde están,<br/>en T"| B
```

### Lee una rama en un momento anterior {#read-a-branch-at-an-earlier-time}

Una [lectura histórica (*time travel*)](/docs/time-travel-reads#branch-databases)
en una rama puede pedir el momento del fork o un snapshot posterior. Para un
snapshot anterior, ejecuta la consulta en la base de datos de origen. La primera
fila de `SHOW ANCESTORS FROM <branch>` identifica ese origen y muestra el
timestamp del fork.

## Aislamiento del esquema {#schema-isolation}

Una rama nueva recibe una copia de los metadatos del esquema del origen en el
momento del fork. Después, el DDL en la base de datos padre y el DDL en la rama
no se afectan entre sí. `DROP TABLE` y `DROP INDEX` quitan el objeto del esquema
de la rama. Los datos privados de la rama para ese objeto se purgan en segundo
plano. Las filas heredadas en el origen no cambian.

Esto significa que puedes probar una migración sobre un punto de partida
realista.

```camussql
CREATE DATABASE migration_test BRANCH FROM prod;
USE migration_test;

ALTER TABLE orders ADD COLUMN audit_note STRING;
CREATE INDEX orders_status_idx ON orders (status);
```

Si la migración está mal, elimina la rama y crea una nueva.

Si el origen está refrescando una vista materializada cuando creas la rama, la
rama no hereda ese refresh. Ve el contenido de la vista que estaba publicado en
el timestamp del fork.

## Restricciones y escrituras {#constraints-and-writes}

Una escritura en una rama solo afecta a esa rama. Sin embargo, las restricciones
se aplican a la rama y a sus filas heredadas en conjunto, como si la rama fuera
una copia completa.

- Insertar en la rama un valor de clave primaria o un valor único que ya tiene
  una fila heredada devuelve `CADB0300`. Primero elimina la fila heredada.
- Una comprobación de clave foránea lee las filas de la rama, combinadas con las
  de sus ancestros en el momento del fork. Una fila padre que el origen inserta
  después del fork no satisface una comprobación en la rama, y la comprobación
  devuelve `CADB0304`.

Una rama no puede hacer referencia a una tabla de su base de datos de origen. Si
se está agregando una clave foránea en el origen, una rama nueva devuelve un
error. La rama heredaría una restricción que todavía no está validada.

Una transacción se aplica a una sola base de datos. Puede cambiar `prod` o
`feature_checkout`, pero no las dos.

## Valores grandes en una rama {#large-values-in-a-branch}

Una fila puede apuntar a un valor grande que se guarda fuera de la fila. En una
rama, el valor sigue la regla copy-on-write de la fila.

- Una fila heredada lee sus valores grandes de la base de datos padre, en el
  timestamp del fork.
- Una escritura en la rama guarda los valores grandes nuevos en la rama.
- Una actualización de una columna pequeña puede conservar el puntero heredado,
  y no vuelve a escribir el valor grande.
- Un borrado, o un valor más pequeño, escribe un tombstone para la clave del
  valor en la rama.

`ALTER TABLE ... REWRITE STORAGE` en la base de datos padre escribe versiones
nuevas de las filas. Una rama cuyo fork es anterior a la reescritura lee las
versiones anteriores en el timestamp de su fork. Consulta
[Valores grandes](/docs/storage-layout).

## Truncado en una rama {#truncate-in-a-branch}

Las filas de una tabla en una rama son el overlay de la rama combinado con las
filas de sus ancestros. Esto significa que un [`TRUNCATE`](/docs/truncate-table)
en una rama se aplica a la vista combinada.

| Acción | Efecto |
| --- | --- |
| Truncado en una rama | La tabla de la rama queda vacía: su overlay y sus filas heredadas. Los ancestros no cambian. |
| Recuperación en una rama | La vista combinada de antes del truncado se reconstruye con un nombre de tabla nuevo. |
| Limpieza | La limpieza se limita a la base de datos de la rama. No elimina claves de un ancestro. |
| Truncado del origen | Un truncado del origen después del fork no cambia la rama. La rama conserva el contenido que tenía en el fork. |

Un truncado en una rama no elimina los datos de inmediato. El overlay se
convierte en contenido retirado (*retired contents*), que puedes recuperar.

## Elimina una rama {#drop-a-branch}

Elimina una rama como una base de datos.

```camussql
DROP DATABASE feature_checkout;
```

No puedes eliminar una base de datos que tiene una rama viva. La sentencia
devuelve `CADB0508`. Primero elimina las ramas, desde las hojas hasta la raíz.

```camussql
DROP DATABASE feature_checkout_repro;
DROP DATABASE feature_checkout;
DROP DATABASE prod;
```

Eliminar una rama libera su hold de retención. El hold impide la limpieza de las
versiones anteriores de las filas ([MVCC](/docs/concepts#mvcc)) del origen, que
la rama lee en el momento del fork.

La eliminación de una rama es permanente. `CREATE DATABASE ... RELINK TO` no
puede recuperarla. Las eliminaciones recuperables se aplican a las bases de
datos raíz y a las tablas de las bases de datos raíz. Consulta
[Recuperar objetos eliminados](/docs/recover-dropped-objects).

## Inspecciona las ramas {#inspect-the-branches}

`SHOW BRANCHES` y `SHOW ANCESTORS` muestran las relaciones entre las ramas. Son
sentencias de nivel de servidor, y no necesitan una base de datos actual.

```camussql
SHOW BRANCHES FROM prod;
SHOW ANCESTORS FROM feature_checkout;
```

`SHOW BRANCHES FROM <database>` devuelve todos los descendientes de la base de
datos. Una rama directa tiene profundidad `1`, y una rama de esa rama tiene
profundidad `2`. Las filas se ordenan por profundidad y luego por nombre.

| Columna | Significado |
| --- | --- |
| `database` | El nombre del descendiente. |
| `id` | El ID interno estable del descendiente. |
| `depth` | La distancia desde la base de datos de origen. |
| `parent` | El nombre del padre directo. |
| `fork_timestamp` | El timestamp del clúster ([HLC](/docs/concepts#hlc)) del fork desde el padre. |

`SHOW ANCESTORS FROM <database>` devuelve la cadena de ancestros, desde el padre
directo hasta la raíz. Una base de datos raíz no devuelve filas.

| Columna | Significado |
| --- | --- |
| `database` | El nombre del ancestro. |
| `id` | El ID interno estable del ancestro. |
| `depth` | La distancia desde la base de datos consultada. |
| `fork_timestamp` | El timestamp HLC del fork que está debajo de este ancestro. |

```camussql
CREATE DATABASE prod;
CREATE DATABASE feature_checkout BRANCH FROM prod;
CREATE DATABASE checkout_repro BRANCH FROM feature_checkout;

SHOW BRANCHES FROM prod;
```

```text
┌──────────────────┬─────┬───────┬──────────────────┬─────────────────────────┐
│ database         │ id  │ depth │ parent           │ fork_timestamp          │
├──────────────────┼─────┼───────┼──────────────────┼─────────────────────────┤
│ feature_checkout │ 1Is │ 1     │ prod             │ HLC(1:1795038481890:1)  │
│ checkout_repro   │ 1It │ 2     │ feature_checkout │ HLC(1:1795038481949:17) │
└──────────────────┴─────┴───────┴──────────────────┴─────────────────────────┘
2 rows in set (00:00:00.0237001)
```

```camussql
SHOW ANCESTORS FROM checkout_repro;
```

```text
┌──────────────────┬─────┬───────┬─────────────────────────┐
│ database         │ id  │ depth │ fork_timestamp          │
├──────────────────┼─────┼───────┼─────────────────────────┤
│ feature_checkout │ 1Is │ 1     │ HLC(1:1795038481949:17) │
│ prod             │ 1Ir │ 2     │ HLC(1:1795038481890:1)  │
└──────────────────┴─────┴───────┴─────────────────────────┘
2 rows in set (00:00:00.0014279)
```

La fila de `feature_checkout` tiene el timestamp del fork que creó
`checkout_repro`. Usa estas sentencias para encontrar las ramas hoja antes de
eliminar una base de datos padre, y para ver el snapshot del que depende una
rama.

## Cómo funciona {#how-it-works}

Cada base de datos tiene un ID interno estable. Una rama también registra el ID
de su origen y el timestamp HLC de su fork.

1. Asigna un ID de base de datos nuevo a la rama.
2. Registra los ancestros de la rama.
3. Fija el snapshot del origen para conservar las lecturas heredadas.
4. Copia los metadatos del esquema en el timestamp del fork.
5. Publica la rama como un nombre de base de datos normal.

No se copia ninguna fila ni ninguna entrada de índice. Las lecturas combinan el
overlay de la rama con los snapshots de sus ancestros. Las escrituras, los
borrados y los objetos de esquema nuevos van a la rama.

## Notas para operadores {#operator-notes}

La retención de snapshots es el principal costo operativo. Una rama viva hace
que el origen conserve su historial desde el fork. Esto significa que muchas
ramas de larga vida sobre un origen con mucha actividad pueden retrasar la
limpieza del almacenamiento.

Cada rama viva tiene un hold sobre el snapshot de su base de datos padre, y el
hold se renueva en segundo plano. La renovación lee el registro persistente de
ramas. Esto significa que cualquier nodo puede renovar una rama que creó otro
nodo. Cambiar el nombre de una rama conserva el hold, y eliminarla lo libera.

`branch_snapshot_hold_lease_ms` (por defecto 300,000 ms, 5 minutos) define
cuánto dura un hold entre renovaciones (su [lease](/docs/concepts#lease)).
Consulta la [referencia de ajustes](/docs/settings-reference).

Una interrupción corta de la renovación se puede recuperar mientras el hold
está registrado. Sin embargo, después de que un hold se quita del registro
replicado, el historial heredado ya puede haberse eliminado. Entonces las
lecturas y las escrituras que usan el linaje de la rama devuelven `CADB0539`
`BranchSnapshotProtectionLost` (HTTP 410). Crea la rama otra vez a partir de la
base de datos padre. No confíes en una vista heredada parcial.

En modo clúster, la eliminación de una base de datos padre está protegida con
una barrera (*fence*) contra la creación concurrente de una rama. Si no se puede
tomar la barrera, o su estado es desconocido, la eliminación devuelve un error
reintentable.

Con muchas ramas, deberías vigilar las métricas del snapshot floor de
[Kahuna](/docs/concepts#kahuna), la capa de almacenamiento, en
[`SHOW ENGINE STATS`](/docs/engine-stats). El snapshot floor es el punto más
antiguo del historial que fija un hold.

| Métrica | Significado |
| --- | --- |
| `kahuna.snapshot_floor.live_holds` | El número de snapshot holds vivos. Un aumento constante suele significar que no se eliminan las ramas. |
| `kahuna.snapshot_floor.effective_floor_ms` | El snapshot floor, como un timestamp Unix en milisegundos. |
| `kahuna.snapshot_floor.missing_protected_version_total` | Debe ser `0`. Un valor mayor que cero significa que se eliminó historial protegido. Aparece después de su primer evento. |

Una cadena de ramas profunda también agrega trabajo a las lecturas. Una lectura
puede consultar un nivel por cada ancestro. Deberías preferir ramas de vida
corta para el desarrollo, las pruebas y la depuración.

### Lo que cuesta una eliminación {#what-a-drop-costs}

`DROP DATABASE` purga el overlay privado de la rama en batches limitados, y
responde después de que termina la purga. Un overlay más grande tarda más en
eliminarse. Esto también se aplica a los índices creados sobre filas heredadas.
La purga no está limitada por el límite de mutaciones de una transacción.

Un fallo temporal al leer el registro se reintenta tres veces, y después
devuelve el error reintentable `CADB0504`. Una purga incompleta conserva sus
marcadores de recuperación, y el nodo continúa la purga al arrancar.

## Privilegios en una rama {#privileges-in-a-branch}

Con la [autenticación](/docs/sql-authentication) activada, una rama nueva
empieza sin privilegios de base de datos ni de tabla. Los privilegios están ligados al
ID de la base de datos, y una rama recibe un ID nuevo. Los privilegios globales
(`*.*`) y los superusuarios se aplican a la rama como siempre. Por ejemplo,
estas sentencias crean una rama y le dan acceso a un usuario.

```camussql
CREATE DATABASE feature_checkout BRANCH FROM prod;
GRANT ALL PRIVILEGES ON feature_checkout.* TO dev_user;
```

La rama copia los triggers inline del origen con sus propietarios, y el SQL de
un trigger inline se ejecuta con los privilegios de su propietario. Hasta que el
propietario también tenga un privilegio sobre la rama, una escritura que dispara el
trigger devuelve `CADB0010` para la rama. Para más información, consulta
[Recompilación y propietario de los triggers](/docs/csharp-extensions#trigger-recompilation-and-ownership).

## Límites actuales {#current-limits}

Estas operaciones no están disponibles en las ramas.

- Un merge en la base de datos padre.
- Las transacciones entre dos ramas.
- La compactación o el rebase automáticos de las ramas.
- Un padre nuevo para una rama cuyo padre se eliminó.
- Una profundidad máxima de ramas.

## Códigos de error {#error-codes}

| Código | Nombre | Causa típica |
| --- | --- | --- |
| `CADB0010` | `DatabaseDoesntExist` | La base de datos de origen no existe, o se eliminó mientras se creaba la rama. Con autenticación, quien llama o el propietario de un trigger inline que se disparó no tiene un privilegio sobre la rama. |
| `CADB0012` | `DatabaseAlreadyExists` | El nombre de la rama ya existe, y la sentencia no tiene `IF NOT EXISTS`. |
| `CADB0400` | `InvalidInput` | El origen tiene un cambio de esquema en curso, no se puede tomar el snapshot hold, o falla otra condición previa. |
| `CADB0508` | `DatabaseHasLiveDescendants` | Un `DROP DATABASE` de una base de datos que tiene una rama viva. |
| `CADB0539` | `BranchSnapshotProtectionLost` | Se quitó el snapshot hold de la rama. Las lecturas de los ancestros devuelven este error, en lugar de un resultado que puede estar incompleto. |
| `CADB0850` | `SnapshotPrecedesBranchFork` | El snapshot pedido es anterior al fork de la rama. |

## Páginas relacionadas {#related-pages}

- [Bases de datos](/docs/databases)
- [SQL](/docs/sql)
- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Almacenamiento](/docs/storage)
- [Códigos de error](/docs/error-codes)
