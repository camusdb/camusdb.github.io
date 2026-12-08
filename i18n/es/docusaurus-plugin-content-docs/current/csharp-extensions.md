---
sidebar_position: 8.5
description: "Extiende CamusDB con funciones escalares, funciones de tabla, agregados, triggers y procedimientos transaccionales de C# que llamas desde SQL, sin un servicio de red adicional."
translation_source: 25aab93ff1aead7dfc0bd284f7f42efe8d336973
---

# Extensiones de C#

Las extensiones de C# agregan tu propia lógica al SQL de CamusDB. Tus reglas de
validación y tus escrituras de varios pasos pueden vivir en la base de datos. No
necesitas otro servicio de red, y no hace falta que cada cliente tenga una copia
de la regla.

| Extensión | SQL | Úsala para |
| --- | --- | --- |
| Función escalar | `SELECT slugify(title) FROM posts` | Calcular o transformar un valor. |
| Función de tabla | `SELECT word FROM split_words('a b')` | Producir filas para una consulta. |
| Función de agregado | `SELECT geomean(price) FROM items` | Resumir filas con tu propia lógica. |
| Trigger | `CREATE TRIGGER audit ON orders ...` | Validar o auditar cada fila que cambia, también en las escrituras de otras aplicaciones. |
| Procedimiento | `CALL transfer('alice', 'bob', 30)` | Ejecutar varias sentencias SQL como una sola operación transaccional. |

Puedes proporcionar el código C# de dos formas:

| | Código inline | Extensión DLL |
| --- | --- | --- |
| Tipos | Funciones escalares y triggers. | Todos los tipos de arriba. |
| Dónde está el código | En la sentencia `CREATE FUNCTION` o `CREATE TRIGGER`. | En una biblioteca de clases de .NET que el operador copia a cada nodo. |
| Quién la crea | Un usuario con `CREATE` en la base de datos (funciones) o `ALTER` en la tabla (triggers), después de que el operador activa la funcionalidad. | El operador despliega la DLL. Un superusuario la instala en una base de datos. |
| Comprobaciones del código | Una lista de permitidos (*allowlist*) de tipos y miembros, y un presupuesto de tiempo y de memoria para cada llamada. | Una comprobación de ensamblado seguro cuando se carga la DLL, o ninguna para un ensamblado no seguro que se revisó. |
| Privilegios del SQL del trigger | Los del propietario del trigger. | Los privilegios del usuario cuya sentencia disparó el trigger. |

## Funciones inline {#inline-functions}

Una función inline es una función escalar con su cuerpo de C# en la sentencia
SQL. No hay ningún archivo que compilar ni que desplegar. Para permitir
`CREATE FUNCTION`, define lo siguiente en `config.yml` en cada nodo, y reinicia
los nodos:

```yaml
inline_functions_enabled: true
```

Después crea y llama a una función en una base de datos:

```camussql
CREATE FUNCTION slugify(s STRING) RETURNS STRING LANGUAGE csharp AS $$
    return s.Trim().ToLowerInvariant().Replace(' ', '-');
$$;

SELECT slugify('  New Book  '); -- 'new-book'
SHOW FUNCTIONS;
SHOW CREATE FUNCTION slugify;
```

El cuerpo son las sentencias de un método de C# 12. Usa los nombres de los
parámetros de la declaración, con las mismas mayúsculas y minúsculas. Los
espacios de nombres comunes, como `System.Linq` y
`System.Text.RegularExpressions`, ya están importados.

Las comillas de dólar conservan el texto del cuerpo tal como se escribió, con sus
puntos y coma y sus comillas. Si el cuerpo contiene `$$`, usa una etiqueta, como
`$body$ ... $body$`. También puedes usar las palabras clave nuevas, como
`LANGUAGE` y `RETURNS`, como nombres de tablas y de columnas. El
[playground del navegador](/docs/browser-playground) no incluye el compilador
inline.

### Tipos y NULL {#types-and-nulls}

