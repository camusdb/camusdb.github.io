---
sidebar_position: 4.2
translation_source: 65849dfde9a8378e93fd0e993db7ec4a4b6215b2
---

# Funciones matemáticas

Las funciones matemáticas te permiten calcular valores como precios y ángulos en
SQL. Aceptan argumentos `INT64`, `FLOAT64` y `NUMERIC`. Si un argumento es
`NULL`, devuelven `NULL`.

Ten en cuenta que las funciones matemáticas no aceptan valores `FLOAT32`. Un
argumento `FLOAT32` devuelve `CADB0400`. Primero haz un cast del valor, por
ejemplo `abs(CAST(reading AS FLOAT64))`.

| Función | Devuelve | Descripción |
| --- | --- | --- |
| `abs(value)` | El mismo tipo numérico | El valor absoluto. |
| `ceil(value)` | El mismo tipo numérico | El menor entero mayor o igual que `value`. Alias: `ceiling`. |
| `floor(value)` | El mismo tipo numérico | El mayor entero menor o igual que `value`. |
| `round(value)` | El mismo tipo numérico | Redondea al entero más cercano. Las mitades se redondean alejándose de cero. |
| `round(value, scale)` | `FLOAT64` o `NUMERIC` | Redondea a `scale` decimales. Una escala negativa redondea a la izquierda del punto decimal. |
| `trunc(value)` | El mismo tipo numérico | Trunca hacia cero. |
| `trunc(value, scale)` | El mismo tipo numérico | Trunca a `scale` decimales. Una escala negativa trunca a la izquierda del punto decimal. |
| `sqrt(value)` | `FLOAT64` | La raíz cuadrada. |
| `pow(base, exponent)` | `FLOAT64` | `base` elevado a `exponent`. Alias: `power`. |
| `ln(value)` | `FLOAT64` | El logaritmo natural. |
| `log10(value)`, `log(value)` | `FLOAT64` | El logaritmo en base 10. |
| `log(base, value)` | `FLOAT64` | El logaritmo en base `base`. La base va primero, como en PostgreSQL. |
| `exp(value)` | `FLOAT64` | e elevado a `value`. |
| `mod(dividend, divisor)` | `INT64`, `FLOAT64` o `NUMERIC` | El resto de la división. Consulta las reglas de tipos más abajo. |
| `sign(value)` | `INT64` | El signo de `value`: `-1`, `0` o `1`. |
| `random()` | `FLOAT64` | Un valor volátil mayor o igual que `0.0` y menor que `1.0`. |

## Ejemplos {#examples}

```camussql
SELECT abs(year - 2000) AS delta
FROM robots
ORDER BY delta;

SELECT round(score, 2) AS rounded_score
FROM robots;

SELECT year
FROM robots
WHERE abs(year - 2002) <= 1
ORDER BY year;

SELECT pow(2, 3), mod(10, 3), sign(-2.5), random();
-- 8, 1, -1, un valor en [0.0, 1.0)

SELECT round(NUMERIC '1.2345', 2), trunc(NUMERIC '1299.99', -2);
-- 1.23, 1200
```

`log(2, 8)` es 3, y `log(1000)` es 3. Si migras SQL desde GoogleSQL, ten en
cuenta que su `LOG` de dos argumentos tiene el orden contrario de los
argumentos. El [operador `^`](/docs/sql-expression-syntax#power) es otra forma
de escribir `pow`.

El tipo de retorno depende del tipo de la entrada:

- Una entrada `FLOAT64` devuelve `FLOAT64`, y una entrada `NUMERIC` devuelve
  `NUMERIC`.
- Con una entrada `INT64`, `round(value, scale)` devuelve un `NUMERIC` exacto,
  también cuando la escala es cero. Por ejemplo, `round(15, -1)` es el `NUMERIC`
  20. `round(value)` y `trunc(value, scale)` devuelven `INT64`.
- `mod` devuelve `INT64` para dos entradas `INT64`. Una entrada `NUMERIC` con
  una entrada `INT64` o `NUMERIC` devuelve `NUMERIC`. Una entrada `FLOAT64`
  devuelve `FLOAT64`.
- Los logaritmos y `exp` devuelven `FLOAT64`, también para argumentos `NUMERIC`.

## Trigonometría y ángulos {#trigonometry-and-angles}

Usa estas funciones para la geometría y para mediciones periódicas. Devuelven
`FLOAT64`, también para entradas `INT64` y `NUMERIC`. Un argumento `NULL`
devuelve `NULL`.

| Función | Significado |
| --- | --- |
| `sin(x)`, `cos(x)` | El seno y el coseno de un ángulo en radianes. |
| `tan(x)`, `cot(x)` | La tangente y la cotangente de un ángulo en radianes. |
| `asin(x)`, `acos(x)`, `atan(x)` | Funciones inversas. Devuelven radianes. |
| `atan2(y, x)` | El ángulo del vector `(x, y)` en radianes, en el cuadrante correcto. |
| `sind(x)`, `cosd(x)`, `tand(x)`, `cotd(x)` | Funciones trigonométricas con ángulos en grados. |
| `asind(x)`, `acosd(x)`, `atand(x)`, `atan2d(y, x)` | Funciones inversas. Devuelven grados. |
| `radians(degrees)`, `degrees(radians)` | Convierten entre unidades de ángulos. |
| `pi()` | El valor de π como `FLOAT64`. |

```camussql
SELECT sind(30), cosd(90), tand(45), atan2d(1, 1);
-- 0.5, 0, 1, 45

SELECT radians(180), degrees(pi());
-- 3.141592653589793, 180
```

Si tus datos están en grados, deberías usar las funciones de grados. Los ángulos
comunes, como `sind(30)`, dan resultados exactos. Las funciones de radianes usan
la biblioteca matemática de la plataforma. Esto significa que sus últimos
dígitos pueden ser diferentes en plataformas diferentes.

Las siguientes reglas se aplican a los valores especiales:

- Un argumento `NaN` devuelve `NaN`.
- Un ángulo infinito en una función trigonométrica, como `sin`, devuelve
  `CADB0400`.
- Un argumento de `asin` o de `acos` fuera de `[-1, 1]` devuelve `CADB0400`.
- Un polo, como `cot(0)` o `tand(90)`, devuelve infinito, como en PostgreSQL.
- Una conversión que se desborda, o que deja en cero un valor finito por
  underflow, devuelve `CADB0421`.

## Errores {#errors}

Las siguientes entradas devuelven un error:

| Entrada | Error |
| --- | --- |
| `abs` del valor mínimo de `INT64`. Su forma positiva no cabe en `INT64`. | `CADB0420` |
| `sqrt` de un valor negativo | `CADB0400` |
| `mod` con un divisor cero | `CADB0400` |
| Un logaritmo de cero o de un valor negativo, o un logaritmo en base 1 | `CADB0400` |
| `pow(0, negative)` | `CADB0400` |
| `sign(NaN)` | `CADB0400` |
| `exp`, u otra función de punto flotante, con un resultado que se desborda o que queda en cero por underflow | `CADB0421` |

`round(value, scale)` y `trunc(value, scale)` no convierten un valor finito en
`NaN` ni en infinito. Para un valor `NUMERIC`, la escala puede ser cualquier
`INT64`. Para un valor `FLOAT64`, la escala debe estar entre -2147483648 y
2147483647. Una escala fuera de ese rango devuelve `CADB0400`.

Para más información, consulta
[Valores de punto flotante](/docs/data-types#floating-point-values).
