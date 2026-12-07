import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const DAILY_FREE_CREDITS = Math.max(0, Number(process.env.DAILY_FREE_CREDITS || 3));
const CREDIT_COST = Math.max(1, Number(process.env.CREDIT_COST_PER_JOB || 1));
const FAL_KEY = process.env.FAL_KEY || '';

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '12mb' }));
app.use('/api/', rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(path.join(__dirname, '../public')));

// DEVELOPMENT DEMO ONLY: in-memory user balances/jobs reset when the server restarts.
// Before public release, replace this with authenticated accounts and a persistent database.
const users = new Map();
const jobs = new Map();
function todayUTC(){ return new Date().toISOString().slice(0,10); }
function getUser(req) {
  // Temporary anonymous browser ID. Not secure identity; replace with real authentication.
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
  providerConfigured: Boolean(FAL_KEY),
  generationEnabled: Boolean(FAL_KEY)
}));
app.get('/api/credits', (req,res) => {
  const u = getUser(req);
  res.json({ credits:u.credits, dailyFreeCredits:DAILY_FREE_CREDITS, resetsAtUTC:'00:00 UTC', demo:true });
});

app.post('/api/generations', async (req,res) => {
  const u = getUser(req);
  const { prompt, mode='text', duration=5, aspectRatio='9:16', style='Cinematic', imageDataUrl } = req.body || {};
  if (typeof prompt !== 'string' || prompt.trim().length < 5 || prompt.length > 2000)
    return res.status(400).json({ error:'Escribe una descripción de entre 5 y 2000 caracteres.' });
  if (!['text','image'].includes(mode)) return res.status(400).json({error:'Modo no válido.'});
  if (![5,10,15,25].includes(Number(duration))) return res.status(400).json({error:'Duración no válida.'});
  if (!['9:16','16:9','1:1'].includes(aspectRatio)) return res.status(400).json({error:'Formato no válido.'});
  if (mode === 'image' && (!imageUrl || typeof imageUrl !== 'string' || !/^https:\/\//i.test(imageUrl)))
    return res.status(400).json({error:'El modo imagen requiere una URL HTTPS accesible por el proveedor. La subida segura se implementará en la siguiente fase.'});
  if (!FAL_KEY) return res.status(503).json({
    error:'El motor de video todavía no está conectado. Configura FAL_KEY en el servidor para habilitar generaciones reales.',
    code:'PROVIDER_NOT_CONFIGURED'
  });
  if (u.credits < CREDIT_COST) return res.status(402).json({error:'No tienes créditos disponibles hoy.'});

  // Provider integration is intentionally guarded. Verify current model schema/pricing
  // before enabling production traffic; do not trust browser-supplied model names.
  const model = mode === 'image'
    ? (process.env.FAL_IMAGE_TO_VIDEO_MODEL || '')
    : (process.env.FAL_TEXT_TO_VIDEO_MODEL || '');
  if (!model) return res.status(503).json({error:'Falta configurar el endpoint del modelo en el servidor.'});

  try {
    // FAL_QUEUE_API is kept server-side; the model is selected only from server config.
    const endpoint = `https://queue.fal.run/${model}`;
    const payload = {
      prompt: `${prompt.trim()}\nVisual style: ${style}.`,
      duration: Number(duration)
    };
    if (mode === 'text') payload.aspect_ratio = aspectRatio;
    if (mode === 'image') payload.start_image_url = imageDataUrl;
    const upstream = await fetch(endpoint, {
      method:'POST',
      headers:{'Authorization':`Key ${FAL_KEY}`,'Content-Type':'application/json'},
      body:JSON.stringify(payload)
    });
    const data = await upstream.json().catch(()=>({}));
    if (!upstream.ok) return res.status(502).json({error:'El proveedor rechazó la solicitud. Revisa el modelo y los parámetros en la documentación de tu proveedor.', providerStatus:upstream.status});
    // Charge only after successful queue acceptance.
    const current = users.get(u.id);
    current.credits -= CREDIT_COST;
    saveUser(u.id,current);
    const id = data.request_id || crypto.randomUUID();
    jobs.set(id,{userId:u.id, provider:data, model, createdAt:Date.now()});
    res.status(202).json({id,status:'queued',message:'Solicitud enviada al proveedor.'});
  } catch (e) {
    res.status(502).json({error:'No se pudo contactar al proveedor de video.'});
  }
});

app.get('/api/generations/:id', async (req,res) => {
  const u = getUser(req);
  const job = jobs.get(req.params.id);
  if (!job || job.userId !== u.id) return res.status(404).json({error:'Generación no encontrada.'});
  const statusUrl = job.provider.status_url;
  const responseUrl = job.provider.response_url;
  if (!statusUrl || !responseUrl) return res.json({status:'queued',message:'El proveedor no devolvió URLs de seguimiento.'});
  try {
    const r = await fetch(statusUrl,{headers:{'Authorization':`Key ${FAL_KEY}`}});
    const data = await r.json().catch(()=>({}));
    if (!r.ok) return res.status(502).json({error:'No se pudo consultar el estado del proveedor.'});
    const state = String(data.status || 'IN_QUEUE').toUpperCase();
    if (state === 'COMPLETED') {
      const rr = await fetch(responseUrl,{headers:{'Authorization':`Key ${FAL_KEY}`}});
      const result = await rr.json().catch(()=>({}));
      if (!rr.ok) return res.status(502).json({error:'No se pudo recuperar el video terminado.'});
      return res.json({status:'completed',videoUrl:result.video?.url || null,result});
    }
    if (state === 'FAILED') return res.json({status:'failed',error:'El proveedor no pudo completar el video.'});
    res.json({status:state === 'IN_PROGRESS' ? 'processing' : 'queued'});
  } catch { res.status(502).json({error:'Error consultando la generación.'}); }
});

app.get('/health', (req,res)=>res.json({ok:true,app:'CREA AI'}));
app.listen(PORT,()=>console.log(`CREA AI running on http://localhost:${PORT}`));
