import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const DAILY_FREE_CREDITS = Math.max(0, Number(process.env.DAILY_FREE_CREDITS || 3));
const CREDIT_COST = Math.max(1, Number(process.env.CREDIT_COST_PER_JOB || 1));
const FAL_KEY = process.env.FAL_KEY || '';
const AGNES_API_KEY = process.env.AGNES_API_KEY || '';
const AGNES_VIDEO_MODEL = process.env.AGNES_VIDEO_MODEL || 'agnes-video-2.5-flash';
const AGNES_IMAGE_MODEL = process.env.AGNES_IMAGE_MODEL || 'agnes-image-2.5-flash';

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '12mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false }));

// Front-end files are stored in the repository root.
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/manifest.webmanifest', (req, res) => res.sendFile(path.join(__dirname, 'manifest.webmanifest')));
app.get('/sw.js', (req, res) => res.sendFile(path.join(__dirname, 'sw.js')));

// DEVELOPMENT DEMO ONLY: in-memory user balances/jobs reset when the server restarts.
// Before public release, replace this with authenticated accounts and a persistent database.
const users = new Map();
const jobs = new Map();
function todayUTC(){ return new Date().toISOString().slice(0,10); }
function getUser(req) {
  const id = String(req.headers['x-demo-user'] || 'demo-user').slice(0,80);
  if (!users.has(id)) users.set(id, { credits: DAILY_FREE_CREDITS, day: todayUTC() });
  const u = users.get(id);
  if (u.day !== todayUTC()) { u.day = todayUTC(); u.credits = DAILY_FREE_CREDITS; }
  return { id, ...u };
}
function saveUser(id, data){ users.set(id, data); }

app.get('/api/config', (req,res) => res.json({
  app: 'CREA AI',
  dailyFreeCredits: DAILY_FREE_CREDITS,
  creditCost: CREDIT_COST,
  providerConfigured: Boolean(AGNES_API_KEY || FAL_KEY),
  videoProvider: AGNES_API_KEY ? 'agnes' : (FAL_KEY ? 'fal' : null),
  imageProvider: AGNES_API_KEY ? 'agnes' : (FAL_KEY ? 'fal' : null),
  generationEnabled: Boolean(AGNES_API_KEY || FAL_KEY)
}));
app.get('/api/credits', (req,res) => {
  const u = getUser(req);
  res.json({ credits:u.credits, dailyFreeCredits:DAILY_FREE_CREDITS, resetsAtUTC:'00:00 UTC', demo:true });
});

app.post('/api/images', async (req,res) => {
  const u = getUser(req);
  const { prompt, aspectRatio='9:16' } = req.body || {};
  if (typeof prompt !== 'string' || prompt.trim().length < 5 || prompt.length > 2000)
    return res.status(400).json({error:'Escribe una descripción de entre 5 y 2000 caracteres.'});
  if (!['9:16','16:9','1:1'].includes(aspectRatio)) return res.status(400).json({error:'Formato no válido.'});
  if (!AGNES_API_KEY && !FAL_KEY) return res.status(503).json({error:'El motor de imágenes todavía no está conectado. Configura AGNES_API_KEY en el servidor.',code:'PROVIDER_NOT_CONFIGURED'});
  if (u.credits < CREDIT_COST) return res.status(402).json({error:'No tienes créditos disponibles hoy.'});
  try {
    let imageUrl, width=null, height=null;
    if (AGNES_API_KEY) {
      const sizes = {'9:16':'768x1365','16:9':'1365x768','1:1':'1024x1024'};
      const upstream = await fetch('https://apihub.agnes-ai.com/v1/images/generations',{
        method:'POST',
        headers:{'Authorization':`Bearer ${AGNES_API_KEY}`,'Content-Type':'application/json'},
        body:JSON.stringify({model:AGNES_IMAGE_MODEL,prompt:prompt.trim(),size:sizes[aspectRatio],n:1}),
        signal:AbortSignal.timeout(120_000)
      });
      const data = await upstream.json().catch(()=>({}));
      if (!upstream.ok) return res.status(502).json({error:upstream.status===401?'Agnes no aceptó la clave configurada.':'Agnes no pudo crear la imagen. Comprueba el acceso al modelo e inténtalo más tarde.',providerStatus:upstream.status});
      imageUrl = data?.data?.[0]?.url || data?.images?.[0]?.url;
      width = data?.data?.[0]?.width || null; height = data?.data?.[0]?.height || null;
    } else {
      const sizes = {'9:16':'portrait_16_9','16:9':'landscape_16_9','1:1':'square'};
      const upstream = await fetch('https://fal.run/fal-ai/flux-1/schnell',{
        method:'POST',
        headers:{'Authorization':`Key ${FAL_KEY}`,'Content-Type':'application/json'},
        body:JSON.stringify({prompt:prompt.trim(),image_size:sizes[aspectRatio],num_images:1,output_format:'jpeg',enable_safety_checker:true}),
        signal:AbortSignal.timeout(120_000)
      });
      const data = await upstream.json().catch(()=>({}));
      if (!upstream.ok) return res.status(502).json({error:'El proveedor no pudo crear la imagen. Inténtalo de nuevo.'});
      imageUrl = data?.images?.[0]?.url; width=data?.images?.[0]?.width||null; height=data?.images?.[0]?.height||null;
    }
    try { const mediaUrl = new URL(imageUrl); if(mediaUrl.protocol!=='https:') throw new Error('invalid'); }
    catch { return res.status(502).json({error:'El proveedor devolvió una imagen no válida. No se descontaron créditos.'}); }
    const account = users.get(u.id); account.credits -= CREDIT_COST; saveUser(u.id,account);
    res.json({imageUrl,prompt:prompt.trim(),width,height});
  } catch {
    res.status(502).json({error:'No se pudo completar la generación de imagen. Inténtalo de nuevo.'});
  }
});

