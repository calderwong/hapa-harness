"""Exercise the real composer against the disposable server in route-preview.test.mjs."""
import json
import os
import sys

from playwright.sync_api import expect, sync_playwright


def exercise(page, url):
    page.goto(url)
    expect(page.locator("#connection")).to_contain_text("Connected")
    prompt = page.get_by_label("Message to Red")
    profile = page.get_by_label("Reasoner")
    result = page.locator("#red-preview-result")
    preview = page.get_by_role("button", name="Preview route")
    draft = "Analyze this design"
    prompt.fill(draft)
    screens = []
    requests = []
    page.on("request", lambda r: requests.append(r.url) if r.method == "POST" else None)
    for selection, expected_lines in [
        ("auto", ["Profile: raon-mini · Raon-1-mini-preview-mlx",
                  "Reason: direct deeper reasoning; no preliminary model chain",
                  "Model allocation: 0 bytes", "Backend model allocations: 256 bytes",
                  "Observed context limit: below configured window"]),
        ("raon-nano", ["Profile: raon-nano · KRAFTON/Raon-1-nano-mlx",
                       "Reason: explicit operator profile selection",
                       "Backend process peak: 4096 bytes", "Observed context limit: unknown"]),
    ]:
        profile.select_option(selection)
        expect(result).to_be_hidden()
        with page.expect_response(lambda r: r.url == url + "/v1/harness/route-preview") as response:
            preview.click()
        for line in expected_lines + ["Cached check: 13 s old at preview (stale)",
                                      "Observed residency: loaded", "Response time: unknown",
                                      "Additional memory for this draft: unknown"]:
            expect(result).to_contain_text(line)
        expect(prompt).to_have_value(draft)
        expect(profile).to_have_value(selection)
        wording = result.inner_text()
        assert "Backend allocation ceiling:" not in wording
        if selection == "raon-nano":
            assert "Model allocation:" not in wording
        screens.append({"response": response.value.json(), "wording": wording})
    prompt.fill("Hello")
    expect(result).to_be_hidden()
    assert requests == [url + "/v1/harness/route-preview"] * 2
    return screens


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    print(json.dumps(exercise(browser.new_page(), sys.argv[1])))
    browser.close()
