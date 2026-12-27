import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outputDirectory = path.join(root, 'demo', 'output')
const baseURL = process.env.CIVICFIX_URL || 'http://127.0.0.1:5173'
const apiURL = process.env.CIVICFIX_API_URL || 'http://127.0.0.1:8000'
const width = 1920
const height = 1080
const report = 'Pothole at school entrance. பள்ளி நுழைவாயில் அருகே ஆழமான சாலை பள்ளம் உள்ளது.'
const pin = { latitude: 13.0418, longitude: 80.2337 }

function localHost(url) {
  return ['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname)
}

async function addOverlays(page) {
  await page.evaluate(() => {
    const style = document.createElement('style')
    style.textContent = `
      @keyframes demo-cursor-wander {
        0% { translate: 0 0; }
        33% { translate: 22px 12px; }
        66% { translate: -13px 21px; }
        100% { translate: 16px -10px; }
      }
      @keyframes demo-caption-pulse { 50% { opacity: .45; transform: scale(.82); } }
      .demo-zoom.agent-panel { top: 80px; right: 24px; bottom: 220px; width: 430px; transform: scale(1.28); transform-origin: top right; transition: transform .45s ease, width .45s ease, top .45s ease, bottom .45s ease; }
      .demo-zoom .agent-step-copy strong { font-size: 11px; }
      .demo-zoom .agent-step-copy small { font-size: 9px; line-height: 1.4; }
      .demo-zoom .tool-used { font-size: 8px; }
      .demo-caption-dots { display: inline-flex; gap: 7px; margin-left: 14px; vertical-align: middle; }
      .demo-caption-dots i { width: 7px; height: 7px; border-radius: 50%; background: #a7dbc3; animation: demo-caption-pulse .9s ease-in-out infinite alternate; }
      .demo-caption-dots i:nth-child(2) { animation-delay: .3s; }
      .demo-caption-dots i:nth-child(3) { animation-delay: .6s; }
      #demo-visible-cursor { animation: demo-cursor-wander 5.5s ease-in-out infinite alternate; }
    `
    document.head.append(style)
    const cursor = document.createElement('div')
    cursor.id = 'demo-visible-cursor'
    cursor.style.cssText = 'position:fixed;z-index:2147483647;left:0;top:0;width:24px;height:24px;border:2px solid #fff;border-radius:50%;box-shadow:0 1px 5px #10231dcc;pointer-events:none;transform:translate(-50%,-50%);transition:width .12s,height .12s,background .12s;display:none'
    const dot = document.createElement('span')
    dot.style.cssText = 'position:absolute;inset:7px;background:#156f60;border-radius:50%'
    cursor.append(dot)
    document.body.append(cursor)
    document.addEventListener('pointermove', (event) => {
      cursor.style.display = 'block'
      cursor.style.left = `${event.clientX}px`
      cursor.style.top = `${event.clientY}px`
    })
    document.addEventListener('pointerdown', () => { cursor.style.width = '31px'; cursor.style.height = '31px'; cursor.style.background = '#16776655' })
    document.addEventListener('pointerup', () => { cursor.style.width = '24px'; cursor.style.height = '24px'; cursor.style.background = 'transparent' })

    const caption = document.createElement('div')
    caption.id = 'demo-caption'
    caption.style.cssText = 'position:fixed;z-index:2147483646;left:50%;bottom:28px;max-width:1120px;padding:13px 22px;transform:translateX(-50%);border:1px solid #ffffff44;border-radius:7px;background:#13241feF;color:#fff;font:600 19px/1.35 Inter,Arial,sans-serif;text-align:center;box-shadow:0 4px 18px #12231e55;pointer-events:none;white-space:pre-line'
    caption.innerHTML = '<span id="demo-caption-copy"></span><span class="demo-caption-dots" aria-hidden="true"><i></i><i></i><i></i></span>'
    document.body.append(caption)
  })
}

async function setCaption(page, text) {
  await page.evaluate((value) => { document.querySelector('#demo-caption-copy').textContent = value }, text)
}

async function moveAndClick(page, locator) {
  await locator.waitFor({ state: 'visible', timeout: 10000 })
  const box = await locator.boundingBox()
  assert.ok(box, 'The target control must be visible in the recording.')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 12 })
  await page.waitForTimeout(180)
  await locator.click()
}

async function typeNaturally(locator, text) {
  await locator.click()
  await locator.pressSequentially(text, { delay: 42 })
}

async function waitUntil(start, elapsedMs, page) {
  const remaining = start + elapsedMs - Date.now()
  if (remaining > 0) await page.waitForTimeout(remaining)
}

async function resetLocalDemo() {
  if (!localHost(apiURL) || !localHost(baseURL)) {
    throw new Error('Remote takes need an authenticated reset mechanism. This script resets only the local demo SQLite database.')
  }
  const response = await fetch(`${apiURL}/api/health`)
  assert.equal(response.status, 200, 'FastAPI must be running before recording.')
  const health = await response.json()
  if (health.vision_configured !== 'true') {
    throw new Error('Real photo vision is not configured. Set LLM_API_KEY and an image-capable LLM_VISION_MODEL in backend/.env, restart FastAPI, and retry; no video was recorded.')
  }
  if (!health.vision_model) throw new Error('The API did not report an LLM_VISION_MODEL; refusing to record an unverified vision result.')
  execFileSync(process.env.PYTHON || 'python', ['backend/evals/reset_demo.py', '--confirm'], { cwd: root, stdio: 'inherit', env: process.env })
  return health
}

