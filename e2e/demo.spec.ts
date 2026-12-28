import { expect, test, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { execFileSync } from 'node:child_process';

/** Rebuilds the printed picture from the bytes sent to the simulated printer. */
async function printed(page: Page, index: number) {
  await expect.poll(() => page.evaluate(() => window.__printed?.length ?? 0), { timeout: 20_000 }).toBeGreaterThan(index);
  const bytes = await page.evaluate((i) => Array.from(window.__printed![i]), index);
  const rows: number[][] = [];
  for (let i = 0; i < bytes.length;) {
    if (bytes[i] === 0x1d && bytes[i + 1] === 0x76) {
      const w = bytes[i + 4] + bytes[i + 5] * 256, h = bytes[i + 6] + bytes[i + 7] * 256;
      i += 8;
      for (let r = 0; r < h; r++, i += w) rows.push(bytes.slice(i, i + w));
    } else if (bytes[i] === 0x1d) i += 4;
    else i += bytes[i + 1] === 0x40 ? 2 : 3;
  }
  const width = rows[0].length * 8, height = rows.length;
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  rows.forEach((row, y) => row.forEach((b, x) => {
    for (let k = 0; k < 8; k++) if (b & (0x80 >> k)) rgba.fill(0, (y * width + x * 8 + k) * 4, (y * width + x * 8 + k) * 4 + 3);
  }));
  return { width, height, rgba };
}

/** Keeps every photo as it is taken. */
const keepPhotos = async (page: Page, photos = 1) => {
  for (let i = 1; i <= photos; i++) await page.getByRole('button', { name: i < photos ? 'Next photo' : 'See my strip' }).click({ timeout: 20_000 });
};

const openStaffPanel = async (page: Page, pin = '2468') => {
  const corner = page.getByRole('button', { name: /Staff/ });
  await corner.hover();
  await page.mouse.down();
  await expect(page.getByText('Staff PIN')).toBeVisible({ timeout: 6000 });
  await page.mouse.up();
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click();
};

for (const [name, photos] of [['Big smile', 1], ['Double take', 2], ['The receipt', 3]] as const) {
  test(`guest takes ${photos} photo(s), prints and downloads`, async ({ page, context }) => {
    await page.goto('/booth');
    await page.getByRole('button', { name: 'Tap to start' }).click();
    await page.getByRole('button', { name: new RegExp(name) }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    if (photos === 3) {
      await page.getByRole('button', { name: 'Retake' }).click({ timeout: 20_000 });
      await expect(page.getByText('Photo 1 of 3')).toBeVisible(); // the same photo again
    }
    await keepPhotos(page, photos);
    await expect(page.getByText('Happy with it?')).toBeVisible();

    if (photos === 3) {
      const before = await page.getByAltText(/as it will print/).getAttribute('src');
      await page.getByRole('button', { name: 'Retake photo 2' }).click();
      await keepPhotos(page);
      await expect(page.getByText('Happy with it?')).toBeVisible({ timeout: 20_000 });
      expect(await page.getByAltText(/as it will print/).getAttribute('src')).not.toBe(before);
    }

    await page.getByRole('button', { name: 'Print it' }).click();
    await expect(page.getByText('Your receipt is printing')).toBeVisible();
    await expect(page.getByText('on its way out')).toBeVisible({ timeout: 20_000 });
    const url = (await page.locator('.qr').getAttribute('data-url'))!;

    const paper = await printed(page, 0);
    expect([paper.width, paper.height]).toEqual([952, 2835]); // 945 dots, rounded up to whole bytes

    const phone = await context.newPage();
    await phone.goto(url);
    await expect(phone.getByText('Here are your photos')).toBeVisible({ timeout: 15_000 });
    await expect(phone.locator('figure img')).toHaveCount(photos + 1);
    expect(await phone.locator('figure img').first().evaluate((i: HTMLImageElement) => i.decode().then(() => [i.naturalWidth, i.naturalHeight]))).toEqual([945, 2835]);
    const download = phone.waitForEvent('download');
    await phone.getByRole('button', { name: 'Save your strip' }).click();
    expect((await download).suggestedFilename()).toBe('photobooth-strip.jpg');

    await page.getByRole('button', { name: /^Done/ }).click();
    await expect(page.getByRole('button', { name: 'Tap to start' })).toBeVisible();
  });
}

test('an arrow shows guests where the camera is', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 1400 });
  const toCamera = async () => {
    await page.goto('/booth');
    await page.getByRole('button', { name: 'Tap to start' }).click();
    await page.getByRole('button', { name: /Big smile/ }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
  };
  const arrow = page.locator('.camera-arrow svg');
  await toCamera();
  await expect(arrow).toBeVisible();
  const box = (await arrow.boundingBox())!;
  expect(box.x + box.width).toBeGreaterThan(900);
  expect(Math.abs(box.y + box.height / 2 - 700)).toBeLessThan(5);
  await expect(page.locator('.count')).toBeVisible();
  await expect(arrow).toBeHidden(); // gone during the countdown, while the rings go on
  await expect(page.locator('.rings')).toHaveCSS('visibility', 'visible');
  await expect(page.locator('.count')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retake' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.rings')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retake' }).click();
  await expect(arrow).toBeVisible();

  const choose = async (side: string) => {
    await page.goto('/admin/settings');
    await page.getByLabel(/Camera position/).selectOption(side);
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText('Settings saved')).toBeVisible();
    await toCamera();
  };
  await choose('left');
  await expect(arrow).toBeVisible();
  expect((await arrow.boundingBox())!.x).toBeLessThan(100);
  await choose('none');
  await expect(page.locator('.count')).toBeVisible({ timeout: 20_000 });
  await expect(arrow).toHaveCount(0);
});

