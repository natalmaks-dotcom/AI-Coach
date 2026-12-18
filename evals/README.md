# Golden set (eval scenarios)

Your Excel golden set lives here as a **CSV** that the app loads automatically.

## Use your Excel file

1. Open your Excel golden set.
2. **File → Save As → CSV UTF-8** (Comma delimited).
3. Replace this file in the project:

   `public/evals/golden-set-v1.csv`

4. Restart or refresh the app (`npm run dev`).

## Required columns (header row)

| Column | Description |
|--------|-------------|
| `id` | Unique id, e.g. `stuck_01` |
| `title` | Short label (shown in UI) |
| `user_message` | Exact text sent to the coach |
| `expected_example` | Reference answer (for you; not exact-matched) |
| `expect_one_question` | `true` / `false` |
| `expect_action_step` | `true` / `false` (looks for “Next step:” etc.) |
| `expected_must_include` | Comma-separated phrases that must appear |
| `expected_must_not_include` | Comma-separated phrases that must not appear |

If a field contains commas, wrap it in double quotes in Excel when exporting.

## Run in the app

1. Start Ollama + `npm run dev`.
2. Toggle developer tools: **Ctrl+Shift+O** or **Option+Shift+O**.
3. Open **Golden set** in the sidebar.
4. Click **Run golden set**.

Results are also written to Observability traces (tagged in the user text as `[golden-set:id]`).
