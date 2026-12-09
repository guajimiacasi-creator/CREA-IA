# CREA AI — estado del proyecto

## Aplicación disponible
- Web: https://crea-ia.onrender.com
- APK Android de prueba: APK de depuración generada con GitHub Actions e instalada y abierta en un teléfono Android.
- La APK carga la aplicación web alojada en Render; las actualizaciones web no requieren reconstruir esa APK de prueba.

## Funciones de la interfaz
- Texto a video.
- Imagen a video.
- Crear imagen desde texto.
- Formatos vertical, horizontal y cuadrado.

## Integración de proveedores
- Si existe `AGNES_API_KEY`, el servidor prioriza Agnes AI.
- Video predeterminado: `agnes-video-2.5-flash` (720P).
- Imagen predeterminada: `agnes-image-2.5-flash`.
- Fal.ai queda como alternativa solo si está configurada `FAL_KEY`.
- Las claves se guardan exclusivamente como variables privadas del servidor. Nunca deben incluirse en el navegador, el repositorio ni la APK.

**Importante:** que la clave esté configurada no significa que el proveedor conceda cuota gratuita ni que haya saldo. Los créditos que muestra CREA AI son créditos de demostración locales, no saldo del proveedor. No se debe asumir que una generación es gratuita hasta verificar las condiciones de la cuenta y el resultado real.

## Limitaciones antes de producción
- Usuarios, trabajos y créditos demostrativos en memoria; se pierden al reiniciar el servidor.
- Sin inicio de sesión real ni base de datos persistente.
- Sin galería permanente ni almacenamiento duradero de creaciones.
- Sin pagos, suscripciones ni compra de créditos.
- La APK actual es de prueba/depuración, no una versión firmada para Google Play.
- Antes de publicar se necesitan controles de seguridad, límites de uso, privacidad, almacenamiento y supervisión de costos.

## Configuración (solo cuando se solicite)
La clave privada del proveedor se configura en el entorno de Render como `AGNES_API_KEY`. No se comparte por chat. No añadas claves ni pagues un servicio hasta que se solicite expresamente después de verificar la integración.

## Desarrollo local
Requiere Node.js 20 o superior:
1. Ejecutar `npm install`.
2. Definir las claves privadas necesarias en el entorno local.
3. Ejecutar `npm start`.
4. Abrir `http://localhost:3000`.