app.post('/api/generations', async (req,res) => {
  const u = getUser(req);
  const { prompt, mode='text', duration=5, aspectRatio='9:16', style='Cinematic', imageDataUrl } = req.body || {};
  if (typeof prompt !== 'string' || prompt.trim().length < 5 || prompt.length > 2000)
    return res.status(400).json({ error:'Escribe una descripción de entre 5 y 2000 caracteres.' });
  if (!['text','image'].includes(mode)) return res.status(400).json({error:'Modo no válido.'});
  if (!Number.isInteger(Number(duration)) || Number(duration) < 3 || Number(duration) > 30) return res.status(400).json({error:'La duración debe estar entre 3 y 30 segundos.'});
  if (!['9:16','16:9','1:1'].includes(aspectRatio)) return res.status(400).json({error:'Formato no válido.'});
  if (mode === 'image' && (typeof imageDataUrl !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(imageDataUrl) || imageDataUrl.length > 10 * 1024 * 1024))
    return res.status(400).json({error:'Selecciona una imagen PNG, JPG o WebP válida de hasta 7 MB.'});
  if (!AGNES_API_KEY && !FAL_KEY) return res.status(503).json({
    error:'El motor de video todavía no está conectado. Configura AGNES_API_KEY en el servidor para habilitar generaciones reales.',
    code:'PROVIDER_NOT_CONFIGURED'
  });
  if (u.credits < CREDIT_COST) return res.status(402).json({error:'No tienes créditos disponibles hoy.'});

  try {
    if (AGNES_API_KEY) {
      const seconds = String(Math.max(4,Math.min(12,Number(duration))));
      const payload = {
        model: AGNES_VIDEO_MODEL,
        prompt: `${prompt.trim()}\\nVisual style: ${style}.`,
        mode: mode === 'image' ? 'img2video' : 'text',
        seconds,
        size: '720P',
        aspect_ratio: aspectRatio,
        n: 1
      };
      if (mode === 'image') payload.first_frame = imageDataUrl;
      const upstream = await fetch('https://apihub.agnes-ai.com/v1/videos', {
        method:'POST',
        headers:{'Authorization':`Bearer ${AGNES_API_KEY}`,'Content-Type':'application/json'},
        body:JSON.stringify(payload),
        signal:AbortSignal.timeout(60_000)
      });
      const data = await upstream.json().catch(()=>({}));
      if (!upstream.ok) return res.status(502).json({error: upstream.status === 429 || upstream.status === 503
        ? 'Agnes tiene la cola de videos llena o alcanzó un límite. Espera un poco antes de reintentar.'
        : upstream.status === 401
          ? 'Agnes no aceptó la clave configurada. Revisa la conexión de la cuenta.'
          : 'Agnes no aceptó la solicitud. Comprueba el acceso del modelo y vuelve a intentarlo.',
        providerStatus:upstream.status});
      const id = data.video_id || data.id || data.task_id;
      if (!id) return res.status(502).json({error:'Agnes respondió sin un identificador de video. No se descontaron créditos.'});
      const current = users.get(u.id); current.credits -= CREDIT_COST; saveUser(u.id,current);
      jobs.set(String(id),{userId:u.id,provider:{video_id:String(id)},model:AGNES_VIDEO_MODEL,providerName:'agnes',createdAt:Date.now(),status:'queued',refunded:false,result:null});
      return res.status(202).json({id:String(id),status:'queued',message:'Solicitud enviada a Agnes AI.'});
    }

    const model = mode === 'image'
      ? (process.env.FAL_IMAGE_TO_VIDEO_MODEL || 'kling/v4/image-to-video')
      : (process.env.FAL_TEXT_TO_VIDEO_MODEL || 'kling/v4/text-to-video');
    const endpoint = `https://queue.fal.run/${model}`;
    const styledPrompt = `${prompt.trim()}\\nVisual style: ${style}.`;
    const payload = mode === 'image'
      ? { prompt: styledPrompt, start_image_url: imageDataUrl, duration: Number(duration), resolution: '720p' }
      : { prompt: styledPrompt, duration: Number(duration), aspect_ratio: aspectRatio, resolution: '720p' };
    const upstream = await fetch(endpoint, {
      method:'POST',
      headers:{'Authorization':`Key ${FAL_KEY}`,'Content-Type':'application/json'},
      body:JSON.stringify(payload),
      signal:AbortSignal.timeout(30_000)
    });
    const data = await upstream.json().catch(()=>({}));
    if (!upstream.ok) return res.status(502).json({error:'El proveedor rechazó la solicitud. Revisa el modelo y los parámetros en la documentación de tu proveedor.', providerStatus:upstream.status});
    const isFalUrl = value => { try { const url = new URL(value); return url.protocol === 'https:' && (url.hostname === 'fal.run' || url.hostname.endsWith('.fal.run')); } catch { return false; } };
    if (typeof data.request_id !== 'string' || !data.request_id || !isFalUrl(data.status_url) || !isFalUrl(data.response_url))
      return res.status(502).json({error:'El proveedor respondió sin los datos válidos para seguir la generación. No se descontaron créditos.'});
    const current = users.get(u.id);
    current.credits -= CREDIT_COST;
    saveUser(u.id,current);
    const id = data.request_id;
    jobs.set(id,{userId:u.id,provider:data,model,providerName:'fal',createdAt:Date.now(),status:'queued',refunded:false,result:null});
    res.status(202).json({id,status:'queued',message:'Solicitud enviada al proveedor.'});
  } catch (e) {
    res.status(502).json({error:'No se pudo contactar al proveedor de video.'});
  }
});