test('the QR code can also be printed, and scans', async ({ page }) => {
  await page.goto('/admin/settings');
  await page.getByLabel(/Also print the QR code/).check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.goto('/booth');
  await page.getByRole('button', { name: 'Tap to start' }).click();
  await page.getByRole('button', { name: /Big smile/ }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await keepPhotos(page);
  await page.getByRole('button', { name: 'Print it' }).click({ timeout: 20_000 });
  const paper = await printed(page, 0);
  expect(paper.height).toBeGreaterThan(2835);
  expect(jsQR(paper.rgba, paper.width, paper.height)?.data).toBe(await page.locator('.qr').getAttribute('data-url'));
});

test('a printer fault keeps the photos safe and can be retried', async ({ page }) => {
  await page.goto('/booth');
  await page.getByRole('button', { name: 'Tap to start' }).click();
  await page.getByRole('button', { name: /Big smile/ }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await keepPhotos(page);
  await expect(page.getByText('Happy with it?')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { window.__printerFault = 'The printer is out of paper.'; });
  await page.getByRole('button', { name: 'Print it' }).click();
  await expect(page.getByText('The strip did not print')).toBeVisible();
  await expect(page.locator('.qr svg')).toBeVisible();
  await page.evaluate(() => { window.__printerFault = undefined; });
  await page.getByRole('button', { name: 'Try printing again' }).click();
  await expect(page.getByText('on its way out')).toBeVisible();
});

test('guests choose how many copies, and a retry prints only the missing ones', async ({ page }) => {
  await page.goto('/admin/settings');
  await page.getByLabel(/Most copies guests can choose/).fill('4');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.goto('/booth');
  await page.getByRole('button', { name: 'Tap to start' }).click();
  await page.getByRole('button', { name: /Big smile/ }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await keepPhotos(page);
  const more = page.getByRole('button', { name: 'One copy more' });
  await expect(page.getByRole('button', { name: 'One copy fewer' })).toBeDisabled();
  await more.click();
  await more.click();
  await page.getByRole('button', { name: 'Retake', exact: true }).click();
  await keepPhotos(page);
  await expect(page.getByRole('group', { name: 'Copies to print' })).toContainText('3copies'); // kept during a retake
  await more.click();
  await expect(more).toBeDisabled();
  // The paper runs out after the first copy.
  await page.evaluate(() => {
    window.__printed = [];
    const push = window.__printed.push;
    window.__printed.push = function (b) { window.__printerFault = 'The printer is out of paper.'; return push.call(this, b); };
  });
  await page.getByRole('button', { name: 'Print it' }).click();
  await expect(page.getByText('Only 1 of 4 copies printed.')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => { window.__printerFault = undefined; window.__printed = []; });
  await page.getByRole('button', { name: 'Print the other 3' }).click();
  await expect(page.getByText('Your 4 strips are on their way')).toBeVisible();
  expect(await page.evaluate(() => window.__printed!.length)).toBe(3);
  await page.getByRole('button', { name: /^Done/ }).click();

  await page.goto('/admin/settings');
  await page.getByLabel(/Let guests choose how many/).uncheck();
  await page.getByLabel(/Copies of each strip/).fill('2');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved')).toBeVisible();
  await page.goto('/booth');
  await page.getByRole('button', { name: 'Tap to start' }).click();
  await page.getByRole('button', { name: /Big smile/ }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await keepPhotos(page);
  await expect(page.getByText('Happy with it?')).toBeVisible();
  await expect(more).toHaveCount(0);
  await page.getByRole('button', { name: 'Print it' }).click();
  await expect(page.getByText('Your 2 strips are on their way')).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => window.__printed!.length)).toBe(2);
});

test('admin sets the photo count through the artwork', async ({ page }) => {
  await page.goto('/admin/templates');
  await expect(page.getByText('No templates yet')).toBeVisible();
  const artwork = (height: number) => page.evaluate((h) => {
    const c = document.createElement('canvas');
    c.width = 945; c.height = h;
    const x = c.getContext('2d')!;
    x.fillStyle = '#224'; x.fillRect(0, 0, 945, h);
    x.clearRect(50, 50, 845, 800); x.clearRect(50, 1000, 845, 800);
    return c.toDataURL('image/png').split(',')[1];
  }, height);
  await page.locator('input[type=file]').setInputFiles({ name: 'Short.png', mimeType: 'image/png', buffer: Buffer.from(await artwork(2000), 'base64') });
  await expect(page.getByRole('alert')).toContainText('945 × 2000 pixels. Templates must be 945 × 2835');
  await page.locator('input[type=file]').setInputFiles({ name: 'Party.png', mimeType: 'image/png', buffer: Buffer.from(await artwork(2835), 'base64') });
  await expect(page.getByText('2 photos found')).toBeVisible();
  await page.getByRole('button', { name: 'Add a photo slot' }).click();
  await expect(page.getByText('3 photos found')).toBeVisible();
  await page.getByRole('button', { name: 'Remove photo 3' }).click();
  await page.getByRole('button', { name: 'Save template' }).click();
  await expect(page.getByRole('heading', { name: 'Party' })).toBeVisible();
  await expect(page.getByText('2 photos', { exact: true })).toBeVisible();
});

test('each page background can be changed and reset', async ({ page, context }) => {
  const booth = await context.newPage();
  await booth.goto('/booth');
  await expect(booth.locator('.bg.home')).toBeVisible();
  await page.goto('/admin/backgrounds');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1280; c.height = 800;
    const x = c.getContext('2d')!;
    x.fillStyle = '#0a0'; x.fillRect(0, 0, 1280, 800);
    return c.toDataURL('image/png').split(',')[1];
  });
  const home = page.getByRole('region', { name: 'Home page' });
  await home.locator('input[type=file]').setInputFiles({ name: 'bg.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await home.getByLabel('The picture already has the text and buttons').uncheck();
  await home.getByRole('button', { name: 'Save background' }).click();
  await expect(home.getByText('Background saved')).toBeVisible();
  await booth.bringToFront();
  await expect(booth.locator('.bg.custom[data-page=home]')).toBeVisible({ timeout: 20_000 });
  await booth.getByRole('button', { name: 'Tap to start' }).click();
  await expect(booth.locator('.bg.templates')).toBeVisible(); // the other page keeps its default
  await booth.getByRole('button', { name: 'Back' }).click();
  await page.bringToFront();
  await home.getByRole('button', { name: 'Use the built-in background' }).click();
  await booth.bringToFront();
  await expect(booth.locator('.bg.home')).toBeVisible({ timeout: 20_000 });
});

test('pictures with their own text and buttons run the whole booth', async ({ page, context }) => {
  test.setTimeout(120_000);
  const booth = await context.newPage();
  await booth.setViewportSize({ width: 800, height: 1280 });
  await booth.goto('/booth');
  await page.goto('/admin/backgrounds');
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 800; c.height = 1280;
    const x = c.getContext('2d')!;
    x.fillStyle = '#735'; x.fillRect(0, 0, 800, 1280);
    return c.toDataURL('image/png').split(',')[1];
  });
  for (const name of ['Home page', 'Template selection page', 'Camera page', 'Print page', 'Printing page', 'Thank-you page']) {
    const card = page.getByRole('region', { name });
    await card.locator('input[type=file]').setInputFiles({ name: 'bg.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
    if (name === 'Print page') {
      await card.locator('[data-zone=print]').scrollIntoViewIfNeeded();
      const box = (await card.locator('[data-zone=print]').boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 40, { steps: 4 });
      await page.mouse.up();
    }
    await card.getByRole('button', { name: 'Save background' }).click();
    await expect(card.getByText('Background saved')).toBeVisible();
  }
  await booth.bringToFront();
  await booth.reload();
  const nothingDrawn = () => expect(booth.locator('.booth')).toHaveText(/^\s*(Demo: photos stay in this browser)?\s*$/);
  await expect(booth.locator('.stage[data-page=home]')).toBeVisible({ timeout: 20_000 });
  await nothingDrawn();
  await booth.mouse.click(400, 600);
  const confirm = booth.getByRole('button', { name: 'Confirm' });
  await expect(confirm).toBeDisabled();
  await nothingDrawn();
  const double = booth.getByRole('button', { name: /Double take/ });
  await double.click();
  await expect(double).toHaveAttribute('aria-pressed', 'true');
  await booth.mouse.click(592, 1117); // where the picture has its Confirm button
  await expect(booth.locator('.stage[data-page=capture]')).toBeVisible();
  await expect(booth.locator('.camera-arrow')).toBeVisible(); // also over the admin's picture
  expect((await booth.locator('.finder video').boundingBox())!.width).toBeLessThanOrEqual(1);
  await expect(booth.getByRole('button', { name: 'Retake' })).toBeDisabled();
  await booth.getByRole('button', { name: 'Retake' }).click({ timeout: 20_000 });
  await expect(booth.getByText('1 / 2')).toBeVisible();
  await confirm.click({ timeout: 20_000 });
  await expect(booth.getByText('2 / 2')).toBeVisible();
  await confirm.click({ timeout: 20_000 });
  await expect(booth.getByAltText(/as it will print/)).toBeVisible();
  const print = (await booth.getByRole('button', { name: 'Print' }).boundingBox())!;
  expect(print.y).toBeLessThan(1034 - 50); // moved up by the admin
  await booth.mouse.click(640, 550); // the plus, drawn by the app beside the strip
  await expect(booth.getByRole('group', { name: 'Copies to print' })).toContainText('2copies');
  await booth.getByRole('button', { name: 'Print' }).click();
  await expect(booth.locator('.qr[data-print=ok] svg')).toBeVisible({ timeout: 20_000 });
  expect(await booth.evaluate(() => window.__printed!.length)).toBe(2);
  await nothingDrawn();
  await booth.waitForTimeout(3200);
  await booth.mouse.click(400, 200);
  await expect(booth.locator('.stage[data-page=home]')).toBeVisible();

  // A tablet of a slightly different shape (7:5) shows no borders: the picture fills the screen, the camera its space.
  await booth.setViewportSize({ width: 1000, height: 1400 });
  await expect.poll(async () => {
    const b = (await booth.locator('.stage').boundingBox())!;
    return [b.x, b.y, b.width, b.height].map(Math.round);
  }).toEqual([0, -67, 1000, 1600]);
  await booth.mouse.click(500, 700);
  await double.click();
  await confirm.click();
  const space = (await booth.locator('.zone:has(> .finder)').boundingBox())!;
  const finder = (await booth.locator('.finder').boundingBox())!;
  expect(finder.width).toBeGreaterThan(space.width);
  expect(finder.height).toBeGreaterThan(space.height);
  // The canvas is blank until the camera starts.
  await expect.poll(() => booth.locator('.finder canvas').evaluate((c: HTMLCanvasElement) => c.width / c.height))
    .toBeCloseTo(space.width / space.height, 1);
});

test('the printing page plays an uploaded clip, without a visible video', async ({ page, context }) => {
  const booth = await context.newPage();
  await booth.goto('/booth');
  await page.goto('/admin/backgrounds');
  const home = page.getByRole('region', { name: 'Home page' });
  await home.locator('input[type=file]').setInputFiles('e2e/fixtures/clip.webm');
  await expect(home.getByRole('alert')).toContainText('Only the printing page');
  const card = page.getByRole('region', { name: 'Printing page' });
  await card.locator('input[type=file]').setInputFiles({ name: 'broken.mp4', mimeType: 'video/mp4', buffer: Buffer.from('not a video') });
  await expect(card.getByRole('alert')).toContainText('cannot play');
  await card.locator('input[type=file]').setInputFiles('e2e/fixtures/clip.webm');
  await card.getByRole('button', { name: 'Save background' }).click();
  await expect(card.getByText('Background saved')).toBeVisible();

  await booth.bringToFront();
  await booth.reload();
  await booth.getByRole('button', { name: 'Tap to start' }).click();
  await booth.getByRole('button', { name: /Big smile/ }).click();
  await booth.getByRole('button', { name: 'Confirm' }).click();
  await keepPhotos(booth);
  await booth.getByRole('button', { name: 'Print it' }).click({ timeout: 20_000 });
  const stage = booth.locator('.stage[data-page=printing]');
  await expect(stage).toBeVisible();
  const colour = () => stage.locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const [r, , b] = c.getContext('2d')!.getImageData(c.width / 2, c.height / 2, 1, 1).data;
    return r > 150 ? 'red' : b > 150 ? 'blue' : 'none';
  });
  await expect.poll(colour, { intervals: [100] }).toBe('red');
  await expect.poll(colour, { intervals: [100] }).toBe('blue'); // it moves
  expect((await stage.locator('video').boundingBox())!.width).toBeLessThanOrEqual(1);
  await expect(booth.locator('.qr svg')).toBeVisible();
  expect(await booth.evaluate(() => window.__printed!.length)).toBe(1); // printed once, not again for the QR page
});

