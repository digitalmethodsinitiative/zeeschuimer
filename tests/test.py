"""
Tests for Zeeschuimer

See README.md
"""
import argparse
import shutil
import json
import time
import os
import re
import subprocess
import sys
import tempfile
import uuid

# Result lines are marked with ✓ / ⋯ / ⨯. On Windows, stdout falls back to
# cp1252 whenever it is not a console
try:
    sys.stdout.reconfigure(encoding="utf-8")
except AttributeError:
    # stdout replaced by a stream that does not support reconfigure
    pass

from addon_package import package_addon
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.common import exceptions as selenium_exceptions
from termcolor import colored
from selenium import webdriver
from datetime import datetime
from platform import system
from os.path import expanduser
from pathlib import Path
from glob import glob

cli = argparse.ArgumentParser()
cli.add_argument("--profiledir", help="Firefox profile folder", default="")
cli.add_argument("--geckodriver", help="Path to geckodriver", default="")
cli.add_argument("--binary", help="Path to the Firefox binary. Only needed when geckodriver cannot "
                                  "find Firefox itself, which happens with portable builds and some "
                                  "non-default installs.", default="")
cli.add_argument("--login", help="Wait and allow user to login", default=False, action="store_true")
cli.add_argument("--skip-captchas", help="Do not stop when a page shows a captcha: report the test as blocked "
                                         "by a captcha and go on. By default the run waits for you to solve "
                                         "it in the browser.", default=False, action="store_true")
cli.add_argument("--tests", help="Path to JSON file containing tests", default="tests.json")
cli.add_argument("--sources", help="Sources to test, comma-separated; by default, test all", default="")
cli.add_argument("--fourcat", help="Base URL of a 4CAT server, e.g. http://localhost. Each platform's "
                                   "captured items are uploaded to it once that platform's tests finish, "
                                   "so that 4CAT is made to read every format the run captured. Requires "
                                   "being logged in to that server in the test browser.", default="")
cli.add_argument("--dump-dir", help="Folder to write each platform's captured items to as NDJSON. Byte for "
                                    "byte what an upload would send, so a dump can be uploaded by hand "
                                    "later.", default="")
cli.add_argument("--keep-open", help="Leave the browser running after the tests finish, to look at what was "
                                     "captured. The temporary profile is kept too.",
                 default=False, action="store_true")
args = cli.parse_args()

# find profile
# you can log into profiles and use that profile (e.g. `firefox -no-remote -profile ./blank_firefox_profile`)
profile_glob = {
    "Windows": "~/AppData/Roaming/Mozilla/Firefox/Profiles/*",
    "Darwin": "~/Library/Application Support/Firefox/Profiles/*",
}.get(system(), "~/.mozilla/firefox/*")

if args.profiledir:
    if not Path(args.profiledir).exists():
        print(f"Profile folder {args.profiledir} not found.")
        exit(1)

    profile_dir = args.profiledir

else:
    profiles = glob(expanduser(profile_glob))
    if len(profiles) == 0:
        print("No profile found. Pass one explicitly with --profiledir.")
        exit(1)

    if len(profiles) > 1:
        print("Multiple profiles found:")
        profiles = sorted(profiles, key=lambda d: os.stat(d).st_mtime, reverse=True)
        for profile in profiles:
            mtime = datetime.fromtimestamp(os.stat(profile).st_mtime)
            print(f"- ({mtime.strftime('%Y-%m-%d %H:%M:%S')}) {profile}")

        print("Choosing most recently used one (first in the list above)")
    else:
        print(f"Using profile {profiles[0]}")

    profile_dir = profiles[0]
    print("Use --profiledir to explicitly choose another directory to use\n")
    print("Copying profile to a temporary location...")

# copy important bits of profile to a temporary folder (so we don't mess with
# the original)
# .absolute() rather than .resolve(): before Python 3.10, resolve() on Windows
# hands back the relative path unchanged when the target does not exist yet,
# which is every first run.
profile_file = Path(".temp-profile").absolute()
if profile_file.exists():
    shutil.rmtree(profile_file)

# do not copy site storage, caches and extensions since these can mess things
# up and can be extremely large. Selenium sends the whole profile to geckodriver
# as one in-memory zip, so a large profile makes Firefox slow to start or fail
# to start at all. Firefox keeps its cache in cache2 and startupCache, inside
# the profile folder when the profile was opened directly with -profile.
# also do not copy signedInUser.json to not sync any changes we make to the
# profile, nor parent.lock, which a Firefox that has the profile open holds
# and Windows will not let anyone read
shutil.copytree(profile_dir, profile_file,
                ignore=lambda x, y: ["storage", "cache2", "startupCache", "extensions", "signedInUser.json",
                                     "parent.lock"])

