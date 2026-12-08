---
sidebar_position: 3.05
translation_source: 6d2f0b9b337643a477c6587c1aa786633c348eaf
---

# Prioridad de las transacciones

La prioridad de las transacciones permite que el trabajo importante empiece
primero cuando un nodo está sobrecargado. Por ejemplo, las transacciones de
checkout pueden empezar antes que un trabajo de limpieza masiva.

La funcionalidad está desactivada por defecto. Solo tiene efecto después de que
defines un límite de sesiones de coordinador concurrentes (una sesión de
coordinador hace seguimiento de una transacción hasta que termina). Este límite
es la compuerta de admisión. Cuando el nodo está en el límite, una transacción
nueva espera en una cola antes de empezar. La prioridad de cada transacción
siempre se registra, pero ninguna transacción espera mientras no definas
`kahuna.max_concurrent_sessions`. Lee [Activa la compuerta](#turn-the-gate-on)
antes de definirlo.

## Qué cambia la prioridad {#what-priority-changes}

La prioridad decide qué transacción de la cola empieza a continuación cuando el
nodo está en su límite. Esto significa que:

- La prioridad cambia el momento en que empieza una transacción. Después de
  empezar, una transacción compite por recursos y locks como todas las demás
  transacciones.
- La prioridad no cambia los conflictos de locks. Una transacción `Background`
  con un lock exclusivo bloquea a una transacción `Critical`. El aislamiento y
  el [commit en dos fases](/docs/concepts#two-phase-commit) no cambian.
- La prioridad se aplica por nodo. Cada nodo ordena el trabajo que recibe. No
  hay un orden para todo el clúster.

Para reducir los recursos que usa el trabajo en segundo plano, usa un rate
limit. Para más información, consulta
[Limita el trabajo en segundo plano con rate limits](#limit-background-work-with-rate-limits).

## Niveles de prioridad {#priority-levels}

| Prioridad | Úsala para |
|---|---|
| `Background` | Trabajo masivo que puede esperar. Cede el paso a todo el resto del trabajo. |
| `Low` | Trabajo por debajo del tráfico habitual que necesita una latencia razonable. |
| `Normal` | El valor por defecto. |
| `High` | Trabajo sensible a la latencia que debe empezar antes que el tráfico habitual. |
| `Critical` | Trabajo que no debe esperar. |

No marques el tráfico habitual de la aplicación como `Critical`. Si todo el
trabajo es crítico, el orden no tiene efecto. `Critical` también puede usar los
slots reservados, y demasiado trabajo `Critical` agota la reserva.

## Define una prioridad {#set-a-priority}

En SQL, `SET TRANSACTION PRIORITY` debe ir primero en la transacción, antes de
cualquier sentencia de datos:

```camussql
BEGIN;
SET TRANSACTION PRIORITY BACKGROUND;
DELETE FROM events WHERE created_at < '2026-01-01';
COMMIT;
```

Los valores son `BACKGROUND`, `LOW`, `NORMAL`, `HIGH` y `CRITICAL`, en
mayúsculas o en minúsculas. Puedes combinar la sentencia con
`SET TRANSACTION LOCKING` y `SET TRANSACTION ISOLATION LEVEL`, en cualquier
orden, antes de la primera sentencia de datos. Después de una sentencia de
datos, `SET TRANSACTION PRIORITY` devuelve `CADB0400`.

Un cliente que usa directamente la
[API HTTP](/docs/http-api#explicit-transactions) o la
[API gRPC](/docs/grpc-api#transactions) también puede definir una prioridad en
cada solicitud.

El valor por defecto del servidor es `default_transaction_priority` en
`config.yml`:

```yml
default_transaction_priority: normal   # background | low | normal | high | critical
```

También puedes cambiar el valor por defecto en un clúster en ejecución. El valor
nuevo se aplica en todos los nodos a las transacciones que empiezan después del
cambio:

```camussql
SET CLUSTER SETTING default_transaction_priority = low;
```

El orden de precedencia es `SET TRANSACTION PRIORITY`, después el campo de la
solicitud y después `default_transaction_priority`.

## Activa la compuerta {#turn-the-gate-on}

Los ajustes de la compuerta están bajo `kahuna:` en `config.yml`. Se leen al
iniciar, y un cambio necesita un reinicio. `SET CLUSTER SETTING` no acepta
claves `kahuna.*`.

```yml
kahuna:
  max_concurrent_sessions: 64             # 0 (por defecto) = sin compuerta
  transaction_priority_reserved_slots: 2  # slots que solo pueden usar High y Critical
  transaction_priority_aging_threshold: 1000
  transaction_priority_max_queued: 4096
```

### Define el límite de sesiones {#set-the-session-limit}

Se abre una sesión de coordinador para cada transacción, incluidas las
transacciones internas de CamusDB, como las escrituras del catálogo y el
backfill de índices. Esto significa que `max_concurrent_sessions` limita todo
el trabajo concurrente del motor en el nodo.

Un límite por debajo de tu concurrencia habitual hace que un nodo sano ponga
trabajo en cola, y agrega latencia sin ningún beneficio. Deberías definir el
límite en la concurrencia que observas cuando el nodo está sano, o por encima de
ella. La compuerta es para la carga excedente.

### Reserva slots para el trabajo interno {#reserve-slots-for-internal-work}

El trabajo interno usa el mismo límite. Cuando defines un límite, deberías
definir `transaction_priority_reserved_slots` como 1 o más. Sin una reserva, una
avalancha de tráfico de usuarios puede retrasar un checkpoint del esquema.

Una reserva de 1 o 2 suele ser suficiente. Los slots reservados no están
disponibles para el tráfico habitual, y una reserva grande hace más lento tu
workload habitual. Si la reserva es igual o mayor que el límite, el nodo no
inicia.

### El envejecimiento limita la inanición {#aging-limits-starvation}

La prioridad efectiva de una transacción en espera sube un nivel por cada
`transaction_priority_aging_threshold` milisegundos de espera. Esto significa
que el trabajo de baja prioridad no puede esperar para siempre.

Con el umbral por defecto de 1,000 ms, una transacción `Background` llega a
`High` después de unos tres segundos. `Background` cede el paso durante
segundos, y no espera a que el nodo esté inactivo.

Para que el trabajo en segundo plano espere más, define el umbral en decenas de
segundos. El umbral se aplica a todas las transacciones. Un valor más alto
también aumenta la espera más larga de una transacción habitual. Un valor de `0`
desactiva el envejecimiento, y entonces una transacción puede esperar sin
límite.

### Presupuesto de espera de admisión {#admission-wait-budget}

Si una transacción no se admite dentro del presupuesto de espera de admisión,
devuelve el error reintentable `CADB0504`. La transacción no empezó, y un
reintento es seguro. Sin embargo, en este punto el nodo está sobrecargado.
Deberías reintentar con backoff.

```mermaid
flowchart TD
    T["La transacción abre una<br/>sesión de coordinador"] --> G{"¿Hay un slot libre?"}
    G -->|"sí, por debajo del límite<br/>de su prioridad"| A[Admitida]
    G -->|no| Q["Espera en la cola<br/>el envejecimiento sube la prioridad"]
    Q -->|"se libera un slot, empieza<br/>la prioridad más alta"| A
    Q -->|"se agota el presupuesto<br/>de espera de admisión"| E["CADB0504<br/>reintenta con backoff"]
```

```yml
transaction_admission_wait_ms: 0          # 0 = usa el presupuesto del nodo

kahuna:
  default_admission_wait_ms: 5000         # el presupuesto cuando quien llama no define uno
  max_admission_wait_ms: 30000            # el presupuesto máximo que puede definir quien llama
```

El presupuesto de admisión es independiente del tiempo de vida de la
transacción. `max_serializable_transaction_lifetime_ms` (una hora por defecto)
limita cuánto tiempo puede ejecutarse una transacción admitida. El presupuesto
de admisión limita cuánto tiempo espera una transacción para empezar.

Deberías mantener el presupuesto corto, en segundos. Un presupuesto más largo no
aumenta el throughput. Convierte un error reintentable rápido en uno lento, y
cada transacción en espera ocupa un lugar en la cola
(`transaction_priority_max_queued`).

## Limita el trabajo en segundo plano con rate limits {#limit-background-work-with-rate-limits}

La prioridad decide qué trabajo empieza primero. No reduce los recursos que usa
una transacción después de empezar. Para eso, usa estos ajustes. También
funcionan cuando la compuerta está desactivada:

- `auto_analyze_max_rows_per_second` (por defecto `50000`) limita el ritmo de
  filas del scan de estadísticas en segundo plano.
- `auto_analyze_load_pause_threshold` (por defecto `16`) pausa un analyze en
  segundo plano cuando el número de transacciones explícitas y de solicitudes
  HTTP o gRPC en curso en el nodo supera el umbral. Esto se comprueba durante el
  scan.

El scan del auto-analyze no pasa por la compuerta, porque lee datos con commit
confirmado sin una transacción. Solo la escritura corta que publica las
estadísticas pasa por la compuerta. Un `SELECT` en autocommit con Read Committed
tampoco abre una sesión, y no espera en la compuerta.

## Prioridades internas {#internal-priorities}

| Trabajo | Prioridad | Motivo |
|---|---|---|
| Sentencias de los usuarios | `Normal` | El valor por defecto. |
| Backfill de índices | `Background` | Trabajo masivo en batches. Cada batch pasa otra vez por la compuerta. |
| Flush de estadísticas y publicación del analyze | `Background` | Un retraso hace que las estadísticas del optimizador sean más antiguas. |
| Barridos de TTL por fila | `Background` | Las eliminaciones de filas expiradas pueden esperar. |
| Checkpoint del esquema | `High` | Un checkpoint detenido bloquea el DDL en el clúster. |
| Búsqueda en el registro de bases de datos después de un miss de la caché | `High` | Forma parte de una solicitud de usuario que ya se admitió. |

Ningún trabajo interno usa `Critical`.

## Observabilidad {#observability}

El nodo muestra gauges de admisión bajo `kahuna.tx_admission.*`, para cada
prioridad:

- `in_flight`
- `queued`
- `max_queue_depth`
- `admitted`
- `aged_promotions`
- `abandoned_while_waiting`
- `rejected_queue_full`

Observa `queued` primero. Un valor de cero significa que el límite no afecta a
ningún trabajo. Un valor mayor que cero para `High` o `Critical` durante mucho
tiempo significa que el límite es demasiado bajo para la carga, o que el nodo
necesita una reserva.
