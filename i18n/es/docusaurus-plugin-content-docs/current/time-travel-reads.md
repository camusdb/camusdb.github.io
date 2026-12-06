---
sidebar_position: 2.6
description: "Consulta los datos de CamusDB como estaban en un momento pasado con AS OF SYSTEM TIME. Investiga incidentes, comprueba reportes o encuentra lo que sobrescribió una escritura accidental."
translation_source: c87afd370c92de4abd23248ae84b2bd3f72daa62
---

# Lecturas históricas

`AS OF SYSTEM TIME` lee tus datos como estaban en un momento pasado. La consulta
es un `SELECT` normal de solo lectura que lee un snapshot pasado con commit
confirmado en lugar del más reciente.

Puedes usarlo después de un cambio para ver el estado anterior. Por ejemplo,
puedes investigar un incidente, o encontrar los valores que sobrescribió una
actualización accidental. Por defecto, puedes leer hasta una hora hacia atrás.

## Ejemplo rápido {#quick-example}

```camussql
SELECT *
FROM leaderboard AS OF SYSTEM TIME '-10s';

SELECT *
FROM accounts AS OF SYSTEM TIME '2026-07-19T20:00:00Z'
WHERE id = 9910;
```

La primera consulta lee `leaderboard` como estaba hace diez segundos. La segunda
lee `accounts` en un timestamp UTC absoluto.

### Lee una fila como estaba antes de una actualización {#read-a-row-as-it-was-before-an-update}

Crea una cuenta y anota la hora actual.

```camussql
CREATE TABLE accounts (
  id INT64 PRIMARY KEY,
  owner STRING NOT NULL,
  balance INT64 NOT NULL
);

INSERT INTO accounts (id, owner, balance) VALUES (9910, 'alice', 500);

SELECT now() AS before_update;
```

```text
┌──────────────────────────────┐
│ before_update                │
├──────────────────────────────┤
│ 2026-11-18T21:48:25.8985000Z │
└──────────────────────────────┘
1 rows in set (00:00:00.0034120)
```

Cambia el saldo. Una lectura normal devuelve el valor nuevo.

```camussql
UPDATE accounts SET balance = 0 WHERE id = 9910;

SELECT * FROM accounts WHERE id = 9910;
```

```text
┌──────┬───────┬─────────┐
│ id   │ owner │ balance │
├──────┼───────┼─────────┤
│ 9910 │ alice │ 0       │
└──────┴───────┴─────────┘
1 rows in set (00:00:00.0039723)
```

Lee la fila en la hora anotada. Usa el valor que devolvió tu `SELECT now()`.

```camussql
SELECT *
FROM accounts AS OF SYSTEM TIME '2026-11-18T21:48:25.8985000Z'
WHERE id = 9910;
```

```text
┌──────┬───────┬─────────┐
│ id   │ owner │ balance │
├──────┼───────┼─────────┤
│ 9910 │ alice │ 500     │
└──────┴───────┴─────────┘
1 rows in set (00:00:00.0060748)
```

La lectura histórica (*time travel*) devuelve el saldo que sobrescribió la
actualización.

## Sintaxis {#syntax}

Escribe `AS OF SYSTEM TIME` después de la cláusula `FROM` y antes de las otras
cláusulas.

```camussql
SELECT score
FROM leaderboard AS OF SYSTEM TIME '-1m'
WHERE score > 5
ORDER BY score DESC
LIMIT 10;
```

En una consulta con un join, escribe la cláusula después de la última tabla del
join.

```camussql
SELECT c.name, o.total
FROM customers c
JOIN orders o ON o.customer_id = c.id
AS OF SYSTEM TIME '-5m'
WHERE o.total > 100;
```

La cláusula se aplica a toda la sentencia. Las subconsultas y las CTE leen el
mismo snapshot que la consulta exterior.

