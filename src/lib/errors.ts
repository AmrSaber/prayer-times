import type { Location } from './types';

/** The source has no timetable for the selected mosque on the requested day. Shared so the client can recognise it. */
export class TimingsUnavailableError extends Error {
  static readonly code = 'timings-unavailable';

  /** Which mosque lacks the day, so the page can still name it. */
  location?: Location;

  constructor(date?: string) {
    super(`no timings${date ? ` for ${date}` : ''}`);
  }
}
