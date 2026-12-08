---
sidebar_position: 4.3
translation_source: 146bb069ba677bd3713db1c4d10c62c942ae64cf
---

# Funciones de fecha y hora

Las funciones de fecha y hora responden preguntas sobre el tiempo en SQL, por
ejemplo los pedidos de este mes o los días que faltan para que venza una
suscripción. Las funciones de reloj, como `now()`, siguen a PostgreSQL. CamusDB
también tiene las funciones de formato de PostgreSQL y de MySQL. También tiene
atajos de MySQL, como `year`. Esto significa que las consultas que migras
necesitan menos cambios.

Las funciones reciben valores `DATE` y `DATETIME`, y dos formas de cadena:

- Una fecha, como `2024-06-15`.
- Un timestamp con un marcador de UTC o un desfase horario (*offset*), como
  `2024-06-15T10:30:00Z` o `2024-06-15T10:30:00+05:00`.

Una cadena de timestamp que no tiene un desfase, como `2024-06-15T10:30:00`,
devuelve `CADB0400`. Su zona horaria es ambigua. Sin embargo,
[`CAST` y las funciones de conversión](/docs/functions-conversion) leen esa
cadena como UTC. Un espacio en lugar de la `T` devuelve `CADB0400` en los dos
casos. También puedes escribir
[literales con tipo](/docs/data-types#typed-datetime-literals), como
`DATE '2024-06-15'`.

## Unidades {#units}

| Unidades | Dónde |
| --- | --- |
| `year`, `quarter`, `month`, `week`, `day`, `hour`, `minute`, `second` | Todas las funciones que reciben una unidad. |
| `millisecond`, `microsecond` (o `us`), `decade`, `century`, `millennium` | Todas las funciones que reciben una unidad. |
| `dow` (0 = domingo), `isodow` (1 = lunes a 7 = domingo), `doy` (día del año), `isoyear`, `epoch` (segundos Unix) | Solo `date_part` y `EXTRACT`. |

Los nombres en plural, como `days` y `millennia`, también funcionan. Como parte,
`week` es la semana ISO 8601. `millisecond` y `microsecond` son la fracción del
segundo (de 0 a 999, y de 0 a 999999).

## Las funciones {#the-functions}

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `current_timestamp()` | `DATETIME` | El inicio de la transacción actual, en UTC. |
| `now()`, `transaction_timestamp()` | `DATETIME` | Alias de `current_timestamp()`. |
| `current_date()` | `DATE` | La fecha UTC al inicio de la transacción actual. |
| `statement_timestamp()` | `DATETIME` | El inicio de la sentencia actual, en UTC. |
| `clock_timestamp()` | `DATETIME` | El instante actual en UTC, que se lee en cada llamada. |
| `sysdate()` | `DATETIME` | Un alias de `clock_timestamp()`. |
| `date_add(value, amount, unit)` | `DATETIME` | Suma una cantidad `INT64` de la unidad. Un `DATE` se convierte en un `DATETIME`. |
| `date_add(value, interval)`, `date_sub(value, interval)` | `DATETIME` | Suma o resta un intervalo, con meses de calendario. |
| `date_diff(start, end, unit)` | `INT64` | La diferencia de `start` a `end`, como un número de unidades. |
| `date_part(unit, value [, zone])` | `INT64` | Una parte de un valor temporal en UTC o en la zona indicada, o un campo de un intervalo. |
| `EXTRACT(unit FROM value)` | `INT64` | La forma del estándar SQL de `date_part`. La unidad es una palabra o una cadena. |
| `date_trunc(unit, value [, zone])` | `DATETIME` | El instante UTC al inicio de la unidad en UTC o en la zona indicada. |
| `unix_timestamp([value])` | `INT64` | Los segundos Unix de `value`, o del inicio de la transacción. |
| `unix_timestamp_ms([value])` | `INT64` | Como `unix_timestamp`, en milisegundos. Una fracción se redondea hacia abajo. |
| `from_unixtime(seconds)` | `DATETIME` | Segundos Unix a UTC, redondeados al microsegundo. Una fracción `NUMERIC` es exacta. |
| `make_date(year, month, day)` | `DATE` | Una fecha a partir de partes enteras. |
| `make_timestamp(year, month, day, hour, minute, second)` | `DATETIME` | Un timestamp UTC. `second` puede tener una fracción. |
| `makedate(year, day_of_year)` | `DATE` | Una fecha a partir de un día del año al estilo de MySQL. |
| `last_day(value)` | `DATE` | El último día del mes UTC de `value`. |
| `to_char`, `to_timestamp`, `to_date`, `date_format`, `str_to_date` | | Consulta [Formato y análisis con patrones](#pattern-formatting-and-parsing). |

## Zonas horarias {#time-zones}

Usa una zona horaria para agrupar pedidos por día comercial local o para mostrar
un evento en la hora local de un usuario. `date_trunc`, `date_part` y `to_char`
aceptan un último argumento opcional, y usan UTC por defecto.

```camussql
SELECT date_trunc('day', created, 'America/Bogota') AS local_day, count(*)
FROM orders
GROUP BY date_trunc('day', created, 'America/Bogota');

SELECT to_char('2026-11-01T06:30:00Z', 'YYYY-MM-DD HH24:MI TZ OF', 'America/New_York');
-- 2026-11-01 01:30 EST -05
```

Usa un nombre o un alias de IANA, como `America/New_York` o `US/Eastern`. Las
mayúsculas y minúsculas no importan. Los nombres desconocidos y los desfases
numéricos, como `'+05:30'`, devuelven `CADB0400`. Una zona NULL devuelve NULL.

`date_trunc` devuelve el instante UTC en el que empieza la unidad local. Durante
el salto del cambio al horario de verano (*spring-forward*), una unidad cuyo
inicio se saltó empieza en la transición. Durante el solapamiento del regreso al
horario estándar (*fall-back*), una unidad de un día o más grande empieza en la
primera ocurrencia de su límite. Una unidad más corta se trunca dentro de la
ocurrencia que contiene la entrada, y usa la transición si el reloj se saltó su
inicio.

`date_part` devuelve la parte pedida de la hora local. La parte `epoch` no
depende de la zona. Un argumento de intervalo usa la forma de dos argumentos.
Una entrada `DATE` representa la medianoche UTC antes de la conversión a la hora
local.

Las reglas de las zonas horarias vienen con el servidor y pueden cambiar entre
versiones. Durante un rolling upgrade, el coordinador evalúa los fragmentos que
usan una zona cuando su nodo de destino tiene otra versión de los datos de
zonas horarias. Un
[índice de expresiones](/docs/sql-indexes#expression-indexes) no puede usar
estas formas de tres argumentos.

## Hora de la transacción, de la sentencia y del reloj {#transaction-statement-and-clock-time}

Las funciones de reloj siguen a PostgreSQL:

- `now()` y las demás funciones de hora de la transacción devuelven el inicio de
  la transacción. Todas las filas y las sentencias de una transacción reciben el
  mismo valor. Las funciones `unix_timestamp` usan esta hora cuando no pasas un
  valor.
- `statement_timestamp()` devuelve el inicio de la sentencia. Cada sentencia
  recibe un valor nuevo.
- `clock_timestamp()` y `sysdate()` leen el reloj en cada llamada. Dos filas de
  una sentencia pueden recibir valores diferentes.

Usa `now()` para tener una sola hora en toda una transacción. Para medir el
tiempo transcurrido en una transacción, usa `clock_timestamp()`.

## Atajos de MySQL {#mysql-shortcuts}

Cada atajo recibe un valor temporal y devuelve una de sus partes en UTC:

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `year(x)`, `month(x)`, `day(x)` | `INT64` | La misma parte que `date_part`. `dayofmonth(x)` es un alias de `day(x)`. |
| `hour(x)`, `minute(x)`, `second(x)` | `INT64` | La misma parte que `date_part`. |
| `quarter(x)` | `INT64` | De 1 a 4. |
| `dayofyear(x)` | `INT64` | De 1 a 366. |
| `dayofweek(x)` | `INT64` | 1 = domingo a 7 = sábado. |
| `weekday(x)` | `INT64` | 0 = lunes a 6 = domingo. |
| `dayname(x)` | `STRING` | El nombre del día en inglés, como `Sunday`. |
| `monthname(x)` | `STRING` | El nombre del mes en inglés, como `June`. |
| `week(x[, mode])` | `INT64` | Modo 0 (por defecto): las semanas empiezan el domingo, y los días antes del primer domingo son la semana 0. Modo 3: la semana ISO 8601. Los otros modos devuelven `CADB0400`. |

`dayofweek(x)` cuenta desde 1, y `date_part('dow', x)` cuenta desde 0. `DATE` es
una palabra clave de tipo, y no hay una función `DATE(x)`. Usa `CAST(x AS DATE)`.

```camussql
SELECT EXTRACT(year FROM '2024-06-16'), dayofweek('2024-06-16'), week('2024-01-07');
-- 2024, 1, 1
```

## Resultados con tipo {#typed-results}

Puedes insertar el resultado de una función temporal en una columna temporal, o
compararlo con una, y no necesitas un cast:

```camussql
INSERT INTO events (id, happened_at)
VALUES (GEN_ID(), now());

SELECT *
FROM events
WHERE happened_at < current_timestamp();

SELECT date_add(happened_at, 7, 'days')
FROM events;
```

`date_add` devuelve un `DATETIME`. Esto significa que un día sumado a un `DATE`
da un datetime a la medianoche UTC. Un `DATE` y un `DATETIME` se pueden comparar.

## Ejemplos {#examples}

```camussql
SELECT current_timestamp(), now(), current_date();

SELECT date_add('2024-06-15', 1, 'day');
-- 2024-06-16T00:00:00.0000000Z

SELECT date_add('2024-06-15T10:30:00Z', 2, 'hours');
-- 2024-06-15T12:30:00.0000000Z

SELECT date_diff('2024-06-01', '2024-06-11', 'days');
-- 10

SELECT date_part('hour', '2024-06-15T10:30:00+05:00');
-- 5

SELECT date_trunc('month', '2024-06-15T10:30:45.123Z');
-- 2024-06-01T00:00:00.0000000Z

SELECT unix_timestamp('2024-06-15T10:30:00Z');
-- 1718447400

SELECT unix_timestamp('2024-06-15');
-- 1718409600

SELECT from_unixtime(1718447400);
-- 2024-06-15T10:30:00.0000000Z

SELECT make_date(2024, 2, 29);
-- 2024-02-29

SELECT make_timestamp(2026, 1, 1, 0, 0, 0.123);
-- 2026-01-01T00:00:00.1230000Z

SELECT makedate(2024, 60), last_day('2024-02-10');
-- 2024-02-29, 2024-02-29

SELECT unix_timestamp_ms('2024-06-15T10:30:00Z');
-- 1718447400000
```

Los constructores de fechas devuelven `NULL` si un argumento es `NULL`. Una
parte no válida devuelve `CADB0400`, y el mensaje nombra la parte. Los años
deben estar entre 1 y 9999.

`make_timestamp` redondea un segundo fraccionario al microsegundo. Un valor que
se redondea hacia arriba a 60 segundos pasa al minuto siguiente. Un día de
`makedate` después del final del año continúa en el año siguiente. Un día menor
que 1 devuelve `CADB0400`.

## Funciones de intervalos {#interval-functions}

Usa [intervalos](/docs/data-types#intervals) para calcular edades de calendario
o para agrupar timestamps en buckets:

| Función | Devuelve | Comportamiento |
| --- | --- | --- |
| `age(a, b)` | `INTERVAL` | La diferencia de calendario `a - b`, con partes de calendario y tiempo. |
| `age(a)` | `INTERVAL` | Igual que `age(current_date(), a)`, con la fecha UTC de la transacción a la medianoche. |
| `make_interval(years, months, weeks, days, hours, mins, secs)` | `INTERVAL` | Un intervalo a partir de partes posicionales. Las partes finales que omites valen cero. |
| `justify_days(i)` | `INTERVAL` | Convierte cada 30 días en un mes, y alinea los signos de los meses y los días. |
| `justify_hours(i)` | `INTERVAL` | Convierte cada 24 horas en un día, y alinea los signos de los días y el tiempo. |
| `justify_interval(i)` | `INTERVAL` | Aplica las dos conversiones. |
| `date_bin(stride, source, origin)` | `DATETIME` | El inicio del bucket que contiene `source`, alineado con `origin`. |

```camussql
SELECT age(DATE '2001-04-10', DATE '1957-06-13');
-- P43Y9M27D

SELECT make_interval(0, 0, 0, 1, 2);
-- P1DT2H

SELECT justify_interval(INTERVAL '1 month -1 hour');
-- P29DT23H

SELECT date_bin(INTERVAL '15 minutes',
  TIMESTAMP '2024-06-15T15:44:17Z',
  TIMESTAMP '2024-06-15T00:00:00Z');
-- 2024-06-15T15:30:00.0000000Z

SELECT DATE_ADD(DATE '2024-01-31', INTERVAL 1 MONTH);
-- 2024-02-29T00:00:00.0000000Z
```

`age` toma días prestados con la longitud del mes de la fecha más antigua, como
en PostgreSQL. Las dos formas de `age` son volátiles en CamusDB. Una restricción
`CHECK` no las puede usar, y una consulta que las llama no usa la caché de
resultados. En PostgreSQL, la forma de dos argumentos es inmutable.

`make_interval` recibe hasta siete argumentos posicionales. Los argumentos con
nombre no están soportados. Todas las partes excepto los segundos deben ser
`INT64`. Los segundos pueden tener una fracción, que se redondea al
microsegundo. Una parte fuera de rango devuelve `CADB0400`.

`date_bin` necesita un paso (*stride*) positivo que no use meses, y un origen
explícito. Un valor anterior al origen va al bucket anterior al origen. Un
argumento `NULL` de una función de intervalos devuelve `NULL`.

### Extracción de campos de intervalos {#extracting-interval-fields}

`EXTRACT` y `date_part` leen las partes de un intervalo, y no las normalizan:

```camussql
SELECT EXTRACT(hour FROM INTERVAL '36 hours'),
       date_part('day', INTERVAL '36 hours');
-- 36, 0
```

El año es el total de meses dividido entre 12, y el mes es el resto. Cada campo
tiene el signo de su parte. Los resultados son `INT64`, y PostgreSQL devuelve un
`NUMERIC` fraccionario. Los segundos son enteros, y los milisegundos y los
microsegundos son la fracción del segundo. Para un intervalo, `epoch` devuelve
segundos, redondeados hacia abajo, con 365.25 días por cada año y 30 días por
cada mes restante.

Las posiciones de calendario, como `dow`, no se pueden extraer de un intervalo.
Devuelven `CADB0400`.

## Valores NULL y errores {#nulls-and-errors}

Las funciones devuelven `NULL` si un argumento es `NULL`. Esto también se aplica
a `EXTRACT` y a los atajos de MySQL.

Las siguientes condiciones devuelven `CADB0400`:

- Una unidad no válida.
- Una cadena de fecha no válida, o un timestamp que no tiene un desfase.
- Un timestamp Unix fuera del rango soportado.
- Un desbordamiento de fecha o de hora.

## Formato y análisis con patrones {#pattern-formatting-and-parsing}

Estas funciones convierten un `DATE` o un `DATETIME` en texto con un patrón, o
analizan texto y lo convierten en un valor. Hay dos lenguajes de patrones:

- **Patrones de plantilla de PostgreSQL**, por ejemplo `'YYYY-MM-DD HH24:MI:SS'`.
- **Especificadores `%` de MySQL**, por ejemplo `'%Y-%m-%d %H:%i:%s'`.

Los dos lenguajes se compilan a los mismos campos. Esto significa que un campo
se formatea y se analiza de la misma forma en los dos.

| Función | Resultado | Lenguaje de patrones |
|----------|--------|------------------|
| `to_char(temporal, pattern [, zone])` | `STRING` | PostgreSQL |
| `to_timestamp(text, pattern)` | `DATETIME` | PostgreSQL |
| `to_date(text, pattern)` | `DATE` | PostgreSQL |
| `date_format(temporal, pattern)` | `STRING` | MySQL |
| `str_to_date(text, pattern)` | `DATETIME` | MySQL |

Dos formas de un argumento tienen un significado diferente:

- `to_date(x)` es el cast a `DATE`, igual que `CAST(x AS DATE)`.
- `to_timestamp(seconds)` es el nombre de PostgreSQL de `from_unixtime(seconds)`.

Un argumento `temporal` sigue las reglas de entrada del inicio de esta página.
Un argumento `NULL` devuelve `NULL`.

```camussql
SELECT to_char(created, 'FMDay, DD Mon YYYY HH12:MI AM') FROM events;
-- Sunday, 16 Jun 2024 10:30 AM

INSERT INTO imports (id, day) VALUES (1, to_date('03/15/2026', 'MM/DD/YYYY'));

SELECT date_format(created, '%W %M %e, %Y') FROM events;
-- Sunday June 16, 2024

SELECT * FROM events WHERE created >= str_to_date('June 17, 2024', '%M %e, %Y');
```

### Reglas para todos los patrones {#rules-for-all-patterns}

- **UTC es el valor por defecto.** Pasa una [zona horaria](#time-zones) a `to_char` para dar formato a la hora local.
- **Los nombres están en inglés.** Los nombres de los meses y de los días no
  cambian con la configuración regional del servidor, y no hay un ajuste de
  configuración regional.
- **Las funciones son deterministas.** Las definiciones guardadas las pueden
  usar, como una restricción `CHECK` o el cuerpo de una vista.
- **El rango de años es de 1 a 9999.** Un valor fuera de este rango devuelve un error.
- **La fracción tiene seis dígitos.** Ningún campo imprime ni lee el séptimo
  dígito (100 ns) de un `DATETIME`.
- **Cada patrón se compila una vez.** La forma compilada de cada texto de patrón
  se guarda en caché. Esto significa que un patrón literal no se vuelve a
  compilar para cada fila.

### Patrones de plantilla de PostgreSQL {#postgresql-template-patterns}

Las palabras clave distinguen entre mayúsculas y minúsculas, como en PostgreSQL.
Un campo numérico tiene una forma en mayúsculas y otra en minúsculas, como
`YYYY` y `yyyy`. Un campo de nombre tiene tres formas, y la forma que usas
define las mayúsculas y minúsculas del nombre impreso.

| Patrón | Salida del formato | Notas |
|---------|---------------|-------|
| `YYYY` | El año, 4 dígitos (`0099`, `2026`). | |
| `YYY`, `YY`, `Y` | Los últimos 3, 2 o 1 dígitos del año. | Análisis: el año más cercano a 2020 (consulta más abajo). |
| `IYYY` | El año ISO 8601, 4 dígitos. | |
| `MM` | El mes, `01`-`12`. | |
| `Mon`, `MON`, `mon` | `Mar`, `MAR`, `mar`. | |
| `Month`, `MONTH`, `month` | `March`, `MARCH`, `march`, rellenado con espacios hasta 9 caracteres. | |
| `DD` | El día del mes, `01`-`31`. | |
| `DDD` | El día del año, `001`-`366`. | |
| `D` | El día de la semana, `1` = domingo a `7` = sábado. | |
| `ID` | El día de la semana ISO, `1` = lunes a `7` = domingo. | |
| `Dy`, `DY`, `dy` | `Sun`, `SUN`, `sun`. | |
| `Day`, `DAY`, `day` | `Sunday`, `SUNDAY`, `sunday`, rellenado con espacios hasta 9 caracteres. | |
| `WW` | La semana del año, `01`-`53`. La semana 1 es del 1 al 7 de enero. | |
| `IW` | La semana ISO 8601, `01`-`53`. | |
| `Q` | El trimestre, `1`-`4`. | |
| `HH`, `HH12` | La hora, `01`-`12`. | |
| `HH24` | La hora, `00`-`23`. | |
| `MI` | El minuto, `00`-`59`. | |
| `SS` | El segundo, `00`-`59`. | |
| `MS` | La fracción del segundo en milisegundos, `000`-`999`. | |
| `US` | La fracción del segundo en microsegundos, `000000`-`999999`. | |
| `AM`, `PM`, `am`, `pm` | `AM` o `PM` según la hora. Las mayúsculas y minúsculas siguen al patrón. | `AM` y `PM` son el mismo campo. |
| `TZ`, `tz` | La abreviatura en el instante de entrada, como `EST` o `est`. | El valor por defecto es `UTC` o `utc`. |
| `OF` | El desfase en el instante de entrada, como `-05` o `+05:30`. | El valor por defecto es `+00`. `FMOF` quita el relleno de la hora, como en `+5:30`. |
| Prefijo `FM` | Desactiva el relleno del campo siguiente. | `FMMM` imprime `3`, y `FMMonth` imprime `March`. |
| `"text"` | El texto tal como está escrito. | Usa `\"` para una comilla doble. |

Los otros caracteres se imprimen tal como están escritos. Pon las letras entre
comillas dobles. Una letra puede iniciar una palabra clave. Por ejemplo, escribe
`'YYYY-MM-DD"T"HH24:MI:SS'` para la forma ISO 8601.

### Especificadores de MySQL {#mysql-specifiers}

| Especificador | Salida del formato | Notas |
|-----------|---------------|-------|
| `%Y` | El año, 4 dígitos. | |
| `%y` | El año, 2 dígitos. | Análisis: 00-69 es 2000-2069, y 70-99 es 1970-1999. |
| `%m` | El mes, `01`-`12`. | |
| `%c` | El mes, `1`-`12`. | |
| `%d` | El día del mes, `01`-`31`. | |
| `%e` | El día del mes, `1`-`31`. | |
| `%H` | La hora, `00`-`23`. | |
| `%h`, `%I` | La hora, `01`-`12`. | |
| `%i` | El minuto, `00`-`59`. | |
| `%s`, `%S` | El segundo, `00`-`59`. | |
| `%f` | La fracción del segundo en microsegundos, `000000`-`999999`. | |
| `%p` | `AM` o `PM`. | |
| `%M` | El nombre del mes, `January`-`December`. | |
| `%b` | El nombre del mes, 3 letras, `Jan`-`Dec`. | |
| `%W` | El nombre del día, `Sunday`-`Saturday`. | |
| `%a` | El nombre del día, 3 letras, `Sun`-`Sat`. | |
| `%j` | El día del año, `001`-`366`. | |
| `%u` | La semana, `00`-`53`. Las semanas empiezan el lunes, como en `WEEK(x, 1)` de MySQL. | Los días antes de la semana 1 son la semana 0. |
| `%v` | La semana ISO 8601, `01`-`53`, como en `WEEK(x, 3)`. | |
| `%%` | `%`. | |

Cualquier otro especificador devuelve `CADB0400`. MySQL imprime la letra, y eso
oculta los errores del patrón.

### Cómo funciona el análisis {#how-parsing-works}

Las funciones de análisis son estrictas. El texto que no coincide con el patrón
devuelve `CADB0400`. El mensaje cita el texto y el patrón, y da el motivo:

```text
Function 'to_date' could not parse '02/30/2026' with pattern 'MM/DD/YYYY': day 30 is out of range for February 2026, which has 28 days
```

El analizador sigue estas reglas:

1. Un campo numérico lee desde 1 dígito hasta su ancho completo. Por ejemplo, `3/5/2026` coincide con `MM/DD/YYYY`.
   `20260315` coincide con `YYYYMMDD`.
2. Un campo de fracción lee los dígitos después del punto decimal. `MS` lee `5`
   como 500 ms. `US` y `%f` leen `5` como 500000 microsegundos.
3. Un campo de nombre coincide con los nombres en inglés, en mayúsculas o en
   minúsculas. Por ejemplo, `MAR` coincide con `Mon`.
4. Una secuencia de espacios en el patrón coincide con uno o más espacios en el
   texto. Esto significa que el relleno que imprimen `Month` y `Day` se puede
   volver a leer.
5. Los otros caracteres del patrón, y el texto entre comillas, deben coincidir
   exactamente.
6. El texto completo debe coincidir. Los caracteres extra después del patrón
   devuelven un error.
7. Cada campo debe estar dentro de su rango. Por ejemplo, `MM` debe ser de 1 a 12.
8. El patrón debe tener un campo de año. Cada fecha necesita un año.
9. Un mes o un día que falta vale 1. Un campo de hora que falta vale 0.
10. Dos campos que dan el mismo valor deben concordar. Por ejemplo, `MM` y `Mon`
    deben nombrar el mismo mes.

La fecha viene de una de estas fuentes:

- El año, el mes y el día.
- El año y `DDD` o `%j` (el día del año), si el patrón no tiene un mes ni un
  día.
- `IYYY`, `IW` e `ID` (el año, la semana y el día ISO). Un `IW` que falta es la
  semana 1, y un `ID` que falta es el lunes.

Un patrón con `IYYY` no puede tener también un campo de fecha gregoriana, como
`YYYY`.

Algunos campos repiten lo que dice la fecha, por ejemplo `Day` o `%W`. El analizador compara estos campos con la fecha. Un día del año (`DDD`
o `%j`) también se compara, si el patrón tiene un mes o un día. Una discrepancia devuelve un error. El texto nombra dos fechas
diferentes.

Los campos de reloj siguen estas reglas:

- Con un campo de 12 horas (`HH`, `HH12`, `%h`, `%I`), `AM` o `PM` define la
  mitad del día. Si no hay un campo `AM` o `PM`, la hora es AM. Entonces `12`
  significa medianoche.
- Un campo `AM` o `PM` necesita un campo de 12 horas. Si no lo hay, devuelve un
  error.
- Un campo de 12 horas y uno de 24 horas en un patrón deben dar la misma hora.
- `MS` y `US` en un patrón deben concordar. `to_char` imprime `020` y `020000`
  para 20 ms, y ese texto se vuelve a leer como 20 ms.
- `TZ` lee `UTC`, y `OF` lee `+00`. Otra zona horaria devuelve un error.

`to_date` lee y comprueba los campos de hora, y después devuelve solo la fecha.

#### Años de dos y tres dígitos {#two-digit-and-three-digit-years}

Los campos de año cortos, como `YY` y `%y`, dan el año más cercano a 2020, como
en PostgreSQL:

| Valor leído | Año |
|------------|------|
| 0-69 | 2000-2069 |
| 70-99 | 1970-1999 |
| 100-519 | 2100-2519 |
| 520-999 | 1520-1999 |

`YYYY` y `%Y` leen el año tal como está escrito. Por ejemplo, `26` con `YYYY` es
el año 26.

### Tipos de resultado de los patrones {#pattern-result-types}

`str_to_date` devuelve `DATETIME`. En MySQL, el patrón decide si devuelve
`DATE` o `DATETIME`. En CamusDB, el tipo del resultado depende de los tipos de
los argumentos. Para un `DATE`, usa `to_date(text, pattern)`.

### Diferencias con PostgreSQL {#differences-from-postgresql}

- **Separadores.** PostgreSQL permite que cualquier separador del patrón
  coincida con cualquier separador del texto, y omite los espacios extra.
  CamusDB exige el mismo carácter. Una secuencia de espacios puede coincidir con
  una secuencia de otra longitud.
- **Texto entre comillas.** PostgreSQL omite el mismo número de caracteres, y no
  los comprueba. CamusDB exige el mismo texto.
- **Texto extra.** PostgreSQL ignora algunos caracteres después del final del
  patrón. CamusDB devuelve un error.
- **Campos comprobados.** PostgreSQL ignora los campos de día de la semana y `Q`
  cuando analiza, y usa `WW` para encontrar una fecha. CamusDB compara estos
  campos con la fecha, y `WW` no define la fecha.
- **Sin año.** PostgreSQL da una fecha del año 1 a. C. si el patrón no tiene un
  campo de año. CamusDB devuelve un error. No puede guardar ese año.
- **`MS` y `US` juntos.** PostgreSQL suma los dos valores. CamusDB exige que
  concuerden. Esto significa que el texto que imprime `to_char` se puede volver
  a leer.
- **`AM` o `PM` con `HH24`.** PostgreSQL ignora el indicador de meridiano.
  CamusDB devuelve un error.
- **`TZ` y `OF` en un análisis.** CamusDB lee los marcadores de UTC. Usa `UTC` para `TZ`, `+00` para `OF`, o `+0` para `FMOF`.
- **Patrón vacío.** En PostgreSQL, `to_char(x, '')` devuelve `NULL`. CamusDB
  devuelve una cadena vacía.
- **No soportado.** El formato de números, como `to_char(123, '999')`. Estas palabras clave de plantilla tampoco están soportadas:
  `TH FX TM CC J RM A.M. P.M. BC AD TZH TZM SSSS`.

### Diferencias con MySQL {#differences-from-mysql}

- **Especificadores desconocidos.** MySQL imprime la letra. CamusDB devuelve un
  error.
- **Análisis estricto.** MySQL permite algo de texto que no coincide con el
  patrón, y puede dar una fecha cero (`0000-00-00`). CamusDB devuelve un error
  para cada discrepancia, y exige un año.
- **Campos comprobados.** MySQL no compara los campos de nombre del día y de
  semana, como `%W`, con una fecha de año, mes y día. CamusDB los compara.
- **Tipo del resultado.** `str_to_date` devuelve `DATETIME`.
- **No soportado.** Estos especificadores no están soportados:
  `%D %k %l %r %T %U %V %w %X %x`.
