---
sidebar_position: 8.5
translation_source: 4707ddbab88e026dc5961a0f6dfd082ca8748204
---

# Ajustes del clúster en tiempo de ejecución

Puedes cambiar muchos ajustes de CamusDB con SQL mientras el clúster atiende
tráfico. El cambio se aplica a todos los nodos, y no necesitas reiniciar
ninguno:

```camussql
SET CLUSTER SETTING max_mutations_per_transaction = 40000;
SHOW CLUSTER SETTINGS;
RESET CLUSTER SETTING max_mutations_per_transaction;
```

En comparación con editar `config.yml` en cada nodo y reiniciarlo:

- El valor nuevo se aplica en la siguiente sentencia, y el nodo sigue atendiendo
  tráfico.
- Todos los nodos reciben el mismo valor. Se hace commit del cambio mediante
  [Raft](/docs/concepts#raft), el protocolo que lo replica en todos los nodos en
  el mismo orden.
- El cambio persiste. Un nodo que se reinicia, o que estaba caído durante el
  cambio, recibe el valor del clúster cuando vuelve.
- `RESET` revierte el cambio con una sola sentencia.

Los ajustes que definen un nodo, como su directorio de datos, solo pueden
cambiar en `config.yml`, con un reinicio.

## Qué ajustes puedes cambiar {#which-settings-you-can-change}

Cada ajuste tiene una mutabilidad y un alcance. Los dos aparecen en
[`SHOW VARIABLES`](/docs/show-variables).

La mutabilidad indica si un ajuste puede cambiar mientras el nodo está en
ejecución:

| Mutabilidad | Significado |
| --- | --- |
| `runtime` | Puedes cambiarlo con `SET CLUSTER SETTING`. El valor nuevo se aplica en el siguiente punto en el que CamusDB lo lee, como la siguiente sentencia o la siguiente pasada de un trabajo en segundo plano. |
| `restart` | CamusDB lo lee una vez, cuando el nodo arranca. Algunos ejemplos son el directorio de datos, la identidad del nodo, los puertos internos del clúster y los pares, y la sección `kahuna.*`, que configura la capa de almacenamiento integrada [Kahuna](/docs/concepts#kahuna). Para cambiarlo, edita la configuración y reinicia el nodo. |

El alcance indica si todos los nodos deben coincidir en el valor:

| Alcance | Significado |
| --- | --- |
| `cluster` | Los nodos deben coincidir. Si no coinciden, una transacción puede comportarse de forma diferente según el nodo que la aceptó. Algunos ejemplos son los valores por defecto del aislamiento y los límites de mutaciones. |
| `node` | El valor puede ser diferente en cada nodo, mediante el `config.yml` de cada nodo. Algunos ejemplos son los interruptores de trazas y los tamaños de las cachés locales. |

Las dos propiedades son independientes:

| Ajuste | Mutabilidad | Alcance |
| --- | --- | --- |
| `data_dir` | `restart` | `node` |
| `max_mutations_per_transaction` | `runtime` | `cluster` |
| `query_tracing_enabled` | `runtime` | `node` |
| `authentication_enabled` | `restart` | `cluster` |

Ten en cuenta que `SET CLUSTER SETTING` se aplica a todos los nodos, también
para un ajuste `node`. Sobrescribe el valor del `config.yml` de cada nodo. Los
nodos pueden tener valores diferentes solo mientras no existe ningún ajuste del
clúster para la clave.

Para listar los ajustes y sus propiedades:

```camussql
SHOW VARIABLES;                     -- value, type, default, source, mutability, scope
SHOW VARIABLES LIKE 'ttl_%';        -- filtrado por nombre
```

## Cambia un ajuste {#change-a-setting}

```camussql
SET CLUSTER SETTING max_mutations_per_transaction = 40000;
SET CLUSTER SETTING default_isolation_level = read_committed;
SET CLUSTER SETTING query_tracing_enabled = true;
```

Los valores usan el mismo formato que `config.yml`:

- Los booleanos en minúsculas, como `true`.
- Los números en dígitos, como `40000`.
- Los valores de enumeración con guiones bajos y sin comillas, como
  `read_committed`.
- Las duraciones como un número entero de milisegundos.

Puedes pegar cualquier valor que muestre `SHOW VARIABLES`.

Puedes enviar la sentencia a cualquier nodo. Si dos sentencias `SET` para la
misma clave entran en conflicto, gana en todos los nodos la que hace commit en
último lugar. El orden de commit decide la ganadora, y los relojes de los nodos
no intervienen.

CamusDB valida la configuración resultante antes de aplicar el cambio. Esto
incluye reglas que involucran dos ajustes, como un intervalo de renovación de un
lease que debe ser más corto que el lease. Un valor que incumple una regla así
devuelve un error que nombra los dos ajustes, y el cambio no se escribe.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N as Cualquier nodo
    participant L as Líder de la partición de ajustes
    participant A as Todos los nodos
    C->>N: SET CLUSTER SETTING
    opt El nodo no es el líder de la partición de ajustes
        N->>L: Reenvía por la ruta interna autenticada
    end
    Note over N,L: Valida la configuración resultante<br/>Un valor rechazado no escribe nada
    L->>A: Hace commit mediante Raft
    A->>A: Aplica el cambio en el orden de commit
    Note over A: Un nodo que estaba caído se pone al día al reproducir el log
```

Los ajustes del clúster se guardan en una [partición](/docs/concepts#partition).
Su [líder](/docs/concepts#leader), el nodo que coordina sus escrituras, hace
commit de cada cambio. Un nodo que recibe la sentencia la reenvía al líder.

## Deshaz un cambio {#undo-a-change}

```camussql
RESET CLUSTER SETTING max_mutations_per_transaction;
```

`RESET` elimina el valor del clúster para la clave. Después, cada nodo vuelve a
usar su configuración local, en el orden que se muestra en
[Precedencia](#precedence). Un nodo cuyo `config.yml` define la clave vuelve a
ese valor.

## Precedencia {#precedence}

Para un ajuste `runtime`, un nodo usa el primer valor que encuentra en esta
lista:

1. El ajuste del clúster.
2. Los flags de la línea de comandos.
3. Las variables de entorno.
4. El archivo `config.yml` seleccionado.
5. El valor por defecto integrado.

Un ajuste `restart` no acepta un valor del clúster.

La columna `source` de `SHOW VARIABLES` muestra de dónde viene el valor de un
nodo: `cluster`, `cli`, `env`, `config` o `default`. Úsala para ver por qué un
nodo no usa el valor de su `config.yml`.

## Lista los ajustes del clúster {#list-the-cluster-settings}

```camussql
SHOW CLUSTER SETTINGS;
```

```text
┌───────────────────────────────┬────────────────┐
│ setting                       │ value          │
├───────────────────────────────┼────────────────┤
│ default_isolation_level       │ read_committed │
│ max_mutations_per_transaction │ 40000          │
│ query_tracing_enabled         │ true           │
└───────────────────────────────┴────────────────┘
3 rows in set (00:00:00.0220141)
```

```camussql
SHOW CLUSTER SETTINGS LIKE 'query%';
```

| Columna | Significado |
| --- | --- |
| `setting` | La clave de configuración. |
| `value` | El valor guardado como texto, en el formato que aceptan `SET` y `config.yml`. |

`SHOW CLUSTER SETTINGS` lista las claves que cambió un `SET` y que ningún
`RESET` eliminó. Un resultado vacío significa que no existe ningún ajuste del
clúster. `SHOW VARIABLES` muestra los valores que usa el nodo actual, después de
combinar los ajustes del clúster con su configuración local.

## Comprueba que un cambio llegó a todos los nodos {#confirm-that-a-change-reached-all-nodes}

`SHOW VARIABLES` describe solo el nodo que recibe la sentencia. Para comprobar
un cambio, ejecútala en cada nodo:

```camussql
-- ejecútalo en cada nodo:
SHOW VARIABLES LIKE 'max_mutations_per_transaction';
```

Cada nodo debería mostrar el valor nuevo, con `source` igual a `cluster`.

Un nodo que muestra el valor de su archivo todavía no aplicó el cambio, o no
puede llegar al clúster. El lag de replicación desaparece si reintentas después
de un momento. Si el valor no cambia, comprueba la conexión del nodo con el
líder de la partición de ajustes. Después busca en los logs del nodo una
advertencia sobre una aplicación fallida.

## Errores {#errors}

Tres de estos errores usan el código `CADB0400`. Lee el mensaje para
distinguirlos:

| Sentencia | Error | Solución |
| --- | --- | --- |
| `SET CLUSTER SETTING no_such_setting = 1` | `CADB0400` `Unknown cluster setting 'no_such_setting'` | Revisa cómo está escrita la clave. |
| `SET CLUSTER SETTING data_dir = '/elsewhere'` | `CADB0400` `Setting 'data_dir' is restart-class: ...` | Edita la configuración y reinicia el nodo. |
| `SET CLUSTER SETTING max_mutations_per_transaction = banana` | `CADB0400` `Invalid value 'banana' for cluster setting 'max_mutations_per_transaction': ...` | Usa un valor del tipo del ajuste. |
| `SET CLUSTER SETTING ttl_span_lease_renew_interval_ms = 999999999` | `CADB0600` `'ttl_span_lease_renew_interval_ms' (999999999) must be < 'ttl_span_lease_ms' (30000)` | El mensaje nombra los dos ajustes de la regla. Cambia uno de ellos. |

Una clave `kahuna.*` también devuelve el error de un ajuste restart.

Un cambio rechazado no se escribe. Los ajustes del clúster y la configuración
del nodo no cambian.

## Modo standalone {#standalone-mode}

Las tres sentencias también funcionan en un solo nodo, con la misma validación y
la misma persistencia. Un despliegue de un solo nodo puede cambiar ajustes en
vivo sin un clúster.

## Arranque {#startup}

Un nodo arranca con la configuración de su archivo. Cambia a los ajustes del
clúster antes de atender consultas. Esto significa que un nodo reiniciado no
puede discrepar del clúster.

## Permisos {#permissions}

Con la autenticación activada, las tres sentencias necesitan un superusuario,
igual que [`SHOW VARIABLES`](/docs/show-variables). Los demás usuarios reciben
`CADB0517` `InsufficientPrivilege`.

Con la autenticación desactivada, cualquiera que llame puede ejecutar las tres
sentencias.

## Páginas relacionadas {#related-pages}

- [Configuración](/docs/configuration), para la lista completa de ajustes y para
  saber cómo lee un nodo su configuración al arrancar.
- [`SHOW VARIABLES`](/docs/show-variables), para los valores actuales de un
  nodo.
- [Modo clúster](/docs/cluster), para saber cómo se encuentran los nodos entre
  sí.
- [Códigos de error](/docs/error-codes), para los códigos de esta página.
