# frontend

Dashboard for recording activities and reviewing the takes.

```sh
pnpm install
pnpm dev        # http://localhost:3000
```

Needs the `backend` repo running on http://127.0.0.1:8000 (change with `NEXT_PUBLIC_API_URL`).

| Page | What it does |
|---|---|
| Overview | Usable clips and sessions per person and activity |
| People | Add people with consent, enrol their face, delete them and all their data |
| Activities | Add things to recognise, and background clips |
| Record | Countdown, record N takes, upload and check each one. Can also record someone copying another person, for testing |
| Clips | Replay with landmarks, choose which clips to use |
| Train | Train on the used clips and see how well it does on held-out ones, for activities and personal styles |
| Live | Recognise the person, the activity, whose style it is, and when someone is copying another person. Frames are not saved |

The camera preview is mirrored on screen, but recordings are not. Keep it that way: which hand
someone uses is part of their style.

## On the internet

Set `NEXT_PUBLIC_API_URL` when building. People arrive through a one-time link to the Join page, and
contributors see only Overview, Your data, Record and Clips. Hiding pages is for convenience: the
backend is what enforces it.

## On a phone

`phone.sh` in the root folder builds the dashboard as plain files (`PHONE_BUILD=1`, into `out/`) and
the backend serves them over HTTPS, at the same address as the API. The Pair page is only used there.
`cacheComponents` is off in that build because static export doesn't support it, so check both
builds after changing pages.
