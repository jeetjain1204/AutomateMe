# AutomateMe

AutomateMe turns a plain-English description of repeated work into an n8n workflow you can copy or download as JSON.

You describe the task, the app asks follow-up questions if something important is missing, and then it builds a workflow draft with:

- a short summary
- the workflow steps
- setup notes
- warnings
- importable n8n JSON

## What this project does

This app is for people who know what they want to automate, but do not want to build an n8n workflow from scratch.

Example:

> "Every morning I check Gmail for invoices, add them to Google Sheets, and send Slack if anything is missing."

AutomateMe turns that into a draft workflow you can review and import into n8n.

## How it works

1. You fill in a short form on the home page.
2. The app sends your request to the workflow generator API.
3. The AI either asks up to 3 useful follow-up questions or returns a finished workflow draft.
4. The app checks the workflow shape and compares it against the local n8n node catalog before showing the result.

## Built with

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS 4
- Vitest
- OpenRouter for AI generation
- `n8n-nodes-base` for the local n8n node catalog

## Before you start

You need:

- Node.js 20.9 or newer
- an OpenRouter API key
- an OpenRouter model ID

## Setup

1. Install dependencies:

```bash
npm install
```

2. Create a local env file:

```bash
copy .env.example .env.local
```

3. Add your values to `.env.local`:

```env
OPENROUTER_API_KEY=your_key_here
AI_MODEL=your_model_here
```

Optional:

```env
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

## Run the app

Start the dev server:

```bash
npm run dev
```

Then open `http://localhost:3000`.

## Scripts

```bash
npm run dev
```

Starts the app in development mode.

```bash
npm run build
```

Builds the app for production.

```bash
npm run start
```

Runs the production build.

```bash
npm run lint
```

Checks the code with ESLint.

```bash
npm run typecheck
```

Checks TypeScript types.

```bash
npm run test
```

Runs the unit tests.

## API routes

`POST /api/workflows/generate`

Creates a workflow draft from the user's description. This route also handles follow-up questions when the first request is missing key details.

`GET /api/n8n/catalog`

Returns the local n8n catalog. You can call it with no query to get a sample, or add `?q=...` to search for matching nodes.

## Project layout

`app/`

Pages and API routes.

`components/`

UI components, including the main workflow generator screen.

`lib/`

Prompt building, model response parsing, n8n catalog loading, and workflow validation.

`public/`

Static files.

## Tests

The current tests cover:

- prompt building
- model response parsing
- n8n catalog selection and validation
- basic workflow JSON validation

## Important note

The generated workflow is a starting point, not a promise that everything is fully configured.

You still need to:

- review the logic
- connect real credentials in n8n
- test the workflow with real data
- confirm that each app node matches your account setup
