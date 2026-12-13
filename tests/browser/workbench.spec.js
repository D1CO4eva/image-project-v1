import {readFile} from 'node:fs/promises';
import {expect, test} from '@playwright/test';
import {PNG} from 'pngjs';

function fixture({width = 240, height = 192, step = 1} = {}) {
  const png = new PNG({width, height});
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = Math.floor(x / step) * step;
      const sy = Math.floor(y / step) * step;
      const distance = Math.hypot(sx - width * 0.48, sy - height * 0.52);
      const tone = Math.min(255, 22 + 0.22 * sx + 0.25 * sy + 5 * Math.max(0, 50 - distance));
      png.data.set([tone, tone * 0.78, tone * 0.6, 255], (y * width + x) * 4);
    }
  }
  return {name: 'sample.png', mimeType: 'image/png', buffer: PNG.sync.write(png)};
}

async function load(page, file = fixture()) {
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.locator('#status')).toContainText('Image loaded');
}

async function openTool(page, name) {
  await page.getByRole('tab', {name}).click();
}

async function downloadWith(page, name) {
  const saved = page.waitForEvent('download', {timeout: 100_000});
  await page.getByRole('button', {name}).click();
  const download = await saved;
  expect(await download.failure()).toBeNull();
  return download;
}

async function downloadedPNG(download) {
  return PNG.sync.read(await readFile(await download.path()));
}

test.beforeEach(async ({page}) => {
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.goto('/');
});

test('upscale downloads the selected 8× dimensions and toggles the original', {tag: '@upscale'}, async ({page}) => {
  await load(page);
  await page.getByLabel('MODEL', {exact: true}).selectOption('realesr-animevideov3');
  await page.getByLabel('OUTPUT SCALE').selectOption('8');
  await expect(page.locator('#upscale-size')).toContainText('1,920 × 1,536 px');
  const download = await downloadWith(page, /RUN OPERATION/);
  expect(download.suggestedFilename()).toBe('sample_8x.png');
  const {width, height} = await downloadedPNG(download);
  expect([width, height]).toEqual([1920, 1536]);
  await expect(page.locator('#status')).toContainText('PNG ready');
  await page.getByRole('button', {name: 'VIEW ORIGINAL', exact: true}).click();
  await expect(page.getByRole('button', {name: 'VIEW RESULT', exact: true})).toBeVisible();
});

test('upscale disables sizes over the output limit', {tag: '@upscale'}, async ({page}) => {
  await load(page, fixture({width: 512, height: 512}));
  await expect(page.locator('#scale option[value="20"]')).toBeDisabled();
  await expect(page.locator('#scale option[value="16"]')).toBeEnabled();
});

test('upscale exports a 20× PNG at the original aspect ratio', {tag: '@upscale'}, async ({page}) => {
  await load(page, fixture({width: 96, height: 80}));
  await page.getByLabel('MODEL', {exact: true}).selectOption('realesr-animevideov3');
  await page.getByLabel('OUTPUT SCALE').selectOption('20');
  const output = await downloadedPNG(await downloadWith(page, /RUN OPERATION/));
  expect([output.width, output.height]).toEqual([1920, 1600]);
});

test('repair removes regular mosaic boundaries before exporting', {tag: '@restoration'}, async ({page}) => {
  await load(page, fixture({step: 6}));
  await page.getByLabel('Repair pixelation').check();
  await page.getByLabel('MODEL', {exact: true}).selectOption('realesr-animevideov3');
  const modelResponse = page.waitForResponse(response =>
    response.request().method() === 'POST' && response.url().endsWith('/api/process'));
  const output = await downloadedPNG(await downloadWith(page, /RUN OPERATION/));
  expect((await modelResponse).headers()['x-etchlab-restoration']).toBe('applied');
  await expect(page.locator('#status')).toContainText('Pixelation repaired');
  expect([output.width, output.height]).toEqual([960, 768]);

  let boundaryEnergy = 0;
  let localEnergy = 0;
  for (let y = 300; y < 470; y += 3) {
    for (let x = 168; x < 800; x += 24) {
      const index = (y * output.width + x) * 4;
      boundaryEnergy += Math.abs(output.data[index] - output.data[index - 4]);
      localEnergy += (Math.abs(output.data[index - 24] - output.data[index - 28]) +
                      Math.abs(output.data[index + 24] - output.data[index + 20])) / 2;
    }
  }
  expect(boundaryEnergy).toBeLessThan(localEnergy * 3 + 5);
});

