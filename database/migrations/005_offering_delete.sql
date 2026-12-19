-- Allow inactive offerings to be deleted even when historical bookings/inquiries
-- still reference them. The app detaches those rows before deleting.

ALTER TABLE booking_requests
  DROP CONSTRAINT IF EXISTS booking_requests_offering_id_fkey;
ALTER TABLE booking_requests
  ADD CONSTRAINT booking_requests_offering_id_fkey
  FOREIGN KEY (offering_id) REFERENCES offerings(id) ON DELETE SET NULL;

ALTER TABLE inquiries
  DROP CONSTRAINT IF EXISTS inquiries_offering_id_fkey;
ALTER TABLE inquiries
  ADD CONSTRAINT inquiries_offering_id_fkey
  FOREIGN KEY (offering_id) REFERENCES offerings(id) ON DELETE SET NULL;
