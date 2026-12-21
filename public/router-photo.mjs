// Only accept a short model identifier on a model line, or a known model
// printed on its own. Never treat SSID, passwords, MAC or serials as models.
export function readRouterModel(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const candidates = new Set();
  for (let index = 0; index < lines.length; index++) {
    const match = /^(?:device\s+|product\s+)?(?:model|модель)(?:\s*(?:no\.?|number|№))?(?:[\s:#]+|$)(.*)$/iu.exec(lines[index]);
    const value = match ? (match[1].trim() || lines[index+1] || '') : lines[index];
    if (/^(?:ssid|wi-?fi|wlan|password|пароль|pin|mac|serial|s\/n|sn|imei|admin|key)\b/i.test(value)) continue;

    const known = /^(?:(?:TP[- ]Link|Cudy)\s+)?(TL[- ]?WR841N(?:D)?|WR\s?3000)(?=[\s(]|$)/i.exec(value);
    if (known) {
      const code = known[1].replace(/\s+/g, '').toUpperCase();
      if (code.endsWith('ND')) candidates.add('TP-Link TL-WR841ND');
      else candidates.add(code.startsWith('TL') ? 'TP-Link TL-WR841N' : 'Cudy WR3000');
      continue;
    }
    if (!match) continue;
    const model = /^(?:(?:TP[- ]Link|Keenetic|MikroTik|Huawei|ASUS|D[- ]Link|Zyxel|ZTE|Mercusys|Tenda|Netis|Cudy|Xiaomi)\s+)?(?:[A-Za-z][A-Za-z-]+\s+)?[A-Za-z][A-Za-z0-9/_-]*\d[A-Za-z0-9/_-]*(?=[\s(]|$)/i.exec(value);
    if (model) candidates.add(model[0]);
  }
  return candidates.size === 1 ? [...candidates][0] : null;
}

async function resizePhoto(file) {
  if (file.size > 20_000_000) throw new Error('Выберите фото размером до 20 МБ.');
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    try {
      await picture.decode();
    } catch {
      throw new Error('Не удалось открыть фото. Попробуйте JPEG или PNG.');
    }
    const scale = Math.min(1, 2400 / Math.max(picture.naturalWidth, picture.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
    const context = canvas.getContext('2d', {alpha: false});
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Start the two large OCR downloads while the user is answering the home questions.
// The worker uses the same URLs and the browser HTTP cache. Never preload a photo.
let prepared=false;
export function prepareRouterPhoto(){
  if(prepared||typeof document==='undefined'||navigator.connection?.saveData)return;
  prepared=true;
  for(const name of ['tesseract-core-lstm.wasm.js','eng.traineddata.gz']){
    fetch('/router-ocr/'+name,{priority:'low',cache:'force-cache'})
      .then(response=>response.arrayBuffer()).catch(()=>{});
  }
}

async function recognizePhoto(file, signal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(40_000)]);
  deadline.throwIfAborted();
  let worker;
  let abort;
  const interrupted = new Promise((_, reject) => {
    abort = () => reject(deadline.reason);
    deadline.addEventListener('abort', abort, {once: true});
  });
  try {
    const recognition = async () => {
      const canvas = await resizePhoto(file);
      deadline.throwIfAborted();
      const {default: {createWorker, OEM, PSM}} = await import('/router-ocr/tesseract.esm.min.js');
      deadline.throwIfAborted();
      const engine = await createWorker('eng', OEM.LSTM_ONLY, {
        workerPath: '/router-ocr/worker.min.js',
        corePath: '/router-ocr/tesseract-core-lstm.wasm.js',
        langPath: '/router-ocr',
        workerBlobURL: false
      });
      if (deadline.aborted) {
        await engine.terminate();
        deadline.throwIfAborted();
      }
      worker = engine;
      await worker.setParameters({tessedit_pageseg_mode: PSM.SPARSE_TEXT});
      const {data} = await worker.recognize(canvas);
      return readRouterModel(data.text);
    };
    return await Promise.race([recognition(), interrupted]);
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('Фото не удалось прочитать вовремя. Переснимите наклейку или введите модель вручную.');
    throw error;
  } finally {
    deadline.removeEventListener('abort', abort);
    if (worker) await worker.terminate();
  }
}

export function appendRouterPhoto(controls, {node, button, action, say, onModel, beforePhoto}) {
  const file = node('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.hidden = true;
  controls.append(file, button('Сфотографировать или загрузить', () => file.click(), 'router-photo-button'));
  file.onchange = () => {
    const photo = file.files[0];
    file.value = '';
    if (!photo) return;
    beforePhoto?.();
    return action(async signal => {
      say('Фото наклейки роутера', 'user');
      let model;
      try {
        model = await recognizePhoto(photo, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (/^(?:Выберите фото|Не удалось открыть фото|Фото не удалось прочитать)/.test(error.message)) throw error;
        throw new Error('Не удалось распознать фото. Попробуйте другой снимок или введите модель вручную.');
      }
      if (signal.aborted) return;
      if (model) onModel(model);
      else say('Не удалось уверенно прочитать модель. Снимите наклейку ближе при хорошем освещении или введите модель вручную.');
    }, 'Читаю модель на фото');
  };
}