with open(args.tests) as infile:
    tests = json.load(infile)

selected_tests = [f for f in args.sources.split(",") if f.strip()]
print("Tests found for platforms: {}".format(", ".join(tests.keys())))
if selected_tests:
    print(f"Tests to run: {', '.join(selected_tests)}")
else:
    print("Running all tests.")

# set up selenium with zeeschuimer loaded
print("Launching Firefox")
options = Options()
profile = webdriver.FirefoxProfile(str(profile_file))
profile.set_preference("security.fileuri.strict_origin_policy", False)
# Firefox gives each add-on a random internal UUID, which forms its
# moz-extension:// address. Assigning one in advance, under the add-on ID in
# the manifest, lets the interface be opened at a known address. The ID must
# match the manifest exactly, or Firefox ignores this and the interface never
# loads.
with open(Path("..", "manifest.json"), encoding="utf-8") as infile:
    zeeschuimer_id = json.load(infile)["browser_specific_settings"]["gecko"]["id"]
zeeschuimer_uuid = str(uuid.uuid4())
profile.set_preference(
    "extensions.webextensions.uuids",
    json.dumps({zeeschuimer_id: zeeschuimer_uuid}),
)
dump_dir = Path(args.dump_dir).resolve() if args.dump_dir else None
if dump_dir:
    dump_dir.mkdir(parents=True, exist_ok=True)
    # Exports are triggered from the extension, so Firefox must save them
    # without asking and without opening the downloads panel over the page.
    profile.set_preference("browser.download.folderList", 2)
    profile.set_preference("browser.download.dir", str(dump_dir))
    profile.set_preference("browser.download.useDownloadDir", True)
    profile.set_preference("browser.download.alwaysOpenPanel", False)
    profile.set_preference("browser.helperApps.neverAsk.saveToDisk",
                           "application/x-ndjson,application/json,text/plain,application/octet-stream")

profile.update_preferences()

options.profile = profile

# geckodriver normally locates Firefox by itself, but it cannot always do so -
# portable builds and some installs leave it unable to find a binary at all.
# Prefer an explicit --binary, otherwise fall back to the platform's usual
# install path if something is actually there.
firefox_binary = args.binary
if not firefox_binary:
    default_binaries = {
        "Windows": [
            "C:/Program Files/Mozilla Firefox/firefox.exe",
            "C:/Program Files (x86)/Mozilla Firefox/firefox.exe",
        ],
        "Darwin": ["/Applications/Firefox.app/Contents/MacOS/firefox"],
    }.get(system(), ["/usr/bin/firefox", "/usr/local/bin/firefox", "/snap/bin/firefox"])
    firefox_binary = next((path for path in default_binaries if Path(path).exists()), "")

if firefox_binary:
    print(f"Using Firefox binary {firefox_binary}")
    options.binary_location = firefox_binary

# Opening Zeeschuimer's interface below runs a script in Firefox's own browser
# code ("system access"). geckodriver is asked to allow that, but recent Firefox
# versions also require this variable in Firefox's environment, which Firefox
# inherits from geckodriver and geckodriver from this script.
os.environ.setdefault("MOZ_REMOTE_ALLOW_SYSTEM_ACCESS", "1")

service = Service(
    executable_path=args.geckodriver or None,
    service_args=["--allow-system-access"],
)

# Each start-up step below reports its own failure through startup_failed():
# which step, what Firefox or geckodriver said, and what Firefox has open at
# that point. A bare traceback from here says little, and would leave the
# browser running.
driver = None


def error_text(error):
    """The first line of an error's message, without Selenium's stack trace"""
    message = (getattr(error, "msg", None) or str(error)).strip()
    return message.splitlines()[0] if message else type(error).__name__


def program_version(command):
    """The first line a program prints for --version, or None"""
    try:
        result = subprocess.run([command, "--version"], capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.SubprocessError):
        return None
    output = (result.stdout or result.stderr).strip()
    return output.splitlines()[0] if output else None


def versions():
    """The Firefox and geckodriver versions in use, as one line"""
    if driver:
        firefox = f"Firefox {driver.capabilities.get('browserVersion', '?')}"
        geckodriver = f"geckodriver {driver.capabilities.get('moz:geckodriverVersion', '?')}"
    else:
        firefox = program_version(firefox_binary) if firefox_binary else None
        geckodriver = program_version(args.geckodriver or "geckodriver")
    return f"{firefox or 'Firefox version unknown'}, {geckodriver or 'geckodriver version unknown'}"


