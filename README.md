# CREA AI — paquete de desarrollo inicial

## Incluye
- Interfaz PWA móvil inspirada en estudios de video IA.
- Texto a video e imagen a video.
- Duraciones 5, 10, 15 y 25 segundos.
- Formatos vertical, horizontal y cuadrado para texto a video.
- Backend Node/Express; clave API únicamente en servidor.
- Cola de trabajos y consulta de estado con fal.ai.
- Reproductor y enlace de descarga al finalizar una generación.

## Ejecutar localmente
1. Instala Node.js 20 o superior.
2. Descomprime el ZIP y abre una terminal en la carpeta `crea-ai`.
3. Ejecuta `npm install`.
4. Copia `.env.example` como `.env`.
5. Crea una cuenta en fal.ai y configura `FAL_KEY` en `.env` (no la compartas en el chat).
6. Ejecuta `npm start`.
7. Abre `http://localhost:3000`.

## Modelos configurados
- `kling/v4/text-to-video`
- `kling/v4/image-to-video`

Los modelos admiten duraciones entre 3 y 30 segundos. El modo imagen utiliza `start_image_url`; el modo texto utiliza `prompt` y `aspect_ratio`. Comprueba la documentación y los precios de tu cuenta antes de activar el servicio.

## Lo que NO está terminado para producción
- Los créditos y usuarios aún son demostrativos, viven en memoria y se reinician al reiniciar el servidor.
- No existe autenticación real, base de datos, almacenamiento permanente ni cobro.
- No se ha desplegado en internet ni se ha generado una APK.
- Las generaciones consumen saldo de fal.ai. Los créditos gratuitos para usuarios deben pagarse con presupuesto del propietario o con una promoción/subsidio del proveedor.
- La imagen se envía como data URI al servidor; para producción debe sustituirse por almacenamiento seguro y URLs firmadas.
- Hay que validar el esquema exacto, las tarifas, límites y términos vigentes del proveedor antes del lanzamiento.

## Instalar en Android después de publicar
Publica la carpeta `public` y el backend detrás de HTTPS, abre la URL en Chrome Android y elige «Instalar aplicación» o «Añadir a pantalla de inicio».

Nunca pongas `FAL_KEY` en JavaScript del navegador, en la carpeta `public` ni en una APK.
