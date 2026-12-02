---
sidebar_position: 3
description: "CamusDB usa el aislamiento Serializable por defecto. Las transacciones que hacen commit tienen el mismo efecto que si se ejecutaran una por una, y esto protege saldos, inventario y reservas."
translation_source: c9febe2cfc9ee3b123b3d1ec1f1c0db232535f37
---

# Transacciones y aislamiento

Las transacciones te permiten actualizar datos relacionados en conjunto, y evitan
que las solicitudes concurrentes rompan las reglas de tu aplicación. CamusDB usa
el aislamiento Serializable por defecto: las transacciones que hacen commit
tienen el mismo efecto que si se ejecutaran una por una. Esto ayuda a proteger
datos como los saldos de las cuentas y los niveles de inventario cuando varios
clientes los cambian al mismo tiempo.

Una sentencia fuera de `BEGIN` y `COMMIT` hace commit por sí sola. Esto se llama
autocommit. Usa una transacción explícita cuando varias sentencias deben tener
éxito o fallar juntas. En esta transferencia, las dos actualizaciones hacen
commit, o ninguna lo hace.

```camussql
BEGIN;
UPDATE accounts SET balance = balance - 100 WHERE id = @from;
UPDATE accounts SET balance = balance + 100 WHERE id = @to;
COMMIT;
```

Usa `ROLLBACK` para descartar los cambios. Para más sintaxis, consulta
[Transacciones en SQL](/docs/sql-transactions).

## Niveles de aislamiento {#isolation-levels}

El aislamiento controla lo que ve una transacción cuando otros clientes cambian
datos.

| Nivel | Cuándo usarlo | Comportamiento |
| --- | --- | --- |
| `SERIALIZABLE` (por defecto) | Decisiones que deben seguir siendo correctas a lo largo de varias lecturas y escrituras | Evita anomalías como el write skew y las actualizaciones perdidas. Una transacción que entra en conflicto se debe reintentar. |
| `READ COMMITTED` | Trabajo que tolera cambios entre sentencias | Evita las lecturas sucias y detecta las escrituras en conflicto. No protege una decisión que se tomó a partir de una lectura anterior. |

Por ejemplo, dos retiros leen un saldo de 150 y deciden retirar 100. En una
transacción serializable, solo uno de ellos puede hacer commit. Con el locking
por defecto, cada transacción tiene un lock de lectura sobre el saldo. La
primera que escribe recibe un conflicto (`CADB0502`) y debe reintentar desde
`BEGIN`, incluida la comprobación de fondos.

```mermaid
sequenceDiagram
    participant A as Retiro A
    participant DB as CamusDB
    participant B as Retiro B
    A->>DB: Lee el saldo
    DB-->>A: 150
    B->>DB: Lee el saldo
    DB-->>B: 150
    A->>DB: Retira 100
    DB-->>A: Conflicto con el lock de lectura de B, reintenta desde BEGIN
    B->>DB: Retira 100 y hace commit
    DB-->>B: Commit confirmado
    Note over A: El reintento lee 50 y rechaza el retiro
```

Para usar otro nivel, ejecuta `SET TRANSACTION` como la primera sentencia
después de `BEGIN`.

```camussql
BEGIN;
SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
```

Después de una lectura o una escritura, `SET TRANSACTION` devuelve `CADB0400`.

## Modos de solo lectura y de lectura y escritura {#read-only-and-read-write-modes}

Una **transacción serializable de solo lectura** le da a un reporte una vista
consistente de los datos a lo largo de varias consultas.

```camussql
BEGIN;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE READ ONLY;
SELECT SUM(balance) FROM accounts;
SELECT COUNT(*) FROM accounts;
COMMIT;
```

Todas las consultas leen un solo snapshot, que se toma cuando se ejecuta
`SET TRANSACTION`. Una transacción que inicias como de solo lectura desde el
cliente lo toma cuando se inicia. Los commits posteriores a ese momento no son
visibles para la transacción, y sus lecturas no toman locks. Puedes conservar
ese snapshot entre solicitudes si reanudas el mismo ID de transacción.

