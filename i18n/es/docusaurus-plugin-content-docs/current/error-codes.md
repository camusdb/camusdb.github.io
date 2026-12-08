---
sidebar_position: 6
translation_source: ac4bfa1e37bd2209a2ebf79d051c99c321b96c87
---

# Códigos de error

Cada error de CamusDB tiene un código y un mensaje. Los drivers
muestran el código en sus objetos de error, por ejemplo el driver de
[.NET](/docs/dotnet-driver). Usa esta página para buscar un código que veas
en un log o en una respuesta.

Deberías basar la lógica de la aplicación en el código. El mensaje es para
personas, y puede cambiar. Por ejemplo, vuelve a ejecutar una transacción con un
[helper de reintentos](/docs/serializable-retries) cuando recibes `CADB0502` o
`CADB0504`. Ante un fallo de restricción `CADB03xx`, muéstrale al usuario un
error de validación.

<details>
<summary>Envoltorios de error para clientes del protocolo</summary>

Una respuesta HTTP fallida incluye un código de error de CamusDB.

```json
{
  "status": "failed",
  "code": "CADB0400",
  "message": "error message"
}
```

En los endpoints de SQL, un error del cliente devuelve un estado 4xx. Los
códigos de reintento `CADB0502`, `CADB0504` y `CADB0505` devuelven 409, y un
error interno devuelve 500. Varios códigos comparten un mismo estado, así que
basa tu lógica en el código. Consulta
[API HTTP](/docs/http-api#status-and-errors).

Las llamadas gRPC unarias y de streaming llevan el mismo código de dominio en el
trailer `camus-error-code`. Una operación batch de gRPC lleva el código en su mensaje `BatchError`.

</details>

## Rangos de códigos {#code-ranges}

| Rango | Área |
| --- | --- |
| `CADB00xx` | Catálogo, metadatos y estado del almacenamiento. |
| `CADB03xx` | Restricciones de integridad de los datos. |
| `CADB04xx` | SQL no válido y entrada no válida. |
| `CADB05xx` | Transacciones, esquema y límites de las sentencias. `CADB051x` corresponde a la autenticación y los permisos. |
| `CADB06xx` | Configuración. |
| `CADB07xx` | Backup y recuperación a un punto en el tiempo. |
| `CADB08xx` | Extensiones de C#, y daños detectados en el almacenamiento (`CADB0837`). Este rango también incluye errores de snapshot y de transacciones de solo lectura. |

La mayoría de los códigos son errores que ven los usuarios. Algunos códigos
indican corrupción o un estado interno inesperado. Consulta
[Errores de corrupción y de estado interno](#corruption-and-internal-state-errors).

## Errores comunes que ven los usuarios {#common-user-facing-errors}

| Código | Nombre | Cuándo se genera |
| --- | --- | --- |
| `CADB0010` | `DatabaseDoesntExist` | La base de datos no existe, o se eliminó o se le cambió el nombre. Con la autenticación activada, también una base de datos sobre la que quien llama no tiene un privilegio. |
| `CADB0011` | `TableDoesntExist` | Una sentencia hace referencia a una tabla que no existe, o el nombre de la tabla está vacío. |
| `CADB0012` | `DatabaseAlreadyExists` | `CREATE DATABASE`, o un cambio de nombre de una base de datos, usa un nombre que ya existe. |
| `CADB0013` | `TableAlreadyExists` | Una tabla ya tiene el nombre de un objeto nuevo, o de una tabla a la que se le cambió el nombre. El código indica el tipo del objeto existente: una vista devuelve `CADB0524`, y una secuencia devuelve `CADB0542`. |
| `CADB0016` | `IndexDoesntExist` | Reservado para un índice que no existe. Los caminos de código actuales que llegan al usuario rara vez lo devuelven. |
| `CADB0018` | `DatabaseNameReserved` | `CREATE DATABASE`, o un cambio de nombre de una base de datos, usa un nombre reservado, como `_system`. |
| `CADB0019` | `DatabaseCreationIncomplete` | Reservado para una creación incompleta de una base de datos en formatos de almacenamiento anteriores. El camino de creación actual no lo devuelve. |
| `CADB0300` | `DuplicateUniqueKeyValue` | Una escritura o el backfill de un índice violaría un índice único o una clave única. |
| `CADB0301` | `NotNullViolation` | Una inserción o una actualización guardaría `NULL` en una columna `NOT NULL`. |
| `CADB0302` | `ValueTooLong` | Un valor `STRING` o `BYTES` es más largo que la longitud máxima de la columna. |
| `CADB0303` | `CheckConstraintViolation` | Una fila violaría una restricción CHECK, también cuando se agrega la restricción. Un error en la expresión de la restricción, como un fallo de una expresión regular, también lo devuelve. |
| `CADB0304` | `ForeignKeyViolation` | Una fila hija no tiene una fila padre, también cuando se agrega la clave foránea. |
| `CADB0305` | `ForeignKeyRestrictDelete` | Un `DELETE` eliminaría una clave padre a la que hace referencia una fila hija. |
| `CADB0306` | `ForeignKeyRestrictUpdate` | Un `UPDATE` cambiaría una clave padre a la que hace referencia una fila hija. |
| `CADB0400` | `InvalidInput` | La solicitud no es válida. Por ejemplo: un nombre que falta, un parámetro no válido, un cast no válido, una división por cero constante, JSON mal formado en una solicitud o un ajuste no válido. El mensaje indica el problema. |
| `CADB0401` | `UnknownType` | Un tipo no se conoce en ese contexto. |
| `CADB0402` | `DuplicatePrimaryKey` | Reservado para claves primarias duplicadas. El camino de almacenamiento suele devolver `CADB0300`. |
| `CADB0403` | `DuplicateColumn` | Un nombre de columna se repite, sin importar las mayúsculas y minúsculas, por ejemplo en una definición de esquema o en una lista de columnas de `INSERT`. Cambiar el nombre a un nombre de columna que ya existe también lo devuelve. HTTP 400. |
| `CADB0404` | `UnknownColumn` | Una sentencia hace referencia a una columna que no existe o que no es visible. |
| `CADB0405` | `UnknownKey` | Un índice con nombre no existe en la tabla, por ejemplo en un hint `FORCE_INDEX`. En otros casos, indica una inconsistencia interna. |
| `CADB0406` | `SqlSyntaxError` | El SQL no se puede analizar. El mensaje indica la línea y la columna. |
| `CADB0407` | `InvalidAstStmt` | La sentencia se analizó, pero su forma no es válida para el endpoint o el ejecutor. Por ejemplo, una sentencia que no es una consulta, enviada al endpoint de consultas de HTTP. |
| `CADB0408` | `SchemaLimitExceeded` | Un nombre es más largo que `max_identifier_length`, o un cambio de esquema superaría un límite del esquema, como `max_columns_per_table`. |
| `CADB0409` | `InvalidAsOfSystemTime` | La [lectura histórica](/docs/time-travel-reads#syntax) tiene un timestamp no válido o una cláusula en un lugar no válido, o la transacción no se puede fijar a un snapshot histórico. |
| `CADB0410` | `MalformedVector` | Un valor `BYTES` que se usa como vector tiene una longitud que no es múltiplo de 4 bytes, o está vacío. |
| `CADB0411` | `VectorDimensionMismatch` | Los dos vectores de una función de distancia tienen dimensiones diferentes. El mensaje indica las dos. |
| `CADB0412` | `InvalidVectorValue` | Un elemento de un vector es `NaN` o infinito, o `cosine_distance` recibe un vector de magnitud cero. |
| `CADB0413` | `StatementTooDeeplyNested` | Una sentencia tiene demasiados niveles de anidamiento, o una expansión de `WITH` copia más de 250,000 nodos de análisis. Consulta los [límites de las sentencias](/docs/statement-nesting-limit). |
| `CADB0414` | `ColumnStorageNotApplicable` | Se define una estrategia `STORAGE` en un tipo de columna que no tiene valores de longitud variable. Se aplica a las columnas `STRING`, `BYTES`, `JSONB` y `ARRAY`. |
| `CADB0415` | `InvalidForeignKeyDefinition` | Una clave foránea tiene un destino no válido, por ejemplo un tipo de columna incorrecto o una vista. |
| `CADB0416` | `ForeignKeyCycle` | Una clave foránea crearía un ciclo entre dos o más tablas. Una tabla puede hacer referencia a sí misma. |
| `CADB0417` | `NumericValueOutOfRange` | Un valor o un resultado `NUMERIC` está fuera del rango admitido, ±99999999999999999999999999999.999999999. |
| `CADB0418` | `InvalidJsonText` | El texto de un valor `JSONB` no es un documento válido, por ejemplo JSON no válido o un escape `\\u0000`. HTTP 400. Consulta [Documentos JSON](/docs/json#write-a-document). |
| `CADB0419` | `JsonNestingTooDeep` | Un documento `JSONB` tiene más de 512 niveles de anidamiento. HTTP 400. |
| `CADB0420` | `IntegerValueOutOfRange` | Un valor o un resultado entero está fuera del rango de `INT64` o de la columna. Usa `NUMERIC` para valores exactos más amplios. HTTP 400; gRPC `OUT_OF_RANGE`. |
| `CADB0421` | `FloatValueOutOfRange` | Un valor o un resultado float finito se desborda (*overflow*), o queda en cero por underflow. HTTP 400; gRPC `OUT_OF_RANGE`. |
| `CADB0422` | `JsonbValueTooLarge` | Un agregado JSONB construido es más grande que 268,435,455 bytes. HTTP 400; gRPC `INVALID_ARGUMENT`. |
| `CADB0423` | `InvalidIndexExpression` | La expresión no se puede usar como clave de un índice ordenado. Consulta [Índices de expresiones](/docs/sql-indexes#expression-indexes). HTTP 400. gRPC `INVALID_ARGUMENT`. |
| `CADB0501` | `TransactionAlreadyCompleted` | Un commit o un rollback nombra una transacción que no está activa. [Kahuna](/docs/concepts#kahuna), la capa de almacenamiento, también lo devuelve por un fallo permanente del commit de una transacción muerta. |
| `CADB0502` | `TransactionConflict` | Un conflicto de locks o una escritura concurrente en conflicto, o un cambio de esquema desde que empezó la transacción. El mensaje puede nombrar la tabla y algunas claves con contención. Reintenta desde `BEGIN`. |
| `CADB0503` | `SchemaCatchingUp` | El nodo está atrasado más de una versión de esquema para la base de datos. Reintenta más tarde, o en otro nodo. |
| `CADB0504` | `TransactionMustRetry` | Una condición transitoria agotó los reintentos internos, por ejemplo un cambio de [líder](/docs/concepts#leader) o el plazo de una espera por un lock. Reintenta desde `BEGIN`. |
| `CADB0505` | `TransactionLifetimeExceeded` | Una transacción serializable de lectura y escritura estuvo abierta más tiempo que `max_serializable_transaction_lifetime_ms` (por defecto, una hora). Reintenta desde `BEGIN`. |
| `CADB0506` | `TransactionMutationLimitExceeded` | Una transacción superaría el límite de mutaciones (por defecto, 20,000 mutaciones de filas y de índices). Divide el trabajo. Un reintento vuelve a fallar. |
| `CADB0507` | `SpillStorageUnavailable` | Un operador necesitaba archivos de spill, pero no se pudo crear el directorio de spill o un archivo. Libera espacio en disco, o corrige los permisos bajo `data_dir`. |
| `CADB0508` | `DatabaseHasLiveDescendants` | `DROP DATABASE` de una base de datos con ramas vivas. Elimina primero las ramas. |
| `CADB0509` | `TransactionFinalizeUnresolved` | Un `COMMIT` o un `ROLLBACK` no tiene una respuesta final después de los reintentos internos. Envía de nuevo la misma solicitud en la misma transacción. No vuelvas a ejecutar el trabajo. |
| `CADB0510` | `OrphanNotFound` | Un `RELINK TO` o una eliminación definitiva (*reclaim*) nombra un ID de objeto huérfano que no existe, o que ya se recuperó o se eliminó definitivamente. |
| `CADB0511` | `CommentTooLong` | Un comentario tiene más de 65,535 unidades de código UTF-16. |
| `CADB0512` | `UserAlreadyExists` | `CREATE USER` nombra un usuario que ya existe, y la sentencia no tiene `IF NOT EXISTS`. |
| `CADB0513` | `UserDoesNotExist` | Una sentencia de usuarios o un GRANT nombra un usuario que no existe. `GRANT` no crea usuarios. |
| `CADB0514` | `UnsupportedAuthPlugin` | `IDENTIFIED WITH` nombra un plugin no admitido. Solo se admite `sha256_password`. |
| `CADB0515` | `InvalidPrivilege` | `GRANT` o `REVOKE` nombra un privilegio desconocido, o un privilegio que no es válido para el alcance. |
| `CADB0516` | `AuthenticationFailed` | Las credenciales no son válidas, por ejemplo una contraseña incorrecta o un token expirado. Los usuarios desconocidos y las contraseñas incorrectas reciben el mismo error. |
| `CADB0517` | `InsufficientPrivilege` | Quien llama no tiene un privilegio que la sentencia necesita, también en las tablas que leen los joins y las subconsultas. |
| `CADB0518` | `TooManyAuthAttempts` | El rate limit de inicio de sesión, o el límite de concurrencia de la comprobación de contraseñas, rechazó el intento. |
| `CADB0519` | `InsecureTransport` | Llegó una solicitud sin cifrar desde otro host mientras se exigen la autenticación y TLS. Una solicitud anónima también lo recibe. HTTP 400. Usa `https://`, o configura un proxy TLS de confianza. |
| `CADB0520` | `UnknownPreparedStatement` | No se conoce el handle de una sentencia preparada, por ejemplo después de un reinicio, o en otro nodo. Prepárala de nuevo y vuelve a ejecutarla una vez. |
| `CADB0521` | `PreparedStatementLimitExceeded` | Una sentencia preparada superaría un límite, como el límite de cantidad. Cierra los handles que no usas, o cambia los límites. |
| `CADB0522` | `AnalyzeRequiresNoPendingWrites` | `ANALYZE` se ejecutó en una transacción con escrituras sin commit. Haz commit o rollback primero. |
| `CADB0523` | `ViewDoesntExist` | Una vista o una vista materializada no existe, o la sentencia es para el otro tipo, como `DROP VIEW` en una vista materializada. `SHOW STATISTICS FOR` en una vista también lo devuelve. |
| `CADB0524` | `ViewAlreadyExists` | Una vista o una vista materializada ya tiene el nombre de un objeto nuevo. Un nombre de tabla devuelve `CADB0013`. |
| `CADB0525` | `ViewNotUpdatable` | Se envió DML a una vista a través de la cual no se puede escribir, o a una vista materializada. El mensaje indica la regla que la vista no cumple. Consulta [Escribe a través de una vista](/docs/views#write-through-a-view). |
| `CADB0526` | `ViewColumnNotUpdatable` | Una escritura a través de una vista apunta a una columna calculada. La columna no tiene una columna base en la que escribir. |
| `CADB0527` | `ViewCheckOptionViolated` | Una fila que se escribe a través de una vista `WITH CHECK OPTION` no es una fila de la vista. Una condición que es `NULL` también falla. Consulta [WITH CHECK OPTION](/docs/views#with-check-option). |
| `CADB0528` | `ViewRecursionDetected` | Las dependencias de una vista forman un ciclo. Esto se detecta al ejecutar el DDL. |
| `CADB0529` | `CannotChangeViewShape` | `CREATE OR REPLACE VIEW` cambia las columnas existentes de la vista. Solo se permiten columnas nuevas al final. |
| `CADB0530` | `DependentObjectsExist` | Un cambio de esquema eliminaría el destino de un objeto dependiente, por ejemplo de una vista, de una clave foránea o de una restricción `CHECK`. Elimina primero el objeto dependiente. |
| `CADB0531` | `MaterializedViewNotPopulated` | Una lectura de una vista materializada que se creó `WITH NO DATA` y no se refrescó. Esto evita un resultado vacío por error. |
| `CADB0532` | `RefreshAlreadyInProgress` | Ya hay un `REFRESH` de la vista materializada en curso, en cualquier nodo. |
| `CADB0533` | `FeatureNotSupported` | Una sentencia que se puede analizar pero que no se admite, como `REFRESH MATERIALIZED VIEW ... CONCURRENTLY`. El mensaje indica la capacidad que falta y la forma que funciona. |
| `CADB0534` | `ConcurrentSchemaChange` | Una definición cambió mientras una operación derivaba una nueva a partir de ella. La operación no se aplicó. Ejecútala de nuevo. |
| `CADB0535` | `SequenceUnavailable` | No se pudo llegar a un contador, como un ID de tabla: su [partición](/docs/concepts#partition) no tuvo un líder de [Raft](/docs/concepts#raft) confirmado durante `sequence_retry_budget_ms`. No se asignó ningún valor. HTTP 503. Reintenta. |
| `CADB0536` | `InsufficientDiskSpace` | El espacio libre en el volumen de datos es menor que `min_free_disk_bytes`, y se rechazó la escritura. Las lecturas y el DDL siguen funcionando. HTTP 507. |
| `CADB0537` | `SnapshotPrecedesContentsGeneration` | Una lectura `AS OF SYSTEM TIME` nombra un punto anterior a un [`TRUNCATE`](/docs/truncate-table) de la tabla. Lee en el momento del truncate o después, o recupera el contenido anterior con `RELINK TO`. |
| `CADB0538` | `StatementNotAllowedInTransaction` | Una sentencia de esquema no se puede ejecutar en la transacción explícita actual. Consulta [Cambios de esquema transaccionales](/docs/sql-transactions#transactional-schema-changes) para ver las operaciones admitidas. |
| `CADB0539` | `BranchSnapshotProtectionLost` | Una rama perdió la protección de snapshot de su historial heredado. Crea la rama de nuevo. HTTP 410. |
| `CADB0542` | `SequenceAlreadyExists` | Una secuencia ya tiene el nombre de un objeto nuevo. |
| `CADB0543` | `SequenceDoesntExist` | La secuencia no existe. |
| `CADB0544` | `SequenceExhausted` | A la secuencia no le queda ningún valor antes de su `MAXVALUE`. |
| `CADB0545` | `InvalidSequenceDefinition` | La definición de la secuencia no es válida, por ejemplo un incremento negativo o un `START` fuera del rango. |
| `CADB0546` | `SequenceValueNotYetDefined` | `currval` o `lastval` antes de que la transacción obtuviera un valor. |
| `CADB0547` | `SequenceCallNotAllowedHere` | Una llamada a una secuencia está en una posición donde la cantidad de valores no se conoce antes de que se ejecute la sentencia. |
| `CADB0548` | `SequenceInUse` | Una columna de identidad es dueña de la secuencia, o el valor por defecto de una columna la usa. |
| `CADB0549` | `SpillLimitExceeded` | Una escritura de spill superaría `spill_max_total_bytes` en este nodo. La sentencia falla, y se eliminan sus archivos de spill. |
| `CADB0550` | `ReturningResultTooLarge` | Las filas de `RETURNING` de una escritura no caben en una sola respuesta non-query de gRPC. Se hace rollback de la sentencia. Usa una consulta de streaming, o pide solo la cantidad de filas. |
| `CADB0551` | `QueryNotFound` | `CANCEL QUERY` no encontró ninguna consulta visible en ejecución con ese ID. |
| `CADB0552` | `QueryNotCancellable` | `CANCEL QUERY` nombró una sentencia que no se puede detener ahora, por ejemplo una escritura. |
| `CADB0553` | `QueryOwnerUnreachable` | El nodo que puede ser dueño de la consulta no respondió antes del timeout de cancelación. La consulta puede seguir ejecutándose. |
| `CADB0554` | `QueryCancelled` | `CANCEL QUERY` detuvo una sentencia. Las filas que se devolvieron antes del error son filas reales. |
| `CADB0555` | `LockNotAvailable` | `FOR UPDATE NOWAIT` encontró una fila con lock. HTTP 409; gRPC `ABORTED`. No se reintenta automáticamente. |
| `CADB0556` | `ResultSetTooLarge` | Un resultado en búfer superó su límite de filas o de memoria. Se hace rollback de la sentencia. HTTP 400; gRPC `RESOURCE_EXHAUSTED`. |
| `CADB0557` | `StatementTooLarge` | El SQL inline era más grande que `max_statement_bytes`. HTTP 413; gRPC `INVALID_ARGUMENT`. |
| `CADB0558` | `ConcurrencyLimitExceeded` | El nodo llegó a su límite de transacciones explícitas o de solicitudes de actividad del clúster. Espera y después reintenta. HTTP 503; gRPC `RESOURCE_EXHAUSTED`. |
| `CADB0559` | `JsonbValueCorrupt` | Los bytes `JSONB` guardados no se pueden decodificar. Esto significa que los datos están dañados, o que el valor es de un build más nuevo. HTTP 500. |
| `CADB0560` | `RecursiveQueryLimitExceeded` | Una CTE recursiva superó su límite de pasos o de filas. Agrega una condición de parada, o cambia los [límites de las consultas recursivas](/docs/sql-queries#recursive-ctes). HTTP 400. |
| `CADB0561` | `TableFunctionRowLimitExceeded` | Una función en `FROM` produjo más filas que `max_table_function_rows`. Restringe sus argumentos, o cambia el [límite de filas](/docs/functions-set-returning#row-limit). HTTP 400. |
| `CADB0562` | `StatementTimeout` | Una sentencia se ejecutó durante más tiempo que `statement_timeout_ms`, y se detuvo. Se hace rollback de una sentencia en autocommit. En una transacción explícita, la transacción pasa a solo poder hacer rollback. HTTP 400. |
| `CADB0563` | `ViewComplexityLimitExceeded` | Una definición de vista, o la expansión de vistas de una sentencia, supera un límite de vistas, como `max_view_expanded_relations`. El mensaje indica el ajuste. HTTP 400. Consulta [Límites de tamaño](/docs/views#size-limits). |
| `CADB0564` | `TooManyTablesInStatement` | Una sentencia lee más tablas que `max_tables_per_statement`, contando las tablas de las subconsultas y de los cuerpos de las vistas. HTTP 400. |
| `CADB0565` | `TransactionKilled` | [`KILL TRANSACTION`](/docs/query-activity#kill-a-transaction) terminó esta transacción. Se hizo rollback de ella. Su siguiente sentencia y su `COMMIT` fallan, y un `ROLLBACK` de ella tiene éxito. Inicia una nueva transacción. HTTP 409 / gRPC FAILED_PRECONDITION. No se reintenta automáticamente. |
| `CADB0566` | `TransactionNotFound` | `KILL TRANSACTION` no encontró ninguna transacción abierta con ese ID que quien llama pueda ver. La transacción terminó, o el ID es incorrecto. Una transacción de otro usuario también da este error. HTTP 404. |
| `CADB0567` | `TransactionOwnerUnreachable` | El nodo que puede ser dueño del ID de la transacción no respondió antes del timeout. La transacción puede estar abierta. Vuelve a enviar el kill. HTTP 503. |
| `CADB0568` | `TransactionKillPending` | `KILL TRANSACTION` terminó la transacción, pero su rollback todavía no terminó. Una de sus sentencias se está ejecutando ahora, o el rollback está en curso. El rollback libera los locks cuando termina. Vuelve a enviar el kill para comprobarlo. HTTP 409 / gRPC DEADLINE_EXCEEDED. |
| `CADB0569` | `TransactionKillRollbackFailed` | `KILL TRANSACTION` terminó la transacción, pero su rollback falló. La transacción no puede ejecutar más sentencias ni hacer commit. El nodo de almacenamiento libera sus locks cuando expira la sesión de la transacción. El mismo kill vuelve a devolver este código. HTTP 500 / gRPC INTERNAL. |
| `CADB0600` | `InvalidConfig` | La configuración no es válida, por ejemplo una clave desconocida o un valor no válido. En tiempo de ejecución, un valor de [`SET CLUSTER SETTING`](/docs/runtime-cluster-settings) que rompe una regla entre dos ajustes también lo devuelve. El ajuste no cambia. HTTP 400; gRPC `FAILED_PRECONDITION`. |
| `CADB0847` | `SnapshotTooOld` | La retención eliminó historial que necesita una lectura de snapshot. HTTP 409. Usa un timestamp más reciente o una nueva transacción. |
| `CADB0849` | `ReadOnlyTransaction` | Una escritura, o `nextval()` o `setval()`, en una transacción de solo lectura. La sentencia no cambia nada, y aborta la transacción. HTTP 400; gRPC `FAILED_PRECONDITION`. Consulta [Transacciones de solo lectura](/docs/sql-transactions#read-only-transactions). |
| `CADB0850` | `SnapshotPrecedesBranchFork` | Un snapshot `AS OF SYSTEM TIME` es anterior al [fork de la rama](/docs/time-travel-reads#branch-databases). Consulta la base de datos de origen. HTTP 400, gRPC `FAILED_PRECONDITION`. |

## Errores de backup y restauración {#backup-and-restore-errors}

Solo la API de administración de backups y de recuperación a un punto en el
tiempo genera códigos `CADB07xx`. Cada código corresponde a un estado HTTP
específico. Consulta [Backup y restauración](/docs/backup-and-restore) para ver
la referencia completa.

| Código | Nombre | Cuándo se genera |
| --- | --- | --- |
| `CADB0700` | `BackupNotConfigured` | Se pidió un backup o una restauración, pero `kahuna.backup_dir` no está definido. Los backups se activan de forma explícita. |
| `CADB0701` | `BackupChainInvalid` | Una cadena de backups no empieza en un backup completo, tiene un hueco o un enlace roto con su padre, o contiene un ciclo. |
| `CADB0702` | `BackupNeedsFullBackup` | Reservado, y no se devuelve en la práctica. Cuando un backup incremental no es posible, CamusDB [hace un backup completo](/docs/backup-and-restore#verification-and-a-fallback-for-an-incremental-backup). |
| `CADB0703` | `RestorePointOutOfWindow` | El punto de restauración pedido está fuera de la cobertura recuperable de la cadena. |
| `CADB0704` | `RestoreFailed` | Una restauración falló al copiar la imagen base o al reproducir el [write-ahead log (WAL)](/docs/concepts#wal). |
| `CADB0705` | `BackupParentMissing` | El backup padre que nombra una solicitud incremental no existe. |
| `CADB0706` | `BackupCorruptArtifact` | Un artefacto no coincide con el manifiesto, por ejemplo un archivo que falta o un digest incorrecto. |
| `CADB0707` | `RestoreTargetConflict` | El destino de la restauración existe, o se superpone con una ruta en uso, como la raíz de datos activa. |
| `CADB0708` | `BackupExactCheckpointUnavailable` | El backend de almacenamiento no puede producir un checkpoint exacto (*as-of*) en el corte pedido. |
| `CADB0709` | `BackupUnsupportedFormat` | Un manifiesto o un artefacto está en un formato antiguo o no admitido. |
| `CADB070A` | `BackupRetryableLeadershipLoss` | Se perdió el liderazgo de la partición a mitad de la operación. No se aplicó ningún cambio durable. |
| `CADB070B` | `BackupCancelled` | Quien llama canceló la operación. |
| `CADB070C` | `RemoteRestoreDisabled` | No hay ningún `kahuna.restore_root` configurado, y la opción sin restricciones (*unconfined*) está desactivada. |
| `CADB070D` | `BackupTopologyChanged` | La topología del clúster cambió durante un backup coordinado. Las particiones capturadas no forman un solo corte consistente, y el backup no se publica. |
| `CADB070E` | `BackupNotCoordinator` | Se pidió un backup coordinado en un nodo que no es líder de la partición de metadatos de backups. |
| `CADB070F` | `BackupInsecureRoot` | La raíz de backup o de restauración es un enlace simbólico, o el grupo o cualquier usuario pueden escribir en ella. |
| `CADB0710` | `PitrBootstrapFailed` | Un nodo que se une no pudo inicializarse a partir de una cadena de backups restaurada. Puede faltar la raíz de datos restaurada, su WAL puede no estar vacío, la cadena o el MAC pueden no ser válidos, o el punto inicial puede estar fuera de la ventana del log que conserva el líder. |

## Errores de las extensiones de C# {#c-extension-errors}

Estos códigos cubren la carga de los ensamblados de extensiones y el código que ejecutan. Consulta [Extensiones de C#](/docs/csharp-extensions)
para ver el despliegue y el comportamiento de las transacciones.

| Código | Nombre | Cuándo se genera |
| --- | --- | --- |
| `CADB0800` | `ExtensionPathInvalid` | La ruta de una extensión no es válida, por ejemplo una ruta relativa, o una ruta que aparece dos veces. |
| `CADB0801` | `ExtensionFileNotFound` | Un archivo de extensión configurado no existe. |
| `CADB0802` | `ExtensionNotAnAssembly` | El archivo configurado no es un ensamblado de .NET que se pueda cargar. |
| `CADB0803` | `ExtensionContractMismatch` | La extensión se compiló con un contrato más nuevo que el que admite el servidor. |
| `CADB0804` | `ExtensionDuplicateAssembly` | Dos archivos configurados declaran el mismo nombre y la misma versión de extensión. |
| `CADB0805` | `ExtensionDuplicateMember` | El nombre de un miembro choca con uno integrado, o se define dos veces en una extensión. |
| `CADB0806` | `ExtensionVerificationFailed` | Una extensión segura usa una API o un ensamblado que su política de confianza no permite. |
| `CADB0807` | `ExtensionAssemblyRefused` | Una extensión segura intentó cargar un ensamblado no permitido en tiempo de ejecución. |
| `CADB0808` | `ExtensionInvalidSignature` | Un miembro de una extensión tiene una firma que CamusDB no puede vincular. |
| `CADB0809` | `ExtensionFunctionFailed` | Una función de una extensión lanzó una excepción. |
| `CADB0810` | `ExtensionValueOutOfRange` | Un `NUMERIC` de CamusDB no cabe en un `decimal` de .NET, o un valor devuelto supera el rango de CamusDB. |
| `CADB0811` | `TriggerTypeNotFound` | `CREATE TRIGGER` nombra un tipo CLR que no proporciona ninguna extensión instalada. |
| `CADB0812` | `TriggerTypeAmbiguous` | Más de una extensión instalada proporciona el tipo de trigger nombrado. |
| `CADB0813` | `TriggerTypeInvalid` | El tipo nombrado no implementa el contrato de trigger. |
| `CADB0814` | `TriggerAlreadyExists` | La tabla ya tiene un trigger con ese nombre. |
| `CADB0815` | `TriggerNotFound` | `DROP TRIGGER` nombra un trigger que la tabla no tiene. |
| `CADB0816` | `TriggerTargetInvalid` | Un trigger apunta a un objeto que no es una tabla, como una vista. |
| `CADB0817` | `TriggerBindingMismatch` | La versión instalada de la extensión de un trigger no define su tipo CLR. |
| `CADB0818` | `TriggerFailed` | El código del trigger lanzó una excepción, y se hizo rollback de la sentencia. |
| `CADB0819` | `ExtensionNestingTooDeep` | Los triggers y los procedimientos anidados superaron los 16 niveles. |
| `CADB0820` | `ExtensionStatementRefused` | El SQL de una extensión intentó una sentencia que no está permitida, como DDL. |
| `CADB0821` | `ProcedureNotFound` | `CALL` nombra un procedimiento que no existe en las extensiones instaladas. |
| `CADB0822` | `ProcedureFailed` | El código del procedimiento lanzó una excepción, y se hizo rollback de todos los cambios de la llamada. |
| `CADB0823` | `ExtensionCaughtSqlError` | El código de una extensión capturó un fallo de SQL anidado, pero la transacción solo puede hacer rollback. |
| `CADB0824` | `TransactionRollbackOnly` | Una sentencia falló y abortó la transacción. Las sentencias posteriores se rechazan, y COMMIT hace rollback de la transacción. Consulta [Sentencias que fallan](/docs/sql-transactions#failed-statements). |
| `CADB0825` | `TriggerMutationConflict` | Un trigger `BEFORE` cambió una fila que la sentencia externa leyó y está escribiendo. |
| `CADB0826` | `TriggerQueueTooLarge` | Las filas que se conservan para los triggers `AFTER` superaron `spill_threshold_bytes`. |
| `CADB0827` | `ExtensionManifestInvalid` | Un ensamblado de extensión no tiene un manifiesto válido. |
| `CADB0828` | `ExtensionNotAvailable` | La extensión o la versión pedida no está cargada en este nodo. |
| `CADB0829` | `ExtensionAlreadyInstalled` | La extensión ya está instalada en esta base de datos. |
| `CADB0830` | `ExtensionNotInstalled` | La extensión no está instalada, incluida una extensión cargada que usa `CREATE TRIGGER`. |
| `CADB0831` | `ExtensionRequirementMissing` | Una extensión necesaria no está instalada en la base de datos. |
| `CADB0832` | `ExtensionMemberConflict` | Otra extensión instalada define un miembro con el mismo nombre. |
| `CADB0833` | `ExtensionHasDependents` | Extensiones u objetos dependientes impiden eliminarla, o a la versión de destino le falta un miembro que está en uso. |
| `CADB0834` | `ExtensionNotLoadedOnNode` | Este nodo no carga el build exacto de la extensión instalada. Las sentencias que usan la extensión fallan en este nodo. |
| `CADB0835` | `ExtensionClusterMismatch` | Un nodo del clúster que responde no carga el build de destino de una instalación o una actualización. |
| `CADB0836` | `TriggerRowMappingInvalid` | Una clase de fila tipada de un trigger no coincide con su tabla. El mensaje lista los problemas de mapeo. |

## Errores de C# inline {#inline-c-errors}

Estos códigos cubren las [funciones y los triggers inline](/docs/csharp-extensions#inline-functions).
Los errores de compilación o de política indican las posiciones del código fuente que los causan, cuando están disponibles.

| Código | Nombre | Significado |
| --- | --- | --- |
| `CADB0838` | `InlineFunctionCompileFailed` | La compilación falló o superó su plazo. HTTP 400. |
| `CADB0839` | `InlineFunctionRefused` | El código fuente o la firma está fuera del subconjunto permitido. HTTP 400. |
| `CADB0840` | `InlineFunctionBudgetExceeded` | Una llamada o una activación de un trigger superó un presupuesto de recursos. HTTP 400. |
| `CADB0841` | `InlineFunctionsDisabled` | El flag de creación correspondiente está desactivado, o el build no incluye un compilador. HTTP 400. |
| `CADB0842` | `FunctionAlreadyExists` | Una función ya existe, o el nombre de una función choca con otro. HTTP 409. |
| `CADB0843` | `FunctionNotFound` | Un DDL de funciones o un SHOW CREATE nombró una función inline que no existe. HTTP 404. |
| `CADB0844` | `FunctionHasDependents` | Objetos dependientes impiden eliminar una función o cambiar su firma. HTTP 409. |
| `CADB0845` | `InlineFunctionUnavailableOnNode` | Este nodo no puede compilar el código inline necesario. HTTP 503. |
| `CADB0846` | `TriggerOwnerMissing` | La cuenta del propietario del trigger ya no existe. HTTP 403. |
| `CADB0848` | `InlineDefinitionRateExceeded` | Un usuario que no es superusuario ejecutó más sentencias `CREATE [OR REPLACE] FUNCTION` y `CREATE TRIGGER ... LANGUAGE csharp` de las que permite `max_inline_definitions_per_user_per_minute`. El mensaje indica cuándo se puede ejecutar la siguiente. HTTP 429. |

## Errores de corrupción y de estado interno {#corruption-and-internal-state-errors}

Estos códigos suelen indicar corrupción del almacenamiento o un estado inesperado del motor. Rara vez indican un error común
de la aplicación.

| Código | Nombre | Cuándo se genera |
| --- | --- | --- |
| `CADB0014` | `SystemSpaceCorrupt` | Los metadatos o los datos guardados no se pueden decodificar o no son confiables, por ejemplo un registro del esquema o una fila. |
| `CADB0015` | `TableCorrupt` | Reservado para la detección de corrupción a nivel de tabla. Está definido en la lista principal, pero el camino de código actual rara vez lo devuelve. |
| `CADB0017` | `InvalidIndexLayout` | Reservado para una estructura persistida de índice no válida o una forma no válida de los metadatos de un índice. Está definido, pero el camino de ejecución actual rara vez lo devuelve. |
| `CADB00297` | `InvalidPageOffset` | Reservado para offsets de página de bajo nivel no válidos en las estructuras de almacenamiento. El camino de ejecución actual, basado en KV, rara vez lo devuelve. |
| `CADB0096` | `InvalidInformationSchema` | Reservado para un estado no válido del information schema. Está definido, pero el camino de ejecución público actual rara vez lo lanza. |
| `CADB0097` | `InvalidPageLength` | Reservado para longitudes de página de bajo nivel no válidas en las estructuras de almacenamiento. |
| `CADB0098` | `InvalidPageChecksum` | Reservado para discrepancias de la suma de verificación (*checksum*) de páginas de bajo nivel. |
| `CADB0099` | `InvalidInternalOperation` | CamusDB llegó a un estado interno que no debería ocurrir en el uso normal, por ejemplo un estado imposible del planificador. Un nodo cuyo ajuste `key_range_sharding` no coincide con el enrutamiento de una tabla también lo devuelve cuando una sentencia abre esa tabla. |
| `CADB0540` | `LargeValueCorrupt` | Un valor comprimido o guardado fuera de la fila no se pudo descomprimir, o no coincidió con la suma de verificación que se guardó en la fila. |
| `CADB0541` | `LargeValueNotResolved` | Un camino de lectura interno intentó decodificar un valor fuera de la fila que no se obtuvo antes. Repórtalo. |
| `CADB0837` | `StorageCorrupted` | El motor de almacenamiento encontró daños. HTTP 500; gRPC `DATA_LOSS`. No reintentes, y no lo trates como un resultado vacío. Consulta el [estado del almacenamiento](/docs/cluster#check-storage-health). |

## Guía de reintentos {#retry-guidance}

Por lo general, puedes reintentar después de estos códigos.

- `CADB0502` `TransactionConflict`
- `CADB0503` `SchemaCatchingUp`
- `CADB0504` `TransactionMustRetry`
- `CADB0505` `TransactionLifetimeExceeded`
- `CADB0516` `AuthenticationFailed` después de obtener credenciales nuevas
- `CADB0518` `TooManyAuthAttempts` después de esperar a que pase la ventana del rate limit
- `CADB0520` `UnknownPreparedStatement` después de preparar la sentencia de nuevo
- `CADB0532` `RefreshAlreadyInProgress` cuando termina el refresh en curso
- `CADB0534` `ConcurrentSchemaChange` después de volver a leer la definición actual
- `CADB0535` `SequenceUnavailable` cuando se resuelve la elección de la partición
- `CADB0536` `InsufficientDiskSpace` después de liberar espacio en disco o de bajar el
  umbral
- `CADB070A` `BackupRetryableLeadershipLoss` cuando se elige un líder
- `CADB070D` `BackupTopologyChanged` cuando la membresía del clúster es estable

`CADB0509` `TransactionFinalizeUnresolved` necesita otro tipo de reintento:
envía de nuevo el mismo `COMMIT` o `ROLLBACK` para el mismo ID de transacción. No inicies una nueva transacción ni vuelvas a ejecutar las sentencias. Es posible que el commit original ya se haya aplicado en el servidor.

Estos códigos suelen significar que debes cambiar la solicitud antes de reintentar.

- `CADB0010` `DatabaseDoesntExist`
- `CADB0012` `DatabaseAlreadyExists`
- `CADB0018` `DatabaseNameReserved`
- `CADB0400` `InvalidInput`
- `CADB0404` `UnknownColumn`
- `CADB0406` `SqlSyntaxError`
- `CADB0408` `SchemaLimitExceeded`
- `CADB0409` `InvalidAsOfSystemTime`
- `CADB0410` `MalformedVector`
- `CADB0411` `VectorDimensionMismatch`
- `CADB0412` `InvalidVectorValue`
- `CADB0413` `StatementTooDeeplyNested`
- `CADB0300` `DuplicateUniqueKeyValue`
- `CADB0301` `NotNullViolation`
- `CADB0302` `ValueTooLong`
- `CADB0303` `CheckConstraintViolation`
- `CADB0506` `TransactionMutationLimitExceeded`
- `CADB0507` `SpillStorageUnavailable`
- `CADB0508` `DatabaseHasLiveDescendants`
- `CADB0510` `OrphanNotFound`
- `CADB0511` `CommentTooLong`
- `CADB0512` `UserAlreadyExists`
- `CADB0513` `UserDoesNotExist`
- `CADB0514` `UnsupportedAuthPlugin`
- `CADB0515` `InvalidPrivilege`
- `CADB0517` `InsufficientPrivilege`
- `CADB0519` `InsecureTransport`
- `CADB0521` `PreparedStatementLimitExceeded`
- `CADB0522` `AnalyzeRequiresNoPendingWrites`
- `CADB0523` `ViewDoesntExist`
- `CADB0524` `ViewAlreadyExists`
- `CADB0525` `ViewNotUpdatable`
- `CADB0526` `ViewColumnNotUpdatable`
- `CADB0527` `ViewCheckOptionViolated`
- `CADB0528` `ViewRecursionDetected`
- `CADB0529` `CannotChangeViewShape`
- `CADB0530` `DependentObjectsExist`
- `CADB0531` `MaterializedViewNotPopulated`
- `CADB0533` `FeatureNotSupported`
- `CADB0537` `SnapshotPrecedesContentsGeneration`
- `CADB0538` `StatementNotAllowedInTransaction`
- `CADB0539` `BranchSnapshotProtectionLost`
- `CADB0700` `BackupNotConfigured`
- `CADB0702` `BackupNeedsFullBackup`
- `CADB0703` `RestorePointOutOfWindow`
- `CADB0705` `BackupParentMissing`
- `CADB0707` `RestoreTargetConflict`
- `CADB070C` `RemoteRestoreDisabled`
- `CADB070E` `BackupNotCoordinator`
- `CADB0849` `ReadOnlyTransaction`
- `CADB0850` `SnapshotPrecedesBranchFork`

Estos códigos suelen necesitar que un operador investigue. Un reintento antes de la investigación rara vez ayuda.

- `CADB0014` `SystemSpaceCorrupt`
- `CADB0099` `InvalidInternalOperation`
- `CADB0701` `BackupChainInvalid`
- `CADB0704` `RestoreFailed`
- `CADB0706` `BackupCorruptArtifact`
- `CADB070F` `BackupInsecureRoot`

## Páginas relacionadas {#related-pages}

- [API HTTP](/docs/http-api)
- [API gRPC](/docs/grpc-api)
- [Transacciones y aislamiento](/docs/serializable-transactions)
- [Límites de las transacciones](/docs/transaction-limits)
- [Reintentos y conflictos](/docs/serializable-retries)
- [Transacciones distribuidas y HLC](/docs/distributed-transactions)
- [Cambios de esquema distribuidos](/docs/distributed-schema)
- [Ramas de base de datos](/docs/database-branching)
- [Recuperar objetos eliminados](/docs/recover-dropped-objects)
- [Lecturas históricas](/docs/time-travel-reads)
- [Comentarios del esquema](/docs/comment-on)
- [Autenticación y autorización](/docs/sql-authentication)
- [Extensiones de C#](/docs/csharp-extensions)
