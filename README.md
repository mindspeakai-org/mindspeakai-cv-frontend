# Dashboard

The web app for a project that learns **what** people are doing and **how each person does it**,
such as the way they comb their hair, and then recognises it live from a camera. It can even notice
when one person imitates another.

This repository is what people see: they record clips here, review them, train the model and try it
live. It does no recognition itself.

| Repository | Role |
|---|---|
| [mindspeakai-cv-demo](https://github.com/mindspeakai-org/mindspeakai-cv-demo) | **Start here.** Explains the project and runs everything together |
| mindspeakai-cv-frontend | This one |
| [mindspeakai-cv-backend](https://github.com/mindspeakai-org/mindspeakai-cv-backend) | The API this talks to |
| [mindspeakai-cv-pipeline](https://github.com/mindspeakai-org/mindspeakai-cv-pipeline) | The computer vision behind it |

## Run it

The easiest way is `./start.sh` in the main repository, which starts the backend too.

To run only the dashboard you need [Node.js](https://nodejs.org) 20.9 or newer,
[pnpm](https://pnpm.io), and the backend already running on http://127.0.0.1:8000:

```sh
pnpm install
pnpm dev        # http://localhost:3000
```

Use `localhost`: browsers only allow the camera there or over HTTPS.

| Setting | Meaning |
|---|---|
| `NEXT_PUBLIC_API_URL` | The backend's address, read when building. Default `http://127.0.0.1:8000` |
| `PHONE_BUILD=1` | Build plain files for `phone.sh` |

## Pages

| Page | What it does |
|---|---|
| Overview | Usable clips and sessions per person and activity |
| People | Add people with consent, enrol their face from several sides, add to it or remove it, see what is remembered of them, delete them and all their data |
| Activities | Add things to recognise, and background clips |
| Record | Countdown, record several takes, upload and check each one. Can also record someone copying another person, for testing |
| Clips | Replay with landmarks, choose which clips to use, and mark which part of one shows the activity |
| Train | Train on the used clips and see how well it does on held-out ones, for activities and personal styles. Switch a taught model on for the Monitor page, off, or back to the one before |
| Live | Recognise the person, the activity, whose style it is, and when someone is copying another person. Frames are not saved |
| Monitor | Find people, household objects and pets with a camera or a video file, and see how fast it goes. Follows each person, tells their posture and what they do, such as picking up, holding or appearing to drink, with the reasons and also when the thing itself isn't found. **How activities are recognised** shows what each way of recognising makes of them and switches it on or off. Puts names to them by face or by you, shows who is present and who came and went, and keeps a history and daily totals you can correct or delete. Needs no training. Frames are not saved |
| Object Inspector | Hold objects up to a camera, or choose a video or photo, and see what was detected, where, how surely, and why it was shown or left out. Has a guided test, and keeps what you say was right or wrong, without pictures |
| Join | Where an invite link leads. Only used on the internet |
| Pair | Where a phone enters its code. Only used with `./start.sh --phone` |

## Finding your way around

| Path | What's there |
|---|---|
| `src/app/` | One folder per page |
| `src/components/` | Shared pieces, such as the camera view, clip player and buttons |
| `src/components/gate.tsx` | Decides who sees which page |
| `src/lib/api.ts` | Every call to the backend, and the shape of its replies |
| `src/lib/recorder.ts` | Countdown sounds and recording a take |
| `src/lib/use-live.ts` | Sends camera frames for live recognition |
| `src/lib/use-monitor.ts`, `src/lib/scene.ts` | Sends frames for monitoring, and the shape of what comes back |
| `src/lib/actions.ts` | Words for what people do with things, and for those things |
| `src/lib/human.ts`, `src/app/monitor/` | Words, colours and places for people followed, and the Monitor page's panels |
| `src/app/monitor/ways.tsx` | **How activities are recognised**: switches, costs, and what each way makes of each person |
| `src/lib/inspector.ts`, `src/app/objects/` | What the Object Inspector makes of an answer, and its panels |
| `src/components/watch-controls.tsx`, `src/components/file-view.tsx` | Start, pause and stop, the status line, and a chosen video or photo: for Monitor and the Object Inspector |
| `src/app/train/activities.tsx` | The versions taught for the Monitor page |
| `src/components/detection-overlay.tsx` | Draws detected boxes over the picture |

Before committing, run the tests and check both kinds of build:

```sh
pnpm lint
pnpm exec tsc --noEmit
pnpm test
pnpm test:browser          # first time: pnpm exec playwright install chromium
pnpm build
PHONE_BUILD=1 NEXT_PUBLIC_API_URL=/api pnpm build
```

Browser tests require FFmpeg on your PATH to generate a three-second test video locally.

`pnpm test` checks the logic in `src/lib/` with Node's own test runner. `pnpm test:browser` builds
the dashboard and drives the Monitor, People, Clips, Train and Collect pages in Chromium with a fake camera and a fake backend, in
`e2e/`, so it needs neither.

This uses a recent Next.js that differs from older guides; read `AGENTS.md` before changing it.

**Never mirror recordings.** The preview is mirrored on screen, like a mirror, but the recorded video
is not. Which hand someone uses is part of their style.

## On a phone

`./start.sh --phone` in the main repository builds the dashboard as plain files, into `out/`, and
the backend serves them over HTTPS at the same address as the API. `cacheComponents` is off in that build because
static export doesn't support it.

## On the internet

Set `NEXT_PUBLIC_API_URL` when building. People arrive through a one-time link to the Join page, and
contributors see only Overview, Your data, Record and Clips. Hiding pages is for convenience: the
backend is what enforces it. The main repository's README has the full steps.
