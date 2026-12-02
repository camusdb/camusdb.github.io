---
sidebar_position: 2
description: "Usa el SQL que ya conoces con CamusDB. Acepta las formas de expresión comunes de PostgreSQL, así que el SQL de los ORM y de las herramientas de PostgreSQL suele necesitar pocos cambios."
translation_source: 0e765d834917a82c8c26b352f6df6a5bcfda9b83
---

# Descripción general de SQL

Usas CamusDB con SQL. Las consultas y las herramientas que usas con otras bases
de datos relacionales funcionan de la misma forma. Las
[formas de expresión comunes de PostgreSQL](/docs/sql-expression-syntax), como
los casts con `::`, funcionan en CamusDB. Esto significa que el SQL de un ORM o
de una herramienta de PostgreSQL suele necesitar pocos cambios. Cuando CamusDB es
diferente, estas páginas lo dicen.

Desde el código de una aplicación, ejecuta SQL con el driver de
[.NET](/docs/dotnet-driver), de [TypeScript](/docs/typescript-connector) o de
[Python](/docs/python-driver). Los drivers vinculan los valores y se encargan del
transporte. Para el uso interactivo, usa [camus-cli](/docs/camus-cli) o la
[Web Console](/docs/web-console).

La tabla lista las funcionalidades principales del dialecto.

| Área | Funcionalidades |
| --- | --- |
| Esquema | Restricciones `CHECK` / claves foráneas / secuencias / columnas de identidad / vistas / vistas materializadas |
| Consultas | Joins internos, externos izquierdos y derechos, y cruzados / subconsultas / CTE recursivas / `LATERAL` / listas `VALUES` / agregados / funciones de ventana |
| Escrituras | `INSERT ... SELECT` / `UPDATE ... FROM` / `DELETE ... USING` / `ON CONFLICT` / `RETURNING` |
| Otras | Transacciones Serializable / lecturas históricas / búsqueda vectorial / TTL por fila / usuarios y permisos |

Este ejemplo crea una tabla y lee de ella.

```camussql
CREATE DATABASE IF NOT EXISTS app;

CREATE TABLE robots (
  id OID PRIMARY KEY NOT NULL,
  name STRING NOT NULL,
  year INT64 DEFAULT (2024)
);

CREATE INDEX robots_year_idx ON robots (year DESC);

INSERT INTO robots (id, name, year)
VALUES (GEN_ID(), 'R2-D2', 1977);

SELECT id, name, year
FROM robots
WHERE year >= 1970
ORDER BY year DESC;
```

Esta página cubre las reglas que se aplican a todas las sentencias, y enlaza
cada sentencia con su página.

## Identificadores y mayúsculas {#identifiers-and-case}

Las palabras clave no distinguen entre mayúsculas y minúsculas. Los nombres de
los objetos del esquema, como tablas y columnas, se guardan con las mayúsculas y
minúsculas que usas al crearlos o al cambiarles el nombre. Las búsquedas
posteriores ignoran las mayúsculas y minúsculas.

```camussql
CREATE TABLE Robots (
  Id OID PRIMARY KEY NOT NULL,
  RobotName STRING NOT NULL
);

INSERT INTO robots (id, robotname) VALUES (GEN_ID(), 'R2-D2');
SELECT ROBOTNAME FROM ROBOTS;
```

`robots` y `ROBOTS` hacen referencia a la misma tabla que `Robots`. Las
sentencias `SHOW`, como `SHOW CREATE TABLE`, muestran los nombres originales. En
el resultado de una consulta, una columna tiene el nombre que escribiste en la
lista del select, por ejemplo `ROBOTNAME`.

Dos nombres que solo difieren en mayúsculas y minúsculas son el mismo nombre.
Esto significa que `Robots` y `robots` no pueden ser dos tablas de la misma base
de datos. La segunda tabla devuelve `CADB0013`. Una tabla tampoco puede tener una
columna `RobotName` y otra `robotname`, y la segunda columna devuelve
`CADB0403`.

### Acentos graves {#backticks}

Usa acentos graves para un identificador que es una palabra clave reservada o un
nombre de tipo.

```camussql
CREATE TABLE `order` (
  id INT64 PRIMARY KEY,
  `select` STRING NOT NULL,
  `date` DATE
);

SELECT `select`, `date`
FROM `order`;
```

Algunos nombres de columna comunes necesitan acentos graves, por ejemplo `date`
y `user`. Las palabras clave como `END` y `OVER` también son reservadas. Una
columna llamada `end` necesita ``SELECT `end` FROM events``.

