"""Exercise the inspect UI against the disposable run-timeline.test.mjs supervisor."""
import json
import os
import sys

from playwright.sync_api import expect, sync_playwright

url = sys.argv[1]
stamp = "2026-12-10T12:00:00.000Z"
expected = "\n\n".join(
    f"#{seq} · {kind} · event-{seq}\n"
    f"Harness observed: {stamp} · Producer message time: unknown\n"
    f"Turn: turn-A · Worker: fixture:v1 · Parents: {parents}"
    for seq, kind, parents in [(1, "effect_intent", "none recorded"),
                               (3, "worker_progress", "event-1"),
                               (5, "worker_effect", "event-3")]
) + "\n\nProducer run-end time: unknown"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    page = browser.new_page()
    page.goto(url)
    details = page.locator('details[data-task="task-A"]')
    details.locator("summary").click()
    with page.expect_response(lambda r: "/events?run_id=run-A&" in r.url) as resp:
        details.get_by_role("button", name="View run timeline").click()
    view = page.get_by_role("dialog", name="Run timeline")
    expect(view.locator("#timeline-page")).to_have_text(expected, use_inner_text=True)
    visible = view.locator("#timeline-page").inner_text()
    assert visible == expected
    assert view.locator("#timeline-run").inner_text() == "Run run-A"
    view.get_by_role("button", name="Close timeline").click()
    page.locator("#worker-timeline").click()
    expect(view.locator("#timeline-page")).to_contain_text("Producer message time: 1970-01-01T00:00:00.000Z")
    assert "#5" not in view.locator("#timeline-page").inner_text()
    print(json.dumps({"response": resp.value.json(), "visible": visible}))
    browser.close()
