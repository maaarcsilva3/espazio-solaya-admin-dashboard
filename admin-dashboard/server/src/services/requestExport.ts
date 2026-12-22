import ExcelJS from 'exceljs';
import type { BookingExportRow } from './requests';

export const BOOKING_EXPORT_HEADERS = [
  'ID',
  'Guest',
  'Email',
  'Phone',
  'Offering',
  'Offering type',
  'Start date',
  'End date',
  'Guests',
  'Event type',
  'Amenities',
  'Status',
  'Source',
  'Message',
  'Internal notes',
  'Received',
  'Updated',
] as const;

const OFFERING_TYPE_LABELS: Record<string, string> = {
  event_place_with_rooms: 'Event Place + Rooms',
  event_place_only: 'Event Place Only',
  room_only: 'Room Only',
  amenity: 'Amenity',
};

function blank(value: string | number | null | undefined): string | number {
  return value === null || value === undefined ? '' : value;
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

export function bookingExportFilename(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `bookings-${year}-${month}-${day}.xlsx`;
}

export function bookingExportValues(row: BookingExportRow): (string | number)[] {
  return [
    row.id,
    row.full_name,
    row.email,
    blank(row.phone),
    blank(row.offering_name),
    row.offering_type ? (OFFERING_TYPE_LABELS[row.offering_type] ?? row.offering_type) : '',
    row.start_date,
    row.end_date,
    blank(row.guests),
    blank(row.event_type),
    (row.amenities ?? []).map((amenity) => amenity.name).join(', '),
    row.status_label,
    row.source,
    blank(row.message),
    blank(row.admin_notes),
    timestamp(row.created_at),
    timestamp(row.updated_at),
  ];
}

export function buildBookingsWorkbook(rows: BookingExportRow[]): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Bookings');
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const header = sheet.addRow([...BOOKING_EXPORT_HEADERS]);
  header.font = { bold: true };
  for (const row of rows) {
    sheet.addRow(bookingExportValues(row));
  }
  return workbook;
}