## Literales {#literals}

Los literales de cadena usan comillas simples o dobles. Las dos formas son
iguales.

```camussql
SELECT "literal text", 'literal text';
```

Ten en cuenta que esto es diferente de PostgreSQL, donde las comillas dobles
encierran un identificador. En CamusDB, `"name"` es una cadena. Usa acentos
graves para los identificadores.

Para el formato de los literales de cada tipo, consulta
[Tipos de datos](/docs/data-types).

## Comentarios {#comments}

Puedes usar comentarios de línea y comentarios de bloque. Un comentario puede ir
en cualquier lugar donde puede ir un espacio.

```camussql
-- Un comentario de línea termina al final de la línea.
SELECT id, name
FROM robots
WHERE year >= 1980; -- solo los robots más nuevos

/*
  Un comentario de bloque puede ocupar varias líneas.
*/
SELECT id, name
FROM robots /* o ir dentro de una línea */
WHERE year < 1980;
```

Los comentarios de bloque no se anidan. El primer `*/` termina el comentario. Un
comentario de bloque que no se cierra devuelve `CADB0406`.

Un marcador de comentario dentro de un literal de cadena es texto.

```camussql
SELECT 'not -- a comment' AS value;
```

`--` inicia un comentario en todos los demás lugares. Esto significa que
`SELECT 10 FROM t --5` se lee como `SELECT 10 FROM t`. Para restar un número
negativo, escribe `10 - -5`, con un espacio.

## Mapa de sentencias {#statement-map}

### Esquema {#schema}