Escribe la cláusula una sola vez, en la consulta exterior. Una cláusula en una
subconsulta o en el cuerpo de una CTE devuelve `CADB0409`. En una operación de
conjuntos como `UNION`, una cláusula en un operando devuelve el mismo error.
Para leer una operación de conjuntos en un momento pasado, ponla en una tabla
derivada.

```camussql
SELECT *
FROM (
  SELECT id FROM orders
  UNION
  SELECT order_id FROM refunds
) AS ids AS OF SYSTEM TIME '-10m';
```

## Valores de timestamp {#timestamp-values}

Puedes especificar una hora fija o una hora relativa a la sentencia.

| Forma | Ejemplo | Significado |
| --- | --- | --- |
| Desplazamiento relativo | `'-10s'`, `'-500ms'`, `'-2m'`, `'-1h'`, `'-1d'` | Ese tiempo hacia el pasado, desde el inicio de la sentencia. Las unidades son `ms`, `s`, `m`, `h` y `d`. |
| Timestamp absoluto | `'2026-07-19 20:00:00+00:00'`, `'2026-07-19T20:00:00Z'` | Ese momento. Si el valor no incluye una zona horaria, se lee como UTC. |
| Milisegundos de época | `1721420000000` | Esa hora Unix, en milisegundos. |
| Parámetro | `@ts` | Una cadena, un entero (milisegundos de época) o un valor de fecha y hora vinculado. |

Un desplazamiento relativo debe ser negativo.

## Consistencia {#consistency}

