# Control de litros — V3 + integración de WhatsApp (piloto)

Esta carpeta contiene el proyecto completo, no solo el HTML. Incluye las mejoras de V3, más el servidor para WhatsApp Cloud API oficial. No contiene los registros reales de Netlify, números autorizados ni credenciales. No incluye estadísticas mensuales ni las mejoras opcionales de V4 que aún no se han seleccionado.

## Antes de publicar

1. Exportar datos JSON desde la aplicación actual en cada dispositivo que tenga cambios sin subir. Conservar los ZIP originales. Esperar a que la nube esté sincronizada y cerrar las versiones antiguas en todos los dispositivos.
2. Probar primero en un Deploy Preview de Netlify con datos ficticios. El build de Node 22 genera un prefijo de almacenamiento exclusivo del despliegue y ejecuta las pruebas. La dependencia directa de Netlify Blobs está fijada en package.json.
3. En el sitio definitivo, mantener el mismo sitio y dominio para conservar los datos locales y poder leer los Blobs antiguos. El primer acceso migra las claves del store `cdm-datos` al nuevo `cdm-estado-v1`, sin eliminar el original. Los cambios posteriores solo se guardan en el nuevo store. No volver a desplegar el servidor anterior sin plan de recuperación: mostraría datos viejos.
4. Tras publicar, usar Actualizar App en todos los dispositivos, comprobar fechas, totales, pagos y saldo de cada cliente contra los respaldos. Si aparece conflicto, descargar la copia local antes de cargar la nube. No importar a ciegas dos veces los mismos pagos. Los registros que ya se hubieran perdido no se pueden reconstruir con este código.
5. Activar WhatsApp únicamente después de comprobar la migración y las pruebas con la web.

## Configuración en Netlify (variables de entorno, Functions)

No poner tokens en GitHub, index.html, un ZIP público o mensajes de chat. Generar secretos aleatorios largos. Usar el panel de variables de entorno de Netlify y volver a desplegar.

| Variable | Valor |
|---|---|
| APP_ACCESS_TOKEN | Clave web obligatoria para leer o escribir en la nube. Configurar valores distintos para producción y para las pruebas. |
| WA_VERIFY_TOKEN | Secreto aleatorio distinto, elegido por ti, para verificar el webhook. |
| WA_APP_SECRET | App Secret de Meta for Developers. |
| WA_ACCESS_TOKEN | Token de acceso de Meta con permisos de mensajería para el número elegido. El temporal puede caducar; no se garantiza que el número de prueba permita un token permanente. |
| WA_PHONE_NUMBER_ID | ID del número de WhatsApp en Meta, NO el teléfono visible. |
| WA_GRAPH_VERSION | Versión admitida por Meta (por defecto v23.0; comprobar al activar). |
| WA_USERS | JSON que relaciona números de WhatsApp autorizados (dígitos con prefijo internacional, sin +) con nombre y permisos. |
| WA_ALIASES | JSON opcional de nombres exactos de clientes a listas de abreviaturas. |

Ejemplo ficticio de WA_USERS (sustituir los valores):

```json
{"593000000001":{"name":"Administrador 1","permissions":["*"]},"593000000002":{"name":"Administrador 2","permissions":["entregas","consultas","pagos"]}}
```

Añadir hasta cinco destinatarios de prueba autorizados en Meta. `*` otorga todos los permisos del bot; `entregas` permite registrar y revertir entregas propias no pagadas, `consultas` permite consultar cuentas, `pagos` permite cobros y anticipos. Ejemplo WA_ALIASES: `{"Panadería Central":["pan","pana"]}`. Las abreviaturas se deben actualizar si se cambia el nombre de un lugar.

La clave web compartida se conserva en sessionStorage. La API exige la clave incluso cuando WhatsApp está desactivado. Los datos locales ya guardados siguen accesibles desde el dispositivo.

## Configuración en Meta

