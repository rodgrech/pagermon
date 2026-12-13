BEGIN;
UPDATE options
SET value = to_json('https://alerts.vk2gre.au'::text)::text
WHERE key = 'centralManagementURL' AND value = '""';
COMMIT;
