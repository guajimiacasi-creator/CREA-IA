# CREA AI — estado del proyecto

## Aplicación disponible
- Web: https://crea-ia.onrender.com
- Aplicación Android de prueba: se generó un APK de depuración mediante GitHub Actions y se comprobó su instalación y apertura en Android.
- La APK de prueba carga la aplicación alojada en Render; los cambios de la web pueden reflejarse sin reconstruir esa APK.

## Funciones presentes en la interfaz
- Texto a video con Kling 4.0.
- Imagen a video con Kling 4.0.
- Creación de imágenes con FLUX.1 Schnell.
- Formatos vertical, horizontal y cuadrado donde corresponde.
- Solicitudes de video mediante la cola de fal.ai y consulta posterior del estado.

## Configuración del proveedor
El servidor utiliza la variable privada `FAL_KEY`. Debe configurarse en el entorno de Render; nunca debe incluirse en el navegador, en el repositorio ni en la APK.

Modelos predeterminados:
- `kling/v4/text-to-video`
- `kling/v4/image-to-video`
- `fal-ai/flux-1/schnell` para imágenes.

La documentación de fal.ai indica que Kling 4.0 admite duraciones de 3 a 30 segundos y resoluciones 720p, 1080p y 4K. CREA AI solicita actualmente 720p para video. Las generaciones consumen saldo de la cuenta fal.ai. Crear una clave API no añade saldo; si la cuenta está sin créditos, las generaciones permanecerán pausadas hasta resolver la facturación o añadir saldo.

## Limitaciones pendientes antes de producción
- Los usuarios, trabajos y créditos son demostrativos y se guardan en memoria; se pierden al reiniciar el servidor.
- No hay inicio de sesión real ni base de datos persistente.
- No hay galería permanente ni almacenamiento duradero de las creaciones.
- No hay pagos, suscripciones ni compra de créditos.
- Los créditos gratuitos de demostración no equivalen a saldo gratuito del proveedor: el costo de generación lo paga la cuenta fal.ai.
- La APK creada es de prueba/depuración; todavía hace falta preparar una versión Android firmada de producción y el paquete AAB para Google Play.
- Antes de publicar, implementar controles de seguridad, límites de uso por usuario, privacidad, almacenamiento y monitoreo de costos.

## Prueba segura
1. Configurar `FAL_KEY` en Render, sin compartirla.
2. Confirmar que el servidor detecta la configuración.
3. Confirmar que la cuenta fal.ai tiene saldo disponible.
4. Hacer primero una generación de prueba corta y revisar el costo antes de permitir más uso.

## Desarrollo local
Requiere Node.js 20 o superior:
1. Ejecutar `npm install`.
2. Configurar `FAL_KEY` en un archivo local `.env`.
3. Ejecutar `npm start`.
4. Abrir `http://localhost:3000`.

Nunca pongas `FAL_KEY` en JavaScript del navegador, en archivos públicos ni en una APK.
