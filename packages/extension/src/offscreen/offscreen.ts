chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'CAPTURE_TAB_SCREENSHOT') {
    handleScreenshot(message.payload)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.type === 'CROP_IMAGE') {
    handleCrop(message.payload)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }

  if (message.type === 'RESIZE_IMAGE') {
    handleResize(message.payload)
      .then(sendResponse)
      .catch((err) => sendResponse({ error: err.message }));
    return true;
  }
});

function getCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.getElementById('capture-canvas') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Canvas element not found in offscreen document');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to get 2D canvas context');
  return { canvas, ctx };
}

async function handleScreenshot(payload: {
  dataUrl: string;
  format?: 'png' | 'jpeg';
  quality?: number;
}): Promise<{ dataUrl: string; width: number; height: number }> {
  const { dataUrl, format = 'png', quality = 0.92 } = payload;
  const { canvas, ctx } = getCanvas();

  const img = await loadImage(dataUrl);
  canvas.width = img.width;
  canvas.height = img.height;
  ctx.drawImage(img, 0, 0);

  const outputUrl = canvas.toDataURL(`image/${format}`, quality);
  return { dataUrl: outputUrl, width: img.width, height: img.height };
}

async function handleCrop(payload: {
  dataUrl: string;
  x: number;
  y: number;
  width: number;
  height: number;
}): Promise<{ dataUrl: string }> {
  const { dataUrl, x, y, width, height } = payload;
  const { canvas, ctx } = getCanvas();

  const img = await loadImage(dataUrl);
  canvas.width = width;
  canvas.height = height;
  ctx.drawImage(img, x, y, width, height, 0, 0, width, height);

  return { dataUrl: canvas.toDataURL('image/png') };
}

async function handleResize(payload: {
  dataUrl: string;
  maxWidth: number;
  maxHeight: number;
}): Promise<{ dataUrl: string; width: number; height: number }> {
  const { dataUrl, maxWidth, maxHeight } = payload;
  const { canvas, ctx } = getCanvas();

  const img = await loadImage(dataUrl);
  let { width, height } = img;

  if (width > maxWidth || height > maxHeight) {
    const ratio = Math.min(maxWidth / width, maxHeight / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  canvas.width = width;
  canvas.height = height;
  ctx.drawImage(img, 0, 0, width, height);

  return { dataUrl: canvas.toDataURL('image/png'), width, height };
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = dataUrl;
  });
}