def browser_state():
    """What Firefox has open and where Zeeschuimer runs, as lines to print

    Read from Firefox's own browser code, which also sees the windows and tabs
    Selenium is not attached to.
    """
    if not driver:
        return []

    lines = []
    try:
        lines.append(f"Selenium is attached to a tab showing {driver.current_url}")
    except Exception as error:
        lines.append(f"Selenium is attached to no usable tab: {error_text(error)}")

    try:
        with driver.context(driver.CONTEXT_CHROME):
            state = driver.execute_script(
                """
                const windows = [];
                for (const browser_window of Services.wm.getEnumerator("navigator:browser")) {
                    windows.push(browser_window.gBrowser.tabs.map(tab => tab.linkedBrowser.currentURI.spec));
                }
                const zeeschuimer = WebExtensionPolicy.getByID(arguments[0]);
                return {
                    windows: windows,
                    zeeschuimer: zeeschuimer ? zeeschuimer.mozExtensionHostname : null,
                    addons: WebExtensionPolicy.getActiveExtensions()
                        .filter(policy => !policy.isPrivileged)
                        .map(policy => policy.id),
                };
                """,
                zeeschuimer_id,
            )
    except Exception as error:
        lines.append(f"Could not read Firefox's windows and add-ons: {error_text(error)}")
        return lines

    for number, tabs in enumerate(state["windows"], start=1):
        lines.append(f"Firefox window {number} has tabs: {', '.join(tabs)}")
    if state["zeeschuimer"] is None:
        lines.append(f"No add-on with Zeeschuimer's ID {zeeschuimer_id} is running. Add-ons that are: "
                     f"{', '.join(state['addons']) or 'none'}")
    elif state["zeeschuimer"] != zeeschuimer_uuid:
        lines.append(f"Zeeschuimer runs at moz-extension://{state['zeeschuimer']}/, not at the "
                     f"moz-extension://{zeeschuimer_uuid}/ this script assigned it")
    else:
        lines.append(f"Zeeschuimer runs at moz-extension://{zeeschuimer_uuid}/, as assigned")
    return lines


def startup_failed(step, error=None, causes=(), details=()):
    """Report a failed start-up step, close Firefox and stop"""
    print("")
    print(f"{colored('[⨯]', 'red', attrs=['bold'])} Start-up failed while {step}")
    if error is not None:
        print(f"    {type(error).__name__}: {error_text(error)}")
    for line in [versions(), *details, *browser_state()]:
        print(f"    {line}")
    if causes:
        print("    Possible causes:")
        for cause in causes:
            print(f"    - {cause}")

    if driver:
        try:
            driver.quit()
        except Exception as quit_error:
            print(f"Firefox did not shut down cleanly: {error_text(quit_error)}")
    shutil.rmtree(profile_file, ignore_errors=True)
    exit(1)


try:
    driver = webdriver.Firefox(service=service, options=options)
except Exception as error:
    message = str(error)
    if isinstance(error, selenium_exceptions.NoSuchDriverException):
        causes = ["geckodriver was not found. Pass its full path with --geckodriver, or put it on the PATH."]
    elif "Process unexpectedly closed" in message:
        causes = ["Firefox closed straight away, for example while installing an update. Start Firefox "
                  "normally once, let it finish, and try again."]
    elif "Connection aborted" in message or isinstance(error, ConnectionError):
        causes = ["geckodriver or Firefox crashed while connecting. Trying again sometimes works; if it "
                  "keeps happening, check that geckodriver supports this Firefox version (below)."]
    else:
        causes = []
    causes.append("Firefox and geckodriver are too far apart in version. Each geckodriver supports a range of "
                  "Firefox versions: https://firefox-source-docs.mozilla.org/testing/geckodriver/Support.html")
    startup_failed("starting Firefox through geckodriver", error, causes=causes)
print(versions())

# Load Zeeschuimer without development-only directories such as node_modules.
print("Installing Zeeschuimer")
try:
    with tempfile.TemporaryDirectory() as temporary_directory:
        addon_path = Path(temporary_directory, "zeeschuimer.xpi")
        package_addon(Path("..").resolve(), addon_path)
        driver.install_addon(str(addon_path), temporary=True)
except Exception as error:
    startup_failed("installing Zeeschuimer in Firefox", error, causes=[
        "The extension does not load in this Firefox version. Load it by hand from about:debugging in a "
        "normal Firefox to see Firefox's own error.",
    ])

# make it a bit more difficult to detec that we're using selenium
try:
    driver.execute_script(open("stealth.js").read())