async function main() {
  await mkdir(outputDirectory, { recursive: true })
  const health = await resetLocalDemo()
  await rm(path.join(outputDirectory, 'civicfix-demo.webm'), { force: true })
  await rm(path.join(outputDirectory, 'civicfix-demo.mp4'), { force: true })

  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width, height },
    screen: { width, height },
    deviceScaleFactor: 1,
    geolocation: pin,
    permissions: ['geolocation'],
    reducedMotion: 'no-preference',
    recordVideo: { dir: outputDirectory, size: { width, height } },
  })
  await context.addInitScript(() => localStorage.removeItem('civicfix-complaints'))
  const page = await context.newPage()
  const start = Date.now()
  let finalVideoPath
  let submittedPhotoType
  page.on('request', (request) => {
    if (request.url().endsWith('/api/agent/stream') && request.method() === 'POST') {
      try { submittedPhotoType = request.postDataJSON()?.photo_data_url?.slice(0, 32) } catch { /* The assertion below reports a missing payload. */ }
    }
  })

  try {
    await page.goto(baseURL, { waitUntil: 'domcontentloaded', timeout: 20000 })
    await page.getByRole('heading', { name: /Your neighbourhood/ }).waitFor({ timeout: 15000 })
    await addOverlays(page)

    await setCaption(page, 'Civic complaints can reach the wrong office, or receive no follow-up.')
    await waitUntil(start, 20000, page)

    await setCaption(page, 'CivicFix turns one report into a complaint you can review and track.')
    await waitUntil(start, 35000, page)

    await setCaption(page, 'Report a school-side pothole · Tamil text · synthetic demo image · location pin')
    await moveAndClick(page, page.locator('.report-callout').getByRole('button', { name: 'Report a problem', exact: true }))
    await page.getByLabel('Describe the civic issue').waitFor({ state: 'visible' })
    await moveAndClick(page, page.getByRole('button', { name: 'தமிழ்', exact: true }))
    await typeNaturally(page.getByLabel('Describe the civic issue'), report)
    await page.locator('input[type="file"]').setInputFiles(path.join(root, 'demo', 'assets', 'synthetic-pothole.svg'))
    await page.getByText('synthetic-pothole.svg').waitFor({ state: 'visible' })
    await moveAndClick(page, page.getByRole('button', { name: 'Use my location' }))
    await page.getByRole('button', { name: 'Location added' }).waitFor({ timeout: 8000 })
    await setCaption(page, `Photo attached · ${health.vision_model} vision analysis enabled`)
    await moveAndClick(page, page.getByRole('button', { name: 'Continue', exact: true }))
    await page.locator('.agent-panel').waitFor({ state: 'visible' })
    await page.locator('.agent-panel').evaluate((panel) => panel.classList.add('demo-zoom'))
    assert.ok(submittedPhotoType?.startsWith('data:image/jpeg;base64,'), 'Uploaded photo was not normalized to JPEG before the vision request.')
    await page.locator('.agent-step .tool-used').filter({ hasText: 'draft complaint' }).waitFor({ timeout: 45000 })
    await page.locator('.agent-step.step-done').waitFor({ timeout: 10000 })
    const toolNames = await page.locator('.agent-step .tool-used').allTextContents()
    for (const requiredTool of ['analyze photo', 'get location', 'find department', 'check duplicates', 'score priority', 'draft complaint']) {
      assert.ok(toolNames.includes(requiredTool), `Agent response did not include ${requiredTool}; refusing to record a simulated result.`)
    }
    assert.equal(await page.getByText('Local demo mode', { exact: true }).count(), 0, 'Frontend-only fallback is not accepted as a real agent response.')
    const visionStep = page.locator('.agent-step').filter({ has: page.locator('.tool-used', { hasText: 'analyze photo' }) })
    const visionResult = await visionStep.locator('.agent-result').innerText()
    assert.match(visionResult, /^Detected .+ · Severity (low|medium|high|critical)/, `Expected a real detected issue and severity, got: ${visionResult}`)
    assert.doesNotMatch(visionResult, /unavailable|human review required/i)
    await page.locator('.agent-panel').evaluate((panel) => panel.classList.remove('demo-zoom'))
    await waitUntil(start, 95000, page)

    await moveAndClick(page, page.getByRole('button', { name: 'Close assistant panel' }))
    await page.getByRole('heading', { name: /Ready for your review/ }).waitFor()
    await setCaption(page, 'Review the English and Tamil letter. Nothing is sent without approval.')
    await moveAndClick(page, page.locator('.segmented-control').getByRole('button', { name: 'English' }))
    await page.waitForTimeout(800)
    await moveAndClick(page, page.locator('.segmented-control').getByRole('button', { name: 'தமிழ்' }))
    await page.waitForTimeout(800)
    await waitUntil(start, 110000, page)
    await moveAndClick(page, page.getByRole('button', { name: 'Approve & file' }))
    await page.locator('.ticket-id').waitFor({ timeout: 10000 })
    const ticketId = (await page.locator('.ticket-id').innerText()).trim()
    assert.match(ticketId, /^CF-/)
    const firstRecordResponse = await fetch(`${apiURL}/api/complaints/${ticketId}`)
    assert.equal(firstRecordResponse.status, 200, 'The first ticket must exist in the backend, not only in browser state.')
    const firstRecord = await firstRecordResponse.json()
    assert.equal(firstRecord.issue, report)
    await setCaption(page, `Citizen approved filing · Mock portal ticket ${ticketId}`)
    await page.waitForTimeout(1000)
    await waitUntil(start, 115000, page)

    await setCaption(page, 'Submit the same report again to test real text-and-location duplicate matching.')
    await moveAndClick(page, page.locator('.sidebar').getByRole('button', { name: /Report a problem/ }))
    await moveAndClick(page, page.getByRole('button', { name: 'Continue', exact: true }))
    await page.locator('.agent-step .tool-used').filter({ hasText: 'check duplicates' }).waitFor({ timeout: 45000 })
    await page.getByText(/1 similar nearby report\(s\) found/).waitFor({ timeout: 10000 })
    await page.locator('.agent-step.step-done').waitFor({ timeout: 10000 })
    await setCaption(page, 'Duplicate detected · one matching nearby report found')
    await waitUntil(start, 132000, page)
    await moveAndClick(page, page.getByRole('button', { name: 'Close assistant panel' }))
    await page.getByRole('heading', { name: /Ready for your review/ }).waitFor()
    await moveAndClick(page, page.locator('.segmented-control').getByRole('button', { name: 'English' }))
    await page.waitForTimeout(500)
    await moveAndClick(page, page.locator('.segmented-control').getByRole('button', { name: 'தமிழ்' }))
    await page.waitForTimeout(500)
    await moveAndClick(page, page.getByRole('button', { name: 'Approve & file' }))
    await page.locator('.ticket-id').waitFor({ timeout: 10000 })
    assert.equal((await page.locator('.ticket-id').innerText()).trim(), ticketId, 'Duplicate should merge into the original ticket.')
    const duplicateRecordResponse = await fetch(`${apiURL}/api/complaints/${ticketId}`)
    assert.equal(duplicateRecordResponse.status, 200)
    const duplicateRecord = await duplicateRecordResponse.json()
    assert.equal(duplicateRecord.report_count, firstRecord.report_count + 1, 'Duplicate should increment the persisted community report count.')
    await setCaption(page, `Duplicate detected · added as an upvote to ${ticketId}`)
    await page.waitForTimeout(1000)
    await waitUntil(start, 140000, page)

    await setCaption(page, 'Simulate seven days. The SLA breach waits for citizen approval.')
    await moveAndClick(page, page.getByRole('button', { name: 'Neighbourhood map', exact: true }))
    await moveAndClick(page, page.getByRole('button', { name: 'Simulate 7 days' }))
    await page.getByRole('status').waitFor({ timeout: 10000 })
    await moveAndClick(page, page.getByRole('button', { name: 'My complaints', exact: true }))
    await page.getByRole('button', { name: 'Approve escalation' }).waitFor({ timeout: 10000 })
    await moveAndClick(page, page.getByRole('button', { name: 'Approve escalation' }))
    await page.locator('.ticket-detail-head .status-escalated').waitFor({ timeout: 10000 })
    await setCaption(page, 'SLA breach approved · escalation recorded in the timeline')
    await waitUntil(start, 160000, page)

    await setCaption(page, 'FastAPI · React · SQLite · Department portal is mocked')
    await waitUntil(start, 165000, page)
  } finally {
    const video = page.video()
    await page.close()
    await context.close()
    await browser.close()
    if (video) finalVideoPath = await video.path()
  }

  const webmPath = path.join(outputDirectory, 'civicfix-demo.webm')
  const mp4Path = path.join(outputDirectory, 'civicfix-demo.mp4')
  await rename(finalVideoPath, webmPath)
  const conversion = spawnSync('ffmpeg', ['-y', '-i', webmPath, '-t', '165', '-an', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4Path], { stdio: 'inherit' })
  if (conversion.status !== 0) throw new Error('FFmpeg MP4 export failed.')
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', mp4Path], { encoding: 'utf8' }).trim())
  assert.ok(duration <= 180, `Exported video is too long: ${duration.toFixed(2)} seconds.`)
  console.log(`Created ${path.relative(root, mp4Path)}`)
  console.log(`MP4 duration: ${duration.toFixed(2)} seconds.`)
  console.log('Add your recorded voice with:')
  console.log('ffmpeg -i demo/output/civicfix-demo.mp4 -i demo/output/voiceover.wav -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k -shortest demo/output/civicfix-demo-voiced.mp4')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})