const toPrintingPage = async (page: Page) => {
  await page.getByRole('button', { name: 'Tap to start' }).click();
  await page.getByRole('button', { name: /Big smile/ }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await keepPhotos(page);
  await page.getByRole('button', { name: 'Print it' }).click();
};
const showsBuiltInClip = async (page: Page) => {
  const clip = page.locator('.stage[data-page=printing] img.motion');
  await expect(clip).toBeVisible();
  const first = await clip.screenshot();
  await page.waitForTimeout(1500);
  expect((await clip.screenshot()).equals(first)).toBe(false); // it moves
};

test('the built-in clip plays without any video when the admin has not set one', async ({ page }) => {
  await page.goto('/booth');
  await toPrintingPage(page);
  await showsBuiltInClip(page);
  await expect(page.locator('video')).toHaveCount(0);
  await expect(page.locator('.qr svg')).toBeVisible({ timeout: 20_000 });
});

test('a device that cannot open the uploaded video plays the built-in clip', async ({ page, context }) => {
  await page.goto('/admin/backgrounds');
  const card = page.getByRole('region', { name: 'Printing page' });
  await card.locator('input[type=file]').setInputFiles('e2e/fixtures/clip.webm');
  await card.getByRole('button', { name: 'Save background' }).click();
  await expect(card.getByText('Background saved')).toBeVisible();
  const booth = await context.newPage();
  await booth.addInitScript(() => {
    const real = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'videoWidth')!;
    Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { get() { return this.srcObject ? real.get!.call(this) : 0; } });
  });
  await booth.goto('/booth');
  await toPrintingPage(booth);
  await showsBuiltInClip(booth);
});

