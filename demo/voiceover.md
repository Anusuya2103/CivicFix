# CivicFix Voiceover (2:45)

Use the timestamps as edit points. The captions are also burned into the screen recording. Keep pauses where the real tool panel is waiting; trim silence only if the total remains below three minutes.

| Time | Voiceover |
| --- | --- |
| 0:00–0:20 | A civic problem can reach the wrong office, or go without an update. Residents need a simple way to report an issue and follow what happens next. |
| 0:20–0:35 | CivicFix turns one neighbourhood report into a complaint you can review and track. |
| 0:35–1:35 | I’m reporting a pothole near a school in English and Tamil. I attach a synthetic demo image and set my location. The vision model examines the photo and reports the issue type, severity, and any visible hazard. The agent panel shows those results, then checks the location, finds the Roads team and its response target, checks for duplicates, scores priority, and prepares the letter. |
| 1:35–1:55 | I can review both language versions and edit before filing. I approve the submission, and the mock portal returns a ticket ID. |
| 1:55–2:20 | I report the same issue again. The duplicate check finds the open ticket, so my report is added as a community upvote instead of creating a second complaint. |
| 2:20–2:40 | I simulate seven days. The service target is now overdue, but CivicFix waits for my approval. I approve escalation, and the ticket timeline records it. |
| 2:40–2:45 | FastAPI, React, SQLite. The department portal is mocked. |

## Add recorded voice

Record `voiceover.wav` and place it in `demo/output/`. Mux it into the exported video with:

```bash
ffmpeg -i demo/output/civicfix-demo.mp4 -i demo/output/voiceover.wav -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k -shortest demo/output/civicfix-demo-voiced.mp4
```