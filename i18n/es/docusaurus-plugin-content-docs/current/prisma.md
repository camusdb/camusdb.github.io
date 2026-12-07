---
sidebar_position: 7.35
translation_source: d7d18096bb07683cb068957fe97029d1dc17c6f8
---

# Prisma

`@camusdb/prisma-adapter` permite que una aplicación de TypeScript use
[Prisma](https://www.prisma.io/typescript) Client con CamusDB. Defines modelos en
un esquema de Prisma, y usas el cliente con tipos generado sobre REST o gRPC. El
paquete también tiene `camusdb-prisma`, una CLI que traduce y aplica migraciones
de esquema, con un historial registrado.

Úsalo si quieres la API basada en modelos de Prisma. Para SQL directo o para la
administración de bases de datos, usa el
[conector de TypeScript](/docs/typescript-connector) en el que se basa el
adaptador. El código fuente y una aplicación de ejemplo están en
[camusdb-prisma](https://github.com/camusdb/camusdb-prisma). Esta página describe
la versión 0.2.0 del adaptador.

## Instala el paquete {#install}

El adaptador necesita Prisma 7.10 o posterior (7.x u 8.x), el driver `camusdb`
0.15.0 o posterior, y Node.js `^20.19.0 || >=22.12.0`. El repositorio lo prueba
contra CamusDB 0.16.

```bash
npm install @camusdb/prisma-adapter camusdb @prisma/client
npm install --save-dev prisma
```

Mantén `prisma` y `@prisma/client` en la misma versión. Para iniciar un
servidor, consulta la [guía de instalación](/docs/intro). Los ejemplos usan REST
en `http://localhost:5095`.

## Define y genera un cliente {#define-and-generate-a-client}

Crea `prisma/schema.prisma`:

```text title="prisma/schema.prisma"
generator client {
  provider = "prisma-client"
  output   = "../generated/prisma"
}

datasource db {
  provider     = "mysql"
  relationMode = "prisma"
}

model User {
  id    String  @id @default(uuid())
  email String  @unique
  name  String?
  posts Post[]
}

model Post {
  id        String  @id @default(uuid())
  title     String
  published Boolean @default(false)
  authorId  String
  author    User    @relation(fields: [authorId], references: [id])

  @@index([authorId])
}
```

`provider = "mysql"` selecciona el dialecto de SQL que genera Prisma. El
adaptador reescribe las partes que son diferentes en CamusDB, y envía las
sentencias a través del driver de CamusDB. CamusDB no tiene un endpoint del
protocolo de red de MySQL.

Con `relationMode = "prisma"`, Prisma gestiona las relaciones, y la base de
datos no tiene claves foráneas. Mantén índices en las columnas que hacen la
referencia, como en `authorId` arriba. Antes de elegir un modo, consulta
[Elige cómo se aplican las relaciones](#choose-relation-enforcement).

Agrega la configuración de la CLI de Prisma:

```ts title="prisma.config.ts"
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: './prisma/schema.prisma',
  datasource: { url: 'mysql://camusdb@localhost:5095/camusdb' },
});
```

`prisma migrate diff` necesita esta URL de MySQL, pero no la abre. La conexión
de CamusDB se configura por separado.

Genera el cliente y aplica la primera migración:

```bash
npx prisma generate
export CAMUSDB_URL="Endpoint=http://localhost:5095;Database=app"
npx camusdb-prisma migrate dev --name init
```

La CLI crea la base de datos si no existe. Si gestionas la creación de bases de
datos por separado, pasa `--no-create-database`.

## Consulta tus modelos {#query-your-models}

En una aplicación ESM, en la raíz del proyecto:

```ts
import { PrismaCamusDb } from '@camusdb/prisma-adapter';
import { PrismaClient } from './generated/prisma/client.js';

const adapter = new PrismaCamusDb({
  endpoint: 'http://localhost:5095',
  database: 'app',
});
const prisma = new PrismaClient({ adapter });

try {
  const user = await prisma.user.create({
    data: { email: 'ada@example.com', name: 'Ada' },
  });
  await prisma.post.create({
    data: { title: 'First post', published: true, authorId: user.id },
  });

  const authors = await prisma.user.findMany({
    where: { posts: { some: { published: true } } },
    include: { posts: true },
  });
  console.log(authors);
} finally {
  await prisma.$disconnect();
}
```

`PrismaCamusDb` también recibe una cadena de conexión, por ejemplo de la variable
de entorno de arriba:

```ts
const connectionString = process.env.CAMUSDB_URL;
if (!connectionString) throw new Error('Set CAMUSDB_URL');
const adapter = new PrismaCamusDb(connectionString);
```

El objeto de opciones recibe los ajustes de conexión de `CamusClient`, también
la autenticación y `protocol: 'grpc'`. Para gRPC, usa el endpoint gRPC (el puerto
5096 por defecto), e instala las dependencias opcionales de gRPC del conector.
Consulta las [opciones de conexión](/docs/typescript-connector#connection-options).

Prisma lee las relaciones incluidas con sentencias separadas. La estrategia de
joins de relaciones de Prisma está desactivada. Necesita funciones de agregado
JSON de MySQL.

Los filtros de relaciones, como `some` y `none`, funcionan en `findMany` y en
`count`:

```ts
const publishedAuthors = await prisma.user.count({
  where: { posts: { some: { published: true } } },
});
```

## Elige cómo se aplican las relaciones {#choose-relation-enforcement}

| Modo | Comportamiento | Consideraciones |
| --- | --- | --- |
| `relationMode = "prisma"` | Prisma gestiona las relaciones y las acciones referenciales. | Prisma ejecuta acciones como `Cascade`. El SQL sin procesar y otros clientes que escriben no reciben comprobaciones de claves foráneas. |
| `relationMode = "foreignKeys"` (por defecto) | CamusDB comprueba las claves foráneas al final de cada sentencia. | Solo se admiten `Restrict` y `NoAction`. |

Por defecto, Prisma usa `onUpdate: Cascade`. Una relación opcional también recibe
`onDelete: SetNull`. En el modo de claves foráneas, el traductor reemplaza las
acciones no admitidas con `NO ACTION`, y muestra una advertencia. Prisma deja
entonces la comprobación a la base de datos, y no ejecuta la acción reemplazada.
Esto significa que eliminar un padre o actualizar su clave puede fallar con
`P2003`.

Para que la comprobación de la base de datos sea explícita, declara acciones
admitidas:

```text
author User @relation(fields: [authorId], references: [id], onDelete: Restrict, onUpdate: Restrict)
```

Un ciclo entre dos o más tablas devuelve `CADB0416`. Una tabla puede hacer
referencia a sí misma. Consulta [Claves foráneas](/docs/foreign-keys).

## Migraciones {#migrations}

Usa `camusdb-prisma` para los cambios de esquema. El `prisma migrate dev`
estándar necesita una conexión con el protocolo de red de MySQL, y no se puede
conectar a CamusDB.

La CLI compara los archivos de esquema con `prisma migrate diff`, traduce el DDL
de MySQL al SQL de CamusDB, y lo aplica a través del driver de CamusDB:

```mermaid
flowchart TD
    P["Snapshot del esquema anterior"] --> D["Diff del esquema de Prisma"]
    S["Esquema de Prisma actual"] --> D
    D --> M["DDL de MySQL generado"]
    M --> T["Traduce al SQL de CamusDB"]
    T --> F["Escribe los archivos de migración<br/>y el snapshot del esquema"]
    F --> A["Aplica las sentencias pendientes"]
    A --> H["Registra la migración completada<br/>en _camusdb_migrations"]
```

```bash
export CAMUSDB_URL="Endpoint=http://localhost:5095;Database=app"

npx camusdb-prisma migrate dev --name add_posts
npx camusdb-prisma migrate deploy
npx camusdb-prisma migrate status
npx camusdb-prisma db push
```

| Comando | Propósito |
| --- | --- |
| `migrate dev --name label` | Escribe una migración a partir del último snapshot, y aplica las migraciones pendientes. |
| `migrate deploy` | Aplica los directorios de migraciones pendientes, en orden de nombre. |
| `migrate status` | Muestra el estado de cada migración, como aplicada o pendiente. |
| `db push` | Aplica el cambio de esquema y actualiza el snapshot. No escribe una migración. Úsalo para bases de datos de desarrollo desechables. |

Para los flags de conexión y de rutas, ejecuta `npx camusdb-prisma --help`. Para
ver la traducción al SQL de CamusDB de un archivo de DDL de MySQL, ejecuta
`npx camusdb-prisma translate migration.sql`.

### Conserva el snapshot y lee las advertencias {#keep-the-snapshot-and-read-the-warnings}

Haz commit del directorio `prisma/migrations` completo. Tiene estos archivos:

- `.snapshot.prisma`: el esquema del que parte el siguiente diff.
- `<timestamp>_<label>/migration.sql`: las sentencias de SQL de CamusDB que se
  aplican.
- `<timestamp>_<label>/migration.mysql.sql`: el DDL original de MySQL, como
  referencia.

La CLI empieza cada diff desde el snapshot, y no usa una base de datos shadow.
Si falta el snapshot, el siguiente diff parte de un esquema vacío. La CLI no
inspecciona la base de datos real para detectar diferencias (*drift*).

`_camusdb_migrations` registra el nombre y la suma de verificación (*checksum*)
de cada migración completada, con su hora y su cantidad de sentencias.
`migrate status` detecta los archivos aplicados que se cambiaron o se
eliminaron, y `migrate deploy` omite las migraciones que ya se aplicaron.

Las sentencias de una migración se ejecutan una tras otra, y ninguna transacción
cubre la migración. Si una sentencia falla, los cambios anteriores pueden
quedar, y la migración no se registra. Resuelve ese estado antes de ejecutar la
migración otra vez.

Lee las advertencias de la traducción. Por ejemplo, las acciones referenciales
no admitidas pueden hacer que el esquema aplicado sea diferente de tu modelo.
CamusDB no puede cambiar el tipo ni la longitud de una columna existente. El
traductor aplica los cambios de nulabilidad, y muestra una advertencia sobre los
otros. Para un cambio de tipo, usa una columna nueva: agrégala y copia los
valores. Después elimina la columna anterior, y cambia el nombre de la nueva.

## Mapeo de tipos {#type-mapping}

| Campo de Prisma | Almacenamiento en CamusDB |
| --- | --- |
| `String` | `VARCHAR(191)` por defecto. `@db.Text` se mapea a `TEXT`. |
| `Int`, `BigInt` | `INT64`. |
| `Int @default(autoincrement())` | `INT64 GENERATED BY DEFAULT AS IDENTITY`. |
| `Float` | `FLOAT64`. |
| `Boolean` | `BOOL`. |
| `DateTime` | `DATETIME`. |
| `Bytes` | `BYTES`. |
| `Decimal` | `NUMERIC`, con 38 dígitos y 9 dígitos fraccionarios. |
| `Json` | `STRING`. Se devuelve como texto, y los filtros de rutas JSON no funcionan. |
| Enum | `STRING`. La base de datos no limita los valores a los del enum. |

Los valores enteros y decimales no se convierten en números de JavaScript. Para
los valores del rango completo de 64 bits, usa `BigInt` en el modelo. Un decimal
con más de 9 dígitos fraccionarios se redondea, y uno con más de 29 dígitos
enteros devuelve `P2020`. `@db.Decimal(p, s)` se mapea a la precisión y la escala
fijas de CamusDB. Los parámetros de listas de decimales se envían como `FLOAT64`,
y no son exactos.

Deberías dejar que la base de datos genere las claves de identidad. Una clave
explícita no hace avanzar la secuencia. Esto significa que un valor generado
después puede colisionar con ella (`P2002`). El adaptador encuentra las columnas
de identidad con `DESCRIBE`, y usa `RETURNING` para darle a Prisma las claves
generadas.

Los tipos de MySQL que CamusDB no tiene, como `@db.Time`, devuelven un error en
el traductor.

## Transacciones y errores {#transactions-and-errors}

`prisma.$transaction` usa transacciones de CamusDB. Por ejemplo, con los modelos
de arriba:

```ts
await prisma.$transaction(async (tx) => {
  await tx.post.updateMany({
    where: { authorId: userId },
    data: { published: true },
  });
  await tx.user.update({ where: { id: userId }, data: { name: 'Ada Lovelace' } });
}, { isolationLevel: 'Serializable' });
```

Se admiten `Serializable` y `ReadCommitted`. Si no defines la opción, se aplica
el valor por defecto del servidor. Los otros niveles de aislamiento devuelven un
error. No se admiten savepoints.

El adaptador mapea los errores de la base de datos a los tipos de error de
Prisma:

| Código de CamusDB | Resultado de Prisma |
| --- | --- |
| `CADB0300` | `P2002`: violación de una restricción única. |
| `CADB0301` | `P2011`: violación de una restricción de nulos. |
| `CADB0304`, `CADB0305`, `CADB0306` | `P2003`: violación de una clave foránea. |
| `CADB0417` | `P2020`: valor fuera de rango. |
| `CADB0011` | `P2021`: la tabla no existe. |
| `CADB0404` | `P2022`: la columna no existe. |
| `CADB0502`, `CADB0504` | `TransactionWriteConflict`. |
| `CADB0516` | `P1000`: la autenticación falló. |

Los otros errores de CamusDB siguen siendo errores de base de datos sin
procesar. Los payloads de error del adaptador tienen `originalCode` y
`originalMessage`. Consulta [Transacciones en SQL](/docs/sql-transactions) y
[Códigos de error](/docs/error-codes).

## SQL sin procesar y extensiones de C# {#raw-sql-and-c-extensions}

`$queryRaw` y `$executeRaw` reciben SQL de CamusDB. Las sentencias sin procesar
no se traducen desde MySQL. Pon los nombres de tablas y de columnas entre acentos
graves, sobre todo las palabras reservadas, como `User`:

```ts
const rows = await prisma.$queryRaw<{ email: string }[]>`
  SELECT \`email\` FROM \`User\` WHERE \`email\` = ${'ada@example.com'}
`;
```

Para llamar a un procedimiento de C# instalado, usa `$executeRaw`. Para una
función de una extensión, usa `$queryRaw`. Un procedimiento se une a la
transacción abierta de Prisma, y devuelve su cantidad de filas cambiadas.
Consulta [Extensiones de C#](/docs/csharp-extensions).

Para los triggers y otros objetos que Prisma no modela, escribe un
`migration.sql` a mano. Ponlo en un directorio cuyo nombre quede después de las
migraciones existentes en el orden, y ejecuta `migrate deploy`. El archivo debe
contener SQL de CamusDB, y no se traduce. Los diffs del esquema no hacen
seguimiento de estos objetos.

## Limitaciones de las consultas {#query-limitations}

- Los campos JSON devuelven texto. Los filtros en documentos JSON no funcionan.
- Las claves foráneas de la base de datos solo admiten `Restrict` y `NoAction`.
  Para las acciones en cascada, usa el modo de relaciones de Prisma.

Para ver las sentencias generadas y reescritas durante el desarrollo:

```bash
DEBUG='prisma:driver-adapter:camusdb' node your-app.js
```

La [aplicación de ejemplo](https://github.com/camusdb/camusdb-prisma/tree/main/example)
del repositorio muestra el adaptador en una aplicación completa.