except Exception as error:
    startup_failed("preparing the tab Selenium is attached to", error, causes=[
        "Firefox closed or replaced that tab while starting, for example to show its own pages after an "
        "update or to restore a previous session. The windows listed above show what it has open instead.",
    ])

# these are kind of arbitrary, but seem to work
driver.set_page_load_timeout(15)
driver.set_script_timeout(120)
driver.implicitly_wait(5)

# The test profile maps Zeeschuimer's manifest ID to this UUID before Firefox
# starts. Marionette blocks direct navigation to moz-extension URLs, so Firefox
# browser chrome performs the trusted navigation instead.
print("Opening the Zeeschuimer interface")
zeeschuimer_url = f"moz-extension://{zeeschuimer_uuid}/popup/interface.html"
try:
    with driver.context(driver.CONTEXT_CHROME):
        driver.execute_script(
            """
            const { BrowserWindowTracker } = ChromeUtils.importESModule(
                "resource:///modules/BrowserWindowTracker.sys.mjs"
            );
            const browser_window = BrowserWindowTracker.getTopWindow();
            browser_window.gBrowser.selectedBrowser.loadURI(Services.io.newURI(arguments[0]), {
                triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
            });
            """,
            zeeschuimer_url,
        )
except Exception as error:
    startup_failed("asking Firefox to open the Zeeschuimer interface", error, causes=[
        "Firefox refused access to its browser code (\"System access is required\"). This script sets "
        "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 for that unless the variable is already set, so check it is not "
        "set to something else. An older geckodriver may also not pass the access on.",
    ])

try:
    WebDriverWait(driver, 10).until(lambda current_driver: current_driver.current_url == zeeschuimer_url)
except selenium_exceptions.TimeoutException:
    startup_failed("waiting for the Zeeschuimer interface to open", details=[
        f"Expected it at {zeeschuimer_url}",
    ], causes=[
        "Zeeschuimer runs at another address than the one assigned to it. The line above about where "
        "Zeeschuimer runs says whether that is the case.",
        "Firefox opened the interface in another window or tab than the one Selenium is attached to. The "
        "windows listed above show where it went.",
    ])

try:
    WebDriverWait(driver, 10).until(
        lambda current_driver: current_driver.find_element(By.CSS_SELECTOR, "button.reset-all")
    )
except selenium_exceptions.TimeoutException:
    startup_failed("waiting for the Zeeschuimer interface to finish loading", causes=[
        "The interface page opened, but its 'Delete all items' button (button.reset-all) never appeared. "
        "Either the interface's scripts failed (open it in a normal Firefox and check the browser console), "
        "or the button was renamed in popup/interface.html.",
    ])

# open interface in first tab and open another one for the platform sites
driver.switch_to.new_window("tab")
handles = driver.window_handles

# Cases no longer run against an empty database, so an item that appears on
# more than one page of a platform has to be recorded each time for the
# per-case counts below to mean anything. That is what "Keep duplicates" does;
# a borrowed profile set to anything else would silently under-count. Drive the
# interface's own control rather than writing to storage directly, so the
# setting takes effect the same way it does for a user.
driver.switch_to.window(handles[0])
driver.execute_script("""
const select = document.querySelector('#duplicate-behavior');
if (select && select.value !== 'insert') {
    select.value = 'insert';
    select.dispatchEvent(new Event('change', {bubbles: true}));
}
""")

# An unset key means the background script's own default, which is 'insert'.
duplicate_behavior = driver.execute_async_script("""
const done = arguments[arguments.length - 1];
browser.storage.local.get('zs-duplicate-behavior')
    .then(values => done(values['zs-duplicate-behavior'] || 'insert'));
""")
if duplicate_behavior != "insert":
    startup_failed("setting duplicate handling to 'Keep duplicates'", details=[
        f"Duplicate handling is set to '{duplicate_behavior}' and could not be changed to 'insert'. Items "
        f"seen on more than one page of a platform would be dropped, making every count below too low.",
    ])

print("Running tests")

if args.login:
    input("Press Enter after you have logged in to the platforms you want to test")

# Check the 4CAT session before any tests run: finding out about an expired
# login after a platform's worth of browsing is a waste of everyone's time.
def ask(fallback=""):
    """Read a keypress-ish answer, falling back when there is no terminal.

    These tests are supervised, but they are also run from CI and from wrapper
    scripts where stdin is closed. Prompting there raises EOFError mid-run and
    loses everything captured so far, so an unattended run takes the fallback
    and carries on instead.
    """
    try:
        return input().strip().lower()
    except EOFError:
        print(f"  (nothing on stdin; continuing as if \"{fallback}\")")
        return fallback


