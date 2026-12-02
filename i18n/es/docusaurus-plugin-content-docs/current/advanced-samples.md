---
sidebar_position: 1.7
translation_source: 92f70e4e41ec270c00a5cc0424ba3724d64a83d2
---

# Ejemplos avanzados

Estos ejemplos son aplicaciones completas que usan varias funcionalidades de
CamusDB juntas. Pruébalos después del [tutorial de CamusDB](/docs/intro). Cada
README tiene los requisitos previos y los comandos para ejecutar la aplicación.

## CamusShop {#camusshop}

[CamusShop](https://github.com/camusdb/camusdb-ecommerce) es una tienda de
robots hecha con Blazor y el [proveedor de EF Core para CamusDB](/docs/ef-core)
sobre .NET 10.

![Tienda de robots de CamusShop](/img/robots.png)

Muestra cómo mantener correctos los pedidos y el inventario con solicitudes
concurrentes y con fallos.

- Mapeos de EF Core para los tipos de CamusDB, como claves OID y montos en
  `NUMERIC`.
- Migraciones de EF Core que crean restricciones y una secuencia.
- Reintentos de transacciones Serializable que vuelven a ejecutar la unidad de
  trabajo con un change tracker limpio.
- Reserva de inventario con lectura, comprobación y escritura, o con un `UPDATE`
  condicional.
- Una transacción de checkout que cambia el inventario y escribe el pedido con
  su mensaje de outbox.
- API idempotentes de checkout y de pago.
- Una máquina de estados de pedidos con concurrencia optimista.
- Un outbox transaccional entre los servicios.
- Un laboratorio para ventas flash y fallos inyectados.

Cuando la API se inicia, sus migraciones crean la base de datos `camusshop`, y
la API agrega datos de demostración.

## CamusBank {#camusbank}

[CamusBank](https://github.com/camusdb/camusdb-bank) es un banco pequeño hecho
con `CamusDB.Client` y MudBlazor sobre .NET 10.

![Dashboard de CamusBank](/img/camusdb-bank.png)

Muestra cómo mover dinero entre cuentas cuando muchas transferencias se ejecutan
al mismo tiempo.

- Índices únicos para los números de cuenta y las claves de idempotencia de las
  transferencias.
- Transacciones que cambian un saldo y escriben su asiento contable a la vez.
- Reintentos e idempotencia para transferencias concurrentes.
- Una demo de rollback.
- Demos de [ramas de base de datos](/docs/database-branching) y de
  [lecturas históricas](/docs/time-travel-reads).
- Una demo que [recupera una tabla eliminada](/docs/recover-dropped-objects).
- Pruebas de integración contra un servidor local de CamusDB.

En el primer inicio, la API crea la base de datos `camusbank` y agrega datos de
demostración.

## CamusBooking {#camusbooking}

[CamusBooking](https://github.com/camusdb/camusdb-booking) es una app de
reservas de vuelos hecha con Next.js y el
[conector de TypeScript `camusdb`](/docs/typescript-connector).

![Búsqueda de vuelos en CamusBooking](/img/camusdb-booking.png)

Muestra cómo vender los últimos asientos de un vuelo a compradores concurrentes,
con una sola reserva por asiento.

- Una transacción que reserva un asiento y escribe la reserva y un mensaje de
  outbox para el pago.
- Pagos a través de un relay de outbox y una pasarela de pagos falsa.
- Reintentos idempotentes que producen una sola referencia de reserva (PNR).
- Un laboratorio con reservas concurrentes de los últimos asientos de un vuelo.
- Inyección de fallos que muestra el rollback de la reserva temporal del asiento
  y de los eventos.
- Demos de ramas y de lecturas con `AS OF SYSTEM TIME`.
- Una demo de `EXPLAIN` y una demo que recupera una tabla eliminada con
  `RELINK`.

En el primer inicio, la app crea la base de datos `camusbooking` y agrega datos
de demostración.
