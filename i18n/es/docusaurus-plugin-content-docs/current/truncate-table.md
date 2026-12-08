---
sidebar_position: 2.35
translation_source: 8d3ee7df5bf1a0d28706e809657b33168bbbb2d8
---

# TRUNCATE TABLE

`TRUNCATE` vacía una tabla en un solo paso rápido. Úsalo en lugar de
`DELETE FROM orders WHERE TRUE` para vaciar una tabla grande, como una tabla de
staging entre cargas o una tabla de pruebas entre ejecuciones.

Un `DELETE` quita cada fila y cada entrada de índice. En una tabla grande es
lento, y en una sola transacción supera el
[límite de mutaciones](/docs/transaction-limits). `TRUNCATE` no lee ni elimina
filas, y su costo no depende del tamaño de la tabla.

```camussql
TRUNCATE TABLE orders;
TRUNCATE orders;             -- la palabra clave TABLE es opcional
```

La tabla en sí no cambia. Su nombre, sus columnas, índices, restricciones,
ajustes, comentario y privilegios siguen igual. Solo sus filas se reemplazan por
un conjunto vacío. CamusDB conserva las filas anteriores durante un periodo de
retención, y puedes [recuperarlas](#recovery-of-the-previous-contents).

## Ejemplo rápido {#quick-example}

```camussql
-- Vacía una tabla de cualquier tamaño.
TRUNCATE TABLE orders;

-- Lista el contenido anterior, que CamusDB conserva durante el periodo de retención.
SHOW ORPHAN TABLES;
```

```text
id        | kind             | former_name | dropped_at               | expires_at
1~retired | retired contents | orders      | 2026-11-19T00:19:38.830Z | 2026-11-26T00:19:38.830Z
```

```camussql
-- Recupera el contenido anterior como una tabla nueva.
CREATE TABLE orders_before_truncate RELINK TO '1~retired';
```

## Sintaxis {#syntax}

- Una tabla base. Una lista como `TRUNCATE a, b` devuelve un error de sintaxis.
- Una palabra clave `TABLE` opcional.
- `RESTART IDENTITY` o `CONTINUE IDENTITY`, que es el valor por defecto.
  Consulta [Secuencias de identidad](#identity-sequences).

`CASCADE` no se admite. No puedes vaciar una tabla a la que hace referencia una
clave foránea de otra tabla, aunque esa otra tabla esté vacía. Primero elimina
la tabla hija o la clave foránea. Una clave foránea de una tabla a sí misma no
impide un `TRUNCATE`.

`TRUNCATE` se aplica a las tablas base.

| Destino | Error | Usa en su lugar |
| --- | --- | --- |
| Una tabla a la que hace referencia una clave foránea de otra tabla | `CADB0530` `DependentObjectsExist` | Elimina la tabla hija, o elimina su clave foránea. |
| Una vista materializada | `CADB0525` `ViewNotUpdatable` | `REFRESH MATERIALIZED VIEW ... WITH NO DATA` |
| Una vista | `CADB0525` `ViewNotUpdatable` | Vacía la tabla base de la vista. |
| Una tabla que no existe | `CADB0011` `TableDoesntExist` | Comprueba el nombre de la tabla. |

## Transacciones {#transactions}

`TRUNCATE` hace commit de un cambio de esquema que un `ROLLBACK` no puede
deshacer. En una transacción explícita, el servidor devuelve `CADB0538`
`StatementNotAllowedInTransaction`.

```camussql
BEGIN;
TRUNCATE TABLE orders;   -- CADB0538
ROLLBACK;
```

Primero haz commit o rollback de la transacción, y después ejecuta `TRUNCATE`.

:::caution camus-cli 0.18.4 y versiones anteriores
Estas versiones de `camus-cli` envían `TRUNCATE` fuera de una transacción
abierta. La tabla se vacía de inmediato, y un `ROLLBACK` posterior no restaura
las filas. camus-cli 0.19.0 y las versiones posteriores devuelven `CADB0538`. Si
vaciaste una tabla por error, recupera las filas con
[`RELINK`](#recovery-of-the-previous-contents).
:::

El `TRUNCATE` surte efecto en todos los nodos cuando el cambio de esquema hace
commit. Si falla un paso posterior, CamusDB escribe el fallo en el log y la
sentencia devuelve éxito, porque la tabla ya está vacía.

## Secuencias de identidad {#identity-sequences}

```camussql
TRUNCATE TABLE orders RESTART IDENTITY;
TRUNCATE TABLE orders CONTINUE IDENTITY;
TRUNCATE TABLE orders;                    -- igual que CONTINUE IDENTITY
```

`RESTART IDENTITY` solo reinicia las secuencias que pertenecen a columnas de la
tabla, como las columnas `SERIAL` y `GENERATED ... AS IDENTITY`. Una secuencia
creada con `CREATE SEQUENCE` y usada en el valor por defecto de una columna no
pertenece a la tabla, y `TRUNCATE` no la cambia. Otras tablas pueden usar la
misma secuencia.

Si el reinicio falla después de que la tabla queda vacía, CamusDB lista las
secuencias que no pudo reiniciar. La tabla está vacía, y esas secuencias
continúan desde sus valores actuales. Ejecuta `ALTER SEQUENCE ... RESTART` sobre
esas secuencias para terminar el reinicio.

## Lectores y escritores concurrentes {#concurrent-readers-and-writers}

Antes de cambiar nada, `TRUNCATE` toma un lock exclusivo sobre las filas de la
tabla. El lock hace que el cambio al contenido vacío sea atómico para las
transacciones que usan la tabla.

- Un escritor que escribió una fila en el contenido anterior antes del lock se
  aborta en el commit. No recibe un éxito por una fila que nadie puede leer.
  Esto se aplica a los escritores optimistas y pesimistas.
- Un escritor que llega mientras el lock está tomado espera, o se le pide que
  reintente. Después escribe en el contenido nuevo.
- Un lector que empezó antes del `TRUNCATE` puede terminar sobre su snapshot.
  Una sentencia que empieza después del `TRUNCATE` ve la tabla vacía.

Dos `TRUNCATE` concurrentes de la misma tabla se ejecutan uno después del otro a
través del [líder](/docs/concepts#leader) del esquema, el nodo que aplica los
cambios de esquema del clúster. Cada `TRUNCATE` que tiene éxito crea un conjunto
separado de contenido retirado. Un `TRUNCATE` que pierde la carrera devuelve
`CADB0534` `ConcurrentSchemaChange`. CamusDB no aplicó el `TRUNCATE` que perdió,
y puedes reintentarlo. Para saber cómo reintentar después de un conflicto,
consulta [Transacciones y aislamiento](/docs/serializable-transactions).

## Recupera el contenido anterior {#recovery-of-the-previous-contents}

Un `TRUNCATE` no elimina las filas anteriores. CamusDB las conserva como
contenido retirado hasta que termina el periodo de retención.

```mermaid
stateDiagram-v2
    state "Contenido de orders" as Live
    state "Contenido retirado<br/>(en SHOW ORPHAN TABLES)" as Retired
    state "Leído por una tabla nueva" as Recovered
    state "Liberado" as Gone
    [*] --> Live
    Live --> Retired : TRUNCATE orders
    Retired --> Recovered : CREATE TABLE ... RELINK TO id
    Retired --> Gone : recolector en segundo plano,<br/>después de orphan_retention_ms
```

`DROP TABLE` usa el mismo mecanismo. Consulta
[Recuperar objetos eliminados](/docs/recover-dropped-objects).

```camussql
SHOW ORPHAN TABLES;
```

| Columna | Significado |
| --- | --- |
| `id` | El ID del contenido retirado. `RELINK TO` recibe este valor. |
| `kind` | `retired contents` para un `TRUNCATE`, y `dropped table` para una eliminación. |
| `former_name` | El nombre de la tabla cuando se retiró su contenido. |
| `dropped_at` | Cuándo se retiró el contenido. |
| `expires_at` | Cuándo el recolector en segundo plano puede liberarlo. |

Usa el ID exactamente como aparece en la lista. Los registros nuevos de
`TRUNCATE` tienen el sufijo `~retired`. Los registros escritos por una versión
anterior pueden tener un ID sin sufijo.

Si después eliminas la tabla, un `DROP TABLE` normal agrega un registro separado
para el contenido que había en el momento de la eliminación. Puedes recuperar
cada conjunto de filas por su ID de la lista mientras siga en retención.

Usa `RELINK TO` para recuperar las filas como una tabla nueva.

```camussql
CREATE TABLE orders_before_truncate RELINK TO '1~retired';
```

La tabla nueva recibe un ID nuevo y las filas anteriores. La tabla original no
cambia. Tiene las filas que se escribieron después del `TRUNCATE`.

Después de `orphan_retention_ms` (7 días por defecto), el recolector en segundo
plano elimina las filas retiradas, sus entradas de índice y sus metadatos.
Después de eso, no puedes recuperarlos.

## Lecturas históricas {#time-travel}

Una [lectura histórica (*time travel*)](/docs/time-travel-reads) de una tabla
vaciada, en un snapshot anterior al `TRUNCATE`, devuelve un error.

```camussql
TRUNCATE TABLE orders;
SELECT * FROM orders AS OF SYSTEM TIME '-10s';
```

```text
CADB0537: Cannot read table 'orders' AS OF SYSTEM TIME ...: its contents were
replaced at ..., and the rows it held before that point are no longer reachable
through this table. Read at or after that timestamp, or recover the retired
contents with CREATE TABLE … RELINK TO.
```

El error evita un resultado vacío que parece una respuesta válida para un
momento en el que la tabla tenía filas.

- Un snapshot exactamente en el momento del `TRUNCATE` es válido, y ve la tabla
  vacía.
- Un snapshot posterior al `TRUNCATE` funciona como siempre.
- CamusDB solo registra el último `TRUNCATE`. Después de varios, todos los
  snapshots anteriores al último devuelven el error.
- Las demás tablas no se ven afectadas.

Para leer las filas anteriores, recupéralas con `RELINK` y consulta la tabla
nueva.

## Ramas de base de datos {#branch-databases}

En una [rama de base de datos](/docs/database-branching), las filas de una tabla
combinan los cambios hechos en la rama con las filas heredadas de sus ancestros.

| Acción | Efecto |
| --- | --- |
| Vaciar en una rama | La tabla de la rama queda vacía. Los cambios de la rama y las filas heredadas desaparecen de esa rama. |
| Recuperar en una rama | `RELINK` restaura la vista completa de la rama de antes del `TRUNCATE`, con sus cambios y las filas heredadas, como una tabla nueva. |
| Liberación | La liberación en una rama no elimina las filas de sus ancestros. |
| Vaciar el origen | Un `TRUNCATE` de la tabla de origen después de un fork no cambia la rama. La rama tiene el contenido del momento del fork. |

Un `TRUNCATE` en una rama no elimina nada de inmediato. Los cambios de la rama se
convierten en contenido retirado, y las filas de los ancestros no cambian.

## Vistas dependientes {#a-dependent-view}

Una vista no guarda filas, y lee la tabla vacía de inmediato.

Una vista materializada tiene las filas de su último refresh. Después de un
`TRUNCATE` queda desactualizada, como después de un `INSERT`, un `UPDATE` o un
`DELETE` en su tabla base. Refréscala cuando quieras que coincida.

```camussql
TRUNCATE TABLE orders;
REFRESH MATERIALIZED VIEW orders_by_day;
```

Consulta [Vistas materializadas](/docs/materialized-views).

## Rendimiento {#performance}

El costo de la sentencia no depende del número de filas ni de entradas de
índice. Una tabla con mil millones de filas necesita el mismo trabajo que una
tabla con una fila.

La sentencia espera a los escritores y a que el cambio de esquema surta efecto.

1. Un lock exclusivo sobre las filas de la tabla. El lock espera a los escritores
   en conflicto.
2. El cambio de esquema, que debe hacer commit y replicarse en todos los nodos.
3. Un checkpoint de metadatos. Su costo crece con el número de índices y de
   estructuras de columnas guardadas.

Después del periodo de retención, CamusDB libera las filas anteriores en segundo
plano. Ese trabajo es proporcional al número de filas.

## Estadísticas {#statistics}

Después de un `TRUNCATE`, `SHOW STATISTICS` y el planificador tratan la tabla
como una tabla sin mediciones. Ejecuta `ANALYZE` después de volver a cargar la
tabla. Consulta [SHOW STATISTICS](/docs/show-statistics).

## TTL por fila {#row-level-ttl}

Una tarea de [TTL por fila](/docs/row-level-ttl) (*time to live*) que empezó
antes de un `TRUNCATE` se detiene cuando el `TRUNCATE` hace commit. No elimina
filas del contenido retirado, que puedes recuperar, ni del contenido nuevo.
CamusDB limpia en segundo plano los registros de la tarea detenida.

## Privilegios {#privileges}

`TRUNCATE` necesita los dos privilegios, `DELETE` y `DROP`, sobre la tabla. Los
dos privilegios pueden venir de sentencias `GRANT` separadas.

```camussql
GRANT DELETE ON shop.orders TO alice;
GRANT DROP   ON shop.orders TO alice;
```

También funciona un superusuario, un privilegio sobre toda la base de datos,
como `shop.*`, o un privilegio global. Si quien llama no tiene los dos
privilegios, recibe `CADB0517` `InsufficientPrivilege`. Consulta
[Autenticación y autorización](/docs/sql-authentication).

## Códigos de error {#error-codes}

| Código | Nombre | Cuándo ocurre |
| --- | --- | --- |
| `CADB0011` | `TableDoesntExist` | La tabla no existe. |
| `CADB0517` | `InsufficientPrivilege` | Quien llama no tiene `DELETE` o `DROP` sobre la tabla. |
| `CADB0525` | `ViewNotUpdatable` | El destino es una vista o una vista materializada. |
| `CADB0530` | `DependentObjectsExist` | Una clave foránea de otra tabla hace referencia a la tabla. |
| `CADB0534` | `ConcurrentSchemaChange` | Otro cambio del contenido ganó la carrera. Puedes reintentar. |
| `CADB0537` | `SnapshotPrecedesContentsGeneration` | Una lectura histórica usó un snapshot anterior al último `TRUNCATE`. |
| `CADB0538` | `StatementNotAllowedInTransaction` | `TRUNCATE` se envió en una transacción explícita. |

`CADB0537` y `CADB0538` devuelven HTTP 400 y el código de estado de gRPC
`FAILED_PRECONDITION`. Consulta [Códigos de error](/docs/error-codes).

## Lo que no se admite {#not-supported}

- Varias tablas en una sentencia, como `TRUNCATE a, b, c`.
- `CASCADE`. Primero elimina la tabla hija o la clave foránea.
- Un refresh automático de una vista materializada dependiente. CamusDB tampoco
  invalida la vista.
- Las lecturas históricas de antes del último `TRUNCATE`. Usa `RELINK`.
