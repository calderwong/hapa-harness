"""Optional UI check for native-recovery.test.mjs with Python Playwright."""
import json
import os
import sys

from playwright.sync_api import sync_playwright

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
    page = browser.new_page()
    page.goto(sys.argv[1])
    recover = page.get_by_role('button', name='Recover published result')
    with page.expect_response(lambda r: r.url.endswith('/native-recover')) as response:
        recover.click()
    assert response.value.status == 200
    issued = response.value.json()
    page.reload()
    with page.expect_response(lambda r: r.url.endswith('/native-artifact')) as response:
        page.get_by_role('button', name='Read recovered artifact').click()
    assert response.value.json() == issued
    output = page.locator('#worker-artifact-body')
    output.get_by_text('Original result', exact=False).wait_for()
    assert json.loads(output.inner_text()) == issued
    assert not page.get_by_role('button', name='Resume saved task').is_enabled()
    browser.close()