uploads_enabled = bool(args.fourcat)
uploaded_datasets = []
if args.fourcat:
    print(f"Checking 4CAT at {args.fourcat}")
    driver.switch_to.window(handles[1])
    try:
        driver.get(args.fourcat)
    except selenium_exceptions.TimeoutException:
        print(f"  {colored('[⨯]', 'red', attrs=['bold'])} took too long to load")
    if "/login/" in driver.current_url:
        print("  not logged in. Log in in the browser window, then press Enter "
              "-- or [n] to run without uploading.")
        if ask(fallback="n") == "n":
            uploads_enabled = False
        else:
            driver.get(args.fourcat)
            if "/login/" in driver.current_url:
                print(f"  {colored('[⨯]', 'red', attrs=['bold'])} still not logged in; "
                      f"uploads are off for this run")
                uploads_enabled = False
    if uploads_enabled:
        print("  logged in")

print("")
passed = 0
failed = 0
warnings = 0
blocked = 0
start_time = time.time()


def captcha_shown(selector):
    """Whether an element matching the platform's captcha selector is visible on the page under test"""
    try:
        driver.switch_to.window(handles[1])
        return any(element.is_displayed() for element in driver.find_elements(By.CSS_SELECTOR, selector))
    except selenium_exceptions.WebDriverException:
        return False


def captcha_solved(selector, indent, wait):
    """
    Let the user solve a captcha the page shows

    Waits for Enter, then for the page to load what the captcha held back.
    Returns False if the captcha is still there, or if the run was started
    with --skip-captchas or without a terminal to wait on.
    """
    if args.skip_captchas:
        return False

    while captcha_shown(selector):
        print(colored(f"{indent} :: [⚠️] Captcha detected. Solve it in the browser, then press Enter "
                      f"(or type 'skip' and Enter to go on without solving it)", "yellow"))
        try:
            answer = input()
        except EOFError:
            print(f"{indent} :: nothing to read a reply from, so going on without solving it")
            return False
        if answer.strip().lower() == "skip":
            return False

    time.sleep(wait)
    return True

# Not every feed scrolls the document. Douyin keeps the page itself at exactly
# viewport height and scrolls an inner container instead, so window.scrollBy
# moves nothing there and every test for it reports no increase after scrolling.
# Scroll the document where the document is what scrolls, and otherwise the
# largest scrollable element on the page. Returns whether the scroll position
# actually changed, so a feed that loaded nothing more can be told apart from a
# scroll that never happened.
scroll_script = """
if (document.documentElement.scrollHeight > window.innerHeight + 50) {
    const before = window.scrollY;
    window.scrollBy(0, document.querySelector('html').scrollHeight);
    return window.scrollY !== before;
}

let target = null;
for (const element of document.querySelectorAll("div, main, section, ul")) {
    if (element.clientHeight < 200) continue;
    if (element.scrollHeight <= element.clientHeight + 100) continue;
    if (!/(auto|scroll)/.test(getComputedStyle(element).overflowY)) continue;
    const area = element.clientHeight * element.clientWidth;
    if (!target || area > target.clientHeight * target.clientWidth) target = element;
}
if (!target) return false;

const before = target.scrollTop;
target.scrollTop = target.scrollHeight;
return target.scrollTop !== before;
"""

def captured_so_far(platform):
    """How many items Zeeschuimer holds for a platform, read from its interface."""
    safename = platform.replace(".", "").replace("-", "")
    driver.switch_to.window(handles[0])
    return int(re.sub("[^0-9]", "", driver.execute_script(
        f"return document.querySelector('#stats-{safename} .num-items').innerText")))



def platform_indent(platform):
    return len(platform) * " " + " ::"


def export_platform(platform):
    """Save a platform's captured items via the interface's own NDJSON download."""
    indent = platform_indent(platform)
    already_there = set(dump_dir.glob("zeeschuimer-export-*.ndjson"))

    driver.switch_to.window(handles[0])
    clicked = driver.execute_script("""
        const button = document.querySelector(
            '.download-format[data-platform="' + arguments[0] + '"][data-format="ndjson"]');
        if (!button) { return false; }
        button.click();
        return true;
    """, platform)
    if not clicked:
        print(f"{indent} {colored('[⨯]', 'red', attrs=['bold'])} no NDJSON download offered for this platform")
        return None

    # A download in flight leaves a .part file next to its target.
    deadline = time.time() + 120
    while time.time() < deadline:
        arrived = set(dump_dir.glob("zeeschuimer-export-*.ndjson")) - already_there
        if arrived and not list(dump_dir.glob("*.part")):
            export = arrived.pop()
            print(f"{indent} exported {export.name} ({export.stat().st_size:,} bytes)")
            return export
        time.sleep(0.5)

    print(f"{indent} {colored('[⨯]', 'red', attrs=['bold'])} export did not finish in time")
    return None


