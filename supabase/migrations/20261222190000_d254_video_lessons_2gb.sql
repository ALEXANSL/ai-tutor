-- D-254 (Alex 2026-12-22): an 8-minute episode from Pictory is 537 MB. The project's global limit is already 2 GB.
update storage.buckets set file_size_limit = 2147483648 where id = 'video_lessons';
