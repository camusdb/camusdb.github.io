---
title: Manifiesto de ingeniería
description: Los compromisos que guían la ingeniería de CamusDB, desde la seguridad de las transacciones y la recuperación hasta las pruebas y el rendimiento.
translation_source: 5cfe70686f6351f35ac104413b878f6ba6902cc5
---

**Corrección por defecto. Rendimiento por diseño**

CamusDB está diseñado para aplicaciones en las que las solicitudes concurrentes
deben coincidir en quién obtiene la última unidad del inventario o en si se
procesó un pago. Estos compromisos guían nuestras decisiones de ingeniería
sobre ese comportamiento.

| Principio | Compromiso |
| --- | --- |
| Seguro por defecto | Ofrecer garantías transaccionales sólidas en la configuración por defecto. Con el [aislamiento serializable](/docs/serializable-transactions), las transacciones que hacen commit tienen el mismo efecto que si se ejecutaran una a la vez. |
| Sin anomalías silenciosas | Si las transacciones concurrentes no pueden hacer commit en un orden serial válido, abortar una de las que entraron en conflicto. Un [reintento](/docs/serializable-retries) permite que la aplicación lea los datos actuales y vuelva a tomar la decisión. |
| Compromisos explícitos | Dejar que el usuario elija de forma deliberada garantías más débiles y documentar qué cambia. Por ejemplo, [Read Committed](/docs/serializable-transactions#isolation-levels) permite que sentencias sucesivas de una transacción vean distintos datos ya confirmados. |
| Corrección al combinar operaciones | Preservar las garantías transaccionales en las operaciones admitidas que abarcan varias tablas, índices o shards. En una [transacción distribuida](/docs/distributed-transactions), las escrituras hacen commit juntas aunque los datos estén en distintos nodos. |
| Capacidad de recuperación | Usa [ramas](/docs/database-branching) para probar cambios de forma aislada. Si un error llega a producción, los [backups](/docs/backup-and-restore) permiten restaurar datos y las [lecturas históricas (*time travel*)](/docs/time-travel-reads) permiten recuperar valores anteriores dentro del historial disponible. |
| Comportamiento verificable | Respaldar las afirmaciones sobre corrección con pruebas. Usar [fuzzing de SQL](/docs/plan-quality-testing#randomized-sql-testing) para explorar combinaciones de consultas y datos, pruebas de clúster para comprobar el comportamiento entre nodos e [inyección de fallos](/docs/caraxes) para comprobar qué ocurre cuando hay fallos. |
| Rendimiento sin comprometer las garantías | Mejorar la implementación y preservar sus garantías. Un plan de consulta más rápido debe devolver los mismos resultados. Un camino de commit más rápido debe preservar las mismas garantías transaccionales. |