# What the interface writes into #upload-status when an upload does not work.
# Order matters: the generic "during upload" wording also appears inside the
# more specific messages.
UPLOAD_FAILURES = [
    ("not logged in", "You are not logged in to this 4CAT server"),
    ("not logged in", "Could not log in to 4CAT server"),
    ("refused, too soon after the previous upload", "too soon after previous one"),
    ("platform not accepted by this 4CAT", "does not accept"),
    ("could not connect", "Could not connect to 4CAT server"),
    ("malformed response", "malformed response from 4CAT server"),
    ("4CAT could not read the data", "Processor error"),
    ("upload error", "during upload"),
]


def upload_platform(platform):
    """
    Upload whatever Zeeschuimer currently holds for a platform.

    Drives the same button a user would, so the request carries the extension's
    own headers and session. Returns the dataset URL, or ("error", label, text).
    """
    driver.switch_to.window(handles[0])
    driver.execute_script("""
        const field = document.querySelector('#fourcat-url');
        if (field && field.value !== arguments[0]) {
            field.value = arguments[0];
            field.dispatchEvent(new KeyboardEvent('keyup', {bubbles: true}));
        }
    """, args.fourcat)

    # The button is enabled by the stats poller once a URL is stored, so it is
    # briefly still disabled after the field is filled in.
    button = '.upload-to-4cat[data-platform="' + platform + '"]'
    try:
        WebDriverWait(driver, 15).until(lambda current_driver: current_driver.execute_script(
            "const b = document.querySelector(arguments[0]); return !!b && !b.hasAttribute('disabled');",
            button))
    except selenium_exceptions.TimeoutException:
        return ("error", "upload button never became available",
                "Zeeschuimer may hold no items for this platform")

    driver.execute_script("document.querySelector(arguments[0]).click();", button)

    deadline = time.time() + 600
    reported = None
    while time.time() < deadline:
        state = driver.execute_script("""
            const status = document.getElementById('upload-status');
            if (!status) return {text: '', url: null};
            const link = status.querySelector('a[href]');
            // While uploading, the status area also holds a Cancel button; its
            // label is a control, not part of the message.
            const text = [...status.childNodes]
                .filter(node => !(node.nodeType === Node.ELEMENT_NODE && node.tagName === 'BUTTON'))
                .map(node => node.textContent)
                .join(' ');
            return {text: text, url: link ? link.href : null};
        """)
        if state["url"]:
            return state["url"]
        for label, needle in UPLOAD_FAILURES:
            if needle in state["text"]:
                return ("error", label, " ".join(state["text"].split()))

        # Importing takes as long as it takes, and 4CAT names the stage it is
        # on. Echo each new stage so a long wait shows its progress instead of
        # looking like a hung script.
        progress = " ".join(state["text"].split())
        if progress and progress != reported:
            print(f"{platform_indent(platform)} 4CAT: {progress}")
            reported = progress
        time.sleep(1)

    return ("error", "timed out",
            f"4CAT did not finish processing within 600 seconds; last reported: {reported or 'nothing'}")


def upload_platform_supervised(platform):
    """
    Upload, and let the tester deal with anything they can fix.

    Sessions expire and 4CAT rate-limits consecutive uploads; both are cleared
    by a human rather than by retrying harder. Returns the dataset URL, or None
    if this platform was skipped.
    """
    global uploads_enabled
    indent = platform_indent(platform)

    while True:
        outcome = upload_platform(platform)
        if not isinstance(outcome, tuple):
            print(f"{indent} uploaded to {outcome}")
            return outcome

        _, label, message = outcome
        print(f"{indent} {colored('[!]', 'yellow', attrs=['bold'])} 4CAT upload failed: {label}")
        print(f"{indent}     {message}")

        # 4CAT not having the data source enabled is not something the tester
        # can clear from the browser, and it is the most interesting thing this
        # whole step can report, so let it stand rather than prompting.
        if label == "platform not accepted by this 4CAT":
            return None

        print(f"{indent}     [Enter] retry   [s] skip this platform   [n] stop uploading")
        choice = ask(fallback="n")
        if choice == "s":
            return None
        if choice == "n":
            uploads_enabled = False
            return None