test('photo detail runs the General model and preserves export dimensions', {tag: '@restoration'}, async ({page}) => {
  await load(page, fixture({step: 6}));
  await page.getByLabel('MODEL', {exact: true}).selectOption('realesrgan-x4plus');
  const style = page.getByLabel('REPAIR STYLE');
  await expect(style).toBeHidden();
  await page.getByLabel('Repair pixelation').check();
  await expect(style).toHaveValue('pixelation');
  await page.getByLabel('OUTPUT SCALE').selectOption('8');
  const smooth = await downloadedPNG(await downloadWith(page, /RUN OPERATION/));
  await style.selectOption('photo-detail');
  // CI runs the full General model using software Vulkan.
  const response = page.waitForResponse(result =>
    result.request().method() === 'POST' && result.url().endsWith('/api/process'),
  {timeout: 45_000});
  const photo = await downloadedPNG(await downloadWith(page, /RUN OPERATION/));
  expect((await response).headers()['x-etchlab-restoration']).toBe('photo-detail');
  await expect(page.locator('#status')).toContainText('Photo detail applied');
  expect([photo.width, photo.height]).toEqual([1920, 1536]);
  expect(photo.data.equals(smooth.data)).toBe(false);
  await page.getByLabel('MODEL', {exact: true}).selectOption('realesr-animevideov3');
  await expect(style).toBeHidden();
});

test('repair reports a clean input without a pixel grid', {tag: '@restoration'}, async ({page}) => {
  await load(page);
  await page.getByLabel('MODEL', {exact: true}).selectOption('realesr-animevideov3');
  await page.getByLabel('Repair pixelation').check();
  await downloadWith(page, /RUN OPERATION/);
  await expect(page.locator('#status')).toContainText('No regular pixel grid found');
});

test('cutout produces a transparent PNG with real U²-Net inference', {tag: '@cutout'}, async ({page}) => {
  await openTool(page, /Cut out/);
  await load(page);
  const output = await downloadedPNG(await downloadWith(page, /RUN OPERATION/));
  expect([output.width, output.height]).toEqual([240, 192]);
  expect(output.data.some((value, index) => index % 4 === 3 && value < 255)).toBe(true);
});

test('Magic Select accepts a Keep point and exports its mask with a SAM fixture', {tag: '@cutout'}, async ({page}) => {
  await openTool(page, /Cut out/);
  await load(page);
  const run = page.locator('#magic-select');
  await expect(run).toBeDisabled();
  await page.locator('#magic-canvas').click();
  await expect(run).toBeEnabled();
  const saved = page.waitForEvent('download');
  await run.click();
  const output = await downloadedPNG(await saved);
  expect(output.data[3]).toBe(0);
  expect(output.data.some((value, index) => index % 4 === 3 && value === 255)).toBe(true);
  await expect(page.locator('#status')).toContainText('Magic Select complete');
});

test('tiling exports a ZIP after validating the grid', {tag: '@tile'}, async ({page}) => {
  await openTool(page, /Tile/);
  await load(page);
  await page.getByLabel('ROWS', {exact: true}).fill('3');
  await page.getByLabel('COLUMNS', {exact: true}).fill('2');
  const download = await downloadWith(page, /RUN OPERATION/);
  expect(download.suggestedFilename()).toBe('sample_tiles.zip');
  expect((await readFile(await download.path())).subarray(0, 4).toString('hex')).toBe('504b0304');
});

test('manual editing exports grayscale at the requested size', {tag: '@edit'}, async ({page}) => {
  await openTool(page, /Edit/);
  await load(page);
  await page.locator('#width').fill('120');
  await page.getByRole('button', {name: 'B&W', exact: true}).click();
  const output = await downloadedPNG(await downloadWith(page, /EXPORT EDIT/));
  expect([output.width, output.height]).toEqual([120, 96]);
  expect(output.data[0]).toBe(output.data[1]);
  expect(output.data[1]).toBe(output.data[2]);
});

test('AI Edit applies a validated DeepSeek response to the full image', {tag: '@ai-edit'}, async ({page}) => {
  await openTool(page, /AI edit/);
  await load(page);
  await page.getByLabel('WHAT SHOULD CHANGE?').fill('Convert to grayscale');
  const output = await downloadedPNG(await downloadWith(page, /RUN OPERATION/));
  expect([output.width, output.height]).toEqual([240, 192]);
  expect(output.data[0]).toBe(output.data[1]);
  expect(output.data[1]).toBe(output.data[2]);
  await expect(page.locator('#status')).toContainText('AI applied: Converted to grayscale.');
});

test('laser prep previews and exports an actual one-bit PNG', {tag: '@laser'}, async ({page}) => {
  await openTool(page, /Laser prep/);
  await load(page);
  await expect(page.locator('#laser-preview')).toBeVisible();
  const download = await downloadWith(page, /PREPARE LASER PNG/);
  const bytes = await readFile(await download.path());
  // The first IHDR data byte after width and height is the PNG bit depth.
  expect(bytes[24]).toBe(1);
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([240, 192]);
});
