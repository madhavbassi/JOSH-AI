import { chromium } from 'playwright';
import { setTimeout as sleep } from 'node:timers/promises';

const baseUrl = process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
const chatRequests = [];
let expectValidationResponse = false;
page.on('pageerror', (error) => errors.push(error.message));
page.on('console', (message) => {
  if (
    message.type() === 'error'
    && !(expectValidationResponse && message.text().includes('status of 422'))
  ) {
    errors.push(message.text());
  }
});

try {
  await page.route('**/test-chat', async (route) => {
    const request = route.request();
    const data = request.postDataJSON();
    chatRequests.push(data);
    if (data.question === 'Trigger validation error') {
      await route.fulfill({
        status: 422,
        contentType: 'application/json',
        body: JSON.stringify({
          detail: [{
            loc: ['body', 'history', 0, 'content'],
            msg: 'String should have at most 4000 characters',
          }],
        }),
      });
      return;
    }
    const answer = data.question === 'Long reply test'
      ? 'x'.repeat(4500)
      : `Test answer for: ${data.question}`;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ answer }) });
  });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await sleep(1600);
  const expected = [
    "What is Madhav's CGPA?",
    'Tell me about Madhav\'s projects.',
    'What technologies has Madhav used?',
    'What is Madhav studying?',
    'What experience and leadership roles does Madhav have?',
  ];
  const labels = await page.locator('.suggestion').allTextContents();
  if (labels.length !== 5 || expected.some((item, index) => !labels[index]?.includes(item))) throw new Error(`Suggested questions mismatch: ${JSON.stringify(labels)}`);
  const desktopLayout = await page.evaluate(() => {
    const rect = (selector) => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
    return { viewport: { width: innerWidth, height: innerHeight }, orb: rect('.celestial'), heading: rect('h1'), subtitle: rect('.subtitle'), questions: rect('.question-list'), composer: rect('.composer-wrap'), scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, canvas: Boolean(document.querySelector('.celestial canvas')) };
  });
  await page.screenshot({ path: 'screenshots/josh-desktop-1440x900.png', fullPage: false });
  const suggestedQuestionResults = [];
  for (const question of expected) {
    if (await page.locator('.home-stage').count() === 0) await page.getByRole('button', { name: 'Home' }).click();
    await page.getByRole('button', { name: question }).click();
    await page.getByText(`Test answer for: ${question}`).waitFor();
    suggestedQuestionResults.push(await page.locator('.message-row.user .message-bubble').last().textContent());
  }
  const allSuggestedQuestionsPassed = suggestedQuestionResults.length === 5 && expected.every((question, index) => suggestedQuestionResults[index] === question);
  await page.getByRole('button', { name: 'Home' }).click();
  const input = page.getByRole('textbox', { name: 'Ask JOSH about Madhav' });
  await input.fill('Check the composer submission');
  await input.press('Enter');
  await page.getByText('Test answer for: Check the composer submission').waitFor();
  const composerSubmitPassed = true;
  await input.fill("Tell me about Madhav's projects.");
  await input.press('Enter');
  await page.getByText("Test answer for: Tell me about Madhav's projects.").waitFor();
  await input.fill('Which one uses TF-IDF?');
  await input.press('Enter');
  await page.getByText('Test answer for: Which one uses TF-IDF?').waitFor();
  const followUpHistory = chatRequests.at(-1)?.history;
  const conversationHistoryPassed = Array.isArray(followUpHistory)
    && followUpHistory.some((message) => message.content === "Tell me about Madhav's projects.")
    && followUpHistory.some((message) => message.content === "Test answer for: Tell me about Madhav's projects.");
  await input.fill('Long reply test');
  await input.press('Enter');
  await page.waitForFunction(() => {
    const answers = document.querySelectorAll('.message-row.assistant .message-bubble');
    return answers.length > 0 && answers[answers.length - 1].textContent.length === 4500;
  });
  await input.fill('Follow up after long reply');
  await input.press('Enter');
  await page.getByText('Test answer for: Follow up after long reply').waitFor();
  const boundedHistoryPassed = chatRequests.at(-1)?.history
    ?.some((message) => message.content.length === 4000) ?? false;
  expectValidationResponse = true;
  await input.fill('Trigger validation error');
  await input.press('Enter');
  await page.getByText(
    'Request validation failed: history.0.content: String should have at most 4000 characters',
  ).waitFor();
  expectValidationResponse = false;
  const structuredApiErrorPassed = await page.getByText(
    'Request validation failed: history.0.content: String should have at most 4000 characters',
  ).count() > 0;
  await page.screenshot({ path: 'screenshots/josh-conversation-test.png', fullPage: false });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await sleep(1500);
  const mobileLayout = await page.evaluate(() => {
    const rect = (selector) => { const el = document.querySelector(selector); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; };
    return { viewport: { width: innerWidth, height: innerHeight }, orb: rect('.celestial'), heading: rect('h1'), subtitle: rect('.subtitle'), questions: rect('.question-list'), composer: rect('.composer-wrap'), nav: rect('.sidebar'), scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, canvas: Boolean(document.querySelector('.celestial canvas')) };
  });
  await page.screenshot({ path: 'screenshots/josh-mobile-390x844.png', fullPage: false });
  const noHorizontalOverflow = mobileLayout.scrollWidth <= mobileLayout.viewport.width;
  const noErrors = errors.length === 0;
  console.log(JSON.stringify({ desktopLayout, mobileLayout, allSuggestedQuestionsPassed, suggestedQuestionResults, composerSubmitPassed, conversationHistoryPassed, boundedHistoryPassed, structuredApiErrorPassed, noHorizontalOverflow, noErrors, errors }, null, 2));
  if (!allSuggestedQuestionsPassed || !conversationHistoryPassed || !boundedHistoryPassed || !structuredApiErrorPassed || !noHorizontalOverflow || !noErrors) process.exitCode = 1;
} finally {
  await browser.close();
}
