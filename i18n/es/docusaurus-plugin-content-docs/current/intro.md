---
sidebar_position: 1
description: "Instala CamusDB y ejecuta tu primer SQL: crea una base de datos y una tabla, inserta y consulta filas, y agrega un índice desde camus-cli, la Web Console o el playground del navegador."
translation_source: 5586133b0226811bccca5ff9dadce8f72f802add
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

import CamusPlayground, {tutorialExamples} from '@site/src/components/CamusPlayground';

# Tutorial de CamusDB

Este tutorial te lleva de la instalación a tus primeras consultas SQL. Inicias
un nodo de CamusDB, creas una base de datos y una tabla, y después consultas y
cambias filas. Puedes usar el shell de terminal `camus-cli` o la Web Console.
También puedes probar los pasos primero en el playground del navegador.

CamusDB es una base de datos SQL distribuida de código abierto, con un motor
relacional completo. El SQL de este tutorial funciona igual en un nodo y en un
clúster. Esto significa que puedes empezar con poco y agregar nodos después.
Para ver qué agrega CamusDB a una base de datos de un solo nodo, lee
[¿Por qué CamusDB?](/docs/why-camusdb).

## Pruébalo en tu navegador {#try-it-in-your-browser}

Puedes ejecutar los comandos del tutorial aquí antes de instalar nada. El
playground empieza con una base de datos `playground`. También puedes crear una
base de datos y seleccionarla con el selector de bases de datos.

Cada paso explica su SQL. Para ejecutar un paso, haz clic en **Ejecutar**, y
después haz clic en **Siguiente**. **Siguiente** se habilita cuando el paso
actual se ejecuta sin errores. Esto significa que los pasos se ejecutan en
orden. **Anterior** vuelve a un paso anterior. También puedes editar el SQL
antes de ejecutarlo.

<CamusPlayground
  compact
  guided
  seedScript=""
  examples={tutorialExamples}
  initialSql={tutorialExamples[0].sql}
  runExampleOnSelect={false}
  title="Ejecuta el tutorial aquí"
  description="Este es el motor real de CamusDB compilado a WebAssembly, como un solo nodo en memoria en esta pestaña del navegador."
/>

## Recorrido en video {#video-walkthrough}

<div className="video-embed">
  <iframe
    src="https://www.youtube.com/embed/ZgoMD2gXaWA"
    title="Video del tutorial de CamusDB"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    allowFullScreen
  />
</div>

## Inicia CamusDB {#start-camusdb}

Cada una de las siguientes pestañas inicia un nodo standalone, con HTTP en el
puerto `5095` y gRPC en el puerto `5096`. Para instalar el servidor como
servicio y para actualizarlo, consulta
[Instalación del servidor](/docs/server-installation).

<Tabs groupId="camusdb-install" defaultValue="nuget">
<TabItem value="nuget" label="Herramienta de NuGet">

