---
sidebar_position: 2.16
translation_source: 008b2de811caa965996082e6b388a5d1437eeb86
---

# Claves foráneas

Una clave foránea vincula un valor de una tabla hija con una clave existente de
una tabla padre. Evita las filas huérfanas, como un pedido sin cliente o un
comentario en una publicación eliminada. Con una clave foránea, la base de datos
rechaza estas escrituras de todos los clientes. Un bug de la aplicación o un
`DELETE` manual no puede crear la fila huérfana, y no la encuentras después en un
reporte o en una página que no carga.

CamusDB comprueba las claves foráneas en `INSERT`, `INSERT ... SELECT`, `UPDATE`
y `DELETE`, en sentencias individuales y en transacciones explícitas. Una fila
hija debe tener una fila padre, y una fila padre que tiene filas hijas no se
puede eliminar.

La comprobación tiene un costo. Una escritura en la tabla hija lee la tabla
padre, y una eliminación en la tabla padre lee la tabla hija. Un índice en la
tabla hija hace que la comprobación sea rápida. Consulta
[Índices en la tabla hija](#indexes-on-the-child-table).

CamusDB admite estas formas:

- `REFERENCES` a nivel de columna y a nivel de tabla
- claves compuestas
- autorreferencias
- `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY`
- `ALTER TABLE ... DROP CONSTRAINT ...`
- `ON DELETE RESTRICT` y `ON UPDATE RESTRICT`
- el comportamiento `NO ACTION`, que es el valor por defecto

## Declara una clave foránea {#declare-a-foreign-key}

Usa una referencia inline cuando una columna apunta a la tabla padre:

```camussql
CREATE TABLE cities (
  name STRING(80) PRIMARY KEY NOT NULL,
  population INT64
);

CREATE TABLE weather (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  city STRING(80) REFERENCES cities (name),
  temp_lo INT64,
  day DATE
);
```

`weather.city` debe contener un `cities.name`, o ser `NULL`:

```camussql
INSERT INTO cities (name, population)
VALUES ('San Francisco', 808000);

INSERT INTO weather (city, temp_lo, day)
VALUES ('San Francisco', 46, '1994-11-27');

INSERT INTO weather (city, temp_lo, day)
VALUES (NULL, 50, '1994-11-29');

INSERT INTO weather (city, temp_lo, day)
VALUES ('Berkeley', 45, '1994-11-28'); -- CADB0304
```

```text
CamusException (CADB0304): Insert or update on table 'weather' violates foreign key constraint 'weather_city_fkey': key (city)=(Berkeley) is not present in table 'cities'
```

Usa una restricción de tabla para una clave compuesta, o para darle un nombre a
la restricción:

```camussql
CREATE TABLE regions (
  country STRING(2) NOT NULL,
  code INT64 NOT NULL,
  name STRING(80),
  PRIMARY KEY (country, code)
);

CREATE TABLE stores (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  country STRING(2),
  region INT64,
  CONSTRAINT stores_region_fk FOREIGN KEY (country, region)
    REFERENCES regions (country, code)
    ON DELETE RESTRICT
    ON UPDATE NO ACTION
);
```

Para una autorreferencia, omite la lista de columnas de la tabla padre para hacer
referencia a la clave primaria:

```camussql
CREATE TABLE employees (
  id INT64 PRIMARY KEY NOT NULL,
  manager_id INT64 REFERENCES employees
);

INSERT INTO employees (id, manager_id)
VALUES (2, 1), (1, NULL);
```

```text
Query OK, 2 rows affected (00:00:00.0321826)
```

El orden de las filas en una sentencia no importa. CamusDB comprueba la sentencia
después de su última escritura.

## Agrega o elimina una clave foránea {#add-or-drop-a-foreign-key}

Agrega una clave foránea a una tabla existente con `ALTER TABLE`:

```camussql
ALTER TABLE weather
ADD CONSTRAINT weather_city_fk
FOREIGN KEY (city) REFERENCES cities (name);
```

`ADD CONSTRAINT` comprueba las filas hijas existentes antes de que la restricción
se haga pública. Si una fila no tiene una fila padre, la sentencia devuelve
`CADB0304` con la primera clave que falta, y la restricción se quita.

En un clúster, la restricción nueva pasa por estos estados:

```mermaid
stateDiagram-v2
    state "Solo escritura" as WriteOnly
    state "Validación de las filas existentes<br/>(todavía en solo escritura)" as Validating
    [*] --> WriteOnly : ADD CONSTRAINT
    WriteOnly --> Validating : todos los nodos activos<br/>acusaron recibo
    Validating --> Public : todas las filas<br/>tienen una fila padre
    Validating --> [*] : se encontró una fila huérfana,<br/>se quita la restricción
```

En el estado de solo escritura (*write-only*), las escrituras nuevas comprueban
la restricción, pero la restricción todavía no está en el esquema visible. Cuando
todos los nodos activos acusaron recibo de ese estado, CamusDB comprueba las
filas hijas existentes. Una restricción pública aparece en `SHOW CREATE TABLE`.

Si el [líder](/docs/concepts#leader), el nodo que coordina los cambios de
esquema, cambia durante este proceso, el líder nuevo termina la comprobación.
Hasta entonces, la restricción se aplica pero no es pública, y no puedes crear
una rama.

Elimina una clave foránea por su nombre:

```camussql
ALTER TABLE weather DROP CONSTRAINT weather_city_fk;
```

Una restricción sin nombre recibe un nombre generado con el estilo de PostgreSQL,
como `weather_city_fkey`. En una tabla, las restricciones `CHECK`, las `NOT NULL`
con nombre y las `FOREIGN KEY` comparten un solo espacio de nombres.

## Qué se hace cumplir {#what-is-enforced}

Una escritura en la tabla hija debe encontrar la clave padre:

```camussql
INSERT INTO weather (city) VALUES ('missing-city'); -- CADB0304
```

Una escritura en la tabla padre no puede quitar una clave a la que hace
referencia una fila hija:

```camussql
DELETE FROM cities WHERE name = 'San Francisco'; -- CADB0305
```

```text
CamusException (CADB0305): Delete on table 'cities' violates foreign key constraint 'weather_city_fkey' on table 'weather': key (name)=(San Francisco) is still referenced from table 'weather'
```

```camussql
UPDATE cities
SET name = 'SF'
WHERE name = 'San Francisco';
```

```text
CamusException (CADB0400): Cannot update primary key column 'name': delete the row and insert it with the new key
```

Aquí la clave padre es la clave primaria, y CamusDB no permite actualizar una
columna de la clave primaria. Cuando la clave foránea hace referencia a un índice
único, una actualización de una clave a la que hace referencia una fila hija
devuelve `CADB0306`.

Una actualización que no cambia la clave referenciada no hace trabajo de claves
foráneas:

```camussql
UPDATE cities
SET population = 815000
WHERE name = 'San Francisco';
```

CamusDB usa `MATCH SIMPLE`. Si una columna que hace la referencia en una clave
compuesta es `NULL`, la fila cumple la restricción, y CamusDB no lee la tabla
padre.

`NO ACTION` y `RESTRICT` son diferentes para una actualización que quita y vuelve
a crear la misma clave padre en una sentencia. `NO ACTION` comprueba el estado
final de la sentencia, y la actualización tiene éxito si la clave existe de nuevo
al final. `RESTRICT` rechaza el cambio cuando se quita la clave referenciada.
Para un `DELETE`, las dos se comportan igual.

## Formas admitidas y no admitidas {#supported-and-unsupported-forms}

| Forma | Resultado |
| --- | --- |
| `REFERENCES parent [(col)]` inline | Se acepta. |
| `FOREIGN KEY (...) REFERENCES parent (...)` a nivel de tabla | Se acepta. |
| Claves compuestas | Se aceptan. |
| Autorreferencia | Se acepta. |
| `ON DELETE NO ACTION`, `ON UPDATE NO ACTION` | Se acepta. Este es el valor por defecto. |
| `ON DELETE RESTRICT`, `ON UPDATE RESTRICT` | Se acepta. |
| `CASCADE`, `SET NULL`, `SET DEFAULT` | Devuelve `CADB0533`. |
| `MATCH SIMPLE` | Se acepta. Es el valor por defecto. |
| `MATCH FULL`, `MATCH PARTIAL` | Devuelve `CADB0533`. |
| `DEFERRABLE`, `INITIALLY DEFERRED` | Devuelve `CADB0533`. |
| Ciclos entre dos o más tablas | Devuelve `CADB0416`. Una autorreferencia se acepta. |
| Una tabla padre en otra base de datos o en una rama de origen | Devuelve `CADB0415`. |
| Una vista o una vista materializada como tabla padre o tabla hija | Devuelve `CADB0415`. |
| Una tabla padre con TTL por fila | Devuelve `CADB0533`. |

Las columnas referenciadas deben ser exactamente las columnas de la clave
primaria de la tabla padre o de un índice único público, en cualquier orden. Las
columnas de cada par deben tener el mismo tipo. Las longitudes de `STRING(N)`
pueden ser diferentes.

## Índices en la tabla hija {#indexes-on-the-child-table}

Una comprobación del lado de la tabla padre debe encontrar rápido las filas
hijas, y para esto CamusDB necesita un índice sobre las columnas que hacen la
referencia. Si existe un índice público adecuado en la tabla hija, CamusDB lo
usa. Si no, crea un índice no único que pertenece a la clave foránea. Su nombre
empieza con `~fk_`.

```camussql
SHOW INDEXES FROM weather;
```

```text
┌─────────┬────────────┬───────────────────────┬─────────┬─────────┬────────────┬────────────┬─────────┐
│ Table   │ Non_unique │ Key_name              │ Columns │ Include │ Index_type │ Directions │ Comment │
├─────────┼────────────┼───────────────────────┼─────────┼─────────┼────────────┼────────────┼─────────┤
│ weather │ 0          │ ~pk                   │ id      │         │ ORDERED    │ ASC        │ null    │
│ weather │ 1          │ ~fk_weather_city_fkey │ city    │         │ ORDERED    │ ASC        │ null    │
└─────────┴────────────┴───────────────────────┴─────────┴─────────┴────────────┴────────────┴─────────┘
2 rows in set (00:00:00.0245986)
```

Un índice `~fk_` aparece en `SHOW INDEXES` pero no en `SHOW CREATE TABLE`, porque
la clave foránea lo vuelve a crear. No puedes eliminarlo directamente. Elimina la
clave foránea.

Si una clave foránea usa un índice que tú creaste, `DROP CONSTRAINT` conserva ese
índice. Mientras la clave foránea existe, `DROP INDEX` sobre ese índice devuelve
un error.

Un `DELETE` de una fila padre, o un `UPDATE` de una clave padre, busca la clave
que se quitó en este índice. CamusDB no hace un scan de la tabla hija.

## Introspección {#introspection}

`SHOW CREATE TABLE` muestra las claves foráneas públicas como restricciones de
tabla:

```camussql
SHOW CREATE TABLE weather;
```

```text
┌─────────┬────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ Table   │ Create Table                                                                                                                                                                               │
├─────────┼────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ weather │ CREATE TABLE `weather` ( `id` OID NOT NULL DEFAULT(gen_id()), `city` STRING(80) NULL, `temp_lo` INT64 NULL, `day` DATE NULL, PRIMARY KEY (`id`), CONSTRAINT `weather_city_fkey` FOREIGN    │
│         │ KEY (`city`) REFERENCES `cities` (`name`));                                                                                                                                                │
└─────────┴────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
1 rows in set (00:00:00.0257172)
```

La salida incluye `ON DELETE` y `ON UPDATE` solo para una acción distinta de
`NO ACTION`:

```camussql
CONSTRAINT `weather_city_fkey` FOREIGN KEY (`city`) REFERENCES `cities` (`name`)
```

`SHOW CREATE TABLE ... WITHOUT INDEXES` incluye las claves foráneas, y puedes
ejecutar su salida como SQL.

## Transacciones y concurrencia {#transactions-and-concurrency}

Una comprobación de clave foránea forma parte de la transacción de la sentencia.
En una transacción explícita, la comprobación ve las escrituras anteriores de esa
transacción:

```camussql
BEGIN;
INSERT INTO cities (name) VALUES ('Bogota');
INSERT INTO weather (city) VALUES ('Bogota');
COMMIT;
```

Una escritura en la tabla hija toma un lock compartido sobre la clave padre hasta
que termina su transacción. Una eliminación o una actualización de la misma clave
padre espera ese lock, o se le pide que reintente. Si recibes `CADB0504` o
`CADB0502` en este caso, reintenta la transacción completa desde `BEGIN`.
Consulta [Reintentos y conflictos](/docs/serializable-retries).

Después de una violación de clave foránea en una transacción explícita, haz
rollback de la transacción. El servidor hace rollback de una transacción
explícita cuando una de sus sentencias falla. También se hace rollback de una
sentencia en autocommit que falla.

### Agregar una restricción mientras hay escritores activos {#adding-a-constraint-while-writers-are-active}

No ejecutes `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY` mientras
transacciones de larga duración escriben en la tabla hija. Una transacción puede
escribir una fila huérfana antes de que exista la restricción y hacer commit
después de que se completa la comprobación. La restricción nueva no comprobó esa
escritura, y la fila huérfana queda con commit confirmado.

Para una migración, detén a los escritores de la tabla hija mientras agregas la
restricción, o busca filas huérfanas después de la migración:

```camussql
SELECT id
FROM weather
WHERE city IS NOT NULL
  AND city NOT IN (SELECT name FROM cities);
```

```text
0 rows in set (00:00:00.0167777)
```

## Ramas {#branches}

Una rama de base de datos hereda las claves foráneas de su origen. Las
comprobaciones se aplican solo en la rama:

- Una rama comprueba sus filas combinadas con las filas de sus ancestros en el
  momento del fork.
- Las escrituras en el origen después del fork no afectan a las comprobaciones de
  la rama.
- Las escrituras en la rama no afectan a las comprobaciones del origen.
- Una rama no puede hacer referencia a una tabla de su base de datos de origen.

Mientras se agrega una clave foránea, no puedes crear una rama. Espera a que
termine el `ALTER TABLE ... ADD CONSTRAINT`.

Consulta [Ramas de base de datos](/docs/database-branching).

## Cambios de esquema bloqueados por claves foráneas {#schema-changes-blocked-by-foreign-keys}

Un cambio de esquema que quitaría un objeto que usa una restricción devuelve
`CADB0530` `DependentObjectsExist`.

| Operación | Resultado |
| --- | --- |
| `DROP TABLE` de una tabla padre referenciada | No se permite. Elimina primero la tabla hija o la restricción. |
| `DROP TABLE` de una tabla hija | Se acepta. Sus claves foráneas se eliminan con ella. |
| `DROP TABLE` de una tabla que solo hace referencia a sí misma | Se acepta. |
| `TRUNCATE` de una tabla padre referenciada | No se permite. |
| `TRUNCATE` de una tabla hija | Se acepta. |
| `DROP COLUMN` de una columna que hace la referencia o de una columna referenciada | No se permite. |
| `DROP INDEX` del índice referenciado o de un índice de soporte reutilizado | No se permite. |
| `RENAME` de una tabla, una columna o un índice | Se acepta. La restricción sigue los ID. |
| `CREATE TABLE ... AS SELECT` | La tabla nueva no recibe restricciones de clave foránea. |
| `CREATE TABLE ... RELINK TO` para una tabla hija eliminada | La tabla recuperada no recibe de vuelta sus claves foráneas. Agrégalas de nuevo con `ALTER TABLE ... ADD CONSTRAINT`. |

## Privilegios {#privileges}

Para crear una clave foránea con `CREATE TABLE` o
`ALTER TABLE ... ADD CONSTRAINT`, necesitas `SELECT` sobre la tabla padre. Una
autorreferencia no necesita un privilegio adicional.

No hay un privilegio `REFERENCES` separado.

## Costo y diagnóstico {#cost-and-diagnostics}

Las comprobaciones de claves foráneas usan búsquedas puntuales:

- Si ninguna tabla de la base de datos tiene una clave foránea, las escrituras no
  hacen ningún trabajo de claves foráneas.
- Una escritura en la tabla hija toma un lock por cada clave padre distinta de la
  transacción. Después lee las claves padre en un batch.
- Una eliminación en la tabla padre o una actualización de una clave padre busca
  cada clave que se quitó en el índice de la tabla hija.
- `ADD CONSTRAINT` comprueba las claves hijas distintas en batches.

Con el diagnóstico del servidor activado, `SHOW ENGINE STATS` incluye
`camus.foreign_key.operations`, con una etiqueta para cada tipo de trabajo, como
la toma de locks, las búsquedas en la tabla padre y en la tabla hija, y las
violaciones.

## Códigos de error {#error-codes}

| Código | Nombre | Cuándo se genera |
| --- | --- | --- |
| `CADB0304` | `ForeignKeyViolation` | Un `INSERT` o un `UPDATE` en la tabla hija no tiene una fila padre, o `ADD CONSTRAINT` encuentra una fila existente que no tiene una fila padre. |
| `CADB0305` | `ForeignKeyRestrictDelete` | Un `DELETE` quita una clave padre a la que hace referencia una fila hija. |
| `CADB0306` | `ForeignKeyRestrictUpdate` | Un `UPDATE` cambia una clave padre a la que hace referencia una fila hija. |
| `CADB0415` | `InvalidForeignKeyDefinition` | La clave foránea hace referencia a un destino no válido: un número o un tipo de columnas incorrecto, ninguna clave primaria ni índice único que coincida, una vista, una vista materializada u otra base de datos. |
| `CADB0416` | `ForeignKeyCycle` | La restricción nueva crearía un ciclo entre dos o más tablas. |
| `CADB0517` | `InsufficientPrivilege` | Quien llama no tiene `SELECT` sobre la tabla padre. |
| `CADB0530` | `DependentObjectsExist` | Un cambio de esquema quitaría algo de lo que depende una clave foránea. |
| `CADB0533` | `FeatureNotSupported` | La sentencia usa una forma de clave foránea que CamusDB todavía no admite. |