hr = "=" * (shutil.get_terminal_size().columns - 5)

try:
    for platform, testcases in tests.items():
        if selected_tests and platform not in selected_tests:
            print(hr)
            print(f"{platform} :: skipping")
            continue

        start_time = time.time()
        # enable data source in zeeschuimer:
        driver.switch_to.window(handles[0])

        # wait for the actual buttons to be present in the Zeeschuimer interface
        toggle_selector = "#zs-enabled-" + platform.replace(".", "\\.")
        try:
            WebDriverWait(driver, 15).until(
                lambda current_driver: current_driver.execute_script(
                    "return !!document.querySelector(arguments[0]);", toggle_selector))
        except selenium_exceptions.TimeoutException:
            print(hr)
            print(f"{platform} :: {colored('[⨯]', 'red', attrs=['bold'])} no toggle found in the Zeeschuimer "
                  f"interface ({toggle_selector}); is the module registered under this id? Skipping.")
            continue

        # disable all
        driver.execute_script(
            "document.querySelectorAll('.toggle-switch input').forEach((e) => { if(e.checked) { e.click() }; });")
        # enable current platform
        driver.execute_script(
            "document.querySelectorAll(arguments[0]).forEach((e) => { if(!e.checked) { e.click(); }});",
            toggle_selector)

        # Confirm capture is actually on. Without this the tests below would run
        # against a disabled module and report zeroes that mean nothing.
        if not driver.execute_script("return !!document.querySelector(arguments[0])?.checked;", toggle_selector):
            print(hr)
            print(f"{platform} :: {colored('[⨯]', 'red', attrs=['bold'])} could not enable capture in "
                  f"Zeeschuimer; skipping (results would be meaningless)")
            continue

        print(hr)

        # One dataset per platform: clear here rather than between cases, so that
        # everything a platform captured can be exported or uploaded in one go.
        driver.execute_script("document.querySelector('button.reset-all').click();")

        for testcase, urls in testcases.items():
            for url, settings in urls.items():
                print(f"{platform} :: {testcase} :: {url}")
                indent = len(platform) * " " + " ::"

                items_before = captured_so_far(platform)

                # load relevant platform page in other tab
                driver.switch_to.window(handles[1])
                try:
                    driver.get(url)
                    time.sleep(settings.get("wait", 5))
                except selenium_exceptions.TimeoutException:
                    # Page may contain data already, but note timeout
                    print(f"{indent} {colored('[⨯]', 'yellow', attrs=['bold'])} page took longer than timeout to load")

                # A captcha holds back what the page would load until it is
                # solved. Some appear only a few seconds after the page has
                # loaded, which the wait above allows for.
                captcha_selector = settings.get("captcha-selector")
                if captcha_selector and captcha_shown(captcha_selector) \
                        and not captcha_solved(captcha_selector, indent, settings.get("wait", 5)):
                    num_items = captured_so_far(platform) - items_before
                    print(f"{indent} {str.rjust(str(num_items), 4, ' ')} items :: "
                          + colored("[⚠]", "yellow", attrs=["bold"]) + " blocked by a captcha that was not solved")
                    blocked += 1
                    continue

                # ranges are expressed as tuples/lists (inclusive)
                # if it's not a range, make it one anyway
                expected = [settings["expected"], settings["expected"]] if type(settings["expected"]) is not list else settings["expected"]
                nice_expected = f"between {expected[0]:,} and {expected[1]:,}" if expected[0] != expected[1] else str(expected[0])

                # what this page added, rather than what the database holds
                num_items = captured_so_far(platform) - items_before

                num_after_scroll = 0
                scrolled = False
                try_scrolling = settings.get("more-after-scroll", False)
                if try_scrolling:
                    # scroll and check if more items are loaded
                    driver.switch_to.window(handles[1])
                    for pause in (0.5, 0.5, settings.get("wait", 5) - 1):
                        scrolled = driver.execute_script(scroll_script) or scrolled
                        time.sleep(pause)

                    num_after_scroll = captured_so_far(platform) - items_before

                    # scrolling can bring up a captcha too
                    if captcha_selector and captcha_shown(captcha_selector):
                        if captcha_solved(captcha_selector, indent, settings.get("wait", 5)):
                            num_after_scroll = captured_so_far(platform) - items_before
                        else:
                            print(f"{indent} {str.rjust(str(num_items), 4, ' ')} items :: "
                                  f" {str.rjust(str(num_after_scroll), 4, ' ')} after scroll :: "
                                  + colored("[⚠]", "yellow", attrs=["bold"])
                                  + " scrolling brought up a captcha that was not solved")
                            blocked += 1
                            continue

                msg =f"{indent} {str.rjust(str(num_items), 4, ' ')} items :: "
                if try_scrolling:
                    msg += f" {str.rjust(str(num_after_scroll), 4, ' ')} after scroll :: "
                    if not scrolled and num_after_scroll == num_items:
                        msg += colored("[⋯]", "yellow", attrs=["bold"]) + f" nothing on the page scrolled, so scrolling was not tested"
                        warnings += 1
                    elif num_items >= expected[0] and num_items <= expected[1] and num_after_scroll > num_items:
                        msg += colored("[✓]", "green", attrs=["bold"]) + " as expected"
                        passed += 1
                    elif expected[0] > num_items and num_after_scroll > num_items:
                        msg += colored("[⋯]", "yellow", attrs=["bold"]) + f" expected {nice_expected}, get fewer, but more after scrolling"
                        warnings += 1
                    elif num_items > expected[1] and num_after_scroll > num_items:
                        msg += colored("[⋯]", "yellow", attrs=["bold"]) + f" expected {nice_expected}, get more, but more after scrolling"
                        warnings += 1
                    elif num_items >= expected[0] and num_items <= expected[1] and num_after_scroll == num_items:
                        msg += colored("[⋯]", "yellow", attrs=["bold"]) + f" as expected, but no increase after scrolling"
                        warnings += 1
                    else:
                        msg += colored("[⨯]", "red", attrs=["bold"]) + f" expected more after scroll, but no increase"
                        failed += 1
                else:
                    msg += f"      no scrolling :: "
                    if num_items >= expected[0] and num_items <= expected[1]:
                        msg += colored("[✓]", "green", attrs=["bold"]) + " as expected"
                        passed += 1
                    elif num_items > expected[1]:
                        msg += colored("[⋯]", "yellow", attrs=["bold"]) + f" expected {nice_expected}, but got more"
                        warnings += 1
                    else:
                        msg += colored("[⨯]", "red", attrs=["bold"]) + f" expected {nice_expected}, but got fewer"
                        failed += 1

                print(msg)

        # Everything this platform captured, as one dataset. Uploading a run that
        # went badly is the point rather than a mistake: a capture 4CAT cannot read
        # is exactly what this is meant to surface.
        captured = captured_so_far(platform)
        if not captured:
            if dump_dir or uploads_enabled:
                print(f"{platform_indent(platform)} nothing captured, so nothing to export or upload")
        else:
            if dump_dir:
                export_platform(platform)
            if uploads_enabled:
                dataset_url = upload_platform_supervised(platform)
                if dataset_url:
                    uploaded_datasets.append((platform, captured, dataset_url))