Los parámetros y el resultado pueden usar los tipos de
[Valores admitidos](#supported-values), excepto `OID` y `DATE`. Los elementos de
un `ARRAY` no pueden ser `BYTES`. En el cuerpo, un array es un
`IReadOnlyList<T?>` con elementos nullable. Los otros tipos, como `JSONB`,
devuelven un error.

Por defecto, una función es `RETURNS NULL ON NULL INPUT`. Si un argumento es
`NULL`, no se llama al cuerpo, y el resultado es `NULL`. Con
`CALLED ON NULL INPUT`, se llama al cuerpo con argumentos de C# nullable. Un
cuerpo puede devolver `null` en los dos casos:

```camussql
CREATE FUNCTION display_label(s STRING) RETURNS STRING
CALLED ON NULL INPUT LANGUAGE csharp AS $$
    return s ?? "untitled";
$$;
```

### Administra una función {#manage-a-function}

```camussql
CREATE OR REPLACE FUNCTION slugify(s STRING) RETURNS STRING LANGUAGE csharp AS $$
    return s.Trim().ToLowerInvariant().Replace(' ', '_');
$$;

ALTER FUNCTION slugify OWNER TO app_owner;
DROP FUNCTION IF EXISTS slugify;
```

Los nombres de las funciones no distinguen mayúsculas de minúsculas. No se
admiten sobrecargas ni argumentos por defecto. Una función inline no puede usar
el nombre de una función integrada. Tampoco puede usar el nombre de una función
de una extensión que el nodo carga, aunque la base de datos no instale esa
extensión. Un nombre que está en uso devuelve `CADB0842`.

| Sentencia | Requiere |
| --- | --- |
| `CREATE FUNCTION` | `CREATE` en la base de datos, o un superusuario. Quien la crea es el propietario de la función. |
| `CREATE OR REPLACE FUNCTION` para una función existente | `CREATE` y ser el propietario, o un superusuario. |
| `DROP FUNCTION`, `ALTER FUNCTION ... OWNER TO` | Ser el propietario, o un superusuario. |
| `SHOW FUNCTIONS`, `SHOW CREATE FUNCTION` | `SELECT` o `CREATE` en la base de datos. |
| Una llamada | Un privilegio en la base de datos. |

El cuerpo de una función no puede ejecutar SQL. Esto significa que una llamada
no usa los privilegios del propietario. Si se elimina el propietario, solo un
superusuario puede cambiar la función.

Mientras otro objeto llama a la función, por ejemplo una vista o una restricción
`CHECK`, `DROP FUNCTION` devuelve `CADB0844`. Un reemplazo que cambia los tipos
de los parámetros o del resultado devuelve el mismo error. El mensaje lista los
objetos.

Un reemplazo que solo cambia el cuerpo no cambia el propietario ni los objetos
dependientes. Estos objetos usan el cuerpo nuevo en las sentencias posteriores.
Sin embargo, una vista materializada devuelve sus filas guardadas hasta el
siguiente refresh. El valor por defecto de una columna que llama a una función
determinista se evalúa una vez, cuando se crea la tabla. Un reemplazo posterior
no cambia ese valor por defecto.

### Código permitido y presupuestos de recursos {#allowed-code-and-resource-budgets}

Las funciones inline son funciones SQL deterministas. El cuerpo puede usar la
mayor parte del lenguaje C#, por ejemplo lambdas y LINQ. No se permite lo
siguiente:

- La E/S, como los archivos y la red.
- La reflexión y el código no seguro.
- Los threads, las tareas y el código `async`.
- Las sentencias SQL, y las llamadas a otras funciones SQL.
- El reloj, `Random` y `Guid.NewGuid()`.
- Una llamada de regex que no define un timeout de coincidencia.
- Las comparaciones de ordenamiento personalizadas, como
  `List<T>.Sort((a, b) => ...)` y `Comparer<T>.Create(...)`. Usa una clave con
  `OrderBy`, o un comparador integrado, como `StringComparer.Ordinal`. Las
  funciones y los triggers guardados que usan una comparación de ordenamiento
  personalizada devuelven `CADB0845` hasta que reemplazas el cuerpo.
- Una consulta LINQ que se guarda en una variable local. Termina la consulta con
  `ToList()` o `ToArray()`.

Algunas asignaciones de memoria y llamadas de formato también tienen
limitaciones. `CREATE FUNCTION` devuelve `CADB0839` con la posición de cada
construcción que no está permitida. Un error de compilación devuelve `CADB0838`
con la línea y la columna.

Cada llamada tiene los siguientes presupuestos. Puedes cambiarlos en los
[ajustes](/docs/settings-reference#inline-c-functions-and-triggers):

| Límite | Valor por defecto | Ajuste |
| --- | --- | --- |
| Tiempo de cada llamada o ejecución de un trigger | 1 segundo | `inline_function_call_timeout_ms` |
| Memoria que asigna cada llamada o ejecución | 16 MiB | `inline_function_allocation_limit_bytes` |
| Elementos en un `new T[n]` | 1,048,576 | `inline_function_array_limit` |
| Tamaño del código fuente | 64 KiB de UTF-8 | `inline_function_source_limit_bytes` |
| Tiempo de compilación, con la espera por un slot de compilación | 10 segundos | `inline_function_compile_timeout_ms` |
| Compilaciones al mismo tiempo en un nodo | 2 | `inline_function_compile_concurrency` |
| Funciones inline en una base de datos | 256 | `max_inline_functions_per_database` |

Una llamada que supera un presupuesto devuelve `CADB0840`, y el mensaje nombra
el ajuste. Una recursión demasiado profunda para la pila devuelve el mismo
error. Las comprobaciones se hacen entre llamadas a métodos de .NET. Esto
significa que una operación de .NET puede terminar antes de que la llamada se
detenga. Un error de presupuesto omite los bloques `finally` pendientes en el
cuerpo de la función o del trigger.

`CANCEL QUERY` no detiene una llamada inline en ejecución. La detiene el
presupuesto de la llamada. Una sentencia que llama a una función para cada fila
de una tabla grande puede tardar mucho, aunque cada llamada esté dentro de su
presupuesto. Para limitar la sentencia, define `statement_timeout_ms`, un
[ajuste del clúster en tiempo de ejecución](/docs/settings-reference#statement-timeout).
Una sentencia que supera ese límite devuelve `CADB0562`.

El código se ejecuta en el proceso del servidor. Define un
[límite del heap del proceso](/docs/configuration#cache-defaults-proportional-to-memory)
como el límite de memoria del nodo.

Deberías usar comparaciones ordinales de cadenas cuando un resultado debe ser
igual en cada nodo. Las comparaciones que dependen de la cultura y los últimos
bits de algunos cálculos de punto flotante pueden variar entre plataformas. Usa
el mismo build del servidor y el mismo modo de globalización en todos los nodos.
Un reemplazo del cuerpo borra los resultados de consultas en caché que usan la
función.

### Rate limit de compilación {#compile-rate-limit}

Cada `CREATE [OR REPLACE] FUNCTION` y cada
`CREATE TRIGGER ... LANGUAGE csharp` compila C# en el nodo.
`max_inline_definitions_per_user_per_minute` (por defecto `60`) limita cuántas de
estas sentencias puede ejecutar un usuario en un minuto. La siguiente sentencia
devuelve `CADB0848` (HTTP 429), y el mensaje te indica cuándo volver a
intentarlo.

- Un usuario puede ejecutar esa cantidad de sentencias de una vez, y después una
  sentencia cada `60 / value` segundos.
- Una sentencia cuenta cuando llega al compilador, también si el cuerpo no
  compila. Una sentencia que falla antes, por ejemplo por falta de un
  privilegio, no cuenta. Las funciones y los triggers comparten un mismo conteo.
- El límite no se aplica a los superusuarios, ni a ningún usuario cuando la
  autenticación está desactivada.
- Cada nodo cuenta por separado. Un cambio de líder del esquema inicia un conteo
  nuevo.
- Es un ajuste del clúster en tiempo de ejecución. `0` o menos desactiva el
  límite.

Para cargar un dump con muchas funciones, cárgalo como superusuario, o sube el
valor del ajuste durante la carga.

### Compilación entre nodos {#compilation-across-nodes}

En un clúster, ejecuta el DDL de funciones en el líder del esquema de la base de
datos. Es el nodo que [lidera](/docs/concepts#leader) los cambios de esquema de
esa base de datos. Otro nodo devuelve `CADB0099`, y el mensaje nombra al líder.

El líder del esquema compila el cuerpo para comprobarlo. El log del esquema
replica el texto fuente y su hash. Cada nodo compila una función en su primera
llamada y guarda el código compilado en caché. Un nodo que no llama a una
función no la compila.

`SHOW FUNCTIONS` lista las funciones inline de la base de datos actual, con sus
firmas y sus propietarios. No lista las funciones de las extensiones DLL. La
columna `state` muestra el estado de compilación en el nodo que ejecuta la
sentencia: `not compiled`, `compiled`, o `failed:` con un motivo. Una fila
`unloading` es el código de una función reemplazada o eliminada que usa una
sentencia en ejecución.

Un nodo que no puede compilar una función devuelve `CADB0845` para las
sentencias que la llaman. Esto puede pasar en un rolling upgrade, cuando un
cuerpo usa un miembro que solo permite el build más nuevo del servidor.
Actualiza todos los nodos antes de crear una función así.

Si defines `inline_functions_enabled` como `false`, `CREATE FUNCTION` devuelve
`CADB0841`. Las funciones existentes se pueden llamar como antes.

## Crea un proyecto de extensión {#create-an-extension-project}

Una extensión DLL es una biblioteca de clases de .NET. Haz referencia al paquete
`CamusDB.Extensions.Abstractions`, y usa como destino `netstandard2.0` o
`net10.0`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>netstandard2.0</TargetFramework>
    <LangVersion>latest</LangVersion>
    <Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="CamusDB.Extensions.Abstractions" Version="0.17.*" />
  </ItemGroup>
</Project>
```

El paquete es el contrato entre la extensión y el servidor. Un servidor puede
cargar una extensión compilada con la misma versión del contrato o con una
anterior. Una DLL compilada con un contrato más nuevo devuelve `CADB0803`, y el
servidor no arranca. Mientras CamusDB esté en la serie `0.x`, una versión menor
más nueva cuenta como más nueva. Deberías fijar una versión menor que no sea más
nueva que tus servidores. Por ejemplo, `0.17.*` funciona con servidores 0.17,
0.18 y 0.19. La versión 0.17.2 es la versión más nueva del paquete en NuGet.

El servidor proporciona la DLL del contrato en tiempo de ejecución. No necesitas
desplegarla con la extensión.

## Declara la extensión {#declare-the-extension}

Cada ensamblado debe declarar un nombre y una versión a nivel de ensamblado:

```csharp
using CamusDB.Extensions;

[assembly: CamusExtension("text_utils", "1.0.0")]
```

El nombre no distingue mayúsculas de minúsculas, y debe coincidir con
`[A-Za-z_][A-Za-z0-9_]*`. La versión usa SemVer (`major.minor.patch`). Se
permite un sufijo `-prerelease`, y no se permiten los metadatos `+build`. Una
declaración que falta o que no es válida devuelve `CADB0827`, y el servidor no
arranca.

Si tu extensión necesita otra extensión, declárala con
`Requires = new[] { "other_extension" }` en el atributo.

## Instala una extensión en una base de datos {#install-an-extension-in-a-database}

Cuando un nodo carga una DLL, su extensión está **disponible** en ese nodo. Para
usar sus miembros en una base de datos, instálala allí:

```camussql
CREATE EXTENSION text_utils;                  -- versión cargada más alta
-- O selecciona una versión exacta:
-- CREATE EXTENSION text_utils VERSION '1.0.0';

SELECT text_utils.greet('ann');
```

Antes de la instalación, una llamada devuelve `CADB0407 Function not found`. La
base de datos guarda la versión y el SHA-256 de la DLL. Cada nodo debe cargar
ese build exacto para ejecutar las sentencias que lo usan. Distintas bases de
datos en el mismo nodo pueden usar versiones distintas, cargadas una al lado de
la otra.

```mermaid
flowchart TD
    D["Despliega la DLL en todos los nodos<br/>y reinícialos"] --> A["Extensión disponible en cada nodo"]
    A --> I["CREATE EXTENSION en una base de datos"]
    I --> R["La base de datos guarda el nombre,<br/>la versión y el SHA-256"]
    R --> U["Las funciones, los procedimientos y los triggers<br/>usan el build seleccionado"]
```

El DDL de extensiones necesita un superusuario, y el log del esquema lo replica.
En un clúster, ejecútalo en el líder del esquema de la base de datos.

```camussql
ALTER EXTENSION text_utils UPDATE;            -- versión cargada más alta
ALTER EXTENSION text_utils UPDATE TO '2.0.0'; -- versión exacta
DROP EXTENSION text_utils;
```

Instala primero las extensiones de la lista `Requires`. Una actualización también
comprueba los requisitos de la versión de destino. No puedes eliminar una
extensión mientras otra extensión instalada la necesite.

Mientras haya objetos de la base de datos que usan una extensión, por ejemplo el
valor por defecto de una columna o un trigger, `DROP EXTENSION` devuelve
`CADB0833`. Una actualización devuelve el mismo error si la versión de destino no
tiene un miembro que usan estos objetos. El mensaje lista los objetos.
Elimínalos o cámbialos primero. No se admite `CASCADE`.

Una actualización mueve todos los miembros al build nuevo al mismo tiempo. No
necesitas volver a crear los triggers.

## Funciones escalares {#scalar-functions}

Marca un método público y estático con `[CamusFunction]`. Incluye la declaración
del ensamblado una vez en el proyecto:

```csharp
using CamusDB.Extensions;

[assembly: CamusExtension("text_utils", "1.0.0")]

public static class TextFunctions
{
    [CamusFunction("slugify")]
    public static string Slugify(string value)
        => System.Text.RegularExpressions.Regex.Replace(
            value.Trim().ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');

    [CamusFunction("greet", Aliases = new[] { "hello" })]
    public static string Greet(string? name, string greeting = "hello")
        => greeting + " " + (name ?? "stranger");

    [CamusFunction("random_token", IsVolatile = true)]
    public static string RandomToken() => System.Guid.NewGuid().ToString("N");
}
```

Después de desplegar la DLL y ejecutar `CREATE EXTENSION text_utils`, los
métodos son funciones escalares de SQL:

```camussql
SELECT slugify(title)
FROM posts
WHERE slugify(title) = 'hello-world';

SELECT greet(NULL), hello('ann', 'hi');  -- 'hello stranger', 'hi ann'
SELECT text_utils.greet('ann');          -- nombre calificado con la extensión
```

Los nombres y los alias no distinguen mayúsculas de minúsculas. El servidor no
arranca si un miembro tiene el nombre de uno integrado, o si una extensión define
un nombre dos veces. Dos extensiones pueden tener miembros con el mismo nombre.
Sin embargo, una base de datos no puede instalar las dos extensiones
(`CADB0832`).

Un nombre sin calificador se busca en las extensiones que instala la base de
datos actual. Para nombrar la extensión, escribe `text_utils.greet(...)`.

### NULL y argumentos opcionales {#nulls-and-optional-arguments}

Un parámetro nullable, como `long?` o `string?`, recibe el `NULL` de SQL como
`null` de C#. Si un parámetro no es nullable, un argumento `NULL` hace que el
resultado sea `NULL`, y no se llama al método. Un método que devuelve `null` de
C# devuelve `NULL` de SQL.

Los parámetros opcionales de C# definen la cantidad mínima y máxima de
argumentos. Un argumento que falta recibe el valor por defecto de su parámetro.
Una llamada con muy pocos o con demasiados argumentos devuelve `CADB0400`.

### Funciones deterministas y volátiles {#deterministic-and-volatile-functions}

Las funciones son deterministas por defecto. Define `IsVolatile = true` cuando
los mismos argumentos pueden dar un resultado distinto, por ejemplo para un
token aleatorio o un valor del reloj.

La volatilidad cambia el siguiente comportamiento de SQL:

- La [caché de resultados de consultas](/docs/query-result-cache) no guarda los
  resultados de una consulta que llama a una función volátil.
- Una función volátil no se puede usar en una restricción `CHECK`.
- Una función determinista en el `DEFAULT` de una columna se evalúa cuando se
  crea la tabla. `SHOW CREATE TABLE` muestra la constante resultante.
- Un valor por defecto volátil se evalúa para cada fila insertada.

Una excepción en una función devuelve `CADB0809` con el mensaje de la excepción.
Las sentencias concurrentes pueden llamar al método al mismo tiempo. Esto
significa que el código de la función debe ser thread-safe.

Una llamada se ejecuta en el nodo que coordina la sentencia. En un
[scan distribuido](/docs/distributed-queries), un filtro que llama a una función
de una extensión no se envía a los nodos pares. Se evalúa en el coordinador,
porque un par puede no cargar la misma DLL.

## Funciones de tabla {#table-functions}

Una función de tabla devuelve una secuencia de C# como filas. Úsala para
convertir texto u otra entrada en filas que puedes filtrar o unir con un join.
Marca con `[CamusTableFunction]` un método público y estático que devuelve
`IEnumerable<T>`:

```csharp
using System;
using System.Collections.Generic;
using CamusDB.Extensions;

public static class TextTables
{
    [CamusTableFunction("split_words", Column = "word")]
    public static IEnumerable<string> SplitWords(string text)
    {
        foreach (string word in text.Split(
            new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries))
            yield return word;
    }
}
```

Después de instalar la extensión:

```camussql
SELECT word FROM split_words('inventory low stock');

SELECT w.word, d.weight
FROM split_words(@text) AS w JOIN dictionary d ON d.term = w.word;
```

La salida tiene una columna de un tipo escalar o de array admitido. `Column` le
da el nombre a la columna. Si no lo defines, la columna tiene el nombre de la
función o del alias. Los argumentos pueden usar las columnas de los elementos
anteriores de `FROM`, como una referencia
[LATERAL](/docs/joins-and-subqueries#lateral) implícita.

Los argumentos siguen las reglas de NULL y de conversión de las funciones
escalares. Un argumento `NULL` para un parámetro que no es nullable da cero
filas. Una secuencia `null` también da cero filas. Un elemento `null` da una fila
con un valor `NULL`.

El servidor lee la secuencia una fila a la vez. Libera el enumerador cuando la
lectura se detiene, también después de un `LIMIT` o de un error. El servidor
comprueba la cancelación entre filas. El código que tarda mucho antes de producir
una fila no se puede interrumpir.

Una lectura de una función de tabla puede devolver como máximo
`max_table_function_rows` filas (por defecto 5,000,000). La siguiente fila
devuelve `CADB0561`. Para más información, consulta
[Límite de filas](/docs/functions-set-returning#row-limit).

Un join puede leer la función más de una vez. Una función que no es volátil se
vuelve a llamar en cada lectura, y debe devolver las mismas filas. Las filas de
una función volátil se conservan durante la sentencia, y hacen spill a disco si
es necesario. Así, una segunda lectura devuelve las mismas filas.

Para darle al planificador una estimación de filas, define `CountRowsMethod` con
el nombre de un método público y estático de la misma clase. El método tiene los
mismos parámetros y devuelve `long?`. El planificador lo llama cuando los
argumentos son constantes. Haz que sea rápido, y no hagas cambios en él.
`EXPLAIN` muestra la estimación en el nodo `function-scan`. Sin
`CountRowsMethod`, la estimación es de 10,000 filas.

Las funciones de tabla se ejecutan en el coordinador. Una excepción en el método
o en la enumeración devuelve `CADB0809`.

## Funciones de agregado {#aggregate-functions}

Un agregado personalizado resume filas en la base de datos. La aplicación no
necesita leer las filas. Implementa `ICamusAggregate<TState>` en una clase
pública que tenga el atributo `[CamusAggregate]`. Por ejemplo, una media
geométrica de precios positivos:

```csharp
using System;
using CamusDB.Extensions;

[CamusAggregate("geomean")]
public sealed class GeoMean : ICamusAggregate<GeoMean.State>
{
    public sealed class State { public double LogSum; public long Count; }

    public State Create() => new State();

    public void Accumulate(State state, double price)
    {
        if (price > 0) { state.LogSum += Math.Log(price); state.Count++; }
    }

    public double? Finish(State state)
        => state.Count == 0 ? null : Math.Exp(state.LogSum / state.Count);
}
```

```camussql
SELECT category, geomean(price) AS typical_price
FROM items GROUP BY category HAVING geomean(price) > 10;
```

- `Create` crea un estado para cada grupo.
- `Accumulate` devuelve `void`, y recibe el estado seguido de los argumentos de
  SQL. La clase debe tener un método público con este nombre. Un parámetro que no
  es nullable omite las filas con `NULL`.
- `Finish` devuelve el resultado, en un tipo admitido.

Un agregado sobre cero filas sin `GROUP BY` llama a `Create` y a `Finish`. Un
`GROUP BY` sobre cero filas no tiene grupos.

Las sentencias concurrentes comparten una instancia del agregado. Pon los datos
del grupo en el objeto de estado, que usa un solo thread a la vez. Si un estado
necesita más que la estimación por defecto de 64 bytes, define `StateSizeHint` en
el atributo. La estimación cuenta para el presupuesto de memoria de la
agrupación. El estado no necesita ser serializable, porque un spill escribe las
filas de entrada.

Puedes usar un agregado en la lista del select y en `HAVING`, también dentro de
expresiones. En otros lugares, como `WHERE` y `GROUP BY`, devuelve `CADB0400`. No
se admiten una llamada de ventana (`OVER`) ni un argumento `DISTINCT`. La
agregación se ejecuta en el coordinador después de reunir las filas. Una
excepción devuelve `CADB0809`.

## Triggers {#triggers}

Un trigger DLL es una clase pública que implementa `ICamusTrigger`. Debe tener un
constructor público sin parámetros:

```csharp
using System.Collections.Generic;
using System.Threading.Tasks;
using CamusDB.Extensions;

namespace MyCompany.Ext;

public sealed class AuditTrigger : ICamusTrigger
{
    public Task FireAsync(ITriggerContext context)
    {
        IRow? row = (IRow?)context.New ?? context.Old;

        return context.Sql.ExecuteAsync(
            "INSERT INTO audit_log (op, tbl, name) VALUES (@op, @tbl, @name)",
            new Dictionary<string, object?>
            {
                ["op"] = context.Operation.ToString(),
                ["tbl"] = context.TableName,
                ["name"] = row?.GetString("name"),
            });
    }
}
```

Instala la extensión que define la clase. Después registra el trigger en una
tabla:

```camussql
CREATE TRIGGER audit ON orders
AFTER INSERT, UPDATE, DELETE
EXTERNAL NAME 'MyCompany.Ext.AuditTrigger';

CREATE TRIGGER normalize ON orders
BEFORE INSERT, UPDATE
EXTERNAL NAME 'MyCompany.Ext.NormalizeTrigger';

DROP TRIGGER audit ON orders;
```

`EXTERNAL NAME` es el nombre completo de la clase, con su espacio de nombres. Un
nombre que no define ninguna extensión instalada devuelve `CADB0811`. Para un
trigger con un cuerpo de C# en SQL, consulta [Triggers inline](#inline-triggers).

`CREATE TRIGGER` necesita `ALTER` en la tabla. `DROP TRIGGER` necesita `ALTER`
en la tabla, o un superusuario. El propietario de un trigger inline también
puede eliminarlo. En un clúster, ejecuta el DDL de triggers en el líder del
esquema de la base de datos. Otro nodo devuelve `CADB0099`.

### Triggers BEFORE y AFTER {#before-and-after-triggers}

Un trigger se dispara una vez por cada fila afectada, en la transacción de la
sentencia. Los triggers de la misma tabla se disparan en el orden en que se
crearon:

```mermaid
flowchart TD
    W["INSERT, UPDATE o DELETE"] --> B["Triggers BEFORE<br/>para una fila"]
    B --> V["Valida y escribe<br/>esa fila"]
    V --> M{"¿Más filas?"}
    M -->|Sí| B
    M -->|No| F["Termina las escrituras de filas<br/>y comprueba las claves foráneas"]
    F --> A["Triggers AFTER<br/>para cada fila afectada"]
```

El SQL de los dos tipos de trigger es parte de la transacción de la sentencia.

- Un trigger `BEFORE` se dispara antes de que la fila se valide y se guarde. En
  `INSERT` y `UPDATE`, puede cambiar `context.New`. La fila final debe cumplir
  todas las restricciones. Un trigger `BEFORE DELETE` no puede cambiar la fila.
  Sin embargo, puede detener la eliminación con una excepción.
- Un trigger `AFTER` se dispara después de que la sentencia escribe todas sus
  filas y pasa las comprobaciones de claves foráneas. Ve las filas finales, y no
  puede cambiarlas.

`context.Old` y `context.New` contienen todas las columnas, también los valores
grandes. Las sentencias concurrentes comparten una instancia de un trigger DLL.
No guardes el estado de una sentencia en campos de instancia ni en campos
estáticos.

| Los triggers se disparan para | Los triggers no se disparan para |
| --- | --- |
| Las escrituras SQL, incluidas `RETURNING` e `INSERT ... SELECT` | `TRUNCATE` |
| Las escrituras de procedimientos y de otros triggers | La expiración por TTL |
| Las APIs de escritura tipadas de HTTP y gRPC | Los backfills del esquema y las reescrituras de tablas |
| | `REFRESH MATERIALIZED VIEW` |
| | La restauración y la recuperación de tablas eliminadas |

Esto significa que un trigger de auditoría no puede registrar todos los cambios
de una tabla. Usa [privilegios](/docs/sql-authentication) para controlar quién
puede cambiar la tabla.

Con `INSERT ... ON CONFLICT` y `UPSERT`, los triggers `BEFORE INSERT` también se
disparan para las filas propuestas que después se omiten o se actualizan.
Después, una actualización por conflicto dispara los triggers `UPDATE`. Una fila
omitida no dispara más triggers. Para ver el orden completo, consulta
[Omite o actualiza las filas en conflicto](/docs/sql-writes#on-conflict).

El SQL de un trigger `BEFORE` no debe cambiar otra fila que la sentencia externa
ya leyó y está a punto de escribir. Un cambio así devuelve `CADB0825`.

Solo puedes crear triggers en tablas base. Una tabla eliminada que se recupera no
recupera sus triggers. Vuelve a crearlos después de la recuperación.

### Triggers inline {#inline-triggers}

Un trigger inline tiene su cuerpo de C# en la sentencia `CREATE TRIGGER`. No hay
ninguna DLL de extensión que desplegar. Los triggers inline tienen un ajuste
aparte. Defínelo en `config.yml` en cada nodo, y reinicia los nodos:

```yaml
inline_triggers_enabled: true
```

Con la función `slugify` de [Funciones inline](#inline-functions), crea una tabla
para las publicaciones y una tabla de auditoría:

```camussql
CREATE TABLE posts (id INT64 PRIMARY KEY, title STRING, slug STRING);
CREATE TABLE post_audit (
  id OID PRIMARY KEY DEFAULT (gen_id()), op STRING, post_id INT64
);

CREATE TRIGGER normalize ON posts BEFORE INSERT, UPDATE LANGUAGE csharp AS $$
    if (NEW!.title is { } title)
        NEW.slug = slugify(title);
$$;

CREATE TRIGGER audit ON posts AFTER INSERT, UPDATE, DELETE LANGUAGE csharp AS $$
    await Sql.Set("op", Operation.ToString()).Set("id", (OLD ?? NEW)!.id)
        .ExecuteAsync("INSERT INTO post_audit (op, post_id) VALUES (@op, @id)");
$$;

INSERT INTO posts (id, title) VALUES (1, 'New Book');
SELECT slug FROM posts WHERE id = 1;   -- 'new-book'
SELECT op, post_id FROM post_audit;    -- 'Insert', 1
```

Los triggers inline y los triggers DLL siguen las mismas reglas de momento y de
orden. Solo un trigger `BEFORE INSERT` o `BEFORE UPDATE` puede cambiar `NEW`.
`OLD` es de solo lectura. Un cambio a `NEW` en un trigger `AFTER` devuelve
`CADB0818` cuando el trigger se dispara.

| Nombre en el cuerpo | Uso |
| --- | --- |
| `NEW`, `OLD` | Objetos de fila nullable con una propiedad para cada columna, con los tipos de la tabla. `NEW` es null para `DELETE`. `OLD` es null para `INSERT`. |
| `Operation`, `Timing`, `TableName`, `TriggerName` | El evento y el trigger. |
| `Sql` | Vincula parámetros tipados con `Set`. Después haz await de `ExecuteAsync` o `QueryAsync` con un texto SQL constante. Los parámetros se borran después de cada operación SQL. |
| `Context` | La API de filas de `ITriggerContext`, también para las columnas que no tienen una propiedad. |
| Nombres de funciones inline | Llama a una función inline de la base de datos como un método de C#, con la regla de NULL y el presupuesto de esa función. |

Una columna con el nombre de una palabra clave de C# usa una propiedad con
identificador textual, como `NEW.@class`. Algunas columnas no reciben una
propiedad, por ejemplo una columna llamada `Timing`. Usa la API de filas para
estas columnas, como `Context.New!.GetString("Timing")` o
`Context.New!.Set("Timing", "x")`.

El texto SQL de `Sql.ExecuteAsync` o `Sql.QueryAsync` debe ser una constante en
tiempo de compilación, como un literal o varios literales unidos con `+`. Un
texto construido con valores de la fila devuelve `CADB0839`. Pasa los valores con
`Sql.Set`:

```csharp
await Sql.Set("note", NEW!.note)
    .ExecuteAsync("UPDATE audit_notes SET note = @note WHERE id = 1");
```

El SQL se ejecuta con los privilegios del propietario del trigger. Si un texto
que no es de confianza fuera parte del SQL, el usuario que escribe podría usar
esos privilegios.

Un trigger solo puede hacer await de operaciones de `Sql`. Otros await, como
`Task.Delay`, devuelven `CADB0839`. Los triggers pueden usar `DateTime.UtcNow` y
`Guid.NewGuid()`, que las funciones no pueden usar. Se aplican las demás reglas
del código inline.

Cada ejecución de un trigger para una fila tiene los presupuestos de una llamada
a una función inline. El tiempo y la memoria del SQL anidado no cuentan para
estos presupuestos. Al SQL anidado se le aplican los límites de recursos de SQL
y el límite de mutaciones de la transacción. Una excepción en el cuerpo devuelve
`CADB0818`. Si el cuerpo captura el error de una sentencia SQL anidada y retorna,
la sentencia devuelve `CADB0823`.

Si defines `inline_triggers_enabled` como `false`,
`CREATE TRIGGER ... LANGUAGE csharp` devuelve `CADB0841`. Los triggers
existentes se disparan como antes. Las sentencias `CREATE TRIGGER` inline cuentan
para el [rate limit de compilación](#compile-rate-limit).

### Recompilación y propietario de los triggers {#trigger-recompilation-and-ownership}

La primera ejecución después de un cambio en la tabla o en una función inline a
la que llama vuelve a compilar el cuerpo en cada nodo. Una columna agregada y el
cuerpo reemplazado de una función se toman en cuenta automáticamente.

| Cambio | Resultado |
| --- | --- |
| Eliminar o cambiar el nombre de una columna que nombra el cuerpo | `CADB0530`. Elimina o reescribe el trigger primero. |
| Eliminar una función inline a la que llama, o cambiar los tipos de sus parámetros o de su resultado | `CADB0844`. Elimina o reescribe el trigger primero. |
| Cambiar el tipo de una columna | No se comprueba. Si el cuerpo no compila después del cambio, las escrituras que disparan el trigger devuelven `CADB0845` hasta que reemplazas el trigger. |

La comprobación de nombres de columnas es conservadora. Una variable local o una
cadena con el mismo texto que el nombre de una columna también cuenta como una
referencia.

El SQL de un trigger inline se ejecuta con los privilegios de su propietario, el
usuario que lo creó. El usuario que escribe no necesita los privilegios del
propietario. Por ejemplo, un usuario que solo tiene `INSERT` en `posts` puede
disparar un trigger de auditoría que escribe en `post_audit`. El propietario
necesita `INSERT` en `post_audit`. Los cambios a `NEW` en un trigger `BEFORE`
son parte de la propia escritura del usuario que escribe.

En el SQL de un trigger inline, `current_user()` devuelve el propietario. Para
guardar al usuario que escribe en una fila de auditoría, su sentencia puede
definir una columna como `current_user()`, y el trigger puede copiarla de `NEW`.
El SQL de un trigger DLL se ejecuta como el usuario que escribe.

Si se elimina el propietario, cada trigger inline de ese propietario devuelve
`CADB0846` cuando se dispara. Un usuario nuevo con el mismo nombre no se
convierte en el propietario. Para arreglar el trigger, un superusuario lo elimina
y lo vuelve a crear como un usuario con los privilegios necesarios. El
propietario también puede eliminar un trigger inline después de perder `ALTER`,
si tiene un privilegio que hace visible la base de datos.

Un trigger que se creó con la autenticación desactivada no tiene propietario, y
`SHOW TRIGGERS` no muestra ningún propietario para él. Después de activar la
autenticación, cada sentencia SQL de su cuerpo devuelve `CADB0846`, también
cuando lo dispara un superusuario. Sin embargo, un trigger `BEFORE` que solo
cambia `NEW` funciona como antes.

Los triggers DLL usan los privilegios del usuario que escribe. Si un trigger DLL
inserta filas de auditoría, los usuarios que escriben necesitan `INSERT` en la
tabla de auditoría, o la escritura devuelve `CADB0517`. No otorgues `UPDATE` ni
`DELETE` en esa tabla cuando el historial de auditoría deba estar protegido. Un
trigger inline puede obtener el privilegio `INSERT` de su propietario.

```camussql
SHOW TRIGGERS ON posts;
SHOW CREATE TRIGGER normalize ON posts;
DROP TRIGGER normalize ON posts;
```

Sin `ON`, `SHOW TRIGGERS` lista los triggers de todas las tablas. Muestra las dos
formas, con el propietario y el hash del código fuente. `SHOW CREATE TRIGGER`
devuelve `EXTERNAL NAME` para un trigger DLL, o el cuerpo de C# entre comillas
de dólar para un trigger inline. Las dos sentencias necesitan `SELECT` o `ALTER`
en la base de datos.

### Filas tipadas en los triggers {#typed-trigger-rows}

Implementa `ICamusTrigger<TRow>` para usar propiedades de C# con nombre en lugar
de llamadas a `IRow`. La clase de fila puede tener solo las columnas que necesita
tu trigger:

```csharp
using System.Threading.Tasks;
using CamusDB.Extensions;

namespace MyCompany.Ext;

public sealed class OrderRow
{
    [CamusColumn("customer_name")]
    public string? CustomerName { get; set; }
}

public sealed class TrimCustomerName : ICamusTrigger<OrderRow>
{
    public Task FireAsync(ITriggerContext<OrderRow> context)
    {
        if (context.New is { } row)
            row.CustomerName = row.CustomerName?.Trim();
        return Task.CompletedTask;
    }
}
```

```camussql
CREATE TRIGGER trim_customer ON orders BEFORE INSERT, UPDATE
EXTERNAL NAME 'MyCompany.Ext.TrimCustomerName';
```

Una propiedad pública con un getter y un setter públicos se mapea a la columna
con el mismo nombre, o a la columna de `[CamusColumn]`. Los nombres no distinguen
mayúsculas de minúsculas. Los otros miembros, como los campos y las propiedades
init-only, no se mapean. El tipo de una propiedad debe ser exactamente el tipo de
C# al que se mapea su columna. Una columna que falta o un tipo que no coincide
hace que `CREATE TRIGGER` devuelva `CADB0836`, con una lista de los problemas.

Usa propiedades nullable para las columnas que pueden ser `NULL` o faltar cuando
el trigger se dispara, por ejemplo el id de la fila en `BEFORE INSERT`. Un `NULL`
inesperado para una propiedad que no es nullable devuelve `CADB0818`.

Un trigger `BEFORE` solo vuelve a escribir las propiedades de `NEW` que
cambiaron. Los cambios a los objetos de un trigger `AFTER` se ignoran. Para
obtener las filas sin tipo, convierte el contexto a `ITriggerContext`.

Mientras el trigger exista, no se puede eliminar ni cambiar el nombre de una
columna mapeada (`CADB0530`). Si una actualización de la extensión cambia la
clase de fila de forma que ya no coincide con la tabla, la primera escritura que
dispara el trigger devuelve `CADB0836`.

Un trigger tipado crea un objeto para cada imagen de fila. Usa un trigger sin
tipo cuando ese costo importa.

## Procedimientos {#procedures}

Un procedimiento es una clase pública con el atributo `[CamusProcedure]` que
implementa `ICamusProcedure`. Debe tener un constructor público sin parámetros:

```csharp
using System.Collections.Generic;
using System.Threading.Tasks;
using CamusDB.Extensions;

[CamusProcedure("transfer", MinArguments = 3, MaxArguments = 3)]
public sealed class Transfer : ICamusProcedure
{
    public async Task ExecuteAsync(IProcedureContext context)
    {
        string from = (string)context.Arguments[0]!;
        string to = (string)context.Arguments[1]!;
        long amount = (long)context.Arguments[2]!;

        await context.Sql.ExecuteAsync(
            "UPDATE accounts SET balance = balance - @amount WHERE name = @name",
            new Dictionary<string, object?> { ["amount"] = amount, ["name"] = from });

        await context.Sql.ExecuteAsync(
            "UPDATE accounts SET balance = balance + @amount WHERE name = @name",
            new Dictionary<string, object?> { ["amount"] = amount, ["name"] = to });
    }
}
```

Después de instalar la extensión, llama al procedimiento con valores o
expresiones:

```camussql
CALL transfer('alice', 'bob', 30);
CALL transfer(@from, @to, 10 * 3);
```

Los argumentos se evalúan antes de que empiece el procedimiento. Una llamada con
una cantidad de argumentos fuera del rango de `MinArguments` a `MaxArguments`
devuelve `CADB0400`. El procedimiento se ejecuta en la transacción del `CALL`.
Su SQL hace commit como una sola unidad. Una excepción hace rollback de todos sus
cambios y devuelve `CADB0822`.

`CALL` devuelve la cantidad total de filas que cambiaron, y ningún conjunto de
resultados. Envíalo con la API non-query de tu cliente, como
`execute-sql-non-query` en la API HTTP. No puedes preparar un `CALL`. En esta
versión, solo un superusuario puede llamar a un procedimiento, porque los
privilegios para procedimientos todavía no están disponibles.

## SQL en un trigger o un procedimiento {#sql-in-a-trigger-or-procedure}

`context.Sql` ejecuta sentencias en la misma transacción que la sentencia que
llamó a la extensión, y con los privilegios del mismo usuario:

- `ExecuteAsync` ejecuta una sentencia de escritura, y devuelve la cantidad de
  filas que cambiaron.
- `QueryAsync` ejecuta `SELECT`, y devuelve copias de las filas. Las copias son
  válidas después de la llamada.
- El DDL y el control de transacciones, como `BEGIN` y `COMMIT`, devuelven
  `CADB0820`.
- La clave de un parámetro puede tener o no el `@` inicial.
- Las escrituras anidadas cuentan para `max_mutations_per_transaction`, y
  disparan los triggers de sus tablas.

Los triggers inline usan la forma `Sql.Set(...)` que describe
[Triggers inline](#inline-triggers), con los privilegios del propietario.

Un error en el SQL anidado hace que la transacción solo pueda hacer rollback,
también cuando la extensión captura la excepción. No hay savepoints. Un retorno
después de un error así devuelve `CADB0823`. Un commit de la transacción hace
rollback de ella y devuelve `CADB0824`. Las sentencias posteriores de la
transacción también devuelven un error, como se describe en
[Sentencias que fallan](/docs/sql-transactions#failed-statements).

## Valores admitidos {#supported-values}

| Tipo de CamusDB | Tipo de C# |
| --- | --- |
| `INT64` | `long` |
| `FLOAT64` | `double` |
| `FLOAT32` | `float` |
| `BOOL` | `bool` |
| `STRING` | `string` |
| `OID` | `string` con el texto del ObjectId |
| `UUID` | `Guid` |
| `BYTES`, incluidos los vectores | `byte[]` |
| `DATE`, `DATETIME` | `DateTime` en UTC. Un `DateTime` devuelto es un `DATETIME`. |
| `NUMERIC` | `decimal` |
| `ARRAY(E)` | `IReadOnlyList<T>` para el tipo mapeado del elemento |

Un argumento `INT64` se puede convertir a `double` o a `decimal`. Un `STRING` que
contiene un UUID se puede convertir a `Guid`. El JSON se pasa como `STRING`.

Los arrays de bytes se copian entre el servidor y la extensión. Un cambio en un
array que recibes no cambia los datos guardados.

### Arrays {#arrays}

Usa `IReadOnlyList<T>` en las firmas. Una firma con un array de CLR, como
`long[]`, devuelve un error. Un método declarado para devolver
`IReadOnlyList<long>` puede devolver un array:

```csharp
[CamusFunction("sum_list")]
public static long SumList(IReadOnlyList<long> values)
{
    long total = 0;
    foreach (long value in values) total += value;
    return total;
}
```

Un array `NULL` sigue la misma regla que el parámetro, según si es nullable o
no. Para los tipos de valor, un elemento `NULL` necesita un tipo de elemento
nullable, como `IReadOnlyList<long?>`. Con `IReadOnlyList<long>`,
`sum_list(ARRAY[1, NULL, 3])` devuelve `CADB0400`. No se admiten los arrays
anidados ni los arrays de `byte[]`.

En los argumentos de los procedimientos y en `IRow.GetValue`, un array es una
lista con elementos nullable. Para un acceso tipado a los arrays de una fila, usa
`IRow.GetArray<T>` y `IWritableRow.SetArray<T>`.

### Precisión decimal {#decimal-precision}

El `NUMERIC` de CamusDB puede guardar más dígitos significativos que el
`decimal` de .NET. Un valor que no cabe devuelve `CADB0810`, y no se trunca. Por
ejemplo, `99999999999999999999999999999` (29 dígitos) no cabe. Un `decimal`
devuelto con más de nueve dígitos fraccionarios se redondea a la mitad
alejándose de cero, igual que los otros valores `NUMERIC`. Por ejemplo, una
función que devuelve `2m / 3m` da `0.666666667`.

## Despliega las extensiones {#deploy-extensions}

Compila la biblioteca de clases y copia la DLL a cada nodo de CamusDB. Después
agrega la ruta absoluta a la lista de la configuración del servidor:

```yaml
extension_assemblies:
  - /opt/camusdb/extensions/MyCompany.Ext.dll

unsafe_extension_assemblies:
  - /opt/camusdb/extensions/MyCompany.Reviewed.dll
```

Cada nodo carga su copia local de la DLL en el proceso del servidor de CamusDB.
Las llamadas SQL y las APIs de escritura tipadas llaman al código de la extensión
en ese proceso:

<ArchDiagram
  sources={[
    {label: 'Llamadas SQL', icon: 'log'},
    {label: 'APIs de escritura tipadas', icon: 'log'},
  ]}
  group="Nodo de CamusDB"
  hub={{label: 'Servidor de CamusDB', icon: 'server'}}
  targets={[{label: 'DLL de la extensión de C#', sub: 'Funciones, triggers, procedimientos', icon: 'chip'}]}
  title="Las llamadas SQL y las APIs de escritura tipadas llegan a un servidor de CamusDB. El servidor carga y llama a una DLL de extensión de C# en su proceso. Cada nodo necesita una copia de la DLL."
/>

Los flags de la línea de comandos son `--extension-assemblies` y
`--unsafe-extension-assemblies`, con las rutas separadas por espacios. Un cambio
en cualquiera de los dos ajustes necesita un reinicio. Para cargar un build
nuevo, reemplaza el archivo y reinicia el nodo. Al arrancar, el servidor escribe
en el log cada extensión que carga, con su nivel de confianza, su SHA-256 y sus
miembros.

La DLL no se guarda en la base de datos, y no se replica. Debes copiar los mismos
archivos a cada nodo. El servidor no arranca si falta un archivo configurado o si
dos archivos declaran el mismo nombre y la misma versión. Para más información
sobre los ajustes, consulta [Configuración](/docs/configuration).

Una extensión instalada guarda el SHA-256 de su DLL y un hash de dependencias. En
una extensión no segura, el hash de dependencias cubre los otros archivos de su
carpeta y de sus subcarpetas, también las bibliotecas nativas y los archivos
`.pdb`. Dale a cada extensión no segura una carpeta propia, y despliega la
carpeta como una sola unidad en cada nodo. Las extensiones seguras no pueden
cargar dependencias privadas.

Las dependencias se vuelven a comprobar cuando se cargan por primera vez. Un
archivo que se agregó o se cambió después del arranque devuelve un error.
Reinicia los nodos después de cambiar archivos. Para aceptar dependencias
cambiadas con la misma versión, despliega la carpeta en todos los nodos y
reinícialos. Después ejecuta `ALTER EXTENSION name UPDATE TO 'same version'`.
`SHOW EXTENSIONS` muestra el hash en `dependencies_sha256`. Solo la cuenta del
operador debería tener acceso de escritura a las carpetas de las extensiones.

Sin `VERSION`, `CREATE EXTENSION` selecciona la versión más alta que carga el
nodo. Deberías fijar la versión en los scripts de despliegue, sobre todo durante
los rolling upgrades.

### Rolling upgrade {#rolling-upgrade}

1. Copia la DLL nueva a cada nodo, junto a la anterior. Agrega las dos rutas a
   `extension_assemblies`, o a la lista de ensamblados no seguros. Reinicia los
   nodos uno por uno. Las bases de datos usan su versión instalada hasta que las
   actualizas.
2. En cada base de datos, ejecuta `ALTER EXTENSION text_utils UPDATE TO '2.0.0'`.
   El log del esquema replica el cambio en todos los nodos.
3. Cuando ninguna base de datos use la versión anterior, quita su ruta y su
   archivo. Después vuelve a reiniciar los nodos.

Antes de una instalación o una actualización, el nodo que la ejecuta comprueba si
los otros nodos del clúster tienen el build de destino. Un nodo que responde y no
carga el build hace que la sentencia devuelva `CADB0835`, con los nombres de esos
nodos. Los nodos que no responden se omiten. Esto significa que la comprobación
no demuestra que un nodo desconectado tenga el build.

### Builds faltantes {#missing-builds}

Puede que un nodo no tenga la versión instalada, o que tenga un hash de DLL
distinto. Este nodo arranca y atiende las sentencias que no usan la extensión.
Cuando abre la base de datos, escribe el problema en el log:

```text
Database shop has extension text_utils installed, but this node loads extension 'text_utils' versions 1.0.0, not the installed version 2.0.0; statements that use it fail on this node until the same file is deployed
```

En este nodo, las llamadas a funciones y a procedimientos devuelven `CADB0834`.
Las escrituras en tablas con triggers de la extensión devuelven el mismo error.
`SHOW EXTENSIONS` muestra el build instalado como `missing`. Para arreglar el
nodo, despliega el build exacto y reinicia el nodo.

El playground del navegador no puede cargar extensiones. `camus-dump` 0.18.0 y
posteriores incluyen en un dump las instalaciones de extensiones y los triggers.
Los archivos DLL no están en el dump. Despliégalos antes de cargar el dump. Para
más información, consulta
[Dump lógico y reimportación](/docs/logical-dump-and-reimport).

## Ensamblados seguros y no seguros {#safe-and-unsafe-assemblies}

Los archivos de `extension_assemblies` son **extensiones seguras**. Antes de
cargar una, el servidor inspecciona sus metadatos en busca de APIs que no están
permitidas, como el acceso a archivos y la carga dinámica de ensamblados. Un
hallazgo detiene el arranque, y el error lo nombra:

```text
Extension '/opt/camusdb/extensions/Bad.Ext.dll' failed the SAFE check (1 finding(s)): type System.IO.File. Review the code, then list it under unsafe_extension_assemblies if it must load.
```

Las dependencias que una extensión segura carga en tiempo de ejecución también
deben estar en la lista de permitidos.

Los archivos de `unsafe_extension_assemblies` omiten estas comprobaciones.
Pueden cargar dependencias privadas desde su carpeta. Al arrancar, el servidor
escribe una advertencia en el log por cada extensión no segura.

El modo seguro es una comprobación de revisión. No es un sandbox. El código de
las extensiones se ejecuta en el proceso de la base de datos, con los permisos
de ese proceso. Puede usar CPU o memoria sin límite, y un desbordamiento de pila
puede detener el servidor. Despliega solo código revisado. Las listas de
ensamblados que controla el operador son el límite de seguridad.

## Transacciones, reintentos y efectos secundarios {#transactions-retries-and-side-effects}

Las escrituras en la base de datos a través de `context.Sql` hacen commit y
rollback con la sentencia externa. CamusDB puede volver a ejecutar una sentencia
después de un conflicto serializable o durante un cambio de esquema. Un intento
al que se le hizo rollback no deja cambios en la base de datos. Sin embargo, un
efecto fuera de la base de datos, como una llamada de red o la escritura de un
archivo, puede ocurrir más de una vez.

Deberías mantener el comportamiento de las extensiones dentro de la base de datos
cuando sea posible. Un efecto externo debe ser idempotente, o debe ocurrir
después de que la transacción haga commit. Un fallo de un trigger o de un
procedimiento en una transacción explícita hace rollback de la transacción.

## Límites {#limits}

- Los triggers y los procedimientos se pueden anidar hasta 16 niveles. Una
  llamada más profunda devuelve `CADB0819`. Por ejemplo, un trigger que escribe
  en su propia tabla llega a este límite.
- Las escrituras de los triggers y de los procedimientos cuentan para
  `max_mutations_per_transaction`.
- Las filas que se conservan para los triggers `AFTER` cuentan para
  `spill_threshold_bytes`. Una sentencia que supera ese límite devuelve
  `CADB0826`.
- La cancelación es cooperativa. En esta versión, una escritura no se puede
  cancelar después de que empieza a escribir.
- CamusDB no puede detener un método de una DLL que no retorna. El código inline
  tiene los presupuestos que se describen en
  [Código permitido y presupuestos de recursos](#allowed-code-and-resource-budgets).

## Inspecciona las extensiones cargadas {#inspect-loaded-extensions}

Usa `SHOW EXTENSIONS` para comprobar las DLL que carga un nodo, y las extensiones
que instala la base de datos actual:

```camussql
SHOW EXTENSIONS;
```

| Columna | Significado |
| --- | --- |
| `name`, `version`, `status` | La extensión, su versión y su estado en la base de datos actual. |
| `path`, `trust` | El archivo DLL, y `safe` o `unsafe`. Los dos son null para un build `missing`. |
| `sha256`, `dependencies_sha256` | El hash de la DLL, y el hash de sus dependencias. |
| `requires` | Las extensiones que necesita esta extensión. |
| `functions`, `triggers`, `procedures`, `aggregates`, `table_functions` | Los miembros, separados por comas. |
| `signatures` | Las firmas de las funciones, separadas por `; `, como `greet(STRING, [STRING]) -> STRING`. Los parámetros opcionales están entre corchetes. |

| Estado | Significado en la base de datos actual |
| --- | --- |
| `available` | El nodo carga el build, y esta base de datos no lo usa. |
| `installed` | Esta base de datos usa este build, y el nodo lo carga. |
| `missing` | Esta base de datos usa un build que el nodo no cargó. El nodo no tiene la DLL de esa versión, o sus archivos tienen un hash diferente. |

La sentencia muestra el estado de un nodo, y necesita un superusuario. Para
encontrar despliegues inconsistentes, compara `sha256` entre los nodos. Si no hay
extensiones cargadas ni instaladas, no devuelve filas.

## Prueba la extensión de ejemplo {#try-the-sample-extension}

El [repositorio de la extensión de ejemplo](https://github.com/camusdb/camusdb-extension-sample)
construye una pequeña librería. Las funciones escalares comprueban ISBN y
calculan precios. Los triggers normalizan las filas de los libros y guardan los
cambios de precio. Un procedimiento hace un pedido en una sola transacción.

El repositorio incluye scripts SQL de demostración, pruebas unitarias que no
necesitan un servidor, y scripts para compilar la DLL e iniciar CamusDB. Sigue su
guía de inicio rápido con el SDK de .NET 10 o posterior y CamusDB 0.16.1 o
posterior.

## Códigos de error {#error-codes}

Para los códigos de error de las extensiones y del código inline, consulta
[Errores de las extensiones de C#](/docs/error-codes#c-extension-errors) y
[Errores de C# inline](/docs/error-codes#inline-c-errors).