| Tarea | Página |
| --- | --- |
| Crear bases de datos, cambiarles el nombre y eliminarlas | [Bases de datos](/docs/databases) |
| Crear una rama de una base de datos | [Ramas de base de datos](/docs/database-branching) |
| Restaurar una base de datos o una tabla eliminada | [Recuperar objetos eliminados](/docs/recover-dropped-objects) |
| Tablas, columnas y `ALTER TABLE` | [Tablas y columnas](/docs/sql-schema) |
| Tipos de columna y literales | [Tipos de datos](/docs/data-types) |
| `CHECK` y `NOT NULL` | [Restricciones CHECK](/docs/check-constraints) |
| Integridad entre filas padre e hijas | [Claves foráneas](/docs/foreign-keys) |
| `CREATE INDEX`, `DROP INDEX` e índices de cobertura | [Índices](/docs/sql-indexes) |
| Índices GIN para JSONB | [Índices JSON](/docs/json#gin-indexes) |
| Secuencias y columnas de identidad | [Secuencias](/docs/sequences) |
| Descripciones de los objetos del esquema | [Comentarios del esquema](/docs/comment-on) |
| Compresión de columnas y almacenamiento fuera de la fila | [Valores grandes](/docs/storage-layout) |
| Una consulta guardada | [Vistas](/docs/views) |
| El resultado guardado de una consulta y `REFRESH MATERIALIZED VIEW` | [Vistas materializadas](/docs/materialized-views) |

### Lectura y escritura {#read-and-write}

| Tarea | Página |
| --- | --- |
| `SELECT` / filtrado / agrupación / ordenamiento / paginación | [SELECT](/docs/sql-queries) |
| Consultas intermedias con nombre, con `WITH` | [Consultas WITH](/docs/sql-queries#with-queries) |
| Joins, subconsultas, tablas derivadas | [Joins y subconsultas](/docs/joins-and-subqueries) |
| `UNION`, `INTERSECT`, `EXCEPT`, incluido `ALL` | [Combina resultados de consultas](/docs/sql-queries#set-operations) |
| Rankings / totales acumulados / comparaciones entre filas | [Funciones de ventana](/docs/sql-queries#window-functions) |
| `FOR UPDATE`, `NOWAIT`, `SKIP LOCKED` | [Toma un lock sobre las filas antes de actualizarlas](/docs/sql-queries#for-update) |
| Un `SELECT` que no lee ninguna tabla | [SELECT sin FROM](/docs/sql-fromless-select) |
| Un snapshot histórico | [Lecturas históricas](/docs/time-travel-reads) |
| `INSERT` / `UPDATE` / `DELETE` / escrituras con join / `LIMIT` en escrituras | [Insertar, actualizar y eliminar](/docs/sql-writes) |
| `RETURNING` en una escritura | [Devolver las filas cambiadas](/docs/sql-writes#returning) |
| `ON CONFLICT`, `UPSERT` | [Omite o actualiza las filas en conflicto](/docs/sql-writes#on-conflict) |
| `INSERT ... SELECT` y CTAS | [Copiar resultados de consultas](/docs/insert-select-and-ctas) |
| `TRUNCATE`, que vacía una tabla | [TRUNCATE TABLE](/docs/truncate-table) |
| Documentos JSONB, operadores y actualizaciones | [Documentos JSON](/docs/json) |
| Casts / arrays / formas de expresión al estilo de PostgreSQL | [Sintaxis de expresiones de PostgreSQL](/docs/sql-expression-syntax) |
| Funciones escalares | [Funciones](/docs/functions) |
| Generar filas con `generate_series` | [Funciones que devuelven conjuntos](/docs/functions-set-returning) |
| `CREATE FUNCTION` y `CREATE TRIGGER` con C# en línea / DLL de extensiones / procedimientos con `CALL` | [Extensiones de C#](/docs/csharp-extensions) |
| Vectores y búsqueda de vecinos más cercanos | [Búsqueda vectorial](/docs/vector-search) |
| Expiración de filas | [TTL por fila](/docs/row-level-ttl) |

### Transacciones, rendimiento e inspección {#transactions-performance-and-inspection}

| Tarea | Página |
| --- | --- |
| `BEGIN` / `COMMIT` / `ROLLBACK` / aislamiento / locks | [Transacciones en SQL](/docs/sql-transactions) |
| Comportamiento de los snapshots y garantías de aislamiento | [Transacciones y aislamiento](/docs/serializable-transactions) |
| Reintentar una transacción después de un conflicto | [Reintentos y conflictos](/docs/serializable-retries) |
| Límites de tamaño y de duración de las transacciones | [Límites de las transacciones](/docs/transaction-limits) |
| `SET TRANSACTION PRIORITY` | [Prioridad de las transacciones](/docs/transaction-priority) |
| Cómo se elige un plan | [Planificación de consultas](/docs/query-planning) |
| Cómo leer un plan | [EXPLAIN](/docs/explain) |
| Las estimaciones detrás de un plan | [SHOW STATISTICS](/docs/show-statistics) |
| Actualizar las estadísticas del optimizador con `ANALYZE` | [ANALYZE automático](/docs/automatic-analyze) |
| Guardar en caché las lecturas repetidas | [Caché de resultados de consultas](/docs/query-result-cache) |
| Hacer spill de los buffers grandes de una consulta a archivos temporales | [Spill a disco](/docs/spill-to-disk) |
| Scans en todo el clúster | [Consultas distribuidas](/docs/distributed-queries) |
| Aprender rutas para el SQL repetido | [Recomendaciones de enrutamiento de SQL](/docs/sql-routing-advice) |
| Líderes de partición / réplicas / carga con `SHOW PARTITIONS` | [Particiones de Raft](/docs/sql-inspection#raft-partitions) |
| La ubicación de los rangos de una tabla o un índice | [SHOW RANGES](/docs/show-ranges) |
| Consultas activas, conexiones y `CANCEL QUERY` | [Actividad de consultas](/docs/query-activity) |
| Transacciones abiertas y `KILL TRANSACTION` | [Actividad de consultas](/docs/query-activity#open-transactions) |
| Sentencias que superaron un umbral de consulta lenta | [Log de consultas lentas](/docs/slow-query-log) |
| Costos de las consultas repetidas con `SHOW STATEMENT STATS` | [Estadísticas de sentencias](/docs/statement-stats) |
| Lecturas y escrituras de índices con `SHOW INDEX USAGE` | [Uso de índices](/docs/index-usage) |
| Métricas de almacenamiento y de replicación con `SHOW ENGINE STATS` | [Estadísticas del motor](/docs/engine-stats) |
| Configuración efectiva con `SHOW VARIABLES` | [SHOW VARIABLES](/docs/show-variables) |
| Placeholders y handles de sentencias preparadas | [Parámetros y sentencias preparadas](/docs/prepared-statements) |
| Una sentencia generada con mucho anidamiento | [Límite de anidamiento de sentencias](/docs/statement-nesting-limit) |
| Listar las bases de datos / tablas / columnas / índices | [Inspeccionar la base de datos](/docs/sql-inspection) |
| Usuarios, contraseñas, `GRANT` y `REVOKE` | [Autenticación y autorización](/docs/sql-authentication) |
| `SET`/`RESET CLUSTER SETTING` y `SHOW CLUSTER SETTINGS` | [Ajustes del clúster en tiempo de ejecución](/docs/runtime-cluster-settings) |