CamusDB guarda varias versiones con commit confirmado de cada fila, llamadas
[revisiones](/docs/concepts#mvcc). Para cada fila, una lectura histórica ve la
revisión más reciente que hizo commit en la hora pedida o antes. Una escritura
que hizo commit después de esa hora no es visible para la lectura histórica.

```mermaid
flowchart LR
    V1["Versión 1<br/>commit en t1"] --> V2["Versión 2<br/>commit en t2"] --> V3["Versión 3<br/>commit en t3"]
    H["AS OF SYSTEM TIME<br/>entre t2 y t3"] -.->|ve| V2
    N[SELECT normal] -.->|ve| V3
```

Esto significa que la sentencia ve un solo snapshot consistente. Una lectura
histórica no toma locks, y no bloquea las escrituras.

Las horas de commit vienen del reloj del clúster. Para más información, consulta
[Transacciones distribuidas y HLC](/docs/distributed-transactions).

## Copia datos históricos {#copy-historical-data}

`INSERT INTO ... SELECT` y `CREATE TABLE ... AS SELECT` pueden leer su origen en
un momento pasado. Pon la cláusula en la consulta de origen exterior. Una
cláusula en una subconsulta de cualquiera de las dos sentencias devuelve
`CADB0409`, igual que en una subconsulta de un `INSERT`, un `UPDATE` o un
`DELETE` normal.

```camussql
CREATE TABLE orders_before_incident AS
SELECT customer, total
FROM orders AS OF SYSTEM TIME '-2h';

INSERT INTO orders (id, customer, total)
SELECT gen_id(), customer, total
FROM orders AS OF SYSTEM TIME '-2h'
WHERE customer = 'acme';
```

El origen lee el snapshot pasado, y las filas se escriben en el estado actual de
la base de datos. Puedes usar esto para restaurar filas después de una
actualización o un borrado accidental. No necesitas un backup. Estas sentencias
también se pueden ejecutar en una transacción explícita.

Para más información, incluida la advertencia para una copia que no inserta
ninguna fila, consulta [Copiar resultados de consultas](/docs/insert-select-and-ctas).

Para restaurar una tabla o una base de datos eliminada, usa
[Recuperar objetos eliminados](/docs/recover-dropped-objects).

## Limitaciones {#restrictions}

- Un `SELECT` histórico se debe ejecutar en modo autocommit. En una transacción
  explícita, devuelve `CADB0409`. Después, la transacción hace rollback. Sin
  embargo, una copia con `INSERT INTO ... SELECT` está permitida.
- En las escrituras, la cláusula se admite en la consulta de origen exterior de
  `INSERT ... SELECT` y de `CREATE TABLE ... AS SELECT`. Ponerla en una
  subconsulta de una escritura devuelve `CADB0409`.
- La hora debe estar en el pasado y ser posterior a la época Unix.

## Hasta dónde puedes leer {#how-far-back-you-can-read}

Las revisiones antiguas se eliminan en segundo plano. Una lectura histórica solo
puede usar las revisiones que quedan. Dos claves de `config.yml` bajo `kahuna:`
controlan durante cuánto tiempo se conservan las revisiones.

| Clave | Valor por defecto | Significado |
| --- | --- | --- |
| `persistent_revision_retention_age_seconds` | El valor de `pitr_window_seconds` (`3600`) | Las revisiones más antiguas que esta edad se pueden eliminar. `0` desactiva la eliminación por edad. |
| `persistent_revision_retention_count` | `0` | El número máximo de revisiones de cada fila. `0` significa sin límite. |

Para leer más atrás, aumenta la edad de retención. Un valor menor que
`pitr_window_seconds` impide el arranque. Más historial usa más disco. Con la
retención por edad desactivada, el historial de una tabla muy usada crece
mientras exista la tabla.

Una fila que no cambió durante más tiempo que la edad de retención se puede leer
en cualquier punto de la ventana. Se conserva la revisión más reciente anterior
a la ventana.

Si una lectura necesita revisiones que se eliminaron, devuelve
`CADB0847 SnapshotTooOld`. No devuelve un resultado parcial. Ten en cuenta que
una lectura más antigua que la edad de retención puede tener éxito si las
revisiones antiguas todavía no se eliminaron. Un reintento en la misma hora
volverá a fallar. Lee en una hora más reciente.

## Tablas truncadas {#truncated-tables}

Una lectura histórica de una tabla que se truncó después de la hora pedida
devuelve `CADB0537` `SnapshotPrecedesContentsGeneration`. Para leer las filas
anteriores, recupéralas con `RELINK` y lee la tabla recuperada. Para más
información, consulta [TRUNCATE TABLE](/docs/truncate-table#time-travel).

## Ramas de base de datos {#branch-databases}

Desde una rama se puede leer un snapshot en el momento del fork de la rama o
posterior. Un snapshot anterior devuelve `CADB0850 SnapshotPrecedesBranchFork`.
La misma regla se aplica al origen de `INSERT ... SELECT` y de
`CREATE TABLE ... AS SELECT`. Para leer el estado anterior, ejecuta la consulta
en la base de datos de origen que lista `SHOW ANCESTORS FROM <branch>`. Para más
información, consulta
[Ramas de base de datos](/docs/database-branching#read-a-branch-at-an-earlier-time).

## Errores {#errors}

| Error | Causa | Qué hacer |
| --- | --- | --- |
| `CADB0409 InvalidAsOfSystemTime` | Un valor mal formado como `'-10x'`, un desplazamiento positivo como `'+10s'`, una hora futura, una hora igual o anterior a la época Unix, un parámetro sin vincular o una cláusula en una transacción explícita. | Corrige el valor, o ejecuta la lectura en modo autocommit. |
| `CADB0847 SnapshotTooOld` | Las revisiones de esa hora se eliminaron. | Lee en una hora más reciente, o aumenta la retención para las lecturas futuras. |
| `CADB0537 SnapshotPrecedesContentsGeneration` | La tabla se truncó después de esa hora. | Recupera las filas anteriores con `RELINK`. |
| `CADB0850 SnapshotPrecedesBranchFork` | El snapshot es anterior al fork de la rama. | Ejecuta la consulta en la base de datos de origen. |

Para más información, consulta [Códigos de error](/docs/error-codes).