- En https://developers.facebook.com/ crear/configurar la aplicación de WhatsApp, obtener el número de prueba y verificar los cinco números receptores desde Configuración de API.
- Configurar el callback `https://TU-SITIO.netlify.app/api/whatsapp` con el WA_VERIFY_TOKEN exacto. Suscribir el campo `messages` y confirmar que la aplicación está suscrita a la cuenta de WhatsApp Business de prueba (WABA). Si el panel exige pasos adicionales de Meta, completarlos allí.
- Probar un mensaje de ejemplo desde un número autorizado. El servidor verifica la firma HMAC SHA-256 del cuerpo, el ID del número receptor y la lista de remitentes. No responde a números no autorizados. No guarda códigos ni tokens en la web.
- Verificar que el registro se vea en Actualizar datos. El navegador también intenta actualizar en foco y cada 45 segundos cuando no está editando, sin cola pendiente. No es sincronización instantánea de tipo push.
- No se envían recordatorios proactivos, imágenes ni plantillas masivas. Solo respuestas al mensaje del usuario; confirmar límites y condiciones de prueba vigentes antes de usar datos reales. El número de prueba no es una garantía de servicio permanente.

## Ejemplos de mensajes

| Mensaje | Resultado |
|---|---|
| `4L tienda` o `4,5 litros tienda` | Registro con precio actual del cliente y fecha de Ecuador. |
| `4 litros` | Pregunta el lugar; las conversaciones son independientes y caducan tras 10 minutos. |
| `4 litros tienda ayer` | Entrega del día anterior. |
| `cuenta tienda` | Pendiente bruto, crédito y saldo neto. |
| `informe tienda` | Informe textual de hasta 35 entregas pendientes; el PNG sigue disponible desde la web. |
| `pagó 25 tienda` o `tienda pagó 25 dólares` | Presenta cobro, abono y crédito; requiere SI. Si cambia la cuenta, vuelve a confirmar. |
| `anticipo 10 tienda` | Guarda crédito, previa confirmación. |
| `entregas de hoy` | Resumen de hasta 60 entregas. |
| `deudas` | Resumen de hasta 60 clientes. |
| `precio tienda` | Precio vigente. |
| `deshacer último` | Revierte solo la última entrega propia de WhatsApp sin pagos, previa confirmación. |
| `lugares`, `ayuda`, `cancelar` | Lista, ayuda o cancelación. |

Una entrega del mismo lugar y día, incluso con distinta cantidad, requiere confirmar NUEVA o CANCELAR. Si aparecen otras entregas mientras esperas, se vuelve a comprobar. En web hay advertencia al completar una nueva entrega local del mismo día. Si hay una escritura de otro dispositivo posterior a la última sincronización, se rechaza el lote web completo (HTTP 409) y se conserva la cola local. Exportar antes de cargar la nube y volver a introducir únicamente los cambios faltantes. No hay resolución automática de conflictos. No se permite que las versiones viejas escriban por el protocolo anterior.

## Pruebas y límites

`npm test`: 16 pruebas unitarias/simulaciones (fecha de Ecuador, migración, sesiones, duplicados, pagos y saldos, permisos, confirmación, firma y escrituras simultáneas con almacén simulado). `node --check` comprueba sintaxis del cliente y servidor. No se pudo instalar @netlify/blobs en este entorno ni desplegar Netlify ni hacer una prueba real de Meta. Las pruebas de concurrencia modelan la respuesta condicional del SDK, no certifican la infraestructura real. El nuevo servidor usa un documento JSON y escrituras condicionales ETag; es un piloto de bajo volumen, no una base de datos transaccional de producción. Antes de confiarle cuentas reales con múltiples editores, probar explícitamente escrituras simultáneas en Netlify, errores de red, migración y reintentos. Para robustez de largo plazo conviene una base SQL con transacciones e identificadores únicos. El registro de IDs de mensajes se conserva en el documento para evitar duplicados; crecerá con el uso y habrá que migrarlo si aumenta el volumen. Si Meta reintenta después de que ya se enviara una respuesta pero antes de registrar el envío, puede repetirse la respuesta, no la entrega (si el almacén respeta la condición). No se envían mensajes fuera de la conversación iniciada por un usuario.

Las copias previas de operaciones de WhatsApp se rotan a cuatro respaldos y se conservan los antiguos blobs de la migración. Los respaldos no sustituyen la exportación externa. La página tiene un botón Copia local previa para descargar el último estado local previo a una recarga remota; conservar el archivo fuera del navegador.
