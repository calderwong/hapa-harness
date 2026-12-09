"""Run explicitly with Python Playwright, Chromium, and Node 24+ installed."""
import json
import os
from pathlib import Path
import subprocess
import tempfile

from playwright.sync_api import sync_playwright

REPO = Path(__file__).resolve().parents[1]
# The supervisor handles real HTTP requests. Only the fixture clock is manual.
SERVER = """
import {startServer} from './src/server.mjs';
import {createInterface} from 'node:readline';
const app = await startServer({root: process.env.HAPA_HARNESS_STATE, interval: 3600000});
let now = Date.now();
app.rt.clock = () => now;
console.log(app.url);
for await (const line of createInterface({input: process.stdin})) {
  if (line === 'close') break;
  now += 1000;
  app.rt.tick();
  console.log('tick');
}
await app.close();
"""


def exercise(state):
    env = {**os.environ, 'HAPA_HARNESS_STATE': state}
    def cli(operation, **data):
        return json.loads(subprocess.check_output(
            ['node', 'src/cli.mjs', operation, json.dumps(data)], cwd=REPO, env=env))

    with subprocess.Popen(['node', '--input-type=module', '-e', SERVER], cwd=REPO,
                          env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as server:
        def tick():
            server.stdin.write('tick\n')
            server.stdin.flush()
            assert server.stdout.readline().strip() == 'tick'

        try:
            url = server.stdout.readline().strip()
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
                page = browser.new_page()
                page.goto(url)
                page.get_by_label('Task for Red').fill('Inspect the disposable fixture')
                page.get_by_role('button', name='Send task').click()
                status = page.get_by_role('button', name='Status', exact=True)
                status.wait_for()
                tick()
                tick()
                task, = cli('snapshot')['tasks']
                assert task['state'] == 'running'
                task_id = task['id']
                task = cli('inspect', task_id=task_id)
                before = cli('events')
                conversations = cli('snapshot')['conversations']
                reads = []
                for _ in range(2):
                    with page.expect_response(lambda r: r.url in (
                        url + '/v1/harness/tasks/' + task_id, url + '/v1/harness/turns')) as response:
                        status.click()
                    reads.append((response.value.request.method, response.value.json()))
                details = page.locator('#tasks details[open] pre')
                details.wait_for()
                assert json.loads(details.inner_text()) == task
                after = cli('events')
                final_conversations = cli('snapshot')['conversations']
                for _ in range(5):
                    tick()
                result = cli('inspect', task_id=task_id)
                delta = len(after['events']) - len(before['events'])
                print('methods', [m for m, _ in reads], 'event_delta', delta,
                      'generation', conversations[0]['generation'], final_conversations[0]['generation'],
                      'presentations', [p['kind'] for p in result['presentations']])
                assert reads == [('GET', task), ('GET', task)]
                assert after == before and conversations == final_conversations
                assert [p['kind'] for p in result['presentations']] == ['final']
                assert result['state'] == 'succeeded'
                browser.close()
        finally:
            server.stdin.write('close\n')
            server.stdin.flush()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='hapa-status-ui-') as state:
        exercise(state)
