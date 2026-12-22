# Finequs internship · Smart call list

A single-caller Flask app for a fictional loan queue. No calls are placed. This is an independent student demo.

## Start locally

Use Python 3.10 or later. Open a terminal in the extracted folder containing app.py. On Windows PowerShell, run the following commands. Copy the example only for a fresh setup. Keep an existing private .env separate when updating the project.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
python -c "import secrets; print(secrets.token_hex(32))"
```

Edit .env locally, then start the server with `.\.venv\Scripts\python.exe app.py`. On macOS or Linux, use `python3 -m venv .venv`, `cp .env.example .env` and `.venv/bin/python` for the remaining Python commands. Visit http://127.0.0.1:5000 and enter your private PIN. Restart the server after configuration changes.

| Variable | Value |
| --- | --- |
| APP_PIN | Choose a private PIN. Blank and example values are rejected. |
| SECRET_KEY | Paste the random output from the command above. |
| GEMINI_API_KEY | Use a private key from Google AI Studio for live suggestions. Leave blank for mock mode. |
| GEMINI_MODEL | gemini-3.5-flash-lite, or a compatible model available to your project. |
| MOCK_AI | 0 for live calls. 1 for a clearly labelled offline preview when access is blocked. |
| SIMULATE_AI_FAILURE | 0 normally. 1 forces an error even in mock mode. |
| DATABASE_PATH | smartcall.db by default. The parent directory must exist and be writable. |
| COOKIE_SECURE | 0 on local HTTP. Set to 1 for a hosted HTTPS demo. |

Keep credentials out of Git, screenshots and videos. The project seeds 30 masked fictional leads on the first run. Use synthetic notes only. To start a separate demo, choose a different database filename. When upgrading, make a backup, point DATABASE_PATH to your existing database and install the updated requirements.

## Architecture and decisions

```text
Browser  ── PIN / session + CSRF ──>  Flask  ──>  SQLite leads and calls
                                       │
                        only on Suggest with Gemini
                                       ↓
                              Gemini → validated draft
                                       ↓
                           caller reviews, edits and saves
```

The server sorts active leads by overdue appointments, callbacks later today, unscheduled hot, warm, cold or unclassified leads, then later dates. Ties use the earliest follow-up and then the lowest ID. Dates are India local time. An appointment due in the current minute enters the overdue group. Each row shows a reason. Refresh to recalculate as time passes. Opt-outs stay hidden by default. The checkbox shows them for read-only history. The server rejects further call logs for those leads.

The call history timeline is the optional improvement. A transaction appends the reviewed record and updates the lead together. The previous overdue time is visible in the queue and is never automatically reused as a new appointment. A callback needs a date and time. The user can enter a past time for a demonstration.

Gemini receives the typed notes and time context on request. It returns a one-line summary, interest, action and follow-up. Unknown values are nullable. Unsupported or malformed responses go to manual entry. Review any suggestions for factual accuracy. The browser keeps the draft in memory if assistance fails, but a reload can discard unsaved notes. The labelled offline mock echoes a snippet and recognizes a few explicit phrases. It does not infer dates or call Gemini.

## Verification and demo

Run `python -m unittest discover -s tests -v` with project dependencies installed in the active environment. The suite uses isolated SQLite files and an offline Gemini transport.

1. Open the first overdue lead. Check the masked phone, loan amount, source, status and previous callback time.
2. Select Answered, type “Warm lead. Please call me tomorrow at 10 AM.” and request a suggestion. Edit the summary or interest, enter the follow-up and save. Refresh, search for the same name and inspect Call history.
3. Choose a different lead, save Not interested, then show opted-out leads and verify that logging is disabled.
4. Restart with SIMULATE_AI_FAILURE=1. Enter notes, request a suggestion and save manually after the warning. Check the notes in history. Restore the flag to 0 afterwards.

## Review and deployment

The verified package was exercised locally at five viewport widths. The real Gemini SDK was tested with simulated HTTP responses. No private live API key was configured in the test environment. Live access, quota and model availability still need a check in the intended account. If using the mock for submission, document the actual access restriction.

For a Linux HTTPS host use `gunicorn app:app` with private environment variables, a persistent writable database location and COOKIE_SECURE=1. SQLite keeps setup simple for one caller. Before wider deployment add login throttling, draft recovery and backups. Share a live URL and PIN privately with reviewers, or local instructions and a short walkthrough video if hosting is blocked. Include the GitHub repository with reviewer access.

## AI and assets

ChatGPT generated and revised the Flask code, frontend, tests and documentation. The login illustration was created with OpenAI image generation. Antigravity was used to launch and preview the local project. The [Finequs website](https://www.finequs.com/) informed the palette, fonts and button shape. The project bundles Abhaya Libre and Roboto via Fontsource and Lucide icons with licenses under static/fonts and static/icons.
