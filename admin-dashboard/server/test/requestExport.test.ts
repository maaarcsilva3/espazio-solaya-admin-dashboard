import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import {
  BOOKING_EXPORT_HEADERS,
  bookingExportFilename,
  bookingExportValues,
  buildBookingsWorkbook,
} from '../src/services/requestExport';
import type { BookingExportRow } from '../src/services/requests';

const sample: BookingExportRow = {
  id: 42,
  full_name: 'Ada Lovelace',
  email: 'ada@example.com',
  phone: '09171234567',
  offering_name: 'Garden Hall',
  offering_type: 'event_place_only',
  start_date: '2026-12-24',
  end_date: '2026-12-25',
  guests: 80,
  event_type: 'Wedding',
  amenities: [
    { id: 2, name: 'Sound system' },
    { id: 3, name: 'Tables' },
  ],
  status_label: 'Confirmed',
  source: 'website',
  message: 'Need a cake table',
  admin_notes: 'VIP',
  created_at: new Date('2026-12-01T08:00:00.000Z'),
  updated_at: '2026-12-02T09:30:00.000Z',
};

describe('booking export workbook', () => {
  it('names the file with the local calendar date', () => {
    assert.equal(bookingExportFilename(new Date(2026, 11, 22)), 'bookings-2026-12-22.xlsx');
  });

  it('maps a booking onto the export columns', () => {
    assert.deepEqual(bookingExportValues(sample), [
      42,
      'Ada Lovelace',
      'ada@example.com',
      '09171234567',
      'Garden Hall',
      'Event Place Only',
      '2026-12-24',
      '2026-12-25',
      80,
      'Wedding',
      'Sound system, Tables',
      'Confirmed',
      'website',
      'Need a cake table',
      'VIP',
      '2026-12-01T08:00:00.000Z',
      '2026-12-02T09:30:00.000Z',
    ]);
  });

  it('writes a header row and one booking row', async () => {
    const workbook = buildBookingsWorkbook([sample]);
    const buffer = await workbook.xlsx.writeBuffer();
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer);
    const sheet = loaded.getWorksheet('Bookings');
    assert.ok(sheet);
    assert.deepEqual(
      BOOKING_EXPORT_HEADERS.map((_, index) => sheet.getRow(1).getCell(index + 1).value),
      [...BOOKING_EXPORT_HEADERS],
    );
    assert.equal(sheet.getRow(2).getCell(1).value, 42);
    assert.equal(sheet.getRow(2).getCell(2).value, 'Ada Lovelace');
    assert.equal(sheet.getRow(2).getCell(12).value, 'Confirmed');
    assert.equal(sheet.rowCount, 2);
  });

  it('still writes headers when there are no bookings', async () => {
    const workbook = buildBookingsWorkbook([]);
    const buffer = await workbook.xlsx.writeBuffer();
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer);
    const sheet = loaded.getWorksheet('Bookings');
    assert.ok(sheet);
    assert.equal(sheet.getRow(1).getCell(1).value, 'ID');
    assert.equal(sheet.rowCount, 1);
  });
});