app.get('/api/generations/:id', async (req,res) => {
  const u = getUser(req);
  const job = jobs.get(req.params.id);
  if (!job || job.userId !== u.id) return res.status(404).json({error:'Generación no encontrada.'});
  if (job.status === 'completed') return res.json({status:'completed',videoUrl:job.result?.video?.url || null,result:job.result});
  if (job.status === 'failed') return res.json({status:'failed',error:'El proveedor no pudo completar el video.'});
  try {
    if (job.providerName === 'agnes') {
      const pollUrl = new URL('https://apihub.agnes-ai.com/agnesapi');
      pollUrl.searchParams.set('video_id', job.provider.video_id);
      pollUrl.searchParams.set('model_name', job.model);
      const r = await fetch(pollUrl, {headers:{'Authorization':`Bearer ${AGNES_API_KEY}`},signal:AbortSignal.timeout(25_000)});
      const data = await r.json().catch(()=>({}));
      if (!r.ok) return res.status(502).json({error:'No se pudo consultar el estado del video en Agnes.'});
      const state = String(data.status || '').toLowerCase();
      if (['completed','succeeded','success','done'].includes(state)) {
        const videoUrl = data.url || data.video_url || data.video?.url || data.output?.url || data.data?.url;
        try { const mediaUrl = new URL(videoUrl); if(mediaUrl.protocol !== 'https:') throw new Error('invalid'); }
        catch { return res.status(502).json({error:'Agnes terminó el trabajo pero no devolvió un enlace de video válido.'}); }
        job.status = 'completed';
        job.result = {video:{url:videoUrl}};
        return res.json({status:'completed',videoUrl,result:job.result});
      }
      if (['failed','error','cancelled','canceled'].includes(state)) {
        job.status = 'failed';
        if (!job.refunded) {
          const account = users.get(job.userId);
          if (account && account.day === todayUTC()) account.credits = Math.min(DAILY_FREE_CREDITS, account.credits + CREDIT_COST);
          job.refunded = true;
        }
        return res.json({status:'failed',error:'Agnes no pudo completar el video. El crédito de prueba fue devuelto.'});
      }
      return res.json({status:state === 'in_progress' || state === 'processing' || state === 'running' ? 'processing' : 'queued'});
    }

    const statusUrl = job.provider.status_url;
    const responseUrl = job.provider.response_url;
    const isFalUrl = value => { try { const url = new URL(value); return url.protocol === 'https:' && (url.hostname === 'fal.run' || url.hostname.endsWith('.fal.run')); } catch { return false; } };
    if (!isFalUrl(statusUrl) || !isFalUrl(responseUrl)) return res.status(502).json({error:'El proveedor devolvió enlaces de seguimiento no válidos.'});
    const r = await fetch(statusUrl,{headers:{'Authorization':`Key ${FAL_KEY}`},signal:AbortSignal.timeout(20_000)});
    const data = await r.json().catch(()=>({}));
    if (!r.ok) return res.status(502).json({error:'No se pudo consultar el estado del proveedor.'});
    const state = String(data.status || 'IN_QUEUE').toUpperCase();
    if (state === 'COMPLETED' && (data.error || data.error_type)) {
      job.status = 'failed';
      if (!job.refunded) {
        const account = users.get(job.userId);
        if (account && account.day === todayUTC()) account.credits = Math.min(DAILY_FREE_CREDITS, account.credits + CREDIT_COST);
        job.refunded = true;
      }
      return res.json({status:'failed',error:'El proveedor no pudo completar el video. El crédito fue devuelto.'});
    }
    if (state === 'COMPLETED') {
      const rr = await fetch(responseUrl,{headers:{'Authorization':`Key ${FAL_KEY}`},signal:AbortSignal.timeout(20_000)});
      const result = await rr.json().catch(()=>({}));
      if (!rr.ok) return res.status(502).json({error:'No se pudo recuperar el video terminado.'});
      const videoUrl = result?.video?.url;
      try { const mediaUrl = new URL(videoUrl); if (mediaUrl.protocol !== 'https:' || !(mediaUrl.hostname === 'fal.media' || mediaUrl.hostname.endsWith('.fal.media'))) throw new Error('invalid'); }
      catch {
        job.status = 'failed';
        if (!job.refunded) {
          const account = users.get(job.userId);
          if (account && account.day === todayUTC()) account.credits = Math.min(DAILY_FREE_CREDITS, account.credits + CREDIT_COST);
          job.refunded = true;
        }
        return res.status(502).json({error:'El proveedor devolvió un enlace de video no válido. El crédito fue devuelto.'});
      }
      job.status = 'completed';
      job.result = result;
      return res.json({status:'completed',videoUrl:result.video?.url || null,result});
    }
    if (state === 'FAILED') {
      job.status = 'failed';
      if (!job.refunded) {
        const account = users.get(job.userId);
        if (account && account.day === todayUTC()) account.credits = Math.min(DAILY_FREE_CREDITS, account.credits + CREDIT_COST);
        job.refunded = true;
      }
      return res.json({status:'failed',error:'El proveedor no pudo completar el video. El crédito fue devuelto.'});
    }
    res.json({status:state === 'IN_PROGRESS' ? 'processing' : 'queued'});
  } catch { res.status(502).json({error:'Error consultando la generación.'}); }
});

app.get('/health', (req,res)=>res.json({ok:true,app:'CREA AI'}));
app.listen(PORT,()=>console.log(`CREA AI running on http://localhost:${PORT}`));