except KeyboardInterrupt:
    print("")
    print(hr)
    print("Interrupted. Reporting what ran before that.")
finally:
    # Without this a run that times out or is interrupted leaves a browser
    # and a copied profile behind.
    if args.keep_open:
        # geckodriver takes the browser down with it when this process ends, so
        # keeping the window usable means not ending yet.
        print(hr)
        print(f"Browser left open with everything this run captured. Its profile is at {profile_file}")
        try:
            input("Press Enter to close it and delete the profile.")
        except EOFError:
            # nothing on stdin to wait for; close as usual
            pass
    try:
        driver.quit()
    except Exception as error:
        print(f"Browser did not shut down cleanly: {error}")
    shutil.rmtree(profile_file, ignore_errors=True)

print(hr)
print(f"{sum([passed, failed, warnings, blocked]):,} tests completed.")
print(f"Tests took {time.time() - start_time:.2f} seconds")
print("- " + colored(f"[✓] {passed:,}", "green", attrs=["bold"]) + " passed")
print("- " + colored(f"[⋯] {warnings:,}", "yellow", attrs=["bold"]) + " warnings (more items than expected, or unexpected result after scrolling)")
print("- " + colored(f"[⨯] {failed:,}", "red", attrs=["bold"]) + " failures (fewer items than expected)")
if blocked:
    print("- " + colored(f"[⚠] {blocked:,}", "yellow", attrs=["bold"]) + " blocked by a captcha that was not solved")

if uploaded_datasets:
    print("")
    print("4CAT datasets")
    for uploaded_platform, item_count, dataset_url in uploaded_datasets:
        print(f"  {uploaded_platform:<16} {dataset_url:<50} {item_count:,} items")
    keys = [dataset_url.rstrip("/").split("/")[-1] for _, _, dataset_url in uploaded_datasets]
    print("")
    print(f"FOURCAT_DATASETS={','.join(keys)}")