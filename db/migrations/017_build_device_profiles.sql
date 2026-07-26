-- Normalize technical profile IDs to product/device profile IDs.
UPDATE build_history SET profile_id = 'cloudmax' WHERE profile_id = 'ac6321-bd19';
UPDATE download_history SET profile_id = 'cloudmax' WHERE profile_id = 'ac6321-bd19';
UPDATE firmware_artifacts SET profile_id = 'cloudmax' WHERE profile_id = 'ac6321-bd19';

UPDATE build_history SET profile_id = 'mini-select' WHERE profile_id = 'br1003';
UPDATE download_history SET profile_id = 'mini-select' WHERE profile_id = 'br1003';
UPDATE firmware_artifacts SET profile_id = 'mini-select' WHERE profile_id = 'br1003';
