# IDrive e2 — bucket CORS rule (one-time, dashboard)

The attachment bucket `mitigo-attachments` on IDrive e2 is written to **straight
from the browser** (presigned PUT) and read **straight from the browser**
(presigned GET). IDrive e2 refuses those cross-origin calls until the bucket
has a CORS rule, so browsers block uploads and downloads with a CORS error even
though the server side is fine.

Dashboard: **IDrive e2 → Buckets → `mitigo-attachments` → CORS** (us-west-4).

## Rule

| Field           | Value                                                                            |
| --------------- | -------------------------------------------------------------------------------- |
| Allowed origins | `https://mitigo.vercel.app` (your production domain) and `http://localhost:5173` |
| Methods         | `GET`, `PUT`, `HEAD`, `DELETE`                                                   |
| Allowed headers | `*`                                                                              |
| Exposed headers | `ETag`, `Content-Length`                                                         |
| Max age         | `3600`                                                                           |

JSON form, if the console asks for it:

```json
[
  {
    "AllowedOrigins": ["https://mitigo.vercel.app", "http://localhost:5173"],
    "AllowedMethods": ["GET", "PUT", "HEAD", "DELETE"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag", "Content-Length"],
    "MaxAgeSeconds": 3600
  }
]
```

Replace `https://mitigo.vercel.app` with the real production origin if it has a
custom domain — the same value that is in the B2 CORS rule.

## After saving

1. The five Vercel vars are already set for Production and Preview:
   `IDRIVE_E2_ACCESS_KEY_ID`, `IDRIVE_E2_SECRET_ACCESS_KEY`,
   `IDRIVE_E2_BUCKET=mitigo-attachments`,
   `IDRIVE_E2_ENDPOINT=https://s3.us-west-4.idrivee2.com`,
   `IDRIVE_E2_REGION=us-west-4`.
2. Redeploy so the running deployment picks them up (or just push — the next
   deploy reads them).
3. Check `GET /api/public/health` → `"stack": ["b2", "tigris", "idrive"]` and
   the driver ceiling line; `MITIGO_STORAGE_DRIVER` stays `b2`, so idrive is the
   overflow after Tigris fills.
4. Upload a small file to a report and confirm it lands in the e2 bucket
   (Console → Objects).
