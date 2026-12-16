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
| People | Add people with consent, delete them and all their data |
| Activities | Add things to recognise, and background clips |
| Record | Countdown, record N takes, upload and check each one |
| Clips | Replay with landmarks, choose which clips to use |
| Train | Train on the used clips and see how well it does on held-out ones |
| Live | Recognise activities from the camera. Frames are not saved |

The camera preview is mirrored on screen, but recordings are not. Keep it that way: which hand
someone uses is part of their style.
