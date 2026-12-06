---
sidebar_position: 5.5
translation_source: d2d431d43ab7cc01aaa6c1adb55c1ad25ef0b837
---

# Backup y restauración

Un backup te devuelve tus datos después de un evento que la base de datos no
puede reparar. Es una copia de tus datos que guardas fuera de la base de datos
en ejecución. Úsalo cuando:

- Pierdes un disco o un servidor.
- Los archivos de almacenamiento se corrompen.
- Una migración defectuosa, un script equivocado o un bug de una aplicación
  cambia o elimina una gran cantidad de datos.
- Debes devolver la base de datos a su estado en un momento exacto, por ejemplo
  el minuto anterior a un incidente. El momento debe estar dentro del
  [periodo de retención](#retention).

Un [clúster](/docs/cluster) guarda varias copias de cada escritura. La
replicación copia un cambio incorrecto a todos los nodos tan rápido como un
cambio correcto, y un backup es la forma de volver a un punto anterior al
cambio.

Usa esta página para la recuperación ante desastres de un nodo o de un clúster
de producción. Para un problema más pequeño, una herramienta más ligera suele
ser más rápida:

- Para leer el contenido anterior de una tabla en un servidor en ejecución, usa
  [Lecturas históricas](/docs/time-travel-reads).
- Para deshacer un `DROP TABLE` o un `DROP DATABASE` accidental, usa
  [Recuperar objetos eliminados](/docs/recover-dropped-objects).
- Para copiar datos a otro entorno, o para conservar una exportación en SQL, usa
  [camus-dump](/docs/camus-dump).

[Qué herramienta de recuperación usar](#which-recovery-tool-to-use) compara las
cuatro herramientas.

## Cómo funciona un backup de CamusDB {#how-a-camusdb-backup-works}

CamusDB hace un backup físico de su motor de almacenamiento. El backup contiene
una imagen base y el [write-ahead log (WAL)](/docs/concepts#wal), que registra
los cambios posteriores a esa imagen. Por eso, una restauración puede apuntar a
cualquier momento del periodo de retención.

Un backup cubre un nodo completo. Todas las bases de datos de un nodo comparten
un motor de almacenamiento ([Kahuna](/docs/concepts#kahuna)), y un backup las
contiene a todas. No puedes hacer un backup de una sola base de datos o tabla, y
no hay una sentencia SQL `BACKUP`. Los backups son operaciones de
administración del servidor sobre HTTP.

Una restauración se hace fuera de línea. Construye el almacenamiento en un
directorio nuevo, y el servidor en ejecución no cambia. Primero restauras, y
después inicias un servidor sobre el directorio restaurado.

## Backups físicos frente a dumps lógicos {#physical-backups-versus-logical-dumps}

Los backups son el camino de recuperación para una base de datos demasiado
grande para un dump. Una exportación lógica, como [camus-dump](/docs/camus-dump),
lee cada fila a través de la capa SQL y la escribe como texto. Esto funciona
para gigabytes de datos. Para terabytes, el dump es más lento que el disco, el
archivo es más grande que los datos, y la restauración debe parsear cada
sentencia, comprobar cada restricción y volver a construir cada índice. Eso
puede tardar horas o días.

Un backup físico copia la imagen base y el WAL posterior, y su costo depende de
los bytes en disco. Una restauración es una copia de archivos y una
reproducción del WAL. Con backups incrementales, el costo habitual se acerca al
volumen de cambios. Los valores grandes comprimidos, y los valores grandes que
se guardan fuera de la fila, son datos normales del almacenamiento. Un backup
los contiene con sus filas, y una restauración a un punto anterior devuelve los
valores grandes de ese punto. Consulta
[Valores grandes](/docs/storage-layout).

Una restauración en un directorio nuevo también te permite comprobar los datos
restaurados antes de usarlos.

Una unión inicializada (*seeded join*) con `pitr_bootstrap_from` necesita
RocksDB tanto en `kahuna.storage` como en `kahuna.wal_storage`. No funciona con
[Solarium](https://solariumdb.github.io/). Consulta las
[opciones de motor de almacenamiento](/docs/configuration#solarium-storage-engine).

## Activa los backups {#enable-backups}

Los backups están desactivados por defecto. Define un directorio de backups
bajo `kahuna:`, y después reinicia el nodo:

```yaml
kahuna:
  backup_dir: /opt/camusdb/backups        # obligatorio; activa la API
  pitr_window_seconds: 3600               # hasta qué punto del pasado puede llegar una restauración
  base_snapshot_interval_seconds: 1800    # frecuencia de las imágenes base
```

Hasta que defines `backup_dir`, los endpoints de abajo devuelven `503` con
`CADB0700 BackupNotConfigured`.

`pitr_window_seconds` debe ser mayor que `0`, con un máximo de `21600` (seis
horas). `base_snapshot_interval_seconds` no debe superarlo.

Un intervalo más corto entre imágenes base hace que las restauraciones sean más
rápidas, porque CamusDB reproduce menos WAL. Usa más espacio en disco.

Las restauraciones necesitan un segundo ajuste. Hasta que defines un directorio
para las restauraciones, `POST /v1/restore` devuelve
`403 CADB070C RemoteRestoreDisabled`. Cada destino de restauración debe estar en
ese directorio:

```yaml
kahuna:
  restore_root: /opt/camusdb/restores
  allow_unconfined_remote_restore: false
```

`allow_unconfined_remote_restore: true` quita ese límite, y quien llama de forma
remota puede escribir en cualquier ruta absoluta. No lo uses en producción.

Los directorios de backups y de restauraciones deben ser accesibles solo para el
propietario (modo `0700`), y no pueden ser enlaces simbólicos. Un directorio
que no pasa esta comprobación devuelve `CADB070F BackupInsecureRoot` antes de
que se escriba ningún archivo.

## Autorización {#authorization}

Con la autenticación activada, los endpoints de backup y de restauración
necesitan el bearer token de un superusuario, igual que la administración de
usuarios:

```text
Authorization: Bearer <token>
```

Usa HTTPS (el puerto 7141 por defecto). Cuando se exige TLS, un token sin cifrar
devuelve un error, excepto desde loopback. Los ejemplos de abajo usan
`http://localhost:5095`, que es loopback.

Con la autenticación desactivada, solo quien llama desde loopback puede usar
estos endpoints. Las solicitudes desde otras direcciones devuelven
`CADB0517 InsufficientPrivilege`. Consulta
[Autenticación y autorización](/docs/sql-authentication).

## API {#api}

Todos los endpoints están bajo `/v1`, y usan JSON con campos en camelCase.

| Método | Ruta | Cuerpo | Propósito |
| --- | --- | --- | --- |
| `POST` | `/v1/backups/full` | ninguno | Hace un backup completo ahora. |
| `POST` | `/v1/backups/incremental` | `{ "parentBackupId": "<guid>" }` | Hace un backup incremental sobre un padre. |
| `POST` | `/v1/backups/coordinated` | ninguno | Hace un backup consistente en todo el clúster. |
| `GET` | `/v1/backups` | ninguno | Lista el catálogo. |
| `GET` | `/v1/backups/{id}/chain` | ninguno | Resuelve y valida la cadena que termina en `{id}`. |
| `POST` | `/v1/backups/gc?dryRun=<bool>` | ninguno | Previsualiza o ejecuta la pasada de retención y el barrido de archivos huérfanos. |
| `POST` | `/v1/restore` | `{ "leafBackupId", "targetDir", "targetTimeMs" }` | Restaura fuera de línea en una raíz de datos nueva. |

Los backups, los listados del catálogo y la validación de cadenas son
operaciones en línea. Son seguras mientras el servidor atiende tráfico.

Los comandos `backup` de `camus-cli` cubren todas las operaciones excepto la
restauración, y suelen ser más fáciles que curl. Consulta
[camus-cli](/docs/camus-cli#backups).

```sh
# Haz un backup completo y después uno incremental sobre él
curl -sX POST http://localhost:5095/v1/backups/full \
  -H "Authorization: Bearer $TOKEN"

curl -sX POST http://localhost:5095/v1/backups/incremental \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"parentBackupId":"<full-guid>"}'

# Lista el catálogo e inspecciona una cadena
curl -s http://localhost:5095/v1/backups -H "Authorization: Bearer $TOKEN"
curl -s http://localhost:5095/v1/backups/<leaf-guid>/chain -H "Authorization: Bearer $TOKEN"
```

Cada respuesta tiene un estado. Un fallo tiene un código de error:

```json
{ "status": "failed", "code": "CADB0701", "message": "..." }
```

### Cadenas y cobertura recuperable {#chains-and-recoverable-coverage}

Una restauración reproduce una cadena: un backup completo en la raíz, más los
backups incrementales sobre él. `GET /v1/backups/{id}/chain` valida esa cadena y
la devuelve, empezando por la raíz.

```mermaid
flowchart LR
    F[(Backup completo<br/>raíz)] --> I1[Incremental] --> I2[Incremental] --> I3[Incremental<br/>hoja]
    I3 -->|restauración| R[(Raíz de datos nueva)]
```

Una cadena que no empieza en un backup completo, o que tiene un hueco, un enlace
roto con su padre o un ciclo, devuelve `CADB0701 BackupChainInvalid`.

El primer backup de la respuesta de la cadena, el backup completo, tiene
`minRecoverablePhysicalMs` y `maxRecoverablePhysicalMs`. Estos dos números definen el rango de puntos de
restauración posibles.

La cobertura de la cadena define lo que puedes restaurar, y la antigüedad del
backup no lo define. `pitr_window_seconds` limita el WAL activo del nodo en
ejecución. Un backup ya escrito tiene una cobertura fija. Una cadena del mes
pasado se puede restaurar a cualquier punto de su rango.

`targetTimeMs` está en milisegundos desde la época Unix. `0` significa el último
punto recuperable de la cadena. Un valor fuera de la cobertura de la cadena
devuelve `CADB0703 RestorePointOutOfWindow` (HTTP 422).

### Verificación y alternativa para un backup incremental {#verification-and-a-fallback-for-an-incremental-backup}

CamusDB comprueba el tamaño y el SHA-256 de cada archivo antes de publicar un
backup, y otra vez antes de una restauración. Un archivo que falta o que está
dañado detiene la operación con `CADB0706 BackupCorruptArtifact`.

Si el padre de un backup incremental es más antiguo que el límite de retención,
no es posible hacer un backup incremental. En ese caso, CamusDB hace un backup
completo. Los campos `actualKind` y `substitutionReason` de la respuesta y del
catálogo muestran la sustitución.

Cuando la cadena del padre abarca varios nodos, el reemplazo debe ser un backup
completo coordinado. Si el nodo que recibió la solicitud no es el coordinador de
backups (el nodo que es [líder](/docs/concepts#leader) de los metadatos de
backups del clúster), la solicitud devuelve `CADB070E BackupNotCoordinator`.
Reintenta la solicitud en el nodo coordinador.

## Runbook de restauración {#the-restore-runbook}

Una restauración se hace fuera de línea. Sigue esta secuencia:

1. Restaura en un directorio de datos nuevo. Llama a `POST /v1/restore` con un
   `targetDir` nuevo o vacío. Un directorio que no está vacío devuelve
   `CADB0400`. Un destino fuera de `restore_root`, o uno que se superpone con el
   `data_dir` activo, con su subdirectorio `kv` o `wal`, o con el destino de otro
   trabajo, devuelve `CADB0707 RestoreTargetConflict`. El servidor en ejecución
   no cambia.

   ```sh
   curl -sX POST http://localhost:5095/v1/restore \
     -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
     -d '{"leafBackupId":"<leaf-guid>","targetDir":"/data/restored","targetTimeMs":1750000000000}'
   ```

   La respuesta devuelve el directorio restaurado como `dataRoot`. Otros campos
   muestran el rango recuperable y el número de entradas restauradas.

2. Detén el servidor de CamusDB.

3. Inicia un servidor nuevo con `data_dir` definido como ese `dataRoot`. CamusDB
   pone el almacenamiento restaurado en `{targetDir}/kv` y crea un
   `{targetDir}/wal` vacío. El destino es un directorio de datos completo, y no
   necesitas mover archivos. Usa el mismo valor de `kahuna.storage` y los mismos
   ajustes de revisión que el backup. Un backup físico solo funciona con la
   revisión de almacenamiento que lo creó. Para mover datos a otra revisión de
   almacenamiento, restaura con la versión de CamusDB que hizo el backup, y
   después usa un
   [dump lógico y una reimportación](/docs/logical-dump-and-reimport).

4. Para la recuperación ante desastres de un clúster completo, restaura todos
   los nodos a un punto coordinado, e inicia el clúster a la vez. Para agregar
   un nodo a un clúster en ejecución a partir de un backup, usa la unión
   inicializada que se describe más abajo. Un directorio de datos restaurado que
   se inicia como un nodo normal que se une pierde sus datos restaurados.

```mermaid
flowchart TD
    A["POST /v1/restore<br/>leafBackupId, targetDir, targetTimeMs"] --> B["Valida la cadena<br/>y verifica cada artefacto"]
    B --> C["Copia la imagen base<br/>y reproduce el WAL hasta targetTimeMs"]
    C --> D["Raíz de datos nueva<br/>{targetDir}/kv y {targetDir}/wal vacío"]
    D --> E[Detén el servidor de CamusDB]
    E --> F["Inicia un servidor nuevo<br/>con data_dir definido como dataRoot"]
```

`kahuna.backup_restore_throttle_bytes_per_sec` limita la velocidad de copia de
una restauración. Úsalo cuando la restauración comparte un volumen con otros
workloads importantes.

## Inicializa desde un backup un nodo que se une {#seed-a-joining-node-from-a-backup}

Un nodo normal que se une a un clúster en ejecución con un WAL vacío empieza en
el índice cero del log de replicación ([Raft](/docs/concepts#raft)). El líder le
envía un snapshot completo, que reemplaza los datos restaurados. Una unión
inicializada reproduce la cadena de backups antes de que arranque Raft, y
escribe un checkpoint con commit confirmado para cada
[partición](/docs/concepts#partition) en el índice de la cadena. Después, el
líder solo envía las entradas del log más nuevas.

```mermaid
flowchart TB
    subgraph O["Unión normal"]
        direction LR
        O1["WAL vacío<br/>índice de Raft cero"] --> O2["El líder envía un snapshot completo<br/>(reemplaza el almacenamiento restaurado)"]
    end
    O ~~~ S
    subgraph S["Unión inicializada"]
        direction LR
        S1["Reproduce la cadena de backups<br/>antes de que arranque Raft"] --> S2["Checkpoint con commit confirmado<br/>para cada partición"] --> S3["El líder solo envía<br/>las entradas del log más nuevas"]
    end
```

1. Restaura una cadena de backups en una raíz de datos nueva con
   `POST /v1/restore`. Guarda el `leafBackupId` y el `targetTimeMs`.
2. Copia ese directorio de datos al host que se une. No inicies CamusDB en él.
   Su WAL debe estar vacío.
3. Haz que el mismo catálogo de backups esté disponible en el host que se une, y
   define `kahuna.backup_dir` con esa ubicación.
4. Inicia el nodo con los ajustes de inicialización:

   ```yaml
   mode: cluster
   peers:
     - 10.0.0.1:7070
     - 10.0.0.2:7070
   join_existing: true
   pitr_bootstrap_from: <leafBackupId>
   pitr_bootstrap_target_time_ms: 0
   kahuna:
     backup_dir: /opt/camusdb/backups
   ```

   La opción equivalente de la línea de comandos es
   `--pitr-bootstrap-from <leafBackupId>`, junto con `--join-existing true`.
   Define `--pitr-bootstrap-target-time-ms` cuando la restauración apuntó a un
   momento específico.
5. Quita `pitr_bootstrap_from` después de que el nodo se une correctamente.

El momento de destino debe coincidir con el punto de la restauración. En estos
casos, el arranque se detiene con `CADB0710 PitrBootstrapFailed`:

- Falta la imagen restaurada, o el WAL no está vacío.
- El backend de almacenamiento no está admitido.
- La cadena o su MAC no son válidos.
- El backup pertenece a otro clúster configurado.
- El punto inicializado es más antiguo que el log que conserva el líder.

Después de un intento de inicialización parcial, copia un directorio restaurado
nuevo antes de reintentar.

## Clústeres {#clusters}

En un solo nodo, los backups coordinados y los completos son la misma
operación.

En un clúster, un backup coordinado toma un corte consistente de todas las
particiones en un timestamp del clúster ([HLC](/docs/concepts#hlc)). Una
transacción entre particiones no puede quedar dividida por la mitad. Tanto el
backup como la restauración hacen el corte en el timestamp de commit
compartido.

Como resultado:

- Envía un backup coordinado al nodo coordinador. Los otros nodos devuelven
  `421` con `CADB070E BackupNotCoordinator`.
- Si la topología cambia durante el backup, la operación se detiene con
  `CADB070D BackupTopologyChanged`, y no se publica ningún backup. Reintenta
  cuando la pertenencia sea estable.

Define `kahuna.backup_cluster_id` con el mismo valor en todos los nodos. Cada
manifiesto registra ese valor y el nombre del nodo que coordinó el backup. Los
listados muestran los dos como `clusterId` y `coordinatorNode`. Una restauración
devuelve un error para los archivos de otro clúster o de una topología antigua.

Para detectar un manifiesto reemplazado, define `kahuna.backup_mac_key_file` con
un archivo de clave HMAC-SHA-256. Usa la misma clave en todos los nodos, y
guárdala fuera de `backup_dir`. Un nodo con una clave devuelve un error para los
manifiestos sin firmar o modificados.

Los backups no están cifrados en reposo. Los permisos del sistema de archivos
protegen los archivos, y el MAC protege su integridad. Mantén `backup_dir` en un
volumen con control de acceso, idealmente uno cifrado.

## Retención {#retention}

El garbage collection es automático. Empieza después de cada backup y a
intervalos regulares. Estos ajustes lo controlan:

| Ajuste | Valor por defecto | Significado |
| --- | --- | --- |
| `kahuna.backup_retention_max_chains` | `0` | Conserva como máximo N cadenas. `0` significa sin límite. |
| `kahuna.backup_retention_max_age_seconds` | `0` | Elimina una cadena más antigua que esta antigüedad. `0` significa sin límite. |
| `kahuna.backup_retention_max_bytes` | `0` | Limita el total de bytes de los backups. `0` significa sin límite. |
| `kahuna.backup_gc_interval_seconds` | `3600` | El intervalo de la limpieza en segundo plano. `0` la desactiva. |

El garbage collection solo elimina cadenas completas. Cada backup que se conserva
se puede restaurar.

Primero, previsualiza una pasada:

```sh
curl -sX POST 'http://localhost:5095/v1/backups/gc?dryRun=true' \
  -H "Authorization: Bearer $TOKEN"
```

La respuesta tiene `bytesReclaimed`, `retentionDeletions` (con un motivo para
cada backup) y `orphanReclamations`. Un huérfano es un archivo del directorio de
backups que no pertenece a ningún manifiesto. `dryRun=false` aplica la misma
pasada.

Para el espacio en disco, planifica el WAL que se conserva (`pitr_window_seconds`
multiplicado por tu throughput de escritura), más las imágenes base de ese
periodo. Ajusta el periodo a una necesidad de recuperación realista, porque un
periodo más largo conserva más WAL.

## Qué herramienta de recuperación usar {#which-recovery-tool-to-use}

CamusDB tiene cuatro herramientas de recuperación, cada una para una necesidad
distinta.

| Tu objetivo | La herramienta |
| --- | --- |
| Recuperar un nodo o un clúster de una pérdida de datos, hasta un punto en el tiempo elegido | Backup y restauración, en esta página |
| Leer el contenido anterior de una tabla en un servidor en ejecución | [Lecturas históricas](/docs/time-travel-reads) |
| Deshacer un `DROP DATABASE` o un `DROP TABLE` | [Recuperar objetos eliminados](/docs/recover-dropped-objects) |
| Mover datos a otro clúster, o conservar una exportación SQL legible | [camus-dump](/docs/camus-dump) |

Las tres primeras herramientas son físicas, y funcionan en el motor.

`camus-dump` es lógica. Escribe SQL que puedes inspeccionar y volver a ejecutar
en cualquier lugar, y es la herramienta adecuada para las migraciones. Para la
recuperación ante desastres, un dump grande tarda mucho más en volver a
ejecutarse que una imagen en restaurarse. Consulta
[Backups físicos frente a dumps lógicos](#physical-backups-versus-logical-dumps).

## Códigos de error {#error-codes}

| Código | Nombre | HTTP | Significado |
| --- | --- | --- | --- |
| `CADB0700` | `BackupNotConfigured` | 503 | `kahuna.backup_dir` no está definido. Los backups se activan de forma explícita. |
| `CADB0701` | `BackupChainInvalid` | 422 | La cadena no tiene una raíz completa, o tiene un hueco, un enlace roto o un ciclo. |
| `CADB0702` | `BackupNeedsFullBackup` | 409 | Reservado, y en la práctica no se devuelve. Cuando no es posible un backup incremental, CamusDB hace un backup completo (consulta [la alternativa](#verification-and-a-fallback-for-an-incremental-backup)). |
| `CADB0703` | `RestorePointOutOfWindow` | 422 | `targetTimeMs` está fuera de la cobertura recuperable de la cadena. |
| `CADB0704` | `RestoreFailed` | 500 | La restauración falló al copiar la imagen base o al reproducir el WAL. |
| `CADB0705` | `BackupParentMissing` | 404 | El `parentBackupId` indicado no existe. |
| `CADB0706` | `BackupCorruptArtifact` | 422 | Un artefacto falta, está truncado, sobra o está duplicado, o no pasa la comprobación de su digest. |
| `CADB0707` | `RestoreTargetConflict` | 409 | El destino está fuera de `restore_root`, o se superpone con una ruta protegida. |
| `CADB0708` | `BackupExactCheckpointUnavailable` | 409 | El backend no puede hacer un checkpoint exacto en ese punto. |
| `CADB0709` | `BackupUnsupportedFormat` | 422 | El manifiesto usa un formato antiguo, o un formato que CamusDB no admite. |
| `CADB070A` | `BackupRetryableLeadershipLoss` | 503 | La partición perdió su líder durante la operación. CamusDB no aplicó nada durable. Reintenta. |
| `CADB070B` | `BackupCancelled` | 499 | Quien llama canceló la operación. |
| `CADB070C` | `RemoteRestoreDisabled` | 403 | No hay ningún `kahuna.restore_root`, y la opción sin restricciones (*unconfined*) está desactivada. |
| `CADB070D` | `BackupTopologyChanged` | 503 | La topología cambió durante un backup coordinado. CamusDB no publicó nada. Reintenta. |
| `CADB070E` | `BackupNotCoordinator` | 421 | Quien llama pidió un backup coordinado en un nodo que no es el coordinador. Un backup incremental cuya alternativa debe ser un backup completo coordinado falla de la misma forma. Reintenta en el coordinador. |
| `CADB070F` | `BackupInsecureRoot` | 500 | La raíz de backup o de restauración es un enlace simbólico, o el grupo o cualquier usuario pueden escribir en ella. |
| `CADB0710` | `PitrBootstrapFailed` | 500 | Un nodo que se une no pudo validar o inicializar su raíz de datos restaurada y su WAL a partir de la cadena de backups configurada. |

Tres códigos son reintentables: `CADB070A`, `CADB070B` y `CADB070D`. Después de
cada uno, no se publica ningún backup. Los otros códigos necesitan primero una
decisión de un operador.

## Límites actuales {#current-limits}

- Los backups solo usan el sistema de archivos local. El almacenamiento de
  objetos todavía no está disponible.
- Los backups no están cifrados en reposo.
- Una restauración se hace fuera de línea, y no puedes restaurar una sola base
  de datos o tabla.
- No hay una interfaz SQL. El backup y la restauración son operaciones de
  administración por HTTP. `camus-cli` tiene un comando del shell para cada
  operación excepto la restauración.

## Páginas relacionadas {#related-pages}

- [Configuración](/docs/configuration)
- [Modo clúster](/docs/cluster)
- [WAL y recuperación](/docs/wal-recovery)
- [camus-dump](/docs/camus-dump)
- [API HTTP](/docs/http-api)