test('staff panel needs the PIN and runs the tests', async ({ page }) => {
  await page.goto('/booth');
  await openStaffPanel(page, '1111');
  await expect(page.getByText('Wrong PIN')).toBeVisible();
  for (const d of '2468') await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'Test print' }).click();
  await expect(page.getByText('Test strip sent')).toBeVisible();
  await page.getByRole('button', { name: 'Test camera' }).click();
  await expect(page.locator('.note', { hasText: 'Camera works' })).toBeVisible();

  // The method set here must reach the print data: byte 6 of the first picture command is its row count.
  await page.getByLabel('Print width').selectOption('640');
  await page.getByLabel('Print method').selectOption('B');
  await page.evaluate(() => { window.__printed = []; });
  await page.getByRole('button', { name: 'Test print' }).click();
  await expect.poll(() => page.evaluate(() => {
    const b = window.__printed?.at(-1);
    if (!b) return 0;
    const at = b.findIndex((v, k) => v === 0x1d && b[k + 1] === 0x76);
    return b[at + 6];
  })).toBe(96);

  // One piece is a switch of its own: one command holds the whole picture.
  const onePiece = page.getByLabel('Send the whole strip in one piece');
  await expect(onePiece).not.toBeChecked();
  await onePiece.click();
  await expect(onePiece).toBeChecked();
  await expect(page.getByLabel('Print method')).toBeDisabled();
  await page.evaluate(() => { window.__printed = []; });
  await page.getByRole('button', { name: 'Test print' }).click();
  await expect.poll(() => page.evaluate(() => {
    const b = window.__printed?.at(-1);
    return b ? b[11] + b[12] * 256 : 0;
  })).toBe(800);
  await onePiece.click();
  await expect(onePiece).not.toBeChecked();
  await expect(page.getByLabel('Print method')).toHaveValue('B');

  // Moved 1.5 mm to the left, the test strip's border still prints whole, and the blank is on the right.
  await page.getByLabel('Centre the print').selectOption('-1.5');
  await page.evaluate(() => { window.__printed = []; });
  await page.getByRole('button', { name: 'Test print' }).click();
  const moved = await printed(page, 0);
  const middle = Array.from({ length: moved.width }, (_, x) => moved.rgba[(100 * moved.width + x) * 4] === 0);
  expect([moved.width, middle.indexOf(true), middle.lastIndexOf(true)]).toEqual([640, 0, 615]);

  await page.evaluate(() => { window.__printed = []; });
  await page.getByRole('button', { name: 'Compare print methods' }).click();
  await expect(page.getByText('Comparison sheet sent')).toBeVisible();
  expect(await page.evaluate(() => window.__printed!.length)).toBe(1); // one sheet, cut once
});