Instala el [SDK de .NET 10](https://dotnet.microsoft.com/en-us/download/dotnet/10.0).
Después instala el servidor como herramienta global e inícialo.

```bash
dotnet tool install --global CamusDB.Server
camusdb
```

</TabItem>
<TabItem value="homebrew" label="Homebrew">

En macOS o Linux, instálalo con [Homebrew](https://brew.sh). El paquete del
servidor incluye su runtime de .NET. No necesitas instalar .NET para ejecutarlo.

```bash
brew install camusdb/tap/camusdb
camusdb
```

</TabItem>
<TabItem value="docker" label="Docker">

Con Docker en ejecución, inicia la imagen publicada.

```bash
docker run --rm \
  -p 5095:5095 \
  -p 5096:5096 \
  -v camus-data:/data \
  --name camusdb camusdb/camusdb:latest
```

Los datos se guardan en el volumen `camus-data` y se conservan cuando el
contenedor termina. Para detener el contenedor, presiona Ctrl+C.

</TabItem>
</Tabs>

Deja el servidor en ejecución y abre otra terminal para el cliente SQL.

## Conéctate con un cliente SQL {#connect-with-the-sql-shell}

Elige el shell de terminal o la Web Console. Los dos se conectan al nodo que
iniciaste y ejecutan el mismo SQL. Para instalarlos necesitas el SDK de .NET 10,
también si instalaste el servidor con Homebrew o Docker.

<Tabs groupId="camusdb-client" defaultValue="cli">
<TabItem value="cli" label="camus-cli">

Instala el [shell de SQL](/docs/camus-cli) y ábrelo en otra terminal.

```bash
dotnet tool install --global CamusDB.SqlSh
camus-cli
```

El shell se conecta al servidor local. Prueba gRPC en el puerto `5096`. Si eso
falla, prueba REST en el puerto `5095`. El prompt `camus>` indica que ya puedes
escribir SQL.

</TabItem>
<TabItem value="webconsole" label="Web Console">

Instala la [Web Console](/docs/web-console) y conéctala al servidor local.

```bash
dotnet tool install --global CamusDB.WebConsole
camusdb-webconsole --endpoint http://localhost:5095
```

La consola abre tu navegador en `http://127.0.0.1:5164`. Escribe SQL en el
editor y haz clic en **Run statement**, o presiona Ctrl/Cmd+Enter. Para ejecutar
varias sentencias en orden, usa **Run script** (Alt+X). Los resultados aparecen
en pestañas.

Para cambiar la conexión, como el endpoint o las credenciales, usa
**Configure**. Para ejecutar la consola en un contenedor, sigue las
[instrucciones para Docker](/docs/web-console#run-it-with-docker).

</TabItem>
</Tabs>

## Crea una base de datos {#create-a-database}

Crea la base de datos del tutorial en el prompt o en el editor de tu cliente.

```camussql
CREATE DATABASE factory;
```

Después selecciónala para los siguientes pasos.

- **camus-cli:** ejecuta `USE factory;`. En una sesión posterior, puedes
  iniciar el shell con `camus-cli factory`.
- **Web Console:** haz clic en `factory` en la barra lateral de bases de datos,
  o selecciónala como base de datos de la sesión en **Configure**.

La base de datos debe existir antes de que la selecciones.

## Crea una tabla {#create-a-table}

Crea una tabla para robots.

```camussql
CREATE TABLE robots (
  id OID PRIMARY KEY NOT NULL,
  name STRING NOT NULL,
  kind STRING NOT NULL,
  year INT64 DEFAULT (2024)
);
```

| Columna | Tipo | Notas |
| --- | --- | --- |
| `id` | `OID` | La clave primaria, un identificador de objeto. |
| `name` | `STRING` | El nombre del robot. Obligatoria. |
| `kind` | `STRING` | La categoría o familia de modelos. Obligatoria. |
| `year` | `INT64` | Opcional, con un valor por defecto. |

Para identificadores UUID, usa el tipo nativo `UUID`. Una columna `UUID` guarda
un valor compacto de 128 bits, y las claves de su índice son más pequeñas que
las de la forma de texto.

## Inspecciona el esquema {#inspect-the-schema}

Muestra las tablas de la base de datos actual.

```camussql
SHOW TABLES;
```

```text
┌────────┐
│ tables │
├────────┤
│ robots │
└────────┘
1 rows in set (00:00:00.0526560)
```

Muestra las columnas de `robots`.

```camussql
SHOW COLUMNS FROM robots;
```

```text
┌───────┬────────┬──────┬─────┬─────────┬───────┐
│ Field │ Type   │ Null │ Key │ Default │ Extra │
├───────┼────────┼──────┼─────┼─────────┼───────┤
│ id    │ OID    │ NO   │ PRI │ NULL    │       │
│ name  │ STRING │ NO   │     │ NULL    │       │
│ kind  │ STRING │ NO   │     │ NULL    │       │
│ year  │ INT64  │ YES  │     │ 2024    │       │
└───────┴────────┴──────┴─────┴─────────┴───────┘
4 rows in set (00:00:00.0006060)
```

`DESCRIBE robots` devuelve el mismo resultado.

Muestra la definición SQL de la tabla.

```camussql
SHOW CREATE TABLE robots;
```

```text
┌────────┬──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Table  │ Create Table                                                                                                                                     │
├────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ robots │ CREATE TABLE `robots` ( `id` OID NOT NULL, `name` STRING NOT NULL, `kind` STRING NOT NULL, `year` INT64 NULL DEFAULT(2024), PRIMARY KEY (`id`)); │
└────────┴──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
1 rows in set (00:00:00.0002822)
```

## Inserta filas {#insert-rows}

Inserta una fila.

```camussql
INSERT INTO robots (id, name, kind, year)
VALUES (GEN_ID(), 'R2-D2', 'utility', 1977);
```

Inserta varias filas con una sola sentencia.

```camussql
INSERT INTO robots (id, name, kind, year)
VALUES
  (GEN_ID(), 'C-3PO', 'protocol', 1977),
  (GEN_ID(), 'T-800', 'android', 1984);
```

Usa `DEFAULT` para el valor por defecto de una columna.

```camussql
INSERT INTO robots (id, name, kind, year)
VALUES (GEN_ID(), 'K-2SO', 'security', DEFAULT);
```

## Consulta filas {#query-rows}

Selecciona las filas de la tabla.

```camussql
SELECT id, name, kind, year FROM robots ORDER BY year ASC;
```

```text
┌──────────────────────────┬───────┬──────────┬──────┐
│ id                       │ name  │ kind     │ year │
├──────────────────────────┼───────┼──────────┼──────┤
│ 6a3dd713d615ae230488d7f2 │ R2-D2 │ utility  │ 1977 │
│ 6a3dd71bd615ae230488d7f4 │ C-3PO │ protocol │ 1977 │
│ 6a3dd71bd615ae230488d7f5 │ T-800 │ android  │ 1984 │
│ 6a3dd726d615ae230488d7f8 │ K-2SO │ security │ 2024 │
└──────────────────────────┴───────┴──────────┴──────┘
4 rows in set (00:00:00.0232238)
```

Filtra el resultado con una cláusula `WHERE`.

```camussql
SELECT name, year FROM robots WHERE year >= 1980;
```

```text
┌───────┬──────┐
│ name  │ year │
├───────┼──────┤
│ T-800 │ 1984 │
│ K-2SO │ 2024 │
└───────┴──────┘
2 rows in set (00:00:00.0298712)
```

`LIKE` e `ILIKE` comparan con un patrón. `ILIKE` no distingue entre mayúsculas y minúsculas.

```camussql
SELECT id, name FROM robots WHERE name ILIKE 'r%';
```

```text
┌──────────────────────────┬───────┐
│ id                       │ name  │
├──────────────────────────┼───────┤
│ 6a3dd713d615ae230488d7f2 │ R2-D2 │
└──────────────────────────┴───────┘
1 rows in set (00:00:00.0254039)
```

Calcula agregados sobre las filas. Un alias como `AS robots` da nombre a la columna del resultado.

```camussql
SELECT COUNT(*) AS robots FROM robots;
```

```text
┌────────┐
│ robots │
├────────┤
│ 4      │
└────────┘
1 rows in set (00:00:00.0004500)
```

```camussql
SELECT MIN(year) AS oldest, MAX(year) AS newest FROM robots;
```

```text
┌────────┬────────┐
│ oldest │ newest │
├────────┼────────┤
│ 1977   │ 2024   │
└────────┴────────┘
1 rows in set (00:00:00.0003960)
```

## Crea un índice {#create-an-index}

Un índice permite que CamusDB encuentre las filas que coinciden sin hacer un
scan de la tabla.

```camussql
CREATE INDEX robots_kind_idx ON robots (kind);
```

Inspecciona los índices.

```camussql
SHOW INDEXES FROM robots;
```

```text
┌────────┬────────────┬─────────────────┬─────────┬─────────┬────────────┬────────────┬─────────┐
│ Table  │ Non_unique │ Key_name        │ Columns │ Include │ Index_type │ Directions │ Comment │
├────────┼────────────┼─────────────────┼─────────┼─────────┼────────────┼────────────┼─────────┤
│ robots │ 0          │ ~pk             │ id      │         │ ORDERED    │ ASC        │ null    │
│ robots │ 1          │ robots_kind_idx │ kind    │         │ ORDERED    │ ASC        │ null    │
└────────┴────────────┴─────────────────┴─────────┴─────────┴────────────┴────────────┴─────────┘
2 rows in set (00:00:00.0003500)
```

`~pk` es el índice único de la clave primaria.

## Cambia el nombre de objetos del esquema {#rename-schema-objects}

Puedes cambiar el nombre de tablas y columnas. Cambiar un nombre no reescribe las filas.

```camussql
ALTER TABLE robots RENAME COLUMN kind TO category;
ALTER TABLE robots RENAME TO machines;
```

## Actualiza filas {#update-rows}

CamusDB exige una cláusula `WHERE` en `UPDATE`. PostgreSQL y MySQL no la exigen.
Para actualizar todas las filas, escribe `WHERE true`.

```camussql
UPDATE machines
SET year = 1982
WHERE name = 'T-800';
```

Comprueba el cambio.

```camussql
SELECT name, year
FROM machines
WHERE name = 'T-800';
```

```text
┌───────┬──────┐
│ name  │ year │
├───────┼──────┤
│ T-800 │ 1982 │
└───────┴──────┘
1 rows in set (00:00:00.0006807)
```

## Elimina filas {#delete-rows}

`DELETE` también exige una cláusula `WHERE`. Para eliminar todas las filas,
escribe `WHERE true`.

```camussql
DELETE FROM machines
WHERE name = 'K-2SO';
```

## Próximos pasos {#next-steps}

- [Descripción general de SQL](/docs/sql)
- [Tipos de datos](/docs/data-types)
- [Tablas y columnas](/docs/sql-schema)
- [SELECT](/docs/sql-queries), para filtrar y agrupar
- [Joins y subconsultas](/docs/joins-and-subqueries)

## Conecta una aplicación {#connect-an-application}

Los drivers conectan una aplicación con CamusDB.

- [Driver de .NET](/docs/dotnet-driver)
- [Conector de TypeScript](/docs/typescript-connector)
- [Driver de Python](/docs/python-driver)

Los drivers vinculan parámetros y gestionan transacciones. También tienen
helpers para los conflictos que se pueden reintentar.

## Explora aplicaciones de ejemplo completas {#explore-complete-sample-applications}

Los [ejemplos avanzados](/docs/advanced-samples) son aplicaciones completas,
como un banco y una tienda en línea. Muestran patrones como los reintentos y la
idempotencia.

## Lee el libro de CamusDB {#read-the-camusdb-book}

[CamusDB: De PostgreSQL y MySQL al SQL distribuido](/docs/book) amplía este
tutorial con ejemplos de ensayos de migración y de reintentos de transacciones.
Léelo en línea o descárgalo en inglés o en español.