Una sentencia que cambia datos o el esquema en una transacción de solo lectura
devuelve `CADB0849` (`ReadOnlyTransaction`).
Para más información, consulta [Transacciones de solo lectura](/docs/sql-transactions#read-only-transactions).

Usa una **transacción serializable de lectura y escritura** cuando una escritura
posterior depende de una lectura anterior. Las filas que lees y los rangos en los
que haces un scan quedan protegidos. Esto incluye la protección contra filas
nuevas que coinciden con tu consulta (fantasmas). El trabajo en conflicto puede
esperar, o puede devolver un error reintentable.

Un `SELECT` en autocommit lee un solo snapshot en cualquiera de los dos niveles
de aislamiento. No protege una escritura en una solicitud posterior.

### Snapshots y límites de Read Committed {#read-committed-snapshots-and-limits}

En una transacción Read Committed explícita y pesimista, cada `SELECT` lee un
snapshot de los datos con commit confirmado, que se toma cuando se inicia esa
sentencia. También ve las escrituras anteriores de la transacción. El snapshot
cubre la consulta completa, incluidos los joins y las lecturas entre
particiones. La siguiente sentencia recibe un snapshot nuevo, y puede ver los
commits de otras transacciones.

Estas lecturas no toman locks sobre los rangos de su scan, y no protegen una
decisión posterior que depende de ellas. Usa Serializable cuando la corrección
depende de que varias sentencias vean datos compatibles.

Las escrituras de Read Committed también usan un snapshot para encontrar sus
filas candidatas. Después, un `UPDATE` o un `DELETE` toma un lock sobre cada
fila candidata y lee su valor más reciente. Vuelve a comprobar la condición
`WHERE`, y omite una fila que se eliminó o que ya no coincide. Las
comprobaciones de unicidad y de claves foráneas también usan los valores más
recientes.

Por ejemplo, `UPDATE accounts SET balance = balance + 1 WHERE id = @id` suma al
saldo más reciente, sobre el que tiene el lock. Si primero lees el saldo y
escribes un valor calculado en otra sentencia, no recibes la misma protección.

En una transacción optimista, las lecturas usan los valores más recientes con
commit confirmado, y se validan en el commit. Consulta
[Estrategia de locking](#pessimistic-and-optimistic-locking).

## Maneja los conflictos y los límites {#handle-conflicts-and-limits}

Un conflicto puede abortar una transacción aunque su SQL sea válido. Reintenta
la unidad de trabajo desde `BEGIN`, incluidas sus lecturas y las comprobaciones
de la aplicación. CamusDB no vuelve a ejecutar automáticamente una transacción
explícita de varias sentencias.

Una sentencia que falla [aborta su transacción explícita](/docs/sql-transactions#failed-statements).
No puedes hacer commit de sus escrituras anteriores. Haz rollback y vuelve a
empezar.

Usa los códigos de error reintentables y los helpers de los drivers que se
describen en [Reintentos y conflictos](/docs/serializable-retries). Mantén las
transacciones cortas para reducir la contención. Una transacción que supera su
[límite de mutaciones](/docs/transaction-limits) necesita un batch más pequeño.
Si reintentas el mismo batch, volverá a fallar.

Una lectura de snapshot puede esperar poco tiempo a un commit que está en curso.
Si esa espera no termina dentro de su presupuesto, la sentencia devuelve el
error reintentable `CADB0504`.

## Lecturas explícitas que toman locks sobre filas {#explicit-row-locking-reads}

Usa [SELECT FOR UPDATE](/docs/sql-queries#for-update) para tomar un lock sobre
las filas antes de cambiarlas en la misma transacción explícita. Los locks duran
hasta el commit o el rollback. `FOR UPDATE` necesita locking pesimista. En una
transacción optimista o de solo lectura, devuelve `CADB0400`.

- `NOWAIT` hace que la sentencia falle cuando otra transacción tiene un lock
  sobre la fila.
- `SKIP LOCKED` omite las filas que tienen un lock. Es útil para workers que
  toman trabajos de una cola. Solo funciona en Read Committed, y en
  Serializable devuelve `CADB0533`.

Un `FOR UPDATE` en autocommit libera sus locks cuando la sentencia hace commit.
Esto significa que no puede proteger una solicitud posterior.

### Esperas por locks de fila {#row-lock-waits}

En cualquiera de los dos niveles de aislamiento, una escritura pesimista o un
`FOR UPDATE` simple puede esperar a que se libere el lock de una fila. Una
transacción puede esperar si es más antigua que la que tiene el lock, o si
todavía no tomó ningún lock ni preparó ninguna escritura. Una transacción más
nueva que ya tiene un lock o una escritura preparada devuelve `CADB0502` de
inmediato. Un lock de un `FOR UPDATE` anterior cuenta aunque la fila no haya
cambiado.

La edad de una transacción empieza con su primera lectura o escritura. Una
transacción que ejecutó `BEGIN` primero puede ser la más nueva. En Serializable,
un `UPDATE` toma un lock sobre la fila para su lectura antes de tomarlo para la
escritura. Esto significa que un `UPDATE` puede devolver `CADB0502` de inmediato
cuando una transacción más antigua leyó la fila, aunque el `UPDATE` sea la
primera sentencia de su transacción.

Si la transacción que tiene el lock hace commit o rollback a tiempo, la
sentencia que espera puede tomar el lock y continuar. Si la espera llega a
`lock_wait_deadline_ms` (500 ms por defecto), la sentencia devuelve `CADB0502`.
Reintenta una transacción explícita desde `BEGIN`.

Una escritura en un rango en el que otra transacción Serializable hizo un scan
espera el lock de ese scan. Esta espera no sigue el orden por edad. Si llega a
`lock_wait_deadline_ms`, la escritura devuelve el error reintentable
`CADB0504`. Cuando dos transacciones hacen un scan de las mismas filas y después
escriben, como en el write skew, falla la que empieza a esperar primero, sin
importar su edad.

El servidor puede reintentar una escritura en autocommit hasta un total de cinco
intentos. Cada intento tiene su propio presupuesto de espera por locks.

## Estrategia de locking {#pessimistic-and-optimistic-locking}

El locking pesimista es el valor por defecto. Toma locks antes de cambiar datos.
El locking optimista busca conflictos en el commit.

```camussql
BEGIN;
SET TRANSACTION LOCKING OPTIMISTIC;
```

`SET TRANSACTION LOCKING` también debe ser la primera sentencia. La estrategia y
el nivel de aislamiento son decisiones separadas, y cada combinación protege
lecturas diferentes.

| Combinación | Protección contra conflictos |
| --- | --- |
| Serializable + pesimista | Los locks protegen las filas y los rangos que la transacción lee o escribe. |
| Serializable + optimista | Las lecturas de una sola clave se validan en el commit. Los scans toman locks de rango. |
| Read Committed + optimista | Las filas que leyó la transacción se validan en el commit. No toma locks y no protege contra fantasmas. |

Conserva el valor por defecto, salvo que tengas un motivo para cambiarlo. Para
más información, consulta
[Funcionamiento interno de las transacciones y los locks](/docs/transactions-locking-internals).

En una transacción Serializable optimista, una lectura que entra en conflicto
también puede fallar antes del commit. Para tomar locks compartidos en las
lecturas de una sola clave, define `serializable_optimistic_point_locks` como
`true`. Es `false` por defecto.

Una lectura optimista de una fila espera hasta `optimistic_intent_wait_ms` (por
defecto `100`) la escritura sin commit de otra transacción. Esto permite que una
lectura, modificación y escritura use el valor nuevo cuando la otra transacción
hace commit. Después de la espera, la lectura usa el último valor con commit
confirmado, y la transacción puede recibir un conflicto más tarde. `0` desactiva
la espera, y la espera más larga es de `1000` ms. Para más información, consulta
la [referencia de ajustes](/docs/settings-reference).

## Garantías entre nodos {#guarantees-across-nodes}

Una transacción con commit confirmado es atómica y durable, y ninguna
transacción lee datos sin commit. Las escrituras en varias
[particiones](/docs/concepts#partition), o porciones de la base de datos,
también hacen commit de forma atómica. Los niveles de aislamiento funcionan
igual en un nodo y en un clúster. Para más información, consulta
[Transacciones distribuidas](/docs/distributed-transactions).

Para leer tus propias escrituras entre nodos, usa el comportamiento de sesión de
tu driver. Sobre gRPC, el driver de .NET y el conector de TypeScript envían los
tokens causales por ti. Tus consultas no necesitan copiar campos de tokens. El
driver de Python no hace seguimiento de los tokens causales. Consulta sus
[límites actuales](/docs/python-driver#current-limits).

Para pasar tokens causales desde tu propio cliente, consulta las referencias de
[HTTP](/docs/http-api#explicit-transactions) y de
[gRPC](/docs/grpc-api#causal-tokens).

Los timestamps de las transacciones ordenan el trabajo de forma lógica. No
garantizan un orden respecto a la hora del reloj de pared. Para más información,
consulta [Transacciones distribuidas](/docs/distributed-transactions#how-hlc-timestamps-fit-in).

Un cambio de esquema que entra en conflicto con una transacción abierta puede
hacer que la transacción falle. Esto evita escrituras que usan una estructura de
tabla desactualizada. Consulta [Cambios de esquema distribuidos](/docs/distributed-schema).
