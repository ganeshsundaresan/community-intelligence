-- Near-live monitoring: refresh every enabled source once a minute.
UPDATE "sources" SET "frequency_minutes" = 1 WHERE "frequency_minutes" > 1;
