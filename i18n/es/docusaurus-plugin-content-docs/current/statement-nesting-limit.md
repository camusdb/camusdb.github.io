---
sidebar_position: 2.75
translation_source: 612fb3e6d4b7b71f2b8d6a274b3147614a6c7033
---

# Límite de anidamiento de sentencias

Una sentencia cuyo árbol de análisis tiene más de 1,000 niveles de profundidad
devuelve el error `CADB0413` `StatementTooDeeplyNested`. El límite protege el
proceso del servidor. Una sentencia muy profunda podría desbordar la pila del
proceso y detener el nodo. Con el límite, la sentencia devuelve un error.

El SQL escrito a mano no suele llegar al límite. El SQL generado puede llegar a
él, por ejemplo con un filtro que un ORM construye a partir de una lista larga.

## Cómo se cuenta la profundidad {#how-depth-is-counted}

La profundidad es el camino más largo desde la raíz de la sentencia hasta una
hoja. Cada expresión o subconsulta anidada agrega un nivel. Los paréntesis por sí
solos no agregan un nivel.

Algunas formas generadas cuestan mucho menos:

| Forma | Costo que cuenta para el límite |
| --- | --- |
| `a OR b OR c ...`, `a AND b AND c ...` | Aproximadamente el `log2` del número de términos. |
| `x IN (v1, v2, ...)`, `x NOT IN (...)` | Aproximadamente el `log2` del número de valores. |
| `ARRAY[e1, e2, ...]` | Aproximadamente el `log2` del número de elementos. |
| Filas de un `INSERT ... VALUES` de varias filas | Ningún costo por fila. |

Por ejemplo, se acepta un filtro con 20,000 términos `OR`, o una lista `IN` con
50,000 valores. El analizador equilibra las cadenas largas de `OR` y de `AND` y
las listas largas de valores. Los términos quedan en el orden en que los
escribiste. Esto significa que los resultados, el orden de los parámetros y el
comportamiento de cortocircuito no cambian.

Las siguientes formas cuestan un nivel por cada paso:

- Cadenas aritméticas, como `a + b + c + ...`
- Llamadas a funciones anidadas, como `f(g(h(x)))`
- `NOT` repetido
- Expresiones `CASE` con muchas ramas `WHEN`
- Listas del select y listas de columnas muy largas
- Subconsultas anidadas

## Expansión de CTE {#cte-expansion}

Cuando se analiza una sentencia, cada referencia a una
[consulta WITH](/docs/sql-queries#with-queries) se expande en una tabla
derivada. Esto también se aplica a una CTE que
[se calcula una sola vez](/docs/sql-queries#reuse-and-materialization) al
ejecutar la sentencia. Las consultas `WITH` de una sentencia pueden copiar como
máximo 250,000 nodos de análisis. Por encima de eso, la sentencia devuelve
`CADB0413`.

Una cadena en la que cada CTE lee la anterior dos veces duplica su tamaño en cada
paso. Una cadena de CTE pequeñas llega al límite después de unos 13 pasos. Para
corregirlo, acorta la cadena, o guarda un resultado intermedio en una tabla.
También se aplica el límite de profundidad de 1,000 niveles.

## Error y comportamiento de los reintentos {#error-and-retry-behavior}

`CADB0413` es un error permanente del cliente para esa forma de sentencia. HTTP
devuelve el estado 400, y gRPC devuelve `INVALID_ARGUMENT`.

Un reintento de la misma sentencia vuelve a fallar. Reescribe la sentencia con
menos anidamiento, o divídela en más de una sentencia.

## Guía de reescritura {#rewrite-guidance}

- Reemplaza una expresión `col = 1 OR col = 2 OR ...` larga por
  `col IN (1, 2, ...)`.
- Reemplaza una cadena aritmética larga por un agregado, o por menos términos
  agrupados.
- Reemplaza una expresión `CASE` que tiene miles de ramas por un join con una
  tabla de mapeo.
- Divide una sentencia generada muy ancha en varias sentencias.

No puedes cambiar los límites. La profundidad segura depende de los tamaños de
los marcos de pila del servidor.