test('admin runs a remote test, reprints and deletes', async ({ page, context }) => {
  test.setTimeout(120_000);
  const booth = await context.newPage();
  await booth.goto('/booth');
  await booth.getByRole('button', { name: 'Tap to start' }).click();
  await booth.getByRole('button', { name: /Big smile/ }).click();
  await booth.getByRole('button', { name: 'Confirm' }).click();
  await keepPhotos(booth);
  await booth.getByRole('button', { name: 'Print it' }).click({ timeout: 20_000 });
  const url = (await booth.locator('.qr').getAttribute('data-url'))!;
  await booth.getByRole('button', { name: /^Done/ }).click({ timeout: 20_000 });

  await page.goto('/admin/photos');
  await expect(page.locator('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Reprint' }).click();
  await booth.bringToFront();
  await printed(booth, 1);

  await page.bringToFront();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.locator('article')).toHaveCount(0);
  await page.goto(url);
  await expect(page.getByText('These photos are gone')).toBeVisible();

  await page.goto('/admin/booths');
  await page.getByRole('button', { name: 'Test print' }).click();
  await booth.bringToFront();
  await printed(booth, 2);
  await page.bringToFront();
  await expect(page.getByText(/Done: Test strip sent/)).toBeVisible({ timeout: 15_000 });
});

