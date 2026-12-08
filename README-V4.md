# Gestión de litros V4 — piloto con WhatsApp

## Actualización
1. Antes de publicar, abre la versión actualmente en producción y descarga su respaldo JSON. Conserva una copia independiente. No borres el almacén antiguo de Netlify.
2. Sustituye el proyecto completo, no únicamente index.html: se requieren v4.js, v4.css, las funciones Netlify y sw.js. El comando de compilación de netlify.toml incluye estos archivos. Sigue README-WHATSAPP.md para configurar las variables privadas y el webhook. No compartas tokens ni números en el repositorio público.
3. Primero verifica en un entorno de prueba la migración de las entregas, cortes de pago, créditos y precios anteriores, y compara con el respaldo original. El servidor bloquea los clientes antiguos que escriben con el protocolo previo. Si un dispositivo tiene datos locales sin subir, expórtalos antes de resolver un conflicto. La app bloquea la actualización si hay operaciones pendientes.
4. Verifica la sincronización real con dos dispositivos y WhatsApp antes de operar con los cinco administradores. El almacenamiento del piloto usa revisiones y escritura condicional ETag; ante conflictos en la web se conservan cambios locales y se detiene la sincronización. No hay fusión automática de ediciones concurrentes. Revisa la copia local previa y evita importar dos veces una operación de pago.

## Funciones
- Inicio, entregas, clientes, caja, actividad y ajustes; modo claro/oscuro. La cuenta individual mantiene las funciones V3. El registro rápido admite lotes y pregunta por duplicados del mismo cliente/fecha, incluso cuando los litros difieren.
- Recordatorios internos: umbral global configurable (7 días iniciales), usando la entrega pendiente más antigua y la deuda neta positiva. No envía mensajes programados. El bot puede consultar `Recordatorios`.
- Papelera: borrado individual sin abonos y reversión propia de WhatsApp. Restaurar conserva el ID. El borrado de un cliente o el vaciado completo de una cuenta sigue siendo una operación destructiva con respaldo; no es una restauración individual desde la papelera.
- Métodos: efectivo, transferencia, otro o sin especificar. Los pagos históricos sin método se mantienen como desconocidos. Las marcas migradas sin fecha real de cobro no se contabilizan como cobros diarios.
- Gastos: registro y anulación. Caja: ingresos y gastos por método, fondo inicial, efectivo contado, diferencia y revisiones de cierre. Los cierres son instantáneas, no bloquean nuevas operaciones; avisan si los totales de la fecha cambian. Un pago anulado se excluye del total, por lo que es necesario verificar el efectivo real en caso de devolución física.
- Auditoría del servidor: últimos 250 lotes de cambios confirmados, con valores anteriores y posteriores. El actor en WhatsApp corresponde al autorizado; el nombre en web es autodeclarado (no autenticación individual). El acceso de visitantes a la web y a la API depende de la configuración del sitio en Netlify. Las operaciones offline se reflejan en el historial al sincronizarse.
- Seis respaldos rotativos de servidor antes de cambios de negocio, además de los respaldos previos del piloto. Los respaldos no sustituyen una copia independiente y están en el mismo almacén. No se añadieron estadísticas mensuales.

## WhatsApp — comandos nuevos
`Pago 25 tienda transferencia`, `Anticipo 10 tienda efectivo`, `Gasto 5 efectivo gasolina` (requiere SI), `Recordatorios`, `Caja hoy`. Los gastos se clasifican como Otros desde el chat y el cierre con efectivo contado se guarda desde la web. Para WA_USERS agrega `gastos` y/o `caja` según el permiso de cada administrador; `*` incluye ambos. Los demás comandos anteriores permanecen.

## Pruebas y limitaciones
`npm test`: 20 pruebas Node, todas superadas. Chromium con servidor y almacenamiento simulados: registro de lote, advertencia duplicada, borrado y restauración, gastos, cierre, aviso de cambio de caja, modo oscuro y capturas de interfaz. No se ejecutó una prueba de Netlify/Meta reales ni se validó la librería remota html2canvas/XLSX en esta ejecución. La API de WhatsApp y el número de prueba deben configurarse antes de usarlos. El proyecto es un piloto: no se garantiza disponibilidad de Meta ni ausencia de costos; comprueba condiciones vigentes. Revisa el tamaño del documento compartido al crecer el historial y considera una base SQL para producción.


## V4.1 compacta
Navegación móvil inferior fija, resumen compacto, menú Más, tema mediante icono. El HTML publicado incluye el CSS y JavaScript de la interfaz para evitar que se desconfigure si no cargan los archivos externos. Se mantienen las funciones de servidor y WhatsApp.

## V4.1.1 — lugares primero
Inicio muestra accesos directos a todos los lugares antes de la información general. La sección Clientes también muestra el listado antes del resumen. No cambia el almacenamiento ni las funciones de WhatsApp. Se renovó la caché PWA.