test('an event is shared as a link and as a zip file', async ({ page, context }) => {
  await page.goto('/booth');
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Tap to start' }).click();
    await page.getByRole('button', { name: /Double take/ }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();
    await keepPhotos(page, 2);
    await page.getByRole('button', { name: 'Print it' }).click({ timeout: 20_000 });
    await expect(page.getByText('on its way out')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /^Done/ }).click();
  }

  await page.goto('/admin/photos');
  const share = page.getByRole('region', { name: 'Share an event' });
  await expect(share.getByText('2 strips in this time.')).toBeVisible();
  const saved = page.waitForEvent('download');
  await share.getByLabel('Name').fill('Launch party');
  await share.getByRole('button', { name: 'Download strips and single photos' }).click();
  expect((await saved).suggestedFilename()).toBe('Launch party.zip');
  await expect(share.getByText('6 pictures saved in one zip file.')).toBeVisible();

  await share.getByRole('button', { name: 'Create link' }).click();
  const guest = await context.newPage();
  await guest.goto((await share.getByRole('link', { name: 'Open' }).getAttribute('href'))!);
  await expect(guest.getByRole('heading', { name: 'Launch party' })).toBeVisible();
  await expect(guest.locator('.grid img')).toHaveCount(2);
  await guest.getByRole('button', { name: 'Open strip 1' }).click();
  await expect(guest.locator('dialog figure img')).toHaveCount(3);
  await guest.getByRole('button', { name: 'Close' }).click();
  const zip = guest.waitForEvent('download');
  await guest.getByRole('button', { name: 'Download all strips' }).click();
  const names = execFileSync('unzip', ['-Z1', await (await zip).path()]).toString().trim().split('\n');
  expect(names).toHaveLength(2);
  expect(names[0]).toMatch(/^0001_\d{4}-\d\d-\d\d_\d\d-\d\d_strip\.jpg$/);

  await share.getByRole('button', { name: 'Switch off' }).click();
  await share.getByRole('button', { name: 'Switch off this link' }).click();
  await expect(share.getByText('The link no longer works')).toBeVisible();
  await guest.reload();
  await expect(guest.getByText('This link does not work')).toBeVisible();
});
